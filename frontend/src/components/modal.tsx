'use client';

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Icon } from './icon';

type ModalProps = {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  footer?: ReactNode;
};

const focusable = 'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';

function wrapTab(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== 'Tab') return;
  const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(focusable))
    .filter(control => control.getClientRects().length > 0);
  const first = controls[0];
  const last = controls.at(-1);
  const boundary = event.shiftKey ? first : last;
  if (!first || document.activeElement === boundary) {
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus();
  }
}

export function Modal({ title, onClose, children, wide = false, footer }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const trigger = document.activeElement;
    const bodyStyle = document.body.style;
    const overflow = bodyStyle.overflow;
    dialog.showModal();
    bodyStyle.overflow = 'hidden';

    return () => {
      dialog.close();
      bodyStyle.overflow = overflow;
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);

  return (
    <dialog ref={ref} className={`modal ${wide ? 'modal-wide' : ''}`} aria-label={title}
      onKeyDown={wrapTab} onCancel={onClose}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="modal-close-bar">
        <button className="icon-button modal-close" aria-label="Закрыть" onClick={onClose}><Icon name="close" /></button>
      </div>
      <div className="modal-inner">{children}</div>
      {footer && <div className="modal-footer">{footer}</div>}
    </dialog>
  );
}
