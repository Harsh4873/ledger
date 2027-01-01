import { Copy, Download, Pencil, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { download, linkTo, newId, put, useApp } from '../context';
import { averageName } from '../data/averages';
import { agoLabel, fullDate, isDate, monthLabel, monthOf, today } from '../lib/dates';
import { money, plural, readAmount, round2, sum } from '../lib/money';
import { atCheapest, averageFor, bestPrice, byStore, findItem, planTrip, pricesCsv, saving, shoppingListText, storeNames, storePrices } from '../lib/prices';
import { pricePer, pricePerText, sizeText, unitMoney, unitShort } from '../lib/units';
import type { Entry, ListItem, PriceBookItem } from '../types';
import { Dialog } from '../ui/Dialog';
import { Field, NumberField, TextField } from '../ui/fields';
import { Empty, PageHead, Panel } from '../ui/parts';
import { ItemDialog } from './ItemDialog';

const listRecord = (items: readonly ListItem[]) => put('meta', { id: 'shopping', items: [...items] });

const lineTotal = (line: ListItem) => round2(line.estimatedPrice * line.qty);

function ListItemDialog({ line, onSave, onRemove, onClose }: { line: ListItem; onSave: (line: ListItem) => void; onRemove: () => void; onClose: () => void }) {
  const { view, now } = useApp();
  const [name, setName] = useState(line.name);
  const [store, setStore] = useState(line.store);
  const [price, setPrice] = useState(line.estimatedPrice ? String(line.estimatedPrice) : '');
  const [qty, setQty] = useState(String(line.qty));
  const item = view.items.find((entry) => entry.id === line.itemId) ?? findItem(view.items, name);
  const prices = item ? storePrices(item, now) : [];
  return (
    <Dialog
      title={line.name} onClose={onClose}
      onSubmit={() => {
        onSave({ ...line, name: name.trim() || line.name, store: store.trim(), estimatedPrice: Math.max(0, readAmount(price) ?? 0), qty: Math.max(1, Math.round(readAmount(qty) ?? 1)), ...(item ? { itemId: item.id } : {}) });
        onClose();
      }}
      actions={<><button type="button" className="btn btn-danger" onClick={() => { onRemove(); onClose(); }}>Remove</button><button type="submit" className="btn btn-primary push">Save</button></>}
    >
      <TextField label="Item" value={name} onChange={setName} autoComplete="off" />
      <div className="field-row">
        <TextField label="Store" value={store} onChange={setStore} suggest={storeNames(view.items, view.shopping)} autoComplete="off" wrap="grow" />
        <NumberField label="Price each" unit="$" value={price} onChange={setPrice} wrap="grow" />
        <NumberField label="How many" value={qty} onChange={setQty} wrap="grow" />
      </div>
      {prices.length > 0 && (
        <section>
          <h3 className="rows-title">Prices you saved</h3>
          <ul className="rows">
            {prices.map((seen) => (
              <li key={seen.store}>
                <button type="button" className="row" onClick={() => { setStore(seen.store); setPrice(String(seen.seen.price)); }}>
                  <span className="row-main"><strong>{seen.store}</strong><span className="row-notes"><span>{pricePerText(seen.each, item!.compareUnit)}</span><span>{agoLabel(seen.seen.date, now)}</span></span></span>
                  <span className="row-amount">{money(seen.seen.price)}<small>{sizeText(seen.seen.quantity, seen.seen.unit)}</small></span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Dialog>
  );
}

/** Turn what was bought into entries, one for each store, and remember the prices. */
function FinishDialog({ bought, onClose }: { bought: readonly ListItem[]; onClose: () => void }) {
  const { view, now, guess, save } = useApp();
  const [prices, setPrices] = useState<Record<string, string>>(() => Object.fromEntries(bought.map((line) => [line.id, line.estimatedPrice ? String(line.estimatedPrice) : ''])));
  const [totals, setTotals] = useState<Record<string, string>>({});
  const [date, setDate] = useState(now);
  const [error, setError] = useState('');
  const stops = byStore(bought);
  const priceOf = (line: ListItem) => Math.max(0, readAmount(prices[line.id] ?? '') ?? 0);
  const listed = (items: readonly ListItem[]) => sum(items, (line) => priceOf(line) * line.qty);
  const paid = (stop: (typeof stops)[number]) => {
    const typed = totals[stop.store];
    return typed === undefined ? listed(stop.items) : Math.max(0, readAmount(typed) ?? 0);
  };
  const all = sum(stops, paid);

  function finish() {
    if (!isDate(date)) { setError('Pick a valid date.'); return; }
    if (!(all > 0)) { setError('Enter at least one price or store total above $0.'); return; }
    setError('');
    const at = Date.now();
    const entries = stops.flatMap((stop, index): Entry[] => {
      const amount = round2(paid(stop));
      if (!(amount > 0)) return [];
      const name = stop.store || 'Shopping';
      const folder = guess(name, 'expense');
      const groceries = view.folders.find((entry) => entry.id === 'f_groceries' && !entry.hidden);
      return [{
        id: newId('tx'), date, kind: 'expense', amount, currency: 'USD', amountUsd: amount, folderId: folder.why === 'none' && groceries ? groceries.id : folder.folderId,
        merchant: name, note: stop.items.slice(0, 6).map((line) => line.name).join(', ') + (stop.items.length > 6 ? ` and ${stop.items.length - 6} more` : ''),
        paymentMethod: view.settings.paymentMethod ?? 'card', tags: [], createdAtMs: at - index,
      }];
    });
    const changed = new Map<string, PriceBookItem>();
    for (const line of bought) {
      const price = priceOf(line);
      const item = view.items.find((entry) => entry.id === line.itemId);
      if (!item || !line.store || !(price > 0)) continue;
      const known = storePrices(item, now);
      const size = known.find((seen) => seen.store.toLowerCase() === line.store.trim().toLowerCase()) ?? known[0];
      if (!size) continue;
      const base = changed.get(item.id) ?? item;
      const { quantity, unit } = size.seen;
      changed.set(item.id, {
        ...base,
        observations: [...base.observations, { id: newId('price'), date, store: line.store.trim(), price, quantity, unit, unitPrice: pricePer(price, quantity, unit, item.compareUnit) ?? 0 }],
      });
    }
    const gone = new Set(bought.map((line) => line.id));
    save([
      ...entries.map((entry) => put('transactions', entry)),
      ...[...changed.values()].map((item) => put('priceBook', item)),
      listRecord(view.shopping.filter((line) => !gone.has(line.id))),
    ], `Added ${plural(entries.length, 'entry', 'entries')}${changed.size ? ` and ${plural(changed.size, 'price')}` : ''}`);
    onClose();
  }

  return (
    <Dialog title="Finish shopping" wide onClose={onClose} onSubmit={finish} dirty actions={<button type="submit" className="btn btn-primary push">Save {money(all)}</button>}>
      <p>Correct any prices from your receipt. Each store becomes one entry, and prices for items in your price book are saved there too.</p>
      <Field label="Date" error={error && !isDate(date) ? error : null}>{(props) => <input {...props} type="date" className="input" value={date} onChange={(event) => { setDate(event.target.value); setError(''); }} />}</Field>
      {error && isDate(date) && <p className="field-error" role="alert">{error}</p>}
      {stops.map((stop) => (
        <fieldset className="group" key={stop.store || 'none'}>
          <legend>{stop.store || 'No store chosen'}</legend>
          {stop.items.map((line) => {
            const item = view.items.find((entry) => entry.id === line.itemId);
            const savedSize = item ? storePrices(item, now).find((s) => s.store.toLowerCase() === line.store.trim().toLowerCase())?.seen ?? storePrices(item, now)[0]?.seen : undefined;
            return (
              <div className="priced" key={line.id}>
                <span>{line.name}{(line.qty > 1 || savedSize) && <small>{[line.qty > 1 ? `${line.qty} of them` : '', savedSize ? `price book size: ${sizeText(savedSize.quantity, savedSize.unit)}` : ''].filter(Boolean).join(' · ')}</small>}</span>
                <NumberField label={`Price of ${line.name}`} unit="$" value={prices[line.id] ?? ''} onChange={(value) => { setPrices({ ...prices, [line.id]: value }); setError(''); }} wrap="bare" />
              </div>
            );
          })}
          <div className="priced priced-total">
            <span>Total paid<small>Change it to include tax</small></span>
            <NumberField label={`Total paid at ${stop.store || 'no store'}`} unit="$" value={totals[stop.store] ?? (listed(stop.items) ? listed(stop.items).toFixed(2) : '')} onChange={(value) => setTotals({ ...totals, [stop.store]: value })} wrap="bare" />
          </div>
        </fieldset>
      ))}
    </Dialog>
  );
}

function ListView() {
  const { view, now, save } = useApp();
  const list = view.shopping;
  const [name, setName] = useState('');
  const [open, setOpen] = useState<ListItem | null>(null);
  const [finishing, setFinishing] = useState<ListItem[] | null>(null);
  const [copied, setCopied] = useState(false);
  const stops = byStore(list);
  const plan = useMemo(() => planTrip(list, view.items, now), [list, view.items, now]);
  const ticked = list.filter((line) => line.checked);
  const total = sum(list, lineTotal);
  const known = name.trim() ? findItem(view.items, name) : null;
  const best = known && bestPrice(known, now);
  const set = (items: readonly ListItem[], message?: string) => save([listRecord(items)], message);
  const cheapest = atCheapest(list, view.items, now);
  const couldSwitch = cheapest.some((line, index) => line.store !== list[index].store);

  function add() {
    if (!name.trim()) return;
    const again = list.find((line) => line.name.toLowerCase() === (known?.name ?? name.trim()).toLowerCase());
    if (again) set(list.map((line) => (line.id === again.id ? { ...line, qty: line.qty + 1, checked: false } : line)));
    else {
      set([...list, {
        id: newId('list'), name: known?.name ?? name.trim(), store: best?.store ?? '', estimatedPrice: best?.seen.price ?? 0, qty: 1, checked: false, ...(known ? { itemId: known.id } : {}),
      }]);
    }
    setName('');
  }

  return (
    <>
      <Panel>
        <form className="inline-form" onSubmit={(event) => { event.preventDefault(); add(); }}>
          <input className="input" aria-label="Item to buy" placeholder="Add something to buy" list="known-items" value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" autoCapitalize="sentences" />
          <datalist id="known-items">{view.items.map((item) => <option key={item.id} value={item.name} />)}</datalist>
          <button type="submit" className="btn btn-primary" disabled={!name.trim()}><Plus size={18} aria-hidden="true" />Add</button>
        </form>
        {best && known && <p className="field-hint">Cheapest at {best.store}, {money(best.seen.price)} for {sizeText(best.seen.quantity, best.seen.unit)}{best.old ? `, but that price is from ${agoLabel(best.seen.date, now)}` : ''}.</p>}
      </Panel>

      {list.length === 0 ? (
        <Empty title="Your list is empty"><p>Add what you need. Items from your price book come with their cheapest store and price.</p></Empty>
      ) : (
        <div className="columns">
          <div>
            {stops.map((stop) => (
              <Panel key={stop.store || 'none'} title={stop.store || (stops.length > 1 ? 'Any store' : 'To buy')} action={stop.total > 0 ? <span className="panel-total">{money(stop.total)}</span> : undefined}>
                <ul className="rows">
                  {stop.items.map((line) => (
                    <li key={line.id} className={line.checked ? 'list-line is-done' : 'list-line'}>
                      <label className="row row-pick">
                        <input type="checkbox" checked={line.checked} onChange={(event) => set(list.map((other) => (other.id === line.id ? { ...other, checked: event.target.checked } : other)))} />
                        <span className="row-main"><strong>{line.name}</strong>{line.qty > 1 && <span className="row-notes"><span>{line.qty} of them</span></span>}</span>
                        {line.estimatedPrice > 0 && <span className="row-amount">{money(lineTotal(line))}</span>}
                      </label>
                      <button type="button" className="icon-btn" aria-label={`Change ${line.name}`} onClick={() => setOpen(line)}><Pencil size={16} aria-hidden="true" /></button>
                    </li>
                  ))}
                </ul>
              </Panel>
            ))}
            <div className="page-actions">
              <button type="button" className="btn btn-primary" onClick={() => setFinishing(ticked.length > 0 ? ticked : list)}>{ticked.length > 0 && ticked.length < list.length ? `Finish with the ${ticked.length} ticked` : 'Finish shopping'}</button>
              {list.length >= 2 && (
                <button
                  type="button" className="btn"
                  onClick={() => {
                    const markAll = ticked.length < list.length;
                    set(list.map((line) => ({ ...line, checked: markAll })));
                  }}
                >
                  {ticked.length < list.length ? 'Tick all' : 'Untick all'}
                </button>
              )}
              <button
                type="button" className="btn"
                onClick={async () => {
                  const text = shoppingListText(list) || list.map((l) => `- ${l.name}`).join('\n');
                  try {
                    await navigator.clipboard.writeText(text);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1800);
                  } catch {
                    setCopied(false);
                  }
                }}
              ><Copy size={18} aria-hidden="true" />{copied ? 'Copied' : 'Copy list'}
              </button>
              {ticked.length > 0 && <button type="button" className="btn" onClick={() => set(list.filter((line) => !line.checked), `Removed ${plural(ticked.length, 'item')}`)}><Trash2 size={18} aria-hidden="true" />Remove ticked</button>}
            </div>
          </div>
          <div>
            <Panel title="What it should cost">
              <p className="figure">{money(total)}</p>
              {list.some((line) => !line.estimatedPrice) && <p className="quiet">{plural(list.filter((line) => !line.estimatedPrice).length, 'item')} without a price {list.filter((line) => !line.estimatedPrice).length === 1 ? 'isn’t' : 'aren’t'} counted.</p>}
              {plan.cheapest && plan.priced >= 2 && plan.oneStop.length > 0 && (
                <>
                  <h3 className="rows-title">One store or several</h3>
                  <dl className="sums">
                    <div><dt>Each item where it is cheapest<small>{plural(plan.cheapest.stores, 'store')}</small></dt><dd>{money(plan.cheapest.total)}</dd></div>
                    {plan.oneStop.slice(0, 4).map((stop) => (
                      <div key={stop.store}>
                        <dt>{stop.missing.length > 0 ? 'What you can price at' : 'Everything at'} {stop.store}{(stop.missing.length > 0 || stop.oldCount > 0) && <small>{[stop.missing.length > 0 ? `No price saved for ${stop.missing.slice(0, 3).join(', ')}${stop.missing.length > 3 ? ` and ${stop.missing.length - 3} more` : ''}` : '', stop.oldCount > 0 ? `${plural(stop.oldCount, 'older price')}` : ''].filter(Boolean).join(' · ')}</small>}</dt>
                        <dd>{money(stop.total)}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="quiet">For the same amount of each item, going by the prices you saved.</p>
                  {couldSwitch && <button type="button" className="btn btn-block" onClick={() => set(cheapest, 'Moved each item to its cheapest store')}>Use the cheapest store for each</button>}
                </>
              )}
            </Panel>
          </div>
        </div>
      )}
      {open && (
        <ListItemDialog
          line={open} onClose={() => setOpen(null)}
          onSave={(line) => set(list.map((other) => (other.id === line.id ? line : other)))}
          onRemove={() => set(list.filter((other) => other.id !== open.id), `Removed ${open.name}`)}
        />
      )}
      {finishing && <FinishDialog bought={finishing} onClose={() => setFinishing(null)} />}
    </>
  );
}

function PricesView() {
  const { view, now, averages, save } = useApp();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<{ item?: PriceBookItem; name?: string } | null>(null);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const items = view.items
    .filter((item) => words.every((word) => `${item.name} ${item.brand} ${item.category} ${item.observations.map((seen) => seen.store).join(' ')}`.toLowerCase().includes(word)))
    .sort((a, b) => a.name.localeCompare(b.name));
  const groceries = averages?.series.filter((series) => series.group === 'grocery') ?? [];
  const listed = new Set(view.shopping.map((line) => line.itemId));

  return (
    <>
      <Panel
        action={(
          <div className="inline-form grow">
            <input className="input" type="search" aria-label="Search your price book" placeholder="Search items, brands or stores" value={query} onChange={(event) => setQuery(event.target.value)} />
            <button type="button" className="btn btn-primary" onClick={() => setOpen({ name: query.trim() })}><Plus size={18} aria-hidden="true" />Add item</button>
          </div>
        )}
      >
        {view.items.length === 0 && <p className="quiet">Save what things cost at each store. Ledger turns every size into the same unit, so a 2-dozen carton and a single dozen can be compared.</p>}
        {view.items.length > 0 && items.length === 0 && <p className="quiet">Nothing matches.</p>}
        <ul className="rows">
          {items.map((item) => {
            const prices = storePrices(item, now);
            const best = prices[0];
            const less = saving(prices);
            const average = averageFor(item, averages?.series ?? []);
            return (
              <li key={item.id} className="list-line">
                <button type="button" className="row" onClick={() => setOpen({ item })}>
                  <span className="row-main">
                    <strong>{item.name}{item.brand && <small> {item.brand}</small>}</strong>
                    <span className="row-notes">
                      {!best && <span>No price that can be compared</span>}
                      {best && <span>{best.store}, {agoLabel(best.seen.date, now)}</span>}
                      {less && <span>{Math.round(less.share * 100)}% less than {less.store}</span>}
                      {best?.old && <span className="tone-text-warn">Worth checking again</span>}
                      {best && average && <span>US average {unitMoney(average.each)}</span>}
                    </span>
                  </span>
                  {best && <span className="row-amount">{unitMoney(best.each)}<small>{item.compareUnit === 'ct' ? 'each' : `per ${unitShort(item.compareUnit)}`}</small></span>}
                </button>
                <button
                  type="button" className="icon-btn" aria-label={listed.has(item.id) ? `${item.name} is on your list` : `Put ${item.name} on your list`} disabled={listed.has(item.id)}
                  onClick={() => save([listRecord([...view.shopping, { id: newId('list'), itemId: item.id, name: item.name, store: best?.store ?? '', estimatedPrice: best?.seen.price ?? 0, qty: 1, checked: false }])], `${item.name} is on your list`)}
                ><Plus size={18} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
        {view.items.length > 0 && <button type="button" className="btn" onClick={() => download(`ledger-prices-${now}.csv`, pricesCsv(view.items), 'text/csv')}><Download size={18} aria-hidden="true" />Download CSV</button>}
      </Panel>

      {groceries.length > 0 && (
        <Panel title="US average prices" note="Published each month by the Bureau of Labor Statistics. Items in your price book with the same name are compared with these.">
          <div className="table-scroll">
            <table>
              <thead><tr><th scope="col">Item</th><th scope="col" className="num">Price</th><th scope="col" className="num">In a year</th><th scope="col">Month</th></tr></thead>
              <tbody>
                {groceries.map((series) => (
                  <tr key={series.key}>
                    <th scope="row"><a href={series.sourceUrl} target="_blank" rel="noreferrer">{averageName(series.key, series.label)}</a></th>
                    <td className="num">{unitMoney(series.latestValue)} {series.unitLabel.replace('/', 'per')}</td>
                    <td className="num">{series.yoyPct === null ? 'Not published' : `${series.yoyPct > 0 ? '+' : series.yoyPct < 0 ? '−' : ''}${Math.abs(series.yoyPct).toFixed(0)}%`}</td>
                    <td>{monthLabel(monthOf(series.latestDate))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
      {open && <ItemDialog key={open.item?.id ?? 'new'} item={open.item} name={open.name} onClose={() => setOpen(null)} />}
    </>
  );
}

export function ShoppingPage({ params }: { params: URLSearchParams }) {
  const { view, averages } = useApp();
  const prices = params.get('view') === 'prices';
  return (
    <>
      <PageHead title="Shopping" note={prices && averages ? `Average prices were last refreshed ${fullDate(today(new Date(averages.generatedAt)))}.` : undefined} />
      <nav className="tabs" aria-label="Shopping">
        <a href={linkTo('shopping')} aria-current={prices ? undefined : 'page'}>List{view.shopping.length > 0 ? ` (${view.shopping.length})` : ''}</a>
        <a href={linkTo('shopping', { view: 'prices' })} aria-current={prices ? 'page' : undefined}>Prices{view.items.length > 0 ? ` (${view.items.length})` : ''}</a>
      </nav>
      {prices ? <PricesView /> : <ListView />}
    </>
  );
}
