import type { Id } from '@swf/core';
import { models } from '@swf/models';
import type { Wall, WallPlace } from './wall.js';
import { acrossOf, cardOn, endlessWorld, footprintOf, placedBy, windowOn } from './wall.js';

/**
 * Stacks of windows, worked out on the wall ({@link Wall}). A stack is a window, its base, and the
 * windows resting edge to edge on it, above it and below it, each overlapping the base across; a
 * window put on a stack goes at its nearer end, edge to edge, as wide as the base. The rule is the
 * Lean model `Swf.Stack` (models/Swf/Stack.lean), where it is proved. Nothing here touches a scene.
 */

/**
 * How near two facing edges lie, short of each other or over, for one window to rest on the other,
 * in world units of height: half a unit, 40 CSS pixels at the reading distance. Windows set one on
 * another by hand rest within it, and so do two the magnetic snap stood one above the other, whose
 * cards it keeps a padding apart and whose title bars then overlap the card below.
 */
export const STACK_REACH = 0.5;

/** The windows of a stack besides its base, from the base outwards. */
export interface Stack {
  /** The windows resting above the base, nearest first. */
  readonly above: readonly Id[];
  /** The windows resting below the base, nearest first. */
  readonly below: readonly Id[];
}

/**
 * The stack on window `baseId` of `wall`: the windows resting on it above and below, each
 * overlapping it across (`Swf.Stack`). Null when the base does not stand on the wall.
 */
export function stackOf(wall: Wall, baseId: Id): Stack | null {
  const base = windowOn(wall, baseId);
  if (base === undefined) {
    return null;
  }
  const others = wall.windows.filter((each) => each.id !== baseId);
  const chain = models.stackChain(
    endlessWorld(),
    STACK_REACH,
    footprintOf(base.outline),
    others.map((each) => footprintOf(each.outline)),
  );
  const idOf = (index: bigint): Id => {
    const other = others[Number(index)];
    if (other === undefined) {
      throw new Error(`the stack names window ${String(index)}, which is not given`);
    }
    return other.id;
  };
  return Object.freeze({
    above: Object.freeze(chain.above.map(idOf)),
    below: Object.freeze(chain.below.map(idOf)),
  });
}

/** Where a window put on a stack stands: in its base's column, as wide as the base. */
export interface StackedPlace extends WallPlace {
  /** The end of the stack it goes to. */
  readonly side: 'above' | 'below';
}

/**
 * Where a window `height` world units high goes on the stack on window `baseId` of `wall`, the
 * window itself not on it: in the base's column, `floor` units out along the floor (the base's
 * distance, when left out), as wide as the base in world units, edge to edge at the stack's nearer
 * end as the view draws the two, above on a tie (`Swf.Stack.stackPlace`). A window farther out than
 * its base is drawn smaller and stands in the middle of the base's column; one at the base's
 * distance is drawn at its scale, as wide. Null when the base does not stand on the wall.
 */
export function stackedPlace(
  wall: Wall,
  baseId: Id,
  height: number,
  floor?: number,
): StackedPlace | null {
  const node = wall.scene.nodes.get(baseId);
  const base = windowOn(wall, baseId);
  if (node === undefined || base === undefined) {
    return null;
  }
  const out = floor ?? base.floor;
  const bounds = [node.bounds[0], height] as const;
  const card = cardOn(wall, baseId, bounds, out);
  if (card === null) {
    return null;
  }
  const put = models.stackPlace(
    endlessWorld(),
    STACK_REACH,
    footprintOf(base.outline),
    wall.windows.filter((each) => each.id !== baseId).map((each) => footprintOf(each.outline)),
    card.size[1],
  );
  return Object.freeze({
    ...placedBy(
      {
        across: acrossOf(put.heading),
        height: put.height,
        width: card.size[0],
        down: card.size[1],
      },
      card.bar,
      out,
      bounds,
    ),
    side: put.side.kind,
  });
}
