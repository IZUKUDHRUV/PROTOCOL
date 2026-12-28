import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { ProductImage } from '../../types/catalog';
import { ImageDisclosureBadge, isDisclosureVerified } from '../ImageDisclosureBadge';
import { PillButton } from '../ui/editorial';

interface ProvenanceSealCardProps {
  image: ProductImage;
  onOpenRecord: () => void;
}

/** Summary of the stored origin record for the photo being viewed. */
export const ProvenanceSealCard: React.FC<ProvenanceSealCardProps> = ({ image, onOpenRecord }) => {
  const disclosure = image.disclosure;
  return (
    <section className="flex items-start gap-4 rounded-xl border border-gold bg-gold-tint p-4">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-gold bg-surface text-gold-ink">
        <ShieldCheck className="h-5 w-5" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <h2 className="font-serif text-lg font-medium leading-snug tracking-tight">Provenance ledger</h2>
        <p className="text-xs leading-relaxed text-espresso">
          {!disclosure
            ? 'No origin record is stored for this photo yet.'
            : isDisclosureVerified(disclosure)
            ? 'A generation record or verified credentials support this label.'
            : 'This label has not been independently verified.'}
          {disclosure?.assignedAt && ` Recorded ${new Date(disclosure.assignedAt).toLocaleDateString()}.`}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <ImageDisclosureBadge image={image} alwaysShow />
          <PillButton onClick={onOpenRecord}>View record</PillButton>
        </div>
      </div>
    </section>
  );
};
