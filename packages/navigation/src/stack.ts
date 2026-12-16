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
 * Stacks of windows, worked out round the camera. A stack is a window, its base, and the windows
 * resting edge to edge on it, above it and below it, each overlapping the base across; a window
 * put on a stack goes at its nearer end, edge to edge, as wide as the base. The rule is the Lean
 * model `Swf.Stack` (models/Swf/Stack.lean), where it is proved; this module measures the windows'
 * outlines (each card with its title bar, as the view draws it) and turns the model's answer into a
 * place in the room. Nothing here touches a scene.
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
 * The stack on window `baseId` among `outlines` (from `outlinesOf`) in a world `scene`'s
 * size: the windows resting on it above and below, each overlapping it across (`Swf.Stack`). Null
 * when the base is not among the outlines.
 */
export function stackOf(scene: SceneState, baseId: Id, outlines: readonly Outline[]): Stack | null {
  const base = outlines.find((each) => each.id === baseId);
  if (base === undefined) {
    return null;
  }
  const others = outlines.filter((each) => each.id !== baseId);
  const chain = models.stackChain(
    scene.world,
    STACK_REACH,
    base.outline,
    others.map((each) => each.outline),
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

/** Where a window put on a stack stands, and at what size. */
export interface StackedPlace {
  /** Its place in the room: the base's heading, at its end of the stack, at the distance asked. */
  readonly place: RoomPlace;
  /** Its bounds' width and height, in world units: the base's width, its own height. */
  readonly bounds: readonly [number, number];
  /** The end of the stack it goes to. */
  readonly side: 'above' | 'below';
}

/**
 * Where a window `height` world units high goes on the stack on window `baseId` among `outlines`
 * (from `outlinesOf`, the window itself left out), round `eye` as `measure` draws it, the
 * base at the place `placed` gives it (where it stands, when left out): at the base's heading,
 * `floor` units out along the floor (the base's distance, when left out), as wide as the base in
 * world units, edge to edge at the stack's nearer end as the view draws the two, above on a tie
 * (`Swf.Stack.stackPlace`). A window farther out than its base is drawn smaller and stands in the
 * middle of the base's column; one at the base's distance is drawn at its scale, as wide. Null
 * when the base is not among the outlines or has no placement.
 */
export function stackedPlace(
  scene: SceneState,
  baseId: Id,
  height: number,
  eye: Vec3,
  measure: CardMeasure,
  outlines: readonly Outline[],
  placed: ReadonlyMap<Id, RoomPlace> = new Map(),
  floor?: number,
): StackedPlace | null {
  const node = scene.nodes.get(baseId);
  const base = outlines.find((each) => each.id === baseId);
  if (node === undefined || base === undefined) {
    return null;
  }
  const width = node.bounds[0];
  const basePlace = placed.get(baseId) ?? roomPlaceOf(scene, baseId, eye);
  // The window as the view draws it standing where the base stands, at the distance asked, as
  // wide as the base, at its own height.
  const at = floor === undefined ? basePlace : { ...basePlace, floor };
  const drawn = drawnCard(scene, baseId, eye, measure, at, [width, height]);
  if (drawn === null) {
    return null;
  }
  const outline = outlineOf(drawn, measure, scene.world.width);
  const others = outlines.filter((each) => each.id !== baseId).map((each) => each.outline);
  const put = models.stackPlace(scene.world, STACK_REACH, base.outline, others, outline.down);
  const bar = drawn.representation === 'label' ? 0 : TITLE_BAR_HEIGHT * drawn.card.scale;
  return Object.freeze({
    place: Object.freeze({
      heading: put.heading,
      floor: drawn.place.floor,
      // The card's middle: half a bar below the outline's.
      height: models.wrap(put.height - bar / 2 / measure.heightScale, scene.world.height),
    }),
    bounds: Object.freeze([width, height] as const),
    side: put.side.kind,
  });
}
