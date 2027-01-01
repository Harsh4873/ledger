import type { StoreName } from '../types';
import { STORES, mergeVaults, readVault, readView, type Change, type Vault } from './vault';

export interface Backup {
  vault: Vault;
  counts: { entries: number; bills: number; items: number; splits: number; goals: number; shopping: number };
  /** Records that couldn't be read and will be left out. */
  skipped: number;
}

/** Read a backup file. Throws a message to show when it isn't one. */
export function readBackup(text: string): Backup {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error('That file isn’t a Ledger backup.');
  }
  const read = readVault(body);
  if (!read) throw new Error('That file isn’t a Ledger backup.');
  const view = readView(read.vault);
  const saved = Object.values(read.vault.stores.transactions).filter((envelope) => !envelope.deleted).length;
  return {
    vault: read.vault,
    counts: { entries: view.entries.length, bills: view.bills.length, items: view.items.length, splits: view.splits.length, goals: view.goals.length, shopping: view.shopping.length },
    skipped: read.skipped + (saved - view.entries.length),
  };
}

export const writeBackup = (vault: Vault) => JSON.stringify(vault, null, 2);

/**
 * The changes that bring a backup in. They are saved as new edits, so they reach the other devices too.
 * `add` keeps everything here and brings back what is missing or older. `replace` makes the ledger match the backup.
 */
export function restoreChanges(current: Vault, backup: Vault, how: 'add' | 'replace'): Change[] {
  const changes: Change[] = [];
  const merged = mergeVaults(current, backup);
  for (const store of STORES as readonly StoreName[]) {
    const here = current.stores[store];
    for (const [id, envelope] of Object.entries(backup.stores[store])) {
      if (envelope.deleted || !envelope.data) continue;
      const mine = here[id];
      const missing = !mine || mine.deleted;
      if (how === 'add' && !missing && merged.stores[store][id] === mine) continue;
      if (!missing && JSON.stringify(mine.data) === JSON.stringify(envelope.data)) continue;
      changes.push({ store, id, data: envelope.data });
    }
    if (how === 'replace') {
      for (const [id, envelope] of Object.entries(here)) {
        const kept = backup.stores[store][id];
        if (!envelope.deleted && (!kept || kept.deleted)) changes.push({ store, id, data: null });
      }
    }
  }
  return changes;
}
