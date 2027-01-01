import { round2 } from '../lib/money';

/** The currencies an entry can be in. Rates come from the European Central Bank through frankfurter.dev. */
export const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'INR', 'MXN', 'JPY', 'AUD'] as const;

const KEY = 'harsh-ledger-fx-cache-v1';
const FRESH_MS = 6 * 60 * 60 * 1000;

export interface Rates {
  /** The day the rates were published. */
  date: string;
  /** Units of each currency for one dollar. */
  rates: Record<string, number>;
  /** Saved from an earlier visit because the service couldn't be reached. */
  old: boolean;
}

interface Saved {
  date: string;
  fetchedAt: string;
  rates: Record<string, number>;
}

function readSaved(): Saved | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null;
    return saved && typeof saved.date === 'string' && saved.rates && typeof saved.rates === 'object' ? saved : null;
  } catch {
    return null;
  }
}

const byDate = new Map<string, Rates>();

/** Rates for a day, or the latest ones. A weekend gets Friday's, because none are published. Null when none are known. */
export async function ratesOn(date: string, now: string): Promise<Rates | null> {
  const latest = date >= now;
  const saved = latest ? readSaved() : null;
  if (saved && Date.now() - Date.parse(saved.fetchedAt) < FRESH_MS) return { date: saved.date, rates: saved.rates, old: false };
  const known = byDate.get(date);
  if (known && !latest) return known;
  try {
    const symbols = CURRENCIES.filter((currency) => currency !== 'USD').join(',');
    const response = await fetch(`https://api.frankfurter.dev/v1/${latest ? 'latest' : date}?base=USD&symbols=${symbols}`);
    if (!response.ok) throw new Error('No rates');
    const body = await response.json() as { date?: string; rates?: Record<string, number> };
    if (!body.date || !body.rates) throw new Error('No rates');
    const found: Rates = { date: body.date, rates: { USD: 1, ...body.rates }, old: false };
    byDate.set(date, found);
    if (latest) {
      try {
        localStorage.setItem(KEY, JSON.stringify({ base: 'USD', date: found.date, fetchedAt: new Date().toISOString(), rates: found.rates, stale: false }));
      } catch {
        // The rates still work for this visit.
      }
    }
    return found;
  } catch {
    const last = readSaved();
    return latest && last ? { date: last.date, rates: last.rates, old: true } : null;
  }
}

/** Dollars for an amount, or null when there is no rate. It never guesses. */
export function toDollars(amount: number, currency: string, rates: Rates | null): number | null {
  if (currency === 'USD') return round2(amount);
  const rate = rates?.rates[currency];
  return rate && rate > 0 ? round2(amount / rate) : null;
}

/** Convert between two currencies without intermediate rounding loss. */
export function convertAmount(amount: number, from: string, to: string, rates: Rates | null): number | null {
  if (from === to) return round2(amount);
  const fromRate = from === 'USD' ? 1 : rates?.rates[from];
  const toRate = to === 'USD' ? 1 : rates?.rates[to];
  if (!fromRate || fromRate <= 0 || !toRate || toRate <= 0) return null;
  return round2((amount / fromRate) * toRate);
}
