import type { BenchmarksPayload, FxRatesPayload, PriceUnit, ProductLookupResult } from './types';

const FX_CACHE_KEY = 'harsh-ledger-fx-cache-v1';
const FX_MAX_AGE_MS = 1000 * 60 * 60 * 6; // 6 hours

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'INR', 'MXN', 'JPY', 'AUD'] as const;

export async function loadBenchmarks(): Promise<BenchmarksPayload | null> {
  try {
    const res = await fetch('/ledger/data/benchmarks.json', { cache: 'no-cache' });
    if (!res.ok) return null;
    const data = (await res.json()) as BenchmarksPayload;
    if (!data || !Array.isArray(data.series)) return null;
    return data;
  } catch {
    return null;
  }
}

export async function fetchFxRates(force = false): Promise<FxRatesPayload | null> {
  let cached: FxRatesPayload | null = null;
  try {
    const raw = localStorage.getItem(FX_CACHE_KEY);
    if (raw) {
      cached = JSON.parse(raw) as FxRatesPayload;
      if (!force && cached.fetchedAt && Date.now() - Date.parse(cached.fetchedAt) < FX_MAX_AGE_MS) {
        return { ...cached, stale: false };
      }
    }
  } catch {
    cached = null;
  }

  try {
    const symbols = CURRENCIES.filter((c) => c !== 'USD').join(',');
    const res = await fetch(`https://api.frankfurter.dev/v1/latest?base=USD&symbols=${symbols}`);
    if (!res.ok) throw new Error('FX request failed');
    const json = (await res.json()) as { base: string; date: string; rates: Record<string, number> };
    if (!json || typeof json.rates !== 'object') throw new Error('Invalid FX response');
    const payload: FxRatesPayload = {
      base: 'USD',
      date: json.date,
      fetchedAt: new Date().toISOString(),
      rates: { USD: 1, ...json.rates },
      stale: false,
    };
    try {
      localStorage.setItem(FX_CACHE_KEY, JSON.stringify(payload));
    } catch {
      // Cache failure does not block live result.
    }
    return payload;
  } catch {
    return cached ? { ...cached, stale: true } : null;
  }
}

export function convertToUsd(amount: number, currency: string, fx: FxRatesPayload | null): { usd: number; rate: number | undefined } {
  if (currency === 'USD') return { usd: round2(amount), rate: 1 };
  const rate = fx?.rates[currency];
  if (!rate || rate <= 0) return { usd: round2(amount), rate: undefined };
  return { usd: round2(amount / rate), rate };
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function parsePackageQuantity(raw: string): { quantity: number; unit: PriceUnit } | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase().replace(/,/g, '');
  const mult = cleaned.match(/(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(fl\.?\s*oz|oz|lbs?|lb|kg|g|ml|l|gal|ct|count|doz|dozen)\b/);
  if (mult) {
    const qty = parseFloat(mult[1]) * parseFloat(mult[2]);
    const unit = normalizeParsedUnit(mult[3]);
    if (unit && Number.isFinite(qty) && qty > 0) return { quantity: qty, unit };
  }
  const single = cleaned.match(/(\d+(?:\.\d+)?)\s*(fl\.?\s*oz|oz|lbs?|lb|kg|g|ml|l|gal|gallon|ct|count|doz|dozen)\b/);
  if (single) {
    const qty = parseFloat(single[1]);
    const unit = normalizeParsedUnit(single[2]);
    if (unit && Number.isFinite(qty) && qty > 0) return { quantity: qty, unit };
  }
  return null;
}

function normalizeParsedUnit(token: string): PriceUnit | null {
  const t = token.replace(/\./g, '').replace(/\s+/g, '');
  if (t === 'floz') return 'fl_oz';
  if (t === 'oz') return 'oz';
  if (t === 'lb' || t === 'lbs') return 'lb';
  if (t === 'kg') return 'kg';
  if (t === 'g') return 'g';
  if (t === 'ml') return 'ml';
  if (t === 'l') return 'l';
  if (t === 'gal' || t === 'gallon') return 'gal';
  if (t === 'ct' || t === 'count') return 'ct';
  if (t === 'doz' || t === 'dozen') return 'doz';
  return null;
}

export async function lookupOpenFoodFacts(query: string): Promise<ProductLookupResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  if (/^\d{8,14}$/.test(trimmed)) {
    const res = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(trimmed)}.json?fields=code,product_name,brands,quantity,image_front_small_url`,
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      status?: number;
      code?: string;
      product?: { product_name?: string; brands?: string; quantity?: string; image_front_small_url?: string };
    };
    if (data.status !== 1 || !data.product?.product_name) return [];
    const parsed = parsePackageQuantity(data.product.quantity ?? '');
    return [
      {
        barcode: data.code ?? trimmed,
        name: data.product.product_name,
        brand: data.product.brands ?? '',
        quantityText: data.product.quantity ?? '',
        parsedQuantity: parsed?.quantity,
        parsedUnit: parsed?.unit,
        imageUrl: data.product.image_front_small_url,
      },
    ];
  }

  const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(trimmed)}&search_simple=1&action=process&json=1&page_size=8&fields=code,product_name,brands,quantity,image_front_small_url`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const data = (await res.json()) as {
    products?: Array<{ code?: string; product_name?: string; brands?: string; quantity?: string; image_front_small_url?: string }>;
  };
  return (data.products ?? [])
    .filter((p) => p.product_name && p.product_name.trim().length > 0)
    .slice(0, 8)
    .map((p) => {
      const parsed = parsePackageQuantity(p.quantity ?? '');
      return {
        barcode: p.code ?? '',
        name: p.product_name!.trim(),
        brand: (p.brands ?? '').trim(),
        quantityText: (p.quantity ?? '').trim(),
        parsedQuantity: parsed?.quantity,
        parsedUnit: parsed?.unit,
        imageUrl: p.image_front_small_url,
      };
    });
}
