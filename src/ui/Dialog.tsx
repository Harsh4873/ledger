import { X } from 'lucide-react';
import { useEffect, useId, useRef, type FormEvent, type ReactNode } from 'react';

interface DialogProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Buttons along the bottom. */
  actions?: ReactNode;
  onSubmit?: () => void;
  wide?: boolean;
  /** Something has been typed, so a stray tap outside doesn't throw it away. */
  dirty?: boolean;
}

/** The browser's own dialog, so focus stays inside it, Escape closes it and focus goes back afterwards. */
export function Dialog({ title, onClose, children, actions, onSubmit, wide, dirty }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit?.();
  };
  const body = (
    <>
      <header className="dialog-head">
        <h2 id={heading}>{title}</h2>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X size={20} aria-hidden="true" /></button>
      </header>
      <div className="dialog-body">{children}</div>
      {actions && <footer className="dialog-foot">{actions}</footer>}
    </>
  );

  return (
    <dialog
      ref={ref}
      className={wide ? 'dialog dialog-wide' : 'dialog'}
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onMouseDown={(event) => { if (event.target === ref.current && !dirty) onClose(); }}
    >
      {onSubmit ? <form className="dialog-form" onSubmit={submit} noValidate>{body}</form> : <div className="dialog-form">{body}</div>}
    </dialog>
  );
}
