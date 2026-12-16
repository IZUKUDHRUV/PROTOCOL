import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Info,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { ProductImage, PublicImageDisclosure } from '../types/catalog';
import { ImageDisclosureBadge, resolveDisclosureStatus } from './ImageDisclosureBadge';

interface ImageDisclosureModalProps {
  isOpen: boolean;
  onClose: () => void;
  productId: string;
  productTitle: string;
  image: ProductImage | null;
}

function buildFallbackDisclosure(
  productId: string,
  image: ProductImage | null
): PublicImageDisclosure {
  if (image?.disclosure) {
    return image.disclosure;
  }
  return {
    productId,
    imageId: image?.id,
    disclosureStatus: 'ORIGIN_UNVERIFIED',
    customerLabel: 'Image origin unverified',
    description:
      'There is insufficient verified provenance, disclosure, or conclusive forensic evidence to establish how this image was created.',
    determinationSummary:
      'No verified generation record, valid AI provenance, or conclusive detection evidence is available for this image.',
    evidenceBasis: 'Insufficient evidence / unverified',
    isSellerDeclared: false,
    isIndependentlySupported: false,
    hasGenerationRecord: false,
    provenanceVerified: false,
    detectorPerformed: false,
    limitation:
      'Lack of metadata or inconclusive detection does not prove either original photography or AI generation.',
    assignedAt: new Date().toISOString(),
    reviewStatus: 'auto_assigned',
  };
}

export const ImageDisclosureModal: React.FC<ImageDisclosureModalProps> = ({
  isOpen,
  onClose,
  productId,
  productTitle,
  image,
}) => {
  const [detail, setDetail] = useState<PublicImageDisclosure | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || !image) {
      setDetail(null);
      return;
    }
    let active = true;
    setDetail(buildFallbackDisclosure(productId, image));
    setLoading(true);
    api
      .getPublicImageDisclosure(productId, image.id)
      .then((res) => {
        if (active && res) setDetail(res);
      })
      .catch(() => {
        // Keep safe local disclosure summary if offline/temporary draft
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, productId, image]);

  if (!isOpen || !image) return null;

  const activeDetail = detail || buildFallbackDisclosure(productId, image);
  const status = resolveDisclosureStatus(image, activeDetail);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="image-disclosure-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-none border border-[#333333] bg-[#0A0A0A] text-white shadow-elevated"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#262626] bg-[#121212] px-5 py-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <Info className="h-4 w-4 text-white shrink-0" aria-hidden="true" />
            <h2
              id="image-disclosure-title"
              className="truncate text-xs font-semibold uppercase tracking-[0.14em] text-white"
            >
              Image Origin &amp; AI Transparency
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close disclosure explanation"
            className="rounded-none p-1 text-[#A1A1AA] hover:bg-[#1F1F1F] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Image & Status Summary */}
          <div className="flex items-center gap-3.5 rounded-none border border-[#262626] bg-[#121212] p-3.5">
            <img
              src={image.url}
              alt={image.angleLabel || image.name}
              className="h-16 w-16 rounded-none border border-[#262626] bg-[#2A2A2A] object-contain p-1 shrink-0"
            />
            <div className="min-w-0 space-y-1.5">
              <p className="truncate text-xs font-semibold uppercase tracking-[0.06em] text-white">{productTitle}</p>
              <p className="text-[11px] text-[#8E8E93]">
                Photo: {image.angleLabel || image.name}
                {activeDetail.imageVersion ? ` • v${activeDetail.imageVersion}` : ''}
              </p>
              <ImageDisclosureBadge image={image} disclosure={activeDetail} />
            </div>
          </div>

          {loading && (
            <div className="flex items-center gap-2 text-[11px] text-[#8E8E93]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
              Refreshing disclosure record…
            </div>
          )}

          {/* Meaning & Determination */}
          <div className="space-y-2 rounded-none border border-[#262626] bg-[#121212] p-4 text-xs">
            <h3 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8E8E93]">
              What This Means
            </h3>
            <p className="leading-relaxed text-white font-medium">
              {activeDetail.determinationSummary}
            </p>
            {activeDetail.description &&
              activeDetail.description !== activeDetail.determinationSummary && (
                <p className="leading-relaxed text-[#A1A1AA]">{activeDetail.description}</p>
              )}
          </div>

          {/* Evidence Checkpoints */}
          <div className="space-y-2 rounded-none border border-[#262626] bg-[#121212] p-4 text-xs">
            <h3 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8E8E93]">
              How This Status Was Determined
            </h3>
            <dl className="divide-y divide-[#1F1F1F]">
              <div className="flex items-center justify-between py-1.5">
                <dt className="text-[#8E8E93]">Disclosure Basis</dt>
                <dd className="font-semibold text-white">{activeDetail.evidenceBasis}</dd>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <dt className="text-[#8E8E93]">Seller-Declared vs Independently Supported</dt>
                <dd className="inline-flex items-center gap-1 font-semibold text-white">
                  {activeDetail.isIndependentlySupported ? (
                    <>
                      <ShieldCheck className="h-3.5 w-3.5 text-[#34D399]" />
                      Independently supported
                    </>
                  ) : activeDetail.isSellerDeclared ||
                    status === 'SELLER_DECLARED_ORIGINAL' ? (
                    <>
                      <AlertCircle className="h-3.5 w-3.5 text-[#FBBF24]" />
                      Seller-declared only
                    </>
                  ) : (
                    'Unverified / automated check'
                  )}
                </dd>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <dt className="text-[#8E8E93]">Provenance Credentials (C2PA)</dt>
                <dd className="inline-flex items-center gap-1 font-semibold text-white">
                  {activeDetail.provenanceVerified ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#34D399]" />
                      Verified claim present
                    </>
                  ) : (
                    'Not verified'
                  )}
                </dd>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <dt className="text-[#8E8E93]">AI Detection Performed</dt>
                <dd className="font-semibold text-white">
                  {activeDetail.detectorPerformed ? 'Yes (automated analysis)' : 'No'}
                </dd>
              </div>
              {activeDetail.hasGenerationRecord && (
                <div className="flex items-center justify-between py-1.5">
                  <dt className="text-[#8E8E93]">Generation Record</dt>
                  <dd className="font-semibold text-[#34D399]">Available on file</dd>
                </div>
              )}
              <div className="flex items-center justify-between py-1.5">
                <dt className="text-[#8E8E93]">Assigned</dt>
                <dd className="font-mono text-[11px] text-[#A1A1AA]">
                  {new Date(activeDetail.assignedAt).toLocaleString()}
                </dd>
              </div>
            </dl>
          </div>

          {/* Limitations */}
          <div className="flex items-start gap-2.5 rounded-none border border-[#262626] bg-[#161616] p-3.5 text-[11px] text-[#A1A1AA]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#8E8E93]" aria-hidden="true" />
            <div>
              <p className="font-semibold uppercase tracking-wider text-white">Important Limitations</p>
              <p className="mt-0.5 leading-relaxed">{activeDetail.limitation}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
