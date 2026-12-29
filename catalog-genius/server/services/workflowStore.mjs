import { HttpError } from '../httpError.mjs';
import { transaction as catalogTransaction } from '../stateStore.mjs';

/**
 * Stores one record per AI Studio workflow. `update` runs a synchronous change on the
 * latest saved copy and returns the result, so cancel requests from another
 * server instance are seen at the next save.
 */
const STATE_LIMIT = 40; // The Vercel backend keeps everything in one document.
const FINISHED = new Set(['completed', 'failed', 'cancelled']);

/** Bulk images that nobody has approved or turned down yet must survive the clean-up. */
const isDisposable = (w) => FINISHED.has(w.status) && !(w.batch && w.status === 'completed' && !w.approval && !w.batch.released);

const SEARCH_DATA_TTL_MS = 60 * 60 * 1000;

/** Used photos from earlier versions, plus the ones used in this version. */
export function listUsedSources(record) {
  const byId = new Map((record.usedSources || []).map((ref) => [ref.id, ref]));
  for (const ref of record.references) {
    if (!ref.usedInGeneration) continue;
    const { id, sourceUrl, sourceDomain, sourceType, retrievedAt, decision, decidedBy, decidedAt, assessment, rights } = ref;
    byId.set(id, { id, sourceUrl, sourceDomain, sourceType, retrievedAt, decision, decidedBy, decidedAt, assessment, ...(rights && { rights }) });
  }
  return [...byId.values()];
}

/**
 * Search results are held only while they are needed. This keeps
 * the source link and our own licence assessment for photos that were used, and drops the rest.
 */
export function purgeSearchResults(record) {
  if (record.searchDataPurged) return;
  record.usedSources = listUsedSources(record);
  record.references = [];
  record.searchDataPurged = true;
  // A run that had not generated yet needs a fresh search before it can go on.
  if (record.stages.find((s) => s.id === 'generate_images')?.status !== 'done') restartFrom(record, 'discover_references');
  if (record.status === 'awaiting_review') record.status = 'interrupted';
}

/** Marks a stage and everything after it as not done yet. */
export function restartFrom(record, stageId) {
  const start = record.stages.findIndex((s) => s.id === stageId);
  record.stages.slice(start).forEach((stage) => {
    Object.assign(stage, { status: 'pending', detail: null, startedAt: null, finishedAt: null });
  });
}

const isRunning = (record) => Boolean(record.lease && Date.parse(record.lease.expiresAt) > Date.now());
const isStale = (record) =>
  !record.searchDataPurged && !isRunning(record) && Date.now() - Date.parse(record.updatedAt) > SEARCH_DATA_TTL_MS;

/** Expired search results are never returned, even before the next save removes them. */
function fresh(record) {
  if (record && isStale(record)) purgeSearchResults(record);
  return record;
}

function applyChange(record, change) {
  if (!record) throw new HttpError(404, 'Workflow not found.');
  fresh(record);
  change(record);
  record.updatedAt = new Date().toISOString();
  return record;
}

export function createSqliteWorkflowStore(db) {
  const read = (row) => (row ? JSON.parse(row.record_json) : null);
  const get = (id) => fresh(read(db.prepare('SELECT record_json FROM studio_workflows WHERE id = ?').get(id)));
  const write = (record) => {
    db.prepare(
      `INSERT INTO studio_workflows (id, owner_user_id, product_id, status, record_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET product_id = excluded.product_id, status = excluded.status,
         record_json = excluded.record_json, updated_at = excluded.updated_at`
    ).run(
      record.id,
      record.ownerUserId,
      record.productId || null,
      record.status,
      JSON.stringify(record),
      record.createdAt,
      record.updatedAt
    );
    return record;
  };
  return {
    create: async (record) => {
      const cutoff = new Date(Date.now() - SEARCH_DATA_TTL_MS).toISOString();
      const old = db
        .prepare(
          "SELECT record_json FROM studio_workflows WHERE updated_at < ? AND record_json NOT LIKE '%\"searchDataPurged\":true%'"
        )
        .all(cutoff)
        .map(read);
      for (const item of old) {
        purgeSearchResults(item);
        write(item);
      }
      return write(record);
    },
    get: async (id) => get(id),
    listByOwner: async (ownerUserId) =>
      db
        .prepare('SELECT record_json FROM studio_workflows WHERE owner_user_id = ? ORDER BY created_at DESC LIMIT 40')
        .all(ownerUserId)
        .map(read)
        .map(fresh),
    // Synchronous from read to write, so nothing can interleave.
    update: async (id, change) => write(applyChange(get(id), change)),
  };
}

export function createStateWorkflowStore(state, transaction = catalogTransaction) {
  const list = (doc) => (Array.isArray(doc.studioWorkflows) ? doc.studioWorkflows : []);
  return {
    create: (record) =>
      transaction((latest) => {
        list(latest).forEach(fresh);
        const all = [record, ...list(latest)];
        // Drop the oldest finished runs first. Their saved images and products are kept elsewhere.
        while (all.length > STATE_LIMIT) {
          const index = all.findLastIndex(isDisposable);
          if (index <= 0) break;
          all.splice(index, 1);
        }
        latest.studioWorkflows = all;
        return structuredClone(record);
      }),
    get: async (id) => fresh(structuredClone(list(state).find((w) => w.id === id) || null)),
    listByOwner: async (ownerUserId) =>
      structuredClone(list(state).filter((w) => w.ownerUserId === ownerUserId)).map(fresh),
    update: (id, change) =>
      transaction((latest) => structuredClone(applyChange(list(latest).find((w) => w.id === id), change))),
  };
}
