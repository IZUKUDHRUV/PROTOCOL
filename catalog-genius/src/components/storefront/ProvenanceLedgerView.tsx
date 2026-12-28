import React from 'react';
import { ProductImage, ProductListing } from '../../types/catalog';
import { ImageDisclosureBadge, isDisclosureVerified, resolveDisclosureStatus } from '../ImageDisclosureBadge';
import { Eyebrow, PillButton } from '../ui/editorial';

interface ProvenanceLedgerViewProps {
  products: ProductListing[];
  onOpenProduct: (product: ProductListing) => void;
  onOpenDisclosure: (product: ProductListing, image: ProductImage) => void;
}

/** Every published photo with its stored origin record. */
export const ProvenanceLedgerView: React.FC<ProvenanceLedgerViewProps> = ({
  products,
  onOpenProduct,
  onOpenDisclosure,
}) => {
  const rows = products.flatMap((product) => product.images.map((image) => ({ product, image })));
  const supported = rows.filter(({ image }) => isDisclosureVerified(image.disclosure)).length;
  const declared = rows.filter(
    ({ image }) => resolveDisclosureStatus(image) === 'SELLER_DECLARED_ORIGINAL'
  ).length;

  return (
    <div className="mx-auto max-w-7xl space-y-8 px-4 py-12 sm:px-8">
      <div className="max-w-2xl space-y-3">
        <Eyebrow rule>Provenance ledger</Eyebrow>
        <h1 className="text-4xl font-medium sm:text-5xl">Where every photo comes from</h1>
        <p className="text-sm leading-relaxed text-muted">
          {rows.length} photos on record. {declared} declared original by the seller, {supported} supported by a
          generation record or verified credentials.
        </p>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line-strong p-10 text-center text-sm text-muted">
          Records appear here when products with photos are published.
        </p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {rows.map(({ product, image }) => (
            <li
              key={`${product.id}-${image.id}`}
              className="flex flex-wrap items-center gap-x-5 gap-y-3 px-4 py-4 sm:px-6"
            >
              <img
                src={image.url}
                alt=""
                loading="lazy"
                className="h-14 w-14 shrink-0 rounded-lg bg-sandstone object-contain p-1"
              />
              <div className="min-w-[180px] flex-1">
                <button
                  type="button"
                  onClick={() => onOpenProduct(product)}
                  className="rounded text-left text-sm font-medium hover:underline"
                >
                  {product.generatedTitle}
                </button>
                <p className="mt-0.5 text-xs text-muted">
                  {image.angleLabel || image.name}
                  {image.disclosure?.assignedAt &&
                    `, recorded ${new Date(image.disclosure.assignedAt).toLocaleDateString()}`}
                </p>
              </div>
              <ImageDisclosureBadge image={image} alwaysShow />
              <PillButton onClick={() => onOpenDisclosure(product, image)}>View record</PillButton>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
