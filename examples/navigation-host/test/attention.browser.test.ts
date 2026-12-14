import '@wsb/uikit/styles/uikit.scss';
import '@wsb/uikit/fonts';
import { installAutomation } from '@wsb/uikit/automation';
import { ROOT_CLASS, setAppearance, setDensity } from '@wsb/uikit/primitives';
import { mount, unmount } from 'svelte';
import type { Attention } from '@swf/core';
import type { Navigation } from '@swf/navigation';
import { mapScene, OVERVIEW, PANORAMA, radarView, toMap, VIEWPORT_ID } from '@swf/navigation';
import { RADAR_GAUGE, RADAR_MARGIN } from '@swf/navigation-ui';
import { afterEach, describe, expect, it } from 'vitest';
import Host from '../src/Host.svelte';
import { Host as HostState } from '../src/host.svelte.js';

/**
 * A window's attention mark as the whole navigation experience shows it: set through the
 * framework's public API, it is said on the window's title bar, badged on its radar dot and on its
 * overview card (whose list row says it, its icon in the kit's tone), each in the kit's tone colour;
 * cleared, it is gone from all three.
 */

const visits: { host: HostState; page: ReturnType<typeof mount>; root: HTMLElement }[] = [];

afterEach(async () => {
  for (const visit of visits.splice(0)) {
    await visit.host.dispose();
    await unmount(visit.page);
    visit.root.remove();
  }
});

async function visit(): Promise<{ host: HostState; app: Navigation; settle: () => Promise<void> }> {
  const html = document.documentElement;
  html.classList.add(ROOT_CLASS);
  setAppearance(html, 'light');
  setDensity(html, 'default');
  const root = document.createElement('div');
  root.style.setProperty('position', 'absolute');
  root.style.setProperty('inset', '0 auto auto 0');
  root.style.setProperty('width', '1280px');
  root.style.setProperty('height', '900px');
  document.body.append(root);
  const host = new HostState(document);
  const page = mount(Host, { target: root, props: { host } });
  visits.push({ host, page, root });
  const driver = installAutomation(root, () => 'host');
  await host.started();
  expect(host.problem).toBeNull();
  const app = host.navigation;
  if (app === null) {
    throw new Error('the host has no navigation');
  }
  const settle = async () => {
    await driver.settled();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await driver.settled();
  };
  await settle();
  return { host, app, settle };
}

/** The element a kit handle marks, or null. */
const handle = (name: string) => document.querySelector<HTMLElement>(`[data-wsb="${name}"]`);

/** A colour token of the kit as this page resolves it, as `rgb(r, g, b)`. */
function token(name: string): string {
  const probe = document.createElement('span');
  probe.style.setProperty('color', `var(${name})`);
  document.body.append(probe);
  try {
    return getComputedStyle(probe).color;
  } finally {
    probe.remove();
  }
}

/** The colour a canvas is drawn in at a point of the page, as `rgb(r, g, b)`. */
function pixel(canvas: HTMLCanvasElement, x: number, y: number): string {
  const box = canvas.getBoundingClientRect();
  const ratio = canvas.width / box.width;
  const g = canvas.getContext('2d');
  if (g === null) {
    throw new Error('the canvas has no 2D context');
  }
  const [r = 0, gr = 0, b = 0] = g.getImageData(
    Math.round((x - box.left) * ratio),
    Math.round((y - box.top) * ratio),
    1,
    1,
  ).data;
  return `rgb(${String(r)}, ${String(gr)}, ${String(b)})`;
}

/** The radar's canvas, and where a window's dot is on the page. */
function radarDot(
  app: Navigation,
  id: string,
): { canvas: HTMLCanvasElement; x: number; y: number } {
  const canvas = document.querySelector<HTMLCanvasElement>('[data-wsb="page.radar"] canvas');
  if (canvas === null) {
    throw new Error('no radar');
  }
  const box = canvas.getBoundingClientRect();
  const scene = mapScene(app.workspace.getPresented(), VIEWPORT_ID, app.windows.partOfKey);
  const view = radarView(scene, box.width, box.height, RADAR_MARGIN, RADAR_GAUGE.room);
  const [x, y] = toMap(view, ...ground(scene, id));
  return { canvas, x: box.left + x, y: box.top + y };
}

function ground(scene: ReturnType<typeof mapScene>, id: string): [number, number] {
  const marker = scene.markers.find((m) => m.id === id);
  if (marker === undefined) {
    throw new Error(`no radar dot for "${id}"`);
  }
  return [marker.x, marker.z];
}

/** What the page shows of a window's mark on its title bar, its radar dot and its overview card. */
interface Shown {
  readonly bar: { readonly sentence: string; readonly fill: string } | null;
  readonly radar: string;
}

function onBarAndRadar(app: Navigation, id: string): Shown {
  // The bar as drawn where the window is in view (a copy across the seam is drawn too, or hidden).
  const bars = [...document.querySelectorAll<HTMLElement>(`[data-swf-title-bar="${id}"]`)].filter(
    (bar) => bar.getBoundingClientRect().width > 0,
  );
  if (bars.length === 0) {
    throw new Error(`no title bar drawn for "${id}"`);
  }
  const marks = bars.flatMap((bar) => {
    const mark = bar.querySelector<HTMLElement>('[data-swf-attention]');
    const box = mark?.getBoundingClientRect();
    return mark == null || box === undefined || box.width === 0 || box.height === 0
      ? []
      : [{ sentence: mark.textContent, fill: getComputedStyle(mark).backgroundColor }];
  });
  const dot = radarDot(app, id);
  return {
    bar: marks[0] ?? null,
    // The badge's centre: right of and above the dot, clear of its focus ring.
    radar: pixel(dot.canvas, dot.x + 10, dot.y - 10),
  };
}

function onOverview(id: string): {
  readonly says: string | null;
  readonly marks: boolean;
  readonly badge: string;
  readonly row: { readonly says: string | null; readonly icon: string };
} {
  const unit = handle(`page.overview.board.unit#${id}`);
  const canvas = document.querySelector<HTMLCanvasElement>(
    '[data-wsb="page.overview.board"] canvas',
  );
  if (unit === null || canvas === null) {
    throw new Error(`no overview card for "${id}"`);
  }
  const box = unit.getBoundingClientRect();
  const row = handle(`page.overview.tile#${id}`);
  const icon = row?.querySelector<HTMLElement>('.wsb-list-item__icon');
  if (row == null || icon == null) {
    throw new Error(`no overview row for "${id}"`);
  }
  return {
    says: unit.querySelector('.wsb-stage__unit-content strong')?.textContent ?? null,
    // Its group, kind and parts, which a marked card leaves to its row: it holds two lines.
    marks: unit.querySelector('.wsb-stage__unit-content ul') !== null,
    // The badge's centre: inside the card's top right corner.
    badge: pixel(canvas, box.right - 9, box.top + 9),
    row: {
      says: row.querySelector('.wsb-list-item__description')?.textContent.trim() ?? null,
      icon: getComputedStyle(icon).color,
    },
  };
}

describe('a window’s attention mark', () => {
  it('shows on its title bar, its radar dot and its overview card, in the kit’s tones, and is gone from all three once cleared', async () => {
    const { host, app, settle } = await visit();
    // The title bar as the DOM backend draws it (the geometry backend's is drawn on its canvas).
    if (host.model.status?.backend !== 'dom') {
      expect(await host.model.runNavigation('swf.backend.switch', { backend: 'dom' })).toBe(true);
      await settle();
    }
    expect(host.model.status?.backend).toBe('dom');
    const id = 'run';
    // In view, so its title bar is drawn.
    expect(await host.model.runNavigation('swf.window.reveal', { id })).toBe(true);
    await settle();
    const waitingInk = token('--vscode-editorWarning-foreground');
    const alertInk = token('--vscode-errorForeground');
    const set = async (attention: Attention | null) => {
      expect(
        app.workspace.dispatch({ type: 'attention.set', id, attention }, { history: 'outside' })
          .status,
      ).toBe('committed');
      await settle();
    };

    // Unmarked: nothing on the bar, and the radar has no badge in either tone.
    const before = onBarAndRadar(app, id);
    expect(before.bar).toBeNull();
    expect([waitingInk, alertInk]).not.toContain(before.radar);

    await set({ tone: 'waiting', sentence: 'Waiting for a permission prompt' });
    expect(onBarAndRadar(app, id)).toEqual({
      bar: { sentence: 'Waiting for a permission prompt', fill: waitingInk },
      radar: waitingInk,
    });
    await set({ tone: 'alert', sentence: 'The build failed' });
    expect(onBarAndRadar(app, id)).toEqual({
      bar: { sentence: 'The build failed', fill: alertInk },
      radar: alertInk,
    });

    // The overview: the card badged and saying the sentence, then where the window is, in place of
    // its marks; its row saying it before the groups the window is in, beside an icon in the tone.
    expect(await host.model.runNavigation('swf.mode.switch', { mode: OVERVIEW.id })).toBe(true);
    await settle();
    expect(onOverview(id)).toEqual({
      says: 'The build failed',
      marks: false,
      badge: alertInk,
      row: { says: 'The build failed · In Desk', icon: alertInk },
    });
    await set({ tone: 'waiting', sentence: 'Waiting for an answer' });
    expect(onOverview(id)).toEqual({
      says: 'Waiting for an answer',
      marks: false,
      badge: waitingInk,
      row: { says: 'Waiting for an answer · In Desk', icon: waitingInk },
    });

    // Cleared: gone from the card, its row, the bar and the radar.
    await set(null);
    const cleared = onOverview(id);
    expect(cleared.says).toBeNull();
    expect(cleared.marks).toBe(true);
    expect(cleared.row.says).toBe('In Desk');
    expect([waitingInk, alertInk]).not.toContain(cleared.row.icon);
    expect([waitingInk, alertInk]).not.toContain(cleared.badge);
    expect(await host.model.runNavigation('swf.mode.switch', { mode: PANORAMA.id })).toBe(true);
    await settle();
    const after = onBarAndRadar(app, id);
    expect(after.bar).toBeNull();
    expect([waitingInk, alertInk]).not.toContain(after.radar);
  });
});
