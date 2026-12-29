import React, { useState } from 'react';
import { Download, RefreshCw, Save, Wand2 } from 'lucide-react';
import type { ProductListing } from '../../types/catalog';
import type { StudioWorkflow, WorkflowOutput } from '../../types/studioWorkflow';
import { rightsLabel } from '../../utils/imageRights';
import { PillButton } from '../ui/editorial';
import { fieldClass } from './DraftField';
import { VIEW_LABELS } from './WorkflowForm';
import { LicenceBadge, SourceCard } from './WorkflowSources';

const VALIDATION = {
  passed: { label: 'Checks passed', className: 'text-success' },
  needs_review: { label: 'Look closely', className: 'text-warning' },
  failed: { label: 'Failed checks', className: 'text-danger' },
};
const CHECK_LABELS = {
  identity: 'Same product',
  attributes: 'Product details',
  defects: 'Visible defects',
  references: 'Reference photos',
  quality: 'Picture quality',
};
const CHECK_STATUS = {
  passed: { label: 'OK', className: 'text-success' },
  attention: { label: 'Look closely', className: 'text-warning' },
  not_checked: { label: 'Not checked', className: 'text-muted' },
};
const KIND = { generated: 'AI-generated', enhanced: 'AI-generated, enhanced', edited: 'AI-generated, edited' };

const OutputCard: React.FC<{
  workflow: StudioWorkflow;
  output: WorkflowOutput;
  original?: WorkflowOutput;
  attempts: WorkflowOutput[];
  selected: boolean;
  disabled: boolean;
  onToggle: () => void;
  onEnhance: (instruction: string) => void;
}> = ({ workflow, output, original, attempts, selected, disabled, onToggle, onEnhance }) => {
  const [instruction, setInstruction] = useState('');
  const [editing, setEditing] = useState(false);
  const [showOriginal, setShowOriginal] = useState(false);
  const shown = showOriginal && original ? original : output;
  const report = workflow.copyrightReport?.images.find((i) => i.imageId === output.imageId);
  const check = output.validation;
  const corrections = output.corrections || original?.corrections || [];
  return (
    <li className={`flex flex-col overflow-hidden rounded-xl border bg-surface ${selected ? 'border-terracotta' : 'border-line'}`}>
      <img src={shown.url} alt={shown.altText} className="aspect-square w-full bg-paper object-contain" />
      <div className="flex flex-1 flex-col gap-3 p-4 text-xs">
        <label className="flex items-center gap-2 text-sm font-medium text-espresso">
          <input type="checkbox" className="accent-terracotta" checked={selected} disabled={disabled} onChange={onToggle} />
          {VIEW_LABELS[output.viewType] || 'Product view'}
          {workflow.version > 1 && <span className="font-normal text-muted">version {output.version}</span>}
        </label>
        <p className="text-muted">
          {KIND[output.kind]}
          {check && ` · ${check.width}×${check.height}`}
        </p>
        {check ? (
          <div>
            <p className={`font-medium ${VALIDATION[check.status].className}`}>{VALIDATION[check.status].label}</p>
            <p className="text-muted">{check.explanation}</p>
            {check.checks ? (
              <dl className="mt-2 space-y-1.5">
                {check.checks.map((c) => (
                  <div key={c.id}>
                    <div className="flex justify-between gap-3">
                      <dt className="text-espresso">{CHECK_LABELS[c.id]}</dt>
                      <dd className={`shrink-0 font-medium ${CHECK_STATUS[c.status].className}`}>{CHECK_STATUS[c.status].label}</dd>
                    </div>
                    {c.status === 'attention' && <dd className="text-muted [overflow-wrap:anywhere]">{c.detail}</dd>}
                  </div>
                ))}
              </dl>
            ) : check.issues.length > 0 && (
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-espresso">
                {check.issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <p className="text-muted">Not checked yet.</p>
        )}
        {report && (
          <div className="space-y-1">
            {report.status && <LicenceBadge status={report.status} />}
            <p className="text-muted">{report.explanation}</p>
            {report.creditLines.map((credit) => (
              <p key={credit} className="text-espresso [overflow-wrap:anywhere]">
                Credit: {credit}
              </p>
            ))}
          </div>
        )}
        {corrections.length > 0 && (
          <div>
            <p className="font-medium text-espresso">Corrected automatically</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted">
              {corrections.map((c) => (
                <li key={`${c.attribute}-${c.problem}`}>{c.problem}</li>
              ))}
            </ul>
          </div>
        )}
        {attempts.length > 0 && (
          <details>
            <summary className="cursor-pointer text-muted">Attempts not used ({attempts.length})</summary>
            <ul className="mt-2 grid grid-cols-3 gap-2">
              {attempts.map((a) => (
                <li key={a.imageId}>
                  <a href={a.url} target="_blank" rel="noreferrer">
                    <img src={a.url} alt={`Unused attempt: ${a.altText}`} loading="lazy" className="aspect-square w-full rounded-lg border border-line bg-paper object-contain" />
                  </a>
                </li>
              ))}
            </ul>
          </details>
        )}
        {output.changes.length > 0 && <p className="text-muted">Changes: {output.changes.join(', ')}.</p>}
        <div className="mt-auto flex flex-wrap gap-2 pt-1">
          <a
            href={shown.url}
            download={`${shown.title.replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase()}.${shown.validation?.format || 'png'}`}
            className="inline-flex min-h-[34px] items-center gap-2 rounded-full border border-line px-3.5 font-medium text-espresso hover:bg-sandstone/60"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download
          </a>
          <PillButton disabled={disabled} aria-expanded={editing} onClick={() => setEditing(!editing)}>
            <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
            Enhance
          </PillButton>
          {original && (
            <PillButton variant="ghost" onClick={() => setShowOriginal(!showOriginal)}>
              {showOriginal ? 'Show enhanced' : 'Show original'}
            </PillButton>
          )}
        </div>
        {editing && (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              onEnhance(instruction);
            }}
          >
            <label className="block space-y-1">
              <span className="font-medium text-espresso">What should be better?</span>
              <input
                value={instruction}
                maxLength={600}
                onChange={(e) => setInstruction(e.target.value)}
                placeholder="For example: a softer shadow"
                className={fieldClass}
              />
            </label>
            <PillButton type="submit" variant="primary" disabled={disabled || !instruction.trim()}>
              Make a new version
            </PillButton>
          </form>
        )}
      </div>
    </li>
  );
};

export const WorkflowResults: React.FC<{
  workflow: StudioWorkflow;
  products: ProductListing[];
  busy: boolean;
  running: boolean;
  onRegenerate: (prompt: string) => void;
  onEnhance: (imageId: string, instruction: string) => void;
  onApprove: (input: { imageIds: string[]; productId: string | null; applyListing: boolean }) => void;
}> = ({ workflow, products, busy, running, onRegenerate, onEnhance, onApprove }) => {
  const [selected, setSelected] = useState<string[]>([]);
  const [prompt, setPrompt] = useState(workflow.prompt?.text || '');
  const [productId, setProductId] = useState(workflow.productId || '');
  const [applyListing, setApplyListing] = useState(!workflow.productId);

  // An enhanced copy stands for its original, which stays one click away.
  const finished = workflow.outputs.filter(
    (o) => !workflow.outputs.some((child) => child.kind === 'enhanced' && child.parentImageId === o.imageId)
  );
  const outputs = finished.filter((o) => !o.supersededBy).reverse();
  const usedIds = new Set(workflow.usedSources.map((s) => s.id));
  const sources = [...workflow.usedSources.filter((s) => !workflow.references.some((r) => r.id === s.id)), ...workflow.references];
  const uploads = workflow.copyrightReport?.uploads || [];
  const target = products.find((p) => p.id === productId);

  return (
    <div className="space-y-5">
      {workflow.warnings.length > 0 && (
        <section className="rounded-xl border border-gold bg-gold-tint p-4 text-sm text-gold-ink">
          <h2 className="font-medium">Before you use these images</h2>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            {workflow.warnings.map((w) => (
              <li key={w} className="[overflow-wrap:anywhere]">
                {w}
              </li>
            ))}
          </ul>
        </section>
      )}

      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {outputs.map((output) => (
          <OutputCard
            key={output.imageId}
            workflow={workflow}
            output={output}
            original={workflow.outputs.find((o) => output.kind === 'enhanced' && o.imageId === output.parentImageId)}
            attempts={finished.filter((o) => o.supersededBy === output.imageId)}
            selected={selected.includes(output.imageId)}
            disabled={busy}
            onToggle={() =>
              setSelected((prev) =>
                prev.includes(output.imageId) ? prev.filter((id) => id !== output.imageId) : [...prev, output.imageId]
              )
            }
            onEnhance={(instruction) => onEnhance(output.imageId, instruction)}
          />
        ))}
      </ul>

      {!running && (
        <>
          <section className="space-y-4 rounded-xl border border-line bg-surface p-5">
            <h2 className="font-serif text-xl text-espresso">Save to your catalogue</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1.5 text-xs font-medium text-espresso">
                Save to
                <select value={productId} onChange={(e) => setProductId(e.target.value)} className={fieldClass}>
                  <option value="">A new draft product</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.generatedTitle || p.productNameInput}
                    </option>
                  ))}
                </select>
              </label>
              {workflow.listing && (
                <label className="flex items-start gap-2 self-end pb-2 text-xs text-espresso">
                  <input
                    type="checkbox"
                    className="mt-0.5 accent-terracotta"
                    checked={applyListing}
                    onChange={(e) => setApplyListing(e.target.checked)}
                  />
                  <span>
                    Also use the drafted title and description
                    <span className="block text-muted">“{workflow.listing.generatedTitle}”</span>
                  </span>
                </label>
              )}
            </div>
            <p className="text-xs text-muted">
              {target?.isPublished
                ? 'This product is live, so the images you approve will appear in the shop straight away.'
                : 'The product stays a draft. Check its price and publish it yourself when you are ready.'}
            </p>
            <PillButton
              variant="primary"
              size="md"
              disabled={busy || selected.length === 0}
              onClick={() => onApprove({ imageIds: selected, productId: productId || null, applyListing })}
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              {selected.length === 0 ? 'Choose images above first' : `Approve and save ${selected.length}`}
            </PillButton>
          </section>

          <details className="rounded-xl border border-line bg-surface p-5">
            <summary className="cursor-pointer text-sm font-medium text-espresso">Change the instructions and generate again</summary>
            <div className="mt-3 space-y-3">
              <textarea
                rows={8}
                maxLength={2400}
                aria-label="Image instructions"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                className={fieldClass}
              />
              <PillButton
                disabled={busy || !prompt.trim()}
                onClick={() => onRegenerate(prompt.trim() === workflow.prompt?.text.trim() ? '' : prompt)}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Generate again
              </PillButton>
              <p className="text-xs text-muted">The images above are kept.</p>
            </div>
          </details>
        </>
      )}

      {uploads.length > 0 && (
        <details className="rounded-xl border border-line bg-surface p-5">
          <summary className="cursor-pointer text-sm font-medium text-espresso">Rights in your photos ({uploads.length})</summary>
          <ul className="mt-3 space-y-3 text-xs [overflow-wrap:anywhere]">
            {uploads.map(({ id, name, rights }) => (
              <li key={id}>
                <p className="font-medium text-espresso">{name}</p>
                <p className="text-espresso">
                  {rights.confirmedAt ? `Rights confirmed by the seller: ${rightsLabel(rights)}` : rightsLabel(rights)}
                </p>
                {rights.confirmedAt && (
                  <p className="text-muted">
                    {rights.confirmedByName || 'An admin'}, {new Date(rights.confirmedAt).toLocaleString()}
                  </p>
                )}
                {(rights.licenceName || rights.licenceUrl) && (
                  <p className="text-muted">Licence: {[rights.licenceName, rights.licenceUrl].filter(Boolean).join(', ')}</p>
                )}
                {rights.note && <p className="text-muted">Note: {rights.note}</p>}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">{workflow.copyrightReport?.notice}</p>
        </details>
      )}

      {sources.length > 0 && (
        <details className="rounded-xl border border-line bg-surface p-5">
          <summary className="cursor-pointer text-sm font-medium text-espresso">
            Reference photos and licences ({usedIds.size} used)
          </summary>
          <ul className="mt-3 grid gap-3 md:grid-cols-2">
            {sources.map((s) => (
              <SourceCard key={s.id} source={s} used={usedIds.has(s.id)} />
            ))}
          </ul>
          {workflow.copyrightReport && <p className="mt-3 text-xs text-muted">{workflow.copyrightReport.notice}</p>}
        </details>
      )}
    </div>
  );
};
