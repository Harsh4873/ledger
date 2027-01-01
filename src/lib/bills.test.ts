import { describe, expect, it } from 'vitest';
import { dueDates, findRepeats, matchPayments, nextDue, paidDate, payments, perMonth, regularTotals, untilNextIncome, upcoming } from './bills';
import { bill, entry } from './test-data';

describe('due dates', () => {
  it('keeps a bill due on the 31st at the end of every month', () => {
    const dates = dueDates(bill({ nextDueDate: '2026-12-31', dueDay: 31 }), '2027-05-31');
    expect(dates).toEqual(['2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']);
  });

  it('goes back to the right day after a short month', () => {
    expect(nextDue('2027-02-28', 'monthly', 30)).toBe('2027-03-30');
    expect(nextDue('2028-02-29', 'yearly', 29)).toBe('2029-02-28');
    expect(nextDue('2026-12-25', 'halfyear')).toBe('2027-06-25');
    expect(nextDue('2026-12-25', 'biweekly')).toBe('2027-01-08');
  });

  it('puts late bills first and leaves paused ones out', () => {
    const list = upcoming([
      bill({ id: 'phone', name: 'Phone', nextDueDate: '2027-01-02' }),
      bill({ id: 'late', name: 'Water', nextDueDate: '2026-12-20' }),
      bill({ id: 'paused', active: false, nextDueDate: '2026-12-26' }),
    ], '2027-01-08');
    expect(list.map((item) => [item.bill.id, item.date, item.first])).toEqual([['late', '2026-12-20', true], ['phone', '2027-01-02', true]]);
  });

  it('dates a late payment on its due date and an early one today', () => {
    expect(paidDate('2026-12-20', '2026-12-25')).toBe('2026-12-20');
    expect(paidDate('2026-12-30', '2026-12-25')).toBe('2026-12-25');
  });
});

describe('totals', () => {
  it('turns every schedule into a monthly amount', () => {
    expect(perMonth(100, 'biweekly')).toBeCloseTo(216.67, 2);
    expect(perMonth(412, 'halfyear')).toBeCloseTo(68.67, 2);
    expect(regularTotals([
      bill({ amount: 900 }), bill({ amount: 120, cadence: 'yearly' }), bill({ amount: 50, active: false }), bill({ kind: 'income', amount: 1000, cadence: 'biweekly' }),
    ])).toEqual({ billsMonthly: 910, billsYearly: 10920, incomeMonthly: 2166.67, incomeYearly: 26000 });
  });

  it('adds up what is due before the next money comes in', () => {
    const next = untilNextIncome([
      bill({ name: 'Paycheck', kind: 'income', amount: 1200, cadence: 'biweekly', nextDueDate: '2027-01-08' }),
      bill({ name: 'Rent', amount: 900, nextDueDate: '2027-01-01' }),
      bill({ name: 'Water', amount: 40, nextDueDate: '2026-12-20' }),
      bill({ name: 'Phone', amount: 30, nextDueDate: '2027-01-09' }),
    ], '2026-12-25');
    expect(next).toEqual({ date: '2027-01-08', name: 'Paycheck', amount: 1200, due: 940, count: 2 });
    expect(untilNextIncome([bill()], '2026-12-25')).toBeNull();
  });
});

describe('matching payments to bills', () => {
  it('marks a bill paid when its payment is imported', () => {
    const rent = bill({ id: 'rent', name: 'Maple Street Apartments', nextDueDate: '2026-12-01', dueDay: 1 });
    const paid = entry({ merchant: 'MAPLE STREET APARTMENTS 0042', date: '2026-12-02', amount: 900 });
    const other = entry({ merchant: 'Corner Market', date: '2026-12-02' });
    const result = matchPayments([other, paid], [rent]);
    expect(result.entries.map((item) => item.billId)).toEqual([undefined, 'rent']);
    expect(result.bills).toEqual([{ ...rent, nextDueDate: '2027-01-01' }]);
  });

  it('settles several months from one statement and ignores one from long ago or a wrong amount', () => {
    const rent = bill({ id: 'rent', name: 'Rent', nextDueDate: '2026-10-01', dueDay: 1 });
    const months = ['2026-12-01', '2026-10-01', '2026-11-01', '2026-06-01'].map((date) => entry({ merchant: 'Rent', date, amount: 900 }));
    const wrongAmt = entry({ merchant: 'Rent', date: '2027-01-01', amount: 25 });
    const result = matchPayments([...months, wrongAmt], [rent]);
    expect(result.bills[0].nextDueDate).toBe('2027-01-01');
    expect(result.entries.map((item) => item.billId)).toEqual(['rent', 'rent', 'rent', undefined, undefined]);
  });

  it('finds past payments by link and by name', () => {
    const phone = bill({ id: 'phone', name: 'Phone plan' });
    const linked = entry({ billId: 'phone', merchant: 'Renamed later', date: '2026-11-09' });
    const named = entry({ merchant: 'PHONE PLAN', date: '2026-12-09' });
    const other = entry({ merchant: 'Phone plan', billId: 'someone-else' });
    expect(payments(phone, [linked, named, other]).map((item) => item.id)).toEqual([named.id, linked.id]);
  });
});

describe('finding bills in past entries', () => {
  const monthly = (merchant: string, amounts: number[], day = 14) => amounts.map((amount, index) =>
    entry({ merchant, amount, date: `2026-${String(12 - amounts.length + 1 + index).padStart(2, '0')}-${String(day).padStart(2, '0')}` }));

  it('spots a monthly charge and what it costs now', () => {
    const found = findRepeats(monthly('Music streaming', [10.99, 10.99, 11.99, 11.99]), [], [], '2026-12-25');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ name: 'Music streaming', cadence: 'monthly', amount: 11.99, nextDueDate: '2027-01-14', dueDay: 14, times: 4 });
  });

  it('keeps month-end charges at the end of the month', () => {
    const list = ['2026-09-30', '2026-10-31', '2026-11-30'].map((date) => entry({ merchant: 'Storage unit', amount: 60, date }));
    expect(findRepeats(list, [], [], '2026-12-25')[0]).toMatchObject({ nextDueDate: '2026-12-31', dueDay: 31 });
  });

  it('is not fooled by groceries, by something that stopped, or by a bill it already knows', () => {
    const weekly = ['2026-11-28', '2026-12-05', '2026-12-12', '2026-12-19'].map((date, index) => entry({ date, amount: [22, 71, 38, 64][index] }));
    expect(findRepeats(weekly, [], [], '2026-12-25')).toEqual([]);
    const stopped = ['2026-05-14', '2026-06-14', '2026-07-14'].map((date) => entry({ merchant: 'Old gym', amount: 30, date }));
    expect(findRepeats(stopped, [], [], '2026-12-25')).toEqual([]);
    const phone = monthly('Phone plan', [30, 30, 30]);
    expect(findRepeats(phone, [bill({ name: 'Phone plan' })], [], '2026-12-25')).toEqual([]);
    expect(findRepeats(phone, [], ['expense:phone plan'], '2026-12-25')).toEqual([]);
  });
});
