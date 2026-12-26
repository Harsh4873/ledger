import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addMonthsToDate, daysBetween } from '../lib/dates';
import type { Averages } from '../types';
import { GAS_REGIONS, averageName } from './averages';

const averages = JSON.parse(readFileSync('public/data/benchmarks.json', 'utf8')) as Averages;

describe('the published average prices', () => {
  it('has gas for every region the app offers, and nothing it can’t name', () => {
    expect(averages.series.filter((series) => series.group === 'gas').map((series) => series.key).sort()).toEqual(Object.keys(GAS_REGIONS).sort());
    for (const series of averages.series) if (series.group !== 'gas') expect(averageName(series.key, '')).not.toBe('');
    expect(new Set(averages.series.map((series) => series.key)).size).toBe(averages.series.length);
  });

  it.each(averages.series.map((series) => [series.key, series] as const))('%s agrees with its own history', (_, series) => {
    const { history } = series;
    const last = history[history.length - 1];
    expect(history.every((point, index) => point.value > 0 && (index === 0 || point.date > history[index - 1].date))).toBe(true);
    expect([series.latestDate, series.latestValue]).toEqual([last.date, last.value]);
    // The yearly change compares with the same time a year earlier, or says nothing when that wasn't published.
    const yearAgo = addMonthsToDate(last.date, -12);
    const then = history.find((point) => Math.abs(daysBetween(point.date, yearAgo)) <= 4);
    if (series.yoyPct === null) expect(then).toBeUndefined();
    else expect(series.yoyPct).toBeCloseTo((last.value / then!.value - 1) * 100, 1);
  });
});
