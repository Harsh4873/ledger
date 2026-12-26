import type {
  BillingCadence,
  Folder,
  PriceBookItem,
  PriceObservation,
  PriceUnit,
  RecurringItem,
  SplitGroup,
  Transaction,
} from './types';

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function currentMonthKey(): string {
  return todayIsoDate().slice(0, 7);
}

export function shiftMonthKey(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(y, m - 1 + delta, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

export function formatMonthLabel(monthKey: string): string {
  if (monthKey === 'all') return 'All Time';
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, {
    month: 'short',
    year: 'numeric',
  });
}

export function formatCurrency(value: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `$${value.toFixed(2)}`;
  }
}

export function formatUnitPrice(value: number, unit: PriceUnit): string {
  const digits = value < 0.2 ? 3 : 2;
  const label = unit === 'fl_oz' ? 'fl oz' : unit;
  return `$${value.toFixed(digits)}/${label}`;
}

type UnitFamily = 'weight' | 'volume' | 'count';

const UNIT_META: Record<PriceUnit, { family: UnitFamily; factorToBase: number }> = {
  // Base weight: gram
  g: { family: 'weight', factorToBase: 1 },
  kg: { family: 'weight', factorToBase: 1000 },
  oz: { family: 'weight', factorToBase: 28.349523125 },
  lb: { family: 'weight', factorToBase: 453.59237 },
  // Base volume: milliliter
  ml: { family: 'volume', factorToBase: 1 },
  l: { family: 'volume', factorToBase: 1000 },
  fl_oz: { family: 'volume', factorToBase: 29.5735295625 },
  gal: { family: 'volume', factorToBase: 3785.411784 },
  // Base count: each
  ct: { family: 'count', factorToBase: 1 },
  doz: { family: 'count', factorToBase: 12 },
};

export function unitsCompatible(a: PriceUnit, b: PriceUnit): boolean {
  return UNIT_META[a].family === UNIT_META[b].family;
}

export function computeUnitPrice(
  price: number,
  quantity: number,
  fromUnit: PriceUnit,
  targetUnit: PriceUnit,
): number {
  if (!Number.isFinite(price) || !Number.isFinite(quantity) || quantity <= 0 || price < 0) return 0;
  if (!unitsCompatible(fromUnit, targetUnit)) {
    return price / quantity;
  }
  const baseQty = quantity * UNIT_META[fromUnit].factorToBase;
  const targetQty = baseQty / UNIT_META[targetUnit].factorToBase;
  return targetQty > 0 ? price / targetQty : 0;
}

export function findCheapestObservation(item: PriceBookItem): PriceObservation | null {
  if (item.observations.length === 0) return null;
  // Latest observation per store so stale old prices do not hide current best store
  const latestByStore = new Map<string, PriceObservation>();
  const sorted = [...item.observations].sort((a, b) => a.date.localeCompare(b.date));
  for (const obs of sorted) {
    latestByStore.set(obs.store.trim().toLowerCase(), obs);
  }
  let best: PriceObservation | null = null;
  for (const obs of latestByStore.values()) {
    if (!best || obs.unitPrice < best.unitPrice) best = obs;
  }
  return best;
}

export interface GasFillUpStat {
  id: string;
  date: string;
  station: string;
  gallons: number;
  totalUsd: number;
  pricePerGal: number;
  odometer?: number;
  mpg?: number;
  costPerMile?: number;
}

export function computeGasStats(transactions: Transaction[]): GasFillUpStat[] {
  const fills = transactions
    .filter((t) => t.kind === 'expense' && typeof t.gallons === 'number' && t.gallons > 0)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.odometer ?? 0) - (b.odometer ?? 0));

  const out: GasFillUpStat[] = [];
  let prevOdometer: number | undefined;

  for (const tx of fills) {
    const gallons = tx.gallons!;
    const pricePerGal = tx.amountUsd / gallons;
    let mpg: number | undefined;
    let costPerMile: number | undefined;
    if (typeof tx.odometer === 'number' && tx.odometer > 0) {
      if (typeof prevOdometer === 'number' && tx.odometer > prevOdometer) {
        const miles = tx.odometer - prevOdometer;
        mpg = miles / gallons;
        costPerMile = tx.amountUsd / miles;
      }
      prevOdometer = tx.odometer;
    }
    out.push({
      id: tx.id,
      date: tx.date,
      station: tx.merchant || 'Gas Station',
      gallons,
      totalUsd: tx.amountUsd,
      pricePerGal,
      odometer: tx.odometer,
      mpg,
      costPerMile,
    });
  }
  return out;
}

export function normalizeToMonthly(amount: number, cadence: BillingCadence): number {
  switch (cadence) {
    case 'weekly':
      return (amount * 52) / 12;
    case 'biweekly':
      return (amount * 26) / 12;
    case 'monthly':
      return amount;
    case 'quarterly':
      return amount / 3;
    case 'yearly':
      return amount / 12;
  }
}

export function advanceDueDate(isoDate: string, cadence: BillingCadence): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  switch (cadence) {
    case 'weekly':
      dt.setDate(dt.getDate() + 7);
      break;
    case 'biweekly':
      dt.setDate(dt.getDate() + 14);
      break;
    case 'monthly':
      dt.setMonth(dt.getMonth() + 1);
      break;
    case 'quarterly':
      dt.setMonth(dt.getMonth() + 3);
      break;
    case 'yearly':
      dt.setFullYear(dt.getFullYear() + 1);
      break;
  }
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export interface SettlementTransfer {
  from: string;
  to: string;
  amount: number;
}

export interface SplitSummary {
  total: number;
  balances: Record<string, number>;
  transfers: SettlementTransfer[];
}

export function settleSplitGroup(group: SplitGroup): SplitSummary {
  const balances: Record<string, number> = {};
  for (const m of group.members) balances[m] = 0;

  let total = 0;
  for (const exp of group.expenses) {
    if (!Number.isFinite(exp.amount) || exp.amount <= 0) continue;
    const people = exp.participants.length > 0 ? exp.participants : group.members;
    if (people.length === 0) continue;
    total += exp.amount;
    balances[exp.paidBy] = (balances[exp.paidBy] ?? 0) + exp.amount;
    const share = exp.amount / people.length;
    for (const p of people) {
      balances[p] = (balances[p] ?? 0) - share;
    }
  }

  const debtors: Array<{ name: string; amt: number }> = [];
  const creditors: Array<{ name: string; amt: number }> = [];

  for (const [name, rawBal] of Object.entries(balances)) {
    const rounded = Math.round(rawBal * 100) / 100;
    balances[name] = rounded;
    if (rounded < -0.005) debtors.push({ name, amt: -rounded });
    else if (rounded > 0.005) creditors.push({ name, amt: rounded });
  }

  debtors.sort((a, b) => b.amt - a.amt);
  creditors.sort((a, b) => b.amt - a.amt);

  const transfers: SettlementTransfer[] = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].amt, creditors[j].amt);
    if (pay >= 0.01) {
      transfers.push({
        from: debtors[i].name,
        to: creditors[j].name,
        amount: Math.round(pay * 100) / 100,
      });
    }
    debtors[i].amt -= pay;
    creditors[j].amt -= pay;
    if (debtors[i].amt < 0.005) i += 1;
    if (creditors[j].amt < 0.005) j += 1;
  }

  return {
    total: Math.round(total * 100) / 100,
    balances,
    transfers,
  };
}

export interface FolderSlice {
  folder: Folder;
  total: number;
  count: number;
  sharePct: number;
  budgetPct: number | null;
}

export function computeFolderSlices(
  transactions: Transaction[],
  folders: Folder[],
  kind: 'expense' | 'income',
): FolderSlice[] {
  const map = new Map<string, { total: number; count: number }>();
  let grandTotal = 0;
  for (const tx of transactions) {
    if (tx.kind !== kind) continue;
    grandTotal += tx.amountUsd;
    const cur = map.get(tx.folderId) ?? { total: 0, count: 0 };
    cur.total += tx.amountUsd;
    cur.count += 1;
    map.set(tx.folderId, cur);
  }

  return folders
    .filter((f) => f.kind === kind)
    .map((folder) => {
      const entry = map.get(folder.id) ?? { total: 0, count: 0 };
      return {
        folder,
        total: Math.round(entry.total * 100) / 100,
        count: entry.count,
        sharePct: grandTotal > 0 ? (entry.total / grandTotal) * 100 : 0,
        budgetPct: folder.monthlyBudget > 0 ? (entry.total / folder.monthlyBudget) * 100 : null,
      };
    })
    .sort((a, b) => b.total - a.total || a.folder.order - b.folder.order);
}

export function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export interface CsvImportResult {
  imported: Transaction[];
  skippedDuplicates: number;
  skippedInvalid: number;
}

function normalizeCsvDate(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const slash = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (slash) {
    const m = slash[1].padStart(2, '0');
    const d = slash[2].padStart(2, '0');
    const y = slash[3].length === 2 ? `20${slash[3]}` : slash[3];
    return `${y}-${m}-${d}`;
  }
  const dt = new Date(s);
  if (!Number.isNaN(dt.getTime())) {
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }
  return null;
}

export function guessFolderId(merchant: string, kind: 'expense' | 'income', folders: Folder[]): string {
  const lower = merchant.toLowerCase();
  if (kind === 'income') {
    if (/stipend|assistant|payroll|tamu|university|salary/.test(lower)) return 'i_assistantship';
    if (/intern|google|amazon|amgen|regeneron|pay/.test(lower)) return 'i_internship';
    if (/study|volunteer|survey|participant/.test(lower)) return 'i_studies';
    if (/cashback|refund|reward|rebate/.test(lower)) return 'i_cashback';
    if (/scholar|fellow|grant/.test(lower)) return 'i_scholarships';
    return folders.find((f) => f.kind === 'income')?.id ?? 'i_other';
  }
  if (/h-?e-?b|kroger|trader joe|costco wholesale|aldi|walmart|target|grocery|market|patel|india|sprouts|whole foods/.test(lower)) {
    return 'f_groceries';
  }
  if (/shell|exxon|chevron|buc-?ee|costco gas|fuel|gas|valero|murphy|qt\b|quiktrip|circle k/.test(lower)) {
    return 'f_gas';
  }
  if (/restaurant|cafe|coffee|starbucks|curry|pizza|chipotle|cava|taco|bistro|grill|kitchen|dining|bakery|uber eats|doordash/.test(lower)) {
    return 'f_restaurants';
  }
  if (/spotify|netflix|apple\.com|icloud|software|cloud|saas|google one|adobe|prime|membership|subscription|phone|mobile|verizon|t-mobile|at&t/.test(lower)) {
    return 'f_services';
  }
  if (/rent|apartment|electric|power|utility|water|internet|comcast|xfinity|lease/.test(lower)) {
    return 'f_housing';
  }
  if (/uber|lyft|airline|flight|hotel|airbnb|parking|toll/.test(lower)) {
    return 'f_travel';
  }
  if (/gym|fitness|planet|protein|pharmacy|cvs|walgreens|clinic/.test(lower)) {
    return 'f_health';
  }
  if (/tuition|bookstore|university|bursar|course|exam/.test(lower)) {
    return 'f_school';
  }
  return folders.find((f) => f.kind === 'expense' && f.id === 'f_shopping')?.id
    ?? folders.find((f) => f.kind === 'expense')?.id
    ?? 'f_shopping';
}

export function importBankCsv(
  csvText: string,
  existing: Transaction[],
  folders: Folder[],
): CsvImportResult {
  const lines = csvText.replace(/\r\n/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return { imported: [], skippedDuplicates: 0, skippedInvalid: 0 };

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const dateIdx = headers.findIndex((h) => /date/.test(h));
  const descIdx = headers.findIndex((h) => /merchant|description|desc|memo|name|payee/.test(h));
  const amtIdx = headers.findIndex((h) => /^amount$|usd|total|price/.test(h));
  const debitIdx = headers.findIndex((h) => /debit|outflow|withdrawal/.test(h));
  const creditIdx = headers.findIndex((h) => /credit|inflow|deposit/.test(h));
  const typeIdx = headers.findIndex((h) => /^type$|kind/.test(h));

  if (dateIdx < 0 || (amtIdx < 0 && debitIdx < 0 && creditIdx < 0)) {
    return { imported: [], skippedDuplicates: 0, skippedInvalid: lines.length - 1 };
  }

  const sigs = new Set(
    existing.map((t) => `${t.date}|${t.kind}|${t.amountUsd.toFixed(2)}|${t.merchant.toLowerCase().trim()}`),
  );

  const imported: Transaction[] = [];
  let skippedDuplicates = 0;
  let skippedInvalid = 0;
  const now = Date.now();

  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    const date = normalizeCsvDate(cols[dateIdx] ?? '');
    if (!date) {
      skippedInvalid += 1;
      continue;
    }
    const merchant = (descIdx >= 0 ? cols[descIdx] : cols[1] ?? '').trim() || 'Imported entry';
    let signedAmount = 0;

    if (amtIdx >= 0) {
      const rawAmt = (cols[amtIdx] ?? '').replace(/[$,\s]/g, '');
      const parsed = Number(rawAmt);
      if (!Number.isFinite(parsed) || parsed === 0) {
        skippedInvalid += 1;
        continue;
      }
      signedAmount = parsed;
      if (typeIdx >= 0 && /debit|expense|charge/i.test(cols[typeIdx] ?? '') && signedAmount > 0) {
        signedAmount = -signedAmount;
      }
    } else {
      const debit = Number((debitIdx >= 0 ? cols[debitIdx] ?? '' : '').replace(/[$,\s]/g, ''));
      const credit = Number((creditIdx >= 0 ? cols[creditIdx] ?? '' : '').replace(/[$,\s]/g, ''));
      if (Number.isFinite(credit) && credit > 0) signedAmount = credit;
      else if (Number.isFinite(debit) && debit > 0) signedAmount = -debit;
      else {
        skippedInvalid += 1;
        continue;
      }
    }

    const kind: 'expense' | 'income' = signedAmount >= 0 ? 'income' : 'expense';
    const amount = Math.round(Math.abs(signedAmount) * 100) / 100;
    const sig = `${date}|${kind}|${amount.toFixed(2)}|${merchant.toLowerCase().trim()}`;
    if (sigs.has(sig)) {
      skippedDuplicates += 1;
      continue;
    }
    sigs.add(sig);

    imported.push({
      id: `imp_${now.toString(36)}_${i}_${Math.random().toString(36).slice(2, 6)}`,
      date,
      kind,
      amount,
      currency: 'USD',
      amountUsd: amount,
      folderId: guessFolderId(merchant, kind, folders),
      merchant,
      note: 'Imported from CSV',
      paymentMethod: 'card',
      tags: ['csv-import'],
      createdAtMs: now + i,
    });
  }

  return { imported, skippedDuplicates, skippedInvalid };
}

export function exportTransactionsCsv(transactions: Transaction[], folders: Folder[]): string {
  const folderMap = new Map(folders.map((f) => [f.id, f.name]));
  const esc = (v: string | number | undefined) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ['date', 'kind', 'folder', 'merchant', 'amount', 'currency', 'amount_usd', 'payment_method', 'gallons', 'odometer', 'tags', 'note'];
  const rows = [...transactions]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((t) => [
      t.date,
      t.kind,
      folderMap.get(t.folderId) ?? t.folderId,
      t.merchant,
      t.amount.toFixed(2),
      t.currency,
      t.amountUsd.toFixed(2),
      t.paymentMethod,
      t.gallons ?? '',
      t.odometer ?? '',
      t.tags.join('; '),
      t.note,
    ].map(esc).join(','));
  return [header.join(','), ...rows].join('\n');
}

export function computeMonthlySeries(
  transactions: Transaction[],
  anchorMonthKey: string,
  months = 6,
): Array<{ month: string; label: string; income: number; expense: number; net: number }> {
  const buckets = new Map<string, { income: number; expense: number }>();
  const keys: string[] = [];
  for (let i = months - 1; i >= 0; i -= 1) {
    const k = shiftMonthKey(anchorMonthKey, -i);
    keys.push(k);
    buckets.set(k, { income: 0, expense: 0 });
  }
  for (const tx of transactions) {
    const k = tx.date.slice(0, 7);
    const b = buckets.get(k);
    if (!b) continue;
    if (tx.kind === 'income') b.income += tx.amountUsd;
    else b.expense += tx.amountUsd;
  }
  return keys.map((k) => {
    const b = buckets.get(k)!;
    const income = Math.round(b.income * 100) / 100;
    const expense = Math.round(b.expense * 100) / 100;
    return {
      month: k,
      label: formatMonthLabel(k).split(' ')[0],
      income,
      expense,
      net: Math.round((income - expense) * 100) / 100,
    };
  });
}

export function computeMonthlyTotals(recurring: RecurringItem[]): {
  expenseMonthly: number;
  incomeMonthly: number;
  expenseYearly: number;
  incomeYearly: number;
} {
  let expenseMonthly = 0;
  let incomeMonthly = 0;
  for (const r of recurring) {
    if (!r.active) continue;
    const m = normalizeToMonthly(r.amount, r.cadence);
    if (r.kind === 'expense') expenseMonthly += m;
    else incomeMonthly += m;
  }
  return {
    expenseMonthly: Math.round(expenseMonthly * 100) / 100,
    incomeMonthly: Math.round(incomeMonthly * 100) / 100,
    expenseYearly: Math.round(expenseMonthly * 12 * 100) / 100,
    incomeYearly: Math.round(incomeMonthly * 12 * 100) / 100,
  };
}

export function computeWeekdayTotals(transactions: Transaction[]): Array<{ day: string; total: number; count: number }> {
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const buckets = names.map((day) => ({ day, total: 0, count: 0 }));
  for (const t of transactions) {
    if (t.kind !== 'expense') continue;
    const dt = new Date(`${t.date}T12:00:00`);
    if (Number.isNaN(dt.getTime())) continue;
    const idx = dt.getDay();
    buckets[idx].total += t.amountUsd;
    buckets[idx].count += 1;
  }
  // Order Mon–Sun
  return [...buckets.slice(1), buckets[0]].map((b) => ({ ...b, total: Math.round(b.total * 100) / 100 }));
}

export function computeTopMerchants(transactions: Transaction[], limit = 8): Array<{ merchant: string; total: number; count: number; avg: number }> {
  const map = new Map<string, { merchant: string; total: number; count: number }>();
  for (const t of transactions) {
    if (t.kind !== 'expense') continue;
    const key = t.merchant.trim().toLowerCase() || 'unknown';
    const cur = map.get(key) ?? { merchant: t.merchant.trim() || 'Unknown', total: 0, count: 0 };
    cur.total += t.amountUsd;
    cur.count += 1;
    map.set(key, cur);
  }
  return [...map.values()]
    .map((m) => ({ ...m, total: Math.round(m.total * 100) / 100, avg: Math.round((m.total / m.count) * 100) / 100 }))
    .sort((a, b) => b.total - a.total)
    .slice(0, limit);
}

export function computeStationLeaderboard(stats: GasFillUpStat[]): Array<{ station: string; avgPrice: number; visits: number; totalGallons: number; totalSpent: number }> {
  const map = new Map<string, { station: string; totalGal: number; totalSpent: number; visits: number }>();
  for (const g of stats) {
    const k = g.station.trim().toLowerCase();
    const cur = map.get(k) ?? { station: g.station.trim(), totalGal: 0, totalSpent: 0, visits: 0 };
    cur.totalGal += g.gallons;
    cur.totalSpent += g.totalUsd;
    cur.visits += 1;
    map.set(k, cur);
  }
  return [...map.values()]
    .map((s) => ({
      station: s.station,
      avgPrice: s.totalGal > 0 ? s.totalSpent / s.totalGal : 0,
      visits: s.visits,
      totalGallons: Math.round(s.totalGal * 100) / 100,
      totalSpent: Math.round(s.totalSpent * 100) / 100,
    }))
    .sort((a, b) => a.avgPrice - b.avgPrice);
}

export function computeDailyBurn(transactions: Transaction[], monthKey: string): { dailyAvg: number; projectedMonth: number; daysElapsed: number; daysInMonth: number } {
  const [y, m] = monthKey.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const today = new Date();
  const isCurrent = today.getFullYear() === y && today.getMonth() + 1 === m;
  const daysElapsed = isCurrent ? Math.max(1, today.getDate()) : daysInMonth;
  const expense = transactions
    .filter((t) => t.kind === 'expense' && t.date.startsWith(monthKey))
    .reduce((s, t) => s + t.amountUsd, 0);
  const dailyAvg = expense / daysElapsed;
  return {
    dailyAvg: Math.round(dailyAvg * 100) / 100,
    projectedMonth: Math.round(dailyAvg * daysInMonth * 100) / 100,
    daysElapsed,
    daysInMonth,
  };
}

export function exportPriceBookCsv(items: PriceBookItem[]): string {
  const esc = (v: string | number | undefined) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows: string[] = [['item', 'brand', 'category', 'compare_unit', 'date', 'store', 'price_paid', 'quantity', 'unit', 'unit_price'].join(',')];
  for (const item of items) {
    for (const o of item.observations) {
      rows.push([item.name, item.brand, item.category, item.compareUnit, o.date, o.store, o.price.toFixed(2), o.quantity, o.unit, o.unitPrice.toFixed(4)].map(esc).join(','));
    }
  }
  return rows.join('\n');
}

export function parseQuickReceiptText(raw: string, folders: Folder[]): Array<Omit<Transaction, 'id' | 'createdAtMs'>> {
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const today = todayIsoDate();
  const out: Array<Omit<Transaction, 'id' | 'createdAtMs'>> = [];
  for (const line of lines) {
    // e.g. "H-E-B 64.25", "Shell $38.40 2026-12-20", "+1850 Stipend"
    const dateMatch = line.match(/(\d{4}-\d{2}-\d{2})/);
    const date = dateMatch ? dateMatch[1] : today;
    const withoutDate = dateMatch ? line.replace(dateMatch[0], ' ') : line;
    const amtMatch = withoutDate.match(/([+-]?)\s*\$?\s*(\d+(?:\.\d{1,2})?)/);
    if (!amtMatch) continue;
    const isIncome = amtMatch[1] === '+';
    const amount = Number(amtMatch[2]);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const merchant = withoutDate.replace(amtMatch[0], ' ').replace(/\s+/g, ' ').trim() || 'Receipt entry';
    const kind: 'expense' | 'income' = isIncome ? 'income' : 'expense';
    out.push({
      date,
      kind,
      amount,
      currency: 'USD',
      amountUsd: amount,
      folderId: guessFolderId(merchant, kind, folders),
      merchant,
      note: 'Quick-added from text',
      paymentMethod: 'card',
      tags: ['quick-add'],
    });
  }
  return out;
}
