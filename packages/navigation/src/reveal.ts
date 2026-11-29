import type { Id, SceneState } from '@swf/core';
import { worldMatrix } from '@swf/core';
import { mat4FromTransform } from '@swf/math';
import { models } from '@swf/models';
import type { RepresentationPolicy } from '@swf/presentation';
import { outlineOf, viewGeometryOf } from '@swf/presentation';
import type { GeometryOf, ProjectionModule } from '@swf/projections';
import { cameraRotation, headingPitchOf, projectorOf } from '@swf/projections';

/**
 * Bringing a window into view (the radar's Centre on, a window's Centre the view on it, a host
 * turning to one): the camera turned to face the window and looking up or down as far as its
 * outline, its card with its title bar as the view draws it, needs to be in sight. A window wholly
 * in view already keeps the pitch; one partly out of view is centred down the view, or, taller than
 * the view, has its title bar at the view's top. A card standing so high or low, and so tall, that
 * no pitch from straight down to straight up brings its title bar into view is shown in focus
 * instead, which scales it to the view (the Lean model `Swf.Room.revealLook`). Nothing moves but
 * the camera.
 */

/** Where the camera looks to bring a window into view: its heading and pitch, in radians. */
export interface Look {
  /** Radians to the right of straight ahead. */
  readonly heading: number;
  /** Radians above the horizon: as near as the pitch goes, when the window is to be focused. */
  readonly pitch: number;
  /** No pitch brings the window's title bar into view: it is to be shown in focus. */
  readonly focus: boolean;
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
  const eye: readonly [number, number, number] = [
    view.camera[12],
    view.camera[13],
    view.camera[14],
  ];
  const x = world[12] - eye[0];
  const z = world[14] - eye[2];
  // Straight above or below the eye a window has no heading of its own: the camera keeps its own.
  const viewport = state.viewports.get(viewportId);
  const camera = viewport === undefined ? undefined : state.cameras.get(viewport.cameraId);
  if (camera === undefined) {
    throw new Error(`viewport "${viewportId}" has no camera`);
  }
  const now = headingPitchOf(camera.rotation);
  const heading = Math.hypot(x, z) === 0 ? now.heading : Math.atan2(x, -z);
  const pitch = models.readPitch(now.pitch);
  // The window's outline is measured with the camera turned to face it and looking at its centre,
  // where the view draws it whatever its size, and moved to where it stands at the camera's pitch
  // now: the picture moves down `perRadian` pixels for each radian the camera looks further up,
  // and a window's height on the view does not follow the heading.
  const elevation = models.keepPitch(Math.atan2(world[13] - eye[1], Math.hypot(x, z)));
  const perRadian =
    view.height / module.create(view.projectionConfig).describeDomain().verticalCoverage;
  const facing = {
    ...view,
    camera: mat4FromTransform({
      position: camera.position,
      rotation: cameraRotation(heading, elevation),
      scale: [1, 1, 1],
    }),
  };
  const surfaces = new Set(node.surfaceIds);
  const drawn = projectorOf(module)
    .project(state, facing, geometry, representation)
    .filter((f) => surfaces.has(f.surfaceId) && f.ordinal === 0);
  if (drawn.length === 0) {
    // Nothing of it is drawn even looking at it (no surface shown, or nearer than the camera's
    // near plane): the camera turns to it and keeps its pitch.
    return { heading, pitch, focus: false };
  }
  const shift = (pitch - elevation) * perRadian;
  let top = Infinity;
  let bottom = -Infinity;
  for (const fragment of drawn) {
    const [, y, , h] = outlineOf(fragment);
    top = Math.min(top, y + shift);
    bottom = Math.max(bottom, y + h + shift);
  }
  const facts = { pitch, top, bottom, height: view.height, perRadian };
  const look = models.revealLook(facts);
  return look.kind === 'pitch'
    ? { heading, pitch: look.to, focus: false }
    : { heading, pitch: models.revealPitch(facts), focus: true };
}
