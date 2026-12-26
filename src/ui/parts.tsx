import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { useApp } from '../context';
import { dateLabel } from '../lib/dates';
import { money } from '../lib/money';
import type { Entry } from '../types';
import { FolderMark } from './icons';

export function PageHead({ title, note, children, before, after }: { title: string; note?: ReactNode; children?: ReactNode; before?: ReactNode; after?: ReactNode }) {
  return (
    <header className="page-head">
      <div className="page-title">
        {before}
        <h1>{title}</h1>
        {after}
      </div>
      {children && <div className="page-actions">{children}</div>}
      {note && <p className="page-note">{note}</p>}
    </header>
  );
}

export function Panel({ title, action, children, className = '', note }: { title?: string; action?: ReactNode; children: ReactNode; className?: string; note?: ReactNode }) {
  return (
    <section className={`panel ${className}`}>
      {(title || action) && (
        <header className="panel-head">
          {title && <h2>{title}</h2>}
          {action}
        </header>
      )}
      {note && <p className="panel-note">{note}</p>}
      {children}
    </section>
  );
}

export function Empty({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      {children}
      {actions && <div className="empty-actions">{actions}</div>}
    </div>
  );
}

export interface Figure {
  label: string;
  value: string;
  detail?: ReactNode;
  tone?: 'good' | 'danger';
}

export function Figures({ items }: { items: readonly Figure[] }) {
  return (
    <dl className="figures">
      {items.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd className={item.tone ? `figure tone-text-${item.tone}` : 'figure'}>{item.value}</dd>
          {item.detail && <dd className="figure-detail">{item.detail}</dd>}
        </div>
      ))}
    </dl>
  );
}

export const signedMoney = (entry: Entry) => (entry.kind === 'income' ? `+${money(entry.amountUsd)}` : money(entry.amountUsd));

/** One saved entry. Tapping it opens the form, or ticks it while choosing several. */
export function EntryRow({ entry, showDate, picked, onPick }: { entry: Entry; showDate?: boolean; picked?: boolean; onPick?: (picked: boolean) => void }) {
  const { folderOf, editEntry, now } = useApp();
  const folder = folderOf(entry.folderId, entry.kind);
  const body = (
    <>
      <FolderMark folder={folder} />
      <span className="row-main">
        <strong>{entry.merchant || folder.name}</strong>
        <span className="row-notes">
          <span className={showDate ? undefined : 'sr-only'}>{dateLabel(entry.date, now)}</span>
          <span>{folder.name}</span>
          {entry.currency !== 'USD' && <span>{money(entry.amount, entry.currency)}</span>}
          {entry.note && <span className="row-note">{entry.note}</span>}
          {entry.tags.map((tag) => <span key={tag}>#{tag}</span>)}
        </span>
      </span>
      <span className={entry.kind === 'income' ? 'row-amount is-in' : 'row-amount'}>{signedMoney(entry)}</span>
    </>
  );
  if (onPick) {
    return (
      <label className={picked ? 'row row-pick is-picked' : 'row row-pick'}>
        <input type="checkbox" checked={Boolean(picked)} onChange={(event) => onPick(event.target.checked)} />
        {body}
      </label>
    );
  }
  return <button type="button" className="row" onClick={() => editEntry(entry)}>{body}</button>;
}

export function MoreLink({ href, children }: { href: string; children: ReactNode }) {
  return <a className="more-link" href={href}>{children}<ChevronRight size={16} aria-hidden="true" /></a>;
}
