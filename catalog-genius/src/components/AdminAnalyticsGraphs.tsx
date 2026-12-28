import React, { useMemo, useState } from 'react';
import { BarChart3, Calendar, IndianRupee, Layers, TrendingUp } from 'lucide-react';
import { formatCents } from '../api/client';
import { Order, ProductListing } from '../types/catalog';

interface AdminAnalyticsGraphsProps {
  products: ProductListing[];
  orders: Order[];
}

const WEEK_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CATEGORY_COLORS = ['#A85D35', '#10B981', '#38BDF8', '#F59E0B', '#A78BFA'];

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

export const AdminAnalyticsGraphs: React.FC<AdminAnalyticsGraphsProps> = ({
  products,
  orders,
}) => {
  const [activeMonthIdx, setActiveMonthIdx] = useState<number>(5);
  const [activeValueIdx, setActiveValueIdx] = useState<number>(0);
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);

  // 1. Real Monthly Revenue & Order Volume (last 6 calendar months from actual orders)
  const monthlySeries = useMemo(() => {
    const now = new Date();
    const buckets: Array<{
      key: string;
      label: string;
      revenueCents: number;
      orderCount: number;
    }> = [];

    for (let offset = 5; offset >= 0; offset--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-IN', { month: 'short' });
      buckets.push({ key, label, revenueCents: 0, orderCount: 0 });
    }

    const byKey = new Map(buckets.map((b) => [b.key, b]));
    for (const o of orders) {
      const dt = new Date(o.createdAt);
      if (Number.isNaN(dt.getTime())) continue;
      const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
      const bucket = byKey.get(key);
      if (bucket) {
        bucket.revenueCents += Number(o.totalCents || 0);
        bucket.orderCount += 1;
      }
    }
    return buckets;
  }, [orders]);

  const maxMonthlyRevenue = Math.max(...monthlySeries.map((m) => m.revenueCents), 1);
  const sixMonthRevenueCents = useMemo(
    () => monthlySeries.reduce((s, m) => s + m.revenueCents, 0),
    [monthlySeries]
  );
  const totalRevenueCents = useMemo(
    () => orders.reduce((s, o) => s + Number(o.totalCents || 0), 0),
    [orders]
  );
  const totalUnitPriceCents = useMemo(
    () =>
      products.reduce((s, p) => {
        const unitCents =
          typeof p.priceCents === 'number' && p.priceCents > 0
            ? p.priceCents
            : Math.round(Number(String(p.askingPrice || '').replace(/[^0-9.]/g, '') || 0) * 100);
        return s + unitCents;
      }, 0),
    [products]
  );
  const allCatalogValueCents = useMemo(
    () =>
      products.reduce((s, p) => {
        const unitCents =
          typeof p.priceCents === 'number' && p.priceCents > 0
            ? p.priceCents
            : Math.round(Number(String(p.askingPrice || '').replace(/[^0-9.]/g, '') || 0) * 100);
        const stock = Math.max(1, p.stockQty ?? 1);
        return s + unitCents * stock;
      }, 0),
    [products]
  );

  // 2. Product Views & Value Dual-Spline Series (across live products sorted or indexed cleanly)
  const productValueChart = useMemo(() => {
    const items = (products.length > 0 ? products.slice(0, 7) : []).map((p) => {
      const unitCents =
        typeof p.priceCents === 'number' && p.priceCents > 0
          ? p.priceCents
          : Math.round(Number(String(p.askingPrice || '').replace(/[^0-9.]/g, '') || 0) * 100);
      const stock = Math.max(1, p.stockQty ?? 1);
      const inventoryValueCents = unitCents * stock;
      const orderQty = orders.reduce(
        (sum, o) =>
          sum +
          (o.items || [])
            .filter((i) => i.productId === p.id)
            .reduce((q, i) => q + Number(i.quantity || 0), 0),
        0
      );
      return {
        label: (p.generatedTitle || p.productNameInput).slice(0, 10),
        fullTitle: p.generatedTitle || p.productNameInput,
        valueCents: inventoryValueCents,
        unitCents,
        orderQty,
      };
    });

    const width = 460;
    const height = 175;
    const padX = 28;
    const padTop = 26;
    const padBottom = 26;
    const usableW = width - padX * 2;
    const usableH = height - padTop - padBottom;
    const maxVal = Math.max(...items.map((i) => i.valueCents), 1);

    const pts = items.map((item, idx) => ({
      x:
        items.length <= 1
          ? Math.round(width / 2)
          : Math.round(padX + (idx / (items.length - 1)) * usableW),
      y: Math.round(padTop + (1 - item.valueCents / maxVal) * usableH),
      ...item,
    }));

    const unitPts = items.map((item, idx) => ({
      x:
        items.length <= 1
          ? Math.round(width / 2)
          : Math.round(padX + (idx / (items.length - 1)) * usableW),
      y: Math.round(padTop + (1 - item.unitCents / maxVal) * usableH),
    }));

    return { width, height, padBottom, pts, unitPts };
  }, [products, orders]);

  const safeValueIdx = Math.min(activeValueIdx, Math.max(0, productValueChart.pts.length - 1));
  const activeValuePt = productValueChart.pts[safeValueIdx] || null;
  const totalCatalogValueCents = allCatalogValueCents;
  const realizedPct =
    totalCatalogValueCents > 0
      ? Math.min(100, (totalRevenueCents / totalCatalogValueCents) * 100)
      : 0;

  // 3. Weekly View Graph (Sun–Sat real orders by weekday + catalog activity)
  const weeklySeries = useMemo(() => {
    const now = Date.now();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const thisWeekOrders = new Array(7).fill(0);
    const prevWeekOrders = new Array(7).fill(0);
    const thisWeekRev = new Array(7).fill(0);

    for (const o of orders) {
      const ts = Date.parse(o.createdAt);
      if (Number.isNaN(ts)) continue;
      const day = new Date(ts).getDay();
      const age = now - ts;
      if (age <= sevenDaysMs) {
        thisWeekOrders[day] += 1;
        thisWeekRev[day] += Number(o.totalCents || 0);
      } else {
        prevWeekOrders[day] += 1;
      }
    }

    return WEEK_DAYS.map((day, idx) => ({
      day,
      thisWeek: thisWeekOrders[idx],
      prior: prevWeekOrders[idx],
      revenueCents: thisWeekRev[idx],
    }));
  }, [orders]);

  const maxWeeklyCount = Math.max(
    ...weeklySeries.map((d) => Math.max(d.thisWeek, d.prior)),
    1
  );

  // 4. Category Stock & Catalog Share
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
    const total = Math.max(1, entries.reduce((s, e) => s + e.units, 0));
    return entries.map((e, idx) => ({
      ...e,
      pct: Math.round((e.units / total) * 100),
      color: CATEGORY_COLORS[idx % CATEGORY_COLORS.length],
    }));
  }, [products]);

  const areaPath = useMemo(() => {
    const pts = productValueChart.pts;
    if (pts.length === 0) return '';
    const curve = buildSmoothSplinePath(pts);
    const bottomY = productValueChart.height - productValueChart.padBottom;
    return `${curve} L ${pts[pts.length - 1].x} ${bottomY} L ${pts[0].x} ${bottomY} Z`;
  }, [productValueChart]);

  const valueCurve = useMemo(
    () => buildSmoothSplinePath(productValueChart.pts),
    [productValueChart]
  );
  const unitCurve = useMemo(
    () => buildSmoothSplinePath(productValueChart.unitPts),
    [productValueChart]
  );

  return (
    <div className="space-y-5">
      {/* Analytics Row 1: Monthly Revenue + Product Views & Value */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Monthly Revenue Graph (Orbyte capsule bars + glowing active pill) */}
        <section className="lg:col-span-6 orbyte-glass p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="orbyte-icon-badge">
                <IndianRupee className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-[var(--cg-text)]">
                  Monthly Revenue
                </h3>
                <p className="text-[11px] text-[var(--cg-text-muted)]">
                  All-time revenue: {formatCents(totalRevenueCents)} • 6-mo: {formatCents(sixMonthRevenueCents)}
                </p>
              </div>
            </div>
            <span className="orbyte-subpill font-mono">
              {monthlySeries[activeMonthIdx]?.label}:{' '}
              {formatCents(monthlySeries[activeMonthIdx]?.revenueCents || 0)} (
              {monthlySeries[activeMonthIdx]?.orderCount || 0})
            </span>
          </div>

          <div className="flex h-48 items-end gap-3 pt-4">
            {monthlySeries.map((m, idx) => {
              const pct =
                m.revenueCents > 0
                  ? Math.max(26, Math.round((m.revenueCents / maxMonthlyRevenue) * 100))
                  : 18;
              const selected = idx === activeMonthIdx;
              const isHighlighted = m.revenueCents > 0 && selected;
              return (
                <button
                  key={m.key}
                  type="button"
                  onMouseEnter={() => setActiveMonthIdx(idx)}
                  onClick={() => setActiveMonthIdx(idx)}
                  className="flex flex-1 flex-col items-center justify-end gap-2 h-full group focus-visible:outline-none"
                >
                  <div className="relative flex w-full items-end justify-center h-36">
                    <div
                      style={{ height: `${pct}%` }}
                      className={`relative w-full max-w-[36px] rounded-full transition-all duration-300 ${
                        isHighlighted
                          ? 'orbyte-bar-glow'
                          : m.revenueCents > 0
                            ? 'bg-gradient-to-t from-[#6E7BFF]/70 to-[#FFA24C]/80 border border-white/25'
                            : 'orbyte-hatch'
                      }`}
                      title={`${m.label}: ${formatCents(m.revenueCents)} (${m.orderCount} orders)`}
                    >
                      {isHighlighted && (
                        <span className="absolute -top-2 left-1/2 -translate-x-1/2 h-3.5 w-3.5 rounded-full bg-white border-2 border-[#0b0b10] shadow-md" />
                      )}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-medium ${
                      selected ? 'font-bold text-[var(--cg-text)]' : 'text-[var(--cg-text-muted)]'
                    }`}
                  >
                    {m.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Stock Value vs All-Time Order Revenue Comparison Bar */}
          <div className="border-t border-white/10 pt-3 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold text-[var(--cg-text)]">
                Catalog Stock vs. All-Time Revenue
              </span>
              <span className="font-mono font-semibold text-[var(--cg-text-muted)]">
                {realizedPct < 0.1 && totalRevenueCents > 0
                  ? '<0.1%'
                  : `${realizedPct.toFixed(1)}%`}{' '}
                realized
              </span>
            </div>
            <div
              className="h-2.5 w-full overflow-hidden rounded-full orbyte-hatch"
              role="progressbar"
              aria-valuenow={Math.round(realizedPct)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="All-time order revenue compared to total catalog stock value"
            >
              <div
                className="h-full rounded-full orbyte-bar-glow-h transition-all duration-500"
                style={{
                  width: `${totalRevenueCents > 0 ? Math.max(4, realizedPct) : 0}%`,
                }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-[var(--cg-text-muted)]">
              <span>
                Revenue: {formatCents(totalRevenueCents)} ({orders.length}{' '}
                {orders.length === 1 ? 'order' : 'orders'})
              </span>
              <span>
                Stock: {formatCents(totalCatalogValueCents)} (unit sum {formatCents(totalUnitPriceCents)})
              </span>
            </div>
          </div>
        </section>

        {/* Product Views & Value Dual-Spline Graph (Orbyte glowing dual-wave) */}
        <section className="lg:col-span-6 orbyte-glass p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="orbyte-icon-badge">
                <TrendingUp className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-[var(--cg-text)]">
                  Product Views &amp; Value
                </h3>
                <p className="text-[11px] text-[var(--cg-text-muted)]">
                  Total stock value ({formatCents(totalCatalogValueCents)}) vs. unit pricing
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 text-[10px] text-[var(--cg-text-muted)]">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#6E7BFF]" />
                Stock Value
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#FFA24C]" />
                Unit Price
              </span>
            </div>
          </div>

          {productValueChart.pts.length === 0 ? (
            <div className="flex h-44 items-center justify-center text-xs text-[var(--cg-text-muted)]">
              Add products to plot inventory valuation.
            </div>
          ) : (
            <div className="w-full overflow-hidden">
              <svg
                viewBox={`0 0 ${productValueChart.width} ${productValueChart.height}`}
                className="h-48 w-full overflow-visible"
                role="img"
                aria-label="Product value spline chart"
              >
                <defs>
                  <linearGradient id="orbyteLineGrad" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#6E7BFF" />
                    <stop offset="50%" stopColor="#C48ED4" />
                    <stop offset="100%" stopColor="#FFA24C" />
                  </linearGradient>
                  <linearGradient id="orbyteAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#9B8FE0" stopOpacity="0.34" />
                    <stop offset="100%" stopColor="#9B8FE0" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                {productValueChart.pts.map((pt, idx) => (
                  <g key={idx}>
                    <line
                      x1={pt.x}
                      y1={14}
                      x2={pt.x}
                      y2={productValueChart.height - productValueChart.padBottom}
                      stroke="rgba(168,175,189,0.22)"
                      strokeDasharray="3 3"
                      strokeWidth="1"
                    />
                    <text
                      x={pt.x}
                      y={productValueChart.height - 6}
                      textAnchor="middle"
                      fill="#A8AFBD"
                      fontSize="9"
                    >
                      {pt.label}
                    </text>
                  </g>
                ))}

                <path
                  d={unitCurve}
                  fill="none"
                  stroke="#FFA24C"
                  strokeOpacity="0.75"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
                <path d={areaPath} fill="url(#orbyteAreaGrad)" />
                <path
                  d={valueCurve}
                  fill="none"
                  stroke="url(#orbyteLineGrad)"
                  strokeWidth="2.75"
                  strokeLinecap="round"
                />

                {productValueChart.pts.map((pt, idx) => (
                  <g
                    key={idx}
                    onMouseEnter={() => setActiveValueIdx(idx)}
                    onClick={() => setActiveValueIdx(idx)}
                    className="cursor-pointer"
                  >
                    <circle cx={pt.x} cy={pt.y} r={12} fill="transparent" />
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={idx === safeValueIdx ? 5 : 3}
                      fill={idx === safeValueIdx ? '#FFFFFF' : '#17181C'}
                      stroke={idx === safeValueIdx ? '#FFA24C' : '#9B8FE0'}
                      strokeWidth="2"
                    />
                  </g>
                ))}

                {activeValuePt && (
                  <g
                    transform={`translate(${Math.min(
                      Math.max(activeValuePt.x - 52, 6),
                      productValueChart.width - 112
                    )}, ${Math.max(activeValuePt.y - 30, 2)})`}
                  >
                    <rect
                      x="0"
                      y="0"
                      width="106"
                      height="22"
                      rx="11"
                      fill="rgba(17,17,24,0.92)"
                      stroke="rgba(255,162,76,0.7)"
                      strokeWidth="1"
                    />
                    <text
                      x="53"
                      y="14"
                      textAnchor="middle"
                      fill="#FFFFFF"
                      fontSize="9.5"
                      fontFamily="monospace"
                    >
                      {formatCents(activeValuePt.valueCents)}
                    </text>
                  </g>
                )}
              </svg>
            </div>
          )}
        </section>
      </div>

      {/* Analytics Row 2: Weekly View Graph + Category Distribution */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Weekly View Bar Graph (Sun–Sat) */}
        <section className="lg:col-span-7 orbyte-glass p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="orbyte-icon-badge">
                <Calendar className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-[var(--cg-text)]">
                  Weekly View &amp; Order Pulse
                </h3>
                <p className="text-[11px] text-[var(--cg-text-muted)]">
                  {hoveredDayIdx !== null
                    ? `${weeklySeries[hoveredDayIdx].day}: ${weeklySeries[hoveredDayIdx].thisWeek} order(s) this week · ${formatCents(weeklySeries[hoveredDayIdx].revenueCents)}`
                    : 'Last 7 days vs. prior weeks by weekday (Sun–Sat)'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 text-[10px] text-[var(--cg-text-muted)]">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#6E7BFF]" />
                This Week
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#FFA24C]" />
                Prior
              </span>
            </div>
          </div>

          <div className="flex h-36 items-end justify-between gap-2 pt-2">
            {weeklySeries.map((b, idx) => {
              const thisPct =
                b.thisWeek > 0 ? Math.max(24, Math.round((b.thisWeek / maxWeeklyCount) * 100)) : 14;
              const priorPct =
                b.prior > 0 ? Math.max(20, Math.round((b.prior / maxWeeklyCount) * 100)) : 14;
              return (
                <div
                  key={b.day}
                  onMouseEnter={() => setHoveredDayIdx(idx)}
                  onMouseLeave={() => setHoveredDayIdx(null)}
                  className="flex flex-1 flex-col items-center justify-end gap-2 h-full"
                >
                  <div className="flex items-end gap-1.5 h-24 w-full justify-center">
                    <div
                      style={{ height: `${priorPct}%` }}
                      className={`w-2.5 rounded-full transition-all duration-300 ${
                        b.prior > 0 ? 'bg-[#FFA24C]/70' : 'orbyte-hatch'
                      }`}
                      title={`${b.day} prior: ${b.prior} order(s)`}
                    />
                    <div
                      style={{ height: `${thisPct}%` }}
                      className={`w-3.5 rounded-full transition-all duration-300 ${
                        b.thisWeek > 0 ? 'orbyte-bar-glow' : 'orbyte-hatch'
                      }`}
                      title={`${b.day} this week: ${b.thisWeek} order(s)`}
                    />
                  </div>
                  <span className="text-[11px] font-medium text-[var(--cg-text-muted)]">{b.day}</span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Category Stock Breakdown */}
        <section className="lg:col-span-5 orbyte-glass p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="orbyte-icon-badge">
                <Layers className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-[var(--cg-text)]">
                  Category Stock Distribution
                </h3>
                <p className="text-[11px] text-[var(--cg-text-muted)]">Live unit inventory share</p>
              </div>
            </div>
            <span className="orbyte-subpill font-mono">
              <BarChart3 className="h-3 w-3" />
              {products.length}
            </span>
          </div>

          {categories.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--cg-text-muted)]">
              Add products to view category breakdown.
            </p>
          ) : (
            <div className="space-y-3">
              {categories.map((cat) => (
                <div key={cat.name} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="truncate font-medium text-[var(--cg-text)]">{cat.name}</span>
                    <span className="font-mono text-[11px] font-semibold text-[var(--cg-text-muted)]">
                      {cat.pct}% ({cat.units})
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full orbyte-hatch">
                    <div
                      className="h-full rounded-full orbyte-bar-glow-h transition-all duration-500"
                      style={{
                        width: `${Math.max(6, cat.pct)}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
