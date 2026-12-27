import { useMemo, useState } from 'react';
import { linkTo, useApp } from '../context';
import { averageName } from '../data/averages';
import { addMonths, daysBetween, firstOf, lastOf, monthLabel, monthName, monthOf, shortMonth } from '../lib/dates';
import { money, plural, round2, sum, wholeMoney } from '../lib/money';
import { biggest, byMonth, byTag, byWeekday, foldersByMonth, places } from '../lib/trends';
import type { Kind } from '../types';
import { BarList, ColumnChart, Legend } from '../ui/charts';
import { Choice, SelectField } from '../ui/fields';
import { FolderMark } from '../ui/icons';
import { Empty, EntryRow, Figures, PageHead, Panel, type Figure } from '../ui/parts';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function TrendsPage() {
  const { view, now, averages } = useApp();
  const [range, setRange] = useState('6');
  const [kind, setKind] = useState<Kind>('expense');
  const [manyPlaces, setManyPlaces] = useState(false);
  const thisMonth = monthOf(now);

  const first = useMemo(() => view.entries.reduce((low, entry) => (entry.date < low ? entry.date : low), now), [view.entries, now]);
  const from = range === 'all' ? monthOf(first) : range === 'year' ? `${now.slice(0, 4)}-01` : range === 'last-year' ? `${Number(now.slice(0, 4)) - 1}-01` : addMonths(thisMonth, 1 - Number(range));
  const to = range === 'last-year' ? `${Number(now.slice(0, 4)) - 1}-12` : thisMonth;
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
  const indexes = averages?.series.filter((series) => series.group === 'index') ?? [];

  if (view.entries.length === 0) {
    return (
      <>
        <PageHead title="Trends" />
        <Empty title="Nothing to compare yet"><p>Once you have a few weeks of entries, this page shows how your months, folders and places compare.</p></Empty>
      </>
    );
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
      <PageHead title="Trends">
        <SelectField label="Time" value={range} onChange={setRange} wrap="bare">
          <option value="3">Last 3 months</option>
          <option value="6">Last 6 months</option>
          <option value="12">Last 12 months</option>
          <option value="year">This year</option>
          <option value="last-year">Last year</option>
          <option value="all">Everything</option>
        </SelectField>
      </PageHead>
      {entries.length === 0 ? <Panel><p className="quiet">No entries in that time.</p></Panel> : (
        <>
          <Panel><Figures items={figures} /></Panel>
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
                      <td className="num quiet">100%</td>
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
                      <div key={series.key}><dt><a href={series.sourceUrl} target="_blank" rel="noreferrer">{averageName(series.key, series.label)}</a></dt><dd>{series.yoyPct === null ? 'Not published' : `${series.yoyPct > 0 ? '+' : series.yoyPct < 0 ? '−' : ''}${Math.abs(series.yoyPct).toFixed(1)}%`}</dd></div>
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
