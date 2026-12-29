import { HttpError } from './httpError.mjs';
import {
  addBatchPhoto, approveBatchImages, cancelBatch, createBatch, discardBatchImages, getBatch, getMaxRunning, listBatches, resumeBatch, retryBatchItem,
  runBatchItem, setDuplicateAction,
} from './services/bulkBatches.mjs';
import { createWorkflowServices, enforceRateLimit, scopeStudioStore, streamProgress } from './studioWorkflowRoutes.mjs';

const BASE = '/api/admin/bulk-batches';
const MAX_ROWS_BODY = 4 * 1024 * 1024;

/** Bulk AI Studio for the admin screen. The rules are in services/bulkBatches.mjs. */
export async function handleBulkBatchRoute({ method, pathName, req, res, user, readBody, sendJson, services: given }) {
  if (pathName !== BASE && !pathName.startsWith(`${BASE}/`)) return false;
  if (user?.role !== 'admin') throw new HttpError(403, 'Admin authentication required.');
  const services = createWorkflowServices({ ...given, studioStore: scopeStudioStore(given.studioStore, user) });
  const context = { user, services };

  if (pathName === BASE) {
    if (method === 'GET') {
      sendJson(res, 200, {
        batches: await listBatches(context),
        remainingCredits: await services.batchStore.credits(),
        searchConfigured: services.referenceResearch.isConfigured(),
        maxRunning: getMaxRunning(),
      });
      return true;
    }
    if (method !== 'POST') throw new HttpError(405, 'Method not allowed.');
    const { rows, settings } = (await readBody(req, MAX_ROWS_BODY)) || {};
    sendJson(res, 201, { batch: await createBatch({ rows, settings, ...context }) });
    return true;
  }

  const [batchId, ...rest] = pathName.slice(BASE.length + 1).split('/');
  const reply = async (work) => {
    const batch = await work;
    sendJson(res, 200, { batch, remainingCredits: await services.batchStore.credits() });
    return true;
  };
  if (rest.length === 0 && method === 'GET') return reply(getBatch({ batchId, ...context }));
  if (method !== 'POST') throw new HttpError(405, 'Method not allowed.');

  if (rest[0] === 'items' && /^\d+$/.test(rest[1] || '')) {
    const item = { batchId, index: Number(rest[1]), ...context };
    if (rest[2] === 'run') {
      await streamProgress({
        res,
        name: `${batchId}/${item.index}`,
        run: async (send) => {
          enforceRateLimit(user, 'bulk_run');
          return { ...(await runBatchItem({ ...item, onUpdate: (update) => send('item', update) })), remainingCredits: await services.batchStore.credits() };
        },
      });
      return true;
    }
    if (rest[2] === 'discard') return reply(discardBatchImages(item));
    const body = (await readBody(req)) || {};
    if (rest[2] === 'photos') {
      const { key, dataUrl, mimeType, fileName, rights } = body;
      sendJson(res, 201, { item: await addBatchPhoto({ ...item, key: String(key || ''), photo: { dataUrl, mimeType, fileName, rights } }) });
      return true;
    }
    if (rest[2] === 'retry') {
      const { changes, photos, withoutMissingPhotos } = body;
      return reply(retryBatchItem({ ...item, changes: changes || {}, photos, withoutMissingPhotos: withoutMissingPhotos === true }));
    }
    if (rest[2] === 'repeat') return reply(setDuplicateAction({ ...item, action: body.action }));
  }
  if (rest[0] === 'cancel') return reply(cancelBatch({ batchId, ...context }));
  const body = (await readBody(req)) || {};
  if (rest[0] === 'resume') return reply(resumeBatch({ batchId, withoutAi: body.withoutAi === true, ...context }));
  if (rest[0] === 'approve') {
    sendJson(res, 200, await approveBatchImages({ batchId, selections: body.selections, ...context }));
    return true;
  }
  throw new HttpError(404, 'Not found.');
}
