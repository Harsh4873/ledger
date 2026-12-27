import { describe, expect, it } from 'vitest';
import type { AverageSeries, ListItem, PriceBookItem } from '../types';
import { averageOn, fillUps, fillUpsCsv, gasTotals, stations } from './gas';
import { atCheapest, averageFor, averageKeyFor, bestPrice, byStore, planTrip, pricesCsv, saving, storeNames, storePrices } from './prices';
import { entry } from './test-data';

const series = (over: Partial<AverageSeries> = {}): AverageSeries => ({
  id: 'x', key: 'gas_us', label: 'Gas', group: 'gas', unit: 'gal', unitLabel: '/ gal', source: '', latestValue: 3, latestDate: '2026-12-21',
  yoyPct: null, sourceUrl: '', staleFallback: false,
  history: [{ date: '2026-12-07', value: 3.1 }, { date: '2026-12-14', value: 3.2 }, { date: '2026-12-21', value: 3 }], ...over,
});
const fill = (date: string, gallons: number, odometer?: number, over = {}) =>
  entry({ date, gallons, amount: gallons * 3, folderId: 'f_gas', merchant: 'Route 9 Fuel', ...(odometer ? { odometer } : {}), ...over });

describe('miles per gallon', () => {
  it('counts the fuel from a fill-up with no odometer reading', () => {
    const fills = fillUps([fill('2026-12-01', 10, 1000), fill('2026-12-05', 10), fill('2026-12-10', 10, 1600)]);
    expect(fills.map((item) => item.mpg)).toEqual([undefined, undefined, 30]);
    expect(fills[2].costPerMile).toBeCloseTo(0.1);
  });

  it('waits for the next full tank after a part fill', () => {
    const fills = fillUps([fill('2026-12-01', 10, 1000), fill('2026-12-05', 4, 1100, { partialFill: true }), fill('2026-12-10', 6, 1300)]);
    expect(fills.map((item) => item.mpg)).toEqual([undefined, undefined, 30]);
  });

  it('starts over after a fill-up that was never logged or an odometer that went backwards', () => {
    expect(fillUps([fill('2026-12-01', 10, 1000), fill('2026-12-10', 10, 1900, { skippedFill: true }), fill('2026-12-15', 10, 2200)]).map((item) => item.mpg))
      .toEqual([undefined, undefined, 30]);
    const mixed = fillUps([fill('2026-12-01', 10, 5000), fill('2026-12-10', 10, 500), fill('2026-12-15', 10, 800)]);
    expect(mixed.map((item) => item.mpg)).toEqual([undefined, undefined, 30]);
    expect(mixed[1].odometerDropped).toBe(true);
  });

  it('weighs the total by fuel, not by visit', () => {
    const totals = gasTotals(fillUps([fill('2026-12-01', 10, 1000), fill('2026-12-05', 10, 1400), fill('2026-12-10', 2, 1420)]));
    expect(totals.mpg).toBeCloseTo(420 / 12);
    expect(totals).toMatchObject({ gallons: 22, spent: 66, miles: 420 });
  });
});

describe('gas prices against the average', () => {
  it('uses the price published for that week', () => {
    expect(averageOn(series(), '2026-12-16')).toEqual({ date: '2026-12-14', value: 3.2 });
    expect(averageOn(series(), '2026-12-06')).toBeNull();
    expect(averageOn(series(), '2027-02-01')).toBeNull();
  });

  it('ranks a station by how it compares that week, not by when it was visited', () => {
    const cheapWeek = series({ history: [{ date: '2026-06-01', value: 2 }, { date: '2026-12-01', value: 4 }] });
    const fills = fillUps([
      entry({ merchant: 'Quick Stop', date: '2026-06-03', gallons: 10, amount: 24 }),
      entry({ merchant: 'Barn Gas', date: '2026-12-03', gallons: 10, amount: 36 }),
    ], cheapWeek);
    expect(stations(fills).map((station) => [station.name, station.versusAverage!.toFixed(2)])).toEqual([['Barn Gas', '-0.40'], ['Quick Stop', '0.40']]);
  });

  it('leaves charging out of the comparison', () => {
    expect(fillUps([entry({ gallons: 40, amount: 12, fuelGrade: 'ev', date: '2026-12-16' })], series())[0].versusAverage).toBeUndefined();
  });

  it('exports fill-ups to CSV with MPG and cost per mile', () => {
    const csv = fillUpsCsv(fillUps([fill('2026-12-01', 10, 1000), fill('2026-12-10', 10, 1300)]));
    expect(csv.split('\r\n')[0]).toContain('mpg_or_mi_per_kwh');
    expect(csv).toContain('30.00');
  });
});

const now = '2026-12-25';
const item = (over: Partial<PriceBookItem>, prices: Array<[string, string, number, number, PriceBookItem['compareUnit']]>): PriceBookItem => ({
  id: 'eggs', name: 'Eggs', brand: '', category: '', compareUnit: 'doz', ...over,
  observations: prices.map(([store, date, price, quantity, unit], index) => ({ id: `o${index}`, store, date, price, quantity, unit, unitPrice: 0 })),
});

describe('price book', () => {
  it('compares the latest price at each store', () => {
    const eggs = item({}, [['Corner', '2026-11-01', 1.5, 1, 'doz'], ['Corner', '2026-12-20', 3, 1, 'doz'], ['Barn', '2026-12-10', 4.4, 2, 'doz']]);
    expect(storePrices(eggs, now).map((price) => [price.store, Number(price.each.toFixed(2))])).toEqual([['Barn', 2.2], ['Corner', 3]]);
    expect(saving(storePrices(eggs, now))).toEqual({ store: 'Corner', share: expect.closeTo(0.2667, 3) });
  });

  it('does not let an old price win', () => {
    const eggs = item({}, [['Barn', '2026-05-01', 1, 1, 'doz'], ['Corner', '2026-12-20', 3, 1, 'doz']]);
    expect(bestPrice(eggs, now)!.store).toBe('Corner');
    expect(saving(storePrices(eggs, now))).toBeNull();
  });

  it('leaves out a package measured another way', () => {
    const soap = item({ compareUnit: 'oz' }, [['Corner', '2026-12-20', 4, 1, 'ct'], ['Barn', '2026-12-20', 6, 2, 'lb']]);
    expect(storePrices(soap, now).map((price) => price.store)).toEqual(['Barn']);
  });

  it('finds the public average for plain names only', () => {
    expect(['Large eggs', 'Whole milk', 'Oat milk', 'Sweet potatoes', 'Potatoes', 'Orange juice', 'Spaghetti'].map(averageKeyFor))
      .toEqual(['eggs', 'milk', undefined, undefined, 'potatoes', undefined, 'pasta']);
  });

  it('goes out as a file with prices worked out again, not the ones saved long ago', () => {
    const csv = pricesCsv([item({}, [['Barn, downtown', '2026-12-10', 4.4, 2, 'doz'], ['Corner', '2026-12-20', 4, 1, 'lb']])]);
    expect(csv.split('\r\n').slice(1, 3)).toEqual(['Eggs,,,doz,2026-12-20,Corner,4.00,1,lb,', 'Eggs,,,doz,2026-12-10,"Barn, downtown",4.40,2,doz,2.2000']);
  });

  it('turns the national average into the unit being compared', () => {
    const coffee = item({ compareUnit: 'oz', benchmarkKey: 'coffee' }, []);
    const average = averageFor(coffee, [series({ key: 'coffee', unit: 'lb', latestValue: 8 })])!;
    expect(average.each).toBeCloseTo(0.5);
    expect(averageFor(item({ compareUnit: 'ct', benchmarkKey: 'coffee' }, []), [series({ key: 'coffee', unit: 'lb' })])).toBeNull();
  });
});

describe('shopping list', () => {
  const line = (over: Partial<ListItem>): ListItem => ({ id: over.name ?? 'l', name: 'Eggs', store: '', estimatedPrice: 0, qty: 1, checked: false, ...over });
  const eggs = item({}, [['Corner', '2026-12-20', 3, 1, 'doz'], ['Barn', '2026-12-10', 4.4, 2, 'doz']]);
  const milk = item({ id: 'milk', name: 'Milk', compareUnit: 'gal' }, [['Corner', '2026-12-20', 3.5, 1, 'gal'], ['Barn', '2026-12-10', 4, 1, 'gal']]);

  it('groups by store with the unassigned items last', () => {
    const stops = byStore([line({ name: 'Candles' }), line({ store: 'Barn', estimatedPrice: 4.4 }), line({ name: 'Milk', store: 'barn ', estimatedPrice: 4, qty: 2 })]);
    expect(stops.map((stop) => [stop.store, stop.items.length, stop.total])).toEqual([['Barn', 2, 12.4], ['', 1, 0]]);
  });

  it('moves each item to its cheapest store and leaves the rest alone', () => {
    const list = atCheapest([line({ store: 'Corner', estimatedPrice: 3 }), line({ name: 'Candles', store: 'Corner', estimatedPrice: 2 })], [eggs, milk], now);
    expect(list.map((entry) => [entry.name, entry.store, entry.estimatedPrice])).toEqual([['Eggs', 'Barn', 4.4], ['Candles', 'Corner', 2]]);
    expect(storeNames([eggs, milk], list)).toEqual(['Barn', 'Corner']);
  });

  it('compares one stop with two for the same amount of food', () => {
    const plan = planTrip([line({ itemId: 'eggs', store: 'Barn' }), line({ itemId: 'milk', name: 'Milk', store: 'Corner' }), line({ name: 'Candles' })], [eggs, milk], now);
    expect(plan.priced).toBe(2);
    expect(plan.cheapest).toEqual({ total: 7.9, stores: 2 });
    // Two dozen eggs cost $6 at Corner, so its small carton doesn't look like the better deal.
    expect(plan.oneStop.map((stop) => [stop.store, stop.total, stop.known])).toEqual([['Barn', 8.4, 2], ['Corner', 9.5, 2]]);
  });
});
