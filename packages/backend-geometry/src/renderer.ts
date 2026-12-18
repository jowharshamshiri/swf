import type { Id, SceneState } from '@swf/core';
import { effectiveState, makeError, nodeFrameGeometry, SwfFailure } from '@swf/core';
import type { Vec2, Vec3 } from '@swf/math';
import { rectQuad } from '@swf/math';
import type {
  CompositionLayer,
  HoverLookup,
  IconDrawing,
  NameObstacle,
  NameRequest,
  PlannedFragment,
  RenderedFrame,
  RendererBackend,
  RendererCapabilities,
  RendererSession,
  RenderFrame,
  ScreenPoint,
  ScreenRect,
  StandInReason,
  TitleBarButton,
  TitleBarButtons,
  TitleBarColouring,
  ViewGeometry,
} from '@swf/presentation';
import {
  ICON_GRID,
  ICON_STROKE,
  iconDrawingIssue,
  NAME_MARK,
  outlineOf,
  placeNames,
  PRESENTATION_API_VERSION,
  STAND_IN_TEXT,
  standInReason,
  TITLE_BAR_MARGIN,
  TITLE_BAR_TEXT,
  titleBarLook,
  titleBarOf,
  titleBarShares,
  TITLE_BUTTON_ICON,
  TITLE_BUTTON_HOVER,
  TITLE_BUTTON_PRESSED,
  TITLE_BUTTON_PRESSED_STROKE,
  TITLE_BUTTON_RADIUS,
  TITLE_BUTTON_COUNT,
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
import type { Projection, ProjectionModule } from '@swf/projections';
import { projectionFor } from '@swf/projections';
import type { Drawable } from './drawing.js';
import { drawableIssue, outline } from './drawing.js';
import type { WindowFrame } from './frames.js';
import { FRAME_STROKE, windowFrames } from './frames.js';
import type { GeometryLayer } from './layer.js';
import { GEOMETRY_LAYER } from './layer.js';

/** The geometry renderer's registered ID, as {@link GeometryRenderer} declares it. */
export const GEOMETRY_RENDERER_ID = 'swf.geometry-renderer/1';

/**
 * The colours drawn on whatever the view is drawn over, as canvas colours: every window frame
 * (and each mark of a window, in view by its label alone or out of view), the selected and the
 * focused window's frame, the names of windows, the ground each name is written on, and each
 * attention tone's mark. Frames and marks should stand out from the view's ground by 3:1 at least
 * (WCAG 1.4.11), text from its ground by 4.5:1 (WCAG 1.4.3), and the ground from each tone, in
 * which an attention mark's sentence is written on it.
 */
export interface GeometryInks {
  /**
   * Every window frame, every mark of a window, and the name of a window shown by its label alone:
   * a non-blank canvas colour.
   */
  readonly frame: string;
  /** The selected window's frame and name: a non-blank canvas colour. */
  readonly selected: string;
  /** The focused window's frame and name, over `selected`: a non-blank canvas colour. */
  readonly focused: string;
  /** Windows' names: a non-blank canvas colour. */
  readonly text: string;
  /**
   * The ground a name is written on, so it reads over whatever lies under it, and the ground of
   * each window's card under its surfaces, so a nearer card hides what lies behind it: a canvas
   * colour.
   */
  readonly ground: string;
  /**
   * The mark of a window whose attention tone is `waiting`: its sentence is written in the `ground`
   * ink on it. A non-blank canvas colour.
   */
  readonly waiting: string;
  /**
   * The mark of a window whose attention tone is `alert`: its sentence is written in the `ground`
   * ink on it. A non-blank canvas colour.
   */
  readonly alert: string;
}

/** Inks that stand out on a light ground by 4.5:1 or more. Frozen. */
export const DEFAULT_GEOMETRY_INKS: GeometryInks = Object.freeze({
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
 * between them, the mark's own margin at either end and round its text, and its corners' radius. A
 * bar draws them at its scale.
 */
const MARK = Object.freeze({ gap: 6, margin: 6, inset: 3, radius: 3 });
/**
 * A mark at the view's edge, in CSS pixels: how far round it other names keep clear, how far its
 * own name stands off it, and how wide the ring of the ground ink round it is.
 */
const INDICATOR = Object.freeze({ reach: 10, inset: 14, ring: 4 });

/** What a stand-in draws on its own ground: legible whatever the view is drawn over. */
const STAND_IN = Object.freeze({
  proxy: { ground: 'rgb(72, 84, 108)', edge: 'rgb(48, 56, 72)', ink: 'rgb(255, 255, 255)' },
  placeholder: { ground: 'rgb(220, 220, 220)', edge: 'rgb(90, 90, 90)', ink: 'rgb(40, 40, 40)' },
});

/** What a geometry renderer draws from. Checked when the renderer is made, `inks` every frame. */
export interface GeometryRendererOptions {
  /**
   * The drawable an adapter supplies for a surface, for surfaces presented as drawn content
   * (typically the surface runtime's handle of a `drawable` adapter). Asked at every frame; a
   * surface planned as drawn content whose answer is not a {@link Drawable} fails the frame with
   * `INVALID_INPUT`. The drawables stay the adapters'.
   */
  readonly drawables?: (surfaceId: Id) => unknown;
  /**
   * The projection modules views use. With them the renderer draws indicators for windows out of
   * a view that shows less than the whole circle; without them it draws none.
   */
  readonly projections?: {
    /** The projection module registered under `id`, or undefined when none is. */
    get(id: string): ProjectionModule | undefined;
  };
  /**
   * What a proxy or placeholder says when it stands in for content for a reason (FR-195), as text.
   * Default {@link STAND_IN_TEXT}, in English.
   */
  readonly standIn?: (reason: StandInReason) => string;
  /**
   * Each window's title bar colours, read at every frame; a window given none has its bar in the
   * `ground` ink with its name in the `text` ink. Default: none for every window.
   */
  readonly titleBars?: TitleBarColouring;
  /**
   * The window the pointer hovers over where a press would take it, read at every frame: its frame
   * and title bar are edged in the `selected` ink, or the edge of its resize band hovered drawn in
   * it, or the button on its bar hovered grounded in its own ink, faint. Default: none.
   */
  readonly hover?: HoverLookup;
  /**
   * The buttons on each window's title bar, read at every frame, drawn at the bar's right end
   * (`titleButtonsOf` of `@swf/presentation`), each its icon in the bar's name's ink. A button with
   * an ID given twice, a blank label or an icon that is not a drawing (`iconDrawingIssue`) makes
   * that frame throw `Error`, naming the window and the button. Default: none on any window.
   */
  readonly buttons?: TitleBarButtons;
  /**
   * The inks, read at every frame so a change of the host's appearance is drawn at the next one.
   * Default {@link DEFAULT_GEOMETRY_INKS}. An ink that is not a non-blank string makes that frame
   * throw `RangeError`.
   */
  readonly inks?: () => GeometryInks;
  /**
   * The font family names are written in, as a canvas font takes it, read at every frame like the
   * inks. Default `sans-serif`. A blank family makes that frame throw `RangeError`.
   */
  readonly typeface?: () => string;
  /**
   * How wide a text is written in a canvas font, in CSS pixels, for placing names. Default: as a
   * 2D context of an `OffscreenCanvas` measures it; where there is none, it must be given.
   */
  readonly measureText?: (text: string, font: string) => number;
}

/**
 * A renderer that draws: adapter-supplied drawables, proxies, placeholders, window chrome and
 * spatial indicators, each a layer of drawing commands in viewport pixels. It never reads pixels
 * back. It cannot present live elements; with nothing else, those are shown as proxies.
 */
export class GeometryRenderer implements RendererBackend {
  /** {@link GEOMETRY_RENDERER_ID}. */
  readonly id = GEOMETRY_RENDERER_ID;
  /** The presentation API version it implements. */
  readonly apiVersion = PRESENTATION_API_VERSION;
  readonly #options: GeometryRendererOptions;

  /** A renderer drawing from `options`, which it keeps as given. */
  constructor(options: GeometryRendererOptions = {}) {
    this.#options = options;
  }

  /**
   * Drawn content is drawn flat and upright on its window's card, scaled to where it lies there:
   * exactly as the card places it.
   */
  capabilities(): RendererCapabilities {
    return Object.freeze({
      handleKinds: Object.freeze({ drawable: 'exact', 'proxy-only': 'proxy' }),
      transformMode: 'affine-2d',
      clipping: 'path',
      hitMapping: false,
      layering: 'raster',
      resourceOwnership: 'renderer',
      recovery: 'rebuild',
    });
  }

  /**
   * A new session for the view's viewport. Rejects with {@link SwfFailure} (`INVALID_INPUT`) for
   * an invalid view.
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
    return Promise.resolve(new GeometryRendererSession(this.id, view.viewportId, this.#options));
  }
}

/**
 * A geometry renderer's session for one viewport. It holds no graphics resources, only the
 * layers it drew last, kept so unchanged ones are not drawn anew; the presenter owns and releases
 * it.
 */
export class GeometryRendererSession implements RendererSession {
  /** The renderer that prepared it. */
  readonly rendererId: string;
  /** The viewport it renders. */
  readonly viewportId: Id;
  readonly #options: GeometryRendererOptions;
  /** Each layer of the last render, with the inputs it was drawn from. */
  readonly #kept = new Map<
    string,
    { readonly signature: string | null; readonly content: GeometryLayer }
  >();
  #used = new Set<string>();
  #writes = 0;
  /** The inks of the frame being drawn. */
  #inks: GeometryInks = DEFAULT_GEOMETRY_INKS;
  /** The 2D context names are measured with, once made. */
  #measuring: OffscreenCanvasRenderingContext2D | null = null;
  #released = false;

  /** A session as {@link GeometryRenderer.prepare} makes it. */
  constructor(rendererId: string, viewportId: Id, options: GeometryRendererOptions) {
    this.rendererId = rendererId;
    this.viewportId = viewportId;
    this.#options = options;
  }

  /**
   * Realizes a frame as drawn layers: drawn content, proxies and placeholders in plan order, each
   * window's chrome after its last fragment, then the windows' names, and the indicators of
   * windows out of view on top (indicators only with projection modules). A layer whose
   * inputs did not change is the same object as last frame.
   *
   * @throws {@link @swf/core!SwfFailure} `INVALID_TRANSITION` once released; `INVALID_INPUT`
   *   for a frame of another viewport or a missing or invalid drawable; `UNSUPPORTED_CAPABILITY`
   *   for live content, a chrome or overlay fragment, or a projection the modules do not have.
   *   `RangeError` for an invalid ink.
   */
  render(frame: RenderFrame): RenderedFrame {
    return this.renderExcept(frame, new Set());
  }

  /**
   * Renders every planned fragment except the live ones listed, which another renderer realizes
   * (see {@link LayeredRenderer}); window chrome still stacks with them in plan order. Throws as
   * {@link GeometryRendererSession.render} does, but not for the live fragments listed.
   *
   * @param elsewhere - The IDs of live fragments another renderer realizes.
   */
  renderExcept(frame: RenderFrame, elsewhere: ReadonlySet<string>): RenderedFrame {
    if (this.#released) {
      throw new SwfFailure(
        makeError(
          'INVALID_TRANSITION',
          `the geometry renderer session for viewport "${this.viewportId}" was released`,
        ),
      );
    }
    this.#inks = inksOf(this.#options.inks?.() ?? DEFAULT_GEOMETRY_INKS);
    if (frame.viewportId !== this.viewportId) {
      throw new SwfFailure(
        makeError(
          'INVALID_INPUT',
          `a frame for viewport "${frame.viewportId}" was given to viewport "${this.viewportId}"`,
        ),
      );
    }
    const projection = this.#projection(frame.view);
    this.#used = new Set();
    this.#writes = 0;
    const layers: CompositionLayer[] = [];
    const firstOfNode = new Map<Id, string>();
    const lastOfNode = new Map<Id, string>();
    for (const p of frame.planned) {
      const nodeId = frame.scene.surfaces.get(p.fragment.surfaceId)?.ownerNodeId;
      if (nodeId !== undefined) {
        if (!firstOfNode.has(nodeId)) {
          firstOfNode.set(nodeId, p.fragment.id);
        }
        lastOfNode.set(nodeId, p.fragment.id);
      }
    }
    const frames = windowFrames(frame);
    // One measure for the frame, made when a name is first measured: the font is set once for
    // every name it measures.
    let measuring: ((text: string, font: string) => number) | null = null;
    const measure = (text: string, font: string) => {
      measuring ??= this.#measure();
      return measuring(text, font);
    };
    // Back to front: each window's card ground right before its first fragment, and its chrome,
    // its title bar with it, right after its last, so a nearer window lies over the whole of a
    // farther one, and the window the view brings in front (planned last) over every other.
    for (const planned of frame.planned) {
      for (const [nodeId, first] of firstOfNode) {
        const drawn = frames.get(nodeId);
        if (first === planned.fragment.id && drawn !== undefined) {
          layers.push(this.#ground(nodeId, drawn, planned.fragment.id));
        }
      }
      if (planned.negotiation.layer === 'content-native') {
        if (!elsewhere.has(planned.fragment.id)) {
          throw new SwfFailure(
            makeError(
              'UNSUPPORTED_CAPABILITY',
              `the geometry renderer cannot present live content (fragment "${planned.fragment.id}")`,
              { entityId: planned.fragment.surfaceId },
            ),
          );
        }
      } else {
        layers.push(this.#fragmentLayer(planned));
      }
      for (const [nodeId, last] of lastOfNode) {
        const drawn = frames.get(nodeId);
        if (last === planned.fragment.id && drawn !== undefined) {
          layers.push(this.#chrome(frame, nodeId, drawn, planned.fragment.id, measure));
        }
      }
    }
    layers.push(...this.#names(frame, projection, frames, measure));
    return Object.freeze({
      viewportId: frame.viewportId,
      sceneRevision: frame.sceneRevision,
      size: Object.freeze({
        width: frame.view.width,
        height: frame.view.height,
        devicePixelRatio: frame.view.devicePixelRatio,
      }),
      layers: Object.freeze(layers),
      writes: this.#writes + this.#forgetUnused(),
    });
  }

  /**
   * The layer drawn from these inputs: the same object as last time when its inputs did not
   * change (so nothing is redrawn), or a new one. A null signature always draws anew.
   */
  #keep(id: string, signature: string | null, make: () => GeometryLayer): GeometryLayer {
    this.#used.add(id);
    const kept = this.#kept.get(id);
    if (kept !== undefined && signature !== null && kept.signature === signature) {
      return kept.content;
    }
    const content = make();
    this.#kept.set(id, { signature, content });
    this.#writes += 1;
    return content;
  }

  /** Forgets the layers this render did not draw; each one gone is a change. */
  #forgetUnused(): number {
    let gone = 0;
    for (const id of [...this.#kept.keys()]) {
      if (!this.#used.has(id)) {
        this.#kept.delete(id);
        gone += 1;
      }
    }
    return gone;
  }

  /** It draws everything it shows, so no surface's own content attaches here. */
  targetOf(): undefined {
    return undefined;
  }

  /**
   * It holds no graphics resources (it draws into the compositor's canvases), so this never calls
   * `listener`.
   */
  watchLoss(): () => void {
    return () => undefined;
  }

  /** Ends the session: rendering afterwards throws. It frees nothing. Safe to call twice. */
  release(): Promise<void> {
    this.#released = true;
    return Promise.resolve();
  }

  #projection(view: ViewGeometry): Projection | null {
    const projections = this.#options.projections;
    if (projections === undefined) {
      return null;
    }
    const module = projections.get(view.projectionId);
    if (module === undefined) {
      throw new SwfFailure(
        makeError(
          'UNSUPPORTED_CAPABILITY',
          `viewport "${this.viewportId}" uses projection "${view.projectionId}", which is not registered`,
        ),
      );
    }
    return projectionFor(module, view);
  }

  #fragmentLayer(planned: PlannedFragment): CompositionLayer {
    const { fragment, negotiation } = planned;
    const category = negotiation.layer;
    const reason = standInReason(planned);
    const because =
      reason === null ? null : (this.#options.standIn ?? ((r) => STAND_IN_TEXT[r]))(reason);
    let draw: (ctx: CanvasRenderingContext2D) => void;
    let signature: string | null;
    switch (category) {
      case 'content-raster': {
        // Drawn flat and upright on its card: scaled to where it lies there.
        const drawable = this.#drawable(fragment.surfaceId);
        signature =
          drawable.revision === undefined
            ? null
            : JSON.stringify([
                'raster',
                fragment.bounds,
                identity(drawable.source),
                drawable.width,
                drawable.height,
                drawable.revision,
              ]);
        draw = (ctx) => {
          const [x, y, w, h] = fragment.bounds;
          clipTo(ctx, fragment.bounds);
          ctx.drawImage(drawable.source, 0, 0, drawable.width, drawable.height, x, y, w, h);
        };
        break;
      }
      case 'proxy':
        if (planned.representation === 'label') {
          // A mark in the middle of where the window is stands for it; its name is written
          // beside it with the other names.
          const ink = this.#inks.frame;
          signature = JSON.stringify(['label', fragment.bounds, ink]);
          draw = (ctx) => {
            const [cx, cy] = centreOf(fragment.bounds);
            ctx.beginPath();
            ctx.arc(cx, cy, NAME_MARK / 2, 0, 2 * Math.PI);
            ctx.fillStyle = ink;
            ctx.fill();
          };
          break;
        }
        signature = JSON.stringify(['proxy', fragment.bounds, because]);
        draw = (ctx) => {
          clipTo(ctx, fragment.bounds);
          outline(ctx, rectQuad(fragment.bounds));
          ctx.fillStyle = STAND_IN.proxy.ground;
          ctx.fill();
          ctx.strokeStyle = STAND_IN.proxy.edge;
          ctx.lineWidth = 1;
          ctx.stroke();
          if (because !== null) {
            text(ctx, because, shift(fragment.bounds, 16), STAND_IN.proxy.ink);
          }
        };
        break;
      case 'placeholder':
        signature = JSON.stringify(['placeholder', fragment.bounds, because]);
        draw = (ctx) => {
          clipTo(ctx, fragment.bounds);
          outline(ctx, rectQuad(fragment.bounds));
          ctx.fillStyle = STAND_IN.placeholder.ground;
          ctx.fill();
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = STAND_IN.placeholder.edge;
          ctx.stroke();
          if (because !== null) {
            text(ctx, because, shift(fragment.bounds, 16), STAND_IN.placeholder.ink);
          }
        };
        break;
      case 'content-native':
      case 'chrome':
      case 'overlay':
        throw new SwfFailure(
          makeError(
            'UNSUPPORTED_CAPABILITY',
            `the geometry renderer cannot realize fragment "${fragment.id}" as ${category}`,
            { entityId: fragment.surfaceId },
          ),
        );
    }
    const id = `${category}:${fragment.id}`;
    return Object.freeze({
      id,
      category,
      fragmentId: fragment.id,
      surfaceId: fragment.surfaceId,
      content: this.#keep(id, signature, () => layer(null, draw)),
    });
  }

  #drawable(surfaceId: Id): Drawable {
    const value = this.#options.drawables?.(surfaceId);
    const issue = value === undefined ? 'there is none' : drawableIssue(value);
    if (issue !== null) {
      throw new SwfFailure(
        makeError('INVALID_INPUT', `the drawable of surface "${surfaceId}": ${issue}`, {
          entityId: surfaceId,
        }),
      );
    }
    return value as Drawable;
  }

  /**
   * A window's card ground at every place its card is drawn, stacked right before `before`, its
   * window's first fragment: the card filled in the ground ink under the window's surfaces, so
   * where the card shows none of them it still hides what lies behind it, as the rest of the
   * window does.
   */
  #ground(nodeId: Id, drawn: WindowFrame, before: string): CompositionLayer {
    const { cards } = drawn;
    const ink = this.#inks.ground;
    const signature = JSON.stringify([cards, ink, before]);
    return Object.freeze({
      id: `ground:${nodeId}`,
      category: 'chrome',
      fragmentId: null,
      surfaceId: null,
      content: this.#keep(`ground:${nodeId}`, signature, () =>
        layerBefore(before, (ctx) => {
          ctx.fillStyle = ink;
          for (const [x, y, w, h] of cards) {
            ctx.fillRect(x, y, w, h);
          }
        }),
      ),
    });
  }

  /**
   * A window's chrome at every place its card is drawn, stacked after `after`, its window's last
   * fragment, so it lies at its window's depth: over every farther window and under every nearer
   * one. Its title bar across the top of its card, `TITLE_BAR_HEIGHT` pixels high at the
   * bar's scale (`titleBarLook`: the card's, never below the bar's least, over the top of a card
   * drawn smaller), in the host's colours for it or the ground and text inks, its name written on it
   * at that scale (none on a bar drawn bare), then its attention mark, if it has one, its sentence in the ground ink on its
   * tone's (each cut short with an ellipsis to the share `titleBarShares` gives it, where the bar
   * is too narrow for both), edged in the selected or the focused window's ink for theirs; and its frame
   * round its card and title bar.
   */
  #chrome(
    frame: RenderFrame,
    nodeId: Id,
    drawn: WindowFrame,
    after: string,
    measure: (text: string, font: string) => number,
  ): CompositionLayer {
    const { cards, scale, selected, focused, handles } = drawn;
    const inks = this.#inks;
    const hover = this.#options.hover?.(this.viewportId) ?? null;
    const hovered = hover?.nodeId === nodeId ? hover : null;
    const colours = this.#options.titleBars?.(nodeId) ?? null;
    const buttons = checkedButtons(nodeId, this.#options.buttons?.(nodeId) ?? []);
    const family = this.#typeface();
    // Each bar is drawn at its own scale (`titleBarLook`): its card's, kept at the bar's least on a
    // card drawn small, or bare, with no name, mark or buttons, on a window too small for that.
    const looks = cards.map((card) => titleBarLook({ card, representation: 'full', scale }));
    // Names are measured in the font of a bar of scale 1, the one every bar of the frame shares,
    // and fitted to the bar's width at its scale: a font set once measures every bar's name.
    const unscaled = `${String(BAR.size)}px ${family}`;
    const markUnscaled = `600 ${String(BAR.size)}px ${family}`;
    const title = windowTitle(frame.scene, nodeId) ?? '';
    const attention = frame.scene.attention.get(nodeId) ?? null;
    const bar = {
      fill: colours?.fill ?? inks.ground,
      ink: colours?.text ?? inks.text,
      edge: focused
        ? inks.focused
        : selected || (hovered !== null && hovered.edge === null && hovered.button === null)
          ? inks.selected
          : null,
      mark: attention === null ? null : inks[attention.tone],
      texts: cards.map((card, i) => {
        const look = looks[i];
        return look?.legible !== true
          ? null
          : barTexts(
              title,
              attention?.sentence ?? null,
              card[2] / look.scale -
                2 * BAR.margin -
                titleButtonsWidth({ card, representation: 'full', scale }, buttons.length) /
                  look.scale,
              (t) => measure(t, unscaled),
              (t) => measure(t, markUnscaled),
            );
      }),
    };
    const signature = JSON.stringify([
      cards,
      scale,
      selected,
      focused,
      handles,
      after,
      inks,
      hovered,
      bar,
      family,
      buttons,
    ]);
    return Object.freeze({
      id: `chrome:${nodeId}`,
      category: 'chrome',
      fragmentId: null,
      surfaceId: null,
      content: this.#keep(`chrome:${nodeId}`, signature, () =>
        layer(after, (ctx) => {
          cards.forEach((card, i) => {
            // The title bar, then the frame round it and the card.
            const [bx, by, bw, bh] = titleBarOf({ card, representation: 'full', scale });
            ctx.fillStyle = bar.fill;
            ctx.fillRect(bx, by, bw, bh);
            if (bar.edge !== null) {
              ctx.strokeStyle = bar.edge;
              ctx.lineWidth = 2;
              ctx.strokeRect(bx + 1, by + 1, bw - 2, bh - 2);
            }
            const at = looks[i]?.scale ?? scale;
            const margin = BAR.margin * at;
            ctx.font = `${String(BAR.size * at)}px ${family}`;
            ctx.textAlign = 'start';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = bar.ink;
            const texts = bar.texts[i] ?? null;
            ctx.fillText(texts?.name ?? '', bx + margin, by + bh / 2);
            if (bar.mark !== null && texts?.mark != null) {
              const mx = bx + margin + (texts.nameWidth + MARK.gap) * at;
              const my = by + MARK.inset * at;
              ctx.fillStyle = bar.mark;
              ctx.beginPath();
              ctx.roundRect(
                mx,
                my,
                texts.markWidth * at,
                bh - 2 * MARK.inset * at,
                MARK.radius * at,
              );
              ctx.fill();
              ctx.font = `600 ${String(BAR.size * at)}px ${family}`;
              ctx.fillStyle = inks.ground;
              ctx.fillText(texts.mark, mx + MARK.margin * at, by + bh / 2);
            }
            // The buttons at the bar's right end, each at the bar's scale (`at`), the one hovered
            // grounded in the name's ink at `TITLE_BUTTON_HOVER`'s opacity, which reads on a bar of
            // any colour; one with a waiting or an alert badge drawn as that attention mark is, on a
            // ground of its tone's ink with its icon in the ground ink; two or more counted in a
            // pill of the icon's ink at its top right corner, the figures in the ink under it; a
            // toggle that is on grounded in its icon's ink at `TITLE_BUTTON_PRESSED`'s opacity and
            // outlined in it inside its square, under the hover's ground.
            const places = titleButtonsOf({ card, representation: 'full', scale }, buttons.length);
            places.forEach((place, index) => {
              const button = buttons[index];
              if (place === null || button === undefined) {
                return;
              }
              const [x, y, w, h] = place;
              const badge = button.badge ?? null;
              const toned = badge === null || badge.tone === 'neutral' ? null : inks[badge.tone];
              const ink = toned === null ? bar.ink : inks.ground;
              if (toned !== null) {
                ctx.fillStyle = toned;
                ctx.beginPath();
                ctx.roundRect(x, y, w, h, TITLE_BUTTON_RADIUS * at);
                ctx.fill();
              }
              if (button.pressed === true) {
                const stroke = TITLE_BUTTON_PRESSED_STROKE * at;
                ctx.save();
                ctx.globalAlpha = TITLE_BUTTON_PRESSED;
                ctx.fillStyle = ink;
                ctx.beginPath();
                ctx.roundRect(x, y, w, h, TITLE_BUTTON_RADIUS * at);
                ctx.fill();
                ctx.restore();
                ctx.strokeStyle = ink;
                ctx.lineWidth = stroke;
                ctx.beginPath();
                ctx.roundRect(
                  x + stroke / 2,
                  y + stroke / 2,
                  w - stroke,
                  h - stroke,
                  Math.max(0, TITLE_BUTTON_RADIUS * at - stroke / 2),
                );
                ctx.stroke();
              }
              if (hovered?.button === button.id) {
                ctx.save();
                ctx.globalAlpha = TITLE_BUTTON_HOVER;
                ctx.fillStyle = bar.ink;
                ctx.beginPath();
                ctx.roundRect(x, y, w, h, TITLE_BUTTON_RADIUS * at);
                ctx.fill();
                ctx.restore();
              }
              const side = TITLE_BUTTON_ICON * at;
              drawIcon(ctx, button.icon, x + (w - side) / 2, y + (h - side) / 2, side, ink);
              const count = badge === null ? null : titleButtonCountText(badge.count);
              if (count !== null) {
                const countFont = `600 ${String(TITLE_BUTTON_COUNT.size)}px ${family}`;
                const [px, py, pw, ph] = titleButtonCountOf(place, at, measure(count, countFont));
                ctx.fillStyle = ink;
                ctx.beginPath();
                ctx.roundRect(px, py, pw, ph, ph / 2);
                ctx.fill();
                ctx.font = `600 ${String(TITLE_BUTTON_COUNT.size * at)}px ${family}`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillStyle = toned ?? inks.ground;
                ctx.fillText(count, px + pw / 2, py + ph / 2);
              }
            });
          });
          for (const card of cards) {
            const box = outlineOf({ card, representation: 'full', scale });
            const corners = rectQuad(box);
            outline(ctx, corners);
            const over = hovered !== null && hovered.edge === null && hovered.button === null;
            ctx.strokeStyle = focused
              ? inks.focused
              : selected || over
                ? inks.selected
                : inks.frame;
            ctx.lineWidth =
              selected || focused
                ? FRAME_STROKE.emphasised
                : over
                  ? FRAME_STROKE.hovered
                  : FRAME_STROKE.plain;
            ctx.stroke();
            if (hovered?.edge != null) {
              // The edge of the resize band hovered, drawn along the outline.
              const [x, y, w, h] = box;
              const edge = hovered.edge;
              ctx.beginPath();
              if (edge.includes('n')) {
                ctx.moveTo(x, y);
                ctx.lineTo(x + w, y);
              }
              if (edge.includes('s')) {
                ctx.moveTo(x, y + h);
                ctx.lineTo(x + w, y + h);
              }
              if (edge.includes('w')) {
                ctx.moveTo(x, y);
                ctx.lineTo(x, y + h);
              }
              if (edge.includes('e')) {
                ctx.moveTo(x + w, y);
                ctx.lineTo(x + w, y + h);
              }
              ctx.strokeStyle = inks.selected;
              ctx.lineWidth = FRAME_STROKE.emphasised;
              ctx.stroke();
            }
            if (handles) {
              const side = FRAME_STROKE.handle;
              ctx.fillStyle = inks.selected;
              for (const [x, y] of corners) {
                ctx.fillRect(x - side / 2, y - side / 2, side, side);
              }
            }
          }
        }),
      ),
    });
  }

  /** The font family names are written in, as the host gives it for this frame. */
  #typeface(): string {
    const family = this.#options.typeface?.() ?? 'sans-serif';
    if (family.trim() === '') {
      throw new RangeError(`typeface must be a font family (got "${family}")`);
    }
    return family;
  }

  /**
   * The windows' names, and the marks at the view's edge pointing the way to windows the view
   * does not show (with projection modules only), each mark with its window's name: a spatial
   * indicator that keeps windows outside a narrow view findable. Every name is written where it
   * can be read: wholly inside the view, over no other window's frame or mark and over no other
   * name (`placeNames`). A window's name goes above its frame, else inside it, else below it
   * (`windowNames`); one shown by its label alone beside its mark; one out of view inward of its
   * mark at the edge, else as near it along the edge as there is room. Where an edge has no room
   * for every name of its marks, its far end is kept for a count of those it has no room for
   * ("+3"), and the names are placed round it.
   */
  #names(
    frame: RenderFrame,
    projection: Projection | null,
    frames: ReadonlyMap<Id, WindowFrame>,
    measure: (text: string, font: string) => number,
  ): CompositionLayer[] {
    const { view } = frame;
    const font = `${String(NAME.size)}px ${this.#typeface()}`;
    const size = (label: string): readonly [number, number] => [
      Math.ceil(measure(label, font)) + 2 * NAME.margin,
      NAME.line + 2 * NAME.margin,
    ];
    const inView = windowNames(
      frame,
      size,
      new Map([...frames].map(([nodeId, drawn]) => [nodeId, drawn.box])),
    );
    const marks = projection === null ? [] : this.#edgeMarks(frame, projection);
    const obstacles: NameObstacle[] = [
      ...inView.obstacles,
      ...marks.map(({ nodeId, at: [x, y] }) => ({
        owner: nodeId,
        box: [
          x - INDICATOR.reach,
          y - INDICATOR.reach,
          2 * INDICATOR.reach,
          2 * INDICATOR.reach,
        ] as const,
      })),
    ];
    const away: NameRequest[] = marks.map(({ nodeId, label, at, toward }) => {
      const [w, h] = size(label);
      return {
        owner: nodeId,
        text: label,
        size: [w, h],
        places: alongEdge(at, toward, w, h, view),
      };
    });
    // The names in view first, then the marks' names. Where an edge has no room for every one of
    // its marks' names, its far end is kept for the count of those it has no room for, weighed
    // before them, and the names are placed again round it.
    const edges = marks.map((mark) => edgeOf(mark.toward));
    const place = (counted: readonly string[]) => {
      const counts: NameRequest[] = counted.map((edge) => {
        // Room for the most it could ever count.
        const [w, h] = size(`+${String(marks.length)}`);
        return {
          owner: `edge:${edge}`,
          text: '',
          size: [w, h],
          places: edgeEnds(edge, w, h, view),
        };
      });
      const requests: NameRequest[] = [...inView.names, ...counts, ...away];
      return { requests, counts, placed: placeNames(view, obstacles, requests) };
    };
    const unplacedAt = (pass: ReturnType<typeof place>) => {
      const unplaced = new Map<string, number>();
      edges.forEach((edge, i) => {
        if (pass.placed[inView.names.length + pass.counts.length + i] === null) {
          unplaced.set(edge, (unplaced.get(edge) ?? 0) + 1);
        }
      });
      return unplaced;
    };
    let pass = place([]);
    let unplaced = unplacedAt(pass);
    if (unplaced.size > 0) {
      pass = place([...unplaced.keys()]);
      unplaced = unplacedAt(pass);
    }
    const { requests, counts, placed } = pass;
    const own = inView.names.length;
    const written = requests.flatMap((request, i) => {
      const at = placed[i];
      // The counts' places are kept: what each says is known only once every name is placed.
      if (at === null || at === undefined || (i >= own && i < own + counts.length)) {
        return [];
      }
      return [{ request, at, own: i < own }];
    });
    // Each count kept at its edge's end, saying how many names there had no room.
    const countNames = counts.flatMap((request, i) => {
      const at = placed[inView.names.length + i];
      const n = unplaced.get(request.owner.slice('edge:'.length)) ?? 0;
      if (at === null || at === undefined || n === 0) {
        return [];
      }
      const text = `+${String(n)}`;
      return [{ request: { ...request, text, size: size(text) }, at, own: false }];
    });
    const inks = this.#inks;
    const emphasis = new Map<Id, Emphasis>(
      inView.names.map((n) => [
        n.owner,
        n.focused ? 'focused' : n.selected ? 'selected' : n.marked ? 'quiet' : null,
      ]),
    );
    const nameOf = ({ request, at }: { request: NameRequest; at: ScreenPoint }) => ({
      text: request.text,
      box: [at[0], at[1], request.size[0], request.size[1]] as ScreenRect,
      emphasis: emphasis.get(request.owner) ?? null,
    });
    const ownNames = written.filter(({ own }) => own).map(nameOf);
    const awayNames = [...written.filter(({ own }) => !own), ...countNames].map(nameOf);
    const layers: CompositionLayer[] = [];
    if (ownNames.length > 0) {
      const signature = JSON.stringify([ownNames, inks, font]);
      layers.push(
        Object.freeze({
          id: 'overlay:names',
          category: 'overlay',
          fragmentId: null,
          surfaceId: null,
          content: this.#keep('overlay:names', signature, () =>
            layer(null, (ctx) => {
              for (const name of ownNames) {
                plate(ctx, name, inks, font);
              }
            }),
          ),
        }),
      );
    }
    if (marks.length > 0) {
      const arrows = marks.map(({ at, toward }) => ({ at, toward }));
      const signature = JSON.stringify([arrows, awayNames, inks, font]);
      layers.push(
        Object.freeze({
          id: 'overlay:indicators',
          category: 'overlay',
          fragmentId: null,
          surfaceId: null,
          content: this.#keep('overlay:indicators', signature, () =>
            layer(null, (ctx) => {
              for (const { at, toward } of arrows) {
                const [x, y] = at;
                const [dx, dy] = toward;
                ctx.beginPath();
                ctx.moveTo(x + dx * 10, y + dy * 10);
                ctx.lineTo(x - dy * 6, y + dx * 6);
                ctx.lineTo(x + dy * 6, y - dx * 6);
                ctx.closePath();
                // Ringed in the ground ink: a mark at an edge a window reaches reads over it.
                ctx.lineJoin = 'round';
                ctx.lineWidth = INDICATOR.ring;
                ctx.strokeStyle = inks.ground;
                ctx.stroke();
                ctx.fillStyle = inks.frame;
                ctx.fill();
              }
              for (const name of awayNames) {
                plate(ctx, name, inks, font);
              }
            }),
          ),
        }),
      );
    }
    return layers;
  }

  /** How wide a frame's names are written in a font: the host's measure, else an offscreen canvas's. */
  #measure(): (text: string, font: string) => number {
    const given = this.#options.measureText;
    if (given !== undefined) {
      return given;
    }
    if (this.#measuring === null) {
      if (typeof OffscreenCanvas === 'undefined') {
        throw new SwfFailure(
          makeError(
            'UNSUPPORTED_CAPABILITY',
            'the geometry renderer measures names with an OffscreenCanvas, which this environment does not have: give it measureText',
          ),
        );
      }
      const made = new OffscreenCanvas(1, 1).getContext('2d');
      if (made === null) {
        throw new SwfFailure(
          makeError(
            'UNSUPPORTED_CAPABILITY',
            'an OffscreenCanvas here gives no 2D context to measure names with',
          ),
        );
      }
      this.#measuring = made;
    }
    const ctx = this.#measuring;
    // Setting a context's font parses it, which costs more than measuring a name: a frame's
    // names, all in one font, set it once. It is set afresh each frame, so a
    // font that has loaded since is measured as it now is.
    let current: string | null = null;
    return (text, font) => {
      if (font !== current) {
        ctx.font = font;
        current = font;
      }
      return ctx.measureText(text).width;
    };
  }

  /** The mark at the view's edge of each visible window the view does not show. */
  #edgeMarks(
    frame: RenderFrame,
    projection: Projection,
  ): { nodeId: Id; label: string; at: Vec2; toward: Vec2 }[] {
    const { scene, view } = frame;
    const shown = new Set(
      frame.planned.flatMap((p) => {
        const owner = scene.surfaces.get(p.fragment.surfaceId)?.ownerNodeId;
        return owner === undefined ? [] : [owner];
      }),
    );
    const marks: { nodeId: Id; label: string; at: Vec2; toward: Vec2 }[] = [];
    for (const surface of scene.surfaces.values()) {
      const nodeId = surface.ownerNodeId;
      if (shown.has(nodeId)) {
        continue;
      }
      shown.add(nodeId);
      const geometry = nodeFrameGeometry(scene, nodeId);
      if (geometry === undefined || effectiveState(scene.nodes, nodeId)?.visible !== true) {
        continue;
      }
      const centre: Vec3 = [geometry.world[12], geometry.world[13], geometry.world[14]];
      const mark = edgeMark(projection, view, centre);
      if (mark !== null) {
        marks.push({ nodeId, label: scene.nodes.get(nodeId)?.label ?? nodeId, ...mark });
      }
    }
    return marks;
  }
}

/** The edge a mark pointing this way stands at. */
function edgeOf([dx, dy]: Vec2): 'left' | 'right' | 'top' | 'bottom' {
  if (dx !== 0) {
    return dx < 0 ? 'left' : 'right';
  }
  return dy < 0 ? 'top' : 'bottom';
}

/**
 * The places for the name of a mark at the view's edge, best first: just inward of the mark,
 * then a line at a time along the edge, nearer places first, as far as the edge runs.
 */
function alongEdge(
  [x, y]: Vec2,
  toward: Vec2,
  w: number,
  h: number,
  view: { readonly width: number; readonly height: number },
): ScreenPoint[] {
  const edge = edgeOf(toward);
  const across = edge === 'left' || edge === 'right';
  const [x0, y0]: ScreenPoint =
    edge === 'left'
      ? [x + INDICATOR.inset, y - h / 2]
      : edge === 'right'
        ? [x - INDICATOR.inset - w, y - h / 2]
        : edge === 'top'
          ? [x - w / 2, y + INDICATOR.inset]
          : [x - w / 2, y - INDICATOR.inset - h];
  const step = across ? h : w + 2 * NAME.margin;
  const length = across ? view.height : view.width;
  const places: ScreenPoint[] = [[x0, y0]];
  for (let k = 1; k * step <= length; k += 1) {
    for (const sign of [-1, 1]) {
      places.push(across ? [x0, y0 + sign * k * step] : [x0 + sign * k * step, y0]);
    }
  }
  return places;
}

/** The places for the count of names an edge has no room for: at its far end, else its near end. */
function edgeEnds(
  edge: string,
  w: number,
  h: number,
  view: { readonly width: number; readonly height: number },
): ScreenPoint[] {
  const m = INDICATOR.inset;
  switch (edge) {
    case 'left':
      return [
        [m, view.height - h],
        [m, 0],
      ];
    case 'right':
      return [
        [view.width - m - w, view.height - h],
        [view.width - m - w, 0],
      ];
    case 'top':
      return [
        [view.width - w, m],
        [0, m],
      ];
    default:
      return [
        [view.width - w, view.height - m - h],
        [0, view.height - m - h],
      ];
  }
}

/**
 * How a window's name stands out: as the selected window's, the focused one's, quieter as a far
 * window's shown by its label alone, or not at all.
 */
type Emphasis = 'selected' | 'focused' | 'quiet' | null;

/** A name on its plate, in the ink of its window's state: text drawn on a canvas is only text. */
function plate(
  ctx: CanvasRenderingContext2D,
  {
    text: label,
    box: [x, y, w, h],
    emphasis,
  }: { text: string; box: ScreenRect; emphasis: Emphasis },
  inks: GeometryInks,
  font: string,
): void {
  ctx.fillStyle = inks.ground;
  ctx.fillRect(x, y, w, h);
  if (emphasis === 'selected' || emphasis === 'focused') {
    ctx.strokeStyle = emphasis === 'focused' ? inks.focused : inks.selected;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }
  ctx.fillStyle =
    emphasis === 'focused'
      ? inks.focused
      : emphasis === 'selected'
        ? inks.selected
        : emphasis === 'quiet'
          ? inks.frame
          : inks.text;
  ctx.font = font;
  ctx.textAlign = 'start';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + NAME.margin, y + h / 2);
}

/**
 * Where an out-of-view point's marker goes: the point placed on the image's plane as the panorama
 * places it (its heading and its height each as near the camera's as the room's wraps allow,
 * carried on past the view's edges), brought just inside the view (3% of its width in from the
 * left and right, 5% of its height in from the top and bottom); with the unit screen direction
 * from the marker towards the point. Null when the point is in view, or at the camera.
 */
function edgeMark(
  projection: Projection,
  view: ViewGeometry,
  point: Vec3,
): { at: Vec2; toward: Vec2 } | null {
  const c = view.camera;
  const d: Vec3 = [point[0] - c[12], point[1] - c[13], point[2] - c[14]];
  if (!(Math.hypot(...d) > 0)) {
    return null;
  }
  const [x, y] = projection.placeOffset(d, view);
  const marginX = view.width * 0.03;
  const marginY = view.height * 0.05;
  const at: Vec2 = [
    Math.max(marginX, Math.min(view.width - marginX, x)),
    Math.max(marginY, Math.min(view.height - marginY, y)),
  ];
  if (at[0] === x && at[1] === y) {
    return null;
  }
  const dx = Math.sign(x - at[0]);
  const dy = Math.sign(y - at[1]);
  const length = Math.hypot(dx, dy);
  return { at, toward: [dx / length, dy / length] };
}

/**
 * What a title bar writes, in the units of a card of scale 1: its name, and its attention mark's
 * sentence (null for none), the room shared between them as `titleBarShares` shares it and each cut
 * short to its share, with the widths they are written at (the mark's with its margins), which only
 * a bar with a mark reads. A bar too narrow for the mark's gap and margins writes the name alone.
 */
function barTexts(
  title: string,
  sentence: string | null,
  room: number,
  measure: (text: string) => number,
  measureMark: (text: string) => number,
): { name: string; nameWidth: number; mark: string | null; markWidth: number } {
  const frame = MARK.gap + 2 * MARK.margin;
  if (sentence === null || room <= frame) {
    return { name: fitted(title, room, measure), nameWidth: 0, mark: null, markWidth: 0 };
  }
  const shares = titleBarShares(room, measure(title), measureMark(sentence) + frame);
  const name = fitted(title, shares.name, measure);
  const mark = fitted(sentence, shares.mark - frame, measureMark);
  return {
    name,
    nameWidth: measure(name),
    mark,
    markWidth: measureMark(mark) + 2 * MARK.margin,
  };
}

/**
 * A text cut short to fit `width` pixels as `measure` measures it, ending in an ellipsis where it
 * was cut; empty when not even the ellipsis fits.
 */
function fitted(text: string, width: number, measure: (text: string) => number): string {
  if (measure(text) <= width) {
    return text;
  }
  for (let n = text.length - 1; n > 0; n -= 1) {
    const cut = `${text.slice(0, n).trimEnd()}…`;
    if (measure(cut) <= width) {
      return cut;
    }
  }
  return measure('…') <= width ? '…' : '';
}

/** A drawn layer stacked after `after` (null: above everything). */
function layer(after: string | null, draw: (ctx: CanvasRenderingContext2D) => void): GeometryLayer {
  return Object.freeze({ kind: GEOMETRY_LAYER, after, before: null, draw });
}

/** A drawn layer stacked right before the planned fragment `before`. */
function layerBefore(before: string, draw: (ctx: CanvasRenderingContext2D) => void): GeometryLayer {
  return Object.freeze({ kind: GEOMETRY_LAYER, after: null, before, draw });
}

const identities = new WeakMap<object, number>();
let nextIdentity = 1;

/** A number that stands for one object for as long as it lives. */
function identity(object: object): number {
  let id = identities.get(object);
  if (id === undefined) {
    id = nextIdentity++;
    identities.set(object, id);
  }
  return id;
}

function centreOf([x, y, w, h]: ScreenRect): Vec2 {
  return [x + w / 2, y + h / 2];
}

function shift([x, y, w, h]: ScreenRect, dy: number): ScreenRect {
  return [x, y + dy, w, h - dy];
}

/**
 * The buttons a host gives a window's title bar, checked: each with an ID no other of the window's
 * has, a label that is not blank, an icon that is a drawing (`iconDrawingIssue`) and, when it has
 * them, a badge that is one (`titleButtonBadgeIssue`) and a toggle's state that is one
 * (`titleButtonPressedIssue`).
 *
 * @throws Error naming the window, the button and what is wrong with it.
 */
function checkedButtons(nodeId: Id, buttons: readonly TitleBarButton[]): readonly TitleBarButton[] {
  const seen = new Set<string>();
  for (const [at, button] of buttons.entries()) {
    const which = `button ${String(at)} (${JSON.stringify(button.id)}) on the title bar of window "${nodeId}"`;
    if (typeof button.id !== 'string' || button.id === '' || seen.has(button.id)) {
      throw new Error(`${which}: its ID is not empty and no other button of the window's has it`);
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
  return buttons;
}

/**
 * An icon drawn in a square `side` pixels on a side at (`x`, `y`): its grid ({@link ICON_GRID})
 * scaled to the square, each part stroked in `ink` ({@link ICON_STROKE} grid units wide, round caps
 * and joins) and never filled, as the kit's icons are drawn.
 */
function drawIcon(
  ctx: CanvasRenderingContext2D,
  drawing: IconDrawing,
  x: number,
  y: number,
  side: number,
  ink: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  const unit = side / ICON_GRID;
  ctx.scale(unit, unit);
  ctx.strokeStyle = ink;
  ctx.lineWidth = ICON_STROKE;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const part of drawing) {
    if (part.kind === 'path') {
      ctx.stroke(new Path2D(part.d));
      continue;
    }
    ctx.beginPath();
    switch (part.kind) {
      case 'line':
        ctx.moveTo(part.x1, part.y1);
        ctx.lineTo(part.x2, part.y2);
        break;
      case 'circle':
        ctx.arc(part.cx, part.cy, part.r, 0, 2 * Math.PI);
        break;
      case 'ellipse':
        ctx.ellipse(part.cx, part.cy, part.rx, part.ry, 0, 0, 2 * Math.PI);
        break;
      case 'rect':
        ctx.roundRect(part.x, part.y, part.width, part.height, [{ x: part.rx, y: part.ry }]);
        break;
      case 'polyline':
      case 'polygon':
        part.points.forEach(([px, py], i) => {
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        if (part.kind === 'polygon') ctx.closePath();
        break;
    }
    ctx.stroke();
  }
  ctx.restore();
}

function clipTo(ctx: CanvasRenderingContext2D, [x, y, w, h]: ScreenRect): void {
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
}

/** The inks a host gives, checked: each a non-blank colour. */
function inksOf(inks: GeometryInks): GeometryInks {
  for (const name of [
    'frame',
    'selected',
    'focused',
    'text',
    'ground',
    'waiting',
    'alert',
  ] as const) {
    const ink: unknown = inks[name];
    if (typeof ink !== 'string' || ink.trim() === '') {
      throw new RangeError(`inks.${name} must be a canvas colour (got ${String(ink)})`);
    }
  }
  return inks;
}

/** A text at the top-left of the bounds, as text only. */
function text(
  ctx: CanvasRenderingContext2D,
  label: string,
  bounds: ScreenRect,
  colour: string,
): void {
  ctx.fillStyle = colour;
  ctx.font = '12px sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText(label, bounds[0] + 4, bounds[1] + 4, Math.max(0, bounds[2] - 8));
}
