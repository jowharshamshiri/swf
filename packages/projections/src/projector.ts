import type { Id, ResolvedGeometry, SceneState } from '@swf/core';
import { effectiveState, makeError, SwfFailure, worldMatrix } from '@swf/core';
import type { Mat4, Quat } from '@swf/math';
import type {
  ProjectedFragment,
  Representation,
  RepresentationPolicy,
  ScreenRect,
  ViewGeometry,
  ViewProjector,
} from '@swf/presentation';
import {
  cardScale,
  cardScaleFor,
  DEFAULT_READING,
  frontFor,
  fragmentId,
  representationFor,
  TITLE_BAR_HEIGHT,
  viewGeometryIssue,
  windowCard,
} from '@swf/presentation';
import type { Projection, ProjectionModule } from './contract.js';

/**
 * Looks up a surface's geometry as placed in the scene being projected (a workspace's
 * `presentedGeometry`, say); undefined when there is none. It is only read, never retained past
 * the call it is given to.
 */
export type GeometryOf = (surfaceId: Id) => ResolvedGeometry | undefined;

/**
 * The configured projection a view uses, from the module the view names. Throws
 * {@link SwfFailure} (`INVALID_INPUT`, naming the viewport) when the view is malformed, names
 * another projection, or carries a configuration the module rejects. The projection is created
 * afresh on each call and holds no resources.
 */
export function projectionFor(module: ProjectionModule, view: ViewGeometry): Projection {
  const fail = (message: string): never => {
    throw new SwfFailure(
      makeError('INVALID_INPUT', `viewport "${view.viewportId}": ${message}`, {
        entityId: view.viewportId,
      }),
    );
  };
  const issue = viewGeometryIssue(view);
  if (issue !== null) {
    fail(issue);
  }
  if (view.projectionId !== module.id) {
    fail(`it uses projection "${view.projectionId}", not "${module.id}"`);
  }
  const configIssue = module.configIssue(view.projectionConfig);
  if (configIssue !== null) {
    fail(`projection "${module.id}" configuration ${configIssue}`);
  }
  return module.create(view.projectionConfig);
}

/** How far a rotation may be from none and still count as none. */
const UPRIGHT = 1e-9;

/** Whether a rotation turns nothing. */
function upright(q: Quat): boolean {
  return Math.abs(q[0]) <= UPRIGHT && Math.abs(q[1]) <= UPRIGHT && Math.abs(q[2]) <= UPRIGHT;
}

/** The length of a world matrix's column `i` (0 across, 1 up): the world scale along that axis. */
function axisScale(m: Mat4, i: 0 | 1): number {
  const o = 4 * i;
  return Math.hypot(m[o] ?? 0, m[o + 1] ?? 0, m[o + 2] ?? 0);
}

/**
 * Stage 4 for a projection module: every shown surface on its window's card. A window's card is a
 * flat, upright rectangle centred where the projection places the window's centre, its own size at
 * `CARD_PIXELS_PER_UNIT` times the card's scale: the card rules' (`cardScale`, by its
 * representation, its distance along the floor and the view's field of view, at the default
 * reading `DEFAULT_READING`), or the one the viewport's representation policy gives it (`scaleOf`,
 * which carries a host's own reading); its surfaces lie on it where they lie on the window, across
 * and up.
 * A card whose centre is past the view's edge still shows the part of it inside, and the room
 * wraps both ways by one rule: a card is drawn again a whole period away along each axis
 * (`Projection.periods`: a turn across, the world's height down) wherever that copy shows, so a
 * card across the seam behind the camera at the full circle, or across the world's top and bottom
 * in a view that shows them, is drawn on both sides, its widest part the native owner. Each copy
 * is as far from the eye as it is drawn. A window the view shows maximized (`ViewGeometry.maximized`)
 * is the only one drawn: its card is the whole view under its title bar, drawn at scale 1,
 * so its content is laid out at the view's own size, and in front; the others are not drawn at
 * all. A card drawn upright and facing the camera shows no rotation, and draws a surface
 * as its rectangle: a window or surface carrying a rotation of its own, or a surface of another
 * shape than `rect`, is placed `approximate`, so a host is told. A surface the scene
 * shows but that has no resolved geometry is an inconsistency, reported as {@link SwfFailure}
 * (`INVALID_INPUT`); so is a view {@link projectionFor} refuses. The projector returned is frozen
 * and stateless, with the module's profile.
 */
export function projectorOf(module: ProjectionModule): ViewProjector {
  return Object.freeze({
    profile: module.profile,
    project(
      scene: SceneState,
      view: ViewGeometry,
      geometry: GeometryOf,
      representation: RepresentationPolicy | null,
    ): ProjectedFragment[] {
      const projection = projectionFor(module, view);
      const domain = projection.describeDomain();
      const fieldOfView = (domain.fieldOfView * 180) / Math.PI;
      const eye = [view.camera[12], view.camera[13], view.camera[14]] as const;
      const fragments: ProjectedFragment[] = [];
      if (view.maximized !== null) {
        return maximizedFragments(scene, view, geometry, view.maximized, eye);
      }
      for (const surfaceId of shownSurfaces(scene)) {
        const surface = scene.surfaces.get(surfaceId);
        const node = surface === undefined ? undefined : scene.nodes.get(surface.ownerNodeId);
        const world =
          surface === undefined ? undefined : worldMatrix(scene.nodes, surface.ownerNodeId);
        if (surface === undefined || node === undefined || world === undefined) {
          continue;
        }
        const placed = resolved(scene, geometry, surfaceId);
        const offset = [world[12] - eye[0], world[13] - eye[1], world[14] - eye[2]] as const;
        if (!(Math.hypot(...offset) > 0)) {
          continue;
        }
        const context = { scene, view, surfaceId, nodeId: node.id };
        const shown: Representation =
          representation === null ? 'full' : representationFor(representation, context);
        const floor = Math.hypot(offset[0], offset[2]);
        const semantic = representation !== null;
        // The card rules' own scale, at the default reading: a host's own reading is its
        // representation policy's.
        const natural = cardScale(shown, floor, fieldOfView, semantic, DEFAULT_READING);
        const card = windowCard({
          bounds: [node.bounds[0], node.bounds[1]],
          worldScale: [axisScale(world, 0), axisScale(world, 1)],
          floor,
          representation: shown,
          fieldOfView,
          semantic,
          reading: DEFAULT_READING,
          scale: representation === null ? natural : cardScaleFor(representation, context, natural),
        });
        const { scale } = card;
        const front = representation === null ? false : frontFor(representation, context);
        const [cx, cy] = projection.placeOffset(offset, view);
        const periods = projection.periods(view);
        // The window's own units to the card's pixels, across and up.
        const [toX, toY] = card.perUnit;
        const cardWidth = card.width;
        const cardHeight = card.height;
        const [sx, sy] = surface.transform.position;
        const surfaceWidth = surface.bounds[0] * surface.transform.scale[0] * toX;
        const surfaceHeight = surface.bounds[1] * surface.transform.scale[1] * toY;
        const fidelity =
          upright(node.transform.rotation) &&
          upright(surface.transform.rotation) &&
          placed.kind === 'rect' &&
          placed.fidelity === 'exact'
            ? 'exact'
            : 'approximate';
        // Each place the card is drawn at: its own, and every copy a whole period away along
        // either axis that shows. Its height above the eye is the one its row is drawn at.
        const rise = (view.height / 2 - cy) / periods.heightScale;
        const copies = copiesOf(cx, periods.across, cardWidth, view.width)
          .flatMap((x) =>
            copiesOf(cy, periods.down, cardHeight, view.height).map((y) => ({ x, y })),
          )
          .map(({ x, y }) => {
            const card: ScreenRect = [x - cardWidth / 2, y - cardHeight / 2, cardWidth, cardHeight];
            const bounds: ScreenRect = [
              x + sx * toX - surfaceWidth / 2,
              y - sy * toY - surfaceHeight / 2,
              surfaceWidth,
              surfaceHeight,
            ];
            const up = rise + (cy - y) / periods.heightScale;
            return { card, bounds, shown: visibleArea(bounds, view), depth: Math.hypot(floor, up) };
          })
          .filter(
            (c) =>
              c.shown > 0 &&
              c.depth > 0 &&
              c.depth >= view.near &&
              (view.far === null || c.depth <= view.far),
          )
          // The widest part first: it is the native owner.
          .sort((a, b) => b.shown - a.shown);
        copies.forEach((c, ordinal) => {
          fragments.push({
            id: fragmentId(view.viewportId, surfaceId, ordinal),
            surfaceId,
            viewportId: view.viewportId,
            ordinal,
            bounds: c.bounds,
            card: c.card,
            scale,
            representation: shown,
            depth: c.depth,
            geometricFidelity: fidelity,
            nativeOwner: ordinal === 0,
            front,
          });
        });
      }
      return fragments;
    },
  });
}

/**
 * The fragments of a window shown maximized: its card the whole view under its title bar, at scale
 * 1, in front; its surfaces lie on it where they lie on the window, across and up, so a surface
 * that fills its window fills the view.
 */
function maximizedFragments(
  scene: SceneState,
  view: ViewGeometry,
  geometry: GeometryOf,
  windowId: Id,
  eye: readonly [number, number, number],
): ProjectedFragment[] {
  const node = scene.nodes.get(windowId);
  const world = worldMatrix(scene.nodes, windowId);
  if (node === undefined || world === undefined) {
    throw new SwfFailure(
      makeError(
        'INVALID_INPUT',
        `viewport "${view.viewportId}" shows window "${windowId}" maximized, which is not in the scene`,
        { workspaceId: scene.workspaceId, entityId: windowId },
      ),
    );
  }
  const card: ScreenRect = [
    0,
    TITLE_BAR_HEIGHT,
    view.width,
    Math.max(0, view.height - TITLE_BAR_HEIGHT),
  ];
  const toX = card[2] / Math.max(1e-9, node.bounds[0]);
  const toY = card[3] / Math.max(1e-9, node.bounds[1]);
  const [cx, cy] = [card[0] + card[2] / 2, card[1] + card[3] / 2];
  const depth = Math.max(
    view.near,
    Math.hypot(world[12] - eye[0], world[13] - eye[1], world[14] - eye[2]),
  );
  const fragments: ProjectedFragment[] = [];
  for (const surfaceId of shownSurfaces(scene)) {
    const surface = scene.surfaces.get(surfaceId);
    if (surface?.ownerNodeId !== windowId) {
      continue;
    }
    const placed = resolved(scene, geometry, surfaceId);
    const [sx, sy] = surface.transform.position;
    const width = surface.bounds[0] * surface.transform.scale[0] * toX;
    const height = surface.bounds[1] * surface.transform.scale[1] * toY;
    fragments.push({
      id: fragmentId(view.viewportId, surfaceId, 0),
      surfaceId,
      viewportId: view.viewportId,
      ordinal: 0,
      bounds: [cx + sx * toX - width / 2, cy - sy * toY - height / 2, width, height],
      card,
      scale: 1,
      representation: 'full',
      depth,
      geometricFidelity:
        upright(node.transform.rotation) &&
        upright(surface.transform.rotation) &&
        placed.kind === 'rect' &&
        placed.fidelity === 'exact'
          ? 'exact'
          : 'approximate',
      nativeOwner: true,
      front: true,
    });
  }
  return fragments;
}

/**
 * The centres along one axis a card of `size` pixels centred at `at` is drawn at in a view
 * `extent` pixels long whose picture repeats every `period` pixels: its own, and each a whole
 * period away whose card reaches into the view.
 */
function copiesOf(at: number, period: number, size: number, extent: number): number[] {
  const first = Math.ceil((-size / 2 - at) / period);
  const last = Math.floor((extent + size / 2 - at) / period);
  const centres = [at];
  for (let k = first; k <= last; k += 1) {
    if (k !== 0) {
      centres.push(at + k * period);
    }
  }
  return centres;
}

/** The area of a rect inside the view. */
function visibleArea(rect: ScreenRect, view: ViewGeometry): number {
  const w = Math.min(view.width, rect[0] + rect[2]) - Math.max(0, rect[0]);
  const h = Math.min(view.height, rect[1] + rect[3]) - Math.max(0, rect[1]);
  return w > 0 && h > 0 ? w * h : 0;
}

/** The surfaces whose owner is effectively visible and that are themselves so. */
function* shownSurfaces(scene: SceneState): Generator<Id> {
  for (const surface of scene.surfaces.values()) {
    const owner = effectiveState(scene.nodes, surface.ownerNodeId);
    if (owner?.visible === true && surface.flags.visible) {
      yield surface.id;
    }
  }
}

function resolved(scene: SceneState, geometry: GeometryOf, surfaceId: Id): ResolvedGeometry {
  const g = geometry(surfaceId);
  if (g === undefined) {
    throw new SwfFailure(
      makeError('INVALID_INPUT', `surface "${surfaceId}" has no resolved geometry`, {
        workspaceId: scene.workspaceId,
        entityId: surfaceId,
      }),
    );
  }
  return g;
}
