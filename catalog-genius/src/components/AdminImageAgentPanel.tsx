import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  ImagePlus,
  Layers,
  Loader2,
  MessageSquare,
  Plus,
  Send,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { api } from '../api/client';
import { ProductImage, ProductListing, RightsConfirmation } from '../types/catalog';
import { EMPTY_RIGHTS, toConfirmation } from '../utils/imageRights';
import { ImageRightsForm } from './ImageRightsForm';
import { applyAiWatermarkToDataUrl } from '../utils/imageWatermark';

interface ReferenceImageItem {
  id: string;
  name: string;
  dataUrl: string;
}

interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  referenceThumbnails?: string[];
  generatedImages?: Array<{
    id: string;
    mediaType: string;
    dataUrl: string;
    watermarkedUrl: string;
  }>;
  /** What the user stated about the photos this answer was made from. */
  rights?: RightsConfirmation | null;
  model?: string;
}

interface AdminImageAgentPanelProps {
  products: ProductListing[];
  onAttachImageToProduct: (productId: string, image: ProductImage) => void;
  onCreateProductWithImage: (promptText: string, image: ProductImage) => void;
}

const PROMPT_SUGGESTIONS = [
  'Studio product shot on warm off-white backdrop, soft diffused key light, crisp shadows, 45-degree front angle',
  'Lifestyle flat-lay on natural walnut wood table with soft morning window light, preserving exact logo and texture',
  'Macro close-up angle highlighting stitching, material grain, and hardware details in sharp daylight focus',
  'Clean side-profile catalog angle on seamless light stone background, true-to-life colors and proportions',
];

async function normalizeToRasterDataUrl(sourceUrl: string, maxDim = 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
      const w = Math.max(1, Math.round((img.width || 600) * scale));
      const h = Math.max(1, Math.round((img.height || 450) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('Could not decode image'));
    img.src = sourceUrl;
  });
}

export const AdminImageAgentPanel: React.FC<AdminImageAgentPanelProps> = ({
  products,
  onAttachImageToProduct,
  onCreateProductWithImage,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [prompt, setPrompt] = useState('');
  const [referenceImages, setReferenceImages] = useState<ReferenceImageItem[]>([]);
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [targetProductId, setTargetProductId] = useState<string>(products[0]?.id || '');
  const [isGenerating, setIsGenerating] = useState(false);
  const [rights, setRights] = useState(EMPTY_RIGHTS);
  const confirmation = referenceImages.length > 0 ? toConfirmation(rights) : null;
  const rightsMissing = referenceImages.length > 0 && !confirmation;
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const selectedCatalogProduct =
    products.find((p) => p.id === targetProductId) || products[0] || null;

  const addFilesAsReferences = async (files: FileList) => {
    const imgFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (imgFiles.length === 0) return;

    const remainingSlots = Math.max(0, 4 - referenceImages.length);
    const chosen = imgFiles.slice(0, remainingSlots);
    if (chosen.length === 0) {
      setError('You can attach up to 4 reference images at a time.');
      return;
    }

    setError(null);
    const converted = await Promise.all(
      chosen.map(
        (file, idx) =>
          new Promise<ReferenceImageItem>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = async () => {
              try {
                const raw = typeof reader.result === 'string' ? reader.result : '';
                const raster = await normalizeToRasterDataUrl(raw, 1024);
                resolve({
                  id: `ref-${Date.now()}-${idx}`,
                  name: file.name,
                  dataUrl: raster,
                });
              } catch (err) {
                reject(err);
              }
            };
            reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
            reader.readAsDataURL(file);
          })
      )
    );

    setReferenceImages((prev) => [...prev, ...converted].slice(0, 4));
  };

  const addExistingPhotoAsReference = async (img: ProductImage) => {
    if (referenceImages.length >= 4) {
      setError('Maximum 4 reference images reached. Remove one to add another.');
      return;
    }
    setError(null);
    try {
      const raster = await normalizeToRasterDataUrl(img.url, 1024);
      setReferenceImages((prev) => [
        ...prev,
        {
          id: `ref-cat-${Date.now()}`,
          name: img.name,
          dataUrl: raster,
        },
      ]);
    } catch {
      setError('Could not load that catalog image as a reference.');
    }
  };

  const handleUseGeneratedAsReference = (dataUrl: string, idx: number) => {
    if (referenceImages.length >= 4) {
      setReferenceImages((prev) => [
        ...prev.slice(0, 3),
        { id: `ref-gen-${Date.now()}`, name: `generated-ref-${idx + 1}.png`, dataUrl },
      ]);
      return;
    }
    setReferenceImages((prev) => [
      ...prev,
      { id: `ref-gen-${Date.now()}`, name: `generated-ref-${idx + 1}.png`, dataUrl },
    ]);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt || isGenerating || rightsMissing) return;

    setError(null);
    const userMsg: AgentMessage = {
      id: `msg-u-${Date.now()}`,
      role: 'user',
      text: cleanPrompt,
      referenceThumbnails: referenceImages.map((r) => r.dataUrl),
    };

    const historyPayload = messages.map((m) => ({
      role: m.role,
      text: m.text,
    }));

    setMessages((prev) => [...prev, userMsg]);
    setPrompt('');
    setIsGenerating(true);

    try {
      const res = await api.generateProductImage({
        prompt: cleanPrompt,
        referenceImages: referenceImages.map((r) => ({ name: r.name, dataUrl: r.dataUrl })),
        history: historyPayload,
      });

      const watermarkedImages = await Promise.all(
        res.images.map(async (img) => ({
          ...img,
          watermarkedUrl: await applyAiWatermarkToDataUrl(img.dataUrl).catch(() => img.dataUrl),
        }))
      );

      const assistantMsg: AgentMessage = {
        id: `msg-a-${Date.now()}`,
        role: 'assistant',
        text: res.replyText,
        generatedImages: watermarkedImages,
        rights: confirmation,
        model: res.model,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image generation failed.');
    } finally {
      setIsGenerating(false);
    }
  };

  const buildProductImage = (
    watermarkedUrl: string,
    index: number,
    imageRights?: RightsConfirmation | null
  ): ProductImage => ({
    ...(imageRights && { rightsConfirmation: imageRights }),
    id: `ai-photo-${Date.now()}-${index}`,
    name: `ai-generated-${Date.now()}.png`,
    url: watermarkedUrl,
    angleLabel: 'AI-Generated Product Visual',
    isPrimary: false,
    originType: 'ai-generated',
    originConfidence: 'High',
    originReason: 'Generated by Catalog Genius Image Agent (watermarked).',
    isWatermarked: true,
  });

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
      {/* LEFT: Reference Images & Catalog Attachment Controls */}
      <div className="lg:col-span-4 space-y-5">
        <section className="rounded-xl border border-line bg-surface p-5 shadow-soft space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-serif text-2xl text-espresso font-medium tracking-tight">Reference Images</h2>
              <p className="text-xs text-muted">
                Attach up to 4 photos to preserve product features.
              </p>
            </div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-espresso hover:bg-sandstone/60"
            >
              <ImagePlus className="h-3.5 w-3.5 text-terracotta-deep" />
              Add Ref
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              onChange={(e) => {
                if (e.target.files?.length) {
                  addFilesAsReferences(e.target.files);
                  e.target.value = '';
                }
              }}
            />
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (e.dataTransfer.files?.length) addFilesAsReferences(e.dataTransfer.files);
            }}
            className={`rounded-lg border border-dashed p-4 text-center transition ${
              isDragging
                ? 'border-terracotta bg-success-tint'
                : 'border-line bg-canvas'
            }`}
          >
            {referenceImages.length === 0 ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full flex-col items-center justify-center py-4 text-center"
              >
                <UploadCloud className="mb-2 h-6 w-6 text-muted" />
                <p className="text-xs font-medium text-espresso">Drop reference images here</p>
                <p className="mt-0.5 text-[11px] text-muted">
                  Shape, colors, logos &amp; textures will be preserved
                </p>
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                {referenceImages.map((ref, idx) => (
                  <div
                    key={ref.id}
                    className="group relative overflow-hidden rounded-lg border border-line bg-surface"
                  >
                    <img
                      src={ref.dataUrl}
                      alt={ref.name}
                      className="h-24 w-full object-contain p-1"
                    />
                    <span className="absolute left-1.5 top-1.5 rounded-full bg-overlay/50 px-1.5 py-0.5 text-[10px] font-medium text-espresso">
                      Ref {idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setReferenceImages((prev) => prev.filter((r) => r.id !== ref.id))
                      }
                      aria-label={`Remove reference ${ref.name}`}
                      className="absolute right-1.5 top-1.5 rounded-full bg-surface p-1 text-muted shadow-soft hover:text-danger"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {referenceImages.length > 0 && <ImageRightsForm value={rights} onChange={setRights} disabled={isGenerating} />}

          <p className="rounded-lg border border-line bg-canvas px-3 py-2 text-[11px] leading-relaxed text-muted">
            When reference photos are attached, the agent preserves exact silhouette, materials,
            colorway, labels, and details while generating new angles or environments.
          </p>
        </section>

        {/* Attach from existing catalog product */}
        <section className="rounded-xl border border-line bg-surface p-5 shadow-soft space-y-3">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-terracotta-deep" />
            <h3 className="font-serif text-lg text-muted font-medium tracking-tight">
              Save Target &amp; Reference Picker
            </h3>
          </div>

          {products.length === 0 ? (
            <p className="text-xs text-muted">
              No catalog products yet. Generated images can create a new product directly.
            </p>
          ) : (
            <>
              <div>
                <label
                  htmlFor="agent-target-product"
                  className="mb-1 block text-xs font-medium text-muted"
                >
                  Target Catalog Product
                </label>
                <select
                  id="agent-target-product"
                  value={selectedCatalogProduct?.id || ''}
                  onChange={(e) => setTargetProductId(e.target.value)}
                  className="w-full rounded-lg border border-line bg-paper px-2.5 py-2 text-xs font-medium text-espresso focus:border-terracotta focus:outline-none"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.generatedTitle.slice(0, 48)}
                    </option>
                  ))}
                </select>
              </div>

              {selectedCatalogProduct && selectedCatalogProduct.images.length > 0 && (
                <div>
                  <p className="mb-1.5 text-[11px] font-medium text-muted">
                    Click a photo below to use it as a reference:
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {selectedCatalogProduct.images.map((img) => (
                      <button
                        key={img.id}
                        type="button"
                        onClick={() => addExistingPhotoAsReference(img)}
                        className="overflow-hidden rounded-xl border border-line bg-canvas hover:border-terracotta"
                        title={`Add ${img.name} as reference`}
                      >
                        <img src={img.url} alt={img.name} className="h-14 w-full object-contain" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* RIGHT: Conversational Agent & Prompt Box */}
      <div className="lg:col-span-8 flex flex-col rounded-xl border border-line bg-surface shadow-soft overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-canvas px-5 py-3.5">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-terracotta-deep" aria-hidden="true" />
            <div>
              <h2 className="font-serif text-2xl text-espresso font-medium tracking-tight">Product Image Generation Agent</h2>
              <p className="text-[11px] text-muted">
                Describe your product in detail or iterate on attached reference images.
              </p>
            </div>
          </div>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              className="text-xs font-medium text-muted hover:text-espresso"
            >
              Clear thread
            </button>
          )}
        </div>

        {/* Messages Area */}
        <div className="min-h-[340px] max-h-[540px] overflow-y-auto p-5 space-y-4 bg-canvas/50">
          {messages.length === 0 ? (
            <div className="py-10 text-center space-y-3">
              <p className="text-sm font-medium text-espresso">
                Describe the product image you want to generate
              </p>
              <p className="mx-auto max-w-md text-xs text-muted">
                Write a detailed product description below—include materials, colorway, angle, and
                lighting—or attach reference images on the left so the agent preserves their exact
                design across new shots.
              </p>
              <div className="mx-auto flex max-w-xl flex-wrap justify-center gap-1.5 pt-2">
                {PROMPT_SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setPrompt((prev) => (prev ? `${prev}. ${s}` : s))}
                    className="rounded-xl border border-line bg-surface px-2.5 py-1.5 text-[11px] font-medium text-muted hover:border-terracotta hover:text-terracotta-deep text-left"
                  >
                    + {s.slice(0, 52)}…
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-2xl rounded-xl border p-4 text-xs space-y-3 ${
                    msg.role === 'user'
                      ? 'border-success-line bg-success-tint text-espresso'
                      : 'border-line bg-surface text-espresso shadow-soft'
                  }`}
                >
                  {msg.referenceThumbnails && msg.referenceThumbnails.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {msg.referenceThumbnails.map((src, i) => (
                        <img
                          key={i}
                          src={src}
                          alt={`Reference ${i + 1}`}
                          className="h-12 w-12 rounded-lg border border-line bg-paper object-contain"
                        />
                      ))}
                    </div>
                  )}

                  <p className="whitespace-pre-line leading-relaxed">{msg.text}</p>

                  {msg.generatedImages && msg.generatedImages.length > 0 && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {msg.generatedImages.map((img, i) => {
                        const prodImg = buildProductImage(img.watermarkedUrl, i, msg.rights);
                        return (
                          <div
                            key={img.id}
                            className="overflow-hidden rounded-lg border border-line bg-canvas"
                          >
                            <div className="relative">
                              <img
                                src={img.watermarkedUrl}
                                alt="AI-Generated product"
                                className="h-56 w-full object-contain bg-paper"
                              />
                              <span className="absolute left-2 top-2 rounded-full border border-gold bg-gold-tint px-2 py-0.5 text-[10px] font-medium text-warning">
                                AI Generated • Watermarked
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 border-t border-line bg-surface p-2">
                              <button
                                type="button"
                                onClick={() => handleUseGeneratedAsReference(img.dataUrl, i)}
                                className="rounded-full border border-line px-2 py-1 text-[11px] font-medium text-espresso hover:bg-sandstone/60"
                              >
                                Use as Ref
                              </button>

                              {selectedCatalogProduct && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onAttachImageToProduct(selectedCatalogProduct.id, prodImg)
                                  }
                                  className="inline-flex items-center gap-1 rounded-full bg-terracotta px-2 py-1 text-[11px] font-medium text-white hover:bg-terracotta-hover"
                                >
                                  <Plus className="h-3 w-3" /> Add to Listing
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => onCreateProductWithImage(msg.text, prodImg)}
                                className="rounded-full border border-line px-2 py-1 text-[11px] font-medium text-muted hover:bg-sandstone/60"
                              >
                                New Product
                              </button>

                              <a
                                href={img.watermarkedUrl}
                                download={`catalog-genius-ai-${Date.now()}.png`}
                                aria-label="Download watermarked image"
                                className="ml-auto rounded-full p-1 text-muted hover:bg-sandstone/60"
                              >
                                <Download className="h-3.5 w-3.5" />
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {msg.model && (
                    <p className="font-mono text-[10px] text-muted">Model: {msg.model}</p>
                  )}
                </div>
              </div>
            ))
          )}

          {isGenerating && (
            <div className="flex items-center gap-2 rounded-lg border border-line bg-surface px-4 py-3 text-xs font-medium text-muted w-fit">
              <Loader2 className="h-4 w-4 animate-spin text-terracotta-deep" />
              Generating product image…
            </div>
          )}
        </div>

        {/* Error Banner */}
        {error && (
          <div
            role="alert"
            className="mx-5 mb-2 flex items-center gap-2 rounded-lg border border-danger-line bg-danger-tint px-3 py-2 text-xs text-danger"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Prompt Input Box */}
        <form onSubmit={handleSend} className="border-t border-line bg-surface p-4 space-y-2.5">
          <label htmlFor="image-agent-prompt" className="block text-xs font-medium text-muted">
            Product Image Prompt {referenceImages.length > 0 && `(${referenceImages.length} reference image${referenceImages.length > 1 ? 's' : ''} attached)`}
          </label>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <textarea
              id="image-agent-prompt"
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Example: Matte midnight-blue over-ear wireless headphones with brushed steel hinges resting on a light oak studio desk, soft natural side lighting, sharp focus..."
              className="flex-1 rounded-lg border border-line bg-paper px-3.5 py-2.5 text-xs leading-relaxed text-espresso placeholder:text-muted focus:border-terracotta focus:outline-none focus:ring-1 focus:ring-terracotta"
            />
            <button
              type="submit"
              disabled={isGenerating || !prompt.trim() || rightsMissing}
              className="inline-flex items-center justify-center gap-2 rounded-full bg-terracotta px-4 py-2.5 text-xs font-medium text-white hover:bg-terracotta-hover disabled:opacity-50 shrink-0"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              {isGenerating ? 'Generating…' : 'Generate Image'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
