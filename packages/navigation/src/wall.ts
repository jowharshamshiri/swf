import type { Id, SceneCommand, SceneState, WallPoint, WorldRecord } from '@swf/core';
import { effectiveState } from '@swf/core';
import type { RoomPlace } from '@swf/interaction';
import type { Vec3 } from '@swf/math';
import type * as Lean from '@swf/models';
import { models } from '@swf/models';
import { TITLE_BAR_HEIGHT } from '@swf/presentation';
import type { CardMeasure, DrawnCard } from './magnetic.js';
import { cardAt, drawnCard } from './magnetic.js';
import { fittedWorld } from './world-size.js';

/**
 * The wall the world makes, cut open at its seam: every window shown, measured where it stands on
 * it. Places for windows are looked for on the wall, which has no end, never asking whether the
 * world is large enough to hold them there; {@link standing} then says how large the world has to
 * be. Nothing here touches a scene.
 */

/** A window's outline on the wall, its card with its title bar as the view draws it, in world units. */
export interface WallOutline {
  /** How far across its middle lies, to the right of straight ahead. */
  readonly across: number;
  /** How high its middle lies. */
  readonly height: number;
  /** Its width. */
  readonly width: number;
  /** Its height. */
  readonly down: number;
}

/** A window on the wall. */
export interface WallWindow {
  /** The window's ID. */
  readonly id: Id;
  /** Its outline. */
  readonly outline: WallOutline;
  /** How far out it stands along the floor, in world units. */
  readonly floor: number;
}

/** The wall of a scene, as a view draws its windows. */
export interface Wall {
  /** The scene. */
  readonly scene: SceneState;
  /** Where the camera stands. */
  readonly eye: Vec3;
  /** How the view draws the cards. */
  readonly measure: CardMeasure;
  /** The windows standing on it, in ID order. */
  readonly windows: readonly WallWindow[];
}

/** Where a window goes on the wall, and at what size. */
export interface WallPlace {
  /** Its outline there. */
  readonly outline: WallOutline;
  /** Its card's middle: below its outline's by half its title bar. */
  readonly card: WallPoint;
  /** How far out it stands along the floor, in world units. */
  readonly floor: number;
  /** Its bounds' width and height, in world units. */
  readonly bounds: readonly [number, number];
}

/** Where a window put in the room stands. */
export interface Standing {
  /** Its place in the room, once `commands` are done. */
  readonly place: RoomPlace;
  /** Its bounds' width and height, in world units. */
  readonly bounds: readonly [number, number];
  /**
   * What makes the world large enough to hold it there, to go before the window's own commands in
   * the same transaction: none when it is already.
   */
  readonly commands: readonly SceneCommand[];
}

const TURN = 2 * Math.PI;

/** How many ticks of the wall's models a world unit has: a billionth of a unit each. */
export const WALL_TICKS = 1e9;

/**
 * The world the models that take one are given for the wall: so large that nothing on it comes
 * round to the other side, and a power of two, so turning places into headings keeps them exact.
 */
const ENDLESS: Lean.WorldSize = Object.freeze({ width: 2 ** 16, height: 2 ** 16 });

/** Where a place of the room lies on the wall of `world`. */
export function onWall(world: WorldRecord, heading: number, height: number): WallPoint {
  const near = (value: number, middle: number, period: number) =>
    middle + models.wrap(value - middle, period);
  return {
    across: near((heading / TURN) * world.width, world.middle.across, world.width),
    height: near(height, world.middle.height, world.height),
  };
}

/** The place of the room a point of the wall is in `world`, `floor` units out. */
export function inRoom(world: WorldRecord, point: WallPoint, floor: number): RoomPlace {
  return Object.freeze({
    heading: models.wrap((point.across / world.width) * TURN, TURN),
    floor,
    height: models.wrap(point.height, world.height),
  });
}

/** A card, and how it is shown. */
type Drawn = Pick<DrawnCard, 'representation' | 'card'>;

/** How high a card's title bar is drawn, in world units: none for a card shown by its label. */
function barOf({ representation, card }: Drawn, measure: CardMeasure): number {
  return representation === 'label' ? 0 : (TITLE_BAR_HEIGHT * card.scale) / measure.heightScale;
}

/** How large a card is drawn with its title bar, in world units. */
function sizeOf(scene: SceneState, drawn: Drawn, measure: CardMeasure): [number, number] {
  return [
    (drawn.card.width / measure.across) * scene.world.width,
    drawn.card.height / measure.heightScale + barOf(drawn, measure),
  ];
}

/** Whether a window stands in the room by itself, active, with no window above it. */
function standsAlone(scene: SceneState, id: Id): boolean {
  const node = scene.nodes.get(id);
  if (node?.kind !== 'window' || node.status !== 'active') {
    return false;
  }
  for (let up = node.parentId; up !== null; up = scene.nodes.get(up)?.parentId ?? null) {
    if (scene.nodes.get(up)?.kind === 'window') {
      return false;
    }
  }
  return true;
}

/**
 * The wall of `scene` round `eye`, as `measure` draws its windows: every window shown that stands
 * by itself. Windows hidden, inside another window or with no placement are left out.
 */
export function wallOf(scene: SceneState, eye: Vec3, measure: CardMeasure): Wall {
  const windows: WallWindow[] = [];
  for (const { id } of scene.nodes) {
    if (!standsAlone(scene, id) || effectiveState(scene.nodes, id)?.visible !== true) {
      continue;
    }
    const drawn = drawnCard(scene, id, eye, measure);
    if (drawn === null) {
      continue;
    }
    const [width, down] = sizeOf(scene, drawn, measure);
    const middle = onWall(
      scene.world,
      drawn.place.heading,
      // The outline's middle: half a bar above the card's.
      drawn.place.height + barOf(drawn, measure) / 2,
    );
    windows.push({
      id,
      outline: { across: middle.across, height: middle.height, width, down },
      floor: drawn.place.floor,
    });
  }
  windows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return Object.freeze({ scene, eye, measure, windows: Object.freeze(windows) });
}

/** The wall with other windows on it, or these in place of its own. */
export function wallWith(wall: Wall, windows: readonly WallWindow[]): Wall {
  return Object.freeze({ ...wall, windows: Object.freeze([...windows]) });
}

/** The window `id` of the wall; undefined when it does not stand on it. */
export function windowOn(wall: Wall, id: Id): WallWindow | undefined {
  return wall.windows.find((each) => each.id === id);
}

/** A window of a size, as it is drawn `floor` units out. */
export interface WallCard {
  /** Its outline's width and height, in world units. */
  readonly size: readonly [number, number];
  /** Its title bar's height, in world units: none when it is shown by its label. */
  readonly bar: number;
  /** World units its card is drawn for each of its bounds', across and down. */
  readonly scale: readonly [number, number];
  /** It is shown by its label alone. */
  readonly label: boolean;
}

/**
 * How a window `bounds` in size is drawn `floor` units out. It is measured as the window `like`
 * is, whose group may scale it, or by its own size when `like` is null; null when `like` has no
 * placement.
 */
export function cardOn(
  wall: Wall,
  like: Id | null,
  bounds: readonly [number, number],
  floor: number,
): WallCard | null {
  const { scene, eye, measure } = wall;
  const drawn =
    like === null
      ? cardAt(measure, [1, 1], bounds, floor)
      : drawnCard(scene, like, eye, measure, { heading: 0, floor, height: 0 }, bounds);
  if (drawn === null) {
    return null;
  }
  return {
    size: sizeOf(scene, drawn, measure),
    bar: barOf(drawn, measure),
    scale: [
      (drawn.card.perUnit[0] / measure.across) * scene.world.width,
      drawn.card.perUnit[1] / measure.heightScale,
    ],
    label: drawn.representation === 'label',
  };
}

/** A window placed by its outline: its card's middle is half a bar below the outline's. */
export function placedBy(
  outline: WallOutline,
  bar: number,
  floor: number,
  bounds: readonly [number, number],
): WallPlace {
  return Object.freeze({
    outline: Object.freeze(outline),
    card: Object.freeze({ across: outline.across, height: outline.height - bar / 2 }),
    floor,
    bounds: Object.freeze([bounds[0], bounds[1]] as const),
  });
}

/** An outline in whole ticks, with `room` more on every side. */
export function ticksOf(outline: WallOutline, room = 0): Lean.WallRect {
  const at = (v: number) => BigInt(Math.round(v * WALL_TICKS));
  return {
    left: at(outline.across - outline.width / 2 - room),
    right: at(outline.across + outline.width / 2 + room),
    bottom: at(outline.height - outline.down / 2 - room),
    top: at(outline.height + outline.down / 2 + room),
  };
}

/** A length in whole ticks. */
export const inTicks = (length: number): bigint => BigInt(Math.round(length * WALL_TICKS));

/** The outline an outline in ticks is, `size` in size. */
export function fromTicks(rect: Lean.WallRect, size: readonly [number, number]): WallOutline {
  const middle = (a: bigint, b: bigint) => (Number(a) + Number(b)) / 2 / WALL_TICKS;
  return {
    across: middle(rect.left, rect.right),
    height: middle(rect.bottom, rect.top),
    width: size[0],
    down: size[1],
  };
}

/** The wall as the models that take a world see it: {@link endlessWorld} and each outline in it. */
export function footprintOf(outline: WallOutline): Lean.Footprint {
  return {
    heading: (outline.across / ENDLESS.width) * TURN,
    height: outline.height,
    across: outline.width,
    down: outline.down,
  };
}

/** How far across a heading of {@link endlessWorld} lies. */
export const acrossOf = (heading: number): number => (heading / TURN) * ENDLESS.width;

/** The world the models that take one are given for the wall. */
export const endlessWorld = (): Lean.WorldSize => ENDLESS;

/**
 * Where a window stands in the room at the place `put` of the wall: its place once the world is
 * large enough to hold it there with the others, `gap` free at the seam, and what makes it so.
 */
export function standing(wall: Wall, put: WallPlace, gap: number): Standing {
  const { world } = wall.scene;
  const { world: roomy, commands } = fittedWorld(
    world,
    wall.windows.map((each) => each.outline),
    gap,
    world.least,
    [put.outline],
  );
  return Object.freeze({
    place: inRoom(roomy, put.card, put.floor),
    bounds: put.bounds,
    commands,
  });
}
