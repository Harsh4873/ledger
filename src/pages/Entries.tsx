import { ClipboardPaste, Download, FileUp, ListChecks, Plus, Search, X } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { download, drop, linkTo, put, useApp } from '../context';
import { entriesCsv } from '../lib/csv';
import { dayLabel, monthLabel, monthOf } from '../lib/dates';
import { NO_FILTERS, filterEntries, filterParams, readFilters, type Filters } from '../lib/filter';
import { NO_FOLDER } from '../lib/folders';
import { totals } from '../lib/month';
import { money, plural } from '../lib/money';
import type { Entry } from '../types';
import { Field, FolderSelect, METHODS, METHOD_NAMES, NumberField, SelectField, TextField } from '../ui/fields';
import { Empty, EntryRow, PageHead, Panel } from '../ui/parts';
import { ImportDialog } from './ImportDialog';
import { PasteDialog } from './PasteDialog';

const PAGE = 200;

function ChosenBar({ chosen, total, onAll, onDone }: { chosen: readonly Entry[]; total: number; onAll: () => void; onDone: () => void }) {
  const { view, save } = useApp();
  const [tag, setTag] = useState('');
  const [renameTo, setRenameTo] = useState('');
  const kinds = new Set(chosen.map((entry) => entry.kind));
  const kind = kinds.size === 1 ? chosen[0].kind : null;
  const count = plural(chosen.length, 'entry', 'entries');
  const clean = tag.trim().replace(/^#/, '');
  const cleanName = renameTo.trim();
  const sums = totals(chosen);
  const amounts = [sums.spentCount > 0 && `${money(sums.spent)} spent`, sums.inCount > 0 && `${money(sums.cameIn)} came in`].filter(Boolean).join(', ');

  return (
    <div className="chosen" role="region" aria-label="Selected entries">
      <p><strong>{chosen.length === 0 ? 'Tap the entries to select' : `${count} selected`}</strong>{amounts && `, ${amounts}`}</p>
      <div className="chosen-tools">
        <button type="button" className="btn btn-small" onClick={onAll}>{chosen.length === total ? 'Select none' : `Select all ${total}`}</button>
        {kind && (
          <FolderSelect
            label="Move to" placeholder="Move to a folder" folders={view.folders} kind={kind} value="" wrap="bare"
            onChange={(folderId) => {
              const name = view.folders.find((folder) => folder.id === folderId)?.name;
              save(chosen.map((entry) => put('transactions', { ...entry, folderId })), `Moved ${count} to ${name}`);
              onDone();
            }}
          />
        )}
        {chosen.length > 0 && (
          <form
            className="inline-form" onSubmit={(event) => {
              event.preventDefault();
              if (!clean) return;
              const tagsToAdd = clean.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean);
              if (tagsToAdd.length === 0) return;
              const changes = chosen.flatMap((entry) => {
                const have = new Set(entry.tags.map((existing) => existing.toLowerCase()));
                const fresh = tagsToAdd.filter((next) => !have.has(next.toLowerCase()));
                return fresh.length > 0 ? [put('transactions', { ...entry, tags: [...entry.tags, ...fresh] })] : [];
              });
              if (changes.length > 0) save(changes, `Tagged ${plural(changes.length, 'entry', 'entries')} ${tagsToAdd.map((t) => `#${t}`).join(' ')}`);
              onDone();
            }}
          >
            <input className="input" aria-label="Tag to add" placeholder="Add a tag" value={tag} onChange={(event) => setTag(event.target.value)} />
            <button type="submit" className="btn btn-small" disabled={!clean}>Tag</button>
          </form>
        )}
        {chosen.length > 0 && (
          <form
            className="inline-form" onSubmit={(event) => {
              event.preventDefault();
              if (!cleanName) return;
              save(chosen.map((entry) => put('transactions', { ...entry, merchant: cleanName })), `Renamed ${count} to ${cleanName}`);
              onDone();
            }}
          >
            <input className="input" aria-label="Rename selected merchants" placeholder="Rename place" value={renameTo} onChange={(event) => setRenameTo(event.target.value)} />
            <button type="submit" className="btn btn-small" disabled={!cleanName}>Rename</button>
          </form>
        )}
        {chosen.length > 0 && (
          <button type="button" className="btn btn-small btn-danger" onClick={() => {
            save(chosen.map((entry) => drop('transactions', entry.id)), `Deleted ${count}`);
            onDone();
          }}
          >Delete
          </button>
        )}
        <button type="button" className="btn btn-small btn-quiet" onClick={onDone}>Done</button>
      </div>
    </div>
  );
}

export function EntriesPage({ params }: { params: URLSearchParams }) {
  const { view, now, addEntry, folderOf } = useApp();
  const [filters, setFilters] = useState<Filters>(() => readFilters(params));
  const [limit, setLimit] = useState(PAGE);
  const [picking, setPicking] = useState<Set<string> | null>(null);
  const [dialog, setDialog] = useState<'import' | 'paste' | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || document.querySelector('dialog[open]')) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const change = (next: Partial<Filters>) => {
    setFilters((current) => ({ ...current, ...next }));
    setLimit(PAGE);
  };

  // Keep the address in step, so reloading or sharing the link keeps the search.
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        history.replaceState(null, '', linkTo('entries', filterParams(filters)));
      } catch {
        // Safari limits how often an address can change.
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [filters]);

  const asked = useDeferredValue(filters);
  const found = useMemo(() => filterEntries(view.entries, asked, folderOf, now), [view.entries, asked, folderOf, now]);
  const sums = totals(found);
  const months = useMemo(() => [...new Set(view.entries.map((entry) => monthOf(entry.date)))].sort().reverse(), [view.entries]);
  const years = [...new Set(months.map((month) => month.slice(0, 4)))];
  const tags = useMemo(() => [...new Set(view.entries.flatMap((entry) => entry.tags))].sort((a, b) => a.localeCompare(b)), [view.entries]);
  const lost = useMemo(() => view.entries.some((entry) => folderOf(entry.folderId, entry.kind).id === NO_FOLDER), [view.entries, folderOf]);
  const extra = [filters.kind, filters.method, filters.tag, filters.min, filters.max].filter(Boolean).length;
  const filtered = Object.values(filterParams({ ...filters, sort: 'newest' })).some(Boolean);
  const byDay = filters.sort === 'newest' || filters.sort === 'oldest';
  const shown = found.slice(0, limit);
  const chosen = picking ? found.filter((entry) => picking.has(entry.id)) : [];

  const groups: Array<{ date: string; entries: Entry[] }> = [];
  if (byDay) {
    for (const entry of shown) {
      const last = groups[groups.length - 1];
      if (last?.date === entry.date) last.entries.push(entry);
      else groups.push({ date: entry.date, entries: [entry] });
    }
  }
  const row = (entry: Entry) => (
    <EntryRow
      key={entry.id} entry={entry} showDate={!byDay} picked={picking?.has(entry.id)}
      onPick={picking ? (on) => {
        const next = new Set(picking);
        if (on) next.add(entry.id);
        else next.delete(entry.id);
        setPicking(next);
      } : undefined}
    />
  );

  return (
    <>
      <PageHead title="Entries">
        <button type="button" className="btn" onClick={() => setDialog('import')}><FileUp size={18} aria-hidden="true" />Import<span className="sr-only"> a bank statement</span></button>
        <button type="button" className="btn" onClick={() => setDialog('paste')}><ClipboardPaste size={18} aria-hidden="true" />Paste<span className="sr-only"> a list</span></button>
        <button type="button" className="btn btn-primary" onClick={() => addEntry()}><Plus size={18} aria-hidden="true" />Add entry</button>
      </PageHead>

      <Panel className="filters">
        <div className="search">
          <Search size={18} aria-hidden="true" />
          <input ref={searchRef} className="input" type="search" aria-label="Search entries" placeholder="Search names, notes, tags or amounts (/)" value={filters.q} onChange={(event) => change({ q: event.target.value })} />
        </div>
        <div className="field-row">
          <SelectField label="When" value={filters.when} onChange={(when) => change({ when })} wrap="grow">
            <option value="">Any time</option>
            <option value="30-days">Last 30 days</option>
            {years.length > 0 && <optgroup label="Year">{years.map((year) => <option key={year}>{year}</option>)}</optgroup>}
            <optgroup label="Month">
              {(filters.when.length === 7 && !months.includes(filters.when) ? [filters.when, ...months] : months).slice(0, 60).map((month) => <option key={month} value={month}>{monthLabel(month)}</option>)}
            </optgroup>
            <option value="dates">Choose dates</option>
          </SelectField>
          <SelectField label="Folder" value={filters.folder} onChange={(folder) => change({ folder })} wrap="grow">
            <option value="">All folders</option>
            {(['expense', 'income'] as const).map((kind) => (
              <optgroup key={kind} label={kind === 'expense' ? 'Spending' : 'Income'}>
                {view.folders.filter((folder) => folder.kind === kind).map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
              </optgroup>
            ))}
            {lost && <option value={NO_FOLDER}>No folder</option>}
          </SelectField>
          <SelectField label="Sort" value={filters.sort} onChange={(sort) => change({ sort: sort as Filters['sort'] })} wrap="grow">
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="largest">Largest first</option>
            <option value="smallest">Smallest first</option>
          </SelectField>
        </div>
        {filters.when === 'dates' && (
          <div className="field-row">
            <Field label="From" className="grow">{(props) => <input {...props} type="date" className="input" value={filters.from} onChange={(event) => change({ from: event.target.value })} />}</Field>
            <Field label="To" className="grow">{(props) => <input {...props} type="date" className="input" value={filters.to} onChange={(event) => change({ to: event.target.value })} />}</Field>
          </div>
        )}
        <details className="more" open={extra > 0 || undefined}>
          <summary>More filters{extra > 0 ? ` (${extra})` : ''}</summary>
          <div className="field-row">
            <SelectField label="Type" value={filters.kind} onChange={(kind) => change({ kind: kind as Filters['kind'] })} wrap="grow">
              <option value="">Spent and came in</option>
              <option value="expense">Spent</option>
              <option value="income">Came in</option>
            </SelectField>
            <SelectField label="Paid with" value={filters.method} onChange={(method) => change({ method })} wrap="grow">
              <option value="">Anything</option>
              {METHODS.map((method) => <option key={method} value={method}>{METHOD_NAMES[method]}</option>)}
            </SelectField>
            <TextField label="Tag" value={filters.tag} onChange={(tag) => change({ tag: tag.replace(/^#/, '') })} suggest={tags} autoComplete="off" wrap="grow" />
          </div>
          <div className="field-row">
            <NumberField label="At least" unit="$" value={filters.min} onChange={(min) => change({ min })} wrap="grow" />
            <NumberField label="At most" unit="$" value={filters.max} onChange={(max) => change({ max })} wrap="grow" />
          </div>
        </details>
      </Panel>

      {view.entries.length === 0 ? (
        <Empty title="No entries yet"><p>Add one, paste a list, or import a statement from your bank.</p></Empty>
      ) : (
        <Panel>
          <header className="list-head">
            <p role="status">
              <strong>{plural(found.length, 'entry', 'entries')}</strong>
              {sums.spentCount > 0 && <span>{money(sums.spent)} spent</span>}
              {sums.inCount > 0 && <span>{money(sums.cameIn)} came in</span>}
            </p>
            <div>
              {filtered && <button type="button" className="btn btn-small btn-quiet" onClick={() => change({ ...NO_FILTERS, sort: filters.sort })}><X size={16} aria-hidden="true" />Clear filters</button>}
              {!picking && found.length > 0 && <button type="button" className="btn btn-small btn-quiet" onClick={() => setPicking(new Set())}><ListChecks size={16} aria-hidden="true" />Select</button>}
              {found.length > 0 && <button type="button" className="btn btn-small btn-quiet" onClick={() => download(`ledger-entries-${now}.csv`, entriesCsv(found, view.folders), 'text/csv')}><Download size={16} aria-hidden="true" />Download CSV</button>}
            </div>
          </header>
          {found.length === 0 && <p className="quiet">No entries match. Try fewer words or clear the filters.</p>}
          {byDay ? groups.map((group) => {
            const day = totals(group.entries);
            return (
              <section key={group.date} className="day">
                <h2><span>{dayLabel(group.date, now)}</span>{group.entries.length > 1 && day.spentCount > 0 && <span>{money(day.spent)}</span>}</h2>
                <div className="rows">{group.entries.map(row)}</div>
              </section>
            );
          }) : <div className="rows">{shown.map(row)}</div>}
          {found.length > limit && <button type="button" className="btn btn-block" onClick={() => setLimit(limit + PAGE)}>Show {Math.min(PAGE, found.length - limit)} more of {found.length}</button>}
        </Panel>
      )}

      {picking && (
        <ChosenBar
          chosen={chosen} total={found.length} onDone={() => setPicking(null)}
          onAll={() => setPicking(new Set(chosen.length === found.length ? [] : found.map((entry) => entry.id)))}
        />
      )}
      {dialog === 'import' && <ImportDialog onClose={() => setDialog(null)} />}
      {dialog === 'paste' && <PasteDialog onClose={() => setDialog(null)} />}
    </>
  );
}
