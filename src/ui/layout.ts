import { S, emit, ls } from '../state.ts';
import { W, centerPlayhead, drawWave, readTheme } from '../waveform/wave.ts';
import { setDockH } from '../dockSize.ts';

export type WorkspaceLayout = 'studio' | 'classic';
export const workspaceLayout = (): WorkspaceLayout => ls.get('workspaceLayout', 'studio') === 'classic' ? 'classic' : 'studio';
export function initWorkspaceLayout() { document.documentElement.dataset.layout = workspaceLayout(); }
export function setWorkspaceLayout(layout: WorkspaceLayout) {
  ls.set('workspaceLayout', layout); initWorkspaceLayout(); readTheme(); emit();
  requestAnimationFrame(drawWave);
}

/** Reset presentation only; keep the current page, drafts, project and history. */
export function resetWorkspaceLayout() {
  // Explicit allowlist; playback, text accessibility preferences and unrelated keys survive.
  const defaults = {
    workspaceLayout: 'studio', graphiteView: 'text', studioLines: '1', studioTimeline: '1',
    studioCommands: '0', editorFocus: '0', simpleEditor: '0', wordInspector: '0',
    studioLinesWidth: String(Math.round(Math.max(180, Math.min(600, innerWidth * .48)))),
    timelineLines: '1', quickRail: '',
  };
  for (const [key, value] of Object.entries(defaults)) ls.set(key, value);
  initWorkspaceLayout(); readTheme();
  document.documentElement.dataset.graphiteView = 'text';
  document.body.classList.remove('editor-focus');
  document.body.classList.toggle('dock-open', S.page === 'sync' && S.dock);
  setDockH(440);
  W.showLines = true;
  W.px = 140;
  centerPlayhead();
  emit();
  requestAnimationFrame(() => { centerPlayhead(); drawWave(); });
}
