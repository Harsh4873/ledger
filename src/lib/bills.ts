import type { Bill, Cadence, Entry, Kind } from '../types';
import { addDays, addMonthsToDate, dayOf, daysBetween, daysInMonth, monthOf } from './dates';
import { nameKey } from './folders';
import { round2 } from './money';

export const CADENCES: Array<[Cadence, string]> = [
  ['weekly', 'Every week'],
  ['biweekly', 'Every 2 weeks'],
  ['monthly', 'Every month'],
  ['quarterly', 'Every 3 months'],
  ['halfyear', 'Every 6 months'],
  ['yearly', 'Every year'],
];

export const cadenceLabel = (cadence: Cadence) => CADENCES.find(([id]) => id === cadence)?.[1] ?? 'Every month';

const STEP: Record<Cadence, { days?: number; months?: number; perYear: number }> = {
  weekly: { days: 7, perYear: 52 },
  biweekly: { days: 14, perYear: 26 },
  monthly: { months: 1, perYear: 12 },
  quarterly: { months: 3, perYear: 4 },
  halfyear: { months: 6, perYear: 2 },
  yearly: { months: 12, perYear: 1 },
};

export const isCadence = (value: unknown): value is Cadence => typeof value === 'string' && value in STEP;

export const perYear = (amount: number, cadence: Cadence) => amount * STEP[cadence].perYear;
export const perMonth = (amount: number, cadence: Cadence) => perYear(amount, cadence) / 12;

/** The due date after this one. A bill due on the 31st is due on the 30th in June and the 31st again in July. */
export function nextDue(iso: string, cadence: Cadence, dueDay = dayOf(iso)): string {
  const step = STEP[cadence];
  return step.days ? addDays(iso, step.days) : addMonthsToDate(iso, step.months!, dueDay);
}

/** Every due date from the next one to `until`, that date included. */
export function dueDates(bill: Bill, until: string, from = ''): string[] {
  const out: string[] = [];
  let due = bill.nextDueDate;
  for (let guard = 0; due <= until && guard < 1000; guard += 1) {
    if (due >= from) out.push(due);
    due = nextDue(due, bill.cadence, bill.dueDay);
  }
  return out;
}

export interface DueBill {
  bill: Bill;
  date: string;
  /** Only the first unpaid date can be marked paid. */
  first: boolean;
}

/** What is due from now until `until`, earliest first. Anything late comes first of all. */
export function upcoming(bills: readonly Bill[], until: string, kind?: Kind): DueBill[] {
  const out: DueBill[] = [];
  for (const bill of bills) {
    if (!bill.active || (kind && bill.kind !== kind)) continue;
    dueDates(bill, until).forEach((date, index) => out.push({ bill, date, first: index === 0 }));
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.bill.name.localeCompare(b.bill.name));
}

export interface RegularTotals {
  billsMonthly: number;
  billsYearly: number;
  incomeMonthly: number;
  incomeYearly: number;
}

export function regularTotals(bills: readonly Bill[]): RegularTotals {
  let out = 0;
  let income = 0;
  for (const bill of bills) {
    if (!bill.active) continue;
    if (bill.kind === 'expense') out += perYear(bill.amount, bill.cadence);
    else income += perYear(bill.amount, bill.cadence);
  }
  return { billsMonthly: round2(out / 12), billsYearly: round2(out), incomeMonthly: round2(income / 12), incomeYearly: round2(income) };
}

/** What has to be paid before the next money comes in. */
export function untilNextIncome(bills: readonly Bill[], now: string): { date: string; name: string; amount: number; due: number; count: number } | null {
  const horizon = addDays(now, 62);
  const income = upcoming(bills, horizon, 'income').find((item) => item.date > now);
  if (!income) return null;
  const before = upcoming(bills, addDays(income.date, -1), 'expense');
  return {
    date: income.date,
    name: income.bill.name,
    amount: income.bill.amount,
    due: round2(before.reduce((total, item) => total + item.bill.amount, 0)),
    count: before.length,
  };
}

/** Tells whether an entry was a bill: it was logged from one, or it has the same name as one. */
export function billMatcher(bills: readonly Bill[]): (entry: Entry) => boolean {
  const ids = new Set(bills.map((bill) => bill.id));
  const keys = new Set(bills.map((bill) => `${bill.kind}:${nameKey(bill.name)}`));
  return (entry) => (entry.billId !== undefined && ids.has(entry.billId)) || keys.has(`${entry.kind}:${nameKey(entry.merchant)}`);
}

/** Past payments of a bill, newest first. */
export function payments(bill: Bill, entries: readonly Entry[]): Entry[] {
  const key = nameKey(bill.name);
  return entries
    .filter((entry) => entry.kind === bill.kind && (entry.billId === bill.id || (!entry.billId && nameKey(entry.merchant) === key)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAtMs - a.createdAtMs);
}

/** The date to put on a payment: the due date once it has passed, otherwise today. */
export const paidDate = (due: string, now: string) => (due < now ? due : now);

/** Bills whose payment is among these entries. Each match links the entry and moves the bill on. */
export function matchPayments(added: readonly Entry[], bills: readonly Bill[]): { entries: Entry[]; bills: Bill[] } {
  const current = new Map(bills.map((bill) => [bill.id, bill]));
  const moved = new Set<string>();
  const order = [...added].sort((a, b) => a.date.localeCompare(b.date));
  const linked = new Map<string, Entry>();
  for (const entry of order) {
    if (entry.billId) continue;
    const key = nameKey(entry.merchant);
    for (const bill of current.values()) {
      if (!bill.active || bill.kind !== entry.kind || nameKey(bill.name) !== key) continue;
      const window = bill.cadence === 'weekly' ? 3 : bill.cadence === 'biweekly' ? 6 : 12;
      if (Math.abs(daysBetween(bill.nextDueDate, entry.date)) > window) continue;
      if (!bill.varies && Math.abs(entry.amountUsd - bill.amount) > Math.max(2, bill.amount * 0.25)) continue;
      linked.set(entry.id, { ...entry, billId: bill.id });
      current.set(bill.id, {
        ...bill,
        nextDueDate: nextDue(bill.nextDueDate, bill.cadence, bill.dueDay),
        ...(bill.varies ? { amount: round2(entry.amountUsd) } : {}),
      });
      moved.add(bill.id);
      break;
    }
  }
  return {
    entries: added.map((entry) => linked.get(entry.id) ?? entry),
    bills: [...moved].map((id) => current.get(id)!),
  };
}

export interface RepeatFound {
  key: string;
  name: string;
  kind: Kind;
  folderId: string;
  cadence: Cadence;
  amount: number;
  varies: boolean;
  nextDueDate: string;
  dueDay: number;
  times: number;
}

const RHYTHMS: Array<{ cadence: Cadence; low: number; high: number; needed: number }> = [
  { cadence: 'weekly', low: 6, high: 8, needed: 4 },
  { cadence: 'biweekly', low: 13, high: 15, needed: 3 },
  { cadence: 'monthly', low: 26, high: 35, needed: 3 },
  { cadence: 'quarterly', low: 85, high: 97, needed: 3 },
  { cadence: 'halfyear', low: 175, high: 190, needed: 2 },
  { cadence: 'yearly', low: 355, high: 375, needed: 2 },
];

const middle = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};

/** The next date in a run of payments, allowing for ones that landed a few days early or late. */
function expectNext(run: Entry[], cadence: Cadence): { due: string; dueDay: number } {
  const last = run[run.length - 1].date;
  const months = STEP[cadence].months;
  if (!months) {
    const due = nextDue(last, cadence);
    return { due, dueDay: dayOf(due) };
  }
  const atMonthEnd = run.every((entry) => dayOf(entry.date) >= daysInMonth(monthOf(entry.date)) - 1);
  const dueDay = atMonthEnd ? 31 : Math.round(middle(run.map((entry) => dayOf(entry.date))));
  const expected = addMonthsToDate(last, months);
  const near = [-1, 0, 1].map((shift) => addMonthsToDate(expected, shift, dueDay)).filter((date) => date > last);
  near.sort((a, b) => Math.abs(daysBetween(expected, a)) - Math.abs(daysBetween(expected, b)));
  return { due: near[0], dueDay };
}

/** Find entries that keep coming back on a schedule at about the same amount and aren't bills yet. */
export function findRepeats(entries: readonly Entry[], bills: readonly Bill[], ignored: readonly string[], now: string): RepeatFound[] {
  const isBill = billMatcher(bills);
  const skip = new Set(ignored);
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) {
    if (isBill(entry) || entry.gallons || entry.date > now) continue;
    const merchantKey = nameKey(entry.merchant);
    if (!merchantKey) continue;
    const key = `${entry.kind}:${merchantKey}`;
    if (skip.has(key)) continue;
    const group = groups.get(key);
    if (group) group.push(entry);
    else groups.set(key, [entry]);
  }

  const found: RepeatFound[] = [];
  for (const [key, group] of groups) {
    if (group.length < 2) continue;
    group.sort((a, b) => a.date.localeCompare(b.date));
    const gaps = group.slice(1).map((entry, index) => daysBetween(group[index].date, entry.date));
    const usual = middle(gaps);
    const rhythm = RHYTHMS.find((option) => usual >= option.low && usual <= option.high);
    if (!rhythm || group.length < rhythm.needed) continue;
    const recent = group.slice(-6);
    const recentGaps = recent.slice(1).map((entry, index) => daysBetween(recent[index].date, entry.date));
    if (recentGaps.filter((gap) => gap >= rhythm.low - 1 && gap <= rhythm.high + 2).length < recentGaps.length * 0.7) continue;
    const amounts = recent.map((entry) => entry.amountUsd);
    const typical = middle(amounts);
    const spread = Math.max(...amounts.map((amount) => Math.abs(amount - typical))) / typical;
    if (!(typical > 0) || spread > 0.35) continue;
    const last = group[group.length - 1];
    // It has stopped if a whole cycle went by without one.
    if (daysBetween(last.date, now) > rhythm.high * 1.6) continue;
    const { due, dueDay } = expectNext(recent, rhythm.cadence);
    found.push({
      key,
      name: last.merchant,
      kind: last.kind,
      folderId: last.folderId,
      cadence: rhythm.cadence,
      amount: round2(last.amountUsd),
      varies: spread > 0.02,
      nextDueDate: due,
      dueDay,
      times: group.length,
    });
  }
  return found.sort((a, b) => perYear(b.amount, b.cadence) - perYear(a.amount, a.cadence));
}
