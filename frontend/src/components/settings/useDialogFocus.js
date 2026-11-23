import { useEffect, useRef } from 'react';

const focusable = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

export default function useDialogFocus(ref, onClose, enabled = true) {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    if (!enabled) return;
    const previous = document.activeElement;
    const frame = requestAnimationFrame(() => {
      const target = ref.current?.querySelector('[data-autofocus], [aria-selected="true"], button');
      (target || ref.current)?.focus();
    });
    const onKeyDown = event => {
      const dialogs = document.querySelectorAll('[aria-modal="true"]');
      if (dialogs[dialogs.length - 1] !== ref.current) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close.current?.();
      }
      if (event.key !== 'Tab') return;
      const items = [...ref.current.querySelectorAll(focusable)].filter(el => el.getClientRects().length && !el.matches(':disabled'));
      const first = items[0];
      const last = items.at(-1);
      if (!first) { event.preventDefault(); ref.current.focus(); return; }
      if (!ref.current.contains(document.activeElement) || (event.shiftKey && document.activeElement === first) || (!event.shiftKey && document.activeElement === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKeyDown, true);
      if (previous instanceof HTMLElement && previous !== document.body && previous.isConnected && previous.getClientRects().length) previous.focus();
      else {
        const fallback = [...document.querySelectorAll('.account-trigger, .app-header__icon-btn')].find(el => el.getClientRects().length && el.getBoundingClientRect().x >= 0);
        fallback?.focus();
      }
    };
  }, [ref, enabled]);
}
