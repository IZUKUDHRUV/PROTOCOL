import type { DraftField, DraftValues } from '../utils/productDraft';
import { request } from './client';

export interface CopySuggestions {
  suggestions: Array<{ field: DraftField; value: string; basis: 'stated' | 'written' }>;
  /** Why something the AI wrote was not passed on. */
  leftOut: Array<{ field: DraftField; reason: string }>;
  /** Facts that nobody has given yet. */
  toConfirm: DraftField[];
  model: string;
}

/** Asks the Copywriting Agent for suggestions. Nothing is saved. */
export const suggestProductDetails = (input: {
  prompt: string;
  confirmed: Partial<DraftValues>;
  fields: DraftField[];
  previous?: Partial<DraftValues>;
}) => request<CopySuggestions>('/api/studio/copywriting/suggest', { method: 'POST', body: JSON.stringify(input) });
