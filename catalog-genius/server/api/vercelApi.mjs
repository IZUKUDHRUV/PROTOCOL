import { ensurePlatformState } from '../platformEngine.mjs';
import { createStateBatchStore } from '../services/batchStore.mjs';
import { createMemoryCounters, createRedisCounters } from '../loginLimiter.mjs';
import { createDocuments, getRedisCommand, openState, transaction } from '../stateStore.mjs';
import { createStudioGeminiService } from '../studioGemini.mjs';
import { createStudioMediaStorage } from '../studioMedia.mjs';
import { createPublicApi } from './publicApi.mjs';
import { createStateServices } from './stateServices.mjs';

export const JOBS_TOPIC = 'catalog-jobs';
const memoryCounters = createMemoryCounters();

/** Hands a job to Vercel Queues, which calls api/queues/jobs.mjs in a run of its own. */
async function sendToQueue({ workspaceId, jobId, run }, { delaySeconds = 0 } = {}) {
  const { send } = await import('@vercel/queue');
  await send(JOBS_TOPIC, { workspaceId, jobId }, {
    idempotencyKey: `${jobId}:${run}:${Math.floor(Date.now() / 20_000)}`, // Two starts at once are one message.
    ...(delaySeconds && { delaySeconds }),
  });
}

const openQueueCheck = () => createDocuments().open('api-queue-check', () => ({ sentAt: null, ranAt: null }));

/** Sends an empty message through the real queue, at most once a minute, and says when the worker last ran one. */
export async function checkQueue() {
  if (!process.env.VERCEL) return { runner: 'in-process' };
  const doc = openQueueCheck();
  const { state } = await doc.openState();
  let error = null;
  if (!state.sentAt || Date.now() - Date.parse(state.sentAt) > 60_000) {
    await doc.transaction((latest) => {
      latest.sentAt = new Date().toISOString();
    });
    try {
      const { send } = await import('@vercel/queue');
      await send(JOBS_TOPIC, { check: true });
    } catch (err) {
      console.error('api.queue check failed:', err instanceof Error ? err.message : err);
      error = 'The queue did not accept a message.';
    }
  }
  const latest = (await doc.openState()).state;
  return { runner: 'vercel-queues', lastCheckSentAt: latest.sentAt, lastCheckRanAt: latest.ranAt, error };
}

/** What the worker does with one message. */
export async function handleQueueMessage(message) {
  if (message?.check) {
    await openQueueCheck().transaction((latest) => {
      latest.ranAt = new Date().toISOString();
    });
    return;
  }
  await createVercelApi().runJob(message);
}

/** The public API on the Vercel backend, for the website function and for the queue worker. */
export function createVercelApi({ getSessionUser, ...options } = {}) {
  const command = getRedisCommand();
  const mediaStorage = options.mediaStorage || createStudioMediaStorage();
  const geminiService = options.geminiService || createStudioGeminiService();
  return createPublicApi({
    documents: createDocuments(),
    counters: command ? createRedisCounters(command, memoryCounters) : memoryCounters,
    mediaStorage,
    geminiService,
    getSessionUser: getSessionUser || (async () => null),
    async getUser(id) {
      const user = (await openState()).state.users.find((u) => u.id === id);
      return user ? { id: user.id, username: user.username, displayName: user.displayName, role: user.role } : null;
    },
    getPlatform: async () => ensurePlatformState((await openState()).state),
    async openLive(user) {
      const { state, commit } = await openState();
      return createStateServices({ state, commit, transaction, user, mediaStorage, geminiService, sendsEmail: true, batchStore: createStateBatchStore() });
    },
    dispatch: process.env.VERCEL ? sendToQueue : null,
  });
}
