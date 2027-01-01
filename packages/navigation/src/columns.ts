import type { Id } from '@swf/core';
import { models } from '@swf/models';
import { SPIRAL_SLACK } from './spiral.js';
import type { Wall, WallPlace } from './wall.js';
import { cardOn, fromTicks, inTicks, placedBy, ticksOf, windowOn } from './wall.js';

/**
 * Blocks of columns, worked out on the wall ({@link Wall}). A block is the windows standing on one
 * side of a window, its base, above it or below it, side by side in as many columns as fit within
 * the base's width as the view draws it and a leeway of it more, filled row by row away from the
 * base. The rule is the Lean model `Swf.Columns` (models/Swf/Columns.lean), where it is proved: there
 * is always a place, and it is always on the side asked. Nothing here touches a scene.
 */

/**
 * How much wider than its base, as the view draws both, a block of columns may be: 15% of the
 * base's width.
 */
export const BLOCK_LEEWAY = 0.15;

/**
 * How much farther from its base a place may lie and be as near, in world units: what the rounding
 * of a window's place in the room comes to, far under a pixel.
 */
const AS_NEAR = 1e-6;

/** Where a window put in a block of columns stands. */
export interface ColumnPlaced extends WallPlace {
  /** Its column, 0 the westmost. */
  readonly column: number;
  /** How many columns the block has. */
  readonly columns: number;
}

/**
 * Where a window `size` (width and height, in world units) goes in the block of columns on the side
 * `side` of window `baseId` of `wall`, the window itself not on it, `floor` units out along the
 * floor (the base's distance, when left out): the nearest place to the base, edge to edge in one of
 * the block's columns, that no window covers, the westmost on a tie (`Swf.Columns.columnPlace`). The
 * block, as many columns as fit (`Swf.Columns.columnCount`, {@link BLOCK_LEEWAY}), is centred on the
 * base. Null when the base does not stand on the wall.
 */
export function columnPlace(
  wall: Wall,
  baseId: Id,
  side: 'above' | 'below',
  size: readonly [number, number],
  floor?: number,
): ColumnPlaced | null {
  const base = windowOn(wall, baseId);
  if (base === undefined) {
    return null;
  }
  const out = floor ?? base.floor;
  const card = cardOn(wall, baseId, size, out);
  if (card === null) {
    return null;
  }
  const leeway = BigInt(Math.round(BLOCK_LEEWAY * 1000));
  const rect = ticksOf(base.outline);
  const across = inTicks(card.size[0]);
  const put = models.columnPlace(
    { leeway, slack: inTicks(SPIRAL_SLACK), near: inTicks(AS_NEAR) },
    { kind: side },
    rect,
    wall.windows.filter((each) => each.id !== baseId).map((each) => ticksOf(each.outline)),
    across,
    inTicks(card.size[1]),
  );
  if (put === null) {
    throw new Error(`the columns ${side} window "${baseId}" have no place, which they always have`);
  }
  return Object.freeze({
    ...placedBy(fromTicks(put.outline, card.size), card.bar, out, size),
    column: Number(put.column),
    columns: Number(models.columnCount(leeway, rect.right - rect.left, across)),
  });
}
