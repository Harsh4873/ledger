import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { linkTo, useApp } from '../context';
import { upcoming } from '../lib/bills';
import { addDays, addMonths, dayOf, lastOf, monthLabel, monthName, monthOf, shortDate } from '../lib/dates';
import { changes, folderTotals, forecast, runningSpending, totals, usualMonth, type Forecast } from '../lib/month';
import { goalProgress } from '../lib/goals';
import { money, plural, wholeMoney } from '../lib/money';
import type { Entry } from '../types';
import { Legend, LineChart, Meter } from '../ui/charts';
import { FolderMark } from '../ui/icons';
import { Empty, EntryRow, Figures, MoreLink, PageHead, Panel, type Figure } from '../ui/parts';
import { DueList } from './DueList';
import { ImportDialog } from './ImportDialog';
import { removeAll } from './bill-actions';

const SOON_DAYS = 14;

function SpendingChart({ month, entries }: { month: string; entries: readonly Entry[] }) {
  const { view, now } = useApp();
  const current = month === monthOf(now);
  const running = useMemo(() => runningSpending(entries, month), [entries, month]);
  const usual = useMemo(() => usualMonth(entries, month), [entries, month]);
  const until = current ? dayOf(now) : running.length;
  const limit = view.settings.monthlyExpenseCap;
  const days = running.map((_, index) => `${month}-${String(index + 1).padStart(2, '0')}`);
  const spent = running[until - 1];
  const gap = usual ? spent - usual.days[until - 1] : 0;
  const usualName = usual ? (usual.months === 1 ? 'The month before' : `Usual, from ${usual.months} earlier months`) : '';
  const own = current ? 'This month' : monthName(month);

  return (
    <Panel title={current ? 'Spending so far' : 'Spending through the month'}>
      <p className="panel-lead">
        {usual && Math.abs(gap) >= 1
          ? `${money(spent)} by ${shortDate(days[until - 1])}, which is ${wholeMoney(Math.abs(gap))} ${gap > 0 ? 'more' : 'less'} than usual by then.`
          : usual ? `${money(spent)} by ${shortDate(days[until - 1])}, about the same as usual.` : `${money(spent)} by ${shortDate(days[until - 1])}. A usual month shows here once you have an earlier month to compare.`}
      </p>
      {usual && <Legend items={[['spent', own], ['quiet', usualName]]} />}
      <LineChart
        label={`Spending added up day by day in ${monthLabel(month)}: ${money(spent)} by ${shortDate(days[until - 1])}${usual ? `, against a usual ${money(usual.days[until - 1])}` : ''}.`}
        format={money} axis={wholeMoney}
        titles={days.map(shortDate)}
        lines={[
          ...(usual ? [{ name: usualName, tone: 'quiet' as const, values: usual.days }] : []),
          { name: own, tone: 'spent' as const, values: running.map((value, index) => (index < until ? value : null)) },
        ]}
        reference={limit > 0 ? { value: limit, label: `Limit ${wholeMoney(limit)}` } : null}
        xLabels={[0, 7, 14, 21, days.length - 1].map((at) => ({ at, text: shortDate(days[at]) }))}
        table={{
          head: ['Day', own, ...(usual ? ['Usual'] : [])],
          rows: days.slice(0, until).map((day, index) => [shortDate(day), money(running[index]), ...(usual ? [money(usual.days[index])] : [])]),
        }}
      />
    </Panel>
  );
}

function RestOfMonth({ plan }: { plan: Forecast }) {
  const { view, now } = useApp();
  const limit = view.settings.monthlyExpenseCap;
  const spare = limit - plan.spent - plan.billsLeft;
  const last = shortDate(lastOf(monthOf(now)));
  return (
    <Panel title="Where the month is heading">
      <dl className="sums">
        <div><dt>Spent so far</dt><dd>{money(plan.spent)}</dd></div>
        <div><dt>{plan.billsLeftCount > 0 ? `${plural(plan.billsLeftCount, 'bill')} still to pay` : 'Bills still to pay'}</dt><dd>{money(plan.billsLeft)}</dd></div>
        <div>
          <dt>
            Everything else
            <small>
              {plan.basis.from === 'past'
                ? `What the rest of a month usually takes, from ${plan.basis.months === 1 ? 'the month before' : `the last ${plan.basis.months} months`}`
                : `At the pace of the first ${plan.basis.days} days`}
            </small>
          </dt>
          <dd>{money(plan.usual)}</dd>
        </div>
        <div className="sums-total"><dt>By {last}</dt><dd>about {wholeMoney(plan.total)}</dd></div>
      </dl>
      {limit > 0 && (
        <p className={plan.total > limit ? 'tone-text-danger' : undefined}>
          {plan.total > limit ? `That is ${wholeMoney(plan.total - limit)} over your ${wholeMoney(limit)} limit.` : `That is ${wholeMoney(limit - plan.total)} under your ${wholeMoney(limit)} limit.`}
        </p>
      )}
      {limit > 0 && spare > 0 && plan.daysLeft > 0 && (
        <p>To stay within it you have {money(spare / plan.daysLeft)} a day for the next {plural(plan.daysLeft, 'day')}, after bills.</p>
      )}
      {plan.incomeLeft > 0 && <p>Another {money(plan.incomeLeft)} is due to come in.</p>}
    </Panel>
  );
}

function Compared({ month, entries }: { month: string; entries: readonly Entry[] }) {
  const { view } = useApp();
  const before = addMonths(month, -1);
  const [mine, theirs] = [month, before].map((key) => entries.filter((entry) => monthOf(entry.date) === key));
  const rows = changes(mine, theirs, view.folders);
  if (theirs.length === 0 || rows.length === 0) return null;
  const gap = totals(mine).spent - totals(theirs).spent;
  return (
    <Panel title={`Compared with ${monthName(before)}`}>
      <p className="panel-lead">{Math.abs(gap) < 1 ? 'About the same in total.' : `${money(Math.abs(gap))} ${gap > 0 ? 'more' : 'less'} in total.`}</p>
      <ul className="rows">
        {rows.map((row) => (
          <li key={row.folder.id} className="row">
            <FolderMark folder={row.folder} small />
            <span className="row-main"><strong>{row.folder.name}</strong><span className="row-notes"><span>{money(row.now)}, was {money(row.before)}</span></span></span>
            <span className="row-amount">{row.difference > 0 ? '+' : '−'}{money(Math.abs(row.difference))}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Folders({ month, entries }: { month: string; entries: readonly Entry[] }) {
  const { view } = useApp();
  const rows = folderTotals(entries, view.folders, 'expense')
    .filter((row) => row.count > 0 || row.folder.monthlyBudget > 0)
    .sort((a, b) => b.total - a.total || a.folder.order - b.folder.order);
  const income = folderTotals(entries, view.folders, 'income').filter((row) => row.count > 0 || row.folder.monthlyBudget > 0);
  const budgets = rows.some((row) => row.folder.monthlyBudget > 0);
  const line = ({ folder, total, count }: (typeof rows)[number]) => {
    const budget = folder.monthlyBudget;
    const left = budget - total;
    const words = !budget ? plural(count, 'entry', 'entries')
      : folder.kind === 'income' ? (left > 0 ? `${money(left)} to go of ${wholeMoney(budget)}` : `Past the ${wholeMoney(budget)} goal`)
        : left < 0 ? `${money(-left)} over the ${wholeMoney(budget)} budget` : `${money(left)} left of ${wholeMoney(budget)}`;
    return (
      <li key={folder.id}>
        <a className="row" href={linkTo('entries', { folder: folder.id, when: month })}>
          <FolderMark folder={folder} />
          <span className="row-main">
            <strong>{folder.name}</strong>
            {budget > 0 && <Meter value={total} limit={budget} goal={folder.kind === 'income'} label={`${folder.name}, ${words}`} />}
            <span className="row-notes"><span className={budget > 0 && left < 0 && folder.kind === 'expense' ? 'tone-text-danger' : budget > 0 && left <= budget * 0.2 && folder.kind === 'expense' ? 'tone-text-warn' : undefined}>{words}</span></span>
          </span>
          <span className={folder.kind === 'income' ? 'row-amount is-in' : 'row-amount'}>{folder.kind === 'income' ? '+' : ''}{money(total)}</span>
        </a>
      </li>
    );
  };
  return (
    <Panel title="Folders" action={<MoreLink href={linkTo('settings', { part: 'folders' })}>{budgets ? 'Change budgets' : 'Set budgets'}</MoreLink>}>
      {rows.length === 0 && income.length === 0 && <p className="quiet">Nothing in {monthLabel(month)} yet.</p>}
      {rows.length > 0 && <ul className="rows">{rows.map(line)}</ul>}
      {income.length > 0 && <><h3 className="rows-title">Came in</h3><ul className="rows">{income.map(line)}</ul></>}
    </Panel>
  );
}

export function MonthPage({ params, onExample, onBackup, lastBackupAt = 0 }: { params: URLSearchParams; onExample?: () => void; onBackup?: () => void; lastBackupAt?: number }) {
  const { view, now, addEntry, save } = useApp();
  const [importing, setImporting] = useState(false);
  const [hideBackupHint, setHideBackupHint] = useState(false);
  const thisMonth = monthOf(now);
  const asked = params.get('m') ?? '';
  const month = /^\d{4}-(?:0[1-9]|1[0-2])$/.test(asked) ? asked : thisMonth;
  const current = month === thisMonth;
  const backupDue = Boolean(onBackup) && !hideBackupHint && view.entries.length >= 20 && (Date.now() - lastBackupAt) > 30 * 86_400_000;
  const nextGoal = useMemo(() => {
    const active = view.goals.map((item) => ({ item, progress: goalProgress(item, now) })).filter((entry) => !entry.progress.done);
    if (active.length === 0) return null;
    return active.sort((a, b) => (a.item.targetDate ?? '9999-12-31').localeCompare(b.item.targetDate ?? '9999-12-31') || b.progress.pct - a.progress.pct)[0];
  }, [view.goals, now]);

  const entries = useMemo(() => view.entries.filter((entry) => monthOf(entry.date) === month), [view.entries, month]);
  const sums = totals(entries);
  const plan = useMemo(() => (current ? forecast(view.entries, view.bills, now) : null), [current, view.entries, view.bills, now]);
  const due = useMemo(() => upcoming(view.bills, addDays(now, SOON_DAYS)), [view.bills, now]);
  const { monthlyExpenseCap: limit, monthlyIncomeGoal: goal } = view.settings;
  const stillDue = plan?.incomeLeft ?? 0;

  if (view.entries.length === 0 && view.bills.length === 0) {
    return (
      <>
        <PageHead title={monthLabel(thisMonth)} />
        <Empty
          title="Nothing here yet"
          actions={(
            <>
              <button type="button" className="btn btn-primary" onClick={() => addEntry()}><Plus size={18} aria-hidden="true" />Add an entry</button>
              <button type="button" className="btn" onClick={() => setImporting(true)}>Import a bank statement</button>
              {onExample && <button type="button" className="btn" onClick={onExample}>See an example</button>}
            </>
          )}
        >
          <p>Add what you spend as you go, or bring in a statement from your bank to start with a few months already filled in. Everything stays on this device.</p>
        </Empty>
        {importing && <ImportDialog onClose={() => setImporting(false)} />}
      </>
    );
  }

  const figures: Figure[] = [
    {
      label: 'Spent', value: money(sums.spent),
      detail: limit > 0
        ? <><Meter value={sums.spent} limit={limit} label={`${money(sums.spent)} of the ${wholeMoney(limit)} limit`} />{sums.spent > limit ? `${money(sums.spent - limit)} over the ${wholeMoney(limit)} limit` : `of a ${wholeMoney(limit)} limit`}</>
        : plural(sums.spentCount, 'entry', 'entries'),
    },
    {
      label: 'Came in', value: money(sums.cameIn),
      detail: goal > 0 ? <><Meter goal value={sums.cameIn} limit={goal} label={`${money(sums.cameIn)} of the ${wholeMoney(goal)} goal`} />of a {wholeMoney(goal)} goal</> : plural(sums.inCount, 'entry', 'entries'),
    },
    {
      label: sums.left < 0 ? 'Spent more than came in' : 'Left', value: money(Math.abs(sums.left)), tone: sums.left + stillDue < 0 ? 'danger' : undefined,
      detail: sums.left < 0 && stillDue > 0 ? `${money(stillDue)} more is due this month` : sums.cameIn > 0 && sums.left >= 0 ? `${Math.round((sums.left / sums.cameIn) * 100)}% of what came in` : undefined,
    },
  ];

  return (
    <>
      <PageHead
        title={monthLabel(month)}
        before={<a className="icon-btn" href={linkTo('month', { m: addMonths(month, -1) })} aria-label={`Back to ${monthLabel(addMonths(month, -1))}`}><ChevronLeft size={22} aria-hidden="true" /></a>}
        after={month < thisMonth
          ? <a className="icon-btn" href={linkTo('month', { m: addMonths(month, 1) === thisMonth ? undefined : addMonths(month, 1) })} aria-label={`On to ${monthLabel(addMonths(month, 1))}`}><ChevronRight size={22} aria-hidden="true" /></a>
          : <span className="icon-btn is-off" aria-hidden="true"><ChevronRight size={22} /></span>}
      >
        {!current && <a className="btn" href={linkTo('month')}>This month</a>}
        <button type="button" className="btn btn-primary" onClick={() => addEntry(current ? undefined : { date: lastOf(month) })}><Plus size={18} aria-hidden="true" />Add entry</button>
      </PageHead>

      {view.leftovers.length > 0 && (
        <div className="notice">
          <p>{plural(view.leftovers.length, 'example record')} from an older version {view.leftovers.length === 1 ? 'is' : 'are'} mixed in with yours and counted in these totals.</p>
          <button type="button" className="btn" onClick={() => save(removeAll(view.leftovers), 'Removed the old examples')}>Remove {view.leftovers.length === 1 ? 'it' : 'them'}</button>
        </div>
      )}

      {backupDue && (
        <div className="notice">
          <p>{lastBackupAt > 0 ? 'It’s been over a month since your last backup.' : 'Your ledger lives only in this browser. Download a backup to keep a copy safe.'}</p>
          <div className="page-actions">
            <button type="button" className="btn btn-small" onClick={onBackup}>Download a backup</button>
            <button type="button" className="btn btn-small btn-quiet" onClick={() => setHideBackupHint(true)}>Dismiss</button>
          </div>
        </div>
      )}

      <Panel><Figures items={figures} /></Panel>
      {nextGoal && (
        <Panel title="Next savings goal" action={<MoreLink href={linkTo('trends', { view: 'goals' })}>All goals</MoreLink>}>
          <a className="row" href={linkTo('trends', { view: 'goals' })}>
            <span className="row-main">
              <strong>{nextGoal.item.name}</strong>
              <Meter value={nextGoal.item.savedAmount} limit={nextGoal.item.targetAmount} label={`${nextGoal.item.name} progress`} goal />
              <span className="row-notes"><span>{nextGoal.progress.pct}% saved</span><span>{money(nextGoal.progress.remaining)} left</span></span>
            </span>
            <span className="row-amount">{money(nextGoal.item.savedAmount)}<small>of {money(nextGoal.item.targetAmount)}</small></span>
          </a>
        </Panel>
      )}
      <div className="columns">
        <div>
          <SpendingChart month={month} entries={view.entries} />
          {plan ? <RestOfMonth plan={plan} /> : !current && <Compared month={month} entries={view.entries} />}
          <Panel title="Latest entries" action={entries.length > 0 ? <MoreLink href={linkTo('entries', { when: month })}>See all {entries.length}</MoreLink> : undefined}>
            {entries.length === 0
              ? <p className="quiet">Nothing in {monthLabel(month)} yet.</p>
              : <div className="rows">{entries.slice(0, 6).map((entry) => <EntryRow key={entry.id} entry={entry} showDate />)}</div>}
          </Panel>
        </div>
        <div>
          {current && view.bills.length > 0 && (
            <Panel title="Coming up" action={<MoreLink href={linkTo('bills')}>All bills</MoreLink>}>
              {due.length === 0 ? <p className="quiet">Nothing is due in the next {SOON_DAYS} days.</p> : <DueList items={due} />}
            </Panel>
          )}
          <Folders month={month} entries={entries} />
        </div>
      </div>
    </>
  );
}
