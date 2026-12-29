import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { api } from '../../api/client';
import { followWorkflow, studioWorkflows, watchWorkflow } from '../../api/studioWorkflows';
import type { ProductListing } from '../../types/catalog';
import type { StudioWorkflow, WorkflowStatus, WorkflowSummary } from '../../types/studioWorkflow';
import { prepareUpload } from '../../utils/prepareUpload';
import { PillButton } from '../ui/editorial';
import { WorkflowForm, WorkflowFormValues } from './WorkflowForm';
import { WorkflowProgress } from './WorkflowProgress';
import { WorkflowResults } from './WorkflowResults';
import { ReferenceReview, ResearchLog } from './WorkflowSources';

const STATUS_TEXT: Record<WorkflowStatus, string> = {
  queued: 'Ready to start',
  running: 'Working on it',
  interrupted: 'Paused',
  awaiting_review: 'Waiting for your decision',
  completed: 'Ready for you to review',
  failed: 'Stopped by a problem',
  cancelled: 'Cancelled',
};

const messageOf = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong. Please try again.');

export const StudioWorkflowView: React.FC<{
  products: ProductListing[];
  onProductUpdated: (product: ProductListing) => void;
  onToast: (msg: string) => void;
}> = ({ products, onProductUpdated, onToast }) => {
  const [workflow, setWorkflow] = useState<StudioWorkflow | null>(null);
  const [recent, setRecent] = useState<WorkflowSummary[]>([]);
  const [searchConfigured, setSearchConfigured] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const watching = useRef<AbortController | null>(null);

  const loadRecent = useCallback(async () => {
    try {
      const data = await studioWorkflows.list();
      setRecent(data.workflows);
      setSearchConfigured(data.searchConfigured);
    } catch (err) {
      setError(messageOf(err));
    }
  }, []);

  useEffect(() => {
    void loadRecent();
    return () => watching.current?.abort(); // Leaving the page stops watching. The run itself goes on.
  }, [loadRecent]);

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  const follow = async (id: string, start = true) => {
    watching.current?.abort();
    const controller = new AbortController();
    watching.current = controller;
    const update = (next: StudioWorkflow) => {
      if (!controller.signal.aborted) setWorkflow(next);
    };
    try {
      await (start ? followWorkflow : watchWorkflow)(id, update, controller.signal);
    } catch (err) {
      if (!controller.signal.aborted) setError(messageOf(err));
    }
  };

  const submit = (values: WorkflowFormValues) =>
    attempt(async () => {
      const uploads = await Promise.all(values.files.map((file) => prepareUpload(file)));
      const { files: _files, rights, ...input } = values;
      const created = await studioWorkflows.create(input);
      // One at a time keeps each request below Vercel's size limit.
      for (const upload of uploads) await api.uploadStudioReferences(created.sessionId, [upload], rights);
      setWorkflow(created);
      void follow(created.id);
    });

  const open = (id: string) =>
    attempt(async () => {
      const found = await studioWorkflows.get(id);
      setWorkflow(found);
      if (found.status === 'running') void follow(id, false);
    });

  /** Saves a change, then runs what it made necessary. */
  const changeAndRun = (change: () => Promise<StudioWorkflow>) =>
    attempt(async () => {
      const next = await change();
      setWorkflow(next);
      void follow(next.id);
    });

  if (!workflow) {
    return (
      <div className="space-y-5">
        {error && <ErrorNote text={error} />}
        <WorkflowForm products={products} searchConfigured={searchConfigured} busy={busy} onSubmit={submit} />
        {recent.length > 0 && (
          <section className="rounded-xl border border-line bg-surface p-5">
            <h2 className="font-serif text-xl text-espresso">Recent</h2>
            <ul className="mt-3 divide-y divide-line">
              {recent.slice(0, 8).map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => open(item.id)}
                    className="flex w-full items-center justify-between gap-4 py-2.5 text-left text-sm text-espresso hover:text-terracotta-deep"
                  >
                    <span className="truncate">{item.name}</span>
                    <span className="shrink-0 text-xs text-muted">
                      {item.approved ? 'Saved' : STATUS_TEXT[item.status]} · {new Date(item.createdAt).toLocaleDateString()}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    );
  }

  const running = workflow.status === 'running' || workflow.status === 'queued';
  const canRetry = ['failed', 'cancelled', 'interrupted'].includes(workflow.status) || (workflow.status === 'queued' && Boolean(error));
  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate font-serif text-2xl text-espresso">{workflow.productInfo.name}</h2>
            <p className="text-sm text-muted" role="status">
              {STATUS_TEXT[workflow.status]}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {workflow.status === 'running' && (
              <PillButton
                disabled={busy}
                onClick={() =>
                  attempt(async () => {
                    const next = await studioWorkflows.cancel(workflow.id);
                    if (next.status !== 'running') setWorkflow(next);
                  })
                }
              >
                Cancel
              </PillButton>
            )}
            {canRetry && (
              <PillButton
                variant="primary"
                disabled={busy}
                onClick={() => {
                  setError('');
                  void follow(workflow.id);
                }}
              >
                {workflow.status === 'failed' ? 'Try again' : 'Continue'}
              </PillButton>
            )}
            <PillButton
              variant="ghost"
              onClick={() => {
                watching.current?.abort();
                setWorkflow(null);
                setError('');
                void loadRecent();
              }}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              New images
            </PillButton>
          </div>
        </div>
        {(error || workflow.error) && <ErrorNote text={error || workflow.error || ''} className="mt-4" />}
        {workflow.status === 'completed' ? (
          <details className="mt-4">
            <summary className="cursor-pointer text-xs font-medium text-muted">What was done</summary>
            <div className="mt-3">
              <WorkflowProgress stages={workflow.stages} />
            </div>
          </details>
        ) : (
          <div className="mt-5">
            <WorkflowProgress stages={workflow.stages} />
          </div>
        )}
        {workflow.research && workflow.research.sources.length > 0 && <div className="mt-4"><ResearchLog research={workflow.research} /></div>}
        {workflow.status === 'running' && (
          <p className="mt-4 text-xs text-muted">You can leave this page. The run goes on, and you will find it under Recent.</p>
        )}
      </section>

      {workflow.status === 'awaiting_review' && (
        <ReferenceReview
          references={workflow.references}
          busy={busy}
          onDecide={(ids, rights) => changeAndRun(() => studioWorkflows.reviewReferences(workflow.id, ids, rights))}
        />
      )}

      {workflow.outputs.length > 0 && (
        <WorkflowResults
          key={`${workflow.id}-${workflow.version}-${workflow.status}`}
          workflow={workflow}
          products={products}
          busy={busy || running}
          running={running}
          onRegenerate={(prompt) => changeAndRun(() => studioWorkflows.regenerate(workflow.id, { prompt }))}
          onEnhance={(imageId, instruction) =>
            changeAndRun(() => studioWorkflows.enhanceImage(workflow.id, imageId, instruction))
          }
          onApprove={(input) =>
            attempt(async () => {
              const saved = await studioWorkflows.approve(workflow.id, input);
              setWorkflow(saved.workflow);
              onProductUpdated(saved.product);
              onToast(saved.created ? 'Saved as a new draft product.' : `Saved to ${saved.product.generatedTitle}.`);
            })
          }
        />
      )}
    </div>
  );
};

const ErrorNote: React.FC<{ text: string; className?: string }> = ({ text, className = '' }) => (
  <p role="alert" className={`rounded-lg border border-danger-line bg-danger-tint px-4 py-3 text-sm text-danger ${className}`}>
    {text}
  </p>
);
