import type { AverageSeries, ListItem, PriceBookItem, PriceObservation, PriceUnit } from '../types';
import { toCsv } from './csv';
import { daysBetween } from './dates';
import { nameKey } from './folders';
import { round2 } from './money';
import { convert, isUnit, pricePer } from './units';

/** Prices older than this are shown but not trusted to pick the cheapest store. */
export const OLD_AFTER_DAYS = 120;

export interface StorePrice {
  store: string;
  seen: PriceObservation;
  /** Price per compare unit. */
  each: number;
  old: boolean;
}

/** Price per compare unit, or null when the package was measured in a way that can't be compared. */
export const priceEach = (item: PriceBookItem, seen: PriceObservation) => pricePer(seen.price, seen.quantity, seen.unit, item.compareUnit);

const newestFirst = (a: PriceObservation, b: PriceObservation) => b.date.localeCompare(a.date);

/** The latest price at each store, cheapest first, with old prices after the rest. Later entries win same-day ties. */
export function storePrices(item: PriceBookItem, now: string): StorePrice[] {
  const latest = new Map<string, StorePrice>();
  const ordered = item.observations
    .map((seen, index) => ({ seen, index }))
    .sort((a, b) => b.seen.date.localeCompare(a.seen.date) || b.index - a.index);
  for (const { seen } of ordered) {
    const key = seen.store.trim().toLowerCase();
    const each = priceEach(item, seen);
    if (each === null || latest.has(key)) continue;
    latest.set(key, { store: seen.store.trim(), seen, each, old: daysBetween(seen.date, now) > OLD_AFTER_DAYS });
  }
  return [...latest.values()].sort((a, b) => Number(a.old) - Number(b.old) || a.each - b.each || b.seen.date.localeCompare(a.seen.date));
}

export const bestPrice = (item: PriceBookItem, now: string) => storePrices(item, now)[0] ?? null;

/** How much less the cheapest store charges than the most expensive one, as a share. Current prices only. */
export function saving(prices: readonly StorePrice[]): { store: string; share: number } | null {
  const current = prices.filter((price) => !price.old);
  if (current.length < 2) return null;
  const dearest = current[current.length - 1];
  const share = 1 - current[0].each / dearest.each;
  return share >= 0.01 ? { store: dearest.store, share } : null;
}

const SERIES_UNITS: Record<string, PriceUnit> = { gal: 'gal', doz: 'doz', lb: 'lb' };

/** A public average price in the unit this item is compared by. */
export function averageFor(item: PriceBookItem, series: readonly AverageSeries[]): { each: number; date: string; series: AverageSeries } | null {
  const found = item.benchmarkKey ? series.find((entry) => entry.key === item.benchmarkKey) : undefined;
  const unit = found ? SERIES_UNITS[found.unit] : undefined;
  if (!found || !unit) return null;
  const each = pricePer(found.latestValue, 1, unit, item.compareUnit);
  return each === null ? null : { each, date: found.latestDate, series: found };
}

export const findItem = (items: readonly PriceBookItem[], name: string) => {
  const key = nameKey(name);
  return items.find((item) => nameKey(item.name) === key) ?? null;
};

export interface StoreStop {
  store: string;
  items: ListItem[];
  total: number;
}

/** The list grouped by store, biggest stop first. Items without a store come last. */
export function byStore(list: readonly ListItem[]): StoreStop[] {
  const stops = new Map<string, StoreStop>();
  for (const item of list) {
    const key = item.store.trim().toLowerCase();
    const stop = stops.get(key) ?? { store: item.store.trim(), items: [], total: 0 };
    stop.items.push(item);
    stop.total += item.estimatedPrice * item.qty;
    stops.set(key, stop);
  }
  return [...stops.values()]
    .map((stop) => ({ ...stop, total: round2(stop.total) }))
    .sort((a, b) => Number(!a.store) - Number(!b.store) || b.items.length - a.items.length || a.store.localeCompare(b.store));
}

export function shoppingListText(list: readonly ListItem[]): string {
  const stops = byStore(list.filter((line) => !line.checked));
  if (stops.length === 0) return '';
  return stops.map((stop) => {
    const head = stop.store ? `${stop.store}${stop.total > 0 ? ` (~$${stop.total.toFixed(2)})` : ''}` : 'Shopping list';
    const items = stop.items.map((line) => `- ${line.name}${line.qty > 1 ? ` ×${line.qty}` : ''}${line.estimatedPrice > 0 ? ` ($${round2(line.estimatedPrice * line.qty).toFixed(2)})` : ''}`);
    return [head, ...items].join('\n');
  }).join('\n\n');
}

export interface OneStop {
  store: string;
  total: number;
  /** How many of the priced items this store has a price for. */
  known: number;
  oldCount: number;
  missing: string[];
}

export interface TripPlan {
  /** The cheapest known store for every item. */
  cheapest: { total: number; stores: number } | null;
  /** Buying everything in one place, for stores that have a price for at least half the list. */
  oneStop: OneStop[];
  priced: number;
}

/**
 * Compare one store for everything with going to the cheapest store for each item. Every store is
 * charged for the same amount of food, so a bigger package doesn't look more expensive than a small one.
 */
export function planTrip(list: readonly ListItem[], items: readonly PriceBookItem[], now: string): TripPlan {
  const known = list.flatMap((line) => {
    const item = items.find((entry) => entry.id === line.itemId) ?? findItem(items, line.name);
    if (!item) return [];
    const prices = storePrices(item, now);
    if (prices.length === 0) return [];
    // The amount wanted is the package it would be bought in at the chosen store.
    const chosen = prices.find((price) => price.store.toLowerCase() === line.store.trim().toLowerCase()) ?? prices[0];
    const size = convert(chosen.seen.quantity, chosen.seen.unit, item.compareUnit) ?? 0;
    return [{ line, amount: size * line.qty, prices }];
  });
  if (known.length === 0) return { cheapest: null, oneStop: [], priced: 0 };

  const cheapestStores = new Set<string>();
  let cheapest = 0;
  const names = new Map<string, string>();
  for (const { amount, prices } of known) {
    cheapest += prices[0].each * amount;
    cheapestStores.add(prices[0].store.toLowerCase());
    for (const price of prices) if (!names.has(price.store.toLowerCase())) names.set(price.store.toLowerCase(), price.store);
  }

  const oneStop = [...names].map(([key, store]) => {
    let total = 0;
    let oldCount = 0;
    const missing: string[] = [];
    for (const { line, amount, prices } of known) {
      const price = prices.find((entry) => entry.store.toLowerCase() === key);
      if (price) {
        total += price.each * amount;
        if (price.old) oldCount += 1;
      } else missing.push(line.name);
    }
    return { store, total: round2(total), known: known.length - missing.length, oldCount, missing };
  })
    .filter((stop) => stop.known >= Math.max(1, known.length / 2))
    .sort((a, b) => b.known - a.known || a.total - b.total);

  return { cheapest: { total: round2(cheapest), stores: cheapestStores.size }, oneStop, priced: known.length };
}

/** Old saved items can have missing fields, so read them carefully. */
export function cleanObservation(raw: Partial<PriceObservation>, index: number): PriceObservation | null {
  const price = Number(raw.price);
  const quantity = Number(raw.quantity);
  if (!(price >= 0) || !(quantity > 0) || !isUnit(raw.unit) || typeof raw.date !== 'string') return null;
  return {
    id: typeof raw.id === 'string' ? raw.id : `o_${index}`,
    date: raw.date,
    store: typeof raw.store === 'string' ? raw.store : '',
    price,
    quantity,
    unit: raw.unit,
    unitPrice: Number(raw.unitPrice) || 0,
    ...(raw.note ? { note: raw.note } : {}),
  };
}

const AVERAGE_WORDS: Array<[string, RegExp, RegExp?]> = [
  ['eggs', /\beggs?\b/, /\begg (?:whites?|noodles?)\b/],
  ['milk', /\bmilk\b/, /\b(?:almond|oat|soy|coconut|cashew|condensed|evaporated|chocolate|powder(?:ed)?)\b/],
  ['bread', /\b(?:white|sandwich) bread\b|^bread$/],
  ['flour', /\bflour\b/, /\b(?:almond|coconut|rye|wheat|rice|corn)\b/],
  ['cheese', /\bcheddar\b/],
  ['bananas', /\bbananas?\b/],
  ['potatoes', /\bpotato(?:es)?\b/, /\bsweet\b|\bchips?\b/],
  ['tomatoes', /\btomato(?:es)?\b/, /\b(?:canned|paste|sauce|sun ?dried)\b/],
  ['coffee', /\bcoffee\b/, /\b(?:instant|pods?|creamer)\b/],
  ['sugar', /\bsugar\b/, /\b(?:brown|free)\b/],
  ['rice', /\brice\b/, /\b(?:brown|basmati|jasmine|cauliflower|cakes?|wild)\b/],
  ['pasta', /\b(?:pasta|spaghetti|macaroni|penne)\b/, /\bsauce\b/],
  ['beans', /\bdr(?:y|ied) beans\b/],
  ['oranges', /\boranges?\b/, /\bjuice\b/],
];

/** The public average that matches an item's name, when there is an obvious one. */
export function averageKeyFor(name: string): string | undefined {
  const text = nameKey(name);
  return AVERAGE_WORDS.find(([, wanted, not]) => wanted.test(text) && !not?.test(text))?.[0];
}

/** Put each item at the store that sells it for the least, leaving out ones with no saved price. */
export function atCheapest(list: readonly ListItem[], items: readonly PriceBookItem[], now: string): ListItem[] {
  return list.map((line) => {
    const item = items.find((entry) => entry.id === line.itemId) ?? findItem(items, line.name);
    const best = item && bestPrice(item, now);
    return best ? { ...line, itemId: item.id, store: best.store, estimatedPrice: best.seen.price } : line;
  });
}

/** Stores people actually shop at, the most used first. */
export function storeNames(items: readonly PriceBookItem[], list: readonly ListItem[] = []): string[] {
  const seen = new Map<string, { name: string; count: number }>();
  for (const name of [...items.flatMap((item) => item.observations.map((price) => price.store)), ...list.map((line) => line.store)]) {
    const key = name.trim().toLowerCase();
    if (!key) continue;
    const known = seen.get(key) ?? { name: name.trim(), count: 0 };
    known.count += 1;
    seen.set(key, known);
  }
  return [...seen.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).map((store) => store.name);
}

export const pricesCsv = (items: readonly PriceBookItem[]) => toCsv([
  ['item', 'brand', 'category', 'compare_unit', 'date', 'store', 'price_paid', 'quantity', 'unit', 'unit_price'],
  ...items.flatMap((item) => [...item.observations].sort(newestFirst).map((seen) => [
    item.name, item.brand, item.category, item.compareUnit, seen.date, seen.store, seen.price.toFixed(2), seen.quantity, seen.unit, priceEach(item, seen)?.toFixed(4) ?? '',
  ])),
]);
