import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { linkTo, newId, put, useApp } from '../context';
import { averageName } from '../data/averages';
import { addMonths, daysBetween, firstOf, fullDate, isDate, lastOf, monthLabel, monthName, monthOf, shortMonth } from '../lib/dates';
import { goalProgress } from '../lib/goals';
import { money, plural, readAmount, round2, sum, wholeMoney } from '../lib/money';
import { biggest, byMonth, byTag, byWeekday, foldersByMonth, places, yearSummary } from '../lib/trends';
import type { Kind, SavingsGoal } from '../types';
import { Dialog } from '../ui/Dialog';
import { BarList, ColumnChart, Legend, Meter } from '../ui/charts';
import { Choice, Field, NumberField, SelectField, TextField } from '../ui/fields';
import { FolderMark } from '../ui/icons';
import { Empty, EntryRow, Figures, PageHead, Panel, type Figure } from '../ui/parts';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const goalsRecord = (items: readonly SavingsGoal[]) => put('meta', { id: 'goals', items: [...items] });

function GoalDialog({ goal, onSave, onRemove, onClose }: { goal: SavingsGoal | null; onSave: (goal: SavingsGoal) => void; onRemove?: () => void; onClose: () => void }) {
  const [name, setName] = useState(goal?.name ?? '');
  const [target, setTarget] = useState(goal ? String(goal.targetAmount) : '');
  const [saved, setSaved] = useState(goal ? String(goal.savedAmount) : '0');
  const [targetDate, setTargetDate] = useState(goal?.targetDate ?? '');
  const [note, setNote] = useState(goal?.note ?? '');
  const [error, setError] = useState<{ field: 'name' | 'target' | 'saved' | 'date'; text: string } | null>(null);

  function submit() {
    const cleanName = name.trim();
    const rawTarget = readAmount(target);
    const targetAmount = round2(rawTarget ?? 0);
    const rawSaved = saved.trim() === '' ? 0 : readAmount(saved);
    if (!cleanName) { setError({ field: 'name', text: 'Give this goal a name.' }); return; }
    if (rawTarget === null || !(targetAmount > 0)) { setError({ field: 'target', text: 'Enter a target amount above 0.' }); return; }
    if (rawSaved === null || rawSaved < 0) { setError({ field: 'saved', text: 'Enter 0 or more.' }); return; }
    if (targetDate && !isDate(targetDate)) { setError({ field: 'date', text: 'Choose a valid target date.' }); return; }
    onSave({
      id: goal?.id ?? newId('goal'),
      name: cleanName,
      targetAmount,
      savedAmount: round2(rawSaved),
      ...(targetDate ? { targetDate } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    });
    onClose();
  }

  return (
    <Dialog
      title={goal ? `Edit ${goal.name}` : 'New savings goal'}
      onClose={onClose}
      onSubmit={submit}
      dirty={Boolean(name || target || note)}
      actions={(
        <>
          {goal && onRemove && <button type="button" className="btn btn-danger" onClick={() => { onRemove(); onClose(); }}><Trash2 size={16} aria-hidden="true" />Delete</button>}
          <button type="submit" className="btn btn-primary push">Save</button>
        </>
      )}
    >
      <TextField label="Goal name" value={name} onChange={(value) => { setName(value); setError(null); }} placeholder="Emergency fund, trip, laptop" error={error?.field === 'name' ? error.text : null} autoComplete="off" />
      <div className="field-row">
        <NumberField label="Target" unit="$" value={target} onChange={(value) => { setTarget(value); setError(null); }} wrap="grow" error={error?.field === 'target' ? error.text : null} />
        <NumberField label="Saved so far" unit="$" value={saved} onChange={(value) => { setSaved(value); setError(null); }} wrap="grow" error={error?.field === 'saved' ? error.text : null} />
      </div>
      <Field label="Target date" hint="Optional. Used to work out how much to set aside each month." error={error?.field === 'date' ? error.text : null}>
        {(props) => <input {...props} type="date" className="input" value={targetDate} onChange={(event) => { setTargetDate(event.target.value); setError(null); }} />}
      </Field>
      <TextField label="Note" value={note} onChange={setNote} placeholder="Where you keep it, or a reminder" autoComplete="off" />
    </Dialog>
  );
}

function AddFundsDialog({ goal, onAdjust, onClose }: { goal: SavingsGoal; onAdjust: (delta: number) => void; onClose: () => void }) {
  const [mode, setMode] = useState<'add' | 'withdraw'>('add');
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  function submit() {
    const amount = round2(readAmount(value) ?? 0);
    if (!(amount > 0)) { setError('Enter an amount above 0.'); return; }
    if (mode === 'withdraw' && amount > goal.savedAmount) { setError(`You can withdraw up to ${money(goal.savedAmount)}.`); return; }
    onAdjust(mode === 'add' ? amount : -amount);
    onClose();
  }

  return (
    <Dialog
      title={mode === 'add' ? `Add to ${goal.name}` : `Withdraw from ${goal.name}`}
      onClose={onClose}
      onSubmit={submit}
      actions={<button type="submit" className="btn btn-primary push">{mode === 'add' ? 'Add' : 'Withdraw'}</button>}
    >
      <Choice label="Action" value={mode} onChange={(next) => { setMode(next); setError(null); }} options={[['add', 'Add'], ['withdraw', 'Withdraw']] as const} />
      <NumberField label={mode === 'add' ? 'Amount to add' : 'Amount to withdraw'} unit="$" value={value} onChange={(next) => { setValue(next); setError(null); }} error={error} big autoFocus />
      <p className="quiet">Currently {money(goal.savedAmount)} of {money(goal.targetAmount)}.</p>
    </Dialog>
  );
}

function GoalsView() {
  const { view, now, save } = useApp();
  const [editing, setEditing] = useState<SavingsGoal | 'new' | null>(null);
  const [adding, setAdding] = useState<SavingsGoal | null>(null);
  const goals = view.goals;

  const totals = useMemo(() => {
    const saved = round2(sum(goals, (goal) => goal.savedAmount));
    const target = round2(sum(goals, (goal) => goal.targetAmount));
    const remaining = round2(sum(goals, (goal) => Math.max(0, goal.targetAmount - goal.savedAmount)));
    const pct = target > 0 ? Math.min(100, Math.round((saved / target) * 100)) : 0;
    return { saved, target, remaining, pct };
  }, [goals]);

  function saveGoal(next: SavingsGoal) {
    const exists = goals.some((goal) => goal.id === next.id);
    const updated = exists ? goals.map((goal) => (goal.id === next.id ? next : goal)) : [...goals, next];
    save([goalsRecord(updated)], exists ? `Updated ${next.name}` : `Added ${next.name}`);
  }

  function removeGoal(goal: SavingsGoal) {
    save([goalsRecord(goals.filter((item) => item.id !== goal.id))], `Deleted ${goal.name}`);
  }

  function adjustGoal(goal: SavingsGoal, delta: number) {
    const updated = goals.map((item) => (item.id === goal.id ? { ...item, savedAmount: round2(Math.max(0, item.savedAmount + delta)) } : item));
    save([goalsRecord(updated)], delta >= 0 ? `Added ${money(delta)} to ${goal.name}` : `Withdrew ${money(-delta)} from ${goal.name}`);
  }

  if (goals.length === 0) {
    return (
      <>
        <Empty
          title="No savings goals yet"
          actions={<button type="button" className="btn btn-primary" onClick={() => setEditing('new')}><Plus size={18} aria-hidden="true" />Add a goal</button>}
        >
          <p>Track a rainy-day fund, a trip or something you’re saving toward. Each goal shows how far along you are and how much to set aside each month.</p>
        </Empty>
        {editing && <GoalDialog goal={null} onSave={saveGoal} onClose={() => setEditing(null)} />}
      </>
    );
  }

  return (
    <>
      <Panel>
        <Figures
          items={[
            { label: 'Saved', value: money(totals.saved), detail: `${totals.pct}% of ${money(totals.target)}`, tone: 'good' },
            { label: 'Still to go', value: money(totals.remaining), detail: plural(goals.length, 'goal') },
          ]}
        />
      </Panel>
      <Panel title="Goals" action={<button type="button" className="btn btn-small" onClick={() => setEditing('new')}><Plus size={16} aria-hidden="true" />Add goal</button>}>
        <ul className="rows">
          {goals.map((goal) => {
            const progress = goalProgress(goal, now);
            const schedule = progress.done
              ? 'Goal reached'
              : goal.targetDate
                ? progress.overdue
                  ? `Past ${fullDate(goal.targetDate)}`
                  : progress.daysLeft === 0
                    ? 'Due today'
                    : progress.daysLeft !== null && progress.daysLeft <= 30
                      ? `By ${fullDate(goal.targetDate)} · ${money(progress.remaining)} left`
                      : `By ${fullDate(goal.targetDate)}${progress.perMonthNeeded !== null ? ` · ${money(progress.perMonthNeeded)}/mo` : ''}`
                : `${money(progress.remaining)} left`;
            return (
              <li key={goal.id} className="due">
                <div className="row">
                  <div className="row-main">
                    <strong>{goal.name}</strong>
                    <Meter value={goal.savedAmount} limit={goal.targetAmount} label={`${goal.name} progress`} goal />
                    <span className="row-notes">
                      <span>{progress.pct}%</span>
                      <span>{schedule}</span>
                      {goal.note && <span className="row-note">{goal.note}</span>}
                    </span>
                  </div>
                  <span className="row-amount">{money(goal.savedAmount)}<small>of {money(goal.targetAmount)}</small></span>
                </div>
                <div className="due-actions">
                  <button type="button" className="btn btn-small" onClick={() => setAdding(goal)}><Plus size={15} aria-hidden="true" />Add<span className="sr-only"> to {goal.name}</span></button>
                  <button type="button" className="icon-btn" aria-label={`Edit ${goal.name}`} onClick={() => setEditing(goal)}><Pencil size={16} aria-hidden="true" /></button>
                </div>
              </li>
            );
          })}
        </ul>
      </Panel>
      {editing && (
        <GoalDialog
          goal={editing === 'new' ? null : editing}
          onSave={saveGoal}
          onRemove={editing === 'new' ? undefined : () => removeGoal(editing)}
          onClose={() => setEditing(null)}
        />
      )}
      {adding && <AddFundsDialog goal={adding} onAdjust={(delta) => adjustGoal(adding, delta)} onClose={() => setAdding(null)} />}
    </>
  );
}

function TrendsOverview({ range, setRange }: { range: string; setRange: (next: string) => void }) {
  const { view, now, averages } = useApp();
  const [kind, setKind] = useState<Kind>('expense');
  const [manyPlaces, setManyPlaces] = useState(false);
  const thisMonth = monthOf(now);
  const thisYear = now.slice(0, 4);
  const prevYear = String(Number(thisYear) - 1);

  const first = useMemo(() => view.entries.reduce((low, entry) => (entry.date < low ? entry.date : low), now), [view.entries, now]);
  const from = range === 'all' ? monthOf(first) : range === 'year' ? `${thisYear}-01` : range === 'last-year' ? `${prevYear}-01` : addMonths(thisMonth, 1 - Number(range));
  const to = range === 'last-year' ? `${prevYear}-12` : thisMonth;
  const until = to === thisMonth ? now : lastOf(to);

  const entries = useMemo(() => view.entries.filter((entry) => entry.date >= firstOf(from) && entry.date <= lastOf(to)), [view.entries, from, to]);
  const months = useMemo(() => {
    const rows = byMonth(entries, from, to);
    // Skip empty months before the first entry, which would only squeeze the rest.
    const start = rows.findIndex((row) => row.spent > 0 || row.cameIn > 0);
    return start > 0 ? rows.slice(start) : rows;
  }, [entries, from, to]);
  // A month that isn't over, or that began partway through, would pull an average down.
  const whole = useMemo(() => months.filter((row) => row.month < thisMonth && (row.month !== monthOf(first) || first.slice(8) <= '05')), [months, thisMonth, first]);
  const names = useMemo(() => months.map((row) => row.month), [months]);
  const folders = useMemo(() => foldersByMonth(entries, view.folders, names, kind, whole.map((row) => row.month)), [entries, view.folders, names, kind, whole]);
  const started = first > firstOf(from) ? first : firstOf(from);
  const weekdays = useMemo(() => byWeekday(entries, started, until), [entries, started, until]);
  const spots = useMemo(() => places(entries, 30), [entries]);
  const tags = useMemo(() => byTag(entries), [entries]);
  const top = useMemo(() => biggest(entries, view.bills), [entries, view.bills]);
  const reviewYear = range === 'last-year' ? prevYear : range === 'year' ? thisYear : null;
  const review = useMemo(() => (reviewYear ? yearSummary(view.entries, view.folders, reviewYear) : null), [reviewYear, view.entries, view.folders]);
  const hasPrevYear = useMemo(() => view.entries.some((entry) => entry.date.startsWith(`${prevYear}-`)), [view.entries, prevYear]);
  const indexes = averages?.series.filter((series) => series.group === 'index' || series.group === 'utility') ?? [];

  if (view.entries.length === 0) {
    return <Empty title="Nothing to compare yet"><p>Once you have a few weeks of entries, this page shows how your months, folders and places compare.</p></Empty>;
  }

  const usual = (pick: (row: (typeof months)[number]) => number) => (whole.length > 0 ? round2(sum(whole, pick) / whole.length) : null);
  const [spent, cameIn] = [usual((row) => row.spent), usual((row) => row.cameIn)];
  const figures: Figure[] = [
    { label: 'Spent in a usual month', value: spent === null ? 'Not yet' : money(spent), detail: whole.length > 0 ? `average of ${plural(whole.length, 'full month')}` : 'needs one full month' },
    ...(cameIn ? [
      { label: 'Came in', value: money(cameIn), detail: 'in a usual month' },
      {
        label: 'Left',
        value: money(cameIn - (spent ?? 0)),
        detail: spent !== null && cameIn > spent ? `${Math.round(((cameIn - spent) / cameIn) * 100)}% saved in a usual month` : 'in a usual month',
        tone: cameIn < (spent ?? 0) ? 'danger' as const : undefined,
      },
    ] : []),
    { label: 'A day', value: money(sum(months, (row) => row.spent) / Math.max(1, daysBetween(started, until) + 1)), detail: 'spent, on average' },
  ];
  const long = names.length > 12;
  const short = (month: string) => (month.endsWith('-01') || month === names[0] ? `${shortMonth(month)} ${month.slice(2, 4)}` : shortMonth(month));

  return (
    <>
      <div className="field-row" style={{ marginBottom: 16, alignItems: 'center' }}>
        <SelectField label="Time" value={range} onChange={setRange} wrap="bare">
          <option value="3">Last 3 months</option>
          <option value="6">Last 6 months</option>
          <option value="12">Last 12 months</option>
          <option value="year">This year</option>
          <option value="last-year">Last year</option>
          <option value="all">Everything</option>
        </SelectField>
        {hasPrevYear && range !== 'last-year' && (
          <button type="button" className="btn btn-small" onClick={() => setRange('last-year')}>{prevYear} review</button>
        )}
      </div>

      {entries.length === 0 ? <Panel><p className="quiet">No entries in that time.</p></Panel> : (
        <>
          <Panel><Figures items={figures} /></Panel>
          {review && review.entryCount > 0 && (
            <Panel title={`${review.year} in review`} note={plural(review.entryCount, 'entry', 'entries')}>
              <Figures
                items={[
                  { label: 'Total spent', value: money(review.spent) },
                  ...(review.cameIn > 0 ? [
                    { label: 'Came in', value: money(review.cameIn) },
                    {
                      label: review.saved < 0 ? 'Overspent' : 'Saved',
                      value: money(Math.abs(review.saved)),
                      detail: review.savingsRatePct !== null ? (review.saved < 0 ? `${Math.abs(review.savingsRatePct)}% over income` : `${review.savingsRatePct}% of income`) : undefined,
                      tone: review.saved < 0 ? 'danger' as const : 'good' as const,
                    },
                  ] : []),
                ]}
              />
              <dl className="sums" style={{ marginTop: 14 }}>
                {review.biggestMonth && <div><dt>Biggest month</dt><dd>{monthLabel(review.biggestMonth.month)} ({money(review.biggestMonth.spent)})</dd></div>}
                {review.topFolder && <div><dt>Top folder</dt><dd>{review.topFolder.name} ({money(review.topFolder.total)})</dd></div>}
                {review.topPlace && <div><dt>Top place</dt><dd>{review.topPlace.name} ({money(review.topPlace.total)})</dd></div>}
                {review.gallons > 0 && <div><dt>Fuel bought</dt><dd>{review.gallons.toFixed(1)} gal</dd></div>}
              </dl>
            </Panel>
          )}
          <Panel title="Month by month">
            <Legend items={[['spent', 'Spent'], ['in', 'Came in']]} />
            <ColumnChart
              label={`Money spent and money that came in for each month from ${monthLabel(names[0])} to ${monthLabel(to)}.`} format={money} axis={wholeMoney}
              names={names.map((month) => (long ? short(month) : shortMonth(month)))} titles={names.map((month) => (month === thisMonth ? `${monthLabel(month)}, so far` : monthLabel(month)))}
              sets={[{ name: 'Spent', tone: 'spent', values: months.map((row) => row.spent) }, { name: 'Came in', tone: 'in', values: months.map((row) => row.cameIn) }]}
              table={{ head: ['Month', 'Spent', 'Came in', 'Left'], rows: [...months].reverse().map((row) => [monthLabel(row.month), money(row.spent), money(row.cameIn), money(row.left)]) }}
            />
          </Panel>

          <Panel
            title="Folders"
            action={<Choice label="Show" value={kind} onChange={setKind} options={[['expense', 'Spent'], ['income', 'Came in']] as const} />}
          >
            {folders.length === 0 ? <p className="quiet">Nothing {kind === 'expense' ? 'spent' : 'came in'} in that time.</p> : (
              <div className="table-scroll">
                <table className="grid-table">
                  <thead>
                    <tr>
                      <th scope="col">Folder</th>
                      {names.map((month) => <th key={month} scope="col" className="num">{short(month)}</th>)}
                      <th scope="col" className="num">Average</th>
                      <th scope="col" className="num">Total</th>
                      <th scope="col" className="num">Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {folders.map((row) => {
                      const grandTotal = sum(folders, (item) => item.total);
                      return (
                        <tr key={row.folder.id}>
                          <th scope="row"><span className="with-mark"><FolderMark folder={row.folder} small />{row.folder.name}</span></th>
                          {row.months.map((amount, index) => (
                            <td key={names[index]} className="num">
                              {amount > 0 ? <a href={linkTo('entries', { folder: row.folder.id, when: names[index] })} aria-label={`${row.folder.name} in ${monthLabel(names[index])}, ${money(amount)}`}>{wholeMoney(amount)}</a> : <span className="quiet">0</span>}
                            </td>
                          ))}
                          <td className="num">{wholeMoney(row.average)}</td>
                          <td className="num"><strong>{wholeMoney(row.total)}</strong></td>
                          <td className="num quiet">{grandTotal > 0 ? `${Math.round((row.total / grandTotal) * 100)}%` : '0%'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row">Total</th>
                      {months.map((row) => <td key={row.month} className="num">{wholeMoney(kind === 'expense' ? row.spent : row.cameIn)}</td>)}
                      <td className="num">{wholeMoney(sum(folders, (row) => row.average))}</td>
                      <td className="num"><strong>{wholeMoney(sum(folders, (row) => row.total))}</strong></td>
                      <td className="num quiet">{sum(folders, (row) => row.total) > 0 ? '100%' : '0%'}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
            {to === thisMonth && folders.length > 0 && <p className="quiet">{whole.length > 0 ? `${monthName(thisMonth)} isn’t over yet, so the averages leave it out.` : `${monthName(thisMonth)} isn’t over yet, so the averages will still change.`}</p>}
          </Panel>

          <div className="columns">
            <div>
              {spots.length > 0 && (
                <Panel title="Where it goes">
                  <BarList
                    rows={spots.slice(0, manyPlaces ? 30 : 10).map((place) => ({
                      id: place.key, name: <a href={linkTo('entries', { q: place.name, kind: 'expense' })}>{place.name}</a>, value: place.total, text: money(place.total),
                      detail: place.visits > 1 ? `${place.visits} times, ${money(place.average)} each` : 'once',
                    }))}
                  />
                  {!manyPlaces && spots.length > 10 && <button type="button" className="btn btn-block" onClick={() => setManyPlaces(true)}>Show more</button>}
                </Panel>
              )}
              {tags.length > 0 && (
                <Panel title="Tags">
                  <BarList rows={tags.slice(0, 12).map((tag) => ({ id: tag.tag, name: <a href={linkTo('entries', { tag: tag.tag })}>#{tag.tag}</a>, value: tag.total, text: money(tag.total), detail: plural(tag.count, 'entry', 'entries') }))} />
                </Panel>
              )}
            </div>
            <div>
              <Panel title="By day of the week" note="Average spent on each day, counting the days you spent nothing.">
                <ColumnChart
                  label="Average spending for each day of the week." format={money} axis={wholeMoney} height={190}
                  names={DAYS.map((day) => day.slice(0, 3))} titles={DAYS} sets={[{ name: 'Average', tone: 'spent', values: weekdays.map((day) => day.average) }]}
                  table={{ head: ['Day', 'Average', 'Total'], rows: weekdays.map((day) => [DAYS[day.day], money(day.average), money(day.total)]) }}
                />
              </Panel>
              {top.length > 0 && <Panel title="Biggest purchases" note="One for each place, without your bills."><div className="rows">{top.map((entry) => <EntryRow key={entry.id} entry={entry} showDate />)}</div></Panel>}
              {indexes.length > 0 && (
                <Panel title="Prices across the US" note={`How much more things cost than a year earlier, from the Bureau of Labor Statistics for ${monthLabel(monthOf(indexes[0].latestDate))}.`}>
                  <dl className="sums">
                    {indexes.map((series) => (
                      <div key={series.key}>
                        <dt><a href={series.sourceUrl} target="_blank" rel="noreferrer">{averageName(series.key, series.label)}</a>{series.group === 'utility' && <small> · ${series.latestValue.toFixed(3)}/{series.unit}</small>}</dt>
                        <dd>{series.yoyPct === null ? 'Not published' : `${series.yoyPct > 0 ? '+' : series.yoyPct < 0 ? '−' : ''}${Math.abs(series.yoyPct).toFixed(1)}%`}</dd>
                      </div>
                    ))}
                  </dl>
                </Panel>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}

export function TrendsPage({ params }: { params: URLSearchParams }) {
  const { view } = useApp();
  const [range, setRange] = useState(() => {
    try { return sessionStorage.getItem('ledger-trends-range') || '6'; } catch { return '6'; }
  });
  const updateRange = (next: string) => {
    setRange(next);
    try { sessionStorage.setItem('ledger-trends-range', next); } catch { /* ignore */ }
  };
  const goalsTab = params.get('view') === 'goals';
  return (
    <>
      <PageHead title="Trends" />
      <nav className="tabs" aria-label="Trends">
        <a href={linkTo('trends')} aria-current={goalsTab ? undefined : 'page'}>Overview</a>
        <a href={linkTo('trends', { view: 'goals' })} aria-current={goalsTab ? 'page' : undefined}>Goals{view.goals.length > 0 ? ` (${view.goals.length})` : ''}</a>
      </nav>
      {goalsTab ? <GoalsView /> : <TrendsOverview range={range} setRange={updateRange} />}
    </>
  );
}
