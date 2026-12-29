import type { Batch, BatchItem, BatchSettings, BulkDraftItem, DuplicateAction } from '../types/bulk';
import type { RightsConfirmation } from '../types/catalog';
import { getStoredToken, request } from './client';

const BASE = '/api/admin/bulk-batches';
type PhotoSlot = { key: string; name: string };
type Reply = { batch: Batch; remainingCredits: number };
export interface RunResult {
  item: BatchItem;
  ran: boolean;
  pause?: Batch['pause'];
  retryAfterSec?: number;
  remainingCredits: number;
}

const post = <T>(path: string, body: unknown = {}) => request<T>(`${BASE}${path}`, { method: 'POST', body: JSON.stringify(body) });

export const bulkBatches = {
  list: () => request<{ batches: Batch[]; remainingCredits: number; searchConfigured: boolean; maxRunning: number }>(BASE),
  get: (id: string) => request<Reply>(`${BASE}/${id}`),
  create: async (rows: Array<BulkDraftItem & { photos: PhotoSlot[] }>, settings: BatchSettings) =>
    (await post<{ batch: Batch }>('', { rows, settings })).batch,
  addPhoto: (id: string, index: number, photo: { key: string; dataUrl: string; mimeType: string; fileName: string; rights: RightsConfirmation }) =>
    post(`/${id}/items/${index}/photos`, photo),
  retry: (id: string, index: number, input: { changes?: Partial<BulkDraftItem>; photos?: PhotoSlot[]; withoutMissingPhotos?: boolean }) =>
    post<Reply>(`/${id}/items/${index}/retry`, input),
  setRepeat: (id: string, index: number, action: DuplicateAction) => post<Reply>(`/${id}/items/${index}/repeat`, { action }),
  discardImages: (id: string, index: number) => post<Reply>(`/${id}/items/${index}/discard`),
  cancel: (id: string) => post<Reply>(`/${id}/cancel`),
  resume: (id: string, withoutAi = false) => post<Reply>(`/${id}/resume`, { withoutAi }),
  approve: (id: string, selections: Array<{ index: number; imageIds: string[] }>) =>
    post<{ results: Array<{ index: number; ok: boolean; error?: string }>; batch: Batch }>(`/${id}/approve`, { selections }),
};

export class RunRefused extends Error {
  constructor(message: string, readonly status: number, readonly code: string | undefined, readonly retryAfterSec: number) {
    super(message);
  }
}

/** Runs one product and reports its real progress. Resolves with null if the connection broke off. */
export async function runBatchItem(id: string, index: number, onUpdate: (item: BatchItem) => void): Promise<RunResult | null> {
  const token = getStoredToken();
  let res: Response;
  try {
    res = await fetch(`${BASE}/${id}/items/${index}/run`, {
      method: 'POST',
      credentials: 'include',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  } catch {
    return null;
  }
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new RunRefused(data.error || `The product could not start (${res.status}).`, res.status, data.code, Number(res.headers.get('Retry-After')) || 10);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return null;
      const blocks = (buffer + value).split('\n\n');
      buffer = blocks.pop() || '';
      for (const block of blocks) {
        const match = /^event: (\w+)\ndata: (.*)$/s.exec(block);
        if (match?.[1] === 'item') onUpdate(JSON.parse(match[2]) as BatchItem);
        if (match?.[1] === 'end') return JSON.parse(match[2]) as RunResult;
        if (match?.[1] === 'error') return null;
      }
    }
  } catch {
    return null;
  }
}
