import { useMemo, useState } from 'react';
import { drop, newId, put, useApp } from '../context';
import { CADENCES, nextDue, payments } from '../lib/bills';
import { dateLabel, dayOf, daysInMonth, isDate, monthOf } from '../lib/dates';
import { fallbackFolder } from '../lib/folders';
import { money, readAmount, round2, sum } from '../lib/money';
import type { Bill, Cadence, Kind, PaymentMethod } from '../types';
import { Dialog } from '../ui/Dialog';
import { CheckField, Choice, Field, FolderSelect, MethodSelect, NumberField, SelectField, TextField } from '../ui/fields';

export type BillStart = Partial<Omit<Bill, 'id'>>;

/** The day it belongs on. The last day of a short month means the end of every month. */
function dueDayFor(date: string, before?: Bill) {
  const day = dayOf(date);
  if (before?.dueDay && before.nextDueDate === date) return before.dueDay;
  return day >= 28 && day === daysInMonth(monthOf(date)) ? 31 : day;
}

export function BillDialog({ bill, start, onClose }: { bill?: Bill; start?: BillStart; onClose: () => void }) {
  const { view, now, save, guess } = useApp();
  const first = bill ?? start;
  const [kind, setKind] = useState<Kind>(first?.kind ?? 'expense');
  const [name, setName] = useState(first?.name ?? '');
  const [amount, setAmount] = useState(first?.amount ? String(first.amount) : '');
  const [varies, setVaries] = useState(Boolean(first?.varies));
  const [cadence, setCadence] = useState<Cadence>(first?.cadence ?? 'monthly');
  const [due, setDue] = useState(first?.nextDueDate ?? now);
  const [picked, setPicked] = useState<string | null>(first?.folderId ?? null);
  const [method, setMethod] = useState<PaymentMethod>(first?.paymentMethod ?? (first?.kind === 'income' ? 'ach' : view.settings.paymentMethod ?? 'card'));
  const [active, setActive] = useState(bill?.active ?? true);
  const [note, setNote] = useState(first?.note ?? '');
  const [tried, setTried] = useState(false);
  const past = useMemo(() => (bill ? payments(bill, view.entries) : []), [bill, view.entries]);

  const suggested = guess(name, kind);
  const folderId = picked ?? (suggested.why === 'none' && kind === 'expense' ? view.folders.find((folder) => folder.id === 'f_services' && !folder.hidden)?.id ?? fallbackFolder(view.folders, kind) : suggested.folderId);
  const value = readAmount(amount);
  const problems = {
    name: name.trim() ? null : 'Give it a name.',
    amount: value !== null && value > 0 ? null : 'Enter an amount.',
    due: isDate(due) ? null : 'Pick a date.',
  };
  const dueDay = isDate(due) ? dueDayFor(due, bill) : 1;
  const following = isDate(due) ? nextDue(due, cadence, dueDay) : null;

  function submit() {
    setTried(true);
    if (Object.values(problems).some(Boolean)) return;
    const next: Bill = {
      ...bill,
      id: bill?.id ?? newId('bill'),
      name: name.trim(),
      kind,
      folderId,
      amount: round2(value!),
      cadence,
      nextDueDate: due,
      dueDay,
      varies: varies || undefined,
      paymentMethod: method,
      active,
      note: note.trim() || undefined,
      isDemo: undefined,
    };
    save([put('recurring', next)], `${bill ? 'Changed' : 'Added'} ${next.name}`);
    onClose();
  }

  const spentYear = sum(past.filter((entry) => entry.date > `${Number(now.slice(0, 4)) - 1}${now.slice(4)}`), (entry) => entry.amountUsd);

  return (
    <Dialog
      title={bill ? bill.name : kind === 'income' ? 'Add regular income' : 'Add a bill'}
      onClose={onClose}
      onSubmit={submit}
      dirty={Boolean(bill || name || amount)}
      actions={(
        <>
          {bill && (
            <button type="button" className="btn btn-danger" onClick={() => {
              save([drop('recurring', bill.id)], `Deleted ${bill.name}. Its past entries are still here`);
              onClose();
            }}
            >Delete
            </button>
          )}
          <button type="submit" className="btn btn-primary push">Save</button>
        </>
      )}
    >
      {!bill && <Choice label="Bill or income" value={kind} onChange={(next) => { setKind(next); setPicked(null); }} options={[['expense', 'Bill'], ['income', 'Regular income']] as const} />}
      <TextField label="Name" value={name} onChange={setName} autoFocus={!bill} autoComplete="off" autoCapitalize="words" error={tried ? problems.name : null} hint="Use the name on your statement, so an imported payment finds this bill." />
      <div className="field-row">
        <NumberField label="Amount" unit="$" value={amount} onChange={setAmount} error={tried ? problems.amount : null} wrap="grow" />
        <SelectField label="How often" value={cadence} onChange={(next) => setCadence(next as Cadence)} wrap="grow">
          {CADENCES.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
        </SelectField>
      </div>
      <CheckField label="The amount changes each time" checked={varies} onChange={setVaries} hint="Ledger asks for the amount when you mark it paid." />
      <div className="field-row">
        <Field label={kind === 'income' ? 'Next one arrives' : 'Next due'} className="grow" error={tried ? problems.due : null} hint={following ? `Then ${dateLabel(following, now)}` : undefined}>
          {(props) => <input {...props} className="input" type="date" value={due} onChange={(event) => setDue(event.target.value)} />}
        </Field>
        <FolderSelect folders={view.folders} kind={kind} value={folderId} onChange={setPicked} wrap="grow" />
      </div>
      <div className="field-row">
        <MethodSelect label={kind === 'income' ? 'Received by' : 'Paid with'} value={method} onChange={setMethod} wrap="grow" />
        <TextField label="Note" value={note} onChange={setNote} autoComplete="off" wrap="grow" />
      </div>
      {bill && <CheckField label="Paused" checked={!active} onChange={(paused) => setActive(!paused)} hint="A paused bill stays in the list but isn’t due or counted." />}
      {bill && (
        <section>
          <h3 className="rows-title">{kind === 'income' ? 'Past ones' : 'Past payments'}</h3>
          {past.length === 0 ? <p className="quiet">None yet. Entries with the same name show up here.</p> : (
            <>
              <p className="quiet">{money(spentYear)} in the last year.</p>
              <ul className="plain history">
                {past.slice(0, 12).map((entry) => <li key={entry.id}><span>{dateLabel(entry.date, now)}</span><span>{money(entry.amountUsd)}</span></li>)}
              </ul>
            </>
          )}
        </section>
      )}
    </Dialog>
  );
}
