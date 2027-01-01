import { Plus, Download } from 'lucide-react';
import { useMemo, useState } from 'react';
import { download, put, useApp } from '../context';
import { GAS_REGIONS } from '../data/averages';
import { addMonthsToDate, dateLabel, daysBetween, monthOf, shortDate } from '../lib/dates';
import { fillUps, fillUpsCsv, gasTotals, stations, type FillUp } from '../lib/gas';
import { fuelPrice, money, plural } from '../lib/money';
import type { GasRegion } from '../types';
import { Legend, LineChart } from '../ui/charts';
import { Choice, SelectField } from '../ui/fields';
import { FolderMark } from '../ui/icons';
import { Empty, Figures, PageHead, Panel, type Figure } from '../ui/parts';

type Range = '3' | '12' | 'all';

const cents = (value: number) => {
  const amount = Math.abs(value) * 100;
  return Math.round(amount) >= 100 ? money(Math.abs(value)) : `${amount < 10 ? amount.toFixed(1).replace(/\.0$/, '') : Math.round(amount)}¢`;
};

function Section({ fills, electric, region }: { fills: readonly FillUp[]; electric?: boolean; region: string }) {
  const { now, editEntry, folderOf } = useApp();
  const [all, setAll] = useState(false);
  const unit = electric ? 'kWh' : 'gallon';
  const sums = gasTotals(fills);
  const places = stations(fills);
  const measured = fills.filter((fill) => fill.mpg);
  const compared = fills.some((fill) => fill.average);
  const dropped = fills.filter((fill) => fill.odometerDropped).length;
  const distance = electric ? 'miles per kWh' : 'miles per gallon';
  const span = (list: readonly FillUp[]) => list.map((fill) => daysBetween(list[0].entry.date, fill.entry.date));
  const labels = (list: readonly FillUp[]) => [...new Set([0, Math.floor((list.length - 1) / 2), list.length - 1])].map((at) => ({ at, text: shortDate(list[at].entry.date) }));

  const figures: Figure[] = [
    { label: 'Spent', value: money(sums.spent), detail: `${plural(fills.length, electric ? 'charge' : 'fill-up')}, ${sums.gallons.toFixed(1)} ${electric ? 'kWh' : 'gallons'}` },
    { label: `Price per ${unit}`, value: sums.price === null ? 'None yet' : fuelPrice(sums.price), detail: 'over everything you bought' },
    {
      label: electric ? 'Miles per kWh' : 'Miles per gallon', value: sums.mpg === null ? 'Not yet' : sums.mpg.toFixed(1),
      detail: sums.mpg === null ? 'Needs the odometer at two full tanks' : `over ${Math.round(sums.miles).toLocaleString()} miles`,
    },
    ...(sums.costPerMile === null ? [] : [{ label: 'Cost per mile', value: cents(sums.costPerMile), detail: 'fuel only' }]),
  ];

  return (
    <>
      <Panel>
        <Figures items={figures} />
        {sums.versusAverage !== null && (
          <p className="panel-lead">
            {Math.abs(sums.versusAverage) < 0.005 ? `You paid about the ${region} average.`
              : `You paid ${cents(sums.versusAverage)} a gallon ${sums.versusAverage < 0 ? 'less' : 'more'} than the ${region} average in the same weeks, about ${money(Math.abs(sums.versusAverage) * sums.comparedGallons)} in all.`}
          </p>
        )}
        {dropped > 0 && <p className="notice">{plural(dropped, 'odometer reading')} {dropped === 1 ? 'is' : 'are'} lower than the one before, so {dropped === 1 ? 'that stretch isn’t' : 'those stretches aren’t'} counted. Check for a typo.</p>}
      </Panel>
      <div className="columns">
        <div>
          {fills.length >= 2 && (
            <Panel title="What you paid">
              {compared && <Legend items={[['accent', 'You'], ['quiet', `${region} average`]]} />}
              <LineChart
                label={`Price per ${unit} at each fill-up, from ${dateLabel(fills[0].entry.date, now)} to ${dateLabel(fills[fills.length - 1].entry.date, now)}.`}
                format={fuelPrice} axis={(value) => `$${value.toFixed(2)}`} fromZero={false} height={210}
                titles={fills.map((fill) => `${dateLabel(fill.entry.date, now)}, ${fill.entry.merchant}`)}
                at={span(fills)}
                lines={[
                  ...(compared ? [{ name: `${region} average`, tone: 'quiet' as const, values: fills.map((fill) => fill.average?.value ?? null) }] : []),
                  { name: 'You', tone: 'accent' as const, dots: true, values: fills.map((fill) => fill.price) },
                ]}
                xLabels={labels(fills)}
                table={{
                  head: ['Fill-up', 'You', ...(compared ? ['Average'] : [])],
                  rows: [...fills].reverse().map((fill) => [`${dateLabel(fill.entry.date, now)}, ${fill.entry.merchant}`, fuelPrice(fill.price), ...(compared ? [fill.average ? fuelPrice(fill.average.value) : 'Not published'] : [])]),
                }}
              />
            </Panel>
          )}
          {measured.length >= 2 && (
            <Panel title={electric ? 'Miles per kWh' : 'Miles per gallon'}>
              <LineChart
                label={`${distance} from one full tank to the next.`}
                format={(value) => `${value.toFixed(1)} ${distance}`} axis={(value) => String(value)} fromZero={false} height={190}
                titles={measured.map((fill) => dateLabel(fill.entry.date, now))}
                at={span(measured)}
                lines={[{ name: 'Measured', tone: 'accent', dots: true, values: measured.map((fill) => fill.mpg!) }]}
                reference={sums.mpg === null ? null : { value: sums.mpg, label: `Average ${sums.mpg.toFixed(1)}` }}
                xLabels={labels(measured)}
                table={{ head: ['Full tank', 'Miles', distance], rows: [...measured].reverse().map((fill) => [dateLabel(fill.entry.date, now), Math.round(fill.miles!).toLocaleString(), fill.mpg!.toFixed(1)]) }}
              />
            </Panel>
          )}
        </div>
        <div>
          {places.length > 0 && (
            <Panel title="Stations" note={places.length > 1 && places.every((place) => place.versusAverage !== null) ? 'Cheapest first, going by the average in the weeks you were there.' : undefined}>
              <ul className="rows">
                {places.slice(0, 8).map((place) => (
                  <li key={place.name} className="row">
                    <span className="row-main">
                      <strong>{place.name}</strong>
                      <span className="row-notes">
                        <span>{plural(place.visits, 'visit')}</span>
                        <span>last {dateLabel(place.lastDate, now)} at {fuelPrice(place.lastPrice)}</span>
                      </span>
                    </span>
                    <span className="row-amount">{fuelPrice(place.price)}{place.versusAverage !== null && <small>{cents(place.versusAverage)} {place.versusAverage <= 0 ? 'under' : 'over'} average</small>}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          <Panel title={electric ? 'Charges' : 'Fill-ups'}>
            <ul className="rows">
              {[...fills].reverse().slice(0, all ? undefined : 8).map((fill) => (
                <li key={fill.entry.id}>
                  <button type="button" className="row" onClick={() => editEntry(fill.entry)}>
                    <FolderMark folder={folderOf(fill.entry.folderId, 'expense')} />
                    <span className="row-main">
                      <strong>{fill.entry.merchant}</strong>
                      <span className="row-notes">
                        <span>{dateLabel(fill.entry.date, now)}</span>
                        <span>{fill.gallons} {electric ? 'kWh' : 'gal'} at {fuelPrice(fill.price)}</span>
                        {fill.mpg && <span>{fill.mpg.toFixed(1)} {electric ? 'mi/kWh' : 'mpg'}</span>}
                        {fill.entry.partialFill && <span>Part fill</span>}
                        {!fill.entry.odometer && <span>No odometer</span>}
                      </span>
                    </span>
                    <span className="row-amount">{money(fill.total)}</span>
                  </button>
                </li>
              ))}
            </ul>
            {!all && fills.length > 8 && <button type="button" className="btn btn-block" onClick={() => setAll(true)}>Show all {fills.length}</button>}
          </Panel>
        </div>
      </div>
    </>
  );
}

export function GasPage() {
  const { view, now, averages, addEntry, save } = useApp();
  const [range, setRange] = useState<Range>('12');
  const regionKey = view.settings.gasBenchmarkKey;
  const region = regionKey === 'gas_us' ? 'US' : GAS_REGIONS[regionKey];
  const prices = averages?.series.filter((series) => series.group === 'gas') ?? [];
  const series = prices.find((entry) => entry.key === regionKey);
  const { fuel, charging } = useMemo(() => {
    const isElectric = (entry: (typeof view.entries)[number]) => entry.fuelGrade === 'ev';
    return {
      fuel: fillUps(view.entries.filter((entry) => !isElectric(entry)), series),
      charging: fillUps(view.entries.filter(isElectric)),
    };
  }, [view.entries, series]);
  const since = range === 'all' ? '' : addMonthsToDate(now, -Number(range));
  const recent = (fills: readonly FillUp[]) => fills.filter((fill) => fill.entry.date > since);
  const [shownFuel, shownCharging] = [recent(fuel), recent(charging)];
  const any = fuel.length + charging.length > 0;

  return (
    <>
      <PageHead title="Gas">
        {any && (
          <button type="button" className="btn" onClick={() => download(`ledger-gas-${now}.csv`, fillUpsCsv([...fuel, ...charging]), 'text/csv')}>
            <Download size={18} aria-hidden="true" />Download CSV
          </button>
        )}
        <button type="button" className="btn btn-primary" onClick={() => addEntry({ kind: 'expense', folderId: 'f_gas' })}><Plus size={18} aria-hidden="true" />Add fill-up</button>
      </PageHead>
      {!any && (
        <Empty title="No fill-ups yet">
          <p>Add one with the gallons and the odometer. After two full tanks you’ll see miles per gallon, what a mile costs, and how your price compares with the average that week.</p>
        </Empty>
      )}
      {any && (
        <Choice label="Show" value={range} onChange={setRange} options={[['3', '3 months'], ['12', '12 months'], ['all', 'Everything']] as const} />
      )}
      {any && shownFuel.length + shownCharging.length === 0 && <Panel><p className="quiet">No fill-ups in that time.</p></Panel>}
      {shownFuel.length > 0 && <Section fills={shownFuel} region={region} />}
      {shownCharging.length > 0 && <Section fills={shownCharging} electric region={region} />}

      {prices.length > 0 && (
        <Panel title="Gas prices this week" note={`Regular gas, from the Energy Information Administration for the week of ${dateLabel(prices[0].latestDate, now)}.`}>
          <SelectField
            label="Compare mine with" value={regionKey}
            onChange={(key) => save([put('meta', { ...view.settings, gasBenchmarkKey: key as GasRegion })], `Comparing with ${key === 'gas_us' ? 'the US average' : GAS_REGIONS[key as GasRegion]}`)}
          >
            {Object.entries(GAS_REGIONS).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </SelectField>
          <div className="table-scroll">
            <table>
              <thead><tr><th scope="col">Region</th><th scope="col" className="num">A gallon</th><th scope="col" className="num">In a year</th></tr></thead>
              <tbody>
                {prices.map((entry) => (
                  <tr key={entry.key} className={entry.key === regionKey ? 'is-here' : undefined}>
                    <th scope="row"><a href={entry.sourceUrl} target="_blank" rel="noreferrer">{GAS_REGIONS[entry.key as GasRegion] ?? entry.label}</a></th>
                    <td className="num">{fuelPrice(entry.latestValue)}</td>
                    <td className="num">{entry.yoyPct === null ? 'Not published' : `${entry.yoyPct > 0 ? '+' : entry.yoyPct < 0 ? '−' : ''}${Math.abs(entry.yoyPct).toFixed(0)}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {series && (
            <LineChart
              label={`Weekly price of regular gas, ${region}, over the last year.`} format={fuelPrice} axis={(value) => `$${value.toFixed(2)}`} fromZero={false} height={190}
              titles={series.history.slice(-53).map((point) => `Week of ${dateLabel(point.date, now)}`)}
              lines={[{ name: region === 'US' ? 'US average' : region, tone: 'accent', values: series.history.slice(-53).map((point) => point.value) }]}
              xLabels={series.history.slice(-53).flatMap((point, at, list) => (at === 0 || monthOf(point.date) !== monthOf(list[at - 1].date) ? [{ at, text: shortDate(point.date).split(' ')[0] }] : []))}
              table={{ head: ['Week', 'A gallon'], rows: [...series.history.slice(-53)].reverse().map((point) => [dateLabel(point.date, now), fuelPrice(point.value)]) }}
            />
          )}
        </Panel>
      )}
    </>
  );
}
