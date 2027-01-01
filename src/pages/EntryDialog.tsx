import { Plus, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { drop, newId, put, useApp, type EntryStart } from '../context';
import { CURRENCIES, ratesOn, toDollars, type Rates } from '../data/rates';
import { matchPayments } from '../lib/bills';
import { addDays, dateLabel, isDate, shortDate } from '../lib/dates';
import { NO_FOLDER, nameKey, pastNames } from '../lib/folders';
import { fuelPrice, money, readAmount, round2, sum } from '../lib/money';
import type { Entry, FuelGrade, Kind, PaymentMethod } from '../types';
import { Dialog } from '../ui/Dialog';
import { CheckField, Choice, Field, FolderSelect, MethodSelect, NumberField, SelectField, TextField } from '../ui/fields';

const GAS = 'f_gas';

const positive = (text: string) => {
  const value = readAmount(text);
  return value !== null && value > 0 ? value : null;
};

export function EntryDialog({ entry, start, onClose }: { entry?: Entry; start?: EntryStart; onClose: () => void }) {
  const { view, now, guess, save, folderOf } = useApp();
  const [kind, setKind] = useState<Kind>(entry?.kind ?? start?.kind ?? 'expense');
  const [amountText, setAmountText] = useState(entry ? String(entry.amount) : start?.amount ? String(start.amount) : '');
  const [currency, setCurrency] = useState(entry?.currency ?? view.settings.defaultCurrency);
  const [name, setName] = useState(entry?.merchant ?? start?.name ?? '');
  const [date, setDate] = useState(entry?.date ?? start?.date ?? now);
  const [pickedFolder, setPickedFolder] = useState<string | null>(entry?.folderId ?? start?.folderId ?? null);
  const [pickedMethod, setPickedMethod] = useState<PaymentMethod | null>(entry?.paymentMethod ?? null);
  const [note, setNote] = useState(entry?.note ?? '');
  const [tags, setTags] = useState((entry?.tags ?? start?.tags ?? []).join(', '));
  const [gallons, setGallons] = useState(entry?.gallons ? String(entry.gallons) : '');
  const [odometer, setOdometer] = useState(entry?.odometer ? String(entry.odometer) : '');
  const [grade, setGrade] = useState<FuelGrade>(entry?.fuelGrade ?? '87');
  const [full, setFull] = useState(!entry?.partialFill);
  const [skipped, setSkipped] = useState(Boolean(entry?.skippedFill));
  const [parts, setParts] = useState<Array<{ id: string; folderId: string; amount: string }>>([]);
  const [payBill, setPayBill] = useState(!entry);
  const [tried, setTried] = useState(false);
  const [saved, setSaved] = useState('');
  const amountRef = useRef<HTMLDivElement>(null);

  const suggestion = useMemo(() => guess(name, kind), [guess, name, kind]);
  const folderId = pickedFolder ?? suggestion.folderId;
  const isGas = kind === 'expense' && (folderId === GAS || Boolean(entry?.gallons));
  const names = useMemo(() => pastNames(view.entries, kind), [view.entries, kind]);
  const quickPlaces = useMemo(() => {
    const counts = new Map<string, { label: string; count: number; lastDate: string }>();
    for (const item of view.entries) {
      if (item.kind !== kind) continue;
      const key = nameKey(item.merchant);
      if (!key) continue;
      const cur = counts.get(key);
      if (cur) {
        cur.count += 1;
        if (item.date > cur.lastDate) {
          cur.lastDate = item.date;
          cur.label = item.merchant;
        }
      } else {
        counts.set(key, { label: item.merchant, count: 1, lastDate: item.date });
      }
    }
    return [...counts.values()]
      .sort((a, b) => b.count - a.count || b.lastDate.localeCompare(a.lastDate))
      .slice(0, 4)
      .map((item) => item.label);
  }, [view.entries, kind]);
  const likeThis = useMemo(() => {
    const key = nameKey(name);
    return key ? view.entries.find((other) => other.id !== entry?.id && other.kind === kind && nameKey(other.merchant) === key) : undefined;
  }, [view.entries, name, kind, entry?.id]);
  const method = pickedMethod ?? likeThis?.paymentMethod ?? view.settings.paymentMethod ?? (kind === 'income' ? 'ach' : 'card');

  const amount = positive(amountText);

  /* Foreign money: the rate for the day it was spent, or the one saved with the entry. */
  const sameMoney = entry && entry.currency === currency && entry.date === date && entry.fxRateSnapshot ? entry.fxRateSnapshot : null;
  const [typedDollars, setTypedDollars] = useState<string | null>(() => {
    if (!entry || entry.currency === 'USD') return null;
    const byRate = entry.fxRateSnapshot ? round2(entry.amount / entry.fxRateSnapshot) : null;
    return byRate === entry.amountUsd ? null : String(entry.amountUsd);
  });
  const [rates, setRates] = useState<Rates | null>(null);
  const [ratesFor, setRatesFor] = useState('');
  useEffect(() => {
    if (currency === 'USD' || sameMoney || !isDate(date)) return undefined;
    let current = true;
    void ratesOn(date, now).then((found) => {
      if (!current) return;
      setRates(found);
      setRatesFor(date);
    });
    return () => { current = false; };
  }, [currency, date, now, sameMoney]);
  const foreign = currency !== 'USD';
  const converted = amount === null ? null : sameMoney ? round2(amount / sameMoney) : ratesFor === date ? toDollars(amount, currency, rates) : null;
  const dollars = !foreign ? amount : typedDollars !== null ? positive(typedDollars) : converted;

  const partTotal = sum(parts, (part) => positive(part.amount) ?? 0);
  const rest = amount === null ? null : round2(amount - partTotal);
  const repeat = !entry && dollars !== null && name.trim()
    ? view.entries.find((other) => other.kind === kind && other.date === date && other.amountUsd === round2(dollars) && nameKey(other.merchant) === nameKey(name))
    : undefined;

  const draft: Entry | null = amount !== null && dollars !== null && isDate(date) ? {
    ...(entry ? { billId: entry.billId } : {}),
    id: entry?.id ?? 'draft',
    date,
    kind,
    amount: round2(amount),
    currency,
    amountUsd: round2(dollars),
    ...(foreign ? { fxRateSnapshot: Number((round2(amount) / round2(dollars)).toPrecision(8)) } : {}),
    folderId,
    merchant: name.trim(),
    note: note.trim(),
    paymentMethod: method,
    tags: [...new Set(tags.split(',').map((tag) => tag.trim().replace(/^#/, '')).filter(Boolean))],
    ...(isGas && positive(gallons) ? {
      gallons: positive(gallons)!,
      ...(positive(odometer) ? { odometer: positive(odometer)! } : {}),
      fuelGrade: grade,
      ...(full ? {} : { partialFill: true }),
      ...(skipped ? { skippedFill: true } : {}),
    } : {}),
    createdAtMs: entry?.createdAtMs ?? 0,
  } : null;
  const paid = draft && !entry?.billId ? matchPayments([draft], view.bills) : null;
  const bill = paid?.bills[0];
  const billBefore = bill && view.bills.find((other) => other.id === bill.id);

  const problems = {
    amount: amount === null ? 'Enter an amount.' : null,
    name: name.trim() ? null : kind === 'expense' ? 'Where was it?' : 'Who was it from?',
    date: isDate(date) ? null : 'Pick a date.',
    dollars: foreign && amount !== null && dollars === null ? 'Enter what it came to in dollars.' : null,
    parts: rest !== null && parts.length > 0 && rest <= 0 ? 'The parts add up to more than the total.' : null,
  };

  function submit(another: boolean) {
    setTried(true);
    if (!draft || Object.values(problems).some(Boolean)) return;
    const base: Entry = { ...draft, id: entry?.id ?? newId('tx'), createdAtMs: entry?.createdAtMs || Date.now() };
    const extra = parts.flatMap((part, index): Entry[] => {
      const value = positive(part.amount);
      if (!value) return [];
      const rounded = round2(value);
      const { gallons: _gallons, odometer: _odometer, fuelGrade: _grade, partialFill: _partial, skippedFill: _skipped, billId: _bill, ...plain } = base;
      return [{ ...plain, id: newId('tx'), folderId: part.folderId, amount: rounded, amountUsd: round2((rounded / base.amount) * base.amountUsd), createdAtMs: base.createdAtMs + index + 1 }];
    });
    const main: Entry = extra.length === 0 ? base : {
      ...base,
      amount: round2(base.amount - sum(extra, (part) => part.amount)),
      amountUsd: round2(base.amountUsd - sum(extra, (part) => part.amountUsd)),
    };
    const linked = bill && payBill ? { ...main, billId: bill.id } : main;
    const what = `${main.merchant}, ${money(base.amountUsd)}`;
    save([
      put('transactions', linked), ...extra.map((part) => put('transactions', part)), ...(bill && payBill ? [put('recurring', bill)] : []),
    ], entry ? `Changed ${what}` : `Added ${what}`);
    if (!another) {
      onClose();
      return;
    }
    setSaved(`Added ${what}.`);
    setAmountText('');
    setName('');
    setNote('');
    setTags('');
    setGallons('');
    setOdometer('');
    setFull(true);
    setSkipped(false);
    setPayBill(true);
    setParts([]);
    setPickedFolder(start?.folderId ?? null);
    setPickedMethod(null);
    setTypedDollars(null);
    setTried(false);
    amountRef.current?.querySelector('input')?.focus();
  }

  const symbol = currency === 'USD' ? '$' : undefined;
  const total = positive(amountText);
  const pumped = positive(gallons);

  return (
    <Dialog
      title={entry ? 'Edit entry' : 'Add entry'}
      onClose={onClose}
      onSubmit={() => submit(false)}
      dirty={Boolean(entry || amountText || name || note || tags || date !== now || currency !== view.settings.defaultCurrency)}
      actions={(
        <>
          {entry ? (
            <>
              <button type="button" className="btn btn-danger" onClick={() => {
                save([drop('transactions', entry.id)], `Deleted ${entry.merchant || 'entry'}`);
                onClose();
              }}
              >Delete
              </button>
              <button type="button" className="btn" onClick={() => {
                const { billId: _bill, isDemo: _demo, ...copy } = entry;
                save([put('transactions', { ...copy, id: newId('tx'), date: now, createdAtMs: Date.now() })], `Copied ${entry.merchant || 'entry'} to today`);
                onClose();
              }}
              >Copy to today
              </button>
            </>
          ) : <button type="button" className="btn" onClick={() => submit(true)}>Save and add another</button>}
          <button type="submit" className="btn btn-primary push">Save</button>
        </>
      )}
    >
      {saved && <p className="notice notice-good" role="status">{saved}</p>}
      <Choice
        label="Money out or in"
        value={kind}
        onChange={(next) => {
          setKind(next);
          setPickedFolder(null);
          setParts([]);
        }}
        options={[['expense', 'Spent'], ['income', 'Came in']] as const}
      />
      <div className="field-row" ref={amountRef}>
        <NumberField label="Amount" big unit={symbol} value={amountText} onChange={setAmountText} autoFocus={!entry} placeholder="0.00" error={tried ? problems.amount : null} wrap="grow" />
        <SelectField label="Currency" value={currency} onChange={(next) => {
          setCurrency(next);
          setTypedDollars(null);
        }}
        >
          {[...new Set([...CURRENCIES, currency])].map((code) => <option key={code}>{code}</option>)}
        </SelectField>
      </div>
      {foreign && (
        <NumberField
          label="In dollars" unit="$" value={typedDollars ?? (converted === null ? '' : converted.toFixed(2))} onChange={setTypedDollars}
          error={tried ? problems.dollars : null}
          hint={typedDollars !== null ? 'The amount you entered.' : sameMoney ? 'At the rate saved with this entry.' : rates && ratesFor === date
            ? `At the rate from ${shortDate(rates.date)}${rates.old ? ', the last one this device has' : ''}. If your statement shows a different amount, enter that.`
            : ratesFor === date ? 'No rate for that day right now. Enter what it came to in dollars.' : 'Looking up the rate…'}
        />
      )}
      <TextField label={kind === 'expense' ? 'Where' : 'From'} value={name} onChange={setName} suggest={names} autoComplete="off" autoCapitalize="words" error={tried ? problems.name : null} />
      {!entry && !name.trim() && quickPlaces.length > 0 && (
        <div className="page-actions" aria-label="Frequent places">
          {quickPlaces.map((place) => (
            <button key={place} type="button" className="btn btn-small btn-quiet" style={{ borderColor: 'var(--border)' }} onClick={() => { setName(place); setPickedFolder(null); }}>
              {place}
            </button>
          ))}
        </div>
      )}
      <div className="field-row">
        <FolderSelect
          folders={view.folders} kind={kind} value={folderId} wrap="grow"
          onChange={setPickedFolder}
          hint={!pickedFolder && name.trim() && suggestion.why === 'past' ? 'Same as last time.' : undefined}
        />
        <Field label="Date" error={tried ? problems.date : null} className="grow">
          {(props) => (
            <div style={{ display: 'grid', gap: 4 }}>
              <input {...props} className="input" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn btn-small btn-quiet" style={{ minHeight: 36, padding: '4px 10px', fontSize: 13 }} onClick={() => setDate(now)}>Today</button>
                <button type="button" className="btn btn-small btn-quiet" style={{ minHeight: 36, padding: '4px 10px', fontSize: 13 }} onClick={() => setDate(addDays(now, -1))}>Yesterday</button>
              </div>
            </div>
          )}
        </Field>
      </div>

      {isGas && (
        <fieldset className="group">
          <legend>Fill-up</legend>
          <div className="field-row">
            <NumberField label={grade === 'ev' ? 'kWh' : 'Gallons'} value={gallons} onChange={setGallons} wrap="grow" />
            <NumberField label="Odometer" value={odometer} onChange={setOdometer} wrap="grow" />
            <SelectField label="Grade" value={grade} onChange={(next) => setGrade(next as FuelGrade)} wrap="grow">
              <option value="87">Regular, 87</option>
              <option value="89">Mid-grade, 89</option>
              <option value="93">Premium, 91 to 93</option>
              <option value="ev">Electric</option>
            </SelectField>
          </div>
          {total && pumped && dollars ? <p className="field-hint">{fuelPrice(dollars / pumped)} a {grade === 'ev' ? 'kWh' : 'gallon'}</p> : null}
          <CheckField label="Filled the tank" checked={full} onChange={setFull} hint="Miles per gallon is measured from one full tank to the next." />
          <CheckField label="I didn’t log the fill-up before this one" checked={skipped} onChange={setSkipped} />
        </fieldset>
      )}

      {bill && billBefore && <CheckField label={`This pays ${bill.name}, due ${dateLabel(billBefore.nextDueDate, now)}`} checked={payBill} onChange={setPayBill} />}
      {repeat && <p className="notice">You already have {repeat.merchant}, {money(repeat.amountUsd)} on {dateLabel(repeat.date, now)}. Save it again only if it happened twice.</p>}

      {parts.length > 0 && (
        <fieldset className="group">
          <legend>Split between folders</legend>
          <p className="field-hint">{folderOf(folderId, kind).name} gets {rest !== null && rest > 0 ? money(rest, currency) : 'what is left'}.</p>
          {parts.map((part) => {
            const change = (next: Partial<typeof part>) => setParts(parts.map((other) => (other.id === part.id ? { ...other, ...next } : other)));
            return (
              <div className="field-row" key={part.id}>
                <FolderSelect folders={view.folders} kind={kind} value={part.folderId} onChange={(id) => change({ folderId: id })} wrap="grow" />
                <NumberField label="Amount" unit={symbol} value={part.amount} onChange={(value) => change({ amount: value })} wrap="grow" />
                <button type="button" className="icon-btn align-end" aria-label="Remove this part" onClick={() => setParts(parts.filter((other) => other.id !== part.id))}><X size={18} aria-hidden="true" /></button>
              </div>
            );
          })}
          {tried && problems.parts && <p className="field-error" role="alert">{problems.parts}</p>}
        </fieldset>
      )}

      <details className="more" open={Boolean(entry && (entry.note || entry.tags.length))}>
        <summary>More</summary>
        <MethodSelect label={kind === 'expense' ? 'Paid with' : 'Received by'} value={method} onChange={setPickedMethod} />
        <TextField label="Note" value={note} onChange={setNote} autoComplete="off" />
        <TextField label="Tags" value={tags} onChange={setTags} autoComplete="off" hint="Separate them with commas. Trends adds up each tag, which is handy for a trip." />
        <button
          type="button" className="btn" onClick={() => {
            const other = view.folders.find((folder) => folder.kind === kind && !folder.hidden && folder.id !== folderId);
            setParts([...parts, { id: newId('part'), folderId: other?.id ?? NO_FOLDER, amount: '' }]);
          }}
        ><Plus size={16} aria-hidden="true" /> Split between folders
        </button>
      </details>
    </Dialog>
  );
}
