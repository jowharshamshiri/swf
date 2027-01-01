import '@wsb/uikit/styles/uikit.scss';
import type { Navigation, Standing } from '@swf/navigation';
import { CAMERA_ID, createNavigation, wallOf } from '@swf/navigation';
import { KIT_CHROME, kitNavigationIcons, navigationWords } from '@swf/navigation-ui';
import { afterEach, describe, expect, it } from 'vitest';
import { createHostViews, DESK_GROUP_ID, openingCommands } from '../src/content.js';
import { hostMessages } from '../src/messages.js';

/**
 * Where a host's new windows stand: on the window they belong to, beside it, or in a place of their
 * own, as navigation answers a host that opens them, and as the page then draws them; and the view
 * brought to one by the least move.
 */

const open: { readonly root: HTMLElement; readonly navigation: Navigation }[] = [];
afterEach(async () => {
  for (const { root, navigation } of open.splice(0)) {
    await navigation.dispose();
    root.remove();
  }
});

const [WIDE, HIGH] = [800, 500];
const SIZE = [3, 2] as const;
/** The distance the host reads its windows at. */
const READING = 4;
const WORLD_GAP = 1.5;

/** A host whose desk holds one window, `desk`, straight ahead, and nothing else. */
async function room(traits: Partial<Parameters<typeof createNavigation>[0]['windows']> = {}) {
  const root = document.createElement('div');
  root.style.setProperty('width', `${String(WIDE)}px`);
  root.style.setProperty('height', `${String(HIGH)}px`);
  document.body.append(root);
  const views = createHostViews(document);
  const navigation = await createNavigation({
    root,
    id: 'places',
    adapters: views.adapters,
    windows: { ...views.windows, ...traits },
    backend: 'dom',
    chrome: KIT_CHROME,
    words: navigationWords(hostMessages()),
    icons: kitNavigationIcons(document),
    groupRoot: DESK_GROUP_ID,
    readingDistance: READING,
    readingFieldOfView: 120,
    features: { enabled: { depth: false } },
    worldGap: WORLD_GAP,
  });
  open.push({ root, navigation });
  const { workspace } = navigation;
  expect(workspace.transaction(openingCommands(), { history: 'outside' }).status).toBe('committed');
  const ids = [...workspace.getState().nodes.values()]
    .filter((node) => node.kind === 'window')
    .map((node) => node.id);
  const [first = '', ...rest] = ids;
  const stood = navigation.placeApart({ size: SIZE, floor: READING });
  expect(
    workspace.transaction(
      [
        ...rest.map((id) => ({ type: 'node.delete', id, mode: 'subtree' }) as const),
        {
          type: 'world.set',
          width: 24,
          height: 12,
        },
        {
          type: 'node.patch',
          id: first,
          transform: {
            position: [0, 0, -READING],
            rotation: [0, 0, 0, 1],
            scale: [1, 1, 1],
          },
          bounds: [...stood.bounds, 0.01],
        },
      ],
      { source: 'host', history: 'outside' },
    ).status,
  ).toBe('committed');
  return { navigation, first };
}

/** Stands a new window where navigation says, as a host does: a copy of `like`. */
function stand({ workspace }: Navigation, like: string, id: string, at: Standing | null): void {
  if (at === null) {
    throw new Error(`window "${id}" has nowhere to stand`);
  }
  const { heading, floor, height } = at.place;
  const done = workspace.transaction(
    [
      ...at.commands,
      {
        type: 'node.duplicate',
        id: like,
        ids: { [like]: id },
        transform: {
          position: [floor * Math.sin(heading), height, -floor * Math.cos(heading)],
          rotation: [0, Math.sin(-heading / 2), 0, Math.cos(heading / 2)],
          scale: [1, 1, 1],
        },
      },
      { type: 'node.patch', id, bounds: [at.bounds[0], at.bounds[1], 0.01] },
    ],
    { source: 'host', history: 'outside' },
  );
  if (done.status !== 'committed') {
    throw new Error(`window "${id}" was not stood: ${JSON.stringify(done)}`);
  }
}

const outlines = (navigation: Navigation) => {
  const { workspace, policies } = navigation;
  const state = workspace.getState();
  const eye = state.cameras.get(CAMERA_ID)?.position ?? [0, 0, 0];
  return new Map(
    wallOf(state, eye, policies.measure(state)).windows.map((each) => [each.id, each.outline]),
  );
};

describe('where a host’s new windows stand', () => {
  it('beside the window they belong to, on it on two sides, or in a place of their own, the world making room and none that stands moving', async () => {
    const { navigation, first } = await room();
    const { workspace } = navigation;
    const opened = workspace.getState().world;
    expect([opened.width, opened.height]).toEqual([24, 12]);
    const still = (act: () => void) => {
      const before = outlines(navigation);
      act();
      const after = outlines(navigation);
      for (const [id, was] of before) {
        expect(after.get(id)?.across, id).toBeCloseTo(was.across, 6);
        expect(after.get(id)?.height, id).toBeCloseTo(was.height, 6);
      }
    };
    still(() => {
      stand(navigation, first, 'side', navigation.placeBeside(first, { size: SIZE }));
    });
    for (const [style, name] of [
      ['stack-top', 'high'],
      ['stack-bottom', 'low'],
    ] as const) {
      for (let i = 0; i < 8; i += 1) {
        still(() => {
          const at = navigation.placeOnBase(first, { style, height: 2, size: SIZE, floor: 8 });
          stand(navigation, first, `${name}-${String(i)}`, at);
        });
      }
    }
    for (let i = 0; i < 4; i += 1) {
      still(() => {
        const at = navigation.placeApart({ size: SIZE, floor: READING });
        stand(navigation, first, `own-${String(i)}`, at);
      });
    }
    const now = outlines(navigation);
    const of = (id: string) => now.get(id) ?? expect.fail(`no window ${id}`);
    expect(of('side').across - of(first).across).toBeCloseTo(3.3, 6);
    for (let i = 0; i < 8; i += 1) {
      expect(of(`high-${String(i)}`).height).toBeGreaterThan(of(first).height);
      expect(of(`low-${String(i)}`).height).toBeLessThan(of(first).height);
    }
    for (let i = 0; i < 4; i += 1) {
      const own = of(`own-${String(i)}`);
      // In the row, and nothing within the gap of it, however high or low.
      expect(own.height + own.down / 2).toBeCloseTo(of(first).height + of(first).down / 2, 6);
      for (const [id, other] of now) {
        if (id !== `own-${String(i)}`) {
          expect(Math.abs(own.across - other.across), id).toBeGreaterThan(
            (own.width + other.width) / 2 + WORLD_GAP - 1e-6,
          );
        }
      }
    }
    const grown = workspace.getState().world;
    expect(grown.width).toBeGreaterThan(24);
    expect(grown.height).toBeGreaterThan(12);
    // All but the first close: the world is the size it opened with.
    const rest = [...now.keys()].filter((id) => id !== first);
    still(() => undefined);
    expect(
      workspace.transaction(
        rest.map((id) => ({ type: 'node.delete', id, mode: 'subtree' })),
        { source: 'host', history: 'outside' },
      ).status,
    ).toBe('committed');
    const back = workspace.getState().world;
    expect([back.width, back.height]).toEqual([24, 12]);
  });

  it('arranged, each window goes to what it belongs to', async () => {
    const belongs: Record<string, string> = {};
    const { navigation, first } = await room({
      beside: (node) => (node.id === 'side' ? (belongs['side'] ?? null) : null),
      stackOn: (node) => (node.id === 'high' ? (belongs['high'] ?? null) : null),
      arrangeStyle: () => 'stack-top',
      columnSize: () => SIZE,
      arrangeDistance: () => READING,
    });
    for (const id of ['side', 'high', 'own']) {
      stand(navigation, first, id, navigation.placeApart({ size: SIZE, floor: READING }));
    }
    belongs['side'] = first;
    belongs['high'] = first;
    expect(navigation.arrangeWindows()?.status).toBe('committed');
    const now = outlines(navigation);
    const of = (id: string) => now.get(id) ?? expect.fail(`no window ${id}`);
    expect(of('side').across - of(first).across).toBeCloseTo(3.3, 6);
    expect(of('high').across).toBeCloseTo(of(first).across, 6);
    expect(of('high').height).toBeCloseTo(of(first).height + of(first).down, 6);
    expect(Math.abs(of('own').across - of(first).across)).toBeGreaterThan(3 + WORLD_GAP - 1e-6);
  });

  it('are brought into view by the least move, whole, what stood beside them still in sight', async () => {
    const { navigation, first } = await room();
    stand(navigation, first, 'side', navigation.placeBeside(first, { size: SIZE }));
    stand(navigation, first, 'far', navigation.placeBeside('side', { size: SIZE }));
    /** How far across the camera looks, in world units. */
    const looks = () => {
      const { cameras, world } = navigation.workspace.getState();
      const [, y = 0, , w = 1] = cameras.get(CAMERA_ID)?.rotation ?? [];
      return ((-2 * Math.atan2(y, w)) / (2 * Math.PI)) * world.width;
    };
    // At the reading field of view a world unit is 80 pixels: the view is ten units across.
    const inView = (id: string) => {
      const { across, width } = outlines(navigation).get(id) ?? expect.fail(`no window ${id}`);
      return Math.abs(across - looks()) + width / 2 <= WIDE / 80 / 2 + 1e-3;
    };
    expect(navigation.revealWindow('side', { least: true }).status).toBe('committed');
    // It stood whole in sight 16 pixels from the edge: moved for no more than its 24.
    expect(looks()).toBeCloseTo((24 - 16) / 80, 6);
    expect(inView('far')).toBe(false);
    expect(navigation.revealWindow('far', { least: true }).status).toBe('committed');
    expect(looks()).toBeGreaterThan(0);
    expect(inView('far')).toBe(true);
    expect(inView('side')).toBe(true);
    const least = looks();
    expect(navigation.revealWindow('far').status).toBe('committed');
    expect(looks()).toBeGreaterThan(least);
  });

  it('are brought clear of the edge they come in by, so that the edge that resizes them can be taken, a narrow handle lying over the view’s own edge or not', async () => {
    const { navigation, first } = await room();
    stand(navigation, first, 'side', navigation.placeBeside(first, { size: SIZE }));
    stand(navigation, first, 'far', navigation.placeBeside('side', { size: SIZE }));
    expect(navigation.revealWindow('far', { least: true }).status).toBe('committed');
    await navigation.viewport.update();
    const card = navigation.root.querySelector('[data-swf-title-bar="far"]');
    const view = navigation.root.getBoundingClientRect();
    const clear = view.right - (card?.getBoundingClientRect().right ?? expect.fail('far is drawn'));
    // The band outside it that resizes it is 16 pixels wide for a finger, and 8 for a mouse, whose
    // handle over the view's edge is half of the least target a pointer is given, 24 pixels.
    expect(clear).toBeGreaterThanOrEqual(16);
    expect(clear).toBeGreaterThanOrEqual(8 + 24 / 2);
  });

  it('refuses a size that is none, or a floor outside the room', async () => {
    const { navigation, first } = await room();
    expect(() => navigation.placeBeside(first, { size: [0, 1] })).toThrow(RangeError);
    expect(() => navigation.placeApart({ size: SIZE, floor: 99 })).toThrow(
      /within the room's floor/,
    );
    expect(navigation.placeBeside('gone', { size: SIZE })).toBeNull();
  });
});
