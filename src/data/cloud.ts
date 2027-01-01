import { getRedirectResult, onAuthStateChanged, signInWithPopup, signInWithRedirect, signOut, type User } from 'firebase/auth';
import { collection, doc, onSnapshot, setDoc, writeBatch, type Unsubscribe } from 'firebase/firestore';
import type { StoreName } from '../types';
import { authPersistenceReady, firebaseAuth, googleProvider, ledgerFirestore } from './firebase';
import { OwnerVaultAccessError, resolveOwnerVault } from './owner-vault';
import { STORES, isUntouched, newer, readEnvelope, type Envelope, type Vault } from './vault';

export interface SyncState {
  /** `off` means nobody is signed in and everything stays on this device. */
  status: 'off' | 'syncing' | 'synced' | 'offline' | 'problem';
  message?: string;
}

export interface CloudHost {
  getVault: () => Vault;
  receive: (store: StoreName, incoming: readonly Envelope[]) => void;
  reportSync: (state: SyncState) => void;
}

export interface Cloud {
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  send: (written: ReadonlyArray<{ store: StoreName; envelope: Envelope }>) => void;
}

const ROOT = 'ledger_users';
const BATCH = 400;

const codeOf = (error: unknown) => (typeof error === 'object' && error && 'code' in error ? String(error.code) : '');

function explain(error: unknown): string {
  const code = codeOf(error);
  if (error instanceof OwnerVaultAccessError) return error.message;
  if (/popup-closed-by-user|cancelled-popup-request|redirect-cancelled/.test(code)) return 'Sign-in was cancelled. Nothing changed.';
  if (code.includes('popup-blocked')) return 'Allow the Google sign-in window, then try again.';
  if (code.includes('permission-denied')) return 'Sync is only set up for the site owner’s account. Everything is still saved here.';
  if (code.includes('network') || code.includes('unavailable') || !navigator.onLine) return 'You’re offline. Try again when you’re connected.';
  return 'Sync didn’t finish. Everything is still saved here.';
}

/** Keeps the ledger on this device and the owner's copy in the cloud the same. */
export function connect(host: CloudHost): Cloud {
  let vaultId: string | null = null;
  let listeners: Unsubscribe[] = [];
  let waiting = 0;
  let failure: string | null = null;
  /** Stores the server has answered for. Until then the local records may be behind, so nothing is sent. */
  let ready = new Set<StoreName>();
  let retryOnline: (() => void) | null = null;

  function report() {
    if (failure) host.reportSync({ status: 'problem', message: failure });
    else if (!vaultId) host.reportSync({ status: 'off' });
    else if (!navigator.onLine) host.reportSync({ status: 'offline' });
    else host.reportSync({ status: waiting > 0 || ready.size < STORES.length ? 'syncing' : 'synced' });
  }

  function stop() {
    listeners.forEach((unsubscribe) => unsubscribe());
    listeners = [];
    if (retryOnline) {
      window.removeEventListener('online', retryOnline);
      retryOnline = null;
    }
    ready = new Set();
    vaultId = null;
  }

  const place = (store: StoreName, id: string) => doc(ledgerFirestore, ROOT, vaultId!, store, id);

  async function write(store: StoreName, envelopes: readonly Envelope[]) {
    if (envelopes.length === 0) return;
    waiting += 1;
    report();
    let batchFailed = false;
    try {
      for (let index = 0; index < envelopes.length; index += BATCH) {
        const part = envelopes.slice(index, index + BATCH);
        const batch = writeBatch(ledgerFirestore);
        for (const envelope of part) batch.set(place(store, envelope.id), envelope);
        try {
          await batch.commit();
        } catch (error) {
          if (!codeOf(error).includes('permission-denied')) throw error;
          // The rules refuse a record that is older than the saved one, and one refusal fails the
          // whole batch. Send them singly; the listener brings the newer copy of any that is refused.
          const results = await Promise.allSettled(part.map((envelope) => setDoc(place(store, envelope.id), envelope)));
          if (results.some((result) => result.status === 'rejected')) {
            batchFailed = true;
            if (results.every((result) => result.status === 'rejected')) {
              await new Promise((resolve) => { setTimeout(resolve, 2000); });
              if (part.some((envelope) => host.getVault().stores[store][envelope.id] === envelope)) throw error;
            }
          }
        }
      }
      if (!batchFailed) failure = null;
    } catch (error) {
      failure = explain(error);
    } finally {
      waiting -= 1;
      report();
    }
  }

  function listen(id: string) {
    vaultId = id;
    failure = null;
    report();
    for (const store of STORES) {
      listeners.push(onSnapshot(
        collection(ledgerFirestore, ROOT, id, store),
        { includeMetadataChanges: true },
        (snapshot) => {
          const remote = new Map<string, Envelope>();
          for (const document of snapshot.docs) {
            const envelope = readEnvelope(document.data(), document.id);
            if (envelope && !isUntouched(envelope)) remote.set(envelope.id, envelope);
          }
          host.receive(store, [...remote.values()]);
          if (!snapshot.metadata.fromCache && !ready.has(store)) {
            ready.add(store);
            const mine = Object.values(host.getVault().stores[store]).filter((envelope) => {
              const theirs = remote.get(envelope.id);
              return !isUntouched(envelope) && (!theirs || newer(theirs, envelope) !== theirs);
            });
            void write(store, mine);
          }
          report();
        },
        (error) => {
          failure = explain(error);
          stop();
          report();
        },
      ));
    }
  }

  async function follow(user: User | null) {
    stop();
    if (!user) {
      report();
      return;
    }
    host.reportSync({ status: navigator.onLine ? 'syncing' : 'offline' });
    try {
      const membership = await resolveOwnerVault(ledgerFirestore, user);
      if (firebaseAuth.currentUser?.uid === user.uid) listen(membership.vaultId);
    } catch (error) {
      if (codeOf(error).includes('unavailable') || !navigator.onLine) {
        host.reportSync({ status: 'offline' });
        retryOnline = () => { retryOnline = null; void follow(firebaseAuth.currentUser); };
        window.addEventListener('online', retryOnline, { once: true });
        return;
      }
      failure = explain(error);
      report();
    }
  }

  void authPersistenceReady.then(() => getRedirectResult(firebaseAuth)).catch((error) => {
    failure = explain(error);
    report();
  });
  onAuthStateChanged(firebaseAuth, (user) => void follow(user));
  window.addEventListener('online', report);
  window.addEventListener('offline', report);

  return {
    async signIn() {
      failure = null;
      host.reportSync({ status: 'syncing' });
      try {
        await signInWithPopup(firebaseAuth, googleProvider);
      } catch (error) {
        if (/popup-blocked|operation-not-supported/.test(codeOf(error))) {
          await signInWithRedirect(firebaseAuth, googleProvider);
          return;
        }
        failure = explain(error);
        report();
      }
    },
    async signOut() {
      stop();
      failure = null;
      await signOut(firebaseAuth);
      report();
    },
    send(written) {
      if (!vaultId) return;
      for (const store of STORES) {
        if (!ready.has(store)) continue;
        void write(store, written.filter((item) => item.store === store).map((item) => item.envelope));
      }
    },
  };
}
