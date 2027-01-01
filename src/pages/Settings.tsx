import { ArrowDown, ArrowUp, Download, FileUp, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { download, put, useApp } from '../context';
import { readBackup, restoreChanges, type Backup } from '../data/backup';
import type { Cloud, SyncState } from '../data/cloud';
import { readText } from '../data/files';
import type { Ledger } from '../data/ledger';
import { CURRENCIES, convertAmount, ratesOn, type Rates } from '../data/rates';
import { readTheme, saveTheme, type ThemeChoice } from '../data/theme';
import { VAULT_KEY } from '../data/vault';
import { entriesCsv } from '../lib/csv';
import { fullDate } from '../lib/dates';
import { money, plural, readAmount, round2, wholeMoney } from '../lib/money';
import type { Folder, Kind, PaymentMethod } from '../types';
import { Dialog } from '../ui/Dialog';
import { Choice, MethodSelect, NumberField, SelectField } from '../ui/fields';
import { FolderMark } from '../ui/icons';
import { PageHead, Panel } from '../ui/parts';
import { FolderDialog } from './FolderDialog';

/** An amount that is saved when you leave the field, not on every key. */
function AmountSetting({ label, value, onSave, hint, bare }: { label: string; value: number; onSave: (value: number) => void; hint?: string; bare?: boolean }) {
  const shown = value > 0 ? String(value) : '';
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  const commit = () => {
    const next = Math.max(0, round2(readAmount(text) ?? 0));
    if (next !== value) onSave(next);
    else setText(shown);
  };
  return (
    <NumberField
      label={label} unit="$" value={text} onChange={setText} onBlur={commit} placeholder="None" hint={hint} wrap={bare ? 'bare' : 'grow'}
      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
    />
  );
}

function Folders() {
  const { view, save } = useApp();
  const [open, setOpen] = useState<{ folder?: Folder; kind: Kind } | null>(null);
  const group = (kind: Kind) => view.folders.filter((folder) => folder.kind === kind);

  /** Swapping two order numbers isn't enough when older folders share one, so number the whole group again. */
  function move(folder: Folder, by: number) {
    const list = group(folder.kind);
    const at = list.indexOf(folder);
    const next = [...list];
    next.splice(at, 1);
    next.splice(at + by, 0, folder);
    const base = folder.kind === 'expense' ? 0 : 1000;
    save(next.flatMap((item, index) => (item.order === base + index ? [] : [put('folders', { ...item, order: base + index })])), `Moved ${folder.name}`);
  }

  return (
    <Panel title="Folders" note="Set a monthly budget to see what is left on the Month page.">
      {(['expense', 'income'] as const).map((kind) => {
        const list = group(kind);
        return (
          <section key={kind}>
            <header className="panel-head">
              <h3 className="rows-title">{kind === 'expense' ? 'Spending' : 'Income'}</h3>
              <button type="button" className="btn btn-small" onClick={() => setOpen({ kind })}><Plus size={16} aria-hidden="true" />New folder<span className="sr-only"> for {kind === 'expense' ? 'spending' : 'income'}</span></button>
            </header>
            <ul className="rows">
              {list.map((folder, index) => (
                <li key={folder.id} className={folder.hidden ? 'folder-line is-paused' : 'folder-line'}>
                  <button type="button" className="row" onClick={() => setOpen({ folder, kind })}>
                    <FolderMark folder={folder} />
                    <span className="row-main"><strong>{folder.name}</strong>{folder.hidden && <span className="row-notes"><span>Hidden</span></span>}</span>
                  </button>
                  <AmountSetting
                    bare label={`${kind === 'expense' ? 'Monthly budget' : 'Monthly goal'} for ${folder.name}`} value={folder.monthlyBudget}
                    onSave={(monthlyBudget) => save([put('folders', { ...folder, monthlyBudget })], monthlyBudget ? `${folder.name}: ${wholeMoney(monthlyBudget)} a month` : `Removed the ${kind === 'expense' ? 'budget' : 'goal'} for ${folder.name}`)}
                  />
                  <span className="folder-move">
                    <button type="button" className="icon-btn" aria-label={`Move ${folder.name} up`} disabled={index === 0} onClick={() => move(folder, -1)}><ArrowUp size={16} aria-hidden="true" /></button>
                    <button type="button" className="icon-btn" aria-label={`Move ${folder.name} down`} disabled={index === list.length - 1} onClick={() => move(folder, 1)}><ArrowDown size={16} aria-hidden="true" /></button>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {open && <FolderDialog key={open.folder?.id ?? 'new'} folder={open.folder} kind={open.kind} onClose={() => setOpen(null)} />}
    </Panel>
  );
}

function RestoreDialog({ backup, ledger, onClose }: { backup: Backup; ledger: Ledger; onClose: () => void }) {
  const { save } = useApp();
  const [how, setHow] = useState<'add' | 'replace'>('add');
  const changes = restoreChanges(ledger.getVault(), backup.vault, how);
  const removed = changes.filter((change) => change.data === null).length;
  const { counts } = backup;
  return (
    <Dialog
      title="Restore a backup" onClose={onClose}
      onSubmit={() => {
        save(changes, `Restored ${plural(changes.length - removed, 'record')}`);
        onClose();
      }}
      actions={<button type="submit" className="btn btn-primary push" disabled={changes.length === 0}>Restore</button>}
    >
      <p>This backup has {plural(counts.entries, 'entry', 'entries')}, {plural(counts.bills, 'bill')}, {plural(counts.items, 'price book item')}, {plural(counts.splits, 'split group')}, {plural(counts.goals, 'goal')} and {plural(counts.shopping, 'list item')}.</p>
      <Choice label="What to do" showLabel value={how} onChange={setHow} options={[['add', 'Bring back what’s missing'], ['replace', 'Make everything match it']] as const} />
      <p className="field-hint">
        {changes.length === 0 ? 'Everything in it is already here.'
          : how === 'add' ? `${plural(changes.length, 'record')} will be added or brought up to date. Nothing you have now is removed.`
            : `${plural(changes.length - removed, 'record')} will change and ${plural(removed, 'record')} you have now will be removed.`}
        {backup.skipped > 0 && ` ${plural(backup.skipped, 'record')} in the file couldn’t be read.`}
      </p>
    </Dialog>
  );
}

function Backups({ ledger, onBackup }: { ledger: Ledger; onBackup: () => void }) {
  const { view, now } = useApp();
  const [backup, setBackup] = useState<Backup | null>(null);
  const [error, setError] = useState('');
  let size = 0;
  try {
    size = Math.round((localStorage.getItem(VAULT_KEY)?.length ?? 0) / 1000);
  } catch {
    // Shown as nothing when storage is blocked.
  }
  return (
    <Panel title="Backup" note="Clearing this browser’s data erases your ledger, so download a copy now and then.">
      <div className="page-actions">
        <button type="button" className="btn" onClick={onBackup}><Download size={18} aria-hidden="true" />Download a backup</button>
        <label className="btn file-btn">
          <FileUp size={18} aria-hidden="true" />Restore a backup
          <input
            type="file" accept=".json,application/json" onChange={async (event) => {
              const input = event.target;
              const file = input.files?.[0];
              if (!file) return;
              setError('');
              try {
                setBackup(readBackup(await readText(file)));
              } catch (problem) {
                setError(problem instanceof Error ? problem.message : 'That file couldn’t be read.');
              }
              input.value = '';
            }}
          />
        </label>
        <button type="button" className="btn" disabled={view.entries.length === 0} onClick={() => download(`ledger-entries-${now}.csv`, entriesCsv(view.entries, view.folders), 'text/csv')}><Download size={18} aria-hidden="true" />Entries as CSV</button>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
      {size > 0 && <p className="quiet">{plural(view.entries.length, 'entry', 'entries')}, {size.toLocaleString()} KB. {size > 3000 ? 'Browsers allow about 5,000 KB for all the harsh.bet apps together, so consider removing entries you no longer need.' : ''}</p>}
      {backup && <RestoreDialog backup={backup} ledger={ledger} onClose={() => setBackup(null)} />}
    </Panel>
  );
}

function Converter() {
  const { now, view } = useApp();
  const [amount, setAmount] = useState('100');
  const [from, setFrom] = useState(view.settings.defaultCurrency === 'USD' ? 'EUR' : view.settings.defaultCurrency);
  const [to, setTo] = useState('USD');
  const [rates, setRates] = useState<Rates | null | 'looking'>('looking');
  useEffect(() => {
    let current = true;
    void ratesOn(now, now).then((found) => { if (current) setRates(found); });
    return () => { current = false; };
  }, [now]);
  const value = readAmount(amount);
  const known = rates !== 'looking' ? rates : null;
  const result = value === null ? null : from === to ? value : convertAmount(value, from, to, known);
  const picker = (label: string, code: string, onChange: (code: string) => void) => (
    <SelectField label={label} value={code} onChange={onChange} wrap="grow">{CURRENCIES.map((option) => <option key={option}>{option}</option>)}</SelectField>
  );
  return (
    <Panel title="Currency converter">
      <div className="field-row">
        <NumberField label="Amount" value={amount} onChange={setAmount} wrap="grow" />
        {picker('From', from, setFrom)}
        {picker('To', to, setTo)}
      </div>
      <p className="panel-lead" role="status">{result !== null && value !== null ? `${money(value, from)} is ${money(result, to)}` : rates === 'looking' ? 'Looking up today’s rate' : known ? 'Enter an amount.' : 'No rates right now. Try again when you’re online.'}</p>
      {known && <p className="quiet">European Central Bank rate from {fullDate(known.date)}. Your bank’s rate will differ a little.</p>}
    </Panel>
  );
}

/**
 * Google's sign-in window has to open straight from the tap, so the sync code is fetched ahead of it,
 * but only once someone opens this part. It is bigger than the rest of the app.
 */
function Sync({ sync, cloud, loadCloud }: { sync: SyncState; cloud: Cloud | null; loadCloud: () => void }) {
  const signedIn = sync.status === 'syncing' || sync.status === 'synced' || sync.status === 'offline';
  return (
    <Panel title="Sync">
      <p>Syncing between devices is only set up for the site owner. For everyone else the ledger stays in this browser.</p>
      {sync.status === 'problem' && <p className="notice notice-danger" role="alert">{sync.message}</p>}
      {signedIn && <p role="status">{sync.status === 'synced' ? 'Everything is synced.' : sync.status === 'offline' ? 'You’re offline. Changes are saved here and sync when you’re back.' : 'Syncing.'}</p>}
      {!signedIn && (
        <details className="more" onToggle={(event) => { if (event.currentTarget.open) loadCloud(); }}>
          <summary>I’m the site owner</summary>
          <div className="page-actions"><button type="button" className="btn" disabled={!cloud} onClick={() => void cloud?.signIn()}>Sign in with Google</button></div>
        </details>
      )}
      {(signedIn || sync.status === 'problem') && <button type="button" className="btn" disabled={!cloud} onClick={() => void cloud?.signOut()}>Sign out</button>}
      {signedIn && <p className="quiet">Signing out here also signs you out of the other harsh.bet apps in this browser. Your ledger stays on this device.</p>}
    </Panel>
  );
}

function Erase({ ledger, sync, onBackup }: { ledger: Ledger; sync: SyncState; onBackup: () => void }) {
  const [asking, setAsking] = useState(false);
  const signedIn = sync.status !== 'off';
  return (
    <Panel title="Erase">
      <p>{signedIn ? 'Sign out first. While sync is on, anything erased here would come straight back.' : 'Remove every entry, bill, price and group from this browser.'}</p>
      <button type="button" className="btn btn-danger" disabled={signedIn} onClick={() => setAsking(true)}>Erase this device</button>
      {asking && (
        <Dialog
          title="Erase everything here?" onClose={() => setAsking(false)}
          onSubmit={() => {
            ledger.erase();
            setAsking(false);
          }}
          actions={<><button type="button" className="btn" onClick={onBackup}>Download a backup first</button><button type="submit" className="btn btn-danger push">Erase</button></>}
        >
          <p>Your entries, bills, price book, shopping list, savings goals, split groups and settings will be removed from this browser. This can’t be undone.</p>
        </Dialog>
      )}
    </Panel>
  );
}

export function SettingsPage({ params, ledger, sync, cloud, loadCloud, onBackup, onExample }: {
  params: URLSearchParams; ledger: Ledger; sync: SyncState; cloud: Cloud | null; loadCloud: () => void; onBackup: () => void; onExample?: () => void;
}) {
  const { view, save, example } = useApp();
  const { settings } = view;
  const [theme, setTheme] = useState<ThemeChoice>(readTheme);
  const set = (next: Partial<typeof settings>, message: string) => save([put('meta', { ...settings, ...next })], message);
  const part = params.get('part');

  useEffect(() => { if (part) document.getElementById(part)?.scrollIntoView?.(); }, [part]);

  return (
    <>
      <PageHead title="Settings" />
      <div className="columns">
        <div>
          <Panel title="Each month">
            <div className="field-row">
              <AmountSetting
                label="Spending limit" value={settings.monthlyExpenseCap} hint="Shown as a line on the Month chart."
                onSave={(monthlyExpenseCap) => set({ monthlyExpenseCap }, monthlyExpenseCap ? `Spending limit set to ${wholeMoney(monthlyExpenseCap)}` : 'Removed the spending limit')}
              />
              <AmountSetting
                label="Income goal" value={settings.monthlyIncomeGoal}
                onSave={(monthlyIncomeGoal) => set({ monthlyIncomeGoal }, monthlyIncomeGoal ? `Income goal set to ${wholeMoney(monthlyIncomeGoal)}` : 'Removed the income goal')}
              />
            </div>
          </Panel>
          <div id="folders"><Folders /></div>
        </div>
        <div>
          <Panel title="New entries">
            <div className="field-row">
              <MethodSelect label="Usually paid with" value={settings.paymentMethod ?? 'card'} onChange={(paymentMethod: PaymentMethod) => set({ paymentMethod }, 'Saved')} wrap="grow" />
              <SelectField label="Usual currency" value={settings.defaultCurrency} onChange={(defaultCurrency) => set({ defaultCurrency }, `New entries start in ${defaultCurrency}`)} wrap="grow">
                {CURRENCIES.map((code) => <option key={code}>{code}</option>)}
              </SelectField>
            </div>
          </Panel>
          <Panel title="Look">
            <Choice
              label="Theme, shared with other harsh.bet apps" showLabel value={theme} options={[['light', 'Light'], ['dark', 'Dark'], ['system', 'Same as device']] as const}
              onChange={(next) => {
                setTheme(next);
                saveTheme(next);
              }}
            />
          </Panel>
          {!example && <Backups ledger={ledger} onBackup={onBackup} />}
          <Converter />
          {!example && <Sync sync={sync} cloud={cloud} loadCloud={loadCloud} />}
          {onExample && (
            <Panel title="Example">
              <p>Look around a made-up ledger with a few months in it. Yours isn’t touched.</p>
              <button type="button" className="btn" onClick={onExample}>See the example</button>
            </Panel>
          )}
          {!example && <Erase ledger={ledger} sync={sync} onBackup={onBackup} />}
        </div>
      </div>
    </>
  );
}
