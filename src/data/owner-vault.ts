import type { User } from 'firebase/auth';
import { doc, getDoc, type Firestore } from 'firebase/firestore';

export const OWNER_VAULT_APP_NAME = 'harsh-bet-owner-vault-v1';
export const OWNER_VAULT_SCHEMA_VERSION = 1;

export interface OwnerVaultMembership {
  vaultId: string;
  schemaVersion: 1;
  status: 'active' | 'migrating';
}

export class OwnerVaultAccessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OwnerVaultAccessError';
  }
}

export function parseOwnerVaultMembership(value: unknown): OwnerVaultMembership | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Record<string, unknown>;
  if (candidate.schemaVersion !== OWNER_VAULT_SCHEMA_VERSION) return null;
  const status = candidate.status === 'active' || candidate.status === 'migrating' ? candidate.status : null;
  if (!status) return null;
  if (typeof candidate.vaultId !== 'string' || !/^[A-Za-z0-9_-]{12,128}$/.test(candidate.vaultId)) return null;
  return { vaultId: candidate.vaultId, schemaVersion: OWNER_VAULT_SCHEMA_VERSION, status };
}

/** Find where the signed-in owner's data lives. Anyone else is turned away here and again by the rules. */
export async function resolveOwnerVault(firestore: Firestore, user: User): Promise<OwnerVaultMembership> {
  let token;
  try {
    token = await user.getIdTokenResult();
  } catch (error) {
    if (!navigator.onLine) throw error;
    throw new OwnerVaultAccessError('Couldn’t verify that sign-in. Try again.');
  }
  if (token.signInProvider !== 'google.com' || typeof token.claims.email !== 'string' || token.claims.email_verified !== true) {
    throw new OwnerVaultAccessError('Sign in with a verified Google account.');
  }
  const snapshot = await getDoc(doc(firestore, 'owner_vault_members', user.uid));
  const membership = snapshot.exists() ? parseOwnerVaultMembership(snapshot.data()) : null;
  if (!membership) {
    throw new OwnerVaultAccessError('Sync is only set up for the site owner’s account. Everything is still saved here.');
  }
  return membership;
}
