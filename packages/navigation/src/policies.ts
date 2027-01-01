import type { DomPointerLock } from '@swf/backend-dom';
import { createVirtualCursor } from '@swf/backend-dom';
import type {
  CancelReason,
  Id,
  NavigationTarget,
  PreviewResult,
  SceneState,
  TxResult,
  Workspace,
  WorldSize,
} from '@swf/core';
import type { CommandOutcome, InputAdapter, InteractionRouter, KeyBinding } from '@swf/interaction';
import { placementOf, turnedAbout } from '@swf/interaction';
import { models } from '@swf/models';
import type { CardReading, PresentedViewport, Representation } from '@swf/presentation';
import type { View } from './view.js';
import { focusKeymap } from './focus-hold.js';
import { viewGeometryOf } from '@swf/presentation';
import type { ProjectionRegistry } from '@swf/projections';
import { projectionFor } from '@swf/projections';
import type { FeaturePatch, FeatureSettings } from './features.js';
import { DEFAULT_FEATURES, SNAP_RINGS, updateFeatures } from './features.js';
import { selectionOnPress } from './grouping.js';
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
import { readingCards, semanticDepth } from './semantic-depth.js';
import type { FittedWorld, WorldSizeRange } from './world-size.js';
import { fittedWorld, worldSizeRange } from './world-size.js';
import { wallOf } from './wall.js';
import type { WrapFrame } from './wrapped-cursor.js';
import { createWheelBursts } from './wheel-burst.js';
import { createViewZoom } from './zoom.js';
import { wrappedInput } from './wrapped-cursor.js';

/**
 * Navigation's optional capabilities at work: each installed through the framework's
 * public contracts while its feature is on, and taken out, hooks and all, when it is turned off:
 * - focus: a window maximized over the view, with next and previous; turned off, the focus is left;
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
   * The world, and the least sizes it can be given. Its size follows its windows: as large as they
   * need where they stand, as the viewport draws them, and `worldGap` more, or its least when that
   * holds them (`Swf.World.fitAxis`). It grows when a window is added, moved or made larger so that
   * it must, and comes back when it need not be so large, at its seam alone: no window and no
   * camera leaves its place on the wall the world makes. It is no step of undo, and stands in the
   * way of none.
   */
  worldSize(): WorldSizeRange;
  /**
   * How the viewport's panorama draws the cards of `scene`, whatever the viewport shows now: what
   * windows are measured by round the camera (their outlines, their stacks, the world's size).
   */
  measure(scene: SceneState): CardMeasure;
  /**
   * Gives the world a new least width, least height or both; the world is then that size, or as
   * large as its windows need. Every window and camera keeps its place on the wall. With `preview`
   * (a control being dragged) it previews, each preview replacing the last; without, it commits,
   * the preview open included, as one undoable change, or returns null when the world has that
   * least already (ending any preview). Throws {@link PolicyRefusal} naming `width` or `height`
   * for a size that is not a finite number, or one outside {@link Policies.worldSize}'s range.
   */
  resizeWorld(
    size: Partial<WorldSize>,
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
  /** The view, whose focus is left when focus is turned off. */
  readonly view: View;
  /**
   * The host's reading: the field of view at which cards take their own sizes, and the distance
   * along the floor at which a window shown in full is drawn at exactly its own size, or null for
   * the card rules' own sizes (see `NavigationOptions.readingDistance` and
   * `NavigationOptions.readingFieldOfView`).
   */
  readonly reading: CardReading;
  /**
   * The host's settings: the policies start with them, and {@link Policies.reset} puts them back.
   * Default: {@link DEFAULT_FEATURES}.
   */
  readonly features?: FeatureSettings;
  /** The group the windows stand in, which grouping groups them in; null for the scene's root. */
  readonly groupRoot: Id | null;
  /** The room the world keeps free at its seam, in world units (`NavigationOptions.worldGap`). */
  readonly worldGap?: number;
}

/**
 * The capabilities' policies in a viewport, each on as `features` says, its policies installed
 * through the router.
 */
export function createPolicies(options: PolicyOptions): Policies {
  const { workspace, router, projections, viewportId, view } = options;
  const reading = options.reading;
  const keymap: readonly KeyBinding[] = router.settings().keymap;
  /** The window in focus the keymap was last set for: the room's keys hold still while one is. */
  let keyedFocus: string | null = null;
  /** The router's keymap: the focus's while a window is in focus, else the room's, orbit's keys too while it is on. */
  const applyKeymap = () => {
    keyedFocus = view.inFocus();
    router.configure({
      keymap:
        keyedFocus !== null ? focusKeymap(keymap) : orbitKeymap(keymap, features.enabled.orbit),
    });
  };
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
  const measureIn = (scene: SceneState, depth = features.enabled.depth ? features.depth : null) => {
    const panorama = view.panorama();
    const horizontal = (panorama.config as Readonly<Record<string, unknown>>)['horizontal'];
    if (panorama.id !== 'torus/1' || typeof horizontal !== 'number') {
      throw new Error(`viewport "${viewportId}" has no torus panorama`);
    }
    return cardMeasureAt(scene, horizontal, depth, reading);
  };
  const worldGap = options.worldGap ?? 0;
  /**
   * The world of `scene` as large as its windows need, `least` at least: each measured as it is
   * drawn in full, whatever semantic depth shows of it, so no setting of the view moves the layout.
   */
  const fitted = (scene: SceneState, least: WorldSize = scene.world.least): FittedWorld =>
    fittedWorld(
      scene.world,
      wallOf(scene, cameraIn(scene).position, measureIn(scene, null)).windows.map(
        (each) => each.outline,
      ),
      worldGap,
      least,
    );
  /** What the world was last fitted to: what its windows are measured from. */
  let fittedTo: readonly unknown[] = [];
  /**
   * Fits the world to its windows, as the policies' own change, outside the history. Put off while
   * a preview is open: what it shows was worked out in the world as it is, and it ends in a commit
   * or a cancellation, which fits the world again.
   */
  const fit = () => {
    const scene = workspace.getState();
    const from = [scene.nodes, scene.world];
    if (
      from.every((part, i) => part === fittedTo[i]) ||
      workspace.getPresented() !== scene ||
      scene.viewports.get(viewportId) === undefined
    ) {
      return;
    }
    const { commands } = fitted(scene);
    fittedTo = from;
    if (commands.length > 0) {
      const done = workspace.transaction(commands, {
        source: 'policy',
        history: 'outside',
      });
      if (done.status === 'rejected') {
        throw new Error(`the world could not be fitted: ${done.error.message}`);
      }
    }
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
    if (!on.focus && view.inFocus() !== null) {
      view.leaveFocus({ source: 'system' });
    }
    if (previous?.enabled.orbit !== on.orbit) {
      applyKeymap();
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
        on.depth ? semanticDepth({ bands: features.depth, reading }) : readingCards({ reading }),
      );
    }
    if (!on.cursor) {
      cursor?.hide();
    }
  };

  // The panorama zoomed toward a point: by the wheel and a trackpad's pinch toward the pointer, by
  // two fingers on the background toward their middle, by the `view.zoom` command toward the view's
  // middle.
  const viewZoom = createViewZoom({ workspace, projections, viewportId, view });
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
    still: () => view.inFocus() !== null,
    // The panorama's field of view, only while the room is shown: with a window in focus, the
    // wheel is the window's.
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
   * A press on a window makes it the window worked on (`pressSelect` of `Swf.Grouping`): it
   * becomes the selection, first, with the group it stands in, unless it is already among the
   * selected. Not an undo step.
   */
  const pressed = (nodeId: Id) => {
    const next = selectionOnPress(workspace.getState(), options.groupRoot, nodeId);
    if (next !== null) {
      workspace.transaction([{ type: 'selection.set', ids: next }], { source: 'user' });
    }
  };
  const stopRouter = router.subscribe((event) => {
    if (event.type === 'content.pressed' && event.viewportId === viewportId) {
      // Working in a window's live content makes it the window the keys, the inspector and the
      // radar act on, as an operating system activates the window pressed.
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
  // The world follows its windows: fitted after every commit that changed them, its least or its
  // size, and once a preview that put it off has ended.
  const stopScene = workspace.subscribe((event) => {
    if (event.type === 'preview.cancelled') {
      fit();
      return;
    }
    if (event.type !== 'transaction.committed') {
      return;
    }
    fit();
    const repair = orbitRepair(orbit(), viewportId);
    if (repair.length > 0) {
      workspace.transaction(repair, { source: 'system' });
    }
    if ((view.inFocus() !== null) !== (keyedFocus !== null)) {
      applyKeymap();
    }
    tell();
  });

  install(null);
  fit();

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
      return worldSizeRange(workspace.getState());
    },
    measure(scene: SceneState) {
      return measureIn(scene);
    },
    resizeWorld(size: Partial<WorldSize>, { preview }: { readonly preview: boolean }) {
      const scene = workspace.getState();
      const range = worldSizeRange(scene);
      const { least } = scene.world;
      const asked = { width: size.width ?? least.width, height: size.height ?? least.height };
      for (const axis of ['width', 'height'] as const) {
        const value: unknown = asked[axis];
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          throw new PolicyRefusal(
            axis,
            `the world's least ${axis} is a finite number of world units`,
          );
        }
        if (value < range.least[axis] || value > range.most[axis]) {
          throw new PolicyRefusal(
            axis,
            `the world's least ${axis} is from ${String(range.least[axis])} to ${String(range.most[axis])} world units (got ${String(value)})`,
          );
        }
      }
      const open = sizePreview;
      if (
        !preview &&
        open === null &&
        asked.width === least.width &&
        asked.height === least.height
      ) {
        return null;
      }
      const { commands } = fitted(scene, asked);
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
          ? semanticDepth({ bands: features.depth, reading })
          : readingCards({ reading }),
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
