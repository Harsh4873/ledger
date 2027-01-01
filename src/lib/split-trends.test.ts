import { describe, expect, it } from 'vitest';
import type { Bill, SplitExpense, SplitGroup } from '../types';
import { settle, settleText, shareCents } from './split';
import { entry, folders } from './test-data';
import { biggest, byMonth, byTag, byWeekday, foldersByMonth, places, yearSummary } from './trends';

const people = ['Me', 'Alex', 'Jordan'];
const spent = (over: Partial<SplitExpense>): SplitExpense => ({ id: 'e1', date: '2026-12-01', description: 'Dinner', amount: 30, paidBy: 'Me', participants: people, ...over });
const group = (expenses: SplitExpense[], members = people): SplitGroup => ({ id: 'g', name: 'Trip', members, me: 'Me', expenses });
const add = (values: number[]) => Math.round(values.reduce((total, value) => total + value, 0) * 100);

describe('splitting', () => {
  it('shares every cent, and different people get the odd one', () => {
    const shares = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => shareCents(spent({ id, amount: 10 }), people));
    for (const share of shares) expect(Object.values(share).reduce((total, value) => total + value, 0)).toBe(1000);
    expect(new Set(shares.map((share) => Object.keys(share).find((name) => share[name] === 334))).size).toBeGreaterThan(1);
  });

  it('settles up exactly', () => {
    const summary = settle(group([spent({ id: '1', amount: 100 }), spent({ id: '2', amount: 10.01, paidBy: 'Alex' }), spent({ id: '3', amount: 0.05, paidBy: 'Jordan' })]));
    expect(add(Object.values(summary.balances))).toBe(0);
    const after = { ...summary.balances };
    for (const transfer of summary.transfers) {
      after[transfer.from] += transfer.amount;
      after[transfer.to] -= transfer.amount;
    }
    expect(Object.values(after).every((value) => Math.abs(value) < 0.001)).toBe(true);
    expect(summary.total).toBe(110.06);
  });

  it('only charges the people who took part, or by exact amounts', () => {
    expect(settle(group([spent({ participants: ['Me', 'Alex'] })])).balances).toEqual({ Me: 15, Alex: -15, Jordan: 0 });
    expect(settle(group([spent({ shares: { Alex: 20, Jordan: 10 } })])).balances).toEqual({ Me: 30, Alex: -20, Jordan: -10 });
    // Amounts that don't add up fall back to an even split instead of losing money.
    expect(settle(group([spent({ shares: { Alex: 5 } })])).balances).toEqual({ Me: 20, Alex: -10, Jordan: -10 });
  });

  it('takes payments off what is owed without counting them as spending', () => {
    const summary = settle(group([spent({}), spent({ id: 'p', amount: 10, paidBy: 'Alex', participants: ['Me'], payment: true })]));
    expect(summary).toMatchObject({ total: 30, balances: { Me: 10, Alex: 0, Jordan: -10 }, transfers: [{ from: 'Jordan', to: 'Me', amount: 10 }] });
  });

  it('writes a message to send', () => {
    const text = settleText(group([spent({})]));
    expect(text).toContain('Alex pays Me $10.00');
    expect(settleText(group([]))).toContain('Everyone is even.');
  });
});

describe('trends', () => {
  const list = [
    entry({ date: '2026-10-05', amount: 40, merchant: 'BLUE DOOR CAFE 0042', folderId: 'f_restaurants', tags: ['Trip'] }),
    entry({ date: '2026-12-05', amount: 20, merchant: 'Blue Door Cafe', folderId: 'f_restaurants', tags: ['trip', 'trip'] }),
    entry({ date: '2026-12-06', amount: 100, folderId: 'gone' }),
    entry({ date: '2026-12-01', kind: 'income', folderId: 'i_other', amount: 500 }),
  ];

  it('keeps months with nothing in them', () => {
    expect(byMonth(list, '2026-10', '2026-12').map((row) => [row.month, row.spent, row.cameIn, row.left]))
      .toEqual([['2026-10', 40, 0, -40], ['2026-11', 0, 0, 0], ['2026-12', 120, 500, 380]]);
  });

  it('puts spellings of the same place together under the latest one', () => {
    expect(places(list)[1]).toMatchObject({ name: 'Blue Door Cafe', total: 60, visits: 2, average: 30 });
  });

  it('makes a table of folders by month with nothing left out', () => {
    const rows = foldersByMonth(list, folders, ['2026-10', '2026-11', '2026-12'], 'expense');
    expect(rows.map((row) => [row.folder.name, row.months, row.average])).toEqual([['No folder', [0, 0, 100], 33.33], ['Restaurants', [40, 0, 20], 20]]);
  });

  it('leaves a month that isn’t over out of the averages, once there is a full one', () => {
    const months = ['2026-10', '2026-11', '2026-12'];
    expect(foldersByMonth(list, folders, months, 'expense', ['2026-10', '2026-11']).map((row) => [row.folder.name, row.average])).toEqual([['No folder', 0], ['Restaurants', 20]]);
    expect(foldersByMonth(list, folders, months, 'expense', []).map((row) => row.average)).toEqual([33.33, 20]);
  });

  it('lists the biggest one-off purchases, not the rent five times', () => {
    const rent: Bill = { id: 'b', name: 'Maple Street Apartments', kind: 'expense', folderId: 'f_housing', amount: 900, cadence: 'monthly', nextDueDate: '2027-01-01', active: true };
    const spending = [
      entry({ id: 'r1', merchant: 'Maple Street Apartments', amount: 900 }),
      entry({ id: 'r2', merchant: 'Rent', amount: 900, billId: 'b' }),
      entry({ id: 'd1', merchant: 'Desk Depot', amount: 180 }),
      entry({ id: 'd2', merchant: 'DESK DEPOT #12', amount: 95 }),
      entry({ id: 'n1', merchant: '', amount: 60 }),
      entry({ id: 'n2', merchant: '', amount: 50 }),
      entry({ id: 'i1', kind: 'income', merchant: 'Pay', amount: 2000 }),
    ];
    expect(biggest(spending, [rent]).map((found) => found.id)).toEqual(['d1', 'n1', 'n2']);
  });

  it('averages weekdays over the days that passed, spending or not', () => {
    const days = byWeekday([entry({ date: '2026-12-07', amount: 30 })], '2026-12-01', '2026-12-14');
    expect(days[0]).toEqual({ day: 0, total: 30, average: 15 });
    expect(days[1].average).toBe(0);
  });

  it('counts a tag once per entry', () => {
    expect(byTag(list)).toEqual([{ tag: 'trip', total: 60, count: 2 }]);
  });

  it('builds a yearly review summary with savings rate and top drivers', () => {
    const summary = yearSummary(list, folders, '2026');
    expect(summary.year).toBe('2026');
    expect(summary.spent).toBe(160);
    expect(summary.cameIn).toBe(500);
    expect(summary.saved).toBe(340);
    expect(summary.savingsRatePct).toBe(68);
    expect(summary.biggestMonth?.month).toBe('2026-12');
    expect(summary.topFolder?.name).toBe('No folder');
    expect(summary.entryCount).toBe(4);
  });
});
