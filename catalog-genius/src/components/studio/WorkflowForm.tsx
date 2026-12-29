import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, Sparkles, X } from 'lucide-react';
import type { ProductListing, RightsConfirmation, StudioViewType } from '../../types/catalog';
import type { WorkflowSettings } from '../../types/studioWorkflow';
import { suggestProductDetails, type CopySuggestions } from '../../api/copywriting';
import { EMPTY_RIGHTS, toConfirmation } from '../../utils/imageRights';
import {
  addSuggestions,
  confirmedValues,
  discardSuggestion,
  type DraftField as FieldName,
  editField,
  EMPTY_DRAFT,
  EMPTY_VALUES,
  keepSuggestion,
  openFields,
  type ProductDraft,
  splitList,
  suggestedFields,
} from '../../utils/productDraft';
import { ImageRightsForm } from '../ImageRightsForm';
import { PillButton } from '../ui/editorial';
import { type DraftActions, DraftField, fieldClass } from './DraftField';
import { ProductPromptBox } from './ProductPromptBox';

export interface WorkflowFormValues {
  productId: string | null;
  productInfo: Pick<
    ProductDraft['values'],
    'name' | 'brand' | 'category' | 'description' | 'model' | 'colour' | 'material' | 'dimensions' | 'specifications'
  >;
  /** Text that goes to the product as it is. */
  copy: {
    title: string;
    price: string;
    sizes: string;
    tags: string;
    seoTitle: string;
    seoDescription: string;
    useDescription: boolean;
    /** Suggestions that were not reviewed. The product keeps a note of them. */
    unconfirmed: FieldName[];
  };
  instructions: string;
  referenceUrls: string[];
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
const MORE_FIELDS: FieldName[] = ['title', 'sizes', 'material', 'dimensions', 'specifications', 'tags', 'seoTitle', 'seoDescription'];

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
  const [draft, setDraft] = useState<ProductDraft>(EMPTY_DRAFT);
  const [prompt, setPrompt] = useState('');
  const [writing, setWriting] = useState<FieldName | 'all' | null>(null);
  const [copyError, setCopyError] = useState('');
  const [copyResult, setCopyResult] = useState<CopySuggestions | null>(null);
  const [showMore, setShowMore] = useState(false);
  // Counts product changes, so an answer about the previous product is not put into this one.
  const productRound = useRef(0);
  const [files, setFiles] = useState<File[]>([]);
  const [rights, setRights] = useState(EMPTY_RIGHTS);
  const [views, setViews] = useState<StudioViewType[]>(['white-background', 'three-quarter']);
  const [aspectRatio, setAspectRatio] = useState('1:1');
  const [links, setLinks] = useState('');
  const [findReferences, setFindReferences] = useState(true);
  const [askMe, setAskMe] = useState(false);

  const { values } = draft;

  const chooseProduct = (id: string) => {
    productRound.current += 1;
    setProductId(id);
    setCopyResult(null);
    setCopyError('');
    const product = products.find((p) => p.id === id);
    if (!product) return;
    setDraft({
      ...EMPTY_DRAFT,
      values: {
        ...EMPTY_VALUES,
        name: product.productNameInput || product.generatedTitle,
        brand: product.vendor || '',
        category: product.generatedCategory || '',
        description: product.sellerNotes || product.generatedDescription || '',
        price: product.askingPrice || '',
        model: product.sku || '',
        instructions: values.instructions,
      },
    });
  };

  const write = async (target: FieldName | 'all') => {
    // An existing product keeps its own price and variants.
    const fields = target === 'all' ? openFields(draft).filter((f) => !productId || (f !== 'price' && f !== 'sizes')) : [target];
    const round = productRound.current;
    setWriting(target);
    setCopyError('');
    try {
      const result = await suggestProductDetails({
        prompt,
        confirmed: confirmedValues(draft, target === 'all' ? undefined : target),
        fields,
        previous: target === 'all' ? {} : { [target]: draft.alternatives[target] || values[target] },
      });
      if (round !== productRound.current) return;
      // Writing one field again must not hide what the full request reported about the others.
      setCopyResult((last) =>
        target === 'all' || !last
          ? result
          : { ...last, leftOut: [...last.leftOut.filter((l) => l.field !== target), ...result.leftOut] }
      );
      setDraft((latest) => addSuggestions(latest, result.suggestions));
      if (result.suggestions.some(({ field }) => MORE_FIELDS.includes(field))) setShowMore(true);
    } catch (err) {
      if (round === productRound.current) setCopyError(err instanceof Error ? err.message : 'The details could not be written. Try again.');
    } finally {
      setWriting(null);
    }
  };

  const waiting = suggestedFields(draft);
  const actions: DraftActions = {
    draft,
    writing,
    onEdit: (field, value) => setDraft((latest) => editField(latest, field, value)),
    onKeep: (field) => setDraft((latest) => keepSuggestion(latest, field)),
    onDiscard: (field) => setDraft((latest) => discardSuggestion(latest, field)),
    onRewrite: (field) => void write(field),
  };
  const colours = splitList(values.colour);
  const sizes = productId ? [] : splitList(values.sizes);
  const variantCount = productId ? 0 : Math.max(sizes.length, 1) * Math.max(colours.length, 1);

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
          productInfo: {
            name: values.name,
            brand: values.brand,
            category: values.category,
            description: values.description,
            model: values.model,
            colour: values.colour,
            material: values.material,
            dimensions: values.dimensions,
            specifications: values.specifications,
          },
          copy: {
            title: values.title,
            price: productId ? '' : values.price,
            sizes: productId ? '' : values.sizes,
            tags: values.tags,
            seoTitle: values.seoTitle,
            seoDescription: values.seoDescription,
            useDescription: Boolean(draft.origin.description),
            unconfirmed: waiting,
          },
          instructions: values.instructions,
          referenceUrls: links.split(/\s+/).filter(Boolean),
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
          <DraftField {...actions} name="name" required maxLength={140} />
          <DraftField {...actions} name="brand" maxLength={100} />
          <DraftField {...actions} name="category" maxLength={120} className="sm:col-span-2" />
          <DraftField {...actions} name="description" rows={values.description.length > 120 ? 7 : 3} maxLength={1500} className="sm:col-span-2" />
          <DraftField
            {...actions}
            name="price"
            optional
            maxLength={40}
            placeholder="₹1,999"
            disabled={Boolean(productId)}
            hint={productId ? 'Change the price of a saved product in its editor.' : undefined}
            className="sm:col-span-2"
          />
          <DraftField {...actions} name="model" optional maxLength={100} />
          <DraftField
            {...actions}
            name="colour"
            optional
            maxLength={80}
            hint={colours.length > 1 ? `The images will show ${colours[0]}.` : undefined}
          />
        </div>

        <ProductPromptBox
          prompt={prompt}
          onPrompt={setPrompt}
          writing={writing === 'all'}
          disabled={busy || writing !== null}
          error={copyError}
          result={copyResult}
          waiting={waiting}
          toConfirm={(copyResult?.toConfirm || []).filter((f) => !values[f].trim())}
          onGenerate={() => void write('all')}
          onKeepAll={() => setDraft((latest) => suggestedFields(latest).reduce(keepSuggestion, latest))}
          onDiscardAll={() => setDraft((latest) => suggestedFields(latest).reduce(discardSuggestion, latest))}
        />

        <details open={showMore} onToggle={(e) => setShowMore(e.currentTarget.open)}>
          <summary className="cursor-pointer text-sm font-medium text-espresso">More product details</summary>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <DraftField {...actions} name="title" maxLength={140} className="sm:col-span-2" />
            {!productId && (
              <DraftField
                {...actions}
                name="sizes"
                maxLength={200}
                placeholder="S, M, L"
                hint={variantCount > 1 ? `Saves ${variantCount} variants. Add their stock and SKUs in the product editor.` : 'Separate sizes with commas.'}
              />
            )}
            <DraftField {...actions} name="material" maxLength={120} />
            <DraftField {...actions} name="dimensions" maxLength={120} />
            <DraftField {...actions} name="tags" maxLength={300} hint="Separate tags with commas." />
            <DraftField {...actions} name="specifications" rows={3} maxLength={800} placeholder="Fit: Oversized" className="sm:col-span-2" />
            <DraftField {...actions} name="seoTitle" maxLength={70} className="sm:col-span-2" />
            <DraftField {...actions} name="seoDescription" rows={2} maxLength={160} className="sm:col-span-2" />
          </div>
        </details>
      </section>

      <section className="flex flex-col gap-4 self-start rounded-xl border border-line bg-surface p-5">
        <h2 className="font-serif text-xl text-espresso">What should we make?</h2>
        <DraftField
          {...actions}
          name="instructions"
          rows={values.instructions.length > 160 ? 6 : 3}
          maxLength={1200}
          placeholder="For example: soft daylight, plain stone surface, show the stitching clearly"
        />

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

        {searchConfigured !== false && (
          <Field label="Product page links" optional>
            <textarea
              rows={2}
              value={links}
              onChange={(e) => setLinks(e.target.value)}
              placeholder="https://www.brand.com/product"
              className={fieldClass}
            />
            <span className="block text-xs text-muted">One per line, up to 5. These pages are opened first to find reference photos.</span>
          </Field>
        )}

        <div className="space-y-2 text-xs text-espresso">
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={findReferences} onChange={(e) => setFindReferences(e.target.checked)} className="mt-0.5 accent-terracotta" />
            <span>
              Search the web for reference photos with Steel.dev
              {searchConfigured === false && (
                <span className="block text-muted">Steel.dev is not set up yet, so this step will be skipped.</span>
              )}
            </span>
          </label>
          {(findReferences || links.trim()) && (
            <label className="flex items-start gap-2 pl-5">
              <input type="checkbox" checked={askMe} onChange={(e) => setAskMe(e.target.checked)} className="mt-0.5 accent-terracotta" />
              <span>
                Ask me about photos with an unclear licence
                <span className="block text-muted">Otherwise they are left out.</span>
              </span>
            </label>
          )}
        </div>

        <PillButton type="submit" variant="primary" size="lg" disabled={busy || writing !== null || !values.name.trim() || rightsMissing} className="w-full">
          <Sparkles className="h-4 w-4" aria-hidden="true" />
          {busy ? 'Starting…' : 'Generate'}
        </PillButton>
      </section>
    </form>
  );
};
