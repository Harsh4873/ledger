import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import { visibleFolders } from '../lib/folders';
import { UNIT_LIST, unitName, unitShort } from '../lib/units';
import type { Folder, Kind, PaymentMethod, PriceUnit } from '../types';

interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  className?: string;
  children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: true }) => ReactNode;
}

/** A label above a control, with its hint or error tied to it for screen readers. */
export function Field({ label, hint, error, className = '', children }: FieldProps) {
  const id = useId();
  const note = `${id}-note`;
  return (
    <div className={`field ${className}`}>
      <label htmlFor={id}>{label}</label>
      {children({ id, ...(hint || error ? { 'aria-describedby': note } : {}), ...(error ? { 'aria-invalid': true as const } : {}) })}
      {error ? <p id={note} className="field-error" role="alert">{error}</p> : hint ? <p id={note} className="field-hint">{hint}</p> : null}
    </div>
  );
}

type TextProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'className'> & {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: ReactNode;
  error?: string | null;
  /** Suggestions while typing. */
  suggest?: readonly string[];
  wrap?: string;
};

export function TextField({ label, value, onChange, hint, error, suggest, wrap, ...rest }: TextProps) {
  const list = useId();
  return (
    <Field label={label} hint={hint} error={error} className={wrap}>
      {(props) => (
        <>
          <input {...rest} {...props} className="input" value={value} list={suggest?.length ? list : undefined} onChange={(event) => onChange(event.target.value)} />
          {suggest && suggest.length > 0 && <datalist id={list}>{suggest.map((item) => <option key={item} value={item} />)}</datalist>}
        </>
      )}
    </Field>
  );
}

/** Kept as text while typing so "12." and an empty box behave, with the number keypad on a phone. */
export function NumberField({ unit, big, ...props }: Omit<TextProps, 'type' | 'suggest'> & { unit?: string; big?: boolean }) {
  const { label, value, onChange, hint, error, wrap, ...rest } = props;
  return (
    <Field label={label} hint={hint} error={error} className={wrap}>
      {(field) => (
        <span className={big ? 'number number-big' : 'number'}>
          {unit && <span className="number-unit" aria-hidden="true">{unit}</span>}
          <input {...rest} {...field} className="input" inputMode="decimal" autoComplete="off" value={value} onChange={(event) => onChange(event.target.value)} />
        </span>
      )}
    </Field>
  );
}

export function SelectField({ label, value, onChange, hint, error, wrap, children, ...rest }: Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'className'> & {
  label: string; value: string; onChange: (value: string) => void; hint?: ReactNode; error?: string | null; wrap?: string;
}) {
  return (
    <Field label={label} hint={hint} error={error} className={wrap}>
      {(field) => <select {...rest} {...field} className="input" value={value} onChange={(event) => onChange(event.target.value)}>{children}</select>}
    </Field>
  );
}

export function FolderSelect({ folders, kind, placeholder = 'No folder', ...rest }: {
  folders: readonly Folder[]; kind: Kind; label?: string; value: string; onChange: (id: string) => void; hint?: ReactNode; wrap?: string; placeholder?: string;
}) {
  const options = visibleFolders(folders, kind, rest.value);
  const known = options.some((folder) => folder.id === rest.value);
  return (
    <SelectField {...rest} label={rest.label ?? 'Folder'}>
      {!known && <option value={rest.value}>{placeholder}</option>}
      {options.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
    </SelectField>
  );
}

export const METHOD_NAMES: Record<PaymentMethod, string> = {
  card: 'Credit card', debit: 'Debit card', cash: 'Cash', ach: 'Bank transfer', zelle: 'Zelle', venmo: 'Venmo', other: 'Other',
};
export const METHODS = Object.keys(METHOD_NAMES) as PaymentMethod[];

export function MethodSelect({ label = 'Paid with', ...rest }: { label?: string; value: PaymentMethod; onChange: (method: PaymentMethod) => void; wrap?: string }) {
  return (
    <SelectField {...rest} label={label} onChange={(value) => rest.onChange(value as PaymentMethod)}>
      {METHODS.map((method) => <option key={method} value={method}>{METHOD_NAMES[method]}</option>)}
    </SelectField>
  );
}

export function UnitSelect({ units = UNIT_LIST, long, ...rest }: { label: string; value: PriceUnit; onChange: (unit: PriceUnit) => void; units?: readonly PriceUnit[]; long?: boolean; hint?: ReactNode; wrap?: string }) {
  return (
    <SelectField {...rest} onChange={(value) => rest.onChange(value as PriceUnit)}>
      {units.map((unit) => <option key={unit} value={unit}>{long ? unitName(unit, 1) : unitShort(unit)}</option>)}
    </SelectField>
  );
}

export function CheckField({ label, checked, onChange, hint, disabled }: { label: ReactNode; checked: boolean; onChange: (checked: boolean) => void; hint?: ReactNode; disabled?: boolean }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <span>{label}{hint && <small>{hint}</small>}</span>
    </label>
  );
}

/** A few choices side by side. Arrow keys move between them, as with any radio buttons. */
export function Choice<T extends string>({ label, value, onChange, options, showLabel }: {
  label: string; value: T; onChange: (value: T) => void; options: ReadonlyArray<readonly [T, string]>; showLabel?: boolean;
}) {
  const name = useId();
  return (
    <fieldset className="choice">
      <legend className={showLabel ? 'choice-label' : 'sr-only'}>{label}</legend>
      <div className="choice-row">
        {options.map(([id, text]) => (
          <label key={id} className={id === value ? 'is-on' : ''}>
            <input type="radio" name={name} value={id} checked={id === value} onChange={() => onChange(id)} />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
