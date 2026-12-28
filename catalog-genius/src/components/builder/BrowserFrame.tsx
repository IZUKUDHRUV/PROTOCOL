import React, { useLayoutEffect, useRef, useState } from 'react';
import { STOREFRONT_PREVIEW_PATH } from '../storefront/storefrontDesign';
import type { PreviewViewport } from './BuilderToolbar';

const VIEWPORT_WIDTH: Record<PreviewViewport, number> = { desktop: 1280, tablet: 820, mobile: 390 };
const BAR_HEIGHT = 32;

interface BrowserFrameProps {
  viewport: PreviewViewport;
  iframeRef: React.RefObject<HTMLIFrameElement>;
}

/** The storefront in its own frame at a real device width, scaled down to fit the canvas. */
export const BrowserFrame: React.FC<BrowserFrameProps> = ({ viewport, iframeRef }) => {
  const canvasRef = useRef<HTMLDivElement>(null);
  const [canvas, setCanvas] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      setCanvas({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const deviceWidth = VIEWPORT_WIDTH[viewport];
  const scale = canvas.width > 0 ? Math.min(1, canvas.width / deviceWidth) : 1;
  const bodyHeight = Math.max(0, canvas.height - BAR_HEIGHT - 2);

  return (
    <div className="h-[70dvh] min-w-0 bg-canvas p-4 sm:p-6 xl:h-auto xl:min-h-0">
      <div ref={canvasRef} className="flex h-full w-full justify-center">
        <div
          className="overflow-hidden rounded-xl border border-line bg-surface shadow-lift transition-[width] duration-300"
          style={{ width: Math.floor(deviceWidth * scale), height: canvas.height || undefined }}
        >
          <div className="flex items-center gap-1.5 border-b border-line px-3.5" style={{ height: BAR_HEIGHT }}>
            {[0, 1, 2].map((dot) => (
              <span key={dot} className="h-2 w-2 rounded-full bg-line" aria-hidden="true" />
            ))}
          </div>
          <iframe
            ref={iframeRef}
            src={STOREFRONT_PREVIEW_PATH}
            title="Storefront preview"
            className="origin-top-left border-0"
            style={{ width: deviceWidth, height: bodyHeight / scale, transform: `scale(${scale})` }}
          />
        </div>
      </div>
    </div>
  );
};
