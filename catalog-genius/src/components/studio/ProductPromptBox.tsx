import React from 'react';
import { Loader2, PenLine } from 'lucide-react';
import type { CopySuggestions } from '../../api/copywriting';
import { DraftField, FIELD_LABELS } from '../../utils/productDraft';
import { PillButton } from '../ui/editorial';
import { fieldClass } from './DraftField';

export const MAX_PROMPT = 1500;

const names = (fields: DraftField[]) => {
  const labels = fields.map((f) => FIELD_LABELS[f].toLowerCase().replace('sku', 'SKU'));
  return labels.length > 1 ? `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}` : labels[0];
};

/** Describe a product in plain words, and the Copywriting Agent fills in the empty fields. */
export const ProductPromptBox: React.FC<{
  prompt: string;
  onPrompt: (text: string) => void;
  writing: boolean;
  disabled: boolean;
  error: string;
  result: CopySuggestions | null;
  /** Suggestions that nobody has kept or discarded. */
  waiting: DraftField[];
  /** From `result`, without the ones that were filled in since. */
  toConfirm: DraftField[];
  onGenerate: () => void;
  onKeepAll: () => void;
  onDiscardAll: () => void;
}> = ({ prompt, onPrompt, writing, disabled, error, result, waiting, toConfirm, onGenerate, onKeepAll, onDiscardAll }) => (
  <div className="space-y-3 rounded-lg border border-line-strong bg-sandstone p-4">
    <label className="block space-y-1.5">
      <span className="text-sm font-medium text-espresso">Describe your product</span>
      <textarea
        rows={4}
        maxLength={MAX_PROMPT}
        value={prompt}
        onChange={(e) => onPrompt(e.target.value)}
        placeholder="Describe the product and what you want to create. Example: Premium oversized black cotton T-shirt from Loom, minimalist streetwear style, available in S, M, L and XL."
        className={fieldClass}
      />
    </label>
    <div className="flex flex-wrap items-center gap-3">
      <PillButton variant="primary" size="md" disabled={disabled || !prompt.trim()} onClick={onGenerate}>
        {writing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <PenLine className="h-4 w-4" aria-hidden="true" />}
        {writing ? 'Writing…' : 'Generate Product Details'}
      </PillButton>
      <p className="text-xs text-muted">Fills empty fields only.</p>
    </div>
    <div role="status" className="space-y-2 text-xs text-espresso empty:hidden">
      {waiting.length > 0 && !writing && (
        <div className="flex flex-wrap items-center gap-2">
          <p>
            {waiting.length === 1 ? '1 AI suggestion' : `${waiting.length} AI suggestions`} to review.
          </p>
          <PillButton onClick={onKeepAll}>Keep all</PillButton>
          <PillButton variant="ghost" onClick={onDiscardAll}>
            Discard all
          </PillButton>
        </div>
      )}
      {result && !writing && result.suggestions.length === 0 && <p>There was nothing to add from this description.</p>}
      {toConfirm.length > 0 && !writing && <p>You did not mention {names(toConfirm)}, so nothing was filled in there.</p>}
      {result && !writing && result.leftOut.length > 0 && (
        <details>
          <summary className="cursor-pointer text-muted">Left out by the fact check ({result.leftOut.length})</summary>
          <ul className="mt-1.5 list-disc space-y-1 pl-4">
            {result.leftOut.map(({ field, reason }) => (
              <li key={field}>
                {FIELD_LABELS[field]}: {reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
    {error && (
      <p role="alert" className="rounded-lg border border-danger-line bg-danger-tint px-3 py-2 text-xs text-danger">
        {error}
      </p>
    )}
  </div>
);
