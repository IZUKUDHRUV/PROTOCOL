import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, Monitor, RotateCcw, Smartphone, Tablet } from 'lucide-react';
import { DEFAULT_STOREFRONT_DESIGN, StorefrontDesign, STOREFRONT_PREVIEW_PATH } from '../storefront/storefrontDesign';
import { PillButton, SegmentedControl } from '../ui/editorial';

export type PreviewViewport = 'desktop' | 'tablet' | 'mobile';

interface BuilderToolbarProps {
  storeLabel: string;
  viewport: PreviewViewport;
  onViewportChange: (viewport: PreviewViewport) => void;
  design: StorefrontDesign;
  onDesignChange: (patch: Partial<StorefrontDesign>) => void;
  onDiscard: () => void;
  onShare: () => void;
  onPublish: () => void;
  dirty: boolean;
  publishing: boolean;
}

export const BuilderToolbar: React.FC<BuilderToolbarProps> = ({
  storeLabel,
  viewport,
  onViewportChange,
  design,
  onDesignChange,
  onDiscard,
  onShare,
  onPublish,
  dirty,
  publishing,
}) => {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!settingsOpen) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !settingsRef.current?.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [settingsOpen]);

  return (
    <div className="flex min-h-[56px] flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line bg-surface px-4 py-2 xl:h-14 xl:flex-nowrap xl:py-0">
      <div className="flex min-w-0 basis-full items-center gap-4 xl:flex-1 xl:basis-0">
        <h2 className="whitespace-nowrap text-lg font-medium">AI Storefront Builder</h2>
        <span className="hidden min-w-0 items-center gap-1.5 text-xs text-muted sm:flex">
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${dirty ? 'bg-gold' : 'bg-success'}`}
            aria-hidden="true"
          />
          <span className="truncate">
            Live Preview: {storeLabel}
            {dirty && ' (unpublished changes)'}
          </span>
        </span>
      </div>

      <SegmentedControl<PreviewViewport>
        label="Preview size"
        value={viewport}
        onChange={onViewportChange}
        options={[
          { value: 'desktop', label: 'Desktop', icon: <Monitor className="h-3.5 w-3.5" aria-hidden="true" /> },
          { value: 'tablet', label: 'Tablet', icon: <Tablet className="h-3.5 w-3.5" aria-hidden="true" /> },
          { value: 'mobile', label: 'Mobile', icon: <Smartphone className="h-3.5 w-3.5" aria-hidden="true" /> },
        ]}
      />

      <div className="flex flex-1 flex-wrap items-center justify-end gap-2 xl:flex-nowrap">
        <div ref={settingsRef} className="relative">
          <PillButton aria-expanded={settingsOpen} onClick={() => setSettingsOpen((open) => !open)}>
            Preview Settings
          </PillButton>
          {settingsOpen && (
            <div className="absolute left-0 top-full z-40 mt-2 w-72 space-y-4 rounded-xl border border-line bg-surface p-4 shadow-lift sm:left-auto sm:right-0">
              <label className="block space-y-1.5">
                <span className="text-xs text-muted">Store name</span>
                <input
                  type="text"
                  maxLength={40}
                  value={design.wordmark}
                  onChange={(e) => onDesignChange({ wordmark: e.target.value })}
                  className="w-full rounded-lg border border-line px-3 py-2 text-[13px] hover:border-line-strong"
                />
              </label>
              <div className="space-y-1 border-t border-line pt-3 text-[13px]">
                <a
                  href={STOREFRONT_PREVIEW_PATH}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-sandstone"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                  Open published storefront
                </a>
                <button
                  type="button"
                  disabled={!dirty}
                  onClick={onDiscard}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-sandstone disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                  Discard unpublished changes
                </button>
                <button
                  type="button"
                  onClick={() => onDesignChange(DEFAULT_STOREFRONT_DESIGN)}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-sandstone"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                  Restore theme defaults
                </button>
              </div>
            </div>
          )}
        </div>
        <PillButton onClick={onShare}>Share Link</PillButton>
        <PillButton variant="primary" onClick={onPublish} disabled={publishing}>
          {publishing ? 'Publishing…' : 'Publish Storefront →'}
        </PillButton>
      </div>
    </div>
  );
};
