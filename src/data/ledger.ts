import type { StoreName } from '../types';
import type { Cloud, SyncState } from './cloud';
import {
  CLIENT_KEY, VAULT_KEY, applyChanges, emptyVault, mergeVaults, newer, readVault, readView, undoChanges,
  type Change, type Envelope, type Vault, type View,
} from './vault';

export type Problem = 'full' | 'blocked' | 'unreadable';

export interface LedgerState {
  view: View;
  problem: Problem | null;
  sync: SyncState;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface LedgerOptions {
  /** Left out for the example, which is never saved. */
  storage?: Store | null;
  seed?: Vault;
  clientId?: string;
}

const DAMAGED_KEY = `${VAULT_KEY}-damaged`;

export function readClientId(storage: Store): string {
  const made = `cli_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
  try {
    const saved = storage.getItem(CLIENT_KEY);
    if (saved && /^[A-Za-z0-9_-]{8,128}$/.test(saved)) return saved;
    storage.setItem(CLIENT_KEY, made);
  } catch {
    // Without storage this device gets a new id each visit, which is harmless.
  }
  return made;
}

const parse = (raw: string) => {
  try {
    return readVault(JSON.parse(raw));
  } catch {
    return null;
  }
};

/** The ledger on this device. It saves after every change, and the screens and the sync both go through it. */
export function createLedger({ storage = null, seed, clientId = 'cli_example' }: LedgerOptions = {}) {
  const listeners = new Set<() => void>();
  let vault = seed ?? emptyVault();
  let raw: string | null = null;
  let damaged: string | null = null;
  let cloud: Cloud | null = null;
  let state: LedgerState = { view: readView(vault), problem: null, sync: { status: 'off' } };

  function publish(next: Partial<LedgerState>) {
    state = { ...state, ...next };
    listeners.forEach((listener) => listener());
  }

  function load() {
    if (!storage) return;
    try {
      raw = storage.getItem(VAULT_KEY);
    } catch {
      publish({ problem: 'blocked' });
      return;
    }
    if (raw === null) return;
    const saved = parse(raw);
    if (!saved) {
      damaged = raw;
      publish({ problem: 'unreadable' });
      return;
    }
    vault = saved.vault;
    publish({ view: readView(vault) });
  }

  function save(): Problem | null {
    if (!storage) return null;
    try {
      if (damaged !== null) {
        // Keep what couldn't be read before writing over it.
        storage.setItem(DAMAGED_KEY, damaged);
        damaged = null;
      }
      const text = JSON.stringify(vault);
      storage.setItem(VAULT_KEY, text);
      raw = text;
      return null;
    } catch {
      return state.problem === 'blocked' ? 'blocked' : 'full';
    }
  }

  /** Another tab may have saved since this one last did. Take its changes in before writing over them. */
  function catchUp(text = storage?.getItem(VAULT_KEY) ?? null) {
    if (!storage || text === null || text === raw) return;
    const other = parse(text);
    if (other) vault = mergeVaults(vault, other.vault);
    raw = text;
  }

  function commit(changes: readonly Change[]): () => void {
    if (changes.length === 0) return () => undefined;
    try {
      catchUp();
    } catch {
      // Saving reports the problem below.
    }
    const back = undoChanges(vault, changes);
    const result = applyChanges(vault, changes, clientId);
    vault = result.vault;
    publish({ problem: save(), view: readView(vault) });
    cloud?.send(result.written);
    return () => { commit(back); };
  }

  load();

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getState: () => state,
    getVault: () => vault,
    /** Save or remove records. Returns a function that undoes it. */
    commit,
    /** Records from the cloud. Only the newer ones are kept. */
    receive(store: StoreName, incoming: readonly Envelope[]) {
      const current = vault.stores[store];
      const fresh = incoming.filter((envelope) => newer(current[envelope.id], envelope) !== current[envelope.id]);
      if (fresh.length === 0) return;
      const next = { ...current };
      for (const envelope of fresh) next[envelope.id] = envelope;
      vault = { schemaVersion: 1, stores: { ...vault.stores, [store]: next } };
      publish({ problem: save(), view: readView(vault) });
    },
    /** Another tab saved, or erased everything. */
    otherTab(text: string | null) {
      if (text === null) {
        vault = emptyVault();
        raw = null;
      } else catchUp(text);
      publish({ view: readView(vault) });
    },
    reportSync(sync: SyncState) {
      publish({ sync });
    },
    useCloud(next: Cloud | null) {
      cloud = next;
    },
    damagedCopy: () => damaged,
    /** Forget everything saved on this device. The synced copy isn't touched. */
    erase() {
      vault = emptyVault();
      raw = null;
      damaged = null;
      try {
        storage?.removeItem(VAULT_KEY);
        storage?.removeItem(DAMAGED_KEY);
      } catch {
        // Nothing was saved if storage is blocked.
      }
      publish({ problem: null, view: readView(vault) });
    },
  };
}

export type Ledger = ReturnType<typeof createLedger>;
