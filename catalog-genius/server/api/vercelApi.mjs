import { createMemoryCounters, createRedisCounters } from '../loginLimiter.mjs';
import { createDocuments, getRedisCommand, openState, transaction } from '../stateStore.mjs';
import { createStudioGeminiService } from '../studioGemini.mjs';
import { createStudioMediaStorage } from '../studioMedia.mjs';
import { createPublicApi } from './publicApi.mjs';
import { createStateServices } from './stateServices.mjs';

export const JOBS_TOPIC = 'catalog-jobs';
const memoryCounters = createMemoryCounters();

/** Hands a job to Vercel Queues, which calls api/queues/jobs.mjs in a run of its own. */
async function sendToQueue({ workspaceId, jobId, attempt }) {
  const { send } = await import('@vercel/queue');
  await send(JOBS_TOPIC, { workspaceId, jobId }, { idempotencyKey: `${jobId}:${attempt}:${Math.floor(Date.now() / 20_000)}` });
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
    async openLive(user) {
      const { state, commit } = await openState();
      return createStateServices({ state, commit, transaction, user, mediaStorage, geminiService, sendsEmail: true });
    },
    dispatch: process.env.VERCEL ? sendToQueue : null,
  });
}
