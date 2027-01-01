import { CalendarClock } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '../context';
import type { DueBill } from '../lib/bills';
import { dueText, isDate } from '../lib/dates';
import { money, readAmount } from '../lib/money';
import type { Bill } from '../types';
import { Dialog } from '../ui/Dialog';
import { Field, NumberField } from '../ui/fields';
import { FolderMark } from '../ui/icons';
import { payBill, skipBill } from './bill-actions';

/** Asks how much, for a bill that changes each time or was paid on another day. */
export function PayDialog({ bill, onClose }: { bill: Bill; onClose: () => void }) {
  const app = useApp();
  const [amount, setAmount] = useState(bill.varies ? '' : String(bill.amount));
  const [date, setDate] = useState(bill.nextDueDate < app.now ? bill.nextDueDate : app.now);
  const [tried, setTried] = useState(false);
  const value = readAmount(amount);
  const ok = value !== null && value > 0;
  return (
    <Dialog
      title={bill.kind === 'income' ? `${bill.name} came in` : `Pay ${bill.name}`}
      onClose={onClose}
      onSubmit={() => {
        setTried(true);
        if (!ok || !isDate(date)) return;
        payBill(bill, app, value, date);
        onClose();
      }}
      actions={<button type="submit" className="btn btn-primary push">Save</button>}
    >
      <div className="field-row">
        <NumberField label="Amount" unit="$" value={amount} onChange={setAmount} autoFocus error={tried && !ok ? 'Enter an amount.' : null} hint={bill.varies ? `Last time it was ${money(bill.amount)}.` : undefined} wrap="grow" />
        <Field label="Date" className="grow" error={tried && !isDate(date) ? 'Pick a date.' : null}>
          {(props) => <input {...props} className="input" type="date" value={date} onChange={(event) => setDate(event.target.value)} />}
        </Field>
      </div>
    </Dialog>
  );
}

export function DueList({ items, onOpen }: { items: readonly DueBill[]; onOpen?: (bill: Bill) => void }) {
  const app = useApp();
  const [paying, setPaying] = useState<Bill | null>(null);
  return (
    <>
      <ul className="rows">
        {items.map(({ bill, date, first }) => {
          const late = date < app.now;
          const name = (
            <>
              <FolderMark folder={app.folderOf(bill.folderId, bill.kind)} />
              <span className="row-main">
                <strong>{bill.name}</strong>
                <span className="row-notes"><span className={late ? 'tone-text-danger' : undefined}>{dueText(date, app.now)}</span></span>
              </span>
              <span className={bill.kind === 'income' ? 'row-amount is-in' : 'row-amount'}>{bill.varies ? 'about ' : ''}{bill.kind === 'income' ? '+' : ''}{money(bill.amount)}</span>
            </>
          );
          return (
            <li key={`${bill.id}-${date}`} className="due">
              {onOpen ? <button type="button" className="row" onClick={() => onOpen(bill)}>{name}</button> : <div className="row">{name}</div>}
              {first && (
                <span className="due-actions">
                  <button type="button" className="btn btn-small" onClick={() => (bill.varies ? setPaying(bill) : payBill(bill, app))}>
                    {bill.kind === 'income' ? 'Received' : 'Paid'}<span className="sr-only"> {bill.name}</span>
                  </button>
                  <button type="button" className="icon-btn" aria-label={`Pay ${bill.name} with a different date or amount`} title="Different date or amount" onClick={() => setPaying(bill)}>
                    <CalendarClock size={16} aria-hidden="true" />
                  </button>
                  <button type="button" className="btn btn-small btn-quiet" onClick={() => skipBill(bill, app)}>Skip<span className="sr-only"> {bill.name} this time</span></button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {paying && <PayDialog bill={paying} onClose={() => setPaying(null)} />}
    </>
  );
}
