import React, { useEffect, useMemo, useState } from 'react';
import { FileSpreadsheet, Globe, Layers, Loader2, Search, Sparkles, Upload } from 'lucide-react';
import { api } from '../api/client';
import {
  checkBulkRow,
  CREDITS_PER_IMAGE,
  CREDITS_PER_LISTING,
  findRepeats,
  makesImages,
  MAX_BULK_ROWS,
  MAX_IMAGE_PRODUCTS,
  MAX_IMAGES_PER_PRODUCT,
  MAX_PHOTOS_PER_ROW,
  rowLabel,
  splitImageLinks,
  STYLE_TEMPLATES,
  writesText,
} from '../../shared/bulkRows.mjs';
import {
  matchPhoto,
  nameFromFile,
  newRow,
  parseSpreadsheet,
  rowFromProduct,
  rowsFromSheet,
  sortPictures,
  type ParsedSpreadsheet,
  type SheetPicture,
} from '../../shared/spreadsheet.mjs';
import type { BulkDraftItem, BulkMode, QueuedPhoto, QueuedRow, UnmatchedPhoto } from '../types/bulk';
import { ProductListing } from '../types/catalog';
import { EMPTY_RIGHTS, toConfirmation } from '../utils/imageRights';
import { BulkBatchPanel } from './bulk/BulkBatchPanel';
import { BulkPreviewTable } from './bulk/BulkPreviewTable';
import { BulkQueueChecks } from './bulk/BulkQueueChecks';
import { BulkSheetImport, type ChosenSheet } from './bulk/BulkSheetImport';
import { UnmatchedPhotos } from './bulk/UnmatchedPhotos';
import { useBulkBatch } from './bulk/useBulkBatch';
import { ImageRightsForm } from './ImageRightsForm';

interface BulkCreateStudioProps {
  products: ProductListing[];
  onProductUpdated: (product: ProductListing) => void;
  onToast: (msg: string) => void;
  /** Products from the catalog that should get AI images right away. */
  imagesFor?: string[];
  onImagesForTaken?: () => void;
}
interface FoundReference {
  id: string;
  imageUrl: string;
  sourceUrl: string;
  sourceName: string;
  licenseNote: string;
}

const MODES: Array<{ value: BulkMode; label: string }> = [
  { value: 'images', label: 'Listings and images' },
  { value: 'photos', label: 'Images only, keep the text' },
  { value: 'listings', label: 'Listings only' },
  { value: 'import', label: 'Import without AI' },
];
const DEFAULT_INSTRUCTION =
  'Generate professional e-commerce images for every product, preserve brand identity, create SEO-friendly descriptions, and prepare everything for Shopify.';
const newId = () => crypto.randomUUID();
const toPhoto = (file: File): QueuedPhoto => ({ key: newId(), name: file.name, file, previewUrl: URL.createObjectURL(file) });
const drop = (photos: QueuedPhoto[]) => photos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Puts each photo on the one row it clearly belongs to. The rest are handed back for the user to decide. */
function placePhotos(photos: QueuedPhoto[], queue: QueuedRow[]) {
  const rows = queue.map((r) => ({ ...r, photos: [...r.photos] }));
  const left: UnmatchedPhoto[] = [];
  for (const photo of photos) {
    const { row, candidates } = matchPhoto(photo.name, rows.map((r) => r.row));
    if (row !== null && rows[row].photos.length < MAX_PHOTOS_PER_ROW) rows[row].photos.push(photo);
    else {
      left.push({
        photo,
        candidates: row !== null ? [rows[row].id] : candidates.map((i) => rows[i].id),
        reason:
          row !== null
            ? `${rows[row].row.name} already has ${MAX_PHOTOS_PER_ROW} photos.`
            : candidates.length
              ? 'Its name fits more than one product.'
              : 'Its name fits no SKU or product name.',
      });
    }
  }
  return { rows, left };
}

export const AdminBulkCreateStudio: React.FC<BulkCreateStudioProps> = ({ products, onProductUpdated, onToast, imagesFor, onImagesForTaken }) => {
  const [queue, setQueue] = useState<QueuedRow[]>([]);
  const [unmatched, setUnmatched] = useState<UnmatchedPhoto[]>([]);
  const [importNotes, setImportNotes] = useState<string[]>([]);
  const [parsedFile, setParsedFile] = useState<ParsedSpreadsheet | null>(null);
  const [reading, setReading] = useState(false);
  const [instruction, setInstruction] = useState(DEFAULT_INSTRUCTION);
  const [styleTemplate, setStyleTemplate] = useState('white-background');
  const [mode, setMode] = useState<BulkMode>('images');
  const [imagesPerProduct, setImagesPerProduct] = useState(1);
  const [findReferences, setFindReferences] = useState(true);
  const [rights, setRights] = useState(EMPTY_RIGHTS);
  const [coverLinks, setCoverLinks] = useState(false);
  /** Set when the user asked to start right after the import. */
  const [startNow, setStartNow] = useState(false);
  const batches = useBulkBatch({ onProductUpdated, onToast });
  const { batch } = batches;
  const working = batches.looping || Boolean(batches.uploading);
  const busy = batches.busy || working || reading;

  // Reference Discovery state
  const [refQuery, setRefQuery] = useState('');
  const [refUrl, setRefUrl] = useState('');
  const [discoveringRefs, setDiscoveringRefs] = useState(false);
  const [discoveredRefs, setDiscoveredRefs] = useState<FoundReference[]>([]);
  const [refNotice, setRefNotice] = useState<string | null>(null);

  const changeRow = (id: string, change: (row: QueuedRow) => QueuedRow) =>
    setQueue((prev) => prev.map((r) => (r.id === id ? change(r) : r)));

  /** New rows may be what earlier photos were waiting for, so those are tried again. */
  const addRows = (rows: QueuedRow[]) => {
    const waiting = unmatched.filter((u) => u.candidates.length === 0).map((u) => u.photo);
    const placed = placePhotos(waiting, [...queue, ...rows]);
    setQueue(placed.rows);
    setUnmatched((prev) => [...prev.filter((u) => u.candidates.length > 0), ...placed.left]);
  };

  const addImages = (files: FileList | null) => {
    const list = Array.from(files || []);
    const images = list.filter((f) => ['image/jpeg', 'image/png', 'image/webp'].includes(f.type));
    if (images.length > 0) {
      const { rows, left } = placePhotos(images.map(toPhoto), queue);
      setQueue(rows);
      setUnmatched((prev) => [...prev, ...left]);
      setRights(EMPTY_RIGHTS); // New photos need their own answer.
      onToast(`${images.length - left.length} of ${plural(images.length, 'photo')} matched a queued product.${left.length ? ' Choose a product for the others.' : ''}`);
    }
    if (images.length < list.length) onToast(`${plural(list.length - images.length, 'file')} left out, because only JPEG, PNG and WebP photos work.`);
  };

  const addRowPhotos = (id: string, files: FileList | null) => {
    const target = queue.find((r) => r.id === id);
    const list = Array.from(files || []);
    if (!target || list.length === 0) return;
    const room = MAX_PHOTOS_PER_ROW - target.photos.length;
    if (list.length > room) onToast(`A product can have ${MAX_PHOTOS_PER_ROW} photos, so ${list.length - room} were left out.`);
    const photos = list.slice(0, room).map(toPhoto);
    changeRow(id, (r) => ({ ...r, photos: [...r.photos, ...photos] }));
    setRights(EMPTY_RIGHTS);
  };

  const assignPhotos = (keys: string[], target: string) => {
    const chosen = unmatched.filter((u) => keys.includes(u.photo.key)).map((u) => u.photo);
    if (target === 'remove') drop(chosen);
    else if (target === 'new') {
      setQueue((prev) => [...prev, ...chosen.map((photo) => ({ id: newId(), row: newRow({ name: nameFromFile(photo.name) }), photos: [photo] }))]);
    } else {
      const row = queue.find((r) => r.id === target);
      if (!row) return;
      if (row.photos.length + chosen.length > MAX_PHOTOS_PER_ROW) {
        onToast(`${row.row.name || 'This product'} already has ${MAX_PHOTOS_PER_ROW} photos. Remove one first.`);
        return;
      }
      changeRow(target, (r) => ({ ...r, photos: [...r.photos, ...chosen] }));
    }
    setUnmatched((prev) => prev.filter((u) => !keys.includes(u.photo.key)));
  };

  const handleSpreadsheetUpload = async (file?: File | null) => {
    if (!file) return;
    setReading(true);
    try {
      setRights(EMPTY_RIGHTS); // Pictures in a new file need their own answer.
      setParsedFile(await parseSpreadsheet(new Uint8Array(await file.arrayBuffer()), file.name));
      setImportNotes([]);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to parse spreadsheet.');
    } finally {
      setReading(false);
    }
  };

  const applyMappedSpreadsheet = (sheets: ChosenSheet[], start: boolean) => {
    const rows: QueuedRow[] = [];
    const undecided: UnmatchedPhoto[] = [];
    const notes = [...(parsedFile?.warnings || [])];
    let pictures = 0;
    const photoOf = (picture: SheetPicture, sheetName: string) => {
      const type = picture.mimeType || 'image/png';
      const place = picture.cell || (picture.anchorRow ? `row ${picture.anchorRow}` : 'no cell');
      return toPhoto(new File([picture.data as BlobPart], `${sheetName} ${place} ${picture.name}`, { type }));
    };
    for (const { sheet, mapping } of sheets) {
      const added = rowsFromSheet(sheet, mapping).map((row) => ({ id: newId(), row, photos: [] as QueuedPhoto[] }));
      const byNumber = new Map(added.map((r) => [r.row.rowNumber, r]));
      const sorted = sortPictures(sheet);
      notes.push(...sheet.warnings, ...sorted.unreadable);
      let known = 0;
      for (const picture of sorted.matched) {
        const target = byNumber.get(picture.row!)!;
        const saved = target.row.productId && products.find((p) => p.id === target.row.productId);
        if (saved && saved.images.some((img) => img.id === picture.label)) known += 1;
        else if (target.photos.length < MAX_PHOTOS_PER_ROW) target.photos.push(photoOf(picture, sheet.name));
        else {
          undecided.push({
            photo: photoOf(picture, sheet.name),
            candidates: [target.id],
            reason: `${rowLabel(target.row, 0)} has more than ${MAX_PHOTOS_PER_ROW} pictures.`,
          });
        }
      }
      if (known) notes.push(`${plural(known, 'picture')} on "${sheet.name}" already ${known === 1 ? 'belongs' : 'belong'} to the saved products, so ${known === 1 ? 'it is' : 'they are'} not added again.`);
      for (const picture of sorted.undecided) {
        undecided.push({
          photo: photoOf(picture, sheet.name),
          candidates: picture.candidates.flatMap((n) => byNumber.get(n)?.id || []),
          reason: picture.reason || 'It has no product row.',
        });
      }
      pictures += added.reduce((sum, r) => sum + r.photos.length, 0);
      rows.push(...added);
    }
    addRows(rows);
    setUnmatched((prev) => [...prev, ...undecided]);
    if ((pictures || undecided.length) && !start) setRights(EMPTY_RIGHTS);
    setStartNow(start);
    setImportNotes(notes);
    setParsedFile(null);
    onToast(`Queued ${plural(rows.length, 'row')} with ${plural(pictures, 'picture')}.${undecided.length ? ` ${plural(undecided.length, 'picture')} for you to place.` : ''}`);
  };

  const handleDiscoverReferences = async () => {
    if ((!refQuery.trim() && !refUrl.trim()) || discoveringRefs) return;
    setDiscoveringRefs(true);
    setRefNotice(null);
    try {
      const res = await api.discoverReferences({ productName: refQuery.trim(), sourceUrl: refUrl.trim() || undefined });
      setDiscoveredRefs(res.references || []);
      if (res.awaitingCredentials && res.message) setRefNotice(res.message);
      else if (res.references.length === 0) {
        setRefNotice('No permitted references found. You can upload photos or continue without references.');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Reference discovery failed.');
    } finally {
      setDiscoveringRefs(false);
    }
  };

  const addReference = (ref: FoundReference, id: string) => {
    changeRow(id, (r) => ({
      ...r,
      row: { ...r.row, imageUrl: [...new Set([...splitImageLinks(r.row.imageUrl), ref.imageUrl])].join('\n'), sourceUrl: ref.sourceUrl },
    }));
    onToast('Photo link added. Its licence is checked when the product runs.');
  };

  const handleLoadExistingProducts = () => {
    const queued = new Set(queue.map((r) => r.row.productId));
    const mapped = products.filter((p) => !queued.has(p.id)).slice(0, 10).map((p) => ({ id: newId(), row: rowFromProduct(p), photos: [] }));
    addRows(mapped);
    onToast(`Queued ${mapped.length} of your ${products.length} catalog products.${mapped.length ? ' Choose what to do with them below.' : ''}`);
  };

  const clearQueue = () => {
    drop([...queue.flatMap((r) => r.photos), ...unmatched.map((u) => u.photo)]);
    setQueue([]);
    setUnmatched([]);
    setImportNotes([]);
  };

  const items = useMemo(() => queue.map((r) => r.row), [queue]);
  const repeats = useMemo(() => findRepeats(items, products), [items, products]);
  const runs = queue.filter(({ row }, i) => checkBulkRow(row).problems.length === 0 && !(repeats[i] && row.duplicateAction === 'skip'));
  const withImages = makesImages(mode);
  // More products than one batch may hold: the first ones run now, and the rest stay in the queue.
  const lastRun = withImages && runs.length > MAX_IMAGE_PRODUCTS ? queue.indexOf(runs[MAX_IMAGE_PRODUCTS]) : queue.length;
  const now = queue.slice(0, lastRun);
  const nowCount = Math.min(runs.length, withImages ? MAX_IMAGE_PRODUCTS : runs.length);
  const imageCount = withImages ? nowCount * imagesPerProduct : 0;
  const cost = (writesText(mode) ? nowCount * CREDITS_PER_LISTING : 0) + imageCount * CREDITS_PER_IMAGE;
  const hasUploads = queue.some((r) => r.photos.length > 0);
  const hasLinks = queue.some((r) => splitImageLinks(r.row.imageUrl).length > 0 || Boolean(r.row.referenceUrls));
  const linksCovered = hasLinks && coverLinks;
  const confirmation = toConfirmation(rights);
  const openBatch = batch && (batch.status === 'running' || batch.status === 'paused') && batch.counts.waiting + batch.counts.running > 0;
  const blocker =
    now.length > MAX_BULK_ROWS
      ? `A batch can have up to ${MAX_BULK_ROWS} rows. This queue has ${queue.length}, so split the file.`
      : runs.length === 0
        ? 'There is nothing to run: every row is a repeat that will be skipped, or has an error.'
        : unmatched.length > 0
          ? 'Choose a product for every photo above, or remove it, before you start.'
          : openBatch
            ? 'Your latest batch below still has products waiting. Continue or cancel it before you start another.'
            : (hasUploads || linksCovered) && !confirmation
              ? 'Say where the photos are from before you start.'
              : null;
  const canRun = queue.length > 0 && !busy && !blocker;

  const handleRun = async () => {
    if (!canRun) return;
    const started = await batches.start(
      now,
      { mode, styleTemplate, imagesPerProduct, instruction, findReferences: findReferences && batches.searchConfigured, ...(linksCovered && confirmation && { linkRights: confirmation }) },
      confirmation
    );
    if (started) {
      if (lastRun === queue.length && mode === 'photos') setMode('images'); // The next file needs text as well.
      setQueue(queue.slice(lastRun)); // Running the same rows twice would make the products twice.
      setImportNotes([]);
    }
  };

  // Starts as soon as the rows are in the queue. Anything that needs an answer stops it and is shown instead.
  useEffect(() => {
    if (!startNow || !batches.loaded || busy || queue.length === 0) return;
    setStartNow(false);
    if (blocker) onToast(blocker);
    else void handleRun();
  });

  useEffect(() => {
    if (!imagesFor?.length || !batches.loaded) return;
    onImagesForTaken?.();
    if (openBatch || queue.length > 0) {
      onToast('Finish or clear what is already in Bulk AI Studio first. Then choose the products again.');
      return;
    }
    const attribute = (p: ProductListing, name: RegExp) => p.attributes.find((a) => name.test(a.key))?.value || '';
    const chosen = products.filter((p) => imagesFor.includes(p.id));
    setQueue(chosen.map((p) => ({
      id: newId(),
      row: { ...rowFromProduct(p), colour: attribute(p, /^colou?rs?$/i), material: attribute(p, /^materials?$/i), duplicateAction: 'update' },
      photos: [],
    })));
    setMode('photos');
    setStartNow(true);
  }, [imagesFor, batches.loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const KPIS: Array<[string, number | string, string]> = [
    ['Queued Products', queue.length, ''],
    ['Last Batch Done', (batch?.counts.done ?? 0) + (batch?.counts.needs_review ?? 0), 'text-success'],
    ['Last Batch Failed', batch?.counts.failed ?? 0, 'text-danger'],
    ['Est. Credit Cost', cost, ''],
    ['Remaining Credits', batches.credits ?? '–', ''],
  ];

  return (
    <div className="space-y-6">
      {/* KPI Summary */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {KPIS.map(([label, value, tone]) => (
          <div key={label} className="rounded-xl border border-line bg-surface p-4">
            <p className="text-[11px] font-medium uppercase tracking-widest text-muted">{label}</p>
            <p className={`mt-1 font-serif text-3xl font-medium tracking-tight ${tone}`}>{value}</p>
          </div>
        ))}
      </div>
      {batches.loadError && <p role="alert" className="text-xs text-danger">{batches.loadError}</p>}

      {/* Import, preview and run */}
      <div className="rounded-xl border border-line bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-serif text-lg flex items-center gap-2 font-medium tracking-tight">
              <Layers className="h-4 w-4" /> Bulk AI Catalog Studio (Excel .xlsx &amp; CSV)
            </h3>
            <p className="text-xs text-muted mt-0.5">
              Upload an .xlsx or .csv spreadsheet (or drag &amp; drop photos), check the products, and run one natural-language instruction across them. Everything is saved as a draft.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleLoadExistingProducts}
              className="rounded-full border border-line px-3 py-2 text-xs font-medium hover:opacity-80 disabled:opacity-50"
            >
              Load Existing Catalog
            </button>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line px-3 py-2 text-xs font-medium hover:opacity-80">
              {reading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileSpreadsheet className="h-3.5 w-3.5" />} Import .XLSX / .CSV
              <input
                type="file"
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="hidden"
                disabled={busy}
                onChange={(e) => {
                  handleSpreadsheetUpload(e.target.files?.[0]);
                  e.target.value = ''; // Lets the same file be chosen again.
                }}
              />
            </label>
          </div>
        </div>

        {parsedFile && <BulkSheetImport file={parsedFile} onApply={applyMappedSpreadsheet}
          startLabel={withImages ? 'Import and make images' : 'Import and start'}
          startNote={withImages
            ? `Images start right away: ${plural(imagesPerProduct, 'image')} per product, ${imagesPerProduct * CREDITS_PER_IMAGE + (writesText(mode) ? CREDITS_PER_LISTING : 0)} credits each, for up to ${MAX_IMAGE_PRODUCTS} products at a time. Products you already have are skipped. You approve the images afterwards.`
            : 'The products are saved as drafts right away. No images are made in this mode.'}
          rightsMissing={!confirmation}
          rightsForm={<ImageRightsForm value={rights} onChange={setRights} />}
          onClose={() => setParsedFile(null)} />}

        {/* Single Natural-Language Instruction */}
        {(withImages || writesText(mode)) && (
          <label className="block space-y-1.5">
            <span className="text-xs font-medium flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5" /> Instruction for every product
            </span>
            <textarea
              rows={2}
              value={instruction}
              disabled={busy}
              onChange={(e) => setInstruction(e.target.value)}
              className="w-full rounded-lg border px-3 py-2 text-xs"
            />
            <span className="block text-[11px] text-muted">Added to each product’s own details and to its Image Prompt or Instructions column.</span>
          </label>
        )}

        {/* Drag & Drop Zone */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (!busy) addImages(e.dataTransfer.files);
          }}
          className="rounded-lg border border-dashed border-line bg-sandstone p-5 text-center space-y-2"
        >
          <Upload className="h-5 w-5 mx-auto text-muted" />
          <p className="text-xs font-medium">Drag &amp; drop multiple product images here</p>
          <p className="text-[11px] text-muted">A photo named after a SKU or a product name goes to that product. You decide about the others.</p>
          <label className="inline-block cursor-pointer rounded-lg border border-line px-3 py-1.5 text-[11px] font-medium">
            Browse Images
            <input
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              disabled={busy}
              onChange={(e) => {
                addImages(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        {importNotes.length > 0 && (
          <ul role="status" className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-gold bg-gold-tint p-3 text-xs text-warning">
            {importNotes.map((note, i) => <li key={i}>{note}</li>)}
          </ul>
        )}
        <UnmatchedPhotos photos={unmatched} rows={queue} disabled={busy} onAssign={assignPhotos} />
        {queue.length > 0 && (
          <BulkPreviewTable
            rows={queue}
            products={products}
            repeats={repeats}
            disabled={busy}
            onChange={(id, changes: Partial<BulkDraftItem>) => changeRow(id, (r) => ({ ...r, row: { ...r.row, ...changes } }))}
            onRemove={(id) => {
              drop(queue.find((r) => r.id === id)?.photos || []);
              setQueue((prev) => prev.filter((r) => r.id !== id));
            }}
            onAddPhotos={addRowPhotos}
            onRemovePhoto={(id, key) => {
              drop(queue.find((r) => r.id === id)?.photos.filter((p) => p.key === key) || []);
              changeRow(id, (r) => ({ ...r, photos: r.photos.filter((p) => p.key !== key) }));
            }}
          />
        )}
        <BulkQueueChecks
          items={items}
          repeats={repeats}
          disabled={busy}
          onSetAction={(indexes, duplicateAction) =>
            setQueue((prev) => prev.map((r, i) => (indexes.includes(i) ? { ...r, row: { ...r.row, duplicateAction } } : r)))
          }
        />

        {hasLinks && (
          <label className="flex items-start gap-2 text-xs">
            <input type="checkbox" className="mt-0.5 accent-terracotta" checked={coverLinks} disabled={busy} onChange={(e) => setCoverLinks(e.target.checked)} />
            <span>
              My answer about the photos also covers the photo and product page links in the file.
              <span className="block text-muted">Without this, a photo behind a link is only used if its licence can be found. Links to stock photo sites are always refused.</span>
            </span>
          </label>
        )}
        {(hasUploads || linksCovered) && <ImageRightsForm value={rights} onChange={setRights} disabled={busy} />}

        <div className="flex flex-wrap items-end gap-3 text-xs">
          <label className="space-y-1">
            <span className="block font-medium text-muted">Make</span>
            <select value={mode} disabled={busy} onChange={(e) => setMode(e.target.value as BulkMode)} className="rounded-lg border px-3 py-2 text-xs">
              {MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
          </label>
          {withImages && (
            <>
              <label className="space-y-1">
                <span className="block font-medium text-muted">Style Template</span>
                <select value={styleTemplate} disabled={busy} onChange={(e) => setStyleTemplate(e.target.value)} className="rounded-lg border px-3 py-2 text-xs">
                  {STYLE_TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                </select>
              </label>
              <label className="space-y-1">
                <span className="block font-medium text-muted">Images per product</span>
                <select value={imagesPerProduct} disabled={busy} onChange={(e) => setImagesPerProduct(Number(e.target.value))} className="rounded-lg border px-3 py-2 text-xs">
                  {Array.from({ length: MAX_IMAGES_PER_PRODUCT }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
                </select>
              </label>
              {batches.searchConfigured && (
                <label className="flex items-center gap-2 py-2">
                  <input type="checkbox" className="accent-terracotta" checked={findReferences} disabled={busy} onChange={(e) => setFindReferences(e.target.checked)} />
                  Search the web for reference photos with Steel.dev
                </label>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="max-w-2xl space-y-1 text-xs text-muted">
            {queue.length > 0 && (
              <p>
                {plural(nowCount, 'product')} will run{withImages && ` and ${plural(imageCount, 'image')} will be made`}, for up to {cost} credits. Failed products are not charged.
                {lastRun < queue.length && ` The other ${queue.length - lastRun} rows stay in this queue. Start them after you have reviewed these.`}
                {withImages && ' An image that does not match the product may be corrected up to 2 times, at no extra credits. Keep this page open while it runs. If it closes, you can continue later.'}
              </p>
            )}
            {queue.length > 0 && blocker && <p role="alert" className="text-danger">{blocker}</p>}
          </div>
          <div className="flex items-center gap-2">
            {(queue.length > 0 || unmatched.length > 0) && (
              <button type="button" disabled={busy} onClick={clearQueue} className="rounded-full border border-line px-3 py-2 text-xs font-medium text-muted">
                Clear Queue
              </button>
            )}
            <button
              type="button"
              disabled={!canRun}
              onClick={handleRun}
              className="inline-flex items-center gap-2 rounded-full bg-terracotta px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
            >
              {working && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {working ? 'Batch is running' : `Start ${plural(nowCount, 'product')}${imageCount ? ` and ${plural(imageCount, 'image')}` : ''}`}
            </button>
          </div>
        </div>
      </div>

      <BulkBatchPanel state={batches} />

      {/* Automatic Product Reference Discovery */}
      <div className="rounded-xl border border-line bg-surface p-5 space-y-3">
        <div>
          <h3 className="font-serif text-lg flex items-center gap-2 font-medium tracking-tight">
            <Globe className="h-4 w-4" /> Automatic Product Reference Discovery
          </h3>
          <p className="text-xs text-muted">
            Steel.dev searches permitted product sources. You can also paste an official brand/retailer product URL to retrieve reference photos and metadata before generation.
          </p>
        </div>
        <div className="grid gap-2 sm:grid-cols-3 text-xs">
          <input
            type="text"
            value={refQuery}
            onChange={(e) => setRefQuery(e.target.value)}
            placeholder="e.g., Nike Air Force 1 Low '07 Triple White"
            className="rounded-lg border px-3 py-2"
          />
          <input
            type="url"
            value={refUrl}
            onChange={(e) => setRefUrl(e.target.value)}
            placeholder="Optional direct brand/retailer URL"
            className="rounded-lg border px-3 py-2"
          />
          <button
            type="button"
            disabled={discoveringRefs || (!refQuery.trim() && !refUrl.trim())}
            onClick={handleDiscoverReferences}
            className="inline-flex items-center justify-center gap-1.5 rounded-full bg-terracotta px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
          >
            {discoveringRefs ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
            Discover References
          </button>
        </div>

        {refNotice && (
          <p className="rounded-lg border border-gold bg-gold-tint p-3 text-xs text-warning">
            {refNotice}
          </p>
        )}

        {discoveredRefs.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-3">
            {discoveredRefs.map((ref) => (
              <div key={ref.id} className="space-y-1.5 rounded-lg border border-line p-2.5 text-xs">
                <img src={ref.imageUrl} alt={ref.sourceName} className="h-28 w-full rounded-lg bg-paper object-contain" />
                <p className="truncate font-medium">{ref.sourceName}</p>
                <p className="text-[10px] text-muted">{ref.licenseNote}</p>
                <select
                  aria-label={`Use the photo from ${ref.sourceName} for`}
                  value=""
                  disabled={busy || queue.length === 0}
                  onChange={(e) => addReference(ref, e.target.value)}
                  className="w-full rounded-lg border px-2 py-1.5 text-xs"
                >
                  <option value="" disabled>{queue.length ? 'Use it for…' : 'Queue a product first'}</option>
                  {queue.map(({ id, row }, i) => <option key={id} value={id}>{rowLabel(row, i)}: {row.name || 'no name'}</option>)}
                </select>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
