import { resolvePalette } from '@wsb/uikit/primitives';
import { viewGeometryOf } from '@swf/presentation';
import { projectionFor } from '@swf/projections';
import type { Navigation } from '@swf/navigation';
import { VIEWPORT_ID, outlineOf, windowsIn } from '@swf/navigation';

/**
 * The bounds of each group the selection holds, drawn over the panorama, as a vector editor draws a
 * selected group's: a rectangle a little outside the one outline round its windows (their cards
 * with their title bars, as the view draws them), in the kit's focus-border colour, so a group
 * reads as one shape while it is selected, and moves, snaps and stands as one. Gone as the
 * selection leaves it. Placed by the view's own projection at every place the view shows it (once
 * more a turn or the world's height on, where the view shows that much), so a group across a seam
 * is drawn on both sides of it, and it follows the group through a drag's preview.
 *
 * The rectangles sit in a holder of no size prepended to the panorama's container and raised over
 * the presented view: they take no input and are hidden from assistive technology, the windows'
 * own selection and the status line saying in words what is selected.
 */

/** The palette colour the bounds are drawn in, by its VS Code name: the kit's focus border. */
const INK = 'focusBorder';
/** How wide the bounds are drawn, in CSS pixels. */
export const GROUP_BOUNDS_WIDTH = 1;
/** How far outside the group's outline its bounds are drawn, in CSS pixels. */
export const GROUP_BOUNDS_MARGIN = 4;

/** The layer name the group bounds' holder carries. */
export const GROUP_BOUNDS_LAYER = 'swf-group-bounds';

/** A group's bounds as drawn once, in the view's CSS pixels: its left, top, width and height. */
export interface GroupBoundsRect {
  /** The group's ID. */
  readonly groupId: string;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface GroupBoundsOptions {
  readonly app: Navigation;
  /** The element the panorama is presented in. */
  readonly container: HTMLElement;
}

export class GroupBounds {
  readonly #options: GroupBoundsOptions;
  readonly #holder: HTMLElement;
  readonly #canvas: HTMLCanvasElement;
  #ink: string;
  #frame: number | null = null;
  #rects: readonly GroupBoundsRect[] = [];
  readonly #stops: (() => void)[] = [];

  constructor(options: GroupBoundsOptions) {
    this.#options = options;
    const { container, app } = options;
    const document = container.ownerDocument;
    const window = document.defaultView;
    if (window === null) {
      throw new Error('the panorama is not in a window');
    }
    this.#holder = document.createElement('div');
    this.#holder.setAttribute('data-swf-layer', GROUP_BOUNDS_LAYER);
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
    // The selection and the groups change with the scene; every frame presented moves what they
    // are drawn by.
    this.#stops.push(
      app.workspace.subscribe(() => {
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

  /** The bounds drawn when last drawn, in the view's CSS pixels. */
  get rects(): readonly GroupBoundsRect[] {
    return this.#rects;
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

  /** Where each selected group's bounds are drawn in the view as it is presented now. */
  #measure(): {
    readonly rects: GroupBoundsRect[];
    readonly width: number;
    readonly height: number;
  } {
    const { app } = this.#options;
    const state = app.workspace.getPresented();
    const view = viewGeometryOf(state, VIEWPORT_ID);
    const { width, height } = view;
    const groups = app.selectedGroups();
    if (groups.length === 0 || app.view.inFocus() !== null) {
      return { rects: [], width, height };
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
    const eye = camera.position;
    const measure = app.policies.measure(state);
    const periods = projection.periods(view);
    const perRadian = periods.across / (2 * Math.PI);
    /** Where a heading round the camera is drawn across. */
    const across = (a: number): number =>
      projection.placeOffset([Math.sin(a), 0, -Math.cos(a)], view)[0];
    /** Where a height in the world is drawn down. */
    const down = (h: number): number => projection.placeOffset([0, h - eye[1], -1], view)[1];
    /** Every shift by a whole period that brings a span from `a` to `b` into a view `extent` long. */
    const shifts = (a: number, b: number, period: number, extent: number): number[] => {
      const out: number[] = [];
      for (let k = Math.ceil(-b / period - 1e-9); a + k * period <= extent + 1e-9; k += 1) {
        out.push(k * period);
      }
      return out;
    };
    const rects: GroupBoundsRect[] = [];
    for (const groupId of groups) {
      const outline = outlineOf(state, windowsIn(state, groupId), eye, measure);
      if (outline === null) {
        continue;
      }
      const left = across(outline.place.heading - outline.halfWidth) - GROUP_BOUNDS_MARGIN;
      const wide = 2 * outline.halfWidth * perRadian + 2 * GROUP_BOUNDS_MARGIN;
      const top =
        down(outline.place.height + outline.rise + outline.halfHeight) - GROUP_BOUNDS_MARGIN;
      const tall = 2 * outline.halfHeight * periods.heightScale + 2 * GROUP_BOUNDS_MARGIN;
      for (const sx of shifts(left, left + wide, periods.across, width)) {
        for (const sy of shifts(top, top + tall, periods.down, height)) {
          rects.push({ groupId, left: left + sx, top: top + sy, width: wide, height: tall });
        }
      }
    }
    return { rects, width, height };
  }

  #draw(): void {
    const { rects, width, height } = this.#measure();
    this.#rects = Object.freeze(rects.map((rect) => Object.freeze(rect)));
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
      throw new Error('the group bounds have no 2D drawing context');
    }
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, width, height);
    g.strokeStyle = this.#ink;
    g.lineWidth = GROUP_BOUNDS_WIDTH;
    for (const rect of rects) {
      // On the pixel grid, so a one-pixel line is drawn sharp.
      g.strokeRect(
        Math.round(rect.left) + 0.5,
        Math.round(rect.top) + 0.5,
        Math.round(rect.width),
        Math.round(rect.height),
      );
    }
  }
}

function set(element: HTMLElement, properties: Readonly<Record<string, string>>): void {
  for (const [name, value] of Object.entries(properties)) {
    element.style.setProperty(name, value);
  }
}
