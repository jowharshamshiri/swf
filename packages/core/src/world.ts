import type { Mat4, Transform3D } from '@swf/math';
import {
  mat4Decompose,
  mat4FromTransform,
  mat4InvertAffine,
  mat4Multiply,
  quatFromAxisAngle,
  quatMultiply,
} from '@swf/math';
import { models } from '@swf/models';
import type { CameraRecord, Id, NodeRecord, WorldRecord } from './model.js';
import type { NodeLookup } from './query.js';
import { worldMatrix } from './query.js';

/**
 * What a change of the world's size does to what stands in it. The world goes round both ways;
 * opposite its middle it has a seam, and cut open there it is a wall, on which a window's place is
 * so many world units across and up. A change of size lets room in or takes it out at the seam and
 * leaves every place on the wall as it was. Across, a window stands at a heading, whose share of the
 * turn the world's width spans, so the same place on the wall is another heading in a wider world;
 * its height is its place up the wall already, taken modulo the world's height. The turn is round
 * the scene's vertical axis, the room's centre line.
 */

const TURN = 2 * Math.PI;

/** `value` brought by whole periods to within half a period of `middle`. */
function near(value: number, middle: number, period: number): number {
  const off = value - middle;
  // Left as it is when it lies there already: no rounding where nothing is to be done.
  return off >= -period / 2 && off < period / 2 ? value : middle + models.wrap(off, period);
}

/** Whether two worlds are of one size: what stands in one stands at the same records in the other. */
export function sameSize(a: WorldRecord, b: WorldRecord): boolean {
  return a.width === b.width && a.height === b.height;
}

/** Whether two worlds have the same least size. */
export function sameLeast(a: WorldRecord, b: WorldRecord): boolean {
  return a.least.width === b.least.width && a.least.height === b.least.height;
}

/** Whether two worlds are alike in every field. */
export function sameWorld(a: WorldRecord, b: WorldRecord): boolean {
  return (
    sameSize(a, b) &&
    sameLeast(a, b) &&
    a.middle.across === b.middle.across &&
    a.middle.height === b.middle.height
  );
}

/** A frozen copy of a world. */
export function freezeWorld(world: WorldRecord): WorldRecord {
  return Object.freeze({
    width: world.width,
    height: world.height,
    least: Object.freeze({ width: world.least.width, height: world.least.height }),
    middle: Object.freeze({ across: world.middle.across, height: world.middle.height }),
  });
}

/** Where a heading and a height lie on the wall of `world`, in world units. */
function onWall(world: WorldRecord, heading: number, height: number) {
  return {
    across: near((heading / TURN) * world.width, world.middle.across, world.width),
    height: near(height, world.middle.height, world.height),
  };
}

/** Whether a node stands in the room by itself: a window with no window above it. */
function standsAlone(nodes: NodeLookup, node: NodeRecord): boolean {
  if (node.kind !== 'window') {
    return false;
  }
  for (let id = node.parentId; id !== null;) {
    const above = nodes.get(id);
    if (above === undefined) {
      return true;
    }
    if (above.kind === 'window') {
      return false;
    }
    id = above.parentId;
  }
  return true;
}

/** A point and a rotation moved to the same place on the wall of `to`; null when nothing changes. */
function moved(
  from: WorldRecord,
  to: WorldRecord,
  m: Mat4,
): { readonly turned: number; readonly position: readonly [number, number, number] } | null {
  const [x, y, z] = [m[12], m[13], m[14]];
  const floor = Math.hypot(x, z);
  const heading = Math.atan2(x, -z);
  const at = onWall(from, heading, y);
  const turned =
    from.width === to.width || floor === 0 ? 0 : (at.across / to.width) * TURN - heading;
  if (turned === 0 && at.height === y) {
    return null;
  }
  const next = heading + turned;
  return {
    turned,
    position:
      turned === 0
        ? [x, at.height, z]
        : [floor * Math.sin(next), at.height, -floor * Math.cos(next)],
  };
}

/**
 * The node `node` as it stands at the same place on the wall once the world `from` is the size of
 * `to`, its parents read from `nodes`; `node` itself when it keeps its record: a group, a window
 * inside another (it goes with it), or a place that is the same record in both.
 */
export function resettledNode(
  nodes: NodeLookup,
  node: NodeRecord,
  from: WorldRecord,
  to: WorldRecord,
  now: number,
): NodeRecord {
  if (sameSize(from, to) || !standsAlone(nodes, node)) {
    return node;
  }
  const parent = node.parentId === null ? undefined : worldMatrix(nodes, node.parentId);
  const local = mat4FromTransform(node.transform);
  const change = moved(from, to, parent === undefined ? local : mat4Multiply(parent, local));
  if (change === null) {
    return node;
  }
  const turn = quatFromAxisAngle([0, 1, 0], -change.turned);
  let transform: Transform3D;
  if (parent === undefined || isIdentity(parent)) {
    transform = {
      position: change.position,
      rotation:
        change.turned === 0 ? node.transform.rotation : quatMultiply(turn, node.transform.rotation),
      scale: node.transform.scale,
    };
  } else {
    const world = mat4Multiply(parent, local);
    const spun = mat4Multiply(
      mat4FromTransform({ position: [0, 0, 0], rotation: turn, scale: [1, 1, 1] }),
      world,
    ) as unknown as number[];
    const placed = [...spun];
    [placed[12], placed[13], placed[14]] = change.position;
    const inverse = mat4InvertAffine(parent);
    const result =
      inverse === null ? null : mat4Decompose(mat4Multiply(inverse, placed as unknown as Mat4));
    if (result?.ok !== true) {
      throw new Error(
        `window "${node.id}" cannot keep its place: its group's placement is singular`,
      );
    }
    transform = result.transform;
  }
  return Object.freeze({
    ...node,
    transform: Object.freeze({
      position: Object.freeze([...transform.position] as const),
      rotation: Object.freeze([...transform.rotation] as const),
      scale: Object.freeze([...transform.scale] as const),
    }),
    updatedAt: now,
  });
}

/** The camera `camera` at the same place on the wall once the world `from` is the size of `to`. */
export function resettledCamera(
  camera: CameraRecord,
  from: WorldRecord,
  to: WorldRecord,
  now: number,
): CameraRecord {
  if (sameSize(from, to)) {
    return camera;
  }
  const look = mat4FromTransform({
    position: [0, 0, 0],
    rotation: camera.rotation,
    scale: [1, 1, 1],
  });
  const heading = Math.atan2(-look[8], look[10]);
  const at = onWall(from, heading, camera.position[1]);
  const turned = from.width === to.width ? 0 : (at.across / to.width) * TURN - heading;
  if (turned === 0 && at.height === camera.position[1]) {
    return camera;
  }
  return Object.freeze({
    ...camera,
    position: Object.freeze([camera.position[0], at.height, camera.position[2]] as const),
    rotation:
      turned === 0
        ? camera.rotation
        : Object.freeze(quatMultiply(quatFromAxisAngle([0, 1, 0], -turned), camera.rotation)),
    updatedAt: now,
  });
}

/**
 * The size `size`, or as much more as it takes for the windows of `nodes` that `counts` to keep
 * their places on the wall of `world`: none of them stands past the seam.
 */
export function roomyEnough(
  size: WorldRecord,
  world: WorldRecord,
  nodes: NodeLookup & Iterable<NodeRecord>,
  counts: (id: Id) => boolean,
): { readonly width: number; readonly height: number } {
  let [across, up] = [0, 0];
  for (const node of nodes) {
    if (!counts(node.id) || !standsAlone(nodes, node)) {
      continue;
    }
    const m = worldMatrix(nodes, node.id);
    if (m === undefined) {
      continue;
    }
    const at = onWall(world, Math.atan2(m[12], -m[14]), m[13]);
    across = Math.max(across, Math.abs(at.across - world.middle.across));
    up = Math.max(up, Math.abs(at.height - world.middle.height));
  }
  // A hair more than twice the farthest place, so it lies on its own side of the seam.
  const reach = (far: number) => 2 * far * (1 + 1e-9);
  return {
    width: Math.max(size.width, reach(across)),
    height: Math.max(size.height, reach(up)),
  };
}

function isIdentity(m: Mat4): boolean {
  return m.every((v, i) => v === (i % 5 === 0 ? 1 : 0));
}
