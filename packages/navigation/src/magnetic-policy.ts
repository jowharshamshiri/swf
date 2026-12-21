import type { CancelReason, Id, SceneCommand, SceneState, SwfError } from '@swf/core';
import type {
  ClaimContext,
  GestureClaim,
  GestureFinish,
  GestureHandler,
  GestureSession,
  InteractionPolicy,
  Modifiers,
  PickCandidate,
  PointerIntent,
  ResizeEdge,
  RoomPlace,
  WheelIntent,
} from '@swf/interaction';
import {
  eyeOf,
  INTERACTION_API_VERSION,
  RoomMotion,
  roomLimitsOf,
  roomPlaceOf,
  standingInRoom,
  standTogether,
  wheelTurn,
  windowMovePolicy,
  windowResizePolicy,
} from '@swf/interaction';
import type { Vec3 } from '@swf/math';
import { models } from '@swf/models';
import type { SnapSettings } from './features.js';
import type { CardMeasure, Snap, SnapBox, SnappedPlace, SnapSide } from './magnetic.js';
import {
  boxOf,
  drawnCard,
  NO_SNAP,
  resolveSnap,
  snapNeighbours,
  snappedPlace,
  spacedPlace,
  unionBox,
} from './magnetic.js';

/**
 * Moving a window with magnetic positioning: the same presses as the framework's own window move
 * start it, and it moves the window round the room the same way (across turns it, up and down
 * raise and lower it, Shift moves it along the floor, and so does the wheel), but each place
 * proposed is snapped first, measured on the outlines the view draws. The snapped place is
 * previewed (so the snap can be seen, and undone by moving on or cancelling) and the last one is
 * committed once, when the pointer is released.
 */
export const MAGNETIC_POLICY_ID = 'swf.navigation.magnetic-move/1';

/**
 * Resizing a window with magnetic positioning: the same presses as the framework's own resize start
 * it, and it resizes the window the same way, about its centre, but an edge it drags that comes
 * within reach of a neighbour's snaps to it, that edge alone moving. Previewed as it goes and
 * committed once, when the pointer is released.
 */
export const MAGNETIC_RESIZE_POLICY_ID = 'swf.navigation.magnetic-resize/1';

/**
 * The key that drags a window freely, with no snap, as Figma's is: Ctrl, or ⌘ (Command) on a
 * Mac, which a Mac's pages report as Meta. It is read at every sample, so it frees a drag and lets
 * it snap again as it is pressed and let go mid-drag. Alt is not it: Alt is the takeover key, which
 * takes a window by its content, and openbox takes Alt with a drag for its own window moves, GNOME
 * Super.
 */
export function isFreeKey(modifiers: Modifiers): boolean {
  return modifiers.ctrl || modifiers.meta;
}

/** What a running snapping move or resize reports, as it goes: which window, and the snap in force. */
export interface SnapReport {
  readonly gestureId: string;
  readonly nodeId: Id;
  readonly snap: Snap;
}

export interface MagneticOptions {
  /** The settings now: read at every proposal, so a change applies to the next move. */
  readonly settings: () => SnapSettings;
  /** The rings round the camera now, nearest first, in world units along the floor. */
  readonly rings: () => readonly number[];
  /** How the view draws its cards now, to measure windows by. */
  readonly measure: () => CardMeasure;
  /** Hears each preview's snap. */
  readonly report: (report: SnapReport) => void;
}

const reasonOf = (error: SwfError): CancelReason =>
  error.code === 'CONSTRAINT_REJECTED' || error.code === 'LOCKED'
    ? 'constraint-rejected'
    : 'commit-rejected';

/**
 * Whether a drag that pressed at `down` is still within reach of where it pressed: a window picked
 * up does not snap until the pointer has left that reach once, so picking up a window that already
 * stands near another does not make it jump before it is moved.
 */
function withinPickUp(down: PointerIntent, pointer: PointerIntent, reach: number): boolean {
  return Math.hypot(pointer.x - down.x, pointer.y - down.y) <= reach;
}

class MagneticMove implements GestureHandler {
  readonly #session: GestureSession;
  readonly #options: MagneticOptions;
  readonly #nodeId: Id;
  /** The windows moving as one with it, its group's or its selection's, as they were when taken. */
  readonly #with: readonly Id[];
  readonly #eye: Vec3;
  readonly #down: PointerIntent;
  readonly #neighbours: readonly SnapBox[];
  /** The pointer's motion of the window: where it is shown, before its snap. */
  readonly #motion: RoomMotion;
  #last: SceneCommand[] | null = null;
  /** Where the last preview shows the window, and the snap that put it there. */
  #shown: SnappedPlace | null = null;
  /** The free key at the last sample. */
  #free: boolean;
  /** The window has been moved past the reach of where it was picked up. */
  #moved = false;
  /** Its distance along the floor where it was picked up. */
  readonly #floor: number;

  constructor(
    session: GestureSession,
    options: MagneticOptions,
    target: PickCandidate,
    down: PointerIntent,
  ) {
    this.#session = session;
    this.#options = options;
    this.#nodeId = target.nodeId;
    this.#with = session.movesWith(target.nodeId);
    this.#down = down;
    this.#free = isFreeKey(down.modifiers);
    const scene = session.scene();
    this.#eye = eyeOf(session.view());
    const from = roomPlaceOf(scene, target.nodeId, this.#eye);
    this.#floor = from.floor;
    this.#motion = new RoomMotion(from, down, roomLimitsOf(scene));
    this.#neighbours = snapNeighbours(
      scene,
      target.nodeId,
      this.#eye,
      options.measure(),
      this.#with,
    );
  }

  update(pointers: readonly PointerIntent[]): void {
    const pointer = pointers[0];
    if (pointer === undefined) {
      return;
    }
    this.#free = isFreeKey(pointer.modifiers);
    if (!withinPickUp(this.#down, pointer, this.#options.settings().reach)) {
      this.#moved = true;
    }
    const projection = this.#session.projection();
    const view = this.#session.view();
    this.#propose(
      this.#motion.moved(
        pointer,
        projection.periods(view).across,
        projection.periods(view).heightScale,
      ),
    );
  }

  wheel(intent: WheelIntent): boolean {
    this.#free = isFreeKey(intent.modifiers);
    this.#moved = true;
    this.#propose(this.#motion.wheeled(wheelTurn(intent)));
    this.#motion.restart();
    return true;
  }

  finish(): GestureFinish {
    if (this.#last === null || this.#shown === null) {
      return { outcome: 'unchanged' };
    }
    // Dropped: kept clear of the windows near it on the floor.
    let commands = this.#last;
    const spaced = spacedPlace(
      this.#shown.place,
      this.#shown.snap,
      this.#neighbours,
      this.#options.settings(),
      roomLimitsOf(this.#session.scene()),
    );
    if (spaced.place !== this.#shown.place) {
      const spacedCommands = standTogether(
        this.#session.scene(),
        this.#nodeId,
        this.#with,
        this.#eye,
        spaced.place,
      );
      if (spacedCommands !== null) {
        commands = spacedCommands;
        this.#options.report({
          gestureId: this.#session.gestureId,
          nodeId: this.#nodeId,
          snap: spaced.snap,
        });
      }
    }
    const result = this.#session.commit(commands);
    return result.status === 'committed'
      ? { outcome: 'committed', transactionId: result.transactionId }
      : { outcome: 'cancelled', reason: reasonOf(result.error), error: result.error };
  }

  cancel(): void {
    // Everything this gesture changed is in its preview.
  }

  /**
   * The outline that snaps with the window at `place`: its own, or, with windows moving as one with
   * it, the one round all of theirs where moving together puts them.
   */
  #outline(scene: SceneState, place: RoomPlace, measure: CardMeasure): SnapBox | null {
    const own = boxOf(scene, this.#nodeId, this.#eye, measure, place);
    if (own === null || this.#with.length === 0) {
      return own;
    }
    const places = models.moveTogether(
      roomLimitsOf(scene),
      this.#with.map((id) => roomPlaceOf(scene, id, this.#eye)),
      roomPlaceOf(scene, this.#nodeId, this.#eye),
      place,
    );
    const boxes = [own];
    for (const [i, id] of this.#with.entries()) {
      const box = boxOf(scene, id, this.#eye, measure, places[i]);
      if (box !== null) {
        boxes.push(box);
      }
    }
    return unionBox(boxes, scene.world.height);
  }

  #propose(place: RoomPlace): void {
    const scene = this.#session.scene();
    const measure = this.#options.measure();
    const box = this.#outline(scene, place, measure);
    const settings = this.#options.settings();
    const limits = roomLimitsOf(scene);
    const snap =
      box === null
        ? NO_SNAP
        : resolveSnap(
            box,
            this.#neighbours,
            settings,
            this.#options.rings(),
            limits.height,
            measure,
            {
              // Rings only once the gesture has taken the window nearer or farther.
              grip: { kind: 'move', outward: place.floor !== this.#floor },
              free: this.#free || !this.#moved,
            },
          );
    const shown = snap.constraints.length === 0 ? place : snappedPlace(place, snap, limits);
    const commands = standTogether(scene, this.#nodeId, this.#with, this.#eye, shown);
    if (commands === null) {
      return;
    }
    // A rejected proposal (a constraint said no) leaves the last valid one in place.
    if (this.#session.preview(commands).status === 'previewed') {
      this.#last = commands;
      this.#shown = { place: shown, snap };
      this.#motion.accept(place);
      this.#options.report({ gestureId: this.#session.gestureId, nodeId: this.#nodeId, snap });
    }
  }
}

/** The edges of a window's outline a resize band's edge or corner drags. */
function sidesOf(edge: ResizeEdge): SnapSide[] {
  const sides: SnapSide[] = [];
  if (edge.includes('n')) {
    sides.push('top');
  } else if (edge.includes('s')) {
    sides.push('bottom');
  }
  if (edge.includes('e')) {
    sides.push('right');
  } else if (edge.includes('w')) {
    sides.push('left');
  }
  return sides;
}

/**
 * Resizes a window from an edge or corner as the framework's resize does (`windowResizePolicy`):
 * about its centre, both sides across, or both up and down, growing by the pointer's motion in the
 * card's pixels a unit, no side under `minSize`. Then a dragged edge within reach of a neighbour's
 * snaps to it: that edge alone moves, the window's width or height taking the difference and its
 * centre half of it, so the edge opposite stays where the pointer put it. A snap that would take a
 * side under `minSize` is not taken.
 */
class MagneticResize implements GestureHandler {
  readonly #session: GestureSession;
  readonly #options: MagneticOptions;
  readonly #nodeId: Id;
  readonly #edge: ResizeEdge;
  readonly #sides: readonly SnapSide[];
  readonly #down: PointerIntent;
  readonly #pixelsPerUnit: readonly [number, number];
  readonly #bounds: readonly [number, number, number];
  readonly #eye: Vec3;
  readonly #place: RoomPlace;
  readonly #neighbours: readonly SnapBox[];
  #last: SceneCommand[] | null = null;
  #moved = false;

  constructor(
    session: GestureSession,
    options: MagneticOptions,
    target: PickCandidate,
    edge: ResizeEdge,
    down: PointerIntent,
  ) {
    this.#session = session;
    this.#options = options;
    this.#nodeId = target.nodeId;
    this.#edge = edge;
    this.#sides = sidesOf(edge);
    this.#down = down;
    this.#pixelsPerUnit = target.pixelsPerUnit;
    const scene = session.scene();
    const node = scene.nodes.get(target.nodeId);
    if (node === undefined) {
      throw new Error(`node "${target.nodeId}" vanished before its resize began`);
    }
    this.#bounds = [node.bounds[0], node.bounds[1], node.bounds[2]];
    this.#eye = eyeOf(session.view());
    this.#place = roomPlaceOf(scene, target.nodeId, this.#eye);
    this.#neighbours = snapNeighbours(scene, target.nodeId, this.#eye, options.measure());
  }

  update(pointers: readonly PointerIntent[]): void {
    const pointer = pointers[0];
    if (pointer === undefined) {
      return;
    }
    const settings = this.#options.settings();
    if (!withinPickUp(this.#down, pointer, settings.reach)) {
      this.#moved = true;
    }
    // As the framework's resize: about the centre, by the pointer's motion.
    const dx = (pointer.x - this.#down.x) / this.#pixelsPerUnit[0];
    const dy = (this.#down.y - pointer.y) / this.#pixelsPerUnit[1];
    const min = this.#session.settings.minSize;
    const [w, h, d] = this.#bounds;
    const east = this.#edge.includes('e') ? 1 : this.#edge.includes('w') ? -1 : 0;
    const north = this.#edge.includes('n') ? 1 : this.#edge.includes('s') ? -1 : 0;
    const width = east === 0 ? w : Math.max(min, w + 2 * east * dx);
    const height = north === 0 ? h : Math.max(min, h + 2 * north * dy);
    const scene = this.#session.scene();
    const measure = this.#options.measure();
    const limits = roomLimitsOf(scene);
    const box = boxOf(scene, this.#nodeId, this.#eye, measure, this.#place, [width, height]);
    const drawn = drawnCard(scene, this.#nodeId, this.#eye, measure, this.#place, [width, height]);
    let snap =
      box === null || drawn === null || drawn.representation === 'label'
        ? NO_SNAP
        : resolveSnap(box, this.#neighbours, settings, [], limits.height, measure, {
            grip: { kind: 'resize', sides: this.#sides },
            free: isFreeKey(pointer.modifiers) || !this.#moved,
          });
    let bounds: [number, number, number] = [width, height, d];
    let place = this.#place;
    if (snap.constraints.length > 0 && drawn !== null) {
      // The dragged edge moves by the snap: right and top outwards as it is positive, left and
      // bottom inwards; the centre moves half as far.
      const grow = {
        across: this.#sides.includes('right') ? snap.heading : -snap.heading,
        down: this.#sides.includes('top') ? snap.height : -snap.height,
      };
      const [perX, perY] = drawn.card.perUnit;
      const snapped: [number, number, number] = [
        width + (grow.across * measure.across) / (2 * Math.PI) / perX,
        height + (grow.down * measure.heightScale) / perY,
        d,
      ];
      if (snapped[0] >= min && snapped[1] >= min) {
        bounds = snapped;
        place = models.keepInRoom(limits, {
          heading: this.#place.heading + snap.heading / 2,
          floor: this.#place.floor,
          height: this.#place.height + snap.height / 2,
        });
      } else {
        snap = NO_SNAP;
      }
    }
    // A snap that moved the centre stands the window there; one that cannot be stood is not taken.
    const transform =
      place === this.#place ? null : standingInRoom(scene, this.#nodeId, this.#eye, place);
    if (place !== this.#place && transform === null) {
      return;
    }
    const commands: SceneCommand[] = [
      transform === null
        ? { type: 'node.patch', id: this.#nodeId, bounds }
        : { type: 'node.patch', id: this.#nodeId, bounds, transform },
    ];
    if (this.#session.preview(commands).status === 'previewed') {
      this.#last = commands;
      this.#options.report({ gestureId: this.#session.gestureId, nodeId: this.#nodeId, snap });
    }
  }

  finish(): GestureFinish {
    if (this.#last === null) {
      return { outcome: 'unchanged' };
    }
    const result = this.#session.commit(this.#last);
    return result.status === 'committed'
      ? { outcome: 'committed', transactionId: result.transactionId }
      : { outcome: 'cancelled', reason: reasonOf(result.error), error: result.error };
  }

  cancel(): void {
    // Everything this gesture changed is in its preview.
  }
}

/**
 * The magnetic move, as an interaction policy above the framework's window move: it claims exactly
 * the presses that one would, so with it registered every window move snaps, and without it none
 * does.
 */
export function magneticMovePolicy(options: MagneticOptions): InteractionPolicy {
  return Object.freeze({
    id: MAGNETIC_POLICY_ID,
    apiVersion: INTERACTION_API_VERSION,
    priority: windowMovePolicy.priority + 1,
    operations: Object.freeze(['node.move']),
    claim(context: ClaimContext): GestureClaim | null {
      const move = windowMovePolicy.claim(context);
      const down = context.pointers[0];
      if (move === null || context.pick.kind !== 'hit' || down === undefined) {
        return null;
      }
      const target = context.pick.target;
      return {
        kind: 'drag',
        pointers: 1,
        operation: 'node.move',
        nodeId: target.nodeId,
        begin: (session) => new MagneticMove(session, options, target, down),
      };
    },
  });
}

/**
 * The magnetic resize, as an interaction policy above the framework's window resize: it claims
 * exactly the presses that one would, so with it registered every resize snaps its dragged edges,
 * and without it none does.
 */
export function magneticResizePolicy(options: MagneticOptions): InteractionPolicy {
  return Object.freeze({
    id: MAGNETIC_RESIZE_POLICY_ID,
    apiVersion: INTERACTION_API_VERSION,
    priority: windowResizePolicy.priority + 1,
    operations: Object.freeze(['node.resize']),
    claim(context: ClaimContext): GestureClaim | null {
      const resize = windowResizePolicy.claim(context);
      const down = context.pointers[0];
      if (resize === null || context.pick.kind !== 'hit' || down === undefined) {
        return null;
      }
      const target = context.pick.target;
      const edge = target.edge;
      if (edge === null) {
        return null;
      }
      return {
        kind: 'drag',
        pointers: 1,
        operation: 'node.resize',
        nodeId: target.nodeId,
        begin: (session) => new MagneticResize(session, options, target, edge, down),
      };
    },
  });
}
