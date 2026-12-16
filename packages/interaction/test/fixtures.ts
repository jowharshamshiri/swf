import type { SceneCommand, Workspace, WorkspaceOptions } from '@swf/core';
import { createWorkspace, worldMatrix } from '@swf/core';
import type { Quat, Vec3 } from '@swf/math';
import { mat4TransformPoint } from '@swf/math';
import type { RepresentationPolicy, ScreenRect } from '@swf/presentation';
import { createPresentationRegistry, TITLE_BAR_HEIGHT, viewGeometryOf } from '@swf/presentation';
import type { ProjectionRegistry } from '@swf/projections';
import { createProjectionRegistry, projectorOf, torusAt } from '@swf/projections';
import type {
  InteractionEvent,
  InteractionRouter,
  InteractionRouterOptions,
  SyntheticInput,
} from '../src/index.js';
import { createInteractionRouter, createSyntheticInput } from '../src/index.js';

export const W = 800;
export const H = 400;
/** The world's height in the fixture's workspace: at 360° across, {@link H} / 20 pixels a unit down. */
export const WORLD = 20;
/** The world's width in the fixture's workspace: at 360° across, a turn spans {@link W}. */
export const WORLD_WIDTH = 40;
/**
 * The torus panorama read at 90°, so a world unit is 80 × 90 / 360 = 20 pixels at the full circle:
 * the fixture's world a turn across and its height down.
 */
export const torus = torusAt(90);

/** A window: a node with one content surface inset from its frame. */
export interface WindowPlacement {
  readonly id: string;
  /** Radians right of -Z. */
  readonly heading: number;
  readonly distance: number;
  readonly y?: number;
  /** Frame size. Default [2, 1.2]. */
  readonly size?: readonly [number, number];
  /** How much smaller than the frame the surface is, each way. Default 0.4. */
  readonly inset?: number;
  /** A rotation of its own; default none, upright as the room stands windows. */
  readonly rotation?: Quat;
  readonly parentId?: string;
  readonly priority?: number;
  readonly interaction?: 'content' | 'none';
}

export function windowCommands(placements: readonly WindowPlacement[]): SceneCommand[] {
  return placements.flatMap((p): SceneCommand[] => {
    const [w, h] = p.size ?? [2, 1.2];
    return [
      {
        type: 'node.create',
        node: {
          id: p.id,
          kind: 'window',
          bounds: [w, h, 0.01],
          ...(p.parentId === undefined ? {} : { parentId: p.parentId }),
          ...(p.priority === undefined ? {} : { flags: { presentationPriority: p.priority } }),
          transform: {
            position: [
              p.distance * Math.sin(p.heading),
              p.y ?? 0,
              -p.distance * Math.cos(p.heading),
            ],
            rotation: p.rotation ?? [0, 0, 0, 1],
            scale: [1, 1, 1],
          },
        },
      },
      {
        type: 'surface.attach',
        surface: {
          id: `${p.id}-view`,
          ownerNodeId: p.id,
          bindingKey: `key-${p.id}`,
          adapterTypeId: 'host.view/1',
          bounds: [w - (p.inset ?? 0.4), h - (p.inset ?? 0.4), 0.01],
          interaction: p.interaction ?? 'content',
        },
      },
    ];
  });
}

export interface World {
  readonly ws: Workspace;
  readonly projections: ProjectionRegistry;
  readonly router: InteractionRouter;
  readonly input: SyntheticInput;
  readonly events: InteractionEvent[];
}

/**
 * A workspace with the torus panorama, its world {@link WORLD} units high, a camera at the origin,
 * a viewport `v` (800×400, the whole circle and the whole world's height), the given windows, and a
 * router with synthetic input connected.
 */
export function world(
  placements: readonly WindowPlacement[],
  options: {
    readonly router?: Partial<Omit<InteractionRouterOptions, 'workspace' | 'projections'>>;
    readonly workspace?: Partial<WorkspaceOptions>;
    readonly extra?: readonly SceneCommand[];
  } = {},
): World {
  const ws = createWorkspace({ id: 'ws', ...options.workspace });
  const presentation = createPresentationRegistry();
  const projections = createProjectionRegistry({
    kinds: ws.mutator(),
    projectors: presentation.registrar(),
  });
  projections.register(torus);
  const result = ws.transaction([
    { type: 'world.set', width: WORLD_WIDTH, height: WORLD },
    { type: 'camera.create', camera: { id: 'cam' } },
    {
      type: 'viewport.create',
      viewport: {
        id: 'v',
        cameraId: 'cam',
        projection: { id: 'torus/1', config: { horizontal: 360 } },
        size: { width: W, height: H, devicePixelRatio: 1 },
      },
    },
    ...windowCommands(placements),
    ...(options.extra ?? []),
  ]);
  if (result.status !== 'committed') {
    throw new Error(`fixture failed: ${JSON.stringify(result)}`);
  }
  const router = createInteractionRouter({
    workspace: ws,
    projections,
    ...options.router,
  });
  const input = createSyntheticInput();
  router.registerInputAdapter(input);
  const events: InteractionEvent[] = [];
  router.subscribe((event) => events.push(event));
  return { ws, projections, router, input, events };
}

/** Where a world point appears in viewport `v` (its first image). */
export function screenOf(ws: Workspace, point: Vec3, viewportId = 'v'): [number, number] {
  const view = viewGeometryOf(ws.getState(), viewportId);
  const projection = torus.create(view.projectionConfig);
  const eye: Vec3 = [view.camera[12], view.camera[13], view.camera[14]];
  const image = projection.projectOffset(
    [point[0] - eye[0], point[1] - eye[1], point[2] - eye[2]],
    view,
  ).images[0];
  if (image === undefined) {
    throw new Error(`${JSON.stringify(point)} is not in view`);
  }
  return [image[0], image[1]];
}

/** A point on a window, in its local frame (x right, y up), placed in the world. */
export function onWindow(ws: Workspace, nodeId: string, local: Vec3): Vec3 {
  const m = worldMatrix(ws.getState().nodes, nodeId);
  if (m === undefined) {
    throw new Error(`no node ${nodeId}`);
  }
  return mat4TransformPoint(m, local);
}

/**
 * A window's card in viewport `v` as the view draws it and the router picks on it, at its own
 * place (not a copy across the seam), with `representation` as the viewport's policy.
 */
export function cardOf(
  ws: Workspace,
  nodeId: string,
  viewportId = 'v',
  representation: RepresentationPolicy | null = null,
): ScreenRect {
  return ownFragment(ws, nodeId, viewportId, representation).card;
}

/**
 * How far above its card a window's title bar starts in viewport `v`: {@link TITLE_BAR_HEIGHT} at
 * its card's scale, with `representation` as the viewport's policy. The bar is at least that high;
 * one kept at its least size reaches on over the top of the card.
 */
export function barOf(
  ws: Workspace,
  nodeId: string,
  viewportId = 'v',
  representation: RepresentationPolicy | null = null,
): number {
  return TITLE_BAR_HEIGHT * ownFragment(ws, nodeId, viewportId, representation).scale;
}

/**
 * The scale a window's card is drawn at in viewport `v`: the CSS pixels drawn for each CSS pixel its
 * content lays out, its distance and the view's zoom together.
 */
export function scaleOf(ws: Workspace, nodeId: string, viewportId = 'v'): number {
  return ownFragment(ws, nodeId, viewportId, null).scale;
}

/** A window's fragment at its own place in a viewport, as the view draws it. */
function ownFragment(
  ws: Workspace,
  nodeId: string,
  viewportId: string,
  representation: RepresentationPolicy | null,
) {
  const state = ws.getState();
  const fragments = projectorOf(torus).project(
    state,
    viewGeometryOf(state, viewportId),
    (id) => ws.surfaceGeometry(id),
    representation,
  );
  const own = fragments.find(
    (f) => f.nativeOwner && state.surfaces.get(f.surfaceId)?.ownerNodeId === nodeId,
  );
  if (own === undefined) {
    throw new Error(`window ${nodeId} has no card in view ${viewportId}`);
  }
  return own;
}

/** The screen point of a point on a window's card, in the window's own units (x right, y up). */
export function onCard(
  ws: Workspace,
  nodeId: string,
  [lx, ly]: readonly [number, number],
  viewportId = 'v',
): [number, number] {
  const node = ws.getState().nodes.get(nodeId);
  if (node === undefined) {
    throw new Error(`no node ${nodeId}`);
  }
  const [x, y, w, h] = cardOf(ws, nodeId, viewportId);
  return [x + w / 2 + (lx * w) / node.bounds[0], y + h / 2 - (ly * h) / node.bounds[1]];
}

/** The screen point in the middle of a window's title bar, across the top of its card. */
export function titleBar(ws: Workspace, nodeId: string): [number, number] {
  const [x, y, w] = cardOf(ws, nodeId);
  return [x + w / 2, y - barOf(ws, nodeId) / 2];
}

/** The screen point of a window's content centre. */
export function contentOf(ws: Workspace, nodeId: string): [number, number] {
  return onCard(ws, nodeId, [0, 0]);
}
