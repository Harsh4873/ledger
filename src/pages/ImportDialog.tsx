import { useMemo, useState } from 'react';
import { newId, put, useApp } from '../context';
import { readText } from '../data/files';
import { matchPayments } from '../lib/bills';
import { findColumns, findDateOrder, findPlusMeans, parseCsv, readStatement, type Columns, type DateOrder, type StatementRow } from '../lib/csv';
import { dateLabel } from '../lib/dates';
import { nameKey } from '../lib/folders';
import { money, plural } from '../lib/money';
import type { Entry } from '../types';
import { Dialog } from '../ui/Dialog';
import { CheckField, Choice, FolderSelect, SelectField } from '../ui/fields';

interface Loaded {
  name: string;
  rows: string[][];
}

interface Reading {
  columns: Columns;
  order: DateOrder;
  plusMeans: 'spent' | 'in';
}

const GROUPS: Array<{ state: StatementRow['state']; title: (count: number) => string; note?: string }> = [
  { state: 'maybe', title: (count) => `Might already be here (${count})`, note: 'An entry with the same amount was saved within three days. Tick the ones that are new.' },
  { state: 'new', title: (count) => `New (${count})` },
  { state: 'transfer', title: (count) => `Card payments and transfers (${count})`, note: 'Left out, because moving money between your own accounts isn’t spending. Tick any that are.' },
  { state: 'have', title: (count) => `Already saved (${count})` },
];

const SHOWN = 150;

const rowKey = (row: StatementRow) => `${row.kind}:${nameKey(row.name)}`;

export function ImportDialog({ onClose }: { onClose: () => void }) {
  const { view, guess, save, now, folderOf } = useApp();
  const [file, setFile] = useState<Loaded | null>(null);
  const [reading, setReading] = useState<Reading | null>(null);
  const [error, setError] = useState('');
  const [ticks, setTicks] = useState<Record<number, boolean>>({});
  const [folders, setFolders] = useState<Record<string, string>>({});
  const [showAll, setShowAll] = useState<Record<string, boolean>>({});

  async function load(picked: File) {
    setError('');
    const rows = parseCsv(await readText(picked));
    const columns = findColumns(rows);
    if (!columns) {
      setError(/\.(?:xlsx?|numbers|pdf)$/i.test(picked.name)
        ? 'That is a spreadsheet or a PDF. Choose CSV when you download it from your bank.'
        : 'No dates and amounts were found in that file. Check that it is the CSV from your bank.');
      return;
    }
    setFile({ name: picked.name, rows });
    setReading({ columns, order: findDateOrder(rows, columns), plusMeans: findPlusMeans(rows, columns) });
    setTicks({});
    setFolders({});
  }

  const rows = useMemo(
    () => (file && reading ? readStatement(file.rows, reading, view.entries, view.folders, guess) : []),
    [file, reading, view.entries, view.folders, guess],
  );
  const isTicked = (row: StatementRow) => ticks[row.line] ?? row.state === 'new';
  const folderFor = (row: StatementRow) => folders[rowKey(row)] ?? row.folderId;
  const chosen = rows.filter((row) => row.state !== 'problem' && isTicked(row));
  const unread = rows.filter((row) => row.state === 'problem');

  function add() {
    if (chosen.length === 0) return;
    const at = Date.now();
    const entries = chosen.map((row, index): Entry => ({
      id: newId('tx'),
      date: row.date,
      kind: row.kind,
      amount: row.amount,
      currency: row.currency,
      amountUsd: row.amountUsd,
      ...(row.fxRateSnapshot ? { fxRateSnapshot: row.fxRateSnapshot } : row.currency !== 'USD' && row.amountUsd > 0 ? { fxRateSnapshot: Number((row.amount / row.amountUsd).toPrecision(8)) } : {}),
      folderId: folderFor(row),
      merchant: row.name,
      note: row.note,
      paymentMethod: row.paymentMethod ?? (row.kind === 'income' ? 'ach' : view.settings.paymentMethod ?? 'card'),
      tags: row.tags,
      ...(row.gallons ? { gallons: row.gallons } : {}),
      ...(row.odometer ? { odometer: row.odometer } : {}),
      ...(row.fuelGrade ? { fuelGrade: row.fuelGrade } : {}),
      ...(row.partialFill ? { partialFill: true } : {}),
      ...(row.skippedFill ? { skippedFill: true } : {}),
      ...(row.billId ? { billId: row.billId } : {}),
      createdAtMs: at + chosen.length - index,
    }));
    const matched = matchPayments(entries, view.bills);
    const paid = matched.bills.map((bill) => bill.name);
    save(
      [...matched.entries.map((entry) => put('transactions', entry)), ...matched.bills.map((bill) => put('recurring', bill))],
      `Added ${plural(entries.length, 'entry', 'entries')}${paid.length ? `. Marked paid: ${paid.join(', ')}` : ''}`,
    );
    onClose();
  }

  const setColumn = (name: 'date' | 'name' | 'amount' | 'out' | 'in') => (value: string) =>
    setReading((current) => current && { ...current, columns: { ...current.columns, [name]: Number(value) } });
  const headers = reading?.columns.headers ?? [];
  const width = Math.max(headers.length, ...(file?.rows.slice(0, 50).map((row) => row.length) ?? [0]));
  const columnNames = Array.from({ length: width }, (_, index) => headers[index]?.trim() || `Column ${index + 1}`);
  const oneColumn = (reading?.columns.amount ?? -1) >= 0;
  const picker = (label: string, name: 'date' | 'name' | 'amount' | 'out' | 'in', none?: string) => (
    <SelectField label={label} value={String(reading!.columns[name])} onChange={setColumn(name)} wrap="grow">
      {none && <option value="-1">{none}</option>}
      {columnNames.map((text, index) => <option key={index} value={index}>{text}</option>)}
    </SelectField>
  );

  return (
    <Dialog
      title="Import a bank statement"
      wide
      onClose={onClose}
      onSubmit={add}
      dirty={Boolean(file)}
      actions={file ? (
        <>
          <button type="button" className="btn" onClick={() => setFile(null)}>Choose another file</button>
          <button type="submit" className="btn btn-primary push" disabled={chosen.length === 0}>Add {plural(chosen.length, 'entry', 'entries')}</button>
        </>
      ) : undefined}
    >
      {!file || !reading ? (
        <>
          <p>Most banks and cards have a download or export button on the page that lists your transactions. Choose CSV as the format.</p>
          <label className="drop">
            <input type="file" accept=".csv,.tsv,.txt,text/csv" onChange={(event) => { const input = event.target; if (input.files?.[0]) void load(input.files[0]); input.value = ''; }} />
            <strong>Choose a CSV file</strong>
            <span>It is read on this device and isn’t sent anywhere. You can check every row before anything is saved.</span>
          </label>
          {error && <p className="field-error" role="alert">{error}</p>}
          <p className="quiet">A CSV downloaded from Ledger works too, with its folders, notes and tags.</p>
        </>
      ) : (
        <>
          <details className="more">
            <summary>How the file was read<span className="quiet">, {file.name}</span></summary>
            <div className="field-row">
              {picker('Date', 'date')}
              {picker('Name', 'name')}
            </div>
            <div className="field-row">
              {picker('Amount', 'amount', 'Two columns, out and in')}
              {!oneColumn && picker('Money out', 'out', 'None')}
              {!oneColumn && picker('Money in', 'in', 'None')}
            </div>
            <Choice label="Dates are written" showLabel value={reading.order} onChange={(order) => setReading({ ...reading, order })} options={[['month', 'Month first'], ['day', 'Day first']] as const} />
            {oneColumn && (
              <Choice
                label="An amount without a minus sign is" showLabel value={reading.plusMeans}
                onChange={(plusMeans) => setReading({ ...reading, plusMeans })} options={[['spent', 'Money spent'], ['in', 'Money coming in']] as const}
              />
            )}
          </details>
          {rows.length === 0 && <p className="quiet">There are no rows in that file.</p>}
          {GROUPS.map(({ state, title, note }) => {
            const group = rows.filter((row) => row.state === state);
            if (group.length === 0) return null;
            const all = showAll[state];
            const ticked = group.filter(isTicked).length;
            return (
              <section key={state} className="import-group">
                <header className="panel-head">
                  <h3>{title(group.length)}</h3>
                  <button
                    type="button" className="btn btn-small btn-quiet"
                    onClick={() => setTicks({ ...ticks, ...Object.fromEntries(group.map((row) => [row.line, ticked < group.length])) })}
                  >{ticked < group.length ? 'Tick all' : 'Untick all'}<span className="sr-only">, {title(group.length)}</span>
                  </button>
                </header>
                {note && <p className="panel-note">{note}</p>}
                <ul className="import-rows">
                  {(all ? group : group.slice(0, SHOWN)).map((row) => (
                    <li key={row.line} className={isTicked(row) ? '' : 'is-off'}>
                      <CheckField
                        checked={isTicked(row)}
                        onChange={(checked) => setTicks({ ...ticks, [row.line]: checked })}
                        label={row.name}
                        hint={`${dateLabel(row.date, now)}${row.match && state === 'maybe' ? `. Like ${row.match.merchant || folderOf(row.match.folderId, row.match.kind).name} on ${dateLabel(row.match.date, now)}` : ''}`}
                      />
                      <span className={row.kind === 'income' ? 'row-amount is-in' : 'row-amount'}>{row.kind === 'income' ? '+' : ''}{money(row.amountUsd)}</span>
                      <FolderSelect
                        label={`Folder for ${row.name}`} folders={view.folders} kind={row.kind} value={folderFor(row)} wrap="bare"
                        onChange={(id) => setFolders({ ...folders, [rowKey(row)]: id })}
                      />
                    </li>
                  ))}
                </ul>
                {!all && group.length > SHOWN && <button type="button" className="btn" onClick={() => setShowAll({ ...showAll, [state]: true })}>Show all {group.length}</button>}
              </section>
            );
          })}
          {unread.length > 0 && (
            <details className="more">
              <summary>{plural(unread.length, 'row')} couldn’t be read</summary>
              <ul className="plain">
                {unread.slice(0, 50).map((row) => <li key={row.line}>Line {row.line}: {row.name}, no {row.problem} found</li>)}
              </ul>
            </details>
          )}
          {rows.length > 0 && <p className="quiet">Changing a folder changes every row with the same name.</p>}
        </>
      )}
    </Dialog>
  );
}
