import { useCallback, useEffect, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { authPersistenceReady, firebaseAuth, googleProvider, ledgerFirestore } from './firebase';
import { OwnerVaultAccessError, resolveOwnerVault } from './owner-vault';

export type VaultSyncStatus = 'signed-out' | 'syncing' | 'synced' | 'offline' | 'action-needed';

export interface VaultRecordEnvelope<T = Record<string, unknown>> {
  schemaVersion: 1;
  id: string;
  updatedAtMs: number;
  clientId: string;
  deleted: boolean;
  data?: T;
}

export interface VaultStoreConfig {
  readonly rootCollection: string;
  readonly stores: readonly string[];
}

export function omitUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => omitUndefinedDeep(item)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) out[k] = omitUndefinedDeep(v);
    }
    return out as T;
  }
  return value;
}

export function getOrCreateClientId(storageKey: string): string {
  try {
    const existing = localStorage.getItem(storageKey);
    if (existing && /^[A-Za-z0-9_-]{8,128}$/.test(existing)) return existing;
    const generated = `cli_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
    localStorage.setItem(storageKey, generated);
    return generated;
  } catch {
    return `cli_mem_${Date.now().toString(36)}`;
  }
}

export function chooseNewerEnvelope<T>(
  local: VaultRecordEnvelope<T> | undefined,
  remote: VaultRecordEnvelope<T>,
): VaultRecordEnvelope<T> {
  if (!local) return remote;
  if (remote.updatedAtMs !== local.updatedAtMs) {
    return remote.updatedAtMs > local.updatedAtMs ? remote : local;
  }
  return remote.clientId >= local.clientId ? remote : local;
}

export interface VaultSyncHandle {
  status: VaultSyncStatus;
  user: User | null;
  vaultId?: string;
  lastSyncedAt?: string;
  message?: string;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  pushRecord: (store: string, record: VaultRecordEnvelope<Record<string, unknown>>) => Promise<void>;
}

export function useVaultCollectionSync(
  config: VaultStoreConfig,
  getLocalMap: (store: string) => Map<string, VaultRecordEnvelope<Record<string, unknown>>>,
  applyRemoteRecords: (
    store: string,
    incoming: VaultRecordEnvelope<Record<string, unknown>>[],
  ) => void,
): VaultSyncHandle {
  const [status, setStatus] = useState<VaultSyncStatus>('signed-out');
  const [user, setUser] = useState<User | null>(null);
  const [vaultId, setVaultId] = useState<string | undefined>(undefined);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | undefined>(undefined);
  const [message, setMessage] = useState<string | undefined>(undefined);

  const vaultIdRef = useRef<string | undefined>(undefined);
  const getLocalRef = useRef(getLocalMap);
  const applyRemoteRef = useRef(applyRemoteRecords);
  getLocalRef.current = getLocalMap;
  applyRemoteRef.current = applyRemoteRecords;

  const pushRecord = useCallback(
    async (store: string, record: VaultRecordEnvelope<Record<string, unknown>>) => {
      const vid = vaultIdRef.current;
      if (!vid) return;
      try {
        const clean = omitUndefinedDeep(
          record.deleted
            ? {
                schemaVersion: 1,
                id: record.id,
                updatedAtMs: Math.round(record.updatedAtMs),
                clientId: record.clientId,
                deleted: true,
              }
            : {
                schemaVersion: 1,
                id: record.id,
                updatedAtMs: Math.round(record.updatedAtMs),
                clientId: record.clientId,
                deleted: false,
                data: record.data ?? {},
              },
        );
        await setDoc(doc(ledgerFirestore, config.rootCollection, vid, store, record.id), clean);
        setLastSyncedAt(new Date().toISOString());
        setStatus('synced');
        setMessage(undefined);
      } catch (err) {
        if (!navigator.onLine) {
          setStatus('offline');
          setMessage('Saved locally. Will sync when back online.');
        } else {
          setStatus('action-needed');
          setMessage(err instanceof Error ? err.message : 'Sync write failed.');
        }
      }
    },
    [config.rootCollection],
  );

  useEffect(() => {
    let active = true;
    let unsubs: Unsubscribe[] = [];

    const cleanupSubs = () => {
      unsubs.forEach((u) => u());
      unsubs = [];
    };

    const unsubAuth = onAuthStateChanged(firebaseAuth, async (nextUser) => {
      cleanupSubs();
      vaultIdRef.current = undefined;
      if (!active) return;
      setUser(nextUser);
      setVaultId(undefined);

      if (!nextUser) {
        setStatus('signed-out');
        setMessage(undefined);
        return;
      }

      setStatus('syncing');
      setMessage(undefined);

      try {
        await authPersistenceReady;
        const membership = await resolveOwnerVault(ledgerFirestore, nextUser);
        if (!active) return;
        vaultIdRef.current = membership.vaultId;
        setVaultId(membership.vaultId);

        const seededStores = new Set<string>();

        for (const storeName of config.stores) {
          const colRef = collection(ledgerFirestore, config.rootCollection, membership.vaultId, storeName);
          const unsub = onSnapshot(
            colRef,
            { includeMetadataChanges: false },
            (snap) => {
              if (!active) return;
              const localMap = getLocalRef.current(storeName);
              const remoteIds = new Set<string>();
              const toApply: VaultRecordEnvelope<Record<string, unknown>>[] = [];
              const toPush: VaultRecordEnvelope<Record<string, unknown>>[] = [];

              for (const docSnap of snap.docs) {
                const raw = docSnap.data() as Record<string, unknown>;
                if (
                  raw.schemaVersion !== 1
                  || typeof raw.id !== 'string'
                  || typeof raw.updatedAtMs !== 'number'
                  || typeof raw.clientId !== 'string'
                  || typeof raw.deleted !== 'boolean'
                ) {
                  continue;
                }
                const remote: VaultRecordEnvelope<Record<string, unknown>> = {
                  schemaVersion: 1,
                  id: raw.id,
                  updatedAtMs: raw.updatedAtMs,
                  clientId: raw.clientId,
                  deleted: raw.deleted,
                  data: raw.deleted ? undefined : (raw.data as Record<string, unknown> | undefined),
                };
                remoteIds.add(remote.id);
                const local = localMap.get(remote.id);
                const winner = chooseNewerEnvelope(local, remote);
                if (winner === remote && (!local || local.updatedAtMs !== remote.updatedAtMs || local.clientId !== remote.clientId || local.deleted !== remote.deleted)) {
                  toApply.push(remote);
                } else if (local && winner === local && (local.updatedAtMs !== remote.updatedAtMs || local.clientId !== remote.clientId)) {
                  toPush.push(local);
                }
              }

              if (!seededStores.has(storeName)) {
                seededStores.add(storeName);
                for (const [id, local] of localMap.entries()) {
                  if (!remoteIds.has(id)) {
                    toPush.push(local);
                  }
                }
              }

              if (toApply.length > 0) {
                applyRemoteRef.current(storeName, toApply);
              }
              for (const item of toPush) {
                void pushRecord(storeName, item);
              }

              setLastSyncedAt(new Date().toISOString());
              setStatus(navigator.onLine ? 'synced' : 'offline');
              setMessage(undefined);
            },
            (err) => {
              if (!active) return;
              if (!navigator.onLine) {
                setStatus('offline');
                setMessage('Offline — changes stay saved on this device.');
              } else {
                setStatus('action-needed');
                setMessage(err.message || 'Could not read owner vault.');
              }
            },
          );
          unsubs.push(unsub);
        }
      } catch (err) {
        if (!active) return;
        setStatus('action-needed');
        setMessage(
          err instanceof OwnerVaultAccessError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Sign-in failed.',
        );
      }
    });

    const onOnline = () => {
      if (vaultIdRef.current) setStatus('syncing');
    };
    const onOffline = () => {
      if (vaultIdRef.current) setStatus('offline');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      active = false;
      cleanupSubs();
      unsubAuth();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [config.rootCollection, config.stores, pushRecord]);

  const signIn = useCallback(async () => {
    setStatus('syncing');
    setMessage(undefined);
    try {
      await authPersistenceReady;
      await signInWithPopup(firebaseAuth, googleProvider);
    } catch (err) {
      setStatus('action-needed');
      setMessage(err instanceof Error ? err.message : 'Google sign-in was cancelled or blocked.');
    }
  }, []);

  const signOut = useCallback(async () => {
    try {
      await firebaseSignOut(firebaseAuth);
      setStatus('signed-out');
      setVaultId(undefined);
      vaultIdRef.current = undefined;
      setMessage(undefined);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not sign out.');
    }
  }, []);

  return { status, user, vaultId, lastSyncedAt, message, signIn, signOut, pushRecord };
}
