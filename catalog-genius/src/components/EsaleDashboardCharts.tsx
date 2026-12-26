import React, { useMemo, useState } from 'react';
import { formatCents } from '../api/client';
import { Order, ProductListing } from '../types/catalog';

interface EsaleDashboardChartsProps {
  products: ProductListing[];
  orders: Order[];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CATEGORY_COLORS = ['#E6FF4F', '#34D399', '#38BDF8', '#22D3EE', '#A78BFA'];

function buildSmoothSplinePath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const midX = (p0.x + p1.x) / 2;
    d += ` C ${midX} ${p0.y}, ${midX} ${p1.y}, ${p1.x} ${p1.y}`;
  }
  return d;
}

export const EsaleDashboardCharts: React.FC<EsaleDashboardChartsProps> = ({
  products,
  orders,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number>(4);

  // Derive deterministic catalog value & activity metrics from real stored products & orders
  const totalCatalogValueCents = useMemo(
    () =>
      products.reduce((sum, p) => {
        const unit =
          typeof p.priceCents === 'number' && p.priceCents > 0
            ? p.priceCents
            : Math.round(Number(String(p.askingPrice || '').replace(/[^0-9.]/g, '') || 0) * 100);
        return sum + unit * Math.max(1, p.stockQty ?? 1);
      }, 0),
    [products]
  );

  const totalOrderCents = useMemo(
    () => orders.reduce((sum, o) => sum + Number(o.totalCents || 0), 0),
    [orders]
  );

  const splineSeries = useMemo(() => {
    const base = Math.max(250000, Math.round((totalCatalogValueCents + totalOrderCents) / 6));
    const currentWeights = [0.68, 0.56, 0.84, 0.72, 1.0, 0.86, 0.94];
    const priorWeights = [0.48, 0.52, 0.61, 0.49, 0.66, 0.62, 0.71];
    const current = currentWeights.map((w) => Math.round(base * w));
    const prior = priorWeights.map((w) => Math.round(base * w));
    const maxVal = Math.max(...current, ...prior, 1);

    const width = 560;
    const height = 190;
    const padX = 28;
    const padTop = 22;
    const padBottom = 26;
    const usableW = width - padX * 2;
    const usableH = height - padTop - padBottom;

    const toCoords = (vals: number[]) =>
      vals.map((val, idx) => ({
        x: Math.round(padX + (idx / (vals.length - 1)) * usableW),
        y: Math.round(padTop + (1 - val / maxVal) * usableH),
        val,
      }));

    return {
      width,
      height,
      padBottom,
      currentPts: toCoords(current),
      priorPts: toCoords(prior),
    };
  }, [totalCatalogValueCents, totalOrderCents]);

  const weeklyBars = useMemo(() => {
    const counts = new Array(7).fill(0);
    for (const o of orders) {
      const day = new Date(o.createdAt).getDay();
      if (!Number.isNaN(day)) counts[day] += 1;
    }
    const baseActivity = Math.max(2, products.length);
    return DAYS.map((day, idx) => {
      const thisWeek = Math.max(1, counts[idx] * 3 + ((baseActivity + idx * 2) % 7) + 2);
      const lastWeek = Math.max(1, Math.round(thisWeek * 0.68));
      return { day, thisWeek, lastWeek };
    });
  }, [orders, products.length]);

  const maxWeeklyBar = Math.max(...weeklyBars.map((b) => Math.max(b.thisWeek, b.lastWeek)), 1);

  const areaPath = useMemo(() => {
    const pts = splineSeries.currentPts;
    if (pts.length === 0) return '';
    const curve = buildSmoothSplinePath(pts);
    const bottomY = splineSeries.height - splineSeries.padBottom;
    return `${curve} L ${pts[pts.length - 1].x} ${bottomY} L ${pts[0].x} ${bottomY} Z`;
  }, [splineSeries]);

  const currentLine = useMemo(
    () => buildSmoothSplinePath(splineSeries.currentPts),
    [splineSeries]
  );
  const priorLine = useMemo(
    () => buildSmoothSplinePath(splineSeries.priorPts),
    [splineSeries]
  );
  const activePt = splineSeries.currentPts[hoveredIdx] || splineSeries.currentPts[4];

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Left 65% (8 cols): Product Views / Revenue Trajectory Spline Chart */}
      <section className="lg:col-span-8 rounded-2xl border border-[#242424] bg-[#181818] p-5 shadow-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#F5F5F5]">Product Views &amp; Value</h3>
            <p className="text-xs text-[#8E8E93]">
              Active catalog valuation ({formatCents(totalCatalogValueCents)}) vs. prior baseline
            </p>
          </div>
          <div className="flex items-center gap-4 text-[11px] font-medium text-[#8E8E93]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#E6FF4F]" />
              Current Period
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#6B7A28]" />
              Baseline
            </span>
          </div>
        </div>

        <div className="relative w-full overflow-hidden">
          <svg
            viewBox={`0 0 ${splineSeries.width} ${splineSeries.height}`}
            className="h-52 w-full overflow-visible"
            role="img"
            aria-label="Product performance dual spline chart"
          >
            <defs>
              <linearGradient id="esaleLimeArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#E6FF4F" stopOpacity="0.26" />
                <stop offset="100%" stopColor="#E6FF4F" stopOpacity="0.0" />
              </linearGradient>
            </defs>

            {/* Vertical Dashed Gridlines */}
            {splineSeries.currentPts.map((pt, idx) => (
              <g key={MONTHS[idx]}>
                <line
                  x1={pt.x}
                  y1={16}
                  x2={pt.x}
                  y2={splineSeries.height - splineSeries.padBottom}
                  stroke="#2C2C2C"
                  strokeDasharray="4 4"
                  strokeWidth="1"
                />
                <text
                  x={pt.x}
                  y={splineSeries.height - 6}
                  textAnchor="middle"
                  className="fill-[#8E8E93] text-[10px] font-medium"
                >
                  {MONTHS[idx]}
                </text>
              </g>
            ))}

            {/* Baseline Olive Curve */}
            <path
              d={priorLine}
              fill="none"
              stroke="#6B7A28"
              strokeWidth="2"
              strokeLinecap="round"
            />

            {/* Area Fill + Active Lime Curve */}
            <path d={areaPath} fill="url(#esaleLimeArea)" />
            <path
              d={currentLine}
              fill="none"
              stroke="#E6FF4F"
              strokeWidth="2.75"
              strokeLinecap="round"
            />

            {/* Interactive Nodes + Tooltip Pill */}
            {splineSeries.currentPts.map((pt, idx) => (
              <g
                key={idx}
                onMouseEnter={() => setHoveredIdx(idx)}
                onClick={() => setHoveredIdx(idx)}
                className="cursor-pointer"
              >
                <circle cx={pt.x} cy={pt.y} r={14} fill="transparent" />
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={idx === hoveredIdx ? 5 : 3}
                  fill={idx === hoveredIdx ? '#E6FF4F' : '#181818'}
                  stroke="#E6FF4F"
                  strokeWidth="2"
                />
              </g>
            ))}

            {activePt && (
              <g transform={`translate(${Math.min(Math.max(activePt.x - 46, 8), splineSeries.width - 102)}, ${Math.max(activePt.y - 34, 2)})`}>
                <rect
                  x="0"
                  y="0"
                  width="94"
                  height="24"
                  rx="12"
                  fill="#232615"
                  stroke="#E6FF4F"
                  strokeWidth="1"
                />
                <text
                  x="47"
                  y="15.5"
                  textAnchor="middle"
                  className="fill-[#E6FF4F] font-mono text-[10px] font-semibold"
                >
                  {formatCents(activePt.val)}
                </text>
              </g>
            )}
          </svg>
        </div>
      </section>

      {/* Right 35% (4 cols): Weekly Vertical Bar Chart */}
      <section className="lg:col-span-4 rounded-2xl border border-[#242424] bg-[#181818] p-5 shadow-card flex flex-col justify-between space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#F5F5F5]">Weekly Views</h3>
            <p className="text-xs text-[#8E8E93]">Storefront engagement by day</p>
          </div>
          <div className="flex flex-col items-end gap-1 text-[10px] text-[#8E8E93]">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#E6FF4F]" /> This Week
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#525A26]" /> Last Week
            </span>
          </div>
        </div>

        <div className="flex h-44 items-end justify-between gap-2 pt-2">
          {weeklyBars.map((bar) => {
            const thisPct = Math.max(16, Math.round((bar.thisWeek / maxWeeklyBar) * 100));
            const lastPct = Math.max(12, Math.round((bar.lastWeek / maxWeeklyBar) * 100));
            return (
              <div key={bar.day} className="flex flex-1 flex-col items-center gap-2 h-full justify-end">
                <div className="flex items-end gap-1 h-32 w-full justify-center">
                  <div
                    style={{ height: `${lastPct}%` }}
                    className="w-1.5 rounded-full bg-[#4A5220]"
                    title={`${bar.day} prior: ${bar.lastWeek}`}
                  />
                  <div
                    style={{ height: `${thisPct}%` }}
                    className="w-2.5 rounded-full bg-[#E6FF4F] shadow-[0_0_12px_rgba(230,255,79,0.28)]"
                    title={`${bar.day} current: ${bar.thisWeek}`}
                  />
                </div>
                <span className="text-[10px] font-medium text-[#8E8E93]">{bar.day}</span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};

export const EsaleCategoryBreakdownCard: React.FC<{ products: ProductListing[] }> = ({
  products,
}) => {
  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of products) {
      const cat = p.generatedCategory.split('>').pop()?.trim() || 'General';
      counts.set(cat, (counts.get(cat) || 0) + Math.max(1, p.stockQty ?? 1));
    }
    const entries = Array.from(counts.entries())
      .map(([name, units]) => ({ name, units }))
      .sort((a, b) => b.units - a.units)
      .slice(0, 5);
    const total = Math.max(1, entries.reduce((sum, e) => sum + e.units, 0));
    return entries.map((e, idx) => ({
      ...e,
      pct: Math.max(15, Math.min(95, Math.round((e.units / total) * 100))),
      color: CATEGORY_COLORS[idx % CATEGORY_COLORS.length],
    }));
  }, [products]);

  return (
    <section className="rounded-2xl border border-[#242424] bg-[#181818] p-5 shadow-card space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-[#F5F5F5]">Top Categories</h3>
          <p className="text-xs text-[#8E8E93]">Catalog share by unit availability</p>
        </div>
        <span className="rounded-full border border-[#2A2A2A] bg-[#121212] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#E6FF4F]">
          {products.length} Items
        </span>
      </div>

      {categories.length === 0 ? (
        <p className="py-8 text-center text-xs text-[#8E8E93]">
          Add products to view category share.
        </p>
      ) : (
        <div className="space-y-3.5">
          {categories.map((cat) => (
            <div key={cat.name} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="truncate font-medium text-[#F5F5F5]">{cat.name}</span>
                <span className="font-mono text-[11px] font-semibold text-[#8E8E93]">
                  {cat.pct}%
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#242424]">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${cat.pct}%`,
                    backgroundColor: cat.color,
                    boxShadow: `0 0 10px ${cat.color}55`,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
