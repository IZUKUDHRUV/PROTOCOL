export type ParsedPrice =
  | { ok: true; paise: number; error: null }
  | { ok: false; paise: null; error: string };
export function parsePrice(input: unknown): ParsedPrice;
export function formatPaise(paise: number): string;
export function resolvePriceCents(
  product: { askingPrice?: string; priceCents?: number } | null | undefined
): number;
