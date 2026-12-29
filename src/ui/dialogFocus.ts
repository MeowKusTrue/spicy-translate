import { useEffect } from 'react';

/** Focus stays inside an open dialog, Escape closes it, and focus returns to where it was. */
export function useDialogFocus(id: string, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const box = document.getElementById(id), previous = document.activeElement as HTMLElement | null;
    box?.querySelector<HTMLElement>('button')?.focus();
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
      if (e.key !== 'Tab' || !box) return;
      const all = [...box.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),summary,[tabindex="0"]')].filter(x => x.getClientRects().length);
      const first = all[0], last = all.at(-1); if (!first) return;
      if (e.shiftKey && (document.activeElement === first || !box.contains(document.activeElement))) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || !box.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', keys, true);
    return () => { document.removeEventListener('keydown', keys, true); previous?.focus({ preventScroll: true }); };
  }, [id, open, close]);
}
