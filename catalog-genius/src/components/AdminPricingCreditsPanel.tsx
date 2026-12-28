import React, { useCallback, useEffect, useState } from 'react';
import { Check, Coins, CreditCard, Loader2, Save } from 'lucide-react';
import { api } from '../api/client';

interface PlanConfig {
  id: string;
  name: string;
  monthlyPriceInr: number;
  yearlyPriceInr: number;
  monthlyCredits: number;
  features: string[];
  bulkCreateEnabled: boolean;
  mcpEnabled: boolean;
  brandAssetsEnabled: boolean;
  priorityProcessing: boolean;
}

interface BillingState {
  activePlanId: string;
  billingCycle: 'monthly' | 'yearly';
  remainingCredits: number;
  usedCredits: number;
  creditHistory: Array<{ id: string; timestamp: string; delta: number; reason: string }>;
}

export const AdminPricingCreditsPanel: React.FC<{ onToast: (msg: string) => void }> = ({
  onToast,
}) => {
  const [plans, setPlans] = useState<PlanConfig[]>([]);
  const [billing, setBilling] = useState<BillingState | null>(null);
  const [cycle, setCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadBilling = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getBillingState();
      setPlans(res.plans || []);
      setBilling(res.billing);
      setCycle(res.billing?.billingCycle || 'monthly');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load pricing & credits.');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    loadBilling();
  }, [loadBilling]);

  const handleSavePlans = async (activePlanId = billing?.activePlanId) => {
    if (saving || plans.length === 0) return;
    setSaving(true);
    try {
      const res = await api.updatePlansConfig({
        plans,
        activePlanId,
        billingCycle: cycle,
      });
      setPlans(res.plans);
      setBilling(res.billing);
      onToast('Subscription plan configuration saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save plan configuration.');
    } finally {
      setSaving(false);
    }
  };

  const handleAllocateDemoCredits = async (amount: number) => {
    try {
      const res = await api.allocateCredits(
        amount,
        'Admin demo credit top-up (no live payment gateway connected)'
      );
      setBilling(res.billing);
      onToast(`Added ${amount} credits to workspace balance.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to allocate credits.');
    }
  };

  if (loading) {
    return <p className="text-xs text-muted">Loading pricing plans and credits...</p>;
  }

  return (
    <div className="space-y-6">
      {/* Credit Summary */}
      <div className="rounded-xl border border-line bg-surface p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-serif text-2xl text-espresso flex items-center gap-2 font-medium tracking-tight">
            <Coins className="h-4 w-4 text-terracotta-deep" /> Credits &amp; Subscription Management
          </h2>
          <p className="text-xs text-muted mt-0.5">
            Estimated credit costs are shown before generation. Plan prices and credit caps are configurable below without editing source code.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded-xl border border-line bg-canvas px-3.5 py-2 text-xs">
            <span className="text-muted">Remaining Credits: </span>
            <span className="font-medium text-espresso">{billing?.remainingCredits ?? 0}</span>
          </div>
          <button
            type="button"
            onClick={() => handleAllocateDemoCredits(100)}
            className="rounded-full inline-flex items-center gap-1.5 border border-line bg-canvas px-3 py-2 text-[11px] font-medium text-espresso hover:border-line-strong"
          >
            <CreditCard className="h-3.5 w-3.5" /> +100 Demo Credits
          </button>
          <div className="rounded-full inline-flex border border-line bg-canvas p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setCycle('monthly')}
              className={`rounded-full px-3 py-1 font-medium ${cycle === 'monthly' ? 'bg-sandstone text-espresso' : 'text-muted'}`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setCycle('yearly')}
              className={`rounded-full px-3 py-1 font-medium ${cycle === 'yearly' ? 'bg-sandstone text-espresso' : 'text-muted'}`}
            >
              Yearly (Save 20%)
            </button>
          </div>
        </div>
      </div>

      {/* 4-Plan Comparison Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {plans.map((plan) => {
          const isActive = billing?.activePlanId === plan.id;
          const displayPrice =
            cycle === 'yearly' ? plan.yearlyPriceInr : plan.monthlyPriceInr;
          return (
            <div
              key={plan.id}
              className={`rounded-xl border p-5 flex flex-col justify-between space-y-4 ${
                isActive ? 'border-gold bg-canvas' : 'border-line bg-surface'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-serif text-lg text-espresso font-medium tracking-tight">{plan.name}</h3>
                  {isActive && (
                    <span className="rounded-full border border-gold bg-gold-tint px-2 py-0.5 text-[11px] font-medium text-gold-ink">
                      Active
                    </span>
                  )}
                </div>
                <p className="font-serif text-3xl font-medium tracking-tight text-espresso">
                  ₹{displayPrice.toLocaleString('en-IN')}
                  <span className="font-sans text-xs font-normal tracking-normal text-muted">
                    /{cycle === 'yearly' ? 'yr' : 'mo'}
                  </span>
                </p>

                {/* Admin-configurable Price & Credit Inputs */}
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <label className="block">
                    <span className="text-muted">Monthly (₹)</span>
                    <input
                      type="number"
                      min={0}
                      value={plan.monthlyPriceInr}
                      onChange={(e) =>
                        setPlans((prev) =>
                          prev.map((p) =>
                            p.id === plan.id
                              ? { ...p, monthlyPriceInr: Math.max(0, Number(e.target.value) || 0) }
                              : p
                          )
                        )
                      }
                      className="rounded-lg mt-0.5 w-full border border-line bg-paper px-2 py-1 text-espresso"
                    />
                  </label>
                  <label className="block">
                    <span className="text-muted">Credits / mo</span>
                    <input
                      type="number"
                      min={0}
                      value={plan.monthlyCredits}
                      onChange={(e) =>
                        setPlans((prev) =>
                          prev.map((p) =>
                            p.id === plan.id
                              ? { ...p, monthlyCredits: Math.max(0, Number(e.target.value) || 0) }
                              : p
                          )
                        )
                      }
                      className="rounded-lg mt-0.5 w-full border border-line bg-paper px-2 py-1 text-espresso"
                    />
                  </label>
                </div>

                <ul className="space-y-1.5 text-xs text-muted">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-start gap-1.5">
                      <Check className="h-3.5 w-3.5 text-success shrink-0 mt-0.5" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                onClick={() => handleSavePlans(plan.id)}
                className={`w-full rounded-full py-2 text-xs font-medium border ${
                  isActive
                    ? 'border-line-strong bg-sandstone text-espresso'
                    : 'border-terracotta bg-terracotta text-white hover:border-terracotta-hover hover:bg-terracotta-hover'
                }`}
              >
                {isActive ? 'Current Plan' : 'Select Plan'}
              </button>
            </div>
          );
        })}
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          disabled={saving}
          onClick={() => handleSavePlans()}
          className="rounded-full inline-flex items-center gap-1.5 border border-terracotta bg-terracotta px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          Save Plan Limits &amp; Pricing
        </button>
      </div>
    </div>
  );
};
