import React from 'react';
import { Eye, Info, ShieldAlert, ShieldCheck, AlertTriangle } from 'lucide-react';
import { AuthenticityAssessment, AuthenticityStatus } from '../types/catalog';
import { SeverityPill, StatusBadge } from './StatusBadge';

interface AuthenticityPanelProps {
  assessment: AuthenticityAssessment;
  onInspectPhoto: (photoIndex: number) => void;
  onReRunCheck: () => void;
}

const BANNER_STYLES: Record<AuthenticityStatus, { wrap: string; iconBg: string; title: string }> = {
  'No obvious concerns': {
    wrap: 'border-emerald-200 bg-emerald-50/70',
    iconBg: 'bg-emerald-100 text-emerald-700',
    title: 'text-emerald-950',
  },
  'Needs review': {
    wrap: 'border-amber-200 bg-amber-50/80',
    iconBg: 'bg-amber-100 text-amber-800',
    title: 'text-amber-950',
  },
  'High risk': {
    wrap: 'border-rose-200 bg-rose-50/85',
    iconBg: 'bg-rose-100 text-rose-800',
    title: 'text-rose-950',
  },
};

export const AuthenticityPanel: React.FC<AuthenticityPanelProps> = ({
  assessment,
  onInspectPhoto,
  onReRunCheck,
}) => {
  const banner = BANNER_STYLES[assessment.status];

  const StatusIcon =
    assessment.status === 'No obvious concerns'
      ? ShieldCheck
      : assessment.status === 'Needs review'
      ? AlertTriangle
      : ShieldAlert;

  return (
    <section
      aria-labelledby="authenticity-heading"
      className="rounded-2xl border border-slate-200 bg-white shadow-card overflow-hidden"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
        <div>
          <h2 id="authenticity-heading" className="text-base font-bold text-slate-900">
            Authenticity Screening
          </h2>
          <p className="text-xs text-slate-500">
            Automated visual &amp; metadata risk signals • Checked {assessment.checkedAt}
          </p>
        </div>
        <StatusBadge status={assessment.status} size="md" />
      </div>

      <div className="space-y-4 p-5">
        {/* Status Summary Box */}
        <div className={`rounded-xl border p-4 ${banner.wrap}`}>
          <div className="flex items-start gap-3">
            <div className={`mt-0.5 rounded-lg p-2 shrink-0 ${banner.iconBg}`}>
              <StatusIcon className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className={`text-sm font-bold ${banner.title}`}>{assessment.status}</p>
                <span className="text-[11px] font-semibold text-slate-600">
                  {assessment.confidenceNote}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-700">{assessment.summary}</p>
            </div>
          </div>
        </div>

        {/* Signals List */}
        <div>
          <div className="mb-2.5 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Signals Behind Assessment ({assessment.signals.length})
            </h3>
            <button
              type="button"
              onClick={onReRunCheck}
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 focus:outline-none focus-visible:underline"
            >
              Re-scan signals
            </button>
          </div>

          <ul className="space-y-2.5">
            {assessment.signals.map((signal) => (
              <li
                key={signal.id}
                className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 transition hover:border-slate-300"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    {signal.category}
                  </span>
                  <SeverityPill severity={signal.severity} />
                </div>

                <p className="mt-1.5 text-sm font-semibold text-slate-900">{signal.label}</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">{signal.detail}</p>

                {(signal.recommendation || signal.photoIndex !== undefined) && (
                  <div className="mt-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 border-t border-slate-200/70 pt-2">
                    {signal.recommendation ? (
                      <p className="text-[11px] font-medium text-slate-700">
                        <span className="font-semibold text-slate-900">Next step:</span>{' '}
                        {signal.recommendation}
                      </p>
                    ) : (
                      <span />
                    )}

                    {signal.photoIndex !== undefined && (
                      <button
                        type="button"
                        onClick={() => onInspectPhoto(signal.photoIndex!)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 shrink-0"
                      >
                        <Eye className="h-3 w-3" aria-hidden="true" />
                        Inspect Photo {signal.photoIndex + 1}
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>

        {/* Mandatory Non-Guarantee Disclaimer */}
        <div
          role="note"
          aria-label="Authenticity assessment disclaimer"
          className="rounded-xl border border-slate-200 bg-slate-100/80 p-3.5"
        >
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
            <div className="text-xs leading-relaxed text-slate-700">
              <span className="font-bold text-slate-900">Not a guarantee of authenticity:</span>{' '}
              Catalog Genius uses automated AI visual and metadata heuristics to help spot potential
              inconsistencies. It cannot inspect physical materials, micro-engravings, or hidden
              components, and does not constitute a certificate or warranty of authenticity. Sellers
              remain responsible for verifying item provenance and complying with marketplace rules.
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
