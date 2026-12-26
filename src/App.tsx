import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Copy,
  Download,
  FolderPlus,
  Fuel,
  HelpCircle,
  LayoutDashboard,
  List,
  Moon,
  PieChart,
  Plus,
  RefreshCw,
  Repeat,
  Search,
  Settings2,
  ShoppingBasket,
  Sun,
  Trash2,
  Undo2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { CURRENCIES, convertToUsd, fetchFxRates, loadBenchmarks, lookupOpenFoodFacts, round2 } from './apis';
import {
  DonutChart,
  DualPriceChart,
  MonthlyBarChart,
  NetTrendChart,
  Sparkline,
  SpendingVelocityChart,
  WeekdayBarChart,
} from './charts';
import { DEFAULT_FOLDERS, DEFAULT_META, STORE_PRESETS, buildDemoDataset } from './defaults';
import {
  advanceDueDate,
  computeDailyBurn,
  computeFolderSlices,
  computeGasStats,
  computeMonthlySeries,
  computeMonthlyTotals,
  computeStationLeaderboard,
  computeTopMerchants,
  computeUnitPrice,
  computeWeekdayTotals,
  currentMonthKey,
  exportPriceBookCsv,
  exportTransactionsCsv,
  findCheapestObservation,
  formatCurrency,
  formatMonthLabel,
  formatUnitPrice,
  importBankCsv,
  normalizeToMonthly,
  parseQuickReceiptText,
  settleSplitGroup,
  shiftMonthKey,
  todayIsoDate,
} from './finance';
import {
  LEDGER_STORES,
  createEmptyVault,
  extractViewData,
  loadLocalVault,
  makeEnvelope,
  makeTombstone,
  saveLocalVault,
  type PersistedLedgerVault,
} from './store';
import type {
  BasketItem,
  BenchmarksPayload,
  BillingCadence,
  Folder,
  FolderKind,
  FxRatesPayload,
  LedgerMeta,
  LedgerStoreName,
  LedgerTab,
  PaymentMethod,
  PriceBookItem,
  PriceUnit,
  ProductLookupResult,
  RecurringItem,
  SplitGroup,
  Transaction,
} from './types';
import {
  getOrCreateClientId,
  useVaultCollectionSync,
  type VaultRecordEnvelope,
  type VaultStoreConfig,
} from './vaultSync';

const SYNC_CONFIG: VaultStoreConfig = {
  rootCollection: 'ledger_users',
  stores: LEDGER_STORES,
};

const FOLDER_COLORS = [
  '#2ea072', '#e07a5f', '#d89a3c', '#5c8fd6', '#8f7ae5',
  '#a84a56', '#39a3a8', '#6cb86c', '#d46b9e', '#9c9588',
];

const UNIT_OPTIONS: PriceUnit[] = ['oz', 'lb', 'g', 'kg', 'fl_oz', 'gal', 'ml', 'l', 'ct', 'doz'];

const TAB_ROUTES: Array<[LedgerTab, string, string, typeof LayoutDashboard]> = [
  ['overview', 'overview', 'Overview', LayoutDashboard],
  ['transactions', 'folders', 'Folders & Log', List],
  ['groceries', 'groceries', 'Groceries', ShoppingBasket],
  ['gas', 'gas', 'Gas & Fuel', Fuel],
  ['recurring', 'recurring', 'Income & Subs', Repeat],
  ['analytics', 'analytics', 'Analytics & Splits', PieChart],
  ['settings', 'settings', 'Settings', Settings2],
];

function readTabFromHash(): LedgerTab {
  const h = window.location.hash.replace('#', '').toLowerCase();
  const match = TAB_ROUTES.find(([, hash]) => hash === h);
  return match ? match[0] : 'overview';
}

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function downloadFile(name: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function daysBetweenIso(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso}T12:00:00`).getTime();
  const b = new Date(`${toIso}T12:00:00`).getTime();
  return Math.round((b - a) / 86_400_000);
}

export function App() {
  const clientIdRef = useRef<string>(getOrCreateClientId('harsh-ledger-client-id-v1'));
  const initialRef = useRef(loadLocalVault(clientIdRef.current));
  const [vault, setVault] = useState<PersistedLedgerVault>(initialRef.current.vault);
  const vaultRef = useRef(vault);
  vaultRef.current = vault;

  const [storageWarning, setStorageWarning] = useState<string | null>(initialRef.current.loadError);
  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    document.documentElement.dataset.theme === 'light' ? 'light' : 'dark',
  );
  const [tab, setTabState] = useState<LedgerTab>(readTabFromHash);
  const setTab = useCallback((next: LedgerTab) => {
    setTabState(next);
    const hash = TAB_ROUTES.find(([id]) => id === next)?.[1] ?? 'overview';
    if (window.location.hash !== `#${hash}`) window.location.hash = hash;
  }, []);

  useEffect(() => {
    const onHash = () => setTabState(readTabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const [monthKey, setMonthKey] = useState<string>(currentMonthKey());
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [txSearch, setTxSearch] = useState('');
  const [txKindFilter, setTxKindFilter] = useState<'all' | FolderKind>('all');
  const [txMethodFilter, setTxMethodFilter] = useState<'all' | PaymentMethod>('all');
  const [txSort, setTxSort] = useState<'date' | 'amount' | 'merchant'>('date');
  const [selectedTxIds, setSelectedTxIds] = useState<Set<string>>(new Set());
  const [bulkMoveFolder, setBulkMoveFolder] = useState<string>('f_groceries');

  // Grocery filters & basket
  const [grocStoreFilter, setGrocStoreFilter] = useState<string>('all');
  const [grocCatFilter, setGrocCatFilter] = useState<string>('all');
  const [grocSearch, setGrocSearch] = useState('');

  // External APIs & official benchmarks
  const [benchmarks, setBenchmarks] = useState<BenchmarksPayload | null>(null);
  const [fx, setFx] = useState<FxRatesPayload | null>(null);
  const [fxLoading, setFxLoading] = useState(false);

  // Modals
  const [txModal, setTxModal] = useState<{ open: boolean; editing: Transaction | null; presetKind?: FolderKind; presetFolderId?: string }>({ open: false, editing: null });
  const [folderModal, setFolderModal] = useState<{ open: boolean; editing: Folder | null }>({ open: false, editing: null });
  const [csvModal, setCsvModal] = useState(false);
  const [quickPasteModal, setQuickPasteModal] = useState(false);
  const [priceModal, setPriceModal] = useState<{ open: boolean; editing: PriceBookItem | null }>({ open: false, editing: null });
  const [obsModal, setObsModal] = useState<{ open: boolean; item: PriceBookItem | null }>({ open: false, item: null });
  const [recModal, setRecModal] = useState<{ open: boolean; editing: RecurringItem | null }>({ open: false, editing: null });
  const [splitModal, setSplitModal] = useState(false);

  const [toast, setToast] = useState<{ message: string; undo?: () => void } | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const showToast = useCallback((message: string, undo?: () => void) => {
    setToast({ message, undo });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), undo ? 6500 : 3200);
  }, []);

  const persistVault = useCallback((next: PersistedLedgerVault) => {
    vaultRef.current = next;
    setVault(next);
    const saved = saveLocalVault(next);
    setStorageWarning(saved.ok ? null : saved.error ?? 'Could not save to device storage.');
  }, []);

  const getLocalMap = useCallback((store: string) => {
    const map = vaultRef.current.stores[store as LedgerStoreName] ?? {};
    return new Map(Object.entries(map));
  }, []);

  const applyRemoteRecords = useCallback(
    (store: string, incoming: VaultRecordEnvelope<Record<string, unknown>>[]) => {
      const storeName = store as LedgerStoreName;
      const cur = vaultRef.current;
      const nextStore = { ...cur.stores[storeName] };
      for (const rec of incoming) nextStore[rec.id] = rec;
      persistVault({ ...cur, stores: { ...cur.stores, [storeName]: nextStore } });
    },
    [persistVault],
  );

  const sync = useVaultCollectionSync(SYNC_CONFIG, getLocalMap, applyRemoteRecords);

  const upsertRecord = useCallback(
    <T extends { id: string }>(store: LedgerStoreName, record: T) => {
      const env = makeEnvelope(record.id, clientIdRef.current, record);
      const cur = vaultRef.current;
      persistVault({
        ...cur,
        stores: { ...cur.stores, [store]: { ...cur.stores[store], [record.id]: env } },
      });
      void sync.pushRecord(store, env);
    },
    [persistVault, sync],
  );

  const removeRecord = useCallback(
    (store: LedgerStoreName, id: string, label: string) => {
      const cur = vaultRef.current;
      const prevEnv = cur.stores[store][id];
      if (!prevEnv || prevEnv.deleted) return;
      const tomb = makeTombstone(id, clientIdRef.current, Math.max(Date.now(), prevEnv.updatedAtMs + 1));
      persistVault({ ...cur, stores: { ...cur.stores, [store]: { ...cur.stores[store], [id]: tomb } } });
      void sync.pushRecord(store, tomb);
      showToast(`Removed ${label}`, () => {
        if (!prevEnv.data) return;
        const restored = makeEnvelope(id, clientIdRef.current, prevEnv.data, Date.now());
        persistVault({ ...vaultRef.current, stores: { ...vaultRef.current.stores, [store]: { ...vaultRef.current.stores[store], [id]: restored } } });
        void sync.pushRecord(store, restored);
      });
    },
    [persistVault, showToast, sync],
  );

  useEffect(() => {
    void loadBenchmarks().then(setBenchmarks);
    void fetchFxRates(false).then(setFx);
  }, []);

  const view = useMemo(() => extractViewData(vault), [vault]);
  const folderMap = useMemo(() => new Map(view.folders.map((f) => [f.id, f])), [view.folders]);
  const hasDemoData = useMemo(
    () => view.transactions.some((t) => t.isDemo) || view.priceBook.some((p) => p.isDemo) || view.recurring.some((r) => r.isDemo) || view.splits.some((s) => s.isDemo),
    [view],
  );

  const benchmarkByKey = useMemo(() => {
    const m = new Map<string, NonNullable<BenchmarksPayload['series']>[number]>();
    for (const s of benchmarks?.series ?? []) m.set(s.key, s);
    return m;
  }, [benchmarks]);

  const monthTransactions = useMemo(
    () => (monthKey === 'all' ? view.transactions : view.transactions.filter((t) => t.date.startsWith(monthKey))),
    [view.transactions, monthKey],
  );

  const filteredTransactions = useMemo(() => {
    const q = txSearch.trim().toLowerCase();
    const list = monthTransactions.filter((t) => {
      if (txKindFilter !== 'all' && t.kind !== txKindFilter) return false;
      if (txMethodFilter !== 'all' && t.paymentMethod !== txMethodFilter) return false;
      if (selectedFolderId && t.folderId !== selectedFolderId) return false;
      if (!q) return true;
      const folderName = folderMap.get(t.folderId)?.name.toLowerCase() ?? '';
      return (
        t.merchant.toLowerCase().includes(q)
        || t.note.toLowerCase().includes(q)
        || folderName.includes(q)
        || t.tags.some((tg) => tg.toLowerCase().includes(q))
      );
    });
    return [...list].sort((a, b) => {
      if (txSort === 'amount') return b.amountUsd - a.amountUsd;
      if (txSort === 'merchant') return a.merchant.localeCompare(b.merchant);
      return b.date.localeCompare(a.date) || b.createdAtMs - a.createdAtMs;
    });
  }, [monthTransactions, txKindFilter, txMethodFilter, selectedFolderId, txSearch, txSort, folderMap]);

  const totals = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const t of monthTransactions) {
      if (t.kind === 'income') income += t.amountUsd;
      else expense += t.amountUsd;
    }
    const net = income - expense;
    const savingsRate = income > 0 ? (net / income) * 100 : null;
    const safeRemaining = view.meta.monthlyExpenseCap - expense;
    return { income: round2(income), expense: round2(expense), net: round2(net), savingsRate, safeRemaining: round2(safeRemaining) };
  }, [monthTransactions, view.meta.monthlyExpenseCap]);

  const activeMonthForMetrics = monthKey === 'all' ? currentMonthKey() : monthKey;
  const burn = useMemo(() => computeDailyBurn(view.transactions, activeMonthForMetrics), [view.transactions, activeMonthForMetrics]);
  const expenseSlices = useMemo(() => computeFolderSlices(monthTransactions, view.folders, 'expense'), [monthTransactions, view.folders]);
  const incomeSlices = useMemo(() => computeFolderSlices(monthTransactions, view.folders, 'income'), [monthTransactions, view.folders]);
  const monthlySeries = useMemo(() => computeMonthlySeries(view.transactions, activeMonthForMetrics, 6), [view.transactions, activeMonthForMetrics]);
  const gasStats = useMemo(() => computeGasStats(view.transactions), [view.transactions]);
  const stationBoard = useMemo(() => computeStationLeaderboard(gasStats), [gasStats]);
  const recurringTotals = useMemo(() => computeMonthlyTotals(view.recurring), [view.recurring]);
  const topMerchants = useMemo(() => computeTopMerchants(monthTransactions, 8), [monthTransactions]);
  const weekdayTotals = useMemo(() => computeWeekdayTotals(monthTransactions), [monthTransactions]);
  const gasBenchmark = benchmarkByKey.get(view.meta.gasBenchmarkKey) ?? benchmarkByKey.get('gas_us');

  const today = todayIsoDate();
  const upcomingRecurring = useMemo(
    () =>
      view.recurring
        .filter((r) => r.active && daysBetweenIso(today, r.nextDueDate) <= 14)
        .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate)),
    [view.recurring, today],
  );
  const budgetAlerts = useMemo(
    () => expenseSlices.filter((s) => s.folder.monthlyBudget > 0 && s.total / s.folder.monthlyBudget >= 0.8),
    [expenseSlices],
  );

  const basket = view.meta.basket ?? [];
  const updateMeta = (patch: Partial<LedgerMeta>) => upsertRecord('meta', { ...view.meta, ...patch });

  const postRecurring = (r: RecurringItem) => {
    const tx: Transaction = {
      id: uid('tx'),
      date: todayIsoDate(),
      kind: r.kind,
      amount: r.amount,
      currency: 'USD',
      amountUsd: r.amount,
      folderId: r.folderId,
      merchant: r.name,
      note: `Posted from recurring (${r.cadence})`,
      paymentMethod: r.kind === 'income' ? 'ach' : 'card',
      tags: ['recurring'],
      createdAtMs: Date.now(),
    };
    upsertRecord('transactions', tx);
    upsertRecord('recurring', { ...r, nextDueDate: advanceDueDate(r.nextDueDate, r.cadence) });
    showToast(`Logged ${r.name} & advanced next due date.`);
  };

  const duplicateTx = (tx: Transaction) => {
    const copy: Transaction = { ...tx, id: uid('tx'), date: todayIsoDate(), createdAtMs: Date.now(), isDemo: undefined };
    upsertRecord('transactions', copy);
    showToast(`Duplicated "${tx.merchant}" for today.`);
  };

  const bulkDeleteSelected = () => {
    if (selectedTxIds.size === 0) return;
    const ids = [...selectedTxIds];
    const cur = vaultRef.current;
    const prevEnvs = ids.map((id) => cur.stores.transactions[id]).filter(Boolean);
    const nextMap = { ...cur.stores.transactions };
    const now = Date.now();
    for (const env of prevEnvs) {
      const tomb = makeTombstone(env.id, clientIdRef.current, Math.max(now, env.updatedAtMs + 1));
      nextMap[env.id] = tomb;
      void sync.pushRecord('transactions', tomb);
    }
    persistVault({ ...cur, stores: { ...cur.stores, transactions: nextMap } });
    setSelectedTxIds(new Set());
    showToast(`Removed ${prevEnvs.length} entries`, () => {
      const latest = vaultRef.current;
      const restoredMap = { ...latest.stores.transactions };
      for (const env of prevEnvs) {
        if (!env.data) continue;
        const r = makeEnvelope(env.id, clientIdRef.current, env.data, Date.now());
        restoredMap[env.id] = r;
        void sync.pushRecord('transactions', r);
      }
      persistVault({ ...latest, stores: { ...latest.stores, transactions: restoredMap } });
    });
  };

  const bulkMoveSelected = () => {
    if (selectedTxIds.size === 0) return;
    const cur = vaultRef.current;
    const nextMap = { ...cur.stores.transactions };
    for (const id of selectedTxIds) {
      const env = nextMap[id];
      if (!env || env.deleted || !env.data) continue;
      const updated = { ...(env.data as unknown as Transaction), folderId: bulkMoveFolder };
      const nextEnv = makeEnvelope(id, clientIdRef.current, updated, Date.now());
      nextMap[id] = nextEnv;
      void sync.pushRecord('transactions', nextEnv);
    }
    persistVault({ ...cur, stores: { ...cur.stores, transactions: nextMap } });
    const count = selectedTxIds.size;
    setSelectedTxIds(new Set());
    showToast(`Moved ${count} entries to ${folderMap.get(bulkMoveFolder)?.name ?? bulkMoveFolder}.`);
  };

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('harsh-theme', next); } catch { /* ignore */ }
  };

  const loadDemo = () => {
    const demo = buildDemoDataset(todayIsoDate());
    const cur = vaultRef.current;
    const now = Date.now();
    const nextStores = { ...cur.stores };
    for (const tx of demo.transactions) nextStores.transactions = { ...nextStores.transactions, [tx.id]: makeEnvelope(tx.id, clientIdRef.current, tx, now) };
    for (const pb of demo.priceBook) nextStores.priceBook = { ...nextStores.priceBook, [pb.id]: makeEnvelope(pb.id, clientIdRef.current, pb, now) };
    for (const rc of demo.recurring) nextStores.recurring = { ...nextStores.recurring, [rc.id]: makeEnvelope(rc.id, clientIdRef.current, rc, now) };
    for (const sp of demo.splits) nextStores.splits = { ...nextStores.splits, [sp.id]: makeEnvelope(sp.id, clientIdRef.current, sp, now) };
    persistVault({ ...cur, stores: nextStores });
    showToast('Loaded clearly marked DEMO entries.');
  };

  const clearDemo = () => {
    const cur = vaultRef.current;
    const now = Date.now();
    const nextStores = { ...cur.stores };
    (['transactions', 'priceBook', 'recurring', 'splits'] as LedgerStoreName[]).forEach((store) => {
      const m = { ...nextStores[store] };
      for (const [id, env] of Object.entries(m)) {
        if (id.startsWith('demo_') || (env.data && (env.data as { isDemo?: boolean }).isDemo)) {
          const tomb = makeTombstone(id, clientIdRef.current, Math.max(now, env.updatedAtMs + 1));
          m[id] = tomb;
          void sync.pushRecord(store, tomb);
        }
      }
      nextStores[store] = m;
    });
    persistVault({ ...cur, stores: nextStores });
    showToast('Cleared DEMO entries.');
  };

  const refreshFx = async () => {
    setFxLoading(true);
    const next = await fetchFxRates(true);
    setFx(next);
    setFxLoading(false);
    showToast(next ? `FX updated (${next.date})` : 'FX unavailable — using cached rates.');
  };

  const groceryCategories = useMemo(() => [...new Set(view.priceBook.map((i) => i.category))].sort(), [view.priceBook]);
  const groceryStores = useMemo(() => {
    const s = new Set<string>();
    for (const i of view.priceBook) for (const o of i.observations) s.add(o.store);
    return [...s].sort();
  }, [view.priceBook]);

  const filteredPriceBook = useMemo(() => {
    const q = grocSearch.trim().toLowerCase();
    return view.priceBook.filter((item) => {
      if (grocCatFilter !== 'all' && item.category !== grocCatFilter) return false;
      if (grocStoreFilter !== 'all' && !item.observations.some((o) => o.store === grocStoreFilter)) return false;
      if (!q) return true;
      return item.name.toLowerCase().includes(q) || item.brand.toLowerCase().includes(q) || item.category.toLowerCase().includes(q);
    });
  }, [view.priceBook, grocCatFilter, grocStoreFilter, grocSearch]);

  const addToBasket = (item: PriceBookItem) => {
    const best = findCheapestObservation(item);
    const next: BasketItem = {
      id: uid('b'),
      itemId: item.id,
      name: item.name,
      store: best?.store ?? STORE_PRESETS[0],
      estimatedPrice: best ? round2(best.price) : 0,
      qty: 1,
      checked: false,
    };
    updateMeta({ basket: [...basket, next] });
    showToast(`Added "${item.name}" to shopping basket.`);
  };

  const checkoutBasket = () => {
    const chosen = basket.filter((b) => b.checked);
    const source = chosen.length > 0 ? chosen : basket;
    const total = round2(source.reduce((s, b) => s + b.estimatedPrice * b.qty, 0));
    if (source.length === 0 || total <= 0) return;
    const stores = [...new Set(source.map((s) => s.store))].join(', ');
    upsertRecord('transactions', {
      id: uid('tx'),
      date: todayIsoDate(),
      kind: 'expense',
      amount: total,
      currency: 'USD',
      amountUsd: total,
      folderId: 'f_groceries',
      merchant: stores || 'Grocery Run',
      note: source.map((s) => `${s.name} x${s.qty}`).join(', '),
      paymentMethod: 'card',
      tags: ['groceries', 'basket'],
      createdAtMs: Date.now(),
    });
    updateMeta({ basket: basket.filter((b) => !source.some((x) => x.id === b.id)) });
    showToast(`Logged ${formatCurrency(total)} grocery trip!`);
  };

  const storageBytes = useMemo(() => {
    try { return new Blob([JSON.stringify(vault)]).size; } catch { return 0; }
  }, [vault]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true"><PieChart size={18} /></div>
          <div>
            <h1 className="brand-title">Ledger</h1>
            <p className="brand-sub">Cashflow, folders, groceries, gas & benchmarks</p>
          </div>
          <a href="/apps/" className="back-apps">Apps</a>
          <a href="/ledger/documentation/" className="back-apps" title="Documentation & help">
            <HelpCircle size={13} style={{ verticalAlign: 'text-bottom', marginRight: 4 }} />Help
          </a>
        </div>

        <div className="topbar-controls">
          <div className="month-pill">
            <button type="button" aria-label="Previous month" onClick={() => setMonthKey(monthKey === 'all' ? currentMonthKey() : shiftMonthKey(monthKey, -1))}><ChevronLeft size={15} /></button>
            <button type="button" onClick={() => setMonthKey(monthKey === 'all' ? currentMonthKey() : 'all')} title="Toggle All Time" style={{ minWidth: 82, textAlign: 'center', color: 'var(--text)' }}>{formatMonthLabel(monthKey)}</button>
            <button type="button" aria-label="Next month" onClick={() => setMonthKey(monthKey === 'all' ? currentMonthKey() : shiftMonthKey(monthKey, 1))}><ChevronRight size={15} /></button>
          </div>

          <button type="button" className="btn btn-primary" onClick={() => setTxModal({ open: true, editing: null, presetFolderId: selectedFolderId ?? undefined })}><Plus size={15} /> Add</button>

          <button
            type="button"
            className="sync-badge"
            onClick={() => (sync.user ? void sync.signOut() : void sync.signIn())}
            title={sync.message ?? (sync.user ? 'Signed in to owner vault — click to sign out' : 'Sign in with Google to sync')}
          >
            <span className={`sync-dot ${sync.status}`} />
            {sync.user ? <Cloud size={13} /> : <CloudOff size={13} />}
            <span>{sync.status === 'synced' ? 'Synced' : sync.status === 'syncing' ? 'Syncing…' : sync.status === 'offline' ? 'Offline' : sync.status === 'action-needed' ? 'Sync issue' : 'Sign in'}</span>
          </button>

          <button type="button" className="icon-btn" onClick={toggleTheme} aria-label="Toggle theme">
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </header>

      {storageWarning && (
        <div className="banner banner-err">
          <span><strong>Storage warning:</strong> {storageWarning}</span>
          <button type="button" className="btn btn-sm" onClick={() => downloadFile(`ledger-backup-${todayIsoDate()}.json`, JSON.stringify(vault, null, 2), 'application/json')}><Download size={13} /> Export backup</button>
        </div>
      )}
      {sync.status === 'action-needed' && sync.message && (
        <div className="banner banner-warn">
          <span><strong>Sync:</strong> {sync.message}</span>
          {sync.user && <button type="button" className="btn btn-sm" onClick={() => void sync.signOut()}>Sign out</button>}
        </div>
      )}
      {hasDemoData && (
        <div className="banner banner-demo">
          <span>Viewing <strong>DEMO</strong> sample data. Remove anytime with one click.</span>
          <button type="button" className="btn btn-sm btn-danger" onClick={clearDemo}>Clear DEMO data</button>
        </div>
      )}

      <nav className="tabs" aria-label="Ledger sections">
        {TAB_ROUTES.map(([id, , label, Icon]) => (
          <button key={id} type="button" className={`tab ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>
            <Icon size={15} /> {label}
          </button>
        ))}
      </nav>

      {/* 1. OVERVIEW */}
      {tab === 'overview' && (
        <>
          {view.transactions.length === 0 && (
            <div className="card empty-state">
              <h3>Start clean, or explore with sample data</h3>
              <p>Ledger never fabricates balances. Log a receipt, quick-paste lines, import a CSV statement, or load clearly marked DEMO entries.</p>
              <div className="row-gap" style={{ justifyContent: 'center' }}>
                <button type="button" className="btn btn-primary" onClick={() => setTxModal({ open: true, editing: null })}><Plus size={15} /> Add entry</button>
                <button type="button" className="btn" onClick={() => setQuickPasteModal(true)}>Quick-paste receipts</button>
                <button type="button" className="btn" onClick={() => setCsvModal(true)}><Upload size={15} /> Import CSV</button>
                <button type="button" className="btn" onClick={loadDemo}>Load DEMO data</button>
              </div>
            </div>
          )}

          <div className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-label"><span>Income</span><span className="chip chip-pos">{formatMonthLabel(monthKey)}</span></div>
              <div className="kpi-value tnum pos">{formatCurrency(totals.income)}</div>
              <div className="kpi-foot">{monthTransactions.filter((t) => t.kind === 'income').length} inflow entries</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label"><span>Expenses</span><span className="chip chip-neg">Outflow</span></div>
              <div className="kpi-value tnum neg">{formatCurrency(totals.expense)}</div>
              <div className="kpi-foot tnum">Daily burn: {formatCurrency(burn.dailyAvg)}/day · proj {formatCurrency(burn.projectedMonth)}</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label"><span>Net Cashflow</span><span className="chip">In − Out</span></div>
              <div className={`kpi-value tnum ${totals.net >= 0 ? 'pos' : 'neg'}`}>{formatCurrency(totals.net)}</div>
              <div className="kpi-foot">{totals.savingsRate === null ? 'No income in period' : `Savings rate: ${totals.savingsRate.toFixed(1)}%`}</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label"><span>Budget Remaining</span><span className="chip">Cap {formatCurrency(view.meta.monthlyExpenseCap)}</span></div>
              <div className={`kpi-value tnum ${totals.safeRemaining >= 0 ? 'pos' : 'neg'}`}>{formatCurrency(totals.safeRemaining)}</div>
              <div className="kpi-foot">Adjust cap in Settings</div>
            </div>
          </div>

          {(budgetAlerts.length > 0 || upcomingRecurring.length > 0) && (
            <div className="grid-2">
              <div className="card">
                <div className="card-header"><h2 className="card-title">Budget Alerts (≥80%)</h2></div>
                {budgetAlerts.length === 0 ? (
                  <p className="muted-tiny">Every budgeted folder is comfortably under 80%.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {budgetAlerts.map((a) => {
                      const pct = (a.total / a.folder.monthlyBudget) * 100;
                      return (
                        <div key={a.folder.id} className="banner" style={{ margin: 0, padding: '8px 12px' }}>
                          <span className="legend-name"><span className="dot" style={{ background: a.folder.color }} /><strong>{a.folder.name}</strong></span>
                          <span className={`chip ${pct >= 100 ? 'chip-neg' : 'chip-warn'}`}>{formatCurrency(a.total)} / {formatCurrency(a.folder.monthlyBudget)} ({pct.toFixed(0)}%)</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="card">
                <div className="card-header"><h2 className="card-title">Upcoming Bills & Income (14 days)</h2></div>
                {upcomingRecurring.length === 0 ? (
                  <p className="muted-tiny">Nothing due in the next 14 days.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {upcomingRecurring.slice(0, 5).map((r) => {
                      const days = daysBetweenIso(today, r.nextDueDate);
                      return (
                        <div key={r.id} className="banner" style={{ margin: 0, padding: '8px 12px' }}>
                          <div>
                            <strong>{r.name}</strong>
                            <div className="muted-tiny tnum">{r.nextDueDate} ({days < 0 ? `${Math.abs(days)}d overdue` : days === 0 ? 'today' : `in ${days}d`})</div>
                          </div>
                          <div className="row-gap">
                            <strong className={`tnum ${r.kind === 'income' ? 'pos' : 'neg'}`}>{formatCurrency(r.amount)}</strong>
                            <button type="button" className="btn btn-sm" onClick={() => postRecurring(r)}>Post</button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="grid-2">
            <div className="card">
              <div className="card-header">
                <div><h2 className="card-title">Spending by Folder</h2><p className="card-sub">Click a slice to inspect that folder</p></div>
              </div>
              <div className="donut-layout">
                <DonutChart
                  data={expenseSlices.filter((s) => s.total > 0).map((s) => ({ id: s.folder.id, label: s.folder.name, value: s.total, color: s.folder.color }))}
                  centerLabel={formatCurrency(totals.expense)}
                  centerSub="Expenses"
                  onSelect={(id) => { setSelectedFolderId(id); setTxKindFilter('expense'); setTab('transactions'); }}
                />
                <div className="legend-list">
                  {expenseSlices.filter((s) => s.total > 0).slice(0, 7).map((s) => (
                    <button key={s.folder.id} type="button" className="legend-row" onClick={() => { setSelectedFolderId(s.folder.id); setTxKindFilter('expense'); setTab('transactions'); }}>
                      <span className="legend-name"><span className="dot" style={{ background: s.folder.color }} />{s.folder.name}</span>
                      <span className="tnum"><strong>{formatCurrency(s.total)}</strong> <span className="muted-tiny">{s.sharePct.toFixed(0)}%</span></span>
                    </button>
                  ))}
                  {expenseSlices.every((s) => s.total === 0) && <p className="muted-tiny">No expenses in this period.</p>}
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <div><h2 className="card-title">6-Month Income vs. Expenses</h2><p className="card-sub">USD totals across all folders</p></div>
                <div className="row-gap"><span className="chip chip-pos">Income</span><span className="chip chip-neg">Expense</span></div>
              </div>
              <MonthlyBarChart data={monthlySeries} />
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h2 className="card-title">Recent Entries</h2>
              <div className="row-gap">
                <button type="button" className="btn btn-sm" onClick={() => setQuickPasteModal(true)}>Quick-paste</button>
                <button type="button" className="btn btn-sm" onClick={() => setTab('transactions')}>View all</button>
              </div>
            </div>
            <TransactionTable
              rows={monthTransactions.slice(0, 8)}
              folderMap={folderMap}
              selectedIds={selectedTxIds}
              onToggleSelect={() => {}}
              hideCheckboxes
              onEdit={(tx) => setTxModal({ open: true, editing: tx })}
              onDuplicate={duplicateTx}
              onDelete={(tx) => removeRecord('transactions', tx.id, tx.merchant || 'entry')}
            />
          </div>
        </>
      )}

      {/* 2. FOLDERS & LOG */}
      {tab === 'transactions' && (
        <>
          <div className="row-between" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
            <div className="row-gap">
              <h2 className="card-title" style={{ margin: 0 }}>Folders ({view.folders.length})</h2>
              {selectedFolderId && <button type="button" className="btn btn-sm" onClick={() => setSelectedFolderId(null)}>Show all folders</button>}
            </div>
            <div className="row-gap">
              <button type="button" className="btn btn-sm" onClick={() => setQuickPasteModal(true)}>Quick-paste</button>
              <button type="button" className="btn btn-sm" onClick={() => setFolderModal({ open: true, editing: null })}><FolderPlus size={14} /> New folder</button>
            </div>
          </div>

          <div className="folder-grid">
            {view.folders.map((folder) => {
              const spent = monthTransactions.filter((t) => t.folderId === folder.id).reduce((s, t) => s + t.amountUsd, 0);
              const count = monthTransactions.filter((t) => t.folderId === folder.id).length;
              const pct = folder.monthlyBudget > 0 ? Math.min(100, (spent / folder.monthlyBudget) * 100) : 0;
              const over = folder.kind === 'expense' && folder.monthlyBudget > 0 && spent > folder.monthlyBudget;
              return (
                <button key={folder.id} type="button" className={`folder-card ${selectedFolderId === folder.id ? 'active' : ''}`} onClick={() => setSelectedFolderId(selectedFolderId === folder.id ? null : folder.id)}>
                  <div className="folder-top">
                    <span className="folder-name"><span className="dot" style={{ background: folder.color }} />{folder.name}</span>
                    <span className="chip" onClick={(e) => { e.stopPropagation(); setFolderModal({ open: true, editing: folder }); }}>Edit</span>
                  </div>
                  <div className="row-between">
                    <strong className={`folder-amt tnum ${folder.kind === 'income' ? 'pos' : over ? 'neg' : ''}`}>{formatCurrency(spent)}</strong>
                    <span className="muted-tiny tnum">{count} txn{count === 1 ? '' : 's'}</span>
                  </div>
                  {folder.monthlyBudget > 0 && (
                    <>
                      <div className="bar-track"><div className="bar-fill" style={{ width: `${pct}%`, background: over ? 'var(--coral)' : folder.color }} /></div>
                      <span className="muted-tiny tnum">{folder.kind === 'income' ? 'Goal' : 'Budget'} {formatCurrency(folder.monthlyBudget)} ({((spent / folder.monthlyBudget) * 100).toFixed(0)}%)</span>
                    </>
                  )}
                </button>
              );
            })}
          </div>

          <div className="card">
            <div className="toolbar">
              <div style={{ position: 'relative', flex: 1, minWidth: 180 }}>
                <Search size={14} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--muted)' }} />
                <input className="input input-search" style={{ paddingLeft: 32, width: '100%' }} placeholder="Search merchant, folder, tag, or note…" value={txSearch} onChange={(e) => setTxSearch(e.target.value)} />
              </div>
              <div className="segmented">
                {(['all', 'expense', 'income'] as const).map((k) => (
                  <button key={k} type="button" className={txKindFilter === k ? 'active' : ''} onClick={() => setTxKindFilter(k)}>{k === 'all' ? 'All' : k === 'expense' ? 'Expenses' : 'Income'}</button>
                ))}
              </div>
              <select className="select" value={txMethodFilter} onChange={(e) => setTxMethodFilter(e.target.value as typeof txMethodFilter)}>
                <option value="all">Any method</option>
                {(['card', 'debit', 'cash', 'zelle', 'venmo', 'ach', 'other'] as PaymentMethod[]).map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
              <select className="select" value={txSort} onChange={(e) => setTxSort(e.target.value as typeof txSort)}>
                <option value="date">Sort: Date</option>
                <option value="amount">Sort: Amount</option>
                <option value="merchant">Sort: Merchant</option>
              </select>
              <button type="button" className="btn btn-sm" onClick={() => setCsvModal(true)}><Upload size={13} /> Import CSV</button>
              <button type="button" className="btn btn-sm" onClick={() => downloadFile(`ledger-transactions-${monthKey}.csv`, exportTransactionsCsv(view.transactions, view.folders), 'text/csv')}><Download size={13} /> CSV</button>
            </div>

            {selectedTxIds.size > 0 && (
              <div className="banner banner-demo">
                <span><strong>{selectedTxIds.size}</strong> selected</span>
                <div className="row-gap">
                  <select className="select" value={bulkMoveFolder} onChange={(e) => setBulkMoveFolder(e.target.value)}>
                    {view.folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                  </select>
                  <button type="button" className="btn btn-sm" onClick={bulkMoveSelected}>Move</button>
                  <button type="button" className="btn btn-sm btn-danger" onClick={bulkDeleteSelected}>Delete</button>
                  <button type="button" className="btn btn-sm" onClick={() => setSelectedTxIds(new Set())}>Clear</button>
                </div>
              </div>
            )}

            <TransactionTable
              rows={filteredTransactions}
              folderMap={folderMap}
              selectedIds={selectedTxIds}
              onToggleSelect={(id) => {
                const next = new Set(selectedTxIds);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                setSelectedTxIds(next);
              }}
              onEdit={(tx) => setTxModal({ open: true, editing: tx })}
              onDuplicate={duplicateTx}
              onDelete={(tx) => removeRecord('transactions', tx.id, tx.merchant || 'entry')}
            />
          </div>
        </>
      )}

      {/* 3. GROCERIES */}
      {tab === 'groceries' && (
        <>
          <div className="card">
            <div className="card-header">
              <div><h2 className="card-title">Shopping Basket</h2><p className="card-sub">Estimated total at the cheapest logged store — post as a Groceries entry in one click</p></div>
              <div className="row-gap">
                <span className="chip chip-pos tnum">Est. {formatCurrency(basket.reduce((s, b) => s + b.estimatedPrice * b.qty, 0))}</span>
                <button type="button" className="btn btn-primary btn-sm" disabled={basket.length === 0} onClick={checkoutBasket}>Log grocery trip</button>
              </div>
            </div>
            {basket.length === 0 ? (
              <p className="muted-tiny">Click "+ Basket" on any item below to build your next run.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {basket.map((b) => (
                  <div key={b.id} className="banner" style={{ margin: 0, padding: '7px 11px' }}>
                    <label className="row-gap" style={{ cursor: 'pointer' }}>
                      <input type="checkbox" checked={b.checked} onChange={(e) => updateMeta({ basket: basket.map((x) => (x.id === b.id ? { ...x, checked: e.target.checked } : x)) })} />
                      <strong style={{ textDecoration: b.checked ? 'line-through' : 'none' }}>{b.name}</strong>
                      <span className="chip">{b.store}</span>
                    </label>
                    <div className="row-gap">
                      <input className="input tnum" type="number" min={1} style={{ width: 58, padding: '4px 6px' }} value={b.qty} onChange={(e) => updateMeta({ basket: basket.map((x) => (x.id === b.id ? { ...x, qty: Math.max(1, Number(e.target.value) || 1) } : x)) })} />
                      <span className="tnum muted">{formatCurrency(b.estimatedPrice * b.qty)}</span>
                      <button type="button" className="icon-btn" style={{ width: 26, height: 26 }} onClick={() => updateMeta({ basket: basket.filter((x) => x.id !== b.id) })}><X size={12} /></button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-header">
              <div><h2 className="card-title">Grocery Price Book ({filteredPriceBook.length})</h2><p className="card-sub">Normalized unit prices across stores + Open Food Facts barcode lookup</p></div>
              <div className="row-gap">
                <button type="button" className="btn btn-sm" onClick={() => downloadFile(`ledger-pricebook-${todayIsoDate()}.csv`, exportPriceBookCsv(view.priceBook), 'text/csv')}><Download size={13} /> Export CSV</button>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setPriceModal({ open: true, editing: null })}><Plus size={14} /> Add item</button>
              </div>
            </div>
            <div className="toolbar">
              <input className="input input-search" placeholder="Search item or brand…" value={grocSearch} onChange={(e) => setGrocSearch(e.target.value)} />
              <select className="select" value={grocCatFilter} onChange={(e) => setGrocCatFilter(e.target.value)}>
                <option value="all">All categories</option>
                {groceryCategories.map((c) => <option key={c}>{c}</option>)}
              </select>
              <select className="select" value={grocStoreFilter} onChange={(e) => setGrocStoreFilter(e.target.value)}>
                <option value="all">All stores</option>
                {groceryStores.map((s) => <option key={s}>{s}</option>)}
              </select>
            </div>
            {filteredPriceBook.length === 0 ? (
              <p className="muted-tiny">No items match. Add staples you buy regularly to compare store unit prices.</p>
            ) : (
              <div className="grid-3">
                {filteredPriceBook.map((item) => {
                  const best = findCheapestObservation(item);
                  const worst = item.observations.length > 1 ? Math.max(...item.observations.map((o) => o.unitPrice)) : null;
                  const spreadPct = best && worst && worst > best.unitPrice ? ((worst - best.unitPrice) / worst) * 100 : null;
                  const bench = item.benchmarkKey ? benchmarkByKey.get(item.benchmarkKey) : undefined;
                  const diffPct = best && bench && bench.latestValue > 0 ? ((best.unitPrice - bench.latestValue) / bench.latestValue) * 100 : null;
                  return (
                    <div key={item.id} className="price-card">
                      <div className="row-between">
                        <div><strong>{item.name}</strong><div className="muted-tiny">{item.category}{item.brand ? ` · ${item.brand}` : ''}</div></div>
                        <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => removeRecord('priceBook', item.id, item.name)}><Trash2 size={13} /></button>
                      </div>
                      {best ? (
                        <div className="row-between">
                          <div>
                            <div className="tnum" style={{ fontSize: '1.18rem', fontWeight: 700 }}>{formatUnitPrice(best.unitPrice, item.compareUnit)}</div>
                            <span className="chip chip-pos">Best: {best.store}</span>
                            {spreadPct !== null && <span className="chip" style={{ marginLeft: 4 }}>Save {spreadPct.toFixed(0)}%</span>}
                          </div>
                          <Sparkline values={[...item.observations].sort((a, b) => a.date.localeCompare(b.date)).map((o) => o.unitPrice)} width={84} height={34} />
                        </div>
                      ) : <div className="muted-tiny">No store prices logged yet.</div>}
                      {bench && (
                        <div className="row-between" style={{ fontSize: '0.76rem' }}>
                          <span className="muted">BLS avg: ${bench.latestValue.toFixed(2)} {bench.unitLabel}</span>
                          {diffPct !== null && <span className={`chip ${diffPct <= 0 ? 'chip-pos' : 'chip-warn'}`}>{diffPct <= 0 ? `${diffPct.toFixed(0)}% cheaper` : `+${diffPct.toFixed(0)}%`}</span>}
                        </div>
                      )}
                      <div className="row-gap">
                        <button type="button" className="btn btn-sm" onClick={() => setObsModal({ open: true, item })}><Plus size={12} /> Price</button>
                        <button type="button" className="btn btn-sm" onClick={() => addToBasket(item)}>+ Basket</button>
                        <button type="button" className="btn btn-sm" onClick={() => setPriceModal({ open: true, editing: item })}>History ({item.observations.length})</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-header">
              <div><h2 className="card-title">Official BLS Grocery & CPI Benchmarks</h2><p className="card-sub">{benchmarks ? `${benchmarks.provider} · Refreshed ${benchmarks.generatedAt.slice(0, 10)}` : 'Loading…'}</p></div>
            </div>
            <div className="grid-3">
              {(benchmarks?.series ?? []).filter((s) => s.group !== 'gas').map((s) => (
                <div key={s.id} className="price-card">
                  <div className="row-between"><strong style={{ fontSize: '0.86rem' }}>{s.label}</strong><span className="chip">{s.source.split(' ')[0]}</span></div>
                  <div className="row-between">
                    <div>
                      <strong className="tnum" style={{ fontSize: '1.1rem' }}>{s.group === 'index' ? s.latestValue.toFixed(1) : `$${s.latestValue.toFixed(s.unit === 'kwh' ? 3 : 2)}`}</strong>
                      <span className="muted-tiny"> {s.unitLabel}</span>
                      <div className="muted-tiny">{s.latestDate}{s.yoyPct !== null && <span className={s.yoyPct > 0 ? ' warn' : ' pos'}> · {s.yoyPct > 0 ? '+' : ''}{s.yoyPct}% YoY</span>}</div>
                    </div>
                    <Sparkline values={s.history.map((h) => h.value)} width={88} height={34} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {/* 4. GAS & FUEL */}
      {tab === 'gas' && (
        <>
          <div className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-label"><span>Your Avg $/gal</span></div>
              <div className="kpi-value tnum">{gasStats.length > 0 ? `$${(gasStats.reduce((s, g) => s + g.pricePerGal, 0) / gasStats.length).toFixed(3)}` : '—'}</div>
              <div className="kpi-foot">{gasStats.length} fill-up{gasStats.length === 1 ? '' : 's'} logged</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label"><span>Avg MPG</span></div>
              <div className="kpi-value tnum pos">{gasStats.some((g) => g.mpg) ? (gasStats.filter((g) => g.mpg).reduce((s, g) => s + (g.mpg ?? 0), 0) / gasStats.filter((g) => g.mpg).length).toFixed(1) : '—'}</div>
              <div className="kpi-foot">From sequential odometers</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label"><span>{gasBenchmark?.label ?? 'EIA Benchmark'}</span></div>
              <div className="kpi-value tnum warn">{gasBenchmark ? `$${gasBenchmark.latestValue.toFixed(3)}` : '—'}</div>
              <div className="kpi-foot">{gasBenchmark?.latestDate ?? 'Offline'}</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label"><span>Total Fuel Spend</span></div>
              <div className="kpi-value tnum">{formatCurrency(gasStats.reduce((s, g) => s + g.totalUsd, 0))}</div>
              <div className="kpi-foot tnum">{gasStats.reduce((s, g) => s + g.gallons, 0).toFixed(1)} gal total</div>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-header">
                <div><h2 className="card-title">Your Pump Price vs. {gasBenchmark?.label ?? 'EIA Avg'}</h2><p className="card-sub">Green solid = your fill-ups · Amber dashed = official EIA weekly</p></div>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setTxModal({ open: true, editing: null, presetKind: 'expense', presetFolderId: 'f_gas' })}><Plus size={13} /> Log fill-up</button>
              </div>
              <DualPriceChart
                actual={gasStats.map((g) => ({ label: g.date, value: g.pricePerGal }))}
                benchmark={gasBenchmark?.history.slice(-Math.max(2, gasStats.length)).map((p) => p.value)}
                benchmarkLabel={gasBenchmark?.label}
              />
            </div>

            <div className="card">
              <div className="card-header"><h2 className="card-title">Cheapest Station Leaderboard</h2></div>
              {stationBoard.length === 0 ? <p className="muted-tiny">Log fill-ups with gallons to rank your stations.</p> : (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Station</th><th className="right">Avg $/gal</th><th className="right">Visits</th><th className="right">Gallons</th></tr></thead>
                    <tbody>
                      {stationBoard.map((s) => (
                        <tr key={s.station}>
                          <td><strong>{s.station}</strong></td>
                          <td className="right tnum pos">${s.avgPrice.toFixed(3)}</td>
                          <td className="right tnum">{s.visits}</td>
                          <td className="right tnum">{s.totalGallons.toFixed(1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-header"><h2 className="card-title">Fill-Up History</h2></div>
            {gasStats.length === 0 ? <p className="muted-tiny">No fill-ups logged yet.</p> : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Date</th><th>Station</th><th className="right">Gallons</th><th className="right">$/gal</th><th className="right">Total</th><th className="right">MPG</th><th className="right">$/mi</th></tr></thead>
                  <tbody>
                    {[...gasStats].reverse().map((g) => (
                      <tr key={g.id}>
                        <td className="tnum">{g.date}</td>
                        <td>{g.station}</td>
                        <td className="right tnum">{g.gallons.toFixed(2)}</td>
                        <td className="right tnum">${g.pricePerGal.toFixed(3)}</td>
                        <td className="right tnum">{formatCurrency(g.totalUsd)}</td>
                        <td className="right tnum">{g.mpg ? g.mpg.toFixed(1) : '—'}</td>
                        <td className="right tnum">{g.costPerMile ? `$${g.costPerMile.toFixed(3)}` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* 5. INCOME & SUBS */}
      {tab === 'recurring' && (
        <>
          <div className="kpi-grid">
            <div className="kpi-card"><div className="kpi-label"><span>Recurring Income / mo</span></div><div className="kpi-value tnum pos">{formatCurrency(recurringTotals.incomeMonthly)}</div><div className="kpi-foot tnum">{formatCurrency(recurringTotals.incomeYearly)} / yr</div></div>
            <div className="kpi-card"><div className="kpi-label"><span>Fixed Bills & Subs / mo</span></div><div className="kpi-value tnum neg">{formatCurrency(recurringTotals.expenseMonthly)}</div><div className="kpi-foot tnum">{formatCurrency(recurringTotals.expenseYearly)} / yr burn</div></div>
            <div className="kpi-card"><div className="kpi-label"><span>Committed Surplus / mo</span></div><div className={`kpi-value tnum ${recurringTotals.incomeMonthly - recurringTotals.expenseMonthly >= 0 ? 'pos' : 'neg'}`}>{formatCurrency(recurringTotals.incomeMonthly - recurringTotals.expenseMonthly)}</div><div className="kpi-foot">Before variable spending</div></div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-header"><h2 className="card-title">Income Streams ({formatMonthLabel(monthKey)})</h2></div>
              <div className="donut-layout">
                <DonutChart
                  size={190}
                  data={incomeSlices.filter((s) => s.total > 0).map((s) => ({ id: s.folder.id, label: s.folder.name, value: s.total, color: s.folder.color }))}
                  centerLabel={formatCurrency(totals.income)}
                  centerSub="Income"
                />
                <div className="legend-list">
                  {incomeSlices.filter((s) => s.total > 0).map((s) => (
                    <div key={s.folder.id} className="legend-row">
                      <span className="legend-name"><span className="dot" style={{ background: s.folder.color }} />{s.folder.name}</span>
                      <strong className="tnum">{formatCurrency(s.total)}</strong>
                    </div>
                  ))}
                  {incomeSlices.every((s) => s.total === 0) && <p className="muted-tiny">No income logged in this period.</p>}
                </div>
              </div>
            </div>
            <FxConverterCard fx={fx} onRefresh={() => void refreshFx()} loading={fxLoading} />
          </div>

          <div className="card">
            <div className="card-header">
              <div><h2 className="card-title">All Recurring Streams & Subscriptions</h2><p className="card-sub">Click Post to log this cycle and auto-advance the due date</p></div>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setRecModal({ open: true, editing: null })}><Plus size={14} /> Add recurring</button>
            </div>
            {view.recurring.length === 0 ? <p className="muted-tiny">No recurring streams yet.</p> : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Name</th><th>Folder</th><th>Cadence</th><th>Next Due</th><th className="right">Amount</th><th className="right">Monthly Eq.</th><th className="right">Actions</th></tr></thead>
                  <tbody>
                    {view.recurring.map((r) => {
                      const folder = folderMap.get(r.folderId);
                      const days = daysBetweenIso(today, r.nextDueDate);
                      return (
                        <tr key={r.id} style={{ opacity: r.active ? 1 : 0.55 }}>
                          <td><strong>{r.name}</strong>{!r.active && <span className="chip" style={{ marginLeft: 6 }}>Paused</span>}{r.active && days < 0 && <span className="chip chip-neg" style={{ marginLeft: 6 }}>Overdue</span>}{r.active && days >= 0 && days <= 7 && <span className="chip chip-warn" style={{ marginLeft: 6 }}>Due in {days}d</span>}</td>
                          <td><span className="legend-name"><span className="dot" style={{ background: folder?.color ?? 'var(--muted)' }} />{folder?.name ?? r.folderId}</span></td>
                          <td>{r.cadence}</td>
                          <td className="tnum">{r.nextDueDate}</td>
                          <td className={`right tnum ${r.kind === 'income' ? 'pos' : 'neg'}`}>{r.kind === 'income' ? '+' : '-'}{formatCurrency(r.amount)}</td>
                          <td className="right tnum muted">{formatCurrency(normalizeToMonthly(r.amount, r.cadence))}/mo</td>
                          <td className="right">
                            <div className="row-gap" style={{ justifyContent: 'flex-end' }}>
                              <button type="button" className="btn btn-sm" onClick={() => postRecurring(r)}>Post</button>
                              <button type="button" className="btn btn-sm" onClick={() => setRecModal({ open: true, editing: r })}>Edit</button>
                              <button type="button" className="btn btn-sm" onClick={() => upsertRecord('recurring', { ...r, active: !r.active })}>{r.active ? 'Pause' : 'Resume'}</button>
                              <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => removeRecord('recurring', r.id, r.name)}><Trash2 size={13} /></button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* 6. ANALYTICS & SPLITS */}
      {tab === 'analytics' && (
        <>
          <div className="grid-2">
            <div className="card">
              <div className="card-header"><div><h2 className="card-title">Spending Velocity</h2><p className="card-sub">Cumulative vs. linear pace toward {formatCurrency(view.meta.monthlyExpenseCap)}</p></div></div>
              <SpendingVelocityChart transactions={view.transactions} monthKey={activeMonthForMetrics} budgetCap={view.meta.monthlyExpenseCap} />
            </div>
            <div className="card">
              <div className="card-header"><div><h2 className="card-title">6-Month Net Surplus / Deficit</h2><p className="card-sub">Green surplus · Coral deficit</p></div></div>
              <NetTrendChart data={monthlySeries} />
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-header"><h2 className="card-title">Spending by Day of Week</h2></div>
              <WeekdayBarChart data={weekdayTotals} />
            </div>
            <div className="card">
              <div className="card-header"><h2 className="card-title">Top Merchants ({formatMonthLabel(monthKey)})</h2></div>
              {topMerchants.length === 0 ? <p className="muted-tiny">No expenses in this period.</p> : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                  {topMerchants.map((m) => (
                    <div key={m.merchant}>
                      <div className="row-between" style={{ fontSize: '0.84rem', marginBottom: 3 }}>
                        <strong>{m.merchant}</strong>
                        <span className="tnum">{formatCurrency(m.total)} <span className="muted-tiny">({m.count}× · avg {formatCurrency(m.avg)})</span></span>
                      </div>
                      <div className="bar-track"><div className="bar-fill" style={{ width: `${(m.total / topMerchants[0].total) * 100}%`, background: 'var(--emerald)' }} /></div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-header"><h2 className="card-title">Budget vs. Actual by Folder</h2></div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {expenseSlices.filter((s) => s.folder.monthlyBudget > 0 || s.total > 0).map((s) => {
                const pct = s.folder.monthlyBudget > 0 ? Math.min(100, (s.total / s.folder.monthlyBudget) * 100) : 100;
                const over = s.folder.monthlyBudget > 0 && s.total > s.folder.monthlyBudget;
                return (
                  <div key={s.folder.id}>
                    <div className="row-between" style={{ fontSize: '0.84rem', marginBottom: 4 }}>
                      <span className="legend-name"><span className="dot" style={{ background: s.folder.color }} />{s.folder.name}</span>
                      <span className={`tnum ${over ? 'neg' : ''}`}>{formatCurrency(s.total)} / {s.folder.monthlyBudget > 0 ? formatCurrency(s.folder.monthlyBudget) : '—'}</span>
                    </div>
                    <div className="bar-track" style={{ height: 7 }}><div className="bar-fill" style={{ width: `${pct}%`, background: over ? 'var(--coral)' : s.folder.color }} /></div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div><h2 className="card-title"><Users size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />Trip & Group Split Calculator</h2><p className="card-sub">Minimal-transfer settlements — copy summary to send</p></div>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setSplitModal(true)}><Plus size={14} /> New group</button>
            </div>
            {view.splits.length === 0 ? <p className="muted-tiny">No split groups yet.</p> : (
              <div className="grid-2">
                {view.splits.map((g) => (
                  <SplitGroupCard key={g.id} group={g} onUpdate={(u) => upsertRecord('splits', u)} onDelete={() => removeRecord('splits', g.id, g.name)} onCopied={() => showToast('Copied settlement summary.')} />
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* 7. SETTINGS & DATA */}
      {tab === 'settings' && (
        <div className="grid-2">
          <div className="card">
            <h2 className="card-title">Preferences & Targets</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12 }}>
              <div className="field">
                <label>Monthly income goal ($)</label>
                <input className="input tnum" type="number" min={0} step={50} value={view.meta.monthlyIncomeGoal} onChange={(e) => updateMeta({ monthlyIncomeGoal: Math.max(0, Number(e.target.value) || 0) })} />
              </div>
              <div className="field">
                <label>Monthly expense cap ($)</label>
                <input className="input tnum" type="number" min={0} step={50} value={view.meta.monthlyExpenseCap} onChange={(e) => updateMeta({ monthlyExpenseCap: Math.max(0, Number(e.target.value) || 0) })} />
              </div>
              <div className="field">
                <label>Gas benchmark region</label>
                <select className="select" value={view.meta.gasBenchmarkKey} onChange={(e) => updateMeta({ gasBenchmarkKey: e.target.value as 'gas_us' | 'gas_gulf' })}>
                  <option value="gas_gulf">Gulf Coast (EIA PADD 3)</option>
                  <option value="gas_us">U.S. City Average (EIA)</option>
                </select>
              </div>
              <div className="field">
                <label>Default currency</label>
                <select className="select" value={view.meta.defaultCurrency} onChange={(e) => updateMeta({ defaultCurrency: e.target.value })}>
                  {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </div>
            </div>
          </div>

          <div className="card">
            <h2 className="card-title">Storage, Sync & Data Portability</h2>
            <div className="price-card" style={{ marginTop: 12, marginBottom: 12 }}>
              <div className="row-between"><span>Transactions</span><strong className="tnum">{view.transactions.length}</strong></div>
              <div className="row-between"><span>Folders</span><strong className="tnum">{view.folders.length}</strong></div>
              <div className="row-between"><span>Price book items</span><strong className="tnum">{view.priceBook.length}</strong></div>
              <div className="row-between"><span>Recurring items</span><strong className="tnum">{view.recurring.length}</strong></div>
              <div className="row-between"><span>Split groups</span><strong className="tnum">{view.splits.length}</strong></div>
              <div className="row-between"><span>Local footprint</span><strong className="tnum">{(storageBytes / 1024).toFixed(1)} KB</strong></div>
              <div className="row-between"><span>Cloud status</span><span className="chip">{sync.status}{sync.lastSyncedAt ? ` · ${sync.lastSyncedAt.slice(11, 19)}` : ''}</span></div>
            </div>
            <div className="row-gap">
              <button type="button" className="btn btn-sm" onClick={() => downloadFile(`ledger-backup-${todayIsoDate()}.json`, JSON.stringify(vault, null, 2), 'application/json')}><Download size={13} /> JSON backup</button>
              <button type="button" className="btn btn-sm" onClick={() => downloadFile(`ledger-transactions-${todayIsoDate()}.csv`, exportTransactionsCsv(view.transactions, view.folders), 'text/csv')}><Download size={13} /> Txns CSV</button>
              <button type="button" className="btn btn-sm" onClick={() => downloadFile(`ledger-pricebook-${todayIsoDate()}.csv`, exportPriceBookCsv(view.priceBook), 'text/csv')}><Download size={13} /> Price Book CSV</button>
              <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                <Upload size={13} /> Restore JSON
                <input type="file" accept=".json" hidden onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const r = new FileReader();
                  r.onload = () => {
                    try {
                      const parsed = JSON.parse(String(r.result)) as PersistedLedgerVault;
                      if (!parsed || parsed.schemaVersion !== 1 || !parsed.stores) throw new Error('Invalid backup format.');
                      persistVault(parsed);
                      showToast('Restored JSON backup.');
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : 'Restore failed.');
                    }
                  };
                  r.readAsText(f);
                  e.target.value = '';
                }} />
              </label>
              <button type="button" className="btn btn-sm" onClick={loadDemo}>Load DEMO</button>
              <button type="button" className="btn btn-sm btn-danger" onClick={() => {
                if (!window.confirm('Reset local Ledger data to a fresh empty state? Export a backup first if needed.')) return;
                persistVault(createEmptyVault(clientIdRef.current));
                showToast('Reset to empty state.');
              }}>Reset local</button>
            </div>
            <p className="muted-tiny" style={{ marginTop: 12 }}>
              Need details on formulas, APIs, or iPhone Home Screen behavior? Read <a href="/ledger/documentation/">Ledger documentation</a>.
            </p>
          </div>
        </div>
      )}

      {/* MODALS */}
      {txModal.open && (
        <TransactionModal editing={txModal.editing} folders={view.folders} fx={fx} presetKind={txModal.presetKind} presetFolderId={txModal.presetFolderId} onClose={() => setTxModal({ open: false, editing: null })} onSave={(tx) => { upsertRecord('transactions', tx); setTxModal({ open: false, editing: null }); showToast(txModal.editing ? 'Updated entry.' : 'Added entry.'); }} />
      )}
      {folderModal.open && (
        <FolderModal editing={folderModal.editing} nextOrder={view.folders.length} onClose={() => setFolderModal({ open: false, editing: null })} onSave={(f) => { upsertRecord('folders', f); setFolderModal({ open: false, editing: null }); showToast(`Saved "${f.name}".`); }} onDelete={(f) => { removeRecord('folders', f.id, f.name); setFolderModal({ open: false, editing: null }); }} />
      )}
      {csvModal && (
        <CsvImportModal existing={view.transactions} folders={view.folders} onClose={() => setCsvModal(false)} onImport={(txs) => {
          const cur = vaultRef.current;
          const nextTx = { ...cur.stores.transactions };
          for (const t of txs) { const env = makeEnvelope(t.id, clientIdRef.current, t); nextTx[t.id] = env; void sync.pushRecord('transactions', env); }
          persistVault({ ...cur, stores: { ...cur.stores, transactions: nextTx } });
          setCsvModal(false);
          showToast(`Imported ${txs.length} transactions.`);
        }} />
      )}
      {quickPasteModal && (
        <QuickPasteModal folders={view.folders} onClose={() => setQuickPasteModal(false)} onAdd={(items) => {
          const cur = vaultRef.current;
          const nextTx = { ...cur.stores.transactions };
          const now = Date.now();
          items.forEach((raw, i) => {
            const tx: Transaction = { ...raw, id: uid('tx'), createdAtMs: now + i };
            const env = makeEnvelope(tx.id, clientIdRef.current, tx);
            nextTx[tx.id] = env;
            void sync.pushRecord('transactions', env);
          });
          persistVault({ ...cur, stores: { ...cur.stores, transactions: nextTx } });
          setQuickPasteModal(false);
          showToast(`Added ${items.length} receipt line${items.length === 1 ? '' : 's'}.`);
        }} />
      )}
      {priceModal.open && (
        <PriceItemModal editing={priceModal.editing} benchmarks={benchmarks} onClose={() => setPriceModal({ open: false, editing: null })} onSave={(item) => { upsertRecord('priceBook', item); setPriceModal({ open: false, editing: null }); showToast(`Saved "${item.name}".`); }} />
      )}
      {obsModal.open && obsModal.item && (
        <AddObservationModal item={obsModal.item} onClose={() => setObsModal({ open: false, item: null })} onSave={(u) => { upsertRecord('priceBook', u); setObsModal({ open: false, item: null }); showToast(`Logged price for "${u.name}".`); }} />
      )}
      {recModal.open && (
        <RecurringModal folders={view.folders} editing={recModal.editing} onClose={() => setRecModal({ open: false, editing: null })} onSave={(item) => { upsertRecord('recurring', item); setRecModal({ open: false, editing: null }); showToast(`Saved "${item.name}".`); }} />
      )}
      {splitModal && (
        <NewSplitModal onClose={() => setSplitModal(false)} onSave={(g) => { upsertRecord('splits', g); setSplitModal(false); showToast(`Created "${g.name}".`); }} />
      )}

      {toast && (
        <div className="toast" role="status">
          <span>{toast.message}</span>
          {toast.undo && <button type="button" className="btn btn-sm" onClick={() => { toast.undo?.(); setToast(null); }}><Undo2 size={13} /> Undo</button>}
        </div>
      )}
    </div>
  );
}

function TransactionTable({
  rows, folderMap, selectedIds, onToggleSelect, hideCheckboxes, onEdit, onDuplicate, onDelete,
}: {
  rows: Transaction[];
  folderMap: Map<string, Folder>;
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  hideCheckboxes?: boolean;
  onEdit: (tx: Transaction) => void;
  onDuplicate: (tx: Transaction) => void;
  onDelete: (tx: Transaction) => void;
}) {
  if (rows.length === 0) return <p className="muted-tiny">No matching transactions.</p>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {!hideCheckboxes && <th style={{ width: 28 }} />}
            <th>Date</th><th>Merchant</th><th>Folder</th><th>Method</th><th className="right">Amount</th><th className="right">Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((tx) => {
            const folder = folderMap.get(tx.folderId);
            return (
              <tr key={tx.id}>
                {!hideCheckboxes && (
                  <td><input type="checkbox" checked={selectedIds.has(tx.id)} onChange={() => onToggleSelect(tx.id)} aria-label={`Select ${tx.merchant}`} /></td>
                )}
                <td className="tnum muted">{tx.date}</td>
                <td><strong>{tx.merchant}</strong>{tx.note && <div className="muted-tiny">{tx.note}</div>}</td>
                <td><span className="legend-name"><span className="dot" style={{ background: folder?.color ?? 'var(--muted)' }} />{folder?.name ?? tx.folderId}</span></td>
                <td><span className="chip">{tx.paymentMethod}</span></td>
                <td className={`right tnum ${tx.kind === 'income' ? 'pos' : ''}`}><strong>{tx.kind === 'income' ? '+' : '-'}{formatCurrency(tx.amountUsd)}</strong>{tx.currency !== 'USD' && <div className="muted-tiny">{tx.amount.toFixed(2)} {tx.currency}</div>}</td>
                <td className="right">
                  <div className="row-gap" style={{ justifyContent: 'flex-end' }}>
                    <button type="button" className="btn btn-sm" onClick={() => onEdit(tx)}>Edit</button>
                    <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => onDuplicate(tx)} title="Duplicate for today"><Copy size={12} /></button>
                    <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => onDelete(tx)} title="Delete"><Trash2 size={13} /></button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function QuickPasteModal({ folders, onClose, onAdd }: { folders: Folder[]; onClose: () => void; onAdd: (items: Array<Omit<Transaction, 'id' | 'createdAtMs'>>) => void }) {
  const [text, setText] = useState('');
  const parsed = useMemo(() => (text.trim() ? parseQuickReceiptText(text, folders) : []), [text, folders]);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="card-header"><h2 className="card-title">Quick-paste receipts</h2><button type="button" className="icon-btn" onClick={onClose}><X size={15} /></button></div>
        <p className="muted-tiny" style={{ marginTop: 0 }}>One item per line. Prefix income with <code>+</code>. Optional <code>YYYY-MM-DD</code> date.</p>
        <textarea className="textarea" rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={'H-E-B $64.25\nShell 38.40 2026-12-20\n+1850 Assistantship Stipend'} />
        <div className="row-between" style={{ marginTop: 12 }}>
          <span className="muted-tiny">Detected: <strong>{parsed.length}</strong> entries</span>
          <div className="row-gap">
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button type="button" className="btn btn-primary" disabled={parsed.length === 0} onClick={() => onAdd(parsed)}>Add {parsed.length} entries</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function TransactionModal({ editing, folders, fx, presetKind, presetFolderId, onClose, onSave }: { editing: Transaction | null; folders: Folder[]; fx: FxRatesPayload | null; presetKind?: FolderKind; presetFolderId?: string; onClose: () => void; onSave: (tx: Transaction) => void }) {
  const initialKind = editing?.kind ?? presetKind ?? 'expense';
  const [kind, setKind] = useState<FolderKind>(initialKind);
  const [date, setDate] = useState(editing?.date ?? todayIsoDate());
  const [amount, setAmount] = useState(editing ? String(editing.amount) : '');
  const [currency, setCurrency] = useState(editing?.currency ?? DEFAULT_META.defaultCurrency);
  const [folderId, setFolderId] = useState(editing?.folderId ?? presetFolderId ?? folders.find((f) => f.kind === initialKind)?.id ?? 'f_groceries');
  const [merchant, setMerchant] = useState(editing?.merchant ?? '');
  const [note, setNote] = useState(editing?.note ?? '');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(editing?.paymentMethod ?? 'card');
  const [tagsText, setTagsText] = useState(editing?.tags.join(', ') ?? '');
  const [gallons, setGallons] = useState(editing?.gallons ? String(editing.gallons) : '');
  const [odometer, setOdometer] = useState(editing?.odometer ? String(editing.odometer) : '');
  const [fuelGrade, setFuelGrade] = useState<'87' | '89' | '93' | 'ev'>(editing?.fuelGrade ?? '87');
  const visibleFolders = folders.filter((f) => f.kind === kind);
  const numAmt = Number(amount);
  const converted = Number.isFinite(numAmt) && numAmt > 0 ? convertToUsd(numAmt, currency, fx) : null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number.isFinite(numAmt) || numAmt <= 0 || !merchant.trim()) return;
    const conv = convertToUsd(numAmt, currency, fx);
    onSave({
      id: editing?.id ?? uid('tx'),
      date, kind, amount: round2(numAmt), currency, amountUsd: conv.usd, fxRateSnapshot: conv.rate,
      folderId: visibleFolders.some((f) => f.id === folderId) ? folderId : visibleFolders[0]?.id ?? folderId,
      merchant: merchant.trim(), note: note.trim(), paymentMethod,
      tags: tagsText.split(',').map((s) => s.trim()).filter(Boolean),
      gallons: folderId === 'f_gas' && Number(gallons) > 0 ? Number(gallons) : undefined,
      odometer: folderId === 'f_gas' && Number(odometer) > 0 ? Number(odometer) : undefined,
      fuelGrade: folderId === 'f_gas' ? fuelGrade : undefined,
      createdAtMs: editing?.createdAtMs ?? Date.now(),
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="card-header"><h2 className="card-title">{editing ? 'Edit entry' : 'Add entry'}</h2><button type="button" className="icon-btn" onClick={onClose}><X size={15} /></button></div>
        <form onSubmit={submit} className="form-grid">
          <div className="field full"><div className="segmented">
            <button type="button" className={kind === 'expense' ? 'active' : ''} onClick={() => { setKind('expense'); setFolderId(folders.find((f) => f.kind === 'expense')?.id ?? 'f_groceries'); }}>Expense</button>
            <button type="button" className={kind === 'income' ? 'active' : ''} onClick={() => { setKind('income'); setFolderId(folders.find((f) => f.kind === 'income')?.id ?? 'i_assistantship'); }}>Income</button>
          </div></div>
          <div className="field"><label>Amount</label><input className="input tnum" type="number" step="0.01" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />{currency !== 'USD' && converted && <span className="muted-tiny tnum">≈ {formatCurrency(converted.usd)} USD</span>}</div>
          <div className="field"><label>Currency</label><select className="select" value={currency} onChange={(e) => setCurrency(e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></div>
          <div className="field"><label>Date</label><input className="input" type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div className="field"><label>Folder</label><select className="select" value={folderId} onChange={(e) => setFolderId(e.target.value)}>{visibleFolders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></div>
          <div className="field full"><label>Merchant / Source</label><input className="input" required value={merchant} onChange={(e) => setMerchant(e.target.value)} placeholder="H-E-B, Costco Gas, Stipend…" /></div>
          {folderId === 'f_gas' && kind === 'expense' && (
            <>
              <div className="field"><label>Gallons</label><input className="input tnum" type="number" step="0.01" value={gallons} onChange={(e) => setGallons(e.target.value)} placeholder="12.5" /></div>
              <div className="field"><label>Odometer (MPG)</label><input className="input tnum" type="number" step="1" value={odometer} onChange={(e) => setOdometer(e.target.value)} placeholder="42100" /></div>
              <div className="field"><label>Grade</label><select className="select" value={fuelGrade} onChange={(e) => setFuelGrade(e.target.value as typeof fuelGrade)}><option value="87">87 Regular</option><option value="89">89 Midgrade</option><option value="93">93 Premium</option><option value="ev">EV Charge</option></select></div>
            </>
          )}
          <div className="field"><label>Payment method</label><select className="select" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>{(['card', 'debit', 'cash', 'zelle', 'venmo', 'ach', 'other'] as PaymentMethod[]).map((p) => <option key={p}>{p}</option>)}</select></div>
          <div className="field"><label>Tags</label><input className="input" value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="weekly, pantry" /></div>
          <div className="field full"><label>Note</label><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
          <div className="field full row-gap" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary">{editing ? 'Save changes' : 'Add entry'}</button></div>
        </form>
      </div>
    </div>
  );
}

function FolderModal({ editing, nextOrder, onClose, onSave, onDelete }: { editing: Folder | null; nextOrder: number; onClose: () => void; onSave: (f: Folder) => void; onDelete: (f: Folder) => void }) {
  const [name, setName] = useState(editing?.name ?? '');
  const [kind, setKind] = useState<FolderKind>(editing?.kind ?? 'expense');
  const [color, setColor] = useState(editing?.color ?? FOLDER_COLORS[0]);
  const [budget, setBudget] = useState(String(editing?.monthlyBudget ?? 0));
  const isDefault = editing ? DEFAULT_FOLDERS.some((d) => d.id === editing.id) : false;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="card-header"><h2 className="card-title">{editing ? 'Edit folder' : 'New folder'}</h2><button type="button" className="icon-btn" onClick={onClose}><X size={15} /></button></div>
        <form onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; onSave({ id: editing?.id ?? uid(kind === 'income' ? 'i' : 'f'), name: name.trim(), kind, color, icon: editing?.icon ?? 'folder', monthlyBudget: Math.max(0, Number(budget) || 0), order: editing?.order ?? nextOrder }); }} className="form-grid">
          <div className="field full"><label>Name</label><input className="input" required value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="field"><label>Type</label><select className="select" value={kind} onChange={(e) => setKind(e.target.value as FolderKind)}><option value="expense">Expense</option><option value="income">Income stream</option></select></div>
          <div className="field"><label>{kind === 'income' ? 'Monthly goal ($)' : 'Monthly budget ($)'}</label><input className="input tnum" type="number" min="0" step="10" value={budget} onChange={(e) => setBudget(e.target.value)} /></div>
          <div className="field full"><label>Color</label><div className="row-gap">{FOLDER_COLORS.map((c) => <button key={c} type="button" onClick={() => setColor(c)} style={{ width: 26, height: 26, borderRadius: '50%', background: c, border: color === c ? '3px solid var(--text)' : '2px solid transparent' }} />)}</div></div>
          <div className="field full row-between">{editing && !isDefault ? <button type="button" className="btn btn-sm btn-danger" onClick={() => onDelete(editing)}>Delete</button> : <span />}<div className="row-gap"><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary">Save</button></div></div>
        </form>
      </div>
    </div>
  );
}

function CsvImportModal({ existing, folders, onClose, onImport }: { existing: Transaction[]; folders: Folder[]; onClose: () => void; onImport: (txs: Transaction[]) => void }) {
  const [text, setText] = useState('');
  const preview = useMemo(() => (text.trim() ? importBankCsv(text, existing, folders) : null), [text, existing, folders]);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="card-header"><h2 className="card-title">Import Bank / Card CSV</h2><button type="button" className="icon-btn" onClick={onClose}><X size={15} /></button></div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <input type="file" accept=".csv,.txt" onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; const r = new FileReader(); r.onload = () => setText(String(r.result ?? '')); r.readAsText(f); }} />
          <textarea className="textarea" rows={6} placeholder={'Date,Description,Amount\n2026-12-10,H-E-B GROCERY,-68.42'} value={text} onChange={(e) => setText(e.target.value)} />
          {preview && <div className="banner"><span>Ready: <strong>{preview.imported.length}</strong> new · {preview.skippedDuplicates} duplicates · {preview.skippedInvalid} skipped</span></div>}
          <div className="row-gap" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" disabled={!preview || preview.imported.length === 0} onClick={() => preview && onImport(preview.imported)}>Import {preview?.imported.length ?? 0}</button></div>
        </div>
      </div>
    </div>
  );
}

function PriceItemModal({ editing, benchmarks, onClose, onSave }: { editing: PriceBookItem | null; benchmarks: BenchmarksPayload | null; onClose: () => void; onSave: (item: PriceBookItem) => void }) {
  const [name, setName] = useState(editing?.name ?? '');
  const [brand, setBrand] = useState(editing?.brand ?? '');
  const [category, setCategory] = useState(editing?.category ?? 'Dairy & Eggs');
  const [barcode, setBarcode] = useState(editing?.barcode ?? '');
  const [compareUnit, setCompareUnit] = useState<PriceUnit>(editing?.compareUnit ?? 'lb');
  const [benchmarkKey, setBenchmarkKey] = useState(editing?.benchmarkKey ?? '');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ProductLookupResult[]>([]);
  const [searching, setSearching] = useState(false);
  const searchOff = async () => { if (!query.trim()) return; setSearching(true); try { setResults(await lookupOpenFoodFacts(query)); } finally { setSearching(false); } };
  const groceryBenchmarks = (benchmarks?.series ?? []).filter((s) => s.group === 'grocery');
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="card-header"><h2 className="card-title">{editing ? 'Grocery item history' : 'Add grocery item'}</h2><button type="button" className="icon-btn" onClick={onClose}><X size={15} /></button></div>
        <div className="price-card" style={{ marginBottom: 12 }}>
          <span style={{ fontSize: '0.78rem', fontWeight: 600 }}>Look up via Open Food Facts</span>
          <div className="row-gap"><input className="input" style={{ flex: 1 }} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Greek yogurt or barcode…" /><button type="button" className="btn btn-sm" onClick={() => void searchOff()} disabled={searching}>{searching ? 'Searching…' : 'Search'}</button></div>
          {results.map((r, i) => <button key={`${r.barcode}-${i}`} type="button" className="legend-row" style={{ border: '1px solid var(--rule)' }} onClick={() => { setName(r.name); setBrand(r.brand); setBarcode(r.barcode); if (r.parsedUnit) setCompareUnit(r.parsedUnit); setResults([]); }}><span><strong>{r.name}</strong> <span className="muted-tiny">{r.brand}</span></span><span className="muted-tiny">{r.quantityText || r.barcode}</span></button>)}
        </div>
        <form onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; onSave({ id: editing?.id ?? uid('pb'), name: name.trim(), brand: brand.trim(), category: category.trim() || 'Pantry', barcode: barcode.trim() || undefined, compareUnit, benchmarkKey: benchmarkKey || undefined, observations: editing?.observations ?? [] }); }} className="form-grid">
          <div className="field full"><label>Item name</label><input className="input" required value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="field"><label>Brand</label><input className="input" value={brand} onChange={(e) => setBrand(e.target.value)} /></div>
          <div className="field"><label>Category</label><input className="input" value={category} onChange={(e) => setCategory(e.target.value)} /></div>
          <div className="field"><label>Compare unit</label><select className="select" value={compareUnit} onChange={(e) => setCompareUnit(e.target.value as PriceUnit)}>{UNIT_OPTIONS.map((u) => <option key={u} value={u}>{u === 'fl_oz' ? 'fl oz' : u}</option>)}</select></div>
          <div className="field"><label>BLS benchmark</label><select className="select" value={benchmarkKey} onChange={(e) => setBenchmarkKey(e.target.value)}><option value="">None</option>{groceryBenchmarks.map((b) => <option key={b.key} value={b.key}>{b.label} (${b.latestValue.toFixed(2)})</option>)}</select></div>
          <div className="field full row-gap" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary">Save</button></div>
        </form>
        {editing && editing.observations.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 14 }}>
            <table><thead><tr><th>Date</th><th>Store</th><th className="right">Paid</th><th className="right">Unit</th></tr></thead><tbody>
              {[...editing.observations].sort((a, b) => b.date.localeCompare(a.date)).map((o) => <tr key={o.id}><td className="tnum">{o.date}</td><td>{o.store}</td><td className="right tnum">${o.price.toFixed(2)} ({o.quantity} {o.unit})</td><td className="right tnum">{formatUnitPrice(o.unitPrice, editing.compareUnit)}</td></tr>)}
            </tbody></table>
          </div>
        )}
      </div>
    </div>
  );
}

function AddObservationModal({ item, onClose, onSave }: { item: PriceBookItem; onClose: () => void; onSave: (u: PriceBookItem) => void }) {
  const [date, setDate] = useState(todayIsoDate());
  const [store, setStore] = useState(STORE_PRESETS[0]);
  const [price, setPrice] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState<PriceUnit>(item.compareUnit);
  const unitPrice = computeUnitPrice(Number(price), Number(quantity), unit, item.compareUnit);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="card-header"><h2 className="card-title">Log price — {item.name}</h2><button type="button" className="icon-btn" onClick={onClose}><X size={15} /></button></div>
        <form onSubmit={(e) => { e.preventDefault(); if (!(Number(price) > 0) || !(Number(quantity) > 0)) return; onSave({ ...item, observations: [...item.observations, { id: uid('obs'), date, store: store.trim() || 'Store', price: round2(Number(price)), quantity: Number(quantity), unit, unitPrice }] }); }} className="form-grid">
          <div className="field"><label>Store</label><input className="input" list="store-presets" required value={store} onChange={(e) => setStore(e.target.value)} /><datalist id="store-presets">{STORE_PRESETS.map((s) => <option key={s} value={s} />)}</datalist></div>
          <div className="field"><label>Date</label><input className="input" type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div className="field"><label>Price ($)</label><input className="input tnum" type="number" step="0.01" min="0.01" required value={price} onChange={(e) => setPrice(e.target.value)} /></div>
          <div className="field"><label>Size</label><div className="row-gap"><input className="input tnum" style={{ flex: 1 }} type="number" step="0.01" min="0.01" required value={quantity} onChange={(e) => setQuantity(e.target.value)} /><select className="select" value={unit} onChange={(e) => setUnit(e.target.value as PriceUnit)}>{UNIT_OPTIONS.map((u) => <option key={u} value={u}>{u === 'fl_oz' ? 'fl oz' : u}</option>)}</select></div></div>
          <div className="field full"><div className="banner"><span>Normalized: <strong className="tnum pos">{unitPrice > 0 ? formatUnitPrice(unitPrice, item.compareUnit) : '—'}</strong></span></div></div>
          <div className="field full row-gap" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary">Save</button></div>
        </form>
      </div>
    </div>
  );
}

function RecurringModal({ folders, editing, onClose, onSave }: { folders: Folder[]; editing: RecurringItem | null; onClose: () => void; onSave: (i: RecurringItem) => void }) {
  const [name, setName] = useState(editing?.name ?? '');
  const [kind, setKind] = useState<FolderKind>(editing?.kind ?? 'expense');
  const [folderId, setFolderId] = useState(editing?.folderId ?? 'f_services');
  const [amount, setAmount] = useState(editing ? String(editing.amount) : '');
  const [cadence, setCadence] = useState<BillingCadence>(editing?.cadence ?? 'monthly');
  const [nextDueDate, setNextDueDate] = useState(editing?.nextDueDate ?? todayIsoDate());
  const visibleFolders = folders.filter((f) => f.kind === kind);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="card-header"><h2 className="card-title">{editing ? 'Edit recurring' : 'Add recurring'}</h2><button type="button" className="icon-btn" onClick={onClose}><X size={15} /></button></div>
        <form onSubmit={(e) => { e.preventDefault(); if (!name.trim() || !(Number(amount) > 0)) return; onSave({ id: editing?.id ?? uid('rec'), name: name.trim(), kind, folderId: visibleFolders.some((f) => f.id === folderId) ? folderId : visibleFolders[0]?.id ?? folderId, amount: round2(Number(amount)), cadence, nextDueDate, active: editing?.active ?? true }); }} className="form-grid">
          <div className="field full"><div className="segmented"><button type="button" className={kind === 'expense' ? 'active' : ''} onClick={() => { setKind('expense'); setFolderId('f_services'); }}>Bill / Sub</button><button type="button" className={kind === 'income' ? 'active' : ''} onClick={() => { setKind('income'); setFolderId('i_assistantship'); }}>Income Stream</button></div></div>
          <div className="field full"><label>Name</label><input className="input" required value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="field"><label>Amount ($)</label><input className="input tnum" type="number" step="0.01" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
          <div className="field"><label>Cadence</label><select className="select" value={cadence} onChange={(e) => setCadence(e.target.value as BillingCadence)}><option value="weekly">Weekly</option><option value="biweekly">Biweekly</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="yearly">Yearly</option></select></div>
          <div className="field"><label>Folder</label><select className="select" value={folderId} onChange={(e) => setFolderId(e.target.value)}>{visibleFolders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></div>
          <div className="field"><label>Next due</label><input className="input" type="date" required value={nextDueDate} onChange={(e) => setNextDueDate(e.target.value)} /></div>
          <div className="field full row-gap" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary">Save</button></div>
        </form>
      </div>
    </div>
  );
}

function FxConverterCard({ fx, onRefresh, loading }: { fx: FxRatesPayload | null; onRefresh: () => void; loading: boolean }) {
  const [amt, setAmt] = useState('100');
  const [from, setFrom] = useState('USD');
  const [to, setTo] = useState('INR');
  const converted = useMemo(() => { const n = Number(amt); if (!fx || !Number.isFinite(n) || n < 0) return null; return (n / (fx.rates[from] ?? 1)) * (fx.rates[to] ?? 1); }, [amt, from, to, fx]);
  return (
    <div className="card">
      <div className="card-header">
        <div><h2 className="card-title"><ArrowLeftRight size={15} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />Live FX Converter</h2><p className="card-sub">{fx ? `ECB via api.frankfurter.dev · ${fx.date}${fx.stale ? ' (cached)' : ''}` : 'Loading rates…'}</p></div>
        <button type="button" className="btn btn-sm" onClick={onRefresh} disabled={loading}><RefreshCw size={12} /> {loading ? 'Updating…' : 'Refresh'}</button>
      </div>
      <div className="row-gap">
        <input className="input tnum" style={{ width: 112 }} type="number" value={amt} onChange={(e) => setAmt(e.target.value)} />
        <select className="select" value={from} onChange={(e) => setFrom(e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
        <span className="muted">→</span>
        <select className="select" value={to} onChange={(e) => setTo(e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
        <strong className="tnum pos" style={{ fontSize: '1.15rem' }}>{converted !== null ? formatCurrency(converted, to) : '—'}</strong>
      </div>
    </div>
  );
}

function SplitGroupCard({ group, onUpdate, onDelete, onCopied }: { group: SplitGroup; onUpdate: (g: SplitGroup) => void; onDelete: () => void; onCopied: () => void }) {
  const [desc, setDesc] = useState('');
  const [amt, setAmt] = useState('');
  const [paidBy, setPaidBy] = useState(group.members[0] ?? 'Me');
  const [copied, setCopied] = useState(false);
  const summary = useMemo(() => settleSplitGroup(group), [group]);

  const copySummary = () => {
    const text = [`${group.name} (Total: ${formatCurrency(summary.total)})`, ...summary.transfers.map((t) => `• ${t.from} pays ${t.to} ${formatCurrency(t.amount)}`)].join('\n');
    void navigator.clipboard?.writeText(text).then(() => { setCopied(true); onCopied(); setTimeout(() => setCopied(false), 1600); });
  };

  return (
    <div className="price-card">
      <div className="row-between">
        <div><strong>{group.name}</strong><div className="muted-tiny">{group.members.join(' · ')} · Total {formatCurrency(summary.total)}</div></div>
        <div className="row-gap">
          <button type="button" className="btn btn-sm" onClick={copySummary}>{copied ? <Check size={12} /> : <Copy size={12} />} Copy</button>
          <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={onDelete}><Trash2 size={13} /></button>
        </div>
      </div>
      {summary.transfers.map((tr, i) => (
        <div key={i} className="banner" style={{ margin: 0, padding: '6px 10px' }}><span><strong>{tr.from}</strong> pays <strong>{tr.to}</strong></span><strong className="tnum pos">{formatCurrency(tr.amount)}</strong></div>
      ))}
      {group.expenses.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {group.expenses.map((ex) => (
            <div key={ex.id} className="row-between muted-tiny">
              <span>{ex.description} ({ex.paidBy})</span>
              <span className="row-gap"><span className="tnum">{formatCurrency(ex.amount)}</span><button type="button" style={{ background: 'transparent', border: 0, padding: 2 }} onClick={() => onUpdate({ ...group, expenses: group.expenses.filter((x) => x.id !== ex.id) })}><X size={11} /></button></span>
            </div>
          ))}
        </div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); if (!desc.trim() || !(Number(amt) > 0)) return; onUpdate({ ...group, expenses: [...group.expenses, { id: uid('se'), date: todayIsoDate(), description: desc.trim(), amount: round2(Number(amt)), paidBy, participants: group.members }] }); setDesc(''); setAmt(''); }} className="row-gap">
        <input className="input" style={{ flex: 1, minWidth: 100 }} placeholder="Shared bill" value={desc} onChange={(e) => setDesc(e.target.value)} />
        <input className="input tnum" style={{ width: 78 }} type="number" step="0.01" placeholder="$" value={amt} onChange={(e) => setAmt(e.target.value)} />
        <select className="select" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>{group.members.map((m) => <option key={m}>{m}</option>)}</select>
        <button type="submit" className="btn btn-sm btn-primary">Add</button>
      </form>
    </div>
  );
}

function NewSplitModal({ onClose, onSave }: { onClose: () => void; onSave: (g: SplitGroup) => void }) {
  const [name, setName] = useState('');
  const [members, setMembers] = useState('Me, Friend 1, Friend 2');
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="card-header"><h2 className="card-title">New Split Group</h2><button type="button" className="icon-btn" onClick={onClose}><X size={15} /></button></div>
        <form onSubmit={(e) => { e.preventDefault(); const list = members.split(',').map((s) => s.trim()).filter(Boolean); if (!name.trim() || list.length < 2) return; onSave({ id: uid('sp'), name: name.trim(), members: list, expenses: [] }); }} className="form-grid">
          <div className="field full"><label>Group name</label><input className="input" required value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="field full"><label>Members (comma-separated)</label><input className="input" required value={members} onChange={(e) => setMembers(e.target.value)} /></div>
          <div className="field full row-gap" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary">Create</button></div>
        </form>
      </div>
    </div>
  );
}
