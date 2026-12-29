// Sync dock toggling + keyboard: F/G/H, A/D, Space, arrows, [ ] ', , . nudge, M/U join/split, N magnet, L loop, R, Del, Ctrl+Z.
import { S, emit, isBg, isTr, layerText, ls, mkLayer, setVoff, toast, viewWords, wordsOf, type Page } from './state.ts';
import { now, pause, play, seekTo, setRate } from './audio.ts';
import { PV } from './preview.ts';
import { timelineShown } from './ui/Studio.tsx';
import { PREVIEW_EDIT } from './previewEdit.ts';
import { doRedo, doUndo, joinWords, mark, nudgeWord, resetWord, setLayer, splitWord, stepWord, stepDoubt, stepReview } from './sync.ts';
import { isApp, appZoom } from './desktop.ts';
import { snapshot } from './persist.ts';
import { folderSupported, saveToFolder } from './folder.ts';
import { copyLines, copyTiming, fullDraft, openEdit, pasteLines, pasteTimingHere, repeatChorus } from './lineEdit.ts';
import { W, drawWave } from './waveform/wave.ts';
import { cycleAgent, setAgent } from './agents.ts';

export const PAGES: [Page, string][] = [['track', 'Трек'], ['text', 'Текст'], ['tr', 'Перевод'], ['sync', 'Синхра'], ['export', 'Экспорт']];
/** switch the tab; «Синхра» opens the word-sync dock (wave, keys), the others close it */
export function setPage(p: Page) {
  if ((PREVIEW_EDIT.active || S.editDraft) && p !== S.page) return toast('Сначала сохрани или отмени правку в просмотре.', 'err');
  if (p === 'sync' && !S.lines.some(l => layerText(l, S.layer).trim())) {
    const layer = (['orig', 'bgo', 'tr', 'bg'] as const).find(k => S.lines.some(l => layerText(l, k).trim()));
    if (layer) S.layer = layer;
  }
  if (p !== 'sync' && p !== S.page) S.prevPage = p;
  S.page = p; ls.set('page', p);
  if (p === 'text' && (!S.full || !S.full.dirty)) S.full = fullDraft();
  const dock = p === 'sync';
  if (dock !== S.dock) {
    S.dock = dock; document.body.classList.toggle('dock-open', dock && timelineShown());
    if (dock && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (dock) { setTimeout(drawWave, 30); if (!ls.get('helpSeen', '')) { S.help = true; ls.set('helpSeen', '1'); } }
    PV.lastAct = -2;
  }
  document.body.classList.toggle('editor-focus', p === 'sync' && ls.get('editorFocus', '0') === '1');
  updateKbd(); emit(); window.scrollTo({ top: 0 });
}
export function toggleEditorFocus() {
  if (PREVIEW_EDIT.active) return toast('Сначала сохрани или отмени правку в просмотре.', 'err');
  const focus = !document.body.classList.contains('editor-focus');
  ls.set('editorFocus', focus ? '1' : '0'); document.body.classList.toggle('editor-focus', focus);
  emit(); requestAnimationFrame(drawWave);
}
export function toggleDock(on?: boolean) { setPage((on ?? !S.dock) ? 'sync' : S.prevPage || 'tr'); }
export function setSnap(on: boolean) { S.snap = on; ls.set('snap', on ? '1' : '0'); toast(on ? '🧲 Магнит включён (N). Ctrl при перетаскивании — отключает на лету.' : 'Магнит выключен (N).', 'ok'); }
export function setLoop(on: boolean) { S.loop = on; toast(on ? '🔁 Цикл выбранной строки включён (L). Жми Space.' : 'Цикл выключен.', 'ok'); }
export function updateKbd() {
  const a = document.activeElement as HTMLInputElement | null;
  const typing = !!a && (a.isContentEditable || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || (a.tagName === 'INPUT' && ['text', 'number', 'search'].includes(a.type)));
  if (typing !== S.typing) { S.typing = typing; emit(); }
}
const blurActive = () => { const a = document.activeElement; if (a instanceof HTMLElement && a !== document.body) a.blur(); };

const KEYS = new Set(['KeyJ', 'KeyQ', 'KeyC', 'KeyB', 'KeyT', 'KeyE', 'Digit1', 'Digit2', 'Digit3', 'KeyV', 'KeyM', 'KeyU', 'KeyN', 'KeyL', 'KeyR', 'Comma', 'Period', 'Space', 'KeyF', 'KeyG', 'KeyH', 'KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight', 'BracketLeft', 'BracketRight', 'Quote', 'Delete', 'Backspace']);
function onKey(e: KeyboardEvent) {
  if (S.help || S.metaEd || S.palette || S.railEdit || S.alignPanel || e.defaultPrevented) return;
  const tg = e.target as HTMLInputElement, tag = tg.tagName;
  if (tg.isContentEditable || tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && tg.type !== 'range' && tg.type !== 'checkbox' && tg.type !== 'radio' && tg.type !== 'file')) return;
  const c = e.code;
  // Playback belongs to the player on every page; a text field keeps its own spaces.
  if (c === 'Space' && tag === 'INPUT' && ['checkbox','radio','file'].includes(tg.type)) return;
  if (c === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); if (!e.repeat) S.playing ? pause() : play(); return; }
  if (S.editDraft || !S.dock) return;
  if ((e.ctrlKey || e.metaKey) && c === 'KeyZ') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
  if ((e.ctrlKey || e.metaKey) && (c === 'KeyC' || c === 'KeyV')) { // Ctrl: whole lines · Ctrl+Shift: only the word timing of a line
    e.preventDefault();
    if (e.shiftKey) return c === 'KeyC' ? copyTiming() : pasteTimingHere();
    return c === 'KeyC' ? copyLines() : pasteLines();
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (!KEYS.has(c)) return;
  e.preventDefault();
  if (c === 'ArrowLeft') return seekTo(now() - (e.shiftKey ? 1 : 5));
  if (c === 'ArrowRight') return seekTo(now() + (e.shiftKey ? 1 : 5));
  if (c === 'BracketLeft') return setRate(S.rate - 0.25);
  if (c === 'BracketRight') return setRate(S.rate + 0.25);
  if (c === 'Quote') return setRate(1);
  if (c === 'Comma' || c === 'Period') return nudgeWord((c === 'Comma' ? -1 : 1) * (e.shiftKey ? 0.05 : 0.01));
  if (c === 'Digit1') return setAgent('v1');
  if (c === 'Digit2') return setAgent('v2');
  if (c === 'Digit3') return setAgent('v1000');
  if (c === 'KeyV') { if (S.sel) cycleAgent(S.sel.i); return; }
  if (c === 'KeyM') return joinWords();
  if (c === 'KeyU') return splitWord();
  if (e.repeat) return;
  if (c === 'KeyB') { setLayer(mkLayer(!isBg(S.layer), isTr(S.layer))); return toast(isBg(S.layer) ? 'Дорожка: бэк (B — обратно на основу).' : 'Дорожка: основа.', 'ok'); }
  if (c === 'KeyT') { setLayer(mkLayer(isBg(S.layer), !isTr(S.layer))); return toast(isTr(S.layer) ? 'Размечаем перевод (T).' : 'Размечаем оригинал (T).', 'ok'); }
  if (c === 'KeyE') { if (S.sel) openEdit(S.sel.i, S.layer, wordsOf(S.sel.i, S.layer).length ? S.sel.k : -1); return; }
  if (c === 'KeyC') return repeatChorus();
  if (c === 'KeyN') return setSnap(!S.snap);
  if (c === 'KeyL') return setLoop(!S.loop);
  if (c === 'KeyR') { if (S.sel) { const vw = viewWords(S.sel.i, S.layer).filter(x => x.a != null); seekTo(Math.max(0, (vw.length ? vw[0].a! : S.lines[S.sel.i].t) - 0.4)); } return; }
  if (c === 'KeyQ') return stepDoubt(e.shiftKey ? -1 : 1);
  if (c === 'KeyJ') return stepReview(e.shiftKey ? -1 : 1);
  if (c === 'KeyA') return stepWord(-1);
  if (c === 'KeyD') return stepWord(1);
  if (c === 'Delete' || c === 'Backspace') return resetWord();
  mark(c === 'KeyF' ? 'F' : c === 'KeyG' ? 'G' : 'H');
}

/** global listeners (installed once) */
export function installHotkeys() {
  document.addEventListener('keydown', onKey);
  // browser actions that collide with the editor are switched off
  addEventListener('wheel', e => { if (e.ctrlKey) e.preventDefault(); }, { passive: false }); // page zoom by Ctrl+wheel (the wave zooms itself)
  document.addEventListener('keydown', e => {
    const c = e.code, ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'Alt') e.preventDefault(); // releasing Alt after an Alt+drag copy would focus the browser menu
    if (ctrl && !e.shiftKey && c === 'KeyS') { e.preventDefault(); if (folderSupported()) saveToFolder(); else if (S.lines.length) snapshot('вручную').then(() => toast('Сохранено: снимок проекта (Трек → Проекты и история). Автосохранение тоже работает.', 'ok')); }
    if (ctrl && !e.shiftKey && c === 'KeyF') { e.preventDefault(); setPage('tr'); if (!S.find) S.find = { q: '', r: '', where: 'all', cs: false, word: true }; emit(); setTimeout(() => document.getElementById('findQ')?.focus(), 50); }
    if (isApp && (c === 'F5' || (ctrl && (c === 'KeyR' || c === 'KeyP' || c === 'KeyU' || c === 'KeyJ')))) e.preventDefault(); // no reload / print / source / downloads in the app
    if (isApp && ctrl && (c === 'Equal' || c === 'NumpadAdd' || c === 'Minus' || c === 'NumpadSubtract' || c === 'Digit0' || c === 'Numpad0')) {
      e.preventDefault(); const z = appZoom(c === 'Digit0' || c === 'Numpad0' ? 0 : c === 'Minus' || c === 'NumpadSubtract' ? -0.1 : 0.1); toast(`Масштаб интерфейса: ${Math.round(z * 100)}% (Ctrl+0 — 100%)`, 'ok');
    }
  }, true);
  document.addEventListener('keyup', e => { if (e.key === 'Alt') e.preventDefault(); }, true);
  document.addEventListener('mousedown', e => { if (e.button === 1 && (e.target as Element).closest?.('canvas')) e.preventDefault(); }); // no autoscroll on the wave
  document.addEventListener('keydown', e => { // Ctrl+K = command palette, from anywhere
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') { e.preventDefault(); if (S.palette) { S.palette = null; emit(); } else import('./ui/Palette.tsx').then(m => m.openPalette()); }
  });
  document.addEventListener('keydown', e => { // Alt+1..5 = tabs
    const n = /^Digit([1-5])$/.exec(e.code); if (!n || !e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault(); setPage(PAGES[+n[1] - 1][0]);
  });
  document.addEventListener('keydown', e => { // «=» / «-»: the preview ahead / behind by 20 ms, by ear while it plays
    if ((e.code !== 'Equal' && e.code !== 'Minus') || e.ctrlKey || e.metaKey || e.altKey || S.help || S.metaEd || S.palette) return;
    const tg = e.target as HTMLElement; if (/^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName) || tg.isContentEditable) return;
    e.preventDefault(); setVoff((S.voff || 0) + (e.code === 'Equal' ? 20 : -20));
    toast(`Текст в превью: ${S.voff > 0 ? 'на ' + S.voff + ' мс раньше' : S.voff < 0 ? 'на ' + -S.voff + ' мс позже' : 'без сдвига'} (на экспорт не влияет)`, 'ok');
  });
  document.addEventListener('keydown', e => { // Ctrl+Z / Ctrl+Shift+Z on every tab; the dock has its own; in a field — the field's own undo
    if (S.dock || !(e.ctrlKey || e.metaKey) || e.code !== 'KeyZ' || S.help || S.metaEd || S.palette) return;
    const tg = e.target as HTMLElement; if (/^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName) || tg.isContentEditable) return;
    e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo();
  });
  document.addEventListener('keydown', e => {
    if (e.code !== 'Escape') return;
    if (S.help || S.metaEd) { S.help = S.metaEd = false; emit(); }
    const menu = [...document.querySelectorAll<HTMLDetailsElement>('details.menu[open],details.compact-menu[open]')].at(-1);
    if (menu) { menu.open = false; menu.querySelector<HTMLElement>(':scope > summary')?.focus(); e.preventDefault(); updateKbd(); return; }
    if (W.multi.length || S.picked.size) { W.multi = []; S.picked.clear(); emit(); drawWave(); }
    blurActive(); updateKbd();
  });
  // buttons/sliders shouldn't swallow Space/arrows after a click
  document.addEventListener('mouseup', e => { const t = (e.target as Element).closest?.('button,input[type=range]') as HTMLElement | null; if (t) setTimeout(() => t.blur(), 0); });
  document.addEventListener('focusin', updateKbd); document.addEventListener('focusout', () => setTimeout(updateKbd, 0));
  document.addEventListener('click', e => document.querySelectorAll<HTMLDetailsElement>('details.menu[open],details.compact-menu[open]').forEach(d => { if (!d.contains(e.target as Node)) d.open = false; }));
}
/** clicking the dock / waveform / chips takes focus out of any text field so F/G/H work */
export function dockMouseDown(e: { target: EventTarget }) { if (!(e.target as Element).closest('input,select,textarea')) { blurActive(); updateKbd(); } }
