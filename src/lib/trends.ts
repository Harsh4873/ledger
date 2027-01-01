import type { Bill, Entry, Folder, Kind } from '../types';
import { daysBetween, monthOf, monthsBetween, weekday } from './dates';
import { nameKey, noFolder } from './folders';
import { round2, sum } from './money';

export interface MonthTotals {
  month: string;
  spent: number;
  cameIn: number;
  left: number;
}

export function byMonth(entries: readonly Entry[], from: string, to: string): MonthTotals[] {
  const rows = new Map(monthsBetween(from, to).map((month) => [month, { month, spent: 0, cameIn: 0, left: 0 }]));
  for (const entry of entries) {
    const row = rows.get(monthOf(entry.date));
    if (!row) continue;
    if (entry.kind === 'expense') row.spent += entry.amountUsd;
    else row.cameIn += entry.amountUsd;
  }
  return [...rows.values()].map((row) => ({
    month: row.month, spent: round2(row.spent), cameIn: round2(row.cameIn), left: round2(row.cameIn - row.spent),
  }));
}

export interface FolderMonths {
  folder: Folder;
  /** One total per month, in the same order as the months asked for. */
  months: number[];
  total: number;
  /** Over the full months, or over all of them when there isn't one yet. */
  average: number;
}

/** A table of folders by month, biggest first. Folders with nothing in them are left out. `full` names the months to average. */
export function foldersByMonth(entries: readonly Entry[], folders: readonly Folder[], months: readonly string[], kind: Kind, full: readonly string[] = months): FolderMonths[] {
  const at = new Map(months.map((month, index) => [month, index]));
  const counted = full.length > 0 ? full.flatMap((month) => at.get(month) ?? []) : months.map((_, index) => index);
  const known = new Map(folders.map((folder) => [folder.id, folder]));
  const lost = noFolder(kind);
  const rows = new Map<string, FolderMonths>();
  for (const entry of entries) {
    const index = at.get(monthOf(entry.date));
    if (index === undefined || entry.kind !== kind) continue;
    const folder = known.get(entry.folderId) ?? lost;
    let row = rows.get(folder.id);
    if (!row) {
      row = { folder, months: months.map(() => 0), total: 0, average: 0 };
      rows.set(folder.id, row);
    }
    row.months[index] += entry.amountUsd;
    row.total += entry.amountUsd;
  }
  return [...rows.values()]
    .map((row) => ({
      ...row, months: row.months.map(round2), total: round2(row.total),
      average: round2(sum(counted, (index) => row.months[index]) / Math.max(1, counted.length)),
    }))
    .sort((a, b) => b.total - a.total);
}

export interface Place {
  key: string;
  name: string;
  total: number;
  visits: number;
  average: number;
}

/** Where the money went, with different spellings of the same place added together. */
export function places(entries: readonly Entry[], limit = 10): Place[] {
  const rows = new Map<string, { name: string; date: string; total: number; visits: number }>();
  for (const entry of entries) {
    if (entry.kind !== 'expense') continue;
    const key = nameKey(entry.merchant) || 'no name';
    const row = rows.get(key) ?? { name: '', date: '', total: 0, visits: 0 };
    if (entry.date >= row.date) {
      row.name = entry.merchant || 'No name';
      row.date = entry.date;
    }
    row.total += entry.amountUsd;
    row.visits += 1;
    rows.set(key, row);
  }
  return [...rows]
    .map(([key, row]) => ({ key, name: row.name, total: round2(row.total), visits: row.visits, average: round2(row.total / row.visits) }))
    .sort((a, b) => b.total - a.total)
    .slice(0, limit);
}

export interface WeekdayTotal {
  /** 0 is Monday. */
  day: number;
  total: number;
  /** Average for one such day, counting the days nothing was spent. */
  average: number;
}

export function byWeekday(entries: readonly Entry[], from: string, to: string): WeekdayTotal[] {
  const totals = new Array<number>(7).fill(0);
  for (const entry of entries) {
    if (entry.kind === 'expense' && entry.date >= from && entry.date <= to) totals[weekday(entry.date)] += entry.amountUsd;
  }
  const length = Math.max(0, daysBetween(from, to) + 1);
  const start = weekday(from);
  return totals.map((total, day) => {
    const first = (day - start + 7) % 7;
    const count = first < length ? Math.floor((length - 1 - first) / 7) + 1 : 0;
    return { day, total: round2(total), average: count > 0 ? round2(total / count) : 0 };
  });
}

export interface TagTotal {
  tag: string;
  total: number;
  count: number;
}

export function byTag(entries: readonly Entry[]): TagTotal[] {
  const rows = new Map<string, TagTotal>();
  for (const entry of entries) {
    if (entry.kind !== 'expense') continue;
    for (const tag of new Set(entry.tags.map((value) => value.trim().toLowerCase()).filter(Boolean))) {
      const row = rows.get(tag) ?? { tag, total: 0, count: 0 };
      row.total += entry.amountUsd;
      row.count += 1;
      rows.set(tag, row);
    }
  }
  return [...rows.values()].map((row) => ({ ...row, total: round2(row.total) })).sort((a, b) => b.total - a.total);
}

/** The biggest one-off spending: one entry for each place, without bills, which would fill the list with rent. */
export function biggest(entries: readonly Entry[], bills: readonly Bill[], limit = 5): Entry[] {
  const seen = new Set(bills.map((bill) => nameKey(bill.name)));
  return entries
    .filter((entry) => entry.kind === 'expense' && !entry.billId)
    .sort((a, b) => b.amountUsd - a.amountUsd)
    .filter((entry) => {
      const key = nameKey(entry.merchant) || entry.id;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit);
}

export interface YearSummary {
  year: string;
  entryCount: number;
  spent: number;
  cameIn: number;
  saved: number;
  savingsRatePct: number | null;
  biggestMonth: MonthTotals | null;
  topFolder: { name: string; total: number } | null;
  topPlace: Place | null;
  gallons: number;
}

export function yearSummary(entries: readonly Entry[], folders: readonly Folder[], year: string): YearSummary {
  const inYear = entries.filter((entry) => entry.date.startsWith(`${year}-`));
  const months = byMonth(inYear, `${year}-01`, `${year}-12`);
  const spent = round2(sum(months, (row) => row.spent));
  const cameIn = round2(sum(months, (row) => row.cameIn));
  const saved = round2(cameIn - spent);
  const savingsRatePct = cameIn > 0 ? Math.round((saved / cameIn) * 100) : null;
  const biggestMonth = months.reduce<MonthTotals | null>((best, row) => (row.spent > 0 && (!best || row.spent > best.spent) ? row : best), null);
  const folderRows = foldersByMonth(inYear, folders, months.map((m) => m.month), 'expense');
  const topPlace = places(inYear, 1)[0] ?? null;
  const gallons = round2(sum(inYear.filter((entry) => entry.kind === 'expense' && entry.fuelGrade !== 'ev' && (entry.gallons ?? 0) > 0), (entry) => entry.gallons ?? 0));
  return {
    year,
    entryCount: inYear.length,
    spent,
    cameIn,
    saved,
    savingsRatePct,
    biggestMonth,
    topFolder: folderRows[0] ? { name: folderRows[0].folder.name, total: folderRows[0].total } : null,
    topPlace,
    gallons,
  };
}
