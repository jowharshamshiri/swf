import type { Id, SceneCommand, SceneState } from '@swf/core';
import type { Transform3D, Vec3 } from '@swf/math';
import { mat4InvertAffine, mat4TransformPoint } from '@swf/math';
import type * as Lean from '@swf/models';
import { models } from '@swf/models';
import { placementOf, worldOrigin } from './placement.js';

/**
 * The room every window stands in, decided by the Lean model `Swf.Room`: a torus. The camera stands
 * on the room's centre line: a window's place is its heading round that line (radians, to the
 * right of straight ahead), its distance from it along the floor and its height in the world, in
 * world units. Headings wrap by a turn and heights by the world's height (the scene's `world`), by
 * one rule (`models.wrap`). Every window shares the one floor and height scale.
 */
export type RoomPlace = Lean.RoomPlace;

/** How near and far along the floor a window may stand, and the world's height, in world units. */
export type RoomLimits = Lean.RoomLimits;

/** How a pointer's motion moves a window along the floor: a pixel's distance and the wheel's pace. */
export type RoomPace = Lean.RoomPace;

/** How near and far along the floor a window may stand: 2 to 13.5 units out. */
export const ROOM_FLOOR: Readonly<Pick<RoomLimits, 'nearest' | 'farthest'>> = Object.freeze({
  nearest: 2,
  farthest: 13.5,
});

/** The room of a scene: its floor's limits (`ROOM_FLOOR`) and its world's height. Frozen. */
export function roomLimitsOf(scene: SceneState): RoomLimits {
  return Object.freeze({ ...ROOM_FLOOR, height: scene.world.height });
}

/**
 * How a pointer moves a window along the floor in the room: Shift held, a pixel up or down is
 * 1/27 of a unit along the floor; the wheel moves it along the floor by a factor of e^(0.0012) a
 * pixel it scrolls. Up and down without Shift, it moves with the pointer, at the view's rows a unit
 * of height.
 */
export const ROOM_PACE: RoomPace = Object.freeze({
  floorPerPixel: 1 / 27,
  floorPerWheel: 0.0012,
});

/**
 * Where a window stands in the room round the centre line through `eye` (where the camera is),
 * kept inside the room: its height is its own in the world, whatever the camera's. Throws
 * {@link @swf/core!SwfFailure} (`UNKNOWN_ENTITY`) when there is no such node.
 */
export function roomPlaceOf(scene: SceneState, nodeId: Id, eye: Vec3): RoomPlace {
  const [x, y, z] = worldOrigin(placementOf(scene, nodeId));
  return models.placeOf(roomLimitsOf(scene), x - eye[0], y, z - eye[2]);
}

/**
 * The camera's height in the world of `scene`, as its position says, wrapped by the world's
 * height: the height its view's middle row shows.
 */
export function cameraHeightOf(scene: SceneState, position: Vec3): number {
  return models.wrap(position[1], scene.world.height);
}

/**
 * The local transform that stands a window at `place` in the room round the centre line through
 * `eye`, its own rotation and scale kept; null when its parent's placement cannot be inverted.
 * Throws {@link @swf/core!SwfFailure} (`UNKNOWN_ENTITY`) when there is no such node.
 */
export function standingInRoom(
  scene: SceneState,
  nodeId: Id,
  eye: Vec3,
  place: RoomPlace,
): Transform3D | null {
  const placement = placementOf(scene, nodeId);
  const toParent = mat4InvertAffine(placement.parentWorld);
  if (toParent === null) {
    return null;
  }
  const { x, y, z } = models.pointOf(place);
  const position = mat4TransformPoint(toParent, [eye[0] + x, y, eye[2] + z]);
  return { ...placement.local, position };
}

/**
 * The patches that stand window `nodeId` at `place` in the room round the centre line through
 * `eye`, and move every window of `others` as one shape with it (`moveTogether`): each turned round
 * the camera and raised as it is, and moved along the floor by the same distance, which stops where
 * the first of them reaches a wall. With no others it stands at `place` itself. Null when a
 * window's parent's placement cannot be inverted. Throws {@link @swf/core!SwfFailure}
 * (`UNKNOWN_ENTITY`) when a window named is not in the scene.
 */
export function standTogether(
  scene: SceneState,
  nodeId: Id,
  others: readonly Id[],
  eye: Vec3,
  place: RoomPlace,
): SceneCommand[] | null {
  const ids = [nodeId, ...others.filter((id) => id !== nodeId)];
  const places =
    ids.length === 1
      ? [place]
      : models.moveTogether(
          roomLimitsOf(scene),
          ids.map((id) => roomPlaceOf(scene, id, eye)),
          roomPlaceOf(scene, nodeId, eye),
          place,
        );
  const commands: SceneCommand[] = [];
  for (const [i, id] of ids.entries()) {
    const at = places[i];
    const transform = at === undefined ? null : standingInRoom(scene, id, eye, at);
    if (transform === null) {
      return null;
    }
    commands.push({ type: 'node.patch', id, transform });
  }
  return commands;
}

/** What {@link RoomMotion} reads of a pointer: where it is and whether Shift is held. */
export interface RoomPointer {
  /** Across the view, in CSS pixels. */
  readonly x: number;
  /** Down the view, in CSS pixels. */
  readonly y: number;
  /** The modifier keys held. */
  readonly modifiers: {
    /** Shift is held: the motion moves the window along the floor. */
    readonly shift: boolean;
  };
}

/**
 * A pointer's motion of a window round the room: where each pointer position and each turn of the
 * wheel puts it ({@link models.dragStep}, {@link models.wheelOnFloor}). The motion runs from where
 * the window stood and the pointer was when it began; pressing or letting go of Shift, or a turn of
 * the wheel, starts it afresh from where the window stands and the pointer was last, so no motion
 * is lost or counted twice. A host or gesture says which proposed place it took with
 * {@link RoomMotion.accept}: a place it refused leaves the window where it stood.
 */
export class RoomMotion {
  readonly #limits: RoomLimits;
  #start: RoomPlace;
  #from: readonly [number, number];
  #at: readonly [number, number];
  #alongFloor: boolean;
  #place: RoomPlace;

  /** A motion of a window standing at `place` in a room `limits`, the pointer pressed at `down`. */
  constructor(place: RoomPlace, down: RoomPointer, limits: RoomLimits) {
    this.#limits = limits;
    this.#start = place;
    this.#place = place;
    this.#from = [down.x, down.y];
    this.#at = this.#from;
    this.#alongFloor = down.modifiers.shift;
  }

  /** Where the window stands: the place last accepted. */
  get place(): RoomPlace {
    return this.#place;
  }

  /**
   * Where the pointer at `pointer` puts the window, in a view where a whole turn spans `across`
   * CSS pixels, and `perUnit` CSS pixels down for each world unit of height.
   */
  moved(pointer: RoomPointer, across: number, perUnit: number): RoomPlace {
    if (pointer.modifiers.shift !== this.#alongFloor) {
      // Shift pressed or let go: the motion since the pointer was last seen is the other kind.
      this.#restart();
      this.#alongFloor = pointer.modifiers.shift;
    }
    this.#at = [pointer.x, pointer.y];
    return models.dragStep(this.#limits, ROOM_PACE, {
      start: this.#start,
      dx: pointer.x - this.#from[0],
      dy: pointer.y - this.#from[1],
      across,
      perUnit,
      alongFloor: this.#alongFloor,
    });
  }

  /**
   * Where a turn of the wheel by `deltaY` pixels puts the window; the motion then carries on from
   * there, once the place is accepted, and from where the pointer was.
   */
  wheeled(deltaY: number): RoomPlace {
    return models.wheelOnFloor(this.#limits, ROOM_PACE, this.#place, deltaY);
  }

  /** The window now stands at `place`, which the motion proposed. */
  accept(place: RoomPlace): void {
    this.#place = place;
  }

  /** Starts the motion afresh from where the window stands and the pointer was last. */
  restart(): void {
    this.#restart();
  }

  #restart(): void {
    this.#start = this.#place;
    this.#from = this.#at;
  }
}
