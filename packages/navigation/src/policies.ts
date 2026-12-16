import type { DomPointerLock } from '@swf/backend-dom';
import { createVirtualCursor } from '@swf/backend-dom';
import type {
  CancelReason,
  Id,
  NavigationTarget,
  PreviewResult,
  SceneCommand,
  SceneState,
  TxResult,
  Workspace,
  WorldRecord,
} from '@swf/core';
import type { CommandOutcome, InputAdapter, InteractionRouter, KeyBinding } from '@swf/interaction';
import { placementOf, turnedAbout } from '@swf/interaction';
import { models } from '@swf/models';
import type { CardReading, PresentedViewport, Representation } from '@swf/presentation';
import type { Modes, ViewMode } from './modes.js';
import { viewGeometryOf } from '@swf/presentation';
import type { ProjectionRegistry } from '@swf/projections';
import { projectionFor } from '@swf/projections';
import type { FeaturePatch, FeatureSettings } from './features.js';
import { DEFAULT_FEATURES, SNAP_RINGS, updateFeatures } from './features.js';
import type { Snap } from './magnetic.js';
import type { CardMeasure } from './magnetic.js';
import { cardMeasureAt, cardMeasureOf } from './magnetic.js';
import type { MagneticOptions } from './magnetic-policy.js';
import {
  MAGNETIC_POLICY_ID,
  MAGNETIC_RESIZE_POLICY_ID,
  magneticMovePolicy,
  magneticResizePolicy,
} from './magnetic-policy.js';
import type { OrbitEvent, OrbitState } from './orbit.js';
import { orbitHeading, orbitKeymap, orbitRepair, orbitStateOf, orbitTransition } from './orbit.js';
import { focusCards, semanticDepth } from './semantic-depth.js';
import type { WorldSizeRange } from './world-size.js';
import { resizeCommands, worldSizeRange } from './world-size.js';
import type { FocusOptions } from './focus.js';
import type { WrapFrame } from './wrapped-cursor.js';
import { createWheelBursts } from './wheel-burst.js';
import { createViewZoom } from './zoom.js';
import { wrappedInput } from './wrapped-cursor.js';

/**
 * Navigation's optional capabilities at work: each installed through the framework's
 * public contracts while its feature is on, and taken out, hooks and all, when it is turned off:
 * - focus and context, and the spatial map: their view modes, registered with the modes;
 * - workspace orbit: the viewport's background-drag navigation and the orbit root, and the keys
 *   that turn the root;
 * - semantic depth: the viewport's representation policy;
 * - magnetic positioning: an interaction policy for window moves;
 * - the wrapped cursor: between the pointer device and the framework, with a virtual cursor;
 * - composition and persistence: their commands and controls, which ask {@link Policies.status}
 *   whether they are on (the host turns saving as the workspace changes on and off).
 * It also follows the gestures the framework runs, so the shell can show each one's preview, the
 * constraint in force, how to cancel it, and how it ended.
 */

/** A policy's refusal, naming the field at fault. */
export class PolicyRefusal extends Error {
  constructor(
    /** The field at fault. */
    readonly field: string,
    message: string,
  ) {
    super(message);
    this.name = 'PolicyRefusal';
  }
}

/** The gestures that move or resize a window: each selects the window it takes. */
const WINDOW_GESTURES: readonly string[] = Object.freeze(['node.move', 'node.resize']);

/** A gesture running: the framework's, or a burst of the wheel over a window. */
export interface RunningGesture {
  /** The gesture's ID. */
  readonly gestureId: string;
  /** The command it does, such as `node.move`, `orbit.turn` or `camera.turn`. */
  readonly operation: string;
  /** The window it acts on, or null for one that acts on none (a turn of the camera). */
  readonly nodeId: Id | null;
  /** Whether magnetic positioning weighs where it puts the window: a magnetic move or resize. */
  readonly snaps: boolean;
  /** Whether it is a burst of the wheel, navigation's own, rather than the framework's. */
  readonly wheel: boolean;
  /** The snap in force, while a magnetic move previews one. */
  readonly snap: Snap | null;
}

/** How the last gesture ended. */
export interface EndedGesture {
  /** The command it did. */
  readonly operation: string;
  /** The window it acted on, or null. */
  readonly nodeId: Id | null;
  /** How it ended: committed, put down where it was, or cancelled. */
  readonly outcome: 'committed' | 'unchanged' | 'cancelled';
  /** Why it was cancelled, or null when it was not. */
  readonly reason: CancelReason | null;
  /** The snap its commit resolved to. */
  readonly snap: Snap | null;
}

/** What the policies show: read again whenever a listener is told something changed. */
export interface PolicyStatus {
  /** The capabilities' settings. */
  readonly features: FeatureSettings;
  /** Workspace orbit's state. */
  readonly orbit: OrbitState;
  /**
   * The wrapped cursor can wrap in the view as it is: it shows the whole circle across or the
   * world's whole height down.
   */
  readonly wraps: boolean;
  /** The gesture running, or null. */
  readonly gesture: RunningGesture | null;
  /** How the last gesture ended, or null before any. */
  readonly ended: EndedGesture | null;
}

/**
 * The capabilities at work in one viewport: each turned on and off, and the policies that carry it.
 */
export interface Policies {
  /** What the policies show now. */
  status(): PolicyStatus;
  /** Calls `listener` whenever the status changes; returns what stops it. */
  subscribe(listener: () => void): () => void;
  /**
   * Changes the features' settings; a policy turned off is taken out at once, one turned on is
   * installed. Throws a {@link FeatureError} naming the field at fault, changing nothing.
   */
  configure(patch: FeaturePatch): FeatureSettings;
  /**
   * Puts the features' settings back as the host has them (`features` of the policies' options),
   * as {@link Policies.configure} changes them.
   */
  reset(): FeatureSettings;
  /** Sets what background drags turn. Throws {@link PolicyRefusal} when it cannot. */
  navigate(to: NavigationTarget): TxResult | null;
  /** Designates the group workspace orbit turns, or none. Throws {@link PolicyRefusal}. */
  designate(nodeId: Id | null): TxResult | null;
  /**
   * Turns the orbit root about the camera by degrees to the right, as the named command
   * `orbit.turn` does: one undoable change. Throws {@link PolicyRefusal} when orbit is off or
   * there is no root.
   */
  turnWorkspace(degrees: number): CommandOutcome;
  /**
   * Turns the orbit root about the camera until it stands `degrees` to the right of where it was
   * placed, the shorter way round. With `preview` (a control being dragged) it previews, each
   * preview replacing the last; without, it commits, the preview open included, as one undoable
   * change, or returns null when the root already stands so (ending any preview). Throws
   * {@link PolicyRefusal} when orbit is off, there is no root, or `degrees` is not finite.
   */
  turnWorkspaceTo(
    degrees: number,
    options: { readonly preview: boolean },
  ): TxResult | PreviewResult | null;
  /**
   * The world's size and the sizes it can take: down to the least that brings no two windows to
   * overlap that do not now, as the viewport draws them (`Swf.World.leastSize`).
   */
  worldSize(): WorldSizeRange;
  /**
   * How the viewport's panorama draws the cards of `scene`, whatever the viewport shows now: what
   * windows are measured by round the camera (their outlines, their stacks, the world's size).
   */
  measure(scene: SceneState): CardMeasure;
  /**
   * Gives the world a new width, a new height or both, each window keeping its place relative to
   * the world (its heading, and its height's share of the world's height) and the camera its own,
   * locked windows too: the world changes round them. With `preview` (a control being dragged) it
   * previews, each preview replacing the last; without, it commits, the preview open included, as
   * one undoable change, or returns null when the world has that size already (ending any
   * preview). Throws {@link PolicyRefusal} naming `width` or `height` for a size that is not a
   * finite number, or one outside {@link Policies.worldSize}'s range.
   */
  resizeWorld(
    size: Partial<WorldRecord>,
    options: { readonly preview: boolean },
  ): TxResult | PreviewResult | null;
  /** How the viewport shows a window now (as of its last frame), or null when it is not shown. */
  representationOf(nodeId: Id): Representation | null;
  /**
   * The device's adapter with the wheel's bursts and the wrapped cursor between it and the
   * framework; the wrapped cursor locks the pointer to the view with `lock`, the platform's
   * pointer lock on it, or never where that is null.
   */
  input(device: InputAdapter, lock: DomPointerLock | null): InputAdapter;
  /**
   * Cancels the gesture running, the framework's or a wheel burst, leaving what it moved where it
   * was; false when none is running.
   */
  cancelGesture(): boolean;
  /**
   * Starts presenting through a viewport: its representation policy, and a virtual cursor in its
   * container. The returned function stops.
   */
  attach(viewport: PresentedViewport, container: HTMLElement): () => void;
  /** Takes the policies out and stops following the workspace and the router. */
  dispose(): void;
}

/** What the policies act in and on. */
export interface PolicyOptions {
  /** The workspace. */
  readonly workspace: Workspace;
  /** The router the policies and input go through. */
  readonly router: InteractionRouter;
  /** The projections the viewport's view is drawn by. */
  readonly projections: ProjectionRegistry;
  /** The viewport. */
  readonly viewportId: Id;
  /** The modes the focus and map features register while they are on. */
  readonly modes: Modes;
  /** The focus mode, registered while focus is on. */
  readonly focusMode: ViewMode;
  /** How focus shows its window: its card is scaled to it, in focus. */
  readonly focusOptions: FocusOptions;
  /**
   * The host's reading: the field of view at which cards take their own sizes, and the distance
   * along the floor at which a window shown in full is drawn at exactly its own size, or null for
   * the card rules' own sizes (see `NavigationOptions.readingDistance` and
   * `NavigationOptions.readingFieldOfView`).
   */
  readonly reading: CardReading;
  /** The map mode, registered while the map is on. */
  readonly mapMode: ViewMode;
  /** The mode a viewport goes back to when the mode it shows is turned off. */
  readonly homeModeId: string;
  /**
   * The host's settings: the policies start with them, and {@link Policies.reset} puts them back.
   * Default: {@link DEFAULT_FEATURES}.
   */
  readonly features?: FeatureSettings;
}

/**
 * The capabilities' policies in a viewport, each on as `features` says, its policies installed
 * through the router and its modes registered.
 */
export function createPolicies(options: PolicyOptions): Policies {
  const { workspace, router, projections, viewportId, modes } = options;
  const focusModeId = options.focusMode.id;
  const focusOptions = options.focusOptions;
  const reading = options.reading;
  /** Each registered mode feature's unregistration. */
  const registered = new Map<string, () => void>();
  /** Registers a feature's mode, or leaves it (for the view it came from) and unregisters it. */
  const offer = (mode: ViewMode, on: boolean) => {
    const unregister = registered.get(mode.id);
    if (on && unregister === undefined) {
      registered.set(mode.id, modes.register(mode));
    } else if (!on && unregister !== undefined) {
      if (modes.current() === mode.id) {
        if (modes.enteredFrom() === null) {
          modes.switchTo(options.homeModeId, {});
        } else {
          modes.back({ source: 'system' });
        }
      }
      unregister();
      registered.delete(mode.id);
    }
  };
  const keymap: readonly KeyBinding[] = router.settings().keymap;
  const hostFeatures = options.features ?? DEFAULT_FEATURES;
  let features = hostFeatures;
  let gesture: RunningGesture | null = null;
  let ended: EndedGesture | null = null;
  let viewport: PresentedViewport | null = null;
  let cursor: ReturnType<typeof createVirtualCursor> | null = null;
  let unregisterSnap: (() => void) | null = null;
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  const orbit = (): OrbitState =>
    orbitStateOf(workspace.getState(), viewportId, features.enabled.orbit);

  const wrapFrame = (): WrapFrame => {
    const state = workspace.getState();
    const view = viewGeometryOf(state, viewportId);
    const module = projections.get(view.projectionId);
    if (module === undefined) {
      throw new Error(`projection "${view.projectionId}" is not registered`);
    }
    const { across, down } = projectionFor(module, view).periods(view);
    return { width: view.width, height: view.height, across, down };
  };

  /** The preview a control turning the workspace has open, by its ID. */
  let turnPreview: string | null = null;
  /** The preview a control sizing the world has open, by its ID. */
  let sizePreview: string | null = null;

  /** The viewport's camera in `scene`; throws an Error when it has none. */
  const cameraIn = (scene: SceneState) => {
    const record = scene.viewports.get(viewportId);
    const camera = record === undefined ? undefined : scene.cameras.get(record.cameraId);
    if (camera === undefined) {
      throw new Error(`viewport "${viewportId}" has no camera`);
    }
    return camera;
  };
  /**
   * How the viewport's panorama draws the cards of `scene`, whatever the viewport shows now: what
   * the world's size measures the windows by. A world unit is the same on the world at any lens, so
   * only how semantic depth represents a window depends on the panorama's field of view.
   */
  const measureIn = (scene: SceneState) => {
    const panorama = modes.panorama();
    const horizontal = (panorama.config as Readonly<Record<string, unknown>>)['horizontal'];
    if (panorama.id !== 'torus/1' || typeof horizontal !== 'number') {
      throw new Error(`viewport "${viewportId}" has no torus panorama`);
    }
    return cardMeasureAt(
      scene,
      horizontal,
      features.enabled.depth ? features.depth : null,
      reading,
    );
  };
  /**
   * The sizes the world of `scene` can take, kept for the scene parts they are read from (the
   * windows, their surfaces, the world, the camera's place) and how the
   * panorama draws them: measuring every pair of windows is the work of a commit, never of each
   * preview a drag shows, nor of a control drawn again.
   */
  let sizes: {
    readonly from: readonly unknown[];
    readonly range: WorldSizeRange;
  } | null = null;
  const sizesOf = (scene: SceneState): WorldSizeRange => {
    const camera = cameraIn(scene);
    const panorama = modes.panorama();
    const from = [
      scene.nodes,
      scene.surfaces,
      scene.world,
      ...camera.position,
      panorama.id,
      (panorama.config as Readonly<Record<string, unknown>>)['horizontal'],
      features,
    ];
    if (sizes?.from.every((part, i) => part === from[i]) === true) {
      return sizes.range;
    }
    const range = worldSizeRange(scene, camera.position, measureIn(scene));
    sizes = { from, range };
    return range;
  };
  /**
   * The command that keeps the camera at its height's share of the world's height as the world
   * goes from `before` high to `after` high; null when the height does not change.
   */
  const cameraFollows = (scene: SceneState, before: number, after: number): SceneCommand | null => {
    if (before === after) {
      return null;
    }
    const camera = cameraIn(scene);
    const [x, y, z] = camera.position;
    return {
      type: 'camera.patch',
      id: camera.id,
      position: [x, models.resizedHeight(before, after, y), z],
    };
  };

  /** Commits an orbit transition, or throws its refusal. */
  const transit = (event: OrbitEvent, source: 'user' | 'system' = 'user'): TxResult | null => {
    const next = orbitTransition(workspace.getState(), viewportId, orbit(), event);
    if (next.kind === 'refused') {
      throw new PolicyRefusal(next.field, next.reason);
    }
    return next.commands.length === 0 ? null : workspace.transaction(next.commands, { source });
  };

  const install = (previous: FeatureSettings | null) => {
    const on = features.enabled;
    offer(options.focusMode, on.focus);
    offer(options.mapMode, on.map);
    if (previous?.enabled.orbit !== on.orbit) {
      router.configure({ keymap: orbitKeymap(keymap, on.orbit) });
      if (previous !== null) {
        transit({ kind: 'enable', enabled: on.orbit });
      }
    }
    if (on.snap && unregisterSnap === null) {
      const magnet: MagneticOptions = {
        settings: () => features.snap,
        rings: () => SNAP_RINGS,
        measure: () =>
          cardMeasureOf(
            workspace.getState(),
            viewportId,
            features.enabled.depth ? features.depth : null,
            reading,
          ),
        report: ({ gestureId, snap }) => {
          if (gesture?.gestureId === gestureId) {
            gesture = Object.freeze({ ...gesture, snap });
            tell();
          }
        },
      };
      const stopMove = router.registerPolicy(magneticMovePolicy(magnet));
      const stopResize = router.registerPolicy(magneticResizePolicy(magnet));
      unregisterSnap = () => {
        stopMove();
        stopResize();
      };
    } else if (!on.snap && unregisterSnap !== null) {
      unregisterSnap();
      unregisterSnap = null;
    }
    if (
      viewport !== null &&
      (previous?.enabled.depth !== on.depth || previous.depth !== features.depth)
    ) {
      viewport.setRepresentation(
        on.depth
          ? semanticDepth({
              bands: features.depth,
              focusModeId,
              focus: focusOptions,
              reading,
            })
          : focusCards({ focusModeId, focus: focusOptions, reading }),
      );
    }
    if (!on.cursor) {
      cursor?.hide();
    }
  };

  // The panorama zoomed toward a point: by the wheel and a trackpad's pinch toward the pointer, by
  // two fingers on the background toward their middle, by the `view.zoom` command toward the view's
  // middle.
  const viewZoom = createViewZoom({ workspace, projections, viewportId, modes });
  const unregisterZoomCommand = router.registerCommand(viewZoom.command);
  const unregisterPinchZoom = router.registerPolicy(viewZoom.policy);
  // A burst of the wheel over a window, or turning the workspace, is a gesture of its own: shown
  // as one, ended as one. An upright scroll over the background, or a pinch, zooms the panorama's
  // field of view toward the pointer.
  const bursts = createWheelBursts({
    workspace,
    router,
    projections,
    viewportId,
    gestureHeld: () =>
      (gesture !== null && !gesture.wheel) ||
      router.captures().some((capture) => capture.viewportId === viewportId),
    // The panorama's field of view, only while a mode that shows the panorama is active: a mode
    // that frames its own view (focus) leaves the wheel to the browser.
    zoom: (factor, about) => viewZoom.by(factor, about),
    report(report) {
      if (report.kind === 'started') {
        gesture = Object.freeze({
          gestureId: report.burstId,
          operation: report.operation,
          nodeId: report.nodeId,
          snaps: false,
          wheel: true,
          snap: null,
        });
      } else if (gesture?.gestureId === report.burstId) {
        ended = Object.freeze({
          operation: report.operation,
          nodeId: report.nodeId,
          outcome: report.outcome,
          reason: report.outcome === 'cancelled' ? 'escape' : null,
          snap: null,
        });
        gesture = null;
      }
      tell();
    },
  });

  /**
   * A press on a window makes it the window worked on (`selectionOnPress`): it becomes the
   * selection unless it is already among the selected. Not an undo step.
   */
  const pressed = (nodeId: Id) => {
    const next = models.selectionOnPress([...workspace.getState().selection], nodeId);
    if (next !== null) {
      workspace.transaction([{ type: 'selection.set', ids: next }], { source: 'user' });
    }
  };
  const stopRouter = router.subscribe((event) => {
    if (event.type === 'content.pressed' && event.viewportId === viewportId) {
      // Working in a window's live content makes it the window the keys, the inspector and the
      // map act on, as an operating system activates the window pressed.
      pressed(event.nodeId);
    } else if (event.type === 'gesture.started' && event.viewportId === viewportId) {
      // A window taken by a drag is selected, as a press selects it, so the inspector follows it
      // as it goes.
      const nodeId = event.nodeId;
      if (nodeId !== null && WINDOW_GESTURES.includes(event.operation)) {
        pressed(nodeId);
      }
      gesture = Object.freeze({
        gestureId: event.gestureId,
        operation: event.operation,
        nodeId: event.nodeId,
        snaps:
          event.policyId === MAGNETIC_POLICY_ID || event.policyId === MAGNETIC_RESIZE_POLICY_ID,
        wheel: false,
        snap: null,
      });
      tell();
    } else if (event.type === 'gesture.ended' && gesture?.gestureId === event.gestureId) {
      const finish = event.finish;
      ended = Object.freeze({
        operation: gesture.operation,
        nodeId: gesture.nodeId,
        outcome: finish.outcome,
        reason: finish.outcome === 'cancelled' ? finish.reason : null,
        snap: finish.outcome === 'committed' ? gesture.snap : null,
      });
      gesture = null;
      tell();
    }
  });
  // A scene changed by another route (a scene loaded, a group removed) can leave background drags
  // turning a root that is gone: they go back to the camera.
  // An undo or redo of a change of the world's size takes the windows back or forward with the
  // world; the camera, view state the history does not hold, follows them, keeping its share of the
  // world's height as the change itself kept it.
  let world: WorldRecord = workspace.getState().world;
  const stopScene = workspace.subscribe((event) => {
    if (event.type !== 'transaction.committed') {
      return;
    }
    const scene = workspace.getState();
    const before = world;
    world = scene.world;
    if (event.payload.history !== null) {
      const follow = cameraFollows(scene, before.height, scene.world.height);
      if (follow !== null) {
        workspace.transaction([follow], { source: 'system' });
      }
    }
    const repair = orbitRepair(orbit(), viewportId);
    if (repair.length > 0) {
      workspace.transaction(repair, { source: 'system' });
    }
    tell();
  });

  install(null);

  return Object.freeze({
    status: () =>
      Object.freeze({
        features,
        orbit: orbit(),
        wraps: models.frameWraps({ ...wrapFrame(), on: true, lockable: false }),
        gesture,
        ended,
      }),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    configure(patch: FeaturePatch) {
      const previous = features;
      const next = updateFeatures(previous, patch);
      if (next !== previous) {
        features = next;
        install(previous);
        tell();
      }
      return features;
    },
    reset() {
      const previous = features;
      if (hostFeatures !== previous) {
        features = hostFeatures;
        install(previous);
        tell();
      }
      return features;
    },
    navigate: (to: NavigationTarget) => transit({ kind: 'navigate', to }),
    designate: (nodeId: Id | null) => transit({ kind: 'designate', nodeId }),
    turnWorkspace(degrees: number): CommandOutcome {
      if (!Number.isFinite(degrees)) {
        throw new PolicyRefusal('degrees', 'must be a finite number of degrees');
      }
      const state = orbit();
      if (!state.enabled) {
        throw new PolicyRefusal('feature', 'workspace orbit is turned off');
      }
      if (state.rootId === null) {
        throw new PolicyRefusal('orbit', 'no group is designated for workspace orbit');
      }
      const result = router.dispatch({
        kind: 'command',
        command: 'orbit.turn',
        args: { viewportId, angle: (degrees * Math.PI) / 180 },
        deviceId: 'swf.navigation.controls',
        timestamp: performance.now(),
      });
      const outcome = result.operation?.outcome;
      if (outcome === undefined || !('status' in outcome)) {
        throw new Error(`orbit.turn did not run: ${String(result.reason)}`);
      }
      return outcome;
    },
    turnWorkspaceTo(degrees: number, { preview }: { readonly preview: boolean }) {
      if (typeof degrees !== 'number' || !Number.isFinite(degrees)) {
        throw new PolicyRefusal('degrees', 'must be a finite number of degrees');
      }
      const state = orbit();
      if (!state.enabled) {
        throw new PolicyRefusal('feature', 'workspace orbit is turned off');
      }
      const scene = workspace.getState();
      const rootId = scene.orbitRootId;
      const turned = orbitHeading(scene);
      if (rootId === null || turned === null) {
        throw new PolicyRefusal('orbit', 'no group is designated for workspace orbit');
      }
      const viewport = scene.viewports.get(viewportId);
      const camera = viewport === undefined ? undefined : scene.cameras.get(viewport.cameraId);
      if (camera === undefined) {
        throw new Error(`viewport "${viewportId}" has no camera`);
      }
      // The shorter way round: never more than half a turn.
      const target = (degrees * Math.PI) / 180;
      const angle = Math.atan2(Math.sin(target - turned), Math.cos(target - turned));
      const open = turnPreview;
      if (!preview && open === null && Math.abs(angle) < 1e-12) {
        return null;
      }
      const transform = turnedAbout(placementOf(scene, rootId), camera.position, angle);
      if (transform === null) {
        throw new PolicyRefusal(
          'orbit',
          'the orbit group cannot be turned: its parent is singular',
        );
      }
      const commands = [{ type: 'node.patch' as const, id: rootId, transform }];
      if (preview) {
        const id = open ?? `swf.orbit.turn-to/${String(scene.revision)}`;
        turnPreview = id;
        return workspace.preview(id, commands, { source: 'user' });
      }
      turnPreview = null;
      return workspace.transaction(commands, {
        source: 'user',
        ...(open === null ? {} : { previewId: open }),
      });
    },
    worldSize() {
      return sizesOf(workspace.getState());
    },
    measure(scene: SceneState) {
      return measureIn(scene);
    },
    resizeWorld(size: Partial<WorldRecord>, { preview }: { readonly preview: boolean }) {
      const scene = workspace.getState();
      const range = sizesOf(scene);
      const asked = {
        width: size.width ?? scene.world.width,
        height: size.height ?? scene.world.height,
      };
      for (const axis of ['width', 'height'] as const) {
        const value: unknown = asked[axis];
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          throw new PolicyRefusal(axis, `the world's ${axis} is a finite number of world units`);
        }
        if (value < range.least[axis] || value > range.most[axis]) {
          throw new PolicyRefusal(
            axis,
            `the world's ${axis} is from ${String(range.least[axis])} to ${String(range.most[axis])} world units, so no window overlaps another it does not now (got ${String(value)})`,
          );
        }
      }
      const open = sizePreview;
      if (
        !preview &&
        open === null &&
        asked.width === scene.world.width &&
        asked.height === scene.world.height
      ) {
        return null;
      }
      const camera = cameraIn(scene);
      const commands = resizeCommands(scene, camera.position, asked);
      const follow = cameraFollows(scene, scene.world.height, asked.height);
      if (follow !== null) {
        commands.push(follow);
      }
      if (preview) {
        const id = open ?? `swf.world.size/${String(scene.revision)}`;
        sizePreview = id;
        return workspace.preview(id, commands, { source: 'policy' });
      }
      sizePreview = null;
      return workspace.transaction(commands, {
        source: 'policy',
        ...(open === null ? {} : { previewId: open }),
      });
    },
    representationOf(nodeId: Id): Representation | null {
      const frame = viewport?.lastFrame()?.frame;
      if (frame === undefined) {
        return null;
      }
      const surfaces = new Set(frame.scene.nodes.get(nodeId)?.surfaceIds ?? []);
      return frame.planned.find((p) => surfaces.has(p.fragment.surfaceId))?.representation ?? null;
    },
    input(device: InputAdapter, lock: DomPointerLock | null): InputAdapter {
      return wrappedInput({
        device: bursts.input(device),
        lock,
        viewportId,
        events: (listener) => router.subscribe(listener),
        enabled: () => features.enabled.cursor,
        frame: wrapFrame,
        cursor: (at) => {
          if (at === null) {
            cursor?.hide();
          } else {
            cursor?.show(at.x, at.y);
          }
        },
      });
    },
    attach(presented: PresentedViewport, container: HTMLElement) {
      viewport = presented;
      cursor = createVirtualCursor({ container });
      viewport.setRepresentation(
        features.enabled.depth
          ? semanticDepth({
              bands: features.depth,
              focusModeId,
              focus: focusOptions,
              reading,
            })
          : focusCards({ focusModeId, focus: focusOptions, reading }),
      );
      return () => {
        cursor?.dispose();
        cursor = null;
        viewport = null;
      };
    },
    cancelGesture() {
      return bursts.cancel() || router.cancel('host') > 0;
    },
    dispose() {
      bursts.dispose();
      unregisterPinchZoom();
      unregisterZoomCommand();
      stopRouter();
      stopScene();
      unregisterSnap?.();
      unregisterSnap = null;
      cursor?.dispose();
      cursor = null;
      listeners.clear();
    },
  });
}
