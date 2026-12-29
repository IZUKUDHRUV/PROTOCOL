import crypto from 'node:crypto';
import { HttpError } from '../httpError.mjs';
import { ensurePlatformState } from '../platformEngine.mjs';
import { createStateBatchStore } from '../services/batchStore.mjs';
import { assertOperationAllowed, assertPlan, hiddenTools, isAiOff, isResearchOff } from '../services/integrations.mjs';
import { NO_RESEARCH } from '../services/steelReferences.mjs';
import { LIVE_WORKSPACE, SCOPES } from './accounts.mjs';
import { createSampleWorkspace, createStateServices } from './stateServices.mjs';
import { createJobs } from './jobs.mjs';
import { executeJob, OPERATIONS } from './operations.mjs';

const CODES = {
  400: 'INVALID_REQUEST', 401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 405: 'METHOD_NOT_ALLOWED',
  409: 'CONFLICT', 413: 'TOO_LARGE', 415: 'UNSUPPORTED_TYPE', 422: 'UNPROCESSABLE', 429: 'RATE_LIMITED',
  502: 'PROVIDER_ERROR', 503: 'UNAVAILABLE', 504: 'PROVIDER_TIMEOUT',
};

/** Turns any failure into { status, code, message }. Unexpected ones are logged, not described. */
export function toApiError(err) {
  if (Number.isInteger(err?.statusCode)) {
    return {
      status: err.statusCode,
      code: err.code || CODES[err.statusCode] || 'ERROR',
      message: err.message,
      headers: err.headers || {},
      ...(err.details && { details: err.details }),
    };
  }
  console.error('api.error', err);
  return { status: 500, code: 'INTERNAL_ERROR', message: 'Something went wrong on the server. Try again later.', headers: {} };
}

const describeIssue = (issue) => ({
  field: issue.path.join('.') || (issue.code === 'unrecognized_keys' ? issue.keys.join(', ') : '(input)'),
  problem: issue.message,
});

/** The scopes that let a caller use an operation. */
export const mayUse = (caller, operation) => !caller.hidden.includes(operation.name) && operation.scopes.every((s) => caller.scopes.includes(s));

function assertScopes(caller, scopes) {
  const missing = scopes.filter((s) => !caller.scopes.includes(s));
  if (missing.length) {
    throw new HttpError(403, `This key does not have the permission ${missing.join(' and ')}.`, { code: 'INSUFFICIENT_SCOPE' });
  }
}

/**
 * One door for REST, MCP and the background worker: permission, limits, validation, the
 * shared service call, the credit refund and the request log all happen here.
 */
export function createGateway({ documents, accounts, usage, mediaStorage, geminiService, network, openLive, getUser, getPlatform, dispatch }) {
  const jobs = createJobs({ documents, dispatch, refund: usage.refundJob });
  const openWorkspace = (id) => documents.open(`api-workspace:${id}`, createSampleWorkspace);

  /** `user` is who the work is done for. A sandbox has no user of its own, so it is its own owner. */
  async function openServices(workspace, user) {
    const platform = await getPlatform();
    return {
      ...(await openStores(workspace, user)),
      aiOff: isAiOff(platform),
      ...(isResearchOff(platform) && { referenceResearch: NO_RESEARCH }),
    };
  }

  async function openStores(workspace, user) {
    if (workspace.kind === 'live') return openLive(user);
    const doc = openWorkspace(workspace.id);
    const { state, commit } = await doc.openState();
    // The daily API credits limit a test workspace, not the store's own credit balance.
    const withCredits = (fn) =>
      doc.transaction((latest) => {
        ensurePlatformState(latest).billing.remainingCredits = 1_000_000;
        return fn(latest);
      });
    return createStateServices({
      state, commit, transaction: doc.transaction, user,
      batchStore: createStateBatchStore({ openState: doc.openState, transaction: withCredits }),
      mediaStorage, geminiService, network, sendsEmail: false,
    });
  }

  const sandboxUser = (workspace) => ({ id: workspace.id, username: workspace.id, displayName: workspace.name, role: 'admin' });

  async function liveUser(id) {
    const user = await getUser(id);
    // A live key acts for the admin who made it, and stops working when they are no longer an admin.
    if (user?.role !== 'admin') throw new HttpError(401, 'The admin who made this key no longer has access.', { code: 'INVALID_API_KEY' });
    return user;
  }

  async function authenticate(token, { sessionUser = null, via }) {
    if (token?.startsWith('cg_')) {
      const { key, workspace } = await accounts.authenticate(token);
      const user = workspace.kind === 'live' ? await liveUser(key.createdBy) : sandboxUser(workspace);
      const platform = await getPlatform();
      if (via === 'mcp' && workspace.kind === 'live') assertPlan(platform, 'mcpEnabled');
      return { id: key.id, key, workspace, user, scopes: key.scopes, via, platform, hidden: hiddenTools(platform) };
    }
    if (sessionUser?.role === 'admin') {
      const platform = await getPlatform();
      const workspace = { id: LIVE_WORKSPACE, name: 'Live store', kind: 'live', dailyCredits: null };
      return { id: `user:${sessionUser.id}`, key: null, workspace, user: sessionUser, scopes: Object.keys(SCOPES), via, platform, hidden: hiddenTools(platform) };
    }
    if (sessionUser) throw new HttpError(403, 'Create an API key on the Developers page and use that here.', { code: 'API_KEY_REQUIRED' });
    throw new HttpError(401, 'Send your API key in the header "Authorization: Bearer <key>".', { code: 'UNAUTHORIZED' });
  }

  async function invoke({ operation, args, caller, baseUrl, idempotencyKey, signal, attachments = [] }) {
    const started = Date.now();
    let spent = 0;
    const log = (status, code) =>
      usage.record(caller, { operation: operation.name, status, code, ms: Date.now() - started, credits: spent });
    try {
      assertScopes(caller, operation.scopes);
      const parsed = operation.schema.safeParse(args ?? {});
      if (!parsed.success) {
        const details = parsed.error.issues.slice(0, 10).map(describeIssue);
        throw Object.assign(
          new HttpError(400, `Check the input. ${details.map((d) => `${d.field}: ${d.problem}`).join('; ')}`, { code: 'INVALID_INPUT' }),
          { details }
        );
      }
      const { idempotencyKey: given, ...input } = parsed.data;
      assertScopes(caller, operation.extraScopes?.(input) || []);
      assertOperationAllowed(caller.platform, operation.name, input);
      if (operation.name === 'run_catalog_workflow' && caller.workspace.kind === 'live') assertPlan(caller.platform, 'bulkCreateEnabled');
      const key = operation.idempotent ? given || idempotencyKey : null;
      if (key && (key.length > 200 || !/^[\x21-\x7E]+$/.test(key))) {
        throw new HttpError(400, 'An idempotency key can have up to 200 letters, digits and symbols, without spaces.', { code: 'INVALID_IDEMPOTENCY_KEY' });
      }
      const { result, replayed } = await jobs.once(caller.workspace.id, { key, operation: operation.name, input }, async () => {
        const cost = operation.credits?.(input) || 0;
        operation.assertReady?.({ geminiService, input });
        const credits = await usage.takeCredits(caller, cost);
        const extra = []; // Credits that the work itself finds it needs, such as for retried rows.
        try {
          const services = await openServices(caller.workspace, caller.user);
          const output = await operation.run(input, {
            caller, services, jobs, usage, baseUrl, signal, attachments, credits: caller.key ? cost : 0,
            async takeMore(amount) {
              extra.push(await usage.takeCredits(caller, amount));
              spent += amount;
              return caller.key ? amount : 0;
            },
          });
          spent += cost;
          return operation.output.parse(output);
        } catch (err) {
          await Promise.all([credits, ...extra].map((c) => c.refund()));
          spent = 0;
          throw err;
        }
      });
      await log(200, null);
      return { output: result, replayed };
    } catch (err) {
      const failure = toApiError(err);
      await log(failure.status, failure.code);
      throw Object.assign(new HttpError(failure.status, failure.message, failure), { details: failure.details });
    }
  }

  async function runJob({ workspaceId, jobId }) {
    const workspace = await accounts.getWorkspace(workspaceId);
    if (!workspace) return null; // The workspace is gone, and so is its work.
    const job = await jobs.run({ workspaceId, jobId }, async (record) => {
      const user = workspace.kind === 'live' ? await liveUser(record.userId) : sandboxUser(workspace);
      return executeJob(record, { user, services: await openServices(workspace, user), jobs });
    });
    return job;
  }

  return {
    authenticate,
    invoke,
    runJob,
    openServices,
    countRequest: usage.countRequest,
    /** Saves the sample data of a new workspace. */
    prepareWorkspace: (id) => openWorkspace(id).transaction(() => {}),
    /** Puts the sample products back. Keys, limits and the request log stay. */
    async resetWorkspace(workspace) {
      if (workspace.kind !== 'sandbox') throw new HttpError(400, 'Only a test workspace can be reset.', { code: 'LIVE_WORKSPACE' });
      const active = (await jobs.list(workspace.id)).filter((j) => ['queued', 'running'].includes(j.status));
      if (active.length) throw new HttpError(409, 'Cancel the running jobs of this workspace first.', { code: 'JOB_RUNNING' });
      const { state } = await openWorkspace(workspace.id).openState();
      const files = [...(state.studio?.references || []), ...(state.studio?.images || [])];
      await openWorkspace(workspace.id).transaction((latest) => {
        for (const field of Object.keys(latest)) delete latest[field];
        Object.assign(latest, createSampleWorkspace());
      });
      await documents.open(`api-jobs:${workspace.id}`, () => ({ jobs: [], requests: {} })).transaction((latest) => {
        Object.assign(latest, { jobs: [], requests: {} });
      });
      await Promise.allSettled(files.map((f) => mediaStorage.deleteImage({ mediaId: f.id, storagePath: f.storagePath || f.generatedPath })));
    },
    newRequestId: () => `req_${crypto.randomBytes(8).toString('hex')}`,
    operations: OPERATIONS,
  };
}
