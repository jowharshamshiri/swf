import type { Id, SceneState } from '@swf/core';
import { effectiveState, worldMatrix } from '@swf/core';
import type { RoomLimits, RoomPlace } from '@swf/interaction';
import { roomPlaceOf } from '@swf/interaction';
import type { Vec3 } from '@swf/math';
import type * as Lean from '@swf/models';
import { models } from '@swf/models';
import type { CardReading, Representation, WindowCard } from '@swf/presentation';
import { windowCard } from '@swf/presentation';
import { torusUnit } from '@swf/projections';
import type { DepthBands, SnapSettings } from './features.js';
import { SNAP_SPACING } from './features.js';
import { representationAt } from './semantic-depth.js';

/**
 * Magnetic positioning, worked out around the camera. Windows in a panorama stand around the
 * viewer, so where a window is means its heading seen from the camera, its height in the world and
 * how far away it is; headings wrap by a turn and heights by the world's height. A window being moved snaps, within the thresholds, to the windows beside it:
 * - an edge within the snap distance of a neighbour's facing edge (short of it or over it) goes
 *   to that edge, leaving the padding between them, so windows that nearly touch or slightly
 *   overlap end side by side with the gap: the linear threshold, in world units at the moving
 *   window's distance;
 * - its centre's heading or height to a neighbour's, or its heading to a spoke round the camera
 *   (every so many degrees): the angular threshold, in degrees (for heights, the angle at the
 *   window's distance);
 * - its distance from the camera along the floor to a ring ({@link SNAP_RINGS}): the ring threshold, in world units.
 * Each axis (across, down, out) takes the nearest snap on it; at the same distance edges win over
 * line-ups, line-ups over the spokes and the rings, and then the first neighbour. Only neighbours side by side with the window
 * snap: those whose distance from the camera is within a quarter of its own; farther ones lie
 * behind it. The snap is decided by the Lean model `Swf.AppSnap` (models/Swf/AppSnap.lean),
 * where it is proved to be the nearest within reach; this module measures where the windows stand
 * in the room and the angles their cards span, and moves the window round the camera, up or down
 * and along the floor by the snap, inside the room. A window the snap put on a spoke is kept clear
 * of the windows near it on the floor when it is dropped ({@link spacedPlace}, decided by
 * `Swf.AppSpacing`).
 * Nothing here touches a scene.
 */

/** A window as snapping sees it: where it stands in the room, and the angles its card spans. */
export interface SnapBox {
  /** The window's ID. */
  readonly id: Id;
  /** Its name. */
  readonly label: string;
  /** Where it stands in the room. */
  readonly place: RoomPlace;
  /** Half the angle its card spans across, in radians, as the view draws it. */
  readonly halfWidth: number;
  /** Half the height its card spans up and down, in world units of height, as the view draws it. */
  readonly halfHeight: number;
}

/**
 * How the view a window is snapped in draws its cards: its size in CSS pixels, its field of view in
 * degrees, the pixels a whole turn spans across it and the pixels it draws a world unit of height,
 * and semantic depth's bands when the view represents windows by distance (null when it shows
 * every window in full).
 */
export interface CardMeasure {
  /** The view's field of view, the lens, in degrees. */
  readonly horizontal: number;
  /** The CSS pixels a whole turn spans across the view: the world's width, drawn at its lens. */
  readonly across: number;
  /** The CSS pixels the view draws down a world unit of height. */
  readonly heightScale: number;
  /** Semantic depth's bands, or null when every window is shown in full. */
  readonly depth: DepthBands | null;
  /** The host's reading (as `cardScale` takes it). */
  readonly reading: CardReading;
}

/** A snap in force: what the moving window lines up with. */
export type SnapConstraint =
  | {
      /** An edge against a neighbour's. */
      readonly kind: 'edge';
      /** The moving window's edge that snapped. */
      readonly side: 'left' | 'right' | 'top' | 'bottom';
      /** The neighbour's ID. */
      readonly neighbourId: Id;
      /** The neighbour's name. */
      readonly neighbourLabel: string;
    }
  | {
      /** Its centre lined up with a neighbour's. */
      readonly kind: 'align';
      /** Which way: in heading or in height. */
      readonly axis: 'heading' | 'height';
      /** The neighbour's ID. */
      readonly neighbourId: Id;
      /** The neighbour's name. */
      readonly neighbourLabel: string;
    }
  | {
      /** Its heading on a spoke round the camera. */
      readonly kind: 'spoke';
      /** The spoke, in degrees right of straight ahead. */
      readonly degrees: number;
    }
  | {
      /** Its distance on a ring round the camera. */
      readonly kind: 'ring';
      /** The ring, in world units from the camera. */
      readonly distance: number;
    };

/** The snap for a proposed place: how far to turn the window, in radians, and move it, and why. */
export interface Snap {
  /** To the right about the camera's vertical. */
  readonly heading: number;
  /** Up the world, in world units. */
  readonly height: number;
  /** Away from the camera, in world units. */
  readonly distance: number;
  /** What it lines up with. */
  readonly constraints: readonly SnapConstraint[];
}

/** No snap: nothing moves, nothing lines up. */
export const NO_SNAP: Snap = Object.freeze({
  heading: 0,
  height: 0,
  distance: 0,
  constraints: Object.freeze([]),
});

/** A box as the snap model sees it: its heading, height and floor distance, and its card's extent. */
function seen(box: SnapBox): Lean.SnapSeen {
  return {
    heading: box.place.heading,
    height: box.place.height,
    distance: box.place.floor,
    halfWidth: box.halfWidth,
    halfHeight: box.halfHeight,
  };
}

/**
 * The snap for a window proposed at `moving`, among `neighbours` (in a stable order: ties go to
 * the first) and the `rings` (distances along the floor, in world units), in a world `world` units
 * high. Throws a RangeError when a number it weighs is not finite.
 */
export function resolveSnap(
  moving: SnapBox,
  neighbours: readonly SnapBox[],
  settings: SnapSettings,
  rings: readonly number[],
  world: number,
): Snap {
  const m = seen(moving);
  const outcome = models.snapResolve(
    moving.id,
    m,
    neighbours.map((neighbour) => ({ id: neighbour.id, seen: seen(neighbour) })),
    {
      linear: settings.linear,
      angular: settings.angular,
      padding: settings.padding,
      spoke: settings.spoke,
      ring: settings.ring,
    },
    [...rings],
    world,
  );
  switch (outcome.kind) {
    case 'invalid':
      throw new RangeError(`magnetic positioning weighs finite numbers; ${outcome.field} is not`);
    case 'unsnapped':
      return NO_SNAP;
    case 'snapped': {
      const constraintOf = (candidate: Lean.SnapCandidate): SnapConstraint => {
        const c = candidate.constraint;
        if (c.kind === 'spoke') {
          return Object.freeze({
            kind: 'spoke',
            degrees: ((m.heading + candidate.delta) * 180) / Math.PI,
          });
        }
        if (c.kind === 'ring') {
          const ring = rings[Number(c.ring)];
          if (ring === undefined) {
            throw new Error(`the snap names ring ${String(c.ring)}, which is not given`);
          }
          return Object.freeze({ kind: 'ring', distance: ring });
        }
        const neighbour = neighbours[Number(c.neighbour)];
        if (neighbour === undefined) {
          throw new Error(`the snap names neighbour ${String(c.neighbour)}, which is not given`);
        }
        const named = { neighbourId: neighbour.id, neighbourLabel: neighbour.label };
        return Object.freeze(
          c.kind === 'edge'
            ? { kind: 'edge', side: c.side.kind, ...named }
            : { kind: 'align', axis: c.line.kind, ...named },
        );
      };
      const chosen = [outcome.across, outcome.down, outcome.out].filter(
        (c): c is Lean.SnapCandidate => c !== null,
      );
      return Object.freeze({
        heading: outcome.across?.delta ?? 0,
        height: outcome.down?.delta ?? 0,
        distance: outcome.out?.delta ?? 0,
        constraints: Object.freeze(chosen.map(constraintOf)),
      });
    }
  }
}

/**
 * Where a window proposed at `place` stands once a snap has turned it round the camera, raised or
 * lowered it by the snap's height, and moved it along the floor by the snap's distance; inside the
 * room `limits`.
 */
export function snappedPlace(place: RoomPlace, snap: Snap, limits: RoomLimits): RoomPlace {
  return models.keepInRoom(limits, {
    heading: place.heading + snap.heading,
    floor: place.floor + snap.distance,
    height: place.height + snap.height,
  });
}

/** Where a snapped window stands, and the snap that put it there. */
export interface SnappedPlace {
  /** Where it stands, inside the room. */
  readonly place: RoomPlace;
  /** The snap in force there: what it lines up with, the spoke it ends on included. */
  readonly snap: Snap;
}

/**
 * Where a window dropped at `snapped`, the place `snap` gave it, stands kept clear of `others`:
 * when the snap put it on a spoke and another window stands nearer than {@link SNAP_SPACING} to it
 * along the floor, it goes on to the first clear spoke of the ones beside, tried left and right in
 * turn, or stays where its snap put it when none is clear (`Swf.AppSpacing`). The snap given back
 * says the spoke it ends on. A move applies it when it ends, not while it goes, so a window being
 * dragged never hops away from the pointer.
 */
export function spacedPlace(
  snapped: RoomPlace,
  snap: Snap,
  others: readonly SnapBox[],
  settings: SnapSettings,
  limits: RoomLimits,
): SnappedPlace {
  if (!(settings.spoke > 0) || !snap.constraints.some((c) => c.kind === 'spoke')) {
    return { place: snapped, snap };
  }
  const heading = models.spacedHeading(
    SNAP_SPACING,
    (settings.spoke * Math.PI) / 180,
    others.map((o) => ({
      x: o.place.floor * Math.sin(o.place.heading),
      z: -o.place.floor * Math.cos(o.place.heading),
    })),
    snapped.floor,
    snapped.heading,
  );
  if (heading === snapped.heading) {
    return { place: snapped, snap };
  }
  const turned = heading - snapped.heading;
  return {
    place: models.keepInRoom(limits, { ...snapped, heading }),
    snap: Object.freeze({
      ...snap,
      heading: snap.heading + turned,
      constraints: Object.freeze(
        snap.constraints.map((c) =>
          c.kind === 'spoke'
            ? Object.freeze({ ...c, degrees: c.degrees + (turned * 180) / Math.PI })
            : c,
        ),
      ),
    }),
  };
}

/**
 * How a viewport draws its cards: its torus panorama's field of view, and the pixels a whole turn
 * and a world unit span on it (`torusUnit`, read at the host's `reading`), with semantic depth's
 * `depth` bands when it represents windows by distance. None of it depends on the view's size: a
 * larger view shows more of the world, drawn at the same scale. Throws an Error for a viewport that
 * is not there or not shown by the torus panorama.
 */
export function cardMeasureOf(
  scene: SceneState,
  viewportId: Id,
  depth: DepthBands | null,
  reading: CardReading,
): CardMeasure {
  const viewport = scene.viewports.get(viewportId);
  const config = viewport?.projection.config as Readonly<Record<string, unknown>> | undefined;
  const horizontal = config?.['horizontal'];
  if (viewport?.projection.id !== 'torus/1' || typeof horizontal !== 'number') {
    throw new Error(`viewport "${viewportId}" is not shown by the torus panorama`);
  }
  return cardMeasureAt(scene, horizontal, depth, reading);
}

/**
 * How a view shows the cards of `scene` through the torus panorama `horizontal` degrees across, as
 * {@link cardMeasureOf} says.
 */
export function cardMeasureAt(
  scene: SceneState,
  horizontal: number,
  depth: DepthBands | null,
  reading: CardReading,
): CardMeasure {
  const unit = torusUnit(horizontal, reading.fieldOfView);
  return Object.freeze({
    horizontal,
    across: scene.world.width * unit,
    heightScale: unit,
    depth,
    reading,
  });
}

/**
 * The windows a moving one may snap to, in ID order: every other window shown in the scene, not
 * the moving window's own descendants, each measured as `measure` draws it round `eye`.
 */
export function snapNeighbours(
  scene: SceneState,
  movingId: Id,
  eye: Vec3,
  measure: CardMeasure,
): SnapBox[] {
  const boxes: SnapBox[] = [];
  const nodes = [...scene.nodes.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const node of nodes) {
    const id = node.id;
    if (
      id === movingId ||
      node.kind !== 'window' ||
      node.status !== 'active' ||
      effectiveState(scene.nodes, id)?.visible !== true ||
      descends(scene, id, movingId)
    ) {
      continue;
    }
    const box = boxOf(scene, id, eye, measure);
    if (box !== null) {
      boxes.push(box);
    }
  }
  return boxes;
}

/** A window's card as a view draws it where it stands: its place, how it is represented and its card. */
export interface DrawnCard {
  /** Where the window stands in the room. */
  readonly place: RoomPlace;
  /** How the view represents it there. */
  readonly representation: Representation;
  /** Its card there, in CSS pixels. */
  readonly card: WindowCard;
}

/**
 * A window's card round `eye` as `measure` draws it at `place` (where it stands, when not given)
 * and at `bounds` (its own width and height, when not given), represented by semantic depth's bands
 * by its apparent distance when the view represents windows by distance; null when it has no
 * placement.
 */
export function drawnCard(
  scene: SceneState,
  id: Id,
  eye: Vec3,
  measure: CardMeasure,
  place?: RoomPlace,
  bounds?: readonly [number, number],
): DrawnCard | null {
  const node = scene.nodes.get(id);
  const world = worldMatrix(scene.nodes, id);
  if (node === undefined || world === undefined) {
    return null;
  }
  const at = place ?? roomPlaceOf(scene, id, eye);
  // Represented as semantic depth represents it, by its apparent distance.
  const representation: Representation =
    measure.depth === null
      ? 'full'
      : representationAt(at.floor, measure.horizontal, measure.depth, measure.reading);
  const semantic = measure.depth !== null;
  const card = windowCard({
    bounds: bounds === undefined ? [node.bounds[0], node.bounds[1]] : [bounds[0], bounds[1]],
    worldScale: [
      Math.hypot(world[0], world[1], world[2]),
      Math.hypot(world[4], world[5], world[6]),
    ],
    floor: at.floor,
    representation,
    fieldOfView: measure.horizontal,
    semantic,
    // As the view draws it: by the card rules at the host's reading.
    reading: measure.reading,
  });
  return Object.freeze({ place: at, representation, card });
}

/**
 * A window as snapping sees it round `eye`: at `place` (where it stands, when not given), its card
 * as `measure` draws it there (`drawnCard`); null when it has no placement.
 */
export function boxOf(
  scene: SceneState,
  id: Id,
  eye: Vec3,
  measure: CardMeasure,
  place?: RoomPlace,
): SnapBox | null {
  const drawn = drawnCard(scene, id, eye, measure, place);
  if (drawn === null) {
    return null;
  }
  return Object.freeze({
    id,
    label: scene.nodes.get(id)?.label ?? id,
    place: drawn.place,
    // A turn for the pixels a turn spans.
    halfWidth: ((drawn.card.width / 2) * 2 * Math.PI) / measure.across,
    halfHeight: drawn.card.height / 2 / measure.heightScale,
  });
}

function descends(scene: SceneState, id: Id, ancestorId: Id): boolean {
  let parent = scene.nodes.get(id)?.parentId ?? null;
  while (parent !== null) {
    if (parent === ancestorId) {
      return true;
    }
    parent = scene.nodes.get(parent)?.parentId ?? null;
  }
  return false;
}
