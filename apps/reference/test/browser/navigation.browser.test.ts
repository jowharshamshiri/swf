import { worldMatrix } from '@swf/core';
import { createMemoryStore } from '@swf/persistence';
import { viewGeometryOf } from '@swf/presentation';
import { headingOf as headingOfRotation, projectionFor, torus } from '@swf/projections';
import type { Vec3 } from '@swf/math';
import { resolvePalette } from '@wsb/uikit/primitives';
import { describe, expect, it, onTestFinished } from 'vitest';
import { commands, userEvent } from 'vitest/browser';
import { ENGLISH } from '../../src/messages.js';
import {
  CAMERA_ID,
  FIELD_OF_VIEW,
  VIEWPORT_ID,
  windowsInView,
  mapScene,
  orbitHeading,
  radarView,
  toMap,
  wallOf,
} from '@swf/navigation';
import { PART_OF_KEY, PRESET_WORLD_HEIGHT, PRESET_WORLD_WIDTH } from '../../src/presets.js';
import type { ShellModel } from '../../src/shell/model.svelte.js';
import { PanoramaGuides, RADAR_GAUGE, RADAR_MARGIN } from '@swf/navigation-ui';
import { cardPoint, titleBarPoint } from './cards.js';
import { endVisits, layout, start } from './shell-harness.js';

declare module 'vitest/browser' {
  interface BrowserCommands {
    mouse: (
      action: 'move' | 'down' | 'up' | 'double' | 'release',
      x: number,
      y: number,
      modifiers?: readonly string[],
    ) => Promise<void>;
  }
}

const DEGREES = 180 / Math.PI;

/** A value the test needs to be there: it fails, naming it, when it is not. */
function there<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) {
    throw new Error(`${what} is not there`);
  }
  return value;
}
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/** Heading of a point round the camera at the origin, in degrees to the right. */
const headingOf = ([x, , z]: readonly number[]) => Math.atan2(x ?? 0, -(z ?? 0)) * DEGREES;
/** The difference between two headings, the shorter way round, in (-180, 180]. */
const turn = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;

const visit = (search = '?preset=sparse') => start(search, { store: createMemoryStore() });

function app(model: ShellModel) {
  const a = model.app;
  if (a === null) {
    throw new Error('the application has not started');
  }
  return a;
}

/** A window's world centre, as committed or as every view presents it now. */
function centreOf(model: ShellModel, id: string, presented = false): Vec3 {
  const a = app(model);
  const state = presented ? a.workspace.getPresented() : a.workspace.getState();
  const m = worldMatrix(state.nodes, id);
  if (m === undefined) {
    throw new Error(`no ${id}`);
  }
  return [m[12], m[13], m[14]];
}

const cameraDegrees = (model: ShellModel) =>
  headingOfRotation(
    there(app(model).workspace.getState().cameras.get(CAMERA_ID), 'the camera').rotation,
  ) * DEGREES;

const fieldOfView = (model: ShellModel) => {
  const config = app(model).workspace.getState().viewports.get(VIEWPORT_ID)?.projection.config as
    { horizontal: number } | undefined;
  return config?.horizontal;
};

/** The radar's drawing surface and its canvas. */
function radar(root: HTMLElement) {
  const viewport = root.querySelector<HTMLElement>('[data-wsb="page.radar"] .wsb-stage__viewport');
  const canvas = root.querySelector<HTMLCanvasElement>('[data-wsb="page.radar"] canvas');
  if (viewport === null || canvas === null) {
    throw new Error('the radar is not shown');
  }
  return { viewport, canvas };
}

/** The radar's layout of the scene now, and its box on the page. */
function radarLayout(model: ShellModel, root: HTMLElement) {
  const { viewport } = radar(root);
  const box = viewport.getBoundingClientRect();
  const scene = mapScene(app(model).workspace.getState(), VIEWPORT_ID, PART_OF_KEY);
  const view = radarView(scene, box.width, box.height, RADAR_MARGIN, RADAR_GAUGE.room);
  return { box, scene, view };
}

/** Where a window's dot is on the page, as the radar lays the scene out now. */
function dotOf(model: ShellModel, root: HTMLElement, id: string): [number, number] {
  const { box, scene, view } = radarLayout(model, root);
  const marker = scene.markers.find((m) => m.id === id);
  if (marker === undefined) {
    throw new Error(`no ${id} on the radar`);
  }
  const [x, y] = toMap(view, marker.x, marker.z);
  return [box.left + x, box.top + y];
}

/** Where the camera is on the radar, on the page. */
function cameraOnRadar(model: ShellModel, root: HTMLElement): [number, number] {
  const { box, scene, view } = radarLayout(model, root);
  const [x, y] = toMap(view, scene.camera.x, scene.camera.z);
  return [box.left + x, box.top + y];
}

/** The colour drawn at a page point of a canvas, as `r,g,b,a`. */
function pixel(canvas: HTMLCanvasElement, x: number, y: number): [number, number, number, number] {
  const box = canvas.getBoundingClientRect();
  const ratio = canvas.width / box.width;
  const g = canvas.getContext('2d');
  if (g === null) {
    throw new Error('no 2D context');
  }
  const d = g.getImageData(
    Math.round((x - box.left) * ratio),
    Math.round((y - box.top) * ratio),
    1,
    1,
  ).data;
  return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0, d[3] ?? 0];
}

/** A palette colour as `r,g,b`, as the browser resolves it. */
function rgbOf(name: string): [number, number, number] {
  const value = resolvePalette(document.documentElement)[name];
  if (value === undefined) {
    throw new Error(`no palette colour ${name}`);
  }
  const probe = document.createElement('span');
  probe.style.setProperty('color', value);
  document.body.append(probe);
  const [r = 0, g = 0, b = 0] = (getComputedStyle(probe).color.match(/\d+(\.\d+)?/g) ?? []).map(
    Number,
  );
  probe.remove();
  return [r, g, b];
}

/** A text written on the page: what it says and the box its letters take. */
interface Written {
  readonly text: string;
  readonly box: DOMRect;
}

/** Every name and reading a stage writes now, each by the box of its letters. */
function writtenOn(root: HTMLElement, stage: string): Written[] {
  return [
    ...root.querySelectorAll<HTMLElement>(
      `[data-wsb="${stage}"] .wsb-stage__unit--titled .wsb-stage__unit-title`,
    ),
  ].map((title) => {
    const range = document.createRange();
    range.selectNodeContents(title);
    return { text: title.textContent.trim(), box: range.getBoundingClientRect() };
  });
}

/** Each pair of texts whose letters overlap, said as the two texts. */
function overlapping(written: readonly Written[]): string[] {
  const pairs: string[] = [];
  written.forEach((a, i) => {
    for (const b of written.slice(i + 1)) {
      if (
        a.box.left < b.box.right &&
        b.box.left < a.box.right &&
        a.box.top < b.box.bottom &&
        b.box.top < a.box.bottom
      ) {
        pairs.push(`"${a.text}" over "${b.text}"`);
      }
    }
  });
  return pairs;
}

const near = (a: readonly number[], b: readonly number[], tolerance = 12) =>
  a.slice(0, 3).every((v, i) => Math.abs(v - (b[i] ?? 0)) <= tolerance);

/** A window's chrome in the panorama: its outline's box on the page. */
function chromeOf(root: HTMLElement, id: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(`[data-swf-layer="chrome"][data-swf-node="${id}"]`);
}

/** Where a world point is drawn in the panorama, the image nearest `nearX`, on the page. */
function panoramaPoint(model: ShellModel, point: Vec3, nearX?: number) {
  const a = app(model);
  const state = a.workspace.getState();
  const view = viewGeometryOf(state, VIEWPORT_ID);
  const eye = there(state.cameras.get(CAMERA_ID), 'the camera').position;
  const offset: Vec3 = [point[0] - eye[0], point[1] - eye[1], point[2] - eye[2]];
  const images = torus.create(view.projectionConfig).projectOffset(offset, view).images;
  const box = a.root.getBoundingClientRect();
  const best = [...images].sort(
    (p, q) =>
      Math.abs(p[0] - (nearX ?? view.width / 2)) - Math.abs(q[0] - (nearX ?? view.width / 2)),
  )[0];
  return best === undefined ? null : { x: box.left + best[0], y: box.top + best[1], view };
}

describe('the panorama’s guides', () => {
  it('draws a grid of headings and heights, the world’s level strongest and its seams dashed, says where the camera faces, and writes no word over another', async () => {
    // An empty room: no window's card keeps a word from being written.
    const { model, settle } = await visit('?preset=empty');
    const a = app(model);
    // A world 4 units high, 320 pixels at the whole circle: lower than the view, so the view
    // shows its whole height there.
    expect(
      a.workspace.transaction([{ type: 'world.set', width: PRESET_WORLD_WIDTH, height: 4 }]).status,
    ).toBe('committed');
    const guides = new PanoramaGuides({ app: a, messages: model.messages, container: a.root });
    try {
      const drawn = async () => {
        await settle();
        await nextFrame();
        await nextFrame();
        return guides.layout;
      };
      let layout = await drawn();
      // A line of heading every 15 degrees all the way round, and of height every eighth of the
      // world's height, from its bottom up.
      const world = a.workspace.getState().world.height;
      expect(layout.headings.map((l) => l.degrees)).toEqual(
        Array.from({ length: 24 }, (_, i) => -165 + i * 15),
      );
      expect(layout.heights.map((l) => l.height)).toEqual(
        Array.from({ length: 8 }, (_, i) => ((i - 4) * world) / 8),
      );
      expect(layout.headings.every((l) => l.runs.length > 0)).toBe(true);
      const view = viewGeometryOf(a.workspace.getState(), VIEWPORT_ID);
      /** The pixels a turn and the world's height span now, at the field of view the view has. */
      const periods = () => {
        const now = viewGeometryOf(a.workspace.getState(), VIEWPORT_ID);
        return projectionFor(torus, now).periods(now);
      };
      // A heading's line is a column from the view's top to its bottom: where it stands across.
      const xOf = (degrees: number) => {
        const line = layout.headings.find((l) => l.degrees === degrees);
        return line?.runs
          .flat()
          .map(([x]) => x)
          .find((x) => x >= 0 && x <= view.width);
      };
      // Straight ahead in the middle, where the camera faces; 90° to its right a quarter of a turn.
      expect(layout.facing?.degrees).toBe(0);
      expect(layout.facing?.x).toBeCloseTo(view.width / 2, 0);
      expect(xOf(0)).toBeCloseTo(view.width / 2, 0);
      expect(xOf(90)).toBeCloseTo(view.width / 2 + periods().across / 4, 0);
      const words = (l: typeof layout) => l.words.map((w) => w.text);
      expect(words(layout)).toContain(ENGLISH['guides.facing'].replace('{value}', '0'));
      expect(words(layout)).toEqual(expect.arrayContaining(['90°', '45°']));
      // Negative headings as the locale writes them, as the radar's bearings are.
      expect(words(layout)).toContain(`${model.messages.number(-90)}°`);
      const overlaps = (l: typeof layout) =>
        l.words.flatMap((w, i) =>
          l.words
            .slice(i + 1)
            .filter(
              (v) =>
                w.at[0] < v.at[0] + v.size[0] &&
                v.at[0] < w.at[0] + w.size[0] &&
                w.at[1] < v.at[1] + v.size[1] &&
                v.at[1] < w.at[1] + w.size[1],
            )
            .map((v) => `${w.text} over ${v.text}`),
        );
      expect(overlaps(layout)).toEqual([]);
      // Turned to 45°, where the camera faces is said there, and the 45° heading gives way to it.
      await model.run('swf.view.heading', { degrees: 45 });
      layout = await drawn();
      expect(layout.facing?.degrees).toBe(45);
      expect(layout.facing?.x).toBeCloseTo(view.width / 2, 0);
      expect(words(layout)).toContain(ENGLISH['guides.facing'].replace('{value}', '45'));
      expect(words(layout)).not.toContain('45°');
      expect(overlaps(layout)).toEqual([]);
      // Narrower, the grid follows the field of view: the turn twice as wide, 45° as far from the
      // middle as 90° was.
      await model.run('swf.view.heading', { degrees: 0 });
      const whole = periods();
      await model.run('swf.view.fov', { degrees: 180 });
      layout = await drawn();
      expect(periods().across).toBeCloseTo(2 * whole.across, 6);
      expect(xOf(45)).toBeCloseTo(view.width / 2 + whole.across / 4, 0);
      expect(overlaps(layout)).toEqual([]);
      // The rows follow the field of view too: a unit is drawn the same down as across, so the
      // world's height spreads as the turn does.
      const rowOf = (l: typeof layout, height: number) =>
        l.heights.find((h) => h.height === height)?.runs[0]?.[0]?.[1];
      expect(rowOf(layout, 0)).toBeCloseTo(view.height / 2, 0);
      expect(rowOf(layout, world / 8)).toBeCloseTo(view.height / 2 - periods().down / 8, 0);
      // Less than the world's whole height shown: no seam at the top and bottom.
      expect(periods().down).toBeGreaterThan(view.height);
      expect(layout.seamRows).toEqual([]);
      // The whole of it shown, and more: the world's top meets its bottom half its height above
      // and below the camera's level.
      await model.run('swf.view.fov', { degrees: 360 });
      layout = await drawn();
      const { down } = periods();
      expect(down).toBeLessThan(view.height);
      expect(layout.seamRows.length).toBeGreaterThan(0);
      for (const [i, row] of layout.seamRows.entries()) {
        expect(row).toBeCloseTo(view.height / 2 - down / 2 + i * down, 0);
      }
      expect(rowOf(layout, 0)).toBeCloseTo(view.height / 2, 0);
      // Raised a quarter of the world, the camera sees its level a quarter of the world lower.
      await model.run('swf.view.height', { height: world / 4 });
      layout = await drawn();
      expect(rowOf(layout, 0)).toBeCloseTo(view.height / 2 + down / 4, 0);
      // The world's level is drawn stronger than another line of height.
      const canvas = a.root.querySelectorAll<HTMLCanvasElement>(
        '[data-swf-layer="swf-guides"] canvas',
      );
      const ours = there(canvas[0], 'the guides’ canvas');
      // A line of height runs across the whole view: read it 45° left of where the camera faces, in
      // front of it (what lies behind is shaded over the lines), halfway between the two lines of
      // heading either side.
      const columns = layout.headings
        .flatMap((l) => l.runs.flat().map(([x]) => x))
        .filter((x) => x >= 0 && x <= view.width)
        .sort((p, q) => p - q);
      const right = columns.findIndex((x) => x >= view.width / 2 - periods().across / 8);
      const between = ((columns[right - 1] ?? 0) + (columns[right] ?? 0)) / 2;
      const across = (height: number) => {
        const y = layout.heights.find((l) => l.height === height)?.runs[0]?.[0]?.[1];
        return y === undefined ? undefined : [between, y];
      };
      const level = across(0);
      const eighth = across(world / 8);
      const box = a.root.getBoundingClientRect();
      // The pixel a point of a line lies in: a line at y = 216.5 is drawn in row 216.
      const alphaAt = (p: readonly number[] | undefined) =>
        pixel(ours, box.left + (p?.[0] ?? 0), box.top + Math.floor(p?.[1] ?? 0))[3];
      expect(alphaAt(level)).toBeGreaterThan(alphaAt(eighth));
      expect(alphaAt(eighth)).toBeGreaterThan(0);
    } finally {
      guides.dispose();
    }
  });
});

describe('the snap’s guide line', () => {
  it('draws a line in the kit’s focus colour along the edges that meet while a dragged window snaps, and none once it lets go', async () => {
    const { model, root, settle } = await visit();
    const a = app(model);
    /** A window's card on the page: its left, top, right and bottom. */
    const card = (id: string, presented = false) => {
      const nodes = (presented ? a.workspace.getPresented() : a.workspace.getState()).nodes;
      const node = there(nodes.get(id), id);
      const [w, h] = node.bounds;
      const tl = there(cardPoint(a, id, [-w / 2, h / 2], presented), `${id}'s card`);
      const br = there(cardPoint(a, id, [w / 2, -h / 2], presented, tl[0] + 1), `${id}'s card`);
      const box = a.root.getBoundingClientRect();
      return {
        left: box.left + tl[0],
        top: box.top + tl[1],
        right: box.left + br[0],
        bottom: box.top + br[1],
      };
    };
    const layer = () =>
      there(
        root.querySelector<HTMLCanvasElement>('[data-swf-layer="swf-snap-guides"] canvas'),
        'the snap guides’ canvas',
      );
    const focus = rgbOf('focusBorder');
    // window-02, taken by its title bar, brought 6 pixels right of window-01's right edge.
    const first = card('window-01');
    const second = card('window-02');
    const [bx, by] = titleBarPoint(a, 'window-02');
    const page = a.root.getBoundingClientRect();
    const x = page.left + bx;
    const y = page.top + by;
    const dx = first.right + 6 - second.left;
    const dy = first.top - second.top;
    await commands.mouse('move', x, y);
    await commands.mouse('down', x, y);
    for (let i = 1; i <= 8; i += 1) {
      await commands.mouse('move', x + (dx * i) / 8, y + (dy * i) / 8);
      await nextFrame();
    }
    await settle();
    await nextFrame();
    await nextFrame();
    // Snapped flush: its left edge on window-01's right, as drawn.
    const shown = card('window-02', true);
    expect(Math.abs(shown.left - first.right)).toBeLessThan(0.5);
    // The line runs down where the edges meet, over the windows, in the focus colour.
    const middle = (Math.max(first.top, shown.top) + Math.min(first.bottom, shown.bottom)) / 2;
    const [r, g, b, alpha] = pixel(layer(), first.right, middle);
    // Two pixels wide, centred on the edge: the pixel under it covered all but its antialiased rim.
    expect(alpha).toBeGreaterThan(200);
    for (const [i, channel] of [r, g, b].entries()) {
      expect(Math.abs(channel - (focus[i] ?? NaN))).toBeLessThanOrEqual(3);
    }
    // Nowhere else across that row.
    expect(pixel(layer(), first.right - 20, middle)[3]).toBe(0);
    expect(pixel(layer(), first.right + 20, middle)[3]).toBe(0);
    await commands.mouse('up', x + dx, y + dy);
    await settle();
    await nextFrame();
    await nextFrame();
    expect(pixel(layer(), first.right, middle)[3]).toBe(0);
  });
});

describe('a group of windows', () => {
  it('is made by Ctrl+G from the selection and broken apart by Ctrl+Shift+G, no key alone doing either, and shows its bounds in the kit’s focus colour while selected', async () => {
    const { model, root, settle } = await visit();
    const a = app(model);
    const layer = () =>
      there(
        root.querySelector<HTMLCanvasElement>('[data-swf-layer="swf-group-bounds"] canvas'),
        'the group bounds’ canvas',
      );
    /** A window's card on the page: its left, top and bottom. */
    const card = (id: string) => {
      const node = there(a.workspace.getState().nodes.get(id), id);
      const [w, h] = node.bounds;
      const tl = there(cardPoint(a, id, [-w / 2, h / 2]), `${id}'s card`);
      const bl = there(cardPoint(a, id, [-w / 2, -h / 2]), `${id}'s card`);
      const box = a.root.getBoundingClientRect();
      return { left: box.left + tl[0], top: box.top + tl[1], bottom: box.top + bl[1] };
    };
    /** The most opaque pixel of the bounds' canvas a few pixels either side of `x`, on row `y`. */
    const edgeNear = (x: number, y: number) =>
      [-2, -1, 0, 1, 2].map((d) => pixel(layer(), x + d, y)).sort((p, q) => q[3] - p[3])[0] ?? [
        0, 0, 0, 0,
      ];
    const groups = () =>
      [...a.workspace.getState().nodes.values()].filter(
        (n) => n.kind === 'group' && n.parentId === 'workspace',
      );
    const keys = async (text: string) => {
      a.root.focus();
      await userEvent.keyboard(text);
      await settle();
      await nextFrame();
      await nextFrame();
    };
    expect(
      a.workspace.transaction([{ type: 'selection.set', ids: ['window-01', 'window-02'] }]).status,
    ).toBe('committed');
    await settle();
    const before = groups().length;
    // G alone groups nothing.
    await keys('g');
    expect(groups()).toHaveLength(before);
    const history = a.workspace.history().length;
    await keys('{Control>}g{/Control}');
    expect(a.workspace.history()).toHaveLength(history + 1);
    const made = groups().filter((g) => g.childIds.includes('window-01'));
    expect(made).toHaveLength(1);
    expect(made[0]?.childIds).toEqual(['window-01', 'window-02']);
    // Its bounds run 4 pixels outside its windows' outline, in the focus colour.
    const one = card('window-01');
    const two = card('window-02');
    const leftmost = one.left < two.left ? one : two;
    const row = (leftmost.top + leftmost.bottom) / 2;
    const edge = edgeNear(Math.min(one.left, two.left) - 4, row);
    expect(edge[3]).toBeGreaterThan(200);
    const focus = rgbOf('focusBorder');
    for (const [i, channel] of edge.slice(0, 3).entries()) {
      expect(Math.abs(channel - (focus[i] ?? NaN))).toBeLessThanOrEqual(3);
    }
    // Ungrouped, the group is gone and no bounds are drawn.
    await keys('{Control>}{Shift>}g{/Shift}{/Control}');
    expect(groups().filter((g) => g.childIds.includes('window-01'))).toHaveLength(0);
    expect(a.workspace.getState().nodes.get('window-01')?.parentId).toBe('workspace');
    expect(edgeNear(Math.min(one.left, two.left) - 4, row)[3]).toBe(0);
  });
});

describe('the radar beside the panorama', () => {
  it('is shown while the panorama is in use, folds and opens again, and says what it draws', async () => {
    const { model, root, driver, settle } = await visit();
    expect(model.status?.focused).toBeNull();
    expect(driver.has('page.radar')).toBe(true);
    expect(driver.has('page.inspector')).toBe(true);
    // Its readings: the bearings round its rim, the distance of each ring.
    const units = [...root.querySelectorAll('[data-wsb^="page.radar.unit"]')].map((u) =>
      u.textContent.trim(),
    );
    for (const bearing of ['0°', '90°', '180°', '-90°']) {
      expect(units.some((u) => u.includes(bearing.replace('-', '−')) || u.includes(bearing))).toBe(
        true,
      );
    }
    expect(units.length).toBeGreaterThan(5);
    expect(root.textContent).toContain(ENGLISH['radar.legend']);
    // Folded, the inspector keeps working and the radar's controls go with it.
    driver.act('page.radar.toggle', 'press');
    await settle();
    expect(driver.has('page.radar')).toBe(false);
    expect(driver.has('page.radar.arrange')).toBe(false);
    expect(driver.has('page.inspector')).toBe(true);
    // The view's own controls stay across the top of the panorama.
    expect(driver.has('page.view.fov')).toBe(true);
    driver.act('page.radar.toggle', 'press');
    await settle();
    expect(driver.has('page.radar')).toBe(true);
  });

  it('writes every name and reading legibly, none over another, whichever window is selected and focused and wherever the camera faces', async () => {
    const { model, root, settle } = await visit('?preset=studio');
    const a = app(model);
    const ids = mapScene(a.workspace.getState(), VIEWPORT_ID, PART_OF_KEY).markers.map((m) => m.id);
    expect(ids.length).toBeGreaterThan(8);
    const overlaps: string[] = [];
    for (const heading of [0, 62, -120]) {
      await model.run('swf.view.heading', { degrees: heading });
      for (const [i, id] of ids.entries()) {
        await model.run('swf.window.inspect', { id });
        const focused = ids[(i + 3) % ids.length] ?? id;
        a.workspace.dispatch({ type: 'focus.set', id: focused }, { source: 'user' });
        await settle();
        await nextFrame();
        await nextFrame();
        const written = writtenOn(root, 'page.radar');
        // Each written whole: none cut short or wrapped out of its room.
        const clipped = [
          ...root.querySelectorAll<HTMLElement>(
            '[data-wsb="page.radar"] .wsb-stage__unit--titled .wsb-stage__unit-title',
          ),
        ].filter((t) => {
          // Cut short in its line, or wrapped past the room its unit gives it.
          const unit = t.parentElement;
          return (
            t.scrollWidth > t.clientWidth + 1 ||
            (unit !== null &&
              t.getBoundingClientRect().bottom > unit.getBoundingClientRect().bottom + 1)
          );
        });
        overlaps.push(
          ...clipped.map((t) => `heading ${String(heading)}, ${id}: "${t.textContent}" cut`),
        );
        // The selected and the focused windows' names are always written.
        for (const named of [id, focused]) {
          const label = a.workspace.getState().nodes.get(named)?.label;
          expect(written.map((w) => w.text)).toContain(label);
        }
        overlaps.push(
          ...overlapping(written).map((o) => `heading ${String(heading)}, ${id}: ${o}`),
        );
      }
    }
    expect(overlaps).toEqual([]);
  });

  it('draws the camera’s heading, what lies in front and behind, and the selected, focused and unseen windows apart', async () => {
    const { model, root, settle } = await visit('?preset=seam');
    const a = app(model);
    // window-07 is straight ahead; window-01 is on the seam straight behind.
    await model.run('swf.window.inspect', { id: 'window-07' });
    a.workspace.dispatch({ type: 'focus.set', id: 'window-04' }, { source: 'user' });
    await model.run('swf.view.fov', { degrees: 120 });
    await settle();
    await nextFrame();
    await nextFrame();
    const { canvas } = radar(root);
    const accent = rgbOf('focusBorder');
    const behindInk = rgbOf('input.background');
    const warning = rgbOf('editorWarning.foreground');
    // Selected: a dot in the selection's colour.
    const [sx, sy] = dotOf(model, root, 'window-07');
    expect(near(pixel(canvas, sx, sy), accent)).toBe(true);
    // Behind and out of view: hollow, its centre the ground behind the camera.
    const [bx, by] = dotOf(model, root, 'window-01');
    expect(
      windowsInView(a.workspace.getState(), VIEWPORT_ID, a.projections, (id) =>
        a.workspace.surfaceGeometry(id),
      ).has('window-01'),
    ).toBe(false);
    expect(near(pixel(canvas, bx, by), behindInk, 20)).toBe(true);
    // Focused: ringed in the warning colour, ten pixels out from its dot.
    const [fx, fy] = dotOf(model, root, 'window-04');
    const ring = [0, 45, 90, 135, 180, 225, 270, 315].map((d) =>
      pixel(canvas, fx + 10 * Math.cos(d / DEGREES), fy + 10 * Math.sin(d / DEGREES)),
    );
    expect(ring.some((p) => near(p, warning, 24))).toBe(true);
    // The camera's heading: the wedge the panorama shows is drawn ahead, not behind.
    const { viewport } = radar(root);
    const box = viewport.getBoundingClientRect();
    const [cx, cy] = [box.left + box.width / 2, box.top + box.height / 2];
    const ahead = pixel(canvas, cx, cy - 30);
    const behind = pixel(canvas, cx, cy + 30);
    expect(near(ahead, behind, 4)).toBe(false);
    expect(near(behind, behindInk, 20)).toBe(true);
  });

  it('moves a window dragged on it round the camera, behind it too, and the panorama follows as it goes', async () => {
    // It reads the DOM backend's own elements: the DOM backend, by name.
    const { model, root, settle } = await visit('?preset=sparse&backend=dom');
    const a = app(model);
    a.policies.configure({ enabled: { snap: false } });
    await settle();
    const id = 'window-01';
    const before = centreOf(model, id);
    expect(Math.abs(headingOf(before))).toBeLessThan(90);
    const history = a.workspace.history().length;
    const [x, y] = dotOf(model, root, id);
    const [cx, cy] = cameraOnRadar(model, root);
    // Straight through the camera's place to the other side of it: behind.
    const to: [number, number] = [2 * cx - x, 2 * cy - y];
    await commands.mouse('move', x, y);
    await commands.mouse('down', x, y);
    const headings: number[] = [];
    for (let i = 1; i <= 12; i += 1) {
      await commands.mouse('move', x + ((to[0] - x) * i) / 12, y + ((to[1] - y) * i) / 12);
      await nextFrame();
      // The panorama shows the preview as the drag goes: every view reads the presented scene.
      headings.push(headingOf(centreOf(model, id, true)));
    }
    expect(a.workspace.history()).toHaveLength(history);
    await commands.mouse('up', to[0], to[1]);
    await settle();
    const after = centreOf(model, id);
    expect(Math.abs(turn(headingOf(before), headingOf(after)))).toBeGreaterThan(150);
    expect(Math.abs(headingOf(after))).toBeGreaterThan(90);
    expect(headings.at(-1)).toBeCloseTo(headingOf(after), 6);
    expect(a.workspace.history()).toHaveLength(history + 1);
    // The panorama draws the window where it now stands: its chrome is over its new place.
    await nextFrame();
    const chrome = chromeOf(root, id);
    const at = panoramaPoint(model, after);
    expect(chrome).not.toBeNull();
    expect(at).not.toBeNull();
    const frame = there(chrome, 'its chrome').getBoundingClientRect();
    expect(Math.abs(frame.left + frame.width / 2 - there(at, 'its place').x)).toBeLessThan(
      frame.width,
    );
    // One undo puts it back.
    await model.run('swf.history.undo', {});
    expect(centreOf(model, id)[0]).toBeCloseTo(before[0], 9);
  });
});

describe('the view’s controls', () => {
  it('sets the field of view, which the panorama re-projects at once and every panoramic view keeps', async () => {
    // It reads the DOM backend's own elements: the DOM backend, by name.
    const { model, root, driver, settle } = await visit('?preset=sparse&backend=dom');
    // The camera at the window's height, so zoomed in it stays in the middle of the view down.
    await model.run('swf.view.height', { height: centreOf(model, 'window-01')[1] });
    await settle();
    const box = () => chromeOf(root, 'window-01')?.getBoundingClientRect();
    const view = () => app(model).root.getBoundingClientRect();
    /** How far the window's card is from the middle of the view, across. */
    const offCentre = () => {
      const b = box();
      return b === undefined
        ? 0
        : Math.abs(b.left + b.width / 2 - (view().left + view().width / 2));
    };
    const wide = { off: offCentre(), width: box()?.width ?? 0 };
    expect(wide.off).toBeGreaterThan(10);
    driver.act('page.view.fov', 'key', 'Home');
    await settle();
    expect(fieldOfView(model)).toBe(FIELD_OF_VIEW.min);
    await nextFrame();
    // Narrower, as a lens: the cards spread apart and each grows by the same factor.
    const zoom = 360 / FIELD_OF_VIEW.min;
    expect(offCentre() / wide.off).toBeCloseTo(zoom, 2);
    expect((box()?.width ?? 0) / wide.width).toBeCloseTo(zoom, 2);
    driver.act('page.view.fov', 'key', 'ArrowRight');
    await settle();
    expect(fieldOfView(model)).toBe(FIELD_OF_VIEW.min + 1);
    await model.run('swf.focus.enter', { id: 'window-01' });
    await settle();
    // A window in focus: the room holds still behind it, and the control says so and sets nothing.
    expect(
      root.querySelector('[data-wsb="page.view.fov"]')?.getAttribute('aria-disabled') === 'true' ||
        root.querySelector<HTMLElement>('[data-wsb="page.view.fov"]')?.hasAttribute('disabled'),
    ).toBe(true);
    expect(root.textContent).toContain(ENGLISH['view.fov.focus']);
    await model.run('swf.focus.exit', {});
    await settle();
    expect(fieldOfView(model)).toBe(FIELD_OF_VIEW.min + 1);
  });

  it('turns the camera by its heading, and the workspace by its own, as one undoable change', async () => {
    const { model, driver, settle } = await visit();
    const a = app(model);
    driver.act('page.view.heading', 'key', 'ArrowRight');
    driver.act('page.view.heading', 'key', 'ArrowRight');
    await settle();
    expect(cameraDegrees(model)).toBeCloseTo(2, 6);
    driver.act('page.view.heading', 'key', 'End');
    await settle();
    expect(Math.abs(cameraDegrees(model))).toBeCloseTo(180, 6);
    const history = a.workspace.history().length;
    const before = centreOf(model, 'window-02');
    driver.act('page.view.workspace', 'key', 'PageUp');
    await settle();
    const turned = (orbitHeading(a.workspace.getState()) ?? Number.NaN) * DEGREES;
    expect(turned).toBeGreaterThan(0);
    expect(turn(headingOf(before), headingOf(centreOf(model, 'window-02')))).toBeCloseTo(turned, 6);
    expect(a.workspace.history()).toHaveLength(history + 1);
    await model.run('swf.history.undo', {});
    expect(centreOf(model, 'window-02')[0]).toBeCloseTo(before[0], 9);
  });

  it('sets the world’s least size with its sliders, live, one undoable change each, every window kept in its place, and the size kept on the next visit', async () => {
    const store = createMemoryStore();
    const { model, driver, settle } = await start('?preset=sparse', { store, autosaveDelayMs: 0 });
    const a = app(model);
    const world = () => a.workspace.getState().world;
    const size = () => ({ width: world().width, height: world().height });
    const ids = [...a.workspace.getState().nodes.values()]
      .filter((n) => n.kind === 'window')
      .map((n) => n.id);
    /** Where each window stands, across and up, in world units. */
    const places = (m: typeof model) => {
      const { width } = app(m).workspace.getState().world;
      return ids.map((id) => {
        const p = centreOf(m, id);
        return [(headingOf(p) / (2 * Math.PI)) * width, p[1]] as const;
      });
    };
    const expectPlaces = (m: typeof model, was: ReturnType<typeof places>) => {
      for (const [i, [across, up]] of places(m).entries()) {
        expect(across, ids[i]).toBeCloseTo(was[i]?.[0] ?? NaN, 9);
        expect(up, ids[i]).toBeCloseTo(was[i]?.[1] ?? NaN, 9);
      }
    };
    const opened = { width: PRESET_WORLD_WIDTH, height: PRESET_WORLD_HEIGHT };
    expect(size()).toEqual(opened);
    expect(driver.read('page.world.width')).toMatchObject({ present: true, enabled: true });
    expect(driver.read('page.world.height')).toMatchObject({ present: true, enabled: true });
    const before = places(model);
    const history = a.workspace.history().length;

    // Wider by a page of the slider, then dragged higher: the same windows at the same places.
    driver.act('page.world.width', 'key', 'PageUp');
    await settle();
    const widened = size();
    expect(widened.width).toBeGreaterThan(opened.width);
    expect(widened.height).toBe(opened.height);
    expect(a.workspace.history()).toHaveLength(history + 1);
    driver.act('page.world.height', 'dragBy', '40,0');
    await settle();
    const raised = world();
    expect(raised.height).toBeGreaterThan(opened.height);
    expect(a.workspace.history()).toHaveLength(history + 2);
    expectPlaces(model, before);

    // Down to the smallest least: the world is as large as its windows need, and no smaller.
    driver.act('page.world.width', 'key', 'Home');
    await settle();
    expect(world().least.width).toBe(a.policies.worldSize().least.width);
    expect(world().width).toBeGreaterThan(world().least.width);
    expect(world().width).toBeLessThan(widened.width);
    expectPlaces(model, before);
    await model.run('swf.history.undo', {});
    expect(size()).toEqual({ width: raised.width, height: raised.height });

    // Saved with the space, and found as it was left on the next visit.
    expect(await model.saveAs('Sized')).toBe(true);
    await expect.poll(() => model.workspaces?.save).toBe('clean');
    const left = world();
    await endVisits();
    const next = await start('', { store, autosaveDelayMs: 0 });
    expect(next.model.workspaces?.space).toBe('Sized');
    expect(app(next.model).workspace.getState().world).toEqual(left);
    expectPlaces(next.model, before);
    expect(next.driver.read('page.world.height')).toMatchObject({ present: true });
  });

  it('switching what drags turn, camera or workspace, leaves every scene coordinate as it was', async () => {
    const { model, driver, settle } = await visit();
    driver.act('page.view.heading', 'key', 'PageUp');
    await settle();
    const before = layout(model);
    for (const target of ['orbit', 'camera', 'orbit', 'camera']) {
      driver.act(`editor.actions.navigation#${target}`, 'press');
      await settle();
      expect(model.policies?.orbit.navigation).toBe(target);
      expect(layout(model)).toEqual(before);
    }
  });
});

describe('the panorama’s scale', () => {
  /**
   * How the panorama last drew two windows: each one's pieces' widths, and how far apart their
   * nearest images are, across and down, in pixels.
   */
  function drawn(model: ShellModel, a: string, b: string) {
    const frame = there(app(model).presenter.viewport(VIEWPORT_ID)?.lastFrame(), 'a frame').frame;
    const pieces = (id: string) =>
      frame.planned
        .filter((p) => p.fragment.surfaceId === `${id}-surface`)
        .map((p) => p.fragment.bounds);
    const [of, to] = [pieces(a), pieces(b)];
    const centre = ([x, y, w, h]: readonly number[]) => ({
      x: (x ?? 0) + (w ?? 0) / 2,
      y: (y ?? 0) + (h ?? 0) / 2,
    });
    // Whole images only: a piece cut by the view's edge is narrower than the window it shows.
    const widest = (bounds: (readonly number[])[]) => Math.max(...bounds.map((r) => r[2] ?? 0));
    const whole = (bounds: (readonly number[])[]) =>
      bounds.filter((r) => Math.abs((r[2] ?? 0) - widest(bounds)) < 0.5).map(centre);
    const apart = whole(of)
      .flatMap((p) => whole(to).map((q) => ({ across: q.x - p.x, down: q.y - p.y })))
      .sort((p, q) => Math.abs(p.across) - Math.abs(q.across))[0];
    return {
      view: { width: frame.view.width, height: frame.view.height },
      widths: { of: widest(of), to: widest(to) },
      apart: there(apart, `images of ${a} and ${b}`),
    };
  }

  it('opening or closing a side panel changes how much of the world shows, never how far apart or how large its windows are drawn', async () => {
    const { model, driver, settle } = await visit();
    await settle();
    const before = drawn(model, 'window-01', 'window-02');
    // Both sides closed: the panorama's view is wider, by both panels.
    driver.act('workshop.view#scene', 'press');
    driver.act('worktree.view#inspector', 'press');
    await expect
      .poll(() => drawn(model, 'window-01', 'window-02').view.width)
      .toBeGreaterThan(before.view.width + 200);
    await settle();
    const wider = drawn(model, 'window-01', 'window-02');
    expect(Math.abs(wider.widths.of - before.widths.of)).toBeLessThan(1);
    expect(Math.abs(wider.widths.to - before.widths.to)).toBeLessThan(1);
    expect(Math.abs(wider.apart.across - before.apart.across)).toBeLessThan(1);
    expect(Math.abs(wider.apart.down - before.apart.down)).toBeLessThan(1);
    // Opened again, the view is as it was, and so is every window in it.
    driver.act('workshop.view#scene', 'press');
    driver.act('worktree.view#inspector', 'press');
    await expect
      .poll(() => drawn(model, 'window-01', 'window-02').view.width)
      .toBe(before.view.width);
    await settle();
    expect(drawn(model, 'window-01', 'window-02')).toEqual(before);
  });
});

describe('the seam', () => {
  it('turns the camera across it with every window moving on steadily, never jumping', async () => {
    const { model, root, settle } = await visit();
    await model.run('swf.view.heading', { degrees: 170 });
    await settle();
    const a = app(model);
    const width = a.root.getBoundingClientRect().width;
    // Where each window's centre is drawn, as the camera turns a degree at a time past 180.
    const xs = (): number[] =>
      [...a.workspace.getState().nodes.values()]
        .filter((n) => n.kind === 'window')
        .map((n) => panoramaPoint(model, centreOf(model, n.id))?.x ?? Number.NaN);
    let last = xs();
    const step = width / 360;
    for (let degrees = 171; degrees <= 190; degrees += 1) {
      await model.run('swf.view.heading', {
        degrees: degrees > 180 ? degrees - 360 : degrees,
      });
      await settle();
      const now = xs();
      now.forEach((x, i) => {
        // Each moves left by one degree's width, or wraps round the seam by the whole view less it.
        const moved = x - (last[i] ?? Number.NaN);
        const wrapped = ((moved % width) + width) % width;
        expect(Math.min(Math.abs(wrapped - (width - step)), Math.abs(wrapped + step))).toBeLessThan(
          0.5,
        );
      });
      last = now;
    }
    // The guides mark the seam at both edges while the whole circle is shown.
    const guides = root.querySelector<HTMLCanvasElement>('[data-swf-layer="swf-guides"] canvas');
    expect(guides).not.toBeNull();
  });

  it('carries a window dragged past one edge in at the other, its heading moving on without a jump', async () => {
    const { model, settle } = await visit('?preset=seam');
    const a = app(model);
    a.policies.configure({ enabled: { snap: false } });
    await settle();
    const box = a.root.getBoundingClientRect();
    // window-01 straddles the seam behind the camera: pressed left of its centre, near the right
    // edge, low on its card, clear of the title bars of the windows standing in front of it.
    const [cx, cy, cz] = centreOf(model, 'window-01');
    const grab = panoramaPoint(model, [cx, cy - 0.4, cz], box.width);
    const pick = a.router.pick(
      VIEWPORT_ID,
      Math.round(box.width - 20),
      Math.round(there(grab, 'its place').y - box.top),
    );
    expect(pick.kind === 'hit' ? pick.target.nodeId : null).toBe('window-01');
    const x = Math.round(box.left + box.width - 20);
    const y = Math.round(there(grab, 'its place').y);
    const headings = [headingOf(centreOf(model, 'window-01'))];
    let pointerId = -1;
    a.root.addEventListener(
      'pointerdown',
      (e) => {
        pointerId = e.pointerId;
      },
      { capture: true, once: true },
    );
    // Motion of the locked pointer, all of it made here: automation cannot move a locked pointer,
    // and whether the platform reports motion of its own as the lock takes hold is the browser's
    // affair, so what it reports is kept from the page.
    const platformMotion = (e: PointerEvent) => {
      if (e.isTrusted && document.pointerLockElement !== null) {
        e.stopImmediatePropagation();
      }
    };
    window.addEventListener('pointermove', platformMotion, { capture: true });
    onTestFinished(() => {
      window.removeEventListener('pointermove', platformMotion, { capture: true });
    });
    const lockedMotion = (movementX: number, movementY: number) =>
      a.root.dispatchEvent(
        new PointerEvent('pointermove', {
          pointerId,
          pointerType: 'mouse',
          isPrimary: true,
          buttons: 1,
          clientX: box.left + box.width - 2,
          clientY: y,
          movementX,
          movementY,
          bubbles: true,
          cancelable: true,
          composed: true,
        }),
      );
    await commands.mouse('move', x, y);
    await commands.mouse('down', x, y, ['Alt']);
    // To the view's last two pixels, where the drag locks the pointer to the view.
    for (let px = x + 4; px <= box.left + box.width - 2; px += 4) {
      await commands.mouse('move', px, y);
      await nextFrame();
      headings.push(headingOf(centreOf(model, 'window-01', true)));
    }
    await commands.mouse('move', box.left + box.width - 2, y);
    await expect.poll(() => document.pointerLockElement === a.root, { timeout: 3000 }).toBe(true);
    // The platform's own motion as the lock takes hold, to where a browser holds its pointer: it
    // moves nothing, so the heading recorded after it is the one before it.
    lockedMotion(-box.width / 2, -box.height / 2);
    await nextFrame();
    await nextFrame();
    headings.push(headingOf(centreOf(model, 'window-01', true)));
    // On past the seam by the locked mouse's motion, which is all a locked pointer reports.
    for (let step = 0; step < 16; step += 1) {
      lockedMotion(4, 0);
      await nextFrame();
      await nextFrame();
      headings.push(headingOf(centreOf(model, 'window-01', true)));
    }
    await commands.mouse('release', 0, 0);
    await expect.poll(() => document.pointerLockElement).toBeNull();
    await settle();
    // Each step moved it on by about the pointer's four pixels' worth of heading, through ±180°.
    const perStep = (4 * 360) / box.width;
    for (let i = 1; i < headings.length; i += 1) {
      expect(Math.abs(turn(headings[i - 1] ?? 0, headings[i] ?? 0))).toBeLessThan(perStep * 2.5);
    }
    expect(Math.abs(turn(headings[0] ?? 0, headings.at(-1) ?? 0))).toBeGreaterThan(perStep * 10);
  });
});

describe('how windows look', () => {
  it('marks the selected and the focused window apart, and shades what lies behind the camera', async () => {
    // It reads the DOM backend's own elements: the DOM backend, by name.
    const { model, root, settle } = await visit('?preset=seam&backend=dom');
    const a = app(model);
    await model.run('swf.window.inspect', { id: 'window-07' });
    a.workspace.dispatch({ type: 'focus.set', id: 'window-04' }, { source: 'user' });
    await settle();
    await nextFrame();
    await nextFrame();
    const outline = (id: string) =>
      chromeOf(root, id)?.firstElementChild instanceof HTMLElement
        ? getComputedStyle(there(chromeOf(root, id), id).firstElementChild as HTMLElement)
        : null;
    const selected = outline('window-07');
    const focused = outline('window-04');
    const plain = outline('window-02');
    expect(chromeOf(root, 'window-07')?.hasAttribute('data-swf-selected')).toBe(true);
    expect(chromeOf(root, 'window-04')?.hasAttribute('data-swf-focused')).toBe(true);
    expect(selected?.borderTopColor).not.toBe(focused?.borderTopColor);
    expect(selected?.borderTopColor).not.toBe(plain?.borderTopColor);
    expect(selected?.borderTopWidth).toBe('3px');
    expect(plain?.borderTopWidth).toBe('1px');
    // Behind the camera, the panorama is shaded: window-04 is there, window-07 straight ahead.
    const guides = root.querySelector<HTMLCanvasElement>('[data-swf-layer="swf-guides"] canvas');
    expect(guides).not.toBeNull();
    const behindInk = rgbOf('input.background');
    const atBehind = panoramaPoint(model, centreOf(model, 'window-04'));
    const atFront = panoramaPoint(model, centreOf(model, 'window-07'));
    const box = a.root.getBoundingClientRect();
    // Sampled above each window, where nothing but the guides is drawn, between two lines of the
    // grid (every 15 degrees: one passes through straight ahead).
    expect(
      near(
        pixel(there(guides, 'the guides'), there(atBehind, 'window-04').x + 7, box.top + 4),
        behindInk,
        20,
      ),
    ).toBe(true);
    expect(
      pixel(there(guides, 'the guides'), there(atFront, 'window-07').x + 7, box.top + 4)[3],
    ).toBe(0);
    // Out of view at a narrow field of view, a window is not drawn in the panorama at all.
    await model.run('swf.view.fov', { degrees: 120 });
    await settle();
    await nextFrame();
    expect(chromeOf(root, 'window-04')).toBeNull();
    expect(chromeOf(root, 'window-07')).not.toBeNull();
  });
});

describe('quick actions on a window', () => {
  it('brings it in front of the camera, sends it behind, centres the view on it and focuses it', async () => {
    const { model, driver, settle } = await visit();
    const a = app(model);
    await model.run('swf.view.heading', { degrees: 30 });
    await model.run('swf.window.inspect', { id: 'window-03' });
    await settle();
    const distance = Math.hypot(centreOf(model, 'window-03')[0], centreOf(model, 'window-03')[2]);
    const label = a.workspace.getState().nodes.get('window-03')?.label ?? '';
    const said = () =>
      document.querySelector(`[aria-label="${ENGLISH['outcome.label']}"]`)?.textContent ?? '';
    driver.act('page.inspector.window.front#window-03', 'press');
    await settle();
    expect(turn(30, headingOf(centreOf(model, 'window-03')))).toBeCloseTo(0, 6);
    // What it did is said over the panorama, and undo there takes it back.
    expect(said()).toContain(ENGLISH['outcome.bringFront'].replace('{label}', label));
    const before = centreOf(model, 'window-03');
    driver.act('page.outcome.undo', 'press');
    await settle();
    expect(said()).toBe('');
    expect(centreOf(model, 'window-03')).not.toEqual(before);
    driver.act('page.inspector.window.front#window-03', 'press');
    await settle();
    driver.act('page.inspector.window.behind#window-03', 'press');
    await settle();
    expect(turn(-150, headingOf(centreOf(model, 'window-03')))).toBeCloseTo(0, 6);
    expect(said()).toContain(ENGLISH['outcome.sendBehind'].replace('{label}', label));
    const at = centreOf(model, 'window-03');
    expect(Math.hypot(at[0], at[2])).toBeCloseTo(distance, 9);
    driver.act('page.inspector.window.reveal#window-03', 'press');
    await settle();
    expect(turn(cameraDegrees(model), headingOf(at))).toBeCloseTo(0, 6);
    // Turning the view is no change of the scene: nothing to undo is offered for it.
    expect(said()).toContain(ENGLISH['outcome.reveal'].replace('{label}', label));
    expect(driver.has('page.outcome.undo')).toBe(false);
    driver.act('page.inspector.window.focus#window-03', 'press');
    await settle();
    expect(model.status?.focused).not.toBeNull();
    expect(a.workspace.getState().focusedId).toBe('window-03');
    // The same actions are on each row of the windows list.
    driver.act('workshop.view#windows', 'press');
    await settle();
    expect(driver.has('page.windows.row.front#window-02')).toBe(true);
    expect(driver.has('page.windows.row.behind#window-02')).toBe(true);
  });

  it('arranges the windows round the camera and centres on the selected from the radar', async () => {
    const { model, driver, settle } = await visit();
    const history = app(model).workspace.history().length;
    driver.act('page.radar.arrange', 'press');
    await settle();
    expect(app(model).workspace.history()).toHaveLength(history + 1);
    // Side by side from straight ahead to the right, none over another.
    const { workspace, policies } = app(model);
    const scene = workspace.getState();
    const spans = wallOf(scene, [0, 0, 0], policies.measure(scene))
      .windows.map(({ outline }) => [
        outline.across - outline.width / 2,
        outline.across + outline.width / 2,
      ])
      .sort((p, q) => (p[0] ?? 0) - (q[0] ?? 0));
    expect(spans).toHaveLength(6);
    spans.slice(1).forEach(([from], i) => {
      expect((from ?? 0) - (spans[i]?.[1] ?? 0)).toBeCloseTo(0.3, 6);
    });
    await model.run('swf.window.inspect', { id: 'window-05' });
    await settle();
    driver.act('page.radar.locate', 'press');
    await settle();
    expect(turn(cameraDegrees(model), headingOf(centreOf(model, 'window-05')))).toBeCloseTo(0, 6);
  });
});

describe('the panorama’s keys for its views', () => {
  it('turns the camera with A and D, shows the views with 1 to 4 and M, and goes back with Escape', async () => {
    const { model, driver, settle } = await visit();
    const panorama = app(model).root;
    panorama.focus();
    const press = async (key: string) => {
      panorama.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
      panorama.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true }));
      await settle();
    };
    await press('d');
    expect(cameraDegrees(model)).toBeCloseTo(5, 6);
    await press('a');
    await press('a');
    expect(cameraDegrees(model)).toBeCloseTo(-5, 6);
    // F gives the selected window the whole view; Escape gives the room back.
    await model.select('window-01');
    panorama.focus();
    await press('f');
    expect(model.status?.focused).toBe('window-01');
    panorama.focus();
    await press('Escape');
    expect(model.status?.focused).toBeNull();
    // A single key acts only while the panorama has the keyboard.
    driver.act('page.radar.toggle', 'focus');
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'f', bubbles: true }),
    );
    await settle();
    expect(model.status?.focused).toBeNull();
  });
});
