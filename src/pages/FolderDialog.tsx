import { useState } from 'react';
import { drop, newId, put, useApp } from '../context';
import { FOLDER_COLORS } from '../data/folders';
import { fallbackFolder } from '../lib/folders';
import { plural, readAmount, round2 } from '../lib/money';
import type { Folder, Kind } from '../types';
import { Dialog } from '../ui/Dialog';
import { CheckField, FolderSelect, NumberField, TextField } from '../ui/fields';
import { FOLDER_ICONS } from '../ui/icons';

const COLOR_NAMES = ['Green', 'Coral', 'Gold', 'Blue', 'Lavender', 'Wine', 'Teal', 'Grass', 'Pink', 'Gray'];

export function FolderDialog({ folder, kind, onClose }: { folder?: Folder; kind: Kind; onClose: () => void }) {
  const { view, save } = useApp();
  const [name, setName] = useState(folder?.name ?? '');
  const [color, setColor] = useState(folder?.color ?? FOLDER_COLORS[view.folders.length % FOLDER_COLORS.length]);
  const [icon, setIcon] = useState(folder?.icon ?? 'folder');
  const [budget, setBudget] = useState(folder?.monthlyBudget ? String(folder.monthlyBudget) : '');
  const [hidden, setHidden] = useState(Boolean(folder?.hidden));
  const [deleting, setDeleting] = useState(false);
  const inside = folder ? view.entries.filter((entry) => entry.folderId === folder.id && entry.kind === folder.kind) : [];
  const others = view.folders.filter((other) => other.id !== folder?.id);
  const [moveTo, setMoveTo] = useState(() => fallbackFolder(others, kind));
  const [tried, setTried] = useState(false);
  const word = kind === 'expense' ? 'Monthly budget' : 'Monthly goal';

  if (deleting && folder) {
    const bills = view.bills.filter((bill) => bill.folderId === folder.id);
    return (
      <Dialog
        title={`Delete ${folder.name}`} onClose={onClose}
        onSubmit={() => {
          save([
            drop('folders', folder.id),
            ...inside.map((entry) => put('transactions', { ...entry, folderId: moveTo })),
            ...bills.map((bill) => put('recurring', { ...bill, folderId: moveTo })),
          ], `Deleted ${folder.name}`);
          onClose();
        }}
        actions={<><button type="button" className="btn" onClick={() => setDeleting(false)}>Back</button><button type="submit" className="btn btn-danger push">Delete folder</button></>}
      >
        {inside.length + bills.length > 0
          ? <FolderSelect label={`Move its ${[inside.length && plural(inside.length, 'entry', 'entries'), bills.length && plural(bills.length, 'bill')].filter(Boolean).join(' and ')} to`} folders={others} kind={kind} value={moveTo} onChange={setMoveTo} />
          : <p>Nothing is in this folder.</p>}
      </Dialog>
    );
  }

  return (
    <Dialog
      title={folder ? 'Edit folder' : 'New folder'} onClose={onClose} dirty={Boolean(folder || name)}
      onSubmit={() => {
        setTried(true);
        if (!name.trim()) return;
        const next: Folder = {
          id: folder?.id ?? newId('f'), kind, name: name.trim(), color, icon, monthlyBudget: Math.max(0, round2(readAmount(budget) ?? 0)),
          order: folder?.order ?? Math.max(0, ...view.folders.map((other) => other.order)) + 1, ...(hidden ? { hidden: true } : {}),
        };
        save([put('folders', next)], `Saved ${next.name}`);
        onClose();
      }}
      actions={(
        <>
          {folder && <button type="button" className="btn btn-danger" onClick={() => setDeleting(true)}>Delete</button>}
          <button type="submit" className="btn btn-primary push">Save</button>
        </>
      )}
    >
      <div className="field-row">
        <TextField label="Name" value={name} onChange={setName} autoFocus={!folder} autoComplete="off" autoCapitalize="sentences" error={tried && !name.trim() ? 'Give it a name.' : null} wrap="grow" />
        <NumberField label={word} unit="$" value={budget} onChange={setBudget} placeholder="None" wrap="grow" />
      </div>
      <fieldset className="choice">
        <legend className="choice-label">Color</legend>
        <div className="swatches">
          {FOLDER_COLORS.map((option, index) => (
            <label key={option} style={{ '--tone': option } as React.CSSProperties}><input type="radio" name="color" checked={color === option} onChange={() => setColor(option)} /><span className="sr-only">{COLOR_NAMES[index]}</span></label>
          ))}
        </div>
      </fieldset>
      <fieldset className="choice">
        <legend className="choice-label">Icon</legend>
        <div className="icon-grid">
          {Object.entries(FOLDER_ICONS).map(([id, Icon]) => (
            <label key={id}><input type="radio" name="icon" checked={icon === id} onChange={() => setIcon(id)} /><Icon size={20} aria-hidden="true" /><span className="sr-only">{id.replace(/-\d+$/, '').replace(/-/g, ' ')}</span></label>
          ))}
        </div>
      </fieldset>
      {folder && <CheckField label="Hide this folder" checked={hidden} onChange={setHidden} hint="It won’t be offered for new entries. What is already in it still counts." />}
    </Dialog>
  );
}
