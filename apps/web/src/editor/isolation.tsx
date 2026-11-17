import { Download, X } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import {
  findLoops,
  loopElementIds,
  matchLoopMarkers,
  type Diagram,
  type FoundLoop,
  type LoopMarker,
} from '@cld/model';
import { Button, cx, Kbd } from '../components/ui';
import { useEditorCtx } from './context';
import { useDocView } from './docView';
import { editor, useEditor, type Tool } from './store';

/**
 * Loop isolation: show one feedback loop on its own (its variables, links and marker) so it can be
 * studied, tidied and exported by itself. It is local view state — collaborators are not affected.
 */

export interface LoopEntry {
  loop: FoundLoop;
  marker: LoopMarker | undefined;
}

export interface IsolatedLoop extends LoopEntry {
  /** The elements shown while isolated. */
  ids: Set<string>;
}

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
  const diagram =
    isolated && isolated.diagramId === diagramId ? view.snapshot.diagrams[diagramId] : undefined;
  const loops = useLoopEntries(diagram);
  return useMemo(() => {
    const entry = loops?.entries.find((e) => e.loop.key === isolated?.loopKey);
    if (!diagram || !entry) return null;
    return { ...entry, ids: loopElementIds(diagram, entry.loop, entry.marker?.id) };
  }, [diagram, loops, isolated?.loopKey]);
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

/** Floating bar over the canvas while a loop is isolated. */
export function IsolationBar() {
  const { store } = useEditorCtx();
  const view = useDocView(store);
  const current = useIsolatedLoop();
  const set = useEditor((s) => s.set);
  if (!current) return null;
  const path = [...current.loop.variableIds, current.loop.variableIds[0]!]
    .map((id) => view.variables[id]?.name ?? '?')
    .join(' → ');
  return (
    <div
      role="status"
      aria-label="Isolated loop"
      className="pointer-events-auto flex max-w-full items-center gap-2.5 rounded-xl border border-app bg-surface py-1.5 pl-2 pr-1.5 shadow-lg animate-pop"
    >
      <LoopBadge kind={current.loop.kind} />
      <div className="min-w-0">
        <div className="truncate text-sm font-medium text-app">{loopTitle(current)}</div>
        <div className="truncate text-xs text-muted" title={path}>
          {path}
        </div>
      </div>
      <div className="ml-1 flex shrink-0 items-center gap-1">
        <Button size="sm" variant="ghost" onClick={() => set({ dialog: 'export' })}>
          <Download className="size-4" /> Export
        </Button>
        <Button size="sm" onClick={() => exitIsolation()} title="Show the whole diagram (Esc)">
          <X className="size-4" /> Show all <Kbd>Esc</Kbd>
        </Button>
      </div>
    </div>
  );
}
