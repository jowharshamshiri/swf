import type { Id, SceneState } from '@swf/core';
import type { RoomPlace } from '@swf/interaction';
import { roomPlaceOf } from '@swf/interaction';
import { models } from '@swf/models';
import { TITLE_BAR_HEIGHT } from '@swf/presentation';
import type { Vec3 } from '@swf/math';
import type { CardMeasure } from './magnetic.js';
import { drawnCard } from './magnetic.js';
import type { BasePlace } from './spiral.js';
import { SPIRAL_SLACK } from './spiral.js';
import type { Outline } from './world-size.js';
import { outlineOf } from './world-size.js';

/**
 * Blocks of columns, worked out round the camera. A block is the windows standing on one side of a
 * window, its base, above it or below it, side by side in as many columns as fit within the base's
 * width as the view draws it and a leeway of it more, filled row by row away from the base. The
 * rule is the Lean model `Swf.Columns` (models/Swf/Columns.lean), where it is proved; this module
 * measures the windows' outlines (each card with its title bar, as the view draws it) and turns the
 * model's answer into a place in the room. Nothing here touches a scene.
 */

/**
 * How much wider than its base, as the view draws both, a block of columns may be: 15% of the
 * base's width.
 */
export const BLOCK_LEEWAY = 0.15;

/** Where a window put in a block of columns stands, and at what size. */
export interface ColumnPlaced extends BasePlace {
  /** Its column, 0 the westmost. */
  readonly column: number;
  /** How many columns the block has. */
  readonly columns: number;
}

/**
 * Where a window `size` (width and height, in world units) goes in the block of columns on the side
 * `side` of window `baseId` among `outlines` (from `outlinesOf`, the window itself left out), round
 * `eye` as `measure` draws it, the base at the place `placed` gives it (where it stands, when left
 * out), `floor` units out along the floor (the base's distance, when left out): the nearest place
 * to the base, edge to edge in one of the block's columns, that no window covers, the westmost on a
 * tie (`Swf.Columns.columnPlace`). The block, as many columns as fit (`Swf.Columns.columnCount`,
 * {@link BLOCK_LEEWAY}), is centred on the base. Null when the base is not among the outlines or has
 * no placement; throws an Error when every place in the block is covered, all round the world.
 */
export function columnPlace(
  scene: SceneState,
  baseId: Id,
  side: 'above' | 'below',
  size: readonly [number, number],
  eye: Vec3,
  measure: CardMeasure,
  outlines: readonly Outline[],
  placed: ReadonlyMap<Id, RoomPlace> = new Map(),
  floor?: number,
): ColumnPlaced | null {
  const base = outlines.find((each) => each.id === baseId);
  if (!scene.nodes.has(baseId) || base === undefined) {
    return null;
  }
  const basePlace = placed.get(baseId) ?? roomPlaceOf(scene, baseId, eye);
  const at = floor === undefined ? basePlace : { ...basePlace, floor };
  // A window of the block as the view draws it at the distance asked.
  const drawn = drawnCard(scene, baseId, eye, measure, at, size);
  if (drawn === null) {
    return null;
  }
  const cell = outlineOf(drawn, measure, scene.world.width);
  const others = outlines.filter((each) => each.id !== baseId).map((each) => each.outline);
  const put = models.columnPlace(
    scene.world,
    SPIRAL_SLACK,
    BLOCK_LEEWAY,
    { kind: side },
    base.outline,
    others,
    cell.across,
    cell.down,
  );
  if (put === null) {
    throw new Error(
      `no place ${side} window "${baseId}" is free: its columns are covered all round the world`,
    );
  }
  const bar = drawn.representation === 'label' ? 0 : TITLE_BAR_HEIGHT * drawn.card.scale;
  return Object.freeze({
    place: Object.freeze({
      heading: put.outline.heading,
      floor: at.floor,
      // The card's middle: half a bar below the outline's.
      height: models.wrap(put.outline.height - bar / 2 / measure.heightScale, scene.world.height),
    }),
    bounds: Object.freeze([size[0], size[1]] as const),
    column: Number(put.column),
    columns: Number(models.columnCount(BLOCK_LEEWAY, base.outline.across, cell.across)),
  });
}
