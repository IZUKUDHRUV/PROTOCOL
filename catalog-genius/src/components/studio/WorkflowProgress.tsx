import React from 'react';
import { AlertCircle, Check, Circle, Loader2, Minus, PauseCircle } from 'lucide-react';
import type { WorkflowStage } from '../../types/studioWorkflow';

const ICONS: Record<WorkflowStage['status'], React.ReactNode> = {
  pending: <Circle className="h-4 w-4 text-line-strong" aria-hidden="true" />,
  running: <Loader2 className="h-4 w-4 animate-spin text-terracotta motion-reduce:animate-none" aria-hidden="true" />,
  done: <Check className="h-4 w-4 text-success" aria-hidden="true" />,
  skipped: <Minus className="h-4 w-4 text-muted" aria-hidden="true" />,
  waiting: <PauseCircle className="h-4 w-4 text-warning" aria-hidden="true" />,
  failed: <AlertCircle className="h-4 w-4 text-danger" aria-hidden="true" />,
  cancelled: <Minus className="h-4 w-4 text-muted" aria-hidden="true" />,
};
const WORDS: Record<WorkflowStage['status'], string> = {
  pending: 'Not started',
  running: 'In progress',
  done: 'Done',
  skipped: 'Skipped',
  waiting: 'Waiting for you',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

/** Shows the state each stage reports. There is no estimated percentage. */
export const WorkflowProgress: React.FC<{ stages: WorkflowStage[] }> = ({ stages }) => (
  <ol className="space-y-3">
    {stages.map((stage) => (
      <li key={stage.id} className="flex items-start gap-3">
        <span className="mt-0.5 shrink-0">{ICONS[stage.status]}</span>
        <div className="min-w-0">
          <p className={`text-sm ${stage.status === 'pending' ? 'text-muted' : 'text-espresso'}`}>
            {stage.label}
            <span className="sr-only">: {WORDS[stage.status]}</span>
          </p>
          {stage.detail && <p className="text-xs text-muted">{stage.detail}</p>}
        </div>
      </li>
    ))}
  </ol>
);
