import type { Id, SceneState } from '@swf/core';
import { effectiveState, worldMatrix } from '@swf/core';
import type * as Lean from '@swf/models';
import { models } from '@swf/models';
import { headingOf } from '@swf/projections';
import type { FocusTier } from './view.js';

/**
 * Focus: one window over the whole view, and next and previous among the windows at its distance.
 * Which windows make a round and in what order is the Lean model `Swf.AppFocus`
 * (models/Swf/AppFocus.lean): this module measures each window as the camera sees it (its
 * distance, its heading round the camera and its height) and gives the model whole numbers, so
 * windows the host stands at one distance share a round however their places were rounded.
 */

/** Which way focus steps among the windows at its distance. */
export const FOCUS_DIRECTIONS = ['next', 'previous'] as const;
/** `next`: the next window to the right, past the last the first; `previous`: the other way. */
export type FocusDirection = (typeof FOCUS_DIRECTIONS)[number];

/**
 * Distances within this many world units are one tier: the room reads a window's place to a few
 * units in the last place (`Swf.Room.readTolerance`), far finer.
 */
const TIER_UNIT = 1e-3;
/** Headings are measured to a millionth of a degree. */
const HEADING_UNIT = 1e-6;
/** Heights are measured to a millionth of a world unit. */
const RISE_UNIT = 1e-6;

const DEGREES = 180 / Math.PI;

/**
 * Every active, visible window of the scene as focus steps among them, seen from the viewport's
 * camera: its tier (`tierOf`), its heading in degrees from the camera's to the right, wrapped into
 * (-180, 180], and its height above the camera, the short way round the world's height.
 */
export function focusSeats(state: SceneState, viewportId: Id, tierOf: FocusTier): Lean.Seat[] {
  const viewport = state.viewports.get(viewportId);
  const camera = viewport === undefined ? undefined : state.cameras.get(viewport.cameraId);
  if (camera === undefined) {
    throw new Error(`viewport "${viewportId}" has no camera`);
  }
  const [ex, ey, ez] = camera.position;
  const facing = headingOf(camera.rotation) * DEGREES;
  const seats: Lean.Seat[] = [];
  for (const node of state.nodes.values()) {
    if (node.kind !== 'window' || effectiveState(state.nodes, node.id)?.visible !== true) {
      continue;
    }
    const world = worldMatrix(state.nodes, node.id);
    if (world === undefined) {
      continue;
    }
    const tier = tierOf(node, state);
    if (!Number.isFinite(tier)) {
      throw new RangeError(
        `the distance of window "${node.id}" is not a number (got ${String(tier)})`,
      );
    }
    let heading = Math.atan2(world[12] - ex, -(world[14] - ez)) * DEGREES - facing;
    heading -= 360 * Math.ceil((heading - 180) / 360);
    seats.push({
      id: node.id,
      tier: BigInt(Math.round(tier / TIER_UNIT)),
      heading: BigInt(Math.round(heading / HEADING_UNIT)),
      rise: BigInt(Math.round(models.wrap(world[13] - ey, state.world.height) / RISE_UNIT)),
    });
  }
  return seats;
}

/**
 * The windows at window `windowId`'s distance, its own included, in the panorama's order round the
 * camera: empty when it is no active, visible window.
 */
export function focusRound(
  state: SceneState,
  viewportId: Id,
  windowId: Id,
  tierOf: FocusTier,
): readonly Id[] {
  return Object.freeze(models.focusRound(focusSeats(state, viewportId, tierOf), windowId));
}

/**
 * The window `direction` of window `windowId` among those at its distance, wrapping at the ends:
 * itself when it stands alone there, null when it is no active, visible window.
 */
export function focusTarget(
  state: SceneState,
  viewportId: Id,
  windowId: Id,
  direction: FocusDirection,
  tierOf: FocusTier,
): Id | null {
  return models.focusStep(focusSeats(state, viewportId, tierOf), windowId, { kind: direction });
}
