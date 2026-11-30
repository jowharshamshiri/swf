import '@wsb/uikit/styles/uikit.scss';
import '@wsb/uikit/fonts';
import { installAutomation } from '@wsb/uikit/automation';
import { ROOT_CLASS, setAppearance, setDensity } from '@wsb/uikit/primitives';
import { mount, unmount } from 'svelte';
import { DOM_ATTRIBUTES } from '@swf/backend-dom';
import { ROOM_LIMITS } from '@swf/interaction';
import {
  CAMERA_ID,
  FIELD_OF_VIEW,
  FOCUS_ID,
  OVERVIEW,
  PANORAMA,
  VIEWPORT_ID,
  fieldOfViewOf,
} from '@swf/navigation';
import { cameraRotation, headingPitchOf } from '@swf/projections';
import { afterEach, describe, expect, it } from 'vitest';
import { commands, userEvent } from 'vitest/browser';
import Host from '../src/Host.svelte';
import { Host as HostState } from '../src/host.svelte.js';

/**
 * The camera looks up and down as well as round: a window standing as high or as low as the room
 * lets it, its title bar or its bottom edge out of the view, is brought into sight by looking up or
 * down, by every way the view is pitched (a drag on the room, the keys, the slider and the
 * command), and by every way a window is brought into view (the radar, the overview, focus). The
 * wheel over the room zooms the field of view and leaves the pitch alone. What is on screen is what
 * the page's own hit-testing finds there (`elementFromPoint`), drawn by the DOM backend in Chromium.
 */

declare module 'vitest/browser' {
  interface BrowserCommands {
    mouse: (
      action: 'move' | 'down' | 'up' | 'double' | 'release',
      x: number,
      y: number,
      modifiers?: readonly string[],
    ) => Promise<void>;
    wheel: (
      x: number,
      y: number,
      deltaX: number,
      deltaY: number,
      modifiers?: readonly string[],
    ) => Promise<void>;
  }
}

/** The window the tests stand high and low: the host's notes, made as large as a page of text. */
const WINDOW = 'notes';
const SIZE = { width: 4, height: 3 };

const visits: { host: HostState; page: ReturnType<typeof mount>; root: HTMLElement }[] = [];

afterEach(async () => {
  for (const visit of visits.splice(0)) {
    await visit.host.dispose();
    await unmount(visit.page);
    visit.root.remove();
  }
});

interface Visit {
  readonly host: HostState;
  readonly settle: () => Promise<void>;
  /** The panorama's element. */
  readonly view: HTMLElement;
}

/** Mounts the host page with the DOM backend, which draws every part of a window in the page. */
async function visit(size = { width: 1280, height: 900 }): Promise<Visit> {
  const html = document.documentElement;
  html.classList.add(ROOT_CLASS);
  setAppearance(html, 'light');
  setDensity(html, 'default');
  const root = document.createElement('div');
  root.style.setProperty('position', 'absolute');
  root.style.setProperty('inset', '0 auto auto 0');
  root.style.setProperty('width', `${String(size.width)}px`);
  root.style.setProperty('height', `${String(size.height)}px`);
  document.body.append(root);
  const host = new HostState(document, 'dom');
  const page = mount(Host, { target: root, props: { host } });
  visits.push({ host, page, root });
  const driver = installAutomation(root, () => 'host');
  await host.started();
  expect(host.problem).toBeNull();
  const settle = async () => {
    await driver.settled();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await driver.settled();
  };
  await settle();
  const view = host.navigation?.root;
  if (view === undefined) {
    throw new Error('the host has no navigation');
  }
  return { host, settle, view };
}

/** Runs a navigation command through the controls' model, failing on a refusal. */
async function run(
  host: HostState,
  ...[id, params]: Parameters<HostState['model']['runNavigation']>
): Promise<void> {
  const done = await host.model.runNavigation(id, params);
  expect(done, `${id}: ${JSON.stringify(host.model.refusal)}`).toBe(true);
}

/** The element a kit handle marks, or an Error naming it. */
function handle(name: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(`[data-wsb="${name}"]`);
  if (element === null) {
    throw new Error(`nothing is marked ${name}`);
  }
  return element;
}

/** The camera's pitch, in degrees. */
function pitch(host: HostState): number {
  const rotation = host.navigation?.workspace.getState().cameras.get(CAMERA_ID)?.rotation;
  if (rotation === undefined) {
    throw new Error('the host has no camera');
  }
  return (headingPitchOf(rotation).pitch * 180) / Math.PI;
}

/** The window as the page draws it: its title bar's and its card's rectangles. */
function drawn(): { bar: DOMRect; card: DOMRect } {
  const bar = document.querySelector(`[${DOM_ATTRIBUTES.titleBar}="${WINDOW}"]`);
  const card = document.querySelector(
    `[${DOM_ATTRIBUTES.layer}="ground"][${DOM_ATTRIBUTES.node}="${WINDOW}"]`,
  );
  if (bar === null || card === null) {
    throw new Error(`${WINDOW} is not drawn`);
  }
  return { bar: bar.getBoundingClientRect(), card: card.getBoundingClientRect() };
}

/** The window the page's own hit-testing finds at a point of the page, by any part of it. */
function windowAt(host: HostState, x: number, y: number): string | null {
  const element = document.elementFromPoint(x, y);
  const node = element?.closest(`[${DOM_ATTRIBUTES.node}]`)?.getAttribute(DOM_ATTRIBUTES.node);
  if (node !== null && node !== undefined) {
    return node;
  }
  const slot = element?.closest(`[${DOM_ATTRIBUTES.slot}]`)?.getAttribute(DOM_ATTRIBUTES.slot);
  return slot === null || slot === undefined
    ? null
    : (host.navigation?.workspace.getState().surfaces.get(slot)?.ownerNodeId ?? null);
}

/**
 * Whether the window's title bar and its bottom edge are on screen: each inside the panorama and
 * found there by the page's hit-testing, the bar as the window's bar, the bottom edge as the window.
 */
function onScreen(host: HostState, view: HTMLElement): { bar: boolean; bottom: boolean } {
  const box = view.getBoundingClientRect();
  const { bar, card } = drawn();
  const inside = (x: number, y: number) =>
    x > box.left && x < box.right && y > box.top && y < box.bottom;
  const [bx, by] = [bar.left + bar.width / 2, bar.top + bar.height / 2];
  const [ex, ey] = [card.left + card.width / 2, card.bottom - 3];
  return {
    bar:
      inside(bx, by) &&
      document
        .elementFromPoint(bx, by)
        ?.closest(`[${DOM_ATTRIBUTES.titleBar}]`)
        ?.getAttribute(DOM_ATTRIBUTES.titleBar) === WINDOW,
    bottom: inside(ex, ey) && windowAt(host, ex, ey) === WINDOW,
  };
}

/**
 * The pixels the window's outline, its bar to its card's bottom, must come down the view (up for a
 * negative number) to stand in the middle of it.
 */
function toMiddle(view: HTMLElement): number {
  const box = view.getBoundingClientRect();
  const { bar, card } = drawn();
  return (box.top + box.bottom) / 2 - (bar.top + card.bottom) / 2;
}

/** The degrees of pitch that move the panorama's picture `pixels` down: 130° to its height. */
function degreesFor(view: HTMLElement, pixels: number): number {
  return (pixels * 130) / view.getBoundingClientRect().height;
}

/** A point of the panorama where only the room is: no window under it, and room to drag down. */
function background(host: HostState, view: HTMLElement): [number, number] {
  const box = view.getBoundingClientRect();
  const router = host.navigation?.router;
  if (router === undefined) {
    throw new Error('the host has no navigation');
  }
  for (let y = 30; y < box.height / 3; y += 20) {
    for (let x = 30; x < box.width - 30; x += 40) {
      if (router.pick(VIEWPORT_ID, x, y).kind === 'background') {
        return [box.left + x, box.top + y];
      }
    }
  }
  throw new Error('the panorama shows no room clear of windows');
}

/**
 * Stands the window as high as the room lets it (`ROOM_LIMITS.highest`, at its nearest), or as
 * low, straight ahead, the camera facing it and looking level.
 */
async function stand(
  m: Visit,
  height: 'highest' | 'lowest',
  size: { readonly width: number; readonly height: number } = SIZE,
): Promise<void> {
  const app = m.host.navigation;
  if (app === null) {
    throw new Error('the host has no navigation');
  }
  if (app.modes.current() !== PANORAMA.id) {
    await run(m.host, 'swf.mode.switch', { mode: PANORAMA.id });
  }
  app.poseWindow(
    WINDOW,
    { heading: 0, reach: ROOM_LIMITS.nearest, y: ROOM_LIMITS[height], ...size },
    { preview: false },
  );
  // Its content fills it, as a host's document fills its window.
  const surfaces = app.workspace.getState().nodes.get(WINDOW)?.surfaceIds ?? [];
  app.workspace.transaction(
    surfaces.map((id) => ({
      type: 'surface.patch' as const,
      id,
      bounds: [size.width, size.height, 0.01] as const,
      transform: { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
    })),
    { source: 'user' },
  );
  app.workspace.dispatch(
    { type: 'camera.patch', id: CAMERA_ID, rotation: cameraRotation(0, 0) },
    { source: 'user' },
  );
  await m.settle();
  expect(pitch(m.host)).toBe(0);
}

describe('looking up and down (Chromium)', () => {
  it('brings the title bar of a window standing at the room’s highest into sight by every way the view is pitched, its bottom edge too', async () => {
    const m = await visit();
    const ways: [string, (pixels: number) => Promise<void>][] = [
      [
        'a drag down the room',
        async (pixels) => {
          const [x, y] = background(m.host, m.view);
          await commands.mouse('move', x, y);
          await commands.mouse('down', x, y);
          for (let i = 1; i <= 8; i += 1) {
            await commands.mouse('move', x, y + (pixels * i) / 8);
          }
          await commands.mouse('up', x, y + pixels);
        },
      ],
      [
        'Alt and the up arrow',
        async (pixels) => {
          m.view.focus();
          for (let i = 0; i < Math.round(degreesFor(m.view, pixels) / 5); i += 1) {
            await userEvent.keyboard('{Alt>}{ArrowUp}{/Alt}');
          }
        },
      ],
      [
        'the slider’s number',
        async (pixels) => {
          await userEvent.fill(
            handle('page.view.pitch.number'),
            String(Math.round(degreesFor(m.view, pixels))),
          );
          await userEvent.keyboard('{Enter}');
        },
      ],
      [
        'the command',
        async (pixels) => {
          await run(m.host, 'swf.view.pitch', { degrees: degreesFor(m.view, pixels) });
        },
      ],
    ];
    for (const [way, look] of ways) {
      await stand(m, 'highest');
      // Level, the window's title bar stands above the view, out of sight.
      expect(onScreen(m.host, m.view).bar, `before ${way}`).toBe(false);
      const pixels = toMiddle(m.view);
      expect(pixels).toBeGreaterThan(0);
      await look(pixels);
      await m.settle();
      expect(pitch(m.host), way).toBeGreaterThan(0);
      // The slider says where the camera looks, whichever way it was set.
      expect(
        Number(handle('page.view.pitch').getAttribute('aria-valuenow')),
        `${way}: the slider`,
      ).toBeCloseTo(pitch(m.host), 0);
      expect(
        Number((handle('page.view.pitch.number') as HTMLInputElement).value),
        `${way}: the slider's number`,
      ).toBeCloseTo(pitch(m.host), 0);
      expect(onScreen(m.host, m.view), way).toEqual({ bar: true, bottom: true });
    }
  });

  it('brings the bottom edge of a window standing at the room’s lowest into sight by looking down, its title bar too', async () => {
    const m = await visit();
    const ways: [string, (pixels: number) => Promise<void>][] = [
      [
        'a drag up the room',
        async (pixels) => {
          // The pointer keeps the drag past the view's top.
          const [x, y] = background(m.host, m.view);
          await commands.mouse('move', x, y);
          await commands.mouse('down', x, y);
          for (let i = 1; i <= 8; i += 1) {
            await commands.mouse('move', x, y + (pixels * i) / 8);
          }
          await commands.mouse('up', x, y + pixels);
        },
      ],
      [
        'Alt and the down arrow',
        async (pixels) => {
          m.view.focus();
          for (let i = 0; i < Math.round(-degreesFor(m.view, pixels) / 5); i += 1) {
            await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
          }
        },
      ],
      [
        'the slider’s number',
        async (pixels) => {
          await userEvent.fill(
            handle('page.view.pitch.number'),
            String(Math.round(degreesFor(m.view, pixels))),
          );
          await userEvent.keyboard('{Enter}');
        },
      ],
      [
        'the command',
        async (pixels) => {
          await run(m.host, 'swf.view.pitch', { degrees: degreesFor(m.view, pixels) });
        },
      ],
    ];
    for (const [way, look] of ways) {
      await stand(m, 'lowest');
      // Level, the window's bottom edge stands below the view, out of sight.
      expect(onScreen(m.host, m.view).bottom, `before ${way}`).toBe(false);
      const pixels = toMiddle(m.view);
      expect(pixels).toBeLessThan(0);
      await look(pixels);
      await m.settle();
      expect(pitch(m.host), way).toBeLessThan(0);
      expect(onScreen(m.host, m.view), way).toEqual({ bar: true, bottom: true });
    }
  });

  it('looks from straight down to straight up and no further, the slider’s range the same', async () => {
    const m = await visit();
    const history = m.host.navigation?.workspace.history().length;
    // Each Alt and arrow steps 5°: 19 steps up pass straight up, 38 down pass straight down.
    m.view.focus();
    for (let i = 0; i < 19; i += 1) {
      await userEvent.keyboard('{Alt>}{ArrowUp}{/Alt}');
    }
    await m.settle();
    expect(pitch(m.host)).toBeCloseTo(90, 9);
    for (let i = 0; i < 38; i += 1) {
      await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
    }
    await m.settle();
    expect(pitch(m.host)).toBeCloseTo(-90, 9);
    const slider = handle('page.view.pitch');
    expect(slider.getAttribute('aria-valuemin')).toBe('-90');
    expect(slider.getAttribute('aria-valuemax')).toBe('90');
    expect(await m.host.model.runNavigation('swf.view.pitch', { degrees: 91 })).toBe(false);
    expect(m.host.model.refusal).not.toBeNull();
    // Looking up and down is view state: nothing to undo.
    expect(m.host.navigation?.workspace.history().length).toBe(history);
  });

  it('zooms the field of view by the wheel over the room, a notch at a time within its limits, and leaves the pitch where it is', async () => {
    const m = await visit();
    const app = m.host.navigation;
    if (app === null) {
      throw new Error('the host has no navigation');
    }
    const fov = () => fieldOfViewOf(app.modes.panorama());
    const slider = () => Number(handle('page.view.fov').getAttribute('aria-valuenow'));
    await run(m.host, 'swf.view.pitch', { degrees: 20 });
    await run(m.host, 'swf.view.fov', { degrees: 200 });
    await m.settle();
    const history = app.workspace.history().length;
    const [x, y] = background(m.host, m.view);
    const notch = async (deltaY: number) => {
      await commands.wheel(x, y, 0, deltaY);
      await m.settle();
    };
    // A notch (120 pixels) turned up narrows the view by about a third, e^0.3; one turned down
    // widens it back.
    await notch(-120);
    expect(fov()).toBeCloseTo(200 * Math.exp(-0.3), 6);
    expect(slider()).toBeCloseTo(fov(), 0);
    expect(pitch(m.host)).toBeCloseTo(20, 9);
    await notch(120);
    expect(fov()).toBeCloseTo(200, 6);
    expect(pitch(m.host)).toBeCloseTo(20, 9);
    // Turned on, it stops at the narrowest and the widest.
    for (let i = 0; i < 10; i += 1) {
      await notch(-120);
    }
    expect(fov()).toBe(FIELD_OF_VIEW.min);
    for (let i = 0; i < 10; i += 1) {
      await notch(120);
    }
    expect(fov()).toBe(FIELD_OF_VIEW.max);
    expect(slider()).toBe(FIELD_OF_VIEW.max);
    expect(pitch(m.host)).toBeCloseTo(20, 9);
    // Zooming is view state: nothing to undo.
    expect(app.workspace.history().length).toBe(history);
  });

  it('brings a window standing at the room’s highest or lowest wholly into view, title bar and all, from the radar, the overview and focus', async () => {
    const m = await visit();
    const app = m.host.navigation;
    if (app === null) {
      throw new Error('the host has no navigation');
    }
    for (const height of ['highest', 'lowest'] as const) {
      // The radar's Centre on, the selected window brought into view.
      await stand(m, height);
      expect(onScreen(m.host, m.view), `${height}, level`).not.toEqual({ bar: true, bottom: true });
      app.workspace.dispatch({ type: 'selection.set', ids: [WINDOW] }, { source: 'user' });
      await m.settle();
      await userEvent.click(handle('page.radar.locate'));
      await m.settle();
      expect(onScreen(m.host, m.view), `${height}, the radar`).toEqual({ bar: true, bottom: true });

      // The overview's Centre the view on it.
      await stand(m, height);
      await run(m.host, 'swf.mode.switch', { mode: OVERVIEW.id });
      await m.settle();
      await userEvent.click(handle(`page.overview.selected.reveal#${WINDOW}`));
      await m.settle();
      expect(app.modes.current()).toBe(PANORAMA.id);
      expect(onScreen(m.host, m.view), `${height}, the overview`).toEqual({
        bar: true,
        bottom: true,
      });

      // Focus, from the overview.
      await stand(m, height);
      await run(m.host, 'swf.mode.switch', { mode: OVERVIEW.id });
      await m.settle();
      await userEvent.click(handle(`page.overview.selected.focus#${WINDOW}`));
      await m.settle();
      await new Promise((resolve) => setTimeout(resolve, 400));
      await m.settle();
      expect(app.modes.current()).toBe(FOCUS_ID);
      expect(onScreen(m.host, m.view), `${height}, in focus`).toEqual({ bar: true, bottom: true });
      await run(m.host, 'swf.focus.exit', {});
      await m.settle();
    }
  });

  it('brings the title bar of a window too tall for any pitch to reach into sight in focus, from the radar, the overview and a window’s actions, in a short view', async () => {
    // A view as short as the room's with a panel open under it, and a card more than twice its
    // height at the room's nearest place.
    const m = await visit({ width: 1280, height: 700 });
    const app = m.host.navigation;
    if (app === null) {
      throw new Error('the host has no navigation');
    }
    const tall = { width: 5, height: 9 };
    const ways: [string, () => Promise<void>][] = [
      [
        'the radar’s Centre on',
        async () => {
          await userEvent.click(handle('page.radar.locate'));
        },
      ],
      [
        'the inspector’s, as a Windows row’s, Centre the view on it',
        async () => {
          await userEvent.click(handle(`page.inspector.window.reveal#${WINDOW}`));
        },
      ],
      [
        'the overview’s Centre the view on it',
        async () => {
          await run(m.host, 'swf.mode.switch', { mode: OVERVIEW.id });
          await m.settle();
          await userEvent.click(handle(`page.overview.selected.reveal#${WINDOW}`));
        },
      ],
      [
        'the overview’s Focus',
        async () => {
          await run(m.host, 'swf.mode.switch', { mode: OVERVIEW.id });
          await m.settle();
          await userEvent.click(handle(`page.overview.selected.focus#${WINDOW}`));
        },
      ],
    ];
    for (const height of ['highest', 'lowest'] as const) {
      for (const [way, bring] of ways) {
        if (app.modes.current() === FOCUS_ID) {
          await run(m.host, 'swf.focus.exit', {});
        }
        await stand(m, height, tall);
        app.workspace.dispatch({ type: 'selection.set', ids: [WINDOW] }, { source: 'user' });
        await m.settle();
        const box = m.view.getBoundingClientRect();
        expect(drawn().card.height, 'taller than any pitch reaches').toBeGreaterThan(
          1.39 * box.height,
        );
        if (height === 'highest') {
          // Looking as far up as the camera goes leaves its title bar out of sight.
          await run(m.host, 'swf.view.pitch', { degrees: 90 });
          await m.settle();
          expect(onScreen(m.host, m.view).bar, `${way}: looking straight up`).toBe(false);
          await run(m.host, 'swf.view.pitch', { degrees: 0 });
          await m.settle();
        }
        await bring();
        await m.settle();
        await new Promise((resolve) => setTimeout(resolve, 400));
        await m.settle();
        const { bar, card } = drawn();
        expect(onScreen(m.host, m.view).bar, `${height}, ${way}: its title bar`).toBe(true);
        if (height === 'highest' || way === 'the overview’s Focus') {
          // In focus, scaled to the view: the bar at the top of the window's outline, all of it in view.
          expect(app.modes.current(), `${height}, ${way}`).toBe(FOCUS_ID);
          expect(card.bottom).toBeLessThanOrEqual(box.bottom + 1);
        } else {
          // Standing low, its title bar is within reach: it is brought to the view's top by looking
          // down, as a window taller than the view is.
          expect(app.modes.current(), `${height}, ${way}`).toBe(PANORAMA.id);
          expect(Math.abs(bar.top - box.top), `${height}, ${way}: the bar at the top`).toBeLessThan(
            2,
          );
        }
        expect(bar.bottom).toBeLessThanOrEqual(card.top + 1);
      }
    }
  }, 60_000);
});
