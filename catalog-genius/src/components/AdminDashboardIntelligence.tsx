import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  HelpCircle,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Wand2,
} from 'lucide-react';
import { DisclosureStatusCode, ProductListing } from '../types/catalog';
import { resolveDisclosureStatus } from './ImageDisclosureBadge';

interface AdminDashboardIntelligenceProps {
  products: ProductListing[];
  onOpenProduct: (productId: string, tab: 'studio-hub' | 'transparency') => void;
  onOpenBulkCreate: () => void;
}

const DISCLOSURE_META: Array<{
  code: DisclosureStatusCode;
  label: string;
  barColor: string;
  Icon: React.FC<{ className?: string }>;
}> = [
  {
    code: 'AI_GENERATED',
    label: 'AI-generated',
    barColor: 'var(--cg-accent)',
    Icon: Sparkles,
  },
  {
    code: 'AI_MODIFIED',
    label: 'AI-modified',
    barColor: 'var(--cg-warning)',
    Icon: Wand2,
  },
  {
    code: 'SELLER_DECLARED_ORIGINAL',
    label: 'Seller-declared original',
    barColor: 'var(--cg-success)',
    Icon: UserCheck,
  },
  {
    code: 'AI_SUSPECTED',
    label: 'Possible AI',
    barColor: 'var(--cg-error)',
    Icon: ShieldAlert,
  },
  {
    code: 'ORIGIN_UNVERIFIED',
    label: 'Origin unverified',
    barColor: 'var(--cg-border-strong)',
    Icon: HelpCircle,
  },
];

export const AdminDashboardIntelligence: React.FC<AdminDashboardIntelligenceProps> = ({
  products,
  onOpenProduct,
  onOpenBulkCreate,
}) => {
  const analysis = useMemo(() => {
    const counts: Record<DisclosureStatusCode, number> = {
      AI_GENERATED: 0,
      AI_MODIFIED: 0,
      SELLER_DECLARED_ORIGINAL: 0,
      AI_SUSPECTED: 0,
      ORIGIN_UNVERIFIED: 0,
    };

    let totalImages = 0;
    let totalScore = 0;
    let readyCount = 0;
    const attentionQueue: Array<{
      id: string;
      title: string;
      thumb: string;
      reasons: string[];
      severity: 'warning' | 'error';
      targetTab: 'studio-hub' | 'transparency';
    }> = [];

    for (const p of products) {
      const imgs = Array.isArray(p.images) ? p.images : [];
      totalImages += imgs.length;
      for (const img of imgs) {
        const status = resolveDisclosureStatus(img);
        counts[status] += 1;
      }

      const reasons: string[] = [];
      let score = 0;

      const hasCopy =
        Boolean((p.generatedTitle || p.productNameInput || '').trim()) &&
        Boolean((p.generatedDescription || p.sellerNotes || '').trim());
      if (hasCopy) score += 25;
      else reasons.push('Missing description');

      if (imgs.length > 0) score += 25;
      else reasons.push('No product image');

      const hasMeta =
        Boolean(String(p.askingPrice || '').trim()) &&
        Boolean(String(p.generatedCategory || '').trim());
      if (hasMeta) score += 25;
      else reasons.push('Incomplete price/category');

      const flagged = p.authenticity?.status !== 'No obvious concerns';
      if (!flagged) score += 25;
      else reasons.push(`Authenticity: ${p.authenticity.status}`);

      totalScore += score;
      if (score === 100) readyCount += 1;

      if (reasons.length > 0) {
        attentionQueue.push({
          id: p.id,
          title: p.generatedTitle || p.productNameInput || 'Untitled Product',
          thumb: imgs.find((i) => i.isPrimary)?.url || imgs[0]?.url || '',
          reasons,
          severity: flagged ? 'error' : 'warning',
          targetTab: flagged ? 'transparency' : 'studio-hub',
        });
      }
    }

    const avgReadiness = products.length > 0 ? Math.round(totalScore / products.length) : 0;

    return {
      counts,
      totalImages,
      avgReadiness,
      readyCount,
      attentionQueue: attentionQueue.slice(0, 5),
      totalNeedingAction: attentionQueue.length,
    };
  }, [products]);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left: Catalog Readiness Score + Per-Image Disclosure Breakdown */}
      <section className="lg:col-span-7 rounded-xl border border-[var(--cg-border)] bg-[var(--cg-surface)] p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[var(--cg-text)] flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[var(--cg-accent)]" aria-hidden="true" />
              Catalog Readiness &amp; AI Disclosure Breakdown
            </h3>
            <p className="mt-0.5 text-sm text-[var(--cg-text-muted)]">
              Live score calculated from real product copy, images, pricing, and authenticity review status.
            </p>
          </div>
          <div className="text-right">
            <p className="font-mono text-2xl font-bold text-[var(--cg-text)]">
              {analysis.avgReadiness}%
            </p>
            <p className="text-xs text-[var(--cg-text-muted)]">
              {analysis.readyCount}/{products.length} Shopify-ready
            </p>
          </div>
        </div>

        {/* Readiness Progress Bar */}
        <div className="space-y-1.5">
          <div
            className="h-3 w-full overflow-hidden rounded-full bg-[var(--cg-surface-subtle)] border border-[var(--cg-border)]"
            role="progressbar"
            aria-valuenow={analysis.avgReadiness}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Catalog readiness score"
          >
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${analysis.avgReadiness}%`,
                backgroundColor: 'var(--cg-accent)',
              }}
            />
          </div>
          <div className="flex items-center justify-between text-xs text-[var(--cg-text-muted)]">
            <span>Criteria: Title/Copy · Image · Price/Category · Authenticity</span>
            <span>{analysis.totalNeedingAction} need attention</span>
          </div>
        </div>

        {/* Stacked Per-Image Disclosure Bar */}
        <div className="space-y-3 pt-2 border-t border-[var(--cg-border)]">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-[var(--cg-text)]">
              Per-Image Disclosure Distribution ({analysis.totalImages} images)
            </span>
          </div>

          <div className="flex h-3 w-full overflow-hidden rounded-full bg-[var(--cg-surface-subtle)] border border-[var(--cg-border)]">
            {analysis.totalImages > 0 &&
              DISCLOSURE_META.map(({ code, barColor }) => {
                const count = analysis.counts[code];
                if (count <= 0) return null;
                const pct = (count / analysis.totalImages) * 100;
                return (
                  <div
                    key={code}
                    style={{ width: `${pct}%`, backgroundColor: barColor }}
                    title={`${code}: ${count}`}
                  />
                );
              })}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 text-sm">
            {DISCLOSURE_META.map(({ code, label, barColor, Icon }) => (
              <div
                key={code}
                className="flex items-center justify-between rounded-lg border border-[var(--cg-border)] bg-[var(--cg-surface-subtle)] px-3 py-2"
              >
                <span className="flex items-center gap-2 text-[var(--cg-text)] min-w-0">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: barColor }}
                    aria-hidden="true"
                  />
                  <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--cg-text-muted)]" />
                  <span className="truncate text-xs font-medium">{label}</span>
                </span>
                <span className="font-mono text-xs font-bold text-[var(--cg-text)]">
                  {analysis.counts[code]}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Right: Action Queue ("Needs Attention") */}
      <section className="lg:col-span-5 rounded-xl border border-[var(--cg-border)] bg-[var(--cg-surface)] p-5 flex flex-col justify-between space-y-4">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-[var(--cg-text)] flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-[var(--cg-warning)]" aria-hidden="true" />
              Needs Attention Queue
            </h3>
            <span className="rounded-full border border-[var(--cg-border)] bg-[var(--cg-surface-subtle)] px-2.5 py-0.5 font-mono text-xs font-semibold text-[var(--cg-text)]">
              {analysis.totalNeedingAction}
            </span>
          </div>

          {analysis.attentionQueue.length === 0 ? (
            <div className="rounded-lg border border-[var(--cg-success-border)] bg-[var(--cg-success-bg)] p-4 text-sm text-[var(--cg-success)] flex items-start gap-2.5">
              <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-semibold">All catalog items are Shopify-ready</p>
                <p className="text-xs opacity-90 mt-0.5">
                  Every product has copy, images, pricing, and clear authenticity review status.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {analysis.attentionQueue.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[var(--cg-border)] bg-[var(--cg-surface-subtle)] p-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {item.thumb ? (
                      <img
                        src={item.thumb}
                        alt={item.title}
                        className="h-10 w-10 shrink-0 rounded-md object-cover border border-[var(--cg-border)]"
                      />
                    ) : (
                      <div className="h-10 w-10 shrink-0 rounded-md border border-[var(--cg-border)] bg-[var(--cg-surface)] flex items-center justify-center text-xs text-[var(--cg-text-muted)]">
                        —
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[var(--cg-text)]">
                        {item.title}
                      </p>
                      <p
                        className="truncate text-xs font-medium flex items-center gap-1"
                        style={{
                          color: item.severity === 'error' ? 'var(--cg-error)' : 'var(--cg-warning)',
                        }}
                      >
                        {item.severity === 'error' ? (
                          <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
                        ) : (
                          <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                        )}
                        {item.reasons[0]}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenProduct(item.id, item.targetTab)}
                    className="cg-btn shrink-0 inline-flex items-center gap-1 rounded-lg border border-[var(--cg-border-strong)] bg-[var(--cg-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--cg-text)] hover:border-[var(--cg-accent)]"
                  >
                    Fix <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenBulkCreate}
          className="cg-btn w-full inline-flex items-center justify-center gap-2 rounded-[10px] bg-[var(--cg-accent)] px-4 py-2.5 text-sm font-semibold text-[var(--cg-text-on-accent)] hover:opacity-90"
        >
          <Sparkles className="h-4 w-4" aria-hidden="true" />
          Open Bulk AI Catalog Studio
        </button>
      </section>
    </div>
  );
};
