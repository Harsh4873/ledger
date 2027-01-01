import type { Entry, Folder, FuelGrade, Kind, PaymentMethod } from '../types';
import { daysBetween, makeDate } from './dates';
import { nameKey, tidyName, type FolderGuesser } from './folders';
import { readAmount, round2 } from './money';

/** Split a CSV file into cells. Quoted cells can hold commas, quotes and line breaks. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\ufeff/, '');
  const delimiter = findDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let wasQuoted = false;
  const endCell = () => {
    row.push(wasQuoted ? cell : cell.trim());
    cell = '';
    wasQuoted = false;
  };
  const endRow = () => {
    endCell();
    if (row.some((value) => value !== '')) rows.push(row);
    row = [];
  };
  for (let index = 0; index < text.length; index += 1) {
    const letter = text[index];
    if (quoted) {
      if (letter !== '"') cell += letter;
      else if (text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else quoted = false;
    } else if (letter === '"' && cell.trim() === '') {
      quoted = true;
      wasQuoted = true;
      cell = '';
    } else if (letter === delimiter) endCell();
    else if (letter === '\n') endRow();
    else if (letter === '\r') {
      if (text[index + 1] !== '\n') endRow();
    } else cell += letter;
  }
  if (cell !== '' || row.length > 0) endRow();
  return rows;
}

function findDelimiter(text: string): string {
  const lines = text.split(/\r\n|\n|\r/).filter((line) => line.trim()).slice(0, 12);
  let best = ',';
  let most = 0;
  for (const option of [',', ';', '\t', '|']) {
    const counts = lines.map((line) => line.replace(/"[^"]*"/g, '').split(option).length - 1);
    const lined = counts.filter((count) => count > 0).length;
    const score = lined * 10 + Math.min(...counts, 9);
    if (lined > 0 && score > most) {
      most = score;
      best = option;
    }
  }
  return best;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const fullYear = (raw: string) => (raw.length === 2 ? 2000 + Number(raw) : Number(raw));

export type DateOrder = 'month' | 'day';

/** Read the date styles banks use. `order` settles 04/05/2026, which could be April 5 or May 4. */
export function readDate(raw: string, order: DateOrder = 'month'): string | null {
  const text = raw.trim().replace(/[T ]\d{1,2}:\d{2}.*$/, '').trim();
  let match = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (match) return makeDate(Number(match[1]), Number(match[2]), Number(match[3]));
  match = text.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (match) return makeDate(Number(match[1]), Number(match[2]), Number(match[3]));
  match = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/);
  if (match) {
    const [first, second] = [Number(match[1]), Number(match[2])];
    return order === 'day' ? makeDate(fullYear(match[3]), second, first) : makeDate(fullYear(match[3]), first, second);
  }
  match = text.match(/^(?:[a-z]{3,9},?\s+)?([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{2}|\d{4})$/i);
  if (match) return makeDate(fullYear(match[3]), MONTHS.indexOf(match[1].slice(0, 3).toLowerCase()) + 1, Number(match[2]));
  match = text.match(/^(?:[a-z]{3,9},?\s+)?(\d{1,2})[-\s]([a-z]{3,9})\.?,?[-\s](\d{2}|\d{4})$/i);
  if (match) return makeDate(fullYear(match[3]), MONTHS.indexOf(match[2].slice(0, 3).toLowerCase()) + 1, Number(match[1]));
  return null;
}

export interface Columns {
  /** Rows before the first entry: the header, and anything the bank prints above it. */
  skip: number;
  headers: string[];
  date: number;
  name: number;
  /** One amount column, or -1 when money in and out have their own. */
  amount: number;
  out: number;
  in: number;
  /** A column that says whether a row is a purchase, a payment, a debit and so on. */
  type: number;
}

const DATE_HEADER = /\b(?:date|posted|when)\b/i;
const NAME_HEADER = /\b(?:merchant|description|payee|name|memo|details?|narrative|transaction)\b/i;
const OUT_HEADER = /\b(?:debits?|withdrawals?|outflow|money out|paid out|spent|charges?)\b/i;
const IN_HEADER = /\b(?:credits?|deposits?|inflow|money in|paid in|received)\b/i;
const AMOUNT_HEADER = /\b(?:amount|usd|total|sum)\b|\bvalue\b(?!\s+date)/i;
const TYPE_HEADER = /^(?:.*\s)?(?:type|kind|debit\/credit|credit\/debit|dr\/cr|indicator)$/i;

const firstMatch = (headers: string[], pattern: RegExp, taken: number[] = []) =>
  headers.findIndex((header, index) => !taken.includes(index) && pattern.test(header));

/** Work out which column is which, from the header if there is one and from the cells if there isn't. */
export function findColumns(rows: readonly string[][]): Columns | null {
  for (let index = 0; index < Math.min(rows.length, 25); index += 1) {
    const headers = rows[index].map((cell) => cell.replace(/[_\s]+/g, ' ').trim());
    if (headers.some((cell) => readAmount(cell) !== null || readDate(cell) !== null)) continue;
    const date = firstMatch(headers, DATE_HEADER);
    if (date < 0) continue;
    const type = firstMatch(headers, TYPE_HEADER, [date]);
    const amount = firstMatch(headers, AMOUNT_HEADER, [date, type]);
    const out = firstMatch(headers, OUT_HEADER, [date, type, amount]);
    const inn = firstMatch(headers, IN_HEADER, [date, type, amount, out]);
    if (amount < 0 && out < 0 && inn < 0) continue;
    const taken = [date, type, amount, out, inn];
    const best = [/\b(?:merchant|payee|description)\b/i, NAME_HEADER].map((pattern) => firstMatch(headers, pattern, taken)).find((found) => found >= 0);
    // A plain amount column wins, because a balance-style "Credit" can sit beside it.
    return amount >= 0
      ? { skip: index + 1, headers, date, name: best ?? -1, amount, out: -1, in: -1, type }
      : { skip: index + 1, headers, date, name: best ?? -1, amount: -1, out, in: inn, type };
  }
  return columnsFromCells(rows);
}

function columnsFromCells(rows: readonly string[][]): Columns | null {
  const sample = rows.slice(0, 40);
  const width = Math.max(0, ...sample.map((row) => row.length));
  const count = (test: (cell: string) => boolean) =>
    Array.from({ length: width }, (_, column) => sample.filter((row) => test(row[column] ?? '')).length);
  const isDay = (cell: string) => readDate(cell) !== null || readDate(cell, 'day') !== null;
  const dates = count(isDay);
  const date = dates.findIndex((hits) => hits >= sample.length * 0.6 && hits > 0);
  if (date < 0) return null;
  const amounts = count((cell) => readAmount(cell) !== null && !isDay(cell));
  const amount = amounts.findIndex((hits, column) => column !== date && hits >= sample.length * 0.6 && hits > 0);
  if (amount < 0) return null;
  const letters = Array.from({ length: width }, (_, column) => (column === date || column === amount
    ? -1
    : sample.reduce((total, row) => total + (row[column] ?? '').replace(/[^a-z]/gi, '').length, 0)));
  const name = letters.indexOf(Math.max(...letters));
  const headers = Array.from({ length: width }, (_, column) => `Column ${column + 1}`);
  return { skip: 0, headers, date, name: letters[name] > 0 ? name : -1, amount, out: -1, in: -1, type: -1 };
}

export function findDateOrder(rows: readonly string[][], columns: Columns): DateOrder {
  let day = false;
  for (const row of rows.slice(columns.skip)) {
    const match = (row[columns.date] ?? '').trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/);
    if (!match) continue;
    if (Number(match[2]) > 12) return 'month';
    if (Number(match[1]) > 12) day = true;
  }
  return day ? 'day' : 'month';
}

const OUT_WORD = /\b(?:debit|dr|sale|purchase|withdrawal|charge|fee|expense|spent|pos|check)\b/i;
const IN_WORD = /\b(?:credit|cr|deposit|refund|return|income|interest|received|payment)\b/i;

/**
 * Whether a plus means spent. Most rows on any statement are purchases, so the more common sign is
 * the spending one. Checking accounts usually use a minus for it and many credit cards use a plus.
 */
export function findPlusMeans(rows: readonly string[][], columns: Columns): 'spent' | 'in' {
  let plus = 0;
  let minus = 0;
  for (const row of rows.slice(columns.skip)) {
    const value = readAmount(row[columns.amount] ?? '');
    if (value === null || value === 0) continue;
    if (value > 0) plus += 1;
    else minus += 1;
  }
  return plus > minus ? 'spent' : 'in';
}

const CARD_PAYMENT = /\bpayment\b.*\bthank you\b|\bthank you\b.*\bpayment\b|\bautopay\b|\bauto ?pay(?:ment)?\b|\b(?:mobile|electronic|internet|e-?) ?(?:payment|pymt|pmt)\b|\bpayment (?:received|posted)\b|\b(?:credit card|card|crd|cc)\b.*\b(?:payment|pymt|pmt|epay|autopay|online payment)\b|\be-?pay(?:ment)?\b|\b(?:online|internal|account|acct|savings) (?:transfer|xfer)\b|\btransfer (?:to|from)\b|\bxfer\b|\bbalance transfer\b/i;

/** Moving money between accounts isn't spending, and the purchases are already on the card's own statement. */
export const looksLikeTransfer = (name: string) => CARD_PAYMENT.test(name);

export type RowState =
  | 'new'
  /** The same date, name and amount is already saved. */
  | 'have'
  /** Something close is already saved: the same amount within three days. */
  | 'maybe'
  /** A card payment or a transfer between accounts. */
  | 'transfer'
  /** The date or the amount couldn't be read. */
  | 'problem';

export interface StatementRow {
  line: number;
  state: RowState;
  problem?: 'date' | 'amount';
  /** The saved entry it looks like. */
  match?: Entry;
  date: string;
  name: string;
  kind: Kind;
  amount: number;
  currency: string;
  amountUsd: number;
  folderId: string;
  folderWhy: 'past' | 'words' | 'none' | 'file';
  note: string;
  tags: string[];
  paymentMethod?: PaymentMethod;
  gallons?: number;
  odometer?: number;
  fuelGrade?: FuelGrade;
  partialFill?: boolean;
  skippedFill?: boolean;
  billId?: string;
  fxRateSnapshot?: number;
}

export interface ReadOptions {
  columns: Columns;
  order: DateOrder;
  plusMeans: 'spent' | 'in';
}

const sameWord = (a: string, b: string) => {
  const words = new Set(nameKey(a).split(' ').filter((word) => word.length >= 3));
  return nameKey(b).split(' ').some((word) => words.has(word));
};

const METHODS = new Set(['card', 'debit', 'cash', 'zelle', 'venmo', 'ach', 'other']);
const GRADES = new Set(['87', '89', '93', 'ev']);

/** Read every row, sort out what it is, and say which ones are already saved. Nothing is saved here. */
export function readStatement(
  rows: readonly string[][],
  options: ReadOptions,
  existing: readonly Entry[],
  folders: readonly Folder[],
  guess: FolderGuesser,
): StatementRow[] {
  const { columns } = options;
  const own = ownColumns(columns.headers);
  /** How each place is already written here, so one shop doesn't end up under two names. */
  const spelled = new Map<string, Entry>();
  const bySignature = new Map<string, Entry[]>();
  const byAmount = new Map<string, Entry[]>();
  const push = (map: Map<string, Entry[]>, key: string, entry: Entry) => {
    const list = map.get(key);
    if (list) list.push(entry);
    else map.set(key, [entry]);
  };
  const signature = (date: string, kind: Kind, amount: number, name: string) => `${date}|${kind}|${amount.toFixed(2)}|${nameKey(name)}`;
  for (const entry of existing) {
    push(bySignature, signature(entry.date, entry.kind, entry.amountUsd, entry.merchant), entry);
    push(byAmount, `${entry.kind}|${entry.amountUsd.toFixed(2)}`, entry);
    const key = nameKey(entry.merchant);
    if (key && (spelled.get(key)?.date ?? '') <= entry.date) spelled.set(key, entry);
  }
  // A saved entry can only explain one row, so two identical bus fares on one day both survive.
  const used = new Set<string>();

  return rows.slice(columns.skip).map((row, index) => {
    const cell = (column: number) => (column >= 0 ? row[column] ?? '' : '');
    const name = (cell(columns.name) || 'No name').replace(/\s+/g, ' ').trim();
    const date = readDate(cell(columns.date), options.order);
    let signed: number | null;
    if (columns.amount >= 0) {
      const value = readAmount(cell(columns.amount));
      const type = cell(columns.type);
      if (value === null) signed = null;
      else if (own) signed = /income/i.test(cell(own.kind)) ? Math.abs(value) : -Math.abs(value);
      else if (value > 0 && columns.type >= 0 && options.plusMeans === 'spent' && IN_WORD.test(type) && !OUT_WORD.test(type)) signed = value;
      else signed = options.plusMeans === 'spent' ? -value : value;
    } else {
      const out = readAmount(cell(columns.out));
      const inn = readAmount(cell(columns.in));
      signed = inn !== null && inn !== 0 ? inn : out !== null && out !== 0 ? -out : null;
    }
    const kind: Kind = signed !== null && signed > 0 ? 'income' : 'expense';
    const amount = round2(Math.abs(signed ?? 0));
    const base: StatementRow = {
      line: columns.skip + index + 1,
      state: 'new', date: date ?? '', name: own ? name : spelled.get(nameKey(name))?.merchant ?? tidyName(name), kind, amount, currency: 'USD', amountUsd: amount,
      folderId: '', folderWhy: 'none', note: '', tags: [],
    };
    if (own) {
      const currency = cell(own.currency).toUpperCase();
      const dollars = readAmount(cell(own.dollars));
      if (/^[A-Z]{3}$/.test(currency)) base.currency = currency;
      if (dollars !== null) base.amountUsd = round2(Math.abs(dollars));
      base.note = cell(own.note);
      base.tags = cell(own.tags).split(';').map((tag) => tag.trim()).filter(Boolean);
      const method = cell(own.method);
      if (METHODS.has(method)) base.paymentMethod = method as PaymentMethod;
      const gallons = readAmount(cell(own.gallons));
      const odometer = readAmount(cell(own.odometer));
      if (gallons) base.gallons = gallons;
      if (odometer) base.odometer = odometer;
      const grade = cell(own.grade);
      if (GRADES.has(grade)) base.fuelGrade = grade as FuelGrade;
      if (own.partial >= 0 && /^(?:yes|true|1)$/i.test(cell(own.partial).trim())) base.partialFill = true;
      if (own.skipped >= 0 && /^(?:yes|true|1)$/i.test(cell(own.skipped).trim())) base.skippedFill = true;
      if (own.bill >= 0 && cell(own.bill).trim()) base.billId = cell(own.bill).trim();
      if (own.fx >= 0) {
        const fx = readAmount(cell(own.fx));
        if (fx && fx > 0) base.fxRateSnapshot = fx;
      }
    }
    const named = own ? folders.find((folder) => folder.kind === kind && folder.name.toLowerCase() === cell(own.folder).toLowerCase()) : undefined;
    if (named) {
      base.folderId = named.id;
      base.folderWhy = 'file';
    } else {
      const found = guess(name, kind);
      base.folderId = found.folderId;
      base.folderWhy = found.why;
    }
    if (!date) return { ...base, state: 'problem', problem: 'date' };
    if (!amount) return { ...base, state: 'problem', problem: 'amount' };

    const same = bySignature.get(signature(date, kind, base.amountUsd, name))?.find((entry) => !used.has(entry.id));
    if (same) {
      used.add(same.id);
      return { ...base, state: 'have', match: same };
    }
    if (!own && looksLikeTransfer(name)) return { ...base, state: 'transfer' };
    const close = byAmount.get(`${kind}|${base.amountUsd.toFixed(2)}`)?.find((entry) =>
      !used.has(entry.id) && Math.abs(daysBetween(entry.date, date)) <= 3 && sameWord(entry.merchant, name));
    if (close) {
      used.add(close.id);
      return { ...base, state: 'maybe', match: close };
    }
    return base;
  });
}

const OWN = ['date', 'kind', 'folder', 'merchant', 'amount', 'currency', 'amount_usd', 'payment_method', 'gallons', 'odometer', 'tags', 'note'] as const;

/** Column positions when the file came from this app's own export, so nothing is lost on the way back in. */
function ownColumns(headers: readonly string[]) {
  const names = headers.map((header) => header.toLowerCase().replace(/\s+/g, '_'));
  if (!OWN.every((name) => names.includes(name))) return null;
  const at = (name: string) => names.indexOf(name);
  return {
    kind: at('kind'), folder: at('folder'), currency: at('currency'), dollars: at('amount_usd'), method: at('payment_method'),
    gallons: at('gallons'), odometer: at('odometer'), grade: at('fuel_grade'), tags: at('tags'), note: at('note'),
    partial: at('partial_fill'), skipped: at('skipped_fill'), bill: at('bill_id'), fx: at('fx_rate'),
  };
}

/** Text that starts like a formula would run in a spreadsheet, so it gets a leading apostrophe. */
function csvCell(value: string | number | undefined): string {
  let text = String(value ?? '');
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const toCsv = (rows: ReadonlyArray<ReadonlyArray<string | number | undefined>>) =>
  `${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;

export function entriesCsv(entries: readonly Entry[], folders: readonly Folder[]): string {
  const names = new Map(folders.map((folder) => [folder.id, folder.name]));
  return toCsv([
    [...OWN, 'fuel_grade', 'partial_fill', 'skipped_fill', 'bill_id', 'fx_rate'],
    ...[...entries].sort((a, b) => b.date.localeCompare(a.date) || b.createdAtMs - a.createdAtMs).map((entry) => [
      entry.date, entry.kind, names.get(entry.folderId) ?? '', entry.merchant, entry.amount.toFixed(2), entry.currency,
      entry.amountUsd.toFixed(2), entry.paymentMethod, entry.gallons, entry.odometer, entry.tags.join('; '), entry.note, entry.fuelGrade,
      entry.partialFill ? 'yes' : '', entry.skippedFill ? 'yes' : '', entry.billId, entry.fxRateSnapshot,
    ]),
  ]);
}
