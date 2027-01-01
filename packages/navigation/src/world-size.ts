import type { Id, SceneCommand, SceneState, WorldRecord, WorldSize } from '@swf/core';
import { effectiveState } from '@swf/core';
import type { RoomPlace } from '@swf/interaction';
import type { Vec3 } from '@swf/math';
import type * as Lean from '@swf/models';
import { models } from '@swf/models';
import { TITLE_BAR_HEIGHT } from '@swf/presentation';
import type { CardMeasure, DrawnCard } from './magnetic.js';
import { drawnCard } from './magnetic.js';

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

/**
 * The windows that stand in the room by themselves: every active window with no window above it in
 * the hierarchy, in ID order. A window inside another goes with it.
 */
function standingWindows(scene: SceneState): Id[] {
  const ids: Id[] = [];
  for (const node of scene.nodes.values()) {
    if (node.kind !== 'window' || node.status !== 'active') {
      continue;
    }
    let parent = node.parentId;
    let inWindow = false;
    while (parent !== null) {
      const above = scene.nodes.get(parent);
      if (above?.kind === 'window') {
        inWindow = true;
        break;
      }
      parent = above?.parentId ?? null;
    }
    if (!inWindow) {
      ids.push(node.id);
    }
  }
  return ids.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** A window's outline as the models see it, from its card as a view draws it. */
export function outlineOf(
  drawn: Pick<DrawnCard, 'card' | 'representation' | 'place'>,
  measure: CardMeasure,
  worldWidth: number,
): Lean.Footprint {
  const { card, representation, place } = drawn;
  // A window shown by its label alone has no title bar over its card: the label is its bar.
  const bar = representation === 'label' ? 0 : TITLE_BAR_HEIGHT * card.scale;
  return {
    heading: place.heading,
    // The outline's middle: half a bar above the card's.
    height: place.height + bar / 2 / measure.heightScale,
    across: (card.width / measure.across) * worldWidth,
    down: (card.height + bar) / measure.heightScale,
  };
}

/** A window's outline, by its ID. */
export interface Outline {
  /** The window's ID. */
  readonly id: Id;
  /** Its outline: its heading, the height of its middle, and its extent across and down. */
  readonly outline: Lean.Footprint;
}

/**
 * Every window shown in `scene`, by its ID in ID order, with its outline round `eye` as `measure`
 * draws it: its heading, the height of its outline's middle, and the world units its outline (its
 * card with its title bar) takes across and down, at the place `placed` gives it (where it stands,
 * for one it leaves out). Windows hidden, nested in another window or with no placement are left
 * out.
 */
export function outlinesOf(
  scene: SceneState,
  eye: Vec3,
  measure: CardMeasure,
  placed: ReadonlyMap<Id, RoomPlace> = new Map(),
): Outline[] {
  const outlines: Outline[] = [];
  for (const id of standingWindows(scene)) {
    if (effectiveState(scene.nodes, id)?.visible !== true) {
      continue;
    }
    const drawn = drawnCard(scene, id, eye, measure, placed.get(id));
    if (drawn !== null) {
      outlines.push({ id, outline: outlineOf(drawn, measure, scene.world.width) });
    }
  }
  return outlines;
}

/**
 * Every window shown in the scene as the world's size sees it round `eye`: its outline
 * ({@link outlinesOf}).
 */
export function footprintsOf(scene: SceneState, eye: Vec3, measure: CardMeasure): Lean.Footprint[] {
  return outlinesOf(scene, eye, measure).map((each) => each.outline);
}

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

/** A window on the wall the world makes, cut open at its seam, in world units. */
export interface WallOutline {
  /** How far across its middle lies. */
  readonly across: number;
  /** How high its middle lies. */
  readonly height: number;
  /** Its outline's width. */
  readonly width: number;
  /** Its outline's height. */
  readonly down: number;
}

/** Where `outline` lies on the wall of `world`. */
export function onWall(world: WorldRecord, outline: Lean.Footprint): WallOutline {
  const near = (value: number, middle: number, period: number) =>
    middle + models.wrap(value - middle, period);
  return {
    across: near((outline.heading / (2 * Math.PI)) * world.width, world.middle.across, world.width),
    height: near(outline.height, world.middle.height, world.height),
    width: outline.across,
    down: outline.down,
  };
}

/**
 * `world` as large as the windows `outlines` need where they stand on its wall, by the Lean model
 * `Swf.World.fitAxis`: along each axis what they span and `gap` more, in whole units, or `least`
 * when that holds them. `more` are windows to be stood on the wall, past its ends if need be. The
 * very `world` given when it fits already.
 */
export function fittedWorld(
  world: WorldRecord,
  outlines: readonly Lean.Footprint[],
  gap: number,
  least: WorldSize = world.least,
  more: readonly WallOutline[] = [],
): WorldRecord {
  const standing = outlines.map((each) => onWall(world, each));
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
    if (fitted === size && fit.kept) {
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
