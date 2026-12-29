import crypto from 'node:crypto';
import { HttpError } from '../httpError.mjs';
import { AgentToolError, connectAgent } from '../mcp/agentServer.mjs';
import { getMaxCorrections, pickBestAttempt } from '../services/fidelityCheck.mjs';
import { isReferenceEligible } from '../services/licensing.mjs';
import { listUsedSources, purgeSearchResults, restartFrom } from '../services/workflowStore.mjs';
import { getImageModelCapabilities } from '../studioGemini.mjs';
import { createCopyrightAgent } from './copyrightAgent.mjs';
import { createStudioAgent } from './studioAgent.mjs';

/**
 * Coordinates the two agents. It decides the order, saves progress and applies the
 * licence policy; the agents do the work through their MCP tools.
 */
const STAGES = [
  ['analyse_product', 'Analysing product information'],
  ['discover_references', 'Finding reference photos'],
  ['check_licensing', 'Checking source licences'],
  ['prepare_prompt', 'Preparing image instructions'],
  ['generate_images', 'Generating product images'],
  ['enhance_images', 'Enhancing images'],
  ['validate_images', 'Checking product consistency'],
  ['write_listing', 'Writing the draft listing'],
  ['finalise', 'Preparing results'],
];

const MAX_ACTIVE_PER_OWNER = 3;
const MAX_EXTERNAL_REFERENCES = 3;
// Vercel stops a request after 300 seconds. The run saves and hands over before that.
const RUN_BUDGET_MS = Number(process.env.STUDIO_RUN_BUDGET_MS || 285_000);
const LEASE_MARGIN_MS = 15_000;

/** [longest a call may take, least time that must be left to start it] */
const TOOL_TIME = {
  search_product_references: [100_000, 30_000],
  rank_reference_images: [45_000, 15_000],
  inspect_source_licence: [15_000, 5_000],
  analyze_reference_image: [60_000, 20_000],
  generate_product_images: [150_000, 90_000],
  enhance_product_images: [60_000, 20_000],
  validate_generated_images: [60_000, 20_000],
  generate_listing_copy: [60_000, 20_000],
};
// Waiting or retrying cannot fix these during a run.
export const STOPS_GENERATION = new Set([
  'GEMINI_NOT_CONFIGURED', 'DASHSCOPE_NOT_CONFIGURED', 'GEMINI_AUTH_ERROR', 'DASHSCOPE_AUTH_ERROR',
  'MODEL_UNAVAILABLE', 'QUOTA_EXHAUSTED',
]);

/** Runs in this process, so a cancel request can stop the current tool call at once. */
const activeRuns = new Map();

const now = () => new Date().toISOString();
const hasLease = (workflow) => Boolean(workflow.lease && Date.parse(workflow.lease.expiresAt) > Date.now());

class RunStopped extends Error {
  constructor(status) {
    super(status);
    this.status = status;
  }
}

export function createWorkflowRecord({ id, ownerUserId, sessionId, productId, productInfo, approvedCopy = null, instructions, settings, intendedUse, referenceUrls = [], linkRights = null, batch = null }) {
  return {
    id,
    ownerUserId,
    sessionId,
    productId,
    productInfo,
    approvedCopy,
    instructions,
    settings,
    intendedUse,
    status: 'queued',
    version: 1,
    plan: settings.views.map((viewType) => ({ viewType })),
    stages: STAGES.map(([stageId, label]) => ({
      id: stageId, label, status: 'pending', detail: null, startedAt: null, finishedAt: null,
    })),
    context: null,
    // Product pages the seller named, and what they confirmed about the photos behind them.
    referenceUrls,
    linkRights,
    research: null,
    references: [],
    usedSources: [],
    searchDataPurged: false,
    referenceAnalysis: null,
    prompt: null,
    outputs: [],
    listing: null,
    copyrightReport: null,
    warnings: [],
    error: null,
    errorCode: null,
    providerCalls: [],
    // Set for a Bulk AI Studio product: its unapproved images are not cleaned up.
    batch,
    approval: null,
    history: [{ at: now(), event: 'created', version: 1 }],
    lease: null,
    cancelRequested: false,
    createdAt: now(),
    updatedAt: now(),
  };
}

/** What the browser may see. A crashed run shows as interrupted once its lease ends. */
export function toPublicWorkflow(workflow) {
  const { lease, ownerUserId, linkRights: _rights, ...rest } = workflow;
  return {
    ...rest,
    status: workflow.status === 'running' && !hasLease(workflow) ? 'interrupted' : workflow.status,
    references: workflow.references.map(({ evidence: _evidence, pageEvidence: _page, ...ref }) => ({ ...ref, eligible: isReferenceEligible(ref) })),
    usedSources: listUsedSources(workflow),
  };
}

const wantsReferences = (workflow) => workflow.settings.findReferences || workflow.referenceUrls?.length > 0;

/** Prepares a new version. Earlier images stay in `outputs` and can still be approved. */
export function startNewVersion(workflow, { plan, prompt, fromStage = 'prepare_prompt', event = 'regenerated' }) {
  workflow.version += 1;
  workflow.plan = plan;
  if (prompt) workflow.prompt = { text: prompt, editedByUser: true };
  restartFrom(workflow, fromStage);
  if (fromStage === 'prepare_prompt' && workflow.searchDataPurged && wantsReferences(workflow)) {
    restartFrom(workflow, 'discover_references');
  }
  workflow.status = 'queued';
  workflow.error = null;
  workflow.warnings = [];
  workflow.cancelRequested = false;
  workflow.history.push({ at: now(), event, version: workflow.version });
}

function connectBoth(run) {
  return Promise.all([connectAgent('studio', run), connectAgent('copyright', run)]);
}

function createRun(workflow, services, user) {
  return {
    workflow,
    services,
    user,
    cache: { uploaded: null, external: new Map(), outputs: new Map() },
    warn(text) {
      if (!workflow.warnings.includes(text)) workflow.warnings.push(text);
    },
  };
}

export function assertIdle(workflow) {
  if (hasLease(workflow)) {
    throw new HttpError(409, 'This workflow is still running. Wait for it to finish, or cancel it.', { code: 'WORKFLOW_RUNNING' });
  }
}

/** Starts, resumes or retries a workflow. Finished stages and images are never repeated. */
export async function runWorkflow({ workflowId, services, user, onUpdate = () => {}, budgetMs = RUN_BUDGET_MS, toolTime = {} }) {
  const { workflowStore } = services;
  const runId = crypto.randomUUID();
  const deadline = Date.now() + budgetMs;
  const others = (await workflowStore.listByOwner(user.id)).filter((w) => w.id !== workflowId && hasLease(w));
  if (others.length >= MAX_ACTIVE_PER_OWNER) {
    throw new HttpError(429, 'Three of your workflows are already running. Wait for one to finish.', {
      code: 'TOO_MANY_RUNS',
      headers: { 'Retry-After': '30' },
    });
  }

  const workflow = structuredClone(
    await workflowStore.update(workflowId, (latest) => {
      assertIdle(latest);
      if (latest.status === 'completed') {
        throw new HttpError(409, 'This workflow is finished. Generate a new version instead.', { code: 'WORKFLOW_FINISHED' });
      }
      if (latest.status === 'awaiting_review') {
        throw new HttpError(409, 'Choose which reference photos may be used first.', { code: 'REVIEW_NEEDED' });
      }
      latest.status = 'running';
      latest.error = null;
      latest.errorCode = null;
      latest.cancelRequested = false;
      latest.lease = { runId, expiresAt: new Date(deadline + LEASE_MARGIN_MS).toISOString() };
      for (const stage of latest.stages) {
        if (['running', 'cancelled'].includes(stage.status) || (stage.status === 'failed' && !stage.optional)) {
          Object.assign(stage, { status: 'pending', detail: null, startedAt: null, finishedAt: null });
        }
      }
    })
  );

  const abort = new AbortController();
  activeRuns.set(workflowId, abort);
  const run = createRun(workflow, services, user);
  const emit = () => onUpdate(toPublicWorkflow(workflow));
  const log = (event, fields = {}) =>
    console.info(JSON.stringify({ event, workflowId, runId, version: workflow.version, ...fields }));

  async function save({ release = false } = {}) {
    const saved = await workflowStore.update(workflowId, (latest) => {
      if (latest.lease?.runId !== runId) throw new RunStopped('replaced');
      const { cancelRequested } = latest;
      Object.assign(latest, structuredClone(workflow), { cancelRequested, lease: release ? null : latest.lease });
    });
    workflow.updatedAt = saved.updatedAt;
    if (saved.cancelRequested && !release) throw new RunStopped('cancelled');
  }

  /** Adds time limits, retries and cancellation to an agent's tool calls. */
  const guard = (tools) => ({
    async call(tool, args) {
      const [longest, least] = toolTime[tool] || TOOL_TIME[tool] || [30_000, 5_000];
      for (let attempt = 0; ; attempt += 1) {
        const left = deadline - Date.now();
        if (left < least) throw new RunStopped('interrupted');
        try {
          return await tools.call(tool, args, { timeoutMs: Math.min(longest, left), signal: abort.signal });
        } catch (err) {
          if (abort.signal.aborted) throw new RunStopped('cancelled');
          // The run ran out of time, not the tool: the next run tries this step again.
          if (err.code === 'TOOL_TIMEOUT' && left < longest) throw new RunStopped('interrupted');
          if (!err.retryable || attempt >= 2) throw err;
          log('agent.retry', { tool, attempt: attempt + 1, code: err.code });
          await new Promise((resolve) => setTimeout(resolve, (services.retryBaseMs ?? 1500) * 2 ** attempt));
        }
      }
    },
  });

  let connections = [];
  try {
    emit();
    log('workflow.start');
    connections = await connectBoth(run);
    const studio = createStudioAgent(guard(connections[0]));
    const copyright = createCopyrightAgent(guard(connections[1]));
    const steps = createSteps({ run, studio, copyright, save, emit });

    for (const stage of workflow.stages) {
      if (['done', 'skipped'].includes(stage.status) || (stage.status === 'failed' && stage.optional)) continue;
      Object.assign(stage, { status: 'running', startedAt: now(), finishedAt: null, detail: null, optional: false });
      emit();
      const started = Date.now();
      const result = await steps[stage.id]();
      Object.assign(stage, { status: 'done', finishedAt: now(), ...result });
      log('workflow.stage', { stage: stage.id, status: stage.status, ms: Date.now() - started });
      if (stage.status === 'waiting') throw new RunStopped('awaiting_review');
      if (stage.status === 'failed' && !stage.optional) throw new RunStopped('failed');
      emit();
    }
    workflow.status = 'completed';
    workflow.history.push({ at: now(), event: 'completed', version: workflow.version });
  } catch (err) {
    const stage = workflow.stages.find((s) => s.status === 'running');
    if (err instanceof RunStopped) {
      workflow.status = err.status;
      if (err.status === 'interrupted' && stage) stage.status = 'pending';
      if (err.status === 'cancelled') {
        if (stage) Object.assign(stage, { status: 'cancelled', finishedAt: now() });
        purgeSearchResults(workflow);
      }
    } else {
      const known = err instanceof AgentToolError || err instanceof HttpError;
      if (!known) console.error('workflow.error', workflowId, err);
      workflow.status = 'failed';
      workflow.errorCode = err.code || null;
      workflow.error = known ? err.message : 'The run stopped because of a server error. Try again.';
      if (stage) Object.assign(stage, { status: 'failed', detail: workflow.error, finishedAt: now() });
    }
    if (workflow.status !== 'interrupted') {
      workflow.history.push({ at: now(), event: workflow.status, version: workflow.version });
    }
  } finally {
    if (activeRuns.get(workflowId) === abort) activeRuns.delete(workflowId);
    await Promise.allSettled(connections.map((c) => c.close()));
  }
  log('workflow.end', { status: workflow.status });
  if (workflow.status !== 'replaced') {
    await save({ release: true }).catch((err) => {
      if (!(err instanceof RunStopped)) throw err;
    });
    emit();
  }
  return toPublicWorkflow(workflow);
}

/** One function per stage. Each returns the stage's detail, or a status other than done. */
function createSteps({ run, studio, copyright, save, emit }) {
  const { workflow } = run;
  const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const optionalFailure = (detail) => {
    run.warn(detail);
    return { status: 'failed', optional: true, detail };
  };
  const stops = (err) => err instanceof RunStopped;
  const current = () => workflow.outputs.filter((o) => o.version === workflow.version);
  const finalOutputs = () => {
    const outputs = current();
    return outputs.filter(
      (o) => !o.supersededBy && !outputs.some((child) => child.kind === 'enhanced' && child.parentImageId === o.imageId)
    );
  };

  async function enhance(output) {
    try {
      const { imageId } = await studio.enhanceImage(output.imageId);
      output.enhancement = imageId ? 'improved' : 'not_needed';
    } catch (err) {
      if (stops(err)) throw err;
      output.enhancement = 'failed';
      run.warn(`An image could not be enhanced, so the original is shown: ${err.message}`);
    }
  }

  /**
   * Checks one image. On a significant mismatch the corrections go back to generation and
   * enhancement, and the new attempt is checked too. Attempts are read from the saved
   * outputs, so a resumed run carries on where it stopped and never exceeds the limit.
   * Returns 1 when a corrected attempt is the one shown.
   */
  async function checkAndCorrect(first, limit, report) {
    const attempts = () => current().filter((o) => o.kind !== 'enhanced' && (o === first || o.correctionOf === first.imageId));
    const shown = (attempt) => current().find((o) => o.kind === 'enhanced' && o.parentImageId === attempt.imageId) || attempt;
    let best = null;
    for (;;) {
      for (const attempt of attempts()) {
        if (workflow.settings.enhance && !attempt.enhancement) await enhance(attempt);
        const output = shown(attempt);
        if (output.validation) continue;
        try {
          await studio.validateImage(output.imageId);
        } catch (err) {
          if (stops(err)) throw err;
          run.warn(`An image could not be checked automatically: ${err.message}`);
        }
        emit();
      }
      const made = attempts();
      best = pickBestAttempt(made.map(shown));
      if (!best) break;
      for (const attempt of made) {
        const lost = shown(attempt) !== best;
        for (const output of new Set([attempt, shown(attempt)])) output.supersededBy = lost ? best.imageId : null;
      }
      if (made.length > 1) await save();
      if (!best.validation.needsCorrection || made.length > limit) break;

      report(`Found a mismatch. Making a corrected image (attempt ${made.length} of ${limit}).`);
      const source = made.find((attempt) => shown(attempt) === best);
      try {
        await studio.correctImage({ imageId: source.imageId, planIndex: first.planIndex, validation: best.validation });
      } catch (err) {
        if (stops(err)) throw err;
        run.warn(`A mismatch could not be corrected automatically: ${err.message}`);
        break;
      }
      await save();
      report('Checking the corrected image.');
    }
    if (best?.validation.needsCorrection) {
      run.warn('An image still has a clear mismatch. Check it closely before you use it.');
    }
    return best && attempts().some((a) => a.correctionOf && shown(a) === best) ? 1 : 0;
  }

  return {
    async analyse_product() {
      const { missing } = await studio.analyseProduct();
      return { detail: missing.length ? `Not given: ${missing.join(', ')}. Nothing was made up.` : 'All details were given.' };
    },

    async discover_references() {
      if (!wantsReferences(workflow)) return { status: 'skipped', detail: 'You turned off the search for reference photos.' };
      if (!run.services.referenceResearch.isConfigured()) {
        run.warn('Photo search is not set up, so no reference photos were searched for.');
        return { status: 'skipped', detail: 'Photo search (Steel.dev) is not set up on the server.' };
      }
      try {
        const { found, kept } = await studio.discoverReferences();
        await save();
        const { sources = [], problem } = workflow.research || {};
        if (problem) run.warn(`The search for reference photos stopped early: ${problem.message}`);
        for (const s of sources) {
          if (s.stage === 'seller_link' && s.outcome !== 'found') run.warn(`Your link to ${s.domain} gave no photo: ${s.detail}`);
        }
        const looked = new Set(sources.map((s) => s.domain)).size;
        return {
          detail: found
            ? `Found ${count(found, 'photo')} on ${count(new Set(workflow.references.map((r) => r.sourceDomain)).size || looked, 'site')} and kept the best ${kept.length}.`
            : `No matching photos were found on ${count(looked, 'site')}.`,
        };
      } catch (err) {
        if (stops(err)) throw err;
        workflow.references = [];
        return optionalFailure(`The search for reference photos failed: ${err.message}`);
      }
    },

    async check_licensing() {
      if (workflow.references.length === 0) return { status: 'skipped', detail: 'There are no external photos to check.' };
      const pending = workflow.references.some((r) => !r.assessment);
      if (pending) {
        const { failed } = await copyright.assessReferences();
        if (failed) run.warn(`${count(failed, 'photo')} could not be checked and will not be used.`);
      }
      // The seller's answer covers only the pages they named, never a restricted photo.
      for (const ref of workflow.references) {
        if (!workflow.linkRights || ref.origin !== 'seller_link' || ref.decision) continue;
        if (!['UNKNOWN', 'REVIEW_REQUIRED'].includes(ref.assessment?.status)) continue;
        Object.assign(ref, {
          decision: 'approved', decidedBy: workflow.ownerUserId, decidedAt: now(), rights: { ...workflow.linkRights, sourceUrl: ref.sourceUrl },
        });
      }
      const undecided = workflow.references.filter(
        (r) => ['UNKNOWN', 'REVIEW_REQUIRED'].includes(r.assessment?.status) && !r.decision
      );
      if (undecided.length && workflow.settings.uncertainPolicy === 'ask') {
        return { status: 'waiting', detail: `${count(undecided.length, 'photo')} with an unclear licence ${undecided.length === 1 ? 'needs' : 'need'} your decision.` };
      }

      const uploads = workflow.context?.uploadedReferenceCount || 0;
      const room = Math.max(0, Math.min(MAX_EXTERNAL_REFERENCES, getImageModelCapabilities().maxReferenceImages - uploads - 1));
      const eligible = workflow.references.filter(isReferenceEligible);
      const selected = new Set(eligible.slice(0, room).map((r) => r.id));
      workflow.references.forEach((r) => {
        r.selected = selected.has(r.id);
      });
      const restricted = workflow.references.filter((r) => r.assessment?.status === 'RESTRICTED').length;
      if (restricted) run.warn(`${count(restricted, 'reference photo')} may not be reused and ${restricted === 1 ? 'was' : 'were'} left out.`);
      if (undecided.length) {
        run.warn(`${count(undecided.length, 'reference photo')} had an unclear licence and ${undecided.length === 1 ? 'was' : 'were'} left out.`);
      }
      await save();
      return { detail: `Using ${selected.size} of ${count(workflow.references.length, 'photo')}.` };
    },

    async prepare_prompt() {
      const uploads = workflow.context?.uploadedReferenceCount || 0;
      let detail = 'Instructions are ready.';
      if (uploads + workflow.references.filter((r) => r.selected).length > 0) {
        try {
          const { analysis } = await studio.analyseReferences();
          analysis?.mismatches.forEach((m) => run.warn(`Reference photo check: ${m}`));
        } catch (err) {
          if (stops(err)) throw err;
          detail = 'Instructions are ready, without a description of the reference photos.';
          run.warn(`The reference photos could not be described: ${err.message}`);
        }
      } else {
        run.warn('No reference photo was used, so the images show the model’s idea of the product. Check them closely.');
      }
      await studio.preparePrompt();
      return { detail };
    },

    async generate_images() {
      const { planned, missingPlanIndexes } = await studio.getProgress();
      const failures = [];
      for (const [position, planIndex] of missingPlanIndexes.entries()) {
        try {
          await studio.generateView(planIndex);
        } catch (err) {
          if (stops(err)) throw err;
          failures.push(err);
          if (STOPS_GENERATION.has(err.code)) break;
          continue;
        }
        emit();
        if (position < missingPlanIndexes.length - 1) await save();
      }
      const made = new Set(current().map((o) => o.planIndex)).size;
      workflow.errorCode = failures.at(-1)?.code || null;
      if (made === 0) {
        workflow.error = failures[0]?.message || 'The image model returned no images.';
        return { status: 'failed', detail: workflow.error };
      }
      if (made < planned) run.warn(`${count(planned - made, 'image')} could not be made: ${failures[0]?.message || 'no image was returned.'}`);
      await save();
      return { detail: `Made ${made} of ${count(planned, 'image')}.` };
    },

    async enhance_images() {
      if (!workflow.settings.enhance) return { status: 'skipped', detail: 'You turned off enhancement.' };
      const sources = current().filter((o) => o.kind !== 'enhanced');
      const pending = sources.filter((o) => !o.enhancement);
      for (const output of pending) {
        await enhance(output);
        emit();
      }
      const failed = pending.filter((o) => o.enhancement === 'failed').length;
      const improved = sources.filter((o) => o.enhancement === 'improved').length;
      if (failed && failed === sources.length) return { status: 'failed', optional: true, detail: 'No image could be enhanced. The originals are kept.' };
      return { detail: improved ? `Improved ${count(improved, 'image')}. The originals are kept.` : 'No changes were needed.' };
    },

    async validate_images() {
      const stage = workflow.stages.find((item) => item.id === 'validate_images');
      const limit = run.services.maxCorrections ?? getMaxCorrections();
      let corrected = 0;
      for (const first of current().filter((o) => o.kind !== 'enhanced' && !o.correctionOf)) {
        corrected += await checkAndCorrect(first, limit, (detail) => {
          stage.detail = detail;
          emit();
        });
      }
      const outputs = finalOutputs();
      const passed = outputs.filter((o) => o.validation?.status === 'passed').length;
      const note = corrected ? ` Corrected ${count(corrected, 'image')} along the way.` : '';
      return passed === outputs.length
        ? { detail: `All ${count(passed, 'image')} passed.${note}` }
        : { detail: `${passed} of ${outputs.length} passed. Look at the others before you approve them.${note}` };
    },

    async write_listing() {
      if (workflow.settings.writeListing === false) return { status: 'skipped', detail: 'You asked for images only.' };
      if (workflow.listing) return { detail: 'The draft listing from the first version is kept.' };
      try {
        const { model } = await studio.writeListing();
        return { detail: model === 'grounded-offline-builder' ? 'Built from your details, without AI text.' : 'The draft listing is ready.' };
      } catch (err) {
        if (stops(err)) throw err;
        return optionalFailure(`The draft listing could not be written: ${err.message}`);
      }
    },

    async finalise() {
      const { images } = await copyright.createReport();
      const ids = new Set(current().map((o) => o.imageId));
      const credits = new Set(images.filter((i) => ids.has(i.imageId)).flatMap((i) => i.creditLines));
      credits.forEach((line) => run.warn(`Show this credit wherever you publish the image: ${line}`));
      return { detail: 'Sources, credits and warnings are listed with the images.' };
    },
  };
}

export async function cancelWorkflow({ workflowId, services }) {
  const updated = await services.workflowStore.update(workflowId, (latest) => {
    if (['completed', 'cancelled'].includes(latest.status)) {
      throw new HttpError(409, 'This workflow has already finished.', { code: 'WORKFLOW_FINISHED' });
    }
    latest.cancelRequested = true;
    if (!hasLease(latest)) {
      latest.status = 'cancelled';
      latest.lease = null;
      latest.history.push({ at: now(), event: 'cancelled', version: latest.version });
      purgeSearchResults(latest);
    }
  });
  activeRuns.get(workflowId)?.abort();
  return toPublicWorkflow(updated);
}

/** Saves what the user approved through the AI Studio agent's product tool. Nothing is published. */
export async function approveWorkflow({ workflow, services, user, imageIds, productId, applyListing }) {
  assertIdle(workflow);
  if (imageIds.some((id) => !workflow.outputs.some((o) => o.imageId === id))) {
    throw new HttpError(400, 'Choose images from this workflow.', { code: 'IMAGE_NOT_FOUND' });
  }
  const approval = { imageIds, approvedBy: user.id, approvedAt: now(), applyListing };
  const run = createRun({ ...structuredClone(workflow), approval }, services, user);
  const tools = await connectAgent('studio', run);
  try {
    const saved = await createStudioAgent(tools).saveToProduct({ productId, imageIds, applyListing });
    const updated = await services.workflowStore.update(workflow.id, (latest) => {
      latest.approval = { ...approval, productId: saved.productId };
      latest.productId = saved.productId;
      latest.history.push({ at: now(), event: 'approved', version: latest.version, imageIds, productId: saved.productId });
      purgeSearchResults(latest);
    });
    return { workflow: toPublicWorkflow(updated), product: run.savedProduct, created: saved.created };
  } catch (err) {
    if (!(err instanceof AgentToolError)) throw err;
    throw new HttpError(err.code === 'APPROVAL_REQUIRED' ? 403 : 400, err.message, { code: err.code });
  } finally {
    await tools.close();
  }
}
