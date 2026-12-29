import React, { useEffect, useState } from 'react';
import { Loader2, Plus, Tag, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import type { CheckoutSettings, Coupon } from '../types/catalog';

const inputClass = 'w-full rounded-lg border border-line bg-paper px-2.5 py-1.5 text-xs text-espresso focus:border-espresso focus:outline-none';
const list = (text: string) => text.split(',').map((t) => t.trim()).filter(Boolean);
const day = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '');
const newCoupon: Coupon = {
  code: '', type: 'percent', percent: 10, amountCents: null, enabled: true, startsAt: null, expiresAt: null,
  minSubtotalCents: null, maxUses: null, maxUsesPerCustomer: null, productIds: [], categories: [],
};

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block text-xs">
    <span className="mb-1 block text-[11px] text-muted">{label}</span>
    {children}
  </label>
);

/** An amount in rupees, or empty. */
const Amount: React.FC<{ cents: number | null; empty?: string; onChange: (cents: number | null) => void }> = ({ cents, empty = '0', onChange }) => (
  <input
    type="number" min={0} step="0.01" value={cents === null ? '' : cents / 100} placeholder={empty} className={inputClass}
    onChange={(e) => onChange(e.target.value === '' ? null : Math.round(Number(e.target.value) * 100))}
  />
);
const Count: React.FC<{ value: number | null; onChange: (value: number | null) => void }> = ({ value, onChange }) => (
  <input
    type="number" min={1} value={value ?? ''} placeholder="No limit" className={inputClass}
    onChange={(e) => onChange(e.target.value === '' ? null : Math.floor(Number(e.target.value)))}
  />
);

/** Shipping prices, tax and coupons. The server uses these for every order. */
export const CheckoutSettingsPanel: React.FC = () => {
  const [settings, setSettings] = useState<CheckoutSettings | null>(null);
  const [uses, setUses] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api
      .getCheckoutSettings()
      .then((res) => {
        setSettings(res.settings);
        setUses(res.uses);
      })
      .catch((err) => setMessage({ ok: false, text: err instanceof Error ? err.message : 'The checkout settings could not be loaded.' }));
  }, []);

  const change = (patch: Partial<CheckoutSettings>) => {
    setMessage(null);
    setSettings((prev) => prev && { ...prev, ...patch });
  };
  const changeCoupon = (index: number, patch: Partial<Coupon>) =>
    settings && change({ coupons: settings.coupons.map((c, i) => (i === index ? { ...c, ...patch } : c)) });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      setSettings((await api.saveCheckoutSettings(settings)).settings);
      setMessage({ ok: true, text: 'Saved. New orders use these settings.' });
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : 'The settings could not be saved.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-4 rounded-xl border border-line bg-surface p-5 shadow-soft">
      <div>
        <h2 className="inline-flex items-center gap-2 font-serif text-2xl font-medium tracking-tight text-espresso">
          <Tag className="h-4 w-4" /> Shipping, tax &amp; coupons
        </h2>
        <p className="text-xs text-muted">The server works out every order total from these settings.</p>
      </div>
      {settings && (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Standard shipping ₹">
              <Amount cents={settings.shipping.standardCents} onChange={(v) => change({ shipping: { ...settings.shipping, standardCents: v ?? 0 } })} />
            </Field>
            <Field label="Express shipping ₹">
              <Amount cents={settings.shipping.expressCents} onChange={(v) => change({ shipping: { ...settings.shipping, expressCents: v ?? 0 } })} />
            </Field>
            <Field label="Free standard shipping from ₹">
              <Amount cents={settings.shipping.freeStandardOverCents} empty="Never free" onChange={(v) => change({ shipping: { ...settings.shipping, freeStandardOverCents: v } })} />
            </Field>
            <Field label="Tax % (0 = none)">
              <input type="number" min={0} max={100} step="0.01" value={settings.taxPercent} onChange={(e) => change({ taxPercent: Number(e.target.value) })} className={inputClass} />
            </Field>
          </div>

          <ul className="space-y-3">
            {settings.coupons.map((c, i) => (
              <li key={i} className="space-y-3 rounded-xl border border-line bg-canvas p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <label className="inline-flex items-center gap-2 text-espresso">
                    <input type="checkbox" checked={c.enabled} onChange={(e) => changeCoupon(i, { enabled: e.target.checked })} className="accent-espresso" />
                    Active
                  </label>
                  <span className="text-[11px] text-muted">Used {uses[c.code] || 0} time{uses[c.code] === 1 ? '' : 's'}</span>
                  <button type="button" aria-label={`Remove coupon ${c.code}`} onClick={() => change({ coupons: settings.coupons.filter((_, x) => x !== i) })} className="p-1 text-muted hover:text-danger">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Code">
                    <input required value={c.code} onChange={(e) => changeCoupon(i, { code: e.target.value.toUpperCase() })} className={inputClass} />
                  </Field>
                  <Field label="Discount type">
                    <select value={c.type} onChange={(e) => changeCoupon(i, { type: e.target.value as Coupon['type'] })} className={inputClass}>
                      <option value="percent">Percentage</option>
                      <option value="fixed">Fixed amount</option>
                    </select>
                  </Field>
                  <Field label={c.type === 'percent' ? 'Discount %' : 'Discount ₹'}>
                    {c.type === 'percent' ? (
                      <input type="number" min={0.01} max={100} step="0.01" value={c.percent ?? ''} onChange={(e) => changeCoupon(i, { percent: e.target.value === '' ? null : Number(e.target.value) })} className={inputClass} />
                    ) : (
                      <Amount cents={c.amountCents} onChange={(v) => changeCoupon(i, { amountCents: v })} />
                    )}
                  </Field>
                  <Field label="Starts">
                    <input type="datetime-local" value={day(c.startsAt)} onChange={(e) => changeCoupon(i, { startsAt: e.target.value ? new Date(e.target.value).toISOString() : null })} className={inputClass} />
                  </Field>
                  <Field label="Expires">
                    <input type="datetime-local" value={day(c.expiresAt)} onChange={(e) => changeCoupon(i, { expiresAt: e.target.value ? new Date(e.target.value).toISOString() : null })} className={inputClass} />
                  </Field>
                  <Field label="Minimum order ₹">
                    <Amount cents={c.minSubtotalCents} empty="None" onChange={(v) => changeCoupon(i, { minSubtotalCents: v })} />
                  </Field>
                  <Field label="Total uses">
                    <Count value={c.maxUses} onChange={(v) => changeCoupon(i, { maxUses: v })} />
                  </Field>
                  <Field label="Uses per customer">
                    <Count value={c.maxUsesPerCustomer} onChange={(v) => changeCoupon(i, { maxUsesPerCustomer: v })} />
                  </Field>
                  <Field label="Only these categories">
                    <input defaultValue={c.categories.join(', ')} onBlur={(e) => changeCoupon(i, { categories: list(e.target.value) })} placeholder="All" className={inputClass} />
                  </Field>
                  <Field label="Only these product IDs">
                    <input defaultValue={c.productIds.join(', ')} onBlur={(e) => changeCoupon(i, { productIds: list(e.target.value) })} placeholder="All" className={inputClass} />
                  </Field>
                </div>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => change({ coupons: [...settings.coupons, newCoupon] })} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-canvas px-3.5 py-2 text-xs font-medium text-espresso hover:border-line-strong">
              <Plus className="h-3.5 w-3.5" /> Add coupon
            </button>
            <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 rounded-full border border-terracotta bg-terracotta px-4 py-2 text-xs font-medium text-white hover:bg-terracotta-hover disabled:opacity-50">
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Save
            </button>
          </div>
        </>
      )}
      {!settings && !message && <p className="text-xs text-muted">Loading…</p>}
      {message && <p role={message.ok ? 'status' : 'alert'} className={`text-xs ${message.ok ? 'text-success' : 'text-danger'}`}>{message.text}</p>}
    </form>
  );
};
