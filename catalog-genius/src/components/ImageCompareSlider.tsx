import React, { useState } from 'react';

interface ImageCompareSliderProps {
  beforeUrl: string;
  afterUrl: string;
  beforeLabel?: string;
  afterLabel?: string;
}

export const ImageCompareSlider: React.FC<ImageCompareSliderProps> = ({
  beforeUrl,
  afterUrl,
  beforeLabel = 'Original Reference',
  afterLabel = 'AI Generated',
}) => {
  const [position, setPosition] = useState(50);

  return (
    <div className="space-y-2">
      <div className="rounded-xl relative w-full overflow-hidden border border-line bg-canvas aspect-[4/3] select-none">
        <img
          src={afterUrl}
          alt={afterLabel}
          className="absolute inset-0 h-full w-full object-contain"
        />
        <div
          className="absolute inset-0 overflow-hidden"
          style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
        >
          <img
            src={beforeUrl}
            alt={beforeLabel}
            className="h-full w-full object-contain"
          />
        </div>
        <div
          className="absolute top-0 bottom-0 w-0.5 bg-surface shadow-soft"
          style={{ left: `${position}%` }}
        />
        <span className="absolute top-2 left-2 rounded-full border border-line bg-surface px-2.5 py-0.5 text-[11px] font-medium text-espresso">
          {beforeLabel}
        </span>
        <span className="absolute top-2 right-2 rounded-full border border-line bg-surface px-2.5 py-0.5 text-[11px] font-medium text-espresso">
          {afterLabel}
        </span>
      </div>
      <div className="flex items-center gap-3 text-[11px] text-muted">
        <span>{beforeLabel}</span>
        <input
          type="range"
          min={0}
          max={100}
          value={position}
          onChange={(e) => setPosition(Number(e.target.value))}
          aria-label="Before and after image comparison slider"
          className="flex-1 accent-espresso"
        />
        <span>{afterLabel}</span>
      </div>
    </div>
  );
};
