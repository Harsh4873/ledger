export type Kind = 'expense' | 'income';

export interface Folder {
  id: string;
  name: string;
  kind: Kind;
  color: string;
  icon: string;
  /** Monthly budget for spending folders, monthly goal for income folders. 0 means none. */
  monthlyBudget: number;
  order: number;
  hidden?: boolean;
}

export type PaymentMethod = 'card' | 'debit' | 'cash' | 'zelle' | 'venmo' | 'ach' | 'other';

export type FuelGrade = '87' | '89' | '93' | 'ev';

/** One amount spent or received. Saved in the `transactions` store. */
export interface Entry {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  kind: Kind;
  /** Always positive, in `currency`. */
  amount: number;
  currency: string;
  /** The amount in dollars, fixed when the entry was saved. Every total uses this one. */
  amountUsd: number;
  /** Units of `currency` for one dollar when the entry was saved. */
  fxRateSnapshot?: number;
  folderId: string;
  merchant: string;
  note: string;
  paymentMethod: PaymentMethod;
  tags: string[];
  gallons?: number;
  odometer?: number;
  fuelGrade?: FuelGrade;
  /** The tank wasn't filled to the top, so miles per gallon waits for the next full one. */
  partialFill?: boolean;
  /** An earlier fill-up was never logged, so the miles since then can't be used. */
  skippedFill?: boolean;
  /** The bill this entry paid. */
  billId?: string;
  isDemo?: boolean;
  createdAtMs: number;
}

export type PriceUnit = 'oz' | 'lb' | 'g' | 'kg' | 'ml' | 'l' | 'fl_oz' | 'gal' | 'ct' | 'doz';

export interface PriceObservation {
  id: string;
  date: string;
  store: string;
  /** What the whole package cost. */
  price: number;
  /** How much was in the package. */
  quantity: number;
  unit: PriceUnit;
  /** Price per compare unit when it was saved. Kept for older versions; the app works it out again. */
  unitPrice: number;
  note?: string;
}

export interface PriceBookItem {
  id: string;
  name: string;
  brand: string;
  category: string;
  barcode?: string;
  /** Key of a public average price, such as `eggs`. */
  benchmarkKey?: string;
  compareUnit: PriceUnit;
  observations: PriceObservation[];
  isDemo?: boolean;
}

export type Cadence = 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'halfyear' | 'yearly';

/** A bill, or money that arrives on a schedule. Saved in the `recurring` store. */
export interface Bill {
  id: string;
  name: string;
  kind: Kind;
  folderId: string;
  amount: number;
  cadence: Cadence;
  nextDueDate: string;
  /** The day of the month it is due, so a bill due on the 31st goes back to the 31st after a short month. */
  dueDay?: number;
  /** The amount changes each time, so the app asks for it. */
  varies?: boolean;
  paymentMethod?: PaymentMethod;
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
  /** Exact amounts per person when it wasn't shared equally. */
  shares?: Record<string, number>;
  /** One person paying another back. `participants` holds the person who got the money. */
  payment?: boolean;
}

export interface SplitGroup {
  id: string;
  name: string;
  members: string[];
  /** Which member is the person using the app. */
  me?: string;
  expenses: SplitExpense[];
  isDemo?: boolean;
}

export interface ListItem {
  id: string;
  /** The price book item it stands for. */
  itemId?: string;
  name: string;
  store: string;
  /** Price of one package. 0 when it isn't known. */
  estimatedPrice: number;
  qty: number;
  checked: boolean;
}

export type GasRegion = 'gas_us' | 'gas_east' | 'gas_midwest' | 'gas_gulf' | 'gas_mountain' | 'gas_west';

export interface Settings {
  id: 'settings';
  theme: 'dark' | 'light' | 'system';
  defaultCurrency: string;
  gasBenchmarkKey: GasRegion;
  /** 0 means no goal. */
  monthlyIncomeGoal: number;
  /** 0 means no limit. */
  monthlyExpenseCap: number;
  paymentMethod?: PaymentMethod;
  /** Names the owner said are not bills. */
  notBills?: string[];
  /** Where older versions kept the shopping list. */
  basket?: ListItem[];
}

export interface ShoppingList {
  id: 'shopping';
  items: ListItem[];
}

export interface SavingsGoal {
  id: string;
  name: string;
  targetAmount: number;
  savedAmount: number;
  targetDate?: string; // YYYY-MM-DD optional
  note?: string;
}

export interface GoalsRecord {
  id: 'goals';
  items: SavingsGoal[];
}

export interface AveragePoint {
  date: string;
  value: number;
}

/** A public average price or price index. */
export interface AverageSeries {
  id: string;
  key: string;
  label: string;
  group: 'gas' | 'grocery' | 'utility' | 'index';
  unit: string;
  unitLabel: string;
  source: string;
  latestValue: number;
  latestDate: string;
  yoyPct: number | null;
  sourceUrl: string;
  history: AveragePoint[];
  staleFallback: boolean;
}

export interface Averages {
  schemaVersion: number;
  generatedAt: string;
  provider: string;
  partial: boolean;
  series: AverageSeries[];
}

export type StoreName =
  | 'transactions'
  | 'folders'
  | 'priceBook'
  | 'recurring'
  | 'incomeStreams'
  | 'splits'
  | 'meta';
