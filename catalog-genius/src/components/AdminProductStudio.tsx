import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Columns2,
  Download,
  ImagePlus,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  Star,
  StopCircle,
  Trash2,
  UploadCloud,
  Wand2,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client';
import {
  ProductImage,
  ProductListing,
  StudioApprovalStatus,
  StudioConfig,
  StudioGeneratedImage,
  StudioHydratedSession,
  StudioProductInfo,
  StudioSession,
  StudioViewType,
} from '../types/catalog';

interface AdminProductStudioProps {
  products: ProductListing[];
  activeProductId: string;
  onProductUpdated: (product: ProductListing) => void;
  onCreateProductWithImage?: (promptText: string, image: ProductImage) => void;
  onToast: (message: string) => void;
}

const PROMPT_SUGGESTIONS = [
  'Clean white-background studio packshot, soft diffused key light, crisp shadows, preserving exact proportions and markings',
  'Editorial lifestyle photograph in natural window light, keeping product silhouette, colour, and branding unchanged',
  'Macro close-up angle highlighting stitching, material grain, seams, and hardware details in sharp daylight',
];

const VIEW_OPTIONS: Array<{ id: StudioViewType; label: string; shortLabel: string }> = [
  { id: 'white-background', label: 'White-background packshot', shortLabel: 'White BG' },
  { id: 'lifestyle', label: 'Lifestyle photograph', shortLabel: 'Lifestyle' },
  { id: 'front', label: 'Front view', shortLabel: 'Front' },
  { id: 'side', label: 'Side view', shortLabel: 'Side' },
  { id: 'rear', label: 'Rear view', shortLabel: 'Rear' },
  { id: 'three-quarter', label: 'Three-quarter / angled view', shortLabel: '3/4 Angle' },
  { id: 'custom', label: 'Custom scene', shortLabel: 'Custom' },
];

const QUICK_FOLLOWUP_CHIPS = [
  'Make the background white.',
  'Keep the product unchanged but improve the lighting.',
  'Generate a side-angle photograph.',
  'Create a premium lifestyle scene.',
  'Make the background light grey.',
];

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

const EMPTY_PRODUCT_INFO: StudioProductInfo = {
  name: '',
  category: '',
  brand: '',
  description: '',
  colour: '',
  material: '',
  dimensions: '',
  specifications: '',
};

function extractProductInfoFromListing(product?: ProductListing | null): StudioProductInfo {
  if (!product) return { ...EMPTY_PRODUCT_INFO };
  const findAttr = (pattern: RegExp) =>
    product.attributes.find((a) => pattern.test(a.key))?.value || '';

  return {
    name: product.generatedTitle || product.productNameInput || '',
    category: product.generatedCategory || '',
    brand: findAttr(/brand|maker|vendor/i),
    description: product.generatedDescription || product.sellerNotes || '',
    colour: findAttr(/colou?r|finish/i),
    material: findAttr(/material|fabric|leather|metal/i),
    dimensions: findAttr(/dimension|size|measurement/i),
    specifications: product.attributes
      .map((a) => `${a.key}: ${a.value}`)
      .slice(0, 6)
      .join(', '),
  };
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const AdminProductStudio: React.FC<AdminProductStudioProps> = ({
  products,
  activeProductId,
  onProductUpdated,
  onCreateProductWithImage,
  onToast,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeRequestIdRef = useRef<string | null>(null);

  const [config, setConfig] = useState<StudioConfig | null>(null);
  const [sessions, setSessions] = useState<StudioSession[]>([]);
  const [activeData, setActiveData] = useState<StudioHydratedSession | null>(null);
  const [selectedProductId, setSelectedProductId] = useState<string>(activeProductId || products[0]?.id || '');
  const [productInfo, setProductInfo] = useState<StudioProductInfo>(() =>
    extractProductInfoFromListing(products.find((p) => p.id === activeProductId) || products[0])
  );

  const [prompt, setPrompt] = useState('');
  const [followUpText, setFollowUpText] = useState('');
  const [selectedViews, setSelectedViews] = useState<StudioViewType[]>(['white-background']);
  const [outputCount, setOutputCount] = useState<number>(1);
  const [aspectRatio, setAspectRatio] = useState<string>('1:1');

  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const [editTargetImageId, setEditTargetImageId] = useState<string | null>(null);

  const [isLoadingSession, setIsLoadingSession] = useState(true);
  const [isUploadingRef, setIsUploadingRef] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSavingSpecs, setIsSavingSpecs] = useState(false);
  const [isReviewingId, setIsReviewingId] = useState<string | null>(null);
  const [isSavingGalleryId, setIsSavingGalleryId] = useState<string | null>(null);
  const [isDeletingImageId, setIsDeletingImageId] = useState<string | null>(null);
  const [isDeletingSession, setIsDeletingSession] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadStudioState = useCallback(
    async (opts?: { productId?: string; sessionId?: string }) => {
      setIsLoadingSession(true);
      setError(null);
      try {
        const [cfg, sessRes] = await Promise.all([
          api.studioConfig(),
          api.listStudioSessions(opts),
        ]);
        setConfig(cfg);
        setSessions(sessRes.sessions);

        if (sessRes.active) {
          setActiveData(sessRes.active);
          setProductInfo(sessRes.active.session.productInfo);
          setSelectedImageId(sessRes.active.images[0]?.id || null);
          setEditTargetImageId(null);
        } else {
          // Auto-create an initial studio session for immediate readiness
          const initialProdId = opts?.productId ?? (selectedProductId || null);
          const initialProd = products.find((p) => p.id === initialProdId) || null;
          const initialInfo = extractProductInfoFromListing(initialProd);
          const created = await api.createStudioSession({
            productId: initialProd?.id || null,
            productInfo: initialInfo,
          });
          setSessions((prev) => [created.session, ...prev]);
          setActiveData(created);
          setProductInfo(created.session.productInfo);
          setSelectedImageId(null);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load AI Product Studio.');
      } finally {
        setIsLoadingSession(false);
      }
    },
    [products, selectedProductId]
  );

  useEffect(() => {
    loadStudioState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const primaryReference = useMemo(() => {
    const refs = activeData?.references || [];
    return refs.find((r) => r.isPrimary) || refs[0] || null;
  }, [activeData]);

  const selectedImage: StudioGeneratedImage | null = useMemo(() => {
    const imgs = activeData?.images || [];
    return imgs.find((i) => i.id === selectedImageId) || imgs[0] || null;
  }, [activeData, selectedImageId]);

  const editTargetImage: StudioGeneratedImage | null = useMemo(() => {
    if (!editTargetImageId) return null;
    return (activeData?.images || []).find((i) => i.id === editTargetImageId) || null;
  }, [activeData, editTargetImageId]);

  const handleStartNewSession = async (overrideProductId?: string | null) => {
    const prodId = overrideProductId !== undefined ? overrideProductId : selectedProductId || null;
    const prod = products.find((p) => p.id === prodId) || null;
    const info = extractProductInfoFromListing(prod);
    setError(null);
    try {
      const created = await api.createStudioSession({
        productId: prod?.id || null,
        productInfo: info,
      });
      setSessions((prev) => [created.session, ...prev]);
      setActiveData(created);
      setProductInfo(created.session.productInfo);
      setSelectedImageId(null);
      setEditTargetImageId(null);
      onToast('Started a fresh AI Product Studio session.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create studio session.');
    }
  };

  const handleSwitchSession = async (sessionId: string) => {
    setError(null);
    try {
      const res = await api.listStudioSessions({ sessionId });
      if (res.active) {
        setActiveData(res.active);
        setProductInfo(res.active.session.productInfo);
        setSelectedProductId(res.active.session.productId || '');
        setSelectedImageId(res.active.images[0]?.id || null);
        setEditTargetImageId(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not switch studio session.');
    }
  };

  const handleProductBindingChange = async (newProdId: string) => {
    setSelectedProductId(newProdId);
    const prod = products.find((p) => p.id === newProdId) || null;
    const nextInfo = prod ? extractProductInfoFromListing(prod) : productInfo;
    setProductInfo(nextInfo);

    if (!activeData) return;
    try {
      const updated = await api.updateStudioSession(activeData.session.id, {
        productId: newProdId || null,
        productInfo: nextInfo,
      });
      setActiveData(updated);
      setSessions((prev) =>
        prev.map((s) => (s.id === updated.session.id ? updated.session : s))
      );
      onToast(prod ? `Linked session to ${prod.generatedTitle}.` : 'Unlinked product.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update session product.');
    }
  };

  const handleSaveProductInfo = async () => {
    if (!activeData || isSavingSpecs) return;
    setIsSavingSpecs(true);
    setError(null);
    try {
      const updated = await api.updateStudioSession(activeData.session.id, {
        productId: selectedProductId || null,
        productInfo,
      });
      setActiveData(updated);
      onToast('Saved product identity specifications.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save product specifications.');
    } finally {
      setIsSavingSpecs(false);
    }
  };

  const handleUploadFiles = async (fileList: FileList) => {
    if (!activeData || isUploadingRef) return;
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const maxBytes = config?.limits.maxReferenceBytes || 7 * 1024 * 1024;
    for (const file of files) {
      if (!ALLOWED_MIME_TYPES.has(file.type.toLowerCase())) {
        setError(`Unsupported file "${file.name}". Allowed types: JPEG, JPG, PNG, WEBP.`);
        return;
      }
      if (file.size > maxBytes) {
        setError(`"${file.name}" exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB upload limit.`);
        return;
      }
    }

    setIsUploadingRef(true);
    setError(null);
    try {
      let latestRefs = activeData.references;
      // Upload one file per request so Vercel serverless payloads remain compact
      for (const file of files) {
        const dataUrl = await fileToDataUrl(file);
        const res = await api.uploadStudioReferences(activeData.session.id, [
          {
            dataUrl,
            mimeType: file.type.toLowerCase(),
            fileName: file.name,
          },
        ]);
        latestRefs = res.references;
      }
      setActiveData((prev) => (prev ? { ...prev, references: latestRefs } : prev));
      onToast(`Uploaded ${files.length} original reference photograph(s).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reference upload failed.');
    } finally {
      setIsUploadingRef(false);
    }
  };

  const handleSetPrimaryRef = async (refId: string) => {
    if (!activeData) return;
    try {
      const res = await api.setStudioPrimaryReference(activeData.session.id, refId);
      setActiveData((prev) => (prev ? { ...prev, references: res.references } : prev));
      onToast('Updated primary reference image.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update primary reference.');
    }
  };

  const handleRemoveRef = async (refId: string) => {
    if (!activeData) return;
    try {
      const res = await api.deleteStudioReference(activeData.session.id, refId);
      setActiveData((prev) => (prev ? { ...prev, references: res.references } : prev));
      onToast('Removed reference image.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete reference image.');
    }
  };

  const handleUseCatalogPhotoAsRef = async (img: ProductImage) => {
    if (!activeData || isUploadingRef) return;
    setIsUploadingRef(true);
    setError(null);
    try {
      const rasterDataUrl = await new Promise<string>((resolve, reject) => {
        const probe = new Image();
        probe.crossOrigin = 'anonymous';
        probe.onload = () => {
          const canvas = document.createElement('canvas');
          const scale = Math.min(1, 1024 / Math.max(probe.width || 1024, probe.height || 1024));
          canvas.width = Math.max(1, Math.round((probe.width || 600) * scale));
          canvas.height = Math.max(1, Math.round((probe.height || 450) * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas context unavailable'));
            return;
          }
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(probe, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/png'));
        };
        probe.onerror = () => reject(new Error('Could not load catalog photo'));
        probe.src = img.url;
      });
      const res = await api.uploadStudioReferences(activeData.session.id, [
        {
          dataUrl: rasterDataUrl,
          mimeType: 'image/png',
          fileName: img.name || 'catalog-ref.png',
        },
      ]);
      setActiveData((prev) => (prev ? { ...prev, references: res.references } : prev));
      onToast(`Added "${img.name}" as reference image.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not attach catalog reference.');
    } finally {
      setIsUploadingRef(false);
    }
  };

  const toggleViewType = (viewId: StudioViewType) => {
    setSelectedViews((prev) => {
      if (prev.includes(viewId)) {
        if (prev.length === 1) return prev;
        return prev.filter((v) => v !== viewId);
      }
      const next = [...prev, viewId].slice(0, config?.limits.maxOutputsPerRequest || 4);
      setOutputCount(Math.max(outputCount, next.length));
      return next;
    });
  };

  const runGeneration = async ({
    instruction,
    views,
    count,
    targetId,
  }: {
    instruction: string;
    views: StudioViewType[];
    count: number;
    targetId?: string | null;
  }) => {
    if (!activeData || isGenerating) return;
    const clean = instruction.trim();
    if (!clean) {
      setError('Enter generation instructions or select a conversational prompt.');
      return;
    }

    setIsGenerating(true);
    setError(null);
    const requestId = `studio-req-${Date.now()}`;
    activeRequestIdRef.current = requestId;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const res = await api.generateStudioImages(
        activeData.session.id,
        {
          prompt: clean,
          viewTypes: views,
          outputCount: count,
          aspectRatio,
          productInfo,
          targetImageId: targetId || null,
          requestId,
        },
        controller.signal
      );

      setActiveData((prev) =>
        prev
          ? {
              ...prev,
              session: res.session,
              images: [...res.generatedImages, ...prev.images],
              messages: [...prev.messages, res.userMessage, res.assistantMessage],
            }
          : prev
      );
      if (res.generatedImages[0]) {
        setSelectedImageId(res.generatedImages[0].id);
      }
      onToast(`Generated ${res.generatedImages.length} studio image(s) with fidelity review.`);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Generation canceled.');
      } else {
        setError(err instanceof Error ? err.message : 'Studio image generation failed.');
      }
    } finally {
      setIsGenerating(false);
      abortControllerRef.current = null;
      activeRequestIdRef.current = null;
    }
  };

  const handleCancelGeneration = async () => {
    if (!isGenerating) return;
    abortControllerRef.current?.abort();
    const reqId = activeRequestIdRef.current;
    if (reqId) {
      await api.cancelStudioGeneration(reqId).catch(() => {});
    }
    setIsGenerating(false);
    setError('Generation canceled by admin.');
  };

  const handleApprovalChange = async (imageId: string, approvalStatus: StudioApprovalStatus) => {
    try {
      const res = await api.updateStudioImageApproval(imageId, approvalStatus);
      setActiveData((prev) =>
        prev
          ? {
              ...prev,
              images: prev.images.map((img) => (img.id === imageId ? res.image : img)),
            }
          : prev
      );
      onToast(`Image marked ${approvalStatus}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update approval status.');
    }
  };

  const handleRerunFidelity = async (imageId: string) => {
    if (isReviewingId) return;
    setIsReviewingId(imageId);
    setError(null);
    try {
      const res = await api.rerunStudioFidelityReview(imageId);
      setActiveData((prev) =>
        prev
          ? {
              ...prev,
              images: prev.images.map((img) => (img.id === imageId ? res.image : img)),
            }
          : prev
      );
      onToast('Completed Gemini product-fidelity comparison.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Fidelity review failed.');
    } finally {
      setIsReviewingId(null);
    }
  };

  const handleSaveToProductGallery = async (img: StudioGeneratedImage) => {
    const targetProdId = selectedProductId || img.productId;
    if (!targetProdId) {
      setError('Select a Target Catalog Product at the top of AI Product Studio before saving.');
      return;
    }
    setIsSavingGalleryId(img.id);
    setError(null);
    try {
      const res = await api.saveStudioImageToProduct(img.id, targetProdId);
      onProductUpdated(res.product);
      setActiveData((prev) =>
        prev
          ? {
              ...prev,
              images: prev.images.map((item) => (item.id === img.id ? res.image : item)),
            }
          : prev
      );
      onToast(`Saved view to "${res.product.generatedTitle}" gallery (originals preserved).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save image to product gallery.');
    } finally {
      setIsSavingGalleryId(null);
    }
  };

  const handleDeleteGeneratedImage = async (img: StudioGeneratedImage) => {
    if (isDeletingImageId) return;
    setIsDeletingImageId(img.id);
    setError(null);
    try {
      const res = await api.deleteStudioImage(img.id);
      setActiveData((prev) => (prev ? { ...prev, images: res.images } : prev));
      if (selectedImageId === img.id) {
        setSelectedImageId(res.images[0]?.id || null);
      }
      if (editTargetImageId === img.id) {
        setEditTargetImageId(null);
      }
      for (const updatedProd of res.updatedProducts || []) {
        onProductUpdated(updatedProd);
      }
      onToast('Generated studio image deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete studio image.');
    } finally {
      setIsDeletingImageId(null);
    }
  };

  const handleDeleteCurrentSession = async () => {
    if (!activeData || isDeletingSession) return;
    setIsDeletingSession(true);
    setError(null);
    try {
      const removedId = activeData.session.id;
      const res = await api.deleteStudioSession(removedId);
      for (const updatedProd of res.updatedProducts || []) {
        onProductUpdated(updatedProd);
      }
      const nextSessions = sessions.filter((s) => s.id !== removedId);
      setSessions(nextSessions);
      if (nextSessions.length > 0) {
        await handleSwitchSession(nextSessions[0].id);
      } else {
        await handleStartNewSession();
      }
      onToast('Studio session deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete studio session.');
    } finally {
      setIsDeletingSession(false);
    }
  };

  if (isLoadingSession) {
    return (
      <div className="flex items-center justify-center rounded-xl border border-[#E5E2DC] bg-white py-20 text-xs font-medium text-[#57534E]">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#1B4332]" />
        Loading AI Product Studio…
      </div>
    );
  }

  const maxRefs = config?.capabilities.maxReferenceImages || 4;
  const maxOutputs = config?.limits.maxOutputsPerRequest || 4;

  return (
    <div className="space-y-5">
      {/* Studio Header & Session Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E2DC] bg-white p-4 shadow-card">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#1B4332] text-white shrink-0">
            <Camera className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-[#1C1917]">AI Product Studio</h2>
              {config && (
                <span className="rounded border border-[#C2DDD0] bg-[#EFF6F2] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#1B4332]">
                  {config.imageModel}
                </span>
              )}
              {config && (
                <span className="rounded border border-[#E5E2DC] bg-[#FAF9F6] px-2 py-0.5 text-[10px] font-medium text-[#57534E]">
                  {config.storage.label}
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#78716C]">
              Reference-conditioned product photography, multi-view consistency, and fidelity review.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Target catalog product"
            value={selectedProductId}
            onChange={(e) => handleProductBindingChange(e.target.value)}
            className="rounded-lg border border-[#D6D3CD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1C1917] focus:border-[#1B4332] focus:outline-none"
          >
            <option value="">Standalone Session (No product linked)</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.generatedTitle.slice(0, 42)}
              </option>
            ))}
          </select>

          {sessions.length > 0 && (
            <select
              aria-label="Studio session history"
              value={activeData?.session.id || ''}
              onChange={(e) => handleSwitchSession(e.target.value)}
              className="rounded-lg border border-[#D6D3CD] bg-[#FAF9F6] px-2.5 py-1.5 font-mono text-[11px] text-[#44403C] focus:border-[#1B4332] focus:outline-none"
            >
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.productInfo?.name ? s.productInfo.name.slice(0, 22) : s.id} ({new Date(s.createdAt).toLocaleDateString()})
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => handleStartNewSession()}
            className="inline-flex items-center gap-1 rounded-lg border border-[#D6D3CD] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F7F6F2]"
          >
            <Plus className="h-3.5 w-3.5 text-[#1B4332]" />
            New Session
          </button>

          {activeData && (
            <button
              type="button"
              disabled={isDeletingSession}
              onClick={handleDeleteCurrentSession}
              title="Delete current studio session and its images"
              className="inline-flex items-center gap-1 rounded-lg border border-[#F3C5C5] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#991B1B] hover:bg-[#FDF2F2] disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Session
            </button>
          )}
        </div>
      </div>

      {/* Configuration Error Notice if GEMINI_API_KEY is missing */}
      {config && !config.configured && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#F3D3A3] bg-[#FEF7EC] p-4 text-xs text-[#92400E]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-bold">Gemini API Key Required on Server</p>
            <p className="mt-0.5">
              Set <code className="font-mono font-semibold">GEMINI_API_KEY</code> (and optionally{' '}
              <code className="font-mono font-semibold">GEMINI_IMAGE_MODEL</code>) in{' '}
              <code className="font-mono">server/.env</code> or Vercel Environment Variables. Image
              generation calls will return a clear configuration error until configured.
            </p>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-xl border border-[#F3C5C5] bg-[#FDF2F2] px-4 py-3 text-xs text-[#991B1B]"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-[11px] font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* LEFT COLUMN: Product Info, Reference Upload & Prompt Controls */}
        <div className="lg:col-span-5 space-y-5">
          {/* A. PRODUCT INFORMATION */}
          <section className="rounded-xl border border-[#E5E2DC] bg-white p-5 shadow-card space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#57534E]">
                  A. Product Information
                </h3>
                <p className="text-[11px] text-[#78716C]">
                  Identity specs passed strictly as reference context.
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingSpecs}
                onClick={handleSaveProductInfo}
                className="inline-flex items-center gap-1 rounded-lg border border-[#D6D3CD] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1C1917] hover:bg-[#F7F6F2]"
              >
                <Save className="h-3 w-3 text-[#1B4332]" />
                {isSavingSpecs ? 'Saving…' : 'Save Specs'}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <label className="text-[11px] font-semibold text-[#44403C]">
                Product Name
                <input
                  type="text"
                  value={productInfo.name}
                  onChange={(e) => setProductInfo((p) => ({ ...p, name: e.target.value }))}
                  placeholder="e.g. Classic Bifold Leather Wallet"
                  className="mt-1 w-full rounded-lg border border-[#D6D3CD] px-2.5 py-1.5 text-xs font-normal text-[#1C1917] focus:border-[#1B4332] focus:outline-none"
                />
              </label>

              <label className="text-[11px] font-semibold text-[#44403C]">
                Brand
                <input
                  type="text"
                  value={productInfo.brand}
                  onChange={(e) => setProductInfo((p) => ({ ...p, brand: e.target.value }))}
                  placeholder="e.g. Atelier Bell"
                  className="mt-1 w-full rounded-lg border border-[#D6D3CD] px-2.5 py-1.5 text-xs font-normal text-[#1C1917] focus:border-[#1B4332] focus:outline-none"
                />
              </label>

              <label className="text-[11px] font-semibold text-[#44403C]">
                Category
                <input
                  type="text"
                  value={productInfo.category}
                  onChange={(e) => setProductInfo((p) => ({ ...p, category: e.target.value }))}
                  placeholder="e.g. Accessories > Wallets"
                  className="mt-1 w-full rounded-lg border border-[#D6D3CD] px-2.5 py-1.5 text-xs font-normal text-[#1C1917] focus:border-[#1B4332] focus:outline-none"
                />
              </label>

              <label className="text-[11px] font-semibold text-[#44403C]">
                Colour
                <input
                  type="text"
                  value={productInfo.colour}
                  onChange={(e) => setProductInfo((p) => ({ ...p, colour: e.target.value }))}
                  placeholder="e.g. Matte Obsidian Black"
                  className="mt-1 w-full rounded-lg border border-[#D6D3CD] px-2.5 py-1.5 text-xs font-normal text-[#1C1917] focus:border-[#1B4332] focus:outline-none"
                />
              </label>

              <label className="text-[11px] font-semibold text-[#44403C]">
                Material
                <input
                  type="text"
                  value={productInfo.material}
                  onChange={(e) => setProductInfo((p) => ({ ...p, material: e.target.value }))}
                  placeholder="e.g. Full-grain pebbled leather"
                  className="mt-1 w-full rounded-lg border border-[#D6D3CD] px-2.5 py-1.5 text-xs font-normal text-[#1C1917] focus:border-[#1B4332] focus:outline-none"
                />
              </label>

              <label className="text-[11px] font-semibold text-[#44403C]">
                Dimensions (Optional)
                <input
                  type="text"
                  value={productInfo.dimensions}
                  onChange={(e) => setProductInfo((p) => ({ ...p, dimensions: e.target.value }))}
                  placeholder="e.g. 11.5 × 9.0 × 1.8 cm"
                  className="mt-1 w-full rounded-lg border border-[#D6D3CD] px-2.5 py-1.5 text-xs font-normal text-[#1C1917] focus:border-[#1B4332] focus:outline-none"
                />
              </label>
            </div>

            <label className="block text-[11px] font-semibold text-[#44403C]">
              Key Specifications (stitching, ports, slots, closures)
              <input
                type="text"
                value={productInfo.specifications}
                onChange={(e) => setProductInfo((p) => ({ ...p, specifications: e.target.value }))}
                placeholder="e.g. 6 card slots, tonal edge stitching, debossed front emblem"
                className="mt-1 w-full rounded-lg border border-[#D6D3CD] px-2.5 py-1.5 text-xs font-normal text-[#1C1917] focus:border-[#1B4332] focus:outline-none"
              />
            </label>

            <label className="block text-[11px] font-semibold text-[#44403C]">
              Product Description
              <textarea
                rows={2}
                value={productInfo.description}
                onChange={(e) => setProductInfo((p) => ({ ...p, description: e.target.value }))}
                placeholder="Describe distinctive visual attributes to keep consistent..."
                className="mt-1 w-full rounded-lg border border-[#D6D3CD] px-2.5 py-1.5 text-xs font-normal text-[#1C1917] focus:border-[#1B4332] focus:outline-none"
              />
            </label>
          </section>

          {/* B. REFERENCE IMAGE UPLOAD */}
          <section className="rounded-xl border border-[#E5E2DC] bg-white p-5 shadow-card space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#57534E]">
                  B. Reference Photographs ({activeData?.references.length || 0}/{maxRefs})
                </h3>
                <p className="text-[11px] text-[#78716C]">
                  JPEG, PNG, or WEBP • Originals preserved untouched.
                </p>
              </div>
              <button
                type="button"
                disabled={isUploadingRef}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-lg border border-[#D6D3CD] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F7F6F2] disabled:opacity-50"
              >
                {isUploadingRef ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1B4332]" />
                ) : (
                  <ImagePlus className="h-3.5 w-3.5 text-[#1B4332]" />
                )}
                Upload Photos
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                multiple
                className="sr-only"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    handleUploadFiles(e.target.files);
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
                if (e.dataTransfer.files?.length) handleUploadFiles(e.dataTransfer.files);
              }}
              className={`rounded-lg border border-dashed p-3 transition ${
                isDragging ? 'border-[#1B4332] bg-[#EFF6F2]' : 'border-[#D6D3CD] bg-[#FAF9F6]'
              }`}
            >
              {!activeData || activeData.references.length === 0 ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex w-full flex-col items-center justify-center py-5 text-center"
                >
                  <UploadCloud className="mb-2 h-6 w-6 text-[#A8A29E]" />
                  <p className="text-xs font-semibold text-[#1C1917]">
                    Drop product photos here (or click to browse)
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#78716C]">
                    Passed directly to Gemini as visual identity inputs
                  </p>
                </button>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  {activeData.references.map((ref) => (
                    <div
                      key={ref.id}
                      className={`overflow-hidden rounded-lg border bg-white ${
                        ref.isPrimary ? 'border-[#1B4332] ring-1 ring-[#1B4332]' : 'border-[#E5E2DC]'
                      }`}
                    >
                      <div className="relative bg-[#FAF9F6]">
                        <img
                          src={ref.publicUrl}
                          alt={ref.originalFilename}
                          className="h-24 w-full object-contain p-1"
                        />
                        {ref.isPrimary && (
                          <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-0.5 rounded bg-[#1B4332] px-1.5 py-0.5 text-[10px] font-bold text-white">
                            <Star className="h-2.5 w-2.5 fill-current" /> Primary
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-1 border-t border-[#F0EDE8] px-2 py-1.5 text-[10px]">
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#1C1917]">{ref.originalFilename}</p>
                          <p className="text-[#78716C]">{formatBytes(ref.byteSize)}</p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {!ref.isPrimary && (
                            <button
                              type="button"
                              onClick={() => handleSetPrimaryRef(ref.id)}
                              className="rounded border border-[#D6D3CD] px-1.5 py-0.5 font-semibold text-[#44403C] hover:border-[#1B4332] hover:text-[#1B4332]"
                            >
                              Primary
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveRef(ref.id)}
                            aria-label={`Remove ${ref.originalFilename}`}
                            className="rounded p-1 text-[#78716C] hover:text-[#991B1B]"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {selectedProductId &&
              (() => {
                const linkedProd = products.find((p) => p.id === selectedProductId);
                if (!linkedProd || linkedProd.images.length === 0) return null;
                return (
                  <div className="pt-1">
                    <p className="mb-1.5 text-[11px] font-medium text-[#78716C]">
                      Or reuse a photo from "{linkedProd.generatedTitle.slice(0, 28)}":
                    </p>
                    <div className="grid grid-cols-4 gap-1.5">
                      {linkedProd.images.map((img) => (
                        <button
                          key={img.id}
                          type="button"
                          disabled={isUploadingRef}
                          onClick={() => handleUseCatalogPhotoAsRef(img)}
                          title={`Use ${img.name} as reference`}
                          className="overflow-hidden rounded border border-[#E5E2DC] bg-[#FAF9F6] hover:border-[#1B4332]"
                        >
                          <img src={img.url} alt={img.name} className="h-12 w-full object-contain" />
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}
          </section>

          {/* C & D. GENERATION INSTRUCTIONS, VIEW OPTIONS & CONTROLS */}
          <section className="rounded-xl border border-[#E5E2DC] bg-white p-5 shadow-card space-y-3.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#57534E]">
              C. Generation Instructions &amp; Views
            </h3>

            <div>
              <span className="mb-1.5 block text-[11px] font-semibold text-[#44403C]">
                Product Views (select 1 or multiple consistent shots)
              </span>
              <div className="flex flex-wrap gap-1.5">
                {VIEW_OPTIONS.map((v) => {
                  const selected = selectedViews.includes(v.id);
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => toggleViewType(v.id)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                        selected
                          ? 'border-[#1B4332] bg-[#1B4332] text-white'
                          : 'border-[#E5E2DC] bg-[#FAF9F6] text-[#57534E] hover:border-[#1B4332]'
                      }`}
                    >
                      {v.shortLabel}
                    </button>
                  );
                })}
              </div>
              {(() => {
                const missingSideOrRear = selectedViews.filter(
                  (v) =>
                    (v === 'side' || v === 'rear') &&
                    !(activeData?.references || []).some((r) =>
                      new RegExp(v, 'i').test(r.originalFilename || '')
                    )
                );
                if (missingSideOrRear.length === 0) return null;
                return (
                  <p className="mt-2 rounded-lg border border-[#F3D3A3] bg-[#FEF7EC] px-2.5 py-1.5 text-[11px] font-medium text-[#92400E]">
                    Warning: {missingSideOrRear.join(' / ')} view has no matching reference photo and will be estimated with unseen areas kept plain.
                  </p>
                );
              })()}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="text-[11px] font-semibold text-[#44403C]">
                Outputs ({outputCount} max {maxOutputs})
                <select
                  value={outputCount}
                  onChange={(e) => setOutputCount(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-[#D6D3CD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1C1917]"
                >
                  {[1, 2, 3, 4].slice(0, maxOutputs).map((n) => (
                    <option key={n} value={n}>
                      {n} image{n > 1 ? 's' : ''}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-[11px] font-semibold text-[#44403C]">
                Aspect Ratio
                <select
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#D6D3CD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1C1917]"
                >
                  {(config?.capabilities.supportedAspectRatios || ['1:1', '3:4', '4:3', '16:9']).map(
                    (ratio) => (
                      <option key={ratio} value={ratio}>
                        {ratio}
                      </option>
                    )
                  )}
                </select>
              </label>
            </div>

            {editTargetImage && (
              <div className="flex items-center justify-between rounded-lg border border-[#C2DDD0] bg-[#EFF6F2] px-3 py-2 text-[11px] text-[#1B4332]">
                <span>
                  Editing generated <strong>{editTargetImage.viewType}</strong> image while
                  preserving original references.
                </span>
                <button
                  type="button"
                  onClick={() => setEditTargetImageId(null)}
                  className="font-semibold underline"
                >
                  Clear target
                </button>
              </div>
            )}

            <label className="block text-[11px] font-semibold text-[#44403C]">
              Generation Prompt
              <textarea
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Generate professional e-commerce product photographs of this black leather men's wallet. Preserve the exact wallet shape, stitching, leather texture, colour, logo and card-slot arrangement. Create a clean white-background packshot and a premium lifestyle photograph."
                className="mt-1 w-full rounded-lg border border-[#D6D3CD] bg-white p-3 text-xs leading-relaxed text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1B4332] focus:outline-none"
              />
            </label>

            <div className="flex flex-wrap gap-1.5">
              {PROMPT_SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setPrompt((prev) => (prev ? `${prev}. ${s}` : s))}
                  className="rounded-lg border border-[#E5E2DC] bg-[#FAF9F6] px-2 py-1 text-[10px] font-medium text-[#57534E] hover:border-[#1B4332] hover:text-[#1B4332] text-left"
                >
                  + {s.slice(0, 48)}…
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isGenerating || !prompt.trim()}
                onClick={() =>
                  runGeneration({
                    instruction: prompt,
                    views: selectedViews,
                    count: outputCount,
                    targetId: editTargetImageId,
                  })
                }
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#1B4332] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#143628] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isGenerating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Wand2 className="h-3.5 w-3.5" />
                )}
                {isGenerating
                  ? 'Generating & Reviewing Fidelity…'
                  : editTargetImageId
                  ? 'Apply Conversational Edit'
                  : 'Generate Studio Images'}
              </button>

              {isGenerating && (
                <button
                  type="button"
                  onClick={handleCancelGeneration}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#F3C5C5] bg-[#FDF2F2] px-3 py-2.5 text-xs font-semibold text-[#991B1B] hover:bg-red-100"
                >
                  <StopCircle className="h-3.5 w-3.5" />
                  Cancel
                </button>
              )}
            </div>

            {selectedProductId &&
              (() => {
                const linkedProd = products.find((p) => p.id === selectedProductId);
                if (!linkedProd || linkedProd.images.length === 0) return null;
                return (
                  <div className="pt-1">
                    <p className="mb-1.5 text-[11px] font-medium text-[#78716C]">
                      Or reuse a photo from "{linkedProd.generatedTitle.slice(0, 28)}":
                    </p>
                    <div className="grid grid-cols-4 gap-1.5">
                      {linkedProd.images.map((img) => (
                        <button
                          key={img.id}
                          type="button"
                          disabled={isUploadingRef}
                          onClick={() => handleUseCatalogPhotoAsRef(img)}
                          title={`Use ${img.name} as reference`}
                          className="overflow-hidden rounded border border-[#E5E2DC] bg-[#FAF9F6] hover:border-[#1B4332]"
                        >
                          <img src={img.url} alt={img.name} className="h-12 w-full object-contain" />
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}
          </section>
        </div>

        {/* RIGHT COLUMN: Comparison, Fidelity Review, Views Strip & Conversational Agent */}
        <div className="lg:col-span-7 space-y-5">
          {/* Side-by-Side Reference vs Generated Comparison */}
          <section className="rounded-xl border border-[#E5E2DC] bg-white p-5 shadow-card space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Columns2 className="h-4 w-4 text-[#1B4332]" />
                <h3 className="text-sm font-bold text-[#1C1917]">
                  Side-by-Side Reference Comparison &amp; Review
                </h3>
              </div>
              {selectedImage && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                    selectedImage.approvalStatus === 'approved'
                      ? 'bg-[#EFF6F2] text-[#1B4332] border border-[#C2DDD0]'
                      : selectedImage.approvalStatus === 'rejected'
                      ? 'bg-[#FDF2F2] text-[#991B1B] border border-[#F3C5C5]'
                      : 'bg-[#FEF7EC] text-[#92400E] border border-[#F3D3A3]'
                  }`}
                >
                  {selectedImage.approvalStatus}
                </span>
              )}
            </div>

            {!selectedImage ? (
              <div className="rounded-xl border border-dashed border-[#D6D3CD] bg-[#FAF9F6] py-14 text-center text-xs text-[#78716C]">
                Upload reference photos (optional) and click <strong>Generate Studio Images</strong>{' '}
                to inspect generated views side-by-side with Gemini fidelity review scores.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {/* Original Reference Pane */}
                  <div className="overflow-hidden rounded-lg border border-[#E5E2DC] bg-[#FAF9F6]">
                    <div className="border-b border-[#E5E2DC] bg-white px-3 py-1.5 text-[11px] font-bold text-[#57534E]">
                      Original Primary Reference
                    </div>
                    {primaryReference ? (
                      <img
                        src={primaryReference.publicUrl}
                        alt={primaryReference.originalFilename}
                        className="h-64 w-full object-contain p-2 bg-white"
                      />
                    ) : (
                      <div className="flex h-64 items-center justify-center p-4 text-center text-xs text-[#78716C]">
                        Text-to-image mode (no reference uploaded)
                      </div>
                    )}
                  </div>

                  {/* Generated Output Pane */}
                  <div className="overflow-hidden rounded-lg border border-[#E5E2DC] bg-[#FAF9F6]">
                    <div className="flex items-center justify-between border-b border-[#E5E2DC] bg-white px-3 py-1.5 text-[11px]">
                      <span className="font-bold text-[#1C1917] capitalize">
                        {selectedImage.viewType} View
                      </span>
                      <span className="font-mono text-[10px] text-[#78716C]">
                        {selectedImage.modelUsed}
                      </span>
                    </div>
                    <img
                      src={selectedImage.publicUrl}
                      alt={`Generated ${selectedImage.viewType}`}
                      className="h-64 w-full object-contain p-2 bg-white"
                    />
                  </div>
                </div>

                {/* Action Bar */}
                <div className="flex flex-wrap items-center gap-2 border-t border-[#F0EDE8] pt-3">
                  <button
                    type="button"
                    onClick={() => handleApprovalChange(selectedImage.id, 'approved')}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                      selectedImage.approvalStatus === 'approved'
                        ? 'border-[#1B4332] bg-[#1B4332] text-white'
                        : 'border-[#D6D3CD] bg-white text-[#1C1917] hover:bg-[#EFF6F2]'
                    }`}
                  >
                    <Check className="h-3.5 w-3.5" />
                    Approve
                  </button>

                  <button
                    type="button"
                    onClick={() => handleApprovalChange(selectedImage.id, 'rejected')}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                      selectedImage.approvalStatus === 'rejected'
                        ? 'border-[#991B1B] bg-[#991B1B] text-white'
                        : 'border-[#D6D3CD] bg-white text-[#991B1B] hover:bg-[#FDF2F2]'
                    }`}
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Reject
                  </button>

                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={() =>
                      runGeneration({
                        instruction: selectedImage.prompt,
                        views: [selectedImage.viewType as StudioViewType],
                        count: 1,
                        targetId: null,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-[#D6D3CD] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F7F6F2] disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Regenerate
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setEditTargetImageId(selectedImage.id);
                      onToast('Selected image for conversational editing.');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#D6D3CD] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F7F6F2]"
                  >
                    <Wand2 className="h-3.5 w-3.5 text-[#1B4332]" />
                    Edit Image
                  </button>

                  <button
                    type="button"
                    disabled={
                      selectedImage.approvalStatus === 'rejected' ||
                      isSavingGalleryId === selectedImage.id
                    }
                    onClick={() => handleSaveToProductGallery(selectedImage)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#1B4332] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#143628] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {selectedImage.savedToProduct ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Saved to Gallery
                      </>
                    ) : (
                      <>
                        <Plus className="h-3.5 w-3.5" />
                        Save to Product Gallery
                      </>
                    )}
                  </button>

                  {onCreateProductWithImage && selectedImage.approvalStatus !== 'rejected' && (
                    <button
                      type="button"
                      onClick={() =>
                        onCreateProductWithImage(selectedImage.prompt, {
                          id: `studio-gallery-${selectedImage.id}`,
                          name: `${selectedImage.viewType}-${selectedImage.id}.png`,
                          url: selectedImage.publicUrl,
                          angleLabel: selectedImage.viewType,
                          isPrimary: true,
                          originType: 'ai-generated',
                          originConfidence: selectedImage.modelUsed,
                          originReason:
                            selectedImage.fidelityReview?.explanation ||
                            'Generated in AI Product Studio.',
                          disclosure: {
                            disclosureStatus: 'AI_GENERATED',
                            customerLabel: 'AI-generated image',
                            evidenceBasis: 'Internal generation record',
                            hasGenerationRecord: true,
                            provenanceVerified: false,
                            detectorPerformed: false,
                            determinationSummary:
                              'This image was generated using Catalog Genius AI Product Studio. The original generation record is available.',
                            limitation:
                              'This disclosure identifies how the image was created. It does not guarantee that the image perfectly represents the physical product.',
                            assignedAt: selectedImage.createdAt,
                            reviewStatus: 'auto_assigned',
                          },
                        })
                      }
                      className="rounded-lg border border-[#D6D3CD] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F7F6F2]"
                    >
                      New Product Draft
                    </button>
                  )}

                  <a
                    href={selectedImage.publicUrl}
                    download={`studio-${selectedImage.viewType}-${selectedImage.id}.png`}
                    className="ml-auto inline-flex items-center gap-1 rounded-lg border border-[#D6D3CD] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#57534E] hover:bg-[#F7F6F2]"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </a>

                  <button
                    type="button"
                    disabled={isDeletingImageId === selectedImage.id}
                    onClick={() => handleDeleteGeneratedImage(selectedImage)}
                    aria-label="Delete generated image"
                    className="inline-flex items-center gap-1 rounded-lg border border-[#F3C5C5] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#991B1B] hover:bg-[#FDF2F2] disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                </div>

                {/* Fidelity Review Panel */}
                <div className="rounded-xl border border-[#E5E2DC] bg-[#FAF9F6] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {selectedImage.fidelityReview?.requiresManualReview ? (
                        <ShieldAlert className="h-4 w-4 text-[#B45309]" />
                      ) : (
                        <ShieldCheck className="h-4 w-4 text-[#1B4332]" />
                      )}
                      <div>
                        <h4 className="text-xs font-bold text-[#1C1917]">
                          Product-Fidelity Review (Model Indicator)
                        </h4>
                        <p className="text-[10px] text-[#78716C]">
                          Model-generated comparison signal — not an objective measurement; inspect visually before publishing.
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {selectedImage.fidelityReview &&
                        !selectedImage.fidelityReview.explanation.startsWith(
                          'Automated fidelity comparison could not complete'
                        ) &&
                        !selectedImage.fidelityReview.detectedDifferences.some((d) =>
                          d.startsWith('Automated fidelity comparison failed:')
                        ) &&
                        (selectedImage.fidelityReview.detectedDifferences.length > 0 ||
                          Math.min(
                            selectedImage.fidelityReview.shapeConsistency,
                            selectedImage.fidelityReview.colorConsistency,
                            selectedImage.fidelityReview.brandingConsistency,
                            selectedImage.fidelityReview.textConsistency,
                            selectedImage.fidelityReview.materialConsistency
                          ) < 85) && (
                          <button
                            type="button"
                            disabled={isGenerating}
                            onClick={() => {
                              const diffs = selectedImage.fidelityReview?.detectedDifferences || [];
                              const fixPrompt =
                                diffs.length > 0
                                  ? `Correct only these visual differences against the original reference photos while keeping everything else unchanged: ${diffs.join('; ')}`
                                  : 'Improve fidelity to match the original reference product shape, colour, branding, text, and material while keeping everything else unchanged.';
                              runGeneration({
                                instruction: fixPrompt,
                                views: [selectedImage.viewType as StudioViewType],
                                count: 1,
                                targetId: selectedImage.id,
                              });
                            }}
                            className="rounded border border-[#1B4332] bg-[#1B4332] px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
                          >
                            Fix Differences
                          </button>
                        )}
                      {activeData && activeData.references.length > 0 && (
                        <button
                          type="button"
                          disabled={isReviewingId === selectedImage.id}
                          onClick={() => handleRerunFidelity(selectedImage.id)}
                          className="rounded border border-[#D6D3CD] bg-white px-2 py-1 text-[11px] font-semibold text-[#44403C] hover:border-[#1B4332]"
                        >
                          {isReviewingId === selectedImage.id ? 'Checking…' : 'Re-check Fidelity'}
                        </button>
                      )}
                    </div>
                  </div>

                  {!selectedImage.fidelityReview ? (
                    <p className="text-xs text-[#78716C]">
                      Upload at least one reference photograph to compare generated fidelity against the real product.
                    </p>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                        {[
                          { label: 'Shape', val: selectedImage.fidelityReview.shapeConsistency },
                          { label: 'Color', val: selectedImage.fidelityReview.colorConsistency },
                          { label: 'Branding', val: selectedImage.fidelityReview.brandingConsistency },
                          { label: 'Text', val: selectedImage.fidelityReview.textConsistency },
                          { label: 'Material', val: selectedImage.fidelityReview.materialConsistency },
                        ].map((metric) => (
                          <div
                            key={metric.label}
                            className="rounded-lg border border-[#E5E2DC] bg-white p-2 text-center"
                          >
                            <div className="text-[10px] font-medium text-[#78716C]">{metric.label}</div>
                            <div className="mt-0.5 font-mono text-sm font-bold text-[#1C1917]">
                              {metric.val}
                            </div>
                          </div>
                        ))}
                      </div>

                      {selectedImage.fidelityReview.requiresManualReview && (
                        <div className="rounded-lg border border-[#F3D3A3] bg-[#FEF7EC] px-3 py-2 text-[11px] font-semibold text-[#92400E]">
                          Flagged for manual admin review — inspect shape, logo, stitching, and printed details carefully.
                        </div>
                      )}

                      <p className="text-xs leading-relaxed text-[#44403C]">
                        {selectedImage.fidelityReview.explanation}
                      </p>

                      {selectedImage.fidelityReview.detectedDifferences.length > 0 && (
                        <ul className="list-disc pl-4 text-[11px] text-[#78716C] space-y-0.5">
                          {selectedImage.fidelityReview.detectedDifferences.map((diff, idx) => (
                            <li key={idx}>{diff}</li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                </div>
              </>
            )}

            {/* Multi-view Gallery Strip */}
            {activeData && activeData.images.length > 0 && (
              <div>
                <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#57534E]">
                  Session Views ({activeData.images.length})
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {activeData.images.map((img) => {
                    const active = img.id === selectedImage?.id;
                    return (
                      <button
                        key={img.id}
                        type="button"
                        onClick={() => setSelectedImageId(img.id)}
                        className={`overflow-hidden rounded-lg border text-left transition ${
                          active
                            ? 'border-[#1B4332] ring-2 ring-[#1B4332]/25'
                            : 'border-[#E5E2DC] hover:border-[#1B4332]'
                        }`}
                      >
                        <img
                          src={img.publicUrl}
                          alt={img.viewType}
                          className="h-20 w-full object-contain bg-white p-1"
                        />
                        <div className="flex items-center justify-between border-t border-[#F0EDE8] bg-[#FAF9F6] px-2 py-1 text-[10px]">
                          <span className="truncate font-semibold capitalize text-[#1C1917]">
                            {img.viewType}
                          </span>
                          <span className="font-mono text-[#78716C]">{img.approvalStatus}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* CONVERSATIONAL IMAGE AGENT */}
          <section className="overflow-hidden rounded-xl border border-[#E5E2DC] bg-white shadow-card">
            <div className="flex items-center justify-between border-b border-[#E5E2DC] bg-[#FAF9F6] px-5 py-3">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-[#1B4332]" />
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#1C1917]">
                    Conversational Editing History
                  </h3>
                  <p className="text-[11px] text-[#78716C]">
                    Follow-up edits stay scoped strictly to this product session and preserve original references.
                  </p>
                </div>
              </div>
            </div>

            <div className="max-h-64 space-y-3 overflow-y-auto bg-[#FAF9F6]/50 p-4">
              {!activeData || activeData.messages.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#78716C]">
                  No conversational turns yet. Generate an initial shot or send a quick follow-up below.
                </p>
              ) : (
                activeData.messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-lg rounded-xl border px-3.5 py-2.5 text-xs ${
                        msg.role === 'user'
                          ? 'border-[#C2DDD0] bg-[#EFF6F2] text-[#1C1917]'
                          : 'border-[#E5E2DC] bg-white text-[#44403C]'
                      }`}
                    >
                      <p>{msg.text}</p>
                      {msg.viewType && (
                        <p className="mt-1 font-mono text-[10px] text-[#78716C]">
                          Views: {msg.viewType}
                        </p>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="border-t border-[#E5E2DC] bg-white p-4 space-y-2.5">
              <div className="flex flex-wrap gap-1.5">
                {QUICK_FOLLOWUP_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={isGenerating}
                    onClick={() => setFollowUpText(chip)}
                    className="rounded-lg border border-[#E5E2DC] bg-[#FAF9F6] px-2.5 py-1 text-[11px] font-medium text-[#44403C] hover:border-[#1B4332] hover:text-[#1B4332]"
                  >
                    {chip}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const nextText = followUpText.trim();
                  if (!nextText) return;
                  setFollowUpText('');
                  runGeneration({
                    instruction: nextText,
                    views: selectedViews,
                    count: 1,
                    targetId: editTargetImageId || selectedImage?.id || null,
                  });
                }}
                className="flex flex-col gap-2 sm:flex-row"
              >
                <input
                  type="text"
                  value={followUpText}
                  onChange={(e) => setFollowUpText(e.target.value)}
                  placeholder="Follow-up instruction (e.g. Make the background light grey while keeping the wallet unchanged)..."
                  className="flex-1 rounded-lg border border-[#D6D3CD] px-3 py-2 text-xs text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1B4332] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isGenerating || !followUpText.trim()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-semibold text-white hover:bg-[#143628] disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  Send Edit
                </button>
              </form>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
