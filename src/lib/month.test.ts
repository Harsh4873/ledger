import { describe, expect, it } from 'vitest';
import { changes, folderTotals, forecast, runningSpending, totals, usualMonth } from './month';
import { bill, entry, folders } from './test-data';

describe('totals', () => {
  it('adds up what was spent and what came in', () => {
    expect(totals([entry({ amount: 10.1 }), entry({ amount: 0.2 }), entry({ kind: 'income', amount: 100 })]))
      .toEqual({ spent: 10.3, cameIn: 100, left: 89.7, spentCount: 2, inCount: 1 });
  });

  it('counts an entry whose folder was deleted', () => {
    const rows = folderTotals([entry({ amount: 5 }), entry({ amount: 7, folderId: 'gone' })], folders, 'expense');
    expect(rows.find((row) => row.folder.name === 'No folder')).toMatchObject({ total: 7, count: 1 });
    expect(rows.reduce((total, row) => total + row.total, 0)).toBe(12);
  });

  it('only shows a hidden folder when it has entries', () => {
    const hidden = folders.map((folder) => (folder.id === 'f_school' || folder.id === 'f_gas' ? { ...folder, hidden: true } : folder));
    const names = folderTotals([entry({ folderId: 'f_gas' })], hidden, 'expense').map((row) => row.folder.id);
    expect(names).toContain('f_gas');
    expect(names).not.toContain('f_school');
  });
});

describe('a usual month', () => {
  it('averages earlier months day by day and carries a short one to the end', () => {
    const past = [entry({ date: '2026-10-01', amount: 30 }), entry({ date: '2026-11-01', amount: 10 }), entry({ date: '2026-11-30', amount: 20 })];
    const usual = usualMonth(past, '2026-12')!;
    expect(usual.months).toBe(2);
    expect(usual.days).toHaveLength(31);
    expect(usual.days[0]).toBe(20);
    expect(usual.days[30]).toBe(30);
    expect(runningSpending(past, '2026-11')[29]).toBe(30);
  });

  it('leaves out a first month that started partway through', () => {
    const past = [entry({ date: '2026-10-22', amount: 5 }), entry({ date: '2026-11-02', amount: 100 })];
    expect(usualMonth(past, '2026-12')!.months).toBe(1);
    expect(usualMonth([entry({ date: '2026-11-20' })], '2026-12')).toBeNull();
  });
});

describe('where the month is heading', () => {
  const rent = bill({ name: 'Rent', amount: 900, nextDueDate: '2027-01-01' });

  it('does not spread rent paid on the 1st over the days that are left', () => {
    const list = [entry({ merchant: 'Rent', folderId: 'f_housing', amount: 900, date: '2026-12-01', billId: rent.id }), entry({ amount: 100, date: '2026-12-05' })];
    const result = forecast(list, [rent], '2026-12-10')!;
    expect(result).toMatchObject({ spent: 1000, billsLeft: 0, usual: 210, total: 1210, basis: { from: 'this-month', days: 10 }, daysLeft: 21 });
  });

  it('adds bills that are left, and the usual spending from earlier months', () => {
    const past = ['2026-09', '2026-10', '2026-11'].flatMap((month, index) => [
      entry({ date: `${month}-02`, amount: 50 }), entry({ date: `${month}-20`, amount: [80, 500, 100][index] }),
      entry({ date: `${month}-28`, merchant: 'Water', amount: 40 }),
    ]);
    const water = bill({ name: 'Water', amount: 40, nextDueDate: '2026-12-28' });
    const pay = bill({ name: 'Paycheck', kind: 'income', amount: 1200, cadence: 'biweekly', nextDueDate: '2026-12-18' });
    const result = forecast([...past, entry({ date: '2026-12-03', amount: 60 })], [water, pay], '2026-12-10')!;
    // The $500 month doesn't set the expectation, and the water bill isn't counted twice.
    expect(result).toMatchObject({ spent: 60, billsLeft: 40, billsLeftCount: 1, usual: 100, total: 200, incomeLeft: 1200, basis: { from: 'past', months: 3 } });
  });

  it('counts a late bill that was never marked paid', () => {
    const late = bill({ name: 'Water', amount: 40, nextDueDate: '2026-12-08' });
    expect(forecast([entry({ date: '2026-12-02' })], [late], '2026-12-10')!.billsLeft).toBe(40);
  });

  it('says nothing when there is too little to go on', () => {
    expect(forecast([entry({ date: '2026-12-02' })], [], '2026-12-03')).toBeNull();
    expect(forecast([], [], '2026-12-20')).toBeNull();
  });
});

describe('what changed', () => {
  it('lists the folders that moved the most, including one that stopped', () => {
    const before = [entry({ amount: 100 }), entry({ folderId: 'f_gas', amount: 60 })];
    const now = [entry({ amount: 130 }), entry({ folderId: 'f_restaurants', amount: 25 })];
    expect(changes(now, before, folders).map((row) => [row.folder.id, row.difference])).toEqual([['f_gas', -60], ['f_groceries', 30], ['f_restaurants', 25]]);
  });
});
