import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client';
import { Order } from '../../types/catalog';
import {
  BuilderToPreview,
  DEFAULT_STOREFRONT_DESIGN,
  normalizeStorefrontDesign,
  PreviewToBuilder,
  StorefrontDesign,
  StorefrontPreviewState,
  StorefrontSection,
} from './storefrontDesign';

/** /?preview=storefront shows the storefront to an admin. */
export const isStorefrontPreview =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('preview') === 'storefront';

const inBuilder = isStorefrontPreview && window.parent !== window;

function report(message: PreviewToBuilder) {
  if (inBuilder) window.parent.postMessage(message, window.location.origin);
}

/** The published design, or the builder's live draft when the page runs inside the builder. */
export function useStorefrontDesignSource(enabled: boolean) {
  const [design, setDesign] = useState<StorefrontDesign>(DEFAULT_STOREFRONT_DESIGN);
  const [focus, setFocus] = useState<{ section: StorefrontSection } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    if (!inBuilder) {
      // The storefront still works in the default design when this fails.
      api.getStorefrontDesign().then(setDesign).catch(() => {});
      return;
    }
    const onMessage = (event: MessageEvent<BuilderToPreview>) => {
      if (event.origin !== window.location.origin || event.source !== window.parent) return;
      if (event.data?.type === 'cg-storefront-design') setDesign(normalizeStorefrontDesign(event.data.design));
      if (event.data?.type === 'cg-storefront-focus') setFocus({ section: event.data.section });
    };
    window.addEventListener('message', onMessage);
    report({ type: 'cg-preview-ready' });
    return () => window.removeEventListener('message', onMessage);
  }, [enabled]);

  const onPreviewState = useCallback(
    (state: StorefrontPreviewState) => report({ type: 'cg-preview-state', state }),
    []
  );
  const reportOrder = useCallback((order: Order) => report({ type: 'cg-preview-order', order }), []);

  return { design, focus, onPreviewState, reportOrder };
}
