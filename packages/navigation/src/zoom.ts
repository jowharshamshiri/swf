import type { Id, JsonValue, SceneCommand, SceneState, TxResult, Workspace } from '@swf/core';
import { makeError, SwfFailure } from '@swf/core';
import type {
  ClaimContext,
  CommandOutcome,
  GestureClaim,
  GestureFinish,
  GestureHandler,
  GestureSession,
  InteractionCommand,
  InteractionPolicy,
  PointerIntent,
} from '@swf/interaction';
import { cameraHeightOf, INTERACTION_API_VERSION, roomLimitsOf } from '@swf/interaction';
import { models } from '@swf/models';
import type { ScreenPoint, ViewGeometry } from '@swf/presentation';
import { viewGeometryOf } from '@swf/presentation';
import type { Projection, ProjectionRegistry } from '@swf/projections';
import { cameraRotation, headingOf, projectionFor } from '@swf/projections';
import type { Modes } from './modes.js';
import { FIELD_OF_VIEW, fieldOfViewOf, panoramaProjection } from './modes.js';

/**
 * Zooming the panorama toward a point, as an image viewer or a map zooms toward the pointer: the
 * place of the world drawn under the point stays drawn under it while everything else is magnified
 * about it. The panorama zooms as a lens does (ADR 0022): its field of view narrows or widens, and
 * the camera turns and moves up or down the world by what brings that place back under the point.
 * The torus panorama draws the turn across and the world's height down at a fixed number of pixels
 * a radian and a world unit, so a place `L` radians right of the view's middle and `R` units above
 * it, drawn at `L / f` and `R / f` once the field of view is widened `f` times, comes back under the
 * point when the camera turns `L (1 − f)` and rises `R (1 − f)`, its height wrapping by the world's
 * height (`Swf.Room.raisedBy`) and its heading by the turn, so a zoom goes across either seam as a
 * drag on the background does. The whole change is one view-state commit (the panorama's field of
 * view and the camera together), not undoable, as every change of the view is.
 *
 * The wheel and a trackpad's pinch zoom toward the pointer, a touchscreen's pinch toward the middle
 * of its two fingers; a zoom with no pointer (a key, a control, the `view.zoom` and `swf.view.fov`
 * commands) keeps the view's middle where it is.
 */

/** The command that zooms the panorama by a factor, toward the view's middle. */
export const ZOOM_COMMAND_ID = 'view.zoom';

/** The policy by which two fingers on the background zoom the panorama. */
export const PINCH_ZOOM_POLICY_ID = 'swf.pinch-zoom/1';

/** The view a zoom starts from: kept for a pinch's whole gesture. */
interface ZoomBase {
  readonly view: ViewGeometry;
  readonly projection: Projection;
  /** The panorama's field of view, in degrees. */
  readonly degrees: number;
  readonly cameraId: Id;
  readonly position: readonly [number, number, number];
  /** The camera's heading, in radians. */
  readonly heading: number;
  /** The camera's height, wrapped by the world's height. */
  readonly height: number;
}

export interface ViewZoomOptions {
  readonly workspace: Workspace;
  /** The projections the viewport's view is drawn by. */
  readonly projections: ProjectionRegistry;
  readonly viewportId: Id;
  /** The modes: the panorama's field of view is set only while a panoramic one is shown. */
  readonly modes: Modes;
}

/** Zooming a viewport's panorama toward a point of its view. */
export interface ViewZoom {
  /**
   * Zooms the panorama's field of view by `factor` (above 1 wider, below narrower), held within
   * {@link FIELD_OF_VIEW}, toward `about`, a point of the view in its CSS pixels, or toward the
   * view's middle for null: the place drawn there stays drawn there. True when the panorama's
   * field of view is the view's to set now (a panoramic mode is shown), whether or not the limits
   * left it room to change; false in a mode that frames its own view (focus), which is left as it
   * is. Throws a RangeError for a factor that is not a positive finite number.
   */
  by(factor: number, about: ScreenPoint | null): boolean;
  /** The command `view.zoom` (`{ factor }`): {@link ViewZoom.by} toward the view's middle. */
  readonly command: InteractionCommand;
  /**
   * Two fingers pressed on the background zoom the panorama as they spread and close, the place
   * under their middle as they went down staying under their middle as it moves: view state,
   * applied as they go, put back when the gesture is cancelled. `swf.pinch-zoom/1`, priority 10,
   * operation `view.zoom`; it claims only while a panoramic mode is shown.
   */
  readonly policy: InteractionPolicy;
}

export function createViewZoom(options: ViewZoomOptions): ViewZoom {
  const { workspace, projections, viewportId, modes } = options;

  /** Whether the shown mode is panoramic: the panorama's field of view is the view's to set. */
  const panoramic = () => modes.list().find((mode) => mode.id === modes.current())?.panoramic;

  const baseOf = (state: SceneState): ZoomBase => {
    const viewport = state.viewports.get(viewportId);
    const camera = viewport === undefined ? undefined : state.cameras.get(viewport.cameraId);
    if (viewport === undefined || camera === undefined) {
      throw new Error(`viewport "${viewportId}" has no camera`);
    }
    const view = viewGeometryOf(state, viewportId);
    const module = projections.get(view.projectionId);
    if (module === undefined) {
      throw new Error(`projection "${view.projectionId}" is not registered`);
    }
    return {
      view,
      projection: projectionFor(module, view),
      degrees: fieldOfViewOf(viewport.projection),
      cameraId: camera.id,
      position: camera.position,
      heading: headingOf(camera.rotation),
      height: cameraHeightOf(state, camera.position),
    };
  };

  /**
   * The view-state change that shows the panorama at `degrees`, the place `base` draws at `from`
   * drawn at `to`, or null when it would change nothing.
   */
  const zoomedFrom = (
    state: SceneState,
    base: ZoomBase,
    degrees: number,
    from: ScreenPoint,
    to: ScreenPoint,
  ): SceneCommand[] | null => {
    const setting = panoramaProjection(degrees);
    const after: ViewGeometry = { ...base.view, projectionConfig: setting.config };
    const module = projections.get(after.projectionId);
    if (module === undefined) {
      throw new Error(`projection "${after.projectionId}" is not registered`);
    }
    // The torus draws a turn across `across` pixels and a world unit down `heightScale` pixels,
    // the camera's heading and height at the view's middle: a point gives its place's longitude
    // right of the heading and rise above the height, wherever it is, inside the view or past its
    // edge (a finger can leave it during a pinch).
    const placeAt = (point: ScreenPoint, projection: Projection, view: ViewGeometry) => {
      const { across, heightScale } = projection.periods(view);
      return {
        longitude: ((point[0] - view.width / 2) / across) * 2 * Math.PI,
        rise: (view.height / 2 - point[1]) / heightScale,
      };
    };
    const was = placeAt(from, base.projection, base.view);
    const now = placeAt(to, projectionFor(module, after), after);
    // The place under `from` is `was.longitude` right of the camera's heading and `was.rise` above
    // its height; once zoomed, what lies under `to` is `now`'s: the camera turns and rises by the
    // difference, so that place is under `to`.
    const turn = was.longitude - now.longitude;
    const rise = was.rise - now.rise;
    if (degrees === base.degrees && turn === 0 && rise === 0) {
      return null;
    }
    const [x, , z] = base.position;
    return [
      { type: 'viewport.patch', id: viewportId, projection: setting },
      {
        type: 'camera.patch',
        id: base.cameraId,
        rotation: cameraRotation(base.heading + turn),
        position: [x, models.raisedBy(roomLimitsOf(state), base.height, rise), z],
      },
    ];
  };

  const within = (degrees: number) =>
    Math.min(FIELD_OF_VIEW.max, Math.max(FIELD_OF_VIEW.min, degrees));

  /**
   * The zoom by `factor` toward `about`: its commit, `null` when the limits left the field of view
   * as it is, or `framed` when the shown mode frames its own view.
   */
  const zoom = (factor: number, about: ScreenPoint | null): TxResult | null | 'framed' => {
    if (!(Number.isFinite(factor) && factor > 0)) {
      throw new RangeError(`a zoom's factor is a positive finite number (got ${String(factor)})`);
    }
    if (panoramic() !== true) {
      return 'framed';
    }
    const state = workspace.getState();
    const base = baseOf(state);
    const at = about ?? [base.view.width / 2, base.view.height / 2];
    const commands = zoomedFrom(state, base, within(base.degrees * factor), at, at);
    return commands === null ? null : workspace.transaction(commands, { source: 'user' });
  };
  const by = (factor: number, about: ScreenPoint | null) => zoom(factor, about) !== 'framed';

  const refused = (key: string, message: string) =>
    new SwfFailure(
      makeError('INVALID_INPUT', `command ${ZOOM_COMMAND_ID}: ${key} ${message}`, {
        path: `args.${key}`,
      }),
    );
  const command: InteractionCommand = Object.freeze({
    id: ZOOM_COMMAND_ID,
    run(args: JsonValue): CommandOutcome {
      if (typeof args !== 'object' || args === null || Array.isArray(args)) {
        throw refused('args', 'must be an object');
      }
      const extra = Object.keys(args).find((key) => key !== 'factor');
      if (extra !== undefined) {
        throw refused(extra, 'is not an argument of this command');
      }
      const factor = (args as Readonly<Record<string, JsonValue>>)['factor'];
      if (typeof factor !== 'number' || !Number.isFinite(factor) || factor <= 0) {
        throw refused('factor', 'must be a positive finite number');
      }
      const result = zoom(factor, null);
      if (result === 'framed') {
        return {
          status: 'unchanged',
          reason: `the ${modes.current()} mode frames its own view: leave it to zoom the panorama`,
        };
      }
      if (result === null) {
        return { status: 'unchanged', reason: 'the field of view is at its limit already' };
      }
      if (result.status === 'queued') {
        throw new SwfFailure(
          makeError(
            'INVALID_TRANSITION',
            'interaction commands cannot run inside a workspace event listener',
          ),
        );
      }
      return result;
    },
  });

  /** Two fingers on the background: the panorama zoomed by their spread, toward their middle. */
  class PinchZoomGesture implements GestureHandler {
    readonly #session: GestureSession;
    readonly #base: ZoomBase;
    readonly #spread: number;
    readonly #middle: ScreenPoint;
    #moved = false;

    constructor(session: GestureSession, pointers: readonly PointerIntent[]) {
      this.#session = session;
      this.#base = baseOf(session.scene());
      this.#spread = spreadOf(pointers);
      this.#middle = middleOf(pointers);
    }

    update(pointers: readonly PointerIntent[]): void {
      const spread = spreadOf(pointers);
      if (!(spread >= 1) || !(this.#spread >= 1) || panoramic() !== true) {
        return;
      }
      // Spread apart, the view narrows by as much as the fingers spread: what is under them grows
      // with them.
      const degrees = within(this.#base.degrees * (this.#spread / spread));
      const commands = zoomedFrom(
        this.#session.scene(),
        this.#base,
        degrees,
        this.#middle,
        middleOf(pointers),
      );
      if (commands !== null) {
        this.#session.transact(commands);
        this.#moved = true;
      }
    }

    finish(): GestureFinish {
      return this.#moved ? { outcome: 'committed', transactionId: null } : { outcome: 'unchanged' };
    }

    cancel(): void {
      // The view zoomed as the fingers went; put it back.
      if (this.#moved) {
        const [x, y, z] = this.#base.position;
        this.#session.apply([
          {
            type: 'viewport.patch',
            id: viewportId,
            projection: panoramaProjection(this.#base.degrees),
          },
          {
            type: 'camera.patch',
            id: this.#base.cameraId,
            rotation: cameraRotation(this.#base.heading),
            position: [x, y, z],
          },
        ]);
      }
    }
  }

  const policy: InteractionPolicy = Object.freeze({
    id: PINCH_ZOOM_POLICY_ID,
    apiVersion: INTERACTION_API_VERSION,
    priority: 10,
    operations: Object.freeze([ZOOM_COMMAND_ID]),
    claim(context: ClaimContext): GestureClaim | null {
      if (
        context.viewportId !== viewportId ||
        context.region !== 'background' ||
        context.pointers.length !== 2 ||
        panoramic() !== true
      ) {
        return null;
      }
      const pointers = context.pointers;
      return {
        kind: 'drag',
        pointers: 2,
        operation: ZOOM_COMMAND_ID,
        nodeId: null,
        begin: (session) => new PinchZoomGesture(session, pointers),
      };
    },
  });

  return Object.freeze({ by, command, policy });
}

function spreadOf(pointers: readonly PointerIntent[]): number {
  const [a, b] = pointers;
  return a === undefined || b === undefined ? 0 : Math.hypot(a.x - b.x, a.y - b.y);
}

function middleOf(pointers: readonly PointerIntent[]): ScreenPoint {
  const [a, b] = pointers;
  if (a === undefined || b === undefined) {
    throw new Error('a pinch is two fingers');
  }
  return [(a.x + b.x) / 2, (a.y + b.y) / 2];
}
