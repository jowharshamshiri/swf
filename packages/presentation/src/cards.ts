import type { Id } from '@swf/core';
import type { ScreenRect } from './fragments.js';
import type { Representation } from './representation.js';

/**
 * How windows are drawn: each as a card, a flat, upright rectangle at the window's projected centre,
 * never warped by the projection. A card is the window's own size at
 * {@link CARD_PIXELS_PER_UNIT}, times its scale; its surfaces lie on it where they lie on the
 * window, across and up. A card's scale is its size by distance (perspective), times the zoom of the
 * view's field of view (the lens), both read against the host's reading ({@link CardReading}): the
 * field of view θref at which cards take their own sizes, and the distance R at which a window in
 * full is drawn at exactly its own size, if the host gives one.
 * - The lens: at a field of view θ every card is `θref / θ` of its size at θref, as the places of
 *   their centres are spread `θref / θ` as far apart, so a change of the field of view magnifies or
 *   shrinks the whole scene alike, as a lens does. A label alone is the exception: it is the
 *   annotation that stands for a window too small to show, kept at its own size to stay legible, as
 *   a map keeps its labels whatever its zoom.
 * - Perspective, by a window's distance r along the floor: where the host gives a reading distance
 *   R, a window shown in full is `R / r`, exactly its own size at R, larger nearer and smaller
 *   farther, continuously; a compact preview and a label keep the sizes below;
 * - otherwise, where the viewport chooses how to represent its windows by distance (semantic
 *   depth), a card keeps nearly one size, and distance changes what it shows: a window shown in
 *   full is `0.91 + (6 − r) × 0.012`, kept within 0.75 to 1.08; a compact preview 0.9, the size
 *   {@link COMPACT_CARD} gives; a label alone 1, as {@link LABEL_CARD};
 * - otherwise every window is shown in full, `7.1 / r × 200 / (θref + 50)`, kept within 0.36 to
 *   1.5.
 * The view's own size does not enter: a card keeps its size in pixels however large the view is,
 * so a window at R is pixel-exact at θref in any view, and a small view stays readable.
 */
export const CARD_PIXELS_PER_UNIT = 80;

/** A compact preview's size, as a share of its window's card across and down. */
export const COMPACT_CARD: Readonly<{
  /** The share of the card's width a compact preview takes. */
  width: number;
  /** The share of the card's height a compact preview takes. */
  height: number;
}> = Object.freeze({
  width: 138 / 176,
  height: 61 / 126,
});

/** A window shown by its label alone: a card this many CSS pixels across and down, before scale. */
export const LABEL_CARD: Readonly<{
  /** Its width, in CSS pixels before the card's scale. */
  width: number;
  /** Its height, in CSS pixels before the card's scale. */
  height: number;
}> = Object.freeze({
  width: 112,
  height: 31,
});

/** The nearest distance along the floor a card's scale reads, so a window at the centre has one. */
const NEAREST = 0.01;

/**
 * A host's reading: where its windows are drawn at their own size. Cards take their own sizes at
 * the field of view `fieldOfView`, and, under a reading distance, a window shown in full `distance`
 * units out along the floor is drawn at exactly its own size there. See
 * {@link CARD_PIXELS_PER_UNIT}.
 */
export interface CardReading {
  /**
   * The distance along the floor, in world units above zero, at which a window shown in full is
   * drawn at exactly its own size at the reading field of view; null for the card rules' own sizes.
   */
  readonly distance: number | null;
  /**
   * The field of view across at which cards take their own sizes, in degrees in (0, 360]: the one
   * the host opens with, typically. A narrower view magnifies every card, a wider one shrinks it.
   */
  readonly fieldOfView: number;
}

/**
 * The reading of a host that gives none: the card rules' own sizes, seen at the whole circle, the
 * panorama's default field of view.
 */
export const DEFAULT_READING: CardReading = Object.freeze({ distance: null, fieldOfView: 360 });

/** Why a field of view across is not one, or null when it is: degrees in (0, 360]. */
function fieldOfViewIssue(degrees: number): string | null {
  return Number.isFinite(degrees) && degrees > 0 && degrees <= 360
    ? null
    : `a number of degrees in (0, 360] (got ${String(degrees)})`;
}

/**
 * Why a value is not a {@link CardReading}, naming the field, or null when it is: a distance that
 * is not null or a finite number above zero, or a field of view that is not degrees in (0, 360].
 * It never throws.
 */
export function cardReadingIssue(reading: CardReading): string | null {
  const { distance, fieldOfView } = reading;
  if (distance !== null && !(Number.isFinite(distance) && distance > 0)) {
    return `distance: a reading distance is null or a finite distance above zero (got ${String(distance)})`;
  }
  const issue = fieldOfViewIssue(fieldOfView);
  return issue === null ? null : `fieldOfView: a reading field of view is ${issue}`;
}

/** Throws an Error with `issue` when there is one. */
function refuse(issue: string | null): void {
  if (issue !== null) {
    throw new Error(issue);
  }
}

/**
 * The lens's zoom at a view `fieldOfView` degrees across, read at `reading`: `θref / θ`, by which
 * a card's size and the spacing of the cards' centres are both magnified. Throws an Error for a
 * field of view or a reading that is not one.
 */
export function lensZoom(fieldOfView: number, reading: CardReading): number {
  refuse(cardReadingIssue(reading));
  const issue = fieldOfViewIssue(fieldOfView);
  refuse(issue && `a view's field of view is ${issue}`);
  return reading.fieldOfView / fieldOfView;
}

/**
 * How far a window `floor` units out along the floor looks in a view `fieldOfView` degrees across:
 * the distance at which, seen at the reading field of view, it would be drawn the size it is drawn
 * now, `floor × θ / θref`. Semantic depth's bands read it, so zooming in on a far window brings it
 * back to full and zooming out reduces a near one; at the reading field of view it is the distance
 * along the floor itself. Throws an Error for a field of view or a reading that is not one, or a
 * distance that is not finite and zero or more.
 */
export function apparentDistance(floor: number, fieldOfView: number, reading: CardReading): number {
  if (!(Number.isFinite(floor) && floor >= 0)) {
    throw new Error(`a distance along the floor is finite and zero or more (got ${String(floor)})`);
  }
  return floor / lensZoom(fieldOfView, reading);
}

/**
 * A card's scale for a window `floor` units out along the floor, shown as `representation`, in a
 * view `fieldOfView` degrees across; `semantic` when the viewport represents its windows by
 * distance; `reading` the host's reading. Its size by distance at the reading field of view, times
 * the lens's zoom ({@link lensZoom}), a label alone under semantic depth kept at its own size. See
 * {@link CARD_PIXELS_PER_UNIT}. Throws an Error naming the field for a reading that is not one, and
 * for a field of view that is not degrees in (0, 360].
 */
export function cardScale(
  representation: Representation,
  floor: number,
  fieldOfView: number,
  semantic: boolean,
  reading: CardReading,
): number {
  const zoom = lensZoom(fieldOfView, reading);
  if (semantic && representation === 'label') {
    return 1;
  }
  return perspective(representation, Math.max(NEAREST, floor), semantic, reading) * zoom;
}

/** A card's size by its distance `r` along the floor, at the reading field of view. */
function perspective(
  representation: Representation,
  r: number,
  semantic: boolean,
  reading: CardReading,
): number {
  if (reading.distance !== null && (!semantic || representation === 'full')) {
    return reading.distance / r;
  }
  if (!semantic) {
    return Math.min(1.5, Math.max(0.36, (7.1 / r) * (200 / (reading.fieldOfView + 50))));
  }
  return representation === 'compact'
    ? 0.9
    : Math.min(1.08, Math.max(0.75, 0.91 + (6 - r) * 0.012));
}

/** What a window's card is made from. */
export interface CardInput {
  /** The window's own width and height, in its own units. */
  readonly bounds: readonly [number, number];
  /** The window's world scale across and up: its own units to world units. */
  readonly worldScale: readonly [number, number];
  /** Its distance from the camera along the floor, in world units. */
  readonly floor: number;
  /** How it is represented. */
  readonly representation: Representation;
  /** The view's horizontal angle, in degrees. */
  readonly fieldOfView: number;
  /** The viewport represents its windows by distance (semantic depth). */
  readonly semantic: boolean;
  /** The host's reading, as {@link cardScale} takes it. */
  readonly reading: CardReading;
  /**
   * The card's scale, when something other than the card rules decides it (a representation
   * policy's `scaleOf`); default the rules' {@link cardScale}.
   */
  readonly scale?: number;
}

/** A window's card as a view draws it. */
export interface WindowCard {
  /** The card's scale, as {@link cardScale} gives it. */
  readonly scale: number;
  /** The card's width, in CSS pixels. */
  readonly width: number;
  /** The card's height, in CSS pixels. */
  readonly height: number;
  /** CSS pixels the card draws for each unit of the window's own size, across and up. */
  readonly perUnit: readonly [number, number];
}

/**
 * A window's card: its own size in world units at {@link CARD_PIXELS_PER_UNIT}, times its scale,
 * shrunk to {@link COMPACT_CARD} for a compact preview, or {@link LABEL_CARD} for a label alone.
 */
export function windowCard(input: CardInput): WindowCard {
  const scale =
    input.scale ??
    cardScale(input.representation, input.floor, input.fieldOfView, input.semantic, input.reading);
  const unit = CARD_PIXELS_PER_UNIT * scale;
  const [w, h] = input.bounds;
  const [across, up] = input.worldScale;
  const full = [w * across * unit, h * up * unit] as const;
  const [width, height] =
    input.representation === 'compact'
      ? [full[0] * COMPACT_CARD.width, full[1] * COMPACT_CARD.height]
      : input.representation === 'label'
        ? [LABEL_CARD.width * scale, LABEL_CARD.height * scale]
        : full;
  return Object.freeze({
    scale,
    width,
    height,
    perUnit: Object.freeze([width / Math.max(1e-9, w), height / Math.max(1e-9, h)] as const),
  });
}

/**
 * How precisely a pointer points: `fine` for a mouse or a trackpad, `coarse` for a finger or a pen
 * without hover. Coarse pointers get larger handles.
 */
export type PointerPrecision = 'fine' | 'coarse';

/**
 * The sizes of a window's handles for one pointer precision, in CSS pixels of the screen: they are
 * the pointer's, not the window's, so they keep their size whatever the card's scale.
 */
export interface HandleSizes {
  /**
   * How far above the title bar as drawn a press still counts on it: the pointer's reach past the
   * bar, nothing for a pointer as precise as the bar is drawn.
   */
  readonly barReach: number;
  /** How far outside the window's outline its resize band reaches. */
  readonly outside: number;
  /** How far inside the window's outline its resize band reaches, at its sides and bottom. */
  readonly inside: number;
  /** How far a corner's resize zone reaches along each edge from the band's outer edge. */
  readonly corner: number;
}

/**
 * A window's handles: the title bar across the top of its card, drawn {@link TITLE_BAR_HEIGHT}
 * pixels high at the card's scale, where a press selects the window, a drag moves it and a double
 * press focuses it; and the resize band round its outline (its card with its title bar), reaching
 * `outside` beyond it and `inside` within it at the sides and bottom, never into the title bar,
 * with larger zones at the corners. A press counts on the title bar as it is drawn and, for a
 * coarse pointer, `barReach` pixels above it, so a finger's press on a window drawn at its own size
 * counts over 44 pixels, the size of touch norms; the band's sizes are a mouse's and a finger's.
 * A window drawn far off keeps its bar at its least size ({@link TITLE_BAR_LEAST_SCALE}), its
 * buttons 22 pixels square; one too small to hold even that has its bar drawn bare, and is reached
 * from the views that list windows, or from the keyboard.
 */
export const WINDOW_HANDLES: Readonly<Record<PointerPrecision, HandleSizes>> = Object.freeze({
  fine: Object.freeze({ barReach: 0, outside: 8, inside: 4, corner: 20 }),
  coarse: Object.freeze({ barReach: 20, outside: 16, inside: 6, corner: 34 }),
});

/**
 * The height a window's title bar is drawn at on a card of scale 1, in CSS pixels: a card draws
 * it at its bar's scale ({@link titleBarLook}), its own scale or, on a card drawn small, the bar's
 * least ({@link TITLE_BAR_LEAST_SCALE}).
 */
export const TITLE_BAR_HEIGHT = 24;

/**
 * The size a title bar writes its window's name at on a card of scale 1, in CSS pixels: the wsb UI
 * kit's medium text. A bar writes it at its scale.
 */
export const TITLE_BAR_TEXT = 12;

/** The margin a title bar keeps at either end of its name on a card of scale 1, in CSS pixels. */
export const TITLE_BAR_MARGIN = 8;

/**
 * The least scale a title bar is drawn at, however far its window stands and however wide the view:
 * its name is never written smaller than 11 CSS pixels (the wsb UI kit's small text), and the bar
 * and its buttons are never less than 22 pixels high, their icons 12.8 across. A window drawn
 * smaller than that keeps its bar at this size, over the top of its card, as a map keeps its labels
 * legible whatever its zoom; a card drawn at this scale or larger draws its bar at its own.
 */
export const TITLE_BAR_LEAST_SCALE = 11 / TITLE_BAR_TEXT;

/**
 * The most of a window's outline (its card with its title bar at the card's scale) a title bar kept
 * at its least size covers. A window so small that its bar at the least size would cover more draws
 * its bar bare, at its card's own scale, with no name and no buttons: they are too small to read or
 * press there, and the window keeps the rest of its outline to show what it holds.
 */
export const TITLE_BAR_MOST_COVER = 1 / 2;

/**
 * The width a title bar keeps for its window's name, its margins aside, before its buttons give way,
 * on a bar of scale 1, in CSS pixels: room for a few letters and an ellipsis.
 */
export const TITLE_NAME_LEAST = 48;

/** How a window's title bar is drawn, for its card at a place ({@link titleBarLook}). */
export interface TitleBarLook {
  /**
   * The scale the bar is drawn at: its height, its name, its attention mark and its buttons. The
   * card's own, or {@link TITLE_BAR_LEAST_SCALE} where the card is drawn smaller than that.
   */
  readonly scale: number;
  /**
   * The bar carries its name, its attention mark and its buttons; false for a bar drawn bare, on a
   * window too small to hold one at its least size ({@link TITLE_BAR_MOST_COVER}).
   */
  readonly legible: boolean;
}

/**
 * How a window's title bar is drawn for its card at `place`: at the card's scale where that is at
 * least {@link TITLE_BAR_LEAST_SCALE}, so a near window's bar is drawn with the rest of it; on a
 * card drawn smaller, at the least scale, its top where the bar's top is at the card's scale and the
 * rest over the top of the card, while that covers no more than {@link TITLE_BAR_MOST_COVER} of the
 * window's outline; on a window smaller still, bare at the card's scale. A window shown by its label
 * alone is its title bar, drawn at its card's scale.
 */
export function titleBarLook(place: CardPlace): TitleBarLook {
  const { scale } = place;
  if (place.representation === 'label' || scale >= TITLE_BAR_LEAST_SCALE) {
    return { scale, legible: true };
  }
  const outline = place.card[3] + TITLE_BAR_HEIGHT * scale;
  return TITLE_BAR_HEIGHT * TITLE_BAR_LEAST_SCALE <= TITLE_BAR_MOST_COVER * outline
    ? { scale: TITLE_BAR_LEAST_SCALE, legible: true }
    : { scale, legible: false };
}

/** The widths a title bar gives a window's name and its attention mark, in pixels. */
export interface TitleBarShares {
  /** The name's share: its whole width, or less, cut short with an ellipsis. */
  readonly name: number;
  /** The mark's share, margins included: its whole width, or less, its sentence cut short. */
  readonly mark: number;
}

/**
 * How a title bar shares its room between the window's name and its attention mark, in pixels:
 * both whole where the room holds them; otherwise the name keeps its whole width up to half the
 * room and the mark takes the rest, a mark narrower than that leaving the name the rest. `name` is
 * the name's whole width and `mark` the mark's (its sentence, its margins and the gap before it);
 * each share is at most its whole width and they add up to `room` at most.
 */
export function titleBarShares(room: number, name: number, mark: number): TitleBarShares {
  if (name + mark <= room) {
    return { name, mark };
  }
  const kept = Math.max(0, Math.min(name, Math.max(room - mark, room / 2)));
  return { name: kept, mark: Math.max(0, room - kept) };
}

/**
 * Where a window's card is drawn on a view, as its handles are laid out by it: its rectangle, how
 * its window is represented, and its scale. A projected fragment (`ProjectedFragment`) is one.
 */
export interface CardPlace {
  /** The card's rectangle on the view. */
  readonly card: ScreenRect;
  /** How the card's window is represented. */
  readonly representation: Representation;
  /** The card's scale, which its title bar is drawn at; finite and above zero. */
  readonly scale: number;
}

/**
 * A window's title bar on a view, for its card drawn at `place`: the bar across the top of the
 * card, its top {@link TITLE_BAR_HEIGHT} pixels at the card's scale above the card and its height
 * that at the bar's scale ({@link titleBarLook}), so a bar kept at its least size lies over the top
 * of its card; reaching `reach` pixels more above it (none by default: the bar as drawn). A window
 * shown by its label alone has the label's card as its title bar.
 */
export function titleBarOf(place: CardPlace, reach = 0): ScreenRect {
  if (place.representation === 'label') {
    return place.card;
  }
  const [x, y, w] = place.card;
  const top = y - TITLE_BAR_HEIGHT * place.scale - reach;
  return [x, top, w, TITLE_BAR_HEIGHT * titleBarLook(place).scale + reach];
}

/**
 * A window's outline on a view: its card with its title bar at the card's scale above it. A bar
 * kept at its least size lies within it, over the top of the card.
 */
export function outlineOf(place: CardPlace): ScreenRect {
  const [x, y, w, h] = place.card;
  const bar = TITLE_BAR_HEIGHT * place.scale;
  return place.representation === 'label' ? place.card : [x, y - bar, w, h + bar];
}

/** The edge or corner of a window's resize band, by compass point: `n` its top, `e` its right. */
export type ResizeEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/**
 * The edge or corner of a window's resize band a point lies in, or null when it lies in none. The
 * band is the ring round the window's outline (its card with its title bar, as a press counts it
 * for this precision) reaching `outside` beyond it and `inside` within it at the sides and bottom;
 * at the top, which is the title bar's, only beyond it; and all round only beyond it for a window
 * shown by its label alone, whose whole card is its title bar. Each corner of the ring's outer edge
 * has a square zone `corner` pixels on a side, which is that corner's wherever the point lies in it.
 */
export function bandEdgeAt(
  place: CardPlace,
  precision: PointerPrecision,
  px: number,
  py: number,
): ResizeEdge | null {
  const { outside, inside, corner } = bandSizes(place.representation, precision);
  const [left, top, right, bottom] = outerBox(place, precision);
  if (px < left || px > right || py < top || py > bottom) {
    return null;
  }
  const west = px < left + corner;
  const east = px > right - corner;
  const north = py < top + corner;
  const south = py > bottom - corner;
  if (north && west) return 'nw';
  if (north && east) return 'ne';
  if (south && west) return 'sw';
  if (south && east) return 'se';
  if (py < top + outside) return 'n';
  if (py > bottom - outside - inside) return 's';
  if (px < left + outside + inside) return 'w';
  if (px > right - outside - inside) return 'e';
  return null;
}

/**
 * A window's handle sizes as its resize band takes them: a window shown by its label alone, whose
 * whole card is its title bar, has its band outside the card only, so the bar keeps its height.
 */
function bandSizes(representation: Representation, precision: PointerPrecision): HandleSizes {
  const sizes = WINDOW_HANDLES[precision];
  return representation === 'label' ? { ...sizes, inside: 0 } : sizes;
}

/**
 * The outer edge of a window's resize band, as left, top, right and bottom: its outline (its card
 * with its title bar, as a press counts it for this precision) grown by the band's `outside`.
 */
function outerBox(
  place: CardPlace,
  precision: PointerPrecision,
): readonly [number, number, number, number] {
  const { outside, barReach } = WINDOW_HANDLES[precision];
  const { card } = place;
  const bar = titleBarOf(place, barReach);
  return [
    card[0] - outside,
    Math.min(bar[1], card[1]) - outside,
    card[0] + card[2] + outside,
    card[1] + card[3] + outside,
  ];
}

/**
 * Where each zone of a window's resize band lies, for a pointer of `precision`, relative to the
 * card's top-left corner: the rectangle `bandEdgeAt` gives that edge or corner in. A renderer lays
 * its handles out by it.
 */
export function bandZones(
  place: CardPlace,
  precision: PointerPrecision,
): Readonly<Record<ResizeEdge, ScreenRect>> {
  const { outside, inside, corner } = bandSizes(place.representation, precision);
  const [l, t, r, b] = outerBox(place, precision);
  const [x, y] = place.card;
  const at = (left: number, top: number, width: number, height: number): ScreenRect => [
    left - x,
    top - y,
    width,
    height,
  ];
  const across = r - l - 2 * corner;
  const down = b - t - 2 * corner;
  const side = outside + inside;
  return {
    nw: at(l, t, corner, corner),
    ne: at(r - corner, t, corner, corner),
    sw: at(l, b - corner, corner, corner),
    se: at(r - corner, b - corner, corner, corner),
    n: at(l + corner, t, across, outside),
    s: at(l + corner, b - side, across, side),
    w: at(l, t + corner, side, down),
    e: at(r - side, t + corner, side, down),
  };
}

/**
 * The colours a window's title bar is drawn in, as CSS colours: its fill, and its name's text, which
 * should stand out from the fill by 4.5:1 (WCAG 1.4.3).
 */
export interface TitleBarColours {
  /** The bar's fill: a non-blank CSS colour. */
  readonly fill: string;
  /** The name written on it: a non-blank CSS colour. */
  readonly text: string;
}

/**
 * The colours of a window's title bar, by its node ID, as a host gives them (the colour of what
 * the window holds, say); null for a window the host gives none, whose bar a renderer draws in
 * its own inks.
 */
export type TitleBarColouring = (nodeId: Id) => TitleBarColours | null;

/**
 * A window the pointer hovers over where a press would take it, as a renderer shows it before
 * anything is pressed: its title bar, its card or its content with the takeover held (`edge` and
 * `button` null), the edge or corner of its resize band, or a button on its title bar.
 */
export interface WindowHover {
  /** The window. */
  readonly nodeId: Id;
  /** The edge or corner of its resize band hovered, or null for none. */
  readonly edge: ResizeEdge | null;
  /** The button on its title bar hovered, by its ID, or null for none. */
  readonly button: string | null;
}

/** The window hovered in a viewport, as a host keeps it from its input, or null for none. */
export type HoverLookup = (viewportId: Id) => WindowHover | null;
