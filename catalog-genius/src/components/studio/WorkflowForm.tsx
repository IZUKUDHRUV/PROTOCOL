import React, { useEffect, useState } from 'react';
import { ImagePlus, Sparkles, X } from 'lucide-react';
import type { ProductListing, RightsConfirmation, StudioViewType } from '../../types/catalog';
import type { WorkflowSettings } from '../../types/studioWorkflow';
import { EMPTY_RIGHTS, toConfirmation } from '../../utils/imageRights';
import { ImageRightsForm } from '../ImageRightsForm';
import { PillButton } from '../ui/editorial';

export interface WorkflowFormValues {
  productId: string | null;
  productInfo: { name: string; brand: string; category: string; description: string; model: string; colour: string };
  instructions: string;
  files: File[];
  /** Set whenever there are files. */
  rights: RightsConfirmation | null;
  settings: Partial<WorkflowSettings>;
}

export const VIEW_LABELS: Record<StudioViewType, string> = {
  'white-background': 'White background',
  'three-quarter': 'Angled',
  front: 'Front',
  side: 'Side',
  rear: 'Back',
  lifestyle: 'Lifestyle',
  custom: 'Custom scene',
};
const VIEW_OPTIONS: StudioViewType[] = ['white-background', 'three-quarter', 'front', 'side', 'rear', 'lifestyle'];
const MAX_VIEWS = 4;
const MAX_FILES = 4;
const EMPTY = { name: '', brand: '', category: '', description: '', model: '', colour: '' };

export const fieldClass =
  'w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm text-espresso placeholder:text-muted/70';

const Field: React.FC<{ label: string; optional?: boolean; className?: string; children: React.ReactNode }> = ({
  label,
  optional,
  className = '',
  children,
}) => (
  <label className={`block space-y-1.5 ${className}`}>
    <span className="text-xs font-medium text-espresso">
      {label}
      {optional && <span className="font-normal text-muted"> (optional)</span>}
    </span>
    {children}
  </label>
);

const FilePreview: React.FC<{ file: File; onRemove: () => void }> = ({ file, onRemove }) => {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return (
    <div className="relative h-20 w-20 overflow-hidden rounded-lg border border-line bg-paper">
      {url && <img src={url} alt={file.name} className="h-full w-full object-cover" />}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${file.name}`}
        className="absolute right-1 top-1 rounded-full border border-line bg-surface p-1 text-espresso"
      >
        <X className="h-3 w-3" aria-hidden="true" />
      </button>
    </div>
  );
};

export const WorkflowForm: React.FC<{
  products: ProductListing[];
  searchConfigured: boolean | null;
  busy: boolean;
  onSubmit: (values: WorkflowFormValues) => void;
}> = ({ products, searchConfigured, busy, onSubmit }) => {
  const [productId, setProductId] = useState('');
  const [info, setInfo] = useState(EMPTY);
  const [instructions, setInstructions] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [rights, setRights] = useState(EMPTY_RIGHTS);
  const [views, setViews] = useState<StudioViewType[]>(['white-background', 'three-quarter']);
  const [aspectRatio, setAspectRatio] = useState('1:1');
  const [findReferences, setFindReferences] = useState(true);
  const [askMe, setAskMe] = useState(false);

  const set = (key: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setInfo((prev) => ({ ...prev, [key]: e.target.value }));

  const chooseProduct = (id: string) => {
    setProductId(id);
    const product = products.find((p) => p.id === id);
    if (!product) return;
    setInfo({
      name: product.productNameInput || product.generatedTitle,
      brand: product.vendor || '',
      category: product.generatedCategory || '',
      description: product.sellerNotes || product.generatedDescription || '',
      model: product.sku || '',
      colour: '',
    });
  };

  const confirmation = files.length > 0 ? toConfirmation(rights) : null;
  const rightsMissing = files.length > 0 && !confirmation;
  // Another set of photos needs its own answer.
  const changeFiles = (next: File[]) => {
    setFiles(next);
    if (next.length === 0 || next.length > files.length) setRights(EMPTY_RIGHTS);
  };

  const toggleView = (view: StudioViewType) =>
    setViews((prev) => {
      if (prev.includes(view)) return prev.length > 1 ? prev.filter((v) => v !== view) : prev;
      return prev.length < MAX_VIEWS ? [...prev, view] : prev;
    });

  return (
    <form
      className="grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]"
      onSubmit={(e) => {
        e.preventDefault();
        if (rightsMissing) return;
        onSubmit({
          productId: productId || null,
          productInfo: info,
          instructions,
          files,
          rights: confirmation,
          settings: { views, aspectRatio, findReferences, uncertainPolicy: askMe ? 'ask' : 'skip' },
        });
      }}
    >
      <section className="space-y-4 rounded-xl border border-line bg-surface p-5">
        <h2 className="font-serif text-xl text-espresso">Product information</h2>
        <Field label="Start from">
          <select value={productId} onChange={(e) => chooseProduct(e.target.value)} className={fieldClass}>
            <option value="">A new product</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.generatedTitle || p.productNameInput}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Product name">
            <input required maxLength={140} value={info.name} onChange={set('name')} className={fieldClass} />
          </Field>
          <Field label="Brand">
            <input maxLength={100} value={info.brand} onChange={set('brand')} className={fieldClass} />
          </Field>
          <Field label="Category" className="sm:col-span-2">
            <input maxLength={120} value={info.category} onChange={set('category')} className={fieldClass} />
          </Field>
          <Field label="Product description" className="sm:col-span-2">
            <textarea rows={3} maxLength={1500} value={info.description} onChange={set('description')} className={fieldClass} />
          </Field>
          <Field label="Model or SKU" optional>
            <input maxLength={100} value={info.model} onChange={set('model')} className={fieldClass} />
          </Field>
          <Field label="Colour or variant" optional>
            <input maxLength={80} value={info.colour} onChange={set('colour')} className={fieldClass} />
          </Field>
        </div>
      </section>

      <section className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-5">
        <h2 className="font-serif text-xl text-espresso">What should we make?</h2>
        <Field label="Instructions">
          <textarea
            rows={3}
            maxLength={1200}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="For example: soft daylight, plain stone surface, show the stitching clearly"
            className={fieldClass}
          />
        </Field>

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-espresso">
            Your photos <span className="font-normal text-muted">(optional, but they give the closest match)</span>
          </p>
          <div className="flex flex-wrap gap-2">
            {files.map((file, i) => (
              <FilePreview key={`${file.name}-${i}`} file={file} onRemove={() => changeFiles(files.filter((_, n) => n !== i))} />
            ))}
            {files.length < MAX_FILES && (
              <label className="flex h-20 w-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line-strong text-muted focus-within:ring-2 focus-within:ring-terracotta hover:text-espresso">
                <ImagePlus className="h-4 w-4" aria-hidden="true" />
                <span className="text-[11px]">Add</span>
                <input
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={(e) => {
                    changeFiles([...files, ...Array.from(e.target.files || [])].slice(0, MAX_FILES));
                    e.target.value = '';
                  }}
                />
              </label>
            )}
          </div>
          {files.length > 0 && <ImageRightsForm value={rights} onChange={setRights} disabled={busy} />}
        </div>

        <fieldset className="space-y-1.5">
          <legend className="text-xs font-medium text-espresso">Views (up to {MAX_VIEWS})</legend>
          <div className="flex flex-wrap gap-1.5">
            {VIEW_OPTIONS.map((view) => (
              <button
                key={view}
                type="button"
                aria-pressed={views.includes(view)}
                onClick={() => toggleView(view)}
                className={`rounded-full border px-3 py-1.5 text-xs font-medium ${
                  views.includes(view) ? 'border-line-strong bg-sandstone text-espresso' : 'border-line text-muted hover:text-espresso'
                }`}
              >
                {VIEW_LABELS[view]}
              </button>
            ))}
          </div>
        </fieldset>

        <Field label="Shape">
          <select value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value)} className={fieldClass}>
            <option value="1:1">Square (1:1)</option>
            <option value="3:4">Portrait (3:4)</option>
            <option value="4:3">Landscape (4:3)</option>
          </select>
        </Field>

        <div className="space-y-2 text-xs text-espresso">
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={findReferences} onChange={(e) => setFindReferences(e.target.checked)} className="mt-0.5 accent-terracotta" />
            <span>
              Search the web for reference photos
              {searchConfigured === false && (
                <span className="block text-muted">Photo search is not set up yet, so this step will be skipped.</span>
              )}
            </span>
          </label>
          {findReferences && (
            <label className="flex items-start gap-2 pl-5">
              <input type="checkbox" checked={askMe} onChange={(e) => setAskMe(e.target.checked)} className="mt-0.5 accent-terracotta" />
              <span>
                Ask me about photos with an unclear licence
                <span className="block text-muted">Otherwise they are left out.</span>
              </span>
            </label>
          )}
        </div>

        <PillButton type="submit" variant="primary" size="lg" disabled={busy || !info.name.trim() || rightsMissing} className="mt-auto w-full">
          <Sparkles className="h-4 w-4" aria-hidden="true" />
          {busy ? 'Starting…' : 'Generate'}
        </PillButton>
      </section>
    </form>
  );
};
