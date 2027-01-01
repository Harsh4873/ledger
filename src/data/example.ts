import type { AverageSeries, Bill, Entry, ListItem, PriceBookItem, PriceUnit, SplitGroup } from '../types';
import { nextDue } from '../lib/bills';
import { addDays, addMonths, dayOf, daysBetween, daysInMonth, firstOf, makeDate, monthOf } from '../lib/dates';
import { averageOn } from '../lib/gas';
import { round2 } from '../lib/money';
import { pricePer } from '../lib/units';
import { STARTER_FOLDERS } from './folders';
import { applyChanges, emptyVault, type Change, type Vault } from './vault';

/** The same numbers every time, so the example doesn't change between visits on the same day. */
function dice(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const BUDGETS: Record<string, number> = { f_groceries: 380, f_restaurants: 180, f_gas: 130, f_services: 60, f_housing: 1050, f_sports: 80, f_shopping: 120 };

/** A made-up ledger to look around in. It is never saved. Gas prices stay near the real averages when they are known. */
export function exampleVault(now: string, gas?: AverageSeries): Vault {
  const roll = dice(20260412);
  const between = (low: number, high: number) => round2(low + roll() * (high - low));
  const pick = <T>(options: readonly T[]) => options[Math.floor(roll() * options.length)];
  const thisMonth = monthOf(now);
  const start = firstOf(addMonths(thisMonth, -8));

  const entries: Entry[] = [];
  const add = (date: string, folderId: string, merchant: string, amount: number, more: Partial<Entry> = {}) => {
    if (date > now || date < start) return;
    entries.push({
      id: `x${entries.length}`, date, kind: folderId.startsWith('i_') ? 'income' : 'expense', amount, currency: 'USD', amountUsd: amount,
      folderId, merchant, note: '', paymentMethod: folderId.startsWith('i_') || folderId === 'f_housing' ? 'ach' : 'card', tags: [], createdAtMs: entries.length, ...more,
    });
  };

  for (let back = 8; back >= 0; back -= 1) {
    const month = addMonths(thisMonth, -back);
    const on = (day: number) => makeDate(Number(month.slice(0, 4)), Number(month.slice(5)), Math.min(day, daysInMonth(month)))!;
    add(on(1), 'f_housing', 'Maple Street Apartments', 895, { billId: 'b_rent' });
    add(on(14), 'f_housing', 'City Electric', between(48, 104), { billId: 'b_electric' });
    add(on(9), 'f_services', 'Phone plan', 30, { billId: 'b_phone' });
    add(on(18), 'f_services', 'Music streaming', back > 3 ? 10.99 : 11.99);
    add(on(5), 'f_health', 'Rec Center', 25, { billId: 'b_gym' });
    if (roll() > 0.4) add(on(23), 'f_shopping', pick(['Hardware Barn', 'Second Page Books', 'Office Corner']), between(14, 88));
    if (roll() > 0.55) add(on(12), 'i_cashback', 'Card cash back', between(9, 31));
    if (roll() > 0.5) add(on(26), 'f_sports', pick(['Cinema Eight', 'Bowling Hall', 'City Museum']), between(12, 46));
  }
  const firstPay = '2026-01-09';
  for (let day = addDays(firstPay, Math.floor(daysBetween(firstPay, start) / 14) * 14); day <= now; day = addDays(day, 14)) {
    add(day, 'i_internship', 'Paycheck', 1185, { billId: 'b_pay' });
  }
  for (let day = addDays(start, 2); day <= now; day = addDays(day, 5 + Math.floor(roll() * 4))) {
    const store = pick(['Corner Market', 'Corner Market', 'Barn Warehouse', 'Green Valley Foods']);
    add(day, 'f_groceries', store, store === 'Barn Warehouse' ? between(62, 118) : between(18, 74));
  }
  for (let day = addDays(start, 4); day <= now; day = addDays(day, 3 + Math.floor(roll() * 6))) {
    add(day, 'f_restaurants', pick(['Noodle House', 'Blue Door Cafe', 'Taco Stand', 'Pizza by the Slice']), between(7, 34));
  }
  let odometer = 48210;
  let price = 3.02;
  for (let day = addDays(start, 6); day <= now; day = addDays(day, 11 + Math.floor(roll() * 6))) {
    const gallons = round2(10.2 + roll() * 2.6);
    odometer += Math.round(gallons * (28 + roll() * 5));
    price = Math.min(3.45, Math.max(2.75, price + (roll() - 0.48) * 0.14));
    const usual = averageOn(gas, day)?.value ?? gas?.latestValue;
    const near = usual ? usual * (0.955 + roll() * 0.05) : price;
    const station = pick(['Route 9 Fuel', 'Route 9 Fuel', 'Barn Warehouse Gas', 'Quick Stop']);
    const paid = station === 'Barn Warehouse Gas' ? near - 0.17 : station === 'Quick Stop' ? near + 0.11 : near;
    add(day, 'f_gas', station, round2(gallons * paid), { gallons, odometer, fuelGrade: '87' });
  }
  const trip = addDays(now, -40);
  add(trip, 'f_travel', 'Lakeside Cabins', 96, { tags: ['cabin trip'] });
  add(addDays(trip, 1), 'f_travel', 'Kayak rental', 38, { tags: ['cabin trip'] });
  add(addDays(trip, 1), 'f_restaurants', 'Lakeside Grill', 27.5, { tags: ['cabin trip'] });

  const after = (day: number) => {
    const here = `${thisMonth}-${String(day).padStart(2, '0')}`;
    return dayOf(now) < day ? here : nextDue(here, 'monthly', day);
  };
  const bill = (id: string, name: string, folderId: string, amount: number, more: Partial<Bill>): Bill => ({
    id, name, kind: folderId.startsWith('i_') ? 'income' : 'expense', folderId, amount, cadence: 'monthly', nextDueDate: now, active: true, ...more,
  });
  const lastPay = entries.filter((entry) => entry.merchant === 'Paycheck').at(-1)?.date ?? now;
  const bills = [
    bill('b_rent', 'Maple Street Apartments', 'f_housing', 895, { nextDueDate: after(1), dueDay: 1 }),
    bill('b_electric', 'City Electric', 'f_housing', 72, { nextDueDate: after(14), dueDay: 14, varies: true }),
    bill('b_phone', 'Phone plan', 'f_services', 30, { nextDueDate: after(9), dueDay: 9 }),
    bill('b_gym', 'Rec Center', 'f_health', 25, { nextDueDate: after(5), dueDay: 5 }),
    bill('b_car', 'Car insurance', 'f_travel', 412, { cadence: 'halfyear', nextDueDate: addDays(now, 71) }),
    bill('b_pay', 'Paycheck', 'i_internship', 1185, { cadence: 'biweekly', nextDueDate: addDays(lastPay, 14) }),
  ];

  const seen = (store: string, daysAgo: number, cost: number, quantity: number, unit: PriceUnit, compare: PriceUnit) => ({
    id: `${store}-${daysAgo}`, date: addDays(now, -daysAgo), store, price: cost, quantity, unit, unitPrice: pricePer(cost, quantity, unit, compare) ?? 0,
  });
  const item = (id: string, name: string, category: string, compareUnit: PriceUnit, benchmarkKey: string | undefined, prices: Array<[string, number, number, number, PriceUnit]>): PriceBookItem => ({
    id, name, brand: '', category, compareUnit, ...(benchmarkKey ? { benchmarkKey } : {}),
    observations: prices.map(([store, daysAgo, cost, quantity, unit]) => seen(store, daysAgo, cost, quantity, unit, compareUnit)),
  });
  const items = [
    item('p_eggs', 'Eggs', 'Dairy and eggs', 'doz', 'eggs', [
      ['Corner Market', 96, 3.49, 1, 'doz'], ['Barn Warehouse', 74, 5.89, 2, 'doz'], ['Corner Market', 41, 2.99, 1, 'doz'], ['Green Valley Foods', 30, 3.79, 1, 'doz'], ['Barn Warehouse', 12, 4.69, 2, 'doz'], ['Corner Market', 6, 2.79, 1, 'doz'],
    ]),
    item('p_milk', 'Whole milk', 'Dairy and eggs', 'gal', 'milk', [
      ['Corner Market', 60, 3.99, 1, 'gal'], ['Green Valley Foods', 30, 2.79, 0.5, 'gal'], ['Barn Warehouse', 12, 3.45, 1, 'gal'], ['Corner Market', 6, 4.09, 1, 'gal'],
    ]),
    item('p_rice', 'Long-grain rice', 'Pantry', 'lb', 'rice', [
      ['Barn Warehouse', 74, 16.49, 20, 'lb'], ['Corner Market', 41, 5.49, 5, 'lb'], ['Green Valley Foods', 30, 2.29, 28, 'oz'],
    ]),
    item('p_coffee', 'Ground coffee', 'Pantry', 'lb', 'coffee', [
      ['Corner Market', 88, 9.99, 12, 'oz'], ['Barn Warehouse', 74, 17.99, 40, 'oz'], ['Corner Market', 20, 8.49, 12, 'oz'],
    ]),
    item('p_bananas', 'Bananas', 'Produce', 'lb', 'bananas', [['Corner Market', 20, 1.42, 2.1, 'lb'], ['Green Valley Foods', 30, 2.07, 2.6, 'lb']]),
    item('p_soap', 'Dish soap', 'Household', 'fl_oz', undefined, [['Corner Market', 41, 3.29, 19, 'fl_oz'], ['Barn Warehouse', 12, 9.99, 90, 'fl_oz']]),
  ];
  const wanted = (id: string, itemId: string | undefined, name: string, store: string, estimatedPrice: number, qty = 1): ListItem => ({
    id, name, store, estimatedPrice, qty, checked: false, ...(itemId ? { itemId } : {}),
  });
  const shopping = [
    wanted('l1', 'p_eggs', 'Eggs', 'Barn Warehouse', 4.69),
    wanted('l2', 'p_milk', 'Whole milk', 'Barn Warehouse', 3.45),
    wanted('l3', 'p_bananas', 'Bananas', 'Corner Market', 1.42),
    wanted('l4', 'p_coffee', 'Ground coffee', 'Barn Warehouse', 17.99),
    wanted('l5', undefined, 'Birthday candles', '', 0),
  ];

  const everyone = ['Sam', 'Alex', 'Jordan', 'Riley'];
  const split: SplitGroup = {
    id: 's_cabin', name: 'Cabin weekend', members: everyone, me: 'Sam',
    expenses: [
      { id: 'c1', date: trip, description: 'Cabin, two nights', amount: 384, paidBy: 'Sam', participants: everyone },
      { id: 'c2', date: trip, description: 'Groceries', amount: 92.35, paidBy: 'Alex', participants: everyone },
      { id: 'c3', date: addDays(trip, 1), description: 'Kayaks', amount: 114, paidBy: 'Jordan', participants: ['Sam', 'Jordan', 'Riley'] },
      { id: 'c4', date: addDays(trip, 9), description: '', amount: 96, paidBy: 'Riley', participants: ['Sam'], payment: true },
    ],
  };

  const put = (store: Change['store'], record: { id: string }): Change => ({ store, id: record.id, data: record as unknown as Record<string, unknown> });
  return applyChanges(emptyVault(), [
    ...entries.map((entry) => put('transactions', entry)),
    ...bills.map((entry) => put('recurring', entry)),
    ...items.map((entry) => put('priceBook', entry)),
    ...STARTER_FOLDERS.filter((folder) => BUDGETS[folder.id]).map((folder) => put('folders', { ...folder, monthlyBudget: BUDGETS[folder.id] } as { id: string })),
    put('splits', split),
    put('meta', { id: 'settings', monthlyExpenseCap: 2150, monthlyIncomeGoal: 0, defaultCurrency: 'USD', gasBenchmarkKey: 'gas_us' } as { id: string }),
    put('meta', { id: 'shopping', items: shopping } as { id: string }),
    put('meta', {
      id: 'goals',
      items: [
        { id: 'g_emergency', name: 'Emergency fund', targetAmount: 5000, savedAmount: 3150, note: 'High-yield savings' },
        { id: 'g_trip', name: 'Summer trip', targetAmount: 1800, savedAmount: 720, targetDate: addDays(now, 150) },
      ],
    } as { id: string }),
  ], 'cli_example', 2).vault;
}
