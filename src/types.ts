export type FolderKind = 'expense' | 'income';

export interface Folder {
  id: string;
  name: string;
  kind: FolderKind;
  color: string;
  icon: string;
  monthlyBudget: number;
  order: number;
}

export type PaymentMethod = 'card' | 'debit' | 'cash' | 'zelle' | 'venmo' | 'ach' | 'other';

export interface Transaction {
  id: string;
  date: string; // YYYY-MM-DD
  kind: FolderKind;
  amount: number; // Original currency positive number
  currency: string; // e.g., USD
  amountUsd: number; // Stored USD snapshot at entry time
  fxRateSnapshot?: number;
  folderId: string;
  merchant: string;
  note: string;
  paymentMethod: PaymentMethod;
  tags: string[];
  gallons?: number; // For gas fill-ups
  odometer?: number; // Optional odometer for MPG
  fuelGrade?: '87' | '89' | '93' | 'ev';
  isDemo?: boolean;
  createdAtMs: number;
}

export type PriceUnit = 'oz' | 'lb' | 'g' | 'kg' | 'ml' | 'l' | 'fl_oz' | 'gal' | 'ct' | 'doz';

export interface PriceObservation {
  id: string;
  date: string;
  store: string;
  price: number;
  quantity: number;
  unit: PriceUnit;
  unitPrice: number; // normalized per display unit
  note?: string;
}

export interface PriceBookItem {
  id: string;
  name: string;
  brand: string;
  category: string;
  barcode?: string;
  benchmarkKey?: string; // maps to FRED series key (eggs, milk, bread, etc.)
  compareUnit: PriceUnit;
  observations: PriceObservation[];
  isDemo?: boolean;
}

export type BillingCadence = 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';

export interface RecurringItem {
  id: string;
  name: string;
  kind: FolderKind;
  folderId: string;
  amount: number;
  cadence: BillingCadence;
  nextDueDate: string; // YYYY-MM-DD
  active: boolean;
  note?: string;
  isDemo?: boolean;
}

export interface SplitExpense {
  id: string;
  date: string;
  description: string;
  amount: number;
  paidBy: string;
  participants: string[];
}

export interface SplitGroup {
  id: string;
  name: string;
  members: string[];
  expenses: SplitGroupExpense[];
  isDemo?: boolean;
}

export type SplitGroupExpense = SplitExpense;

export interface BasketItem {
  id: string;
  itemId?: string;
  name: string;
  store: string;
  estimatedPrice: number;
  qty: number;
  checked: boolean;
}

export interface LedgerMeta {
  id: 'settings';
  theme: 'dark' | 'light' | 'system';
  defaultCurrency: string;
  gasBenchmarkKey: 'gas_us' | 'gas_gulf';
  monthlyIncomeGoal: number;
  monthlyExpenseCap: number;
  basket?: BasketItem[];
}

export interface BenchmarkPoint {
  date: string;
  value: number;
}

export interface BenchmarkSeries {
  id: string;
  key: string;
  label: string;
  group: 'gas' | 'grocery' | 'utility' | 'index';
  unit: string;
  unitLabel: string;
  source: string;
  latestValue: number;
  latestDate: string;
  previousValue: number | null;
  previousDate: string | null;
  delta: number | null;
  deltaPct: number | null;
  yoyPct: number | null;
  sourceUrl: string;
  history: BenchmarkPoint[];
  staleFallback: boolean;
}

export interface BenchmarksPayload {
  schemaVersion: number;
  generatedAt: string;
  provider: string;
  partial: boolean;
  series: BenchmarkSeries[];
}

export interface FxRatesPayload {
  base: string;
  date: string;
  fetchedAt: string;
  rates: Record<string, number>;
  stale: boolean;
}

export interface ProductLookupResult {
  barcode: string;
  name: string;
  brand: string;
  quantityText: string;
  parsedQuantity?: number;
  parsedUnit?: PriceUnit;
  imageUrl?: string;
}

export type LedgerStoreName =
  | 'transactions'
  | 'folders'
  | 'priceBook'
  | 'recurring'
  | 'incomeStreams'
  | 'splits'
  | 'meta';

export type LedgerTab = 'overview' | 'transactions' | 'groceries' | 'gas' | 'recurring' | 'analytics' | 'settings';
