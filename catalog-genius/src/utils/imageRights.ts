import { imageCredits } from '../../shared/imageCredits.mjs';
import type { ImageRights, ProductImage, ProductListing, RightsConfirmation, SellerRightsBasis } from '../types/catalog';

export { imageCredits, isExportable, productCredits } from '../../shared/imageCredits.mjs';

/** Display helpers. The rules themselves are enforced by server/services/imageRights.mjs. */
export const BASIS_LABELS: Record<NonNullable<ImageRights['basis']>, string> = {
  OWN_PHOTO: 'Own photo',
  BRAND_PERMISSION: 'Brand or supplier permission',
  LICENSED: 'Licence held',
  WEB_LICENCE: 'Licence found',
  UNCONFIRMED: 'Not confirmed',
};

export interface RightsDraft {
  basis: SellerRightsBasis | '';
  confirmed: boolean;
  licenceName: string;
  licenceUrl: string;
  creditLine: string;
  note: string;
}

export const EMPTY_RIGHTS: RightsDraft = { basis: '', confirmed: false, licenceName: '', licenceUrl: '', creditLine: '', note: '' };

/** The answer to send, or null while something required is missing. */
export function toConfirmation(draft: RightsDraft): RightsConfirmation | null {
  const { basis, confirmed } = draft;
  const licenceName = draft.licenceName.trim();
  const licenceUrl = draft.licenceUrl.trim();
  const note = draft.note.trim();
  if (!basis || !confirmed) return null;
  if (basis === 'LICENSED') {
    if (!licenceName && !licenceUrl) return null;
    return { basis, confirmed: true, licenceName, licenceUrl, creditLine: draft.creditLine.trim() };
  }
  if (basis === 'BRAND_PERMISSION') return note ? { basis, confirmed: true, note } : null;
  return { basis, confirmed: true };
}

export function rightsLabel(rights?: ImageRights | null): string {
  if (!rights) return 'Rights not recorded';
  return rights.basis ? BASIS_LABELS[rights.basis] : 'AI image made without photos';
}

export const isUnconfirmed = (img: ProductImage) => img.rights?.basis === 'UNCONFIRMED' && !img.rightsConfirmation;

/** A product for a file that leaves the app: credits stay, and who confirmed what does not. */
export const withoutPrivateRights = (product: ProductListing): ProductListing => ({
  ...product,
  images: product.images.map((img) => {
    const { rights: _rights, provenance: _provenance, rightsConfirmation: _confirmation, ...photo } = img;
    const credit = imageCredits(img).join('\n');
    return credit ? { ...photo, credit } : photo;
  }),
});
