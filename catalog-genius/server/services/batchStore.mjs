import { HttpError } from '../httpError.mjs';
import { ensurePlatformState } from '../platformEngine.mjs';
import * as sharedDocument from '../stateStore.mjs';

/**
 * Stores one record per Bulk AI Studio batch. `update` runs a synchronous change on the latest
 * saved copy together with the credit balance, so a product is never finished without being
 * charged, or charged twice.
 */
const STATE_LIMIT = 10; // The Vercel backend keeps everything in one document.
const OPEN = new Set(['waiting', 'running', 'needs_review']);
const isOpen = (batch) => batch.items.some((item) => OPEN.has(item.status));

function applyChange(batch, change, platform) {
  if (!batch) throw new HttpError(404, 'Batch not found.');
  change(batch, platform);
  batch.updatedAt = new Date().toISOString();
  return batch;
}

export function createSqliteBatchStore(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS bulk_batches (
      id TEXT PRIMARY KEY,
      owner_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      record_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_bulk_batches_owner ON bulk_batches (owner_user_id, created_at);
    CREATE TABLE IF NOT EXISTS platform_state (key TEXT PRIMARY KEY, value_json TEXT);
  `);
  const read = (row) => (row ? JSON.parse(row.record_json) : null);
  const get = (id) => read(db.prepare('SELECT record_json FROM bulk_batches WHERE id = ?').get(id));
  const list = (ownerUserId) =>
    db.prepare('SELECT record_json FROM bulk_batches WHERE owner_user_id = ? ORDER BY created_at DESC, rowid DESC').all(ownerUserId).map(read);
  const write = (batch) =>
    db
      .prepare(
        `INSERT INTO bulk_batches (id, owner_user_id, record_json, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET record_json = excluded.record_json`
      )
      .run(batch.id, batch.ownerUserId, JSON.stringify(batch), batch.createdAt);
  const withPlatform = (work) => {
    const row = db.prepare("SELECT value_json FROM platform_state WHERE key = 'main'").get();
    const platform = ensurePlatformState({ platform: row ? JSON.parse(row.value_json) : {} });
    db.exec('BEGIN IMMEDIATE');
    try {
      const batch = work(platform);
      write(batch);
      db.prepare("INSERT OR REPLACE INTO platform_state (key, value_json) VALUES ('main', ?)").run(JSON.stringify(platform));
      db.exec('COMMIT');
      return batch;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  };
  return {
    // Synchronous from read to write, so nothing can interleave.
    create: async (ownerUserId, build) => withPlatform((platform) => build(list(ownerUserId), platform)),
    get: async (id) => get(id),
    listByOwner: async (ownerUserId) => list(ownerUserId).slice(0, STATE_LIMIT),
    update: async (id, change) => withPlatform((platform) => applyChange(get(id), change, platform)),
    credits: async () => {
      const row = db.prepare("SELECT value_json FROM platform_state WHERE key = 'main'").get();
      return ensurePlatformState({ platform: row ? JSON.parse(row.value_json) : {} }).billing.remainingCredits;
    },
  };
}

/** `document` holds the state: the shared one, or one customer's own. */
export function createStateBatchStore({ openState, transaction } = sharedDocument) {
  const list = (doc) => (Array.isArray(doc.bulkBatches) ? doc.bulkBatches : []);
  // Read again each time: a run outlives the copy that its request started with.
  const latest = async () => (await openState()).state;
  return {
    create: (ownerUserId, build) =>
      transaction((doc) => {
        const all = list(doc);
        const batch = build(all.filter((b) => b.ownerUserId === ownerUserId), ensurePlatformState(doc));
        all.unshift(batch);
        // Drop the oldest finished batches. Their products are kept elsewhere.
        while (all.length > STATE_LIMIT) {
          const index = all.findLastIndex((b) => !isOpen(b));
          if (index <= 0) break;
          all.splice(index, 1);
        }
        doc.bulkBatches = all;
        return structuredClone(batch);
      }),
    get: async (id) => list(await latest()).find((b) => b.id === id) || null,
    listByOwner: async (ownerUserId) => list(await latest()).filter((b) => b.ownerUserId === ownerUserId),
    update: (id, change) =>
      transaction((doc) => structuredClone(applyChange(list(doc).find((b) => b.id === id), change, ensurePlatformState(doc)))),
    credits: async () => ensurePlatformState(await latest()).billing.remainingCredits,
  };
}
