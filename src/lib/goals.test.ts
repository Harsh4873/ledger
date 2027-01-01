import { describe, expect, it } from 'vitest';
import { goalProgress } from './goals';

describe('savings goals', () => {
  it('computes percent complete, remaining, and monthly pace', () => {
    const res = goalProgress({ id: 'g1', name: 'Emergency fund', targetAmount: 1200, savedAmount: 600, targetDate: '2027-07-01' }, '2027-01-01');
    expect(res.remaining).toBe(600);
    expect(res.pct).toBe(50);
    expect(res.done).toBe(false);
    expect(res.overdue).toBe(false);
    expect(res.perMonthNeeded).toBeGreaterThan(95);
    expect(res.perMonthNeeded).toBeLessThan(105);
  });

  it('marks finished and overdue goals accurately', () => {
    const done = goalProgress({ id: 'g2', name: 'Bike', targetAmount: 500, savedAmount: 650, targetDate: '2026-12-01' }, '2027-01-01');
    expect(done.done).toBe(true);
    expect(done.pct).toBe(100);
    expect(done.overdue).toBe(false);

    const late = goalProgress({ id: 'g3', name: 'Trip', targetAmount: 800, savedAmount: 200, targetDate: '2026-12-20' }, '2027-01-01');
    expect(late.overdue).toBe(true);
    expect(late.perMonthNeeded).toBe(600);

    const almost = goalProgress({ id: 'g4', name: 'Buffer', targetAmount: 1000, savedAmount: 999.9 }, '2027-01-01');
    expect(almost.done).toBe(false);
    expect(almost.pct).toBe(99);

    const soon = goalProgress({ id: 'g5', name: 'Laptop', targetAmount: 500, savedAmount: 200, targetDate: '2027-01-11' }, '2027-01-01');
    expect(soon.perMonthNeeded).toBe(300);
  });
});
