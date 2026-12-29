import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  Image as ImageIcon,
  Loader2,
  RotateCw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Upload,
} from 'lucide-react';
import { api } from '../api/client';
import {
  ImageProcessingAnalysis,
  ProductListing,
  SellerDeclarationOption,
} from '../types/catalog';
import { EMPTY_RIGHTS, toConfirmation } from '../utils/imageRights';
import { ImageRightsForm } from './ImageRightsForm';
import { applyAiWatermarkToDataUrl } from '../utils/imageWatermark';

interface AdminImageProcessingPanelProps {
  products: ProductListing[];
  onProductUpdated: (product: ProductListing) => void;
  onToast: (message: string) => void;
}

interface ProcessingControls {
  brightness: number;
  contrast: number;
  saturation: number;
  padToSquareWhite: boolean;
  rotationDeg: 0 | 90 | 180 | 270;
  targetWidth: number;
  outputFormat: 'image/png' | 'image/jpeg' | 'image/webp';
  addAiWatermark: boolean;
}

const DEFAULT_CONTROLS: ProcessingControls = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  padToSquareWhite: false,
  rotationDeg: 0,
  targetWidth: 1024,
  outputFormat: 'image/png',
  addAiWatermark: false,
};

const GOAL_CHIPS = [
  'Optimize for clean 1:1 white-background e-commerce packshot',
  'Inspect lighting, color accuracy, and fine stitching sharpness',
  'Audit marketplace image compliance and generate SEO alt-text',
];

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode source image.'));
    img.src = src;
  });
}

async function rasterizeToPngDataUrl(src: string): Promise<string> {
  if (/^data:image\/(?:png|jpeg|jpg|webp);base64,/i.test(src)) {
    return src;
  }
  const img = await loadImageElement(src);
  const w = Math.max(1, Math.min(1024, img.naturalWidth || 800));
  const h = Math.max(1, Math.min(1024, img.naturalHeight || 600));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/png');
}

async function renderProcessedDataUrl(
  src: string,
  controls: ProcessingControls
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await loadImageElement(src);
  const natW = Math.max(1, img.naturalWidth || 800);
  const natH = Math.max(1, img.naturalHeight || 600);
  const isRightAngle = controls.rotationDeg === 90 || controls.rotationDeg === 270;
  const rotW = isRightAngle ? natH : natW;
  const rotH = isRightAngle ? natW : natH;

  let outW: number;
  let outH: number;
  if (controls.padToSquareWhite) {
    const size = controls.targetWidth > 0 ? controls.targetWidth : Math.max(rotW, rotH, 1024);
    outW = size;
    outH = size;
  } else if (controls.targetWidth > 0) {
    const scale = controls.targetWidth / rotW;
    outW = controls.targetWidth;
    outH = Math.max(1, Math.round(rotH * scale));
  } else {
    outW = rotW;
    outH = rotH;
  }

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  if (controls.padToSquareWhite || controls.outputFormat === 'image/jpeg') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);
  }

  const paddingFactor = controls.padToSquareWhite ? 0.88 : 1;
  const drawScale = Math.min((outW * paddingFactor) / rotW, (outH * paddingFactor) / rotH);
  const drawW = natW * drawScale;
  const drawH = natH * drawScale;

  ctx.save();
  ctx.filter = `brightness(${controls.brightness}%) contrast(${controls.contrast}%) saturate(${controls.saturation}%)`;
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((controls.rotationDeg * Math.PI) / 180);
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  let dataUrl = canvas.toDataURL(controls.outputFormat, 0.92);
  if (controls.addAiWatermark) {
    dataUrl = await applyAiWatermarkToDataUrl(dataUrl);
  }
  return { dataUrl, width: outW, height: outH };
}

export const AdminImageProcessingPanel: React.FC<AdminImageProcessingPanelProps> = ({
  products,
  onProductUpdated,
  onToast,
}) => {
  const catalogPhotos = useMemo(() => {
    return products.flatMap((prod) =>
      (prod.images || []).map((img) => ({
        productId: prod.id,
        productTitle: prod.generatedTitle || prod.productNameInput,
        imageId: img.id,
        name: img.name,
        angleLabel: img.angleLabel,
        url: img.url,
      }))
    );
  }, [products]);

  const [sourceUrl, setSourceUrl] = useState<string>(catalogPhotos[0]?.url || '');
  const [sourceName, setSourceName] = useState<string>(
    catalogPhotos[0]?.name || 'product-photo.png'
  );
  const [targetProductId, setTargetProductId] = useState<string>(products[0]?.id || '');
  const [goal, setGoal] = useState<string>(GOAL_CHIPS[0]);
  const [controls, setControls] = useState<ProcessingControls>(DEFAULT_CONTROLS);
  const [processedPreview, setProcessedPreview] = useState<{
    dataUrl: string;
    width: number;
    height: number;
  } | null>(null);
  const [isRendering, setIsRendering] = useState(false);

  const [analysis, setAnalysis] = useState<ImageProcessingAnalysis | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveDeclaration, setSaveDeclaration] = useState<SellerDeclarationOption>('ai_modified');
  const [isSavingToProduct, setIsSavingToProduct] = useState(false);
  const [rights, setRights] = useState(EMPTY_RIGHTS);
  // An edited copy keeps the rights of its original. Only a photo without recorded rights needs an answer.
  const [origin, setOrigin] = useState<(typeof catalogPhotos)[number] | null>(catalogPhotos[0] || null);
  const originRights = products.find((p) => p.id === origin?.productId)?.images.find((i) => i.id === origin?.imageId)?.rights;
  const needsRights = Boolean(sourceUrl) && (!originRights || originRights.basis === 'UNCONFIRMED');
  const confirmation = needsRights ? toConfirmation(rights) : null;

  useEffect(() => {
    if (!targetProductId && products[0]?.id) {
      setTargetProductId(products[0].id);
    }
  }, [products, targetProductId]);

  useEffect(() => {
    if (!sourceUrl) {
      setProcessedPreview(null);
      return;
    }
    let cancelled = false;
    setIsRendering(true);
    renderProcessedDataUrl(sourceUrl, controls)
      .then((res) => {
        if (!cancelled) setProcessedPreview(res);
      })
      .catch(() => {
        if (!cancelled) setProcessedPreview(null);
      })
      .finally(() => {
        if (!cancelled) setIsRendering(false);
      });
    return () => {
      cancelled = true;
    };
  }, [sourceUrl, controls]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
      setError('Unsupported file format. Upload JPEG, JPG, PNG, or WEBP.');
      return;
    }
    if (file.size > 7 * 1024 * 1024) {
      setError('Image exceeds 7 MB upload limit.');
      return;
    }
    setError(null);
    setAnalysis(null);
    const reader = new FileReader();
    reader.onload = () => {
      setSourceUrl(String(reader.result || ''));
      setOrigin(null);
      setRights(EMPTY_RIGHTS);
      setSourceName(file.name);
      setControls(DEFAULT_CONTROLS);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSelectCatalogPhoto = (photo: (typeof catalogPhotos)[number]) => {
    const { productId, url, name } = photo;
    setOrigin(photo);
    setRights(EMPTY_RIGHTS);
    setSourceUrl(url);
    setSourceName(name);
    setTargetProductId(productId);
    setAnalysis(null);
    setError(null);
    setControls(DEFAULT_CONTROLS);
  };

  const applyRecommended = useCallback((rec: ImageProcessingAnalysis['recommendedAdjustments']) => {
    setControls((prev) => ({
      ...prev,
      brightness: rec.brightness,
      contrast: rec.contrast,
      saturation: rec.saturation,
      padToSquareWhite: rec.padToSquareWhite,
      targetWidth: rec.targetWidth,
    }));
  }, []);

  const handleAnalyzeWithGemini = async () => {
    if (!sourceUrl || isAnalyzing) return;
    setError(null);
    setIsAnalyzing(true);
    try {
      const targetProd = products.find((p) => p.id === targetProductId);
      const isStudioMedia = sourceUrl.startsWith('/api/studio/media/');
      const rasterDataUrl = isStudioMedia ? undefined : await rasterizeToPngDataUrl(sourceUrl);
      const res = await api.processImageWithGemini({
        dataUrl: rasterDataUrl,
        imageUrl: isStudioMedia ? sourceUrl : undefined,
        fileName: sourceName,
        goal,
        productContext: targetProd
          ? `${targetProd.generatedTitle} (${targetProd.generatedCategory})`
          : sourceName,
      });
      setAnalysis(res.analysis);
      applyRecommended(res.analysis.recommendedAdjustments);
      onToast(`Gemini analyzed "${sourceName}" (Score: ${res.analysis.qualityScore}/100) and applied enhancements.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gemini image processing failed.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleDownload = () => {
    if (!processedPreview) return;
    const ext =
      controls.outputFormat === 'image/jpeg'
        ? 'jpg'
        : controls.outputFormat === 'image/webp'
        ? 'webp'
        : 'png';
    const baseName = sourceName.replace(/\.[^.]+$/, '') || 'processed-product';
    const a = document.createElement('a');
    a.href = processedPreview.dataUrl;
    a.download = `${baseName}-processed.${ext}`;
    a.click();
  };

  const handleSaveToProduct = async () => {
    if (!processedPreview || !targetProductId || isSavingToProduct || (needsRights && !confirmation)) return;
    setIsSavingToProduct(true);
    setError(null);
    try {
      const ext =
        controls.outputFormat === 'image/jpeg'
          ? 'jpg'
          : controls.outputFormat === 'image/webp'
          ? 'webp'
          : 'png';
      const baseName = sourceName.replace(/\.[^.]+$/, '') || 'processed-product';
      const fileName = `${baseName}-processed.${ext}`;
      const imageId = `proc-${Date.now()}`;
      const res = await api.declareImageOrigin({
        productId: targetProductId,
        imageId,
        sellerDeclaration: saveDeclaration,
        dataUrl: processedPreview.dataUrl,
        mimeType: controls.outputFormat,
        fileName,
        rights: confirmation,
        derivedFrom: origin && { productId: origin.productId, imageId: origin.imageId },
        modificationOperation:
          saveDeclaration === 'ai_modified'
            ? `Image Processing (${analysis?.model || 'Gemini'} auto-tune + canvas enhance)`
            : undefined,
        newImage: {
          name: fileName,
          url: processedPreview.dataUrl,
          angleLabel: controls.padToSquareWhite ? 'Processed 1:1 Packshot' : 'Processed Photo',
          isPrimary: false,
          dimensions: `${processedPreview.width} × ${processedPreview.height}`,
        },
      });
      onProductUpdated(res.product);
      onToast(`Saved processed image to "${res.product.generatedTitle}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save processed image.');
    } finally {
      setIsSavingToProduct(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-xl border border-line bg-surface p-4 sm:p-5 shadow-soft flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sandstone text-espresso">
            <SlidersHorizontal className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-serif text-2xl text-espresso font-medium tracking-tight">
              Gemini Image Processing Workbench
            </h2>
            <p className="text-xs text-muted">
              Analyze product photography with your server{' '}
              <code className="font-mono font-medium text-terracotta-deep">GEMINI_API_KEY</code>,
              auto-tune lighting &amp; 1:1 packshot framing, and export or save back to any product.
            </p>
          </div>
        </div>

        <label className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-full border border-terracotta bg-success-tint px-3.5 py-2 text-xs font-medium text-success hover:bg-success-tint">
          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
          Upload Photo
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleFileUpload}
            className="hidden"
          />
        </label>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-xl border border-danger-line bg-danger-tint px-4 py-3 text-xs text-danger"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-[11px] font-medium underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* LEFT: CATALOG PHOTO PICKER + GEMINI VISION DIAGNOSTICS */}
        <section className="lg:col-span-5 space-y-5">
          {/* Catalog Photo Picker */}
          <div className="rounded-xl border border-line bg-surface p-4 shadow-soft space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-lg text-muted font-medium tracking-tight">
                Catalog Source Photos ({catalogPhotos.length})
              </h3>
              <span className="text-[11px] text-muted truncate max-w-[160px]">
                Active: {sourceName}
              </span>
            </div>
            {catalogPhotos.length === 0 ? (
              <p className="text-xs text-muted">
                No catalog images yet. Upload a JPEG/PNG/WEBP photo above to start.
              </p>
            ) : (
              <div className="grid grid-cols-4 sm:grid-cols-5 gap-2 max-h-40 overflow-y-auto pr-1">
                {catalogPhotos.map((item) => (
                  <button
                    key={`${item.productId}-${item.imageId}`}
                    type="button"
                    onClick={() =>
                      handleSelectCatalogPhoto(item)
                    }
                    title={`${item.productTitle} — ${item.angleLabel}`}
                    className={`overflow-hidden rounded-xl border bg-canvas p-1 transition ${
                      sourceUrl === item.url
                        ? 'border-terracotta ring-2 ring-terracotta/30'
                        : 'border-line hover:border-line-strong'
                    }`}
                  >
                    <img
                      src={item.url}
                      alt={item.angleLabel}
                      className="h-12 w-full object-contain"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Gemini Analysis Form & Results */}
          <div className="rounded-xl border border-line bg-surface p-4 shadow-soft space-y-3.5">
            <h3 className="font-serif text-lg text-muted font-medium tracking-tight">
              Gemini AI Vision Analysis
            </h3>

            <textarea
              rows={2}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="Describe how this photo will be used (e.g. Shopify 1:1 packshot)..."
              className="w-full rounded-lg border border-line bg-paper px-3 py-2 text-xs text-espresso focus:border-terracotta focus:outline-none"
            />

            <div className="flex flex-wrap gap-1.5">
              {GOAL_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setGoal(chip)}
                  className="rounded-full border border-line bg-canvas px-2.5 py-1 text-[10px] font-medium text-muted hover:border-terracotta hover:text-terracotta-deep"
                >
                  {chip}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={!sourceUrl || isAnalyzing}
              onClick={handleAnalyzeWithGemini}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-terracotta px-4 py-2 text-xs font-medium text-white hover:bg-terracotta-hover disabled:opacity-50"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Inspecting Photo with Gemini…
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  Analyze &amp; Auto-Tune with Gemini API Key
                </>
              )}
            </button>

            {analysis && (
              <div className="space-y-3 border-t border-line pt-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-medium text-muted">
                      Gemini Quality Score
                    </span>
                    <p className="font-mono text-lg font-medium text-terracotta-deep">
                      {analysis.qualityScore}/100
                    </p>
                  </div>
                  <div className="text-right">
                    <span
                      className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-medium uppercase ${
                        analysis.readinessStatus === 'ready'
                          ? 'bg-success-tint text-success'
                          : analysis.readinessStatus === 'needs_cleanup'
                          ? 'bg-gold-tint text-warning'
                          : 'bg-danger-tint text-danger'
                      }`}
                    >
                      {analysis.readinessStatus.replace('_', ' ')}
                    </span>
                    <p className="mt-1 font-mono text-[10px] text-muted">{analysis.model}</p>
                  </div>
                </div>

                <div className="rounded-lg border border-line bg-canvas p-2.5 space-y-1 text-[11px]">
                  <p>
                    <strong>Lighting:</strong> {analysis.lightingAssessment}
                  </p>
                  <p>
                    <strong>Background:</strong> {analysis.backgroundAssessment}
                  </p>
                  <p>
                    <strong>Detected:</strong> {analysis.detectedAttributes.primaryColor} •{' '}
                    {analysis.detectedAttributes.material} ({analysis.detectedAttributes.category})
                  </p>
                </div>

                {analysis.processingSteps.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[11px] font-medium text-espresso">Recommended Steps</p>
                    <ul className="space-y-1 text-[11px] text-muted">
                      {analysis.processingSteps.map((step, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-terracotta-deep mt-0.5" />
                          <span>{step}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {analysis.warnings.length > 0 && (
                  <div className="rounded-lg border border-gold bg-gold-tint p-2.5 text-[11px] text-warning space-y-1">
                    {analysis.warnings.map((w, idx) => (
                      <p key={idx}>• {w}</p>
                    ))}
                  </div>
                )}

                <div className="rounded-lg border border-line bg-surface p-2.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-medium text-muted">SEO Alt Text</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(analysis.suggestedAltText);
                        onToast('Copied Gemini alt-text to clipboard.');
                      }}
                      className="inline-flex items-center gap-1 text-[10px] font-medium text-terracotta-deep"
                    >
                      <Copy className="h-3 w-3" /> Copy
                    </button>
                  </div>
                  <p className="text-muted">{analysis.suggestedAltText}</p>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* RIGHT: LIVE CANVAS PROCESSOR & EXPORT */}
        <section className="lg:col-span-7 space-y-4">
          {/* Side-by-Side Comparison */}
          <div className="rounded-xl border border-line bg-surface p-4 shadow-soft space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-serif text-lg text-muted font-medium tracking-tight">
                Before / After Processing Preview
              </h3>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setControls(DEFAULT_CONTROLS)}
                  className="rounded-full border border-line px-2.5 py-1 text-[11px] font-medium text-muted hover:bg-sandstone/60"
                >
                  Reset
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setControls({
                      ...DEFAULT_CONTROLS,
                      brightness: 106,
                      contrast: 108,
                      saturation: 104,
                      padToSquareWhite: true,
                      targetWidth: 1024,
                    })
                  }
                  className="rounded-full border border-terracotta bg-success-tint px-2.5 py-1 text-[11px] font-medium text-success"
                >
                  White 1:1 Packshot
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setControls((prev) => ({
                      ...prev,
                      brightness: 108,
                      contrast: 112,
                      saturation: 106,
                    }))
                  }
                  className="rounded-full border border-line px-2.5 py-1 text-[11px] font-medium text-espresso hover:bg-sandstone/60"
                >
                  Crisp Daylight
                </button>
              </div>
            </div>

            {!sourceUrl ? (
              <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-line bg-canvas text-xs text-muted">
                <div className="text-center space-y-1.5">
                  <ImageIcon className="mx-auto h-7 w-7 text-muted" />
                  <p>Select a catalog photo or upload an image to begin processing.</p>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-lg border border-line bg-canvas p-2.5">
                  <p className="mb-1.5 text-[11px] font-medium uppercase text-muted">
                    Original Input
                  </p>
                  <img
                    src={sourceUrl}
                    alt="Original input"
                    className="h-52 w-full rounded-lg object-contain bg-paper"
                  />
                </div>
                <div className="rounded-lg border border-success-line bg-success-tint/40 p-2.5">
                  <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium uppercase text-terracotta-deep">
                    <span>Processed Output</span>
                    {processedPreview && (
                      <span className="font-mono">
                        {processedPreview.width}×{processedPreview.height}
                      </span>
                    )}
                  </div>
                  {isRendering && !processedPreview ? (
                    <div className="flex h-52 items-center justify-center text-xs text-muted">
                      Rendering...
                    </div>
                  ) : processedPreview ? (
                    <img
                      src={processedPreview.dataUrl}
                      alt="Processed output"
                      className="h-52 w-full rounded-lg object-contain bg-paper"
                    />
                  ) : null}
                </div>
              </div>
            )}

            {/* Sliders & Format Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-line pt-4">
              <label className="text-[11px] font-medium text-muted">
                Brightness ({controls.brightness}%)
                <input
                  type="range"
                  min={70}
                  max={140}
                  value={controls.brightness}
                  onChange={(e) =>
                    setControls((p) => ({ ...p, brightness: Number(e.target.value) }))
                  }
                  className="mt-1.5 w-full accent-espresso"
                />
              </label>
              <label className="text-[11px] font-medium text-muted">
                Contrast ({controls.contrast}%)
                <input
                  type="range"
                  min={70}
                  max={140}
                  value={controls.contrast}
                  onChange={(e) =>
                    setControls((p) => ({ ...p, contrast: Number(e.target.value) }))
                  }
                  className="mt-1.5 w-full accent-espresso"
                />
              </label>
              <label className="text-[11px] font-medium text-muted">
                Saturation ({controls.saturation}%)
                <input
                  type="range"
                  min={60}
                  max={150}
                  value={controls.saturation}
                  onChange={(e) =>
                    setControls((p) => ({ ...p, saturation: Number(e.target.value) }))
                  }
                  className="mt-1.5 w-full accent-espresso"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-espresso cursor-pointer">
                <input
                  type="checkbox"
                  checked={controls.padToSquareWhite}
                  onChange={(e) =>
                    setControls((p) => ({ ...p, padToSquareWhite: e.target.checked }))
                  }
                  className="rounded-lg accent-espresso"
                />
                1:1 White Square Pad
              </label>

              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-espresso cursor-pointer">
                <input
                  type="checkbox"
                  checked={controls.addAiWatermark}
                  onChange={(e) =>
                    setControls((p) => ({ ...p, addAiWatermark: e.target.checked }))
                  }
                  className="rounded-lg accent-espresso"
                />
                Stamp AI Warning Watermark
              </label>

              <button
                type="button"
                onClick={() =>
                  setControls((p) => ({
                    ...p,
                    rotationDeg: ((p.rotationDeg + 90) % 360) as 0 | 90 | 180 | 270,
                  }))
                }
                className="inline-flex items-center gap-1 rounded-full border border-line px-2.5 py-1 text-xs font-medium text-muted hover:bg-sandstone/60"
              >
                <RotateCw className="h-3.5 w-3.5" /> Rotate 90°
              </button>

              <select
                aria-label="Target output width"
                value={controls.targetWidth}
                onChange={(e) =>
                  setControls((p) => ({ ...p, targetWidth: Number(e.target.value) }))
                }
                className="rounded-lg border border-line bg-paper px-2.5 py-1 text-xs"
              >
                <option value={0}>Original Width</option>
                <option value={800}>800px Web</option>
                <option value={1024}>1024px Studio</option>
                <option value={1200}>1200px HD</option>
              </select>

              <select
                aria-label="Output format"
                value={controls.outputFormat}
                onChange={(e) =>
                  setControls((p) => ({
                    ...p,
                    outputFormat: e.target.value as 'image/png' | 'image/jpeg' | 'image/webp',
                  }))
                }
                className="rounded-lg border border-line bg-paper px-2.5 py-1 text-xs"
              >
                <option value="image/png">PNG</option>
                <option value="image/jpeg">JPEG</option>
                <option value="image/webp">WEBP</option>
              </select>
            </div>

            {needsRights && processedPreview && (
              <ImageRightsForm value={rights} onChange={setRights} disabled={isSavingToProduct} />
            )}

            {/* Save & Download Actions */}
            <div className="border-t border-line pt-4 flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="text-[11px] font-medium text-muted">
                  Target Product
                  <select
                    value={targetProductId}
                    onChange={(e) => setTargetProductId(e.target.value)}
                    className="mt-1 w-full min-h-[38px] rounded-lg border border-line bg-paper px-2.5 py-1 text-xs text-espresso"
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.generatedTitle || p.productNameInput}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-[11px] font-medium text-muted">
                  Mandatory AI Disclosure
                  <select
                    value={saveDeclaration}
                    onChange={(e) =>
                      setSaveDeclaration(e.target.value as SellerDeclarationOption)
                    }
                    className="mt-1 w-full min-h-[38px] rounded-lg border border-line bg-paper px-2.5 py-1 text-xs text-espresso"
                  >
                    <option value="original">Original photograph (minor crop/adjust)</option>
                    <option value="ai_modified">Modified using AI / studio enhancement</option>
                    <option value="ai_generated">Entirely AI-generated</option>
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!processedPreview}
                  onClick={handleDownload}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 py-2 text-xs font-medium text-espresso hover:bg-sandstone/60 disabled:opacity-40"
                >
                  <Download className="h-3.5 w-3.5" /> Download
                </button>
                <button
                  type="button"
                  disabled={!processedPreview || !targetProductId || isSavingToProduct || (needsRights && !confirmation)}
                  onClick={handleSaveToProduct}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-terracotta px-4 py-2 text-xs font-medium text-white hover:bg-terracotta-hover disabled:opacity-40"
                >
                  {isSavingToProduct ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  Save to Product
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
