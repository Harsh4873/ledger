export const round2 = (value: number) => {
  const cents = Math.round((Math.abs(value) + Number.EPSILON) * 100) / 100;
  return value < 0 ? -cents : cents;
};

export const cents = (value: number) => Math.round((value + (value < 0 ? -Number.EPSILON : Number.EPSILON)) * 100);

export const sum = <T>(items: readonly T[], pick: (item: T) => number) => {
  let total = 0;
  for (const item of items) total += pick(item);
  return round2(total);
};

const formats = new Map<string, Intl.NumberFormat>();

function format(currency: string, digits: number | undefined): Intl.NumberFormat {
  const key = `${currency}:${digits ?? ''}`;
  let found = formats.get(key);
  if (!found) {
    const options: Intl.NumberFormatOptions = { style: 'currency', currency };
    if (digits !== undefined) {
      options.minimumFractionDigits = digits;
      options.maximumFractionDigits = digits;
    }
    try {
      found = new Intl.NumberFormat(undefined, options);
    } catch {
      found = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' });
    }
    formats.set(key, found);
  }
  return found;
}

/** $1,234.50. A zero never shows a minus sign. */
export const money = (value: number, currency = 'USD') => format(currency, undefined).format(round2(value) || 0);

/** $1,235, for estimates and chart labels where cents would be false precision. */
export const wholeMoney = (value: number) => format('USD', 0).format(Math.round(value) || 0);

/** Fuel is priced to a tenth of a cent. */
export const fuelPrice = (value: number) => format('USD', 3).format(value);

/**
 * Read an amount the way people and banks write one: $1,234.56, (12.34), 12.34-, 1.234,56, 1 234,56, 12.50 CR.
 * Returns null when it isn't a plain amount.
 */
export function readAmount(raw: string): number | null {
  let text = raw.trim().replace(/[\u00a0\u202f]/g, ' ').replace(/[\u2212\u2013]/g, '-');
  if (!text) return null;
  let sign = 1;
  const bracketed = text.match(/^\((.*)\)$/);
  if (bracketed) {
    sign = -1;
    text = bracketed[1].trim();
  }
  const suffix = text.match(/\s*(CR|DR)$/i);
  if (suffix) {
    if (suffix[1].toUpperCase() === 'DR') sign = -sign;
    text = text.slice(0, -suffix[0].length);
  }
  text = text.replace(/[$€£¥₹]|\b(?:USD|EUR|GBP|CAD|INR|MXN|JPY|AUD)\b/gi, '').trim();
  const signed = text.match(/^([+-])?\s*([\d., ']+?)\s*(-)?$/);
  if (!signed || !/\d/.test(signed[2])) return null;
  if (signed[1] === '-' || signed[3]) sign = -sign;
  let digits = signed[2].replace(/[ ']/g, '');
  const comma = digits.lastIndexOf(',');
  const dot = digits.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    // Both are there, so the last one marks the cents.
    digits = comma > dot ? digits.replace(/\./g, '').replace(',', '.') : digits.replace(/,/g, '');
  } else if (comma >= 0) {
    digits = /^\d{1,3}(?:,\d{3})+$/.test(digits) || /^\d{1,2}(?:,\d{2})+,\d{3}$/.test(digits)
      ? digits.replace(/,/g, '')
      : /^\d+,\d{1,2}$/.test(digits) ? digits.replace(',', '.') : 'x';
  } else if (/^\d{1,3}(?:\.\d{3}){2,}$/.test(digits)) {
    digits = digits.replace(/\./g, '');
  }
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(digits)) return null;
  const value = Number(digits);
  return Number.isFinite(value) ? sign * value || 0 : null;
}

export const plural = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString()} ${count === 1 ? one : many}`;
