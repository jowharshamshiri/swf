import type { StageUnit } from '@wsb/uikit/components';
import { resolvePalette } from '@wsb/uikit/primitives';
import type { Navigation } from '@swf/navigation';
import type { MapScene, MapView } from '@swf/navigation';
import {
  MarkerDrag,
  VIEWPORT_ID,
  windowsInView,
  mapScene,
  markerAt,
  MAP_REACH,
  radarView,
  ringStep,
  cardMeasureOf,
  SNAP_RINGS,
  toGround,
  toMap,
  viewShares,
} from '@swf/navigation';
import type { NavigationMessages } from './messages.js';
import { models } from '@swf/models';
import { pointerPrecision } from '@swf/interaction';
import type { PointerPrecision } from '@swf/presentation';

/**
 * Draws the radar on the kit's stage and works it: the workspace round the camera from above, the ground split into what lies in front of the
 * camera and what lies behind, the wedge the panorama shows (while it shows less than the whole
 * circle), rings round the camera, the camera with its heading, and each window as the line it
 * stands on from above with a dot at its centre (filled in front, hollow and dashed behind, faded
 * while the panorama does not show it, ringed while it is focused, in the selection's colour while
 * it is selected, and badged above its right in its tone's colour while it carries an attention
 * mark). Window names are the stage's units, real text over the drawing.
 *
 * A press on a window selects it, and dragging it (past the router's slop) moves the window on
 * the ground as far as the pointer moves, the point it was grabbed by staying under the pointer:
 * previewed on every move, so every view shows it where it is being put, and committed once when
 * it is let go (Escape puts it back). A press that does not drag moves nothing. A double press on a
 * window focuses it, or goes back to the room when it is the window in focus.
 *
 * It is always centred on the camera and scaled to hold every window inside its rim, with the distance of each
 * ring and the bearing round the rim written on it; the ground takes no press and the wheel scrolls
 * what the radar is in. Beside its disc, at its right, the radar's height gauge shows the world's
 * height round the camera as the panorama shows it down: the camera's height in the middle, the
 * world's seam at both ends (dashed, as the panorama marks it), the band the panorama shows
 * (while it shows less than the whole height) and each window's height, a tick across the gauge. Its scale holds while a window is dragged, so the pointer keeps its place.
 */

/** Room round the radar's rim for its bearings, in CSS pixels. */
export const RADAR_MARGIN = 24;
/**
 * The radar's height gauge: the room set aside for it at the radar's right, its strip's width, how
 * far its strip stands in from the right edge, and how far a window's tick reaches either side.
 */
export const RADAR_GAUGE = Object.freeze({ room: 32, width: 8, inset: 12, tick: 5 });
/** A bearing written round the radar's rim, and its tick. */
const BEARINGS = Object.freeze([0, 90, 180, -90]);

/**
 * How near a press must be to a window's dot to take it, in CSS pixels, by the pointer's precision:
 * a 24 px target for a mouse, 44 px for a finger or a pen, whatever the dot's drawing. Of dots
 * nearer each other than that, the one nearest the press takes it, so they split the space between
 * them (`markerAt`).
 */
const REACH: Readonly<Record<PointerPrecision, number>> = Object.freeze({ fine: 12, coarse: 22 });
/** Room for a window's name beside its dot on the radar, and the gap between dot and name, in CSS pixels. */
const LABEL = Object.freeze({ width: 132, height: 30, gap: 8 });
/** The palette colours the radar is drawn in, by their VS Code names. */
const INKS = Object.freeze({
  ground: 'editorWidget.background',
  behind: 'input.background',
  rule: 'panel.border',
  quiet: 'descriptionForeground',
  ink: 'editor.foreground',
  accent: 'focusBorder',
  focused: 'editorWarning.foreground',
  camera: 'button.background',
  waiting: 'editorWarning.foreground',
  alert: 'errorForeground',
});
/**
 * A window's attention badge: a dot in its tone's colour, ringed in the ground's, its centre this
 * far right of and above the window's own dot, in CSS pixels, clear of the focus ring round it.
 */
const BADGE = Object.freeze({ offset: 10, radius: 4, ring: 1.5 });
type Inks = { readonly [K in keyof typeof INKS]: string };

/** A name or a reading as the drawer places it, before the stage is told of it. */
interface Label {
  readonly key: string;
  readonly title: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly emphasis: 'quiet' | 'prominent' | undefined;
  readonly titled: boolean;
}

/** A name or a reading as the stage lays it over the drawing. */
function stageUnit(label: Label): StageUnit {
  return {
    key: label.key,
    title: label.title,
    x: label.x,
    y: label.y,
    width: label.width,
    height: label.height,
    scale: 1,
    depth: label.depth,
    container: false,
    band: 0,
    emphasis: label.emphasis,
    titled: label.titled,
    open: false,
    interactive: false,
  };
}

export interface RadarDrawerOptions {
  readonly app: Navigation;
  readonly messages: NavigationMessages;
  readonly viewport: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  /** The stage's layer of units, where a name is measured before it is placed. */
  readonly layer: HTMLElement;
  /** The names to lay over the drawing, as the stage shows them. */
  readonly onunits: (units: StageUnit[]) => void;
  /** A press on a window: select it. */
  readonly onselect: (id: string) => void;
  /** A double press on a window: focus it, or go back to the room when it is the window in focus. */
  readonly onopen: (id: string) => void;
}

export class RadarDrawer {
  #view: MapView;
  readonly #options: RadarDrawerOptions;
  #inks: Inks;
  /**
   * A marker pressed: it becomes a drag (`marker`) once the pointer has moved past the router's
   * slop for its precision from where it pressed, so a press that only selects moves nothing.
   */
  #drag: {
    readonly nodeId: string;
    readonly pointer: number;
    readonly precision: PointerPrecision;
    readonly from: readonly [number, number];
    marker: MarkerDrag | null;
  } | null = null;
  /** The precision of the pointer last pressed here. */
  #pressedWith: PointerPrecision = 'fine';
  #frame: number | null = null;
  readonly #stops: (() => void)[] = [];
  /** Each name's size as the stage writes it, by its text, until the appearance changes. */
  #measured = new Map<string, { width: number; height: number }>();

  constructor(options: RadarDrawerOptions) {
    this.#options = options;
    const box = options.viewport.getBoundingClientRect();
    // Laid out again round the camera at every drawing (`#laidOut`).
    this.#view = { centre: [0, 0], scale: 1, width: box.width, height: box.height };
    this.#inks = this.#readInks();
    const { viewport, app } = options;
    const document = viewport.ownerDocument;
    const window = document.defaultView;
    if (window === null) {
      throw new Error('the radar is not in a window');
    }

    const resize = new ResizeObserver(() => {
      const next = viewport.getBoundingClientRect();
      this.#view = { ...this.#view, width: next.width, height: next.height };
      this.#schedule();
    });
    resize.observe(viewport);
    this.#stops.push(() => {
      resize.disconnect();
    });

    // The scene, and every preview of it, redraws the radar.
    this.#stops.push(
      app.workspace.subscribe(() => {
        this.#schedule();
      }),
    );

    // An appearance or theme changes the palette.
    const appearance = new MutationObserver(() => {
      this.#inks = this.#readInks();
      this.#measured.clear();
      this.#schedule();
    });
    appearance.observe(document.documentElement, { attributes: true });
    // A face that finishes loading writes names wider or narrower: measure them again.
    const onFonts = () => {
      this.#measured.clear();
      this.#schedule();
    };
    document.fonts.addEventListener('loadingdone', onFonts);
    this.#stops.push(() => {
      document.fonts.removeEventListener('loadingdone', onFonts);
    });
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    const onScheme = () => {
      this.#inks = this.#readInks();
      this.#measured.clear();
      this.#schedule();
    };
    scheme.addEventListener('change', onScheme);
    this.#stops.push(() => {
      appearance.disconnect();
      scheme.removeEventListener('change', onScheme);
    });

    const listen = <K extends keyof HTMLElementEventMap>(
      target: HTMLElement,
      type: K,
      handler: (event: HTMLElementEventMap[K]) => void,
      options?: AddEventListenerOptions,
    ) => {
      target.addEventListener(type, handler, options);
      this.#stops.push(() => {
        target.removeEventListener(type, handler, options);
      });
    };
    listen(viewport, 'pointerdown', (event) => {
      this.#press(event);
    });
    listen(viewport, 'pointermove', (event) => {
      this.#move(event);
    });
    listen(viewport, 'pointerup', (event) => {
      this.#release(event, false);
    });
    listen(viewport, 'pointercancel', (event) => {
      this.#release(event, true);
    });
    listen(viewport, 'dblclick', (event) => {
      const [x, y] = this.#local(event);
      const scene = this.#scene();
      // A double press follows two presses here: it reaches as far as they did.
      const marker = markerAt(this.#laidOut(scene), scene, x, y, REACH[this.#pressedWith]);
      if (marker !== null) {
        event.preventDefault();
        this.#options.onopen(marker.id);
      }
    });
    listen(viewport, 'lostpointercapture', (event) => {
      this.#release(event, true);
    });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && this.#drag !== null) {
        event.preventDefault();
        this.#drag.marker?.cancel();
        this.#drag = null;
      }
    };
    window.addEventListener('keydown', onKey);
    this.#stops.push(() => {
      window.removeEventListener('keydown', onKey);
    });
    this.#schedule();
  }

  get view(): MapView {
    return this.#view;
  }

  dispose(): void {
    this.#drag?.marker?.cancel();
    this.#drag = null;
    if (this.#frame !== null) {
      this.#options.viewport.ownerDocument.defaultView?.cancelAnimationFrame(this.#frame);
    }
    for (const stop of this.#stops.splice(0)) {
      stop();
    }
  }

  /** The view the drawing is laid out in now: the radar's follows the camera and fits the scene. */
  #laidOut(scene: MapScene): MapView {
    if (this.#drag?.marker != null) {
      return this.#view;
    }
    const { width, height } = this.#view;
    this.#view = radarView(scene, width, height, RADAR_MARGIN, RADAR_GAUGE.room);
    return this.#view;
  }

  #readInks(): Inks {
    const palette = resolvePalette(this.#options.viewport.ownerDocument.documentElement);
    const ink = (name: string): string => {
      const value = palette[name];
      if (value === undefined) {
        throw new Error(`the kit's palette has no colour "${name}"`);
      }
      return value;
    };
    return {
      ground: ink(INKS.ground),
      behind: ink(INKS.behind),
      rule: ink(INKS.rule),
      quiet: ink(INKS.quiet),
      ink: ink(INKS.ink),
      accent: ink(INKS.accent),
      focused: ink(INKS.focused),
      camera: ink(INKS.camera),
      waiting: ink(INKS.waiting),
      alert: ink(INKS.alert),
    };
  }

  /** The scene as every view shows it now: open previews included. */
  #scene(): MapScene {
    const { app } = this.#options;
    return mapScene(app.workspace.getPresented(), VIEWPORT_ID, app.windows.partOfKey);
  }

  #schedule(): void {
    const window = this.#options.viewport.ownerDocument.defaultView;
    if (this.#frame !== null || window === null) {
      return;
    }
    this.#frame = window.requestAnimationFrame(() => {
      this.#frame = null;
      this.#draw();
    });
  }

  #local(event: MouseEvent): [number, number] {
    const box = this.#options.viewport.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  }

  #press(event: PointerEvent): void {
    if ((event.pointerType === 'mouse' && event.button !== 0) || this.#drag !== null) {
      return;
    }
    const [x, y] = this.#local(event);
    const scene = this.#scene();
    this.#pressedWith = pointerPrecision(event.pointerType);
    const marker = markerAt(this.#laidOut(scene), scene, x, y, REACH[this.#pressedWith]);
    if (marker === null) {
      // The radar's ground takes no press: it always shows the camera at its centre.
      return;
    }
    this.#options.viewport.setPointerCapture(event.pointerId);
    event.preventDefault();
    this.#options.onselect(marker.id);
    this.#drag = {
      nodeId: marker.id,
      pointer: event.pointerId,
      precision: pointerPrecision(event.pointerType),
      from: [x, y],
      marker: null,
    };
  }

  #move(event: PointerEvent): void {
    const [x, y] = this.#local(event);
    const drag = this.#drag;
    if (drag?.pointer === event.pointerId) {
      if (drag.marker === null) {
        const slop = this.#options.app.router.settings().slopPx[drag.precision];
        if (Math.hypot(x - drag.from[0], y - drag.from[1]) <= slop) {
          return;
        }
        const { policies } = this.#options.app;
        drag.marker = new MarkerDrag(
          this.#options.app.workspace,
          VIEWPORT_ID,
          drag.nodeId,
          toGround(this.#view, drag.from[0], drag.from[1]),
          () => {
            const features = policies.status().features;
            return features.enabled.snap
              ? {
                  settings: features.snap,
                  rings: SNAP_RINGS,
                  measure: cardMeasureOf(
                    this.#options.app.workspace.getState(),
                    VIEWPORT_ID,
                    features.enabled.depth ? features.depth : null,
                    this.#options.app.reading,
                  ),
                }
              : null;
          },
        );
      }
      const [gx, gz] = toGround(this.#view, x, y);
      drag.marker.moveTo(gx, gz);
      return;
    }
  }

  #release(event: PointerEvent, cancelled: boolean): void {
    if (this.#drag?.pointer === event.pointerId) {
      const { marker } = this.#drag;
      this.#drag = null;
      if (cancelled) {
        marker?.cancel();
      } else {
        marker?.commit();
      }
    }
  }

  #draw(): void {
    const { canvas } = this.#options;
    const ratio = canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1;
    const { width, height } = this.#view;
    const pixels = {
      width: Math.max(1, Math.round(width * ratio)),
      height: Math.max(1, Math.round(height * ratio)),
    };
    if (canvas.width !== pixels.width || canvas.height !== pixels.height) {
      canvas.width = pixels.width;
      canvas.height = pixels.height;
    }
    const g = canvas.getContext('2d');
    if (g === null) {
      throw new Error('the radar has no 2D drawing context');
    }
    const ink = this.#inks;
    const scene = this.#scene();
    const view = this.#laidOut(scene);
    const { app } = this.#options;
    const presented = app.workspace.getPresented();
    const shown = windowsInView(presented, VIEWPORT_ID, app.projections, (id) =>
      app.workspace.presentedGeometry(id),
    );
    const shares = viewShares(presented, VIEWPORT_ID, app.projections);
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.fillStyle = ink.ground;
    g.fillRect(0, 0, width, height);
    g.save();
    {
      // The radar is a disc: nothing it draws reaches past its rim.
      const [rx, ry] = toMap(view, scene.camera.x, scene.camera.z);
      g.beginPath();
      g.arc(rx, ry, MAP_REACH * view.scale + 1, 0, 2 * Math.PI);
      g.clip();
    }

    // Behind the camera: the half-plane on the far side of the line through it, square to its
    // heading.
    const [cx, cy] = toMap(view, scene.camera.x, scene.camera.z);
    const ahead: [number, number] = [
      Math.sin(scene.camera.heading),
      -Math.cos(scene.camera.heading),
    ];
    const across: [number, number] = [-ahead[1], ahead[0]];
    const far = 4 * (width + height);
    g.fillStyle = ink.behind;
    g.beginPath();
    g.moveTo(cx + across[0] * far, cy + across[1] * far);
    g.lineTo(cx + across[0] * far - ahead[0] * far, cy + across[1] * far - ahead[1] * far);
    g.lineTo(cx - across[0] * far - ahead[0] * far, cy - across[1] * far - ahead[1] * far);
    g.lineTo(cx - across[0] * far, cy - across[1] * far);
    g.closePath();
    g.fill();
    g.strokeStyle = ink.rule;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(cx + across[0] * far, cy + across[1] * far);
    g.lineTo(cx - across[0] * far, cy - across[1] * far);
    g.stroke();

    // What the panorama shows: a wedge about the heading, while it shows less than the circle.
    if (shares.across < 1) {
      const half = shares.across * Math.PI;
      // The canvas measures angles clockwise from +X; a heading, clockwise from up.
      const start = scene.camera.heading - half - Math.PI / 2;
      g.globalAlpha = 0.16;
      g.fillStyle = ink.accent;
      g.beginPath();
      g.moveTo(cx, cy);
      g.arc(cx, cy, far, start, start + 2 * half);
      g.closePath();
      g.fill();
      g.globalAlpha = 0.7;
      g.strokeStyle = ink.accent;
      g.beginPath();
      g.moveTo(cx + Math.cos(start) * far, cy + Math.sin(start) * far);
      g.lineTo(cx, cy);
      g.lineTo(cx + Math.cos(start + 2 * half) * far, cy + Math.sin(start + 2 * half) * far);
      g.stroke();
      g.globalAlpha = 1;
      g.strokeStyle = ink.rule;
    }

    // Rings round the camera, and the bearings round the rim.
    {
      const reach = MAP_REACH;
      const step = ringStep(reach);
      for (let r = step; r <= reach + 1e-9; r += step) {
        g.beginPath();
        g.arc(cx, cy, r * view.scale, 0, 2 * Math.PI);
        g.stroke();
      }
      // The bearings round the rim, a tick at each.
      const rim = reach * view.scale;
      g.strokeStyle = ink.quiet;
      for (let degrees = 0; degrees < 360; degrees += 30) {
        const a = (degrees * Math.PI) / 180;
        const inner = rim - (degrees % 90 === 0 ? 8 : 4);
        g.beginPath();
        g.moveTo(cx + Math.sin(a) * inner, cy - Math.cos(a) * inner);
        g.lineTo(cx + Math.sin(a) * rim, cy - Math.cos(a) * rim);
        g.stroke();
      }
    }

    // The camera, and its heading.
    g.fillStyle = ink.camera;
    g.beginPath();
    g.moveTo(cx + ahead[0] * 18, cy + ahead[1] * 18);
    g.lineTo(cx + across[0] * 7 - ahead[0] * 4, cy + across[1] * 7 - ahead[1] * 4);
    g.lineTo(cx - across[0] * 7 - ahead[0] * 4, cy - across[1] * 7 - ahead[1] * 4);
    g.closePath();
    g.fill();

    // A part and the window it came from, linked by a dashed line under both.
    const byId = new Map(scene.markers.map((marker) => [marker.id, marker]));
    g.strokeStyle = ink.accent;
    g.lineWidth = 1.5;
    g.setLineDash([5, 4]);
    g.globalAlpha = 0.8;
    for (const marker of scene.markers) {
      const origin = marker.partOf === null ? undefined : byId.get(marker.partOf);
      if (origin !== undefined) {
        const [px, py] = toMap(view, marker.x, marker.z);
        const [ox, oy] = toMap(view, origin.x, origin.z);
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(ox, oy);
        g.stroke();
      }
    }
    g.setLineDash([]);
    g.globalAlpha = 1;

    // Windows: the line each stands on, and its centre.
    const order = [...scene.markers].sort(
      (a, b) => Number(a.selected) - Number(b.selected) || b.distance - a.distance,
    );
    for (const marker of order) {
      const [mx, my] = toMap(view, marker.x, marker.z);
      const [a, b] = marker.ends;
      const [ax, ay] = toMap(view, a[0], a[1]);
      const [bx, by] = toMap(view, b[0], b[1]);
      const colour = marker.selected ? ink.accent : marker.side === 'front' ? ink.ink : ink.quiet;
      g.globalAlpha = marker.visible && shown.has(marker.id) ? 1 : 0.4;
      g.strokeStyle = colour;
      g.lineWidth = marker.selected ? 4 : 3;
      g.setLineDash(marker.side === 'behind' ? [4, 3] : []);
      g.beginPath();
      g.moveTo(ax, ay);
      g.lineTo(bx, by);
      g.stroke();
      g.setLineDash([]);
      g.beginPath();
      g.arc(mx, my, marker.selected ? 6 : 5, 0, 2 * Math.PI);
      if (marker.side === 'front') {
        g.fillStyle = colour;
        g.fill();
      } else {
        // Hollow: its middle is the ground behind the camera, however faded its ring.
        const alpha = g.globalAlpha;
        g.globalAlpha = 1;
        g.fillStyle = ink.behind;
        g.fill();
        g.globalAlpha = alpha;
        g.lineWidth = 2;
        g.stroke();
      }
      // Focus is never faded: the window keys act on is always seen; nor is a window's attention.
      g.globalAlpha = 1;
      if (marker.focused) {
        g.strokeStyle = ink.focused;
        g.lineWidth = 2;
        g.beginPath();
        g.arc(mx, my, 10, 0, 2 * Math.PI);
        g.stroke();
      }
      if (marker.attention !== null) {
        g.fillStyle = ink[marker.attention.tone];
        g.strokeStyle = ink.ground;
        g.lineWidth = BADGE.ring;
        g.beginPath();
        g.arc(mx + BADGE.offset, my - BADGE.offset, BADGE.radius, 0, 2 * Math.PI);
        g.fill();
        g.stroke();
      }
    }
    g.restore();
    this.#gauge(g, scene, shares.down, shown);
    this.#options.onunits(this.#units(scene, view));
  }

  /**
   * The radar's height gauge, at its right: the world's height round the camera, top to bottom as
   * the panorama shows it, the camera's height in the middle and the world's seam at both ends.
   */
  #gauge(
    g: CanvasRenderingContext2D,
    scene: MapScene,
    share: number,
    shown: ReadonlySet<string>,
  ): void {
    const ink = this.#inks;
    const { width, height } = this.#view;
    const top = RADAR_MARGIN;
    const length = height - 2 * RADAR_MARGIN;
    if (!(length > 0)) {
      return;
    }
    const left = width - RADAR_GAUGE.inset - RADAR_GAUGE.width;
    /** Where a height above the camera's is down the gauge. */
    const down = (above: number) => top + (0.5 - above / scene.world) * length;
    g.fillStyle = ink.behind;
    g.fillRect(left, top, RADAR_GAUGE.width, length);
    // What the panorama shows down: its share of the world's height.
    if (share < 1) {
      g.globalAlpha = 0.3;
      g.fillStyle = ink.accent;
      g.fillRect(left, top + ((1 - share) / 2) * length, RADAR_GAUGE.width, share * length);
      g.globalAlpha = 1;
    }
    g.strokeStyle = ink.rule;
    g.lineWidth = 1;
    g.strokeRect(left + 0.5, top + 0.5, RADAR_GAUGE.width - 1, length - 1);
    // The world's seam, half its height above and below the camera: the gauge's two ends.
    g.strokeStyle = ink.quiet;
    g.lineWidth = 2;
    g.setLineDash([3, 3]);
    g.beginPath();
    for (const y of [top, top + length]) {
      g.moveTo(left - RADAR_GAUGE.tick, y);
      g.lineTo(left + RADAR_GAUGE.width + RADAR_GAUGE.tick, y);
    }
    g.stroke();
    g.setLineDash([]);
    // Each window's height, the selected one last so it is drawn over the rest.
    const order = [...scene.markers].sort((a, b) => Number(a.selected) - Number(b.selected));
    for (const marker of order) {
      g.globalAlpha = marker.visible && shown.has(marker.id) ? 1 : 0.4;
      g.strokeStyle = marker.selected ? ink.accent : marker.focused ? ink.focused : ink.ink;
      g.lineWidth = marker.selected ? 3 : 2;
      const y = Math.round(down(marker.above)) + 0.5;
      g.beginPath();
      g.moveTo(left - RADAR_GAUGE.tick, y);
      g.lineTo(left + RADAR_GAUGE.width + RADAR_GAUGE.tick, y);
      g.stroke();
    }
    g.globalAlpha = 1;
    // The camera's height: a mark pointing in at the middle, from the disc's side.
    const y = down(0);
    g.fillStyle = ink.camera;
    g.beginPath();
    g.moveTo(left - 1, y);
    g.lineTo(left - 1 - RADAR_GAUGE.tick - 3, y - 5);
    g.lineTo(left - 1 - RADAR_GAUGE.tick - 3, y + 5);
    g.closePath();
    g.fill();
  }

  /**
   * A name's size as the stage writes it, in CSS pixels: measured once, by writing it as a unit
   * is written, out of sight in the stage's layer.
   */
  #measure(title: string, emphasis?: 'quiet' | 'prominent'): { width: number; height: number } {
    const key = `${emphasis ?? ''}\u0000${title}`;
    const known = this.#measured.get(key);
    if (known !== undefined) {
      return known;
    }
    const { layer } = this.#options;
    const document = layer.ownerDocument;
    const unit = document.createElement('article');
    unit.className = 'wsb-stage__unit wsb-stage__unit--titled';
    if (emphasis !== undefined) {
      unit.classList.add(`wsb-stage__unit--${emphasis}`);
    }
    unit.style.setProperty('visibility', 'hidden');
    unit.style.setProperty('width', 'max-content');
    const head = document.createElement('header');
    head.className = 'wsb-stage__unit-title';
    head.textContent = title;
    unit.append(head);
    layer.append(unit);
    try {
      const box = head.getBoundingClientRect();
      const size = { width: Math.ceil(box.width) + 1, height: Math.ceil(box.height) };
      this.#measured.set(key, size);
      return size;
    } finally {
      unit.remove();
    }
  }

  /**
   * The names laid over the drawing: the selected and the focused windows' names alone, then each
   * ring's distance and the bearings round its rim, each written where it overlaps nothing written
   * before it (the names model's `labelsShown`, `Swf.Names`), its box the size the stage writes it;
   * every other window stays a unit, untitled, beside its dot.
   */
  #units(scene: MapScene, view: MapView): StageUnit[] {
    const { messages, layer } = this.#options;
    // A stage not laid out (folded away, or in a side not shown) writes nothing, and nothing in it
    // can be measured.
    if (layer.getClientRects().length === 0) {
      return [];
    }
    const [cx, cy] = toMap(view, scene.camera.x, scene.camera.z);
    const unit = (
      key: string,
      title: string,
      x: number,
      y: number,
      size: { readonly width: number; readonly height: number },
      look: Partial<Pick<Label, 'depth' | 'emphasis' | 'titled'>> = {},
    ): Label => ({
      key,
      title,
      x,
      y,
      width: size.width,
      height: size.height,
      depth: look.depth ?? 0,
      emphasis: 'emphasis' in look ? look.emphasis : 'quiet',
      titled: look.titled ?? true,
    });
    const order = [...scene.markers].sort(
      (a, b) =>
        Number(b.selected || b.focused) - Number(a.selected || a.focused) ||
        a.distance - b.distance ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    const onScreen = (x: number, y: number, size: { width: number; height: number }) =>
      x <= view.width && y <= view.height && x + size.width >= 0 && y + size.height >= 0;

    // The readings: each ring's distance, down the line straight behind as the scene was made;
    // straight ahead and behind outside the rim; the sides just inside it, above their ticks,
    // where a reading fits however narrow the radar is.
    const readings: Label[] = [];
    const reach = MAP_REACH;
    const step = ringStep(reach);
    for (let r = step; r <= reach + 1e-9; r += step) {
      const value = Number(r.toFixed(2));
      const title = messages.format('radar.ring', { value });
      const size = this.#measure(title);
      readings.push(
        unit(`ring.${String(value)}`, title, cx + 3, cy + r * view.scale - size.height + 4, size),
      );
    }
    const rim = reach * view.scale;
    for (const degrees of BEARINGS) {
      const title = messages.format('radar.bearing', { value: degrees });
      const size = this.#measure(title);
      const side = degrees === 0 || degrees === 180 ? 0 : Math.sign(degrees);
      const [x, y] =
        side === 0
          ? [cx - size.width / 2, degrees === 0 ? cy - rim - size.height : cy + rim]
          : [side > 0 ? cx + rim - size.width - 2 : cx - rim + 2, cy - size.height - 2];
      readings.push(unit(`bearing.${String(degrees)}`, title, x, y, size));
    }
    // Only the selected and the focused windows are named on the radar, for it is small: each
    // beside its dot, above or below it, or a line farther off, wholly on the radar; the places
    // clear of every reading weighed first, so a name covers a reading only where every place
    // clear of them is off the radar or taken. The selected window's name is weighed first, the
    // focused one's next, then the readings, each written where it overlaps nothing written
    // before it (the names model's `labelsShown`, `Swf.Names`): no name or reading is ever written over
    // another.
    const whole = (x: number, y: number, size: { width: number; height: number }) =>
      x >= 0 && y >= 0 && x + size.width <= view.width && y + size.height <= view.height;
    const overlapsBox = (a: Label, x: number, y: number, size: { width: number; height: number }) =>
      a.x < x + size.width && x < a.x + a.width && a.y < y + size.height && y < a.y + a.height;
    const candidates: { unit: Label; name: number }[] = [];
    const named = order.filter((m) => m.selected || m.focused);
    named.forEach((marker, i) => {
      const [mx, my] = toMap(view, marker.x, marker.z);
      const emphasis = marker.selected
        ? 'prominent'
        : marker.side === 'behind'
          ? 'quiet'
          : undefined;
      const size = this.#measure(marker.label, emphasis);
      const beside = my - size.height / 2;
      const centred = mx - size.width / 2;
      const offered: [number, number][] = [
        [mx + LABEL.gap, beside],
        [mx - LABEL.gap - size.width, beside],
        [centred, my - LABEL.gap - size.height],
        [centred, my + LABEL.gap],
        [mx + LABEL.gap, my - LABEL.gap - size.height],
        [mx - LABEL.gap - size.width, my - LABEL.gap - size.height],
        [mx + LABEL.gap, my + LABEL.gap],
        [mx - LABEL.gap - size.width, my + LABEL.gap],
        [centred, my - LABEL.gap - 2 * size.height],
        [centred, my + LABEL.gap + size.height],
      ];
      const clear = ([x, y]: [number, number]) => !readings.some((r) => overlapsBox(r, x, y, size));
      const places = offered
        .filter(([x, y]) => whole(x, y, size))
        .sort((p, q) => Number(clear(q)) - Number(clear(p)));
      for (const [x, y] of places) {
        candidates.push({
          unit: unit(marker.id, marker.label, x, y, size, {
            depth: marker.selected ? 3 : 2,
            emphasis,
          }),
          name: i,
        });
      }
    });
    readings.forEach((reading, i) => {
      candidates.push({ unit: reading, name: named.length + i });
    });
    const shown = models.labelsShown(
      candidates.map(({ unit: u, name }) => ({
        name: BigInt(name),
        // Each name its own owner: no name may lie over another.
        owner: BigInt(name),
        x: BigInt(Math.round(u.x)),
        y: BigInt(Math.round(u.y)),
        width: BigInt(Math.ceil(u.width)),
        height: BigInt(Math.ceil(u.height)),
        kept: false,
      })),
    );
    if (shown.length !== candidates.length) {
      throw new Error('the radar was told about some of its names only');
    }
    const units = candidates.filter((_, i) => shown[i] === true).map(({ unit: u }) => u);
    // Every other window stays a unit, untitled, beside its dot.
    const written = new Set(units.map((u) => u.key));
    for (const marker of order) {
      const [mx, my] = toMap(view, marker.x, marker.z);
      const x = mx + LABEL.gap;
      const y = my - LABEL.height / 2;
      if (written.has(marker.id) || !onScreen(x, y, LABEL)) {
        continue;
      }
      units.push(
        unit(marker.id, marker.label, x, y, LABEL, {
          depth: 1,
          emphasis: marker.side === 'behind' ? 'quiet' : undefined,
          titled: false,
        }),
      );
    }
    return units.map(stageUnit);
  }
}
