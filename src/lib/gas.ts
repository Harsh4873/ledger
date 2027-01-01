import type { AverageSeries, Entry } from '../types';
import { toCsv } from './csv';
import { daysBetween } from './dates';
import { nameKey } from './folders';
import { round2 } from './money';

export interface FillUp {
  entry: Entry;
  gallons: number;
  total: number;
  price: number;
  electric: boolean;
  /** Miles since the last full tank, set on the fill-up that completes the measurement. */
  miles?: number;
  /** Fuel used for those miles, including any part fills along the way. */
  used?: number;
  mpg?: number;
  costPerMile?: number;
  /** The odometer is lower than last time, so it was mistyped or belongs to another car. */
  odometerDropped?: boolean;
  average?: { value: number; date: string };
  /** Dollars per gallon above (+) or below (-) the average that week. */
  versusAverage?: number;
}

/** The average for the week a date falls in. Null when the published prices don't reach that far. */
export function averageOn(series: AverageSeries | undefined, date: string): { value: number; date: string } | null {
  if (!series) return null;
  let found: { value: number; date: string } | null = null;
  for (const point of series.history) {
    if (point.date > date) break;
    found = point;
  }
  return found && daysBetween(found.date, date) <= 20 ? found : null;
}

/**
 * Fill-ups, oldest first. Miles per gallon is only worked out between two full tanks, and counts all
 * the fuel bought in between, so a part fill or a missing odometer reading never skews it.
 */
export function fillUps(entries: readonly Entry[], series?: AverageSeries): FillUp[] {
  const fills = entries
    .filter((entry) => entry.kind === 'expense' && (entry.gallons ?? 0) > 0)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.odometer !== undefined && b.odometer !== undefined ? a.odometer - b.odometer : 0) || a.createdAtMs - b.createdAtMs);

  let start: number | null = null;
  let used = 0;
  let cost = 0;
  return fills.map((entry) => {
    const gallons = entry.gallons!;
    const fill: FillUp = {
      entry, gallons, total: entry.amountUsd, price: entry.amountUsd / gallons, electric: entry.fuelGrade === 'ev',
    };
    const average = fill.electric ? null : averageOn(series, entry.date);
    if (average) {
      fill.average = average;
      fill.versusAverage = fill.price - average.value;
    }
    if (entry.skippedFill) start = null;
    used += gallons;
    cost += entry.amountUsd;
    const odometer = entry.odometer ?? 0;
    if (odometer > 0 && !entry.partialFill) {
      if (start !== null && odometer > start) {
        fill.miles = odometer - start;
        fill.used = used;
        fill.mpg = fill.miles / used;
        fill.costPerMile = cost / fill.miles;
      } else if (start !== null) {
        fill.odometerDropped = true;
      }
      start = odometer;
      used = 0;
      cost = 0;
    } else if (start === null) {
      used = 0;
      cost = 0;
    }
    return fill;
  });
}

export interface GasTotals {
  spent: number;
  gallons: number;
  /** Price per gallon over everything bought. */
  price: number | null;
  /** Total miles over total fuel, not an average of averages. */
  mpg: number | null;
  costPerMile: number | null;
  miles: number;
  /** Average difference from the published price, weighted by gallons. */
  versusAverage: number | null;
  /** Gallons bought in weeks that have a published benchmark price. */
  comparedGallons: number;
}

export function gasTotals(fills: readonly FillUp[]): GasTotals {
  let spent = 0;
  let gallons = 0;
  let miles = 0;
  let used = 0;
  let milesCost = 0;
  let compared = 0;
  let difference = 0;
  for (const fill of fills) {
    spent += fill.total;
    gallons += fill.gallons;
    if (fill.miles && fill.used) {
      miles += fill.miles;
      used += fill.used;
      milesCost += fill.costPerMile! * fill.miles;
    }
    if (fill.versusAverage !== undefined) {
      compared += fill.gallons;
      difference += fill.versusAverage * fill.gallons;
    }
  }
  return {
    spent: round2(spent),
    gallons: round2(gallons),
    price: gallons > 0 ? spent / gallons : null,
    mpg: used > 0 ? miles / used : null,
    costPerMile: miles > 0 ? milesCost / miles : null,
    miles,
    versusAverage: compared > 0 ? difference / compared : null,
    comparedGallons: round2(compared),
  };
}

export interface Station {
  name: string;
  visits: number;
  gallons: number;
  spent: number;
  price: number;
  lastPrice: number;
  lastDate: string;
  versusAverage: number | null;
}

/** Stations, cheapest first. Compared with the average that week, so an old visit when gas was cheap isn't a win. */
export function stations(fills: readonly FillUp[]): Station[] {
  const groups = new Map<string, FillUp[]>();
  for (const fill of fills) {
    const key = nameKey(fill.entry.merchant) || 'unknown';
    const group = groups.get(key);
    if (group) group.push(fill);
    else groups.set(key, [fill]);
  }
  const out = [...groups.values()].map((group) => {
    const all = gasTotals(group);
    const last = group[group.length - 1];
    return {
      name: last.entry.merchant || 'Unnamed station',
      visits: group.length,
      gallons: all.gallons,
      spent: all.spent,
      price: all.price ?? 0,
      lastPrice: last.price,
      lastDate: last.entry.date,
      versusAverage: all.versusAverage,
    };
  });
  const comparable = out.every((station) => station.versusAverage !== null);
  return out.sort((a, b) => {
    if (comparable) return a.versusAverage! - b.versusAverage!;
    if ((a.versusAverage !== null) !== (b.versusAverage !== null)) return a.versusAverage !== null ? -1 : 1;
    return a.versusAverage !== null && b.versusAverage !== null ? a.versusAverage - b.versusAverage : a.price - b.price;
  });
}

export function fillUpsCsv(fills: readonly FillUp[]): string {
  return toCsv([
    ['date', 'station', 'grade', 'gallons_or_kwh', 'total_usd', 'price_per_unit', 'odometer', 'miles', 'mpg_or_mi_per_kwh', 'cost_per_mile', 'vs_average', 'partial_fill', 'skipped_fill'],
    ...[...fills].sort((a, b) => b.entry.date.localeCompare(a.entry.date) || b.entry.createdAtMs - a.entry.createdAtMs).map((fill) => [
      fill.entry.date,
      fill.entry.merchant,
      fill.entry.fuelGrade ?? '',
      fill.gallons.toFixed(3),
      fill.total.toFixed(2),
      fill.price.toFixed(3),
      fill.entry.odometer,
      fill.miles !== undefined ? Math.round(fill.miles) : undefined,
      fill.mpg !== undefined ? fill.mpg.toFixed(2) : undefined,
      fill.costPerMile !== undefined ? fill.costPerMile.toFixed(3) : undefined,
      fill.versusAverage !== undefined ? fill.versusAverage.toFixed(3) : undefined,
      fill.entry.partialFill ? 'yes' : '',
      fill.entry.skippedFill ? 'yes' : '',
    ]),
  ]);
}
