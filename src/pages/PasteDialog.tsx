import { useMemo, useState } from 'react';
import { newId, put, useApp } from '../context';
import { matchPayments } from '../lib/bills';
import { dateLabel } from '../lib/dates';
import { money, plural } from '../lib/money';
import { readPaste } from '../lib/paste';
import type { Entry } from '../types';
import { Dialog } from '../ui/Dialog';
import { Field, FolderSelect } from '../ui/fields';

export function PasteDialog({ onClose }: { onClose: () => void }) {
  const { view, now, guess, save } = useApp();
  const [text, setText] = useState('');
  const [folders, setFolders] = useState<Record<string, string>>({});
  const { found, missed } = useMemo(() => readPaste(text, now), [text, now]);
  const folderFor = (line: (typeof found)[number]) => folders[line.raw] ?? guess(line.name, line.kind).folderId;

  function add() {
    if (found.length === 0) return;
    const at = Date.now();
    const entries = found.map((line, index): Entry => ({
      id: newId('tx'), date: line.date, kind: line.kind, amount: line.amount, currency: 'USD', amountUsd: line.amount, folderId: folderFor(line),
      merchant: line.name, note: '', paymentMethod: line.kind === 'income' ? 'ach' : view.settings.paymentMethod ?? 'card', tags: line.tags,
      createdAtMs: at + found.length - index,
    }));
    const matched = matchPayments(entries, view.bills);
    const paid = matched.bills.map((bill) => bill.name);
    save(
      [...matched.entries.map((entry) => put('transactions', entry)), ...matched.bills.map((bill) => put('recurring', bill))],
      `Added ${plural(entries.length, 'entry', 'entries')}${paid.length ? `. Marked paid: ${paid.join(', ')}` : ''}`,
    );
    onClose();
  }

  return (
    <Dialog
      title="Paste a list" wide onClose={onClose} onSubmit={add} dirty={Boolean(text.trim())}
      actions={<button type="submit" className="btn btn-primary push" disabled={found.length === 0}>Add {plural(found.length, 'entry', 'entries')}</button>}
    >
      <Field label="One entry on each line" hint="Write a name and an amount, in either order. Add a date if it wasn’t today, a # for a tag, or a + for money that came in.">
        {(props) => (
          <textarea
            {...props} className="input" rows={7} value={text} autoFocus spellCheck={false} onChange={(event) => setText(event.target.value)}
            placeholder={'Corner Market 64.25 yesterday\nBus fare 2.50 #trip\nDec 12 Tacos 11\n+40 Returned jacket'}
          />
        )}
      </Field>
      {found.length > 0 && (
        <ul className="import-rows">
          {found.map((line) => (
            <li key={line.line}>
              <span className="row-main"><strong>{line.name}</strong><span className="row-notes"><span>{dateLabel(line.date, now)}</span>{line.tags.map((tag) => <span key={tag}>#{tag}</span>)}</span></span>
              <span className={line.kind === 'income' ? 'row-amount is-in' : 'row-amount'}>{line.kind === 'income' ? '+' : ''}{money(line.amount)}</span>
              <FolderSelect label={`Folder for ${line.name}`} folders={view.folders} kind={line.kind} value={folderFor(line)} wrap="bare" onChange={(id) => setFolders({ ...folders, [line.raw]: id })} />
            </li>
          ))}
        </ul>
      )}
      {missed.length > 0 && <p className="notice">No amount on {missed.length === 1 ? 'this line' : 'these lines'}, so {missed.length === 1 ? 'it' : 'they'} won’t be added: {missed.slice(0, 5).join(', ')}{missed.length > 5 ? ` and ${missed.length - 5} more` : ''}</p>}
    </Dialog>
  );
}
