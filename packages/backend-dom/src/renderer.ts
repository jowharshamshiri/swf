import type { Id, SceneState } from '@swf/core';
import { makeError, SwfFailure } from '@swf/core';
import type {
  CardPlace,
  CompositionLayer,
  HoverLookup,
  IconDrawing,
  PlannedFragment,
  PointerPrecision,
  ProjectedFragment,
  RenderedFrame,
  RendererBackend,
  RendererCapabilities,
  RendererSession,
  RenderFrame,
  ScreenRect,
  StandInReason,
  TitleBarButton,
  TitleBarButtons,
  TitleBarColouring,
  ViewGeometry,
  WindowHover,
} from '@swf/presentation';
import {
  bandZones,
  ICON_GRID,
  ICON_STROKE,
  iconDrawingIssue,
  NAME_MARK,
  outlineOf,
  placeNames,
  PRESENTATION_API_VERSION,
  STAND_IN_TEXT,
  standInReason,
  TITLE_BAR_HEIGHT,
  TITLE_BAR_MARGIN,
  TITLE_BAR_TEXT,
  TITLE_BUTTON_ICON,
  TITLE_BUTTON_HOVER,
  TITLE_BUTTON_PRESSED,
  TITLE_BUTTON_PRESSED_STROKE,
  TITLE_BUTTON_RADIUS,
  TITLE_BUTTON_COUNT,
  titleBarLook,
  titleBarShares,
  titleButtonBadgeIssue,
  titleButtonCountOf,
  titleButtonCountText,
  titleButtonPressedIssue,
  titleButtonsOf,
  titleButtonsWidth,
  viewGeometryIssue,
  windowNames,
  windowTitle,
} from '@swf/presentation';
import { DomWriter } from './writer.js';

/** The DOM renderer's registered ID, as {@link DomRenderer} declares it. */
export const DOM_RENDERER_ID = 'swf.dom-renderer/1';

/**
 * What the DOM renderer can do. It presents live DOM elements natively (placing them, never
 * redrawing them) and proxy-only endpoints as proxies. It cannot draw: drawable content falls back
 * to a proxy. A live element is placed on its window's card, flat and upright, by a translation and
 * a scale only, so its placement is as exact as the card's.
 */
export const DOM_RENDERER_CAPABILITIES: RendererCapabilities = Object.freeze({
  handleKinds: Object.freeze({ 'native-dom': 'native', 'proxy-only': 'proxy' }),
  transformMode: 'affine-2d',
  clipping: 'rect',
  hitMapping: false,
  layering: 'dom',
  resourceOwnership: 'renderer',
  recovery: 'rebuild',
});

/**
 * The colours window chrome is drawn in, as CSS colours (a custom property such as
 * `var(--focus)` included): every frame's outline and the mark of a window shown by its label
 * alone, the selected and the focused window's outline and name, every other name, the ground
 * names are written on, and each attention tone's mark. Outlines and marks should stand out from
 * what the view is drawn over by 3:1 at least (WCAG 1.4.11), so the window keys act on is seen
 * (WCAG 2.4.7); names from their ground by 4.5:1 (WCAG 1.4.3), and the ground from each tone, in
 * which an attention mark's sentence is written on it.
 */
export interface ChromeInks {
  /**
   * Every window frame's 1 px outline, each window's mark, and the name of a window shown by its
   * label alone: a non-blank CSS colour.
   */
  readonly frame: string;
  /** The selected window's 3 px outline and its name: a non-blank CSS colour. */
  readonly selected: string;
  /** The focused window's 3 px outline and its name, over `selected`: a non-blank CSS colour. */
  readonly focused: string;
  /** Every other window's name: a non-blank CSS colour. */
  readonly text: string;
  /**
   * The ground a name is written on, so it reads over whatever lies under it, and the ground of
   * each window's card under its surfaces, so a nearer card hides what lies behind it: a CSS
   * colour.
   */
  readonly ground: string;
  /**
   * The mark of a window whose attention tone is `waiting`: its sentence is written in the `ground`
   * ink on it. A non-blank CSS colour.
   */
  readonly waiting: string;
  /**
   * The mark of a window whose attention tone is `alert`: its sentence is written in the `ground`
   * ink on it. A non-blank CSS colour.
   */
  readonly alert: string;
}

/** The inks of {@link ChromeInks}, in a fixed order. Frozen. */
const CHROME_INK_NAMES = Object.freeze([
  'frame',
  'selected',
  'focused',
  'text',
  'ground',
  'waiting',
  'alert',
] as const);

/** Inks that stand out on a light page by 4.5:1 or more. Frozen. */
export const DEFAULT_CHROME_INKS: ChromeInks = Object.freeze({
  frame: 'rgb(118, 118, 118)',
  selected: 'rgb(0, 95, 184)',
  focused: 'rgb(168, 74, 0)',
  text: 'rgb(30, 30, 30)',
  ground: 'rgb(255, 255, 255)',
  waiting: 'rgb(146, 64, 14)',
  alert: 'rgb(185, 28, 28)',
});

/** How a window's name is written: its size, the height of its line, and its plate's margin. */
const NAME = Object.freeze({ size: 12, line: 15, margin: 3 });
/**
 * How a title bar writes its window's name on a bar of scale 1: the text's size, and its margin at
 * either end. A bar writes them at its scale (`titleBarLook`).
 */
const BAR = Object.freeze({ size: TITLE_BAR_TEXT, margin: TITLE_BAR_MARGIN });
/**
 * How a title bar writes its window's attention mark on a bar of scale 1, after its name: the gap
 * between them, the mark's own margin at either end and its corners' radius. A bar draws them at
 * its scale.
 */
const MARK = Object.freeze({ gap: 6, margin: 6, radius: 3 });

/**
 * Window chrome: each window's frame, its title bar across the top of its card and its resize
 * handles round its outline (`WINDOW_HANDLES` of `@swf/presentation`), all drawn with the window,
 * at its depth and its card's scale: a nearer window lies over every part of a farther one. The
 * bar names the window and says its attention mark, and takes input. A window shown by its label alone is marked, and its name written flat
 * where it can be read: wholly inside the view, over no other window and over no other name
 * (`placeNames` of `@swf/presentation`).
 */
export interface ChromeOptions {
  /**
   * The colours chrome is drawn in, copied when the renderer is made. Default
   * {@link DEFAULT_CHROME_INKS}.
   */
  readonly inks?: ChromeInks;
  /**
   * Each window's title bar colours, read at every frame; a window given none has its bar in the
   * `ground` ink with its name in the `text` ink. Default: none for every window.
   */
  readonly titleBars?: TitleBarColouring;
  /**
   * The window the pointer hovers over where a press would take it, read at every frame: its
   * outline and title bar are edged in the `selected` ink, or the edge of its resize band hovered
   * drawn in it, or the button on its bar hovered grounded in its own ink, faint. Default: none.
   */
  readonly hover?: HoverLookup;
  /**
   * The buttons on each window's title bar, read at every frame, drawn at the bar's right end
   * (`titleButtonsOf` of `@swf/presentation`), each its icon in the bar's name's ink, named to
   * assistive technology by its label. Default: none on any window.
   */
  readonly buttons?: TitleBarButtons;
}

/** What a DOM renderer realizes views in, and how. Checked when the renderer is made. */
export interface DomRendererOptions {
  /** The document every view's elements are made in; the host's containers must belong to it. */
  readonly document: Document;
  /** Draws window chrome when given; without it the renderer draws content only. */
  readonly chrome?: ChromeOptions;
  /**
   * What a proxy or placeholder says when it stands in for content for a reason (FR-195), as text.
   * Default {@link STAND_IN_TEXT}, in English.
   */
  readonly standIn?: (reason: StandInReason) => string;
}

/** The attribute names the renderer marks its elements with, for hosts' styles and tests. */
export const DOM_ATTRIBUTES = Object.freeze({
  /** On a view's root: the viewport's ID. */
  viewport: 'data-swf-viewport',
  /** On each layer element: its category (`content-native`, `proxy`, `chrome`, …). */
  layer: 'data-swf-layer',
  /** On a live clip box, proxy or placeholder: the surface's ID. */
  surface: 'data-swf-surface',
  /** On a live clip box, proxy or placeholder: the fragment's ID. */
  fragment: 'data-swf-fragment',
  /** On a window's chrome, title bar and name: the window's node ID. */
  node: 'data-swf-node',
  /** On a live slot, the element content is mounted in: the surface's ID. */
  slot: 'data-swf-slot',
  /** On a live clip box, proxy or placeholder: the presentation mode negotiated. */
  mode: 'data-swf-mode',
  /** On a live clip box, proxy or placeholder: how faithful its shape is (`approximate`, …). */
  shape: 'data-swf-shape',
  /** On a live clip box: how faithful its anchoring is. */
  anchor: 'data-swf-anchor',
  /** On a resize handle: its edge or corner (`n`, `ne`, … `nw`). */
  handle: 'data-swf-handle',
  /** On a selected window's chrome, present while it is selected. */
  selected: 'data-swf-selected',
  /** On the focused window's chrome, present while it is focused. */
  focused: 'data-swf-focused',
  /** On a window's name, in the layer of names. */
  label: 'data-swf-label',
  /** On a window's title bar, in its window's chrome: the window's node ID. */
  titleBar: 'data-swf-title-bar',
  /** On the name a title bar writes, in the bar. */
  titleName: 'data-swf-title-name',
  /** On the row of buttons at a title bar's right end, in the bar. */
  titleButtons: 'data-swf-title-buttons',
  /** On each button on a title bar, in its row: the button's ID. */
  titleButton: 'data-swf-title-button',
  /** On a title bar's button with a badge: the badge's tone (`neutral`, `waiting`, `alert`). */
  titleButtonTone: 'data-swf-title-button-tone',
  /** On a title bar's button that is a toggle: its state, `true` while it is on, else `false`. */
  titleButtonPressed: 'data-swf-title-button-pressed',
  /** On the pill a title bar's button counts in, in the button: the count as written (`3`, `99+`). */
  titleButtonCount: 'data-swf-title-button-count',
  /** On the button on a title bar the pointer hovers over, present while it does. */
  hovered: 'data-swf-hovered',
  /**
   * On the attention mark a title bar writes after the name: the mark's tone (`waiting`, `alert`),
   * or empty while the window has none, when the mark is not shown.
   */
  attention: 'data-swf-attention',
  /** On the mark of a window shown by its label alone. */
  mark: 'data-swf-mark',
  /** On {@link showDegraded}'s status line: the error's code. */
  degraded: 'data-swf-degraded',
  /** On a proxy or placeholder: the representation planned for it (`label`, …). */
  representation: 'data-swf-representation',
  /** On a proxy or placeholder: why it stands in for the content, or empty when no reason is due. */
  standIn: 'data-swf-stand-in',
});

/** Each resize handle and the frame sides it lies on. */
const RESIZE_EDGES = Object.freeze({
  n: ['n'],
  s: ['s'],
  e: ['e'],
  w: ['w'],
  ne: ['n', 'e'],
  nw: ['n', 'w'],
  se: ['s', 'e'],
  sw: ['s', 'w'],
} as const);

/** What a session is made with. */
interface SessionOptions {
  readonly document: Document;
  readonly chrome: Required<ChromeOptions> | null;
  readonly standIn: (reason: StandInReason) => string;
}

/**
 * Realizes views as DOM: live slots, proxies, placeholders and chrome under one root per view. It
 * holds nothing itself; each session it prepares owns its view's elements until released.
 */
export class DomRenderer implements RendererBackend {
  /** {@link DOM_RENDERER_ID}. */
  readonly id = DOM_RENDERER_ID;
  /** The presentation API version it implements. */
  readonly apiVersion = PRESENTATION_API_VERSION;
  readonly #options: SessionOptions;

  /**
   * A renderer for `options.document`, which is not checked.
   *
   * @throws `RangeError` for a `chrome.inks` colour that is not a non-blank string.
   */
  constructor(options: DomRendererOptions) {
    const inks = options.chrome?.inks ?? DEFAULT_CHROME_INKS;
    for (const name of CHROME_INK_NAMES) {
      const ink: unknown = inks[name];
      if (typeof ink !== 'string' || ink.trim() === '') {
        throw new RangeError(`chrome.inks.${name} must be a CSS colour (got ${String(ink)})`);
      }
    }
    this.#options = {
      document: options.document,
      chrome:
        options.chrome === undefined
          ? null
          : {
              titleBars: options.chrome.titleBars ?? (() => null),
              hover: options.chrome.hover ?? (() => null),
              buttons: options.chrome.buttons ?? (() => []),
              inks: Object.freeze({
                frame: inks.frame,
                selected: inks.selected,
                focused: inks.focused,
                text: inks.text,
                ground: inks.ground,
                waiting: inks.waiting,
                alert: inks.alert,
              }),
            },
      standIn: options.standIn ?? ((reason) => STAND_IN_TEXT[reason]),
    };
  }

  /** {@link DOM_RENDERER_CAPABILITIES}, the same object on every call. */
  capabilities(): RendererCapabilities {
    return DOM_RENDERER_CAPABILITIES;
  }

  /**
   * A new session for the view's viewport, with a root element sized to the view and not yet in
   * any container. Rejects with {@link SwfFailure} (`INVALID_INPUT`) for an invalid view.
   */
  prepare(_scene: SceneState, view: ViewGeometry): Promise<RendererSession> {
    const issue = viewGeometryIssue(view);
    if (issue !== null) {
      return Promise.reject(
        new SwfFailure(
          makeError('INVALID_INPUT', `view of viewport "${view.viewportId}": ${issue}`),
        ),
      );
    }
    return Promise.resolve(new DomRendererSession(this.id, view, this.#options));
  }
}

/** A live element's place: a clip box at the fragment's visible bounds holding a stable slot. */
interface NativeSlot {
  readonly clip: HTMLElement;
  readonly slot: HTMLElement;
}

/**
 * A DOM renderer's session for one viewport: the view's root element and everything in it. The
 * presenter owns it and releases it; until then the elements are the session's, and content a
 * surface runtime mounts in a slot stays the adapter's.
 */
export class DomRendererSession implements RendererSession {
  /** The renderer that prepared it. */
  readonly rendererId: string;
  /** The viewport it renders. */
  readonly viewportId: Id;
  /** The view's root element; the compositor puts it in the host's container. */
  readonly root: HTMLElement;
  readonly #document: Document;
  readonly #chrome: Required<ChromeOptions> | null;
  readonly #standIn: (reason: StandInReason) => string;
  readonly #slots = new Map<Id, NativeSlot>();
  readonly #elements = new Map<string, HTMLElement>();
  readonly #write = new DomWriter();
  /** What each title bar's row of buttons was made for, so it is made again only when that changes. */
  readonly #buttonsMade = new WeakMap<HTMLElement, string>();
  /** The font family names are written in, once read from the view in its document. */
  #family: string | null = null;
  /** The 2D context names are measured with, once made. */
  #measuring: OffscreenCanvasRenderingContext2D | null = null;
  /** Whether the page has a fine pointer, once asked: `(any-pointer: fine)`. */
  #finePointer: MediaQueryList | null = null;
  #released = false;

  /** A session for `view`, as {@link DomRenderer.prepare} makes it. */
  constructor(rendererId: string, view: ViewGeometry, options: SessionOptions) {
    this.rendererId = rendererId;
    this.viewportId = view.viewportId;
    this.#document = options.document;
    this.#chrome = options.chrome;
    this.#standIn = options.standIn;
    this.root = options.document.createElement('div');
    this.root.setAttribute(DOM_ATTRIBUTES.viewport, view.viewportId);
    // Clipped, never scrolled: `hidden` lets the page scroll the view when it brings a part of a
    // window into view (a focus, a find), moving what is drawn away from where the camera has it.
    style(this.root, {
      position: 'relative',
      overflow: 'clip',
      isolation: 'isolate',
      width: `${String(view.width)}px`,
      height: `${String(view.height)}px`,
      'touch-action': 'none',
    });
  }

  /**
   * The element a surface's live content is mounted in for this view: the container to pass to
   * the surface runtime's `present`. It exists once the surface has been planned as live content
   * here, and stays the same element for as long as the session keeps it, so content mounted in it
   * is never moved to another parent.
   */
  targetOf(surfaceId: Id): HTMLElement | undefined {
    return this.#slots.get(surfaceId)?.slot;
  }

  /** DOM elements are never lost, so this never calls `listener`. */
  watchLoss(): () => void {
    return () => undefined;
  }

  /** The surfaces that have a live slot in this view. */
  slotSurfaces(): Id[] {
    return [...this.#slots.keys()];
  }

  /**
   * Removes a surface's slot. Call it only after the runtime released the surface's attachment in
   * this view: whatever is still mounted in the slot leaves the document with it.
   */
  forget(surfaceId: Id): void {
    const slot = this.#slots.get(surfaceId);
    if (slot !== undefined) {
      slot.clip.remove();
      this.#slots.delete(surfaceId);
    }
  }

  /**
   * Realizes a frame: each planned fragment as a live clip box and slot, a proxy or a placeholder,
   * with each window's chrome, its title bar with it, after its last fragment, in plan order, and,
   * with chrome, the names of the windows shown by their label alone on top, where they lie over
   * no window. Elements are reused and
   * written only where something changed; slots unused this frame stay in place, hidden, and
   * other unused elements are removed.
   *
   * @throws {@link @swf/core!SwfFailure} `INVALID_TRANSITION` once released; `INVALID_INPUT`
   *   for a frame of another viewport, a scene not at the frame's revision, or a surface planned
   *   as live content twice; `UNSUPPORTED_CAPABILITY` for a raster, chrome or overlay fragment,
   *   or chrome over a projection the chrome options do not have.
   */
  render(frame: RenderFrame): RenderedFrame {
    if (this.#released) {
      throw new SwfFailure(
        makeError(
          'INVALID_TRANSITION',
          `the DOM renderer session for viewport "${this.viewportId}" was released`,
        ),
      );
    }
    if (frame.viewportId !== this.viewportId) {
      throw new SwfFailure(
        makeError(
          'INVALID_INPUT',
          `a frame for viewport "${frame.viewportId}" was given to viewport "${this.viewportId}"`,
        ),
      );
    }
    if (frame.scene.revision !== frame.sceneRevision) {
      throw new SwfFailure(makeError('INVALID_INPUT', 'the frame’s scene is not at its revision'));
    }
    this.#write.style(this.root, {
      width: `${String(frame.view.width)}px`,
      height: `${String(frame.view.height)}px`,
    });
    const layers: CompositionLayer[] = [];
    const usedSlots = new Set<Id>();
    const usedElements = new Set<string>();
    const chrome = this.#chromeFrames(frame);
    const firstOfNode = new Map<Id, number>();
    const lastOfNode = new Map<Id, number>();
    frame.planned.forEach((p, i) => {
      const nodeId = frame.scene.surfaces.get(p.fragment.surfaceId)?.ownerNodeId;
      if (nodeId !== undefined) {
        if (!firstOfNode.has(nodeId)) {
          firstOfNode.set(nodeId, i);
        }
        lastOfNode.set(nodeId, i);
      }
    });
    // Back to front: each window's card ground right before its first fragment, and its chrome,
    // its title bar with it, right after its last, so a nearer window lies over the whole of a
    // farther one, and the window the view brings in front (planned last) over every other.
    frame.planned.forEach((planned, i) => {
      for (const [nodeId, first] of firstOfNode) {
        if (first === i) {
          (chrome.get(nodeId) ?? []).forEach((place, copy) => {
            layers.push(this.#groundLayer(nodeId, place, copy, usedElements));
          });
        }
      }
      layers.push(this.#content(frame, planned, usedSlots, usedElements));
      for (const [nodeId, last] of lastOfNode) {
        if (last === i) {
          (chrome.get(nodeId) ?? []).forEach((place, copy) => {
            layers.push(this.#chromeLayer(frame, nodeId, place, copy, usedElements));
          });
        }
      }
    });
    if (this.#chrome !== null) {
      layers.push(this.#namesLayer(frame, chrome, usedElements));
    }
    // Slots of surfaces not live here this frame stay in place, hidden, so their content is not
    // moved or reloaded; everything else unused goes.
    for (const [surfaceId, slot] of this.#slots) {
      if (!usedSlots.has(surfaceId)) {
        this.#write.style(slot.clip, { display: 'none' });
      }
    }
    for (const [key, element] of this.#elements) {
      if (!usedElements.has(key)) {
        element.remove();
        this.#elements.delete(key);
        this.#write.structure();
      }
    }
    return Object.freeze({
      viewportId: frame.viewportId,
      sceneRevision: frame.sceneRevision,
      size: Object.freeze({
        width: frame.view.width,
        height: frame.view.height,
        devicePixelRatio: frame.view.devicePixelRatio,
      }),
      layers: Object.freeze(layers),
      writes: this.#write.take(),
    });
  }

  /**
   * Takes the root out of the document and forgets every slot and element; whatever is still
   * mounted in a slot leaves the document with it. Rendering afterwards throws. Safe to call more
   * than once.
   */
  release(): Promise<void> {
    if (!this.#released) {
      this.#released = true;
      this.root.remove();
      this.#slots.clear();
      this.#elements.clear();
    }
    return Promise.resolve();
  }

  #content(
    frame: RenderFrame,
    planned: PlannedFragment,
    usedSlots: Set<Id>,
    usedElements: Set<string>,
  ): CompositionLayer {
    const { fragment, negotiation } = planned;
    const category = negotiation.layer;
    const id = `${category}:${fragment.id}`;
    const base = { id, category, fragmentId: fragment.id, surfaceId: fragment.surfaceId };
    switch (category) {
      case 'content-native': {
        if (usedSlots.has(fragment.surfaceId)) {
          throw new SwfFailure(
            makeError(
              'INVALID_INPUT',
              `surface "${fragment.surfaceId}" was planned as live content twice in viewport "${this.viewportId}"; a live element is mounted once`,
              { entityId: fragment.surfaceId },
            ),
          );
        }
        usedSlots.add(fragment.surfaceId);
        const content = this.#place(frame.scene, planned);
        return Object.freeze({ ...base, content });
      }
      case 'proxy':
      case 'placeholder': {
        usedElements.add(id);
        const element = this.#element(id, () => this.#representation(category, fragment));
        // The element is this session's own: its children are the mark and the reason's span.
        const mark = element.firstElementChild as HTMLElement | null;
        const note = element.lastElementChild as HTMLElement | null;
        if (mark === null || note === null || mark === note) {
          throw new Error(`the stand-in "${id}" lost its mark or its note`);
        }
        // Why it stands in for the content, when it is for a reason the view does not show.
        const reason = standInReason(planned);
        this.#write.text(note, reason === null ? '' : this.#standIn(reason));
        this.#write.style(note, { display: reason === null ? 'none' : 'block' });
        this.#write.attribute(element, DOM_ATTRIBUTES.standIn, reason ?? '');
        this.#write.attribute(element, DOM_ATTRIBUTES.mode, negotiation.mode);
        this.#write.attribute(element, DOM_ATTRIBUTES.shape, negotiation.shapeFidelity);
        this.#write.attribute(element, DOM_ATTRIBUTES.representation, planned.representation);
        // A window shown by its label alone is marked in the middle of where it is, its name
        // written beside the mark with the other names; a proxy reads from its top, clipped to
        // the window.
        const alone = planned.representation === 'label';
        const [, , w, h] = fragment.bounds;
        this.#write.style(element, boxOf(fragment.bounds));
        this.#write.style(
          mark,
          alone
            ? {
                display: 'block',
                left: `${String(w / 2 - NAME_MARK / 2)}px`,
                top: `${String(h / 2 - NAME_MARK / 2)}px`,
                background: this.#chrome?.inks.frame ?? 'currentColor',
              }
            : { display: 'none' },
        );
        return Object.freeze({ ...base, content: element });
      }
      case 'content-raster':
      case 'chrome':
      case 'overlay':
        throw new SwfFailure(
          makeError(
            'UNSUPPORTED_CAPABILITY',
            `the DOM renderer cannot realize fragment "${fragment.id}" as ${category}`,
            { entityId: fragment.surfaceId },
          ),
        );
    }
  }

  /**
   * Places a surface's live slot: a clip box where the surface lies on its window's card, and inside
   * it the slot, laid out at the surface's size before the card's scale and scaled to it.
   */
  #place(scene: SceneState, planned: PlannedFragment): HTMLElement {
    const { fragment, negotiation } = planned;
    const surface = scene.surfaces.get(fragment.surfaceId);
    if (surface === undefined) {
      throw new SwfFailure(
        makeError('INVALID_INPUT', `surface "${fragment.surfaceId}" is not in the frame’s scene`, {
          entityId: fragment.surfaceId,
        }),
      );
    }
    let slot = this.#slots.get(fragment.surfaceId);
    if (slot === undefined) {
      const clip = this.#document.createElement('div');
      clip.setAttribute(DOM_ATTRIBUTES.layer, 'content-native');
      clip.setAttribute(DOM_ATTRIBUTES.surface, fragment.surfaceId);
      style(clip, { position: 'absolute', overflow: 'clip', 'pointer-events': 'none' });
      const inner = this.#document.createElement('div');
      inner.setAttribute(DOM_ATTRIBUTES.slot, fragment.surfaceId);
      // Only the content takes input; the clip box around it does not.
      style(inner, {
        position: 'absolute',
        left: '0px',
        top: '0px',
        'transform-origin': '0 0',
        'pointer-events': 'auto',
      });
      clip.append(inner);
      slot = { clip, slot: inner };
      this.#slots.set(fragment.surfaceId, slot);
    }
    // Laid out at its size on the card before the card's scale, then scaled: flat and upright.
    const [, , w, h] = fragment.bounds;
    const { scale } = fragment;
    this.#write.style(slot.clip, { display: '', ...boxOf(fragment.bounds) });
    this.#write.style(slot.slot, {
      width: `${String(w / scale)}px`,
      height: `${String(h / scale)}px`,
      transform: `scale(${String(scale)})`,
    });
    this.#write.attribute(slot.clip, DOM_ATTRIBUTES.fragment, fragment.id);
    this.#write.attribute(slot.clip, DOM_ATTRIBUTES.mode, negotiation.mode);
    this.#write.attribute(slot.clip, DOM_ATTRIBUTES.anchor, negotiation.anchorFidelity);
    this.#write.attribute(slot.clip, DOM_ATTRIBUTES.shape, negotiation.shapeFidelity);
    return slot.clip;
  }

  #representation(category: 'proxy' | 'placeholder', fragment: ProjectedFragment): HTMLElement {
    const element = this.#document.createElement('div');
    element.setAttribute(DOM_ATTRIBUTES.layer, category);
    element.setAttribute(DOM_ATTRIBUTES.surface, fragment.surfaceId);
    element.setAttribute(DOM_ATTRIBUTES.fragment, fragment.id);
    // A representation hides what lies behind it, so it takes input (for the framework to route).
    style(element, { position: 'absolute', overflow: 'clip', 'pointer-events': 'auto' });
    // The mark of a window shown by its label alone.
    const mark = this.#document.createElement('span');
    mark.setAttribute(DOM_ATTRIBUTES.mark, '');
    style(mark, {
      position: 'absolute',
      width: `${String(NAME_MARK)}px`,
      height: `${String(NAME_MARK)}px`,
      'border-radius': '50%',
    });
    // The reason it stands in, when there is one: written with each frame.
    const note = this.#document.createElement('span');
    element.append(mark, note);
    return element;
  }

  /**
   * The names of the windows shown by their label alone, flat over the view, each written where it
   * can be read: wholly inside the view, over no other window and over no other name
   * (`placeNames`), on a plate of the ground ink, in the selected or the focused window's ink for
   * theirs. A name with no such place is not written. Every other window is named on its title bar.
   */
  #namesLayer(
    frame: RenderFrame,
    frames: ReadonlyMap<Id, readonly CardPlace[]>,
    usedElements: Set<string>,
  ): CompositionLayer {
    const chrome = this.#chrome;
    if (chrome === null) {
      throw new Error('names were written without chrome');
    }
    const id = 'overlay:names';
    usedElements.add(id);
    const layer = this.#element(id, () => {
      const e = this.#document.createElement('div');
      e.setAttribute(DOM_ATTRIBUTES.layer, 'names');
      style(e, { position: 'absolute', left: '0px', top: '0px', 'pointer-events': 'none' });
      return e;
    });
    const font = `${String(NAME.size)}px ${this.#fontFamily()}`;
    const measure = this.#measurer();
    // A frame's border is drawn inside its piece's bounds.
    const { obstacles, names } = windowNames(
      frame,
      (text) => [Math.ceil(measure(text, font)) + 2 * NAME.margin, NAME.line + 2 * NAME.margin],
      new Map(
        [...frames].flatMap(([nodeId, places]) =>
          places[0] === undefined ? [] : [[nodeId, outlineOf(places[0])] as const],
        ),
      ),
    );
    const placed = placeNames(frame.view, obstacles, names);
    names.forEach((name, i) => {
      const at = placed[i];
      if (at === null || at === undefined) {
        return;
      }
      const key = `name:${name.owner}`;
      usedElements.add(key);
      const span = this.#element(key, () => {
        const e = this.#document.createElement('span');
        e.setAttribute(DOM_ATTRIBUTES.label, '');
        e.setAttribute(DOM_ATTRIBUTES.node, name.owner);
        style(e, {
          position: 'absolute',
          'box-sizing': 'border-box',
          'white-space': 'nowrap',
          overflow: 'hidden',
          'pointer-events': 'none',
        });
        return e;
      });
      if (span.parentElement !== layer) {
        layer.append(span);
        this.#write.structure();
      }
      // The window keys act on stands out; a far window's name, shown by its label alone, is
      // quieter than a near one's.
      const ink = name.focused
        ? chrome.inks.focused
        : name.selected
          ? chrome.inks.selected
          : name.marked
            ? chrome.inks.frame
            : chrome.inks.text;
      // Names are text, never markup.
      this.#write.text(span, name.text);
      this.#write.style(span, {
        left: `${String(at[0])}px`,
        top: `${String(at[1])}px`,
        width: `${String(name.size[0])}px`,
        height: `${String(name.size[1])}px`,
        padding: `${String(NAME.margin)}px`,
        font,
        'line-height': `${String(NAME.line)}px`,
        color: ink,
        background: chrome.inks.ground,
        outline: name.selected || name.focused ? `1px solid ${ink}` : 'none',
        'outline-offset': '-1px',
      });
    });
    return Object.freeze({
      id,
      category: 'overlay',
      fragmentId: null,
      surfaceId: null,
      content: layer,
    });
  }

  /** The font family names are written in: the view's own, once it is in a document. */
  #fontFamily(): string {
    if (this.#family !== null) {
      return this.#family;
    }
    const view = this.#document.defaultView;
    if (view === null) {
      throw new Error('names are written in a document that is in no window');
    }
    const family = view.getComputedStyle(
      this.root.isConnected ? this.root : this.#document.documentElement,
    ).fontFamily;
    if (this.root.isConnected) {
      this.#family = family;
    }
    return family;
  }

  /**
   * How wide a frame's names are written in a font, as a 2D context of an `OffscreenCanvas` of the
   * document's window measures them: a canvas in the document resolves its font against the
   * document's style, and setting it after the frame's writes would make WebKit recalculate that
   * style in the middle of the frame. An offscreen canvas of the same window measures in the
   * document's fonts to the same width.
   */
  #measurer(): (text: string, font: string) => number {
    if (this.#measuring === null) {
      const view = this.#document.defaultView;
      const ctx =
        view === null || typeof view.OffscreenCanvas !== 'function'
          ? null
          : new view.OffscreenCanvas(1, 1).getContext('2d');
      if (ctx === null) {
        throw new SwfFailure(
          makeError(
            'UNSUPPORTED_CAPABILITY',
            'the document’s window gives no OffscreenCanvas 2D context to measure names in',
          ),
        );
      }
      this.#measuring = ctx;
    }
    const ctx = this.#measuring;
    // Setting a context's font parses it, which costs more than measuring a name: a frame's
    // names, all in one font, set it once. It is set afresh each frame, so a font that has loaded
    // since is measured as it now is.
    let current: string | null = null;
    return (text, font) => {
      if (font !== current) {
        ctx.font = font;
        current = font;
      }
      return ctx.measureText(text).width;
    };
  }

  #element(key: string, make: () => HTMLElement): HTMLElement {
    let element = this.#elements.get(key);
    if (element === undefined) {
      element = make();
      this.#elements.set(key, element);
    }
    return element;
  }

  /**
   * A window's chrome element, built once: a frame outline round its card and title bar (taking no
   * input), its title bar across the top of its card (taking input), and the eight resize handles
   * round it (taking input), shown or hidden as the window's edges allow.
   */
  #chromeElement(nodeId: Id): HTMLElement {
    const e = this.#document.createElement('div');
    e.setAttribute(DOM_ATTRIBUTES.layer, 'chrome');
    e.setAttribute(DOM_ATTRIBUTES.node, nodeId);
    style(e, { position: 'absolute', 'pointer-events': 'none' });
    const outline = this.#document.createElement('div');
    outline.setAttribute(DOM_ATTRIBUTES.layer, 'chrome-frame');
    style(outline, {
      position: 'absolute',
      left: '0px',
      top: '0px',
      'transform-origin': '0 0',
      'pointer-events': 'none',
      'box-sizing': 'border-box',
    });
    const bar = this.#document.createElement('div');
    bar.setAttribute(DOM_ATTRIBUTES.titleBar, nodeId);
    bar.setAttribute(DOM_ATTRIBUTES.node, nodeId);
    style(bar, {
      position: 'absolute',
      left: '0px',
      display: 'flex',
      'align-items': 'center',
      'box-sizing': 'border-box',
      'white-space': 'nowrap',
      overflow: 'hidden',
      'pointer-events': 'auto',
    });
    // The name, then the attention mark; where the bar is too narrow for both, each is cut short to
    // its share (`titleBarShares`), with an ellipsis. The name alone shrinks to the bar by itself.
    const name = this.#document.createElement('span');
    name.setAttribute(DOM_ATTRIBUTES.titleName, '');
    const mark = this.#document.createElement('span');
    mark.setAttribute(DOM_ATTRIBUTES.attention, '');
    for (const [part, flex] of [
      [name, '0 1 auto'],
      [mark, '0 0 auto'],
    ] as const) {
      style(part, {
        flex,
        'min-width': '0',
        'box-sizing': 'border-box',
        overflow: 'hidden',
        'text-overflow': 'ellipsis',
      });
    }
    // The buttons, at the bar's right end, squares as high as the bar (`titleButtonsOf`).
    const buttons = this.#document.createElement('span');
    buttons.setAttribute(DOM_ATTRIBUTES.titleButtons, '');
    style(buttons, { position: 'absolute', top: '0px', right: '0px', display: 'flex' });
    bar.append(name, mark, buttons);
    e.append(outline, bar);
    for (const edge of Object.keys(RESIZE_EDGES)) {
      const handle = this.#document.createElement('div');
      handle.setAttribute(DOM_ATTRIBUTES.handle, edge);
      // The view's cursor says what a press there does (the DOM input sets it on the root).
      style(handle, { position: 'absolute', 'pointer-events': 'auto' });
      e.append(handle);
    }
    return e;
  }

  /**
   * The buttons on window `nodeId`'s title bar, in `row` at the bar's right end: made again only
   * when what they are changes (their IDs, labels or icons), and placed every frame at the card's
   * scale where `titleButtonsOf` stands them, a button the bar is too narrow for hidden. Each is its
   * icon, drawn as SVG in the bar's name's ink, named to assistive technology by its label; the one
   * the pointer hovers is grounded in that ink at `TITLE_BUTTON_HOVER`'s opacity. A press on one is the router's, which picks it
   * as the bar's `title-button` region; its tooltip is the host's to show, from the router's hover.
   *
   * @throws Error naming the window and the button for an ID given twice, a blank label or an icon
   *   that is not a drawing (`iconDrawingIssue`).
   */
  #titleButtons(
    row: HTMLElement,
    nodeId: Id,
    buttons: readonly TitleBarButton[],
    place: CardPlace,
    hover: WindowHover | null,
    inks: ChromeInks,
  ): void {
    const made = JSON.stringify(
      buttons.map((button) => [
        button.id,
        button.label,
        button.icon,
        button.badge ?? null,
        button.pressed ?? null,
      ]),
    );
    if (this.#buttonsMade.get(row) !== made) {
      const seen = new Set<string>();
      for (const [at, button] of buttons.entries()) {
        const which = `button ${String(at)} (${JSON.stringify(button.id)}) on the title bar of window "${nodeId}"`;
        if (typeof button.id !== 'string' || button.id === '' || seen.has(button.id)) {
          throw new Error(
            `${which}: its ID is not empty and no other button of the window's has it`,
          );
        }
        seen.add(button.id);
        if (typeof button.label !== 'string' || button.label.trim() === '') {
          throw new Error(`${which}: its label says what it does, and is not blank`);
        }
        const issue = iconDrawingIssue(button.icon);
        if (issue !== null) {
          throw new Error(`${which}: its icon: ${issue}`);
        }
        const badgeIssue = button.badge === undefined ? null : titleButtonBadgeIssue(button.badge);
        if (badgeIssue !== null) {
          throw new Error(`${which}: its ${badgeIssue}`);
        }
        const pressedIssue =
          button.pressed === undefined ? null : titleButtonPressedIssue(button.pressed);
        if (pressedIssue !== null) {
          throw new Error(`${which}: its ${pressedIssue}`);
        }
      }
      row.replaceChildren(...buttons.map((button) => this.#titleButton(button, inks)));
      this.#buttonsMade.set(row, made);
      this.#write.structure();
    }
    const places = titleButtonsOf(place, buttons.length);
    const { scale } = titleBarLook(place);
    const iconSide = `${String(TITLE_BUTTON_ICON * scale)}px`;
    for (const [at, element] of [...row.children].entries()) {
      const spot = places[at];
      const button = buttons[at];
      if (!(element instanceof HTMLElement) || button === undefined || spot === undefined) {
        throw new Error(`the title bar of window "${nodeId}" lost its button ${String(at)}`);
      }
      if (spot === null) {
        this.#write.style(element, { display: 'none' });
        continue;
      }
      const hovered = hover?.nodeId === nodeId && hover.button === button.id;
      // A waiting or an alert badge grounds the button in its tone's ink, as the attention mark; a
      // toggle that is on is grounded in its icon's ink, faint, and outlined in it, under the
      // hover's ground.
      const tone = button.badge?.tone ?? 'neutral';
      const toned = tone === 'neutral' ? 'transparent' : inks[tone];
      const pressed = button.pressed === true;
      const ground = pressed
        ? `color-mix(in srgb, currentColor ${String(TITLE_BUTTON_PRESSED * 100)}%, ${toned})`
        : toned;
      this.#write.style(element, {
        display: 'flex',
        width: `${String(spot[2])}px`,
        height: `${String(spot[3])}px`,
        'border-radius': `${String(TITLE_BUTTON_RADIUS * scale)}px`,
        background: hovered
          ? `color-mix(in srgb, currentColor ${String(TITLE_BUTTON_HOVER * 100)}%, ${ground})`
          : ground,
        'box-shadow': pressed
          ? `inset 0 0 0 ${String(TITLE_BUTTON_PRESSED_STROKE * scale)}px currentColor`
          : 'none',
      });
      this.#write.toggle(element, DOM_ATTRIBUTES.hovered, hovered);
      const icon = element.firstElementChild;
      if (icon !== null) {
        this.#write.attribute(icon, 'width', iconSide);
        this.#write.attribute(icon, 'height', iconSide);
      }
      // Its count, at its top right corner at the bar's scale (`titleButtonCountOf`), measured in
      // the bar's typeface at weight 600.
      const count = element.querySelector(`[${DOM_ATTRIBUTES.titleButtonCount}]`);
      if (count instanceof HTMLElement) {
        const text = count.getAttribute(DOM_ATTRIBUTES.titleButtonCount) ?? '';
        const font = `600 ${String(TITLE_BUTTON_COUNT.size)}px ${this.#fontFamily()}`;
        const [px, py, pw, ph] = titleButtonCountOf(spot, scale, this.#measurer()(text, font));
        this.#write.style(count, {
          left: `${String(px - spot[0])}px`,
          top: `${String(py - spot[1])}px`,
          width: `${String(pw)}px`,
          height: `${String(ph)}px`,
          'border-radius': `${String(ph / 2)}px`,
          'font-size': `${String(TITLE_BUTTON_COUNT.size * scale)}px`,
          'line-height': `${String(ph)}px`,
        });
      }
    }
  }

  /**
   * A button of a title bar, made once: its icon as SVG, in the ink of the bar's name; with a
   * waiting or an alert badge in the ground ink, on a ground of its tone's (`inks`), as that
   * attention mark is drawn; two or more counted in a pill of the icon's ink at its top right
   * corner, the figures in the ink under the icon; a toggle marked with its state. The pill and the
   * pressed look are drawn only: the label says the count and the state.
   */
  #titleButton(button: TitleBarButton, inks: ChromeInks): HTMLElement {
    const element = this.#document.createElement('span');
    element.setAttribute(DOM_ATTRIBUTES.titleButton, button.id);
    element.setAttribute('role', 'img');
    element.setAttribute('aria-label', button.label);
    const badge = button.badge ?? null;
    style(element, {
      position: 'relative',
      'align-items': 'center',
      'justify-content': 'center',
      flex: '0 0 auto',
      color: badge === null || badge.tone === 'neutral' ? 'inherit' : inks.ground,
    });
    element.append(iconElement(this.#document, button.icon));
    if (button.pressed !== undefined) {
      element.setAttribute(DOM_ATTRIBUTES.titleButtonPressed, String(button.pressed));
    }
    if (badge !== null) {
      element.setAttribute(DOM_ATTRIBUTES.titleButtonTone, badge.tone);
      const text = titleButtonCountText(badge.count);
      if (text !== null) {
        const count = this.#document.createElement('span');
        count.setAttribute(DOM_ATTRIBUTES.titleButtonCount, text);
        count.setAttribute('aria-hidden', 'true');
        count.textContent = text;
        style(count, {
          position: 'absolute',
          'box-sizing': 'border-box',
          'text-align': 'center',
          'font-weight': '600',
          'pointer-events': 'none',
          background: 'currentColor',
        });
        // The figures in the ink under the icon, on the pill of the icon's own.
        const figures = this.#document.createElement('span');
        figures.textContent = text;
        style(figures, { color: badge.tone === 'neutral' ? inks.ground : inks[badge.tone] });
        count.replaceChildren(figures);
        element.append(count);
      }
    }
    return element;
  }

  /**
   * The pointer precision the handles are laid out for: coarse on a page whose every pointer is
   * coarse (`(any-pointer: fine)` does not match), else fine. Throws when the view's document has
   * no window to ask.
   */
  #precision(): PointerPrecision {
    if (this.#finePointer === null) {
      const window = this.#document.defaultView;
      if (window === null) {
        throw new Error('window chrome is drawn in a document that has no window');
      }
      this.#finePointer = window.matchMedia('(any-pointer: fine)');
    }
    return this.#finePointer.matches ? 'fine' : 'coarse';
  }

  /**
   * Each window's card, at every place it is drawn (its own first, then across the seam), with its
   * scale, when chrome is drawn. A window whose every surface is represented by its label alone has
   * none: the label stands for the whole window.
   */
  #chromeFrames(frame: RenderFrame): Map<Id, CardPlace[]> {
    const frames = new Map<Id, CardPlace[]>();
    if (this.#chrome === null) {
      return frames;
    }
    for (const { fragment, representation } of frame.planned) {
      const owner = frame.scene.surfaces.get(fragment.surfaceId)?.ownerNodeId;
      if (owner === undefined || representation === 'label') {
        continue;
      }
      const places = frames.get(owner) ?? [];
      places[fragment.ordinal] ??= Object.freeze({
        card: fragment.card,
        representation,
        scale: fragment.scale,
      });
      frames.set(owner, places);
    }
    return frames;
  }

  /**
   * A window's card ground, a layer of its own right before its window's first fragment: the card
   * filled in the ground ink, under the window's surfaces, so where the card shows none of them
   * it still hides what lies behind it, as the rest of the window does. It takes input, so a
   * press there is the framework's (on the window's card), never a farther window's content's.
   */
  #groundLayer(
    nodeId: Id,
    place: CardPlace,
    copy: number,
    usedElements: Set<string>,
  ): CompositionLayer {
    const chrome = this.#chrome;
    if (chrome === null) {
      throw new Error('a card ground was drawn without chrome');
    }
    const id = copy === 0 ? `ground:${nodeId}` : `ground:${nodeId}/${String(copy)}`;
    usedElements.add(id);
    const element = this.#element(id, () => {
      const e = this.#document.createElement('div');
      e.setAttribute(DOM_ATTRIBUTES.layer, 'ground');
      e.setAttribute(DOM_ATTRIBUTES.node, nodeId);
      style(e, { position: 'absolute', 'pointer-events': 'auto' });
      return e;
    });
    this.#write.style(element, { ...boxOf(place.card), background: chrome.inks.ground });
    return Object.freeze({
      id,
      category: 'chrome',
      fragmentId: null,
      surfaceId: null,
      content: element,
    });
  }

  /**
   * A window's chrome, a layer of its own, drawn right after its window's content, so it lies at
   * its window's depth: over every farther window and under every nearer one. It holds its frame
   * outline round its card and title bar (which takes no input, so nothing over content is
   * intercepted); its title bar across the top of its card, {@link TITLE_BAR_HEIGHT} pixels high at
   * the bar's scale (`titleBarLook`: the card's, never below the bar's least, over the top of a card
   * drawn smaller), its name written on it at that scale, cut short with an ellipsis where the bar is
   * too narrow for it, and none on a bar drawn bare, in the host's colours for it or the
   * ground and text inks, then the window's attention mark, if it has one, its sentence in the
   * ground ink on its tone's, edged in the selected or the focused window's ink for theirs, taking
   * input, so a press on it reaches the framework over a cross-origin frame too; and, for a
   * resizable window, the handles of its resize band (`bandZones`) where the band lies on its card,
   * along the edges that lie inside the view. They take input, so presses on them reach the
   * framework even where the content under them is a cross-origin frame. Outside the card the view
   * itself hears a press and leaves it to whatever is drawn there: a band's reach past the window
   * never takes a press from another window's content. The band is a coarse pointer's on a page
   * whose every pointer is coarse, where no press can be a mouse's; else a mouse's, so a mouse
   * pressing a cross-origin frame near its edge reaches it.
   */
  #chromeLayer(
    frame: RenderFrame,
    nodeId: Id,
    place: CardPlace,
    copy: number,
    usedElements: Set<string>,
  ): CompositionLayer {
    const { scene, view } = frame;
    const chrome = this.#chrome;
    const node = scene.nodes.get(nodeId);
    if (chrome === null || node === undefined) {
      throw new Error('window chrome was drawn without its options or node');
    }
    // The chrome of the card's own place, and of each copy of it across the seam.
    const id = copy === 0 ? `chrome:${nodeId}` : `chrome:${nodeId}/${String(copy)}`;
    usedElements.add(id);
    const element = this.#element(id, () => this.#chromeElement(nodeId));
    const outline = element.firstElementChild as HTMLElement | null;
    const bar = outline?.nextElementSibling as HTMLElement | null | undefined;
    const name = bar?.firstElementChild as HTMLElement | null | undefined;
    const mark = name?.nextElementSibling as HTMLElement | null | undefined;
    const row = mark?.nextElementSibling as HTMLElement | null | undefined;
    if (
      outline === null ||
      bar === null ||
      bar === undefined ||
      name === null ||
      name === undefined ||
      mark === null ||
      mark === undefined ||
      row === null ||
      row === undefined
    ) {
      throw new Error(`the chrome of window "${nodeId}" lost its frame or its title bar`);
    }
    const { card } = place;
    const [x, y, w, h] = card;
    // The outline's bar is the card's scale; the bar drawn is its own (`titleBarLook`): kept at its
    // least size on a card drawn small, over the top of the card, or bare on a window too small.
    const barHeight = TITLE_BAR_HEIGHT * place.scale;
    const look = titleBarLook(place);
    const scale = look.scale;
    const drawnHeight = TITLE_BAR_HEIGHT * scale;
    this.#write.style(element, boxOf(card));
    const selected = scene.selection.includes(nodeId);
    const focused = scene.focusedId === nodeId;
    const hover = chrome.hover(this.viewportId);
    this.#write.style(outline, {
      top: `${String(-barHeight)}px`,
      width: `${String(w)}px`,
      height: `${String(h + barHeight)}px`,
      ...outlineBorders(
        focused ? 'focused' : selected ? 'selected' : 'plain',
        hover?.nodeId === nodeId ? hover : null,
        chrome.inks,
      ),
    });
    const colours = chrome.titleBars(nodeId);
    const ink = focused
      ? chrome.inks.focused
      : selected || (hover?.nodeId === nodeId && hover.edge === null && hover.button === null)
        ? chrome.inks.selected
        : null;
    const buttons = chrome.buttons(nodeId);
    this.#titleButtons(row, nodeId, buttons, place, hover, chrome.inks);
    const buttonsWidth = titleButtonsWidth(place, buttons.length);
    // Names and marks are text, never markup.
    const title = windowTitle(scene, nodeId) ?? '';
    this.#write.text(name, title);
    const attention = scene.attention.get(nodeId) ?? null;
    this.#write.text(mark, attention?.sentence ?? '');
    this.#write.attribute(mark, DOM_ATTRIBUTES.attention, attention?.tone ?? '');
    const font = `${String(BAR.size * scale)}px ${this.#fontFamily()}`;
    const room = Math.max(0, w - 2 * BAR.margin * scale - buttonsWidth);
    const around = (MARK.gap + 2 * MARK.margin) * scale;
    this.#write.style(name, { display: look.legible ? '' : 'none' });
    if (attention === null || room <= around || !look.legible) {
      this.#write.style(name, { 'max-width': 'none' });
      this.#write.style(mark, { display: 'none' });
    } else {
      const measure = this.#measurer();
      const nameWidth = measure(title, font);
      const markWidth = measure(attention.sentence, `600 ${font}`) + around;
      const shares = titleBarShares(room, nameWidth, markWidth);
      // Written whole, a part is not held to its measure, which the page may write a little wider.
      const whole = nameWidth + markWidth <= room;
      this.#write.style(name, {
        'max-width': whole ? 'none' : `${String(Math.floor(shares.name))}px`,
      });
      this.#write.style(mark, {
        display: '',
        'max-width': whole ? 'none' : `${String(Math.floor(shares.mark - MARK.gap * scale))}px`,
        'margin-left': `${String(MARK.gap * scale)}px`,
        padding: `0 ${String(MARK.margin * scale)}px`,
        'border-radius': `${String(MARK.radius * scale)}px`,
        'line-height': `${String(drawnHeight - 6 * scale)}px`,
        'font-weight': '600',
        color: chrome.inks.ground,
        background: chrome.inks[attention.tone],
      });
    }
    this.#write.style(bar, {
      top: `${String(-barHeight)}px`,
      width: `${String(w)}px`,
      height: `${String(drawnHeight)}px`,
      padding: `0 ${String(BAR.margin * scale + buttonsWidth)}px 0 ${String(BAR.margin * scale)}px`,
      font,
      'line-height': `${String(drawnHeight)}px`,
      color: colours?.text ?? chrome.inks.text,
      background: colours?.fill ?? chrome.inks.ground,
      'box-shadow': ink === null ? 'none' : `inset 0 0 0 2px ${ink}`,
    });
    this.#write.toggle(bar, DOM_ATTRIBUTES.selected, selected);
    this.#write.toggle(bar, DOM_ATTRIBUTES.focused, focused);
    this.#write.toggle(element, DOM_ATTRIBUTES.selected, selected);
    this.#write.toggle(element, DOM_ATTRIBUTES.focused, focused);
    const resizable = node.flags.resizable && !node.flags.locked;
    const zones = bandZones(place, this.#precision());
    // An edge takes a handle only where it lies inside the view.
    const has = {
      n: y - barHeight >= 0,
      s: y + h <= view.height,
      w: x >= 0,
      e: x + w <= view.width,
    };
    for (const handle of element.querySelectorAll<HTMLElement>(`[${DOM_ATTRIBUTES.handle}]`)) {
      const edge = handle.getAttribute(DOM_ATTRIBUTES.handle) as keyof typeof RESIZE_EDGES;
      // The zone's part on the card.
      const [zx, zy, zw, zh] = zones[edge];
      const left = Math.max(zx, 0);
      const top = Math.max(zy, 0);
      const width = Math.min(zx + zw, w) - left;
      const height = Math.min(zy + zh, h) - top;
      const shown =
        resizable && width > 0 && height > 0 && RESIZE_EDGES[edge].every((side) => has[side]);
      this.#write.style(
        handle,
        shown
          ? {
              display: '',
              left: `${String(left)}px`,
              top: `${String(top)}px`,
              width: `${String(width)}px`,
              height: `${String(height)}px`,
            }
          : { display: 'none' },
      );
    }
    return Object.freeze({
      id,
      category: 'chrome',
      fragmentId: null,
      surfaceId: null,
      content: element,
    });
  }
}

/**
 * A window's outline borders: the window keys act on marked, the one in focus above it; a window
 * hovered where a press would take it edged in the selection's ink, or the edge of its resize band
 * hovered drawn in it.
 */
function outlineBorders(
  state: 'focused' | 'selected' | 'plain',
  hover: WindowHover | null,
  inks: ChromeInks,
): Record<string, string> {
  const base =
    state === 'focused'
      ? `3px solid ${inks.focused}`
      : state === 'selected'
        ? `3px solid ${inks.selected}`
        : hover !== null && hover.edge === null && hover.button === null
          ? `2px solid ${inks.selected}`
          : `1px solid ${inks.frame}`;
  const edge = hover?.edge ?? '';
  const side = (letter: string) => (edge.includes(letter) ? `3px solid ${inks.selected}` : base);
  return {
    'border-top': side('n'),
    'border-bottom': side('s'),
    'border-left': side('w'),
    'border-right': side('e'),
  };
}

/** The SVG namespace, which an icon's elements are made in. */
const SVG = 'http://www.w3.org/2000/svg';

/**
 * An icon as SVG, on its grid ({@link ICON_GRID}), stroked in the current colour
 * ({@link ICON_STROKE} wide, round caps and joins) and never filled, as the kit's icons are drawn.
 * Each part is an element of its kind with its numbers as attributes: never markup.
 */
function iconElement(document: Document, drawing: IconDrawing): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  const attributes: Record<string, string> = {
    viewBox: `0 0 ${String(ICON_GRID)} ${String(ICON_GRID)}`,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': String(ICON_STROKE),
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  };
  for (const [name, value] of Object.entries(attributes)) {
    svg.setAttribute(name, value);
  }
  for (const part of drawing) {
    const element = document.createElementNS(SVG, part.kind);
    const fields: Record<string, string> =
      part.kind === 'path'
        ? { d: part.d }
        : part.kind === 'polyline' || part.kind === 'polygon'
          ? { points: part.points.map(([px, py]) => `${String(px)},${String(py)}`).join(' ') }
          : Object.fromEntries(
              Object.entries(part)
                .filter(([key]) => key !== 'kind')
                .map(([key, value]) => [key, String(value)]),
            );
    for (const [name, value] of Object.entries(fields)) {
      element.setAttribute(name, value);
    }
    svg.append(element);
  }
  return svg;
}

function boxOf([x, y, w, h]: ScreenRect): Record<string, string> {
  return {
    left: `${String(x)}px`,
    top: `${String(y)}px`,
    width: `${String(w)}px`,
    height: `${String(h)}px`,
  };
}

function style(element: HTMLElement, properties: Readonly<Record<string, string>>): void {
  for (const [name, value] of Object.entries(properties)) {
    element.style.setProperty(name, value);
  }
}
