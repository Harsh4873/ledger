import { describe, expect, it } from 'vitest';
import { DEFAULT_FOLDERS } from './defaults';
import {
  advanceDueDate,
  computeFolderSlices,
  computeGasStats,
  computeMonthlySeries,
  computeStationLeaderboard,
  computeTopMerchants,
  computeUnitPrice,
  computeWeekdayTotals,
  findCheapestObservation,
  importBankCsv,
  normalizeToMonthly,
  parseQuickReceiptText,
  settleSplitGroup,
} from './finance';
import { parsePackageQuantity } from './apis';
import type { PriceBookItem, SplitGroup, Transaction } from './types';

describe('ledger finance engine', () => {
  it('computes unit prices across compatible units', () => {
    // 2 lb for $8.00 -> $4.00/lb -> $0.25/oz
    expect(computeUnitPrice(8, 2, 'lb', 'oz')).toBeCloseTo(0.25, 4);
    expect(computeUnitPrice(4.8, 2, 'doz', 'doz')).toBeCloseTo(2.4, 4);
    expect(computeUnitPrice(6, 1, 'kg', 'lb')).toBeCloseTo(2.72155, 4);
  });

  it('finds cheapest latest observation per store', () => {
    const item: PriceBookItem = {
      id: 'eggs',
      name: 'Eggs',
      brand: '',
      category: 'Dairy',
      compareUnit: 'doz',
      observations: [
        { id: '1', date: '2026-11-01', store: 'H-E-B', price: 2.0, quantity: 1, unit: 'doz', unitPrice: 2.0 },
        { id: '2', date: '2026-12-01', store: 'H-E-B', price: 3.1, quantity: 1, unit: 'doz', unitPrice: 3.1 },
        { id: '3', date: '2026-12-01', store: 'Costco', price: 4.5, quantity: 2, unit: 'doz', unitPrice: 2.25 },
      ],
    };
    expect(findCheapestObservation(item)?.store).toBe('Costco');
  });

  it('computes gas price per gallon and MPG from sequential odometers', () => {
    const txs: Transaction[] = [
      { id: 'g1', date: '2026-12-01', kind: 'expense', amount: 30, currency: 'USD', amountUsd: 30, folderId: 'f_gas', merchant: 'Costco', note: '', paymentMethod: 'card', tags: [], gallons: 10, odometer: 1000, createdAtMs: 1 },
      { id: 'g2', date: '2026-12-10', kind: 'expense', amount: 36, currency: 'USD', amountUsd: 36, folderId: 'f_gas', merchant: 'Shell', note: '', paymentMethod: 'card', tags: [], gallons: 12, odometer: 1360, createdAtMs: 2 },
    ];
    const stats = computeGasStats(txs);
    expect(stats[0].pricePerGal).toBeCloseTo(3.0, 3);
    expect(stats[0].mpg).toBeUndefined();
    expect(stats[1].mpg).toBeCloseTo(30.0, 3);
    expect(stats[1].costPerMile).toBeCloseTo(0.1, 3);
  });

  it('normalizes recurring cadences and advances due dates', () => {
    expect(normalizeToMonthly(120, 'yearly')).toBeCloseTo(10, 4);
    expect(normalizeToMonthly(30, 'quarterly')).toBeCloseTo(10, 4);
    expect(advanceDueDate('2026-12-01', 'monthly')).toBe('2027-01-01');
  });

  it('settles split groups with minimal transfers', () => {
    const group: SplitGroup = {
      id: 's1',
      name: 'Trip',
      members: ['A', 'B', 'C'],
      expenses: [
        { id: 'e1', date: '2026-12-01', description: 'Hotel', amount: 90, paidBy: 'A', participants: ['A', 'B', 'C'] },
      ],
    };
    const res = settleSplitGroup(group);
    expect(res.total).toBe(90);
    expect(res.balances.A).toBeCloseTo(60, 2);
    expect(res.balances.B).toBeCloseTo(-30, 2);
    expect(res.transfers).toHaveLength(2);
  });

  it('imports CSV statements and skips duplicates', () => {
    const csv = [
      'Date,Description,Amount',
      '2026-12-05,"H-E-B GROCERY",-64.25',
      '2026-12-01,"TAMU STIPEND",1850.00',
    ].join('\n');
    const first = importBankCsv(csv, [], DEFAULT_FOLDERS);
    expect(first.imported).toHaveLength(2);
    expect(first.imported[0].folderId).toBe('f_groceries');
    expect(first.imported[1].kind).toBe('income');
    const second = importBankCsv(csv, first.imported, DEFAULT_FOLDERS);
    expect(second.imported).toHaveLength(0);
    expect(second.skippedDuplicates).toBe(2);
  });

  it('parses package quantities for Open Food Facts items', () => {
    expect(parsePackageQuantity('2 x 16 oz')).toEqual({ quantity: 32, unit: 'oz' });
    expect(parsePackageQuantity('1.5 L')).toEqual({ quantity: 1.5, unit: 'l' });
    expect(parsePackageQuantity('12 fl oz')).toEqual({ quantity: 12, unit: 'fl_oz' });
  });

  it('aggregates folder slices and monthly series', () => {
    const txs: Transaction[] = [
      { id: '1', date: '2026-12-03', kind: 'expense', amount: 100, currency: 'USD', amountUsd: 100, folderId: 'f_groceries', merchant: 'H-E-B', note: '', paymentMethod: 'card', tags: [], createdAtMs: 1 },
      { id: '2', date: '2026-12-04', kind: 'expense', amount: 50, currency: 'USD', amountUsd: 50, folderId: 'f_gas', merchant: 'Shell', note: '', paymentMethod: 'card', tags: [], createdAtMs: 2 },
      { id: '3', date: '2026-12-01', kind: 'income', amount: 500, currency: 'USD', amountUsd: 500, folderId: 'i_assistantship', merchant: 'Stipend', note: '', paymentMethod: 'ach', tags: [], createdAtMs: 3 },
    ];
    const slices = computeFolderSlices(txs, DEFAULT_FOLDERS, 'expense');
    expect(slices[0].folder.id).toBe('f_groceries');
    expect(slices[0].sharePct).toBeCloseTo(66.67, 1);
    const series = computeMonthlySeries(txs, '2026-12', 3);
    expect(series).toHaveLength(3);
    expect(series[2].net).toBeCloseTo(350, 2);
  });

  it('computes weekday totals, top merchants, station leaderboard, and quick receipt lines', () => {
    const txs: Transaction[] = [
      { id: '1', date: '2026-12-21', kind: 'expense', amount: 40, currency: 'USD', amountUsd: 40, folderId: 'f_gas', merchant: 'Costco Gas', note: '', paymentMethod: 'card', tags: [], gallons: 12, createdAtMs: 1 },
      { id: '2', date: '2026-12-22', kind: 'expense', amount: 60, currency: 'USD', amountUsd: 60, folderId: 'f_groceries', merchant: 'H-E-B', note: '', paymentMethod: 'card', tags: [], createdAtMs: 2 },
    ];
    expect(computeWeekdayTotals(txs)).toHaveLength(7);
    expect(computeTopMerchants(txs)[0].merchant).toBe('H-E-B');
    const lb = computeStationLeaderboard(computeGasStats(txs));
    expect(lb[0].station).toBe('Costco Gas');
    const parsed = parseQuickReceiptText('H-E-B $52.10 2026-12-19\n+1850 TAMU Stipend', DEFAULT_FOLDERS);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].folderId).toBe('f_groceries');
    expect(parsed[1].kind).toBe('income');
  });
});
