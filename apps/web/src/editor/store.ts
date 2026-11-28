import { create } from 'zustand';
import type { Point, ShapeKind } from '@cld/model';

export type Tool = 'select' | 'hand' | 'variable' | 'link' | 'loop' | 'shape' | 'text' | 'comment';

export interface Viewport {
  /** Screen = world * zoom + (x, y). */
  x: number;
  y: number;
  zoom: number;
}

/** Live manipulation in progress. Shared with collaborators through awareness. */
export type Gesture =
  | { kind: 'move'; ids: string[]; dx: number; dy: number }
  | { kind: 'resize'; id: string; x: number; y: number; w: number; h: number }
  | { kind: 'curve'; id: string; control: Point | null }
  | {
      kind: 'link';
      from: string;
      point: Point;
      target: string | null;
      linkId?: string;
      end?: 'from' | 'to';
    }
  | { kind: 'marquee'; x0: number; y0: number; x1: number; y1: number }
  | { kind: 'draw'; shape: ShapeKind; x0: number; y0: number; x1: number; y1: number };

/** Inline text editing: an existing element, or a variable about to be created. */
export type Editing =
  | { kind: 'element'; id: string }
  | { kind: 'new-variable'; x: number; y: number; linkFrom?: string }
  | { kind: 'new-text'; x: number; y: number };

/** A single feedback loop shown on its own (local view state, never shared). */
export interface Isolation {
  diagramId: string;
  /** `FoundLoop.key` of the isolated loop. */
  loopKey: string;
  /** Viewport to go back to when leaving the isolated view. */
  returnTo: Viewport;
}

/** Position and size of an element, the part of it a loop's own layout can change. */
export type Geometry = Partial<{
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  control: Point | null;
}>;

/**
 * How an isolated loop is arranged, apart from the diagram: geometry by element id, with steps to
 * undo and redo. Local to this browser tab, so tidying a loop for an image never moves the diagram.
 */
export interface LoopLayout {
  geometry: Record<string, Geometry>;
  past: Record<string, Geometry>[];
  future: Record<string, Geometry>[];
}

export type PanelTab = 'design' | 'layers' | 'comments' | 'loops' | 'history';

interface EditorState {
  diagramId: string | null;
  layerId: string | null;
  tool: Tool;
  shapeKind: ShapeKind;
  selection: string[];
  editing: Editing | null;
  viewport: Viewport;
  gesture: Gesture | null;
  guides: { x?: number; y?: number } | null;
  panelOpen: boolean;
  panelTab: PanelTab;
  /** Links highlighted by the loops panel. */
  highlight: string[];
  isolated: Isolation | null;
  /** Each isolated loop's own layout, by `loopLayoutKey`; kept while the project is open. */
  loopLayouts: Record<string, LoopLayout>;
  /** Show the variables that feed into an isolated loop from outside it. */
  showLoopInputs: boolean;
  openThread: string | null;
  draftComment: { x: number; y: number; elementId?: string } | null;
  followClientId: number | null;
  showResolved: boolean;
  dialog: null | 'share' | 'export' | 'versions' | 'shortcuts' | 'palette';
  /** Incremented to ask the canvas to zoom to fit. */
  fitNonce: number;
  set: (patch: Partial<EditorState>) => void;
  select: (ids: string[]) => void;
  reset: () => void;
}

const initial = {
  diagramId: null,
  layerId: null,
  tool: 'select' as Tool,
  shapeKind: 'rect' as ShapeKind,
  selection: [],
  editing: null,
  viewport: { x: 0, y: 0, zoom: 1 },
  gesture: null,
  guides: null,
  panelOpen: true,
  panelTab: 'design' as PanelTab,
  highlight: [],
  isolated: null,
  loopLayouts: {},
  showLoopInputs: false,
  openThread: null,
  draftComment: null,
  followClientId: null,
  showResolved: false,
  dialog: null,
  fitNonce: 0,
};

export const useEditor = create<EditorState>((set) => ({
  ...initial,
  set: (patch) => set(patch),
  select: (ids) => set({ selection: ids }),
  reset: () => set({ ...initial, panelOpen: window.innerWidth > 900 }),
}));

export const editor = () => useEditor.getState();
