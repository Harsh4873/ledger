import { beforeEach, describe, expect, it } from 'vitest';
import type { StoreName } from '../types';
import { readBackup, restoreChanges, writeBackup } from './backup';
import { exampleVault } from './example';
import { createLedger, readClientId } from './ledger';
import { hasSession } from './session';
import { VAULT_KEY, emptyVault, mergeVaults, newer, readVault, readView, type Change, type Envelope, type Vault } from './vault';

class FakeStorage {
  data = new Map<string, string>();
  full = false;
  get length() { return this.data.size; }
  key(index: number) { return [...this.data.keys()][index] ?? null; }
  getItem(key: string) { return this.data.get(key) ?? null; }
  removeItem(key: string) { this.data.delete(key); }
  setItem(key: string, value: string) {
    if (this.full) throw new DOMException('full', 'QuotaExceededError');
    this.data.set(key, value);
  }
}

const envelope = (id: string, updatedAtMs: number, data: Record<string, unknown> | null, clientId = 'client_a'): Envelope => ({
  schemaVersion: 1, id, updatedAtMs, clientId, deleted: data === null, ...(data ? { data } : {}),
});
const put = (id: string, over: Record<string, unknown> = {}, store: StoreName = 'transactions'): Change => ({
  store, id, data: { id, date: '2026-12-10', kind: 'expense', amount: 5, currency: 'USD', amountUsd: 5, folderId: 'f_groceries', merchant: id, note: '', paymentMethod: 'card', tags: [], createdAtMs: 1, ...over },
});
/** What an older version left behind on first open. */
const oldStart = (): Vault => {
  const vault = emptyVault();
  vault.stores.folders.f_housing = envelope('f_housing', 1, { id: 'f_housing', name: 'Rent & Utilities', kind: 'expense', color: '#8f7ae5', icon: 'home', monthlyBudget: 750, order: 4 });
  vault.stores.meta.settings = envelope('settings', 1, { id: 'settings', monthlyExpenseCap: 1600, monthlyIncomeGoal: 2400 });
  return vault;
};

let storage: FakeStorage;
beforeEach(() => { storage = new FakeStorage(); });
const open = (client = 'client_a') => createLedger({ storage, clientId: client });

describe('what a new ledger starts with', () => {
  it('has folders but no made-up budgets, limits or entries', () => {
    const { view } = open().getState();
    expect(view.folders).toHaveLength(16);
    expect(view.folders.every((folder) => folder.monthlyBudget === 0)).toBe(true);
    expect(view.settings).toMatchObject({ monthlyExpenseCap: 0, monthlyIncomeGoal: 0 });
    expect(view.entries).toEqual([]);
    expect(storage.data.size).toBe(0);
  });

  it('ignores the made-up numbers an older version saved but nobody edited', () => {
    storage.setItem(VAULT_KEY, JSON.stringify(oldStart()));
    const { view } = open().getState();
    expect(view.folders.find((folder) => folder.id === 'f_housing')).toMatchObject({ name: 'Rent and utilities', monthlyBudget: 0 });
    expect(view.settings.monthlyExpenseCap).toBe(0);
  });

  it('ignores the made-up limits even when they were saved along with another setting', () => {
    const vault = emptyVault();
    vault.stores.meta.settings = envelope('settings', 1700000000000, { id: 'settings', defaultCurrency: 'EUR', monthlyExpenseCap: 1600, monthlyIncomeGoal: 2400 });
    storage.setItem(VAULT_KEY, JSON.stringify(vault));
    expect(open().getState().view.settings).toMatchObject({ defaultCurrency: 'EUR', monthlyExpenseCap: 0, monthlyIncomeGoal: 0 });
    vault.stores.meta.settings = envelope('settings', 1700000000001, { id: 'settings', monthlyExpenseCap: 1600, monthlyIncomeGoal: 2000 });
    storage.setItem(VAULT_KEY, JSON.stringify(vault));
    expect(open().getState().view.settings).toMatchObject({ monthlyExpenseCap: 1600, monthlyIncomeGoal: 2000 });
  });

  it('keeps the ones that were edited', () => {
    const vault = oldStart();
    vault.stores.folders.f_housing = envelope('f_housing', 1700000000000, { id: 'f_housing', name: 'Rent', kind: 'expense', color: '#8f7ae5', icon: 'home', monthlyBudget: 810, order: 4 });
    vault.stores.folders.f_school = envelope('f_school', 1700000000000, null);
    storage.setItem(VAULT_KEY, JSON.stringify(vault));
    const { view } = open().getState();
    expect(view.folders.find((folder) => folder.id === 'f_housing')).toMatchObject({ name: 'Rent', monthlyBudget: 810 });
    expect(view.folders.some((folder) => folder.id === 'f_school')).toBe(false);
  });

  it('reads the shopping list older versions kept with the settings until it is changed', () => {
    const vault = emptyVault();
    vault.stores.meta.settings = envelope('settings', 1700000000000, { id: 'settings', monthlyExpenseCap: 1200, basket: [{ id: 'b1', name: 'Eggs', store: 'Barn', estimatedPrice: 4.39, qty: 2, checked: false }] });
    storage.setItem(VAULT_KEY, JSON.stringify(vault));
    const ledger = open();
    expect(ledger.getState().view.shopping).toMatchObject([{ name: 'Eggs', qty: 2 }]);
    const undo = ledger.commit([{ store: 'meta', id: 'shopping', data: { id: 'shopping', items: [] } }]);
    expect(ledger.getState().view.shopping).toEqual([]);
    undo();
    expect(ledger.getState().view.shopping).toMatchObject([{ name: 'Eggs' }]);
    expect(ledger.getState().view.settings.monthlyExpenseCap).toBe(1200);
  });
});

describe('saving', () => {
  it('survives a reload and can be undone', () => {
    const ledger = open();
    ledger.commit([put('one')]);
    const undo = ledger.commit([put('one', { amount: 9, amountUsd: 9 }), put('two')]);
    expect(open().getState().view.entries.map((entry) => [entry.id, entry.amount])).toEqual([['two', 5], ['one', 9]]);
    undo();
    expect(open().getState().view.entries.map((entry) => [entry.id, entry.amount])).toEqual([['one', 5]]);
  });

  it('puts a starter folder back when its first edit is undone', () => {
    const ledger = open();
    const gas = ledger.getState().view.folders.find((folder) => folder.id === 'f_gas')!;
    ledger.commit([{ store: 'folders', id: 'f_gas', data: { ...gas, monthlyBudget: 90 } }])();
    expect(ledger.getState().view.folders.find((folder) => folder.id === 'f_gas')).toEqual(gas);
    ledger.commit([{ store: 'folders', id: 'f_gas', data: null }])();
    expect(ledger.getState().view.folders.find((folder) => folder.id === 'f_gas')).toEqual(gas);
  });

  it('does not lose what another tab saved', () => {
    const first = open('client_a');
    const second = open('client_b');
    first.commit([put('one')]);
    second.commit([put('two')]);
    first.commit([put('three')]);
    expect(open().getState().view.entries.map((entry) => entry.id).sort()).toEqual(['one', 'three', 'two']);
    second.otherTab(storage.getItem(VAULT_KEY));
    expect(second.getState().view.entries).toHaveLength(3);
    first.erase();
    second.otherTab(null);
    second.commit([put('four')]);
    expect(open().getState().view.entries.map((entry) => entry.id)).toEqual(['four']);
  });

  it('says so when the browser is out of space and keeps the entry on screen', () => {
    const ledger = open();
    storage.full = true;
    ledger.commit([put('one')]);
    expect(ledger.getState()).toMatchObject({ problem: 'full', view: { entries: [{ id: 'one' }] } });
    storage.full = false;
    ledger.commit([put('two')]);
    expect(ledger.getState().problem).toBeNull();
  });

  it('keeps a copy of saved data it cannot read', () => {
    storage.setItem(VAULT_KEY, '{"schemaVersion":1,"stores":{');
    const ledger = open();
    expect(ledger.getState().problem).toBe('unreadable');
    expect(ledger.damagedCopy()).toContain('stores');
    ledger.commit([put('one')]);
    expect(storage.getItem(`${VAULT_KEY}-damaged`)).toContain('stores');
  });

  it('opens even when a saved record is missing half its fields', () => {
    const vault = emptyVault();
    vault.stores.transactions.a = envelope('a', 5, { date: '2026-12-01', amount: 12 });
    vault.stores.transactions.b = envelope('b', 5, { date: 'soon', amount: 12 });
    vault.stores.priceBook.c = envelope('c', 5, { name: 'Eggs' });
    vault.stores.splits.d = envelope('d', 5, { expenses: 'none' });
    vault.stores.recurring.e = envelope('e', 5, { nextDueDate: '2026-12-31', cadence: 'sometimes' });
    storage.setItem(VAULT_KEY, JSON.stringify(vault));
    const { view } = open().getState();
    expect(view.entries).toMatchObject([{ id: 'a', amountUsd: 12, merchant: '', tags: [] }]);
    expect(view.items).toMatchObject([{ name: 'Eggs', observations: [] }]);
    expect(view.splits).toMatchObject([{ members: [], expenses: [] }]);
    expect(view.bills).toMatchObject([{ cadence: 'monthly', active: true }]);
  });

  it('finds the example entries an older version mixed in', () => {
    const ledger = open();
    ledger.commit([put('demo_t1', { isDemo: true }), put('mine')]);
    expect(ledger.getState().view.leftovers).toEqual([{ store: 'transactions', id: 'demo_t1' }]);
  });

  it('keeps the same device id', () => {
    const id = readClientId(storage);
    expect(id).toMatch(/^[A-Za-z0-9_-]{8,128}$/);
    expect(readClientId(storage)).toBe(id);
  });
});

describe('putting two copies together', () => {
  it('lets the later edit win and settles a tie the same way on both sides', () => {
    const a = envelope('x', 10, { n: 1 }, 'client_a');
    const b = envelope('x', 10, { n: 2 }, 'client_b');
    expect(newer(a, b)).toBe(b);
    expect(newer(b, a)).toBe(b);
    expect(newer(a, { ...a })).toBe(a);
    expect(newer(envelope('x', 11, null), b).deleted).toBe(true);
  });

  it('changes nothing when there is nothing new', () => {
    const vault = emptyVault();
    vault.stores.transactions.a = envelope('a', 5, { date: '2026-12-01' });
    expect(mergeVaults(vault, structuredClone(vault))).toBe(vault);
  });

  it('takes newer records from the cloud and drops older ones', () => {
    const ledger = open();
    ledger.commit([put('one')]);
    const saved = ledger.getVault().stores.transactions.one;
    ledger.receive('transactions', [envelope('one', 5, { ...saved.data, amount: 1 }), envelope('cloud', 5, { ...saved.data })]);
    expect(ledger.getState().view.entries.map((entry) => entry.id).sort()).toEqual(['cloud', 'one']);
    expect(ledger.getVault().stores.transactions.one).toBe(saved);
  });
});

describe('backups', () => {
  it('brings back what is missing without undoing later edits', () => {
    const ledger = open();
    ledger.commit([put('kept', { amountUsd: 1 }), put('deleted'), put('same')]);
    const file = writeBackup(ledger.getVault());
    ledger.commit([put('kept', { amountUsd: 2 }), { store: 'transactions', id: 'deleted', data: null }, put('added')]);
    const backup = readBackup(file);
    expect(backup.counts.entries).toBe(3);
    expect(restoreChanges(ledger.getVault(), backup.vault, 'add').map((change) => change.id)).toEqual(['deleted']);
    const undo = ledger.commit(restoreChanges(ledger.getVault(), backup.vault, 'replace'));
    expect(ledger.getState().view.entries.map((entry) => [entry.id, entry.amountUsd]).sort()).toEqual([['deleted', 5], ['kept', 1], ['same', 5]]);
    undo();
    expect(ledger.getState().view.entries.map((entry) => [entry.id, entry.amountUsd]).sort()).toEqual([['added', 5], ['kept', 2], ['same', 5]]);
  });

  it('turns away files that are not backups and counts what it had to skip', () => {
    for (const text of ['', 'date,amount', '{}', '[]', '{"schemaVersion":1}', '{"schemaVersion":2,"stores":{}}']) expect(() => readBackup(text)).toThrow('isn’t a Ledger backup');
    const file = JSON.stringify({ schemaVersion: 1, stores: { transactions: { a: { id: 'b' }, c: envelope('c', 9, { date: 'soon' }), d: envelope('d', 9, { date: '2026-12-01' }) } } });
    expect(readBackup(file)).toMatchObject({ skipped: 2, counts: { entries: 1, bills: 0 } });
    expect(readVault(null)).toBeNull();
  });
});

describe('the example', () => {
  it.each(['2026-12-25', '2027-01-01', '2028-02-29', '2027-03-31'])('makes sense on %s and saves nothing', (now) => {
    const view = readView(exampleVault(now));
    expect(view.entries.length).toBeGreaterThan(120);
    expect(view.entries.every((entry) => entry.date <= now && entry.amountUsd > 0 && view.folders.some((folder) => folder.id === entry.folderId))).toBe(true);
    expect(view.bills.every((bill) => bill.nextDueDate >= now)).toBe(true);
    expect(view.items.every((item) => item.observations.every((seen) => seen.unitPrice > 0))).toBe(true);
    const ledger = createLedger({ seed: exampleVault(now) });
    ledger.commit([put('mine')]);
    expect(storage.data.size).toBe(0);
    expect(ledger.getState().view.entries.some((entry) => entry.id === 'mine')).toBe(true);
  });
});

describe('noticing a saved sign-in', () => {
  it('only counts the shared one', () => {
    expect(hasSession(storage)).toBe(false);
    storage.setItem('firebase:authUser:key:something-else', '{}');
    expect(hasSession(storage)).toBe(false);
    storage.setItem('firebase:authUser:key:harsh-bet-owner-vault-v1', '{}');
    expect(hasSession(storage)).toBe(true);
  });

  it('counts nobody when the browser blocks storage', () => {
    const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { get() { throw new Error('denied'); }, configurable: true });
    try {
      expect(hasSession()).toBe(false);
    } finally {
      if (before) Object.defineProperty(globalThis, 'localStorage', before); else Reflect.deleteProperty(globalThis, 'localStorage');
    }
  });
});
