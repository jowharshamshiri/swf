import type { Id } from '@swf/core';
import { models } from '@swf/models';
import type { Wall, WallPlace } from './wall.js';
import { acrossOf, cardOn, endlessWorld, footprintOf, placedBy, windowOn } from './wall.js';

/**
 * Spirals of windows, worked out on the wall ({@link Wall}). A spiral is a window, its base, and the windows
 * standing round it edge to edge, layer after layer: the first directly north of the base, then
 * counter-clockwise round it, corners included, each layer closing round the one inside it. The
 * rule is the Lean model `Swf.Spiral` (models/Swf/Spiral.lean), where it is proved; this module
 * gives it the size a window of the spiral is drawn at, and turns its answer into the bounds that
 * draw the window its cell's size. Nothing here touches a scene.
 */

/**
 * How far two outlines may overlap and still stand clear of each other on a spiral, in world units
 * of the panorama: a hundredth of a unit, under a CSS pixel at the reading distance. Windows put
 * edge to edge carry the rounding of their places.
 */
export const SPIRAL_SLACK = 0.01;

/**
 * How the windows standing on a base are arranged round it: on its stack, above and below it
 * (`Swf.Stack`); on its spiral, round it (`Swf.Spiral`); or in a block of columns above it or below
 * it (`Swf.Columns`).
 */
export type ArrangeStyle = 'stack' | 'spiral' | 'stack-top' | 'stack-bottom';

/** The styles a host chooses among, in the order a chooser offers them. */
export const ARRANGE_STYLES: readonly ArrangeStyle[] = Object.freeze([
  'stack',
  'spiral',
  'stack-top',
  'stack-bottom',
]);

/** Where a window put on a spiral stands, and at what size. */
export interface SpiralPlaced extends WallPlace {
  /** Its layer round the base, 1 next to it. */
  readonly layer: number;
  /** Its place in its layer's order, 0 directly north of the base. */
  readonly index: number;
  /** Its column round the base, 0 the base's, negative to the west. */
  readonly col: number;
  /** Its row round the base, 0 the base's, positive up. */
  readonly row: number;
}

/**
 * Where a window goes on the spiral round window `baseId` of `wall`, the window itself not on it,
 * `floor` units out along the floor (the base's distance, when left out): on the first place round
 * the base, layer by layer and counter-clockwise from north, whose cell no window covers
 * (`Swf.Spiral.spiralPlace`), drawn the size of its cell. The base's column is as wide as the base is
 * drawn and its row as high; every other column and row is the size the base's bounds are drawn at
 * `floor`. A window drawn by its label alone keeps the base's bounds, its label in the cell's middle.
 * Null when the base does not stand on the wall; throws an Error when every place among as many
 * layers as there are windows, and one more, is covered.
 */
export function spiralPlace(wall: Wall, baseId: Id, floor?: number): SpiralPlaced | null {
  const node = wall.scene.nodes.get(baseId);
  const base = windowOn(wall, baseId);
  if (node === undefined || base === undefined) {
    return null;
  }
  const out = floor ?? base.floor;
  // The size a window of the spiral is drawn at off the base's column and row: the base's bounds,
  // drawn at the distance asked.
  const own = [node.bounds[0], node.bounds[1]] as const;
  const card = cardOn(wall, baseId, own, out);
  if (card === null) {
    return null;
  }
  const others = wall.windows.filter((each) => each.id !== baseId);
  const put = models.spiralPlace(
    endlessWorld(),
    SPIRAL_SLACK,
    footprintOf(base.outline),
    others.map((each) => footprintOf(each.outline)),
    card.size[0],
    card.size[1],
  );
  if (put === null) {
    throw new Error(
      `no place round window "${baseId}" is free: every place of its spiral's ${String(others.length + 1)} layers is covered`,
    );
  }
  const { across: width, down } = put.outline;
  const bounds: readonly [number, number] = card.label
    ? own
    : [width / card.scale[0], (down - card.bar) / card.scale[1]];
  if (!(bounds[0] > 0 && bounds[1] > 0)) {
    throw new Error(
      `window "${baseId}"'s spiral has a cell too small to draw a window in: ${String(width)} by ${String(down)} world units`,
    );
  }
  return Object.freeze({
    ...placedBy(
      { across: acrossOf(put.outline.heading), height: put.outline.height, width, down },
      card.bar,
      out,
      bounds,
    ),
    layer: Number(put.layer),
    index: Number(put.index),
    col: Number(put.place.col),
    row: Number(put.place.row),
  });
}
