import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { put, useApp } from '../context';
import { cadenceLabel, findRepeats, perMonth, regularTotals, untilNextIncome, upcoming } from '../lib/bills';
import { addDays, dateLabel, dueLabel } from '../lib/dates';
import { money, plural } from '../lib/money';
import type { Bill } from '../types';
import { FolderMark } from '../ui/icons';
import { Empty, Figures, PageHead, Panel, type Figure } from '../ui/parts';
import { BillDialog, type BillStart } from './BillDialog';
import { DueList } from './DueList';

function BillRows({ bills, onOpen }: { bills: readonly Bill[]; onOpen: (bill: Bill) => void }) {
  const { now, folderOf } = useApp();
  return (
    <ul className="rows">
      {bills.map((bill) => (
        <li key={bill.id}>
          <button type="button" className={bill.active ? 'row' : 'row is-paused'} onClick={() => onOpen(bill)}>
            <FolderMark folder={folderOf(bill.folderId, bill.kind)} />
            <span className="row-main">
              <strong>{bill.name}</strong>
              <span className="row-notes">
                <span>{cadenceLabel(bill.cadence)}</span>
                <span>{bill.active ? `${bill.kind === 'income' ? 'Next' : 'Due'} ${dueLabel(bill.nextDueDate, now)}` : 'Paused'}</span>
                {bill.note && <span className="row-note">{bill.note}</span>}
              </span>
            </span>
            <span className="row-amount">
              {bill.varies ? 'about ' : ''}{money(bill.amount)}
              {bill.cadence !== 'monthly' && <small>{money(perMonth(bill.amount, bill.cadence))} a month</small>}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function BillsPage() {
  const { view, now, save } = useApp();
  const [open, setOpen] = useState<{ bill?: Bill; start?: BillStart } | null>(null);
  const [days, setDays] = useState(30);

  const sums = regularTotals(view.bills);
  const next = untilNextIncome(view.bills, now);
  const due = upcoming(view.bills, addDays(now, days));
  const ignored = view.settings.notBills;
  const repeats = useMemo(() => findRepeats(view.entries, view.bills, ignored ?? [], now), [view.entries, view.bills, ignored, now]);
  const sorted = [...view.bills].sort((a, b) => Number(b.active) - Number(a.active) || a.nextDueDate.localeCompare(b.nextDueDate) || a.name.localeCompare(b.name));
  const bills = sorted.filter((bill) => bill.kind === 'expense');
  const income = sorted.filter((bill) => bill.kind === 'income');

  const figures: Figure[] = [
    { label: 'Bills each month', value: money(sums.billsMonthly), detail: `${money(sums.billsYearly)} a year` },
    ...(sums.incomeMonthly > 0 ? [
      { label: 'Regular income each month', value: money(sums.incomeMonthly), detail: `${money(sums.incomeYearly)} a year` },
      { label: 'Left after bills', value: money(sums.incomeMonthly - sums.billsMonthly), detail: 'each month, before everything else', tone: sums.incomeMonthly < sums.billsMonthly ? 'danger' as const : undefined },
    ] : []),
  ];

  return (
    <>
      <PageHead title="Bills">
        <button type="button" className="btn btn-primary" onClick={() => setOpen({})}><Plus size={18} aria-hidden="true" />Add a bill</button>
      </PageHead>

      {view.bills.length === 0 && (
        <Empty title="No bills yet">
          <p>Add rent, a phone plan, a subscription or a paycheck. Ledger shows what is due before your next income and keeps bills apart when it works out where the month is heading.</p>
        </Empty>
      )}
      {view.bills.length > 0 && (
        <Panel>
          <Figures items={figures} />
          {next && (
            <p className="panel-lead">
              {next.count > 0 ? `${money(next.due)} in ${plural(next.count, 'bill')} is due before ${next.name} arrives on ${dateLabel(next.date, now)}.` : `Nothing is due before ${next.name} arrives on ${dateLabel(next.date, now)}.`}
            </p>
          )}
        </Panel>
      )}

      {repeats.length > 0 && (
        <Panel title="These keep coming back" note="Entries at about the same amount on a regular schedule that aren’t in your bills yet.">
          <ul className="rows">
            {repeats.slice(0, 8).map((found) => (
              <li key={found.key} className="due">
                <span className="row">
                  <span className="row-main">
                    <strong>{found.name}</strong>
                    <span className="row-notes"><span>{cadenceLabel(found.cadence)}</span><span>{plural(found.times, 'time')} so far</span></span>
                  </span>
                  <span className="row-amount">{found.varies ? 'about ' : ''}{money(found.amount)}</span>
                </span>
                <span className="due-actions">
                  <button
                    type="button" className="btn btn-small" onClick={() => setOpen({
                      start: { name: found.name, kind: found.kind, folderId: found.folderId, cadence: found.cadence, amount: found.amount, varies: found.varies, nextDueDate: found.nextDueDate, dueDay: found.dueDay },
                    })}
                  >Add<span className="sr-only"> {found.name}</span>
                  </button>
                  <button type="button" className="btn btn-small btn-quiet" onClick={() => save([put('meta', { ...view.settings, notBills: [...new Set([...(ignored ?? []), found.key])] })], `${found.name} won’t be suggested again`)}>
                    Not a bill<span className="sr-only">, {found.name}</span>
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {view.bills.length > 0 && (
        <div className="columns">
          <div>
            <Panel title="Coming up">
              {due.length === 0 ? <p className="quiet">Nothing is due in the next {days} days.</p> : <DueList items={due} onOpen={(bill) => setOpen({ bill })} />}
              {days === 30 && <button type="button" className="btn btn-block" onClick={() => setDays(90)}>Show the next 90 days</button>}
            </Panel>
          </div>
          <div>
            <Panel title="All bills">
              {bills.length === 0 ? <p className="quiet">None yet.</p> : <BillRows bills={bills} onOpen={(bill) => setOpen({ bill })} />}
            </Panel>
            <Panel title="Regular income" action={<button type="button" className="btn btn-small" onClick={() => setOpen({ start: { kind: 'income' } })}>Add<span className="sr-only"> regular income</span></button>}>
              {income.length === 0 ? <p className="quiet">Add a paycheck to see what is due before it arrives.</p> : <BillRows bills={income} onOpen={(bill) => setOpen({ bill })} />}
            </Panel>
          </div>
        </div>
      )}
      {ignored && ignored.length > 0 && (
        <Panel title="Dismissed suggestions">
          <details className="more">
            <summary>{plural(ignored.length, 'suggestion')} hidden</summary>
            <ul className="rows">
              {ignored.map((key) => {
                const label = key.replace(/^(?:expense|income):/, '');
                return (
                  <li key={key} className="due">
                    <span className="row"><span className="row-main"><strong>{label}</strong></span></span>
                    <span className="due-actions">
                      <button
                        type="button" className="btn btn-small"
                        onClick={() => save([put('meta', { ...view.settings, notBills: ignored.filter((item) => item !== key) })], `Will suggest ${label} again`)}
                      >Restore
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
          </details>
        </Panel>
      )}
      {open && <BillDialog key={open.bill?.id ?? 'new'} bill={open.bill} start={open.start} onClose={() => setOpen(null)} />}
    </>
  );
}
