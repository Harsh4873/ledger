import type { SplitExpense, SplitGroup } from '../types';
import { shortDate } from './dates';
import { cents, money } from './money';

export interface Transfer {
  from: string;
  to: string;
  amount: number;
}

export interface SplitSummary {
  /** What the group spent, without payments between members. */
  total: number;
  /** Above zero: the others owe this person. Below zero: they owe the others. */
  balances: Record<string, number>;
  /** What each person's share of the spending came to. */
  shares: Record<string, number>;
  paid: Record<string, number>;
  transfers: Transfer[];
}

const spot = (text: string) => {
  let hash = 0;
  for (const letter of text) hash = (hash * 31 + letter.charCodeAt(0)) >>> 0;
  return hash;
};

/**
 * What each person owes for one expense, in whole cents that add up exactly. When it doesn't divide
 * evenly the odd cents go to different people each time, so nobody always pays them.
 */
export function shareCents(expense: SplitExpense, members: readonly string[]): Record<string, number> {
  const total = cents(expense.amount);
  const out: Record<string, number> = {};
  if (expense.shares) {
    let given = 0;
    for (const [name, amount] of Object.entries(expense.shares)) {
      out[name] = cents(amount);
      given += out[name];
    }
    if (given === total) return out;
    for (const name of Object.keys(out)) delete out[name];
  }
  const people = expense.participants.length > 0 ? expense.participants : [...members];
  if (people.length === 0) return out;
  const base = Math.floor(total / people.length);
  const odd = total - base * people.length;
  const start = spot(expense.id) % people.length;
  people.forEach((name, index) => {
    const turn = (index - start + people.length) % people.length;
    out[name] = (out[name] ?? 0) + base + (turn < odd ? 1 : 0);
  });
  return out;
}

export function settle(group: SplitGroup): SplitSummary {
  const balance = new Map<string, number>(group.members.map((name) => [name, 0]));
  const share = new Map<string, number>(group.members.map((name) => [name, 0]));
  const paid = new Map<string, number>(group.members.map((name) => [name, 0]));
  const add = (map: Map<string, number>, name: string, amount: number) => map.set(name, (map.get(name) ?? 0) + amount);
  let total = 0;
  for (const expense of group.expenses) {
    if (!(expense.amount > 0)) continue;
    const owed = shareCents(expense, group.members);
    if (Object.keys(owed).length === 0) continue;
    add(balance, expense.paidBy, cents(expense.amount));
    for (const [name, amount] of Object.entries(owed)) add(balance, name, -amount);
    if (expense.payment) continue;
    total += cents(expense.amount);
    add(paid, expense.paidBy, cents(expense.amount));
    for (const [name, amount] of Object.entries(owed)) add(share, name, amount);
  }

  const owes = [...balance].filter(([, amount]) => amount < 0).map(([name, amount]) => ({ name, amount: -amount }));
  const owed = [...balance].filter(([, amount]) => amount > 0).map(([name, amount]) => ({ name, amount }));
  const transfers: Transfer[] = [];
  const pay = (from: { name: string; amount: number }, to: { name: string; amount: number }) => {
    const amount = Math.min(from.amount, to.amount);
    transfers.push({ from: from.name, to: to.name, amount: amount / 100 });
    from.amount -= amount;
    to.amount -= amount;
  };
  // Pairs that cancel out exactly go first, which saves a payment each time.
  for (const from of owes) {
    const match = owed.find((to) => to.amount > 0 && to.amount === from.amount);
    if (match) pay(from, match);
  }
  while (true) {
    const from = owes.filter((person) => person.amount > 0).sort((a, b) => b.amount - a.amount)[0];
    const to = owed.filter((person) => person.amount > 0).sort((a, b) => b.amount - a.amount)[0];
    if (!from || !to) break;
    pay(from, to);
  }

  const dollars = (map: Map<string, number>) => Object.fromEntries([...map].map(([name, amount]) => [name, amount / 100 || 0]));
  return { total: total / 100, balances: dollars(balance), shares: dollars(share), paid: dollars(paid), transfers };
}

/** A message to send the group. */
export function settleText(group: SplitGroup): string {
  const summary = settle(group);
  const lines = [`${group.name}: ${money(summary.total)} in total`, ''];
  for (const expense of [...group.expenses].sort((a, b) => a.date.localeCompare(b.date))) {
    lines.push(expense.payment
      ? `${shortDate(expense.date)}: ${expense.paidBy} paid ${expense.participants[0]} ${money(expense.amount)}`
      : `${shortDate(expense.date)}: ${expense.description}, ${money(expense.amount)}, paid by ${expense.paidBy}`);
  }
  lines.push('');
  if (summary.transfers.length === 0) lines.push('Everyone is even.');
  else for (const transfer of summary.transfers) lines.push(`${transfer.from} pays ${transfer.to} ${money(transfer.amount)}`);
  return lines.join('\n');
}
