import crypto from 'node:crypto';
import { HttpError } from '../httpError.mjs';

/**
 * Work that takes longer than a request. A job is saved before its ID is returned, a worker runs
 * it, and progress lives in the record the job points to (an AI Studio workflow or a bulk batch).
 * On Vercel the worker is started by Vercel Queues. If a start or a worker is lost, the next
 * status request notices and starts it again, so a job never depends on one server staying up.
 */
const KEEP_JOBS = 100;
const LEASE_MS = 320_000; // Longer than a Vercel function may run.
const RESTART_AFTER_MS = 30_000;
const MAX_ATTEMPTS = 25;
const DONE = new Set(['succeeded', 'failed', 'cancelled']);
const WAITS_FOR_PERSON = new Set(['needs_review', 'paused']);

const now = () => new Date().toISOString();
const isLeased = (job) => Boolean(job.leaseUntil && Date.parse(job.leaseUntil) > Date.now());

export function createJobs({ documents, dispatch, refund = async () => {} }) {
  const open = (workspaceId) => documents.open(`api-jobs:${workspaceId}`, () => ({ jobs: [], requests: {} }));

  async function start(job, delaySeconds = 0) {
    try {
      await dispatch({ workspaceId: job.workspaceId, jobId: job.id, run: job.runs || 0 }, { delaySeconds });
    } catch (err) {
      // The job is saved. A status request will start it.
      console.error('api.job could not be queued', job.id, err instanceof Error ? err.message : err);
    }
  }

  const change = (workspaceId, id, fn) =>
    open(workspaceId).transaction((doc) => {
      const job = doc.jobs.find((j) => j.id === id);
      if (!job) throw new HttpError(404, 'Job not found.', { code: 'JOB_NOT_FOUND' });
      const result = fn(job);
      job.updatedAt = now();
      return result === undefined ? structuredClone(job) : result;
    });

  return {
    async create({ workspaceId, userId, keyId, type, target, credits }) {
      const job = {
        id: `job_${crypto.randomBytes(10).toString('hex')}`,
        workspaceId, userId, keyId, type, target, credits,
        status: 'queued',
        error: null,
        cancelRequested: false,
        attempts: 0,
        runs: 0,
        leaseUntil: null,
        createdAt: now(),
        updatedAt: now(),
      };
      await open(workspaceId).transaction((doc) => {
        doc.jobs.unshift(job);
        while (doc.jobs.length > KEEP_JOBS) {
          const oldest = doc.jobs.findLastIndex((j) => DONE.has(j.status));
          if (oldest < 1) throw new HttpError(429, 'Too many jobs are waiting. Wait for some to finish.', { code: 'TOO_MANY_JOBS', headers: { 'Retry-After': '60' } });
          doc.jobs.splice(oldest, 1);
        }
      });
      await start(job);
      return job;
    },

    async get(workspaceId, id) {
      const job = (await open(workspaceId).openState()).state.jobs.find((j) => j.id === id);
      if (!job) throw new HttpError(404, 'Job not found.', { code: 'JOB_NOT_FOUND' });
      const waiting = ['queued', 'running'].includes(job.status) && !isLeased(job);
      if (waiting && Date.now() - Date.parse(job.updatedAt) > RESTART_AFTER_MS) {
        await start(await change(workspaceId, id, () => undefined)); // Saving the time first stops every poll from starting it.
      }
      return job;
    },

    list: async (workspaceId) => (await open(workspaceId).openState()).state.jobs,

    /**
     * Runs the job if nobody else is. `execute` returns { status, error?, creditsUsed? }. "interrupted" means it goes
     * on in a new run, after `delaySeconds`; with `progressed` the count of attempts starts again.
     */
    async run({ workspaceId, jobId }, execute) {
      const job = await change(workspaceId, jobId, (latest) => {
        if (DONE.has(latest.status) || WAITS_FOR_PERSON.has(latest.status) || isLeased(latest)) return null;
        latest.attempts += 1;
        latest.runs = (latest.runs || 0) + 1;
        Object.assign(latest, { status: 'running', leaseUntil: new Date(Date.now() + LEASE_MS).toISOString() });
        return undefined;
      });
      if (!job) return null;
      let outcome;
      if (job.attempts > MAX_ATTEMPTS) {
        outcome = { status: 'failed', error: { code: 'TOO_MANY_ATTEMPTS', message: 'The job did not finish after many attempts.' } };
      } else {
        try {
          outcome = await execute(job);
        } catch (err) {
          const known = Number.isInteger(err?.statusCode);
          if (!known) console.error('api.job failed', jobId, err);
          outcome = {
            status: 'failed',
            error: { code: (known && err.code) || 'JOB_FAILED', message: known ? err.message : 'The job stopped because of a server error.' },
          };
        }
      }
      const again = outcome.status === 'interrupted';
      const saved = await change(workspaceId, jobId, (latest) => {
        const next = latest.cancelRequested ? 'cancelled' : 'queued';
        Object.assign(latest, { status: again ? next : outcome.status, error: outcome.error || null, leaseUntil: null });
        if (outcome.progressed) latest.attempts = 0;
      });
      if (saved.status === 'queued') await start(saved, outcome.delaySeconds);
      else if (saved.status === 'failed') await this.settle(workspaceId, jobId, { creditsUsed: outcome.creditsUsed ?? 0 });
      else if (outcome.creditsUsed !== undefined) await this.settle(workspaceId, jobId, { creditsUsed: outcome.creditsUsed });
      return saved;
    },

    /** Marks a job as cancelled. One that is running now ends at its next step. */
    async requestCancel(workspaceId, id) {
      let neverRan = false;
      const job = await change(workspaceId, id, (latest) => {
        if (DONE.has(latest.status)) throw new HttpError(409, `This job has already ended (${latest.status}).`, { code: 'JOB_FINISHED' });
        latest.cancelRequested = true;
        neverRan = !latest.runs;
        if (!isLeased(latest)) latest.status = 'cancelled';
      });
      if (neverRan) await this.settle(workspaceId, id, { creditsUsed: 0 });
      return job;
    },

    /** Gives back the credits that were taken but not used. A second call finds nothing left to give back. */
    async settle(workspaceId, id, { creditsUsed, status }) {
      let unused = 0;
      const job = await change(workspaceId, id, (latest) => {
        unused = Math.max(0, latest.credits - creditsUsed);
        latest.credits -= unused;
        if (status) latest.status = status;
      });
      if (unused) await refund(job, unused);
      return job;
    },

    /** Saves results in the job record itself, for jobs that keep no record elsewhere. */
    saveTarget: (workspaceId, id, fn) => change(workspaceId, id, (job) => fn(job.target)),

    /** Lets a finished or waiting job go on, for example after failed rows are reset. */
    async resume(workspaceId, id, { credits = 0 } = {}) {
      const job = await change(workspaceId, id, (latest) => {
        if (isLeased(latest)) throw new HttpError(409, 'This job is still running.', { code: 'JOB_RUNNING' });
        Object.assign(latest, { status: 'queued', error: null, cancelRequested: false, attempts: 0, credits: latest.credits + credits });
      });
      await start(job);
      return job;
    },

    /**
     * Runs `work` once per idempotency key. A repeat with the same input gets the first result;
     * a repeat with other input is refused.
     */
    async once(workspaceId, { key, operation, input }, work) {
      if (!key) return { result: await work(), replayed: false };
      const name = `${operation}:${key}`;
      const inputHash = crypto.createHash('sha256').update(JSON.stringify(input)).digest('hex');
      const doc = open(workspaceId);
      const earlier = await doc.transaction((latest) => {
        const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
        for (const [k, r] of Object.entries(latest.requests)) if (Date.parse(r.at) < dayAgo) delete latest.requests[k];
        const found = latest.requests[name];
        // A claim whose server died is free again after a while.
        const stale = found && !found.done && Date.now() - Date.parse(found.at) > LEASE_MS;
        if (found && !stale) return structuredClone(found);
        latest.requests[name] = { at: now(), inputHash, done: false };
        return null;
      });
      if (earlier) {
        if (earlier.inputHash !== inputHash) {
          throw new HttpError(409, 'This idempotency key was already used with different input. Use a new key.', { code: 'IDEMPOTENCY_KEY_REUSED' });
        }
        if (!earlier.done) {
          throw new HttpError(409, 'The first request with this idempotency key is still running.', { code: 'IDEMPOTENCY_IN_PROGRESS', headers: { 'Retry-After': '5' } });
        }
        return { result: earlier.result, replayed: true };
      }
      try {
        const result = await work();
        await doc.transaction((latest) => {
          latest.requests[name] = { at: now(), inputHash, done: true, result };
        });
        return { result, replayed: false };
      } catch (err) {
        await doc.transaction((latest) => {
          delete latest.requests[name];
        }).catch(() => {});
        throw err;
      }
    },
  };
}
