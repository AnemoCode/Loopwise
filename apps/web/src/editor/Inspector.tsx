import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Focus,
  History,
  Layers,
  Lock,
  MessageCircle,
  Paintbrush,
  Plus,
  RefreshCw,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import {
  addLayer,
  byKey,
  deleteLayer,
  keyBetween,
  moveToLayer,
  updateLayer,
  type Layer,
} from '@cld/model';
import { Button, cx, IconButton } from '../components/ui';
import { timeAgo } from '../lib/time';
import { editable, placeLoopMarker } from './actions';
import { threadPosition } from './canvas/CanvasOverlay';
import { useEditorCtx } from './context';
import { DesignPanel } from './DesignPanel';
import { HistoryPanel } from './HistoryPanel';
import { useDocView } from './docView';
import { LoopBadge, toggleIsolation, useLoopEntries } from './isolation';
import { LOCAL } from './session';
import { useEditor, type PanelTab } from './store';

const TABS: { id: PanelTab; label: string; icon: ReactNode }[] = [
  { id: 'design', label: 'Design', icon: <Paintbrush className="size-4" /> },
  { id: 'layers', label: 'Layers', icon: <Layers className="size-4" /> },
  { id: 'loops', label: 'Loops', icon: <RefreshCw className="size-4" /> },
  { id: 'comments', label: 'Comments', icon: <MessageCircle className="size-4" /> },
  { id: 'history', label: 'History', icon: <History className="size-4" /> },
];

export function Inspector() {
  const tab = useEditor((s) => s.panelTab);
  const set = useEditor((s) => s.set);
  return (
    <aside
      aria-label="Side panel"
      className="pointer-events-auto flex h-full w-[22rem] shrink-0 flex-col border-l border-app bg-surface"
    >
      <div className="flex items-stretch border-b border-app pl-1">
        <div className="grid flex-1 grid-cols-5" role="tablist" aria-label="Panel sections">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => set({ panelTab: t.id })}
              className={cx(
                '-mb-px flex flex-col items-center gap-1 border-b-2 px-1 pb-2 pt-2.5 text-[11px] font-medium transition-colors',
                tab === t.id
                  ? 'border-accent-600 text-accent-700 dark:border-accent-400 dark:text-accent-300'
                  : 'border-transparent text-muted hover:text-app',
              )}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>
        <button
          aria-label="Close panel"
          title="Close panel"
          className="m-1.5 self-start rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-app"
          onClick={() => set({ panelOpen: false })}
        >
          <X className="size-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === 'design' && <DesignPanel />}
        {tab === 'layers' && <LayersPanel />}
        {tab === 'loops' && <LoopsPanel />}
        {tab === 'comments' && <CommentsPanel />}
        {tab === 'history' && <HistoryPanel />}
      </div>
    </aside>
  );
}

function LayersPanel() {
  const ctx = useEditorCtx();
  const view = useDocView(ctx.store);
  const { diagramId, layerId, selection } = useEditor();
  const set = useEditor((s) => s.set);
  const [renaming, setRenaming] = useState<string | null>(null);
  const diagram = diagramId ? view.snapshot.diagrams[diagramId] : undefined;
  if (!diagram) return null;
  // Top of the list = drawn on top.
  const layers = Object.values(diagram.layers)
    .sort(byKey<Layer>((l) => l.order))
    .reverse();
  const doc = ctx.session.doc;
  const count = (id: string) =>
    Object.values(diagram.elements).filter((e) => e.layerId === id).length;

  const move = (idx: number, dir: -1 | 1) => {
    // In display order (reversed); compute a new fractional key between the neighbours.
    const target = idx + dir;
    if (target < 0 || target >= layers.length) return;
    const asc = [...layers].reverse();
    const ai = asc.length - 1 - idx;
    const at = asc.length - 1 - target;
    const others = asc.filter((_, i) => i !== ai);
    const insertAt = at;
    const lo = others[insertAt - 1]?.order ?? null;
    const hi = others[insertAt]?.order ?? null;
    updateLayer(
      doc,
      diagram.id,
      asc[ai]!.id,
      { order: lo !== null && hi !== null && lo >= hi ? `${lo}V` : keyBetween(lo, hi) },
      LOCAL,
    );
  };

  return (
    <div className="p-3">
      <ul className="space-y-1">
        {layers.map((l, i) => (
          <li
            key={l.id}
            className={cx(
              'group flex items-center gap-1 rounded-lg border px-2 py-1.5',
              l.id === layerId
                ? 'border-accent-300 bg-accent-50 dark:border-accent-500/40 dark:bg-accent-500/10'
                : 'border-transparent hover:bg-surface-2',
            )}
          >
            <button
              className="min-w-0 flex-1 text-left"
              onClick={() => set({ layerId: l.id })}
              onDoubleClick={() => ctx.canEdit && setRenaming(l.id)}
              title="Click to draw on this layer · double-click to rename"
            >
              {renaming === l.id ? (
                <input
                  autoFocus
                  aria-label="Layer name"
                  defaultValue={l.name}
                  onBlur={(e) => {
                    if (e.target.value.trim())
                      updateLayer(doc, diagram.id, l.id, { name: e.target.value.trim() }, LOCAL);
                    setRenaming(null);
                  }}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    if (e.key === 'Escape') setRenaming(null);
                  }}
                  className="w-full rounded border border-app bg-surface px-1 text-sm outline-none"
                />
              ) : (
                <span
                  className={cx(
                    'block truncate text-sm',
                    l.visible ? 'text-app' : 'text-muted line-through',
                  )}
                >
                  {l.name} <span className="text-xs text-muted">· {count(l.id)}</span>
                </span>
              )}
            </button>
            {ctx.canEdit && (
              <span className="flex opacity-60 group-hover:opacity-100">
                <IconButton
                  size="sm"
                  label="Move up"
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                >
                  <ArrowUp className="size-3.5" />
                </IconButton>
                <IconButton
                  size="sm"
                  label="Move down"
                  disabled={i === layers.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown className="size-3.5" />
                </IconButton>
              </span>
            )}
            <IconButton
              size="sm"
              label={l.visible ? 'Hide layer' : 'Show layer'}
              disabled={!ctx.canEdit}
              onClick={() => updateLayer(doc, diagram.id, l.id, { visible: !l.visible }, LOCAL)}
            >
              {l.visible ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
            </IconButton>
            <IconButton
              size="sm"
              label={l.locked ? 'Unlock layer' : 'Lock layer'}
              disabled={!ctx.canEdit}
              onClick={() => updateLayer(doc, diagram.id, l.id, { locked: !l.locked }, LOCAL)}
            >
              {l.locked ? <Lock className="size-3.5" /> : <Unlock className="size-3.5" />}
            </IconButton>
            {ctx.canEdit && layers.length > 1 && (
              <IconButton
                size="sm"
                label="Delete layer (elements move to the layer below)"
                onClick={() => {
                  const fallback = layers[i + 1] ?? layers[i - 1]!;
                  deleteLayer(doc, diagram.id, l.id, fallback.id, LOCAL);
                  if (layerId === l.id) set({ layerId: fallback.id });
                }}
              >
                <Trash2 className="size-3.5" />
              </IconButton>
            )}
          </li>
        ))}
      </ul>
      {ctx.canEdit && (
        <div className="mt-3 space-y-2">
          <Button
            size="sm"
            className="w-full"
            onClick={() => {
              const id = addLayer(doc, diagram.id, `Layer ${layers.length + 1}`, LOCAL);
              set({ layerId: id });
            }}
          >
            <Plus className="size-4" /> Add layer
          </Button>
          {selection.length > 0 && layerId && (
            <Button
              size="sm"
              variant="ghost"
              className="w-full"
              onClick={() => moveToLayer(doc, diagram.id, editable(ctx, selection), layerId, LOCAL)}
            >
              Move selection to “{diagram.layers[layerId]?.name}”
            </Button>
          )}
        </div>
      )}
      <p className="mt-4 text-xs text-muted">
        New elements go on the highlighted layer. Hidden layers are left out of image and PDF
        exports unless you choose otherwise.
      </p>
    </div>
  );
}

function LoopsPanel() {
  const ctx = useEditorCtx();
  const view = useDocView(ctx.store);
  const diagramId = useEditor((s) => s.diagramId);
  const set = useEditor((s) => s.set);
  const isolatedKey = useEditor((s) =>
    s.isolated?.diagramId === s.diagramId ? s.isolated.loopKey : null,
  );
  const diagram = diagramId ? view.snapshot.diagrams[diagramId] : undefined;
  const found = useLoopEntries(diagram);
  if (!diagram || !found) return null;
  const name = (id: string) => view.variables[id]?.name ?? '?';
  const { entries } = found;
  const result = { loops: entries.map((e) => e.loop), truncated: found.truncated };
  // Marked loops in the order of the number in their label (R1, R2, …, R10); unmarked ones last.
  const labelNumber = (label: string | undefined) => {
    const m = label?.match(/\d+/);
    return m ? Number(m[0]) : Infinity;
  };
  const groups = (
    [
      { kind: 'R', title: 'Reinforcing' },
      { kind: 'B', title: 'Balancing' },
      { kind: '?', title: 'Other' },
    ] as const
  )
    .map((g) => ({
      ...g,
      loops: entries
        .filter((e) => e.loop.kind === g.kind)
        .sort(
          (a, b) =>
            labelNumber(a.marker?.label) - labelNumber(b.marker?.label) ||
            (a.marker && b.marker
              ? a.marker.label.localeCompare(b.marker.label, undefined, { numeric: true })
              : 0),
        ),
    }))
    .filter((g) => g.loops.length > 0);
  const counts = {
    R: result.loops.filter((l) => l.kind === 'R').length,
    B: result.loops.filter((l) => l.kind === 'B').length,
  };
  return (
    <div className="p-3" onMouseLeave={() => set({ highlight: [] })}>
      <p className="px-1 text-sm text-muted">
        {result.loops.length === 0
          ? 'No feedback loops yet. Connect variables in a circle to create one.'
          : `${result.loops.length} feedback loop${result.loops.length === 1 ? '' : 's'}: ${counts.R} reinforcing, ${counts.B} balancing${result.truncated ? ' (showing the first 200)' : ''}.`}
      </p>
      {result.loops.length > 0 && (
        <p className="mt-1 flex items-center gap-1 px-1 text-xs text-muted">
          <Focus className="size-3 shrink-0" /> Isolate a loop to arrange and export it on its own;
          the diagram stays as it is.
        </p>
      )}
      {groups.map((group) => (
        <section key={group.kind} className="mt-4">
          <h3 className="px-1 text-xs font-semibold uppercase tracking-wide text-muted">
            {group.title} · {group.loops.length}
          </h3>
          <ul className="mt-1.5 space-y-1.5">
            {group.loops.map(({ loop, marker }) => {
              const placed = !!marker;
              const isolated = loop.key === isolatedKey;
              return (
                <li
                  key={loop.key}
                  data-testid="loop-entry"
                  onMouseEnter={() => set({ highlight: loop.linkIds })}
                  onFocus={() => set({ highlight: loop.linkIds })}
                  className={cx(
                    'rounded-lg border p-2.5',
                    isolated
                      ? 'border-accent-300 bg-accent-50 dark:border-accent-500/40 dark:bg-accent-500/10'
                      : 'border-app hover:bg-surface-2',
                  )}
                >
                  <div className="flex items-center gap-2">
                    <LoopBadge kind={loop.kind} />
                    <span className="shrink-0 whitespace-nowrap text-xs text-muted">
                      {loop.variableIds.length} variables · {loop.direction === 'cw' ? '↻' : '↺'}
                    </span>
                    {ctx.canEdit && !placed && (
                      <button
                        className="ml-auto flex items-center gap-1 text-xs font-medium text-accent-600 hover:underline dark:text-accent-300"
                        onClick={() => placeLoopMarker(ctx, loop)}
                      >
                        <RefreshCw className="size-3" /> Add marker
                      </button>
                    )}
                    {placed && (
                      <button
                        className="ml-auto min-w-0 truncate text-xs text-muted hover:text-app hover:underline"
                        title="Select this loop's marker"
                        onClick={() => set({ selection: [marker.id] })}
                      >
                        Marked {marker.label}
                        {marker.name ? ` · ${marker.name}` : ''}
                      </button>
                    )}
                    <IconButton
                      size="sm"
                      label={isolated ? 'Show the whole diagram' : 'Isolate this loop'}
                      active={isolated}
                      className={cx('-my-1 -mr-1 shrink-0', !placed && !ctx.canEdit && 'ml-auto')}
                      onClick={() => toggleIsolation(loop.key)}
                    >
                      <Focus className="size-3.5" />
                    </IconButton>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-app">
                    {[...loop.variableIds, loop.variableIds[0]!].map(name).join(' → ')}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function CommentsPanel() {
  const ctx = useEditorCtx();
  const view = useDocView(ctx.store);
  const { diagramId, showResolved, viewport } = useEditor();
  const set = useEditor((s) => s.set);
  const threads = view.comments.filter(
    (t) => t.diagramId === diagramId && (showResolved || !t.resolved),
  );
  const diagram = diagramId ? view.snapshot.diagrams[diagramId] : undefined;
  const open = (id: string) => {
    const t = view.snapshot.comments[id];
    const pos = t && diagram ? threadPosition(t, diagram.elements) : null;
    const canvas = document.querySelector('[data-testid="canvas"]');
    if (pos && canvas) {
      const r = canvas.getBoundingClientRect();
      set({
        viewport: {
          ...viewport,
          x: r.width / 2 - pos.x * viewport.zoom,
          y: r.height / 2 - pos.y * viewport.zoom,
        },
      });
    }
    set({ openThread: id });
  };
  return (
    <div className="p-3">
      <div className="flex items-center justify-between px-1">
        <span className="text-sm text-muted">
          {threads.length
            ? `${threads.length} comment${threads.length === 1 ? '' : 's'}`
            : 'No comments'}
        </span>
        <label className="flex items-center gap-1.5 text-xs text-muted">
          <input
            type="checkbox"
            className="accent-[var(--ring)]"
            checked={showResolved}
            onChange={(e) => set({ showResolved: e.target.checked })}
          />
          Show resolved
        </label>
      </div>
      {ctx.canComment && (
        <p className="mt-2 px-1 text-xs text-muted">
          Press <b className="text-app">C</b> and click the canvas or an element to start a comment.
        </p>
      )}
      <ul className="mt-3 space-y-1.5">
        {threads.map((t) => (
          <li key={t.id}>
            <button
              onClick={() => open(t.id)}
              className={cx(
                'w-full rounded-lg border border-app p-2.5 text-left hover:bg-surface-2',
                t.resolved && 'opacity-60',
              )}
            >
              <div className="flex items-center gap-2 text-xs text-muted">
                <MessageCircle className="size-3.5" />
                <span className="font-medium text-app">{t.messages[0]?.authorName}</span>
                <span>{timeAgo(t.createdAt)}</span>
                {t.messages.length > 1 && (
                  <span className="ml-auto">
                    {t.messages.length - 1} repl{t.messages.length === 2 ? 'y' : 'ies'}
                  </span>
                )}
              </div>
              <p className="mt-1 line-clamp-2 text-sm text-app">{t.messages[0]?.body}</p>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
