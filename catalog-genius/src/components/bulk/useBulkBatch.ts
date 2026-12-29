import { useCallback, useEffect, useRef, useState } from 'react';
import { MAX_RUNNING } from '../../../shared/bulkRows.mjs';
import { api } from '../../api/client';
import { bulkBatches, runBatchItem, RunRefused } from '../../api/bulkBatches';
import type { Batch, BatchItem, BatchSettings, BulkDraftItem, DuplicateAction, QueuedPhoto, QueuedRow } from '../../types/bulk';
import type { ProductListing, RightsConfirmation } from '../../types/catalog';
import { prepareUpload } from '../../utils/prepareUpload';

const POLL_MS = 8000;
const MAX_CONTINUES = 6;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const messageOf = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

const withItem = (batch: Batch, item: BatchItem): Batch => {
  const items = batch.items.map((i) => (i.index === item.index ? { ...i, ...item } : i));
  const counts = { waiting: 0, running: 0, needs_review: 0, done: 0, failed: 0, skipped: 0, cancelled: 0 };
  items.forEach((i) => {
    counts[i.status] += 1;
  });
  return { ...batch, items, counts, researchPages: items.reduce((sum, i) => sum + (i.research?.pages || 0), 0), imageModelCalls: items.reduce((sum, i) => sum + i.providerCalls.total, 0), credits: items.reduce((sum, i) => sum + i.credits, 0) };
};

/** The newest batch: its saved state on the server, and the loop that runs its products while this page is open. */
export function useBulkBatch({ onProductUpdated, onToast }: { onProductUpdated: (p: ProductListing) => void; onToast: (msg: string) => void }) {
  const [batch, setBatch] = useState<Batch | null>(null);
  /** Other batches whose images still wait for a decision. */
  const [toReview, setToReview] = useState<Batch[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [credits, setCredits] = useState<number | null>(null);
  const [searchConfigured, setSearchConfigured] = useState(false);
  const maxRunning = useRef(MAX_RUNNING);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [looping, setLooping] = useState(false);
  const [busy, setBusy] = useState(false);
  const latest = useRef<Batch | null>(null);
  const loop = useRef<symbol | null>(null);
  const photos = useRef(new Map<string, { list: QueuedPhoto[]; rights: RightsConfirmation | null }>());

  const show = useCallback((next: Batch | null) => {
    latest.current = next;
    setBatch(next);
  }, []);
  const showItem = useCallback((batchId: string, item: BatchItem) => {
    if (latest.current?.id === batchId) show(withItem(latest.current, item));
  }, [show]);

  const loadList = useCallback(async () => {
    const res = await bulkBatches.list();
    setToReview(res.batches.filter((b) => b.counts.needs_review > 0));
    return res;
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await loadList();
      setCredits(res.remainingCredits);
      setSearchConfigured(res.searchConfigured);
      maxRunning.current = res.maxRunning;
      show(res.batches[0] ? (await bulkBatches.get(res.batches[0].id)).batch : null);
      setLoadError(null);
    } catch (err) {
      setLoadError(messageOf(err, 'Your last batch could not be loaded.'));
    } finally {
      setLoaded(true);
    }
  }, [show, loadList]);

  useEffect(() => {
    load();
    return () => {
      loop.current = null; // Leaving the page stops new products from starting. What is saved can be continued.
    };
  }, [load]);

  /** The product list belongs to the page, so it has to hear about what the server saved. */
  const refreshProducts = useCallback(async (ids: Set<string>) => {
    if (ids.size === 0) return;
    const all = await api.listProducts().catch(() => [] as ProductListing[]);
    all.filter((p) => ids.has(p.id)).reverse().forEach(onProductUpdated);
  }, [onProductUpdated]);

  const refresh = async (id: string) => {
    const res = await bulkBatches.get(id);
    setCredits(res.remainingCredits);
    if (latest.current?.id === id) show(res.batch);
    return res.batch;
  };

  /** Runs what is left, two products at a time, and stops when the batch pauses, is cancelled or has nothing left. */
  const runLeft = async (id: string) => {
    if (loop.current) return;
    const mine = Symbol(id);
    loop.current = mine;
    setLooping(true);
    const taken = new Set<number>();
    const continues = new Map<number, number>();
    const open = () => loop.current === mine && latest.current?.id === id && latest.current.status === 'running';
    const next = () =>
      latest.current?.items.find((item) => {
        if (item.status !== 'waiting' || taken.has(item.index) || (continues.get(item.index) || 0) >= MAX_CONTINUES) return false;
        const earlier = item.earlierRow === null ? null : latest.current?.items[item.earlierRow];
        return !earlier || !['waiting', 'running'].includes(earlier.status);
      });

    const worker = async () => {
      while (open()) {
        const item = next();
        if (!item) {
          if (taken.size > 0) await wait(500); // A later row may be waiting for the one that runs now.
          else if (latest.current?.items.some((i) => i.status === 'running')) {
            // Started before the page was reloaded, and still going on the server.
            await wait(POLL_MS);
            await refresh(id).catch(() => null);
          } else return;
          continue;
        }
        taken.add(item.index);
        try {
          const result = await runBatchItem(id, item.index, (update) => showItem(id, update));
          if (result) {
            setCredits(result.remainingCredits);
            showItem(id, result.item);
            if (result.pause) await refresh(id);
            if (result.item.status === 'waiting' && !result.pause) {
              continues.set(item.index, (continues.get(item.index) || 0) + 1);
              if (result.retryAfterSec) await wait(result.retryAfterSec * 1000);
            }
          } else {
            // The connection broke off, but the server may still be working on this product.
            continues.set(item.index, (continues.get(item.index) || 0) + 1);
            do await wait(POLL_MS);
            while (open() && (await refresh(id).catch(() => latest.current))?.items[item.index].status === 'running');
          }
        } catch (err) {
          if (err instanceof RunRefused && err.status === 429) await wait(err.retryAfterSec * 1000);
          else {
            const fresh = await refresh(id).catch(() => null);
            if (!fresh || fresh.status === 'running') {
              onToast(messageOf(err, 'The batch stopped.'));
              if (loop.current === mine) loop.current = null;
            }
          }
        } finally {
          taken.delete(item.index);
        }
      }
    };
    await Promise.all(Array.from({ length: maxRunning.current }, worker));
    if (loop.current === mine) loop.current = null;
    setLooping(false);
    const final = await refresh(id).catch(() => null);
    await loadList().catch(() => null);
    await refreshProducts(new Set(final?.items.flatMap((i) => i.productId || [])));
  };

  const sendPhotos = async (id: string, index: number, list: QueuedPhoto[], rights: RightsConfirmation | null) => {
    if (!rights) return;
    for (const photo of list) {
      setUploading(`Uploading ${photo.name}`);
      try {
        // One photo per request, because Vercel refuses large ones.
        const ready = await prepareUpload(photo.file, ['image/gif', 'image/bmp']);
        await bulkBatches.addPhoto(id, index, { key: photo.key, ...ready, rights });
      } catch (err) {
        onToast(`${photo.name} was not uploaded: ${messageOf(err, 'unknown error')}`); // Its row then fails and names the photo.
      }
    }
  };

  const guarded = async (work: () => Promise<void>, fallback: string) => {
    setBusy(true);
    try {
      await work();
      return true;
    } catch (err) {
      onToast(messageOf(err, fallback));
      return false;
    } finally {
      setUploading(null);
      setBusy(false);
    }
  };

  const slots = (list: QueuedPhoto[]) => list.map(({ key, name }) => ({ key, name }));

  const start = async (rows: QueuedRow[], settings: BatchSettings, rights: RightsConfirmation | null) => {
    let id = '';
    const ok = await guarded(async () => {
      const made = await bulkBatches.create(rows.map(({ row, photos: list }) => ({ ...row, photos: slots(list) })), settings);
      id = made.id;
      photos.current.clear();
      rows.forEach(({ photos: list }, i) => {
        if (list.length) photos.current.set(`${id}:${i}`, { list, rights });
      });
      show(made);
      for (const item of made.items) {
        if (item.status === 'waiting') await sendPhotos(id, item.index, rows[item.index].photos, rights);
      }
    }, 'The batch could not start.');
    if (id) runLeft(id);
    return ok || Boolean(id);
  };

  /** Runs an action whose answer is the new state of the batch, then goes on with what it left waiting. */
  const act = (work: (id: string) => Promise<{ batch: Batch; remainingCredits?: number }>, goOn: boolean) => {
    const id = latest.current?.id;
    if (!id) return Promise.resolve(false);
    return guarded(async () => {
      const res = await work(id);
      if (res.remainingCredits !== undefined) setCredits(res.remainingCredits);
      show(res.batch);
    }, 'That did not work. Try again.').then((ok) => {
      if (ok && goOn) runLeft(id);
      return ok;
    });
  };

  const retry = (item: BatchItem, changes: Partial<BulkDraftItem>, extra: { photos?: QueuedPhoto[]; rights?: RightsConfirmation | null; withoutMissingPhotos?: boolean }) =>
    act(async (id) => {
      const kept = photos.current.get(`${id}:${item.index}`);
      const missing = item.photos.filter((p) => !p.uploaded);
      const again = extra.withoutMissingPhotos ? [] : (kept?.list || []).filter((p) => missing.some((m) => m.key === p.key));
      const list = [...again, ...(extra.photos || [])];
      const res = await bulkBatches.retry(id, item.index, {
        changes,
        ...(list.length && { photos: slots(list) }),
        withoutMissingPhotos: extra.withoutMissingPhotos,
      });
      await sendPhotos(id, item.index, again, kept?.rights || null);
      await sendPhotos(id, item.index, extra.photos || [], extra.rights || null);
      return res;
    }, true);

  const approve = async (selections: Array<{ index: number; imageIds: string[] }>) => {
    const ids = new Set(selections.flatMap(({ index }) => latest.current?.items[index].productId || []));
    const ok = await act(async (id) => {
      const { results, batch: next } = await bulkBatches.approve(id, selections);
      const failed = results.filter((r) => !r.ok);
      onToast(
        failed.length
          ? `Saved images to ${results.length - failed.length} of ${results.length} products. ${failed[0].error}`
          : `Saved the chosen images to ${results.length} ${results.length === 1 ? 'product' : 'products'}. Nothing was published.`
      );
      return { batch: next };
    }, false);
    await refreshProducts(ids);
    return ok;
  };

  const open = (id: string) =>
    guarded(async () => {
      const res = await bulkBatches.get(id);
      show(res.batch);
      await loadList();
    }, 'That batch could not be opened.');

  return {
    batch, loaded, open, toReview: toReview.filter((b) => b.id !== batch?.id), credits, searchConfigured, loadError, uploading, looping, busy, start, retry, approve,
    hasPhotos: (index: number) => photos.current.has(`${latest.current?.id}:${index}`),
    goOn: () => latest.current && runLeft(latest.current.id),
    resume: (withoutAi: boolean) => act((id) => bulkBatches.resume(id, withoutAi), true),
    cancel: () => act((id) => bulkBatches.cancel(id), false),
    discard: (index: number) => act((id) => bulkBatches.discardImages(id, index), false),
    setRepeat: (index: number, action: DuplicateAction) => act((id) => bulkBatches.setRepeat(id, index, action), true),
  };
}
