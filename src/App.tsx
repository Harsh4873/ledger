import {
  CalendarDays, ChartColumn, CircleHelp, Cloud as CloudIcon, CloudAlert, CloudOff, Ellipsis, Fuel, LayoutGrid, List, Plus, ReceiptText, Settings2, ShoppingBasket, Users,
  type LucideIcon,
} from 'lucide-react';
import { Component, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AppContext, PAGES, PAGE_NAMES, download, linkTo, readRoute, type AppState, type EntryStart, type Page, type Route } from './context';
import { loadAverages } from './data/averages';
import { writeBackup } from './data/backup';
import type { Cloud, SyncState } from './data/cloud';
import { exampleVault } from './data/example';
import { createLedger, readClientId, type Ledger } from './data/ledger';
import { hasSession } from './data/session';
import { watchTheme } from './data/theme';
import { VAULT_KEY, type Change } from './data/vault';
import { today } from './lib/dates';
import { makeFolderGuesser, noFolder } from './lib/folders';
import { BillsPage } from './pages/Bills';
import { EntriesPage } from './pages/Entries';
import { EntryDialog } from './pages/EntryDialog';
import { GasPage } from './pages/Gas';
import { MonthPage } from './pages/Month';
import { SettingsPage } from './pages/Settings';
import { ShoppingPage } from './pages/Shopping';
import { SplitPage } from './pages/Split';
import { TrendsPage } from './pages/Trends';
import type { Averages, Entry, Kind } from './types';
import { Dialog } from './ui/Dialog';

const ICONS: Record<Page, LucideIcon> = {
  month: CalendarDays, entries: List, bills: ReceiptText, shopping: ShoppingBasket, gas: Fuel, trends: ChartColumn, split: Users, settings: Settings2,
};

const HELP = '/ledger/documentation/';

function openLedger(): Ledger {
  try {
    return createLedger({ storage: window.localStorage, clientId: readClientId(window.localStorage) });
  } catch {
    const blocked = () => { throw new Error('Storage is blocked'); };
    return createLedger({ storage: { getItem: blocked, setItem: blocked, removeItem: blocked } });
  }
}

/** The date on this device. It moves on at midnight, or when the app is opened again the next day. */
function useToday() {
  const [now, setNow] = useState(() => today());
  useEffect(() => {
    const check = () => setNow(today());
    const timer = setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return now;
}

/** `visit` goes up with every link followed, so opening a page again clears what was filtered on it. */
function useRoute(): Route & { visit: number } {
  const [route, setRoute] = useState(() => ({ ...readRoute(location.hash), visit: 0 }));
  useEffect(() => {
    const change = () => {
      setRoute((current) => ({ ...readRoute(location.hash), visit: current.visit + 1 }));
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);
  return route;
}

class PageGuard extends Component<{ children: ReactNode; onBackup: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="empty" role="alert">
        <h2>This page couldn’t be shown</h2>
        <p>Your entries are still saved. Reloading usually fixes it. If it keeps happening, download a backup first.</p>
        <div className="empty-actions">
          <button type="button" className="btn btn-primary" onClick={() => location.reload()}>Reload</button>
          <button type="button" className="btn" onClick={this.props.onBackup}>Download a backup</button>
        </div>
      </div>
    );
  }
}

const SYNC_TEXT: Record<SyncState['status'], string> = {
  off: 'Saved on this device', syncing: 'Syncing', synced: 'Synced', offline: 'Offline, saved here', problem: 'Sync needs attention',
};

function SyncLine({ sync }: { sync: SyncState }) {
  const Icon = sync.status === 'problem' ? CloudAlert : sync.status === 'offline' || sync.status === 'off' ? CloudOff : CloudIcon;
  return <a href={linkTo('settings')} className={`side-link side-sync is-${sync.status}`}><Icon size={18} aria-hidden="true" />{SYNC_TEXT[sync.status]}</a>;
}

interface Toast {
  id: number;
  message: string;
  undo: () => void;
}

const BACKUP_AT_KEY = 'harsh-ledger-last-backup-v1';
const readLastBackup = () => { try { return Number(localStorage.getItem(BACKUP_AT_KEY) || 0) || 0; } catch { return 0; } };
const writeLastBackup = (at: number) => { try { localStorage.setItem(BACKUP_AT_KEY, String(at)); } catch { /* ignore */ } };

export function App() {
  const [ledger] = useState(openLedger);
  const [example, setExample] = useState<Ledger | null>(null);
  const active = example ?? ledger;
  const { view, problem, sync } = useSyncExternalStore(active.subscribe, active.getState);
  const now = useToday();
  const route = useRoute();
  const [averages, setAverages] = useState<Averages | null>(null);
  const [cloud, setCloud] = useState<Cloud | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [editing, setEditing] = useState<{ entry?: Entry; start?: EntryStart } | null>(null);
  const [more, setMore] = useState(false);
  const [lastBackupAt, setLastBackupAt] = useState(readLastBackup);
  const main = useRef<HTMLElement>(null);

  useEffect(() => watchTheme(), []);
  useEffect(() => { void loadAverages().then(setAverages); }, []);
  useEffect(() => {
    const other = (event: StorageEvent) => {
      if (event.key === VAULT_KEY || event.key === null) ledger.otherTab(event.newValue);
    };
    window.addEventListener('storage', other);
    return () => window.removeEventListener('storage', other);
  }, [ledger]);

  /** Loaded only for someone who is signed in or about to be, so nobody else waits for it. */
  const loading = useRef(false);
  const loadCloud = useCallback(() => {
    if (loading.current) return;
    loading.current = true;
    import('./data/cloud').then(({ connect }) => {
      const connected = connect({ getVault: ledger.getVault, receive: ledger.receive, reportSync: ledger.reportSync });
      ledger.useCloud(connected);
      setCloud(connected);
    }).catch(() => {
      loading.current = false;
      if (hasSession()) ledger.reportSync({ status: 'offline' });
    });
  }, [ledger]);
  useEffect(() => { if (hasSession()) loadCloud(); }, [loadCloud]);

  useEffect(() => {
    document.title = `${PAGE_NAMES[route.page]} - Ledger`;
    setMore(false);
    if (route.visit > 0) main.current?.focus({ preventScroll: true });
  }, [route.page, route.visit]);

  // Quick add shortcut: press "n" outside inputs and dialogs.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || document.querySelector('dialog[open]')) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      if (event.key.toLowerCase() === 'n') {
        event.preventDefault();
        setEditing({});
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 9000);
    return () => clearTimeout(timer);
  }, [toast]);

  const save = useCallback((changes: readonly Change[], message?: string) => {
    const undo = active.commit(changes);
    if (message) setToast({ id: Date.now(), message, undo });
  }, [active]);

  const guess = useMemo(() => makeFolderGuesser(view.entries, view.folders), [view.entries, view.folders]);
  const app = useMemo<AppState>(() => {
    const byId = new Map(view.folders.map((folder) => [folder.id, folder]));
    return {
      view, now, averages, guess, save, example: Boolean(example),
      folderOf: (id: string, kind: Kind) => byId.get(id) ?? noFolder(kind),
      addEntry: (start?: EntryStart) => setEditing({ start }),
      editEntry: (entry: Entry) => setEditing({ entry }),
    };
  }, [view, now, averages, guess, save, example]);

  const backup = () => {
    download(`ledger-backup-${now}.json`, writeBackup(ledger.getVault()), 'application/json');
    const at = Date.now();
    writeLastBackup(at);
    setLastBackupAt(at);
  };
  const showExample = () => {
    setExample(createLedger({ seed: exampleVault(now, averages?.series.find((series) => series.key === 'gas_us')) }));
    setToast(null);
    location.hash = linkTo('month');
  };
  const leaveExample = () => {
    setExample(null);
    setToast(null);
    location.hash = linkTo('month');
  };

  const pageKey = `${route.page}:${route.visit}:${example ? 'example' : 'own'}`;
  const link = (page: Page, size = 20) => {
    const Icon = ICONS[page];
    return <a key={page} href={linkTo(page)} aria-current={route.page === page ? 'page' : undefined}><Icon size={size} aria-hidden="true" /><span>{PAGE_NAMES[page]}</span></a>;
  };
  const inMore = !(['month', 'entries', 'shopping'] as Page[]).includes(route.page);

  return (
    <AppContext.Provider value={app}>
      <a className="skip" href="#main" onClick={(event) => {
        event.preventDefault();
        main.current?.focus();
      }}
      >Skip to the page
      </a>
      <div className="shell">
        <aside className="side">
          <a className="side-brand" href={linkTo('month')}><img src="/ledger/icon-192.png" width="36" height="36" alt="" /><span>Ledger</span></a>
          <nav aria-label="Pages">{PAGES.map((page) => link(page))}</nav>
          <div className="side-foot">
            {!example && <SyncLine sync={sync} />}
            <a className="side-link" href={HELP}><CircleHelp size={18} aria-hidden="true" />Help</a>
            <a className="side-link" href="/apps/"><LayoutGrid size={18} aria-hidden="true" />All apps</a>
          </div>
        </aside>

        <main id="main" ref={main} tabIndex={-1}>
          {example && (
            <div className="notice notice-example">
              <p>This is a made-up example. Try anything you like, because none of it is saved.</p>
              <button type="button" className="btn" onClick={leaveExample}>Back to my ledger</button>
            </div>
          )}
          {!example && problem && (
            <div className="notice notice-danger" role="alert">
              <p>
                {problem === 'full' && 'This browser is out of storage space, so your latest change isn’t saved yet. Download a backup, then clear some space or erase older data.'}
                {problem === 'blocked' && 'This browser is blocking storage, so nothing you add here will still be here next time. Private windows often do this.'}
                {problem === 'unreadable' && 'The saved ledger on this device couldn’t be read. Download the damaged copy before you add anything new.'}
              </p>
              {problem === 'unreadable'
                ? <button type="button" className="btn" onClick={() => download(`ledger-damaged-${now}.txt`, ledger.damagedCopy() ?? '', 'text/plain')}>Download the damaged copy</button>
                : <button type="button" className="btn" onClick={backup}>Download a backup</button>}
            </div>
          )}
          {!example && sync.status === 'problem' && route.page !== 'settings' && (
            <div className="notice notice-danger" role="alert">
              <p>{sync.message}</p>
              <a className="btn" href={linkTo('settings')}>Open Settings</a>
            </div>
          )}
          <PageGuard key={pageKey} onBackup={backup}>
            {route.page === 'month' && <MonthPage params={route.params} onExample={example ? undefined : showExample} onBackup={example || sync.status !== 'off' ? undefined : backup} lastBackupAt={lastBackupAt} />}
            {route.page === 'entries' && <EntriesPage params={route.params} />}
            {route.page === 'bills' && <BillsPage />}
            {route.page === 'shopping' && <ShoppingPage params={route.params} />}
            {route.page === 'gas' && <GasPage />}
            {route.page === 'trends' && <TrendsPage params={route.params} />}
            {route.page === 'split' && <SplitPage params={route.params} />}
            {route.page === 'settings' && (
              <SettingsPage params={route.params} ledger={ledger} sync={sync} cloud={cloud} loadCloud={loadCloud} onBackup={backup} onExample={example ? undefined : showExample} />
            )}
          </PageGuard>
        </main>

        <nav className="bottom" aria-label="Pages">
          {link('month', 22)}
          {link('entries', 22)}
          <button type="button" className="bottom-add" onClick={() => app.addEntry()} aria-label="Add entry"><Plus size={24} aria-hidden="true" /></button>
          {link('shopping', 22)}
          <button type="button" className={inMore ? 'is-here' : undefined} aria-haspopup="dialog" onClick={() => setMore(true)}><Ellipsis size={22} aria-hidden="true" /><span>{inMore ? PAGE_NAMES[route.page] : 'More'}</span></button>
        </nav>
      </div>

      {more && (
        <Dialog title="More" onClose={() => setMore(false)}>
          <nav className="more-pages" aria-label="More pages">
            {(['bills', 'gas', 'trends', 'split', 'settings'] as Page[]).map((page) => link(page))}
            <a href={HELP}><CircleHelp size={20} aria-hidden="true" /><span>Help</span></a>
            <a href="/apps/"><LayoutGrid size={20} aria-hidden="true" /><span>All apps</span></a>
          </nav>
        </Dialog>
      )}
      {editing && <EntryDialog key={editing.entry?.id ?? 'new'} entry={editing.entry} start={editing.start} onClose={() => setEditing(null)} />}
      <div className="toast-area" role="status">
        {toast && (
          <div className="toast" key={toast.id}>
            <span>{toast.message}</span>
            <button type="button" onClick={() => {
              toast.undo();
              setToast(null);
            }}
            >Undo
            </button>
          </div>
        )}
      </div>
    </AppContext.Provider>
  );
}
