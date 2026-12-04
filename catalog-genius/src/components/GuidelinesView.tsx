import React from 'react';
import { AlertTriangle, Camera, FileCheck2, Info, ShieldAlert, ShieldCheck } from 'lucide-react';

export const GuidelinesView: React.FC = () => {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
          Photo &amp; Authenticity Screening Guide
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          How Catalog Genius evaluates listing readiness, what triggers each status, and how to get
          stronger results from your product photos.
        </p>
      </div>

      {/* Three Status Levels */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5">
          <div className="mb-2 inline-flex rounded-lg bg-emerald-100 p-2 text-emerald-700">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="text-sm font-bold text-emerald-950">No obvious concerns</h2>
          <p className="mt-1.5 text-xs leading-relaxed text-emerald-900/80">
            Original photos, legible labels or serials, consistent branding typography, and realistic
            pricing. Still perform a physical check before shipping.
          </p>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5">
          <div className="mb-2 inline-flex rounded-lg bg-amber-100 p-2 text-amber-800">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="text-sm font-bold text-amber-950">Needs review</h2>
          <p className="mt-1.5 text-xs leading-relaxed text-amber-900/80">
            Missing close-up label shots, soft focus on tags, missing receipt/packaging on
            high-value goods, or minor packaging anomalies worth checking.
          </p>
        </div>

        <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-5">
          <div className="mb-2 inline-flex rounded-lg bg-rose-100 p-2 text-rose-800">
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="text-sm font-bold text-rose-950">High risk</h2>
          <p className="mt-1.5 text-xs leading-relaxed text-rose-900/80">
            Multiple strong red flags such as mismatched serial typography, stock catalog cutouts,
            replica terminology, or extreme price-to-market anomalies.
          </p>
        </div>
      </div>

      {/* Checklist */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card">
          <div className="mb-3 flex items-center gap-2">
            <Camera className="h-4 w-4 text-indigo-600" aria-hidden="true" />
            <h2 className="text-sm font-bold text-slate-900">Recommended Photo Angles</h2>
          </div>
          <ul className="space-y-2 text-xs leading-relaxed text-slate-600">
            <li>• <strong>1. Natural-light front &amp; profile:</strong> Avoid pure white stock cutouts so buyers see the real item in hand.</li>
            <li>• <strong>2. Macro label / heat stamp:</strong> Sharp daylight close-up of care tags, brand logos, or hardware engravings.</li>
            <li>• <strong>3. Serial, UPC, or style tag:</strong> Include legible batch codes (e.g., STY codes, S/N stickers) when present.</li>
            <li>• <strong>4. Packaging &amp; accessories:</strong> Show retail box seals, pull-tabs, dustbags, or cables clearly.</li>
          </ul>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card">
          <div className="mb-3 flex items-center gap-2">
            <FileCheck2 className="h-4 w-4 text-indigo-600" aria-hidden="true" />
            <h2 className="text-sm font-bold text-slate-900">Seller Notes That Help AI</h2>
          </div>
          <ul className="space-y-2 text-xs leading-relaxed text-slate-600">
            <li>• <strong>Condition &amp; flaws:</strong> Mention open-box status, light wear, or missing accessories upfront.</li>
            <li>• <strong>Purchase provenance:</strong> Note authorized retailer receipts, estate origins, or warranty status.</li>
            <li>• <strong>Identifiers:</strong> Paste model numbers or style tags so attributes auto-populate accurately.</li>
            <li>• <strong>Marketplace goal:</strong> Choose eBay for spec-heavy titles, Etsy for provenance, or Shopify for clean D2C copy.</li>
          </ul>
        </div>
      </div>

      {/* Mandatory Disclaimer */}
      <div className="rounded-2xl border border-slate-200 bg-slate-100 p-5">
        <div className="flex items-start gap-3">
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-slate-700" aria-hidden="true" />
          <div className="text-xs leading-relaxed text-slate-700">
            <p className="font-bold text-slate-900">Important Limitation &amp; Disclaimer</p>
            <p className="mt-1">
              Catalog Genius provides automated pre-listing screening and copy generation to help
              online sellers catch obvious listing omissions or visual inconsistencies. Automated AI
              signals are <strong>not a guarantee, warranty, or certification of authenticity</strong>.
              For high-value luxury, designer, or sealed electronics items, always consult physical
              experts or marketplace-approved authentication services.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
