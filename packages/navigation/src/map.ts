import type {
  Attention,
  Id,
  NodeRecord,
  SceneCommand,
  SceneState,
  TxResult,
  WorkspaceMutator,
  WorkspaceReader,
} from '@swf/core';
import { effectiveState, worldMatrix } from '@swf/core';
import type { RoomPlace } from '@swf/interaction';
import {
  placementOf,
  roomLimitsOf,
  roomPlaceOf,
  standingInRoom,
  worldOrigin,
} from '@swf/interaction';
import { models } from '@swf/models';
import type { Transform3D, Vec3 } from '@swf/math';
import { partOf } from './composition.js';
import type { SnapSettings } from './features.js';
import type { CardMeasure, Snap, SnapBox } from './magnetic.js';
import { placeInStyle } from './base-place.js';
import type { ArrangeStyle } from './spiral.js';
import { apartAt, besidePlace, stretchOf } from './beside.js';
import type { WallCard, WallPlace, WallWindow } from './wall.js';
import { cardOn, inRoom, onWall, placedBy, wallOf, wallWith } from './wall.js';
import { fittedWorld } from './world-size.js';
import {
  boxOf,
  NO_SNAP,
  resolveSnap,
  snapNeighbours,
  snappedPlace,
  spacedPlace,
} from './magnetic.js';
import type { ViewGeometry } from '@swf/presentation';
import { viewGeometryOf } from '@swf/presentation';
import type { GeometryOf, Projection, ProjectionModule } from '@swf/projections';
import { headingOf, projectionFor, projectorOf } from '@swf/projections';

/**
 * The room from above, as the radar draws it: a window is a marker where it stands on the ground
 * plane (world X across, world Z down the page, so straight ahead of the default camera, -Z, is
 * up), the camera a marker with its heading, and the ground split into what lies in front of the
 * camera and what lies behind it. Moving a marker moves the window in the world, as one scene
 * transaction; how the radar lays the ground out (its centre and scale) is its own.
 */

/** How the map is laid on the screen. */
export interface MapView {
  /** The world X and Z at the map's centre. */
  readonly centre: readonly [number, number];
  /** CSS pixels per world unit. */
  readonly scale: number;
  /** The map's width in CSS pixels. */
  readonly width: number;
  /** The map's height in CSS pixels. */
  readonly height: number;
}

/** Where a world point on the ground plane (X, Z) is on the map. */
export function toMap(view: MapView, x: number, z: number): [number, number] {
  return [
    view.width / 2 + (x - view.centre[0]) * view.scale,
    view.height / 2 + (z - view.centre[1]) * view.scale,
  ];
}

/** The ground-plane world point (X, Z) under a map point. */
export function toGround(view: MapView, px: number, py: number): [number, number] {
  return [
    view.centre[0] + (px - view.width / 2) / view.scale,
    view.centre[1] + (py - view.height / 2) / view.scale,
  ];
}

/** The camera as the map shows it. */
export interface MapCamera {
  /** Its world X. */
  readonly x: number;
  /** Its world Z. */
  readonly z: number;
  /** Radians right of straight ahead (-Z). */
  readonly heading: number;
  /** Its height in the world, wrapped by the world's height: what the panorama's middle row shows. */
  readonly height: number;
}

/** A window as the map shows it. */
export interface MapMarker {
  /** The window's ID. */
  readonly id: Id;
  /** Its name. */
  readonly label: string;
  /** Its centre's world X. */
  readonly x: number;
  /** Its centre's world height. */
  readonly y: number;
  /**
   * World units its centre stands above the camera's height (below it, negative), the short way
   * round the world: from minus half the world's height to just short of half of it.
   */
  readonly above: number;
  /** Its centre's world Z. */
  readonly z: number;
  /** The ends of the window's width on the ground plane: the line it stands on, from above. */
  readonly ends: readonly [readonly [number, number], readonly [number, number]];
  /** In front of the camera's heading, or behind it. */
  readonly side: 'front' | 'behind';
  /** World units from the camera on the ground plane. */
  readonly distance: number;
  /** Shown, as its own and its groups' visibility have it. */
  readonly visible: boolean;
  /** Selected. */
  readonly selected: boolean;
  /** Focused. */
  readonly focused: boolean;
  /** Its attention mark, or null for none. */
  readonly attention: Attention | null;
  /** The window it is a part of ({@link partOf}), or null for one that is no part. */
  readonly partOf: Id | null;
}

/** The scene from above: the camera and every active window. */
export interface MapScene {
  /** The camera. */
  readonly camera: MapCamera;
  /** The world's height, in world units, which heights wrap by. */
  readonly world: number;
  /** Every active window, in scene order. */
  readonly markers: readonly MapMarker[];
}

/**
 * The scene from above, as the viewport's camera sees it: every active window, in scene order, with
 * the window it is a part of read under the host's `partKey`.
 */
export function mapScene(state: SceneState, viewportId: Id, partKey: string): MapScene {
  const viewport = state.viewports.get(viewportId);
  const camera = viewport === undefined ? undefined : state.cameras.get(viewport.cameraId);
  if (camera === undefined) {
    throw new Error(`viewport "${viewportId}" has no camera`);
  }
  const heading = headingOf(camera.rotation);
  const [ex, ey, ez] = camera.position;
  const worldHeight = state.world.height;
  const ahead: [number, number] = [Math.sin(heading), -Math.cos(heading)];
  const markers: MapMarker[] = [];
  for (const node of state.nodes.values()) {
    const effective = effectiveState(state.nodes, node.id);
    if (node.kind !== 'window' || effective?.active !== true) {
      continue;
    }
    const world = worldMatrix(state.nodes, node.id);
    if (world === undefined) {
      continue;
    }
    const [x, y, z] = [world[12], world[13], world[14]];
    // The window's own X axis carries its width (scale included) across the world.
    const half: [number, number] = [
      (world[0] * node.bounds[0]) / 2,
      (world[2] * node.bounds[0]) / 2,
    ];
    const dx = x - ex;
    const dz = z - ez;
    markers.push({
      id: node.id,
      label: node.label ?? node.id,
      x,
      y,
      above: models.wrap(y - ey, worldHeight),
      z,
      ends: [
        [x - half[0], z - half[1]],
        [x + half[0], z + half[1]],
      ],
      side: dx * ahead[0] + dz * ahead[1] >= 0 ? 'front' : 'behind',
      distance: Math.hypot(dx, dz),
      visible: effective.visible,
      selected: state.selection.includes(node.id),
      focused: state.focusedId === node.id,
      attention: state.attention.get(node.id) ?? null,
      partOf: partOf(node, partKey),
    });
  }
  return {
    camera: { x: ex, z: ez, heading, height: models.wrap(ey, worldHeight) },
    world: worldHeight,
    markers,
  };
}

/** How much of the world a viewport shows, along each axis. */
export interface ViewShares {
  /** The share of a whole turn the view shows across: 0 to 1, 1 when it shows the whole turn. */
  readonly across: number;
  /** The share of the world's height the view shows down: 0 to 1, 1 when it shows all of it. */
  readonly down: number;
}

/**
 * How much of the world the viewport shows now, as its projection draws the world: the view's
 * width over the pixels a turn spans, and its height over the pixels the world's height spans, each
 * at most the whole. Throws an Error for a viewport whose projection is not registered.
 */
export function viewShares(
  state: SceneState,
  viewportId: Id,
  projections: { get(id: string): ProjectionModule | undefined },
): ViewShares {
  const view = viewGeometryOf(state, viewportId);
  const module = projections.get(view.projectionId);
  if (module === undefined) {
    throw new Error(`projection "${view.projectionId}" is not registered`);
  }
  const { across, down } = projectionFor(module, view).periods(view);
  return Object.freeze({
    across: Math.min(1, view.width / across),
    down: Math.min(1, view.height / down),
  });
}

/**
 * The windows the viewport shows any of now, each card as the projection places it, shown in full:
 * none wholly outside the view (behind the camera when the field of view is narrow, say). The scene
 * is projected once, whatever the number of windows. `geometry` gives each surface's geometry as
 * placed in `state`.
 */
export function windowsInView(
  state: SceneState,
  viewportId: Id,
  projections: { get(id: string): ProjectionModule | undefined },
  geometry: GeometryOf,
): ReadonlySet<Id> {
  const view = viewGeometryOf(state, viewportId);
  const module = projections.get(view.projectionId);
  if (module === undefined) {
    throw new Error(`projection "${view.projectionId}" is not registered`);
  }
  const shown = new Set<Id>();
  for (const fragment of projectorOf(module).project(state, view, geometry, null)) {
    const surface = state.surfaces.get(fragment.surfaceId);
    if (surface === undefined) {
      throw new Error(
        `the view shows surface "${fragment.surfaceId}", which the scene does not hold`,
      );
    }
    shown.add(surface.ownerNodeId);
  }
  return shown;
}

/**
 * How far from the camera the radar reaches along the floor, in world units: just past the room's
 * farthest place (`ROOM_FLOOR.farthest`), so every window is within its rim, wherever it stands.
 */
export const MAP_REACH = 14;

/**
 * The view that lays a radar out: the camera in the middle of what is left of the view once
 * `aside` pixels at its right are set aside (for the radar's height gauge), at the scale that
 * brings {@link MAP_REACH} to its rim, `margin` pixels inside the smaller side of that.
 */
export function radarView(
  scene: MapScene,
  width: number,
  height: number,
  margin: number,
  aside: number,
): MapView {
  const radius = Math.max(1, Math.min(width - aside, height) / 2 - margin);
  const scale = radius / MAP_REACH;
  return {
    centre: [scene.camera.x + aside / 2 / scale, scene.camera.z],
    scale,
    width,
    height,
  };
}

/** The distance between rings for a reach: 1, 2 or 5 times a power of ten, four rings or so. */
export function ringStep(reach: number): number {
  const rough = reach / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const steps = [1, 2, 5, 10].map((n) => n * power);
  return steps.find((step) => step >= rough) ?? 10 * power;
}

/** The marker nearest a map point within `reach` pixels, the selected one first on a tie. */
export function markerAt(
  view: MapView,
  scene: MapScene,
  px: number,
  py: number,
  reach: number,
): MapMarker | null {
  let best: { marker: MapMarker; distance: number } | null = null;
  for (const marker of scene.markers) {
    const [mx, my] = toMap(view, marker.x, marker.z);
    const distance = Math.hypot(mx - px, my - py);
    if (
      distance <= reach &&
      (best === null ||
        distance < best.distance ||
        (distance === best.distance && marker.selected && !best.marker.selected))
    ) {
      best = { marker, distance };
    }
  }
  return best?.marker ?? null;
}

/**
 * The local transform that stands a window at a ground point (X, Z), keeping its height, inside
 * the room round `eye` (`Swf.Room`'s floor drop). Null when its parent's placement cannot be
 * inverted.
 */
export function standingAt(
  state: SceneState,
  nodeId: Id,
  eye: Vec3,
  x: number,
  z: number,
): Transform3D | null {
  const at = roomPlaceOf(state, nodeId, eye);
  const place = models.floorDrop(roomLimitsOf(state), at, x - eye[0], z - eye[2]);
  return standingInRoom(state, nodeId, eye, place);
}

/**
 * The local transform that puts a window at a world position: on the ground at (X, Z) as
 * {@link standingAt} stands it, and at height Y, wrapped by the world's height; each left out stays
 * as it is, and the window stays inside the room. Null when its parent's placement cannot be inverted.
 */
export function placedAt(
  state: SceneState,
  nodeId: Id,
  eye: Vec3,
  at: {
    readonly x?: number | undefined;
    readonly y?: number | undefined;
    readonly z?: number | undefined;
  },
): Transform3D | null {
  const now = roomPlaceOf(state, nodeId, eye);
  const limits = roomLimitsOf(state);
  const height = at.y === undefined ? now : { ...now, height: at.y };
  const place =
    at.x === undefined || at.z === undefined
      ? models.keepInRoom(limits, height)
      : models.floorDrop(limits, height, at.x - eye[0], at.z - eye[2]);
  return standingInRoom(state, nodeId, eye, place);
}

/** Straight ahead of the camera, or straight behind it: where a quick action puts a window. */
export type AroundSide = 'front' | 'behind';

/**
 * The local transform that puts a window straight ahead of the camera's heading, or straight
 * behind it, at the distance it stands from the camera along the floor and at its own height
 * ({@link standingAt}). Null when its parent's
 * placement cannot be inverted. Throws a RangeError for a window standing at the camera, which has
 * no distance to keep.
 */
export function aroundCamera(
  state: SceneState,
  nodeId: Id,
  viewportId: Id,
  side: AroundSide,
): Transform3D | null {
  const viewport = state.viewports.get(viewportId);
  const camera = viewport === undefined ? undefined : state.cameras.get(viewport.cameraId);
  if (camera === undefined) {
    throw new Error(`viewport "${viewportId}" has no camera`);
  }
  const eye = camera.position;
  const origin = worldOrigin(placementOf(state, nodeId));
  const distance = Math.hypot(origin[0] - eye[0], origin[2] - eye[2]);
  if (distance === 0) {
    throw new RangeError(`window "${nodeId}" stands at the camera: it has no distance to keep`);
  }
  const heading = headingOf(camera.rotation) + (side === 'behind' ? Math.PI : 0);
  return standingAt(
    state,
    nodeId,
    eye,
    eye[0] + distance * Math.sin(heading),
    eye[2] - distance * Math.cos(heading),
  );
}

/** Heights above the camera's of the near, middle and far rings, in world units: the far ones higher. */
const RING_RISE = Object.freeze([-0.48, 0, 0.48]);

/** Where arranging stands a window on the circle: how far out along the floor, and how high. */
export interface ArrangedDistance {
  /** Its distance from the camera along the floor, in world units. */
  readonly floor: number;
  /** Its height above the camera's, in world units (below it for a negative rise). */
  readonly rise: number;
}

/**
 * How far out arranging stands each window: one on the circle by the window and its place round
 * it (`index`, from straight ahead), one stacked on a base by the window alone, null for the
 * base's own distance.
 */
export interface ArrangeDistances {
  /** The distance and rise of the window `index`th round the circle. */
  readonly circle: (node: NodeRecord, index: number) => ArrangedDistance;
  /** The distance along the floor of a window stacked on a base; null for its base's. */
  readonly stacked: (node: NodeRecord) => number | null;
}

/**
 * Arranging on three rings at the `rings` distances along the floor (near, middle, far): the
 * windows round the circle laid on them in turn, the farther a little higher, and each stacked
 * window at its base's distance. Throws a RangeError for a ring distance that is not positive and
 * finite, or rings not nearest first.
 */
export function ringDistances(rings: readonly [number, number, number]): ArrangeDistances {
  if (!rings.every((r, i) => Number.isFinite(r) && r > 0 && (i === 0 || r > (rings[i - 1] ?? 0)))) {
    throw new RangeError(
      `rings must be positive distances, nearest first (got ${rings.join(', ')})`,
    );
  }
  return Object.freeze({
    circle: (_node: NodeRecord, index: number) =>
      Object.freeze({ floor: rings[index % 3] ?? rings[0], rise: RING_RISE[index % 3] ?? 0 }),
    stacked: () => null,
  });
}

/**
 * Arranging at the distance along the floor `distanceOf` gives each window, the host's (its
 * type's, say): a window on the circle and a stacked one alike, every one at the camera's height
 * or on its base's stack, so how far out a window stands, and how large it is drawn, comes from
 * what it is alone, never from its place round the circle or how many windows its stack holds.
 */
export function hostDistances(distanceOf: (node: NodeRecord) => number): ArrangeDistances {
  return Object.freeze({
    circle: (node: NodeRecord) => Object.freeze({ floor: distanceOf(node), rise: 0 }),
    stacked: (node: NodeRecord) => distanceOf(node),
  });
}

/**
 * What arranging goes by besides distances: what each window belongs to, how it stands there, and
 * how the view draws the cards, which the windows are measured by.
 */
export interface ArrangeRules {
  /** The window `node` stands on by default, its base; null for one standing on none. */
  readonly stackOn?: (node: NodeRecord) => Id | null;
  /** The window `node` stands beside by default; null for one that belongs to none. */
  readonly beside?: (node: NodeRecord) => Id | null;
  /**
   * How window `node` is arranged on window `base`, beside the others arranged as it is; on its
   * stack when left out.
   */
  readonly style?: (node: NodeRecord, base: NodeRecord) => ArrangeStyle;
  /**
   * The width and height, in world units, window `node` is given in a block of columns on window
   * `base`; the base's own when left out.
   */
  readonly columnSize?: (node: NodeRecord, base: NodeRecord) => readonly [number, number];
  /**
   * The room the world keeps free at its seam, in world units (`NavigationOptions.worldGap`), and
   * between two places of the row, where it is no less than `besideGap`.
   */
  readonly gap: number;
  /** The room between a window and one beside it, in world units. */
  readonly besideGap: number;
  /** How the view draws the cards, which the windows' outlines are measured by. */
  readonly measure: CardMeasure;
}

/**
 * The commands that arrange the windows round the camera, as one change: every window standing on
 * its own (not one nested in another window) that is not locked, in order of what it shows, then
 * the host's key for it (`keyOf`, such as its colour), then its name.
 *
 * A window that belongs to nothing arranged has a place of its own, and the places stand side by
 * side in a row, from straight ahead of the camera to the right, `gap` apart, each as wide as
 * everything standing at it (`Swf.Row`); the window stands at the distance along the floor and the
 * height `distances` gives it there. At each place the windows that belong to what stands there
 * follow, in the same order, one at a time: those the host stacks on a window (`stackOn`), on it as
 * the host says (`style`: its stack, its spiral or a block of columns, `placeInStyle`), at the
 * distance `distances` gives them, their base's when it gives none; then those it stands beside one
 * (`beside`), next to it, at its distance (`besidePlace`). The world is made large enough to hold
 * them all.
 *
 * A group is arranged as one (`groups`, each lead with the windows that follow it, `arrangeLeads` of
 * the Lean model `Swf.Grouping`): its lead is placed as any window is, and the windows following it
 * keep their places relative to it, but for one that stands on a window of its own group, which
 * is put there. Locked windows keep their places, and no place is put over them. Throws a RangeError
 * for a distance outside the room's floor, naming the window; an Error for a window whose group's
 * placement cannot be inverted, or one with no free place round its base.
 */
export function arrangedAround(
  state: SceneState,
  viewportId: Id,
  distances: ArrangeDistances,
  keyOf: (node: NodeRecord) => string,
  rules: ArrangeRules,
  groups: ReadonlyMap<Id, readonly Id[]> = new Map(),
): SceneCommand[] {
  const viewport = state.viewports.get(viewportId);
  const camera = viewport === undefined ? undefined : state.cameras.get(viewport.cameraId);
  if (camera === undefined) {
    throw new Error(`viewport "${viewportId}" has no camera`);
  }
  const eye = camera.position;
  const nodeOf = (id: Id): NodeRecord => {
    const node = state.nodes.get(id);
    if (node === undefined) {
      throw new Error(`no window "${id}"`);
    }
    return node;
  };
  const stacksOn = (id: Id) => rules.stackOn?.(nodeOf(id)) ?? null;
  // A window standing on one of its own group is put there; of the others one leads.
  const following = new Map<Id, Id>();
  for (const [lead, followers] of groups) {
    const members = [lead, ...followers];
    const free = members.filter((id) => {
      const base = stacksOn(id);
      return base === null || base === id || !members.includes(base);
    });
    const first = free.includes(lead) ? lead : free[0];
    for (const id of free) {
      if (first !== undefined && id !== first) {
        following.set(id, first);
      }
    }
  }
  const all = [...state.nodes.values()].filter((node) => {
    if (node.kind !== 'window' || effectiveState(state.nodes, node.id)?.active !== true) {
      return false;
    }
    // A window inside another window moves with it.
    for (let up = node.parentId; up !== null; up = state.nodes.get(up)?.parentId ?? null) {
      if (state.nodes.get(up)?.kind === 'window') {
        return false;
      }
    }
    return true;
  });
  const windows = all.filter((node) => !node.flags.locked && !following.has(node.id));
  const key = (node: NodeRecord) =>
    [[...node.tags].sort().join(','), keyOf(node), node.label ?? node.id, node.id] as const;
  windows.sort((a, b) => {
    const [ka, kb] = [key(a), key(b)];
    for (let i = 0; i < ka.length; i += 1) {
      const order = (ka[i] ?? '').localeCompare(kb[i] ?? '', 'en', { numeric: true });
      if (order !== 0) {
        return order;
      }
    }
    return 0;
  });
  const arranged = new Set(windows.map((node) => node.id));
  // A window stacks only on one that stacks on none: one the host stacks on a window not arranged,
  // on itself or on a stacked window belongs to nothing here.
  const wanted = new Map<Id, Id>();
  for (const { id } of windows) {
    const base = stacksOn(id);
    if (base !== null && base !== id && (arranged.has(base) || following.has(base))) {
      wanted.set(id, base);
    }
  }
  const baseOf = new Map([...wanted].filter(([, base]) => !wanted.has(base)));
  const besideOf = new Map<Id, Id>();
  for (const node of windows) {
    const beside = baseOf.has(node.id) ? null : (rules.beside?.(node) ?? null);
    if (beside !== null && beside !== node.id && (arranged.has(beside) || following.has(beside))) {
      besideOf.set(node.id, beside);
    }
  }
  /** What a window belongs to, up to the one it all starts from; null round a ring of them. */
  const startOf = (id: Id): Id | null => {
    const seen = new Set<Id>();
    for (let at = id; ;) {
      if (seen.has(at)) {
        return null;
      }
      seen.add(at);
      const up = baseOf.get(at) ?? besideOf.get(at) ?? following.get(at);
      if (up === undefined) {
        return at;
      }
      at = up;
    }
  };
  for (const { id } of windows) {
    // Windows that belong to each other in a ring: the first of them starts a place of its own.
    if (startOf(id) === null) {
      besideOf.delete(id);
    }
  }
  const limits = roomLimitsOf(state);
  /** A distance arranging is given for window `id`, refused outside the room's floor. */
  const onFloor = (id: Id, floor: number): number => {
    if (!(Number.isFinite(floor) && floor >= limits.nearest && floor <= limits.farthest)) {
      throw new RangeError(
        `window "${id}" is to be arranged ${String(floor)} units out, outside the room's floor (${String(limits.nearest)} to ${String(limits.farthest)})`,
      );
    }
    return floor;
  };
  const now = wallOf(state, eye, rules.measure);
  const boundsOf = ({ bounds }: NodeRecord) => [bounds[0], bounds[1]] as const;
  /** How a window is drawn `floor` units out, by its own size. */
  const cardOf = (node: NodeRecord, floor: number): WallCard => {
    const card = cardOn(now, node.id, boundsOf(node), floor);
    if (card === null) {
      throw new Error(`window "${node.id}" has no placement to arrange it from`);
    }
    return card;
  };
  /** Where a window's card stands on the wall now, and how far out. */
  const standsAt = (id: Id) => {
    const place = roomPlaceOf(state, id, eye);
    return { ...onWall(state.world, place.heading, place.height), floor: place.floor };
  };
  const placed = new Map<Id, WallPlace>();
  const look = onWall(state.world, headingOf(camera.rotation), eye[1]);
  /** What of the wall is taken: by windows that keep their places, and by each place laid. */
  const taken = now.windows
    .filter(({ id }) => !arranged.has(id) && !following.has(id))
    .map(stretchOf);
  const apart = Math.max(rules.gap, rules.besideGap);
  let next = look.across;
  windows
    .filter((node) => !baseOf.has(node.id) && !besideOf.has(node.id))
    .forEach((start, i) => {
      // The place is laid by itself, its first window straight ahead, then stood in the row.
      const { floor, rise } = distances.circle(start, i);
      const own = cardOf(start, onFloor(start.id, floor));
      const laid: WallWindow[] = [];
      const at = new Map<Id, WallPlace>();
      const lay = (id: Id, put: WallPlace) => {
        at.set(id, put);
        laid.push({ id, outline: put.outline, floor: put.floor });
        // The windows of its group that follow it, each where it stands beside it now.
        const from = standsAt(id);
        for (const [follower, lead] of following) {
          const node = nodeOf(follower);
          if (lead !== id || node.flags.locked || at.has(follower)) {
            continue;
          }
          const was = standsAt(follower);
          const out = Math.min(
            limits.farthest,
            Math.max(limits.nearest, was.floor + put.floor - from.floor),
          );
          const card = cardOf(node, out);
          lay(
            follower,
            placedBy(
              {
                across: put.card.across + was.across - from.across,
                height: put.card.height + was.height - from.height + card.bar / 2,
                width: card.size[0],
                down: card.size[1],
              },
              card.bar,
              out,
              boundsOf(node),
            ),
          );
        }
      };
      lay(
        start.id,
        placedBy(
          {
            across: 0,
            height: look.height + rise + own.bar / 2,
            width: own.size[0],
            down: own.size[1],
          },
          own.bar,
          floor,
          boundsOf(start),
        ),
      );
      // What belongs to what stands here: on it first, then beside it, and so on from those.
      for (let more = true; more;) {
        more = false;
        for (const node of windows) {
          const base = baseOf.get(node.id);
          if (base === undefined || at.has(node.id) || !at.has(base)) {
            continue;
          }
          const far = distances.stacked(node);
          const put = placeInStyle(wallWith(now, laid), base, {
            style: rules.style?.(node, nodeOf(base)) ?? 'stack',
            height: node.bounds[1],
            size: rules.columnSize?.(node, nodeOf(base)) ?? boundsOf(nodeOf(base)),
            floor: far === null ? undefined : onFloor(node.id, far),
          });
          if (put === null) {
            throw new Error(`window "${node.id}" cannot be put on "${base}": it has no placement`);
          }
          lay(node.id, put);
          more = true;
        }
        const beside = windows.find((node) => {
          const to = besideOf.get(node.id);
          return to !== undefined && !at.has(node.id) && at.has(to);
        });
        const to = beside === undefined ? undefined : besideOf.get(beside.id);
        if (beside !== undefined && to !== undefined) {
          const put = besidePlace(wallWith(now, laid), to, boundsOf(beside), rules.besideGap);
          if (put === null) {
            throw new Error(`window "${beside.id}" cannot stand beside "${to}"`);
          }
          lay(beside.id, put);
          more = true;
        }
      }
      const [from, upTo] = laid
        .map(stretchOf)
        .reduce(([a, b], [c, d]) => [Math.min(a, c), Math.max(b, d)]);
      const width = upTo - from;
      // The first place has its first window straight ahead; each other stands against the last.
      const wants = i === 0 ? next + (from + upTo) / 2 : next + width / 2;
      const middle = apartAt(taken, { size: [width, 0], look: wants, gap: apart });
      const shift = middle - (from + upTo) / 2;
      for (const [id, put] of at) {
        placed.set(
          id,
          placedBy(
            { ...put.outline, across: put.outline.across + shift },
            2 * (put.outline.height - put.card.height),
            put.floor,
            put.bounds,
          ),
        );
      }
      taken.push([from + shift, upTo + shift]);
      next = upTo + shift + apart;
    });
  if (placed.size === 0) {
    return [];
  }
  // The world, large enough for all of them where they now stand, then each at its place in it.
  const { world, commands: sizing } = fittedWorld(state.world, [], rules.gap, state.world.least, [
    ...now.windows.filter(({ id }) => !placed.has(id)).map((each) => each.outline),
    ...[...placed.values()].map((put) => put.outline),
  ]);
  const commands: SceneCommand[] = [...sizing];
  for (const [id, put] of placed) {
    const node = nodeOf(id);
    const transform = standingInRoom(state, id, eye, inRoom(world, put.card, put.floor));
    if (transform === null) {
      throw new Error(`window "${id}" cannot be placed: its group's placement is singular`);
    }
    const [width, height] = put.bounds;
    const sized = width !== node.bounds[0] || height !== node.bounds[1];
    commands.push({
      type: 'node.patch',
      id,
      transform,
      ...(sized ? { bounds: [width, height, node.bounds[2]] as const } : {}),
    });
  }
  return commands;
}

/** What a marker's drag snaps with, while magnetic positioning is on. */
export interface MarkerSnap {
  /** Magnetic positioning's settings. */
  readonly settings: SnapSettings;
  /** The rings round the camera, nearest first, in world units along the floor. */
  readonly rings: readonly number[];
  /** How the panorama draws its cards, to measure windows by. */
  readonly measure: CardMeasure;
}

/**
 * A marker being dragged: each move previews the window moved on the ground as far as the pointer
 * moved from where it grabbed the marker, so the grabbed point stays under the pointer; letting go
 * commits the last accepted one as one transaction; cancelling discards it, and the window is where
 * it was. Nothing moves before the pointer does. While magnetic positioning is on (`snap` gives its
 * settings), each place is snapped to the windows beside it first, as a move in the panorama is.
 */
export class MarkerDrag {
  /** The window dragged. */
  readonly nodeId: Id;
  readonly #workspace: WorkspaceReader & WorkspaceMutator;
  readonly #previewId: string;
  readonly #eye: Vec3;
  /** The ground point the marker was grabbed by, and where the window stood then. */
  readonly #grabbed: readonly [number, number];
  readonly #from: readonly [number, number];
  #last: SceneCommand[] | null = null;
  /** Where the last preview shows the window. */
  #lastPlace: RoomPlace | null = null;
  #ended = false;
  readonly #snap: (() => MarkerSnap | null) | null;
  readonly #neighbours: readonly SnapBox[];
  #snapped: Snap = NO_SNAP;

  constructor(
    workspace: WorkspaceReader & WorkspaceMutator,
    viewportId: Id,
    nodeId: Id,
    grabbed: readonly [number, number],
    snap: (() => MarkerSnap | null) | null = null,
  ) {
    const state = workspace.getState();
    const viewport = state.viewports.get(viewportId);
    const camera = viewport === undefined ? undefined : state.cameras.get(viewport.cameraId);
    if (camera === undefined) {
      throw new Error(`viewport "${viewportId}" has no camera`);
    }
    if (state.nodes.get(nodeId)?.kind !== 'window') {
      throw new Error(`no window "${nodeId}" to drag`);
    }
    const [gx, gz] = grabbed;
    if (!Number.isFinite(gx) || !Number.isFinite(gz)) {
      throw new RangeError(
        `grabbed must be a finite ground point (got ${String(gx)}, ${String(gz)})`,
      );
    }
    const at = worldOrigin(placementOf(state, nodeId));
    this.#workspace = workspace;
    this.nodeId = nodeId;
    this.#eye = camera.position;
    this.#grabbed = [gx, gz];
    this.#from = [at[0], at[2]];
    this.#previewId = `swf.map/${nodeId}/${String(state.revision)}`;
    this.#snap = snap;
    const magnet = snap?.() ?? null;
    this.#neighbours =
      magnet === null ? [] : snapNeighbours(state, nodeId, camera.position, magnet.measure);
  }

  /** The snap in force at the last place previewed. */
  get snap(): Snap {
    return this.#snapped;
  }

  /**
   * Previews the window moved as far as the pointer moved, the pointer now over ground point
   * (x, z); back where it grabbed, the window is where it was. False when the move was refused (a
   * lock, say).
   */
  moveTo(x: number, z: number): boolean {
    if (this.#ended) {
      throw new Error('the drag has ended');
    }
    const [dx, dz] = [x - this.#grabbed[0], z - this.#grabbed[1]];
    if (dx === 0 && dz === 0) {
      if (this.#last !== null) {
        this.#workspace.cancelPreview(this.#previewId, 'host');
        this.#last = null;
      }
      return true;
    }
    const state = this.#workspace.getState();
    const eye = this.#eye;
    const limits = roomLimitsOf(state);
    let place = models.floorDrop(
      limits,
      roomPlaceOf(state, this.nodeId, eye),
      this.#from[0] + dx - eye[0],
      this.#from[1] + dz - eye[2],
    );
    const magnet = this.#snap?.() ?? null;
    this.#snapped = NO_SNAP;
    if (magnet !== null) {
      const box = boxOf(state, this.nodeId, eye, magnet.measure, place);
      const resolved =
        box === null
          ? NO_SNAP
          : resolveSnap(
              box,
              this.#neighbours,
              magnet.settings,
              magnet.rings,
              limits.height,
              magnet.measure,
              // A drag on the radar moves the window along the floor: nearer or farther too.
              { grip: { kind: 'move', outward: true }, free: false },
            );
      place = resolved.constraints.length === 0 ? place : snappedPlace(place, resolved, limits);
      this.#snapped = resolved;
    }
    const transform = standingInRoom(state, this.nodeId, eye, place);
    if (transform === null) {
      return false;
    }
    const commands: SceneCommand[] = [{ type: 'node.patch', id: this.nodeId, transform }];
    const result = this.#workspace.preview(this.#previewId, commands, { source: 'user' });
    if (result.status === 'previewed') {
      this.#last = commands;
      this.#lastPlace = place;
      return true;
    }
    return false;
  }

  /**
   * Commits where it was last previewed, kept clear of the windows near it on the floor when
   * magnetic positioning put it on a spoke ({@link spacedPlace}); null when it never moved.
   */
  commit(): TxResult | null {
    this.#ended = true;
    if (this.#last === null) {
      return null;
    }
    let commands = this.#last;
    const magnet = this.#snap?.() ?? null;
    if (magnet !== null && this.#lastPlace !== null) {
      const state = this.#workspace.getState();
      const spaced = spacedPlace(
        this.#lastPlace,
        this.#snapped,
        this.#neighbours,
        magnet.settings,
        roomLimitsOf(state),
      );
      if (spaced.place !== this.#lastPlace) {
        const transform = standingInRoom(state, this.nodeId, this.#eye, spaced.place);
        if (transform !== null) {
          commands = [{ type: 'node.patch', id: this.nodeId, transform }];
          this.#snapped = spaced.snap;
        }
      }
    }
    return this.#workspace.transaction(commands, { source: 'user', previewId: this.#previewId });
  }

  /** Ends the drag without a change: the preview is discarded, and the window is where it was. */
  cancel(): void {
    if (this.#ended) {
      return;
    }
    this.#ended = true;
    if (this.#last !== null) {
      this.#workspace.cancelPreview(this.#previewId, 'escape');
    }
  }
}

/** A part linked to the window it came from, as the panorama draws it. */
export interface PartLink {
  /** The part's ID. */
  readonly part: Id;
  /** The ID of the window it came from. */
  readonly origin: Id;
  /**
   * The line between them in the view's CSS pixels, the shortest way round and up or down the
   * world: in runs, broken where it leaves the view or crosses a seam.
   */
  readonly runs: readonly (readonly (readonly [number, number])[])[];
}

/** How many pieces a link's line is drawn in. */
/**
 * The runs a line through these places (offsets from the camera), in order, is drawn in, in view
 * pixels: each place at its image nearest the one before, a run broken where the line leaves the
 * view or jumps across it (at a seam: more than half a turn across, or half the world's height
 * down).
 */
export function traced(
  projection: Projection,
  view: ViewGeometry,
  offsets: readonly Vec3[],
): [number, number][][] {
  const runs: [number, number][][] = [];
  let run: [number, number][] = [];
  const { across, down } = projection.periods(view);
  for (const offset of offsets) {
    const images = projection.projectOffset(offset, view).images;
    const last = run.at(-1);
    const image =
      last === undefined
        ? images[0]
        : [...images].sort(
            (p, q) =>
              Math.hypot(p[0] - last[0], p[1] - last[1]) -
              Math.hypot(q[0] - last[0], q[1] - last[1]),
          )[0];
    if (
      image === undefined ||
      (last !== undefined &&
        (Math.abs(image[0] - last[0]) > across / 2 || Math.abs(image[1] - last[1]) > down / 2))
    ) {
      if (run.length > 1) {
        runs.push(run);
      }
      run = image === undefined ? [] : [[image[0], image[1]]];
    } else {
      run.push([image[0], image[1]]);
    }
  }
  if (run.length > 1) {
    runs.push(run);
  }
  return runs;
}

const LINK_STEPS = 32;

/**
 * Every part in the scene linked to the window it came from ({@link partOf}, under the host's
 * `partKey`), as the viewport's projection draws the line between their centres: places turned,
 * raised and moved out evenly from one to the other the shortest way round and up or down the
 * world, each placed at its image nearest the last one, so the line follows the view and breaks
 * only where it leaves it or crosses a seam.
 */
export function partLinks(
  state: SceneState,
  viewportId: Id,
  projections: { get(id: string): ProjectionModule | undefined },
  partKey: string,
): PartLink[] {
  const view = viewGeometryOf(state, viewportId);
  const module = projections.get(view.projectionId);
  const viewport = state.viewports.get(viewportId);
  const camera = viewport === undefined ? undefined : state.cameras.get(viewport.cameraId);
  if (module === undefined || camera === undefined) {
    throw new Error(`viewport "${viewportId}" cannot be drawn in`);
  }
  const projection = projectionFor(module, view);
  const eye = camera.position;
  const world = state.world.height;
  /** Where a window stands round the camera: heading, height above it and floor distance. */
  const placeOf = (id: Id) => {
    const m = worldMatrix(state.nodes, id);
    if (m === undefined) {
      return null;
    }
    const [x, z] = [m[12] - eye[0], m[14] - eye[2]];
    return { heading: Math.atan2(x, -z), rise: m[13] - eye[1], floor: Math.hypot(x, z) };
  };
  const links: PartLink[] = [];
  for (const node of state.nodes.values()) {
    const origin = partOf(node, partKey);
    if (
      node.kind !== 'window' ||
      effectiveState(state.nodes, node.id)?.active !== true ||
      origin === null
    ) {
      continue;
    }
    const from = placeOf(node.id);
    const to = placeOf(origin);
    if (from === null || to === null) {
      continue;
    }
    // The shortest way round, and up or down the world.
    const turn = models.wrap(to.heading - from.heading, 2 * Math.PI);
    const rise = models.wrap(to.rise - from.rise, world);
    const offsets: Vec3[] = [];
    for (let i = 0; i <= LINK_STEPS; i += 1) {
      const t = i / LINK_STEPS;
      const heading = from.heading + turn * t;
      const floor = from.floor + (to.floor - from.floor) * t;
      const up = from.rise + rise * t;
      if (floor > 0 || up !== 0) {
        offsets.push([floor * Math.sin(heading), up, -floor * Math.cos(heading)]);
      }
    }
    const runs = traced(projection, view, offsets);
    links.push({ part: node.id, origin, runs });
  }
  return links;
}
