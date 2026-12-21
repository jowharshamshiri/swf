import type { SceneCommand } from '@swf/core';
import { SwfFailure } from '@swf/core';
import { createSyntheticInput } from '@swf/interaction';
import type { FeaturePatch, Navigation, WindowAction, WindowsRemoved } from '@swf/navigation';
import {
  CAMERA_ID,
  CLOSE_BUTTON_ID,
  FOCUS_BUTTON_ID,
  NEXT_BUTTON_ID,
  PRESS_COMMAND_ID,
  PREVIOUS_BUTTON_ID,
  VIEWPORT_ID,
  createNavigation,
} from '@swf/navigation';
import type { ProjectedFragment, TitleButtonBadge } from '@swf/presentation';
import { TITLE_BAR_HEIGHT, titleButtonsOf, viewGeometryOf } from '@swf/presentation';
import { projectorOf, torus } from '@swf/projections';
import type { SurfaceAdapter, SurfaceCapabilities } from '@swf/surfaces';
import { ADAPTER_API_VERSION } from '@swf/surfaces';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * The buttons on a window's title bar: the host's actions on the window, then navigation's own
 * focus (with previous and next on the window in focus) and close, each pressed by a tap on it or
 * by the command that presses it.
 */

const CAPABILITIES: SurfaceCapabilities = Object.freeze({
  attachStrategy: 'native-dom',
  nativeInteraction: 'full',
  uvAddressing: true,
  transformFidelity: 'approximate',
  transparency: false,
  clipping: true,
  cursorMapping: true,
  resize: 'spatial',
  viewportSharing: 'shared',
  safeDetach: true,
  rebinding: true,
  placeholder: false,
  snapshotHooks: false,
  takeover: true,
});

/** An adapter that knows no document: the view holds windows alone. */
const NOTHING: SurfaceAdapter<never> = {
  id: 'host.nothing/1',
  apiVersion: ADAPTER_API_VERSION,
  declaredCapabilities: CAPABILITIES,
  resolve: () => Promise.resolve(null),
  capabilities: () => CAPABILITIES,
  attach: () => undefined,
  update: () => undefined,
  detach: () => undefined,
};

const CLOSE_WORDS = 'Remove from the workspace';

const started: Navigation[] = [];

afterEach(async () => {
  for (const navigation of started.splice(0)) {
    const root = navigation.root;
    await navigation.dispose();
    root.remove();
  }
});

/**
 * A window `distance` units from the camera along the floor, `heading` radians to the right,
 * `bounds` units across and up, its view a little inside it.
 */
function windowAt(
  id: string,
  label: string,
  heading: number,
  distance = 3,
  bounds: readonly [number, number] = [1.6, 0.9],
): SceneCommand[] {
  return [
    {
      type: 'node.create',
      node: {
        id,
        kind: 'window',
        label,
        bounds: [bounds[0], bounds[1], 0.01],
        transform: {
          position: [distance * Math.sin(heading), 0, -distance * Math.cos(heading)],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
    },
    {
      type: 'surface.attach',
      surface: {
        id: `${id}-view`,
        ownerNodeId: id,
        bindingKey: `key-${id}`,
        adapterTypeId: NOTHING.id,
        bounds: [bounds[0] - 0.2, bounds[1] - 0.2, 0.01],
        interaction: 'content',
      },
    },
  ];
}

/** What a test starts navigation with: the host's reading, and the scene in place of two windows. */
interface Setup {
  /** The reading distance navigation is given, if any. */
  readonly readingDistance?: number;
  /** The reading field of view navigation is given, if any. */
  readonly readingFieldOfView?: number;
  /** The capabilities' settings navigation starts with, if not its own. */
  readonly features?: FeaturePatch;
  /** The scene's first transaction, in place of the world of 10 by 5 and the two windows. */
  readonly scene?: readonly SceneCommand[];
  /** The jolt's badge, read at every frame as the host's actions are; none when not given. */
  readonly badge?: () => TitleButtonBadge | null;
  /** The jolt as a toggle, its state read at every frame; no toggle when not given. */
  readonly pressed?: () => unknown;
}

/**
 * Navigation in an 800 × 400 element, its world the element's size (10 by 5 world units of 80 px,
 * the whole circle across), with two windows ahead of the camera, or what `setup` puts there; the
 * host gives `ahead` and `far` one action, `jolt`, which counts its presses.
 */
async function start(setup: Setup = {}): Promise<{ navigation: Navigation; jolts: () => number }> {
  const element = document.createElement('div');
  element.style.cssText = 'position: absolute; left: 0; top: 0; width: 800px; height: 400px;';
  document.body.append(element);
  let jolts = 0;
  const jolt: WindowAction = {
    id: 'jolt',
    label: 'Jolt',
    icon: [
      {
        kind: 'polygon',
        points: [
          [13, 2],
          [3, 14],
          [12, 14],
          [11, 22],
        ],
      },
    ],
    run: () => {
      jolts += 1;
    },
  };
  const navigation = await createNavigation({
    root: element,
    id: 'title-buttons',
    adapters: [NOTHING],
    groupRoot: null,
    windows: {
      partOfKey: 'host.partOf',
      searchKeys: [],
      category: () => null,
      titleBar: () => null,
      arrangeKey: (node) => node.id,
      newWindowFor: () => ({ tags: [], metadata: {} }),
      actions: (node) => {
        if (node.id !== 'ahead' && node.id !== 'far') {
          return [];
        }
        const badge = setup.badge?.() ?? null;
        const toggled =
          setup.pressed === undefined
            ? jolt
            : ({ ...jolt, pressed: setup.pressed() } as unknown as WindowAction);
        return [badge === null ? toggled : { ...toggled, badge }];
      },
    },
    ...(setup.readingDistance === undefined ? {} : { readingDistance: setup.readingDistance }),
    ...(setup.readingFieldOfView === undefined
      ? {}
      : { readingFieldOfView: setup.readingFieldOfView }),
    ...(setup.features === undefined ? {} : { features: setup.features }),
    backend: 'dom',
    chrome: {
      frame: '--frame',
      selected: '--selected',
      focused: '--focused',
      text: '--text',
      ground: '--ground',
      waiting: '--waiting',
      alert: '--alert',
    },
    words: {
      role: 'workspace',
      label: 'The workspace',
      keys: 'Arrows turn the view',
      close: CLOSE_WORDS,
      focus: 'Focus',
      leaveFocus: 'Back to the room',
      next: 'Next window',
      previous: 'Previous window',
      standIn: (reason) => `Not shown: ${reason}`,
    },
    icons: {
      close: [
        { kind: 'path', d: 'M18 6 6 18' },
        { kind: 'path', d: 'm6 6 12 12' },
      ],
      focus: [{ kind: 'path', d: 'M4 4h16v16H4z' }],
      leaveFocus: [{ kind: 'path', d: 'M8 8h8v8H8z' }],
      next: [{ kind: 'path', d: 'm9 6 6 6-6 6' }],
      previous: [{ kind: 'path', d: 'm15 6-6 6 6 6' }],
    },
  });
  started.push(navigation);
  const opened = navigation.workspace.transaction(
    setup.scene === undefined
      ? [
          { type: 'world.set', width: 10, height: 5 },
          ...windowAt('ahead', 'Ahead', 0, 3, [2.4, 1.35]),
          ...windowAt('beside', 'Beside', 1.2, 3, [2.4, 1.35]),
        ]
      : [...setup.scene],
    { source: 'system' },
  );
  expect(opened.status).toBe('committed');
  return { navigation, jolts: () => jolts };
}

/** Where window `id`'s own card is drawn in the view, as the view projects it. */
function ownCard(navigation: Navigation, id: string): ProjectedFragment {
  const state = navigation.workspace.getState();
  const view = viewGeometryOf(state, VIEWPORT_ID);
  const own = projectorOf(torus)
    .project(
      state,
      view,
      (surfaceId) => navigation.workspace.surfaceGeometry(surfaceId),
      navigation.viewport.representation(),
    )
    .find((f) => f.nativeOwner && state.surfaces.get(f.surfaceId)?.ownerNodeId === id);
  if (own === undefined) {
    throw new Error(`${id} is not drawn in the view`);
  }
  return own;
}

/** The middle of button `at` of the `count` on a window's title bar, in the view's pixels. */
function buttonPoint(
  navigation: Navigation,
  id: string,
  at: number,
  count: number,
): [number, number] {
  const place = titleButtonsOf(ownCard(navigation, id), count)[at] ?? null;
  if (place === null) {
    throw new Error(`${id} shows no button ${String(at)} of ${String(count)}`);
  }
  return [place[0] + place[2] / 2, place[1] + place[3] / 2];
}

describe('the buttons on a window’s title bar', () => {
  it('puts the host’s actions before navigation’s focus and close, and a tap on each presses it alone', async () => {
    const { navigation, jolts } = await start();
    await navigation.viewport.update();
    const input = createSyntheticInput({ id: 'test.taps/1' });
    navigation.router.registerInputAdapter(input);
    const removed: WindowsRemoved[] = [];
    navigation.onRemoved((r) => removed.push(r));
    const tap = ([x, y]: [number, number]) => {
      input.pointer('down', VIEWPORT_ID, x, y);
      return input.pointer('up', VIEWPORT_ID, x, y);
    };
    // `ahead` has the host's jolt, then focus and the close; `beside` focus and the close.
    expect(
      navigation.router.pick(VIEWPORT_ID, ...buttonPoint(navigation, 'ahead', 0, 3)),
    ).toMatchObject({
      region: 'title-button',
      target: { nodeId: 'ahead', button: 'jolt' },
    });
    expect(
      navigation.router.pick(VIEWPORT_ID, ...buttonPoint(navigation, 'beside', 0, 2)),
    ).toMatchObject({
      region: 'title-button',
      target: { nodeId: 'beside', button: FOCUS_BUTTON_ID },
    });
    expect(
      navigation.router.pick(VIEWPORT_ID, ...buttonPoint(navigation, 'beside', 1, 2)),
    ).toMatchObject({
      region: 'title-button',
      target: { nodeId: 'beside', button: CLOSE_BUTTON_ID },
    });
    // The jolt: the host's action runs, and nothing in the scene changes, the window not selected.
    const before = navigation.workspace.getState().revision;
    expect(tap(buttonPoint(navigation, 'ahead', 0, 3)).operation).toMatchObject({
      name: PRESS_COMMAND_ID,
      outcome: { outcome: 'unchanged' },
    });
    expect(jolts()).toBe(1);
    expect(navigation.workspace.getState().revision).toBe(before);
    expect(navigation.workspace.getState().nodes.has('ahead')).toBe(true);
    // The close: the window leaves the workspace, as one undoable change, said to who listens.
    expect(tap(buttonPoint(navigation, 'ahead', 2, 3)).operation).toMatchObject({
      name: PRESS_COMMAND_ID,
      outcome: { outcome: 'committed' },
    });
    expect(navigation.workspace.getState().nodes.has('ahead')).toBe(false);
    expect(navigation.workspace.getState().nodes.has('beside')).toBe(true);
    expect(removed).toEqual([
      {
        ids: ['ahead'],
        labels: ['Ahead'],
        transactionId: navigation.workspace.history().at(-1)?.transactionId,
      },
    ]);
    expect(jolts()).toBe(1);
    expect(navigation.workspace.undo().status).toBe('committed');
    expect(navigation.workspace.getState().nodes.has('ahead')).toBe(true);
  });

  it('presses a button by its command too, and refuses one a window’s bar does not have, naming the argument', async () => {
    const { navigation, jolts } = await start();
    const input = createSyntheticInput({ id: 'test.commands/1' });
    navigation.router.registerInputAdapter(input);
    const press = (args: Record<string, string>) => input.command(PRESS_COMMAND_ID, args);
    expect(press({ nodeId: 'ahead', button: 'jolt' }).operation?.outcome).toMatchObject({
      status: 'unchanged',
    });
    expect(jolts()).toBe(1);
    const refusal = (args: Record<string, string>) => {
      try {
        press(args);
      } catch (error) {
        if (error instanceof SwfFailure) {
          return error.error.path;
        }
        throw error;
      }
      return null;
    };
    // `beside` has no jolt: the host gives it none.
    expect(refusal({ nodeId: 'beside', button: 'jolt' })).toBe('args.button');
    expect(refusal({ nodeId: 'nowhere', button: CLOSE_BUTTON_ID })).toBe('args.nodeId');
    expect(refusal({ nodeId: 'ahead' })).toBe('args.button');
    expect(refusal({ nodeId: 'ahead', button: 'jolt', extra: 'x' })).toBe('args.extra');
    expect(jolts()).toBe(1);
    expect(press({ nodeId: 'beside', button: CLOSE_BUTTON_ID }).operation?.outcome).toMatchObject({
      status: 'committed',
    });
    expect(navigation.workspace.getState().nodes.has('beside')).toBe(false);
  });

  it('says what a hovered button does as the view’s tooltip, and nothing once the pointer leaves it', async () => {
    const { navigation } = await start();
    await navigation.viewport.update();
    const input = createSyntheticInput({ id: 'test.hover/1' });
    navigation.router.registerInputAdapter(input);
    input.pointer('move', VIEWPORT_ID, ...buttonPoint(navigation, 'ahead', 2, 3));
    expect(navigation.root.getAttribute('title')).toBe(CLOSE_WORDS);
    input.pointer('move', VIEWPORT_ID, ...buttonPoint(navigation, 'ahead', 1, 3));
    expect(navigation.root.getAttribute('title')).toBe('Focus');
    input.pointer('move', VIEWPORT_ID, ...buttonPoint(navigation, 'ahead', 0, 3));
    expect(navigation.root.getAttribute('title')).toBe('Jolt');
    input.pointer('move', VIEWPORT_ID, 400, 395);
    expect(navigation.root.hasAttribute('title')).toBe(false);
  });

  it('refuses a close with no words or no drawing, naming the option', async () => {
    const element = document.createElement('div');
    document.body.append(element);
    const options = {
      root: element,
      id: 'refused',
      adapters: [NOTHING],
      groupRoot: null,
      windows: {
        partOfKey: 'host.partOf',
        searchKeys: [],
        category: () => null,
        titleBar: () => null,
        arrangeKey: () => '',
        newWindowFor: () => ({ tags: [], metadata: {} }),
      },
      backend: 'dom' as const,
      chrome: {
        frame: '--a',
        selected: '--a',
        focused: '--a',
        text: '--a',
        ground: '--a',
        waiting: '--a',
        alert: '--a',
      },
      words: {
        role: 'r',
        label: 'l',
        keys: 'k',
        close: 'Close',
        focus: 'Focus',
        leaveFocus: 'Back',
        next: 'Next',
        previous: 'Previous',
        standIn: () => 's',
      },
      icons: {
        close: [{ kind: 'path' as const, d: 'M1 1 2 2' }],
        focus: [{ kind: 'path' as const, d: 'M1 1 2 2' }],
        leaveFocus: [{ kind: 'path' as const, d: 'M1 1 2 2' }],
        next: [{ kind: 'path' as const, d: 'M1 1 2 2' }],
        previous: [{ kind: 'path' as const, d: 'M1 1 2 2' }],
      },
    };
    await expect(
      createNavigation({ ...options, words: { ...options.words, close: ' ' } }),
    ).rejects.toThrow('words.close');
    await expect(
      createNavigation({ ...options, icons: { ...options.icons, close: [] } }),
    ).rejects.toThrow('icons.close');
    await expect(
      createNavigation({ ...options, words: { ...options.words, next: '' } }),
    ).rejects.toThrow('words.next');
    await expect(
      createNavigation({ ...options, icons: { ...options.icons, leaveFocus: [] } }),
    ).rejects.toThrow('icons.leaveFocus');
    element.remove();
  });
});

describe('a badge on a title bar’s button', () => {
  it('draws a waiting or alert button as that attention mark, on its tone’s ink in the ground ink, counts two or more in a pill of the icon’s ink at its top right corner, and one by its tone alone', async () => {
    let badge: TitleButtonBadge | null = { count: 3, tone: 'alert' };
    const { navigation } = await start({ badge: () => badge });
    navigation.root.style.setProperty('--alert', 'rgb(185, 28, 28)');
    navigation.root.style.setProperty('--waiting', 'rgb(146, 64, 14)');
    navigation.root.style.setProperty('--ground', 'rgb(250, 250, 250)');
    navigation.root.style.setProperty('--text', 'rgb(20, 20, 20)');
    await navigation.viewport.update();
    const button = () => {
      const found = navigation.root.querySelector<HTMLElement>(
        '[data-swf-title-bar="ahead"] [data-swf-title-button="jolt"]',
      );
      if (found === null) {
        throw new Error('ahead shows no jolt');
      }
      return found;
    };
    expect(button().getAttribute('data-swf-title-button-tone')).toBe('alert');
    expect(getComputedStyle(button()).backgroundColor).toBe('rgb(185, 28, 28)');
    expect(getComputedStyle(button()).color).toBe('rgb(250, 250, 250)');
    const pill = button().querySelector<HTMLElement>('[data-swf-title-button-count]');
    const figures = pill?.firstElementChild ?? null;
    if (pill === null || figures === null) {
      throw new Error('the jolt counts nothing');
    }
    expect(pill.getAttribute('data-swf-title-button-count')).toBe('3');
    expect(pill.textContent).toBe('3');
    expect(pill.getAttribute('aria-hidden'), 'the label says the count').toBe('true');
    expect(getComputedStyle(pill).backgroundColor).toBe('rgb(250, 250, 250)');
    expect(getComputedStyle(figures).color).toBe('rgb(185, 28, 28)');
    // At the button's top right corner, inside it.
    const at = button().getBoundingClientRect();
    const corner = pill.getBoundingClientRect();
    expect(corner.right).toBeCloseTo(at.right, 0);
    expect(corner.top).toBeCloseTo(at.top, 0);
    expect(corner.width).toBeGreaterThanOrEqual(corner.height);
    // The button on the bar without a badge is drawn in the bar's name's ink, as before.
    const close = navigation.root.querySelector<HTMLElement>(
      `[data-swf-title-bar="ahead"] [data-swf-title-button="${CLOSE_BUTTON_ID}"]`,
    );
    expect(close?.hasAttribute('data-swf-title-button-tone')).toBe(false);
    expect(close?.querySelector('[data-swf-title-button-count]')).toBeNull();

    // One left, waiting: the tone alone, no count.
    badge = { count: 1, tone: 'waiting' };
    navigation.viewport.invalidate();
    await navigation.viewport.update();
    expect(button().getAttribute('data-swf-title-button-tone')).toBe('waiting');
    expect(getComputedStyle(button()).backgroundColor).toBe('rgb(146, 64, 14)');
    expect(getComputedStyle(button()).color).toBe('rgb(250, 250, 250)');
    expect(button().querySelector('[data-swf-title-button-count]')).toBeNull();

    // None: drawn as every other button.
    badge = null;
    navigation.viewport.invalidate();
    await navigation.viewport.update();
    expect(button().hasAttribute('data-swf-title-button-tone')).toBe(false);
    expect(getComputedStyle(button()).color).toBe('rgb(20, 20, 20)');
    expect(getComputedStyle(button()).backgroundColor).toBe('rgba(0, 0, 0, 0)');
  });

  it('refuses a badge it cannot draw, naming the window, the button and the field', async () => {
    const { navigation } = await start({ badge: () => ({ count: 0, tone: 'alert' }) });
    await expect(navigation.viewport.update()).rejects.toThrow(
      'button 0 ("jolt") on the title bar of window "ahead": its badge.count: a whole number, at least 1 (got 0)',
    );
  });
});

describe('a toggle on a title bar', () => {
  it('marks its state, and draws it on grounded faintly in its icon’s ink and outlined in it, off as every other button, following each frame’s state', async () => {
    let pressed = true;
    const { navigation } = await start({ pressed: () => pressed });
    navigation.root.style.setProperty('--text', 'rgb(20, 20, 20)');
    await navigation.viewport.update();
    const button = () => {
      const found = navigation.root.querySelector<HTMLElement>(
        '[data-swf-title-bar="ahead"] [data-swf-title-button="jolt"]',
      );
      if (found === null) {
        throw new Error('ahead shows no jolt');
      }
      return found;
    };
    expect(button().getAttribute('data-swf-title-button-pressed')).toBe('true');
    const on = getComputedStyle(button());
    expect(on.color).toBe('rgb(20, 20, 20)');
    expect(on.backgroundColor, 'grounded in its icon’s ink, faint').toMatch(
      /^(color\(srgb 0\.0784\d* 0\.0784\d* 0\.0784\d* \/ 0\.32\)|rgba\(20, 20, 20, 0\.32\))$/,
    );
    expect(on.boxShadow, 'outlined in its icon’s ink').toMatch(
      /^rgb\(20, 20, 20\) 0px 0px 0px [\d.]+px inset$/,
    );

    // Off: marked so, and drawn as every other button.
    pressed = false;
    navigation.viewport.invalidate();
    await navigation.viewport.update();
    expect(button().getAttribute('data-swf-title-button-pressed')).toBe('false');
    expect(getComputedStyle(button()).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(getComputedStyle(button()).boxShadow).toBe('none');
    // A button that is no toggle carries no state.
    const close = navigation.root.querySelector<HTMLElement>(
      `[data-swf-title-bar="ahead"] [data-swf-title-button="${CLOSE_BUTTON_ID}"]`,
    );
    expect(close?.hasAttribute('data-swf-title-button-pressed')).toBe(false);
  });

  it('refuses a toggle whose state is neither on nor off, naming the window, the button and the field', async () => {
    const { navigation } = await start({ pressed: () => 'yes' });
    await expect(navigation.viewport.update()).rejects.toThrow(
      'button 0 ("jolt") on the title bar of window "ahead": its pressed: true or false (got "yes")',
    );
  });
});

describe('focus, from a window’s title bar', () => {
  it('gives the window the whole view, steps through those at its distance, wrapping, and gives the room back exactly', async () => {
    // Two windows 3 units out, left and right, and one 6 units out between them.
    const { navigation } = await start({
      scene: [
        { type: 'world.set', width: 10, height: 5 },
        ...windowAt('left', 'Left', -0.6, 3, [2.4, 1.35]),
        ...windowAt('right', 'Right', 0.6, 3, [2.4, 1.35]),
        ...windowAt('far', 'Far', 0, 6, [2.4, 1.35]),
      ],
    });
    await navigation.viewport.update();
    const input = createSyntheticInput({ id: 'test.focus/1' });
    navigation.router.registerInputAdapter(input);
    const tap = ([x, y]: [number, number]) => {
      input.pointer('down', VIEWPORT_ID, x, y);
      return input.pointer('up', VIEWPORT_ID, x, y);
    };
    const room = () => {
      const state = navigation.workspace.getState();
      return {
        camera: state.cameras.get(CAMERA_ID),
        projection: state.viewports.get(VIEWPORT_ID)?.projection,
        nodes: [...state.nodes.values()],
      };
    };
    const before = room();
    const inFocus = () => navigation.workspace.getState().viewports.get(VIEWPORT_ID)?.maximized;
    const drawn = () => {
      const state = navigation.workspace.getState();
      return projectorOf(torus)
        .project(
          state,
          viewGeometryOf(state, VIEWPORT_ID),
          (surfaceId) => navigation.workspace.surfaceGeometry(surfaceId),
          navigation.viewport.representation(),
        )
        .map((f) => state.surfaces.get(f.surfaceId)?.ownerNodeId);
    };
    expect(drawn().sort()).toEqual(['far', 'left', 'right']);

    // Focus, the first of its two buttons: the window alone, over the whole view under its bar.
    expect(
      navigation.router.pick(VIEWPORT_ID, ...buttonPoint(navigation, 'left', 0, 2)),
    ).toMatchObject({
      region: 'title-button',
      target: { nodeId: 'left', button: FOCUS_BUTTON_ID },
    });
    expect(tap(buttonPoint(navigation, 'left', 0, 2)).operation?.outcome).toMatchObject({
      outcome: 'committed',
    });
    await navigation.viewport.update();
    expect(inFocus()).toBe('left');
    expect(navigation.status().focused).toBe('left');
    expect(drawn()).toEqual(['left']);
    expect(ownCard(navigation, 'left').card).toEqual([
      0,
      TITLE_BAR_HEIGHT,
      800,
      400 - TITLE_BAR_HEIGHT,
    ]);
    // Its content is laid out at the view's size, not drawn larger: at scale 1, its view 2.2 of the
    // window's 2.4 across.
    expect(ownCard(navigation, 'left').scale).toBe(1);
    expect(ownCard(navigation, 'left').bounds[2]).toBeCloseTo((800 * 2.2) / 2.4, 6);
    expect(navigation.workspace.getState().selection).toEqual(['left']);

    // On the window in focus: previous, next, focus (now back to the room) and the close.
    const buttons = (id: string) =>
      [0, 1, 2, 3].map((at) => {
        const picked = navigation.router.pick(VIEWPORT_ID, ...buttonPoint(navigation, id, at, 4));
        return picked.kind === 'hit' ? picked.target : null;
      });
    expect(buttons('left')).toMatchObject([
      { button: PREVIOUS_BUTTON_ID },
      { button: NEXT_BUTTON_ID },
      { button: FOCUS_BUTTON_ID },
      { button: CLOSE_BUTTON_ID },
    ]);
    // Next goes to the other window at its distance, never the far one, and wraps.
    tap(buttonPoint(navigation, 'left', 1, 4));
    expect(inFocus()).toBe('right');
    tap(buttonPoint(navigation, 'right', 1, 4));
    expect(inFocus()).toBe('left');
    tap(buttonPoint(navigation, 'left', 0, 4));
    expect(inFocus()).toBe('right');
    expect(navigation.view.focusRound()).toEqual(['left', 'right']);
    // The arrows step the focus too; the keys that turn the camera or move a window do nothing.
    input.key('ArrowRight', { viewportId: VIEWPORT_ID });
    expect(inFocus()).toBe('left');
    input.key('ArrowLeft', { viewportId: VIEWPORT_ID });
    expect(inFocus()).toBe('right');
    input.key('ArrowLeft', { viewportId: VIEWPORT_ID, modifiers: { alt: true } });
    input.key('ArrowUp', { viewportId: VIEWPORT_ID, modifiers: { alt: true } });
    input.key('PageUp', { viewportId: VIEWPORT_ID });
    input.key('n', { viewportId: VIEWPORT_ID });
    expect(inFocus()).toBe('right');
    // A drag on the focused window's bar moves nothing.
    const bar = ownCard(navigation, 'right').card;
    input.pointer('down', VIEWPORT_ID, bar[0] + 40, bar[1] - TITLE_BAR_HEIGHT / 2);
    input.pointer('move', VIEWPORT_ID, bar[0] + 240, bar[1] + 120);
    input.pointer('up', VIEWPORT_ID, bar[0] + 240, bar[1] + 120);
    // The room did not move while a window was in focus.
    expect(room()).toEqual(before);

    // The same button, in the same place, gives the room back exactly as it was.
    tap(buttonPoint(navigation, 'right', 2, 4));
    await navigation.viewport.update();
    expect(inFocus()).toBeNull();
    expect(room()).toEqual(before);
    expect(drawn().sort()).toEqual(['far', 'left', 'right']);

    // Alone at its distance, the far window has no other to go to.
    expect(navigation.view.focus('far').status).toBe('committed');
    expect(() => navigation.view.stepFocus('next')).toThrow(
      /no other window stands at the distance/,
    );
    expect(navigation.view.leaveFocus().status).toBe('committed');
    expect(room()).toEqual(before);
  });

  it('leaves the focus when the window in focus is closed, and offers no focus while it is off', async () => {
    const { navigation } = await start();
    expect(navigation.view.focus('beside').status).toBe('committed');
    expect(navigation.removeWindows(['beside']).status).toBe('committed');
    expect(navigation.view.inFocus()).toBeNull();
    expect(navigation.view.focus('ahead').status).toBe('committed');
    navigation.policies.configure({ enabled: { focus: false } });
    expect(navigation.view.inFocus()).toBeNull();
    await navigation.viewport.update();
    // `ahead` has the host's jolt and the close alone.
    expect(
      navigation.router.pick(VIEWPORT_ID, ...buttonPoint(navigation, 'ahead', 1, 2)),
    ).toMatchObject({ target: { nodeId: 'ahead', button: CLOSE_BUTTON_ID } });
  });
});

/**
 * A window's title bar however far off its window is drawn: the room's reading (a window 3.8 units
 * out drawn at its own size at a field of view 85 degrees across, semantic depth off), one window
 * 8 by 5.5 units, as wsb opens its windows, with a title longer than its bar.
 */
describe('a window’s title bar seen far off or zoomed out', () => {
  /** The room's reading, and its semantic depth off: every window is drawn whole however far. */
  const READING = {
    readingDistance: 3.8,
    readingFieldOfView: 85,
    features: { enabled: { depth: false, composition: false } },
  } as const;
  const LONG =
    'A window whose title is longer than its title bar can ever hold, however near it is';
  /** The declared least size of a title bar on screen: its name's text, and the bar and buttons. */
  const LEAST = { text: 11, bar: 22 } as const;

  /** Navigation with the room's reading, the window `distance` out, the view `degrees` across. */
  async function far(distance: number, degrees: number) {
    const started = await start({
      ...READING,
      scene: [
        { type: 'world.set', width: 40, height: 20 },
        ...windowAt('far', LONG, 0, distance, [8, 5.5]),
      ],
    });
    expect(started.navigation.view.fieldOfView(degrees).status).not.toBe('rejected');
    await started.navigation.viewport.update();
    return started;
  }

  /** The window's bar, its name and its buttons shown, as the page draws them, in the view's pixels. */
  function drawn(navigation: Navigation) {
    const bar = navigation.root.querySelector<HTMLElement>('[data-swf-title-bar="far"]');
    const name = bar?.querySelector<HTMLElement>('[data-swf-title-name]') ?? null;
    if (bar === null || name === null) {
      throw new Error('the far window has no title bar or no name on it');
    }
    const origin = navigation.root.getBoundingClientRect();
    const box = (element: Element) => {
      const r = element.getBoundingClientRect();
      return { x: r.left - origin.left, y: r.top - origin.top, width: r.width, height: r.height };
    };
    const buttons = [...bar.querySelectorAll<HTMLElement>('[data-swf-title-button]')]
      .filter((button) => getComputedStyle(button).display !== 'none')
      .map((button) => ({ id: button.getAttribute('data-swf-title-button'), ...box(button) }));
    return {
      bar: box(bar),
      name: getComputedStyle(name).display === 'none' ? null : getComputedStyle(name),
      buttons,
    };
  }

  it('never writes its name or draws its bar and buttons smaller than their least size on screen, at any distance or zoom', async () => {
    // Near, far, zoomed out, and far and zoomed out: the card drawn at 1, 0.38, 0.27 and 0.11.
    for (const [distance, degrees, scale] of [
      [3.8, 85, 1],
      [10, 85, 0.38],
      [6, 200, 0.27],
      [8, 360, 0.11],
    ] as const) {
      const { navigation } = await far(distance, degrees);
      const card = ownCard(navigation, 'far');
      expect(card.scale).toBeCloseTo(scale, 2);
      const seen = drawn(navigation);
      const where = `the window ${String(distance)} out in a view ${String(degrees)}° across`;
      expect(seen.name, where).not.toBeNull();
      expect(Number.parseFloat(seen.name?.fontSize ?? '0'), where).toBeGreaterThanOrEqual(
        LEAST.text,
      );
      expect(seen.bar.height, where).toBeGreaterThanOrEqual(LEAST.bar);
      expect(seen.buttons.length, where).toBeGreaterThan(0);
      for (const button of seen.buttons) {
        expect(button.width, where).toBeGreaterThanOrEqual(LEAST.bar);
        expect(button.height, where).toBeGreaterThanOrEqual(LEAST.bar);
      }
      // The bar's top stays where the card's scale puts it: kept at its least, it lies over the
      // top of the card, never over the window above it, and covers no more than half the window.
      const top = card.card[1] - 24 * card.scale;
      expect(seen.bar.y, where).toBeCloseTo(top, 0);
      expect(seen.bar.height, where).toBeLessThanOrEqual((card.card[3] + 24 * card.scale) / 2 + 1);
      await navigation.dispose();
      navigation.root.remove();
      started.splice(started.indexOf(navigation), 1);
    }
  });

  it('draws a near window’s bar as before: the card’s own scale, 24 pixels high, its name 12', async () => {
    const { navigation } = await far(3.8, 85);
    const card = ownCard(navigation, 'far');
    const seen = drawn(navigation);
    expect(seen.bar).toEqual({
      x: expect.closeTo(card.card[0], 0) as number,
      y: expect.closeTo(card.card[1] - 24, 0) as number,
      width: expect.closeTo(card.card[2], 0) as number,
      height: expect.closeTo(24, 1) as number,
    });
    expect(seen.name?.fontSize).toBe('12px');
    expect(seen.buttons.map((button) => [button.id, button.width, button.height])).toEqual([
      ['jolt', 24, 24],
      [FOCUS_BUTTON_ID, 24, 24],
      [CLOSE_BUTTON_ID, 24, 24],
    ]);
  });

  it('presses each button at the size it is shown, where the page draws it, far off', async () => {
    const { navigation, jolts } = await far(10, 85);
    expect(ownCard(navigation, 'far').scale).toBeLessThan(LEAST.text / 12);
    const input = createSyntheticInput({ id: 'test.far-taps/1' });
    navigation.router.registerInputAdapter(input);
    const removed: WindowsRemoved[] = [];
    navigation.onRemoved((r) => removed.push(r));
    const seen = drawn(navigation);
    expect(seen.buttons.map((button) => button.id)).toEqual([
      'jolt',
      FOCUS_BUTTON_ID,
      CLOSE_BUTTON_ID,
    ]);
    const middle = (button: (typeof seen.buttons)[number]): [number, number] => [
      button.x + button.width / 2,
      button.y + button.height / 2,
    ];
    const [jolt, , close] = seen.buttons as [
      (typeof seen.buttons)[number],
      (typeof seen.buttons)[number],
      (typeof seen.buttons)[number],
    ];
    // Near each button's edge too, inside what the page draws: the press is the button's.
    for (const [x, y] of [middle(jolt), [jolt.x + 2, jolt.y + 2] as [number, number]]) {
      expect(navigation.router.pick(VIEWPORT_ID, x, y)).toMatchObject({
        region: 'title-button',
        target: { nodeId: 'far', button: 'jolt' },
      });
    }
    input.pointer('down', VIEWPORT_ID, ...middle(jolt));
    input.pointer('up', VIEWPORT_ID, ...middle(jolt));
    expect(jolts()).toBe(1);
    input.pointer('down', VIEWPORT_ID, ...middle(close));
    input.pointer('up', VIEWPORT_ID, ...middle(close));
    expect(navigation.workspace.getState().nodes.has('far')).toBe(false);
    expect(removed.map((r) => r.ids)).toEqual([['far']]);
  });

  it('cuts a title too long for its bar short with an ellipsis, and says it whole as the bar’s tooltip', async () => {
    const { navigation } = await far(10, 85);
    const seen = drawn(navigation);
    const name = navigation.root.querySelector<HTMLElement>(
      '[data-swf-title-bar="far"] [data-swf-title-name]',
    );
    expect(seen.name?.textOverflow).toBe('ellipsis');
    expect(name?.textContent).toBe(LONG);
    // Cut short: the name's text is wider than the room it is given.
    expect(name !== null && name.scrollWidth > name.clientWidth).toBe(true);
    const input = createSyntheticInput({ id: 'test.far-hover/1' });
    navigation.router.registerInputAdapter(input);
    // Along the bar, clear of the resize band's corner and of the buttons.
    input.pointer('move', VIEWPORT_ID, seen.bar.x + 40, seen.bar.y + seen.bar.height / 2);
    expect(navigation.root.getAttribute('title')).toBe(LONG);
    // A button keeps saying what it does; off the window, nothing is said.
    const close = seen.buttons.at(-1);
    if (close === undefined) {
      throw new Error('the far window shows no close');
    }
    input.pointer('move', VIEWPORT_ID, close.x + close.width / 2, close.y + close.height / 2);
    expect(navigation.root.getAttribute('title')).toBe(CLOSE_WORDS);
    input.pointer('move', VIEWPORT_ID, 400, 395);
    expect(navigation.root.hasAttribute('title')).toBe(false);
  });

  it('draws the bar of a window too small to hold it at its least size bare: no name, no buttons', async () => {
    const { navigation } = await far(16, 360);
    const card = ownCard(navigation, 'far');
    const seen = drawn(navigation);
    expect(seen.name).toBeNull();
    expect(seen.buttons).toEqual([]);
    expect(seen.bar.height).toBeCloseTo(24 * card.scale, 1);
  });
});
