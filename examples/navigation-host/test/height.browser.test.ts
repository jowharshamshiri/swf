import '@wsb/uikit/styles/uikit.scss';
import '@wsb/uikit/fonts';
import { installAutomation } from '@wsb/uikit/automation';
import { ROOT_CLASS, setAppearance, setDensity } from '@wsb/uikit/primitives';
import { mount, unmount } from 'svelte';
import { DOM_ATTRIBUTES } from '@swf/backend-dom';
import { DEFAULT_KEYBOARD_STEPS, ROOM_FLOOR } from '@swf/interaction';
import {
  CAMERA_ID,
  FIELD_OF_VIEW,
  FOCUS_ID,
  OVERVIEW,
  PANORAMA,
  VIEWPORT_ID,
  cameraHeight,
  fieldOfViewOf,
} from '@swf/navigation';
import { cameraRotation, projectionFor } from '@swf/projections';
import { viewGeometryOf } from '@swf/presentation';
import { afterEach, describe, expect, it } from 'vitest';
import { commands, userEvent } from 'vitest/browser';
import Host from '../src/Host.svelte';
import { Host as HostState } from '../src/host.svelte.js';

/**
 * The camera moves up and down the world as it turns round it, and the world wraps up and down as
 * it does round: a window standing anywhere in the world's height, out of the view, is brought into
 * sight by moving the camera up or down, by every way the camera is moved (a drag on the room, the
 * keys, the slider and the command), however far, past the world's top into its bottom, and by
 * every way a window is brought into view (the radar, the overview, focus). The wheel over the room
 * zooms the field of view and leaves the camera's height alone. What is on screen is what the
 * page's own hit-testing finds there (`elementFromPoint`), drawn by the DOM backend in Chromium.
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
async function visit(size = { width: 1512, height: 949 }): Promise<Visit> {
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
  // A world 40 units high, as the reader sizes it: a window can stand far out of sight above or
  // below the camera.
  const sized = await host.model.runNavigation('swf.world.size', { height: 40 });
  expect(sized, JSON.stringify(host.model.refusal)).toBe(true);
  await settle();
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

/** The camera's height in the world, wrapped by the world's height. */
function height(host: HostState): number {
  const state = host.navigation?.workspace.getState();
  if (state === undefined) {
    throw new Error('the host has no navigation');
  }
  return cameraHeight(state, VIEWPORT_ID);
}

/** The world's height, in world units. */
function worldOf(host: HostState): number {
  const state = host.navigation?.workspace.getState();
  if (state === undefined) {
    throw new Error('the host has no navigation');
  }
  return state.world.height;
}

/** The CSS pixels the panorama draws down a world unit of height now, by the host's own torus. */
function perUnit(host: HostState): number {
  const navigation = host.navigation;
  if (navigation === null) {
    throw new Error('the host has no navigation');
  }
  const view = viewGeometryOf(navigation.workspace.getState(), VIEWPORT_ID);
  const module = navigation.projections.get(view.projectionId);
  if (module === undefined) {
    throw new Error(`the host registers no projection ${view.projectionId}`);
  }
  return projectionFor(module, view).periods(view).heightScale;
}

/** The window as the page draws it, its title bar's and its card's rectangles; null when not drawn. */
function shown(): { bar: DOMRect; card: DOMRect } | null {
  const bar = document.querySelector(`[${DOM_ATTRIBUTES.titleBar}="${WINDOW}"]`);
  const card = document.querySelector(
    `[${DOM_ATTRIBUTES.layer}="ground"][${DOM_ATTRIBUTES.node}="${WINDOW}"]`,
  );
  return bar === null || card === null
    ? null
    : { bar: bar.getBoundingClientRect(), card: card.getBoundingClientRect() };
}

/** The window as the page draws it, or an Error saying it is not drawn. */
function drawn(): { bar: DOMRect; card: DOMRect } {
  const found = shown();
  if (found === null) {
    throw new Error(`${WINDOW} is not drawn`);
  }
  return found;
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
  const found = shown();
  if (found === null) {
    return { bar: false, bottom: false };
  }
  const { bar, card } = found;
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
 * A point of the panorama where only the room is, a page point, with room in the view to drag
 * `pixels` down from it (up for a negative number) and stay in the view.
 */
function background(host: HostState, view: HTMLElement, pixels = 0): [number, number] {
  const box = view.getBoundingClientRect();
  const router = host.navigation?.router;
  if (router === undefined) {
    throw new Error('the host has no navigation');
  }
  for (let y = 30; y < box.height - 30; y += 20) {
    if (y + pixels < 10 || y + pixels > box.height - 10) {
      continue;
    }
    for (let x = 30; x < box.width - 30; x += 40) {
      if (router.pick(VIEWPORT_ID, x, y).kind === 'background') {
        return [box.left + x, box.top + y];
      }
    }
  }
  throw new Error(`the panorama shows no room clear of windows to drag ${String(pixels)} px from`);
}

/**
 * Stands the window at a height in the world, at the room's nearest place, straight ahead, the
 * camera facing it at the world's level (height 0).
 */
async function stand(
  m: Visit,
  y: number,
  size: { readonly width: number; readonly height: number } = SIZE,
): Promise<void> {
  const app = m.host.navigation;
  if (app === null) {
    throw new Error('the host has no navigation');
  }
  if (app.modes.current() !== PANORAMA.id) {
    await run(m.host, 'swf.mode.switch', { mode: PANORAMA.id });
  }
  app.poseWindow(WINDOW, { heading: 0, reach: ROOM_FLOOR.nearest, y, ...size }, { preview: false });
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
    { type: 'camera.patch', id: CAMERA_ID, rotation: cameraRotation(0), position: [0, 0, 0] },
    { source: 'user' },
  );
  await m.settle();
  expect(height(m.host)).toBe(0);
}

describe('moving up and down the world (Chromium)', () => {
  /** Drags the room by `pixels` down (up for a negative number), in strokes the view can hold. */
  const dragRoom = async (m: Visit, pixels: number) => {
    const box = m.view.getBoundingClientRect();
    const stroke = (box.height / 3) * Math.sign(pixels);
    let left = pixels;
    while (Math.abs(left) > 0.5) {
      const step = Math.abs(left) > Math.abs(stroke) ? stroke : left;
      const [x, y] = background(m.host, m.view, step);
      await commands.mouse('move', x, y);
      await commands.mouse('down', x, y);
      for (let i = 1; i <= 8; i += 1) {
        await commands.mouse('move', x, y + (step * i) / 8);
      }
      await commands.mouse('up', x, y + step);
      await m.settle();
      left -= step;
    }
  };

  it('brings a window standing anywhere up or down the world into sight by every way the camera moves, the slider saying where it is', async () => {
    const m = await visit();
    const world = worldOf(m.host);
    const ways: [string, (units: number) => Promise<void>][] = [
      [
        'a drag down the room',
        async (units) => {
          await dragRoom(m, units * perUnit(m.host));
        },
      ],
      [
        'Alt and the arrows',
        async (units) => {
          m.view.focus();
          const key = units > 0 ? 'ArrowUp' : 'ArrowDown';
          for (let i = 0; i < Math.round(Math.abs(units) / DEFAULT_KEYBOARD_STEPS.raise); i += 1) {
            await userEvent.keyboard(`{Alt>}{${key}}{/Alt}`);
          }
        },
      ],
      [
        'the slider’s number',
        async (units) => {
          await userEvent.fill(handle('page.view.height.number'), String(Math.round(units)));
          await userEvent.keyboard('{Enter}');
        },
      ],
      [
        'the command',
        async (units) => {
          await run(m.host, 'swf.view.height', { height: units });
        },
      ],
    ];
    // High up the world and low down it: out of sight from its level either way.
    for (const y of [world / 2 - 4, -world / 2 + 4]) {
      for (const [way, move] of ways) {
        await stand(m, y);
        expect(onScreen(m.host, m.view), `${String(y)}, before ${way}`).toEqual({
          bar: false,
          bottom: false,
        });
        // The camera moved to the window's height: its card in the middle of the view.
        await move(y);
        await m.settle();
        expect(height(m.host), `${String(y)}, ${way}`).toBeCloseTo(y, 0);
        // The slider says where the camera stands, whichever way it was moved.
        expect(
          Number(handle('page.view.height').getAttribute('aria-valuenow')),
          `${way}: the slider`,
        ).toBeCloseTo(height(m.host), 1);
        expect(onScreen(m.host, m.view), `${String(y)}, ${way}`).toEqual({
          bar: true,
          bottom: true,
        });
      }
    }
  });

  it('moves the camera on past the world’s top into its bottom without limit, the drag and the keys alike', async () => {
    const m = await visit();
    const world = worldOf(m.host);
    // A small window just over the world's bottom: from just under its top it stands a little
    // above the camera, the short way, through the seam.
    const small = { width: 2, height: 1 };
    await stand(m, -world / 2 + 0.25, small);
    await run(m.host, 'swf.view.height', { height: world / 2 - 0.5 });
    await m.settle();
    expect(height(m.host)).toBeCloseTo(world / 2 - 0.5, 9);
    expect(onScreen(m.host, m.view)).toEqual({ bar: true, bottom: true });
    // Dragged down the room by two units, the camera goes up through the top, into the bottom,
    // the window now a little below it.
    await dragRoom(m, 2 * perUnit(m.host));
    expect(height(m.host)).toBeCloseTo(-world / 2 + 1.5, 6);
    expect(onScreen(m.host, m.view)).toEqual({ bar: true, bottom: true });
    // On round the whole world, a stroke at a time: back where it started, the window in sight.
    await dragRoom(m, world * perUnit(m.host));
    expect(height(m.host)).toBeCloseTo(-world / 2 + 1.5, 4);
    expect(onScreen(m.host, m.view)).toEqual({ bar: true, bottom: true });
    // And down through the bottom by the keys, a step at a time.
    m.view.focus();
    for (let i = 0; i < 2; i += 1) {
      await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
    }
    await m.settle();
    expect(height(m.host)).toBeCloseTo(world / 2 - 0.5, 6);
  });

  it('covers the world’s height on the slider, its top and bottom the same place, and moving is view state, never undone', async () => {
    const m = await visit();
    const world = worldOf(m.host);
    const history = m.host.navigation?.workspace.history().length;
    const slider = handle('page.view.height');
    expect(Number(slider.getAttribute('aria-valuemin'))).toBe(-world / 2);
    expect(Number(slider.getAttribute('aria-valuemax'))).toBe(world / 2);
    // Any height is a place: one past the top is as far past the bottom.
    await run(m.host, 'swf.view.height', { height: world / 2 + 1 });
    await m.settle();
    expect(height(m.host)).toBeCloseTo(-world / 2 + 1, 9);
    expect(Number(slider.getAttribute('aria-valuenow'))).toBeCloseTo(-world / 2 + 1, 6);
    expect(await m.host.model.runNavigation('swf.view.height', { height: Number.NaN })).toBe(false);
    expect(m.host.model.refusal).not.toBeNull();
    expect(m.host.navigation?.workspace.history().length).toBe(history);
  });

  it('zooms the field of view by the wheel over the room, a notch at a time within its limits, toward the pointer: a notch in and one out over the same place leave the camera where it was', async () => {
    const m = await visit();
    const app = m.host.navigation;
    if (app === null) {
      throw new Error('the host has no navigation');
    }
    const fov = () => fieldOfViewOf(app.modes.panorama());
    const slider = () => Number(handle('page.view.fov').getAttribute('aria-valuenow'));
    await run(m.host, 'swf.view.height', { height: 3 });
    await run(m.host, 'swf.view.fov', { degrees: 200 });
    await m.settle();
    const history = app.workspace.history().length;
    const notch = async ([x, y]: readonly [number, number], deltaY: number) => {
      await commands.wheel(x, y, 0, deltaY);
      await m.settle();
    };
    // A notch (120 pixels) turned up narrows the view by about a third, e^0.3, toward the pointer;
    // one turned down over the same place widens it back, the camera's height back where it was.
    const at = background(m.host, m.view);
    await notch(at, -120);
    expect(fov()).toBeCloseTo(200 * Math.exp(-0.3), 6);
    expect(slider()).toBeCloseTo(fov(), 0);
    await notch(at, 120);
    expect(fov()).toBeCloseTo(200, 6);
    expect(height(m.host)).toBeCloseTo(3, 9);
    // Turned on, wherever the room is clear, it stops at the narrowest and the widest.
    for (let i = 0; i < 10; i += 1) {
      await notch(background(m.host, m.view), -120);
    }
    expect(fov()).toBe(FIELD_OF_VIEW.min);
    for (let i = 0; i < 10; i += 1) {
      await notch(background(m.host, m.view), 120);
    }
    expect(fov()).toBe(FIELD_OF_VIEW.max);
    expect(slider()).toBe(FIELD_OF_VIEW.max);
    // Zooming is view state: nothing to undo.
    expect(app.workspace.history().length).toBe(history);
  });

  it('brings a window standing high or low in the world wholly into view, title bar and all, from the radar, the overview and focus', async () => {
    const m = await visit();
    const app = m.host.navigation;
    if (app === null) {
      throw new Error('the host has no navigation');
    }
    const world = worldOf(m.host);
    for (const y of [world / 2 - 4, -world / 2 + 4]) {
      // The radar's Centre on, the selected window brought into view.
      await stand(m, y);
      expect(onScreen(m.host, m.view), `${String(y)}, level`).not.toEqual({
        bar: true,
        bottom: true,
      });
      app.workspace.dispatch({ type: 'selection.set', ids: [WINDOW] }, { source: 'user' });
      await m.settle();
      await userEvent.click(handle('page.radar.locate'));
      await m.settle();
      expect(onScreen(m.host, m.view), `${String(y)}, the radar`).toEqual({
        bar: true,
        bottom: true,
      });

      // The overview's Centre the view on it.
      await stand(m, y);
      await run(m.host, 'swf.mode.switch', { mode: OVERVIEW.id });
      await m.settle();
      await userEvent.click(handle(`page.overview.selected.reveal#${WINDOW}`));
      await m.settle();
      expect(app.modes.current()).toBe(PANORAMA.id);
      expect(onScreen(m.host, m.view), `${String(y)}, the overview`).toEqual({
        bar: true,
        bottom: true,
      });

      // Focus, from the overview.
      await stand(m, y);
      await run(m.host, 'swf.mode.switch', { mode: OVERVIEW.id });
      await m.settle();
      await userEvent.click(handle(`page.overview.selected.focus#${WINDOW}`));
      await m.settle();
      await new Promise((resolve) => setTimeout(resolve, 400));
      await m.settle();
      expect(app.modes.current()).toBe(FOCUS_ID);
      expect(onScreen(m.host, m.view), `${String(y)}, in focus`).toEqual({
        bar: true,
        bottom: true,
      });
      await run(m.host, 'swf.focus.exit', {});
      await m.settle();
    }
  });

  it('brings the title bar of a window taller than the view to the view’s top, from the radar, the overview and a window’s actions, in a short view', async () => {
    // A short view with a panel open under it, and a card more than twice its height at the
    // room's nearest place.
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
    // Above the camera, and a little below it: either way the card, drawn more than the view's
    // height, has its title bar above the view's top, and part of it in the view.
    for (const y of [3, -1.25]) {
      for (const [way, bring] of ways) {
        if (app.modes.current() === FOCUS_ID) {
          await run(m.host, 'swf.focus.exit', {});
        }
        await stand(m, y, tall);
        app.workspace.dispatch({ type: 'selection.set', ids: [WINDOW] }, { source: 'user' });
        await m.settle();
        const box = m.view.getBoundingClientRect();
        expect(drawn().card.height, 'taller than the view').toBeGreaterThan(1.39 * box.height);
        expect(onScreen(m.host, m.view).bar, `${String(y)}, ${way}: before`).toBe(false);
        await bring();
        await m.settle();
        await new Promise((resolve) => setTimeout(resolve, 400));
        await m.settle();
        const { bar, card } = drawn();
        expect(onScreen(m.host, m.view).bar, `${String(y)}, ${way}: its title bar`).toBe(true);
        // Measured as it stands now: the outcome said above it may have moved it down the page.
        const view = m.view.getBoundingClientRect();
        if (way === 'the overview’s Focus') {
          // In focus, scaled to the view: the bar at the top of the window's outline, all of it
          // in view.
          expect(app.modes.current(), `${String(y)}, ${way}`).toBe(FOCUS_ID);
          expect(card.bottom).toBeLessThanOrEqual(view.bottom + 1);
        } else {
          // Some height brings any window's title bar in: to the view's top, as a window taller
          // than the view is brought.
          expect(app.modes.current(), `${String(y)}, ${way}`).toBe(PANORAMA.id);
          expect(
            Math.abs(bar.top - view.top),
            `${String(y)}, ${way}: the bar at the top`,
          ).toBeLessThan(2);
        }
        expect(bar.bottom).toBeLessThanOrEqual(card.top + 1);
      }
    }
  }, 60_000);
});
