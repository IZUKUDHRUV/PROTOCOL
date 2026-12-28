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
      <div className="relative w-full overflow-hidden border border-[#262626] bg-[#0A0A0A] aspect-[4/3] select-none">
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
          className="absolute top-0 bottom-0 w-0.5 bg-white shadow"
          style={{ left: `${position}%` }}
        />
        <span className="absolute top-2 left-2 bg-black/80 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white">
          {beforeLabel}
        </span>
        <span className="absolute top-2 right-2 bg-black/80 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white">
          {afterLabel}
        </span>
      </div>
      <div className="flex items-center gap-3 text-[11px] text-[#8E8E93]">
        <span>{beforeLabel}</span>
        <input
          type="range"
          min={0}
          max={100}
          value={position}
          onChange={(e) => setPosition(Number(e.target.value))}
          aria-label="Before and after image comparison slider"
          className="flex-1 accent-white"
        />
        <span>{afterLabel}</span>
      </div>
    </div>
  );
};
