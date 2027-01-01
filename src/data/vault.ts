import type {
  Bill, Entry, Folder, FuelGrade, GoalsRecord, ListItem, PaymentMethod, PriceBookItem, SavingsGoal, Settings, ShoppingList, SplitExpense, SplitGroup, StoreName,
} from '../types';
import { isCadence } from '../lib/bills';
import { isDate } from '../lib/dates';
import { round2 } from '../lib/money';
import { cleanObservation } from '../lib/prices';
import { isUnit } from '../lib/units';
import { isGasRegion } from './averages';
import { STARTER_FOLDERS } from './folders';

export const VAULT_KEY = 'harsh-ledger-vault-v1';
export const CLIENT_KEY = 'harsh-ledger-client-id-v1';

export const STORES: readonly StoreName[] = ['transactions', 'folders', 'priceBook', 'recurring', 'incomeStreams', 'splits', 'meta'];

type Data = Record<string, unknown>;

/** How every record is saved, here and in the cloud. The newest `updatedAtMs` wins. */
export interface Envelope {
  schemaVersion: 1;
  id: string;
  updatedAtMs: number;
  clientId: string;
  deleted: boolean;
  data?: Data;
}

export type EnvelopeMap = Record<string, Envelope>;

export interface Vault {
  schemaVersion: 1;
  stores: Record<StoreName, EnvelopeMap>;
}

export const emptyVault = (): Vault => ({
  schemaVersion: 1,
  stores: { transactions: {}, folders: {}, priceBook: {}, recurring: {}, incomeStreams: {}, splits: {}, meta: {} },
});

export const isRecord = (value: unknown): value is Data => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export function readEnvelope(value: unknown, id: string): Envelope | null {
  if (!isRecord(value)) return null;
  const { updatedAtMs, clientId, deleted, data } = value;
  if (value.id !== id || typeof updatedAtMs !== 'number' || !Number.isFinite(updatedAtMs) || typeof deleted !== 'boolean') return null;
  if (!deleted && !isRecord(data)) return null;
  const base = { schemaVersion: 1 as const, id, updatedAtMs: Math.max(0, Math.round(updatedAtMs)), clientId: typeof clientId === 'string' ? clientId : '', deleted };
  return deleted ? base : { ...base, data: data as Data };
}

/** Older versions saved their starter folders and settings with this stamp. They were never edited, so they don't count. */
export const isUntouched = (envelope: Envelope) => envelope.updatedAtMs <= 1;

/** Read a saved vault or a backup. Records that can't be read are left out and counted. */
export function readVault(value: unknown): { vault: Vault; skipped: number } | null {
  if (!isRecord(value) || value.schemaVersion !== 1 || !isRecord(value.stores)) return null;
  const vault = emptyVault();
  let skipped = 0;
  for (const store of STORES) {
    const saved = value.stores[store];
    if (!isRecord(saved)) continue;
    for (const [id, raw] of Object.entries(saved)) {
      const envelope = readEnvelope(raw, id);
      if (!envelope) skipped += 1;
      else if (!isUntouched(envelope)) vault.stores[store][id] = envelope;
    }
  }
  return { vault, skipped };
}

/** The later edit wins. Two edits in the same millisecond are settled the same way on every device. */
export function newer(a: Envelope | undefined, b: Envelope): Envelope {
  if (!a) return b;
  if (a.updatedAtMs !== b.updatedAtMs) return a.updatedAtMs > b.updatedAtMs ? a : b;
  return b.clientId > a.clientId ? b : a;
}

/** Put two copies together record by record. Returns the first one untouched when nothing in it changes. */
export function mergeVaults(base: Vault, other: Vault): Vault {
  let changed = false;
  const stores = { ...base.stores };
  for (const store of STORES) {
    let next: EnvelopeMap | null = null;
    for (const [id, envelope] of Object.entries(other.stores[store])) {
      const current = stores[store][id];
      if (newer(current, envelope) === current) continue;
      next ??= { ...stores[store] };
      next[id] = envelope;
    }
    if (next) {
      stores[store] = next;
      changed = true;
    }
  }
  return changed ? { schemaVersion: 1, stores } : base;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const amount = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const above = (value: unknown) => (amount(value) > 0 ? amount(value) : undefined);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const texts = (value: unknown) => list(value).filter((item): item is string => typeof item === 'string');
const kindOf = (value: unknown) => (value === 'income' ? 'income' as const : 'expense' as const);

const METHODS: readonly PaymentMethod[] = ['card', 'debit', 'cash', 'zelle', 'venmo', 'ach', 'other'];
const methodOf = (value: unknown) => METHODS.find((method) => method === value);
const gradeOf = (value: unknown) => (['87', '89', '93', 'ev'] as FuelGrade[]).find((grade) => grade === value);

/** Drop keys with nothing in them, so saved records stay small and the cloud accepts them. */
export function compact<T>(value: T): T {
  if (Array.isArray(value)) return value.map(compact) as T;
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).map(([key, item]) => [key, compact(item)])) as T;
}

function readEntry(id: string, data: Data): Entry | null {
  if (!isDate(data.date)) return null;
  const value = Math.abs(amount(data.amount));
  const dollars = typeof data.amountUsd === 'number' && Number.isFinite(data.amountUsd) ? Math.abs(data.amountUsd) : value;
  return compact({
    id,
    date: data.date,
    kind: kindOf(data.kind),
    amount: value,
    currency: text(data.currency) || 'USD',
    amountUsd: dollars,
    fxRateSnapshot: above(data.fxRateSnapshot),
    folderId: text(data.folderId),
    merchant: text(data.merchant),
    note: text(data.note),
    paymentMethod: methodOf(data.paymentMethod) ?? 'other',
    tags: texts(data.tags),
    gallons: above(data.gallons),
    odometer: above(data.odometer),
    fuelGrade: gradeOf(data.fuelGrade),
    partialFill: data.partialFill === true || undefined,
    skippedFill: data.skippedFill === true || undefined,
    billId: text(data.billId) || undefined,
    isDemo: data.isDemo === true || undefined,
    createdAtMs: amount(data.createdAtMs),
  });
}

function readFolder(id: string, data: Data): Folder {
  return compact({
    id,
    name: text(data.name).trim() || 'Unnamed folder',
    kind: kindOf(data.kind),
    color: /^#[0-9a-f]{6}$/i.test(text(data.color)) ? text(data.color) : '#8a857b',
    icon: text(data.icon) || 'folder',
    monthlyBudget: Math.max(0, amount(data.monthlyBudget)),
    order: amount(data.order),
    hidden: data.hidden === true || undefined,
  });
}

function readItem(id: string, data: Data): PriceBookItem {
  return compact({
    id,
    name: text(data.name).trim() || 'Unnamed item',
    brand: text(data.brand),
    category: text(data.category),
    barcode: text(data.barcode) || undefined,
    benchmarkKey: text(data.benchmarkKey) || undefined,
    compareUnit: isUnit(data.compareUnit) ? data.compareUnit : 'ct',
    observations: list(data.observations).flatMap((raw, index) => {
      const seen = isRecord(raw) ? cleanObservation(raw, index) : null;
      return seen && isDate(seen.date) ? [seen] : [];
    }),
    isDemo: data.isDemo === true || undefined,
  });
}

function readBill(id: string, data: Data): Bill | null {
  if (!isDate(data.nextDueDate)) return null;
  const day = amount(data.dueDay);
  return compact({
    id,
    name: text(data.name).trim() || 'Unnamed bill',
    kind: kindOf(data.kind),
    folderId: text(data.folderId),
    amount: Math.abs(amount(data.amount)),
    cadence: isCadence(data.cadence) ? data.cadence : 'monthly',
    nextDueDate: data.nextDueDate,
    dueDay: day >= 1 && day <= 31 ? Math.round(day) : undefined,
    varies: data.varies === true || undefined,
    paymentMethod: methodOf(data.paymentMethod),
    active: data.active !== false,
    note: text(data.note) || undefined,
    isDemo: data.isDemo === true || undefined,
  });
}

function readSplit(id: string, data: Data): SplitGroup {
  const members = [...new Set(texts(data.members).map((name) => name.trim()).filter(Boolean))];
  return compact({
    id,
    name: text(data.name).trim() || 'Unnamed group',
    members,
    me: members.includes(text(data.me)) ? text(data.me) : members.find((name) => name.toLowerCase() === 'me'),
    expenses: list(data.expenses).flatMap((raw, index): SplitExpense[] => {
      if (!isRecord(raw) || !isDate(raw.date) || !(amount(raw.amount) > 0)) return [];
      const shares = isRecord(raw.shares)
        ? Object.fromEntries(Object.entries(raw.shares).filter(([, value]) => amount(value) > 0).map(([name, value]) => [name, amount(value)]))
        : undefined;
      return [compact({
        id: text(raw.id) || `e_${index}`,
        date: raw.date,
        description: text(raw.description),
        amount: round2(amount(raw.amount)),
        paidBy: text(raw.paidBy) || members[0] || '',
        participants: texts(raw.participants),
        shares: shares && Object.keys(shares).length > 0 ? shares : undefined,
        payment: raw.payment === true || undefined,
      })];
    }),
    isDemo: data.isDemo === true || undefined,
  });
}

function readList(value: unknown): ListItem[] {
  return list(value).flatMap((raw, index) => (isRecord(raw) && text(raw.name)
    ? [compact({
      id: text(raw.id) || `l_${index}`,
      itemId: text(raw.itemId) || undefined,
      name: text(raw.name),
      store: text(raw.store),
      estimatedPrice: Math.max(0, amount(raw.estimatedPrice)),
      qty: Math.max(1, Math.round(amount(raw.qty)) || 1),
      checked: raw.checked === true,
    })]
    : []));
}

function readGoals(value: unknown): SavingsGoal[] {
  return list(value).flatMap((raw, index) => (isRecord(raw) && text(raw.name).trim() && round2(Math.max(0, amount(raw.targetAmount))) > 0
    ? [compact({
      id: text(raw.id) || `goal_${index}`,
      name: text(raw.name).trim(),
      targetAmount: round2(Math.max(0, amount(raw.targetAmount))),
      savedAmount: round2(Math.max(0, amount(raw.savedAmount))),
      targetDate: isDate(raw.targetDate) ? raw.targetDate : undefined,
      note: text(raw.note).trim() || undefined,
    })]
    : []));
}

export const DEFAULT_SETTINGS: Settings = {
  id: 'settings', theme: 'system', defaultCurrency: 'USD', gasBenchmarkKey: 'gas_us', monthlyIncomeGoal: 0, monthlyExpenseCap: 0,
};

function readSettings(data: Data | undefined): Settings {
  if (!data) return DEFAULT_SETTINGS;
  const method = methodOf(data.paymentMethod);
  // The first version made both of these up and saved them along with any other setting.
  const madeUp = data.monthlyExpenseCap === 1600 && data.monthlyIncomeGoal === 2400;
  return compact({
    id: 'settings' as const,
    theme: data.theme === 'light' || data.theme === 'dark' ? data.theme : 'system' as const,
    defaultCurrency: /^[A-Z]{3}$/.test(text(data.defaultCurrency)) ? text(data.defaultCurrency) : 'USD',
    gasBenchmarkKey: isGasRegion(data.gasBenchmarkKey) ? data.gasBenchmarkKey : 'gas_us' as const,
    monthlyIncomeGoal: madeUp ? 0 : Math.max(0, amount(data.monthlyIncomeGoal)),
    monthlyExpenseCap: madeUp ? 0 : Math.max(0, amount(data.monthlyExpenseCap)),
    paymentMethod: method,
    notBills: texts(data.notBills),
  });
}

/** Everything the screens show, read out of the saved records. */
export interface View {
  entries: Entry[];
  folders: Folder[];
  items: PriceBookItem[];
  bills: Bill[];
  splits: SplitGroup[];
  shopping: ListItem[];
  goals: SavingsGoal[];
  settings: Settings;
  /** Records from the example older versions wrote into the real ledger. */
  leftovers: Array<{ store: StoreName; id: string }>;
}

function live<T>(map: EnvelopeMap, read: (id: string, data: Data) => T | null): T[] {
  const out: T[] = [];
  for (const [id, envelope] of Object.entries(map)) {
    const record = envelope.deleted || !envelope.data || isUntouched(envelope) ? null : read(id, envelope.data);
    if (record) out.push(record);
  }
  return out;
}

const isLeftover = (id: string, envelope: Envelope) => !envelope.deleted && (id.startsWith('demo_') || envelope.data?.isDemo === true);

export function readView(vault: Vault): View {
  const { stores } = vault;
  const folders = new Map(STARTER_FOLDERS.map((folder) => [folder.id, folder]));
  for (const [id, envelope] of Object.entries(stores.folders)) {
    if (isUntouched(envelope)) continue;
    if (envelope.deleted || !envelope.data) folders.delete(id);
    else folders.set(id, readFolder(id, envelope.data));
  }
  const saved = stores.meta.settings;
  const settings = saved && !saved.deleted && !isUntouched(saved) ? saved.data : undefined;
  const shopping = stores.meta.shopping;
  const goals = stores.meta.goals;
  return {
    entries: live(stores.transactions, readEntry).sort((a, b) => b.date.localeCompare(a.date) || b.createdAtMs - a.createdAtMs || (a.id < b.id ? 1 : -1)),
    folders: [...folders.values()].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)),
    items: live(stores.priceBook, readItem).sort((a, b) => a.name.localeCompare(b.name)),
    bills: live(stores.recurring, readBill).sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate) || a.name.localeCompare(b.name)),
    splits: live(stores.splits, readSplit).sort((a, b) => a.name.localeCompare(b.name)),
    // The list has a record of its own now. Until it is first changed, read the one older versions kept with the settings.
    shopping: readList(shopping ? (shopping.data as unknown as ShoppingList | undefined)?.items : settings?.basket),
    goals: readGoals(goals ? (goals.data as unknown as GoalsRecord | undefined)?.items : undefined),
    settings: readSettings(settings),
    leftovers: STORES.flatMap((store) => Object.entries(stores[store])
      .filter(([id, envelope]) => isLeftover(id, envelope))
      .map(([id]) => ({ store, id }))),
  };
}

export type Change = { store: StoreName; id: string; data: Data | null };

/** Save or remove records. `null` removes one, leaving a marker so another device can't bring it back. */
export function applyChanges(vault: Vault, changes: readonly Change[], clientId: string, now = Date.now()): { vault: Vault; written: Array<{ store: StoreName; envelope: Envelope }> } {
  const stores = { ...vault.stores };
  const touched = new Set<StoreName>();
  const written: Array<{ store: StoreName; envelope: Envelope }> = [];
  for (const { store, id, data } of changes) {
    if (!touched.has(store)) {
      stores[store] = { ...stores[store] };
      touched.add(store);
    }
    const updatedAtMs = Math.max(now, (stores[store][id]?.updatedAtMs ?? 0) + 1);
    const base = { schemaVersion: 1 as const, id, updatedAtMs, clientId };
    const envelope: Envelope = data ? { ...base, deleted: false, data: compact(data) } : { ...base, deleted: true };
    stores[store][id] = envelope;
    written.push({ store, envelope });
  }
  return { vault: { schemaVersion: 1, stores }, written };
}

/** What a record holds when nothing was ever saved for it. */
function unsaved(vault: Vault, store: StoreName, id: string): Data | null {
  if (store === 'folders') return (STARTER_FOLDERS.find((folder) => folder.id === id) as unknown as Data | undefined) ?? null;
  if (store === 'meta' && id === 'settings') return { ...DEFAULT_SETTINGS };
  if (store === 'meta' && id === 'shopping') return { id, items: readView(vault).shopping };
  if (store === 'meta' && id === 'goals') return { id, items: readView(vault).goals };
  return null;
}

/** What the changed records held before, to put back on Undo. */
export const undoChanges = (vault: Vault, changes: readonly Change[]): Change[] => changes.map(({ store, id }) => {
  const before = vault.stores[store][id];
  if (!before || isUntouched(before)) return { store, id, data: unsaved(vault, store, id) };
  return { store, id, data: before.deleted ? null : before.data ?? null };
});
