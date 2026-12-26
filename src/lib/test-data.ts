import { STARTER_FOLDERS } from '../data/folders';
import type { Bill, Entry, Folder } from '../types';

let made = 0;

/** An entry for tests: spent, on a card, in dollars. */
export function entry(over: Partial<Entry> & { amountUsd?: number } = {}): Entry {
  made += 1;
  const amount = over.amount ?? over.amountUsd ?? 10;
  return {
    id: `t${made}`, date: '2026-12-10', kind: 'expense', amount, currency: 'USD', amountUsd: amount, folderId: 'f_groceries',
    merchant: 'Corner Market', note: '', paymentMethod: 'card', tags: [], createdAtMs: made, ...over,
  };
}

export function bill(over: Partial<Bill> = {}): Bill {
  made += 1;
  return {
    id: `b${made}`, name: 'Rent', kind: 'expense', folderId: 'f_housing', amount: 900, cadence: 'monthly', nextDueDate: '2027-01-01', active: true, ...over,
  };
}

export const folders: Folder[] = STARTER_FOLDERS.map((folder) => ({ ...folder }));
