import { describe, expect, it } from 'vitest';
import type { Entry } from '../types';
import { entriesCsv, findColumns, findDateOrder, findPlusMeans, looksLikeTransfer, parseCsv, readDate, readStatement, toCsv } from './csv';
import { makeFolderGuesser, nameKey, tidyName } from './folders';
import { readPaste } from './paste';
import { entry, folders } from './test-data';

const read = (csv: string, existing: Entry[] = []) => {
  const rows = parseCsv(csv);
  const columns = findColumns(rows)!;
  return readStatement(rows, { columns, order: findDateOrder(rows, columns), plusMeans: findPlusMeans(rows, columns) }, existing, folders, makeFolderGuesser(existing, folders));
};
const short = (rows: ReturnType<typeof read>) => rows.map((row) => [row.name, row.kind, row.amount, row.state]);

describe('CSV files', () => {
  it('keeps commas, quotes and line breaks inside a quoted cell', () => {
    expect(parseCsv('a,b\r\n"one, two","say ""hi""\nthere"\r\n\r\n3,4')).toEqual([['a', 'b'], ['one, two', 'say "hi"\nthere'], ['3', '4']]);
  });

  it('copes with semicolons, tabs, a byte order mark and a stray quote', () => {
    expect(parseCsv('\ufeffDate;Amount\n2026-12-01;12,50')).toEqual([['Date', 'Amount'], ['2026-12-01', '12,50']]);
    expect(parseCsv('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('a,b\n5" pipe,2')).toEqual([['a', 'b'], ['5" pipe', '2']]);
  });

  it.each([
    ['12/05/2026', '2026-12-05'], ['12/5/26', '2026-12-05'], ['2026-12-05T10:00:00Z', '2026-12-05'], ['20261205', '2026-12-05'],
    ['Dec 5, 2026', '2026-12-05'], ['5 Dec 2026', '2026-12-05'], ['Sat, Dec 5, 2026', '2026-12-05'], ['05-Dec-2026', '2026-12-05'], ['2026/12/05', '2026-12-05'],
  ])('reads the date %s', (text, date) => {
    expect(readDate(text)).toBe(date);
  });

  it('does not invent dates', () => {
    for (const text of ['13/45/2026', 'Balance', '', '12345678901']) expect(readDate(text)).toBeNull();
    expect(readDate('25/12/2026', 'day')).toBe('2026-12-25');
  });
});

describe('statements', () => {
  it('reads a card statement that lists purchases as plus', () => {
    expect(short(read('Trans. Date,Description,Amount\n12/05/2026,CORNER MARKET,64.25\n12/06/2026,TACO STAND,9.10\n12/07/2026,INTERNET PAYMENT - THANK YOU,-300.00'))).toEqual([
      ['Corner Market', 'expense', 64.25, 'new'], ['Taco Stand', 'expense', 9.1, 'new'], ['Internet Payment - Thank You', 'income', 300, 'transfer'],
    ]);
  });

  it('reads a checking statement that lists purchases as minus', () => {
    expect(short(read('Date,Description,Amount\n2026-12-05,Corner Market,-64.25\n2026-12-06,Taco Stand,(9.10)\n2026-12-07,Paycheck,1200'))).toEqual([
      ['Corner Market', 'expense', 64.25, 'new'], ['Taco Stand', 'expense', 9.1, 'new'], ['Paycheck', 'income', 1200, 'new'],
    ]);
  });

  it('reads separate columns for money out and money in, under a few lines from the bank', () => {
    const rows = read('Account,1234\nStatement period,December\nPosting Date,Details,Withdrawals,Deposits,Balance\n12/05/2026,Corner Market,64.25,,900\n12/06/2026,Paycheck,,"1,200.00",2100');
    expect(short(rows)).toEqual([['Corner Market', 'expense', 64.25, 'new'], ['Paycheck', 'income', 1200, 'new']]);
    expect(rows[0].line).toBe(4);
  });

  it('works without a header and with the day first', () => {
    const rows = read('25/12/2026,"CORNER MARKET, MAIN ST",-12.00\n04/12/2026,Bus,-2.50');
    expect(rows.map((row) => row.date)).toEqual(['2026-12-25', '2026-12-04']);
    expect(rows[0].name).toBe('Corner Market, Main St');
  });

  it('keeps two identical purchases from one day, and knows which are already saved', () => {
    const csv = 'Date,Description,Amount\n2026-12-05,Bus fare,-2.50\n2026-12-05,Bus fare,-2.50\n2026-12-06,Bus fare,-2.50';
    expect(read(csv).map((row) => row.state)).toEqual(['new', 'new', 'new']);
    expect(read(csv, [entry({ date: '2026-12-05', merchant: 'Bus Fare', amount: 2.5 })]).map((row) => row.state)).toEqual(['have', 'new', 'new']);
  });

  it('points out an entry typed in by hand a couple of days earlier', () => {
    const typed = entry({ date: '2026-12-04', merchant: 'Tacos with friends', amount: 23.4 });
    const [row] = read('Date,Description,Amount\n2026-12-06,TST* TACOS AND MORE 1182,-23.40', [typed]);
    expect(row).toMatchObject({ state: 'maybe', match: typed });
  });

  it('says which rows it could not read', () => {
    const rows = read('Date,Description,Amount\n2026-12-05,Corner Market,-5\npending,Taco Stand,-9\n2026-12-07,Statement note,');
    expect(rows.map((row) => row.problem)).toEqual([undefined, 'date', 'amount']);
  });

  it('knows a card payment from a payment for something', () => {
    for (const name of ['PAYMENT THANK YOU - WEB', 'AUTOPAY 1234', 'Online Transfer to Savings', 'CARD SERVICES EPAY', 'Credit card payment']) expect(looksLikeTransfer(name)).toBe(true);
    for (const name of ['Corner Market', 'Rent payment', 'Payless Shoes', 'Transferware Pottery']) expect(looksLikeTransfer(name)).toBe(false);
  });

  it('reads its own export back without losing anything', () => {
    const saved = [
      entry({ merchant: 'Route 9 Fuel', folderId: 'f_gas', gallons: 11.2, odometer: 48210, fuelGrade: '87', note: 'Full, "top" off', tags: ['road trip', 'car'], paymentMethod: 'cash', amount: 33.6 }),
      entry({ merchant: 'Paycheck', kind: 'income', folderId: 'i_internship', amount: 1200 }),
      entry({ merchant: 'Market in Pune', currency: 'INR', amount: 2500, amountUsd: 29.41 }),
    ];
    const rows = read(entriesCsv(saved, folders));
    const fuel = rows.find((row) => row.name === 'Route 9 Fuel')!;
    expect(fuel).toMatchObject({ folderId: 'f_gas', gallons: 11.2, odometer: 48210, fuelGrade: '87', note: 'Full, "top" off', tags: ['road trip', 'car'], paymentMethod: 'cash', kind: 'expense' });
    expect(rows.find((row) => row.name === 'Paycheck')).toMatchObject({ kind: 'income', folderId: 'i_internship' });
    expect(rows.find((row) => row.currency === 'INR')).toMatchObject({ amount: 2500, amountUsd: 29.41 });
  });

  it('does not write a cell a spreadsheet would run as a formula', () => {
    expect(toCsv([['=SUM(A1)', '-5', 5, -5]])).toBe("'=SUM(A1),'-5,5,-5\r\n");
  });
});

describe('choosing a folder', () => {
  it('sees through what banks add to a name', () => {
    expect(nameKey('SQ *BLUE DOOR CAFE 0042')).toBe(nameKey('Blue Door Café'));
    expect(nameKey('CHECKCARD 1205 BLUE DOOR CAFE')).toBe('blue door cafe');
    expect(nameKey('7-Eleven')).toBe('7 eleven');
  });

  it('goes where the last one went, before any word in the name', () => {
    const guess = makeFolderGuesser([
      entry({ merchant: 'Corner Market', folderId: 'f_restaurants', date: '2026-12-01' }), entry({ merchant: 'Corner Market', folderId: 'f_groceries', date: '2026-11-01' }),
    ], folders);
    expect(guess('CORNER MARKET #12', 'expense')).toEqual({ folderId: 'f_restaurants', why: 'past' });
    expect(guess('Corner Market Downtown', 'expense').why).toBe('past');
  });

  it('knows fuel at a warehouse store is not groceries', () => {
    const guess = makeFolderGuesser([entry({ merchant: 'Costco', folderId: 'f_groceries' })], folders);
    expect(guess('COSTCO WHSE #0123', 'expense').folderId).toBe('f_groceries');
    expect(guess('COSTCO GAS #0123', 'expense').folderId).toBe('f_gas');
  });

  it('falls back without pointing at a folder that is hidden or gone', () => {
    const open = folders.filter((folder) => folder.id !== 'f_gas').map((folder) => (folder.id === 'f_shopping' ? { ...folder, hidden: true } : folder));
    const guess = makeFolderGuesser([], open);
    expect(open.find((folder) => folder.id === guess('Shell', 'expense').folderId)?.hidden).toBeFalsy();
    expect(guess('Zzz', 'income').folderId).toBe('i_other');
  });
});

describe('tidying names from a bank', () => {
  it.each([
    ['CORNER MARKET #0042', 'Corner Market'],
    ['ON THE CORNER 12', 'On the Corner'],
    ['PURCHASE AUTHORIZED ON 12/05 ON THE CORNER', 'The Corner'],
    ['CREDIT TREE BANK', 'Credit Tree Bank'],
    ['RECURRING PHONE PLAN', 'Phone Plan'],
    ['SQ *BLUE DOOR CAFE 0042', 'Blue Door Cafe'],
    ['POS PURCHASE 1234 GREEN VALLEY FOODS', 'Green Valley Foods'],
    ['7-ELEVEN 34521', '7-Eleven'],
    ["ALDO'S PIZZA AND SUBS", 'Aldo\'s Pizza and Subs'],
    ['BLUE DOOR CAFE DAYTON OH', 'Blue Door Cafe Dayton OH'],
    ['BP#9876543', 'BP'],
    ['MCALLISTER BOOKS', 'McAllister Books'],
    ['MAPLE ST BAKERY', 'Maple St Bakery'],
    ['USPS PO 1234567890', 'USPS Po'],
    ['CAFÉ OLÉ 12', 'Café Olé'],
    ['Corner Market', 'Corner Market'],
    ['iTunes Store', 'iTunes Store'],
    ['Web Shop US*2K4L5TT03', 'Web Shop US'],
    ['*', '*'],
    ['0042', '0042'],
  ])('%s becomes %s', (raw, tidy) => {
    expect(tidyName(raw)).toBe(tidy);
    expect(nameKey(tidyName(raw))).toBe(nameKey(raw));
  });

  it('writes a place the way it is already written here', () => {
    const rows = parseCsv('Date,Description,Amount\n12/02/2026,ZIGZAG HALL 0042,-9\n12/02/2026,NEW PLACE 77,-8\n');
    const columns = findColumns(rows)!;
    const saved = [entry({ merchant: 'ZigZag', date: '2026-10-01' }), entry({ merchant: 'zigzag HALL', date: '2026-10-02' }), entry({ merchant: 'ZigZag Hall', date: '2026-11-02' })];
    const read = readStatement(rows, { columns, order: 'month', plusMeans: 'in' }, saved, folders, makeFolderGuesser(saved, folders));
    expect(read.map((row) => row.name)).toEqual(['ZigZag Hall', 'New Place']);
  });
});

describe('pasting a list', () => {
  it('doesn’t take part of a word for a month', () => {
    expect(readPaste('Corner Market 10 Dec 1\nMayor 12\nDecor 8.50\nSeptic tank 40\n5 Mar Tolls 3', '2026-12-18').found.map((line) => [line.name, line.amount, line.date])).toEqual([
      ['Corner Market', 10, '2026-12-01'], ['Mayor', 12, '2026-12-18'], ['Decor', 8.5, '2026-12-18'], ['Septic tank', 40, '2026-12-18'], ['Tolls', 3, '2026-03-05'],
    ]);
  });

  const now = '2026-12-25';
  const one = (text: string) => {
    const [line] = readPaste(text, now).found;
    return line && [line.name, line.amount, line.kind, line.date];
  };

  it.each([
    ['7-Eleven $4.50', ['7-Eleven', 4.5, 'expense', now]],
    ['Rent $1,850.00', ['Rent', 1850, 'expense', now]],
    ['Corner Market 64.25 2026-12-20', ['Corner Market', 64.25, 'expense', '2026-12-20']],
    ['+1850 Paycheck Dec 1', ['Paycheck', 1850, 'income', '2026-12-01']],
    ['12/20 Tacos: 12', ['Tacos', 12, 'expense', '2026-12-20']],
    ['- Coffee 4.75 yesterday', ['Coffee', 4.75, 'expense', '2026-12-24']],
    ['2 burgers 18.40', ['2 burgers', 18.4, 'expense', now]],
    ['1/2 gallon milk 3.29', ['1/2 gallon milk', 3.29, 'expense', now]],
    ['Dec 30 Fireworks 20', ['Fireworks', 20, 'expense', '2026-12-30']],
  ] as const)('reads "%s"', (text, expected) => {
    expect(one(text)).toEqual(expected);
  });

  it('means last year when the date has not come around yet', () => {
    expect(readPaste('12/30 Fireworks 20', '2027-01-02').found[0].date).toBe('2026-12-30');
  });

  it('uses a date on its own line for the lines under it, and picks up tags', () => {
    const { found, missed } = readPaste('Dec 20\nCabin 96 #trip\nKayak 38 #trip #lake\n\nyesterday\nGroceries 12.10\nThank you!', now);
    expect(found.map((line) => [line.name, line.date, line.tags])).toEqual([
      ['Cabin', '2026-12-20', ['trip']], ['Kayak', '2026-12-20', ['trip', 'lake']], ['Groceries', '2026-12-24', []],
    ]);
    expect(missed).toEqual(['Thank you!']);
  });
});
