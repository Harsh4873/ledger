/** The one sign-in every private harsh.bet app shares. */
const SHARED_SESSION = ':harsh-bet-owner-vault-v1';

/** Whether someone is already signed in here, checked without loading the sync code. */
export function hasSession(where?: Pick<Storage, 'length' | 'key'>): boolean {
  try {
    // Asking for blocked storage is itself an error, so it happens in here.
    const storage = where ?? localStorage;
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key?.startsWith('firebase:authUser:') && key.endsWith(SHARED_SESSION)) return true;
    }
  } catch {
    // Storage is blocked, so nobody can be signed in either.
  }
  return false;
}
