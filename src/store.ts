import { DEFAULT_FOLDERS, DEFAULT_META } from './defaults';
import type {
  Folder,
  LedgerMeta,
  LedgerStoreName,
  PriceBookItem,
  RecurringItem,
  SplitGroup,
  Transaction,
} from './types';
import type { VaultRecordEnvelope } from './vaultSync';

const STORAGE_KEY = 'harsh-ledger-vault-v1';

export type LedgerEnvelopeMap = Record<string, VaultRecordEnvelope<Record<string, unknown>>>;

export interface PersistedLedgerVault {
  schemaVersion: 1;
  stores: Record<LedgerStoreName, LedgerEnvelopeMap>;
}

export const LEDGER_STORES: readonly LedgerStoreName[] = [
  'transactions',
  'folders',
  'priceBook',
  'recurring',
  'incomeStreams',
  'splits',
  'meta',
];

export function makeEnvelope<T>(
  id: string,
  clientId: string,
  data: T,
  updatedAtMs = Date.now(),
): VaultRecordEnvelope<Record<string, unknown>> {
  return {
    schemaVersion: 1,
    id,
    updatedAtMs,
    clientId,
    deleted: false,
    data: data as unknown as Record<string, unknown>,
  };
}

export function makeTombstone(
  id: string,
  clientId: string,
  updatedAtMs = Date.now(),
): VaultRecordEnvelope<Record<string, unknown>> {
  return {
    schemaVersion: 1,
    id,
    updatedAtMs,
    clientId,
    deleted: true,
  };
}

export function createEmptyVault(clientId: string): PersistedLedgerVault {
  const now = 1; // Low baseline so cloud records always override fresh defaults
  const folderMap: LedgerEnvelopeMap = {};
  for (const f of DEFAULT_FOLDERS) {
    folderMap[f.id] = makeEnvelope(f.id, clientId, f, now);
  }
  const metaMap: LedgerEnvelopeMap = {
    settings: makeEnvelope('settings', clientId, DEFAULT_META, now),
  };
  return {
    schemaVersion: 1,
    stores: {
      transactions: {},
      folders: folderMap,
      priceBook: {},
      recurring: {},
      incomeStreams: {},
      splits: {},
      meta: metaMap,
    },
  };
}

export function loadLocalVault(clientId: string): { vault: PersistedLedgerVault; loadError: string | null } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { vault: createEmptyVault(clientId), loadError: null };
    const parsed = JSON.parse(raw) as PersistedLedgerVault;
    if (!parsed || parsed.schemaVersion !== 1 || !parsed.stores) {
      return { vault: createEmptyVault(clientId), loadError: 'Stored data format was invalid; started clean.' };
    }
    const base = createEmptyVault(clientId);
    for (const name of LEDGER_STORES) {
      const saved = parsed.stores[name];
      if (saved && typeof saved === 'object') {
        base.stores[name] = saved;
      }
    }
    // Ensure default folders exist only if user has zero folder records at all
    if (Object.keys(base.stores.folders).length === 0) {
      for (const f of DEFAULT_FOLDERS) {
        base.stores.folders[f.id] = makeEnvelope(f.id, clientId, f, 1);
      }
    }
    if (!base.stores.meta.settings) {
      base.stores.meta.settings = makeEnvelope('settings', clientId, DEFAULT_META, 1);
    }
    return { vault: base, loadError: null };
  } catch (err) {
    return {
      vault: createEmptyVault(clientId),
      loadError: err instanceof Error ? err.message : 'Could not read local storage.',
    };
  }
}

export function saveLocalVault(vault: PersistedLedgerVault): { ok: boolean; error?: string } {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(vault));
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Device storage quota reached — export a JSON backup.',
    };
  }
}

export function liveRecords<T>(map: LedgerEnvelopeMap): T[] {
  const out: T[] = [];
  for (const env of Object.values(map)) {
    if (!env.deleted && env.data) out.push(env.data as unknown as T);
  }
  return out;
}

export function extractViewData(vault: PersistedLedgerVault): {
  transactions: Transaction[];
  folders: Folder[];
  priceBook: PriceBookItem[];
  recurring: RecurringItem[];
  splits: SplitGroup[];
  meta: LedgerMeta;
} {
  const folders = liveRecords<Folder>(vault.stores.folders).sort((a, b) => a.order - b.order);
  const transactions = liveRecords<Transaction>(vault.stores.transactions).sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAtMs - a.createdAtMs,
  );
  const priceBook = liveRecords<PriceBookItem>(vault.stores.priceBook).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const recurring = liveRecords<RecurringItem>(vault.stores.recurring).sort((a, b) =>
    a.nextDueDate.localeCompare(b.nextDueDate),
  );
  const splits = liveRecords<SplitGroup>(vault.stores.splits).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const metaEnv = vault.stores.meta.settings;
  const meta: LedgerMeta =
    metaEnv && !metaEnv.deleted && metaEnv.data
      ? { ...DEFAULT_META, ...(metaEnv.data as unknown as Partial<LedgerMeta>) }
      : DEFAULT_META;

  return { transactions, folders, priceBook, recurring, splits, meta };
}
