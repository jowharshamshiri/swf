import type { Id, SceneState } from '@swf/core';
import { worldMatrix } from '@swf/core';
import { mat4FromTransform } from '@swf/math';
import { models } from '@swf/models';
import type { RepresentationPolicy } from '@swf/presentation';
import { outlineOf, viewGeometryOf } from '@swf/presentation';
import type { GeometryOf, ProjectionModule } from '@swf/projections';
import { cameraRotation, headingOf, projectorOf } from '@swf/projections';

/**
 * Bringing a window into view (the radar's Centre on, a window's Centre the view on it, a host
 * turning to one): the camera turned to face the window and moved up or down the world as far as
 * its outline, its card with its title bar as the view draws it, needs to be in sight. A window
 * wholly in view already keeps the camera's height; one partly out of view is centred down the
 * view, or, taller than the view, has its title bar at the view's top (the Lean model
 * `Swf.Room.revealHeight`). The world wraps up and down, so some height brings any window into
 * view. Nothing moves but the camera.
 */

/** Where the camera goes to bring a window into view: its heading and height. */
export interface Look {
  /** Radians to the right of straight ahead. */
  readonly heading: number;
  /** The camera's height in the world, wrapped by the world's height. */
  readonly height: number;
}

/**
 * The look that brings a window into view in a viewport, as the view draws it now: its cards sized
 * by `representation` (the viewport's policy, null for none) and each surface's geometry by
 * `geometry`. Throws an Error naming a window that has no place in the scene, or a viewport whose
 * projection is not among `projections`.
 */
export function revealLook(
  state: SceneState,
  viewportId: Id,
  windowId: Id,
  projections: { get(id: string): ProjectionModule | undefined },
  geometry: GeometryOf,
  representation: RepresentationPolicy | null,
): Look {
  const view = viewGeometryOf(state, viewportId);
  const module = projections.get(view.projectionId);
  if (module === undefined) {
    throw new Error(
      `viewport "${viewportId}" uses projection "${view.projectionId}", not registered`,
    );
  }
  const node = state.nodes.get(windowId);
  const world = worldMatrix(state.nodes, windowId);
  if (node === undefined || world === undefined) {
    throw new Error(`window "${windowId}" has no place to bring into view`);
  }
  const viewport = state.viewports.get(viewportId);
  const camera = viewport === undefined ? undefined : state.cameras.get(viewport.cameraId);
  if (camera === undefined) {
    throw new Error(`viewport "${viewportId}" has no camera`);
  }
  const [ex, ey, ez] = camera.position;
  const x = world[12] - ex;
  const z = world[14] - ez;
  // Straight above or below the eye a window has no heading of its own: the camera keeps its own.
  const heading = Math.hypot(x, z) === 0 ? headingOf(camera.rotation) : Math.atan2(x, -z);
  const height = models.wrap(ey, state.world.height);
  // How far the window stands above the camera, the short way round the world.
  const rise = models.wrap(world[13] - ey, state.world.height);
  const perUnit = module.create(view.projectionConfig).periods(view).heightScale;
  // The window's outline is measured with the camera turned to face it and at its height, where
  // the view draws it whole whatever its size, and moved to where it stands at the camera's height
  // now: the picture moves down `perUnit` pixels for each unit the camera moves up.
  const facing = {
    ...view,
    camera: mat4FromTransform({
      position: [ex, world[13], ez],
      rotation: cameraRotation(heading),
      scale: [1, 1, 1],
    }),
  };
  const surfaces = new Set(node.surfaceIds);
  const drawn = projectorOf(module)
    .project(state, facing, geometry, representation)
    .filter((f) => surfaces.has(f.surfaceId) && f.ordinal === 0);
  if (drawn.length === 0) {
    // Nothing of it is drawn even facing it (no surface shown, or nearer than the camera's near
    // plane): the camera turns to it and keeps its height.
    return { heading, height };
  }
  const shift = -rise * perUnit;
  let top = Infinity;
  let bottom = -Infinity;
  for (const fragment of drawn) {
    const [, y, , h] = outlineOf(fragment);
    top = Math.min(top, y + shift);
    bottom = Math.max(bottom, y + h + shift);
  }
  return {
    heading,
    height: models.revealHeight({
      height,
      top,
      bottom,
      rows: view.height,
      perUnit,
      world: state.world.height,
    }),
  };
}
