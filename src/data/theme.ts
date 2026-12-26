/** Light or dark is one choice that most apps on harsh.bet share. */
const KEY = 'harsh-theme';

export type ThemeChoice = 'light' | 'dark' | 'system';

export function readTheme(): ThemeChoice {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Follow the device when storage is blocked.
  }
  return 'system';
}

/** The page picks its theme before it first paints, in index.html. This keeps up with later changes. */
export function applyTheme(choice = readTheme()) {
  const theme = choice === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : choice;
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f6f7f6' : '#121514');
}

export function saveTheme(choice: ThemeChoice) {
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    // It still changes for this visit.
  }
  applyTheme(choice);
}

export function watchTheme(): () => void {
  const device = matchMedia('(prefers-color-scheme: light)');
  const onDevice = () => applyTheme();
  const onStorage = (event: StorageEvent) => { if (event.key === KEY || event.key === null) applyTheme(); };
  device.addEventListener?.('change', onDevice);
  window.addEventListener('storage', onStorage);
  return () => {
    device.removeEventListener?.('change', onDevice);
    window.removeEventListener('storage', onStorage);
  };
}
