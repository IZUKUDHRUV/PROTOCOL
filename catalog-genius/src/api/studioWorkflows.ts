import type { ProductListing, RightsConfirmation, StudioProductInfo, StudioViewType } from '../types/catalog';
import type { StudioWorkflow, WorkflowSettings, WorkflowSummary } from '../types/studioWorkflow';
import { getStoredToken, request } from './client';

const BASE = '/api/studio/workflows';
const POLL_MS = 10_000;
const MAX_AUTO_RESUMES = 4;

const post = <T>(path: string, body: unknown = {}) =>
  request<T>(`${BASE}${path}`, { method: 'POST', body: JSON.stringify(body) });

export const studioWorkflows = {
  list: () => request<{ searchConfigured: boolean; workflows: WorkflowSummary[] }>(BASE),
  get: async (id: string) => (await request<{ workflow: StudioWorkflow }>(`${BASE}/${id}`)).workflow,
  create: async (input: {
    productId: string | null;
    productInfo: Partial<StudioProductInfo>;
    /** Reviewed text that goes to the product as it is. */
    copy?: object;
    instructions: string;
    referenceUrls?: string[];
    settings: Partial<WorkflowSettings>;
  }) => (await post<{ workflow: StudioWorkflow }>('', input)).workflow,
  cancel: async (id: string) => (await post<{ workflow: StudioWorkflow }>(`/${id}/cancel`)).workflow,
  reviewReferences: async (id: string, approvedIds: string[], rights: RightsConfirmation | null) =>
    (await post<{ workflow: StudioWorkflow }>(`/${id}/references/review`, {
      approvedIds,
      confirmRights: Boolean(rights),
      rights,
    })).workflow,
  regenerate: async (id: string, input: { prompt?: string; views?: StudioViewType[] }) =>
    (await post<{ workflow: StudioWorkflow }>(`/${id}/regenerate`, input)).workflow,
  enhanceImage: async (id: string, imageId: string, instruction: string) =>
    (await post<{ workflow: StudioWorkflow }>(`/${id}/images/${encodeURIComponent(imageId)}/enhance`, { instruction }))
      .workflow,
  approve: (id: string, input: { imageIds: string[]; productId: string | null; applyListing: boolean }) =>
    post<{ workflow: StudioWorkflow; product: ProductListing; created: boolean }>(`/${id}/approve`, input),
};

/** Reads one streamed run. Resolves with the last state, or null if the stream broke off. */
async function streamRun(id: string, onUpdate: (w: StudioWorkflow) => void, signal: AbortSignal) {
  const token = getStoredToken();
  const res = await fetch(`${BASE}/${id}/run`, {
    method: 'POST',
    credentials: 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal,
  });
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `The run could not start (${res.status}).`);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  let latest: StudioWorkflow | null = null;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return null;
      const blocks = (buffer + value).split('\n\n');
      buffer = blocks.pop() || '';
      for (const block of blocks) {
        const match = /^event: (\w+)\ndata: (.*)$/s.exec(block);
        if (match?.[1] === 'workflow') {
          latest = JSON.parse(match[2]) as StudioWorkflow;
          onUpdate(latest);
        } else if (match?.[1] === 'end') {
          return latest;
        } else if (match?.[1] === 'error') {
          return null;
        }
      }
    }
  } catch (err) {
    if (signal.aborted) throw err;
    return null;
  }
}

/** Waits for a run that is going on elsewhere, or whose stream was lost. */
export async function watchWorkflow(id: string, onUpdate: (w: StudioWorkflow) => void, signal: AbortSignal) {
  for (;;) {
    const workflow = await studioWorkflows.get(id);
    if (signal.aborted) return workflow;
    onUpdate(workflow);
    if (workflow.status !== 'running') return workflow;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    if (signal.aborted) return workflow;
  }
}

/** Runs a workflow to its next stop. A run that reached the server's time limit goes on in a new request. */
export async function followWorkflow(id: string, onUpdate: (w: StudioWorkflow) => void, signal: AbortSignal) {
  for (let resumes = 0; ; resumes += 1) {
    const workflow = (await streamRun(id, onUpdate, signal)) || (await watchWorkflow(id, onUpdate, signal));
    if (workflow.status !== 'interrupted' || resumes >= MAX_AUTO_RESUMES || signal.aborted) return workflow;
  }
}
