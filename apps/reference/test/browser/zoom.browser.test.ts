import { READABLE_SCALE, ROOM_FLOOR, WHEEL_REST_MS } from '@swf/interaction';
import { createMemoryStore } from '@swf/persistence';
import { viewGeometryOf } from '@swf/presentation';
import { headingOf, projectionFor, projectorOf } from '@swf/projections';
import { describe, expect, it } from 'vitest';
import { commands, page, server } from 'vitest/browser';
import type { ReferenceApp } from '../../src/app.js';
import type { Mounted } from './shell-harness.js';
import { start } from './shell-harness.js';

declare module 'vitest/browser' {
  interface BrowserCommands {
    wheel: (
      x: number,
      y: number,
      deltaX: number,
      deltaY: number,
      modifiers?: readonly string[],
    ) => Promise<void>;
    pinch: (x: number, y: number, scale: number) => Promise<void>;
    touch: (
      phase: 'start' | 'move' | 'end',
      points: readonly { id: number; x: number; y: number }[],
    ) => Promise<void>;
  }
}

/**
 * Zooming the panorama toward the pointer, as an image viewer or a map zooms: the place of the world
 * under the pointer stays under it while the view zooms in and out, by the wheel, a trackpad's pinch
 * or two fingers on a touchscreen (toward their middle), near the view's edges and across the
 * world's seams; a zoom with no pointer keeps the view's middle. A lens magnifies everything about
 * the point it zooms toward by the same factor, so each window's card, drawn at its place, is drawn
 * that factor farther from the point: that is what is measured, on every card in view.
 */

type Point = readonly [number, number];
type App = Mounted & { app: ReferenceApp };

async function visit(): Promise<App> {
  await page.viewport(1512, 949);
  const m = await start(
    '?preset=studio&backend=geometry',
    { store: createMemoryStore() },
    { size: { width: 1512, height: 949 } },
  );
  const app = m.model.app;
  if (app === null) {
    throw new Error('no application');
  }
  // The world the panorama's size, so at the whole circle its seams lie at the view's edges.
  const view = viewGeometryOf(app.workspace.getState(), app.viewport.viewportId);
  const torus = app.projections.get(view.projectionId);
  if (torus === undefined) {
    throw new Error('no panorama projection');
  }
  const unit = projectionFor(torus, view).periods(view).heightScale;
  expect(
    app.workspace.transaction(
      [{ type: 'world.set', width: view.width / unit, height: view.height / unit }],
      { source: 'host', history: 'outside' },
    ).status,
  ).toBe('committed');
  await m.settle();
  return { ...m, app };
}

/** The centre of every card the view draws, by the surface it shows. */
function centresOf(app: ReferenceApp): Map<string, Point[]> {
  const state = app.workspace.getState();
  const view = viewGeometryOf(state, app.viewport.viewportId);
  const torus = app.projections.get(view.projectionId);
  if (torus === undefined) {
    throw new Error('no panorama projection');
  }
  const centres = new Map<string, Point[]>();
  for (const f of projectorOf(torus).project(
    state,
    view,
    (id) => app.workspace.surfaceGeometry(id),
    app.viewport.representation(),
  )) {
    const [x, y, w, h] = f.card;
    centres.set(f.surfaceId, [...(centres.get(f.surfaceId) ?? []), [x + w / 2, y + h / 2]]);
  }
  return centres;
}

/** The panorama's field of view, in degrees. */
function fovOf(app: ReferenceApp): number {
  const config = app.workspace.getState().viewports.get(app.viewport.viewportId)?.projection
    .config as Readonly<Record<string, unknown>> | undefined;
  const horizontal = config?.['horizontal'];
  if (typeof horizontal !== 'number') {
    throw new Error('the view shows no panorama');
  }
  return horizontal;
}

/** The camera's heading in degrees, and its height. */
function cameraOf(app: ReferenceApp): { heading: number; height: number } {
  const state = app.workspace.getState();
  const id = state.viewports.get(app.viewport.viewportId)?.cameraId;
  const camera = id === undefined ? undefined : state.cameras.get(id);
  if (camera === undefined) {
    throw new Error('no camera');
  }
  return { heading: (headingOf(camera.rotation) * 180) / Math.PI, height: camera.position[1] };
}

/**
 * How far, at worst, each card drawn now lies from where a lens zooming `k` times about `about`
 * puts the card drawn before, across every card whose place lands in the view, and how many were
 * measured.
 */
function lensMiss(
  before: Map<string, Point[]>,
  after: Map<string, Point[]>,
  about: Point,
  k: number,
  size: { width: number; height: number },
): { worst: number; measured: number } {
  let worst = 0;
  let measured = 0;
  for (const [surface, centres] of before) {
    for (const [cx, cy] of centres) {
      const ex = about[0] + (cx - about[0]) * k;
      const ey = about[1] + (cy - about[1]) * k;
      if (ex < 10 || ex > size.width - 10 || ey < 10 || ey > size.height - 10) {
        continue;
      }
      const nearest = Math.min(
        ...(after.get(surface) ?? []).map(([ax, ay]) => Math.hypot(ax - ex, ay - ey)),
      );
      worst = Math.max(worst, nearest);
      measured += 1;
    }
  }
  return { worst, measured };
}

/**
 * Whether a point of the view is its background, as the page shows it: no window under it, and the
 * view itself the topmost there (not the shell's splitter along its edge).
 */
function clearAt(app: ReferenceApp, [x, y]: Point, precision: 'fine' | 'coarse' = 'fine'): boolean {
  const box = app.root.getBoundingClientRect();
  return (
    app.router.pick(app.viewport.viewportId, x, y, undefined, precision).kind === 'background' &&
    app.root.contains(document.elementFromPoint(box.left + x, box.top + y))
  );
}

/** A point of the view's background within 160 px of `near`, the nearest found. */
function clearNear(app: ReferenceApp, near: Point): Point {
  const { width, height } = app.root.getBoundingClientRect();
  for (let r = 0; r <= 160; r += 4) {
    for (let a = 0; a < 32; a += 1) {
      const x = Math.min(width - 1, Math.max(1, near[0] + r * Math.cos((a * Math.PI) / 16)));
      const y = Math.min(height - 1, Math.max(1, near[1] + r * Math.sin((a * Math.PI) / 16)));
      const at: Point = [Math.round(x), Math.round(y)];
      if (clearAt(app, at)) {
        return at;
      }
    }
  }
  throw new Error(`no background near ${String(near)}`);
}

/** On the page, a point of the view. */
function onPage(app: ReferenceApp, [x, y]: Point): Point {
  const box = app.root.getBoundingClientRect();
  return [box.left + x, box.top + y];
}

/** Zooms by the wheel over a point of the view, and measures the lens it zoomed by there. */
async function wheelAt(m: App, at: Point, deltaY: number, modifiers: readonly string[] = []) {
  const before = centresOf(m.app);
  const from = fovOf(m.app);
  const [px, py] = onPage(m.app, at);
  await commands.wheel(px, py, 0, deltaY, modifiers);
  await m.settle();
  const k = from / fovOf(m.app);
  const { width, height } = m.app.root.getBoundingClientRect();
  return { k, ...lensMiss(before, centresOf(m.app), at, k, { width, height }) };
}

/** The page's own zoom: the pinch-zoom scale and the device pixels a CSS pixel spans. */
function pageZoom(): { scale: number; ratio: number } {
  return { scale: window.visualViewport?.scale ?? 1, ratio: window.devicePixelRatio };
}

describe('zooming toward the pointer', () => {
  it('keeps the place under the pointer under it, within a pixel, as the wheel zooms in and out, anywhere over the view and near its edges', async () => {
    const m = await visit();
    const { width, height } = m.app.root.getBoundingClientRect();
    for (const near of [
      [width * 0.3, height * 0.4],
      [6, 6],
      [width - 6, 6],
      [6, height - 6],
      [width - 6, height - 6],
    ] as const) {
      // In, then out where the room is clear once zoomed in: the cards have grown about the point.
      const at = clearNear(m.app, near);
      const zoomIn = await wheelAt(m, at, -120);
      expect(zoomIn.k, `in at ${String(at)}`).toBeGreaterThan(1.2);
      expect(zoomIn.measured, `in at ${String(at)}`).toBeGreaterThanOrEqual(3);
      expect(zoomIn.worst, `in at ${String(at)}`).toBeLessThanOrEqual(1);
      const back = clearNear(m.app, near);
      const zoomOut = await wheelAt(m, back, 120);
      expect(zoomOut.k, `out at ${String(back)}`).toBeLessThan(0.85);
      expect(zoomOut.measured, `out at ${String(back)}`).toBeGreaterThanOrEqual(3);
      expect(zoomOut.worst, `out at ${String(back)}`).toBeLessThanOrEqual(1);
    }
  });

  it('keeps the place under the pointer under it across the seams of the world, round and up and down', async () => {
    const m = await visit();
    const worldHeight = m.app.workspace.getState().world.height;
    // Facing nearly behind, high up: zoomed toward the view's top left corner, the camera turns
    // past the half turn to its left and rises past the world's top, each wrapping.
    expect(await m.model.run('swf.view.heading', { degrees: -170 })).toBe(true);
    expect(await m.model.run('swf.view.height', { height: worldHeight / 2 - 0.2 })).toBe(true);
    await m.settle();
    const corner: Point = [8, 8];
    const steps: { k: number; worst: number; measured: number }[] = [];
    steps.push(await wheelAt(m, clearNear(m.app, corner), -120));
    const turned = cameraOf(m.app);
    expect(steps[0]?.k, 'zoomed in').toBeGreaterThan(1.2);
    expect(turned.heading, 'turned past the half turn').toBeGreaterThan(0);
    expect(turned.height, 'risen past the top').toBeLessThan(0);
    steps.push(await wheelAt(m, clearNear(m.app, corner), -120));
    steps.push(await wheelAt(m, clearNear(m.app, corner), 120));
    steps.push(await wheelAt(m, clearNear(m.app, corner), 120));
    for (const [i, step] of steps.entries()) {
      expect(step.measured, `step ${String(i)}`).toBeGreaterThanOrEqual(3);
      expect(step.worst, `step ${String(i)}`).toBeLessThanOrEqual(1);
    }
    expect(fovOf(m.app)).toBeCloseTo(360, 6);
  });

  it.runIf(server.browser === 'chromium')(
    'zooms toward the pointer by a trackpad pinch, never zooming the page',
    async () => {
      const m = await visit();
      const page0 = pageZoom();
      const { width, height } = m.app.root.getBoundingClientRect();
      const at = clearNear(m.app, [width * 0.7, height * 0.3]);
      const before = centresOf(m.app);
      const [px, py] = onPage(m.app, at);
      await commands.pinch(px, py, 1.6);
      await m.settle();
      const k = 360 / fovOf(m.app);
      expect(k).toBeGreaterThan(1.05);
      const lens = lensMiss(before, centresOf(m.app), at, k, { width, height });
      expect(lens.measured).toBeGreaterThanOrEqual(3);
      expect(lens.worst).toBeLessThanOrEqual(1);
      expect(pageZoom()).toEqual(page0);
    },
  );

  it.runIf(server.browser === 'chromium')(
    'zooms toward the middle of two fingers on a touchscreen as they spread, never zooming the page',
    async () => {
      const m = await visit();
      const page0 = pageZoom();
      const { width, height } = m.app.root.getBoundingClientRect();
      // A row of the room clear of windows where both fingers go down.
      // As a finger picks: its reach is a finger's, wider than the mouse's.
      const clear = (x: number, y: number) => clearAt(m.app, [x, y], 'coarse');
      let middle: Point | null = null;
      for (let y = 10; y < height - 10 && middle === null; y += 10) {
        for (let x = 60; x < width - 60 && middle === null; x += 10) {
          if (clear(x - 40, y) && clear(x + 40, y)) {
            middle = [x, y];
          }
        }
      }
      if (middle === null) {
        throw new Error('no room clear for two fingers');
      }
      const at = middle;
      const before = centresOf(m.app);
      const fingers = (spread: number) => {
        const [x, y] = onPage(m.app, at);
        return [
          { id: 1, x: x - spread, y },
          { id: 2, x: x + spread, y },
        ];
      };
      await commands.touch('start', fingers(40));
      for (const spread of [50, 60, 70, 80]) {
        await commands.touch('move', fingers(spread));
      }
      await commands.touch('end', []);
      await m.settle();
      // Spread to twice as far apart: the view narrowed to half its field of view.
      expect(fovOf(m.app)).toBeCloseTo(180, 6);
      const lens = lensMiss(before, centresOf(m.app), at, 2, { width, height });
      expect(lens.measured).toBeGreaterThanOrEqual(3);
      expect(lens.worst).toBeLessThanOrEqual(1);
      expect(pageZoom()).toEqual(page0);
    },
  );

  it('keeps the view’s middle where it is when zoomed with no pointer: by its field of view and by the zoom command', async () => {
    const m = await visit();
    const { width, height } = m.app.root.getBoundingClientRect();
    const middle: Point = [width / 2, height / 2];
    const camera = cameraOf(m.app);
    let before = centresOf(m.app);
    expect(await m.model.run('swf.view.fov', { degrees: 180 })).toBe(true);
    await m.settle();
    let lens = lensMiss(before, centresOf(m.app), middle, 2, { width, height });
    expect(lens.measured).toBeGreaterThanOrEqual(3);
    expect(lens.worst).toBeLessThanOrEqual(1);
    expect(cameraOf(m.app)).toEqual(camera);
    before = centresOf(m.app);
    const result = m.app.router.dispatch({
      kind: 'command',
      command: 'view.zoom',
      args: { factor: 0.5 },
      deviceId: 'test',
      timestamp: performance.now(),
    });
    expect(result.operation?.outcome).toMatchObject({ status: 'committed' });
    await m.settle();
    expect(fovOf(m.app)).toBeCloseTo(90, 9);
    lens = lensMiss(before, centresOf(m.app), middle, 2, { width, height });
    expect(lens.measured).toBeGreaterThanOrEqual(3);
    expect(lens.worst).toBeLessThanOrEqual(1);
    expect(cameraOf(m.app)).toEqual(camera);
  });

  it('zooms the view by the wheel over a window too small to read, scrolling nothing of it, and keeps one scroll zooming as the window grows past where it can be read', async () => {
    await page.viewport(1512, 949);
    const m = await start(
      '?preset=sparse&backend=dom',
      { store: createMemoryStore() },
      { size: { width: 1512, height: 949 } },
    );
    const app = m.model.app;
    if (app === null) {
      throw new Error('no application');
    }
    // Every window shows its content, as wsb's room shows it, at the whole circle.
    app.policies.configure({ enabled: { depth: false } });
    expect(await m.model.run('swf.view.fov', { degrees: 360 })).toBe(true);
    await m.settle();
    const { threshold, slack } = READABLE_SCALE;
    const box = app.root.getBoundingClientRect();
    /** The scale the window under a point of the view is drawn at, when its live content is there. */
    const scaleAt = ([x, y]: Point): number | null => {
      const hit = app.router.pick(app.viewport.viewportId, x, y);
      return hit.kind === 'hit' && hit.region === 'content' ? hit.target.scale : null;
    };
    // A note sent to the far end of the room, drawn too small to read there, made to scroll.
    const middleOf = (element: Element): Point => {
      const r = element.getBoundingClientRect();
      return [r.left + r.width / 2 - box.left, r.top + r.height / 2 - box.top];
    };
    const note = app.root.querySelector<HTMLElement>('[data-reference-content]');
    const picked =
      note === null ? null : app.router.pick(app.viewport.viewportId, ...middleOf(note));
    if (note === null || picked?.kind !== 'hit') {
      throw new Error('no note in view');
    }
    const nodeId = picked.target.nodeId;
    const reach = app.poseOf(nodeId)?.reach ?? NaN;
    const moved = app.router.dispatch({
      kind: 'command',
      command: 'node.move',
      args: { nodeId, viewportId: app.viewport.viewportId, floor: ROOM_FLOOR.farthest - reach },
      deviceId: 'test',
      timestamp: performance.now(),
    });
    expect(moved.operation?.outcome).toMatchObject({ status: 'committed' });
    await m.settle();
    const at = middleOf(note);
    expect(scaleAt(at)).toBeLessThan(threshold - slack);
    expect(note.contains(document.elementFromPoint(...onPage(app, at)))).toBe(true);
    note.style.setProperty('overflow', 'auto');
    const tall = document.createElement('div');
    tall.style.setProperty('height', '4000px');
    note.append(tall);
    note.scrollTop = 0;
    const [px, py] = onPage(app, at);
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    // One scroll: ticks well within the wheel's rest of each other, the pointer still.
    let fov = fovOf(app);
    let ticks = 0;
    let pastIt = 0;
    while (pastIt < 3) {
      await commands.wheel(px, py, 0, -60);
      await frame();
      ticks += 1;
      expect(fovOf(app), `tick ${String(ticks)}`).toBeLessThan(fov);
      expect(note.scrollTop, `tick ${String(ticks)}`).toBe(0);
      fov = fovOf(app);
      // The note stays under the pointer as the view zooms toward it, and grows.
      if ((scaleAt(at) ?? 0) > threshold + slack) {
        pastIt += 1;
      }
      expect(ticks).toBeLessThan(40);
    }
    // Once the wheel has rested, the note is large enough to read: the wheel scrolls it.
    // A browser that scrolls apart from the page (Firefox) has scrolled by now what any tick scrolled.
    await new Promise((resolve) => setTimeout(resolve, WHEEL_REST_MS + 200));
    expect(note.scrollTop, 'no tick of the scroll scrolled the note').toBe(0);
    await commands.wheel(px, py, 0, 120);
    await expect
      .poll(() => note.scrollTop, { message: 'the wheel scrolls the note once it can be read' })
      .toBeGreaterThan(0);
    expect(fovOf(app)).toBe(fov);
  });
});
