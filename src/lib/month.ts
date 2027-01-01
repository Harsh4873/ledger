import type { Bill, Entry, Folder, Kind } from '../types';
import { billMatcher, dueDates } from './bills';
import { addMonths, dayOf, daysInMonth, firstOf, lastOf, monthOf } from './dates';
import { noFolder } from './folders';
import { round2, sum } from './money';

export interface Totals {
  spent: number;
  cameIn: number;
  left: number;
  spentCount: number;
  inCount: number;
}

export function totals(entries: readonly Entry[]): Totals {
  let spent = 0;
  let cameIn = 0;
  let spentCount = 0;
  let inCount = 0;
  for (const entry of entries) {
    if (entry.kind === 'expense') {
      spent += entry.amountUsd;
      spentCount += 1;
    } else {
      cameIn += entry.amountUsd;
      inCount += 1;
    }
  }
  return { spent: round2(spent), cameIn: round2(cameIn), left: round2(cameIn - spent), spentCount, inCount };
}

export interface FolderTotal {
  folder: Folder;
  total: number;
  count: number;
}

/** One row per folder, plus "No folder" when entries point at one that is gone. Every entry is counted once. */
export function folderTotals(entries: readonly Entry[], folders: readonly Folder[], kind: Kind): FolderTotal[] {
  const rows = new Map<string, FolderTotal>(
    folders.filter((folder) => folder.kind === kind).map((folder) => [folder.id, { folder, total: 0, count: 0 }]),
  );
  const lost: FolderTotal = { folder: noFolder(kind), total: 0, count: 0 };
  for (const entry of entries) {
    if (entry.kind !== kind) continue;
    const row = rows.get(entry.folderId) ?? lost;
    row.total += entry.amountUsd;
    row.count += 1;
  }
  const out = [...rows.values()].filter((row) => !row.folder.hidden || row.count > 0);
  if (lost.count > 0) out.push(lost);
  return out.map((row) => ({ ...row, total: round2(row.total) }));
}

/** Spending added up day by day. Index 0 is the 1st. */
export function runningSpending(entries: readonly Entry[], month: string): number[] {
  const days = new Array<number>(daysInMonth(month)).fill(0);
  for (const entry of entries) {
    if (entry.kind === 'expense' && monthOf(entry.date) === month) days[dayOf(entry.date) - 1] += entry.amountUsd;
  }
  let running = 0;
  return days.map((amount) => {
    running += amount;
    return round2(running);
  });
}

/**
 * Months before this one that have spending in them, newest first. The very first month is left out
 * when it started partway through, because half a month would drag every average down.
 */
function monthsWithSpending(entries: readonly Entry[], month: string, count: number): string[] {
  const seen = new Set<string>();
  let first = '';
  for (const entry of entries) {
    if (entry.kind !== 'expense') continue;
    seen.add(monthOf(entry.date));
    if (!first || entry.date < first) first = entry.date;
  }
  if (first && dayOf(first) > 5) seen.delete(monthOf(first));
  const out: string[] = [];
  for (let back = 1; back <= 12 && out.length < count; back += 1) {
    const past = addMonths(month, -back);
    if (seen.has(past)) out.push(past);
  }
  return out;
}

export interface UsualMonth {
  /** Average running total for each day of this month. */
  days: number[];
  months: number;
}

/** The average of up to three earlier months, day by day. Null when there is nothing earlier. */
export function usualMonth(entries: readonly Entry[], month: string): UsualMonth | null {
  const past = monthsWithSpending(entries, month, 3).map((key) => runningSpending(entries, key));
  if (past.length === 0) return null;
  const days = Array.from({ length: daysInMonth(month) }, (_, index) =>
    round2(past.reduce((total, run) => total + run[Math.min(index, run.length - 1)], 0) / past.length));
  return { days, months: past.length };
}

const middle = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};

export interface Forecast {
  spent: number;
  /** Bills still to be paid before the month ends. */
  billsLeft: number;
  billsLeftCount: number;
  /** Everything else that usually gets spent in the rest of a month. */
  usual: number;
  total: number;
  /** How the usual spending was worked out. */
  basis: { from: 'past'; months: number } | { from: 'this-month'; days: number };
  incomeLeft: number;
  daysLeft: number;
}

/**
 * Where this month is heading: what is spent, plus the bills that are left, plus what usually gets
 * spent on everything else in the days that are left. Bills are kept apart so rent paid on the 1st
 * is never spread over the rest of the month. Null when there isn't enough to go on.
 */
export function forecast(entries: readonly Entry[], bills: readonly Bill[], now: string): Forecast | null {
  const month = monthOf(now);
  const day = dayOf(now);
  const daysLeft = daysInMonth(month) - day;
  const isBill = billMatcher(bills);
  const thisMonth = entries.filter((entry) => monthOf(entry.date) === month);
  const spent = totals(thisMonth).spent;

  const left = (kind: Kind) => bills
    .filter((bill) => bill.active && bill.kind === kind)
    .flatMap((bill) => dueDates(bill, lastOf(month), firstOf(month)).map(() => bill.amount));
  const billsDue = left('expense');

  const other = (key: string) => entries.filter((entry) =>
    entry.kind === 'expense' && monthOf(entry.date) === key && !isBill(entry));
  const past = monthsWithSpending(entries.filter((entry) => !isBill(entry)), month, 3);

  let usual: number;
  let basis: Forecast['basis'];
  if (daysLeft === 0) {
    usual = 0;
    basis = past.length > 0 ? { from: 'past', months: past.length } : { from: 'this-month', days: day };
  } else if (past.length > 0) {
    // The middle month, so one big purchase doesn't become the expectation.
    usual = middle(past.map((key) => sum(other(key).filter((entry) => dayOf(entry.date) > day), (entry) => entry.amountUsd)));
    basis = { from: 'past', months: past.length };
  } else if (day >= 7 && thisMonth.length > 0) {
    usual = (sum(other(month), (entry) => entry.amountUsd) / day) * daysLeft;
    basis = { from: 'this-month', days: day };
  } else {
    return null;
  }
  const billsLeft = round2(billsDue.reduce((total, amount) => total + amount, 0));
  usual = round2(usual);
  return {
    spent,
    billsLeft,
    billsLeftCount: billsDue.length,
    usual,
    total: round2(spent + billsLeft + usual),
    basis,
    incomeLeft: round2(left('income').reduce((total, amount) => total + amount, 0)),
    daysLeft,
  };
}

export interface Change {
  folder: Folder;
  now: number;
  before: number;
  difference: number;
}

/** The folders that moved the most between two sets of entries, biggest change first. */
export function changes(current: readonly Entry[], before: readonly Entry[], folders: readonly Folder[], limit = 5): Change[] {
  const old = new Map(folderTotals(before, folders, 'expense').map((row) => [row.folder.id, row.total]));
  const rows = folderTotals(current, folders, 'expense').map((row) => {
    const was = old.get(row.folder.id) ?? 0;
    old.delete(row.folder.id);
    return { folder: row.folder, now: row.total, before: was, difference: round2(row.total - was) };
  });
  for (const [id, was] of old) {
    if (was > 0) {
      const folder = folders.find((item) => item.id === id) ?? noFolder('expense');
      rows.push({ folder, now: 0, before: was, difference: -was });
    }
  }
  return rows
    .filter((row) => Math.abs(row.difference) >= 1)
    .sort((a, b) => Math.abs(b.difference) - Math.abs(a.difference))
    .slice(0, limit);
}
