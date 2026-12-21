import type { Id, SceneState } from '@swf/core';
import type { RoomPlace } from '@swf/interaction';
import { roomPlaceOf } from '@swf/interaction';
import { models } from '@swf/models';
import { TITLE_BAR_HEIGHT } from '@swf/presentation';
import type { Vec3 } from '@swf/math';
import type { CardMeasure } from './magnetic.js';
import { drawnCard } from './magnetic.js';
import type { Outline } from './world-size.js';
import { outlineOf } from './world-size.js';

/**
 * Spirals of windows, worked out round the camera. A spiral is a window, its base, and the windows
 * standing round it edge to edge, layer after layer: the first directly north of the base, then
 * counter-clockwise round it, corners included, each layer closing round the one inside it. The
 * rule is the Lean model `Swf.Spiral` (models/Swf/Spiral.lean), where it is proved; this module
 * measures the windows' outlines (each card with its title bar, as the view draws it), gives the
 * model the size a window of the spiral is drawn at, and turns its answer into a place in the room
 * and the bounds that draw the window its cell's size. Nothing here touches a scene.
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

/** Where a window put on a base stands, and at what size. */
export interface BasePlace {
  /** Its place in the room. */
  readonly place: RoomPlace;
  /** Its bounds' width and height, in world units. */
  readonly bounds: readonly [number, number];
}

/** Where a window put on a spiral stands, and at what size. */
export interface SpiralPlaced extends BasePlace {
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
 * Where a window goes on the spiral round window `baseId` among `outlines` (from `outlinesOf`, the
 * window itself left out), round `eye` as `measure` draws it, the base at the place `placed` gives
 * it (where it stands, when left out), `floor` units out along the floor (the base's distance, when
 * left out): on the first place round the base, layer by layer and counter-clockwise from north,
 * whose cell no window covers (`Swf.Spiral.spiralPlace`), drawn the size of its cell. The base's
 * column is as wide as the base is drawn and its row as high; every other column and row is the
 * size the base's bounds are drawn at `floor`. A window drawn by its label alone keeps the base's
 * bounds, its label in the cell's middle. Null when the base is not among the outlines or has no
 * placement; throws an Error when every place among as many layers as there are windows, and one
 * more, is covered.
 */
export function spiralPlace(
  scene: SceneState,
  baseId: Id,
  eye: Vec3,
  measure: CardMeasure,
  outlines: readonly Outline[],
  placed: ReadonlyMap<Id, RoomPlace> = new Map(),
  floor?: number,
): SpiralPlaced | null {
  const node = scene.nodes.get(baseId);
  const base = outlines.find((each) => each.id === baseId);
  if (node === undefined || base === undefined) {
    return null;
  }
  const basePlace = placed.get(baseId) ?? roomPlaceOf(scene, baseId, eye);
  const at = floor === undefined ? basePlace : { ...basePlace, floor };
  // The size a window of the spiral is drawn at off the base's column and row: the base's bounds,
  // drawn at the distance asked.
  const own = [node.bounds[0], node.bounds[1]] as const;
  const drawn = drawnCard(scene, baseId, eye, measure, at, own);
  if (drawn === null) {
    return null;
  }
  const cell = outlineOf(drawn, measure, scene.world.width);
  const others = outlines.filter((each) => each.id !== baseId).map((each) => each.outline);
  const put = models.spiralPlace(
    scene.world,
    SPIRAL_SLACK,
    base.outline,
    others,
    cell.across,
    cell.down,
  );
  if (put === null) {
    throw new Error(
      `no place round window "${baseId}" is free: every place of its spiral's ${String(others.length + 1)} layers is covered`,
    );
  }
  const label = drawn.representation === 'label';
  const bar = label ? 0 : TITLE_BAR_HEIGHT * drawn.card.scale;
  const bounds: readonly [number, number] = label
    ? own
    : [
        ((put.outline.across / scene.world.width) * measure.across) / drawn.card.perUnit[0],
        (put.outline.down * measure.heightScale - bar) / drawn.card.perUnit[1],
      ];
  if (!(bounds[0] > 0 && bounds[1] > 0)) {
    throw new Error(
      `window "${baseId}"'s spiral has a cell too small to draw a window in: ${String(put.outline.across)} by ${String(put.outline.down)} world units`,
    );
  }
  return Object.freeze({
    place: Object.freeze({
      heading: put.outline.heading,
      floor: at.floor,
      // The card's middle: half a bar below the outline's.
      height: models.wrap(put.outline.height - bar / 2 / measure.heightScale, scene.world.height),
    }),
    bounds: Object.freeze(bounds),
    layer: Number(put.layer),
    index: Number(put.index),
    col: Number(put.place.col),
    row: Number(put.place.row),
  });
}
