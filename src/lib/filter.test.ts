import { describe, expect, it } from 'vitest';
import type { Kind } from '../types';
import { NO_FILTERS, filterEntries, filterParams, readFilters, type Filters } from './filter';
import { noFolder } from './folders';
import { entry, folders } from './test-data';

const folderOf = (id: string, kind: Kind) => folders.find((folder) => folder.id === id) ?? noFolder(kind);
const list = [
  entry({ id: 'cafe', merchant: 'Café Azul', folderId: 'f_restaurants', amount: 12.5, date: '2026-12-20', tags: ['Trip'], note: 'with Alex' }),
  entry({ id: 'rent', merchant: 'Rent', folderId: 'f_housing', amount: 900, date: '2026-12-01', paymentMethod: 'ach' }),
  entry({ id: 'pay', merchant: 'Paycheck', kind: 'income', folderId: 'i_internship', amount: 1200, date: '2026-11-27' }),
  entry({ id: 'lost', merchant: 'Kiosk', folderId: 'gone', amount: 3, date: '2025-12-31' }),
];
const find = (over: Partial<Filters>) => filterEntries(list, { ...NO_FILTERS, ...over }, folderOf, '2026-12-25').map((item) => item.id);

describe('finding entries', () => {
  it('searches names, notes, folders, tags and amounts, with or without accents', () => {
    expect(find({ q: 'cafe azul' })).toEqual(['cafe']);
    expect(find({ q: 'ALEX restaurants' })).toEqual(['cafe']);
    expect(find({ q: '#trip' })).toEqual(['cafe']);
    expect(find({ q: '$900' })).toEqual(['rent']);
    expect(find({ q: 'cafe rent' })).toEqual([]);
  });

  it('narrows by date, folder, type, amount and how it was paid', () => {
    expect(find({ when: '2026-12' })).toEqual(['cafe', 'rent']);
    expect(find({ when: '2025' })).toEqual(['lost']);
    expect(find({ when: '30-days' })).toEqual(['cafe', 'rent', 'pay']);
    expect(find({ when: 'dates', from: '2026-11-27', to: '2026-12-01' })).toEqual(['rent', 'pay']);
    expect(find({ folder: 'none' })).toEqual(['lost']);
    expect(find({ kind: 'income' })).toEqual(['pay']);
    expect(find({ min: '10', max: '1,000' })).toEqual(['cafe', 'rent']);
    expect(find({ method: 'ach' })).toEqual(['rent']);
    expect(find({ tag: 'trip' })).toEqual(['cafe']);
  });

  it('sorts by date or by amount', () => {
    expect(find({ sort: 'oldest' })[0]).toBe('lost');
    expect(find({ sort: 'largest' })).toEqual(['pay', 'rent', 'cafe', 'lost']);
    expect(find({ sort: 'smallest' })[0]).toBe('lost');
  });

  it('goes into a link and back', () => {
    const filters: Filters = { ...NO_FILTERS, folder: 'f_gas', when: '2026-12', sort: 'largest' };
    const params = new URLSearchParams(Object.entries(filterParams(filters)).filter((pair): pair is [string, string] => Boolean(pair[1])));
    expect(params.toString()).toBe('folder=f_gas&when=2026-12&sort=largest');
    expect(readFilters(params)).toEqual(filters);
    expect(readFilters(new URLSearchParams('when=whenever&kind=gift&sort=up&from=soon'))).toEqual(NO_FILTERS);
  });
});
