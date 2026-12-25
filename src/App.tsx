import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Download,
  FolderPlus,
  Fuel,
  LayoutDashboard,
  List,
  Moon,
  PieChart,
  Plus,
  RefreshCw,
  Repeat,
  Search,
  ShoppingBasket,
  Sun,
  Trash2,
  Undo2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { CURRENCIES, convertToUsd, fetchFxRates, loadBenchmarks, lookupOpenFoodFacts, round2 } from './apis';
import { DonutChart, MonthlyBarChart, Sparkline, SpendingVelocityChart } from './charts';
import { DEFAULT_FOLDERS, STORE_PRESETS, buildDemoDataset } from './defaults';
import {
  advanceDueDate,
  computeFolderSlices,
  computeGasStats,
  computeMonthlySeries,
  computeMonthlyTotals,
  computeUnitPrice,
  currentMonthKey,
  exportTransactionsCsv,
  findCheapestObservation,
  formatCurrency,
  formatMonthLabel,
  formatUnitPrice,
  importBankCsv,
  normalizeToMonthly,
  settleSplitGroup,
  shiftMonthKey,
  todayIsoDate,
} from './finance';
import {
  LEDGER_STORES,
  extractViewData,
  loadLocalVault,
  makeEnvelope,
  makeTombstone,
  saveLocalVault,
  type PersistedLedgerVault,
} from './store';
import type {
  BenchmarksPayload,
  BillingCadence,
  Folder,
  FolderKind,
  FxRatesPayload,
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
  const [tab, setTab] = useState<LedgerTab>('overview');
  const [monthKey, setMonthKey] = useState<string>(currentMonthKey());
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [txSearch, setTxSearch] = useState('');
  const [txKindFilter, setTxKindFilter] = useState<'all' | FolderKind>('all');

  // External live APIs & official benchmarks
  const [benchmarks, setBenchmarks] = useState<BenchmarksPayload | null>(null);
  const [fx, setFx] = useState<FxRatesPayload | null>(null);
  const [fxLoading, setFxLoading] = useState(false);

  // Modals
  const [txModal, setTxModal] = useState<{ open: boolean; editing: Transaction | null; presetKind?: FolderKind; presetFolderId?: string }>({ open: false, editing: null });
  const [folderModal, setFolderModal] = useState<{ open: boolean; editing: Folder | null }>({ open: false, editing: null });
  const [csvModal, setCsvModal] = useState(false);
  const [priceModal, setPriceModal] = useState<{ open: boolean; editing: PriceBookItem | null }>({ open: false, editing: null });
  const [obsModal, setObsModal] = useState<{ open: boolean; item: PriceBookItem | null }>({ open: false, item: null });
  const [recModal, setRecModal] = useState<{ open: boolean; editing: RecurringItem | null }>({ open: false, editing: null });
  const [splitModal, setSplitModal] = useState(false);

  // Undo toast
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
      for (const rec of incoming) {
        nextStore[rec.id] = rec;
      }
      persistVault({
        ...cur,
        stores: { ...cur.stores, [storeName]: nextStore },
      });
    },
    [persistVault],
  );

  const sync = useVaultCollectionSync(SYNC_CONFIG, getLocalMap, applyRemoteRecords);

  const upsertRecord = useCallback(
    <T extends { id: string }>(store: LedgerStoreName, record: T) => {
      const env = makeEnvelope(record.id, clientIdRef.current, record);
      const cur = vaultRef.current;
      const next: PersistedLedgerVault = {
        ...cur,
        stores: {
          ...cur.stores,
          [store]: { ...cur.stores[store], [record.id]: env },
        },
      };
      persistVault(next);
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
      persistVault({
        ...cur,
        stores: {
          ...cur.stores,
          [store]: { ...cur.stores[store], [id]: tomb },
        },
      });
      void sync.pushRecord(store, tomb);
      showToast(`Removed ${label}`, () => {
        if (!prevEnv.data) return;
        const restored = makeEnvelope(id, clientIdRef.current, prevEnv.data, Date.now());
        const latest = vaultRef.current;
        persistVault({
          ...latest,
          stores: {
            ...latest.stores,
            [store]: { ...latest.stores[store], [id]: restored },
          },
        });
        void sync.pushRecord(store, restored);
      });
    },
    [persistVault, showToast, sync],
  );

  useEffect(() => {
    void loadBenchmarks().then(setBenchmarks);
    void fetchFxRates(false).then(setFx);
  }, []);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem('harsh-theme', next);
    } catch {
      // ignore
    }
  };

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
    return monthTransactions.filter((t) => {
      if (txKindFilter !== 'all' && t.kind !== txKindFilter) return false;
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
  }, [monthTransactions, txKindFilter, selectedFolderId, txSearch, folderMap]);

  const totals = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const t of monthTransactions) {
      if (t.kind === 'income') income += t.amountUsd;
      else expense += t.amountUsd;
    }
    const net = income - expense;
    const savingsRate = income > 0 ? (net / income) * 100 : null;
    return { income: round2(income), expense: round2(expense), net: round2(net), savingsRate };
  }, [monthTransactions]);

  const expenseSlices = useMemo(() => computeFolderSlices(monthTransactions, view.folders, 'expense'), [monthTransactions, view.folders]);
  const incomeSlices = useMemo(() => computeFolderSlices(monthTransactions, view.folders, 'income'), [monthTransactions, view.folders]);
  const monthlySeries = useMemo(
    () => computeMonthlySeries(view.transactions, monthKey === 'all' ? currentMonthKey() : monthKey, 6),
    [view.transactions, monthKey],
  );
  const gasStats = useMemo(() => computeGasStats(view.transactions), [view.transactions]);
  const recurringTotals = useMemo(() => computeMonthlyTotals(view.recurring), [view.recurring]);

  const groceryTotal = useMemo(
    () => monthTransactions.filter((t) => t.folderId === 'f_groceries' && t.kind === 'expense').reduce((s, t) => s + t.amountUsd, 0),
    [monthTransactions],
  );
  const diningTotal = useMemo(
    () => monthTransactions.filter((t) => t.folderId === 'f_restaurants' && t.kind === 'expense').reduce((s, t) => s + t.amountUsd, 0),
    [monthTransactions],
  );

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
    showToast('Loaded clearly marked DEMO entries (local until synced).');
  };

  const clearDemo = () => {
    const cur = vaultRef.current;
    const now = Date.now();
    const nextStores = { ...cur.stores };
    const strip = (store: LedgerStoreName) => {
      const m = { ...nextStores[store] };
      for (const [id, env] of Object.entries(m)) {
        if (id.startsWith('demo_') || (env.data && (env.data as { isDemo?: boolean }).isDemo)) {
          const tomb = makeTombstone(id, clientIdRef.current, Math.max(now, env.updatedAtMs + 1));
          m[id] = tomb;
          void sync.pushRecord(store, tomb);
        }
      }
      nextStores[store] = m;
    };
    strip('transactions');
    strip('priceBook');
    strip('recurring');
    strip('splits');
    persistVault({ ...cur, stores: nextStores });
    showToast('Cleared DEMO entries.');
  };

  const exportJson = () => {
    downloadFile(`ledger-backup-${todayIsoDate()}.json`, JSON.stringify(vault, null, 2), 'application/json');
  };

  const exportCsv = () => {
    downloadFile(`ledger-transactions-${monthKey}.csv`, exportTransactionsCsv(view.transactions, view.folders), 'text/csv');
  };

  const importJsonFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as PersistedLedgerVault;
        if (!parsed || parsed.schemaVersion !== 1 || !parsed.stores) {
          throw new Error('Invalid backup format.');
        }
        persistVault(parsed);
        showToast('Imported JSON backup.');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Backup import failed.');
      }
    };
    reader.readAsText(file);
  };

  const refreshFx = async () => {
    setFxLoading(true);
    const next = await fetchFxRates(true);
    setFx(next);
    setFxLoading(false);
    showToast(next ? `FX updated (${next.date})` : 'FX unavailable — using cached rates.');
  };

  const gasBenchmark = benchmarkByKey.get(view.meta.gasBenchmarkKey) ?? benchmarkByKey.get('gas_us');

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <PieChart size={18} />
          </div>
          <div>
            <h1 className="brand-title">Ledger</h1>
            <p className="brand-sub">Cashflow, folders, groceries & live benchmarks</p>
          </div>
          <a href="/apps/" className="back-apps">Apps</a>
        </div>

        <div className="topbar-controls">
          <div className="month-pill">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => setMonthKey(monthKey === 'all' ? currentMonthKey() : shiftMonthKey(monthKey, -1))}
            >
              <ChevronLeft size={15} />
            </button>
            <button
              type="button"
              onClick={() => setMonthKey(monthKey === 'all' ? currentMonthKey() : 'all')}
              title="Click to toggle All Time"
              style={{ minWidth: 82, textAlign: 'center', color: 'var(--text)' }}
            >
              {formatMonthLabel(monthKey)}
            </button>
            <button
              type="button"
              aria-label="Next month"
              onClick={() => setMonthKey(monthKey === 'all' ? currentMonthKey() : shiftMonthKey(monthKey, 1))}
            >
              <ChevronRight size={15} />
            </button>
          </div>

          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setTxModal({ open: true, editing: null, presetFolderId: selectedFolderId ?? undefined })}
          >
            <Plus size={15} /> Add
          </button>

          <button
            type="button"
            className="sync-badge"
            onClick={() => (sync.user ? void sync.signOut() : void sync.signIn())}
            title={sync.message ?? (sync.user ? 'Signed in to owner vault — click to sign out' : 'Sign in with Google to sync')}
          >
            <span className={`sync-dot ${sync.status}`} />
            {sync.user ? <Cloud size={13} /> : <CloudOff size={13} />}
            <span>
              {sync.status === 'synced'
                ? 'Synced'
                : sync.status === 'syncing'
                  ? 'Syncing…'
                  : sync.status === 'offline'
                    ? 'Offline'
                    : sync.status === 'action-needed'
                      ? 'Sync issue'
                      : 'Sign in'}
            </span>
          </button>

          <button type="button" className="icon-btn" onClick={toggleTheme} aria-label="Toggle theme">
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </header>

      {storageWarning && (
        <div className="banner banner-err">
          <span><strong>Storage warning:</strong> {storageWarning}</span>
          <button type="button" className="btn btn-sm" onClick={exportJson}><Download size={13} /> Export backup</button>
        </div>
      )}

      {sync.status === 'action-needed' && sync.message && (
        <div className="banner banner-warn">
          <span><strong>Sync:</strong> {sync.message} (Your local entries stay safe on this device.)</span>
          {sync.user && <button type="button" className="btn btn-sm" onClick={() => void sync.signOut()}>Sign out</button>}
        </div>
      )}

      {hasDemoData && (
        <div className="banner banner-demo">
          <span>Viewing <strong>DEMO</strong> sample data so you can explore charts and unit prices.</span>
          <button type="button" className="btn btn-sm btn-danger" onClick={clearDemo}>Clear DEMO data</button>
        </div>
      )}

      <nav className="tabs" aria-label="Ledger sections">
        {([
          ['overview', 'Overview', LayoutDashboard],
          ['transactions', 'Folders & Log', List],
          ['prices', 'Groceries & Gas', ShoppingBasket],
          ['recurring', 'Income & Subs', Repeat],
          ['analytics', 'Analytics & Splits', PieChart],
        ] as const).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            className={`tab ${tab === id ? 'active' : ''}`}
            onClick={() => setTab(id)}
          >
            <Icon size={15} />
            {label}
          </button>
        ))}
      </nav>

      {/* OVERVIEW */}
      {tab === 'overview' && (
        <>
          {view.transactions.length === 0 && (
            <div className="card empty-state">
              <h3>Start clean, or preview with sample data</h3>
              <p>Ledger never invents balances. Log your first receipt, import a bank CSV, or load clearly marked DEMO entries to explore the charts.</p>
              <div className="row-gap" style={{ justifyContent: 'center' }}>
                <button type="button" className="btn btn-primary" onClick={() => setTxModal({ open: true, editing: null })}><Plus size={15} /> Add first entry</button>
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
              <div className="kpi-foot">
                Groceries {formatCurrency(groceryTotal)} · Dining {formatCurrency(diningTotal)}
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label"><span>Net Cashflow</span><span className="chip">In − Out</span></div>
              <div className={`kpi-value tnum ${totals.net >= 0 ? 'pos' : 'neg'}`}>{formatCurrency(totals.net)}</div>
              <div className="kpi-foot">
                {totals.savingsRate === null ? 'No income logged in period' : `Savings rate: ${totals.savingsRate.toFixed(1)}%`}
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">
                <span>Gas Benchmark</span>
                <span className="chip">{gasBenchmark?.latestDate ?? 'Offline'}</span>
              </div>
              <div className="kpi-value tnum">
                {gasBenchmark ? `$${gasBenchmark.latestValue.toFixed(2)}` : '—'}
                <span className="muted-tiny"> / gal</span>
              </div>
              <div className="kpi-foot">
                {gasBenchmark ? `${gasBenchmark.label}${gasBenchmark.delta !== null ? ` (${gasBenchmark.delta >= 0 ? '+' : ''}${gasBenchmark.delta.toFixed(2)})` : ''}` : 'Official EIA via FRED'}
              </div>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Spending by Folder</h2>
                  <p className="card-sub">Click any slice or folder to inspect transactions</p>
                </div>
                {selectedFolderId && (
                  <button type="button" className="btn btn-sm" onClick={() => setSelectedFolderId(null)}>Clear filter</button>
                )}
              </div>
              <div className="donut-layout">
                <DonutChart
                  data={expenseSlices.filter((s) => s.total > 0).map((s) => ({
                    id: s.folder.id,
                    label: s.folder.name,
                    value: s.total,
                    color: s.folder.color,
                    count: s.count,
                  }))}
                  centerLabel={formatCurrency(totals.expense)}
                  centerSub="Expenses"
                  selectedId={selectedFolderId}
                  onSelect={(id) => {
                    setSelectedFolderId(id);
                    setTxKindFilter('expense');
                    setTab('transactions');
                  }}
                />
                <div className="legend-list">
                  {expenseSlices.filter((s) => s.total > 0).slice(0, 7).map((s) => (
                    <button
                      key={s.folder.id}
                      type="button"
                      className={`legend-row ${selectedFolderId === s.folder.id ? 'active' : ''}`}
                      onClick={() => {
                        setSelectedFolderId(s.folder.id);
                        setTxKindFilter('expense');
                        setTab('transactions');
                      }}
                    >
                      <span className="legend-name">
                        <span className="dot" style={{ background: s.folder.color }} />
                        {s.folder.name}
                      </span>
                      <span className="tnum">
                        <strong>{formatCurrency(s.total)}</strong>{' '}
                        <span className="muted-tiny">{s.sharePct.toFixed(0)}%</span>
                      </span>
                    </button>
                  ))}
                  {expenseSlices.every((s) => s.total === 0) && <p className="muted-tiny">No expenses in this period yet.</p>}
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">6-Month Income vs. Expenses</h2>
                  <p className="card-sub">Monthly USD totals across all folders</p>
                </div>
                <div className="row-gap">
                  <span className="chip chip-pos">Income</span>
                  <span className="chip chip-neg">Expense</span>
                </div>
              </div>
              <MonthlyBarChart data={monthlySeries} />
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Income Streams</h2>
                  <p className="card-sub">Where money came from in {formatMonthLabel(monthKey)}</p>
                </div>
                <button type="button" className="btn btn-sm" onClick={() => setTxModal({ open: true, editing: null, presetKind: 'income' })}>
                  <Plus size={13} /> Log income
                </button>
              </div>
              <div className="donut-layout">
                <DonutChart
                  size={180}
                  data={incomeSlices.filter((s) => s.total > 0).map((s) => ({
                    id: s.folder.id,
                    label: s.folder.name,
                    value: s.total,
                    color: s.folder.color,
                  }))}
                  centerLabel={formatCurrency(totals.income)}
                  centerSub="Income"
                  onSelect={(id) => {
                    setSelectedFolderId(id);
                    setTxKindFilter('income');
                    setTab('transactions');
                  }}
                />
                <div className="legend-list">
                  {incomeSlices.filter((s) => s.total > 0).map((s) => (
                    <div key={s.folder.id} className="legend-row">
                      <span className="legend-name">
                        <span className="dot" style={{ background: s.folder.color }} />
                        {s.folder.name}
                      </span>
                      <span className="tnum"><strong>{formatCurrency(s.total)}</strong></span>
                    </div>
                  ))}
                  {incomeSlices.every((s) => s.total === 0) && <p className="muted-tiny">No income recorded in this period.</p>}
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Live Data & Quick Actions</h2>
                  <p className="card-sub">Free keyless sources — clearly stamped</p>
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="price-card">
                  <div className="row-between">
                    <strong>FX Rates (ECB via Frankfurter)</strong>
                    <button type="button" className="btn btn-sm" onClick={() => void refreshFx()} disabled={fxLoading}>
                      <RefreshCw size={12} /> {fxLoading ? 'Refreshing…' : 'Refresh'}
                    </button>
                  </div>
                  <div className="muted-tiny tnum">
                    {fx
                      ? `As of ${fx.date}${fx.stale ? ' (stale cache)' : ' · live'}: 1 USD = ${fx.rates.EUR?.toFixed(3)} EUR · ${fx.rates.INR?.toFixed(2)} INR · ${fx.rates.CAD?.toFixed(3)} CAD · ${fx.rates.GBP?.toFixed(3)} GBP`
                      : 'Unavailable offline — USD entries work normally.'}
                  </div>
                </div>
                <div className="price-card">
                  <div className="row-between">
                    <strong>Official Price Benchmarks</strong>
                    <span className="chip">{benchmarks ? `${benchmarks.series.length} series` : 'Loading'}</span>
                  </div>
                  <div className="muted-tiny">
                    {benchmarks
                      ? `Source: ${benchmarks.provider}. Refreshed ${benchmarks.generatedAt.slice(0, 10)}${benchmarks.partial ? ' (partial)' : ''}.`
                      : 'Bundled BLS & EIA retail series loading…'}
                  </div>
                </div>
                <div className="row-gap">
                  <button type="button" className="btn btn-sm" onClick={() => setCsvModal(true)}><Upload size={13} /> Import Bank CSV</button>
                  <button type="button" className="btn btn-sm" onClick={exportCsv}><Download size={13} /> Export CSV</button>
                  <button type="button" className="btn btn-sm" onClick={exportJson}><Download size={13} /> JSON Backup</button>
                  <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                    <Upload size={13} /> Restore JSON
                    <input type="file" accept=".json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importJsonFile(f); e.target.value = ''; }} />
                  </label>
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h2 className="card-title">Recent Entries</h2>
              <button type="button" className="btn btn-sm" onClick={() => setTab('transactions')}>View all</button>
            </div>
            <TransactionTable
              rows={monthTransactions.slice(0, 8)}
              folderMap={folderMap}
              onEdit={(tx) => setTxModal({ open: true, editing: tx })}
              onDelete={(tx) => removeRecord('transactions', tx.id, tx.merchant || 'entry')}
            />
          </div>
        </>
      )}

      {/* FOLDERS & LOG */}
      {tab === 'transactions' && (
        <>
          <div className="row-between" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
            <div className="row-gap">
              <h2 className="card-title" style={{ margin: 0 }}>Folders</h2>
              <span className="muted-tiny">Click a folder to filter transactions</span>
              {selectedFolderId && (
                <button type="button" className="btn btn-sm" onClick={() => setSelectedFolderId(null)}>All folders</button>
              )}
            </div>
            <button type="button" className="btn btn-sm" onClick={() => setFolderModal({ open: true, editing: null })}>
              <FolderPlus size={14} /> New folder
            </button>
          </div>

          <div className="folder-grid">
            {view.folders.map((folder) => {
              const spent = monthTransactions
                .filter((t) => t.folderId === folder.id)
                .reduce((s, t) => s + t.amountUsd, 0);
              const count = monthTransactions.filter((t) => t.folderId === folder.id).length;
              const pct = folder.monthlyBudget > 0 ? Math.min(100, (spent / folder.monthlyBudget) * 100) : 0;
              const over = folder.kind === 'expense' && folder.monthlyBudget > 0 && spent > folder.monthlyBudget;
              return (
                <button
                  key={folder.id}
                  type="button"
                  className={`folder-card ${selectedFolderId === folder.id ? 'active' : ''}`}
                  onClick={() => setSelectedFolderId(selectedFolderId === folder.id ? null : folder.id)}
                >
                  <div className="folder-top">
                    <span className="folder-name">
                      <span className="dot" style={{ background: folder.color }} />
                      {folder.name}
                    </span>
                    <span
                      className="chip"
                      onClick={(e) => {
                        e.stopPropagation();
                        setFolderModal({ open: true, editing: folder });
                      }}
                    >
                      Edit
                    </span>
                  </div>
                  <div className="row-between">
                    <strong className={`folder-amt tnum ${folder.kind === 'income' ? 'pos' : over ? 'neg' : ''}`}>
                      {formatCurrency(spent)}
                    </strong>
                    <span className="muted-tiny tnum">{count} txn{count === 1 ? '' : 's'}</span>
                  </div>
                  {folder.monthlyBudget > 0 ? (
                    <>
                      <div className="bar-track">
                        <div className="bar-fill" style={{ width: `${pct}%`, background: over ? 'var(--coral)' : folder.color }} />
                      </div>
                      <span className="muted-tiny tnum">
                        {folder.kind === 'income' ? 'Goal' : 'Budget'} {formatCurrency(folder.monthlyBudget)} ({((spent / folder.monthlyBudget) * 100).toFixed(0)}%)
                      </span>
                    </>
                  ) : (
                    <span className="muted-tiny">{folder.kind === 'income' ? 'Income stream' : 'No monthly budget set'}</span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="card">
            <div className="toolbar">
              <div style={{ position: 'relative', flex: 1, minWidth: 200 }}>
                <Search size={14} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--muted)' }} />
                <input
                  className="input input-search"
                  style={{ paddingLeft: 32, width: '100%' }}
                  placeholder="Search merchant, folder, tag, or note…"
                  value={txSearch}
                  onChange={(e) => setTxSearch(e.target.value)}
                />
              </div>
              <div className="segmented">
                {(['all', 'expense', 'income'] as const).map((k) => (
                  <button key={k} type="button" className={txKindFilter === k ? 'active' : ''} onClick={() => setTxKindFilter(k)}>
                    {k === 'all' ? 'All' : k === 'expense' ? 'Expenses' : 'Income'}
                  </button>
                ))}
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setCsvModal(true)}><Upload size={13} /> Import CSV</button>
              <button type="button" className="btn btn-sm" onClick={exportCsv}><Download size={13} /> Export CSV</button>
            </div>
            <TransactionTable
              rows={filteredTransactions}
              folderMap={folderMap}
              onEdit={(tx) => setTxModal({ open: true, editing: tx })}
              onDelete={(tx) => removeRecord('transactions', tx.id, tx.merchant || 'entry')}
            />
          </div>
        </>
      )}

      {/* GROCERIES & GAS PRICE BOOK */}
      {tab === 'prices' && (
        <>
          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Grocery Price Book</h2>
                <p className="card-sub">Compare unit prices across stores + search real barcodes via Open Food Facts</p>
              </div>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setPriceModal({ open: true, editing: null })}>
                <Plus size={14} /> Add item
              </button>
            </div>

            {view.priceBook.length === 0 ? (
              <div className="empty-state">
                <h3>Track the staples you actually buy</h3>
                <p>Save items from H-E-B, Costco, Trader Joe's, Indian grocery, or anywhere else and automatically spot the lowest unit price.</p>
                <button type="button" className="btn btn-primary" onClick={() => setPriceModal({ open: true, editing: null })}>Add grocery item</button>
              </div>
            ) : (
              <div className="grid-3">
                {view.priceBook.map((item) => {
                  const best = findCheapestObservation(item);
                  const bench = item.benchmarkKey ? benchmarkByKey.get(item.benchmarkKey) : undefined;
                  const diffPct = best && bench && bench.latestValue > 0
                    ? ((best.unitPrice - bench.latestValue) / bench.latestValue) * 100
                    : null;
                  const sparkVals = [...item.observations]
                    .sort((a, b) => a.date.localeCompare(b.date))
                    .map((o) => o.unitPrice);
                  return (
                    <div key={item.id} className="price-card">
                      <div className="row-between">
                        <div>
                          <strong>{item.name}</strong>
                          <div className="muted-tiny">{item.category}{item.brand ? ` · ${item.brand}` : ''}</div>
                        </div>
                        <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => removeRecord('priceBook', item.id, item.name)}>
                          <Trash2 size={13} />
                        </button>
                      </div>

                      {best ? (
                        <div className="row-between">
                          <div>
                            <div className="tnum" style={{ fontSize: '1.2rem', fontWeight: 700 }}>
                              {formatUnitPrice(best.unitPrice, item.compareUnit)}
                            </div>
                            <span className="chip chip-pos">Best: {best.store}</span>
                          </div>
                          <Sparkline values={sparkVals} width={96} height={36} />
                        </div>
                      ) : (
                        <div className="muted-tiny">No store prices logged yet.</div>
                      )}

                      {bench && (
                        <div className="row-between" style={{ fontSize: '0.77rem' }}>
                          <span className="muted">U.S. avg: ${bench.latestValue.toFixed(2)} {bench.unitLabel}</span>
                          {diffPct !== null && (
                            <span className={`chip ${diffPct <= 0 ? 'chip-pos' : 'chip-warn'}`}>
                              {diffPct <= 0 ? `${diffPct.toFixed(0)}% cheaper` : `+${diffPct.toFixed(0)}% vs avg`}
                            </span>
                          )}
                        </div>
                      )}

                      <div className="row-gap">
                        <button type="button" className="btn btn-sm" onClick={() => setObsModal({ open: true, item })}>
                          <Plus size={12} /> Log price
                        </button>
                        <button type="button" className="btn btn-sm" onClick={() => setPriceModal({ open: true, editing: item })}>
                          Details ({item.observations.length})
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title"><Fuel size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />Gas & Fuel Log</h2>
                <p className="card-sub">Log gallons & odometer on any Gas & Fuel transaction to compute $/gal and MPG</p>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setTxModal({ open: true, editing: null, presetKind: 'expense', presetFolderId: 'f_gas' })}
              >
                <Plus size={13} /> Log fill-up
              </button>
            </div>
            {gasStats.length === 0 ? (
              <p className="muted-tiny">No fill-ups with gallons recorded yet.</p>
            ) : (
              <>
                <div className="row-between" style={{ flexWrap: 'wrap', marginBottom: 12 }}>
                  <div className="row-gap">
                    <span className="chip">Avg paid: ${round2(gasStats.reduce((s, g) => s + g.pricePerGal, 0) / gasStats.length).toFixed(2)}/gal</span>
                    {gasStats.some((g) => g.mpg) && (
                      <span className="chip chip-pos">
                        Avg MPG: {(gasStats.filter((g) => g.mpg).reduce((s, g) => s + (g.mpg ?? 0), 0) / gasStats.filter((g) => g.mpg).length).toFixed(1)}
                      </span>
                    )}
                    {gasBenchmark && <span className="chip chip-warn">{gasBenchmark.label}: ${gasBenchmark.latestValue.toFixed(2)}/gal</span>}
                  </div>
                  <Sparkline
                    values={gasStats.map((g) => g.pricePerGal)}
                    overlay={gasBenchmark?.history.slice(-Math.max(2, gasStats.length)).map((p) => p.value)}
                    width={180}
                    height={40}
                  />
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Station</th>
                        <th className="right">Gallons</th>
                        <th className="right">$/gal</th>
                        <th className="right">Total</th>
                        <th className="right">MPG</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...gasStats].reverse().map((g) => (
                        <tr key={g.id}>
                          <td className="tnum">{g.date}</td>
                          <td>{g.station}</td>
                          <td className="right tnum">{g.gallons.toFixed(2)}</td>
                          <td className="right tnum">
                            ${g.pricePerGal.toFixed(3)}
                            {gasBenchmark && (
                              <span className={`muted-tiny ${g.pricePerGal <= gasBenchmark.latestValue ? 'pos' : 'warn'}`} style={{ marginLeft: 5 }}>
                                {g.pricePerGal <= gasBenchmark.latestValue ? '↓' : '↑'}
                              </span>
                            )}
                          </td>
                          <td className="right tnum">{formatCurrency(g.totalUsd)}</td>
                          <td className="right tnum">{g.mpg ? g.mpg.toFixed(1) : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Official Grocery, Gas & CPI Benchmarks</h2>
                <p className="card-sub">
                  {benchmarks
                    ? `${benchmarks.provider} · Updated ${benchmarks.generatedAt.slice(0, 10)} (refreshed twice weekly via GitHub Actions)`
                    : 'Loading official retail series…'}
                </p>
              </div>
            </div>
            <div className="grid-3">
              {(benchmarks?.series ?? []).map((s) => (
                <div key={s.id} className="price-card">
                  <div className="row-between">
                    <span style={{ fontWeight: 650, fontSize: '0.88rem' }}>{s.label}</span>
                    <span className="chip">{s.source.split(' ')[0]}</span>
                  </div>
                  <div className="row-between">
                    <div>
                      <strong className="tnum" style={{ fontSize: '1.15rem' }}>
                        {s.group === 'index' ? s.latestValue.toFixed(1) : `$${s.latestValue.toFixed(s.unit === 'kwh' ? 3 : 2)}`}
                      </strong>
                      <span className="muted-tiny"> {s.unitLabel}</span>
                      <div className="muted-tiny">
                        {s.latestDate}
                        {s.yoyPct !== null && (
                          <span className={s.yoyPct > 0 ? ' warn' : ' pos'}> · {s.yoyPct > 0 ? '+' : ''}{s.yoyPct}% YoY</span>
                        )}
                      </div>
                    </div>
                    <Sparkline values={s.history.map((h) => h.value)} width={92} height={36} color={s.group === 'gas' ? 'var(--amber)' : 'var(--emerald)'} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {/* INCOME & SUBSCRIPTIONS */}
      {tab === 'recurring' && (
        <>
          <div className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-label"><span>Recurring Income / mo</span></div>
              <div className="kpi-value tnum pos">{formatCurrency(recurringTotals.incomeMonthly)}</div>
              <div className="kpi-foot tnum">{formatCurrency(recurringTotals.incomeYearly)} / yr run-rate</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label"><span>Fixed Bills & Subs / mo</span></div>
              <div className="kpi-value tnum neg">{formatCurrency(recurringTotals.expenseMonthly)}</div>
              <div className="kpi-foot tnum">{formatCurrency(recurringTotals.expenseYearly)} / yr burn rate</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label"><span>Committed Surplus / mo</span></div>
              <div className={`kpi-value tnum ${recurringTotals.incomeMonthly - recurringTotals.expenseMonthly >= 0 ? 'pos' : 'neg'}`}>
                {formatCurrency(recurringTotals.incomeMonthly - recurringTotals.expenseMonthly)}
              </div>
              <div className="kpi-foot">Before variable spending</div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Recurring Income Streams & Subscriptions</h2>
                <p className="card-sub">Normalize weekly, monthly, and yearly bills — click Post to log this cycle</p>
              </div>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setRecModal({ open: true, editing: null })}>
                <Plus size={14} /> Add recurring
              </button>
            </div>
            {view.recurring.length === 0 ? (
              <p className="muted-tiny">No recurring streams or subscriptions yet.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Folder</th>
                      <th>Cadence</th>
                      <th>Next Due</th>
                      <th className="right">Amount</th>
                      <th className="right">Monthly Eq.</th>
                      <th className="right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.recurring.map((r) => {
                      const folder = folderMap.get(r.folderId);
                      const monthlyEq = normalizeToMonthly(r.amount, r.cadence);
                      return (
                        <tr key={r.id} style={{ opacity: r.active ? 1 : 0.55 }}>
                          <td><strong>{r.name}</strong>{!r.active && <span className="chip" style={{ marginLeft: 6 }}>Paused</span>}</td>
                          <td>
                            <span className="legend-name">
                              <span className="dot" style={{ background: folder?.color ?? 'var(--muted)' }} />
                              {folder?.name ?? r.folderId}
                            </span>
                          </td>
                          <td>{r.cadence}</td>
                          <td className="tnum">{r.nextDueDate}</td>
                          <td className={`right tnum ${r.kind === 'income' ? 'pos' : 'neg'}`}>
                            {r.kind === 'income' ? '+' : '-'}{formatCurrency(r.amount)}
                          </td>
                          <td className="right tnum muted">{formatCurrency(monthlyEq)}/mo</td>
                          <td className="right">
                            <div className="row-gap" style={{ justifyContent: 'flex-end' }}>
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => {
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
                                }}
                              >
                                Post
                              </button>
                              <button type="button" className="btn btn-sm" onClick={() => upsertRecord('recurring', { ...r, active: !r.active })}>
                                {r.active ? 'Pause' : 'Resume'}
                              </button>
                              <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => removeRecord('recurring', r.id, r.name)}>
                                <Trash2 size={13} />
                              </button>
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

          <FxConverterCard fx={fx} onRefresh={() => void refreshFx()} loading={fxLoading} />
        </>
      )}

      {/* ANALYTICS & SPLITS */}
      {tab === 'analytics' && (
        <>
          <div className="grid-2">
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Spending Velocity ({formatMonthLabel(monthKey === 'all' ? currentMonthKey() : monthKey)})</h2>
                  <p className="card-sub">Cumulative spend vs. linear pace toward {formatCurrency(view.meta.monthlyExpenseCap)} target</p>
                </div>
              </div>
              <SpendingVelocityChart
                transactions={view.transactions}
                monthKey={monthKey === 'all' ? currentMonthKey() : monthKey}
                budgetCap={view.meta.monthlyExpenseCap}
              />
            </div>

            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Budget vs. Actual by Folder</h2>
                  <p className="card-sub">Expense folders with a monthly target</p>
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                {expenseSlices.filter((s) => s.folder.monthlyBudget > 0 || s.total > 0).map((s) => {
                  const pct = s.folder.monthlyBudget > 0 ? Math.min(100, (s.total / s.folder.monthlyBudget) * 100) : 100;
                  const over = s.folder.monthlyBudget > 0 && s.total > s.folder.monthlyBudget;
                  return (
                    <div key={s.folder.id}>
                      <div className="row-between" style={{ fontSize: '0.84rem', marginBottom: 4 }}>
                        <span className="legend-name">
                          <span className="dot" style={{ background: s.folder.color }} />
                          {s.folder.name}
                        </span>
                        <span className={`tnum ${over ? 'neg' : ''}`}>
                          {formatCurrency(s.total)} / {s.folder.monthlyBudget > 0 ? formatCurrency(s.folder.monthlyBudget) : '—'}
                        </span>
                      </div>
                      <div className="bar-track" style={{ height: 7 }}>
                        <div className="bar-fill" style={{ width: `${pct}%`, background: over ? 'var(--coral)' : s.folder.color }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title"><Users size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />Trip & Group Split Calculator</h2>
                <p className="card-sub">Minimal-transfer settlements for road trips or shared grocery runs</p>
              </div>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setSplitModal(true)}>
                <Plus size={14} /> New group
              </button>
            </div>
            {view.splits.length === 0 ? (
              <p className="muted-tiny">No split groups yet.</p>
            ) : (
              <div className="grid-2">
                {view.splits.map((g) => (
                  <SplitGroupCard
                    key={g.id}
                    group={g}
                    onUpdate={(updated) => upsertRecord('splits', updated)}
                    onDelete={() => removeRecord('splits', g.id, g.name)}
                  />
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* MODALS */}
      {txModal.open && (
        <TransactionModal
          editing={txModal.editing}
          folders={view.folders}
          fx={fx}
          presetKind={txModal.presetKind}
          presetFolderId={txModal.presetFolderId}
          onClose={() => setTxModal({ open: false, editing: null })}
          onSave={(tx) => {
            upsertRecord('transactions', tx);
            setTxModal({ open: false, editing: null });
            showToast(txModal.editing ? 'Updated transaction.' : 'Added transaction.');
          }}
        />
      )}

      {folderModal.open && (
        <FolderModal
          editing={folderModal.editing}
          nextOrder={view.folders.length}
          onClose={() => setFolderModal({ open: false, editing: null })}
          onSave={(f) => {
            upsertRecord('folders', f);
            setFolderModal({ open: false, editing: null });
            showToast(`Saved folder "${f.name}".`);
          }}
          onDelete={(f) => {
            removeRecord('folders', f.id, f.name);
            setFolderModal({ open: false, editing: null });
          }}
        />
      )}

      {csvModal && (
        <CsvImportModal
          existing={view.transactions}
          folders={view.folders}
          onClose={() => setCsvModal(false)}
          onImport={(txs) => {
            const cur = vaultRef.current;
            const nextTx = { ...cur.stores.transactions };
            for (const t of txs) {
              const env = makeEnvelope(t.id, clientIdRef.current, t);
              nextTx[t.id] = env;
              void sync.pushRecord('transactions', env);
            }
            persistVault({ ...cur, stores: { ...cur.stores, transactions: nextTx } });
            setCsvModal(false);
            showToast(`Imported ${txs.length} transactions.`);
          }}
        />
      )}

      {priceModal.open && (
        <PriceItemModal
          editing={priceModal.editing}
          benchmarks={benchmarks}
          onClose={() => setPriceModal({ open: false, editing: null })}
          onSave={(item) => {
            upsertRecord('priceBook', item);
            setPriceModal({ open: false, editing: null });
            showToast(`Saved "${item.name}".`);
          }}
        />
      )}

      {obsModal.open && obsModal.item && (
        <AddObservationModal
          item={obsModal.item}
          onClose={() => setObsModal({ open: false, item: null })}
          onSave={(updated) => {
            upsertRecord('priceBook', updated);
            setObsModal({ open: false, item: null });
            showToast(`Logged store price for "${updated.name}".`);
          }}
        />
      )}

      {recModal.open && (
        <RecurringModal
          folders={view.folders}
          editing={recModal.editing}
          onClose={() => setRecModal({ open: false, editing: null })}
          onSave={(item) => {
            upsertRecord('recurring', item);
            setRecModal({ open: false, editing: null });
            showToast(`Saved "${item.name}".`);
          }}
        />
      )}

      {splitModal && (
        <NewSplitModal
          onClose={() => setSplitModal(false)}
          onSave={(g) => {
            upsertRecord('splits', g);
            setSplitModal(false);
            showToast(`Created "${g.name}".`);
          }}
        />
      )}

      {toast && (
        <div className="toast" role="status">
          <span>{toast.message}</span>
          {toast.undo && (
            <button type="button" className="btn btn-sm" onClick={() => { toast.undo?.(); setToast(null); }}>
              <Undo2 size={13} /> Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function TransactionTable({
  rows,
  folderMap,
  onEdit,
  onDelete,
}: {
  rows: Transaction[];
  folderMap: Map<string, Folder>;
  onEdit: (tx: Transaction) => void;
  onDelete: (tx: Transaction) => void;
}) {
  if (rows.length === 0) return <p className="muted-tiny">No matching transactions.</p>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Merchant</th>
            <th>Folder</th>
            <th>Method</th>
            <th className="right">Amount</th>
            <th className="right">Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((tx) => {
            const folder = folderMap.get(tx.folderId);
            return (
              <tr key={tx.id}>
                <td className="tnum muted">{tx.date}</td>
                <td>
                  <strong>{tx.merchant}</strong>
                  {tx.note && <div className="muted-tiny">{tx.note}</div>}
                </td>
                <td>
                  <span className="legend-name">
                    <span className="dot" style={{ background: folder?.color ?? 'var(--muted)' }} />
                    {folder?.name ?? tx.folderId}
                  </span>
                </td>
                <td><span className="chip">{tx.paymentMethod}</span></td>
                <td className={`right tnum ${tx.kind === 'income' ? 'pos' : ''}`}>
                  <strong>{tx.kind === 'income' ? '+' : '-'}{formatCurrency(tx.amountUsd)}</strong>
                  {tx.currency !== 'USD' && (
                    <div className="muted-tiny">{tx.amount.toFixed(2)} {tx.currency}</div>
                  )}
                </td>
                <td className="right">
                  <div className="row-gap" style={{ justifyContent: 'flex-end' }}>
                    <button type="button" className="btn btn-sm" onClick={() => onEdit(tx)}>Edit</button>
                    <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => onDelete(tx)} aria-label="Delete">
                      <Trash2 size={13} />
                    </button>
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

function TransactionModal({
  editing,
  folders,
  fx,
  presetKind,
  presetFolderId,
  onClose,
  onSave,
}: {
  editing: Transaction | null;
  folders: Folder[];
  fx: FxRatesPayload | null;
  presetKind?: FolderKind;
  presetFolderId?: string;
  onClose: () => void;
  onSave: (tx: Transaction) => void;
}) {
  const initialKind = editing?.kind ?? presetKind ?? 'expense';
  const [kind, setKind] = useState<FolderKind>(initialKind);
  const [date, setDate] = useState(editing?.date ?? todayIsoDate());
  const [amount, setAmount] = useState(editing ? String(editing.amount) : '');
  const [currency, setCurrency] = useState(editing?.currency ?? 'USD');
  const [folderId, setFolderId] = useState(
    editing?.folderId ?? presetFolderId ?? folders.find((f) => f.kind === initialKind)?.id ?? 'f_groceries',
  );
  const [merchant, setMerchant] = useState(editing?.merchant ?? '');
  const [note, setNote] = useState(editing?.note ?? '');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(editing?.paymentMethod ?? 'card');
  const [tagsText, setTagsText] = useState(editing?.tags.join(', ') ?? '');
  const [gallons, setGallons] = useState(editing?.gallons ? String(editing.gallons) : '');
  const [odometer, setOdometer] = useState(editing?.odometer ? String(editing.odometer) : '');

  const visibleFolders = folders.filter((f) => f.kind === kind);
  const numAmt = Number(amount);
  const converted = Number.isFinite(numAmt) && numAmt > 0 ? convertToUsd(numAmt, currency, fx) : null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number.isFinite(numAmt) || numAmt <= 0 || !merchant.trim()) return;
    const conv = convertToUsd(numAmt, currency, fx);
    onSave({
      id: editing?.id ?? uid('tx'),
      date,
      kind,
      amount: round2(numAmt),
      currency,
      amountUsd: conv.usd,
      fxRateSnapshot: conv.rate,
      folderId: visibleFolders.some((f) => f.id === folderId) ? folderId : visibleFolders[0]?.id ?? folderId,
      merchant: merchant.trim(),
      note: note.trim(),
      paymentMethod,
      tags: tagsText.split(',').map((s) => s.trim()).filter(Boolean),
      gallons: folderId === 'f_gas' && Number(gallons) > 0 ? Number(gallons) : undefined,
      odometer: folderId === 'f_gas' && Number(odometer) > 0 ? Number(odometer) : undefined,
      createdAtMs: editing?.createdAtMs ?? Date.now(),
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="card-header">
          <h2 className="card-title">{editing ? 'Edit entry' : 'Add entry'}</h2>
          <button type="button" className="icon-btn" onClick={onClose}><X size={15} /></button>
        </div>
        <form onSubmit={submit} className="form-grid">
          <div className="field full">
            <div className="segmented">
              <button type="button" className={kind === 'expense' ? 'active' : ''} onClick={() => { setKind('expense'); setFolderId(folders.find((f) => f.kind === 'expense')?.id ?? 'f_groceries'); }}>Expense</button>
              <button type="button" className={kind === 'income' ? 'active' : ''} onClick={() => { setKind('income'); setFolderId(folders.find((f) => f.kind === 'income')?.id ?? 'i_assistantship'); }}>Income</button>
            </div>
          </div>
          <div className="field">
            <label>Amount</label>
            <input className="input tnum" type="number" step="0.01" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
            {currency !== 'USD' && converted && <span className="muted-tiny tnum">≈ {formatCurrency(converted.usd)} USD</span>}
          </div>
          <div className="field">
            <label>Currency</label>
            <select className="select" value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Date</label>
            <input className="input" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="field">
            <label>Folder</label>
            <select className="select" value={folderId} onChange={(e) => setFolderId(e.target.value)}>
              {visibleFolders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </div>
          <div className="field full">
            <label>Merchant / Source</label>
            <input className="input" required value={merchant} onChange={(e) => setMerchant(e.target.value)} placeholder="H-E-B, Costco Gas, Stipend…" />
          </div>
          {folderId === 'f_gas' && kind === 'expense' && (
            <>
              <div className="field">
                <label>Gallons (optional)</label>
                <input className="input tnum" type="number" step="0.01" value={gallons} onChange={(e) => setGallons(e.target.value)} placeholder="12.5" />
              </div>
              <div className="field">
                <label>Odometer (optional, for MPG)</label>
                <input className="input tnum" type="number" step="1" value={odometer} onChange={(e) => setOdometer(e.target.value)} placeholder="42100" />
              </div>
            </>
          )}
          <div className="field">
            <label>Payment method</label>
            <select className="select" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>
              {(['card', 'debit', 'cash', 'zelle', 'venmo', 'ach', 'other'] as PaymentMethod[]).map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Tags (comma-separated)</label>
            <input className="input" value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="weekly, pantry" />
          </div>
          <div className="field full">
            <label>Note</label>
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional receipt note…" />
          </div>
          <div className="field full row-gap" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary">{editing ? 'Save changes' : 'Add entry'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function FolderModal({
  editing,
  nextOrder,
  onClose,
  onSave,
  onDelete,
}: {
  editing: Folder | null;
  nextOrder: number;
  onClose: () => void;
  onSave: (f: Folder) => void;
  onDelete: (f: Folder) => void;
}) {
  const [name, setName] = useState(editing?.name ?? '');
  const [kind, setKind] = useState<FolderKind>(editing?.kind ?? 'expense');
  const [color, setColor] = useState(editing?.color ?? FOLDER_COLORS[0]);
  const [budget, setBudget] = useState(String(editing?.monthlyBudget ?? 0));
  const isDefault = editing ? DEFAULT_FOLDERS.some((d) => d.id === editing.id) : false;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({
      id: editing?.id ?? uid(kind === 'income' ? 'i' : 'f'),
      name: name.trim(),
      kind,
      color,
      icon: editing?.icon ?? 'folder',
      monthlyBudget: Math.max(0, Number(budget) || 0),
      order: editing?.order ?? nextOrder,
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="card-header">
          <h2 className="card-title">{editing ? 'Edit folder' : 'New folder'}</h2>
          <button type="button" className="icon-btn" onClick={onClose}><X size={15} /></button>
        </div>
        <form onSubmit={submit} className="form-grid">
          <div className="field full">
            <label>Name</label>
            <input className="input" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Subscriptions, Coffee, Tutoring…" />
          </div>
          <div className="field">
            <label>Type</label>
            <select className="select" value={kind} onChange={(e) => setKind(e.target.value as FolderKind)}>
              <option value="expense">Expense</option>
              <option value="income">Income stream</option>
            </select>
          </div>
          <div className="field">
            <label>{kind === 'income' ? 'Monthly goal ($)' : 'Monthly budget ($)'}</label>
            <input className="input tnum" type="number" min="0" step="10" value={budget} onChange={(e) => setBudget(e.target.value)} />
          </div>
          <div className="field full">
            <label>Color</label>
            <div className="row-gap">
              {FOLDER_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  style={{
                    width: 26, height: 26, borderRadius: '50%', background: c,
                    border: color === c ? '3px solid var(--text)' : '2px solid transparent',
                  }}
                />
              ))}
            </div>
          </div>
          <div className="field full row-between">
            {editing && !isDefault ? (
              <button type="button" className="btn btn-sm btn-danger" onClick={() => onDelete(editing)}>Delete folder</button>
            ) : <span />}
            <div className="row-gap">
              <button type="button" className="btn" onClick={onClose}>Cancel</button>
              <button type="submit" className="btn btn-primary">Save</button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

function CsvImportModal({
  existing,
  folders,
  onClose,
  onImport,
}: {
  existing: Transaction[];
  folders: Folder[];
  onClose: () => void;
  onImport: (txs: Transaction[]) => void;
}) {
  const [text, setText] = useState('');
  const preview = useMemo(() => (text.trim() ? importBankCsv(text, existing, folders) : null), [text, existing, folders]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="card-header">
          <h2 className="card-title">Import Bank / Card CSV</h2>
          <button type="button" className="icon-btn" onClick={onClose}><X size={15} /></button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p className="muted-tiny" style={{ margin: 0 }}>
            Upload or paste any CSV with Date, Description/Merchant, and Amount (or Debit/Credit) columns. Duplicates are skipped automatically and folders are suggested.
          </p>
          <input
            type="file"
            accept=".csv,.txt"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const r = new FileReader();
              r.onload = () => setText(String(r.result ?? ''));
              r.readAsText(f);
            }}
          />
          <textarea
            className="textarea"
            rows={6}
            placeholder={'Date,Description,Amount\n2026-12-10,H-E-B GROCERY,-68.42\n2026-12-01,PAYROLL,1850.00'}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {preview && (
            <div className="banner">
              <span>
                Ready: <strong>{preview.imported.length}</strong> new · {preview.skippedDuplicates} duplicates · {preview.skippedInvalid} skipped
              </span>
            </div>
          )}
          <div className="row-gap" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!preview || preview.imported.length === 0}
              onClick={() => preview && onImport(preview.imported)}
            >
              Import {preview?.imported.length ?? 0} rows
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function PriceItemModal({
  editing,
  benchmarks,
  onClose,
  onSave,
}: {
  editing: PriceBookItem | null;
  benchmarks: BenchmarksPayload | null;
  onClose: () => void;
  onSave: (item: PriceBookItem) => void;
}) {
  const [name, setName] = useState(editing?.name ?? '');
  const [brand, setBrand] = useState(editing?.brand ?? '');
  const [category, setCategory] = useState(editing?.category ?? 'Dairy & Eggs');
  const [barcode, setBarcode] = useState(editing?.barcode ?? '');
  const [compareUnit, setCompareUnit] = useState<PriceUnit>(editing?.compareUnit ?? 'lb');
  const [benchmarkKey, setBenchmarkKey] = useState(editing?.benchmarkKey ?? '');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ProductLookupResult[]>([]);
  const [searching, setSearching] = useState(false);

  const searchOff = async () => {
    if (!query.trim()) return;
    setSearching(true);
    try {
      const list = await lookupOpenFoodFacts(query);
      setResults(list);
    } finally {
      setSearching(false);
    }
  };

  const groceryBenchmarks = (benchmarks?.series ?? []).filter((s) => s.group === 'grocery');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({
      id: editing?.id ?? uid('pb'),
      name: name.trim(),
      brand: brand.trim(),
      category: category.trim() || 'Pantry',
      barcode: barcode.trim() || undefined,
      compareUnit,
      benchmarkKey: benchmarkKey || undefined,
      observations: editing?.observations ?? [],
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="card-header">
          <h2 className="card-title">{editing ? 'Grocery item details' : 'Add grocery item'}</h2>
          <button type="button" className="icon-btn" onClick={onClose}><X size={15} /></button>
        </div>

        <div className="price-card" style={{ marginBottom: 14 }}>
          <span style={{ fontSize: '0.78rem', fontWeight: 600 }}>Look up via Open Food Facts (free API — barcode or name)</span>
          <div className="row-gap">
            <input className="input" style={{ flex: 1 }} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g., Greek yogurt or 0041220576920" />
            <button type="button" className="btn btn-sm" onClick={() => void searchOff()} disabled={searching}>
              {searching ? 'Searching…' : 'Search'}
            </button>
          </div>
          {results.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 160, overflowY: 'auto' }}>
              {results.map((r, i) => (
                <button
                  key={`${r.barcode}-${i}`}
                  type="button"
                  className="legend-row"
                  style={{ border: '1px solid var(--rule)' }}
                  onClick={() => {
                    setName(r.name);
                    setBrand(r.brand);
                    setBarcode(r.barcode);
                    if (r.parsedUnit) setCompareUnit(r.parsedUnit);
                    setResults([]);
                  }}
                >
                  <span><strong>{r.name}</strong> <span className="muted-tiny">{r.brand}</span></span>
                  <span className="muted-tiny">{r.quantityText || r.barcode}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <form onSubmit={submit} className="form-grid">
          <div className="field full">
            <label>Item name</label>
            <input className="input" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Large eggs, Greek yogurt, Basmati rice…" />
          </div>
          <div className="field">
            <label>Brand (optional)</label>
            <input className="input" value={brand} onChange={(e) => setBrand(e.target.value)} />
          </div>
          <div className="field">
            <label>Category</label>
            <input className="input" value={category} onChange={(e) => setCategory(e.target.value)} />
          </div>
          <div className="field">
            <label>Compare unit</label>
            <select className="select" value={compareUnit} onChange={(e) => setCompareUnit(e.target.value as PriceUnit)}>
              {UNIT_OPTIONS.map((u) => <option key={u} value={u}>{u === 'fl_oz' ? 'fl oz' : u}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Compare to U.S. BLS avg</label>
            <select className="select" value={benchmarkKey} onChange={(e) => setBenchmarkKey(e.target.value)}>
              <option value="">None</option>
              {groceryBenchmarks.map((b) => (
                <option key={b.key} value={b.key}>{b.label} (${b.latestValue.toFixed(2)} {b.unitLabel})</option>
              ))}
            </select>
          </div>
          <div className="field full row-gap" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary">Save item</button>
          </div>
        </form>

        {editing && editing.observations.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <strong style={{ fontSize: '0.84rem' }}>Price history</strong>
            <div className="table-wrap" style={{ marginTop: 6 }}>
              <table>
                <thead><tr><th>Date</th><th>Store</th><th className="right">Paid</th><th className="right">Unit</th></tr></thead>
                <tbody>
                  {[...editing.observations].sort((a, b) => b.date.localeCompare(a.date)).map((o) => (
                    <tr key={o.id}>
                      <td className="tnum">{o.date}</td>
                      <td>{o.store}</td>
                      <td className="right tnum">${o.price.toFixed(2)} ({o.quantity} {o.unit})</td>
                      <td className="right tnum">{formatUnitPrice(o.unitPrice, editing.compareUnit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function AddObservationModal({
  item,
  onClose,
  onSave,
}: {
  item: PriceBookItem;
  onClose: () => void;
  onSave: (updated: PriceBookItem) => void;
}) {
  const [date, setDate] = useState(todayIsoDate());
  const [store, setStore] = useState(STORE_PRESETS[0]);
  const [price, setPrice] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState<PriceUnit>(item.compareUnit);
  const unitPrice = computeUnitPrice(Number(price), Number(quantity), unit, item.compareUnit);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!(Number(price) > 0) || !(Number(quantity) > 0)) return;
    onSave({
      ...item,
      observations: [
        ...item.observations,
        {
          id: uid('obs'),
          date,
          store: store.trim() || 'Store',
          price: round2(Number(price)),
          quantity: Number(quantity),
          unit,
          unitPrice,
        },
      ],
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="card-header">
          <h2 className="card-title">Log price — {item.name}</h2>
          <button type="button" className="icon-btn" onClick={onClose}><X size={15} /></button>
        </div>
        <form onSubmit={submit} className="form-grid">
          <div className="field">
            <label>Store</label>
            <input className="input" list="store-presets" required value={store} onChange={(e) => setStore(e.target.value)} />
            <datalist id="store-presets">{STORE_PRESETS.map((s) => <option key={s} value={s} />)}</datalist>
          </div>
          <div className="field">
            <label>Date</label>
            <input className="input" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="field">
            <label>Total price paid ($)</label>
            <input className="input tnum" type="number" step="0.01" min="0.01" required value={price} onChange={(e) => setPrice(e.target.value)} />
          </div>
          <div className="field">
            <label>Package size</label>
            <div className="row-gap">
              <input className="input tnum" style={{ flex: 1 }} type="number" step="0.01" min="0.01" required value={quantity} onChange={(e) => setQuantity(e.target.value)} />
              <select className="select" value={unit} onChange={(e) => setUnit(e.target.value as PriceUnit)}>
                {UNIT_OPTIONS.map((u) => <option key={u} value={u}>{u === 'fl_oz' ? 'fl oz' : u}</option>)}
              </select>
            </div>
          </div>
          <div className="field full">
            <div className="banner">
              <span>Normalized unit price: <strong className="tnum pos">{unitPrice > 0 ? formatUnitPrice(unitPrice, item.compareUnit) : '—'}</strong></span>
            </div>
          </div>
          <div className="field full row-gap" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary">Save price</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function RecurringModal({
  folders,
  editing,
  onClose,
  onSave,
}: {
  folders: Folder[];
  editing: RecurringItem | null;
  onClose: () => void;
  onSave: (item: RecurringItem) => void;
}) {
  const [name, setName] = useState(editing?.name ?? '');
  const [kind, setKind] = useState<FolderKind>(editing?.kind ?? 'expense');
  const [folderId, setFolderId] = useState(editing?.folderId ?? 'f_services');
  const [amount, setAmount] = useState(editing ? String(editing.amount) : '');
  const [cadence, setCadence] = useState<BillingCadence>(editing?.cadence ?? 'monthly');
  const [nextDueDate, setNextDueDate] = useState(editing?.nextDueDate ?? todayIsoDate());

  const visibleFolders = folders.filter((f) => f.kind === kind);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !(Number(amount) > 0)) return;
    onSave({
      id: editing?.id ?? uid('rec'),
      name: name.trim(),
      kind,
      folderId: visibleFolders.some((f) => f.id === folderId) ? folderId : visibleFolders[0]?.id ?? folderId,
      amount: round2(Number(amount)),
      cadence,
      nextDueDate,
      active: editing?.active ?? true,
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="card-header">
          <h2 className="card-title">{editing ? 'Edit recurring' : 'Add recurring stream'}</h2>
          <button type="button" className="icon-btn" onClick={onClose}><X size={15} /></button>
        </div>
        <form onSubmit={submit} className="form-grid">
          <div className="field full">
            <div className="segmented">
              <button type="button" className={kind === 'expense' ? 'active' : ''} onClick={() => { setKind('expense'); setFolderId('f_services'); }}>Bill / Subscription</button>
              <button type="button" className={kind === 'income' ? 'active' : ''} onClick={() => { setKind('income'); setFolderId('i_assistantship'); }}>Income Stream</button>
            </div>
          </div>
          <div className="field full">
            <label>Name</label>
            <input className="input" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Cloud plan, Rent, Assistantship stipend…" />
          </div>
          <div className="field">
            <label>Amount ($)</label>
            <input className="input tnum" type="number" step="0.01" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="field">
            <label>Cadence</label>
            <select className="select" value={cadence} onChange={(e) => setCadence(e.target.value as BillingCadence)}>
              <option value="weekly">Weekly</option>
              <option value="biweekly">Biweekly</option>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="yearly">Yearly</option>
            </select>
          </div>
          <div className="field">
            <label>Folder</label>
            <select className="select" value={folderId} onChange={(e) => setFolderId(e.target.value)}>
              {visibleFolders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Next due date</label>
            <input className="input" type="date" required value={nextDueDate} onChange={(e) => setNextDueDate(e.target.value)} />
          </div>
          <div className="field full row-gap" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary">Save</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function FxConverterCard({
  fx,
  onRefresh,
  loading,
}: {
  fx: FxRatesPayload | null;
  onRefresh: () => void;
  loading: boolean;
}) {
  const [amt, setAmt] = useState('100');
  const [from, setFrom] = useState('USD');
  const [to, setTo] = useState('INR');
  const converted = useMemo(() => {
    const n = Number(amt);
    if (!fx || !Number.isFinite(n) || n < 0) return null;
    const fromRate = fx.rates[from] ?? 1;
    const toRate = fx.rates[to] ?? 1;
    return (n / fromRate) * toRate;
  }, [amt, from, to, fx]);

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h2 className="card-title"><ArrowLeftRight size={15} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />Live Currency Converter</h2>
          <p className="card-sub">
            {fx ? `ECB rates via api.frankfurter.dev · as of ${fx.date}${fx.stale ? ' (cached)' : ''}` : 'Rates load automatically when online.'}
          </p>
        </div>
        <button type="button" className="btn btn-sm" onClick={onRefresh} disabled={loading}>
          <RefreshCw size={12} /> {loading ? 'Updating…' : 'Refresh'}
        </button>
      </div>
      <div className="row-gap">
        <input className="input tnum" style={{ width: 120 }} type="number" value={amt} onChange={(e) => setAmt(e.target.value)} />
        <select className="select" value={from} onChange={(e) => setFrom(e.target.value)}>
          {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
        </select>
        <span className="muted">→</span>
        <select className="select" value={to} onChange={(e) => setTo(e.target.value)}>
          {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
        </select>
        <strong className="tnum pos" style={{ fontSize: '1.15rem', marginLeft: 6 }}>
          {converted !== null ? formatCurrency(converted, to) : '—'}
        </strong>
      </div>
    </div>
  );
}

function SplitGroupCard({
  group,
  onUpdate,
  onDelete,
}: {
  group: SplitGroup;
  onUpdate: (g: SplitGroup) => void;
  onDelete: () => void;
}) {
  const [desc, setDesc] = useState('');
  const [amt, setAmt] = useState('');
  const [paidBy, setPaidBy] = useState(group.members[0] ?? 'Me');
  const summary = useMemo(() => settleSplitGroup(group), [group]);

  const addExpense = (e: React.FormEvent) => {
    e.preventDefault();
    if (!desc.trim() || !(Number(amt) > 0)) return;
    onUpdate({
      ...group,
      expenses: [
        ...group.expenses,
        {
          id: uid('se'),
          date: todayIsoDate(),
          description: desc.trim(),
          amount: round2(Number(amt)),
          paidBy,
          participants: group.members,
        },
      ],
    });
    setDesc('');
    setAmt('');
  };

  return (
    <div className="price-card">
      <div className="row-between">
        <div>
          <strong>{group.name}</strong>
          <div className="muted-tiny">{group.members.join(' · ')} · Total {formatCurrency(summary.total)}</div>
        </div>
        <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={onDelete}><Trash2 size={13} /></button>
      </div>
      {summary.transfers.length > 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          {summary.transfers.map((tr, i) => (
            <div key={i} className="banner" style={{ margin: 0, padding: '7px 10px' }}>
              <span><strong>{tr.from}</strong> pays <strong>{tr.to}</strong></span>
              <strong className="tnum pos">{formatCurrency(tr.amount)}</strong>
            </div>
          ))}
        </div>
      ) : (
        <span className="muted-tiny">All settled up.</span>
      )}
      <form onSubmit={addExpense} className="row-gap">
        <input className="input" style={{ flex: 1, minWidth: 110 }} placeholder="Shared bill" value={desc} onChange={(e) => setDesc(e.target.value)} />
        <input className="input tnum" style={{ width: 82 }} type="number" step="0.01" placeholder="$" value={amt} onChange={(e) => setAmt(e.target.value)} />
        <select className="select" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
          {group.members.map((m) => <option key={m}>{m}</option>)}
        </select>
        <button type="submit" className="btn btn-sm btn-primary">Add</button>
      </form>
    </div>
  );
}

function NewSplitModal({
  onClose,
  onSave,
}: {
  onClose: () => void;
  onSave: (g: SplitGroup) => void;
}) {
  const [name, setName] = useState('');
  const [members, setMembers] = useState('Me, Friend 1, Friend 2');
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const list = members.split(',').map((s) => s.trim()).filter(Boolean);
    if (!name.trim() || list.length < 2) return;
    onSave({ id: uid('sp'), name: name.trim(), members: list, expenses: [] });
  };
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="card-header">
          <h2 className="card-title">New Split Group</h2>
          <button type="button" className="icon-btn" onClick={onClose}><X size={15} /></button>
        </div>
        <form onSubmit={submit} className="form-grid">
          <div className="field full">
            <label>Group name</label>
            <input className="input" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Road trip, Apartment groceries…" />
          </div>
          <div className="field full">
            <label>Members (comma-separated, at least 2)</label>
            <input className="input" required value={members} onChange={(e) => setMembers(e.target.value)} />
          </div>
          <div className="field full row-gap" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary">Create</button>
          </div>
        </form>
      </div>
    </div>
  );
}
