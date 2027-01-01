import type { Id, SceneState } from '@swf/core';
import { effectiveState, worldMatrix } from '@swf/core';
import type { RoomLimits, RoomPlace } from '@swf/interaction';
import { roomPlaceOf } from '@swf/interaction';
import type { Vec3 } from '@swf/math';
import type * as Lean from '@swf/models';
import { models } from '@swf/models';
import type { CardReading, Representation, WindowCard } from '@swf/presentation';
import { TITLE_BAR_HEIGHT, windowCard } from '@swf/presentation';
import { torusUnit } from '@swf/projections';
import type { DepthBands, SnapSettings } from './features.js';
import { SNAP_SPACING } from './features.js';
import { representationAt } from './semantic-depth.js';

/**
 * Magnetic positioning, worked out around the camera. Windows in a panorama stand around the
 * viewer, so where a window is means its heading seen from the camera, its height in the world and
 * how far away it is; headings wrap by a turn and heights by the world's height. The torus draws a
 * heading at the same place across the view and a height at the same place down it whatever a
 * window's distance, so a window is measured here by its outline as the view draws it (its card
 * with its title bar): the angle and the height it spans. A window being moved or resized snaps,
 * within the reach (CSS pixels on the screen, the same at any zoom), to the windows the view draws
 * round it:
 * - one of its edges flush to a neighbour's facing edge (left to right, right to left, top to
 *   bottom, bottom to top), short of it or over it, when the two overlap on the other axis;
 * - one of its edges level with the same edge of a neighbour beside it (tops level, bottoms level)
 *   or above or below it (lefts level, rights level), so side-by-side windows line up and stacked
 *   ones share a column;
 * - its centre's heading or height to a neighbour's;
 * - its heading to a spoke round the camera (every so many degrees);
 * - its distance from the camera along the floor to a ring ({@link SNAP_RINGS}), within the ring
 *   threshold in world units, and only while the gesture changes its distance (`outward`): a
 *   distance is a depth, not a place on the screen.
 * Neighbours and spokes take the same reach, so a window dragged past the reach of everything near
 * it moves exactly with the pointer. A resize weighs only the edges it drags, and moves only them. Each axis (across, down, out) takes
 * a neighbour's snap over the room's (a spoke or a ring) whenever one is within reach on it, so a
 * window brought near another meets it whatever spoke lies near; of those, the nearest, and at the
 * same distance flush edges win over level edges, level edges over centres, and then the first
 * neighbour. A window dragged
 * freely (Ctrl, or ⌘ on a Mac) does not snap. The snap is decided by the Lean model `Swf.AppSnap`
 * (models/Swf/AppSnap.lean), where it is proved to be the nearest within reach, a flush edge to
 * meet its neighbour's exactly and a free drag to follow the pointer; this module measures where
 * the windows stand in the room and the outlines the view draws, moves the window by the snap
 * inside the room, and says where the edges that meet are drawn ({@link SnapGuide}). A window the
 * snap put on a spoke is kept clear of the windows near it on the floor when it is dropped
 * ({@link spacedPlace}, decided by `Swf.AppSpacing`). Nothing here touches a scene.
 */

/**
 * A window as snapping sees it: where it stands in the room, and the outline the view draws it
 * with (its card with its title bar).
 */
export interface SnapBox {
  /** The window's ID. */
  readonly id: Id;
  /** Its name. */
  readonly label: string;
  /** Where it stands in the room: its card's centre. */
  readonly place: RoomPlace;
  /**
   * How far its outline's centre is drawn above its card's, in world units of height: half its
   * title bar, which stands above the card.
   */
  readonly rise: number;
  /** Half the angle its outline spans across, in radians, as the view draws it. */
  readonly halfWidth: number;
  /** Half the height its outline spans up and down, in world units of height, as the view draws it. */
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

/** An edge of a window's outline. */
export type SnapSide = 'left' | 'right' | 'top' | 'bottom';

/** A snap in force: what the moving window lines up with. */
export type SnapConstraint =
  | {
      /** An edge flush against a neighbour's facing edge. */
      readonly kind: 'edge';
      /** The moving window's edge that snapped. */
      readonly side: SnapSide;
      /** The neighbour's ID. */
      readonly neighbourId: Id;
      /** The neighbour's name. */
      readonly neighbourLabel: string;
    }
  | {
      /** An edge level with the same edge of a neighbour beside it, above it or below it. */
      readonly kind: 'level';
      /** The moving window's edge that snapped, and the neighbour's it is level with. */
      readonly side: SnapSide;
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

/**
 * A line the view draws while a snap holds, along where the moving window meets or lines up with
 * a neighbour, from the far end of the one to the far end of the other. `down` runs down the view
 * at heading `at` (radians), from height `from` to height `to` (world units); `across` runs along
 * it at height `at`, from heading `from` to heading `to`. Headings and heights are given the short
 * way round from the moving window, so a line across a seam runs on past it.
 */
export interface SnapGuide {
  /** Which way it runs. */
  readonly run: 'down' | 'across';
  /** The heading it runs down at, or the height it runs across at. */
  readonly at: number;
  /** Where it starts: the lower height, or the heading further left. */
  readonly from: number;
  /** Where it ends: the higher height, or the heading further right. */
  readonly to: number;
}

/**
 * The snap for a proposed place: how far to turn the window, in radians, and move it, and why. A
 * resize's snap moves its dragged edges by `heading` and `height`, not its centre.
 */
export interface Snap {
  /** To the right about the camera's vertical. */
  readonly heading: number;
  /** Up the world, in world units. */
  readonly height: number;
  /** Away from the camera, in world units. */
  readonly distance: number;
  /** What it lines up with. */
  readonly constraints: readonly SnapConstraint[];
  /** The lines the view draws along the edges and centres that meet. */
  readonly guides: readonly SnapGuide[];
}

/** No snap: nothing moves, nothing lines up. */
export const NO_SNAP: Snap = Object.freeze({
  heading: 0,
  height: 0,
  distance: 0,
  constraints: Object.freeze([]),
  guides: Object.freeze([]),
});

/** How a window is taken: moved whole, or resized by dragging some of its edges. */
export type SnapGrip =
  | {
      /** Moved whole: every snap applies, a ring's only when `outward`. */
      readonly kind: 'move';
      /**
       * Whether the gesture changes the window's distance (Shift with a drag, the wheel, a drag on
       * the radar): only then is a ring offered.
       */
      readonly outward: boolean;
    }
  | {
      /** Resized: only a snap that puts one of `sides` in place applies, and moves only it. */
      readonly kind: 'resize';
      /** The edges dragged. */
      readonly sides: readonly SnapSide[];
    };

/** A window moved whole across the screen, its distance kept. */
export const MOVE_GRIP: SnapGrip = Object.freeze({ kind: 'move', outward: false });

/** How a window is being snapped: its grip, and whether it is dragged freely. */
export interface SnapTaking {
  /** Moved whole, or resized by some of its edges. */
  readonly grip: SnapGrip;
  /** Dragged freely: no snap, the window going exactly where the pointer takes it. */
  readonly free: boolean;
}

/** Moved whole, snapping. */
export const SNAPPING_MOVE: SnapTaking = Object.freeze({ grip: MOVE_GRIP, free: false });

/** A box as the snap model sees it: its outline's centre heading and height, distance and extent. */
function seen(box: SnapBox): Lean.SnapSeen {
  return {
    heading: box.place.heading,
    height: box.place.height + box.rise,
    distance: box.place.floor,
    halfWidth: box.halfWidth,
    halfHeight: box.halfHeight,
  };
}

/** `value` taken a whole number of `period`s to lie within half a period of `about`. */
function near(value: number, about: number, period: number): number {
  return value - period * Math.round((value - about) / period);
}

/**
 * The snap for a window proposed at `moving`, taken as `taking` says, among `neighbours` (in a
 * stable order: ties go to the first) and the `rings` (distances along the floor, in world units),
 * in a world `world` units high, as `measure` draws them. Throws a RangeError when a number it
 * weighs is not finite.
 */
export function resolveSnap(
  moving: SnapBox,
  neighbours: readonly SnapBox[],
  settings: SnapSettings,
  rings: readonly number[],
  world: number,
  measure: Pick<CardMeasure, 'across' | 'heightScale'>,
  taking: SnapTaking = SNAPPING_MOVE,
): Snap {
  const m = seen(moving);
  const grip: Lean.SnapGrip =
    taking.grip.kind === 'move'
      ? { kind: 'move', outward: taking.grip.outward }
      : { kind: 'resize', sides: taking.grip.sides.map((side) => ({ kind: side })) };
  const outcome = models.snapResolve(
    grip,
    taking.free,
    moving.id,
    m,
    neighbours.map((neighbour) => ({ id: neighbour.id, seen: seen(neighbour) })),
    {
      reach: settings.reach,
      padding: settings.padding,
      spoke: settings.spoke,
      ring: settings.ring,
    },
    { across: measure.across / (2 * Math.PI), down: measure.heightScale },
    [...rings],
    world,
  );
  switch (outcome.kind) {
    case 'invalid':
      throw new RangeError(`magnetic positioning weighs finite numbers; ${outcome.field} is not`);
    case 'unsnapped':
      return NO_SNAP;
    case 'snapped': {
      const neighbourOf = (index: bigint): SnapBox => {
        const neighbour = neighbours[Number(index)];
        if (neighbour === undefined) {
          throw new Error(`the snap names neighbour ${String(index)}, which is not given`);
        }
        return neighbour;
      };
      const constraintOf = (candidate: Lean.SnapCandidate): SnapConstraint => {
        const c = candidate.constraint;
        switch (c.kind) {
          case 'spoke':
            return Object.freeze({
              kind: 'spoke',
              degrees: ((m.heading + candidate.delta) * 180) / Math.PI,
            });
          case 'ring': {
            const ring = rings[Number(c.ring)];
            if (ring === undefined) {
              throw new Error(`the snap names ring ${String(c.ring)}, which is not given`);
            }
            return Object.freeze({ kind: 'ring', distance: ring });
          }
          case 'edge':
          case 'level': {
            const neighbour = neighbourOf(c.neighbour);
            return Object.freeze({
              kind: c.kind,
              side: c.side.kind,
              neighbourId: neighbour.id,
              neighbourLabel: neighbour.label,
            });
          }
          case 'align': {
            const neighbour = neighbourOf(c.neighbour);
            return Object.freeze({
              kind: 'align',
              axis: c.line.kind,
              neighbourId: neighbour.id,
              neighbourLabel: neighbour.label,
            });
          }
        }
      };
      const across = outcome.across?.delta ?? 0;
      const down = outcome.down?.delta ?? 0;
      // The moving outline where the snap puts it: moved whole, or with its dragged edges moved.
      const moved = {
        left: -m.halfWidth,
        right: m.halfWidth,
        bottom: -m.halfHeight,
        top: m.halfHeight,
      };
      const shift = (axis: 'across' | 'down', delta: number) => {
        const sides: readonly SnapSide[] =
          axis === 'across' ? ['left', 'right'] : ['bottom', 'top'];
        for (const side of sides) {
          if (taking.grip.kind === 'move' || taking.grip.sides.includes(side)) {
            moved[side] += delta;
          }
        }
      };
      shift('across', across);
      shift('down', down);
      const guides: SnapGuide[] = [];
      for (const candidate of [outcome.across, outcome.down]) {
        if (candidate === null) {
          continue;
        }
        const c = candidate.constraint;
        if (c.kind !== 'edge' && c.kind !== 'level' && c.kind !== 'align') {
          continue;
        }
        const n = seen(neighbourOf(c.neighbour));
        // The neighbour's outline, the short way round from the moving window's centre.
        const h = near(n.heading, m.heading, 2 * Math.PI) - m.heading;
        const v = near(n.height, m.height, world) - m.height;
        const other = {
          left: h - n.halfWidth,
          right: h + n.halfWidth,
          bottom: v - n.halfHeight,
          top: v + n.halfHeight,
        };
        const runsDown =
          c.kind === 'align'
            ? c.line.kind === 'heading'
            : c.side.kind === 'left' || c.side.kind === 'right';
        const at =
          c.kind === 'align'
            ? runsDown
              ? (moved.left + moved.right) / 2
              : (moved.bottom + moved.top) / 2
            : moved[c.side.kind];
        guides.push(
          Object.freeze(
            runsDown
              ? {
                  run: 'down' as const,
                  at: m.heading + at,
                  from: m.height + Math.min(moved.bottom, other.bottom),
                  to: m.height + Math.max(moved.top, other.top),
                }
              : {
                  run: 'across' as const,
                  at: m.height + at,
                  from: m.heading + Math.min(moved.left, other.left),
                  to: m.heading + Math.max(moved.right, other.right),
                },
          ),
        );
      }
      const chosen = [outcome.across, outcome.down, outcome.out].filter(
        (c): c is Lean.SnapCandidate => c !== null,
      );
      return Object.freeze({
        heading: across,
        height: down,
        distance: outcome.out?.delta ?? 0,
        constraints: Object.freeze(chosen.map(constraintOf)),
        guides: Object.freeze(guides),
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
 * says the spoke it ends on. It carries no guides: the window has gone on from where they were
 * drawn. A move applies it when it ends, not while it goes, so a window being dragged never hops
 * away from the pointer.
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
      guides: Object.freeze([]),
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
 * one moving with it (`movingWith`, its group's or its selection's) nor a descendant of one that
 * moves, each measured as `measure` draws it round `eye`.
 */
export function snapNeighbours(
  scene: SceneState,
  movingId: Id,
  eye: Vec3,
  measure: CardMeasure,
  movingWith: readonly Id[] = [],
): SnapBox[] {
  const boxes: SnapBox[] = [];
  const moving = [movingId, ...movingWith];
  const nodes = [...scene.nodes.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const node of nodes) {
    const id = node.id;
    if (
      moving.includes(id) ||
      node.kind !== 'window' ||
      node.status !== 'active' ||
      effectiveState(scene.nodes, id)?.visible !== true ||
      moving.some((each) => descends(scene, id, each))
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
 * The card of a window `bounds` in size whose world transform scales it by `worldScale`, `floor`
 * units out along the floor, as `measure` draws it: represented as semantic depth represents it, by
 * its apparent distance.
 */
export function cardAt(
  measure: CardMeasure,
  worldScale: readonly [number, number],
  bounds: readonly [number, number],
  floor: number,
): Pick<DrawnCard, 'representation' | 'card'> {
  const representation: Representation =
    measure.depth === null
      ? 'full'
      : representationAt(floor, measure.horizontal, measure.depth, measure.reading);
  return {
    representation,
    card: windowCard({
      bounds: [bounds[0], bounds[1]],
      worldScale: [worldScale[0], worldScale[1]],
      floor,
      representation,
      fieldOfView: measure.horizontal,
      semantic: measure.depth !== null,
      // As the view draws it: by the card rules at the host's reading.
      reading: measure.reading,
    }),
  };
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
  const drawn = cardAt(
    measure,
    [Math.hypot(world[0], world[1], world[2]), Math.hypot(world[4], world[5], world[6])],
    bounds ?? [node.bounds[0], node.bounds[1]],
    at.floor,
  );
  return Object.freeze({ place: at, ...drawn });
}

/**
 * A window as snapping sees it round `eye`: at `place` (where it stands, when not given) and of
 * `bounds` (its own width and height, when not given), its outline as `measure` draws it there
 * (`drawnCard`): its card with its title bar above it at the card's scale (`outlineOf` of
 * `@swf/presentation`), or its card alone where it is shown by its label, which is its title bar;
 * null when it has no placement.
 */
export function boxOf(
  scene: SceneState,
  id: Id,
  eye: Vec3,
  measure: CardMeasure,
  place?: RoomPlace,
  bounds?: readonly [number, number],
): SnapBox | null {
  const drawn = drawnCard(scene, id, eye, measure, place, bounds);
  if (drawn === null) {
    return null;
  }
  const bar = drawn.representation === 'label' ? 0 : TITLE_BAR_HEIGHT * drawn.card.scale;
  return Object.freeze({
    id,
    label: scene.nodes.get(id)?.label ?? id,
    place: drawn.place,
    rise: bar / 2 / measure.heightScale,
    // A turn for the pixels a turn spans.
    halfWidth: ((drawn.card.width / 2) * 2 * Math.PI) / measure.across,
    halfHeight: (drawn.card.height + bar) / 2 / measure.heightScale,
  });
}

/**
 * Windows moving as one, as snapping sees them: the one outline round all of theirs (`boxes`, the
 * lead's first), standing where the lead does along the floor, named as the lead is. Each is
 * measured from the lead the short way round, across and down, so a group across a seam is one
 * outline. A single window is its own outline.
 */
export function unionBox(boxes: readonly SnapBox[], worldHeight: number): SnapBox {
  const [lead, ...others] = boxes;
  if (lead === undefined) {
    throw new RangeError('an outline is drawn round at least one window');
  }
  if (others.length === 0) {
    return lead;
  }
  let left = Infinity;
  let right = -Infinity;
  let bottom = Infinity;
  let top = -Infinity;
  for (const box of boxes) {
    const across = models.wrap(box.place.heading - lead.place.heading, 2 * Math.PI);
    const down = models.wrap(box.place.height + box.rise - lead.place.height, worldHeight);
    left = Math.min(left, across - box.halfWidth);
    right = Math.max(right, across + box.halfWidth);
    bottom = Math.min(bottom, down - box.halfHeight);
    top = Math.max(top, down + box.halfHeight);
  }
  return Object.freeze({
    id: lead.id,
    label: lead.label,
    place: Object.freeze({
      heading: lead.place.heading + (left + right) / 2,
      floor: lead.place.floor,
      height: lead.place.height + (bottom + top) / 2,
    }),
    rise: 0,
    halfWidth: (right - left) / 2,
    halfHeight: (top - bottom) / 2,
  });
}

/**
 * The one outline round windows `ids` where they stand, as `measure` draws them round `eye`: a
 * group's bounds. Null when none of them is drawn.
 */
export function outlineOf(
  scene: SceneState,
  ids: readonly Id[],
  eye: Vec3,
  measure: CardMeasure,
): SnapBox | null {
  const boxes = ids.flatMap((id) => boxOf(scene, id, eye, measure) ?? []);
  return boxes.length === 0 ? null : unionBox(boxes, scene.world.height);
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
