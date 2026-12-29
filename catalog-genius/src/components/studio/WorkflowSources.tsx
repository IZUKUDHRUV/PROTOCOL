import React, { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { LicenceStatus, WorkflowReference, WorkflowResearch, WorkflowSource } from '../../types/studioWorkflow';
import type { RightsConfirmation } from '../../types/catalog';
import { EMPTY_RIGHTS, toConfirmation } from '../../utils/imageRights';
import { ImageRightsForm } from '../ImageRightsForm';
import { PillButton } from '../ui/editorial';

const STATUS: Record<LicenceStatus, { label: string; className: string }> = {
  PERMITTED: { label: 'Reuse allowed', className: 'border-success-line bg-success-tint text-success' },
  ATTRIBUTION_REQUIRED: { label: 'Credit required', className: 'border-gold bg-gold-tint text-gold-ink' },
  REVIEW_REQUIRED: { label: 'Needs your check', className: 'border-gold bg-gold-tint text-gold-ink' },
  UNKNOWN: { label: 'Licence unknown', className: 'border-line-strong bg-sandstone text-espresso' },
  RESTRICTED: { label: 'Not allowed', className: 'border-danger-line bg-danger-tint text-danger' },
};
const SOURCE_TYPES: Record<string, string> = {
  official_brand: 'Looks like the brand’s own site',
  retailer: 'Known retailer',
  open_licence: 'Open photo library',
  paid_stock: 'Paid stock library',
  user_content: 'User-posted content',
};

export const LicenceBadge: React.FC<{ status: LicenceStatus }> = ({ status }) => (
  <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${STATUS[status].className}`}>
    {STATUS[status].label}
  </span>
);

const isReference = (s: WorkflowSource): s is WorkflowReference => 'imageUrl' in s;

export const SourceCard: React.FC<{ source: WorkflowSource; used: boolean; children?: React.ReactNode }> = ({
  source,
  used,
  children,
}) => {
  const a = source.assessment;
  return (
    <li className="flex min-w-0 gap-3 rounded-lg border border-line bg-paper p-3">
      {isReference(source) && (
        <img
          src={source.thumbnailUrl || source.imageUrl}
          alt=""
          referrerPolicy="no-referrer"
          loading="lazy"
          className="h-20 w-20 shrink-0 rounded-md border border-line object-cover"
        />
      )}
      <div className="min-w-0 flex-1 space-y-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {a ? <LicenceBadge status={a.status} /> : <span className="text-muted">Not checked, so not used</span>}
          {used && <span className="text-[11px] font-medium text-espresso">Used as a reference</span>}
        </div>
        <a
          href={source.sourceUrl}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="inline-flex max-w-full items-center gap-1 font-medium text-espresso underline underline-offset-2"
        >
          <span className="truncate">{source.sourceDomain}</span>
          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
        </a>
        {SOURCE_TYPES[source.sourceType] && <p className="text-muted">{SOURCE_TYPES[source.sourceType]}</p>}
        {a && (
          <>
            <p className="text-espresso">{a.explanation}</p>
            <p className="text-muted">{a.nextAction}</p>
            {a.creditLine && <p className="rounded bg-sandstone/60 [overflow-wrap:anywhere] p-2 text-espresso">{a.creditLine}</p>}
            {a.warnings.map((w) => (
              <p key={w} className="text-muted">
                {w}
              </p>
            ))}
          </>
        )}
        {children}
      </div>
    </li>
  );
};

/** Which sites were tried, including the ones that gave nothing. */
export const ResearchLog: React.FC<{ research: WorkflowResearch }> = ({ research }) => (
  <details className="text-xs">
    <summary className="cursor-pointer font-medium text-espresso">
      Where we looked: {research.sources.length} {research.sources.length === 1 ? 'step' : 'steps'}, {research.scrapes} {research.scrapes === 1 ? 'page' : 'pages'} opened with Steel.dev
    </summary>
    <ul className="mt-2 space-y-1 text-muted">
      {research.sources.map((s, i) => (
        <li key={i} className="[overflow-wrap:anywhere]"><span className="text-espresso">{s.domain}</span>: {s.detail}</li>
      ))}
      {research.rejectedImages.map((r, i) => (
        <li key={`r${i}`} className="[overflow-wrap:anywhere]"><span className="text-espresso">{r.domain}</span>: photo left out. {r.reason}</li>
      ))}
    </ul>
  </details>
);

/** The user decides about unclear photos only. Restricted ones cannot be chosen. */
export const ReferenceReview: React.FC<{
  references: WorkflowReference[];
  busy: boolean;
  onDecide: (approvedIds: string[], rights: RightsConfirmation | null) => void;
}> = ({ references, busy, onDecide }) => {
  const [chosen, setChosen] = useState<string[]>([]);
  const [rights, setRights] = useState(EMPTY_RIGHTS);
  const confirmation = chosen.length > 0 ? toConfirmation(rights) : null;
  const undecided = references.filter(
    (r) => !r.decision && (r.assessment?.status === 'UNKNOWN' || r.assessment?.status === 'REVIEW_REQUIRED')
  );
  return (
    <section className="space-y-4 rounded-xl border border-gold bg-surface p-5">
      <div>
        <h2 className="font-serif text-xl text-espresso">May we use these photos?</h2>
        <p className="mt-1 text-sm text-muted">
          Their licence is unclear. Choose only photos that you have the right to use. The rest are left out.
        </p>
      </div>
      <ul className="grid gap-3 md:grid-cols-2">
        {undecided.map((ref) => (
          <SourceCard key={ref.id} source={ref} used={false}>
            <label className="flex items-center gap-2 pt-1 font-medium text-espresso">
              <input
                type="checkbox"
                className="accent-terracotta"
                checked={chosen.includes(ref.id)}
                onChange={(e) =>
                  setChosen(e.target.checked ? [...chosen, ref.id] : chosen.filter((id) => id !== ref.id))
                }
              />
              Use this photo
            </label>
          </SourceCard>
        ))}
      </ul>
      {chosen.length > 0 && (
        <ImageRightsForm value={rights} onChange={setRights} disabled={busy} />
      )}
      <PillButton
        variant="primary"
        size="md"
        disabled={busy || (chosen.length > 0 && !confirmation)}
        onClick={() => onDecide(chosen, confirmation)}
      >
        {chosen.length === 0 ? 'Continue without them' : `Continue with ${chosen.length}`}
      </PillButton>
    </section>
  );
};
