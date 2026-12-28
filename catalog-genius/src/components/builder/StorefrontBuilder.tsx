import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api/client';
import { Order, ProductListing } from '../../types/catalog';
import {
  BuilderToPreview,
  DEFAULT_STOREFRONT_DESIGN,
  normalizeStorefrontDesign,
  PreviewToBuilder,
  StorefrontDesign,
  StorefrontPreviewState,
  StorefrontSection,
} from '../storefront/storefrontDesign';
import { BrowserFrame } from './BrowserFrame';
import { BuilderToolbar, PreviewViewport } from './BuilderToolbar';
import { DesignSidebar } from './DesignSidebar';
import { InspectorSidebar } from './InspectorSidebar';

const DRAFT_KEY = 'cg_storefront_design_draft';

function readDraft(): StorefrontDesign | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    return raw ? normalizeStorefrontDesign(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function writeDraft(design: StorefrontDesign | null) {
  try {
    if (design) localStorage.setItem(DRAFT_KEY, JSON.stringify(design));
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    // Without storage the draft lasts until the builder closes.
  }
}

const sameLook = (a: StorefrontDesign, b: StorefrontDesign) =>
  JSON.stringify({ ...normalizeStorefrontDesign(a), publishedAt: null }) ===
  JSON.stringify({ ...normalizeStorefrontDesign(b), publishedAt: null });

interface StorefrontBuilderProps {
  products: ProductListing[];
  onOrderPlaced: (order: Order) => void;
  onEditProduct: (product: ProductListing) => void;
  onOpenLedgerAdmin: () => void;
  onToast: (message: string) => void;
}

export const StorefrontBuilder: React.FC<StorefrontBuilderProps> = ({
  products,
  onOrderPlaced,
  onEditProduct,
  onOpenLedgerAdmin,
  onToast,
}) => {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [published, setPublished] = useState<StorefrontDesign>(DEFAULT_STOREFRONT_DESIGN);
  const [draft, setDraft] = useState<StorefrontDesign | null>(readDraft);
  const [viewport, setViewport] = useState<PreviewViewport>('desktop');
  const [section, setSection] = useState<StorefrontSection>('hero');
  const [preview, setPreview] = useState<StorefrontPreviewState>({ page: 'home', productId: null });
  const [publishing, setPublishing] = useState(false);

  const design = draft || published;
  const dirty = draft !== null && !sameLook(draft, published);

  useEffect(() => {
    api
      .getStorefrontDesign()
      .then(setPublished)
      .catch((err) => onToast(err instanceof Error ? err.message : 'Could not load the published design.'));
  }, [onToast]);

  const send = useCallback((message: BuilderToPreview) => {
    iframeRef.current?.contentWindow?.postMessage(message, window.location.origin);
  }, []);

  useEffect(() => {
    send({ type: 'cg-storefront-design', design });
  }, [design, send]);

  useEffect(() => {
    const onMessage = (event: MessageEvent<PreviewToBuilder>) => {
      if (event.origin !== window.location.origin || event.source !== iframeRef.current?.contentWindow) return;
      const message = event.data;
      if (message?.type === 'cg-preview-ready') {
        send({ type: 'cg-storefront-design', design });
      } else if (message?.type === 'cg-preview-state') {
        const { page } = message.state;
        setPreview(message.state);
        setSection((current) => {
          if (page === 'product' || page === 'ledger') return page;
          return current === 'product' || current === 'ledger' ? 'hero' : current;
        });
      } else if (message?.type === 'cg-preview-order') {
        onOrderPlaced(message.order);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [design, onOrderPlaced, send]);

  const changeDesign = (patch: Partial<StorefrontDesign>) => {
    const next = { ...design, ...patch };
    setDraft(next);
    writeDraft(next);
  };

  const discard = () => {
    setDraft(null);
    writeDraft(null);
  };

  const publish = async () => {
    setPublishing(true);
    try {
      setPublished(await api.publishStorefrontDesign(design));
      discard();
      onToast('Storefront published. Shoppers see this design now.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not publish the storefront.');
    } finally {
      setPublishing(false);
    }
  };

  const share = async () => {
    const url = `${window.location.origin}/`;
    try {
      await navigator.clipboard.writeText(url);
      onToast('Storefront link copied.');
    } catch {
      onToast(`Storefront link: ${url}`);
    }
  };

  const product = products.find((p) => p.id === preview.productId) || null;
  const storeLabel = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of products) {
      const top = p.isPublished && p.generatedCategory.split('>')[0]?.trim();
      if (top) counts.set(top, (counts.get(top) || 0) + 1);
    }
    const [top] = [...counts].sort((a, b) => b[1] - a[1])[0] || [];
    return top ? `${top} Hub` : 'No published products';
  }, [products]);

  return (
    <div className="flex flex-col overflow-visible rounded-xl border border-line bg-surface xl:h-[calc(100dvh-104px)] xl:min-h-[620px]">
      <div className="rounded-t-xl [&>div]:rounded-t-xl">
        <BuilderToolbar
          storeLabel={storeLabel}
          viewport={viewport}
          onViewportChange={setViewport}
          design={design}
          onDesignChange={changeDesign}
          onDiscard={discard}
          onShare={() => void share()}
          onPublish={() => void publish()}
          dirty={dirty}
          publishing={publishing}
        />
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden rounded-b-xl md:grid-cols-2 xl:grid-cols-[260px_minmax(0,1fr)_260px]">
        <div className="order-2 min-h-0 border-t border-line md:border-r xl:order-1 xl:border-r-0 xl:border-t-0 xl:[&>aside]:h-full">
          <DesignSidebar
            design={design}
            onChange={changeDesign}
            activeSection={section}
            onSelectSection={(next) => {
              setSection(next);
              send({ type: 'cg-storefront-focus', section: next });
            }}
          />
        </div>
        <div className="order-1 min-h-0 min-w-0 md:col-span-2 xl:order-2 xl:col-span-1 xl:[&>div]:h-full">
          <BrowserFrame viewport={viewport} iframeRef={iframeRef} />
        </div>
        <div className="order-3 min-h-0 border-t border-line xl:border-t-0 xl:[&>aside]:h-full">
          <InspectorSidebar
            section={section}
            design={design}
            onChange={changeDesign}
            product={product}
            onEditProduct={onEditProduct}
            onOpenLedgerAdmin={onOpenLedgerAdmin}
          />
        </div>
      </div>
    </div>
  );
};
