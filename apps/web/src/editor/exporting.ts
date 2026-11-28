import { writeMdl } from '@cld/mdl';
import { byKey, type ProjectSnapshot } from '@cld/model';
import { darkTheme, lightTheme, renderDiagramSvg, type SvgOptions } from '@cld/render';
import { downloadBlob, safeFilename } from '../lib/download';
import { withGeometry } from './canvas/gestures';
import type { Geometry } from './store';

export type ExportFormat = 'png' | 'svg' | 'pdf' | 'mdl' | 'json';

export interface ExportOptions {
  format: ExportFormat;
  /** `loop`: just the isolated loop's elements. */
  scope: 'diagram' | 'selection' | 'loop' | 'all';
  scale: number;
  background: 'white' | 'transparent' | 'theme';
  dark: boolean;
  includeHidden: boolean;
}

function svgOptions(o: ExportOptions, extra: Partial<SvgOptions> = {}): SvgOptions {
  const theme = o.dark ? darkTheme : lightTheme;
  return {
    theme,
    includeHidden: o.includeHidden,
    background:
      o.background === 'transparent'
        ? null
        : o.background === 'white' && !o.dark
          ? '#ffffff'
          : theme.background,
    ...extra,
  };
}

async function svgToPng(svg: string, width: number, height: number, scale: number): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const c = canvas.getContext('2d')!;
    c.scale(scale, scale);
    c.drawImage(img, 0, 0, width, height);
    return await new Promise((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))),
        'image/png',
      ),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function mdlPreflight(snap: ProjectSnapshot): string[] {
  return writeMdl(snap).warnings;
}

/** An isolated loop to export on its own. */
export interface LoopExport {
  ids: Set<string>;
  /** Used in the file name, e.g. "R1". */
  name: string;
  /** The loop's own layout, exported instead of the diagram's. */
  geometry: Record<string, Geometry>;
}

/** The snapshot to render: with the loop's own layout on its diagram when a loop is exported. */
export function exportSnapshot(
  snap: ProjectSnapshot,
  diagramId: string,
  o: Pick<ExportOptions, 'scope'>,
  loop: LoopExport | undefined,
): ProjectSnapshot {
  const d = snap.diagrams[diagramId];
  if (o.scope !== 'loop' || !loop || !d) return snap;
  const elements = withGeometry(d.elements, loop.geometry);
  return { ...snap, diagrams: { ...snap.diagrams, [diagramId]: { ...d, elements } } };
}

/** Which elements an export renders: everything, the selection (with links between), or a loop. */
export function exportFilter(
  o: Pick<ExportOptions, 'scope'>,
  selection: string[],
  loop: LoopExport | undefined,
): Pick<SvgOptions, 'only' | 'exact'> {
  if (o.scope === 'loop' && loop) return { only: loop.ids, exact: true };
  if (o.scope === 'selection' && selection.length) return { only: new Set(selection) };
  return {};
}

/** Run an export and trigger the browser download. */
export async function runExport(
  snap: ProjectSnapshot,
  projectName: string,
  diagramId: string,
  selection: string[],
  o: ExportOptions,
  loop?: LoopExport,
): Promise<void> {
  snap = exportSnapshot(snap, diagramId, o, loop);
  const base = safeFilename(projectName);
  const diagrams = Object.values(snap.diagrams).sort(byKey((d) => d.order));
  const current = snap.diagrams[diagramId]!;
  const isLoop = o.scope === 'loop' && !!loop;
  const name = (d: { name: string }) =>
    (diagrams.length > 1 ? `${base} - ${safeFilename(d.name)}` : base) +
    (isLoop ? ` - ${safeFilename(loop.name)}` : '');
  const filter = exportFilter(o, selection, loop);

  switch (o.format) {
    case 'json': {
      const data = {
        format: 'cld',
        version: 1,
        exportedAt: new Date().toISOString(),
        app: { name: 'loopwise' },
        project: { name: projectName },
        doc: snap,
      };
      downloadBlob(
        new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
        `${base}.cld.json`,
      );
      return;
    }
    case 'mdl': {
      const { text } = writeMdl(snap);
      downloadBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), `${base}.mdl`);
      return;
    }
    case 'svg': {
      const targets = o.scope === 'all' ? diagrams : [current];
      for (const d of targets) {
        const { svg } = renderDiagramSvg(
          snap,
          d.id,
          svgOptions(o, { ...filter, title: isLoop ? `${d.name} - ${loop.name}` : d.name }),
        );
        downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), `${name(d)}.svg`);
      }
      return;
    }
    case 'png': {
      const targets = o.scope === 'all' ? diagrams : [current];
      for (const d of targets) {
        const { svg, width, height } = renderDiagramSvg(snap, d.id, svgOptions(o, filter));
        downloadBlob(await svgToPng(svg, width, height, o.scale), `${name(d)}.png`);
      }
      return;
    }
    case 'pdf': {
      const [{ jsPDF }, { svg2pdf }] = await Promise.all([import('jspdf'), import('svg2pdf.js')]);
      const targets = o.scope === 'all' ? diagrams : [current];
      let pdf: InstanceType<typeof jsPDF> | null = null;
      for (const d of targets) {
        const { svg, width, height } = renderDiagramSvg(
          snap,
          d.id,
          svgOptions(o, { ...filter, fontMode: 'pdf' }),
        );
        const orientation = width >= height ? 'landscape' : 'portrait';
        if (!pdf)
          pdf = new jsPDF({ unit: 'pt', format: [width, height], orientation, compress: true });
        else pdf.addPage([width, height], orientation);
        const el = new DOMParser().parseFromString(svg, 'image/svg+xml')
          .documentElement as unknown as SVGElement;
        // svg2pdf needs the element in the DOM to resolve styles.
        const host = document.createElement('div');
        host.style.cssText = 'position:fixed;left:-99999px;top:0';
        host.appendChild(el);
        document.body.appendChild(host);
        try {
          await svg2pdf(el, pdf, { x: 0, y: 0, width, height });
        } finally {
          host.remove();
        }
      }
      pdf!.setProperties({ title: projectName, creator: 'Loopwise' });
      downloadBlob(pdf!.output('blob'), `${isLoop ? name(current) : base}.pdf`);
      return;
    }
  }
}
