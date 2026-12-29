import React, { useId } from 'react';
import { Check, Loader2, RefreshCw, X } from 'lucide-react';
import { DraftField as FieldName, FIELD_LABELS, ProductDraft } from '../../utils/productDraft';
import { GoldPill } from '../ui/editorial';

export const fieldClass =
  'w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm text-espresso placeholder:text-muted/70';

export interface DraftActions {
  draft: ProductDraft;
  /** The field being written again, or `all`. */
  writing: FieldName | 'all' | null;
  onEdit: (field: FieldName, value: string) => void;
  onKeep: (field: FieldName) => void;
  onDiscard: (field: FieldName) => void;
  onRewrite: (field: FieldName) => void;
}

/** The AI can only repeat these from the seller's words, so asking for another version makes no sense. */
const FACTS: FieldName[] = ['brand', 'price', 'model', 'colour', 'sizes', 'material', 'dimensions', 'specifications'];

const Action: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = ({ className = '', ...rest }) => (
  <button
    type="button"
    className={`inline-flex min-h-[28px] items-center gap-1 rounded-full px-2 text-xs font-medium text-terracotta-deep hover:bg-sandstone disabled:opacity-50 ${className}`}
    {...rest}
  />
);

/** A form field that shows whether its text came from the AI, with the choices for it. */
export const DraftField: React.FC<
  DraftActions & {
    name: FieldName;
    maxLength: number;
    optional?: boolean;
    required?: boolean;
    rows?: number;
    placeholder?: string;
    hint?: React.ReactNode;
    disabled?: boolean;
    className?: string;
  }
> = ({ draft, writing, onEdit, onKeep, onDiscard, onRewrite, name, optional, rows, hint, className = '', ...input }) => {
  const id = useId();
  const label = FIELD_LABELS[name];
  const suggested = draft.origin[name] === 'suggested';
  const alternative = draft.alternatives[name];
  const control = {
    id,
    value: draft.values[name],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onEdit(name, e.target.value),
    'aria-describedby': `${id}-note`,
    className: `${fieldClass} ${suggested ? 'border-gold' : ''}`,
    ...input,
  };
  const rewrite = !FACTS.includes(name) && Boolean(draft.values[name].trim()) && !alternative && (
    <Action disabled={writing !== null} onClick={() => onRewrite(name)} aria-label={`Suggest another ${label.toLowerCase()}`}>
      {writing === name ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-3 w-3" aria-hidden="true" />}
      Suggest another
    </Action>
  );
  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex min-h-[20px] items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-medium text-espresso">
          {label}
          {optional && <span className="font-normal text-muted"> (optional)</span>}
        </label>
        {suggested && <GoldPill className="shrink-0 whitespace-nowrap">AI suggestion</GoldPill>}
      </div>
      {rows ? <textarea rows={rows} {...control} /> : <input {...control} />}
      <div id={`${id}-note`} className="space-y-1.5 empty:hidden">
        {alternative && (
          <div className="rounded-lg border border-gold bg-gold-tint px-3 py-2 text-xs text-espresso">
            <p className="font-medium text-gold-ink">AI suggestion. Your text above has not changed.</p>
            <p className="mt-1 whitespace-pre-line [overflow-wrap:anywhere]">{alternative}</p>
          </div>
        )}
        {hint && <p className="text-xs text-muted">{hint}</p>}
      </div>
      {(suggested || alternative || rewrite) && (
        <div className="-ml-2 flex flex-wrap items-center">
          {(suggested || alternative) && (
            <>
              <Action onClick={() => onKeep(name)} aria-label={`${alternative ? 'Use' : 'Keep'} the suggested ${label.toLowerCase()}`}>
                <Check className="h-3 w-3" aria-hidden="true" />
                {alternative ? 'Use this' : 'Keep'}
              </Action>
              <Action onClick={() => onDiscard(name)} aria-label={`Discard the suggested ${label.toLowerCase()}`}>
                <X className="h-3 w-3" aria-hidden="true" />
                Discard
              </Action>
            </>
          )}
          {rewrite}
        </div>
      )}
    </div>
  );
};
