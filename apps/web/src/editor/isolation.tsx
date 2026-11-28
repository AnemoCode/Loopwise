import { Download, RotateCcw, X } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  findLoops,
  loopElementIds,
  loopInputIds,
  matchLoopMarkers,
  type Diagram,
  type FoundLoop,
  type LoopMarker,
} from '@cld/model';
import { Button, cx, IconButton } from '../components/ui';
import { applyGesture, geometryOf, withGeometry } from './canvas/gestures';
import { useEditorCtx } from './context';
import { useDocView } from './docView';
import {
  editor,
  useEditor,
  type Geometry,
  type Gesture,
  type LoopLayout,
  type Tool,
} from './store';

/**
 * Loop isolation: show one feedback loop on its own (its variables, links and marker, optionally
 * with its external inputs) so it can be studied, tidied and exported by itself. It is local view
 * state — collaborators are not affected. Moving, resizing and curving while isolated arranges the
 * loop's own layout (see `LoopLayout`) and leaves the diagram as it is.
 */

export interface LoopEntry {
  loop: FoundLoop;
  marker: LoopMarker | undefined;
}

export interface IsolatedLoop extends LoopEntry {
  /** The elements shown while isolated (including the external inputs when they are shown). */
  ids: Set<string>;
  /** The loop's external inputs: links into it from outside and their source variables. */
  inputIds: Set<string>;
  /** The loop's own layout, applied over the diagram's. */
  geometry: Record<string, Geometry>;
}

const NO_GEOMETRY: Record<string, Geometry> = {};
const EMPTY_LAYOUT: LoopLayout = { geometry: NO_GEOMETRY, past: [], future: [] };

export const loopLayoutKey = (diagramId: string, loopKey: string) => `${diagramId}/${loopKey}`;

/** Detected loops of a diagram with the marker that labels each (memoised on the diagram). */
export function useLoopEntries(diagram: Diagram | undefined) {
  return useMemo(() => {
    if (!diagram) return null;
    const result = findLoops(diagram);
    const marked = matchLoopMarkers(diagram, result.loops);
    const entries: LoopEntry[] = result.loops.map((loop) => {
      const el = diagram.elements[marked.get(loop.key) ?? ''];
      return { loop, marker: el?.type === 'loop' ? el : undefined };
    });
    return { entries, truncated: result.truncated };
  }, [diagram]);
}

/** The loop isolated on the current diagram, or null when the whole diagram is shown. */
export function useIsolatedLoop(): IsolatedLoop | null {
  const { store } = useEditorCtx();
  const view = useDocView(store);
  const isolated = useEditor((s) => s.isolated);
  const diagramId = useEditor((s) => s.diagramId);
  const showInputs = useEditor((s) => s.showLoopInputs);
  const diagram =
    isolated && isolated.diagramId === diagramId ? view.snapshot.diagrams[diagramId] : undefined;
  const geometry = useEditor((s) =>
    isolated ? s.loopLayouts[loopLayoutKey(isolated.diagramId, isolated.loopKey)]?.geometry : null,
  );
  const loops = useLoopEntries(diagram);
  return useMemo(() => {
    const entry = loops?.entries.find((e) => e.loop.key === isolated?.loopKey);
    if (!diagram || !entry) return null;
    const loopIds = loopElementIds(diagram, entry.loop, entry.marker?.id);
    const inputIds = loopInputIds(diagram, entry.loop, loopIds);
    return {
      ...entry,
      ids: showInputs ? new Set([...loopIds, ...inputIds]) : loopIds,
      inputIds,
      geometry: geometry ?? NO_GEOMETRY,
    };
  }, [diagram, loops, isolated?.loopKey, showInputs, geometry]);
}

/** The loop layout being arranged: the isolated loop's, when it is on the current diagram. */
function currentLayout(): { key: string; layout: LoopLayout } | null {
  const { isolated, diagramId, loopLayouts } = editor();
  if (!isolated || isolated.diagramId !== diagramId) return null;
  const key = loopLayoutKey(isolated.diagramId, isolated.loopKey);
  return { key, layout: loopLayouts[key] ?? EMPTY_LAYOUT };
}

function saveLayout(key: string, layout: LoopLayout) {
  const { loopLayouts, set } = editor();
  set({ loopLayouts: { ...loopLayouts, [key]: layout } });
}

/**
 * While a loop is isolated, applies moves, resizes and curves to the loop's own layout instead of
 * the diagram, as one undoable step. Returns false when no loop is isolated, so the caller edits the diagram as usual.
 */
export function arrangeIsolated(diagram: Diagram, ...gestures: Gesture[]): boolean {
  const cur = currentLayout();
  if (!cur) return false;
  const { key, layout } = cur;
  // Arrange against every element (hidden inputs too), so links that come into view later
  // still follow the variables they connect.
  const before = withGeometry(diagram.elements, layout.geometry);
  const after = gestures.reduce(applyGesture, before);
  const changed: Record<string, Geometry> = {};
  for (const [id, el] of Object.entries(after)) if (el !== before[id]) changed[id] = geometryOf(el);
  if (!Object.keys(changed).length) return true;
  saveLayout(key, {
    geometry: { ...layout.geometry, ...changed },
    past: [...layout.past, layout.geometry].slice(-100),
    future: [],
  });
  return true;
}

/** Undoes the last arranging step of the isolated loop; false when there is none. */
export function undoLoopLayout(): boolean {
  const cur = currentLayout();
  const prev = cur?.layout.past.at(-1);
  if (!cur || !prev) return false;
  const { past, future, geometry } = cur.layout;
  saveLayout(cur.key, { geometry: prev, past: past.slice(0, -1), future: [geometry, ...future] });
  return true;
}

/** Redoes an arranging step of the isolated loop; false when there is none. */
export function redoLoopLayout(): boolean {
  const cur = currentLayout();
  const next = cur?.layout.future[0];
  if (!cur || !next) return false;
  const { past, future, geometry } = cur.layout;
  saveLayout(cur.key, { geometry: next, past: [...past, geometry], future: future.slice(1) });
  return true;
}

/** The isolated loop's own layout on the current diagram (empty when none is isolated). */
export function useLoopGeometry(): Record<string, Geometry> {
  return useEditor((s) => {
    const iso = s.isolated;
    if (!iso || iso.diagramId !== s.diagramId) return NO_GEOMETRY;
    return s.loopLayouts[loopLayoutKey(iso.diagramId, iso.loopKey)]?.geometry ?? NO_GEOMETRY;
  });
}

/** Whether the isolated loop has arranging steps to undo / redo (reactive). */
export function useLoopLayoutHistory() {
  return useEditor(
    useShallow((s) => {
      const iso = s.isolated;
      const l =
        iso && iso.diagramId === s.diagramId
          ? s.loopLayouts[loopLayoutKey(iso.diagramId, iso.loopKey)]
          : undefined;
      return { canUndo: !!l?.past.length, canRedo: !!l?.future.length };
    }),
  );
}

/** Puts the isolated loop back where it is in the diagram (undoable). */
export function resetLoopLayout() {
  const cur = currentLayout();
  if (!cur || cur.layout.geometry === NO_GEOMETRY) return;
  saveLayout(cur.key, {
    geometry: NO_GEOMETRY,
    past: [...cur.layout.past, cur.layout.geometry],
    future: [],
  });
}

/** Show only this loop: frames it on the canvas and keeps just its elements selected. */
export function isolateLoop(loopKey: string) {
  const st = editor();
  if (!st.diagramId) return;
  st.set({
    isolated: {
      diagramId: st.diagramId,
      loopKey,
      // Switching between loops keeps the view to return to from before the first one.
      returnTo: st.isolated?.returnTo ?? st.viewport,
    },
    tool: 'select',
    highlight: [],
    followClientId: null,
  });
}

/** Show the whole diagram again; `restoreView` returns to where the user was before isolating. */
export function exitIsolation(restoreView = true) {
  const { isolated, set } = editor();
  if (!isolated) return;
  set({ isolated: null, ...(restoreView ? { viewport: isolated.returnTo } : {}) });
}

export function toggleIsolation(loopKey: string) {
  if (editor().isolated?.loopKey === loopKey) exitIsolation();
  else isolateLoop(loopKey);
}

/** Display name of a loop: its marker's label and name, else its kind. */
export function loopTitle({ loop, marker }: LoopEntry): string {
  if (marker) return marker.name ? `${marker.label} · ${marker.name}` : marker.label;
  return loop.kind === 'R'
    ? 'Reinforcing loop'
    : loop.kind === 'B'
      ? 'Balancing loop'
      : 'Feedback loop';
}

const CREATE_TOOLS = new Set<Tool>(['variable', 'link', 'loop', 'shape', 'text']);

/**
 * Keeps isolation consistent: it ends when its loop no longer exists (a link was deleted, the
 * diagram was switched, …) and when the user starts adding elements, which belong in the full view.
 */
export function useIsolationGuard() {
  const isolated = useEditor((s) => s.isolated);
  const diagramId = useEditor((s) => s.diagramId);
  const tool = useEditor((s) => s.tool);
  const creating = useEditor((s) => s.editing !== null && s.editing.kind !== 'element');
  const current = useIsolatedLoop();
  const set = useEditor((s) => s.set);
  useEffect(() => {
    if (!isolated) return;
    if (isolated.diagramId !== diagramId || !current || CREATE_TOOLS.has(tool) || creating)
      exitIsolation(false);
  }, [isolated, diagramId, current, tool, creating]);
  // Hidden elements can't stay selected: they would be moved or deleted unseen.
  const ids = current?.ids;
  useEffect(() => {
    if (!ids) return;
    const { selection } = editor();
    if (selection.some((id) => !ids.has(id)))
      set({ selection: selection.filter((id) => ids.has(id)) });
  }, [ids, set]);
}

export function LoopBadge({ kind, className }: { kind: FoundLoop['kind']; className?: string }) {
  return (
    <span
      className={cx(
        'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold',
        kind === 'R'
          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
          : kind === 'B'
            ? 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300'
            : 'bg-surface-2 text-muted',
        className,
      )}
      title={
        kind === 'R' ? 'Reinforcing' : kind === 'B' ? 'Balancing' : 'Some links have no polarity'
      }
    >
      {kind}
    </span>
  );
}

/** Accent colors of a loop kind, for the focus card and the frame around the canvas. */
const KIND_TONE = {
  R: { text: 'text-emerald-700 dark:text-emerald-300', ring: 'ring-emerald-500/50' },
  B: { text: 'text-sky-700 dark:text-sky-300', ring: 'ring-sky-500/50' },
  '?': { text: 'text-muted', ring: 'ring-[var(--ring)]/40' },
} as const;

const KIND_NAME = { R: 'Reinforcing loop', B: 'Balancing loop', '?': 'Feedback loop' } as const;

/** Frames the canvas in the loop's color while it is isolated, so the focus mode is unmistakable. */
export function IsolationFrame() {
  const current = useIsolatedLoop();
  if (!current) return null;
  return (
    <div
      aria-hidden
      className={cx(
        'pointer-events-none absolute inset-0 ring-2 ring-inset transition-shadow',
        KIND_TONE[current.loop.kind].ring,
      )}
    />
  );
}

/** Card over the canvas while a loop is isolated: what is shown, and what can be done with it. */
export function IsolationBar() {
  const { store } = useEditorCtx();
  const view = useDocView(store);
  const current = useIsolatedLoop();
  const showInputs = useEditor((s) => s.showLoopInputs);
  const diagramId = useEditor((s) => s.diagramId);
  const set = useEditor((s) => s.set);
  if (!current) return null;
  const { loop, marker } = current;
  const path = [...loop.variableIds, loop.variableIds[0]!]
    .map((id) => view.variables[id]?.name ?? '?')
    .join(' → ');
  const elements = view.snapshot.diagrams[diagramId ?? '']?.elements ?? {};
  // Counted by variable: several links may come from the same one.
  const inputCount = [...current.inputIds].filter((id) => elements[id]?.type === 'variable').length;
  const arranged = current.geometry !== NO_GEOMETRY;
  const tone = KIND_TONE[loop.kind];
  return (
    <div
      role="status"
      aria-label="Isolated loop"
      className="pointer-events-auto w-[min(28rem,100%)] overflow-hidden rounded-2xl border border-app bg-surface shadow-xl animate-pop"
    >
      <div className="flex items-start gap-3 px-3.5 pb-2.5 pt-3">
        <LoopBadge kind={loop.kind} className="mt-0.5 size-8 text-sm" />
        <div className="min-w-0 flex-1">
          <div className={cx('text-[11px] font-semibold uppercase tracking-wide', tone.text)}>
            {KIND_NAME[loop.kind]} · in focus
          </div>
          <div className="truncate text-sm font-semibold text-app">
            {marker ? loopTitle(current) : `${loop.variableIds.length} variables`}
          </div>
          <div className="truncate text-xs text-muted" title={path}>
            {path}
          </div>
        </div>
        <IconButton
          size="sm"
          label="Show the whole diagram"
          shortcut="Esc"
          className="-mr-1 -mt-0.5 shrink-0 text-muted"
          onClick={() => exitIsolation()}
        >
          <X className="size-4" />
        </IconButton>
      </div>
      <div className="flex items-center gap-1 border-t border-app bg-surface-2/60 px-2 py-1.5">
        <button
          role="switch"
          aria-checked={showInputs}
          aria-label="External inputs"
          disabled={!inputCount}
          title={
            inputCount
              ? 'Variables that influence this loop from outside, without being influenced by it'
              : 'Nothing outside this loop influences it'
          }
          onClick={() => set({ showLoopInputs: !showInputs })}
          className="flex min-w-0 items-center gap-2 rounded-lg px-1.5 py-1 text-sm text-app hover:bg-surface-2 disabled:pointer-events-none disabled:opacity-50"
        >
          <span
            className={cx(
              'relative h-4 w-7 shrink-0 rounded-full transition-colors',
              showInputs ? 'bg-accent-600' : 'bg-[var(--border)]',
            )}
          >
            <span
              className={cx(
                'absolute top-0.5 size-3 rounded-full bg-white shadow-sm transition-[left]',
                showInputs ? 'left-3.5' : 'left-0.5',
              )}
            />
          </span>
          <span className="truncate">External inputs</span>
          <span className="rounded-full bg-surface px-1.5 text-xs tabular-nums text-muted">
            {inputCount}
          </span>
        </button>
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          {arranged && (
            <IconButton
              size="sm"
              label="Reset layout to the diagram's"
              onClick={() => resetLoopLayout()}
            >
              <RotateCcw className="size-4" />
            </IconButton>
          )}
          <Button size="sm" variant="ghost" onClick={() => set({ dialog: 'export' })}>
            <Download className="size-4" /> Export
          </Button>
        </div>
      </div>
    </div>
  );
}
