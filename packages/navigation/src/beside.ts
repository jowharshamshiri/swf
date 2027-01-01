import type { Id } from '@swf/core';
import { models } from '@swf/models';
import { SPIRAL_SLACK } from './spiral.js';
import type { Wall, WallPlace, WallWindow } from './wall.js';
import { cardOn, fromTicks, inTicks, placedBy, ticksOf, WALL_TICKS, windowOn } from './wall.js';

/**
 * Places for windows that stand on no base, worked out on the wall ({@link Wall}): beside the window
 * one belongs to ({@link besidePlace}, the Lean model `Swf.Beside`), or, for one that belongs to
 * nothing in the room, in a place of its own in the row ({@link ownPlace}, `Swf.Row`). Either covers
 * nothing and is covered by nothing, and there always is one. Nothing here touches a scene.
 */

/** How near to where it may be a top edge lies to be of one row, in world units. */
const ONE_ROW = 1e-6;

/** Where a window put beside another stands. */
export interface Beside extends WallPlace {
  /** The side of the other it lies on. */
  readonly toward: 'right' | 'left' | 'below' | 'above';
  /** How far out it lies, in windows of its size begun: 0 against the other, a gap away. */
  readonly out: number;
}

/**
 * Where a window `size` (width and height, in world units) goes beside window `baseId` of `wall`, the
 * window itself not on it, `floor` units out along the floor (the base's distance, when left out):
 * to its right, its left, below it or above it, `gap` away, their tops or their left sides on one
 * line; then at its corners; then a place farther out in the same order (`Swf.Beside.besidePlace`).
 * Every window keeps `gap` free round it. Null when the base does not stand on the wall.
 */
export function besidePlace(
  wall: Wall,
  baseId: Id,
  size: readonly [number, number],
  gap: number,
  floor?: number,
): Beside | null {
  const base = windowOn(wall, baseId);
  if (base === undefined) {
    return null;
  }
  const out = floor ?? base.floor;
  const card = cardOn(wall, baseId, size, out);
  if (card === null) {
    return null;
  }
  const put = models.besidePlace(
    inTicks(Math.min(SPIRAL_SLACK, gap / 2)),
    ticksOf(base.outline),
    ticksOf(base.outline, gap),
    wall.windows.filter((each) => each.id !== baseId).map((each) => ticksOf(each.outline, gap)),
    inTicks(card.size[0]),
    inTicks(card.size[1]),
  );
  if (put === null) {
    throw new Error(`there is no place beside window "${baseId}", which there always is`);
  }
  return Object.freeze({
    ...placedBy(fromTicks(put.outline, card.size), card.bar, out, size),
    toward: put.toward.kind,
    out: Number(put.out),
  });
}

/**
 * The top of the row windows stand in: of the windows `counts` takes, the top edge most of them
 * share, the one of the window nearest `look` across on a tie; null when there are none.
 */
export function rowTop(wall: Wall, look: number, counts: (id: Id) => boolean): number | null {
  const rows: { readonly top: number; many: number; near: number }[] = [];
  for (const { id, outline } of wall.windows) {
    if (!counts(id)) {
      continue;
    }
    const top = outline.height + outline.down / 2;
    const near = Math.abs(outline.across - look);
    const row = rows.find((each) => Math.abs(each.top - top) <= ONE_ROW);
    if (row === undefined) {
      rows.push({ top, many: 1, near });
    } else {
      row.many += 1;
      row.near = Math.min(row.near, near);
    }
  }
  rows.sort((a, b) => b.many - a.many || a.near - b.near);
  return rows[0]?.top ?? null;
}

/** What a window in a place of its own is, and where it is wanted. */
export interface Apart {
  /** Its outline's width and height, in world units. */
  readonly size: readonly [number, number];
  /** Where its middle is wanted across, in world units: where the reader looks. */
  readonly look: number;
  /** The room to keep free on either side of it, in world units. */
  readonly gap: number;
}

/**
 * How far across the middle of a window in a place of its own lies among the stretches `taken` of
 * the wall, each from its left to its right, in world units: the nearest to where it is wanted that
 * keeps `gap` from every stretch (`Swf.Row.rowPlace`).
 */
export function apartAt(
  taken: readonly (readonly [number, number])[],
  { size, look, gap }: Apart,
): number {
  const across = inTicks(size[0]);
  const left = models.rowPlace(
    0n,
    taken.map(([from, to]) => ({ first: inTicks(from - gap), last: inTicks(to + gap) })),
    inTicks(look),
    across,
  );
  if (left === null) {
    throw new Error('there is no place of its own for a window, which there always is');
  }
  return Number(left) / WALL_TICKS + size[0] / 2;
}

/**
 * Where a window `bounds` in size (width and height, in world units), `floor` units out along the
 * floor, goes in a place of its own on `wall`: where nothing stands above it, below it or within
 * `gap` beside it, the nearest to `look` across, its top edge at `top` (its middle at `height`, in a
 * room with no row to stand in).
 */
export function ownPlace(
  wall: Wall,
  bounds: readonly [number, number],
  floor: number,
  at: {
    readonly look: number;
    readonly gap: number;
    readonly top: number | null;
    readonly height: number;
  },
): WallPlace {
  const card = cardOn(wall, null, bounds, floor);
  if (card === null) {
    throw new Error('a window measured by its own size has no card');
  }
  const across = apartAt(wall.windows.map(stretchOf), {
    size: card.size,
    look: at.look,
    gap: at.gap,
  });
  const height = at.top === null ? at.height + card.bar / 2 : at.top - card.size[1] / 2;
  return placedBy(
    { across, height, width: card.size[0], down: card.size[1] },
    card.bar,
    floor,
    bounds,
  );
}

/** The stretch of the wall a window takes, from its left to its right. */
export function stretchOf({ outline }: WallWindow): readonly [number, number] {
  return [outline.across - outline.width / 2, outline.across + outline.width / 2];
}
