import { resolvePalette } from '@wsb/uikit/primitives';
import type { ScreenPoint } from '@swf/presentation';
import { viewGeometryOf } from '@swf/presentation';
import { projectionFor } from '@swf/projections';
import type { Navigation, SnapGuide } from '@swf/navigation';
import { VIEWPORT_ID } from '@swf/navigation';

/**
 * The lines a snap draws over the panorama while it holds: as a window being moved or resized
 * snaps to a neighbour, a line along where their edges meet (or the edges or centres that line
 * up), from the far end of the one to the far end of the other, as design tools and window
 * managers draw their snapping guides. Drawn over the windows, so the edges that meet show it
 * where they meet; gone as the snap lets go and when the gesture ends. Placed by the view's own
 * projection, at every place the view shows the meeting at (once more a turn or the world's
 * height on, where the view shows that much), so a meeting across a seam is drawn on both sides of
 * it.
 *
 * The lines sit in a holder of no size prepended to the panorama's container and raised over the
 * presented view: they take no input and are hidden from assistive technology, the gesture bar
 * saying in words what snapped.
 */

/** The palette colour the lines are drawn in, by its VS Code name: the kit's focus border. */
const INK = 'focusBorder';
/** How wide the lines are drawn, in CSS pixels. */
export const SNAP_GUIDE_WIDTH = 2;

/** The layer name the snap guides' holder carries. */
export const SNAP_GUIDES_LAYER = 'swf-snap-guides';

/** A line drawn, from one end to the other, in the view's CSS pixels. */
export interface SnapGuideLine {
  readonly from: ScreenPoint;
  readonly to: ScreenPoint;
}

export interface SnapGuidesOptions {
  readonly app: Navigation;
  /** The element the panorama is presented in. */
  readonly container: HTMLElement;
}

export class SnapGuides {
  readonly #options: SnapGuidesOptions;
  readonly #holder: HTMLElement;
  readonly #canvas: HTMLCanvasElement;
  #ink: string;
  #frame: number | null = null;
  #lines: readonly SnapGuideLine[] = [];
  readonly #stops: (() => void)[] = [];

  constructor(options: SnapGuidesOptions) {
    this.#options = options;
    const { container, app } = options;
    const document = container.ownerDocument;
    const window = document.defaultView;
    if (window === null) {
      throw new Error('the panorama is not in a window');
    }
    this.#holder = document.createElement('div');
    this.#holder.setAttribute('data-swf-layer', SNAP_GUIDES_LAYER);
    this.#holder.setAttribute('aria-hidden', 'true');
    // Raised over the presented view, which stacks its windows inside a context of its own.
    set(this.#holder, {
      position: 'relative',
      'z-index': '1',
      width: '0px',
      height: '0px',
      overflow: 'visible',
      'pointer-events': 'none',
    });
    this.#canvas = document.createElement('canvas');
    set(this.#canvas, {
      position: 'absolute',
      left: '0px',
      top: '0px',
      'pointer-events': 'none',
    });
    this.#holder.append(this.#canvas);
    container.prepend(this.#holder);
    this.#stops.push(() => {
      this.#holder.remove();
    });
    this.#ink = this.#readInk();
    // The snap in force changes with the gesture; every frame presented moves what it is drawn by.
    this.#stops.push(
      app.policies.subscribe(() => {
        this.#schedule();
      }),
      app.presenter.subscribe((event) => {
        if (event.type === 'frame' && event.viewportId === VIEWPORT_ID) {
          this.#schedule();
        }
      }),
    );
    const appearance = new MutationObserver(() => {
      this.#ink = this.#readInk();
      this.#schedule();
    });
    appearance.observe(document.documentElement, { attributes: true });
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    const onScheme = () => {
      this.#ink = this.#readInk();
      this.#schedule();
    };
    scheme.addEventListener('change', onScheme);
    this.#stops.push(() => {
      appearance.disconnect();
      scheme.removeEventListener('change', onScheme);
    });
    this.#schedule();
  }

  /** The lines drawn when last drawn, in the view's CSS pixels. */
  get lines(): readonly SnapGuideLine[] {
    return this.#lines;
  }

  dispose(): void {
    if (this.#frame !== null) {
      this.#options.container.ownerDocument.defaultView?.cancelAnimationFrame(this.#frame);
      this.#frame = null;
    }
    for (const stop of this.#stops.splice(0)) {
      stop();
    }
  }

  #readInk(): string {
    const palette = resolvePalette(this.#options.container.ownerDocument.documentElement);
    const value = palette[INK];
    if (value === undefined) {
      throw new Error(`the kit's palette has no colour "${INK}"`);
    }
    return value;
  }

  #schedule(): void {
    const window = this.#options.container.ownerDocument.defaultView;
    if (this.#frame !== null || window === null) {
      return;
    }
    this.#frame = window.requestAnimationFrame(() => {
      this.#frame = null;
      this.#draw();
    });
  }

  /** Where the snap in force draws its lines in the view as it is presented now. */
  #measure(): { readonly lines: SnapGuideLine[]; readonly width: number; readonly height: number } {
    const { app } = this.#options;
    const state = app.workspace.getPresented();
    const view = viewGeometryOf(state, VIEWPORT_ID);
    const { width, height } = view;
    const guides: readonly SnapGuide[] = app.policies.status().gesture?.snap?.guides ?? [];
    if (guides.length === 0) {
      return { lines: [], width, height };
    }
    const module = app.projections.get(view.projectionId);
    if (module === undefined) {
      throw new Error(`projection "${view.projectionId}" is not registered`);
    }
    const projection = projectionFor(module, view);
    const record = state.viewports.get(VIEWPORT_ID);
    const camera = record === undefined ? undefined : state.cameras.get(record.cameraId);
    if (camera === undefined) {
      throw new Error(`viewport "${VIEWPORT_ID}" has no camera`);
    }
    const periods = projection.periods(view);
    const perRadian = periods.across / (2 * Math.PI);
    /** Where a heading round the camera is drawn across. */
    const across = (a: number): number =>
      projection.placeOffset([Math.sin(a), 0, -Math.cos(a)], view)[0];
    /** Where a height in the world is drawn down. */
    const down = (h: number): number =>
      projection.placeOffset([0, h - camera.position[1], -1], view)[1];
    /** Every shift by a whole period that brings a span from `a` to `b` into a view `extent` long. */
    const shifts = (a: number, b: number, period: number, extent: number): number[] => {
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      const out: number[] = [];
      for (let k = Math.ceil(-hi / period - 1e-9); lo + k * period <= extent + 1e-9; k += 1) {
        out.push(k * period);
      }
      return out;
    };
    const lines: SnapGuideLine[] = [];
    for (const guide of guides) {
      if (guide.run === 'down') {
        const x = across(guide.at);
        const top = down(guide.to);
        const bottom = top + (guide.to - guide.from) * periods.heightScale;
        for (const sx of shifts(x, x, periods.across, width)) {
          for (const sy of shifts(top, bottom, periods.down, height)) {
            lines.push({ from: [x + sx, top + sy], to: [x + sx, bottom + sy] });
          }
        }
      } else {
        const y = down(guide.at);
        const left = across(guide.from);
        const right = left + (guide.to - guide.from) * perRadian;
        for (const sx of shifts(left, right, periods.across, width)) {
          for (const sy of shifts(y, y, periods.down, height)) {
            lines.push({ from: [left + sx, y + sy], to: [right + sx, y + sy] });
          }
        }
      }
    }
    return { lines, width, height };
  }

  #draw(): void {
    const { lines, width, height } = this.#measure();
    this.#lines = Object.freeze(lines.map((line) => Object.freeze(line)));
    const canvas = this.#canvas;
    const ratio = canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1;
    const pixels = {
      width: Math.max(1, Math.round(width * ratio)),
      height: Math.max(1, Math.round(height * ratio)),
    };
    if (canvas.width !== pixels.width || canvas.height !== pixels.height) {
      canvas.width = pixels.width;
      canvas.height = pixels.height;
      set(canvas, { width: `${String(width)}px`, height: `${String(height)}px` });
    }
    const g = canvas.getContext('2d');
    if (g === null) {
      throw new Error('the snap guides have no 2D drawing context');
    }
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, width, height);
    g.strokeStyle = this.#ink;
    g.lineWidth = SNAP_GUIDE_WIDTH;
    g.lineCap = 'butt';
    for (const { from, to } of lines) {
      g.beginPath();
      g.moveTo(from[0], from[1]);
      g.lineTo(to[0], to[1]);
      g.stroke();
    }
  }
}

function set(element: HTMLElement, properties: Readonly<Record<string, string>>): void {
  for (const [name, value] of Object.entries(properties)) {
    element.style.setProperty(name, value);
  }
}
