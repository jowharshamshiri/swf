import type { Id, SceneCommand, SceneState } from '@swf/core';
import { effectiveState, worldTransform } from '@swf/core';
import type { Vec3 } from '@swf/math';
import { models } from '@swf/models';
import { cameraRotation, torusUnit } from '@swf/projections';
import { CARD_PIXELS_PER_UNIT, TITLE_BAR_HEIGHT } from '@swf/presentation';
import type { ViewMode } from './modes.js';
import { fieldOfViewOf, ModeRefusal, PANORAMA } from './modes.js';

/**
 * Focus and context: one window shown large enough to read, centred, its title bar in view, with
 * the windows around it still in view and reachable. It is a view of the panorama, not a placement:
 * entering it turns the viewport's camera to face the window and moves it up or down the world to
 * the window's height, so the window stands in the middle of the view, and draws its card large
 * (the viewport's representation policy scales it, `focusScale`); no window moves. Leaving it puts
 * the camera and the panorama back.
 */

/** The focus mode's ID. */
export const FOCUS_ID = 'focus';

/** How focus shows a window. */
export interface FocusOptions {
  /** Share of the viewport's width or height the focused window's card fills, whichever binds first. */
  readonly fill: number;
  /**
   * The largest scale its card takes, against the size its content is laid out at
   * (`CARD_PIXELS_PER_UNIT` a world unit): content larger than this reads no better.
   */
  readonly maxMagnification: number;
  /**
   * The field of view the host reads its windows at, in degrees (`NavigationOptions`'
   * `readingFieldOfView`): focus draws the world through the panorama's widest lens, a world unit
   * of height `torusUnit` of it.
   */
  readonly readingFieldOfView: number;
}

/** How the viewport shows a focused window. */
export interface FocusFrame {
  /** The camera's heading to face the window, in radians; the camera looks level. */
  readonly heading: number;
  /**
   * The camera's height in the world, wrapped by the world's height, standing the window's card,
   * with its title bar, in the middle of the view as focus draws it (`PANORAMA`'s projection).
   */
  readonly height: number;
  /** The scale of the window's card. */
  readonly scale: number;
}

const DEGREES = 180 / Math.PI;

/** The window's world centre, size and distance from an eye; throws for anything else. */
function placed(state: SceneState, windowId: Id, eye: Vec3) {
  const node = state.nodes.get(windowId);
  if (node?.kind !== 'window' || effectiveState(state.nodes, windowId)?.active !== true) {
    throw new ModeRefusal('id', `no window "${windowId}" to focus`);
  }
  const world = worldTransform(state.nodes, windowId);
  if (!world?.ok) {
    throw new ModeRefusal('id', `window "${windowId}" has no world placement to focus`);
  }
  const { position, scale } = world.transform;
  const offset: Vec3 = [position[0] - eye[0], position[1] - eye[1], position[2] - eye[2]];
  const distance = Math.hypot(...offset);
  if (!(distance > 0)) {
    throw new ModeRefusal('id', `window "${windowId}" is at the camera and cannot be framed`);
  }
  return {
    offset,
    centre: position[1],
    distance,
    width: node.bounds[0] * scale[0],
    height: node.bounds[1] * scale[1],
  };
}

/**
 * The frame that shows a window readably in a viewport of a size, seen from an eye: the camera
 * facing it, at the height that stands the window's outline (its card with its title bar above it)
 * in the middle of the view (`FocusFrame.height`); and its card scaled to fill `fill` of the
 * viewport's width, and its outline (its title bar drawn at the card's scale, as the rest of it) as
 * much of its height, no more than `maxMagnification`. Throws a {@link ModeRefusal} for a view with
 * no height to show it in.
 */
export function focusFrame(
  state: SceneState,
  windowId: Id,
  eye: Vec3,
  size: { readonly width: number; readonly height: number },
  options: FocusOptions,
): FocusFrame {
  const { offset, centre, width, height } = placed(state, windowId, eye);
  const unit = CARD_PIXELS_PER_UNIT;
  const room = options.fill * size.height;
  if (!(room > 0)) {
    throw new ModeRefusal('id', `the view has no height to show window "${windowId}" in focus`);
  }
  const scale = Math.min(
    (options.fill * size.width) / (width * unit),
    room / (height * unit + TITLE_BAR_HEIGHT),
    options.maxMagnification,
  );
  // How far below the view's middle its card's middle stands for the outline (the card with its
  // title bar above it) to be in the middle: half a bar, in world units of height as focus draws
  // them, the camera standing that much above the window's centre.
  const perUnit = torusUnit(fieldOfViewOf(PANORAMA.projection), options.readingFieldOfView);
  const lift = (TITLE_BAR_HEIGHT * scale) / 2 / perUnit;
  return {
    heading: Math.atan2(offset[0], -offset[2]),
    height: models.wrap(centre + lift, state.world.height),
    scale,
  };
}

/** Another window, as the focus's context shows it. */
export interface Neighbour {
  /** The window's ID. */
  readonly id: Id;
  /** Its name: its label, or its ID. */
  readonly label: string;
  /** Degrees it lies to the right of the focused window as the camera sees them (left negative). */
  readonly bearing: number;
}

/** The windows around a focused one: those to its left and to its right, each nearest first. */
export interface FocusContext {
  /** Those to its left, nearest first. */
  readonly left: readonly Neighbour[];
  /** Those to its right, nearest first. */
  readonly right: readonly Neighbour[];
}

/**
 * Every other active window by where it lies around the focused one, seen from the eye: by heading
 * first, so the context reads as the panorama does, then by ID. A window straight behind the
 * focused one is on its right.
 */
export function focusContext(state: SceneState, focusedId: Id, eye: Vec3): FocusContext {
  const headingOf = (id: Id): number | null => {
    const world = worldTransform(state.nodes, id);
    if (!world?.ok) {
      return null;
    }
    const [x, , z] = world.transform.position;
    return Math.atan2(x - eye[0], -(z - eye[2]));
  };
  const centre = headingOf(focusedId);
  if (centre === null) {
    throw new ModeRefusal('id', `window "${focusedId}" has no world placement`);
  }
  const left: Neighbour[] = [];
  const right: Neighbour[] = [];
  for (const node of state.nodes.values()) {
    if (
      node.id === focusedId ||
      node.kind !== 'window' ||
      effectiveState(state.nodes, node.id)?.active !== true
    ) {
      continue;
    }
    const heading = headingOf(node.id);
    if (heading === null) {
      continue;
    }
    // Wrapped into (-180, 180].
    let bearing = (heading - centre) * DEGREES;
    bearing = bearing - 360 * Math.ceil((bearing - 180) / 360);
    const neighbour = { id: node.id, label: node.label ?? node.id, bearing };
    (bearing < 0 ? left : right).push(neighbour);
  }
  const nearest = (a: Neighbour, b: Neighbour) =>
    Math.abs(a.bearing) - Math.abs(b.bearing) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return { left: left.sort(nearest), right: right.sort(nearest) };
}

/** The camera eye of a viewport. */
function eyeOf(state: SceneState, viewportId: Id): { cameraId: Id; eye: Vec3 } {
  const viewport = state.viewports.get(viewportId);
  const camera = viewport === undefined ? undefined : state.cameras.get(viewport.cameraId);
  if (viewport === undefined || camera === undefined) {
    throw new Error(`viewport "${viewportId}" has no camera`);
  }
  return { cameraId: camera.id, eye: camera.position };
}

/**
 * The view command that frames a window in a viewport as focus shows it: the camera moved to its
 * height and, when `turn`, turned to face it.
 */
function focusCommand(
  state: SceneState,
  viewportId: Id,
  windowId: Id,
  options: FocusOptions,
  turn: boolean,
): SceneCommand {
  const { cameraId, eye } = eyeOf(state, viewportId);
  const viewport = state.viewports.get(viewportId);
  if (viewport === undefined) {
    throw new Error(`viewport "${viewportId}" does not exist`);
  }
  const frame = focusFrame(state, windowId, eye, viewport.size, options);
  const position: Vec3 = [eye[0], frame.height, eye[2]];
  return turn
    ? { type: 'camera.patch', id: cameraId, rotation: cameraRotation(frame.heading), position }
    : { type: 'camera.patch', id: cameraId, position };
}

/**
 * The focus mode. Entering it focuses and selects the window asked for (else the focused one, else
 * the first selected) and frames it. While it is active it follows the workspace's focus: when
 * another window takes the focus, from any view or list, the viewport frames that one; when the
 * viewport is resized the frame is fitted again; and when the focused window is gone, the mode is
 * left for the view it was entered from.
 */
export function createFocusMode(options: FocusOptions): ViewMode {
  const mode: ViewMode = {
    id: FOCUS_ID,
    name: 'mode.focus',
    projection: PANORAMA.projection,
    restoresView: true,
    enter({ viewportId, workspace, target }) {
      const state = workspace.getState();
      const id = target ?? state.focusedId ?? state.selection[0] ?? null;
      if (id === null) {
        throw new ModeRefusal('id', 'select a window to focus');
      }
      return [
        { type: 'selection.set', ids: [id] },
        { type: 'focus.set', id },
        focusCommand(state, viewportId, id, options, true),
      ];
    },
    activate({ viewportId, workspace, back }) {
      let framed = workspace.getState().focusedId;
      let size = workspace.getState().viewports.get(viewportId)?.size;
      return workspace.subscribe((event) => {
        if (event.type !== 'transaction.committed') {
          return;
        }
        const state = workspace.getState();
        const viewport = state.viewports.get(viewportId);
        if (viewport?.mode !== FOCUS_ID) {
          return;
        }
        const focused = state.focusedId;
        const node = focused === null ? undefined : state.nodes.get(focused);
        if (
          focused === null ||
          node?.kind !== 'window' ||
          effectiveState(state.nodes, focused)?.active !== true
        ) {
          back();
          return;
        }
        const resized = size?.width !== viewport.size.width || size.height !== viewport.size.height;
        const refocused = focused !== framed;
        if (!refocused && !resized) {
          return;
        }
        framed = focused;
        size = viewport.size;
        // Only resized, the camera keeps facing where the reader turned it: the frame is fitted.
        workspace.transaction([focusCommand(state, viewportId, focused, options, refocused)], {
          source: 'system',
        });
      });
    },
  };
  return Object.freeze(mode);
}
