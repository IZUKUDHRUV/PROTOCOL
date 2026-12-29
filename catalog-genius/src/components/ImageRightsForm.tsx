import React, { useId, useState } from 'react';
import type { ImageRights, ProductImage, RightsConfirmation, SellerRightsBasis } from '../types/catalog';
import { EMPTY_RIGHTS, imageCredits, isUnconfirmed, RightsDraft, rightsLabel, toConfirmation } from '../utils/imageRights';
import { PillButton } from './ui/editorial';

const OPTIONS: Array<{ basis: SellerRightsBasis; label: string }> = [
  { basis: 'OWN_PHOTO', label: 'I took them' },
  { basis: 'BRAND_PERMISSION', label: 'Brand or supplier gave permission' },
  { basis: 'LICENSED', label: 'I have a licence' },
];
const inputClass = 'w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm text-espresso placeholder:text-muted/70';

/** The one form that asks where photos are from. Show it only when there are photos to ask about. */
export const ImageRightsForm: React.FC<{
  value: RightsDraft;
  onChange: (next: RightsDraft) => void;
  disabled?: boolean;
}> = ({ value, onChange, disabled }) => {
  const name = useId();
  const set = (patch: Partial<RightsDraft>) => onChange({ ...value, ...patch });
  const input = (key: 'licenceName' | 'licenceUrl' | 'creditLine' | 'note', label: string, placeholder = '') => (
    <label className="block space-y-1 text-xs font-medium text-espresso">
      <span>{label}</span>
      <input
        value={value[key]}
        type={key === 'licenceUrl' ? 'url' : 'text'}
        maxLength={key === 'licenceUrl' ? 2000 : key === 'licenceName' ? 160 : 500}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => set({ [key]: e.target.value })}
        className={`${inputClass} block font-normal`}
      />
    </label>
  );
  return (
    <fieldset className="space-y-3 rounded-lg border border-line-strong bg-canvas p-4" disabled={disabled}>
      <legend className="px-1 text-sm font-medium text-espresso">Where are these photos from?</legend>
      <div className="space-y-2">
        {OPTIONS.map(({ basis, label }) => (
          <label key={basis} className="flex items-center gap-2 text-sm text-espresso">
            <input
              type="radio"
              name={name}
              className="accent-terracotta"
              checked={value.basis === basis}
              onChange={() => set({ basis })}
            />
            {label}
          </label>
        ))}
      </div>
      {value.basis === 'BRAND_PERMISSION' && input('note', 'Who gave permission?', 'For example: Asha at Acme, by email on 3 May')}
      {value.basis === 'LICENSED' && (
        <div className="space-y-2">
          {input('licenceName', 'Licence name', 'For example: Standard licence, order 1234')}
          {input('licenceUrl', 'Or a link to the licence', 'https://')}
          {input('creditLine', 'Credit to show with the photo (if the licence asks for one)')}
        </div>
      )}
      <label className="flex items-start gap-2 text-sm text-espresso">
        <input
          type="checkbox"
          required
          className="mt-1 accent-terracotta"
          checked={value.confirmed}
          onChange={(e) => set({ confirmed: e.target.checked })}
        />
        I have the right to use these photos commercially.
      </label>
      <p className="text-xs text-muted">
        This records what you tell us and is not legal advice. A photo licence does not cover trademarks.
      </p>
    </fieldset>
  );
};

const badgeClass = (img: ProductImage) =>
  isUnconfirmed(img) ? 'border-gold bg-gold-tint text-gold-ink' : 'border-line-strong bg-sandstone text-espresso';

/** One recorded source. An AI image made from several photos lists each of them. */
const RightsDetails: React.FC<{ rights: ImageRights; showBasis: boolean }> = ({ rights, showBasis }) => (
  <div className={showBasis ? 'border-l border-line-strong pl-2 text-muted' : 'text-muted'}>
    {showBasis && <p className="text-espresso">Made from: {rightsLabel(rights)}</p>}
    {rights.confirmedAt && (
      <p>
        Rights confirmed by the seller
        {rights.confirmedByName ? ` (${rights.confirmedByName})` : ''}, {new Date(rights.confirmedAt).toLocaleDateString()}
      </p>
    )}
    {rights.basis === 'UNCONFIRMED' && rights.checkNote && <p>{rights.checkNote}</p>}
    {rights.sourceUrl && (
      <p>
        Source:{' '}
        <a href={rights.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-2">
          {rights.sourceUrl}
        </a>
      </p>
    )}
    {(rights.licenceName || rights.licenceUrl) && <p>Licence: {[rights.licenceName, rights.licenceUrl].filter(Boolean).join(', ')}</p>}
    {rights.note && <p>Note: {rights.note}</p>}
  </div>
);

/** Rights of each photo in the product editor. Only sellers see this. */
export const ImageRightsSection: React.FC<{
  images: ProductImage[];
  onConfirm: (imageId: string, confirmation: RightsConfirmation) => void;
}> = ({ images, onConfirm }) => {
  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState(EMPTY_RIGHTS);
  if (images.length === 0) return null;
  const confirmation = toConfirmation(draft);
  return (
    <section aria-labelledby="image-rights-title" className="space-y-3 rounded-xl border border-line bg-surface p-4">
      <h3 id="image-rights-title" className="font-serif text-lg text-espresso">
        Image rights
      </h3>
      <ul className="divide-y divide-line">
        {images.map((img) => {
          const { rights } = img;
          const credits = imageCredits(img);
          return (
            <li key={img.id} className="space-y-2 py-3 text-xs first:pt-0 last:pb-0">
              <div className="flex items-start gap-3">
                <img src={img.url} alt="" className="h-12 w-12 shrink-0 rounded-md border border-line bg-paper object-contain" />
                <div className="min-w-0 flex-1 space-y-1 [overflow-wrap:anywhere]">
                  <p className="font-medium text-espresso">{img.angleLabel || img.name}</p>
                  <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badgeClass(img)}`}>
                    {img.rightsConfirmation ? 'Recorded when you save' : rightsLabel(rights)}
                  </span>
                  {(rights?.sources || (rights ? [rights] : [])).map((source, i, all) => (
                    <RightsDetails key={i} rights={source} showBasis={all.length > 1} />
                  ))}
                  {credits.map((credit) => (
                    <p key={credit} className="text-espresso">
                      Credit: {credit}
                    </p>
                  ))}
                </div>
                {(!rights || rights.basis === 'UNCONFIRMED') && (
                  <PillButton
                    aria-expanded={openId === img.id}
                    onClick={() => {
                      setDraft(EMPTY_RIGHTS);
                      setOpenId(openId === img.id ? null : img.id);
                    }}
                  >
                    {openId === img.id ? 'Close' : 'Confirm rights'}
                  </PillButton>
                )}
              </div>
              {openId === img.id && (
                <div className="space-y-2">
                  <ImageRightsForm value={draft} onChange={setDraft} />
                  <PillButton
                    variant="primary"
                    disabled={!confirmation}
                    onClick={() => {
                      if (confirmation) onConfirm(img.id, confirmation);
                      setOpenId(null);
                    }}
                  >
                    Confirm for this photo
                  </PillButton>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted">
        New photos need confirmed rights before the product can be published. This is a record, not legal advice, and a photo licence does
        not cover trademarks.
      </p>
    </section>
  );
};
