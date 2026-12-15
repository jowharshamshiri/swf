import type { SceneCommand } from '@swf/core';
import { SwfFailure } from '@swf/core';
import { createSyntheticInput } from '@swf/interaction';
import type { Navigation, WindowAction, WindowsRemoved } from '@swf/navigation';
import { CLOSE_BUTTON_ID, PRESS_COMMAND_ID, VIEWPORT_ID, createNavigation } from '@swf/navigation';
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
 * Navigation in an 800 × 400 element, its world the element's size (10 by 5 world units of 80 px,
 * the whole circle across), with two windows ahead of the camera; the host gives `ahead` one
 * action, `jolt`, which counts its presses.
 */
async function start(): Promise<{ navigation: Navigation; jolts: () => number }> {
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
      actions: (node) => (node.id === 'ahead' ? [jolt] : []),
    },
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
  /** A window 3 units from the camera, `heading` radians to the right, clear of the other. */
  const window = (id: string, label: string, heading: number): SceneCommand[] => [
    {
      type: 'node.create',
      node: {
        id,
        kind: 'window',
        label,
        bounds: [1.6, 0.9, 0.01],
        transform: {
          position: [3 * Math.sin(heading), 0, -3 * Math.cos(heading)],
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
        bounds: [1.4, 0.7, 0.01],
        interaction: 'content',
      },
    },
  ];
  const opened = navigation.workspace.transaction(
    [
      { type: 'world.set', width: 10, height: 5 },
      ...window('ahead', 'Ahead', 0),
      ...window('beside', 'Beside', 1.2),
    ],
    { source: 'system' },
  );
  expect(opened.status).toBe('committed');
  return { navigation, jolts: () => jolts };
}

/** The middle of button `at` of the `count` on a window's title bar, in the view's pixels. */
function buttonPoint(
  navigation: Navigation,
  id: string,
  at: number,
  count: number,
): [number, number] {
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
  const place = own === undefined ? null : (titleButtonsOf(own, count)[at] ?? null);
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
