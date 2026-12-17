import type {
  Id,
  NodeRecord,
  ProjectionSetting,
  SceneState,
  TxResult,
  WorkspaceMutator,
  WorkspaceReader,
} from '@swf/core';
import { effectiveState } from '@swf/core';
import type { FocusDirection } from './focus.js';
import { focusTarget, focusRound } from './focus.js';

/**
 * The view: one viewport showing the room, the panorama round the camera at the field of view the
 * reader sets, and a window in focus over the whole of it when the reader focuses one. Focus is
 * view state that moves nothing: the viewport's record names the window it shows maximized, and
 * the camera, the field of view and every window stay as they are, so leaving the focus shows the
 * room exactly as it was.
 */

/**
 * The panorama's horizontal field of view, in degrees: the whole circle at most, and at least 24°,
 * narrow enough that from a host's reading field of view as narrow as 85° a window at the room's
 * far wall (13.5 units out) zooms to the size it has at the nearest ring (3.8 units out): 85 × 3.8
 * / 13.5 is 23.9°. Narrowing it zooms in, as a telephoto lens does; widening it zooms out.
 */
export const FIELD_OF_VIEW: {
  /** The narrowest, in degrees. */
  readonly min: number;
  /** The widest: the whole circle. */
  readonly max: number;
} = Object.freeze({ min: 24, max: 360 });

/**
 * The projection the panorama is shown with: the torus panorama (`torus/1`) at a horizontal field
 * of view, in degrees, showing the same share of the world's height down as of the turn across.
 */
export function panoramaProjection(horizontal: number): ProjectionSetting {
  return Object.freeze({ id: 'torus/1', config: Object.freeze({ horizontal }) });
}

/** The horizontal field of view a panorama projection shows, in degrees. */
export function fieldOfViewOf(projection: ProjectionSetting): number {
  const config = projection.config as Readonly<Record<string, unknown>> | null;
  const horizontal = config?.['horizontal'];
  if (projection.id !== 'torus/1' || typeof horizontal !== 'number') {
    throw new Error(
      `the panorama is shown with the torus panorama (got ${JSON.stringify(projection)})`,
    );
  }
  return horizontal;
}

/** A change of the view that cannot be made as asked, and why, naming the field at fault. */
export class ViewRefusal extends Error {
  /** The field at fault. */
  readonly field: string;

  constructor(field: string, message: string) {
    super(message);
    this.name = 'ViewRefusal';
    this.field = field;
  }
}

/** The distance a window stands at, as focus groups windows into rounds by it. */
export type FocusTier = (node: NodeRecord, state: SceneState) => number;

/** One viewport's view: the panorama's field of view, and the window in focus. */
export interface View {
  /** The projection the panorama is shown with: the reader's field of view. */
  panorama(): ProjectionSetting;
  /**
   * Sets the panorama's horizontal field of view, in degrees from {@link FIELD_OF_VIEW}'s `min` to
   * its `max`, as one view-state commit: the panorama zooms as a lens does, across and down alike.
   * Throws {@link ViewRefusal} naming `degrees` for a value out of range, or `focus` while a window
   * is in focus, which the room stays as it was behind.
   */
  fieldOfView(degrees: number): TxResult;
  /** The window in focus, shown over the whole viewport; null while the room is shown. */
  inFocus(): Id | null;
  /**
   * Focuses a window: selects it, gives it the keyboard's focus, and shows it over the whole
   * viewport, its content laid out at the viewport's size; one view-state commit that moves
   * nothing. Throws {@link ViewRefusal} naming `id` for an ID that is no active, visible window.
   */
  focus(id: Id): TxResult;
  /**
   * Leaves the focus: the room shown again exactly as it was, camera, field of view and every
   * window. Throws {@link ViewRefusal} naming `focus` while no window is in focus.
   */
  leaveFocus(options?: { readonly source?: 'user' | 'system' }): TxResult;
  /**
   * Moves the focus to the next or the previous window at the focused window's distance, in the
   * panorama's order round the camera, wrapping at the ends (`Swf.AppFocus.focusStep`). Throws
   * {@link ViewRefusal} naming `focus` while no window is in focus, or `direction` when no other
   * window stands at its distance.
   */
  stepFocus(direction: FocusDirection): TxResult;
  /**
   * The windows at the focused window's distance, its own included, in the panorama's order round
   * the camera (`Swf.AppFocus.focusRound`): what next and previous go through. Empty while no
   * window is in focus.
   */
  focusRound(): readonly Id[];
}

/**
 * The view of one viewport of a workspace. `tierOf` is the distance each window stands at, which
 * focus groups windows into rounds by: the host's distance for the window, or how far it stands
 * along the floor.
 */
export function createView(
  workspace: WorkspaceReader & WorkspaceMutator,
  viewportId: Id,
  tierOf: FocusTier,
): View {
  const viewport = () => {
    const record = workspace.getState().viewports.get(viewportId);
    if (record === undefined) {
      throw new Error(`viewport "${viewportId}" does not exist`);
    }
    return record;
  };
  const inFocus = () => viewport().maximized;
  const focus = (id: Id, source: 'user' | 'system'): TxResult => {
    const state = workspace.getState();
    if (
      state.nodes.get(id)?.kind !== 'window' ||
      effectiveState(state.nodes, id)?.visible !== true
    ) {
      throw new ViewRefusal('id', `no window "${id}" to focus`);
    }
    return workspace.transaction(
      [
        { type: 'selection.set', ids: [id] },
        { type: 'focus.set', id },
        { type: 'viewport.patch', id: viewportId, maximized: id },
      ],
      { source },
    );
  };
  return Object.freeze({
    panorama: () => viewport().projection,
    fieldOfView(degrees: number): TxResult {
      if (
        typeof degrees !== 'number' ||
        !Number.isFinite(degrees) ||
        degrees < FIELD_OF_VIEW.min ||
        degrees > FIELD_OF_VIEW.max
      ) {
        throw new ViewRefusal(
          'degrees',
          `the field of view is a number of degrees from ${String(FIELD_OF_VIEW.min)} to ${String(FIELD_OF_VIEW.max)} (got ${String(degrees)})`,
        );
      }
      const focused = inFocus();
      if (focused !== null) {
        throw new ViewRefusal(
          'focus',
          `window "${focused}" is in focus: leave the focus to zoom the room behind it`,
        );
      }
      return workspace.transaction(
        [{ type: 'viewport.patch', id: viewportId, projection: panoramaProjection(degrees) }],
        { source: 'user' },
      );
    },
    inFocus,
    focus: (id: Id) => focus(id, 'user'),
    leaveFocus(options: { readonly source?: 'user' | 'system' } = {}): TxResult {
      if (inFocus() === null) {
        throw new ViewRefusal('focus', 'no window is in focus');
      }
      return workspace.transaction([{ type: 'viewport.patch', id: viewportId, maximized: null }], {
        source: options.source ?? 'user',
      });
    },
    stepFocus(direction: FocusDirection): TxResult {
      const focused = inFocus();
      if (focused === null) {
        throw new ViewRefusal('focus', 'no window is in focus');
      }
      const next = focusTarget(workspace.getState(), viewportId, focused, direction, tierOf);
      if (next === null || next === focused) {
        throw new ViewRefusal(
          'direction',
          `no other window stands at the distance of "${focused}"`,
        );
      }
      return focus(next, 'user');
    },
    focusRound(): readonly Id[] {
      const focused = inFocus();
      return focused === null
        ? Object.freeze([])
        : focusRound(workspace.getState(), viewportId, focused, tierOf);
    },
  });
}
