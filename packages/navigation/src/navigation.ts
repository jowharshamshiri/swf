import type { ChromeInks } from '@swf/backend-dom';
import {
  animationFrames,
  createDomInput,
  DOM_COMPOSITOR_ID,
  DOM_RENDERER_ID,
  DomCompositor,
  DomRenderer,
  showDegraded,
} from '@swf/backend-dom';
import type { GeometryInks } from '@swf/backend-geometry';
import {
  GEOMETRY_RENDERER_ID,
  GeometryRenderer,
  LAYER_COMPOSITOR_ID,
  LayerCompositor,
  LayeredRenderer,
} from '@swf/backend-geometry';
import type {
  Id,
  JsonValue,
  NodeRecord,
  PreviewResult,
  SceneCommand,
  SceneState,
  TxOutcome,
  TxResult,
  Workspace,
} from '@swf/core';
import { createWorkspace, makeError, SwfFailure, worldMatrix } from '@swf/core';
import { models } from '@swf/models';
import type {
  CommandOutcome,
  DispatchResult,
  InputAdapter,
  InputIntent,
  InteractionRouter,
} from '@swf/interaction';
import {
  cameraHeightOf,
  createInteractionRouter,
  DEFAULT_KEYBOARD_STEPS,
  roomLimitsOf,
} from '@swf/interaction';
import type {
  BackendChoice,
  CardReading,
  PresentationRegistry,
  PresentedViewport,
  Presenter,
  StandInReason,
  SwitchOutcome,
  TitleBarButton,
  TitleBarColours,
  WindowHover,
} from '@swf/presentation';
import {
  createPresentationRegistry,
  createPresenter,
  iconDrawingIssue,
  windowTitle,
} from '@swf/presentation';
import type { ProjectionRegistry } from '@swf/projections';
import { headingOf, cameraRotation, createProjectionRegistry, torusAt } from '@swf/projections';
import type { SurfaceAdapter, SurfaceRuntime } from '@swf/surfaces';
import { createSurfaceRuntime } from '@swf/surfaces';
import type { CompositionPlan, GroupTarget } from './composition.js';
import {
  CompositionRefusal,
  detachSurface,
  mergeWindow,
  moveSurface,
  partOf,
  recombineParts,
  regroupWindow,
  splitWindow,
} from './composition.js';
import {
  arrangeLeadsOf,
  groupCommands,
  movesWith,
  selectedGroupsOf,
  selectionOnTap,
  selectionOnTurn,
  tidyCommands,
  ungroupCommands,
  windowsIn,
} from './grouping.js';
import type { ExperimentId } from './experiments.js';
import { experimentPlan } from './experiments.js';
import type { FeaturePatch, FeatureSettings } from './features.js';
import { ARRANGE_RINGS, DEFAULT_FEATURES, FeatureError, updateFeatures } from './features.js';
import { MANIPULATION_POLICIES } from './manipulation.js';
import type { NavigationIcons, WindowAction } from './title-buttons.js';
import {
  CLOSE_BUTTON_ID,
  FOCUS_BUTTON_ID,
  NAVIGATION_BUTTON_IDS,
  NEXT_BUTTON_ID,
  PREVIOUS_BUTTON_ID,
  PRESS_COMMAND_ID,
  pressCommand,
  titleButtonPolicy,
} from './title-buttons.js';
import type { AroundSide } from './map.js';
import {
  aroundCamera,
  arrangedAround,
  hostDistances,
  placedAt,
  ringDistances,
  windowsInView,
} from './map.js';
import type { ArrangeStyle } from './spiral.js';
import { ARRANGE_STYLES } from './spiral.js';
import type { OnBase } from './base-place.js';
import { placeInStyle } from './base-place.js';
import { besidePlace, ownPlace, rowTop } from './beside.js';
import type { Standing, Wall } from './wall.js';
import { onWall, standing, wallOf } from './wall.js';
import { focusHoldCommand, focusHoldPolicy, focusStepCommand } from './focus-hold.js';
import type { FocusTier, View } from './view.js';
import {
  createView,
  FIELD_OF_VIEW,
  fieldOfViewOf,
  panoramaProjection,
  ViewRefusal,
} from './view.js';
import { revealLeast, revealLook } from './reveal.js';
import type { Policies } from './policies.js';
import { createPolicies, PolicyRefusal } from './policies.js';
import type { Pose, PoseTarget } from './pose.js';
import { posedPatch, poseOf } from './pose.js';
import type { Attachment, Search } from './search.js';
import { createSearch } from './search.js';

/** The viewport navigation presents the workspace in. */
export const VIEWPORT_ID = 'main';

/** The camera the viewport looks through. */
export const CAMERA_ID = 'camera';

/** The presentation backends the viewport can be shown with. */
export const BACKEND_IDS = ['dom', 'geometry'] as const;

/** A presentation backend: `dom` places live elements; `geometry` also draws what it can. */
export type BackendId = (typeof BACKEND_IDS)[number];

/** The layered renderer: live content from the DOM, everything else drawn on canvases. */
export const LAYERED_RENDERER_ID = 'swf.layered-renderer/1';

/** Each backend, with the other as its fallback. */
const BACKENDS: Readonly<Record<BackendId, readonly BackendChoice[]>> = Object.freeze({
  dom: [
    { renderer: DOM_RENDERER_ID, compositor: DOM_COMPOSITOR_ID },
    { renderer: LAYERED_RENDERER_ID, compositor: LAYER_COMPOSITOR_ID },
  ],
  geometry: [
    { renderer: LAYERED_RENDERER_ID, compositor: LAYER_COMPOSITOR_ID },
    { renderer: DOM_RENDERER_ID, compositor: DOM_COMPOSITOR_ID },
  ],
});

/** Which backend a renderer belongs to. */
function backendOf(renderer: string | undefined): BackendId | null {
  switch (renderer) {
    case DOM_RENDERER_ID:
      return 'dom';
    case LAYERED_RENDERER_ID:
    case GEOMETRY_RENDERER_ID:
      return 'geometry';
    default:
      return null;
  }
}

/**
 * The colours window chrome is drawn in, each named by a CSS custom property of the host's page
 * (such as `--vscode-focusBorder`): frames, the selected window's frame, the focused window's,
 * names, the ground names are written on, and each attention tone's mark, on which a mark's
 * sentence is written in the ground's colour. The DOM backend lays chrome out with the properties
 * themselves; the geometry backend draws with the colours they resolve to, again whenever the
 * page's appearance changes.
 */
export interface ChromeTokens {
  /** Every window's frame. */
  readonly frame: string;
  /** The selected window's frame. */
  readonly selected: string;
  /** The focused window's frame. */
  readonly focused: string;
  /** Windows' names. */
  readonly text: string;
  /** The ground names are written on, and the colour an attention mark's sentence is written in. */
  readonly ground: string;
  /** The mark of a window whose attention tone is `waiting`. */
  readonly waiting: string;
  /** The mark of a window whose attention tone is `alert`. */
  readonly alert: string;
}

/** The DOM backend's inks: each token as the browser resolves it. */
function domInks(tokens: ChromeTokens): ChromeInks {
  return Object.freeze({
    frame: `var(${tokens.frame})`,
    selected: `var(${tokens.selected})`,
    focused: `var(${tokens.focused})`,
    text: `var(${tokens.text})`,
    ground: `var(${tokens.ground})`,
    waiting: `var(${tokens.waiting})`,
    alert: `var(${tokens.alert})`,
  });
}

/**
 * The geometry backend's inks: each token resolved to a colour as the page's appearance has it, and
 * again whenever the appearance (the colour scheme, or the root's `data-appearance`) changes.
 * Throws an Error naming a token that resolves to no colour.
 */
function resolvedInks(document: Document, tokens: ChromeTokens): () => GeometryInks {
  const view = document.defaultView;
  if (view === null) {
    throw new Error('the document is not in a window');
  }
  const dark = view.matchMedia('(prefers-color-scheme: dark)');
  let resolvedFor: string | null = null;
  let inks: GeometryInks | null = null;
  const resolve = (token: string, probe: HTMLElement): string => {
    probe.style.setProperty('color', `var(${token})`);
    const colour = view.getComputedStyle(probe).color;
    if (colour === '') {
      throw new Error(`the chrome token ${token} does not resolve to a colour`);
    }
    return colour;
  };
  return () => {
    const appearance = `${String(dark.matches)}/${document.documentElement.dataset['appearance'] ?? ''}`;
    if (inks === null || appearance !== resolvedFor) {
      // Never shown: it only lets the browser resolve a token as this page has it.
      const probe = document.createElement('span');
      probe.hidden = true;
      document.body.append(probe);
      try {
        inks = Object.freeze({
          frame: resolve(tokens.frame, probe),
          selected: resolve(tokens.selected, probe),
          focused: resolve(tokens.focused, probe),
          text: resolve(tokens.text, probe),
          ground: resolve(tokens.ground, probe),
          waiting: resolve(tokens.waiting, probe),
          alert: resolve(tokens.alert, probe),
        });
      } finally {
        probe.remove();
      }
      resolvedFor = appearance;
    }
    return inks;
  };
}

/**
 * What the viewport's element says to assistive technology, and what a stand-in says, in the
 * host's words and language.
 */
export interface NavigationWords {
  /** What the viewport's element is, said as its role (`aria-roledescription`). */
  readonly role: string;
  /** Its name (`aria-label`). */
  readonly label: string;
  /** Which keys act there (`aria-description`). */
  readonly keys: string;
  /**
   * What the close on each window's title bar does, said as its tooltip and its name to assistive
   * technology: it removes the window from the workspace, leaving its content as it is.
   */
  readonly close: string;
  /**
   * What the focus on each window's title bar does, said as its tooltip and its name to assistive
   * technology: `focus` on a window not in focus (it is given the whole view), `leaveFocus` on the
   * window in focus (the room is shown again as it was).
   */
  readonly focus: string;
  /** As {@link NavigationWords.focus}, on the window in focus. */
  readonly leaveFocus: string;
  /** What the next on the title bar of the window in focus does. */
  readonly next: string;
  /** What the previous on the title bar of the window in focus does. */
  readonly previous: string;
  /** What a stand-in for a window's content says, for each reason it stands in. */
  standIn(reason: StandInReason): string;
}

/**
 * Makes the element the panorama is presented in the view: one stop of the page's keyboard order,
 * a spatial workspace the keyboard operates (FR-109, UX-012, UX-013), saying what it is and which
 * keys act there; and ground no scroll carries past (`overscroll-behavior: none`), so a trackpad's
 * swipe sideways over it turns the view instead of going back a page. A press in it that is not in
 * a window's live content gives it the keyboard, as a press in any list does, though the framework
 * keeps that press from the page: so a window clicked is then moved or focused by its keys.
 * A reader typing in a window who presses its title bar types on into the view, so no key here
 * removes a window. Returns what puts the element back as it was.
 */
function asView(element: HTMLElement, words: NavigationWords): () => void {
  const attributes: Readonly<Record<string, string>> = {
    tabindex: '0',
    role: 'application',
    'aria-roledescription': words.role,
    'aria-label': words.label,
    'aria-description': words.keys,
  };
  const before = Object.keys(attributes).map((name) => [name, element.getAttribute(name)] as const);
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, value);
  }
  const overscroll = element.style.getPropertyValue('overscroll-behavior');
  element.style.setProperty('overscroll-behavior', 'none');
  const take = (event: Event) => {
    const target = event.target;
    const live = target instanceof Element && target.closest('[data-swf-slot]') !== null;
    if (!live && element.ownerDocument.activeElement !== element) {
      element.focus({ preventScroll: true });
    }
  };
  // Before the framework hears the press, which may keep it from the page.
  element.addEventListener('pointerdown', take, { capture: true });
  return () => {
    element.removeEventListener('pointerdown', take, { capture: true });
    element.style.setProperty('overscroll-behavior', overscroll);
    for (const [name, value] of before) {
      if (value === null) {
        element.removeAttribute(name);
      } else {
        element.setAttribute(name, value);
      }
    }
  };
}

/** Windows removed from the workspace as one undoable change ({@link Navigation.removeWindows}). */
export interface WindowsRemoved {
  /** The windows named, as they were named. */
  readonly ids: readonly Id[];
  /** Each one's name as it was (its label, or its ID for a window with none), in the same order. */
  readonly labels: readonly string[];
  /** The transaction that removed them, which undo takes back while it is the last. */
  readonly transactionId: string;
}

/**
 * What the host says of its windows, which navigation never looks into: how a window made from
 * another's surface is linked to it, what the Windows view groups and arrangement orders by, which
 * metadata search reads, and what a window composition makes for a surface is given.
 */
export interface WindowTraits {
  /**
   * The metadata key (`host.<name>` or `ext.<extension-id>.<name>`) under which a window made from
   * another window's surface keeps that window's ID: the window it is a part of.
   */
  readonly partOfKey: string;
  /** The metadata keys of the host's that search matches text against. */
  readonly searchKeys: readonly string[];
  /** The category a window is listed in, or null for none. */
  readonly category: (node: NodeRecord) => string | null;
  /**
   * The colours a window's title bar is drawn in (the colour of what it holds, say), or null for a
   * bar in the chrome's own colours.
   */
  readonly titleBar: (node: NodeRecord, state: SceneState) => TitleBarColours | null;
  /**
   * What windows arranged round the camera are ordered by after what they show: such as a colour.
   * Windows with the same key stand together.
   */
  readonly arrangeKey: (node: NodeRecord) => string;
  /**
   * The window a window stands on by default, its base, or null for a window standing on its own:
   * arranging puts it on its base's stack, at the nearer end, as wide as the base
   * ({@link Navigation.arrangeWindows}). Default: every window stands on its own.
   */
  readonly stackOn?: (node: NodeRecord, state: SceneState) => Id | null;
  /**
   * The window a window stands beside by default, what it belongs to, or null for one that belongs
   * to none: arranging puts it there ({@link Navigation.arrangeWindows}). A window that stands on
   * another ({@link stackOn}) is put on it instead. Default: none.
   */
  readonly beside?: (node: NodeRecord, state: SceneState) => Id | null;
  /**
   * How window `node` is arranged on window `base`, its base: on a stack, above and below it in its
   * column, at the nearer end, as wide as it; on a spiral, round it layer after layer from north,
   * counter-clockwise, drawn its cell's size; or in a block of columns above it (`stack-top`) or
   * below it (`stack-bottom`), as many as fit within its width as drawn and `BLOCK_LEEWAY` of it
   * more, row by row away from it, {@link columnSize} ({@link Navigation.arrangeWindows}). Windows
   * on one base may be arranged in different ways, such as some above it and others below. Default:
   * every window stacks.
   */
  readonly arrangeStyle?: (node: NodeRecord, base: NodeRecord, state: SceneState) => ArrangeStyle;
  /**
   * The width and height, in world units, window `node` is given in a block of columns on window
   * `base`. Windows of one block are given one size, so its columns are of one width and its rows
   * of one height. Default: the base's own.
   */
  readonly columnSize?: (
    node: NodeRecord,
    base: NodeRecord,
    state: SceneState,
  ) => readonly [number, number];
  /**
   * How far out along the floor, in world units, arranging stands a window: what it is (its type),
   * never how many windows its stack holds. A window on the circle stands there at the camera's
   * height, a stacked one there in its base's column ({@link Navigation.arrangeWindows}); it is
   * within the room's floor (`ROOM_FLOOR`). Default: three rings, the windows round the circle
   * laid on them in turn, each stacked window at its base's distance.
   */
  readonly arrangeDistance?: (node: NodeRecord, state: SceneState) => number;
  /**
   * The host's actions on a window, read at every frame and at every press: buttons on its title
   * bar, in this order, before navigation's own close. A host whose actions change while the scene
   * does not asks for a frame (`viewport.invalidate()`). Default: none on any window.
   */
  readonly actions?: (node: NodeRecord, state: SceneState) => readonly WindowAction[];
  /**
   * The tags and metadata a window composition makes for a surface is given, besides the link to
   * the window it is a part of, which navigation adds under {@link partOfKey}.
   */
  newWindowFor(
    surface: {
      readonly id: Id;
      readonly adapterTypeId: string;
      readonly bindingKey: string | null;
    },
    state: SceneState,
  ): {
    /** The window's tags. */
    readonly tags: readonly string[];
    /** Its metadata, under the host's keys. */
    readonly metadata: Readonly<Record<string, JsonValue>>;
  };
}

/** A step of multi-surface composition (FR-126). */
export type CompositionStep =
  | {
      /** A surface out of its window into a window of its own. */
      readonly kind: 'detach';
      /** The surface's ID. */
      readonly surfaceId: Id;
    }
  | {
      /** A surface into another window. */
      readonly kind: 'move';
      /** The surface's ID. */
      readonly surfaceId: Id;
      /** The window it goes into. */
      readonly windowId: Id;
    }
  | {
      /** A window's surfaces into another window. */
      readonly kind: 'merge';
      /** The window whose surfaces go. */
      readonly windowId: Id;
      /** The window they go into. */
      readonly targetId: Id;
    }
  | {
      /** Each surface of a window but its first into a window of its own. */
      readonly kind: 'split';
      /** The window's ID. */
      readonly windowId: Id;
    }
  | {
      /** Every part of the window this one came from (or of this one) back into it. */
      readonly kind: 'recombine';
      /** The window's ID. */
      readonly windowId: Id;
    }
  | {
      /** A window into another group. */
      readonly kind: 'regroup';
      /** The window's ID. */
      readonly windowId: Id;
      /** The group it goes into: one that exists, or a new one. */
      readonly target: GroupTarget;
    };

/** An input intent dispatched, with what the framework did with it, for the host to measure. */
export interface ObservedInput {
  /** The input adapter that dispatched it. */
  readonly adapterId: string;
  /** The intent. */
  readonly intent: InputIntent;
  /** What the framework did with it. */
  readonly result: DispatchResult;
}

/** Where navigation stands: what its status bar and controls show. */
export interface NavigationStatus {
  /** Windows in the scene, archived ones aside. */
  readonly windows: number;
  /** The backend the viewport is presented with, or null while it has none (degraded). */
  readonly backend: BackendId | null;
  /** The window in focus, over the whole view, or null while the room is shown. */
  readonly focused: Id | null;
}

/** How navigation starts in a host's element. */
export interface NavigationOptions {
  /** The element the viewport fills; navigation keeps the viewport as large as it, always. */
  readonly root: HTMLElement;
  /** The workspace's ID. */
  readonly id: string;
  /** The host's surface adapters, through which its content is attached; at least one. */
  readonly adapters: readonly SurfaceAdapter[];
  /** What the host says of its windows. */
  readonly windows: WindowTraits;
  /** The backend the viewport is first presented with; the other is its fallback. */
  readonly backend: BackendId;
  /** The custom properties window chrome takes its colours from. */
  readonly chrome: ChromeTokens;
  /** What the viewport's element and the stand-ins say. */
  readonly words: NavigationWords;
  /** The icons of navigation's own controls on the windows' title bars. */
  readonly icons: NavigationIcons;
  /** The window whose animation frames pace presentation. Default: the root's. */
  readonly window?: Window;
  /**
   * The distance R along the floor, in world units, at which a window shown in full is drawn at
   * exactly its own size at the reading field of view, its content's CSS pixels the screen's: a
   * window in full r units out is drawn at `R / r` of its size there, larger nearer and smaller
   * farther, continuously. For a host whose windows
   * hold live content read and worked in where they stand. Default: the card rules' own scale
   * (`cardScale`), which draws a window in full at a little less than its own size at the usual
   * distances.
   */
  readonly readingDistance?: number;
  /**
   * The field of view across, in degrees within {@link FIELD_OF_VIEW}, that the panorama opens at
   * and at which cards take their own sizes: a window in full at the reading distance is drawn at
   * exactly its own size there. A change of the field of view zooms the whole scene from the camera
   * as a lens does: at θ every card is `readingFieldOfView / θ` of its size here, the spacing of
   * their places across and down alike. Default: the whole circle, `FIELD_OF_VIEW.max`.
   */
  readonly readingFieldOfView?: number;
  /**
   * The host's own settings of the capabilities, as a change to the defaults ({@link
   * DEFAULT_FEATURES}): navigation starts with them, and putting the capabilities back
   * (`swf.feature.reset`) returns to them. Refused, naming the setting (`features.<field>`), when
   * one cannot be used. Default: the defaults, every capability on.
   */
  readonly features?: FeaturePatch;
  /**
   * The group the host's windows stand in, which grouping makes its groups in and never dissolves
   * ({@link Navigation.group}): its windows, and the groups in it, are what a press selects and
   * grouping gathers; null for windows standing at the scene's root. A host whose windows stand in
   * a group of its own names it here, or a press on any of them would take that whole group.
   */
  readonly groupRoot: Id | null;
  /**
   * The room the world keeps free at its seam, in world units, besides what its windows span: the
   * world is as large as they need and this much more, or its least (`SceneState.world.least`) when
   * that holds them (`Policies.worldSize`). It is also the room between the places of the row
   * ({@link Navigation.placeApart}, {@link Navigation.arrangeWindows}). Default: 0, the windows' own
   * span.
   */
  readonly worldGap?: number;
  /**
   * The room between a window and one placed beside it, in world units
   * ({@link Navigation.placeBeside}). Default: 0.3, 24 CSS pixels at the reading distance.
   */
  readonly besideGap?: number;
}

/**
 * A host's spatial workspace with the whole navigation experience: one viewport in the host's
 * element showing the host's content in a panorama, any one window of it in focus over the whole
 * view, the seven capabilities (focus, workspace orbit, the wrapped cursor, magnetic snapping,
 * semantic depth, composition, and saving, which
 * the host's own saving follows), search, and the window operations its controls run. Every member
 * is the framework's public API; the host owns its element and its content, and `dispose` gives
 * both back as they were.
 */
export interface Navigation {
  /** The element the viewport fills. */
  readonly root: HTMLElement;
  /** The group the windows stand in and are grouped in (`NavigationOptions.groupRoot`); null: the scene's root. */
  readonly groupRoot: Id | null;
  /** The workspace: the scene, its history and its transactions. */
  readonly workspace: Workspace;
  /** The surfaces' runtime, with the host's adapters registered. */
  readonly runtime: SurfaceRuntime;
  /** The projections, the torus panorama registered. */
  readonly projections: ProjectionRegistry;
  /** The renderers and compositors of both backends. */
  readonly presentation: PresentationRegistry;
  /** What presents the viewport, frame by frame. */
  readonly presenter: Presenter;
  /** The viewport as it is presented in the root. */
  readonly viewport: PresentedViewport;
  /** Input: the keys, pointer gestures, policies and spatial commands. */
  readonly router: InteractionRouter;
  /** The view: the panorama's field of view, and the window in focus. */
  readonly view: View;
  /** Finding windows by their labels, tags, the host's searchable metadata and groups. */
  readonly search: Search;
  /** The seven capabilities, each turned on and off on its own, and their policies. */
  readonly policies: Policies;
  /** What the host said of its windows. */
  readonly windows: WindowTraits;
  /**
   * The host's reading: its reading distance ({@link NavigationOptions.readingDistance}), null for
   * none, and its reading field of view ({@link NavigationOptions.readingFieldOfView}).
   */
  readonly reading: CardReading;
  /** Where navigation stands now. */
  status(): NavigationStatus;
  /** Calls `listener` whenever the status changes; returns what stops it. */
  subscribe(listener: (status: NavigationStatus) => void): () => void;
  /** The window a window is a part of, under the host's {@link WindowTraits.partOfKey}. */
  partOf(node: NodeRecord): Id | null;
  /**
   * The IDs of the buttons on a window's title bar as they stand now, left to right: the host's
   * actions, then navigation's own (previous and next on the window in focus, focus while it is on,
   * and close); none for an ID that is no active window.
   */
  titleButtonsOf(id: Id): readonly string[];
  /** Presents the viewport with another backend, handing its live content over. */
  switchBackend(backend: BackendId): Promise<SwitchOutcome>;
  /**
   * Selects a window, as a press does (with the group it stands in, `selectionOnTurn`), focuses it
   * and turns the camera to face it, showing the panorama, moving the
   * camera up or down the world as far as the window's outline, title bar included, needs to be in
   * sight: kept when it is wholly in view already, else centred down the view, or, taller than the
   * view, its title bar at the top (`revealLook`). While the camera stays where this leaves it, the
   * window is brought into view again whenever the view's size changes. The window itself does not
   * move. With `least`, the camera does not turn to face it but moves no more than it must for the
   * window to be wholly in sight (`revealLeast`), so what stood beside it stays in view. While a
   * window is in focus, the room behind it stays as it is and the focus moves to this window
   * instead. Throws an Error naming an ID that is no window.
   */
  revealWindow(id: string, options?: { readonly least?: boolean }): TxResult;
  /**
   * Puts a window at a world position (each coordinate left out stays as it is), inside the room:
   * one undoable commit.
   */
  placeWindow(
    id: string,
    at: {
      readonly x?: number | undefined;
      readonly y?: number | undefined;
      readonly z?: number | undefined;
    },
  ): TxResult;
  /**
   * Poses a window as the inspector's controls set it: round the camera, out from it, up and
   * sized, each left out staying as it is ({@link posedPatch}). With `preview`, the change is
   * shown and not committed, replacing the pose shown before; without it, it is committed as one
   * undoable change, ending the pose shown. A control dragged previews as it moves and commits
   * once when let go: one undo puts it back. Posing another window ends the pose shown first.
   */
  poseWindow(
    id: string,
    target: PoseTarget,
    options: { readonly preview: boolean },
  ): TxResult | PreviewResult;
  /**
   * Puts a window straight ahead of the camera or straight behind it, at its distance and height,
   * facing the camera as it did: one undoable commit. Throws a RangeError for a window standing at
   * the camera.
   */
  placeAround(id: string, side: AroundSide): TxResult;
  /**
   * Arranges every window that stands on its own and is not locked, by what it shows and the host's
   * arrangement key. A window that belongs to nothing has a place of its own, and the places stand
   * side by side in a row at the camera's height, from straight ahead of it to the right,
   * {@link NavigationOptions.worldGap} apart, each as wide as all that stands at it; the window stands
   * at the distance the host gives it ({@link WindowTraits.arrangeDistance}), or, for a host that
   * gives none, on three rings in turn, one within each band semantic depth draws by. With it stand
   * the windows that belong to it: those the host stacks on it ({@link WindowTraits.stackOn}), each
   * at its own distance (its base's, for a host that gives none) as the host says it stands there
   * ({@link WindowTraits.arrangeStyle}), and those it stands beside it ({@link WindowTraits.beside}).
   * The world is made large enough for them all. One undoable commit; null when there is no window
   * to arrange. Throws a `PolicyRefusal`, moving nothing, when the host gives a window no distance or
   * one outside the room's floor (field `arrangeDistance`), no style on its base or one it does not
   * know (field `arrangeStyle`), or no size for its columns (field `columnSize`), naming the window.
   */
  arrangeWindows(): TxResult | null;
  /**
   * Where a new window would stand on window `baseId`, as the panorama draws them now, arranged
   * there as `how` says: in which style, `floor` units out along the floor (the base's distance,
   * when left out). On its stack, at the base's heading, as wide as the base and `height` high,
   * edge to edge as drawn above the stack's topmost window or below its bottommost, whichever is
   * nearer the base, above on a tie (the Lean model `Swf.Stack`); on its spiral, on the first place
   * round the base no window covers, layer by layer and counter-clockwise from north, drawn its
   * cell's size (`Swf.Spiral`); or in the block of columns above or below it, `size` in size, on the
   * place nearest the base no window covers, the westmost on a tie (`Swf.Columns`), which there
   * always is: the world grows to hold it. Null when there is no such window standing in the scene,
   * or it has no placement. A host stands the window there itself, in one transaction with the
   * `commands` that come with the place, before its own. Throws a RangeError for a height or a size
   * that is not positive, or a floor outside the room's; an Error when no place round a spiral's
   * base is free.
   */
  placeOnBase(baseId: Id, how: OnBase): Standing | null;
  /**
   * Where a new window that belongs to window `baseId` would stand beside it, `size` in size, at its
   * distance along the floor or `floor` units out: to its right, its left, below it or above it,
   * {@link NavigationOptions.besideGap} away, then at its corners, then a place farther out, covering
   * no window and covered by none (`besidePlace`, the Lean model `Swf.Beside`). Null when there is no
   * such window standing in the scene. The host stands the window there as it does one
   * {@link Navigation.placeOnBase} places. Throws a RangeError for a size that is not positive, or a
   * floor outside the room's.
   */
  placeBeside(
    baseId: Id,
    how: { readonly size: readonly [number, number]; readonly floor?: number | undefined },
  ): Standing | null;
  /**
   * Where a new window that belongs to nothing in the room would stand, `size` in size and `floor`
   * units out: in a place of its own in the row the windows stand in, where nothing stands above it,
   * below it or within {@link NavigationOptions.worldGap} beside it, the nearest to where the camera
   * faces (`ownPlace`, the Lean model `Swf.Row`). The row is where most of the windows that stand on
   * no other ({@link WindowTraits.stackOn}) have their top edges; in an empty room, where the camera
   * looks. There always is such a place: the world grows to hold it. The host stands the window there
   * as it does one {@link Navigation.placeOnBase} places. Throws a RangeError for a size that is not
   * positive, or a floor outside the room's.
   */
  placeApart(how: { readonly size: readonly [number, number]; readonly floor: number }): Standing;
  /**
   * Turns the camera to a heading, in degrees to the right of straight ahead, keeping its height:
   * view state, never undone.
   */
  turnCamera(degrees: number): TxResult;
  /**
   * Moves the camera to a height in the world, in world units, wrapped by the world's height,
   * keeping its heading: view state, never undone. Throws {@link ViewRefusal} naming `height` for
   * one that is not a finite number.
   */
  raiseCamera(height: number): TxResult;
  /** How a window stands as the panorama shows it now (a held window where it is held). */
  poseOf(id: string): Pose | null;
  /**
   * Runs one of the framework's spatial commands as the host's controls do, in the panorama's
   * view: what it did, or why it did nothing. A held window's moves preview. Throws an Error when
   * the command did not run.
   */
  spatial(command: string, args: Readonly<Record<string, JsonValue>>): CommandOutcome;
  /**
   * Removes windows from the workspace, with what they hold, as one undoable change (UX-011). Their
   * surfaces' content is the host's: removing a window never deletes or stops it. A window inside
   * another one named goes with it. Throws an Error naming an ID that is no window.
   */
  removeWindows(ids: readonly string[]): TxResult;
  /**
   * Calls `listener` with each removal of windows from the workspace ({@link removeWindows}, by
   * its command or a window's close) once it is committed; returns what stops it.
   */
  onRemoved(listener: (removed: WindowsRemoved) => void): () => void;
  /**
   * Rearranges supplied surfaces among windows, or a window among groups, as one undoable change.
   * Throws {@link CompositionRefusal} naming the field at fault; a window's only surface is never
   * split from it.
   */
  compose(step: CompositionStep): TxResult;
  /**
   * Groups windows, as a vector editor groups shapes, as one undoable change: what `windowIds` (the
   * selection, when left out) make up, each wholly selected group as one member, goes into a new
   * group named `label`, made in the innermost group holding them all, and a group they leave with
   * one member is dissolved (`Swf.Grouping`). Throws {@link GroupingRefusal} naming the field at
   * fault: fewer than two members, or an ID that is no window of the group root.
   */
  group(windowIds?: readonly Id[], label?: string): TxResult;
  /**
   * Ungroups, as one undoable change: each group `windowIds` (the selection, when left out) hold
   * wholly, the outermost, is dissolved, its members going to its parent. Throws
   * {@link GroupingRefusal} when they hold no group wholly.
   */
  ungroup(windowIds?: readonly Id[]): TxResult;
  /** The groups the selection holds wholly, the outermost: those whose bounds show. */
  selectedGroups(): readonly Id[];
  /**
   * Applies an experiment ({@link experimentPlan}): turns the capabilities on and off through
   * {@link Policies.configure}, then sets the view up to show the capability it isolates through
   * the view and the orbit policy, as their own controls do: the window selected in focus or the
   * room, what a background drag turns, and the whole circle in view. Changes no window, and
   * nothing undo puts back: each result is a commit of view state, in the order made. Throws a
   * `FeatureError`, a `ViewRefusal` or a `PolicyRefusal` when a step is refused.
   */
  applyExperiment(id: ExperimentId): readonly TxResult[];
  /** Calls `listener` with every input intent dispatched and its result; returns what stops it. */
  observeInput(listener: (input: ObservedInput) => void): () => void;
  /**
   * Unregisters a backend's renderer, as a host whose renderer went away would: the viewport
   * falls back to the other, or degrades when it has none. Throws an Error when it is removed
   * already. `restoreBackend` registers it again.
   */
  removeBackend(backend: BackendId): void;
  /** Registers a removed backend's renderer again and restores the viewport onto it. */
  restoreBackend(backend: BackendId): Promise<SwitchOutcome>;
  /** The backends whose renderers are removed. */
  removedBackends(): readonly BackendId[];
  /**
   * Stops navigation and gives the host's element and content back: the viewport closed, every
   * surface detached, the workspace disposed.
   */
  dispose(): Promise<void>;
}

/** The viewport presented in one element: its view, the input taken there, its size kept. */
interface Mount {
  readonly viewport: PresentedViewport;
  release(): Promise<void>;
}

/**
 * Starts navigation in a host's element: a workspace with the torus panorama, the
 * host's adapters, the DOM and geometry backends, the presenter, input with the panorama's direct
 * manipulation, the view and its focus, the capabilities' policies and search,
 * every one registered through the framework's public API. The workspace starts empty but for
 * its camera and viewport: the host adds its windows by transactions. Throws an Error when the
 * root is not in a window, a `ValidationError` from the workspace for an option it refuses.
 */
export async function createNavigation(options: NavigationOptions): Promise<Navigation> {
  const { root, windows } = options;
  const groupRoot = options.groupRoot;
  const worldGap = options.worldGap ?? 0;
  const besideGap = options.besideGap ?? 0.3;
  for (const [name, gap] of Object.entries({ worldGap, besideGap })) {
    if (!(Number.isFinite(gap) && gap >= 0)) {
      throw new Error(`${name}: a number of world units, none or more (got ${String(gap)})`);
    }
  }
  const document = root.ownerDocument;
  const view = options.window ?? document.defaultView;
  if (view === null) {
    throw new Error('the root element is not in a window');
  }
  if (options.adapters.length === 0) {
    throw new Error('adapters: navigation needs at least one of the host’s surface adapters');
  }
  const readingDistance = options.readingDistance ?? null;
  if (readingDistance !== null && !(Number.isFinite(readingDistance) && readingDistance > 0)) {
    throw new Error(
      `readingDistance: a distance along the floor above zero, in world units (got ${String(readingDistance)})`,
    );
  }
  const readingFieldOfView = options.readingFieldOfView ?? FIELD_OF_VIEW.max;
  if (!(
    Number.isFinite(readingFieldOfView) &&
    readingFieldOfView >= FIELD_OF_VIEW.min &&
    readingFieldOfView <= FIELD_OF_VIEW.max
  )) {
    throw new Error(
      `readingFieldOfView: a field of view from ${String(FIELD_OF_VIEW.min)}° to ${String(FIELD_OF_VIEW.max)}° (got ${String(readingFieldOfView)})`,
    );
  }
  const reading: CardReading = Object.freeze({
    distance: readingDistance,
    fieldOfView: readingFieldOfView,
  });
  const features = hostFeatures(options.features);
  if (!/^(?:host\.|ext\.[^.]+\.)./.test(windows.partOfKey)) {
    throw new Error(
      `windows.partOfKey: "${windows.partOfKey}" must be a host.<name> or ext.<extension-id>.<name> metadata key`,
    );
  }
  /** A monotonic clock with sub-millisecond resolution: operations and hit queries are timed by it. */
  const timer = () => view.performance.now();
  // One frame source paces the workspace's announcements and the presenter's frames, so a drag
  // preview announced at an animation frame is presented in that frame.
  const frames = animationFrames(view);
  const workspace = createWorkspace({
    id: options.id,
    // Drag previews are announced once per animation frame.
    frameBoundary: (flush) => {
      frames.request(flush);
    },
    timer,
  });
  const presentation = createPresentationRegistry();
  const projections = createProjectionRegistry({
    kinds: workspace.mutator(),
    projectors: presentation.registrar(),
  });
  projections.register(torusAt(readingFieldOfView));

  // The viewport is exactly its element's size, fractions of a pixel included, so the scene laid out
  // at it ends at the element's edge. A size rounded up would lay it out past that edge, which a
  // container that scrolls counts as overflow: its scrollbars would come, shrink the element, the
  // scene would be laid out smaller, the overflow and the scrollbars would go, and it would grow
  // back, the view flipping between two sizes. An element of no size (hidden) still gives a pixel.
  const sizeOf = (width: number, height: number) => ({
    width: Math.max(1, width),
    height: Math.max(1, height),
    devicePixelRatio: view.devicePixelRatio,
  });
  const box = root.getBoundingClientRect();
  const created = workspace.transaction([
    { type: 'camera.create', camera: { id: CAMERA_ID, label: 'Camera' } },
    {
      type: 'viewport.create',
      viewport: {
        id: VIEWPORT_ID,
        cameraId: CAMERA_ID,
        projection: panoramaProjection(readingFieldOfView),
        size: sizeOf(box.width, box.height),
      },
    },
  ]);
  if (created.status !== 'committed') {
    throw new Error(`the viewport could not be created: ${JSON.stringify(created)}`);
  }

  const runtime = createSurfaceRuntime(workspace);
  for (const adapter of options.adapters) {
    runtime.registerAdapter(adapter);
  }

  const { words } = options;
  /** Navigation's own button `id`, named by `words[key]` and drawn by `icons[key]`. */
  const ownButton = (
    id: string,
    key: 'close' | 'focus' | 'leaveFocus' | 'next' | 'previous',
  ): TitleBarButton => {
    const label: unknown = words[key];
    if (typeof label !== 'string' || label.trim() === '') {
      throw new Error(`words.${key} says what a title bar's button does, and is not blank`);
    }
    const issue = iconDrawingIssue(options.icons[key]);
    if (issue !== null) {
      throw new Error(`icons.${key}: ${issue}`);
    }
    return Object.freeze({ id, label, icon: options.icons[key] });
  };
  /** Navigation's own buttons on the windows' title bars, close at the bar's right end. */
  const closeButton = ownButton(CLOSE_BUTTON_ID, 'close');
  const focusButton = ownButton(FOCUS_BUTTON_ID, 'focus');
  const leaveButton = ownButton(FOCUS_BUTTON_ID, 'leaveFocus');
  const nextButton = ownButton(NEXT_BUTTON_ID, 'next');
  const previousButton = ownButton(PREVIOUS_BUTTON_ID, 'previous');
  const domChrome = domInks(options.chrome);
  const geometryInks = resolvedInks(document, options.chrome);
  const standIn = (reason: StandInReason) => words.standIn(reason);
  /**
   * The window the pointer hovers over where a press would take it, as the router last said it:
   * both backends show it before anything is pressed.
   */
  let hovered: WindowHover | null = null;
  const hover = (viewportId: Id): WindowHover | null =>
    viewportId === VIEWPORT_ID ? hovered : null;
  const titleBars = (nodeId: Id): TitleBarColours | null => {
    const state = workspace.getState();
    const node = state.nodes.get(nodeId);
    return node === undefined ? null : options.windows.titleBar(node, state);
  };
  /**
   * The buttons on a window's title bar, as they stand: the host's actions on it, then
   * navigation's own: previous and next on the window in focus, focus while focus is on, and close;
   * none for a node that is not an active window. Focus stands in the same place on a window in
   * focus and out of it, second from the right.
   */
  const buttonsOf = (nodeId: Id): readonly (TitleBarButton | WindowAction)[] => {
    const state = workspace.getState();
    const node = state.nodes.get(nodeId);
    if (node?.kind !== 'window' || node.status !== 'active') {
      return [];
    }
    const actions = options.windows.actions?.(node, state) ?? [];
    const taken = actions.find((action) => NAVIGATION_BUTTON_IDS.includes(action.id));
    if (taken !== undefined) {
      throw new Error(
        `the host's action "${taken.id}" on window "${nodeId}" takes the ID of navigation's own button`,
      );
    }
    if (!policies.status().features.enabled.focus) {
      return [...actions, closeButton];
    }
    const inFocus = state.viewports.get(VIEWPORT_ID)?.maximized === nodeId;
    return inFocus
      ? [...actions, previousButton, nextButton, leaveButton, closeButton]
      : [...actions, focusButton, closeButton];
  };
  const renderers: Readonly<Record<BackendId, () => () => void>> = {
    dom: () =>
      presentation.registerRenderer(
        new DomRenderer({
          document,
          chrome: { inks: domChrome, titleBars, hover, buttons: buttonsOf },
          standIn,
        }),
      ),
    geometry: () =>
      presentation.registerRenderer(
        new LayeredRenderer({
          id: LAYERED_RENDERER_ID,
          native: new DomRenderer({ document, standIn }),
          geometry: new GeometryRenderer({
            projections,
            drawables: (surfaceId) => runtime.handleOf(surfaceId),
            standIn,
            inks: geometryInks,
            titleBars,
            hover,
            buttons: buttonsOf,
            // Names in the page's typeface, as the page writes its own text.
            typeface: () => view.getComputedStyle(document.body).fontFamily,
          }),
        }),
      ),
  };
  /** Each backend's renderer's unregistration, while it is registered. */
  const registered = new Map<BackendId, () => void>(
    BACKEND_IDS.map((backend) => [backend, renderers[backend]()]),
  );
  presentation.registerCompositor(new DomCompositor());
  presentation.registerCompositor(new LayerCompositor());

  const presenter = createPresenter({
    workspace,
    runtime,
    registry: presentation,
    frames,
    showDegraded,
    now: timer,
  });

  const router = createInteractionRouter({
    workspace,
    projections,
    presentation: (surfaceId) => mount.viewport.presentation(surfaceId),
    // Picking finds the cards the panorama draws, sized as semantic depth shows them.
    representation: () => mount.viewport.representation(),
    // Content that keeps Alt and a press as its own (a terminal, an editor) says so by its handle's
    // `takeover` capability; a surface with no handle bound shows the framework's placeholder,
    // which keeps nothing.
    takeover: (surfaceId) => {
      const presented = runtime.get(surfaceId);
      if (presented === undefined) {
        throw new Error(`surface "${surfaceId}" is not in the surface runtime`);
      }
      return presented.capabilities === null || presented.capabilities.takeover;
    },
    titleButtons: (nodeId) => buttonsOf(nodeId).map((button) => button.id),
    // A window moves with its group, or with the selection it is in; a tap selects its group, or
    // enters the group that is the selection (`Swf.Grouping`).
    movesWith: (scene, nodeId) => movesWith(scene, groupRoot, nodeId),
    selectionOnTap: (scene, nodeId) => selectionOnTap(scene, groupRoot, nodeId),
    timer,
  });
  /**
   * Presses a button on a window's title bar: the close removes the window, as the reader's
   * removal does (`removeWindows`); a host's action runs.
   */
  const pressTitleButton = (nodeId: Id, button: string): CommandOutcome => {
    const refused = (key: string, message: string) =>
      new SwfFailure(
        makeError('INVALID_INPUT', `command ${PRESS_COMMAND_ID}: ${key} ${message}`, {
          path: `args.${key}`,
        }),
      );
    const node = workspace.getState().nodes.get(nodeId);
    if (node?.kind !== 'window' || node.status !== 'active') {
      throw refused('nodeId', `names no window in the workspace (got ${JSON.stringify(nodeId)})`);
    }
    const found = buttonsOf(nodeId).find((candidate) => candidate.id === button);
    if (found === undefined) {
      throw refused(
        'button',
        `names no button on the title bar of window "${nodeId}" (got ${JSON.stringify(button)})`,
      );
    }
    if (button === FOCUS_BUTTON_ID || button === NEXT_BUTTON_ID || button === PREVIOUS_BUTTON_ID) {
      try {
        const result =
          button === FOCUS_BUTTON_ID
            ? models.doublePress(roomView.inFocus(), nodeId).kind === 'leave'
              ? roomView.leaveFocus()
              : roomView.focus(nodeId)
            : roomView.stepFocus(button === NEXT_BUTTON_ID ? 'next' : 'previous');
        if (result.status === 'queued') {
          throw new SwfFailure(
            makeError(
              'INVALID_TRANSITION',
              'focus cannot change inside a workspace event listener',
            ),
          );
        }
        return result;
      } catch (error) {
        if (error instanceof ViewRefusal) {
          return { status: 'unchanged', reason: error.message };
        }
        throw error;
      }
    }
    if (button === CLOSE_BUTTON_ID) {
      const result = navigation.removeWindows([nodeId]);
      if (result.status === 'queued') {
        throw new SwfFailure(
          makeError(
            'INVALID_TRANSITION',
            'a window cannot be closed inside a workspace event listener',
          ),
        );
      }
      return result;
    }
    (found as WindowAction).run();
    return {
      status: 'unchanged',
      reason: `"${found.label}" is the host's action on window "${nodeId}": the scene is as it was`,
    };
  };
  router.registerCommand(pressCommand(pressTitleButton));
  router.registerPolicy(titleButtonPolicy(pressTitleButton));
  // What a press would take where the pointer hovers, shown before anything is pressed: a window
  // by its title bar, its card or its content with the takeover held, or the edge of its band.
  const stopHover = router.subscribe((event) => {
    if (event.type !== 'pointer.hovered' || event.viewportId !== VIEWPORT_ID) {
      return;
    }
    const { nodeId, shows } = event;
    const next: WindowHover | null =
      nodeId !== null &&
      (shows === 'grab' || shows === 'resize' || shows === 'takeover' || shows === 'press')
        ? {
            nodeId,
            edge: shows === 'resize' ? event.edge : null,
            button: shows === 'press' ? event.button : null,
          }
        : null;
    // A button hovered says what it does as its tooltip, as a toolbar's button does; the rest of a
    // title bar says its window's whole title, as a tab does, however short the bar cuts it.
    const label =
      next === null
        ? null
        : next.button !== null
          ? (buttonsOf(next.nodeId).find((button) => button.id === next.button)?.label ?? null)
          : event.region === 'title-bar' && next.edge === null
            ? windowTitle(workspace.getState(), next.nodeId)
            : null;
    if (label === null || label === '') {
      root.removeAttribute('title');
    } else {
      root.setAttribute('title', label);
    }
    if (JSON.stringify(next) !== JSON.stringify(hovered)) {
      hovered = next;
      if (mount.viewport.state === 'active') {
        mount.viewport.invalidate();
      }
    }
  });
  // Ctrl (⌘) and click to select more: the panorama's direct manipulation beyond the framework's
  // own move (Shift along the floor) and resize.
  for (const policy of MANIPULATION_POLICIES) {
    router.registerPolicy(policy);
  }
  // A and D turn the camera as Alt+← and Alt+→ do, the keys a game turns with, kept to the
  // panorama as every framework key is. Set before the policies read the keymap they keep.
  router.configure({
    keymap: [
      ...router.settings().keymap,
      {
        key: 'a',
        modifiers: [],
        command: 'camera.turn',
        args: { heading: -DEFAULT_KEYBOARD_STEPS.turn },
      },
      {
        key: 'd',
        modifiers: [],
        command: 'camera.turn',
        args: { heading: DEFAULT_KEYBOARD_STEPS.turn },
      },
    ],
  });
  /** The pose the inspector's controls show and have not committed yet, by window. */
  let posePreview: { readonly nodeId: Id; readonly previewId: string } | null = null;
  /**
   * The distance a window stands at, as focus takes the windows of a round: the host's distance
   * for it, else how far it stands along the floor from the camera.
   */
  const tierOf: FocusTier = (node, state) => {
    const hosted = windows.arrangeDistance?.(node, state);
    if (hosted !== undefined) {
      return hosted;
    }
    const world = worldMatrix(state.nodes, node.id);
    const eye = state.cameras.get(CAMERA_ID)?.position;
    if (world === undefined || eye === undefined) {
      throw new Error(`window "${node.id}" has no place to measure its distance from`);
    }
    return Math.hypot(world[12] - eye[0], world[14] - eye[2]);
  };
  const roomView = createView(workspace, VIEWPORT_ID, tierOf);
  // While a window is in focus the room holds still: its keys step the focus, a drag on the
  // window's bar or frame moves nothing.
  router.registerCommand(focusStepCommand(roomView));
  router.registerCommand(focusHoldCommand);
  router.registerPolicy(focusHoldPolicy(roomView, VIEWPORT_ID));
  const policies = createPolicies({
    workspace,
    router,
    projections,
    viewportId: VIEWPORT_ID,
    view: roomView,
    reading,
    features,
    groupRoot,
    worldGap,
  });
  const inputs = new Set<(input: ObservedInput) => void>();
  /** The device's adapter, with every dispatch it makes told to those observing input. */
  const observed = (device: InputAdapter): InputAdapter => ({
    id: device.id,
    apiVersion: device.apiVersion,
    connect: (dispatch) =>
      device.connect((intent) => {
        const result = dispatch(intent);
        for (const listener of inputs) {
          listener({ adapterId: device.id, intent, result });
        }
        return result;
      }),
  });

  const mountIn = async (
    element: HTMLElement,
    backends: readonly BackendChoice[],
  ): Promise<Mount> => {
    // The viewport is as large as its element, always: when the element is resized, and when a
    // change of the scene (a restored space, an undo) gives it another size.
    const box = element.getBoundingClientRect();
    let measured = sizeOf(box.width, box.height);
    let mounted = true;
    const fit = () => {
      if (!mounted) {
        return;
      }
      const current = workspace.getState().viewports.get(VIEWPORT_ID)?.size;
      if (
        current !== undefined &&
        (current.width !== measured.width ||
          current.height !== measured.height ||
          current.devicePixelRatio !== measured.devicePixelRatio)
      ) {
        workspace.dispatch(
          { type: 'viewport.patch', id: VIEWPORT_ID, size: measured },
          { source: 'system' },
        );
      }
    };
    const resizes = new ResizeObserver((entries) => {
      const entry = entries.at(-1);
      if (entry === undefined) {
        return;
      }
      measured = sizeOf(entry.contentRect.width, entry.contentRect.height);
      fit();
    });
    fit();
    const unwatchSize = workspace.watch(
      (state) => state.viewports.get(VIEWPORT_ID)?.size,
      () => {
        // After the change that set it has been told to everyone.
        queueMicrotask(fit);
      },
    );
    const opened = await presenter.open({ viewportId: VIEWPORT_ID, container: element, backends });
    const detach = policies.attach(opened, element);
    const dom = createDomInput({
      root: element,
      viewportId: VIEWPORT_ID,
      events: (listener) => router.subscribe(listener),
    });
    const unregisterInput = router.registerInputAdapter(
      observed(policies.input(dom, dom.pointerLock)),
    );
    resizes.observe(element);
    const restoreElement = asView(element, words);
    return {
      viewport: opened,
      async release() {
        mounted = false;
        restoreElement();
        resizes.disconnect();
        unwatchSize();
        unregisterInput();
        detach();
        await opened.dispose();
      },
    };
  };

  const mount = await mountIn(root, BACKENDS[options.backend]);

  const attachmentOf = (state: SceneState, nodeId: string): Attachment => {
    const surfaceId = state.nodes.get(nodeId)?.surfaceIds[0];
    const presented = surfaceId === undefined ? undefined : runtime.get(surfaceId);
    switch (presented?.state) {
      case 'ready':
      case 'presented':
      case 'hidden':
        return 'attached';
      case 'binding':
      case 'detaching':
        return 'pending';
      case 'error':
        return 'failed';
      default:
        return 'unbound';
    }
  };
  /** The windows the view shows in a scene state, kept for that state: a search asks for each. */
  let covered: { readonly state: SceneState; readonly shown: ReadonlySet<string> } | null = null;
  const coverageOf = (state: SceneState, nodeId: string) => {
    if (covered?.state !== state) {
      covered = {
        state,
        shown: windowsInView(state, VIEWPORT_ID, projections, (id) =>
          workspace.presentedGeometry(id),
        ),
      };
    }
    return covered.shown.has(nodeId) ? ('in-view' as const) : ('out-of-view' as const);
  };
  const search = createSearch({
    workspace,
    viewportId: VIEWPORT_ID,
    metadataKeys: windows.searchKeys,
    attachment: attachmentOf,
    coverage: coverageOf,
    watch: (refresh) => runtime.subscribe(refresh),
  });

  const listeners = new Set<(status: NavigationStatus) => void>();
  /** Who hears each removal of windows ({@link Navigation.onRemoved}). */
  const removalListeners = new Set<(removed: WindowsRemoved) => void>();
  let lastStatus: NavigationStatus | null = null;
  const status = (): NavigationStatus => {
    let count = 0;
    for (const node of workspace.getState().nodes.values()) {
      if (node.kind === 'window' && node.status !== 'archived') {
        count += 1;
      }
    }
    return Object.freeze({
      windows: count,
      backend:
        mount.viewport.state === 'active' ? backendOf(mount.viewport.backend?.renderer) : null,
      focused: roomView.inFocus(),
    });
  };
  const announce = () => {
    const next = status();
    if (
      lastStatus !== null &&
      lastStatus.windows === next.windows &&
      lastStatus.backend === next.backend &&
      lastStatus.focused === next.focused
    ) {
      return;
    }
    lastStatus = next;
    for (const listener of listeners) {
      listener(next);
    }
  };
  /**
   * The window last brought into view (`revealWindow`) and the camera's rotation and position that
   * left: while the camera stays so, a change of the view's size (the host's page resized) brings the
   * window into view again at the new size. Moving the camera, or the window going, ends it; while a
   * window is in focus the room behind it is left as it is.
   */
  let revealed: {
    readonly id: Id;
    readonly rotation: readonly number[];
    readonly position: readonly number[];
  } | null = null;
  const lookAt = (id: Id, least = false) =>
    (least ? revealLeast : revealLook)(
      workspace.getState(),
      VIEWPORT_ID,
      id,
      projections,
      (surfaceId) => workspace.presentedGeometry(surfaceId),
      mount.viewport.representation(),
    );
  /** Keeps the window revealed as the camera committed now leaves it, once committed. */
  const keepRevealed = (id: Id, result: TxResult) => {
    const keep = (status: string) => {
      const camera = workspace.getState().cameras.get(CAMERA_ID);
      revealed =
        status === 'committed' && camera !== undefined
          ? { id, rotation: camera.rotation, position: camera.position }
          : null;
    };
    if (result.status === 'queued') {
      revealed = null;
      void result.completion.then((outcome) => {
        keep(outcome.status);
      });
    } else {
      keep(result.status);
    }
  };
  const refitRevealed = () => {
    const kept = revealed;
    if (kept === null) {
      return;
    }
    const state = workspace.getState();
    const camera = state.cameras.get(CAMERA_ID);
    if (
      camera === undefined ||
      camera.rotation.some((v, i) => v !== kept.rotation[i]) ||
      camera.position.some((v, i) => v !== kept.position[i]) ||
      state.nodes.get(kept.id)?.kind !== 'window'
    ) {
      revealed = null;
      return;
    }
    if (roomView.inFocus() !== null) {
      return;
    }
    const look = lookAt(kept.id);
    const rotation = cameraRotation(look.heading);
    const [x, , z] = camera.position;
    const position = [x, look.height, z] as const;
    if (
      rotation.every((v, i) => v === camera.rotation[i]) &&
      position.every((v, i) => v === camera.position[i])
    ) {
      return;
    }
    keepRevealed(
      kept.id,
      workspace.transaction([{ type: 'camera.patch', id: CAMERA_ID, rotation, position }], {
        source: 'system',
      }),
    );
  };
  const unwatch = workspace.subscribe((event) => {
    if (event.type === 'transaction.committed') {
      announce();
    }
    if (
      event.type === 'viewport.updated' &&
      event.payload.viewportId === VIEWPORT_ID &&
      event.payload.fields.includes('size')
    ) {
      refitRevealed();
    }
  });
  const unwatchPresenter = presenter.subscribe(() => {
    announce();
  });

  /** A composition plan committed, or its refusal thrown. */
  const commitPlan = (plan: CompositionPlan): TxResult => {
    if (plan.kind === 'refused') {
      throw new CompositionRefusal(plan.field, plan.reason);
    }
    return workspace.transaction(plan.commands, { source: 'user' });
  };
  const partKey = windows.partOfKey;
  /**
   * What a window made for a surface is given: the host's tags and metadata, and a link to the
   * window it is a part of (the first one, when a part is broken again).
   */
  const newWindowFor = (surfaceId: Id) => {
    const state = workspace.getState();
    const surface = state.surfaces.get(surfaceId);
    if (surface === undefined) {
      throw new Error(`no surface "${surfaceId}"`);
    }
    const given = windows.newWindowFor(
      { id: surface.id, adapterTypeId: surface.adapterTypeId, bindingKey: surface.bindingKey },
      state,
    );
    const owner = state.nodes.get(surface.ownerNodeId);
    const origin = owner === undefined ? null : (partOf(owner, partKey) ?? owner.id);
    return {
      tags: given.tags,
      metadata: { ...given.metadata, ...(origin === null ? {} : { [partKey]: origin }) },
    };
  };
  /**
   * The wall of the scene as the panorama draws it, for a window to be placed on it: refused for
   * sides that are no sizes, or a floor outside the room's.
   */
  const wallFor = (sides: readonly number[], floor: number | undefined): Wall => {
    for (const side of sides) {
      if (!(Number.isFinite(side) && side > 0)) {
        throw new RangeError(
          `a window's width and height are positive numbers of world units (got ${String(side)})`,
        );
      }
    }
    const state = workspace.getState();
    const { nearest, farthest } = roomLimitsOf(state);
    if (floor !== undefined && !(Number.isFinite(floor) && floor >= nearest && floor <= farthest)) {
      throw new RangeError(
        `a window stands within the room's floor, ${String(nearest)} to ${String(farthest)} units out (got ${String(floor)})`,
      );
    }
    return wallOf(state, camera().position, policies.measure(state));
  };
  /**
   * How the host arranges the windows on window `base` (its `arrangeStyle`, stacks when it gives
   * none), refused when the host cannot say or names a style navigation does not know.
   */
  const styleOf = (node: NodeRecord, base: NodeRecord, state: SceneState): ArrangeStyle => {
    const given = windows.arrangeStyle;
    if (given === undefined) {
      return 'stack';
    }
    let style: unknown;
    try {
      style = given(node, base, state);
    } catch (error) {
      throw new PolicyRefusal(
        'arrangeStyle',
        `window "${node.id}" has no style to be arranged on window "${base.id}" by: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const known = ARRANGE_STYLES.find((each) => each === style);
    if (known === undefined) {
      throw new PolicyRefusal(
        'arrangeStyle',
        `window "${node.id}" is to be arranged on window "${base.id}" by "${String(style)}", which is none of ${ARRANGE_STYLES.join(', ')}`,
      );
    }
    return known;
  };
  /**
   * The size the host gives the windows in a block of columns on window `base` (its `columnSize`,
   * the base's own when it gives none), refused when the host cannot say or it is no size.
   */
  const columnSizeOf = (
    node: NodeRecord,
    base: NodeRecord,
    state: SceneState,
  ): readonly [number, number] => {
    const given = windows.columnSize;
    if (given === undefined) {
      return [base.bounds[0], base.bounds[1]];
    }
    let size: readonly [number, number];
    try {
      size = given(node, base, state);
    } catch (error) {
      throw new PolicyRefusal(
        'columnSize',
        `window "${node.id}" has no size for the columns on window "${base.id}": ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (!size.every((side) => Number.isFinite(side) && side > 0)) {
      throw new PolicyRefusal(
        'columnSize',
        `window "${node.id}" is to be ${size.join(' by ')} units in the columns on window "${base.id}", which is no size`,
      );
    }
    return size;
  };
  const camera = () => {
    const found = workspace.getState().cameras.get(CAMERA_ID);
    if (found === undefined) {
      throw new Error(`no camera "${CAMERA_ID}"`);
    }
    return found;
  };

  const navigation: Navigation = {
    root,
    groupRoot,
    workspace,
    runtime,
    projections,
    presentation,
    presenter,
    viewport: mount.viewport,
    router,
    view: roomView,
    search,
    policies,
    windows,
    reading,
    status,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    partOf: (node) => partOf(node, partKey),
    titleButtonsOf: (id) => Object.freeze(buttonsOf(id).map((button) => button.id)),
    async switchBackend(backend) {
      const [choice] = BACKENDS[backend];
      if (choice === undefined) {
        throw new Error(`backend "${backend}" has no renderer`);
      }
      const outcome = await mount.viewport.switchBackend(choice);
      announce();
      return outcome;
    },
    revealWindow(id, { least = false } = {}) {
      const node = workspace.getState().nodes.get(id);
      if (node?.kind !== 'window') {
        throw new Error(`no window "${id}"`);
      }
      // In focus, the focus moves to it and the room behind stays as it was.
      if (roomView.inFocus() !== null) {
        return roomView.focus(id);
      }
      const look = lookAt(id, least);
      const [x, , z] = camera().position;
      // Selected as a press selects it: with the group it stands in, or the selection kept.
      const selection = selectionOnTurn(workspace.getState(), groupRoot, id);
      const result = workspace.transaction(
        [
          ...(selection === null ? [] : [{ type: 'selection.set', ids: [...selection] } as const]),
          { type: 'focus.set', id },
          {
            type: 'camera.patch',
            id: CAMERA_ID,
            rotation: cameraRotation(look.heading),
            position: [x, look.height, z],
          },
        ],
        { source: 'user' },
      );
      keepRevealed(id, result);
      return result;
    },
    placeWindow(id, at) {
      const state = workspace.getState();
      const transform = placedAt(state, id, camera().position, at);
      if (transform === null) {
        throw new Error(`window "${id}" cannot be placed: its group's placement is singular`);
      }
      return workspace.dispatch({ type: 'node.patch', id, transform }, { source: 'user' });
    },
    poseWindow(id, target, { preview }) {
      const state = workspace.getState();
      const eye = camera().position;
      const open = posePreview;
      // Another window's pose shown is ended first: a pose shows one window at a time.
      if (open !== null && open.nodeId !== id) {
        workspace.cancelPreview(open.previewId, 'host');
        posePreview = null;
      }
      const patch = posedPatch(state, id, eye, target);
      if (patch === null) {
        throw new Error(`window "${id}" cannot be posed: its group's placement is singular`);
      }
      const shown = posePreview;
      if (preview) {
        const previewId = shown?.previewId ?? `swf.window.pose/${id}/${String(state.revision)}`;
        posePreview = { nodeId: id, previewId };
        return workspace.preview(previewId, [patch], { source: 'user' });
      }
      posePreview = null;
      return workspace.transaction([patch], {
        source: 'user',
        ...(shown === null ? {} : { previewId: shown.previewId }),
      });
    },
    placeAround(id, side) {
      const state = workspace.getState();
      if (state.nodes.get(id)?.kind !== 'window') {
        throw new Error(`no window "${id}"`);
      }
      const transform = aroundCamera(state, id, VIEWPORT_ID, side);
      if (transform === null) {
        throw new Error(`window "${id}" cannot be placed: its group's placement is singular`);
      }
      return workspace.dispatch({ type: 'node.patch', id, transform }, { source: 'user' });
    },
    arrangeWindows() {
      const state = workspace.getState();
      const measure = policies.measure(state);
      const arrangeDistance = windows.arrangeDistance;
      const limits = roomLimitsOf(state);
      // The host's distance for a window, refused when the host cannot give one or gives one off
      // the room's floor: arranging moves nothing then, and says why.
      const distanceOf = (
        node: NodeRecord,
        given: (node: NodeRecord, state: SceneState) => number,
      ) => {
        let distance: number;
        try {
          distance = given(node, state);
        } catch (error) {
          throw new PolicyRefusal(
            'arrangeDistance',
            `window "${node.id}" has no distance to be arranged at: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
        if (!(
          Number.isFinite(distance) &&
          distance >= limits.nearest &&
          distance <= limits.farthest
        )) {
          throw new PolicyRefusal(
            'arrangeDistance',
            `window "${node.id}" is to be arranged ${String(distance)} units out, outside the room's floor (${String(limits.nearest)} to ${String(limits.farthest)})`,
          );
        }
        return distance;
      };
      const commands = arrangedAround(
        state,
        VIEWPORT_ID,
        arrangeDistance === undefined
          ? ringDistances(ARRANGE_RINGS)
          : hostDistances((node) => distanceOf(node, arrangeDistance)),
        (node) => windows.arrangeKey(node),
        {
          stackOn: (node) => windows.stackOn?.(node, state) ?? null,
          beside: (node) => windows.beside?.(node, state) ?? null,
          style: (node, base) => styleOf(node, base, state),
          columnSize: (node, base) => columnSizeOf(node, base, state),
          gap: worldGap,
          besideGap,
          measure,
        },
        // Each group is arranged as one, by its lead.
        new Map(
          arrangeLeadsOf(state, groupRoot).map(([group, lead]) => [
            lead,
            windowsIn(state, group).filter((id) => id !== lead),
          ]),
        ),
      );
      return commands.length === 0 ? null : workspace.transaction(commands, { source: 'user' });
    },
    placeOnBase(baseId, how) {
      const wall = wallFor([how.height, ...how.size], how.floor);
      const put = placeInStyle(wall, baseId, how);
      return put === null ? null : standing(wall, put, worldGap);
    },
    placeBeside(baseId, { size, floor }) {
      const wall = wallFor(size, floor);
      const put = besidePlace(wall, baseId, size, besideGap, floor);
      return put === null ? null : standing(wall, put, worldGap);
    },
    placeApart({ size, floor }) {
      const wall = wallFor(size, floor);
      const { scene } = wall;
      const { rotation, position } = camera();
      const look = onWall(scene.world, headingOf(rotation), position[1]);
      const onNone = (id: Id) => {
        const node = scene.nodes.get(id);
        return node !== undefined && (windows.stackOn?.(node, scene) ?? null) === null;
      };
      const put = ownPlace(wall, size, floor, {
        look: look.across,
        gap: Math.max(worldGap, besideGap),
        top: rowTop(wall, look.across, onNone),
        height: look.height,
      });
      return standing(wall, put, worldGap);
    },
    turnCamera(degrees) {
      return workspace.dispatch(
        {
          type: 'camera.patch',
          id: CAMERA_ID,
          rotation: cameraRotation((degrees * Math.PI) / 180),
        },
        { source: 'user' },
      );
    },
    raiseCamera(height) {
      if (typeof height !== 'number' || !Number.isFinite(height)) {
        throw new ViewRefusal(
          'height',
          `the camera's height is a finite number of world units (got ${String(height)})`,
        );
      }
      const state = workspace.getState();
      const [x, , z] = camera().position;
      return workspace.dispatch(
        {
          type: 'camera.patch',
          id: CAMERA_ID,
          position: [x, cameraHeightOf(state, [x, height, z]), z],
        },
        { source: 'user' },
      );
    },
    poseOf(id) {
      const scene = workspace.getPresented();
      const eye = scene.cameras.get(CAMERA_ID);
      if (eye === undefined) {
        throw new Error(`no camera "${CAMERA_ID}"`);
      }
      return poseOf(scene, id, eye.position);
    },
    spatial(command, args) {
      const result = router.dispatch({
        kind: 'command',
        command,
        args: { ...args },
        deviceId: 'swf.navigation.controls',
        timestamp: view.performance.now(),
      });
      const outcome = result.operation?.outcome;
      if (outcome === undefined || !('status' in outcome)) {
        throw new Error(`${command} did not run: ${String(result.reason)}`);
      }
      return outcome;
    },
    removeWindows(ids) {
      const state = workspace.getState();
      for (const id of ids) {
        if (state.nodes.get(id)?.kind !== 'window') {
          throw new Error(`no window "${id}"`);
        }
      }
      const named = new Set(ids);
      /** Whether a window is inside another one named: removing that one takes it too. */
      const within = (id: string): boolean => {
        for (
          let up = state.nodes.get(id)?.parentId ?? null;
          up !== null;
          up = state.nodes.get(up)?.parentId ?? null
        ) {
          if (named.has(up)) {
            return true;
          }
        }
        return false;
      };
      const labels = ids.map((id) => state.nodes.get(id)?.label ?? id);
      const said = (outcome: TxOutcome) => {
        if (outcome.status === 'committed') {
          const removed = Object.freeze({
            ids: Object.freeze([...ids]),
            labels: Object.freeze(labels),
            transactionId: outcome.transactionId,
          });
          for (const listener of [...removalListeners]) {
            listener(removed);
          }
        }
      };
      // The groups they leave are tidied in the same change: one left with no window goes, one
      // left with one member is dissolved.
      const result = workspace.transaction(
        [
          ...[...named]
            .filter((id) => !within(id))
            .map((id): SceneCommand => ({ type: 'node.delete', id, mode: 'subtree' })),
          ...tidyCommands(state, groupRoot, named),
        ],
        { source: 'user' },
      );
      if (result.status === 'queued') {
        void result.completion.then(said);
      } else {
        said(result);
      }
      return result;
    },
    onRemoved(listener) {
      removalListeners.add(listener);
      return () => {
        removalListeners.delete(listener);
      };
    },
    compose(step) {
      if (!policies.status().features.enabled.composition) {
        throw new CompositionRefusal('feature', 'composition is turned off');
      }
      const state = workspace.getState();
      switch (step.kind) {
        case 'detach':
          return commitPlan(detachSurface(state, step.surfaceId, newWindowFor));
        case 'split':
          return commitPlan(splitWindow(state, step.windowId, newWindowFor));
        case 'recombine': {
          // The window the parts came from, and every window that is a part of it.
          const node = state.nodes.get(step.windowId);
          const origin = node === undefined ? step.windowId : (partOf(node, partKey) ?? node.id);
          const parts = [...state.nodes.values()]
            .filter(
              (n) => n.kind === 'window' && n.status === 'active' && partOf(n, partKey) === origin,
            )
            .map((n) => n.id);
          return commitPlan(recombineParts(state, origin, parts));
        }
        case 'move':
          return commitPlan(moveSurface(state, step.surfaceId, step.windowId));
        case 'merge':
          return commitPlan(mergeWindow(state, step.windowId, step.targetId));
        case 'regroup':
          return commitPlan(regroupWindow(state, step.windowId, step.target, camera().position));
      }
    },
    group(windowIds, label) {
      const state = workspace.getState();
      const { commands } = groupCommands(
        state,
        groupRoot,
        windowIds ?? state.selection,
        camera().position,
        label,
      );
      return workspace.transaction(commands, { source: 'user' });
    },
    ungroup(windowIds) {
      const state = workspace.getState();
      return workspace.transaction(
        ungroupCommands(state, groupRoot, windowIds ?? state.selection),
        { source: 'user' },
      );
    },
    selectedGroups() {
      const state = workspace.getState();
      return selectedGroupsOf(state, groupRoot, state.selection);
    },
    applyExperiment(id) {
      const state = workspace.getState();
      const shown = state.focusedId ?? state.selection[0] ?? null;
      const plan = experimentPlan(id, {
        target: shown !== null && state.nodes.get(shown)?.kind === 'window',
        orbitRoot: state.orbitRootId !== null,
      });
      policies.configure({ enabled: plan.enabled });
      const changes: TxResult[] = [];
      if (plan.view === 'focus' && shown !== null && shown !== roomView.inFocus()) {
        changes.push(roomView.focus(shown));
      } else if (plan.view === 'panorama' && roomView.inFocus() !== null) {
        changes.push(roomView.leaveFocus());
      }
      if (policies.status().orbit.navigation !== plan.navigation) {
        const navigated = policies.navigate(plan.navigation);
        if (navigated !== null) {
          changes.push(navigated);
        }
      }
      if (plan.wholeCircle && fieldOfViewOf(roomView.panorama()) !== FIELD_OF_VIEW.max) {
        changes.push(roomView.fieldOfView(FIELD_OF_VIEW.max));
      }
      return changes;
    },
    observeInput(listener) {
      inputs.add(listener);
      return () => {
        inputs.delete(listener);
      };
    },
    removeBackend(backend) {
      const unregister = registered.get(backend);
      if (unregister === undefined) {
        throw new Error(`the ${backend} backend's renderer is already removed`);
      }
      registered.delete(backend);
      unregister();
      announce();
    },
    async restoreBackend(backend) {
      if (registered.has(backend)) {
        throw new Error(`the ${backend} backend's renderer is registered`);
      }
      registered.set(backend, renderers[backend]());
      const outcome = await mount.viewport.restore();
      announce();
      return outcome;
    },
    removedBackends: () => BACKEND_IDS.filter((backend) => !registered.has(backend)),
    dispose() {
      disposed ??= release();
      return disposed;
    },
  };
  /** Navigation's disposal, once it has begun: every later call returns it. */
  let disposed: Promise<void> | null = null;
  async function release(): Promise<void> {
    inputs.clear();
    search.dispose();
    await mount.release();
    unwatch();
    unwatchPresenter();
    listeners.clear();
    removalListeners.clear();
    policies.dispose();
    stopHover();
    router.dispose();
    await presenter.dispose();
    await runtime.dispose();
    await workspace.dispose();
  }
  return navigation;
}

/** The host's settings of the capabilities over the defaults; throws naming the one at fault. */
function hostFeatures(patch: FeaturePatch | undefined): FeatureSettings {
  if (patch === undefined) {
    return DEFAULT_FEATURES;
  }
  try {
    return updateFeatures(DEFAULT_FEATURES, patch);
  } catch (error) {
    if (error instanceof FeatureError) {
      throw new Error(`features.${error.field}: ${error.reason}`, { cause: error });
    }
    throw error;
  }
}
