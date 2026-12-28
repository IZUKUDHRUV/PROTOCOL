/**
 * The only price parser in Catalog Genius. The server and the web UI both use it.
 * Prices are Indian rupees; amounts are integer paise ("Rs. 1,999" -> 199900).
 */
const CURRENCY_PREFIX = /^(?:₹|rs\.?|inr)\s*/i;
const CURRENCY_SUFFIX = /\s*(?:\/-|inr)$/i;
// Plain digits, 1,234,567 grouping, or Indian 12,34,567 grouping; up to two decimals.
const AMOUNT = /^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/;

function fail(error) {
  return { ok: false, paise: null, error };
}

/** @returns {{ok: true, paise: number, error: null} | {ok: false, paise: null, error: string}} */
export function parsePrice(input) {
  if (input === null || input === undefined || String(input).trim() === '') {
    return fail('Price is missing. Enter an amount in rupees, for example ₹1,999.');
  }
  const raw = String(input).trim();
  const amount = raw.replace(CURRENCY_PREFIX, '').replace(CURRENCY_SUFFIX, '');
  if (!AMOUNT.test(amount)) {
    return fail(
      `"${raw.slice(0, 40)}" is not a valid price. Enter one amount in rupees, for example ₹1,999 or Rs. 500.`
    );
  }
  const [rupees, decimals = ''] = amount.replace(/,/g, '').split('.');
  const paise = Number(rupees) * 100 + Number(decimals.padEnd(2, '0'));
  if (!Number.isSafeInteger(paise)) return fail('Price is too large.');
  return { ok: true, paise, error: null };
}

export function formatPaise(paise) {
  const [rupees, decimals] = (paise / 100).toFixed(2).split('.');
  return `₹${Number(rupees).toLocaleString('en-IN')}.${decimals}`;
}

/**
 * The price a stored product sells for, in paise, or 0 when it has no usable price.
 * The displayed price wins; priceCents covers records whose text is not in rupees.
 */
export function resolvePriceCents(product) {
  const parsed = parsePrice(product?.askingPrice);
  if (parsed.ok && parsed.paise > 0) return parsed.paise;
  const cents = product?.priceCents;
  return Number.isSafeInteger(cents) && cents > 0 ? cents : 0;
}
