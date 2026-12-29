import crypto from 'node:crypto';
import { HttpError } from '../httpError.mjs';

/**
 * API customers: workspaces and their keys, kept in one document apart from the catalog.
 * A key is shown once when it is made. Only its SHA-256 hash is stored; the keys are 256-bit
 * random values, so a hash cannot be guessed back.
 */
export const SCOPES = {
  'catalog:read': 'List and read products, jobs and images',
  'catalog:write': 'Create, change, import, publish and delete products',
  'ai:run': 'Use AI and photo search, which uses credits',
  'export:read': 'Download Shopify and WooCommerce files',
  'orders:read': 'List orders',
  'orders:write': 'Change the status of an order',
  'stores:publish': 'Send products to a connected Shopify or WooCommerce store (live keys only)',
};
export const LIVE_WORKSPACE = 'live';
const SANDBOX_SCOPES = Object.keys(SCOPES).filter((s) => s !== 'stores:publish');
const MAX_KEYS = 10;
const MAX_RATE = 300;
const DEFAULT_RATE = 60;
const LIVE_DAILY_CREDITS = 200;
const DAY_MS = 24 * 60 * 60 * 1000;

const hash = (secret) => crypto.createHash('sha256').update(secret).digest('hex');
const newId = (prefix) => `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
const now = () => new Date().toISOString();
const refuse = (status, code, message) => new HttpError(status, message, { code });

const cleanName = (value, what) => {
  const name = String(value ?? '').replace(/[\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, 80);
  if (!name) throw refuse(400, 'NAME_REQUIRED', `Give the ${what} a name.`);
  return name;
};

function wholeNumber(value, { min, max, label }) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw refuse(400, 'INVALID_LIMIT', `${label} must be a whole number from ${min} to ${max}.`);
  }
  return value;
}

function readExpiry(value) {
  if (value === null || value === undefined || value === '') return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) throw refuse(400, 'INVALID_EXPIRY', 'The expiry date is not valid.');
  if (time <= Date.now()) throw refuse(400, 'INVALID_EXPIRY', 'The expiry date must be in the future.');
  return new Date(time).toISOString();
}

export function keyStatus(key) {
  if (key.revokedAt) return 'revoked';
  return key.expiresAt && Date.parse(key.expiresAt) <= Date.now() ? 'expired' : 'active';
}

/** Everything about a key except its hash. */
const publicKey = ({ hash: _hash, ...key }) => ({ ...key, status: keyStatus(key) });

export function createAccounts({ documents }) {
  const registry = documents.open('api-accounts', () => ({ workspaces: [], keys: [], audit: [] }));

  const audit = (doc, user, action, target) => {
    doc.audit.unshift({ id: newId('aud'), at: now(), userId: user.id, username: user.username, action, ...target });
    doc.audit.length = Math.min(doc.audit.length, 200);
  };
  const isAdmin = (user) => user.role === 'admin';

  function workspaceFor(doc, user, id) {
    if (id === LIVE_WORKSPACE && isAdmin(user)) return { id: LIVE_WORKSPACE, name: 'Live store', kind: 'live', dailyCredits: null };
    const workspace = doc.workspaces.find((w) => w.id === id);
    if (!workspace || (!isAdmin(user) && workspace.ownerUserId !== user.id)) {
      throw refuse(404, 'WORKSPACE_NOT_FOUND', 'Workspace not found.');
    }
    return workspace;
  }

  function keyFor(doc, user, id) {
    const key = doc.keys.find((k) => k.id === id);
    if (!key) throw refuse(404, 'KEY_NOT_FOUND', 'API key not found.');
    workspaceFor(doc, user, key.workspaceId);
    return key;
  }

  function issue(doc, user, workspace, fields) {
    const live = workspace.kind === 'live';
    const secret = `${live ? 'cg_live_' : 'cg_test_'}${crypto.randomBytes(32).toString('base64url')}`;
    const key = {
      id: newId('key'),
      workspaceId: workspace.id,
      hash: hash(secret),
      hint: `${secret.slice(0, 12)}…${secret.slice(-4)}`,
      createdAt: now(),
      createdBy: user.id,
      revokedAt: null,
      ...fields,
    };
    const active = doc.keys.filter((k) => k.workspaceId === workspace.id && keyStatus(k) === 'active');
    if (active.length >= MAX_KEYS) throw refuse(409, 'TOO_MANY_KEYS', `A workspace can have ${MAX_KEYS} active keys. Revoke one first.`);
    // Old keys that no longer work are dropped once there are many.
    const ended = doc.keys.filter((k) => k.workspaceId === workspace.id && keyStatus(k) !== 'active');
    const drop = new Set(ended.slice(0, Math.max(0, ended.length - 20)).map((k) => k.id));
    doc.keys = [...doc.keys.filter((k) => !drop.has(k.id)), key];
    return { key: publicKey(key), secret };
  }

  function readScopes(value, workspace) {
    const allowed = workspace.kind === 'live' ? Object.keys(SCOPES) : SANDBOX_SCOPES;
    const scopes = [...new Set(Array.isArray(value) ? value.map(String) : [])];
    const wrong = scopes.filter((s) => !allowed.includes(s));
    if (wrong.length) throw refuse(400, 'INVALID_SCOPE', `These permissions cannot be given to this key: ${wrong.join(', ')}.`);
    if (!scopes.length) throw refuse(400, 'SCOPE_REQUIRED', 'Choose at least one permission.');
    return scopes;
  }

  return {
    /** Finds the key behind a bearer token. The reasons differ only for someone who holds the real key. */
    async authenticate(token) {
      const { state } = await registry.openState();
      const digest = hash(token);
      const key = state.keys.find((k) => k.hash === digest);
      if (!key) throw refuse(401, 'INVALID_API_KEY', 'This API key is not valid.');
      const status = keyStatus(key);
      if (status !== 'active') {
        throw refuse(401, status === 'revoked' ? 'API_KEY_REVOKED' : 'API_KEY_EXPIRED', `This API key ${status === 'revoked' ? 'was revoked' : 'has expired'}. Use another key.`);
      }
      const workspace =
        key.workspaceId === LIVE_WORKSPACE
          ? { id: LIVE_WORKSPACE, name: 'Live store', kind: 'live', dailyCredits: null }
          : state.workspaces.find((w) => w.id === key.workspaceId);
      if (!workspace) throw refuse(401, 'INVALID_API_KEY', 'This API key is not valid.');
      return { key: publicKey(key), workspace };
    },

    /** The workspace a job belongs to, for the background worker. */
    async getWorkspace(id) {
      if (id === LIVE_WORKSPACE) return { id, name: 'Live store', kind: 'live', dailyCredits: null };
      return (await registry.openState()).state.workspaces.find((w) => w.id === id) || null;
    },

    async overview(user) {
      const { state } = await registry.openState();
      const workspaces = state.workspaces.filter((w) => isAdmin(user) || w.ownerUserId === user.id);
      if (isAdmin(user)) workspaces.unshift({ id: LIVE_WORKSPACE, name: 'Live store', kind: 'live', dailyCredits: null });
      const ids = new Set(workspaces.map((w) => w.id));
      return {
        workspaces,
        keys: state.keys.filter((k) => ids.has(k.workspaceId)).map(publicKey).reverse(),
        audit: state.audit.filter((a) => ids.has(a.workspaceId)).slice(0, 50),
      };
    },

    async assertAccess(user, workspaceId) {
      return workspaceFor((await registry.openState()).state, user, workspaceId);
    },

    createWorkspace: (user, input) =>
      registry.transaction((doc) => {
        const own = doc.workspaces.filter((w) => w.ownerUserId === user.id);
        if (!isAdmin(user) && own.length >= 1) {
          throw refuse(409, 'WORKSPACE_EXISTS', 'You already have a workspace.');
        }
        const workspace = {
          id: newId('ws'),
          name: cleanName(input.name, 'workspace'),
          kind: 'sandbox',
          ownerUserId: user.id,
          // AI spends the store owner's provider quota, so only an admin can turn it on.
          dailyCredits: isAdmin(user) && input.dailyCredits !== undefined
            ? wholeNumber(input.dailyCredits, { min: 0, max: 100_000, label: 'Daily AI credits' })
            : 0,
          createdAt: now(),
        };
        doc.workspaces.push(workspace);
        audit(doc, user, 'workspace.created', { workspaceId: workspace.id, name: workspace.name });
        return workspace;
      }),

    updateWorkspace: (user, id, input) =>
      registry.transaction((doc) => {
        const workspace = workspaceFor(doc, user, id);
        if (workspace.kind === 'live') throw refuse(400, 'LIVE_WORKSPACE', 'The live store cannot be changed here.');
        if (input.dailyCredits !== undefined) {
          if (!isAdmin(user)) throw refuse(403, 'ADMIN_ONLY', 'Only an admin can change the AI credits.');
          workspace.dailyCredits = wholeNumber(input.dailyCredits, { min: 0, max: 100_000, label: 'Daily AI credits' });
        }
        if (input.name !== undefined) workspace.name = cleanName(input.name, 'workspace');
        audit(doc, user, 'workspace.updated', { workspaceId: id, name: workspace.name });
        return workspace;
      }),

    recordReset: (user, id) =>
      registry.transaction((doc) => audit(doc, user, 'workspace.reset', { workspaceId: id, name: workspaceFor(doc, user, id).name })),

    createKey: (user, workspaceId, input) =>
      registry.transaction((doc) => {
        const workspace = workspaceFor(doc, user, workspaceId);
        const limits = {
          ratePerMinute: wholeNumber(input.ratePerMinute ?? DEFAULT_RATE, { min: 1, max: MAX_RATE, label: 'Requests per minute' }),
          dailyCredits: input.dailyCredits === undefined || input.dailyCredits === null
            ? workspace.kind === 'live' ? LIVE_DAILY_CREDITS : null
            : wholeNumber(input.dailyCredits, { min: 0, max: 100_000, label: 'Daily AI credits' }),
        };
        const issued = issue(doc, user, workspace, {
          name: cleanName(input.name, 'key'),
          scopes: readScopes(input.scopes, workspace),
          expiresAt: readExpiry(input.expiresAt),
          ...limits,
        });
        audit(doc, user, 'key.created', { workspaceId, keyId: issued.key.id, name: issued.key.name });
        return issued;
      }),

    /** Makes a new secret with the same settings. The old one stops at once, or after a short overlap. */
    rotateKey: (user, id, { overlapHours = 0 } = {}) =>
      registry.transaction((doc) => {
        wholeNumber(overlapHours, { min: 0, max: 72, label: 'The overlap in hours' });
        const old = keyFor(doc, user, id);
        if (keyStatus(old) !== 'active') throw refuse(409, 'KEY_NOT_ACTIVE', 'Only an active key can be rotated. Create a new one.');
        const { name, scopes, expiresAt, ratePerMinute, dailyCredits } = old;
        if (overlapHours) {
          const end = Date.now() + (overlapHours * DAY_MS) / 24;
          old.expiresAt = new Date(Math.min(end, Date.parse(expiresAt) || end)).toISOString();
        } else {
          old.revokedAt = now();
        }
        const issued = issue(doc, user, workspaceFor(doc, user, old.workspaceId), {
          name, scopes, expiresAt, ratePerMinute, dailyCredits, rotatedFrom: old.id,
        });
        audit(doc, user, 'key.rotated', { workspaceId: old.workspaceId, keyId: issued.key.id, name });
        return issued;
      }),

    revokeKey: (user, id) =>
      registry.transaction((doc) => {
        const key = keyFor(doc, user, id);
        if (!key.revokedAt) {
          key.revokedAt = now();
          audit(doc, user, 'key.revoked', { workspaceId: key.workspaceId, keyId: key.id, name: key.name });
        }
        return publicKey(key);
      }),
  };
}
