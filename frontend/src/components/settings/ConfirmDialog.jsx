import React, { useRef } from 'react';
import useDialogFocus from './useDialogFocus';

export default function ConfirmDialog({ title, description, confirmLabel, cancelLabel, busy, onConfirm, onCancel, error }) {
  const ref = useRef(null);
  useDialogFocus(ref, () => { if (!busy) onCancel(); });
  return <div className="settings-confirm-backdrop" onClick={() => { if (!busy) onCancel(); }}>
    <div ref={ref} tabIndex={-1} className="settings-confirm" role="alertdialog" aria-modal="true" aria-labelledby="settings-confirm-title" aria-describedby="settings-confirm-description" onClick={event => event.stopPropagation()}>
      <h2 id="settings-confirm-title">{title}</h2><p id="settings-confirm-description">{description}</p>
      {error && <p className="settings-status is-error" role="alert">{error}</p>}
      <div className="settings-actions"><button data-autofocus type="button" className="settings-button" disabled={busy} onClick={onCancel}>{cancelLabel}</button><button type="button" className="settings-button settings-button--danger" disabled={busy} onClick={onConfirm}>{confirmLabel}</button></div>
    </div>
  </div>;
}
