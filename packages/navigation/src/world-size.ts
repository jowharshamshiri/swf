import type { SceneCommand, SceneState, WorldRecord, WorldSize } from '@swf/core';
import { models } from '@swf/models';
import type { WallOutline } from './wall.js';

/**
 * The sizes the world's controls offer as its least, in world units: from a world unit each way to
 * eight times a new workspace's world (`DEFAULT_WORLD`, 80 × 40), 640 round and 320 high, a unit a
 * step. The world is as large as its windows need whatever its least ({@link fittedWorld}).
 */
export const WORLD_SIZE: {
  /** The smallest least. */
  readonly least: WorldSize;
  /** The largest least the controls offer. */
  readonly most: WorldSize;
  /** A step of the controls, and of the world's size, in world units. */
  readonly step: number;
} = Object.freeze({
  least: Object.freeze({ width: 1, height: 1 }),
  most: Object.freeze({ width: 640, height: 320 }),
  step: 1,
});

/** The world now, and the least sizes it can be given, in world units, on a grid of steps. */
export interface WorldSizeRange {
  /** The world now: its size, and the least it is to have. */
  readonly world: WorldRecord;
  /** The smallest least: {@link WORLD_SIZE}'s. */
  readonly least: WorldSize;
  /** The largest least: {@link WORLD_SIZE}'s, or the one the world has when that is larger. */
  readonly most: WorldSize;
  /** A step, in world units: {@link WORLD_SIZE}'s. */
  readonly step: number;
}

/** How many ticks a world unit has where the world is fitted (`Swf.World.fitAxis`). */
const TICKS = 1e6;

/** The world of `scene`, and the least sizes its controls offer. */
export function worldSizeRange(scene: SceneState): WorldSizeRange {
  const { world } = scene;
  const upTo = (axis: 'width' | 'height') =>
    Math.max(WORLD_SIZE.most[axis], Math.ceil(world.least[axis]));
  return Object.freeze({
    world,
    least: WORLD_SIZE.least,
    most: Object.freeze({ width: upTo('width'), height: upTo('height') }),
    step: WORLD_SIZE.step,
  });
}

/**
 * `world` as large as the windows `standing` on its wall need, by the Lean model
 * `Swf.World.fitAxis`: along each axis what they span and `gap` more, in whole units, or `least`
 * when that holds them. `more` are windows to be stood on the wall, past its ends if need be. The
 * very `world` given when it fits already.
 */
export function fittedWorld(
  world: WorldRecord,
  standing: readonly WallOutline[],
  gap: number,
  least: WorldSize = world.least,
  more: readonly WallOutline[] = [],
): WorldRecord {
  const axis = (
    size: number,
    atLeast: number,
    middle: number,
    spans: readonly { readonly at: number; readonly size: number }[],
  ) => {
    // A wall long enough for what is to stand past its ends: the windows that stand are where they
    // are on it, and so is the seam's side each is on.
    const reach = spans.reduce((far, { at, size }) => Math.max(far, 2 * Math.abs(at) + size), 0);
    const past = more.length > 0 && reach + gap > size;
    const length = past ? reach + gap + 2 / TICKS : size;
    const fit = models.fitAxis(
      {
        least: BigInt(Math.round(atLeast * TICKS)),
        gap: BigInt(Math.round(gap * TICKS)),
        step: BigInt(WORLD_SIZE.step * TICKS),
      },
      BigInt(Math.round(length * TICKS)),
      spans.map(({ at, size }) => ({
        middle: BigInt(Math.round(at * TICKS)),
        half: BigInt(Math.floor((size / 2) * TICKS)),
      })),
    );
    const fitted = Number(fit.size) / TICKS;
    // Nothing to do, unless what is to stand lies past the seam: the seam then moves out of its way,
    // so it stays on the side of the wall it was put on.
    if (fitted === size && fit.kept && !past) {
      return { size, middle };
    }
    const moved = middle + Number(fit.middle) / TICKS;
    // The middle is a place of the world as it was, which goes round: kept within half a period of
    // straight ahead, unless the wall was cut open longer than the world, for what is to stand.
    return { size: fitted, middle: past ? moved : models.wrap(moved, size) };
  };
  const all = [...standing, ...more];
  const across = axis(
    world.width,
    least.width,
    world.middle.across,
    all.map((each) => ({ at: each.across - world.middle.across, size: each.width })),
  );
  const up = axis(
    world.height,
    least.height,
    world.middle.height,
    all.map((each) => ({ at: each.height - world.middle.height, size: each.down })),
  );
  return across.size === world.width &&
    up.size === world.height &&
    across.middle === world.middle.across &&
    up.middle === world.middle.height &&
    least.width === world.least.width &&
    least.height === world.least.height
    ? world
    : Object.freeze({
        width: across.size,
        height: up.size,
        least: Object.freeze({ width: least.width, height: least.height }),
        middle: Object.freeze({ across: across.middle, height: up.middle }),
      });
}

/** The command that gives the scene the world `world`. */
export function worldCommand(world: WorldRecord): SceneCommand {
  return {
    type: 'world.set',
    width: world.width,
    height: world.height,
    least: world.least,
    middle: world.middle,
  };
}
