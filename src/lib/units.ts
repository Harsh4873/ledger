import type { PriceUnit } from '../types';

type Measure = 'weight' | 'volume' | 'count';

/** `size` is in grams, milliliters or single items. */
const UNITS: Record<PriceUnit, { measure: Measure; size: number; short: string; per: string; many: string }> = {
  oz: { measure: 'weight', size: 28.349523125, short: 'oz', per: 'ounce', many: 'ounces' },
  lb: { measure: 'weight', size: 453.59237, short: 'lb', per: 'pound', many: 'pounds' },
  g: { measure: 'weight', size: 1, short: 'g', per: 'gram', many: 'grams' },
  kg: { measure: 'weight', size: 1000, short: 'kg', per: 'kilogram', many: 'kilograms' },
  fl_oz: { measure: 'volume', size: 29.5735295625, short: 'fl oz', per: 'fluid ounce', many: 'fluid ounces' },
  gal: { measure: 'volume', size: 3785.411784, short: 'gal', per: 'gallon', many: 'gallons' },
  ml: { measure: 'volume', size: 1, short: 'ml', per: 'milliliter', many: 'milliliters' },
  l: { measure: 'volume', size: 1000, short: 'L', per: 'liter', many: 'liters' },
  ct: { measure: 'count', size: 1, short: 'each', per: 'item', many: 'items' },
  doz: { measure: 'count', size: 12, short: 'dozen', per: 'dozen', many: 'dozen' },
};

export const UNIT_LIST = Object.keys(UNITS) as PriceUnit[];

export const isUnit = (value: unknown): value is PriceUnit => typeof value === 'string' && value in UNITS;
export const unitShort = (unit: PriceUnit) => UNITS[unit].short;
export const unitPer = (unit: PriceUnit) => UNITS[unit].per;
export const unitName = (unit: PriceUnit, quantity = 2) => (quantity === 1 ? UNITS[unit].per : UNITS[unit].many);

/** A package size: "12 oz", "2 dozen" or "24 count". */
export const sizeText = (quantity: number, unit: PriceUnit) => `${quantity} ${unit === 'ct' ? 'count' : UNITS[unit].short}`;

export const canCompare = (a: PriceUnit, b: PriceUnit) => UNITS[a].measure === UNITS[b].measure;

/** Units that can be compared with this one. */
export const unitsLike = (unit: PriceUnit) => UNIT_LIST.filter((other) => canCompare(unit, other));

export function convert(quantity: number, from: PriceUnit, to: PriceUnit): number | null {
  if (!canCompare(from, to)) return null;
  return (quantity * UNITS[from].size) / UNITS[to].size;
}

/** Price per `target` unit, or null when the package was measured another way and can't be compared. */
export function pricePer(price: number, quantity: number, unit: PriceUnit, target: PriceUnit): number | null {
  if (!(quantity > 0) || !(price >= 0)) return null;
  const amount = convert(quantity, unit, target);
  return amount && amount > 0 ? price / amount : null;
}

/** $2.48, or 31.2¢ for something that costs less than a dollar per unit. */
export function unitMoney(value: number): string {
  if (Math.round(value * 1000) >= 1000) return `$${value.toFixed(2)}`;
  const text = (value * 100).toFixed(value < 0.1 ? 2 : 1).replace(/\.?0+$/, '');
  return `${text}¢`;
}

export const pricePerText = (value: number, unit: PriceUnit) =>
  (unit === 'ct' ? `${unitMoney(value)} each` : `${unitMoney(value)} per ${UNITS[unit].per}`);

const WORDS: Array<[RegExp, PriceUnit]> = [
  [/^(?:fl\.?\s*oz|fluid\s*ounces?)$/, 'fl_oz'],
  [/^(?:oz|ounces?)$/, 'oz'],
  [/^(?:lbs?|pounds?)$/, 'lb'],
  [/^(?:kg|kilos?|kilograms?)$/, 'kg'],
  [/^(?:g|gr|grams?)$/, 'g'],
  [/^(?:ml|milliliters?|millilitres?)$/, 'ml'],
  [/^(?:l|lt|liters?|litres?)$/, 'l'],
  [/^(?:gal|gallons?)$/, 'gal'],
  [/^(?:ct|count|each|pieces?|pcs?|eggs?)$/, 'ct'],
  [/^(?:doz|dozen)$/, 'doz'],
];

const UNIT_WORDS = 'fl\\.?\\s*oz|fluid\\s*ounces?|oz|ounces?|lbs?|pounds?|kg|kilos?|kilograms?|grams?|gr|g|ml|milliliters?|millilitres?|liters?|litres?|lt|l|gallons?|gal|count|ct|each|pieces?|pcs?|eggs?|dozen|doz';
const MANY = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*[x×]\\s*(\\d+(?:\\.\\d+)?)[-\\s]*(${UNIT_WORDS})\\b`);
const FRACTION = new RegExp(`(\\d+)\\s*/\\s*(\\d+)[-\\s]*(${UNIT_WORDS})\\b`);
const ONE = new RegExp(`(\\d+(?:\\.\\d+)?)[-\\s]*(${UNIT_WORDS})\\b`);

const unitFrom = (word: string) => WORDS.find(([pattern]) => pattern.test(word.replace(/\s+/g, ' ').trim()))?.[1] ?? null;

/** Read a size such as "2 lb", "1/2 gal", "2-lb", "12 x 330 ml" or "1 dozen" from a label. */
export function readSize(raw: string): { quantity: number; unit: PriceUnit } | null {
  const text = raw.toLowerCase().replace(/(\d),(\d{3})\b/g, '$1$2').replace(/(\d),(\d)/g, '$1.$2');
  const many = text.match(MANY);
  const frac = many ? null : text.match(FRACTION);
  const one = many || frac ? null : text.match(ONE);
  const unit = unitFrom((many?.[3] ?? frac?.[3] ?? one?.[2]) ?? '');
  const quantity = many
    ? Number(many[1]) * Number(many[2])
    : frac
      ? Number(frac[2]) > 0 ? Number(frac[1]) / Number(frac[2]) : 0
      : Number(one?.[1]);
  return unit && quantity > 0 ? { quantity: Math.round(quantity * 1000) / 1000, unit } : null;
}
