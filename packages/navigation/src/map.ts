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
import type { WallPlace, WallWindow } from './wall.js';
import { cardOn, inRoom, onWall, wallOf, wallWith } from './wall.js';
import { fittedWorld, worldCommand } from './world-size.js';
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
 * What arranging puts on bases: the window a window stands on by default (`stackOn`, the host's:
 * null for a window standing on its own), how the windows on each base are arranged round it
 * (`style`), and how the view draws the cards, which they are measured by.
 */
export interface ArrangeStacks {
  /** The window `node` stands on by default, its base; null for a window standing on its own. */
  readonly stackOn: (node: NodeRecord) => Id | null;
  /** How window `node` is arranged on window `base`, beside the others arranged as it is. */
  readonly style: (node: NodeRecord, base: NodeRecord) => ArrangeStyle;
  /**
   * The width and height, in world units, window `node` is given in a block of columns on window
   * `base`; the base's own when left out.
   */
  readonly columnSize?: (node: NodeRecord, base: NodeRecord) => readonly [number, number];
  /** The room the world keeps free at its seam, in world units (`NavigationOptions.worldGap`). */
  readonly gap: number;
  /** How the view draws the cards, which the windows' outlines are measured by. */
  readonly measure: CardMeasure;
}

/**
 * The commands that arrange the windows round the camera, as one change: every window standing on
 * its own (not one nested in another window) that is not locked, in order of what it shows, then
 * the host's key for it (`keyOf`, such as its colour), then its name, spread evenly round the
 * whole circle from straight ahead of the camera, each at the distance along the floor and the
 * height `distances` gives it there. With `stacks`, a window the host stacks on another window
 * arranged on the circle is not on the circle: once the circle is laid, each such window goes on
 * its base in the same order, one at a time, at the distance `distances` gives it, its base's when
 * it gives none, as the base's style says: on a stack, as wide as its base, at the stack's nearer
 * end, edge to edge as the view draws them (`stackedPlace`, the Lean model `Swf.Stack`), so a
 * base's windows alternate above and below it; on a spiral, on the first place round the base
 * that no window covers, layer by layer and counter-clockwise from north, drawn its cell's size
 * (`spiralPlace`, the Lean model `Swf.Spiral`); in a block of columns above or below it, row by row
 * away from it, each the block's one size (`columnPlace`, the Lean model `Swf.Columns`). A group is arranged as one (`groups`, each lead
 * with the windows that follow it, `arrangeLeads` of the Lean model `Swf.Grouping`): its lead is
 * placed as any window is, and the windows following it take no place of their own, each keeping
 * its place relative to the lead (`moveTogether`). Locked windows keep their places. Throws a
 * RangeError for a distance outside the room's floor, naming the window; an Error for a window
 * whose group's placement cannot be inverted, or one with no free place round its base.
 */
export function arrangedAround(
  state: SceneState,
  viewportId: Id,
  distances: ArrangeDistances,
  keyOf: (node: NodeRecord) => string,
  stacks?: ArrangeStacks,
  groups: ReadonlyMap<Id, readonly Id[]> = new Map(),
): SceneCommand[] {
  const following = new Set([...groups.values()].flat());
  const viewport = state.viewports.get(viewportId);
  const camera = viewport === undefined ? undefined : state.cameras.get(viewport.cameraId);
  if (camera === undefined) {
    throw new Error(`viewport "${viewportId}" has no camera`);
  }
  const eye = camera.position;
  const start = headingOf(camera.rotation);
  const windows = [...state.nodes.values()].filter((node) => {
    if (node.kind !== 'window' || node.flags.locked || following.has(node.id)) {
      return false;
    }
    if (effectiveState(state.nodes, node.id)?.active !== true) {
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
  const key = (node: (typeof windows)[number]) =>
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
  // A window stacks only on a window that stands on the circle: one the host stacks on a window
  // not arranged, on itself or on another stacked window stands on the circle itself.
  const arranged = new Set(windows.map((node) => node.id));
  const wanted = new Map<Id, Id>();
  for (const node of windows) {
    const base = stacks?.stackOn(node) ?? null;
    if (base !== null && base !== node.id && arranged.has(base)) {
      wanted.set(node.id, base);
    }
  }
  const baseOf = new Map([...wanted].filter(([, base]) => !wanted.has(base)));
  const circle = windows.filter((node) => !baseOf.has(node.id));
  const limits = roomLimitsOf(state);
  const placed = new Map<Id, RoomPlace>();
  const stand = (id: Id, place: RoomPlace): Transform3D => {
    const transform = standingInRoom(state, id, eye, place);
    if (transform === null) {
      throw new Error(`window "${id}" cannot be placed: its group's placement is singular`);
    }
    return transform;
  };
  /** A distance arranging is given for window `id`, refused outside the room's floor. */
  const onFloor = (id: Id, floor: number): number => {
    if (!(Number.isFinite(floor) && floor >= limits.nearest && floor <= limits.farthest)) {
      throw new RangeError(
        `window "${id}" is to be arranged ${String(floor)} units out, outside the room's floor (${String(limits.nearest)} to ${String(limits.farthest)})`,
      );
    }
    return floor;
  };
  circle.forEach((node, i) => {
    const heading = start + (2 * Math.PI * i) / circle.length;
    const { floor, rise } = distances.circle(node, i);
    const distance = onFloor(node.id, floor);
    placed.set(
      node.id,
      models.floorDrop(
        limits,
        { ...roomPlaceOf(state, node.id, eye), height: eye[1] + rise },
        distance * Math.sin(heading),
        -distance * Math.cos(heading),
      ),
    );
  });
  // Each group's other windows, following its lead to where the lead was placed.
  for (const [lead, followers] of groups) {
    const to = placed.get(lead);
    const moving = followers.filter((id) => state.nodes.get(id)?.flags.locked === false);
    if (to === undefined || moving.length === 0) {
      continue;
    }
    const places = models.moveTogether(
      limits,
      moving.map((id) => roomPlaceOf(state, id, eye)),
      roomPlaceOf(state, lead, eye),
      to,
    );
    moving.forEach((id, i) => {
      const at = places[i];
      if (at === undefined) {
        throw new Error(`window "${id}" was not placed with its group`);
      }
      placed.set(id, at);
    });
  }
  if (stacks === undefined || baseOf.size === 0) {
    return [...placed].map(([id, place]) => ({
      type: 'node.patch' as const,
      id,
      transform: stand(id, place),
    }));
  }
  // Each stacked window is measured on the wall among the windows placed and those stacked before
  // it, where each now stands.
  const before = wallOf(state, eye, stacks.measure);
  const standingNow = before.windows
    .filter((each) => !baseOf.has(each.id))
    .map((each): WallWindow => {
      const place = placed.get(each.id);
      const node = state.nodes.get(each.id);
      const card =
        place === undefined || node === undefined
          ? null
          : cardOn(before, each.id, [node.bounds[0], node.bounds[1]], place.floor);
      if (place === undefined || card === null) {
        return each;
      }
      const middle = onWall(state.world, place.heading, place.height + card.bar / 2);
      return {
        id: each.id,
        outline: { ...middle, width: card.size[0], down: card.size[1] },
        floor: place.floor,
      };
    });
  const stacked = new Map<Id, WallPlace>();
  for (const node of windows) {
    const base = baseOf.get(node.id);
    const baseNode = base === undefined ? undefined : state.nodes.get(base);
    if (base === undefined || baseNode === undefined) {
      continue;
    }
    const own = distances.stacked(node);
    const put = placeInStyle(wallWith(before, standingNow), base, {
      style: stacks.style(node, baseNode),
      height: node.bounds[1],
      size: stacks.columnSize?.(node, baseNode) ?? [baseNode.bounds[0], baseNode.bounds[1]],
      floor: own === null ? undefined : onFloor(node.id, own),
    });
    if (put === null) {
      throw new Error(`window "${node.id}" cannot be put on "${base}": it has no placement`);
    }
    stacked.set(node.id, put);
    standingNow.push({ id: node.id, outline: put.outline, floor: put.floor });
  }
  // The world, large enough for all of them where they now stand, then each at its place in it.
  const world = fittedWorld(
    state.world,
    [],
    stacks.gap,
    state.world.least,
    standingNow.map((each) => each.outline),
  );
  const commands: SceneCommand[] = world === state.world ? [] : [worldCommand(world)];
  for (const [id, place] of placed) {
    const at = onWall(state.world, place.heading, place.height);
    commands.push({
      type: 'node.patch',
      id,
      transform: stand(id, inRoom(world, at, place.floor)),
    });
  }
  for (const [id, put] of stacked) {
    const node = state.nodes.get(id);
    if (node === undefined) {
      throw new Error(`no window "${id}"`);
    }
    commands.push({
      type: 'node.patch',
      id,
      transform: stand(id, inRoom(world, put.card, put.floor)),
      bounds: [put.bounds[0], put.bounds[1], node.bounds[2]],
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
