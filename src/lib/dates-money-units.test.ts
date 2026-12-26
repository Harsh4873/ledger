import { describe, expect, it } from 'vitest';
import { addDays, addMonths, addMonthsToDate, daysBetween, daysInMonth, dueLabel, isDate, monthsBetween, weekday } from './dates';
import { money, readAmount, round2, sum } from './money';
import { convert, pricePer, pricePerText, readSize } from './units';

describe('dates', () => {
  it('knows real dates from impossible ones', () => {
    expect(isDate('2028-02-29')).toBe(true);
    for (const wrong of ['2026-02-29', '2026-13-01', '2026-00-10', '12/05/2026', '', null, 20261205]) expect(isDate(wrong)).toBe(false);
  });

  it('moves by days and months across years, leap days and clock changes', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09');
    expect(daysBetween('2026-03-01', '2026-04-01')).toBe(31);
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-11', 14)).toBe('2028-01');
    expect(addMonthsToDate('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsToDate('2026-02-28', 1, 31)).toBe('2026-03-31');
    expect(daysInMonth('2028-02')).toBe(29);
    expect(monthsBetween('2026-11', '2027-02')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
    expect(weekday('2026-12-21')).toBe(0);
  });

  it('says when something is due in words', () => {
    expect(['2026-12-25', '2026-12-26', '2026-12-24', '2026-12-20', '2026-12-30'].map((date) => dueLabel(date, '2026-12-25')))
      .toEqual(['today', 'tomorrow', '1 day late', '5 days late', 'in 5 days']);
  });
});

describe('money', () => {
  it('rounds to cents and never shows a negative zero', () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2(-1.005)).toBe(-1.01);
    expect(sum([0.1, 0.2, 0.3], (value) => value)).toBe(0.6);
    expect(money(-0.001)).toBe(money(0));
  });

  it.each([
    ['$1,234.56', 1234.56], ['1234.5', 1234.5], ['(12.34)', -12.34], ['-$5.00', -5], ['$-5.00', -5], ['12.34-', -12.34], ['\u221212.34', -12.34],
    ['1.234,56', 1234.56], ['12,50', 12.5], ['1,850', 1850], ['1 234,56', 1234.56], ['1.234.567', 1234567], ['1,00,000', 100000],
    ['12.00 CR', 12], ['12.00 DR', -12], ['USD 9.99', 9.99], ['€ 7,25', 7.25], ['+20', 20], ['.99', 0.99], ['0.00', 0],
  ])('reads %s', (text, value) => {
    expect(readAmount(text)).toBe(value);
  });

  it('refuses text that is not an amount', () => {
    for (const text of ['', 'n/a', '12/05/2026', '1.2.3', '12abc', '--', '$', '1,23,4']) expect(readAmount(text)).toBeNull();
  });
});

describe('units', () => {
  it('compares packages of different sizes', () => {
    expect(pricePer(4.39, 2, 'doz', 'doz')).toBeCloseTo(2.195);
    expect(pricePer(3, 12, 'oz', 'lb')).toBeCloseTo(4);
    expect(pricePer(2.79, 0.5, 'gal', 'gal')).toBeCloseTo(5.58);
    expect(convert(1, 'gal', 'fl_oz')).toBeCloseTo(128);
  });

  it('will not compare a weight with a count', () => {
    expect(pricePer(4, 1, 'ct', 'oz')).toBeNull();
    expect(pricePer(4, 0, 'oz', 'oz')).toBeNull();
  });

  it('writes a price per unit the way a shelf label does', () => {
    expect(pricePerText(2.195, 'doz')).toBe('$2.19 per dozen');
    expect(pricePerText(0.312, 'oz')).toBe('31.2¢ per ounce');
    expect(pricePerText(0.5, 'ct')).toBe('50¢ each');
  });

  it.each([
    ['2 lb', 2, 'lb'], ['16 fl oz', 16, 'fl_oz'], ['12 x 330 ml', 3960, 'ml'], ['1 dozen', 1, 'doz'], ['18 eggs', 18, 'ct'], ['1,5 L', 1.5, 'l'],
    ['Net 1,000 g', 1000, 'g'], ['1 gallon', 1, 'gal'],
  ] as const)('reads the size %s', (text, quantity, unit) => {
    expect(readSize(text)).toEqual({ quantity, unit });
  });

  it('gives up on a size it cannot read', () => {
    expect(readSize('family pack')).toBeNull();
    expect(readSize('')).toBeNull();
  });
});
