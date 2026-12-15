import type { SceneCommand } from '@swf/core';
import { SwfFailure } from '@swf/core';
import { createSyntheticInput } from '@swf/interaction';
import type { FeaturePatch, Navigation, WindowAction, WindowsRemoved } from '@swf/navigation';
import { CLOSE_BUTTON_ID, PRESS_COMMAND_ID, VIEWPORT_ID, createNavigation } from '@swf/navigation';
import type { ProjectedFragment } from '@swf/presentation';
import { titleButtonsOf, viewGeometryOf } from '@swf/presentation';
import { projectorOf, torus } from '@swf/projections';
import type { SurfaceAdapter, SurfaceCapabilities } from '@swf/surfaces';
import { ADAPTER_API_VERSION } from '@swf/surfaces';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * The buttons on a window's title bar: the host's actions on the window, then navigation's own
 * close, each pressed by a tap on it or by the command that presses it.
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
    windows: {
      partOfKey: 'host.partOf',
      searchKeys: [],
      category: () => null,
      titleBar: () => null,
      arrangeKey: (node) => node.id,
      newWindowFor: () => ({ tags: [], metadata: {} }),
      actions: (node) => (node.id === 'ahead' || node.id === 'far' ? [jolt] : []),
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
      standIn: (reason) => `Not shown: ${reason}`,
    },
    icons: {
      close: [
        { kind: 'path', d: 'M18 6 6 18' },
        { kind: 'path', d: 'm6 6 12 12' },
      ],
    },
  });
  started.push(navigation);
  const opened = navigation.workspace.transaction(
    setup.scene === undefined
      ? [
          { type: 'world.set', width: 10, height: 5 },
          ...windowAt('ahead', 'Ahead', 0),
          ...windowAt('beside', 'Beside', 1.2),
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
  it('puts the host’s actions before navigation’s close, and a tap on each presses it alone', async () => {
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
    // `ahead` has the host's jolt, then the close; `beside` the close alone.
    expect(
      navigation.router.pick(VIEWPORT_ID, ...buttonPoint(navigation, 'ahead', 0, 2)),
    ).toMatchObject({
      region: 'title-button',
      target: { nodeId: 'ahead', button: 'jolt' },
    });
    expect(
      navigation.router.pick(VIEWPORT_ID, ...buttonPoint(navigation, 'beside', 0, 1)),
    ).toMatchObject({
      region: 'title-button',
      target: { nodeId: 'beside', button: CLOSE_BUTTON_ID },
    });
    // The jolt: the host's action runs, and nothing in the scene changes, the window not selected.
    const before = navigation.workspace.getState().revision;
    expect(tap(buttonPoint(navigation, 'ahead', 0, 2)).operation).toMatchObject({
      name: PRESS_COMMAND_ID,
      outcome: { outcome: 'unchanged' },
    });
    expect(jolts()).toBe(1);
    expect(navigation.workspace.getState().revision).toBe(before);
    expect(navigation.workspace.getState().nodes.has('ahead')).toBe(true);
    // The close: the window leaves the workspace, as one undoable change, said to who listens.
    expect(tap(buttonPoint(navigation, 'ahead', 1, 2)).operation).toMatchObject({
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
    input.pointer('move', VIEWPORT_ID, ...buttonPoint(navigation, 'ahead', 1, 2));
    expect(navigation.root.getAttribute('title')).toBe(CLOSE_WORDS);
    input.pointer('move', VIEWPORT_ID, ...buttonPoint(navigation, 'ahead', 0, 2));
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
      words: { role: 'r', label: 'l', keys: 'k', close: 'Close', standIn: () => 's' },
      icons: { close: [{ kind: 'path' as const, d: 'M1 1 2 2' }] },
    };
    await expect(
      createNavigation({ ...options, words: { ...options.words, close: ' ' } }),
    ).rejects.toThrow('words.close');
    await expect(createNavigation({ ...options, icons: { close: [] } })).rejects.toThrow(
      'icons.close',
    );
    element.remove();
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
    expect(started.navigation.modes.fieldOfView(degrees).status).not.toBe('rejected');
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
    expect(seen.buttons.map((button) => button.id)).toEqual(['jolt', CLOSE_BUTTON_ID]);
    const middle = (button: (typeof seen.buttons)[number]): [number, number] => [
      button.x + button.width / 2,
      button.y + button.height / 2,
    ];
    const [jolt, close] = seen.buttons as [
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
