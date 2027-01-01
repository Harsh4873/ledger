import { Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { drop, newId, put, useApp } from '../context';
import { averageName } from '../data/averages';
import { findProducts, type Product } from '../data/foods';
import { addMonthsToDate, dateLabel, daysBetween, isDate, shortDate } from '../lib/dates';
import { money, readAmount } from '../lib/money';
import { averageFor, averageKeyFor, priceEach, storeNames } from '../lib/prices';
import { canCompare, pricePer, pricePerText, sizeText, unitMoney, unitPer, unitsLike } from '../lib/units';
import type { AverageSeries, PriceBookItem, PriceObservation, PriceUnit } from '../types';
import { Legend, LineChart } from '../ui/charts';
import { Dialog } from '../ui/Dialog';
import { Field, NumberField, SelectField, TextField, UnitSelect } from '../ui/fields';

/** Saved prices as dots, with the public average as a line behind them. */
function PriceHistory({ item, average }: { item: PriceBookItem; average: ReturnType<typeof averageFor> }) {
  const { now } = useApp();
  const seen = item.observations
    .flatMap((price) => {
      const each = priceEach(item, price);
      return each === null ? [] : [{ date: price.date, title: `${dateLabel(price.date, now)}, ${price.store || 'no store'}`, each, average: null as number | null }];
    })
    .sort((a, b) => a.date.localeCompare(b.date));
  if (seen.length < 2) return null;
  const first = seen[0].date;
  const unit = average?.series.unit as PriceUnit | undefined;
  const published = unit
    ? average!.series.history.filter((point) => point.date >= addMonthsToDate(first, -1)).map((point) => ({
      date: point.date, title: dateLabel(point.date, now), each: null as number | null, average: pricePer(point.value, 1, unit, item.compareUnit),
    }))
    : [];
  const points = [...published, ...seen].sort((a, b) => a.date.localeCompare(b.date));
  const start = points[0].date;
  const last = points.length - 1;
  return (
    <>
      <Legend items={[['accent', 'Prices you saved'], ...(published.length > 1 ? [['quiet', 'US average'] as const] : [])]} />
      <LineChart
        label={`Prices for ${item.name} per ${unitPer(item.compareUnit)}, from ${dateLabel(first, now)} to ${dateLabel(seen[seen.length - 1].date, now)}.`}
        format={unitMoney} fromZero={false} height={190}
        titles={points.map((point) => point.title)}
        at={points.map((point) => daysBetween(start, point.date))}
        lines={[
          ...(published.length > 1 ? [{ name: 'US average', tone: 'quiet' as const, values: points.map((point) => point.average) }] : []),
          { name: 'Price', tone: 'accent' as const, dots: 'only' as const, values: points.map((point) => point.each) },
        ]}
        xLabels={[...new Set([0, Math.floor(last / 2), last])].map((at) => ({ at, text: shortDate(points[at].date) }))}
        table={{ head: ['When', `Per ${unitPer(item.compareUnit)}`], rows: [...seen].reverse().map((point) => [point.title, unitMoney(point.each)]) }}
      />
    </>
  );
}

function ProductSearch({ start, onPick }: { start: string; onPick: (product: Product) => void }) {
  const [query, setQuery] = useState(start);
  const [state, setState] = useState<{ status: 'idle' | 'looking' | 'done' | 'failed'; found: Product[] }>({ status: 'idle', found: [] });
  async function look() {
    if (!query.trim()) return;
    setState({ status: 'looking', found: [] });
    try {
      setState({ status: 'done', found: await findProducts(query) });
    } catch {
      setState({ status: 'failed', found: [] });
    }
  }
  return (
    <div className="lookup">
      <div className="inline-form">
        <input
          className="input" aria-label="Product name or barcode" placeholder="Product name or barcode" value={query} onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            void look();
          }}
        />
        <button type="button" className="btn" onClick={() => void look()} disabled={state.status === 'looking'}>{state.status === 'looking' ? 'Looking' : 'Look up'}</button>
      </div>
      <p className="field-hint" role="status">
        {state.status === 'failed' && 'Open Food Facts didn’t answer. Check your connection or fill it in yourself.'}
        {state.status === 'done' && state.found.length === 0 && 'Nothing found. Try the barcode, or fill it in yourself.'}
        {(state.status === 'idle' || state.status === 'looking') && 'Fills in the name, brand and size from Open Food Facts, a free public database.'}
      </p>
      {state.found.length > 0 && (
        <ul className="rows">
          {state.found.map((product, index) => (
            <li key={`${product.barcode || product.name}-${index}`}>
              <button type="button" className="row" onClick={() => onPick(product)}>
                <span className="row-main"><strong>{product.name}</strong><span className="row-notes">{product.brand && <span>{product.brand}</span>}{product.size && <span>{product.size}</span>}</span></span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const startUnit = (series: AverageSeries | undefined): PriceUnit | undefined => (series && ['lb', 'gal', 'doz'].includes(series.unit) ? series.unit as PriceUnit : undefined);

/** Add or change an item, and save what it costs somewhere. */
export function ItemDialog({ item, name: startName = '', onClose }: { item?: PriceBookItem; name?: string; onClose: () => void }) {
  const { view, now, averages, save } = useApp();
  const groceries = averages?.series.filter((series) => series.group === 'grocery') ?? [];
  const [name, setName] = useState(item?.name ?? startName);
  const [brand, setBrand] = useState(item?.brand ?? '');
  const [category, setCategory] = useState(item?.category ?? '');
  const [barcode, setBarcode] = useState(item?.barcode ?? '');
  const [pickedKey, setPickedKey] = useState<string | null>(item ? item.benchmarkKey ?? '' : null);
  const key = pickedKey ?? averageKeyFor(name) ?? '';
  const [pickedUnit, setPickedUnit] = useState<PriceUnit | null>(item?.compareUnit ?? null);
  const compareUnit = pickedUnit ?? startUnit(groceries.find((series) => series.key === key)) ?? 'oz';
  const [observations, setObservations] = useState<PriceObservation[]>(item?.observations ?? []);
  const latest = [...observations].sort((a, b) => b.date.localeCompare(a.date))[0];
  const [store, setStore] = useState('');
  const [price, setPrice] = useState('');
  const [quantity, setQuantity] = useState(latest ? String(latest.quantity) : '1');
  const [pickedSize, setPickedSize] = useState<PriceUnit | null>(latest?.unit ?? null);
  const sizeUnit = pickedSize ?? compareUnit;
  const [date, setDate] = useState(now);
  const [looking, setLooking] = useState(false);
  const [tried, setTried] = useState(false);

  const paid = readAmount(price);
  const amount = readAmount(quantity);
  const each = paid !== null && amount !== null ? pricePer(paid, amount, sizeUnit, compareUnit) : null;
  const adding = price.trim() !== '' || store.trim() !== '';
  const problems = {
    name: name.trim() ? null : 'Give it a name.',
    price: !adding || (paid !== null && paid > 0) ? null : 'Enter a price.',
    quantity: !adding || (amount !== null && amount > 0 && each !== null) ? null : each === null && amount !== null && amount > 0 ? `Use a unit comparable with ${unitPer(compareUnit)}.` : 'Enter a size.',
    store: !adding || store.trim() ? null : 'Which store?',
    date: !adding || isDate(date) ? null : 'Pick a date.',
  };
  const draft: PriceBookItem = {
    id: item?.id ?? 'draft', name: name.trim(), brand: brand.trim(), category: category.trim(), compareUnit, observations,
    ...(barcode.trim() ? { barcode: barcode.trim() } : {}),
    ...(key ? { benchmarkKey: key } : {}),
  };
  const average = averageFor(draft, averages?.series ?? []);
  const stores = useMemo(() => storeNames(view.items, view.shopping), [view.items, view.shopping]);
  const categories = useMemo(() => [...new Set(view.items.map((other) => other.category).filter(Boolean))].sort(), [view.items]);

  function submit() {
    setTried(true);
    if (Object.values(problems).some(Boolean)) return;
    const added: PriceObservation[] = adding && paid && amount ? [{
      id: newId('price'), date, store: store.trim(), price: paid, quantity: amount, unit: sizeUnit, unitPrice: each ?? 0,
    }] : [];
    save([put('priceBook', { ...draft, id: item?.id ?? newId('item'), observations: [...observations, ...added] })], added.length ? `Saved ${draft.name}, ${money(paid!)} at ${added[0].store}` : `Saved ${draft.name}`);
    onClose();
  }

  return (
    <Dialog
      title={item ? item.name : 'Add an item'} onClose={onClose} onSubmit={submit} dirty={Boolean(item || name || price)}
      actions={(
        <>
          {item && (
            <button type="button" className="btn btn-danger" onClick={() => {
              save([drop('priceBook', item.id)], `Deleted ${item.name}`);
              onClose();
            }}
            >Delete
            </button>
          )}
          <button type="submit" className="btn btn-primary push">Save</button>
        </>
      )}
    >
      {!item && (looking
        ? (
          <ProductSearch
            start={name} onPick={(product) => {
              setName(product.name);
              setBrand(product.brand);
              setBarcode(product.barcode);
              if (product.quantity && product.unit) {
                setQuantity(String(product.quantity));
                setPickedSize(product.unit);
                if (!canCompare(product.unit, compareUnit)) setPickedUnit(product.unit);
              }
              setLooking(false);
            }}
          />
        )
        : <button type="button" className="btn" onClick={() => setLooking(true)}>Look up a product or barcode</button>)}
      <TextField label="Name" value={name} onChange={setName} autoFocus={!item} autoComplete="off" autoCapitalize="words" error={tried ? problems.name : null} />

      {item && <PriceHistory item={{ ...draft, observations }} average={average} />}

      <fieldset className="group">
        <legend>{item ? 'Add a price' : 'What it costs'}</legend>
        <div className="field-row">
          <TextField label="Store" value={store} onChange={setStore} suggest={stores} autoComplete="off" autoCapitalize="words" error={tried ? problems.store : null} wrap="grow" />
          <NumberField label="Price" unit="$" value={price} onChange={setPrice} error={tried ? problems.price : null} wrap="grow" />
        </div>
        <div className="field-row">
          <NumberField label="Size" value={quantity} onChange={setQuantity} error={tried ? problems.quantity : null} wrap="grow" />
          <UnitSelect label="Unit" long value={sizeUnit} onChange={(unit) => { setPickedSize(unit); if (!item && !pickedUnit && !canCompare(unit, compareUnit)) setPickedUnit(unit); }} wrap="grow" />
          <Field label="Date" className="grow" error={tried ? problems.date : null}>
            {(props) => <input {...props} type="date" className="input" value={date} onChange={(event) => setDate(event.target.value)} />}
          </Field>
        </div>
        {adding && paid && amount ? (
          <p className="field-hint">
            {each === null ? `A price per ${unitPer(sizeUnit)} can’t be compared with one per ${unitPer(compareUnit)}. Choose units that measure the same thing.`
              : `${pricePerText(each, compareUnit)}${average ? `. The US average is ${unitMoney(average.each)}` : ''}`}
          </p>
        ) : null}
      </fieldset>

      {observations.length > 0 && (
        <section>
          <h3 className="rows-title">Saved prices</h3>
          <ul className="plain history">
            {[...observations].sort((a, b) => b.date.localeCompare(a.date)).map((seen) => {
              const perUnit = priceEach(draft, seen);
              return (
                <li key={seen.id}>
                  <span>{seen.store || 'No store'}<small>{dateLabel(seen.date, now)}, {money(seen.price)} for {sizeText(seen.quantity, seen.unit)}</small></span>
                  <span>{perUnit === null ? 'Not comparable' : unitMoney(perUnit)}</span>
                  <button type="button" className="icon-btn" aria-label={`Remove ${money(seen.price)} at ${seen.store}`} onClick={() => setObservations(observations.filter((other) => other.id !== seen.id))}><Trash2 size={16} aria-hidden="true" /></button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <details className="more">
        <summary>More</summary>
        <div className="field-row">
          <UnitSelect label="Compare prices per" long value={compareUnit} onChange={setPickedUnit} units={latest ? unitsLike(latest.unit) : undefined} wrap="grow" />
          <SelectField label="US average to compare with" value={key} onChange={setPickedKey} wrap="grow">
            <option value="">None</option>
            {groceries.map((series) => <option key={series.key} value={series.key}>{averageName(series.key, series.label)}</option>)}
          </SelectField>
        </div>
        <div className="field-row">
          <TextField label="Brand" value={brand} onChange={setBrand} autoComplete="off" wrap="grow" />
          <TextField label="Aisle or type" value={category} onChange={setCategory} suggest={categories} autoComplete="off" wrap="grow" />
          <TextField label="Barcode" value={barcode} onChange={setBarcode} autoComplete="off" inputMode="numeric" wrap="grow" />
        </div>
      </details>
    </Dialog>
  );
}
