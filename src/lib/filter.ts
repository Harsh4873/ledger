import type { Entry, Folder, Kind } from '../types';
import { addDays, isDate, monthOf } from './dates';
import { readAmount } from './money';

export interface Filters {
  q: string;
  folder: string;
  kind: '' | Kind;
  /** Empty for any time, `30-days`, a year, a month, or `dates` for the two below. */
  when: string;
  from: string;
  to: string;
  method: string;
  tag: string;
  min: string;
  max: string;
  sort: 'newest' | 'oldest' | 'largest' | 'smallest';
}

export const NO_FILTERS: Filters = { q: '', folder: '', kind: '', when: '', from: '', to: '', method: '', tag: '', min: '', max: '', sort: 'newest' };

const SORTS = ['newest', 'oldest', 'largest', 'smallest'];

/** Filters can come from a link, so only believable values are kept. */
export function readFilters(params: URLSearchParams): Filters {
  const get = (name: string) => params.get(name) ?? '';
  const kind = get('kind');
  const sort = get('sort');
  return {
    ...NO_FILTERS,
    q: get('q'),
    folder: get('folder'),
    kind: kind === 'expense' || kind === 'income' ? kind : '',
    when: /^(?:30-days|dates|\d{4}(?:-\d{2})?)$/.test(get('when')) ? get('when') : '',
    from: isDate(get('from')) ? get('from') : '',
    to: isDate(get('to')) ? get('to') : '',
    method: get('method'),
    tag: get('tag'),
    min: get('min'),
    max: get('max'),
    sort: (SORTS.includes(sort) ? sort : 'newest') as Filters['sort'],
  };
}

/** Only what differs from the start, to keep links short. */
export const filterParams = (filters: Filters): Record<string, string | undefined> =>
  Object.fromEntries(Object.entries(filters).map(([name, value]) => [name, value === NO_FILTERS[name as keyof Filters] ? undefined : value]));

function between(filters: Filters, now: string): (date: string) => boolean {
  const { when, from, to } = filters;
  if (when === '30-days') {
    const start = addDays(now, -29);
    return (date) => date >= start && date <= now;
  }
  if (when === 'dates') return (date) => (!from || date >= from) && (!to || date <= to);
  if (when.length === 7) return (date) => monthOf(date) === when;
  if (when.length === 4) return (date) => date.startsWith(when);
  return () => true;
}

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function filterEntries(entries: readonly Entry[], filters: Filters, folderOf: (id: string, kind: Kind) => Folder, now: string): Entry[] {
  const inRange = between(filters, now);
  const words = plain(filters.q).split(/\s+/).filter(Boolean);
  const min = readAmount(filters.min);
  const max = readAmount(filters.max);
  const tag = plain(filters.tag);
  const found = entries.filter((entry) => {
    if (filters.kind && entry.kind !== filters.kind) return false;
    if (!inRange(entry.date)) return false;
    const folder = folderOf(entry.folderId, entry.kind);
    if (filters.folder && folder.id !== filters.folder) return false;
    if (filters.method && entry.paymentMethod !== filters.method) return false;
    if (tag && !entry.tags.some((own) => plain(own) === tag)) return false;
    if (min !== null && entry.amountUsd < min) return false;
    if (max !== null && entry.amountUsd > max) return false;
    if (words.length === 0) return true;
    const text = plain([entry.merchant, entry.note, folder.name, ...entry.tags.map((own) => `#${own}`), entry.amountUsd.toFixed(2), entry.amount.toFixed(2), entry.currency].join(' '));
    return words.every((word) => text.includes(word.replace(/[$,]/g, '')));
  });
  const order = filters.sort;
  if (order === 'oldest') found.sort((a, b) => a.date.localeCompare(b.date) || a.createdAtMs - b.createdAtMs);
  else if (order === 'largest') found.sort((a, b) => b.amountUsd - a.amountUsd);
  else if (order === 'smallest') found.sort((a, b) => a.amountUsd - b.amountUsd);
  else found.sort((a, b) => b.date.localeCompare(a.date) || b.createdAtMs - a.createdAtMs);
  return found;
}
