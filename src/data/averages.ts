import type { Averages, GasRegion } from '../types';

/** Where the weekly gas averages are published for. */
export const GAS_REGIONS: Record<GasRegion, string> = {
  gas_us: 'Whole US', gas_east: 'East Coast', gas_midwest: 'Midwest', gas_gulf: 'Gulf Coast', gas_mountain: 'Rocky Mountains', gas_west: 'West Coast',
};

export const isGasRegion = (value: unknown): value is GasRegion => typeof value === 'string' && value in GAS_REGIONS;

/** Public average prices, refreshed twice a week and published with the app. Null when they can't be loaded. */
export async function loadAverages(): Promise<Averages | null> {
  try {
    const response = await fetch('/ledger/data/benchmarks.json', { cache: 'no-cache' });
    if (!response.ok) return null;
    const body = await response.json() as Averages;
    return Array.isArray(body?.series) ? body : null;
  } catch {
    return null;
  }
}

const NAMES: Record<string, string> = {
  electricity: 'Electricity',
  eggs: 'Eggs',
  milk: 'Whole milk',
  bread: 'White bread',
  flour: 'Flour',
  cheese: 'Cheddar cheese',
  bananas: 'Bananas',
  potatoes: 'Potatoes',
  tomatoes: 'Tomatoes',
  coffee: 'Ground coffee',
  sugar: 'Sugar',
  rice: 'White rice',
  pasta: 'Pasta',
  beans: 'Dried beans',
  oranges: 'Oranges',
  cpi_food_home: 'All groceries',
  cpi_food_away: 'Eating out',
  cpi_gas: 'Gasoline',
  cpi_electricity: 'Electricity',
};

export const averageName = (key: string, fallback = key) => NAMES[key] ?? fallback;
