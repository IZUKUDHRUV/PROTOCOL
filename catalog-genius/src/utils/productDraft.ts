/** The product form's values, and which of them came from the Copywriting Agent. */
export const EMPTY_VALUES = {
  name: '', brand: '', category: '', description: '', price: '', model: '', colour: '',
  title: '', sizes: '', material: '', dimensions: '', specifications: '', tags: '', seoTitle: '', seoDescription: '',
  instructions: '',
};
export type DraftValues = typeof EMPTY_VALUES;
export type DraftField = keyof DraftValues;
export const DRAFT_FIELDS = Object.keys(EMPTY_VALUES) as DraftField[];

export const FIELD_LABELS: Record<DraftField, string> = {
  name: 'Product name', brand: 'Brand', category: 'Category', description: 'Product description', price: 'Price',
  model: 'Model or SKU', colour: 'Colour or variant', title: 'Listing title', sizes: 'Sizes', material: 'Material',
  dimensions: 'Dimensions', specifications: 'Specifications', tags: 'Tags', seoTitle: 'Search title',
  seoDescription: 'Search description', instructions: 'Image instructions',
};

export interface ProductDraft {
  values: DraftValues;
  /** `suggested`: AI text in the field, not reviewed. `approved`: AI text that the person kept or edited. */
  origin: Partial<Record<DraftField, 'suggested' | 'approved'>>;
  /** AI text for a field that already holds the person's own value. It waits beside the field. */
  alternatives: Partial<DraftValues>;
}

export const EMPTY_DRAFT: ProductDraft = { values: EMPTY_VALUES, origin: {}, alternatives: {} };

const without = <T extends object>(record: T, field: keyof T): T => {
  const next = { ...record };
  delete next[field];
  return next;
};

const isEmpty = (draft: ProductDraft, field: DraftField) => !draft.values[field].trim();

/** Typing in a field makes its text the person's own. */
export function editField(draft: ProductDraft, field: DraftField, value: string): ProductDraft {
  return {
    ...draft,
    values: { ...draft.values, [field]: value },
    origin: draft.origin[field] && value.trim() ? { ...draft.origin, [field]: 'approved' } : without(draft.origin, field),
  };
}

/**
 * Adds suggestions. Only empty fields and unreviewed suggestions are filled; for any other
 * field the text waits as an alternative, also when the person typed while the AI was writing.
 */
export function addSuggestions(draft: ProductDraft, suggestions: Array<{ field: DraftField; value: string }>): ProductDraft {
  return suggestions.reduce<ProductDraft>((next, { field, value }) => {
    if (isEmpty(next, field) || next.origin[field] === 'suggested') {
      return { ...next, values: { ...next.values, [field]: value }, origin: { ...next.origin, [field]: 'suggested' } };
    }
    if (next.values[field].trim() === value.trim()) return next;
    return { ...next, alternatives: { ...next.alternatives, [field]: value } };
  }, draft);
}

export function keepSuggestion(draft: ProductDraft, field: DraftField): ProductDraft {
  const alternative = draft.alternatives[field];
  return {
    values: alternative ? { ...draft.values, [field]: alternative } : draft.values,
    origin: { ...draft.origin, [field]: 'approved' },
    alternatives: without(draft.alternatives, field),
  };
}

export function discardSuggestion(draft: ProductDraft, field: DraftField): ProductDraft {
  if (draft.alternatives[field]) return { ...draft, alternatives: without(draft.alternatives, field) };
  if (draft.origin[field] !== 'suggested') return draft;
  return { ...draft, values: { ...draft.values, [field]: '' }, origin: without(draft.origin, field) };
}

export const suggestedFields = (draft: ProductDraft) => DRAFT_FIELDS.filter((f) => draft.origin[f] === 'suggested');

/** What a general request may write: empty fields, and suggestions nobody has reviewed. */
export const openFields = (draft: ProductDraft) =>
  DRAFT_FIELDS.filter((f) => isEmpty(draft, f) || draft.origin[f] === 'suggested');

export const confirmedValues = (draft: ProductDraft, except?: DraftField): Partial<DraftValues> =>
  Object.fromEntries(
    DRAFT_FIELDS.filter((f) => f !== except && !isEmpty(draft, f) && draft.origin[f] !== 'suggested').map((f) => [f, draft.values[f]])
  );

export const splitList = (text: string) => [...new Set(text.split(',').map((v) => v.trim()).filter(Boolean))];
