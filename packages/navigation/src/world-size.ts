import type { Id, SceneCommand, SceneState, WorldRecord } from '@swf/core';
import { effectiveState } from '@swf/core';
import type { RoomPlace } from '@swf/interaction';
import { roomPlaceOf, standingInRoom } from '@swf/interaction';
import type { Vec3 } from '@swf/math';
import type * as Lean from '@swf/models';
import { models } from '@swf/models';
import { TITLE_BAR_HEIGHT } from '@swf/presentation';
import type { CardMeasure, DrawnCard } from './magnetic.js';
import { drawnCard } from './magnetic.js';

/**
 * The sizes the world's controls offer, in world units: from a world unit each way to eight times
 * a new workspace's world (`DEFAULT_WORLD`, 80 × 40), 640 round and 320 high, a unit a step. The
 * least a world holding windows can take is more, as `Policies.worldSize` says.
 */
export const WORLD_SIZE: {
  /** The least a world can take, holding nothing. */
  readonly least: WorldRecord;
  /** The most the controls offer. */
  readonly most: WorldRecord;
  /** A step of the controls, in world units. */
  readonly step: number;
} = Object.freeze({
  least: Object.freeze({ width: 1, height: 1 }),
  most: Object.freeze({ width: 640, height: 320 }),
  step: 1,
});

/** The world's size now and the sizes it can take, in world units, on a grid of steps. */
export interface WorldSizeRange {
  /** The world's size now. */
  readonly world: WorldRecord;
  /**
   * The least it can take: no window narrower or lower than the world, and no two windows that do
   * not overlap now brought to overlap by gathering them (the Lean model `Swf.World.leastSize`),
   * brought up to a whole step; or the world's size now, when that is less (`Swf.World.axisRange`).
   */
  readonly least: WorldRecord;
  /** The most it can take: a whole number of steps above the least, up to {@link WORLD_SIZE}'s most. */
  readonly most: WorldRecord;
  /** A step, in world units: {@link WORLD_SIZE}'s. */
  readonly step: number;
}

/**
 * The windows a change of the world's size moves: every active window with no window above it in
 * the hierarchy, in ID order. A window inside another moves with it.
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

/**
 * The world's size in `scene` and the sizes it can take, its windows measured round `eye` as
 * `measure` draws them.
 */
export function worldSizeRange(scene: SceneState, eye: Vec3, measure: CardMeasure): WorldSizeRange {
  const world = scene.world;
  const need = models.leastSize(WORLD_SIZE.least, world, footprintsOf(scene, eye, measure));
  const { step } = WORLD_SIZE;
  const across = models.axisRange(WORLD_SIZE.most.width, step, world.width, need.width);
  const down = models.axisRange(WORLD_SIZE.most.height, step, world.height, need.height);
  return Object.freeze({
    world,
    least: Object.freeze({ width: across.least, height: down.least }),
    most: Object.freeze({ width: across.most, height: down.most }),
    step,
  });
}

/**
 * The commands that give the world of `scene` the size `size`, each window keeping its place
 * relative to the world: its heading, its share of the turn, and its height's share of the world's
 * height (`Swf.World.resizedHeight`), round the camera standing at `eye`. A window inside another
 * moves with it. Throws an Error for a window whose group's placement cannot be inverted.
 */
export function resizeCommands(scene: SceneState, eye: Vec3, size: WorldRecord): SceneCommand[] {
  const old = scene.world.height;
  const commands: SceneCommand[] = [{ type: 'world.set', width: size.width, height: size.height }];
  if (size.height === old) {
    return commands;
  }
  for (const id of standingWindows(scene)) {
    const place = roomPlaceOf(scene, id, eye);
    const transform = standingInRoom(scene, id, eye, {
      ...place,
      height: models.resizedHeight(old, size.height, place.height),
    });
    if (transform === null) {
      throw new Error(`window "${id}" cannot keep its place: its group's placement is singular`);
    }
    commands.push({ type: 'node.patch', id, transform });
  }
  return commands;
}
