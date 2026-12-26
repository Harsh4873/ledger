import { drop, newId, put, type AppState } from '../context';
import type { Change } from '../data/vault';
import { nextDue, paidDate } from '../lib/bills';
import { dateLabel } from '../lib/dates';
import { money } from '../lib/money';
import type { Bill, Entry } from '../types';

export const moveOn = (bill: Bill): Bill => ({ ...bill, nextDueDate: nextDue(bill.nextDueDate, bill.cadence, bill.dueDay) });

export function billEntry(bill: Bill, app: Pick<AppState, 'view' | 'now'>, amount = bill.amount, date = paidDate(bill.nextDueDate, app.now)): Entry {
  return {
    id: newId('tx'),
    date,
    kind: bill.kind,
    amount,
    currency: 'USD',
    amountUsd: amount,
    folderId: bill.folderId,
    merchant: bill.name,
    note: '',
    paymentMethod: bill.paymentMethod ?? (bill.kind === 'income' ? 'ach' : app.view.settings.paymentMethod ?? 'card'),
    tags: [],
    billId: bill.id,
    createdAtMs: Date.now(),
  };
}

/** Log the payment and move the bill to its next due date. */
export function payBill(bill: Bill, app: Pick<AppState, 'view' | 'now' | 'save'>, amount?: number, date?: string) {
  const entry = billEntry(bill, app, amount, date);
  const next = moveOn(bill);
  // A bill that changes each time expects about what it cost last time.
  const saved = bill.varies ? { ...next, amount: entry.amount } : next;
  app.save([put('transactions', entry), put('recurring', saved)], `${bill.name} ${bill.kind === 'income' ? 'received' : 'paid'}, ${money(entry.amountUsd)}. Next one ${dateLabel(next.nextDueDate, app.now)}`);
}

export function skipBill(bill: Bill, app: Pick<AppState, 'now' | 'save'>) {
  const next = moveOn(bill);
  app.save([put('recurring', next)], `Skipped ${bill.name}. Next one ${dateLabel(next.nextDueDate, app.now)}`);
}

export const removeAll = (records: ReadonlyArray<{ store: Change['store']; id: string }>) => records.map(({ store, id }) => drop(store, id));
