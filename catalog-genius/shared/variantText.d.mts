import type { ProductVariant } from '../src/types/catalog';
export function variantsToText(variants?: ProductVariant[]): string;
export function variantsFromText(value: unknown): { isList: boolean; variants: ProductVariant[]; error: string | null };
export function optionValues(variants: ProductVariant[] | undefined, name: RegExp): string[];
