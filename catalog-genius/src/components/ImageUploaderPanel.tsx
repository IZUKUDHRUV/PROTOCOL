import React, { useRef, useState } from 'react';
import { Camera, ImagePlus, Star, Trash2, UploadCloud } from 'lucide-react';
import { ProductImage } from '../types/catalog';

interface ImageUploaderPanelProps {
  images: ProductImage[];
  activeImageIndex: number;
  onSelectImage: (index: number) => void;
  onAddImages: (files: FileList) => void;
  onRemoveImage: (id: string) => void;
  onSetPrimary: (id: string) => void;
}

export const ImageUploaderPanel: React.FC<ImageUploaderPanelProps> = ({
  images,
  activeImageIndex,
  onSelectImage,
  onAddImages,
  onRemoveImage,
  onSetPrimary,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const activeImage = images[activeImageIndex] || images[0];

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onAddImages(e.dataTransfer.files);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Product Photos</h3>
          <p className="text-xs text-slate-500">
            Include front view plus close-ups of labels, tags, or serial codes.
          </p>
        </div>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          <ImagePlus className="w-3.5 h-3.5 text-indigo-600" aria-hidden="true" />
          Upload
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          aria-label="Upload product photos"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onAddImages(e.target.files);
              e.target.value = '';
            }
          }}
        />
      </div>

      {/* Main Active Image Stage */}
      {activeImage ? (
        <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
          <img
            src={activeImage.url}
            alt={`${activeImage.angleLabel} — ${activeImage.name}`}
            className="h-56 w-full object-contain bg-slate-50"
          />
          <div className="flex items-center justify-between border-t border-slate-200 bg-white/95 px-3 py-2 text-xs">
            <div className="min-w-0">
              <p className="truncate font-semibold text-slate-800">{activeImage.angleLabel}</p>
              <p className="truncate text-[11px] text-slate-500">
                {activeImage.name}
                {activeImage.dimensions ? ` • ${activeImage.dimensions}` : ''}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {!activeImage.isPrimary ? (
                <button
                  type="button"
                  onClick={() => onSetPrimary(activeImage.id)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                  title="Set as primary cover photo"
                >
                  <Star className="w-3 h-3 text-amber-500" aria-hidden="true" />
                  Make Cover
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 border border-indigo-200">
                  <Star className="w-3 h-3 fill-indigo-600 text-indigo-600" aria-hidden="true" />
                  Cover
                </span>
              )}
              <button
                type="button"
                onClick={() => onRemoveImage(activeImage.id)}
                className="inline-flex items-center rounded-md border border-slate-200 bg-white p-1 text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                aria-label={`Remove ${activeImage.name}`}
                title="Remove photo"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
          }}
          className={`flex h-48 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition ${
            isDragging
              ? 'border-indigo-500 bg-indigo-50/70'
              : 'border-slate-300 bg-slate-50/70 hover:border-indigo-400 hover:bg-indigo-50/30'
          }`}
        >
          <Camera className="mb-2 h-8 w-8 text-slate-400" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-800">Drop product photos here</p>
          <p className="mt-1 text-xs text-slate-500">PNG, JPG, or WEBP up to 10 MB</p>
        </div>
      )}

      {/* Thumbnail Strip + Compact Dropzone */}
      <div className="grid grid-cols-4 gap-2">
        {images.map((img, idx) => {
          const isSelected = idx === activeImageIndex;
          return (
            <button
              key={img.id}
              type="button"
              onClick={() => onSelectImage(idx)}
              className={`group relative overflow-hidden rounded-lg border text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                isSelected
                  ? 'border-indigo-600 ring-2 ring-indigo-600/20'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
              aria-label={`View photo ${idx + 1}: ${img.angleLabel}`}
            >
              <img src={img.url} alt="" className="h-14 w-full object-cover bg-slate-50" />
              {img.isPrimary && (
                <span className="absolute left-1 top-1 rounded bg-slate-900/75 px-1 py-0.5 text-[9px] font-semibold text-white">
                  Cover
                </span>
              )}
            </button>
          );
        })}

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
          }}
          className={`flex h-14 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed text-[11px] font-medium transition ${
            isDragging
              ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
              : 'border-slate-300 bg-white text-slate-600 hover:border-indigo-400 hover:text-indigo-700'
          }`}
          title="Add more product photos"
        >
          <UploadCloud className="h-4 w-4 mb-0.5" aria-hidden="true" />
          <span>Add</span>
        </div>
      </div>
    </div>
  );
};
