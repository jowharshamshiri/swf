import type { AttentionTone, Id } from '@swf/core';
import { ATTENTION_TONES } from '@swf/core';
import type { CardPlace } from './cards.js';
import { TITLE_BAR_HEIGHT, TITLE_BAR_MARGIN, TITLE_NAME_LEAST, titleBarLook } from './cards.js';
import type { ScreenRect } from './fragments.js';

/**
 * The square an icon is drawn on, in its own units: lucide's 24, the grid the wsb UI kit draws its
 * icons on. Every part of an {@link IconDrawing} is stroked {@link ICON_STROKE} units wide with round
 * caps and joins, and never filled.
 */
export const ICON_GRID = 24;

/** How wide an icon's strokes are, in its own units: as the wsb UI kit strokes its icons. */
export const ICON_STROKE = 1.75;

/** A point of an icon's polyline or polygon, in its own units. */
export type IconPoint = readonly [number, number];

/**
 * One stroke of an icon, in its own units on the {@link ICON_GRID}: SVG's shapes, which both
 * backends draw, the DOM's as SVG and the geometry backend's on its canvas.
 */
export type IconPart =
  | {
      /** An SVG path. */
      readonly kind: 'path';
      /** Its path data, as SVG's `d`. */
      readonly d: string;
    }
  | {
      /** A line from (x1, y1) to (x2, y2). */
      readonly kind: 'line';
      /** Where it starts, across. */
      readonly x1: number;
      /** Where it starts, down. */
      readonly y1: number;
      /** Where it ends, across. */
      readonly x2: number;
      /** Where it ends, down. */
      readonly y2: number;
    }
  | {
      /** A circle round (cx, cy). */
      readonly kind: 'circle';
      /** Its centre, across. */
      readonly cx: number;
      /** Its centre, down. */
      readonly cy: number;
      /** Its radius: not below zero. */
      readonly r: number;
    }
  | {
      /** An ellipse round (cx, cy). */
      readonly kind: 'ellipse';
      /** Its centre, across. */
      readonly cx: number;
      /** Its centre, down. */
      readonly cy: number;
      /** Its radius across: not below zero. */
      readonly rx: number;
      /** Its radius down: not below zero. */
      readonly ry: number;
    }
  | {
      /** A rectangle from (x, y), its corners rounded by (rx, ry). */
      readonly kind: 'rect';
      /** Its left edge. */
      readonly x: number;
      /** Its top edge. */
      readonly y: number;
      /** Its width: not below zero. */
      readonly width: number;
      /** Its height: not below zero. */
      readonly height: number;
      /** How far each corner is rounded across: not below zero, 0 for square corners. */
      readonly rx: number;
      /** How far each corner is rounded down: not below zero, 0 for square corners. */
      readonly ry: number;
    }
  | {
      /** Points joined in order: open as a polyline, closed as a polygon. */
      readonly kind: 'polyline' | 'polygon';
      /** The points, at least two. */
      readonly points: readonly IconPoint[];
    };

/**
 * An icon as a host gives it to be drawn on a title bar: its strokes, in order, on the
 * {@link ICON_GRID}. A host on the wsb UI kit takes its icons' drawings from the kit.
 */
export type IconDrawing = readonly IconPart[];

/** The numbers each kind of part has, each finite (and a size not below zero). */
const NUMBERS: Readonly<
  Record<Exclude<IconPart['kind'], 'path' | 'polyline' | 'polygon'>, readonly string[]>
> = Object.freeze({
  line: ['x1', 'y1', 'x2', 'y2'],
  circle: ['cx', 'cy', 'r'],
  ellipse: ['cx', 'cy', 'rx', 'ry'],
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry'],
});

/** The sizes among those numbers, which are not below zero. */
const SIZES: ReadonlySet<string> = new Set(['r', 'rx', 'ry', 'width', 'height']);

/**
 * Why `drawing` is not an {@link IconDrawing}, naming the part and the field at fault
 * (`parts[1].cx`), or null when it is one: at least one part, each a kind above with every number
 * finite, each size at least zero, a path's data not blank and a polyline's or polygon's points at
 * least two pairs of finite numbers.
 */
export function iconDrawingIssue(drawing: unknown): string | null {
  if (!Array.isArray(drawing) || drawing.length === 0) {
    return 'an icon is drawn by at least one part';
  }
  for (const [at, raw] of (drawing as unknown[]).entries()) {
    const where = `parts[${String(at)}]`;
    if (typeof raw !== 'object' || raw === null) {
      return `${where} is not an object`;
    }
    const part = raw as Record<string, unknown>;
    const kind = part['kind'];
    if (kind === 'path') {
      if (typeof part['d'] !== 'string' || part['d'].trim() === '') {
        return `${where}.d: a path's data is not blank`;
      }
    } else if (kind === 'polyline' || kind === 'polygon') {
      const points = part['points'];
      if (!Array.isArray(points) || points.length < 2) {
        return `${where}.points: a ${kind} joins at least two points`;
      }
      for (const [i, point] of (points as unknown[]).entries()) {
        if (
          !Array.isArray(point) ||
          point.length !== 2 ||
          !(point as unknown[]).every((n) => typeof n === 'number' && Number.isFinite(n))
        ) {
          return `${where}.points[${String(i)}]: a point is two finite numbers`;
        }
      }
    } else if (typeof kind === 'string' && Object.hasOwn(NUMBERS, kind)) {
      for (const field of NUMBERS[kind as keyof typeof NUMBERS]) {
        const value = part[field];
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          return `${where}.${field}: a finite number`;
        }
        if (SIZES.has(field) && value < 0) {
          return `${where}.${field}: a size is not below zero`;
        }
      }
    } else {
      return `${where}.kind: one of path, line, circle, ellipse, rect, polyline and polygon (got ${JSON.stringify(kind)})`;
    }
  }
  return null;
}

/**
 * How a title bar's button with a badge is drawn: `neutral` in the bar's name's ink, as every other
 * button; `waiting` and `alert` as the attention marks of those tones are, on a ground of the
 * tone's ink with its icon in the ground ink, so it reads on a bar of any colour.
 */
export type TitleButtonTone = 'neutral' | AttentionTone;

/** Every tone a title bar's button may be drawn in, in a fixed order. The array is frozen. */
export const TITLE_BUTTON_TONES: readonly TitleButtonTone[] = Object.freeze([
  'neutral',
  ...ATTENTION_TONES,
]);

/**
 * What a title bar's button stands for besides what it does: how many things wait behind it, and
 * the tone it is drawn in ({@link TitleButtonTone}). Two or more are counted on the button, in a
 * pill at its top right corner ({@link titleButtonCountOf}) in its icon's ink, the figures in the
 * ink under the icon: the ground ink on a `neutral` button's name-inked pill, the tone's on a
 * toned button's ground-inked one. Its label says the count in words: the badge is drawn only.
 */
export interface TitleButtonBadge {
  /** How many things wait behind the button: a whole number, at least 1. */
  readonly count: number;
  /** The ink the button is drawn in. */
  readonly tone: TitleButtonTone;
}

/**
 * A button on a window's title bar: what a press on it does, by the ID it is told by, its name, said
 * as its tooltip and to assistive technology, its icon, what stands behind it, when anything
 * does, and, for a toggle, whether what it switches is on.
 */
export interface TitleBarButton {
  /** What it is told by when it is pressed or hovered: unique among the window's buttons. */
  readonly id: string;
  /** What it does, in words: not blank. A toggle's says whether what it switches is on. */
  readonly label: string;
  /** Its icon. */
  readonly icon: IconDrawing;
  /** How many things wait behind it and the tone it is drawn in; none: drawn as every other. */
  readonly badge?: TitleButtonBadge;
  /**
   * A toggle's state: `true` while what it switches is on, drawn pressed (on a ground of its icon's
   * ink at {@link TITLE_BUTTON_PRESSED}'s opacity, outlined in that ink
   * {@link TITLE_BUTTON_PRESSED_STROKE} wide), `false` while it is off, drawn as every other
   * button; none for a button that is no toggle. The look is drawn only: the label says it.
   */
  readonly pressed?: boolean;
}

/**
 * Why `pressed` is not a toggle's state ({@link TitleBarButton.pressed}), naming the field, or null
 * when it is one: `true` or `false`.
 */
export function titleButtonPressedIssue(pressed: unknown): string | null {
  return typeof pressed === 'boolean'
    ? null
    : `pressed: true or false (got ${JSON.stringify(pressed)})`;
}

/**
 * The buttons on a window's title bar, by its node ID, in the order they stand, left to right at
 * the bar's right end; none for a window with none.
 */
export type TitleBarButtons = (nodeId: Id) => readonly TitleBarButton[];

/**
 * How large a title bar's button's icon is drawn on a bar of scale 1, in CSS pixels: the wsb UI
 * kit's icon in a small control. A bar draws it at its scale ({@link titleBarLook}).
 */
export const TITLE_BUTTON_ICON = 14;

/**
 * The radius of the corners of the ground a title bar's button hovered is drawn on, on a bar of
 * scale 1, in CSS pixels: the wsb UI kit's small radius.
 */
export const TITLE_BUTTON_RADIUS = 4;

/**
 * How strongly the button the pointer hovers is grounded in its own ink, the bar's name's: that ink
 * at this opacity over the bar, so the ground stands out from a bar of any colour and the icon still
 * reads on it, light on dark or dark on light.
 */
export const TITLE_BUTTON_HOVER = 0.18;

/**
 * How strongly a toggle that is on ({@link TitleBarButton.pressed}) is grounded in its icon's ink:
 * that ink at this opacity, stronger than a hovered button's ground, so the two never read alike,
 * and hovering a pressed one grounds it further, at {@link TITLE_BUTTON_HOVER}'s opacity over it.
 * The checked look of an editor's toolbar toggle.
 */
export const TITLE_BUTTON_PRESSED = 0.32;

/**
 * How wide a toggle that is on is outlined in its icon's ink, inside its square, on a bar of scale
 * 1, in CSS pixels; a bar draws it at its scale ({@link titleBarLook}).
 */
export const TITLE_BUTTON_PRESSED_STROKE = 1;

/**
 * Where each of `count` buttons stands on a window's title bar, for its card drawn at `place`, in
 * their order, left to right: squares as high as the bar ({@link titleBarOf}, at the bar's scale,
 * {@link titleBarLook}), side by side at its right end, the last at the bar's right edge, each
 * reaching `reach` pixels above the bar as {@link titleBarOf} does (a coarse pointer's reach; none
 * by default: the button as drawn). A bar holds whole buttons only, and gives them way in one order
 * as its window narrows: its name is cut short first, down to {@link TITLE_NAME_LEAST} and its
 * margins at the bar's scale; then the buttons that do not fit beside that, first ones first, stand
 * nowhere (null), so the last button, a window's close, is the one kept longest; then the name keeps
 * what is left beside the last button, which stands while the bar holds it whole. A window shown by
 * its label alone has no buttons, the label standing for the whole window, and neither has a bar
 * drawn bare.
 */
export function titleButtonsOf(
  place: CardPlace,
  count: number,
  reach = 0,
): readonly (ScreenRect | null)[] {
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError(`count: a whole number of buttons, at least 0 (got ${String(count)})`);
  }
  const look = titleBarLook(place);
  if (place.representation === 'label' || !look.legible) {
    return Array.from({ length: count }, () => null);
  }
  const [x, y, w] = place.card;
  const side = TITLE_BAR_HEIGHT * look.scale;
  const name = (TITLE_NAME_LEAST + 2 * TITLE_BAR_MARGIN) * look.scale;
  const fits =
    count === 0 || !(side > 0) || side > w
      ? 0
      : Math.max(1, Math.min(count, Math.floor((w - name) / side)));
  const right = x + w;
  const top = y - TITLE_BAR_HEIGHT * place.scale - reach;
  return Array.from({ length: count }, (_, at) => {
    const fromRight = count - at;
    if (fromRight > fits) {
      return null;
    }
    return [right - fromRight * side, top, side, side + reach] as const;
  });
}

/**
 * Why `badge` is not a {@link TitleButtonBadge}, naming the field at fault (`badge.count`), or null
 * when it is one: a count that is a whole number, at least 1, and one of {@link TITLE_BUTTON_TONES}.
 */
export function titleButtonBadgeIssue(badge: unknown): string | null {
  if (typeof badge !== 'object' || badge === null) {
    return 'badge: a count and a tone';
  }
  const { count, tone } = badge as Record<string, unknown>;
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) {
    return `badge.count: a whole number, at least 1 (got ${JSON.stringify(count)})`;
  }
  if (typeof tone !== 'string' || !(TITLE_BUTTON_TONES as readonly string[]).includes(tone)) {
    return `badge.tone: one of ${TITLE_BUTTON_TONES.join(', ')} (got ${JSON.stringify(tone)})`;
  }
  return null;
}

/** The most a title bar's button counts in figures; more is written as this and a plus. */
export const TITLE_BUTTON_COUNT_MOST = 99;

/**
 * What a title bar's button's pill says of `count` things behind it: none for one, which the
 * button's tone alone shows; the figures up to {@link TITLE_BUTTON_COUNT_MOST}, and `99+` past it.
 */
export function titleButtonCountText(count: number): string | null {
  if (!Number.isInteger(count) || count < 1) {
    throw new RangeError(`count: a whole number, at least 1 (got ${String(count)})`);
  }
  if (count === 1) {
    return null;
  }
  return count > TITLE_BUTTON_COUNT_MOST ? `${String(TITLE_BUTTON_COUNT_MOST)}+` : String(count);
}

/** How a title bar's button's count is written on a bar of scale 1, in CSS pixels. */
export const TITLE_BUTTON_COUNT = Object.freeze({
  /** Its figures' size, in the bar's typeface at weight 600. */
  size: 9,
  /** The pill's height, and its least width: a round dot for one figure. */
  height: 12,
  /** The room on each side of its figures. */
  margin: 3,
});

/**
 * Where a title bar's button standing at `spot` (as {@link titleButtonsOf} places it) writes its
 * count, `textWidth` pixels wide at a bar of scale 1, on a bar of scale `scale`: a pill
 * {@link TITLE_BUTTON_COUNT}'s height at that scale and as wide as its figures and their margins,
 * never narrower than it is high, at the button's top right corner.
 */
export function titleButtonCountOf(spot: ScreenRect, scale: number, textWidth: number): ScreenRect {
  if (!(scale > 0) || !Number.isFinite(scale)) {
    throw new RangeError(`scale: a finite number above 0 (got ${String(scale)})`);
  }
  if (!(textWidth >= 0) || !Number.isFinite(textWidth)) {
    throw new RangeError(`textWidth: a finite number, not below 0 (got ${String(textWidth)})`);
  }
  const [x, y, w] = spot;
  const height = TITLE_BUTTON_COUNT.height * scale;
  const width = Math.max(height, (textWidth + 2 * TITLE_BUTTON_COUNT.margin) * scale);
  return [x + w - width, y, width, height] as const;
}

/** The width a title bar's buttons take at its right end, as {@link titleButtonsOf} places them. */
export function titleButtonsWidth(place: CardPlace, count: number): number {
  return titleButtonsOf(place, count).reduce((sum, rect) => sum + (rect === null ? 0 : rect[2]), 0);
}
