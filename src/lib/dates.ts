/** Dates are plain YYYY-MM-DD text and months are YYYY-MM, so a time zone can never move one. */

const DAY_MS = 86_400_000;

const pad = (value: number) => String(value).padStart(2, '0');

function parts(iso: string): [number, number, number] {
  const [year, month, day] = iso.split('-').map(Number);
  return [year, month, day];
}

const utc = (iso: string) => {
  const [year, month, day] = parts(iso);
  return Date.UTC(year, month - 1, day);
};

const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = parts(value);
  return year > 1900 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(value.slice(0, 7));
}

export function makeDate(year: number, month: number, day: number): string | null {
  const iso = `${String(year).padStart(4, '0')}-${pad(month)}-${pad(day)}`;
  return isDate(iso) ? iso : null;
}

export function today(now = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export const monthOf = (iso: string) => iso.slice(0, 7);
export const dayOf = (iso: string) => Number(iso.slice(8, 10));

export function daysInMonth(month: string): number {
  const [year, index] = month.split('-').map(Number);
  return new Date(Date.UTC(year, index, 0)).getUTCDate();
}

export const firstOf = (month: string) => `${month}-01`;
export const lastOf = (month: string) => `${month}-${pad(daysInMonth(month))}`;

export function addMonths(month: string, count: number): string {
  const [year, index] = month.split('-').map(Number);
  const total = year * 12 + (index - 1) + count;
  return `${String(Math.floor(total / 12)).padStart(4, '0')}-${pad((total % 12) + 1)}`;
}

/** Months from one month to another, both included. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let month = from; month <= to && out.length < 1200; month = addMonths(month, 1)) out.push(month);
  return out;
}

export const addDays = (iso: string, count: number) => fromUtc(utc(iso) + count * DAY_MS);
export const daysBetween = (from: string, to: string) => Math.round((utc(to) - utc(from)) / DAY_MS);

/** Move a date by whole months. `day` is the day it belongs on, which a short month can't always give. */
export function addMonthsToDate(iso: string, count: number, day = dayOf(iso)): string {
  const month = addMonths(monthOf(iso), count);
  return `${month}-${pad(Math.min(day, daysInMonth(month)))}`;
}

/** 0 is Monday. */
export const weekday = (iso: string) => (new Date(utc(iso)).getUTCDay() + 6) % 7;

const show = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(undefined, { ...options, timeZone: 'UTC' }).format(utc(iso));

export const monthLabel = (month: string) => show(firstOf(month), { month: 'long', year: 'numeric' });
export const monthName = (month: string) => show(firstOf(month), { month: 'long' });
export const shortMonth = (month: string) => show(firstOf(month), { month: 'short' });
export const shortDate = (iso: string) => show(iso, { month: 'short', day: 'numeric' });
export const fullDate = (iso: string) => show(iso, { month: 'short', day: 'numeric', year: 'numeric' });

/** The year only shows when it isn't this one. */
export const dateLabel = (iso: string, now: string) => (iso.slice(0, 4) === now.slice(0, 4) ? shortDate(iso) : fullDate(iso));

export function dayLabel(iso: string, now: string): string {
  const away = daysBetween(now, iso);
  if (away === 0) return 'Today';
  if (away === -1) return 'Yesterday';
  if (away === 1) return 'Tomorrow';
  const options: Intl.DateTimeFormatOptions = { weekday: 'long', month: 'long', day: 'numeric' };
  if (iso.slice(0, 4) !== now.slice(0, 4)) options.year = 'numeric';
  return show(iso, options);
}

export function dueLabel(iso: string, now: string): string {
  const away = daysBetween(now, iso);
  if (away === 0) return 'today';
  if (away === 1) return 'tomorrow';
  if (away === -1) return '1 day late';
  if (away < 0) return `${-away} days late`;
  return away <= 14 ? `in ${away} days` : dateLabel(iso, now);
}

/** The date, and how far away it is when that is close enough to help. */
export function dueText(iso: string, now: string): string {
  const [date, away] = [dateLabel(iso, now), dueLabel(iso, now)];
  return date === away ? date : `${date}, ${away}`;
}

export function agoLabel(iso: string, now: string): string {
  const days = daysBetween(iso, now);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  const months = Math.round(days / 30.4);
  if (months < 24) return `${months} months ago`;
  return `${Math.round(days / 365)} years ago`;
}
