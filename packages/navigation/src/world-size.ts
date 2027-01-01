import type { SceneCommand, SceneState, WorldRecord, WorldSize } from '@swf/core';
import { models } from '@swf/models';
import type { WallOutline } from './wall.js';

/**
 * The sizes the world's controls offer as its least, in world units: from a world unit each way to
 * eight times a new workspace's world (`DEFAULT_WORLD`, 80 × 40), 640 round and 320 high, a unit a
 * step. The world is as large as its windows need whatever its least (`Policies.worldSize`).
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

/** A world fitted to its windows. */
export interface FittedWorld {
  /** The world as it is to be: the very world given when it fits already. */
  readonly world: WorldRecord;
  /** What makes it so, in order: none when it fits already. */
  readonly commands: readonly SceneCommand[];
}

/**
 * `world` as large as the windows `standing` on its wall need, by the Lean model
 * `Swf.World.fitAxis`: along each axis what they span and `gap` more, in whole units, or `least`
 * when that holds them. `more` are windows to be stood on the wall, past its ends if need be.
 */
export function fittedWorld(
  world: WorldRecord,
  standing: readonly WallOutline[],
  gap: number,
  least: WorldSize = world.least,
  more: readonly WallOutline[] = [],
): FittedWorld {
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
      return { size, middle, cut: middle };
    }
    const moved = middle + Number(fit.middle) / TICKS;
    // A seam moved to another line is a place of the world as it was, which goes round: the middle
    // is kept within half a period of straight ahead, and the wall is cut open there first.
    const next = past || fit.kept ? moved : models.wrap(moved, size);
    return { size: fitted, middle: next, cut: fit.kept ? middle : next };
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
  const worldOf = (
    size: WorldSize,
    atLeast: WorldSize,
    at: readonly [number, number],
  ): WorldRecord =>
    Object.freeze({
      width: size.width,
      height: size.height,
      least: Object.freeze({ width: atLeast.width, height: atLeast.height }),
      middle: Object.freeze({ across: at[0], height: at[1] }),
    });
  const same = (a: WorldRecord, b: WorldRecord) =>
    a.width === b.width &&
    a.height === b.height &&
    a.middle.across === b.middle.across &&
    a.middle.height === b.middle.height &&
    a.least.width === b.least.width &&
    a.least.height === b.least.height;
  const cut = worldOf(world, world.least, [across.cut, up.cut]);
  const fitted = worldOf({ width: across.size, height: up.size }, least, [
    across.middle,
    up.middle,
  ]);
  if (same(fitted, world)) {
    return { world, commands: [] };
  }
  return {
    world: fitted,
    commands: [
      ...(same(cut, world) ? [] : [worldCommand(cut)]),
      ...(same(fitted, cut) ? [] : [worldCommand(fitted)]),
    ],
  };
}

/** The command that gives the scene the world `world`. */
function worldCommand(world: WorldRecord): SceneCommand {
  return {
    type: 'world.set',
    width: world.width,
    height: world.height,
    least: world.least,
    middle: world.middle,
  };
}
