import React, { useCallback, useEffect, useState } from 'react';
import { History, Loader2, Palette, Plus, RotateCcw, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { api } from '../api/client';
import { ProductListing } from '../types/catalog';
import { ImageCompareSlider } from './ImageCompareSlider';

interface BrandAssetsPanelProps {
  activeListing?: ProductListing;
  onToast: (msg: string) => void;
}

const ASSET_TYPES = [
  { id: 'logo', label: 'Company Logo' },
  { id: 'label', label: 'Product Label' },
  { id: 'font', label: 'Brand Font' },
  { id: 'packaging', label: 'Packaging Design' },
  { id: 'palette', label: 'Brand Color Palette' },
  { id: 'reference', label: 'Reference Product Photo' },
];

export const AdminBrandAssetsPanel: React.FC<BrandAssetsPanelProps> = ({
  activeListing,
  onToast,
}) => {
  const [assets, setAssets] = useState<
    Array<{ id: string; type: string; name: string; value: string; notes: string; createdAt: string }>
  >([]);
  const [activity, setActivity] = useState<
    Array<{ id: string; timestamp: string; productId?: string; action: string; summary: string; snapshot?: unknown }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [assetType, setAssetType] = useState('logo');
  const [assetName, setAssetName] = useState('');
  const [assetValue, setAssetValue] = useState('');
  const [assetNotes, setAssetNotes] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [bRes, aRes] = await Promise.all([api.getBrandAssets(), api.getActivityHistory()]);
      setAssets(bRes.assets || []);
      setActivity(aRes.activity || []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load brand assets.');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleFilePick = (file?: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAssetValue(reader.result);
        if (!assetName) setAssetName(file.name.replace(/\.[^.]+$/, ''));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAddAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assetName.trim() || !assetValue.trim() || saving) return;
    setSaving(true);
    try {
      const res = await api.addBrandAsset({
        type: assetType,
        name: assetName.trim(),
        value: assetValue.trim(),
        notes: assetNotes.trim(),
      });
      setAssets(res.assets || []);
      setAssetName('');
      setAssetValue('');
      setAssetNotes('');
      onToast('Brand asset saved as source of truth.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save brand asset.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAsset = async (id: string) => {
    try {
      const res = await api.deleteBrandAsset(id);
      setAssets(res.assets || []);
      onToast('Brand asset removed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to remove asset.');
    }
  };

  const handleRestore = async (id: string) => {
    try {
      await api.restoreActivitySnapshot(id);
      onToast('Restored product version from activity history.');
      loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Snapshot restore failed.');
    }
  };

  const primaryBefore = activeListing?.images?.[0]?.url || '';
  const compareAfter = activeListing?.images?.[1]?.url || primaryBefore;

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-line bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-serif text-2xl text-espresso flex items-center gap-2 font-medium tracking-tight">
              <Palette className="h-4 w-4 text-terracotta-deep" /> Brand Asset Library (Source of Truth)
            </h2>
            <p className="text-xs text-muted mt-0.5">
              Store official logos, labels, fonts, packaging, and palettes. Used to preserve trademark accuracy and flag uncertain reproductions.
            </p>
          </div>
          <span className="rounded-full inline-flex items-center gap-1 border border-line bg-canvas px-2.5 py-1 text-[11px] font-medium uppercase text-success">
            <ShieldCheck className="h-3.5 w-3.5" /> Trademark Guard Active
          </span>
        </div>

        <form onSubmit={handleAddAsset} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <label className="block">
            <span className="mb-1 block text-[11px] uppercase tracking-widest text-muted">Asset Type</span>
            <select
              value={assetType}
              onChange={(e) => setAssetType(e.target.value)}
              className="rounded-lg w-full border border-line bg-paper px-3 py-2 text-espresso"
            >
              {ASSET_TYPES.map((t) => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] uppercase tracking-widest text-muted">Asset Name</span>
            <input
              type="text"
              value={assetName}
              onChange={(e) => setAssetName(e.target.value)}
              placeholder="e.g., Primary Monogram Logo"
              className="rounded-lg w-full border border-line bg-paper px-3 py-2 text-espresso"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] uppercase tracking-widest text-muted">
              Image URL / Hex / Font Name
            </span>
            <input
              type="text"
              value={assetValue}
              onChange={(e) => setAssetValue(e.target.value)}
              placeholder="#A85D35 or Playfair Display or upload →"
              className="rounded-lg w-full border border-line bg-paper px-3 py-2 text-espresso"
            />
          </label>
          <div className="flex items-end gap-2">
            <label className="rounded-full inline-flex cursor-pointer items-center gap-1.5 border border-line bg-canvas px-3 py-2 text-[11px] font-medium text-espresso hover:border-line-strong">
              <Upload className="h-3.5 w-3.5" /> Upload
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => handleFilePick(e.target.files?.[0])}
              />
            </label>
            <button
              type="submit"
              disabled={saving || !assetName.trim() || !assetValue.trim()}
              className="rounded-full inline-flex flex-1 items-center justify-center gap-1.5 border border-terracotta bg-terracotta px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              Save Asset
            </button>
          </div>
        </form>

        {loading ? (
          <p className="text-xs text-muted">Loading brand assets...</p>
        ) : assets.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line p-6 text-center text-xs text-muted">
            No brand assets uploaded yet. Add a logo, palette hex, font, or reference photo above.
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {assets.map((a) => (
              <div key={a.id} className="rounded-xl border border-line bg-canvas p-3 flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <span className="rounded-full inline-block border border-line px-1.5 py-0.5 text-[9px] font-medium uppercase text-terracotta-deep">
                    {a.type}
                  </span>
                  <p className="text-xs font-medium text-espresso truncate">{a.name}</p>
                  {a.value.startsWith('data:image') || /^https?:\/\//i.test(a.value) ? (
                    <img src={a.value} alt={a.name} className="rounded-lg h-14 w-14 object-contain border border-line bg-black" />
                  ) : (
                    <p className="text-[11px] font-mono text-muted truncate">{a.value}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteAsset(a.id)}
                  aria-label={`Delete ${a.name}`}
                  className="p-1.5 text-muted hover:text-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Before / After Image Comparison Slider */}
      {primaryBefore && (
        <div className="rounded-xl border border-line bg-surface p-5 space-y-3">
          <h3 className="font-serif text-lg text-espresso font-medium tracking-tight">
            Before &amp; After Fidelity Comparison ({activeListing?.generatedTitle || 'Active Product'})
          </h3>
          <ImageCompareSlider beforeUrl={primaryBefore} afterUrl={compareAfter} />
        </div>
      )}

      {/* Activity History */}
      <div className="rounded-xl border border-line bg-surface p-5 space-y-3">
        <h3 className="font-serif text-lg text-espresso flex items-center gap-2 font-medium tracking-tight">
          <History className="h-4 w-4 text-terracotta-deep" /> Catalog Activity History
        </h3>
        {activity.length === 0 ? (
          <p className="text-xs text-muted">No modification history recorded yet.</p>
        ) : (
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {activity.map((act) => (
              <div
                key={act.id}
                className="rounded-xl flex items-center justify-between gap-3 border border-line bg-canvas px-3 py-2 text-xs"
              >
                <div>
                  <p className="font-medium text-espresso">{act.summary}</p>
                  <p className="text-[10px] text-muted">
                    {act.action} • {new Date(act.timestamp).toLocaleString()}
                  </p>
                </div>
                {Boolean(act.snapshot) && (
                  <button
                    type="button"
                    onClick={() => handleRestore(act.id)}
                    className="rounded-full inline-flex items-center gap-1 border border-line px-2.5 py-1 text-xs font-medium text-espresso hover:border-line-strong"
                  >
                    <RotateCcw className="h-3 w-3" /> Restore
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
