import { ArrowLeft, Copy, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { drop, linkTo, newId, put, useApp } from '../context';
import { dateLabel, isDate } from '../lib/dates';
import { money, plural, readAmount, round2, sum } from '../lib/money';
import { settle, settleText } from '../lib/split';
import type { SplitExpense, SplitGroup } from '../types';
import { Dialog } from '../ui/Dialog';
import { CheckField, Choice, Field, NumberField, SelectField, TextField } from '../ui/fields';
import { Empty, Figures, PageHead, Panel, type Figure } from '../ui/parts';

const listNames = (names: readonly string[]) => (names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

interface Person {
  key: string;
  /** The name before this edit, so a rename follows through to every expense. */
  was: string;
  name: string;
}

const isMe = (name?: string) => name?.trim().toLowerCase() === 'me';

function GroupDialog({ group, onClose }: { group?: SplitGroup; onClose: () => void }) {
  const { view, save } = useApp();
  const [name, setName] = useState(group?.name ?? '');
  const [people, setPeople] = useState<Person[]>(() => (group?.members ?? [view.splits.map((other) => other.me).find((own) => own && !isMe(own)) ?? '', '', '']).map((member) => ({ key: newId('p'), was: group ? member : '', name: member })));
  const [meKey, setMeKey] = useState(() => people[Math.max(0, group?.members.indexOf(group.me ?? '') ?? 0)]?.key ?? '');
  const [tried, setTried] = useState(false);
  const used = new Set(group?.expenses.flatMap((expense) => [expense.paidBy, ...expense.participants, ...Object.keys(expense.shares ?? {})]));
  const kept = people.map((person) => ({ ...person, name: person.name.trim() })).filter((person) => person.name || used.has(person.was));
  const names = kept.map((person) => person.name);
  const problem = !name.trim() ? 'Give the group a name.'
    : names.some((entry) => !entry) ? 'Someone with expenses needs a name.'
      : names.length < 2 ? 'Add at least two people.'
        : new Set(names.map((entry) => entry.toLowerCase())).size < names.length ? 'Two people have the same name. Add an initial.'
          : !kept.some((person) => person.key === meKey) ? 'Mark which one is you, and give them a name.' : null;

  function submit() {
    setTried(true);
    if (problem) return;
    const renamed = new Map(kept.filter((person) => person.was).map((person) => [person.was, person.name]));
    const to = (member: string) => renamed.get(member) ?? member;
    const next: SplitGroup = {
      ...group,
      id: group?.id ?? newId('split'),
      name: name.trim(),
      members: names,
      me: kept.find((person) => person.key === meKey)?.name ?? names[0],
      expenses: (group?.expenses ?? []).map((expense) => ({
        ...expense, paidBy: to(expense.paidBy), participants: expense.participants.map(to),
        ...(expense.shares ? { shares: Object.fromEntries(Object.entries(expense.shares).map(([member, amount]) => [to(member), amount])) } : {}),
      })),
    };
    save([put('splits', next)], `${group ? 'Changed' : 'Added'} ${next.name}`);
    if (!group) location.hash = linkTo('split', { id: next.id });
    onClose();
  }

  return (
    <Dialog
      title={group ? 'Edit group' : 'New group'} onClose={onClose} onSubmit={submit} dirty={Boolean(group || name)}
      actions={(
        <>
          {group && (
            <button type="button" className="btn btn-danger" onClick={() => {
              save([drop('splits', group.id)], `Deleted ${group.name}`);
              location.hash = linkTo('split');
              onClose();
            }}
            >Delete
            </button>
          )}
          <button type="submit" className="btn btn-primary push">Save</button>
        </>
      )}
    >
      <TextField label="Name" value={name} onChange={setName} autoFocus={!group} autoComplete="off" autoCapitalize="words" placeholder="Cabin weekend" />
      <fieldset className="group">
        <legend>People</legend>
        {people.map((person, index) => (
          <div className="inline-form" key={person.key}>
            <input className="input" aria-label={`Person ${index + 1}`} placeholder={meKey === person.key ? 'Your name' : 'Name'} value={person.name} autoComplete="off" autoCapitalize="words" onChange={(event) => setPeople(people.map((other) => (other.key === person.key ? { ...other, name: event.target.value } : other)))} />
            <label className="mini-choice"><input type="radio" name="me" checked={meKey === person.key} onChange={() => setMeKey(person.key)} />Me</label>
            <button
              type="button" className="icon-btn" aria-label={`Remove ${person.name || `person ${index + 1}`}`} disabled={used.has(person.was)}
              title={used.has(person.was) ? 'They are part of an expense' : undefined} onClick={() => setPeople(people.filter((other) => other.key !== person.key))}
            ><X size={18} aria-hidden="true" />
            </button>
          </div>
        ))}
        <button type="button" className="btn" onClick={() => setPeople([...people, { key: newId('p'), was: '', name: '' }])}><Plus size={16} aria-hidden="true" />Add a person</button>
      </fieldset>
      {tried && problem && <p className="field-error" role="alert">{problem}</p>}
    </Dialog>
  );
}

function ExpenseDialog({ group, expense, payment, onClose }: { group: SplitGroup; expense?: SplitExpense; payment?: { from: string; to: string; amount: number }; onClose: () => void }) {
  const { now, save } = useApp();
  const isPayment = Boolean(expense?.payment || payment);
  const [description, setDescription] = useState(expense?.description ?? '');
  const [amount, setAmount] = useState(expense ? String(expense.amount) : payment ? String(payment.amount) : '');
  const [date, setDate] = useState(expense?.date ?? now);
  const [paidBy, setPaidBy] = useState(expense?.paidBy ?? payment?.from ?? group.me ?? group.members[0]);
  const [paidTo, setPaidTo] = useState(expense?.participants[0] ?? payment?.to ?? group.members.find((name) => name !== paidBy) ?? '');
  const [people, setPeople] = useState<string[]>(expense && !expense.payment ? expense.participants : group.members);
  const [how, setHow] = useState<'even' | 'exact'>(expense?.shares ? 'exact' : 'even');
  const [shares, setShares] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(expense?.shares ?? {}).map(([name, value]) => [name, String(value)])));
  const [tried, setTried] = useState(false);

  const total = readAmount(amount);
  const exact = Object.fromEntries(group.members.map((name) => [name, Math.max(0, round2(readAmount(shares[name] ?? '') ?? 0))]).filter(([, value]) => value));
  const given = sum(Object.values(exact) as number[], (value) => value);
  const left = round2((total ?? 0) - given);
  const problem = !(total !== null && total > 0) ? 'Enter an amount.'
    : !isDate(date) ? 'Pick a date.'
      : isPayment ? (paidBy === paidTo ? 'Choose two different people.' : null)
        : !description.trim() ? 'What was it for?'
          : how === 'even' ? (people.length === 0 ? 'Choose who shared it.' : null)
            : left !== 0 ? `The shares are ${money(Math.abs(left))} ${left > 0 ? 'short of' : 'over'} the total.` : null;

  function submit() {
    setTried(true);
    if (problem || total === null) return;
    const next: SplitExpense = {
      id: expense?.id ?? newId('x'), date, amount: round2(total), paidBy, description: description.trim(),
      ...(isPayment ? { participants: [paidTo], payment: true }
        : how === 'exact' ? { participants: Object.keys(exact), shares: exact as Record<string, number> }
          : { participants: group.members.filter((name) => people.includes(name)) }),
    };
    const expenses = expense ? group.expenses.map((other) => (other.id === expense.id ? next : other)) : [...group.expenses, next];
    save([put('splits', { ...group, expenses })], isPayment ? `${paidBy === group.me ? 'You' : paidBy} paid ${paidTo === group.me ? 'you' : paidTo} ${money(next.amount)}` : `Saved ${next.description}, ${money(next.amount)}`);
    onClose();
  }

  const person = (label: string, value: string, onChange: (name: string) => void) => (
    <SelectField label={label} value={value} onChange={onChange} wrap="grow">
      {[...new Set([...group.members, value])].map((name) => <option key={name}>{name}</option>)}
    </SelectField>
  );

  return (
    <Dialog
      title={isPayment ? 'Payment' : expense ? 'Edit expense' : 'Add expense'} onClose={onClose} onSubmit={submit} dirty={Boolean(expense || description || amount)}
      actions={(
        <>
          {expense && (
            <button type="button" className="btn btn-danger" onClick={() => {
              save([put('splits', { ...group, expenses: group.expenses.filter((other) => other.id !== expense.id) })], `Deleted ${expense.description || 'the payment'}`);
              onClose();
            }}
            >Delete
            </button>
          )}
          <button type="submit" className="btn btn-primary push">Save</button>
        </>
      )}
    >
      {!isPayment && <TextField label="What for" value={description} onChange={setDescription} autoFocus={!expense} autoComplete="off" autoCapitalize="sentences" />}
      <div className="field-row">
        <NumberField label="Amount" unit="$" value={amount} onChange={setAmount} wrap="grow" />
        <Field label="Date" className="grow">{(props) => <input {...props} type="date" className="input" value={date} onChange={(event) => setDate(event.target.value)} />}</Field>
      </div>
      {isPayment ? <div className="field-row">{person('From', paidBy, setPaidBy)}{person('To', paidTo, setPaidTo)}</div> : (
        <>
          {person('Paid by', paidBy, setPaidBy)}
          <Choice label="Shared" showLabel value={how} onChange={setHow} options={[['even', 'Evenly'], ['exact', 'By amount']] as const} />
          <fieldset className="group">
            <legend className="sr-only">Who shared it</legend>
            {how === 'even' ? (
              <>
                {group.members.map((name) => <CheckField key={name} label={name} checked={people.includes(name)} onChange={(on) => setPeople(on ? [...people, name] : people.filter((other) => other !== name))} />)}
                {total !== null && total > 0 && people.length > 0 && <p className="field-hint">{money(total / people.length)} each</p>}
              </>
            ) : (
              <>
                {group.members.map((name) => (
                  <div className="priced" key={name}><span>{name}</span><NumberField label={`${name}’s share`} unit="$" value={shares[name] ?? ''} onChange={(value) => setShares({ ...shares, [name]: value })} wrap="bare" /></div>
                ))}
                {total !== null && total > 0 && <p className="field-hint">{left === 0 ? 'That adds up.' : `${money(Math.abs(left))} ${left > 0 ? 'left to share out' : 'too much'}`}</p>}
              </>
            )}
          </fieldset>
        </>
      )}
      {tried && problem && <p className="field-error" role="alert">{problem}</p>}
    </Dialog>
  );
}

const standing = (group: SplitGroup) => {
  const mine = settle(group).balances[group.me ?? group.members[0]] ?? 0;
  return mine > 0 ? `You’re owed ${money(mine)}` : mine < 0 ? `You owe ${money(-mine)}` : group.expenses.length > 0 ? 'Even' : 'Nothing yet';
};

function GroupView({ group }: { group: SplitGroup }) {
  const { now, addEntry } = useApp();
  const [open, setOpen] = useState<'group' | { expense?: SplitExpense; payment?: { from: string; to: string; amount: number } } | null>(null);
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const summary = settle(group);
  const me = group.me ?? group.members[0];
  const mine = summary.balances[me] ?? 0;
  const share = summary.shares[me] ?? 0;
  const text = settleText(group);
  const you = (name: string) => (name === me ? 'you' : name);
  const You = (name: string) => (name === me ? 'You' : name);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied('yes');
    } catch {
      setCopied('no');
    }
  }

  const figures: Figure[] = [
    { label: 'Spent together', value: money(summary.total), detail: plural(group.expenses.filter((expense) => !expense.payment).length, 'expense') },
    { label: 'Your share', value: money(share), detail: `you paid ${money(summary.paid[me] ?? 0)}` },
    { label: mine > 0 ? 'You’re owed' : mine < 0 ? 'You owe' : 'Between you', value: mine === 0 ? 'Even' : money(Math.abs(mine)) },
  ];

  return (
    <>
      <PageHead title={group.name} note={listNames(group.members)} before={<a className="icon-btn" href={linkTo('split')} aria-label="Back to all groups"><ArrowLeft size={22} aria-hidden="true" /></a>}>
        <button type="button" className="btn" onClick={() => setOpen('group')}>Edit group</button>
        <button type="button" className="btn btn-primary" onClick={() => setOpen({})}><Plus size={18} aria-hidden="true" />Add expense</button>
      </PageHead>
      <Panel><Figures items={figures} /></Panel>
      <div className="columns">
        <div>
          <Panel title="Expenses">
            {group.expenses.length === 0 ? <p className="quiet">Add what each person paid for. Ledger works out who owes whom.</p> : (
              <ul className="rows">
                {[...group.expenses].sort((a, b) => b.date.localeCompare(a.date)).map((expense) => (
                  <li key={expense.id}>
                    <button type="button" className="row" onClick={() => setOpen({ expense })}>
                      <span className="row-main">
                        <strong>{expense.payment ? `${You(expense.paidBy)} paid ${you(expense.participants[0])} back` : expense.description}</strong>
                        <span className="row-notes">
                          <span>{dateLabel(expense.date, now)}</span>
                          {!expense.payment && <span>{You(expense.paidBy)} paid</span>}
                          {!expense.payment && <span>{expense.shares ? 'by amount' : expense.participants.length === group.members.length ? 'shared by everyone' : `shared by ${listNames(expense.participants.map(you))}`}</span>}
                        </span>
                      </span>
                      <span className="row-amount">{money(expense.amount)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
        <div>
          <Panel title="Settling up">
            {summary.transfers.length === 0 ? <p className="quiet">Everyone is even.</p> : (
              <ul className="rows">
                {summary.transfers.map((transfer) => (
                  <li key={`${transfer.from}-${transfer.to}`} className="due">
                    <span className="row"><span className="row-main"><strong>{You(transfer.from)} {transfer.from === me ? 'pay' : 'pays'} {you(transfer.to)}</strong></span><span className="row-amount">{money(transfer.amount)}</span></span>
                    <span className="due-actions"><button type="button" className="btn btn-small" onClick={() => setOpen({ payment: transfer })}>Paid<span className="sr-only">, {You(transfer.from)} to {you(transfer.to)}</span></button></span>
                  </li>
                ))}
              </ul>
            )}
            {group.expenses.length > 0 && <button type="button" className="btn btn-block" onClick={() => void copy()}><Copy size={16} aria-hidden="true" />{copied === 'yes' ? 'Copied' : 'Copy a summary to send'}</button>}
            {isMe(me) && group.expenses.length > 0 && <p className="quiet">The summary calls you “{me}”. Put your name in under Edit group so the others can follow it.</p>}
            {copied === 'no' && <Field label="Copy this">{(props) => <textarea {...props} className="input" rows={8} readOnly value={text} onFocus={(event) => event.target.select()} />}</Field>}
          </Panel>
          <Panel title="Each person">
            <div className="table-scroll">
              <table>
                <thead><tr><th scope="col">Name</th><th scope="col" className="num">Paid</th><th scope="col" className="num">Share</th><th scope="col" className="num">Balance</th></tr></thead>
                <tbody>
                  {group.members.map((name) => {
                    const balance = summary.balances[name] ?? 0;
                    return <tr key={name}><th scope="row">{name}{name === me && !isMe(me) ? ' (you)' : ''}</th><td className="num">{money(summary.paid[name] ?? 0)}</td><td className="num">{money(summary.shares[name] ?? 0)}</td><td className="num">{balance > 0 ? '+' : ''}{money(balance)}</td></tr>;
                  })}
                </tbody>
              </table>
            </div>
          </Panel>
          {share > 0 && (
            <Panel title="In your own ledger">
              <p>Add your {money(share)} share as one entry. Skip this if the things you paid for are already there from a statement.</p>
              <button type="button" className="btn" onClick={() => addEntry({ kind: 'expense', amount: share, name: group.name, tags: [group.name.toLowerCase()] })}>Add my share</button>
            </Panel>
          )}
        </div>
      </div>
      {open === 'group' && <GroupDialog group={group} onClose={() => setOpen(null)} />}
      {open && open !== 'group' && <ExpenseDialog group={group} expense={open.expense} payment={open.payment} onClose={() => setOpen(null)} />}
    </>
  );
}

export function SplitPage({ params }: { params: URLSearchParams }) {
  const { view } = useApp();
  const [adding, setAdding] = useState(false);
  const group = view.splits.find((entry) => entry.id === params.get('id'));
  if (group) return <GroupView group={group} />;
  return (
    <>
      <PageHead title="Split">
        <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}><Plus size={18} aria-hidden="true" />New group</button>
      </PageHead>
      {view.splits.length === 0 ? (
        <Empty title="No groups yet"><p>Make one for a trip or an apartment. Add who paid for what, and Ledger works out the fewest payments that settle it to the cent.</p></Empty>
      ) : (
        <Panel>
          <ul className="rows">
            {view.splits.map((entry) => (
              <li key={entry.id}>
                <a className="row" href={linkTo('split', { id: entry.id })}>
                  <span className="row-main"><strong>{entry.name}</strong><span className="row-notes"><span>{listNames(entry.members)}</span></span></span>
                  <span className="row-amount">{standing(entry)}<small>{money(settle(entry).total)} in total</small></span>
                </a>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {adding && <GroupDialog onClose={() => setAdding(false)} />}
    </>
  );
}
