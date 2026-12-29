import { describe, expect, it } from 'vitest';
import {
  addSuggestions, confirmedValues, discardSuggestion, editField, EMPTY_DRAFT, keepSuggestion, openFields, suggestedFields,
} from './productDraft';

const typed = editField(EMPTY_DRAFT, 'name', 'My tee');

describe('product draft', () => {
  it('fills empty fields and never replaces what the person typed', () => {
    const draft = addSuggestions(typed, [{ field: 'name', value: 'AI tee' }, { field: 'category', value: 'Tops' }]);
    expect(draft.values.name).toBe('My tee');
    expect(draft.alternatives.name).toBe('AI tee');
    expect(draft.values.category).toBe('Tops');
    expect(suggestedFields(draft)).toEqual(['category']);
    expect(confirmedValues(draft)).toEqual({ name: 'My tee' });
  });

  it('uses an alternative only when it is chosen', () => {
    const draft = addSuggestions(typed, [{ field: 'name', value: 'AI tee' }]);
    expect(discardSuggestion(draft, 'name')).toEqual(typed);
    const kept = keepSuggestion(draft, 'name');
    expect(kept.values.name).toBe('AI tee');
    expect(kept.origin.name).toBe('approved');
    expect(kept.alternatives).toEqual({});
  });

  it('protects kept and edited suggestions from the next request', () => {
    let draft = addSuggestions(EMPTY_DRAFT, [{ field: 'title', value: 'One' }, { field: 'tags', value: 'a' }, { field: 'seoTitle', value: 'S' }]);
    draft = editField(keepSuggestion(draft, 'title'), 'tags', 'a, b');
    expect(openFields(draft)).not.toContain('title');
    expect(openFields(draft)).not.toContain('tags');
    expect(openFields(draft)).toContain('seoTitle');
    draft = addSuggestions(draft, [{ field: 'title', value: 'Two' }, { field: 'seoTitle', value: 'S2' }]);
    expect(draft.values).toMatchObject({ title: 'One', tags: 'a, b', seoTitle: 'S2' });
  });

  it('empties a field when its suggestion is discarded, and forgets a cleared one', () => {
    const draft = addSuggestions(EMPTY_DRAFT, [{ field: 'brand', value: 'Loom' }]);
    expect(discardSuggestion(draft, 'brand')).toEqual(EMPTY_DRAFT);
    expect(editField(draft, 'brand', '')).toEqual(EMPTY_DRAFT);
  });
});
