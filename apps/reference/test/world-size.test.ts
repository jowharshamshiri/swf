import type { WorldRecord, WorldSize } from '@swf/core';
import { models } from '@swf/models';
import { PolicyRefusal, WORLD_SIZE } from '@swf/navigation';
import type { ScreenRect } from '@swf/presentation';
import { outlineOf, viewGeometryOf } from '@swf/presentation';
import { projectorOf, projectionFor, torus } from '@swf/projections';
import { describe, expect, it } from 'vitest';
import { CAMERA_ID } from '@swf/navigation';
import type { PolicyWorld } from './policy-world.js';
import { centreOf, note, policyWorld, VIEWPORT } from './policy-world.js';
import { PRESET_WORLD_HEIGHT, PRESET_WORLD_WIDTH } from '../src/presets.js';

/** The size every preset's scene opens its world with, and never goes below. */
const PRESET_WORLD = { width: PRESET_WORLD_WIDTH, height: PRESET_WORLD_HEIGHT };

/** A heading round the camera at the origin, in radians to the right. */
const headingOf = ([x, , z]: readonly number[]) => Math.atan2(x ?? 0, -(z ?? 0));

const windowIds = (w: PolicyWorld) =>
  [...w.ws.getState().nodes.values()].filter((n) => n.kind === 'window').map((n) => n.id);

/** Every window's outline (its card with its title bar) as the panorama draws it, by window. */
function outlines(w: PolicyWorld, presented = false): Map<string, ScreenRect> {
  const state = presented ? w.ws.getPresented() : w.ws.getState();
  const rects = new Map<string, ScreenRect>();
  for (const f of projectorOf(torus).project(
    state,
    viewGeometryOf(state, VIEWPORT),
    (id) => w.ws.surfaceGeometry(id),
    w.representation(),
  )) {
    const owner = state.surfaces.get(f.surfaceId)?.ownerNodeId;
    if (f.nativeOwner && owner !== undefined && !rects.has(owner)) {
      rects.set(owner, outlineOf(f));
    }
  }
  return rects;
}

/**
 * The pairs of windows whose outlines overlap on the torus: nearer than half their widths across
 * and half their heights down, each the shorter way round its period.
 */
function overlapping(w: PolicyWorld, presented = false): string[] {
  const state = presented ? w.ws.getPresented() : w.ws.getState();
  const view = viewGeometryOf(state, VIEWPORT);
  const { across, down } = projectionFor(torus, view).periods(view);
  const rects = [...outlines(w, presented)];
  const pairs: string[] = [];
  for (const [i, [a, [ax, ay, aw, ah]]] of rects.entries()) {
    for (const [b, [bx, by, bw, bh]] of rects.slice(i + 1)) {
      const dx = Math.abs(models.wrap(ax + aw / 2 - (bx + bw / 2), across));
      const dy = Math.abs(models.wrap(ay + ah / 2 - (by + bh / 2), down));
      // Touching is apart: a hair's slack for the arithmetic.
      if (dx < (aw + bw) / 2 - 1e-6 && dy < (ah + bh) / 2 - 1e-6) {
        pairs.push(`${a}|${b}`);
      }
    }
  }
  return pairs.sort();
}

/** Where every window stands on the wall: across and up in world units, its middle straight ahead. */
function wall(w: PolicyWorld): { id: string; across: number; up: number }[] {
  const { world } = w.ws.getState();
  const near = (v: number, middle: number, period: number) =>
    middle + models.wrap(v - middle, period);
  return windowIds(w).map((id) => {
    const c = centreOf(w.ws, id);
    return {
      id,
      across: near((headingOf(c) / (2 * Math.PI)) * world.width, world.middle.across, world.width),
      up: near(c[1], world.middle.height, world.height),
    };
  });
}

/** Every window of `before` is at its place on the wall still. */
function expectPlaces(w: PolicyWorld, before: ReturnType<typeof wall>): void {
  const now = new Map(wall(w).map((each) => [each.id, each]));
  for (const was of before) {
    expect(now.get(was.id)?.across, `${was.id} across`).toBeCloseTo(was.across, 9);
    expect(now.get(was.id)?.up, `${was.id} up`).toBeCloseTo(was.up, 9);
  }
}

const sizeOf = (world: WorldRecord): WorldSize => ({ width: world.width, height: world.height });
const size = (w: PolicyWorld): WorldSize => sizeOf(w.ws.getState().world);

const sized = (w: PolicyWorld, least: Partial<WorldSize>, preview = false) =>
  w.policies.resizeWorld(least, { preview });

/** Commits `commands` as the host's own change, outside the reader's history. */
const byHost = (w: PolicyWorld, commands: Parameters<PolicyWorld['ws']['transaction']>[0]) => {
  expect(w.ws.transaction(commands, { source: 'host', history: 'outside' }).status).toBe(
    'committed',
  );
};

/** A window created as the host opens one, `across` and `up` on the wall, `bounds` in size. */
function opened(
  w: PolicyWorld,
  id: string,
  [across, up]: readonly [number, number],
  bounds: readonly [number, number],
) {
  const reach = 3;
  const heading = (across / w.ws.getState().world.width) * 2 * Math.PI;
  byHost(w, [
    {
      type: 'node.duplicate',
      id: 'a',
      ids: { a: id },
      transform: {
        position: [reach * Math.sin(heading), up, -reach * Math.cos(heading)],
        rotation: [0, Math.sin(-heading / 2), 0, Math.cos(heading / 2)],
        scale: [1, 1, 1],
      },
    },
    { type: 'node.patch', id, bounds: [bounds[0], bounds[1], 0.01] },
  ]);
}

describe('the world’s size', () => {
  it('follows its windows: it grows for one that needs it and comes back when that one closes, no other leaving its place', () => {
    const w = policyWorld(
      [note('a', { heading: 0, reach: 3, y: 0 }), note('b', { heading: 60, reach: 3, y: 1 })],
      undefined,
      { worldGap: 0.5 },
    );
    expect(size(w)).toEqual(PRESET_WORLD);
    const before = wall(w);
    // One above the others and one below, more than a world 6 high holds.
    opened(w, 'high', [0, 2.4], [1, 3.6]);
    opened(w, 'low', [0, -2.4], [1, 3.6]);
    const grown = size(w);
    expect(grown.height).toBeGreaterThan(PRESET_WORLD.height);
    expect(Number.isInteger(grown.height)).toBe(true);
    expect(grown.width).toBe(PRESET_WORLD.width);
    expectPlaces(w, before);
    expect(overlapping(w)).toEqual([]);
    byHost(w, [{ type: 'node.delete', id: 'low', mode: 'subtree' }]);
    byHost(w, [{ type: 'node.delete', id: 'high', mode: 'subtree' }]);
    expect(size(w)).toEqual(PRESET_WORLD);
    expectPlaces(w, before);
  });

  it('grows across for a row of windows that go all the way round, and keeps the gap free at its seam', () => {
    const row = Array.from({ length: 8 }, (_, i) =>
      note(`r${String(i)}`, { heading: (i - 3.5) * 45, reach: 3, y: 0, width: 0.9 }),
    );
    const tight = policyWorld(row);
    const roomy = policyWorld(row, undefined, { worldGap: 2 });
    // With no gap asked the row is whole as it stands; with one, the world is wider by what lacks.
    expect(size(tight).width).toBe(PRESET_WORLD.width);
    expect(size(roomy).width).toBeGreaterThan(PRESET_WORLD.width);
    const places = wall(roomy).map((each) => each.across);
    const half = Math.max(...[...outlines(roomy).values()].map((rect) => rect[2])) / 80 / 2;
    const span = Math.max(...places) - Math.min(...places) + 2 * half;
    expect(size(roomy).width).toBeGreaterThanOrEqual(span + 2 - 1e-6);
    expect(size(roomy).width).toBeLessThan(span + 3);
    // Neighbours are as far apart as before.
    const was = wall(tight).map((each) => each.across);
    places.slice(1).forEach((at, i) => {
      expect(at - (places[i] ?? NaN)).toBeCloseTo((was[i + 1] ?? NaN) - (was[i] ?? NaN), 9);
    });
  });

  it('keeps its size when a window is carried across the seam while another line is free', () => {
    const w = policyWorld(
      [note('a', { heading: 0, reach: 3 }), note('b', { heading: 150, reach: 3 })],
      undefined,
      { worldGap: 0.5 },
    );
    const node = w.ws.getState().nodes.get('b');
    const turned = (degrees: number) => {
      const h = (degrees * Math.PI) / 180;
      return {
        type: 'node.patch' as const,
        id: 'b',
        transform: {
          ...(node?.transform ?? expect.fail('no window b')),
          position: [3 * Math.sin(h), 0, -3 * Math.cos(h)] as const,
        },
      };
    };
    for (const degrees of [170, 180, -170, -150]) {
      expect(w.ws.transaction([turned(degrees)], { source: 'user' }).status).toBe('committed');
      expect(size(w), String(degrees)).toEqual(PRESET_WORLD);
    }
  });

  it('is no step of undo and refuses none: a reader’s move is taken back to its place after the world grew', () => {
    const w = policyWorld(
      [note('a', { heading: 0, reach: 3 }), note('b', { heading: 40, reach: 3 })],
      undefined,
      { worldGap: 0.5 },
    );
    const before = wall(w);
    expect(
      w.ws.transaction(
        [
          {
            type: 'node.patch',
            id: 'b',
            transform: {
              position: [3, 1, 0],
              rotation: [0, 0, 0, 1],
              scale: [1, 1, 1],
            },
          },
        ],
        { source: 'user' },
      ).status,
    ).toBe('committed');
    const steps = w.ws.history().length;
    opened(w, 'high', [-1, 2.4], [6, 3.6]);
    opened(w, 'low', [-1, -2.4], [1, 3.6]);
    opened(w, 'far', [4.6, 0], [6, 0.6]);
    expect(size(w).height).toBeGreaterThan(PRESET_WORLD.height);
    expect(size(w).width).toBeGreaterThan(PRESET_WORLD.width);
    expect(w.ws.history()).toHaveLength(steps);
    const grown = size(w);
    expect(w.ws.undo({ source: 'user' }).status).toBe('committed');
    expectPlaces(w, before);
    expect(size(w)).toEqual(grown);
  });

  it('waits for a preview to end, committed or not, so what is dragged never jumps', () => {
    const w = policyWorld([note('a', { heading: 0, reach: 3 })], undefined, { worldGap: 0.5 });
    const high = (up: number) => [
      {
        type: 'node.patch' as const,
        id: 'a',
        transform: {
          position: [0, up, -3] as const,
          rotation: [0, 0, 0, 1] as const,
          scale: [1, 1, 1] as const,
        },
      },
    ];
    w.ws.preview('drag', high(1), { source: 'user' });
    byHost(w, [
      {
        type: 'node.patch',
        id: 'a',
        bounds: [1, 7, 0.01],
      },
    ]);
    expect(size(w)).toEqual(PRESET_WORLD);
    w.ws.cancelPreview('drag', 'escape');
    expect(size(w).height).toBeGreaterThan(7);
  });

  it('is the same whatever semantic depth shows of its windows', () => {
    const w = policyWorld('dense');
    const { world } = w.ws.getState();
    w.policies.configure({ enabled: { depth: false } });
    expect(w.ws.getState().world).toBe(world);
    w.policies.configure({ enabled: { depth: true }, depth: { full: 2, compact: 3 } });
    expect(w.ws.getState().world).toBe(world);
  });

  it('offers every least from a unit to eight times a new world, a unit a step, whatever its windows need', () => {
    const w = policyWorld('sparse');
    const range = w.policies.worldSize();
    expect(range.world).toBe(w.ws.getState().world);
    expect(range.world.least).toEqual(PRESET_WORLD);
    expect(range.least).toEqual(WORLD_SIZE.least);
    expect(range.most).toEqual(WORLD_SIZE.most);
    expect(range.step).toBe(WORLD_SIZE.step);
  });

  it('given a larger least is that size, live while it previews and one undoable change, every window and the camera at their places', () => {
    const w = policyWorld('sparse');
    expect(
      w.ws.transaction([{ type: 'camera.patch', id: CAMERA_ID, position: [0, 2, 0] }]).status,
    ).toBe('committed');
    const before = wall(w);
    const history = w.ws.history().length;
    sized(w, { width: 30 }, true);
    // Shown, not committed.
    expect(sizeOf(w.ws.getPresented().world)).toEqual({ width: 30, height: PRESET_WORLD.height });
    expect(size(w)).toEqual(PRESET_WORLD);
    sized(w, { width: 40 }, true);
    expect(sized(w, { width: 40, height: 9 })?.status).toBe('committed');
    expect(size(w)).toEqual({ width: 40, height: 9 });
    expect(w.ws.history()).toHaveLength(history + 1);
    expectPlaces(w, before);
    expect(w.ws.getState().cameras.get(CAMERA_ID)?.position[1]).toBe(2);
    const view = viewGeometryOf(w.ws.getState(), VIEWPORT);
    expect(projectionFor(torus, view).periods(view).across).toBeCloseTo(40 * 80, 9);
    expect(w.ws.undo({ source: 'user' }).status).toBe('committed');
    expect(size(w)).toEqual(PRESET_WORLD);
    expectPlaces(w, before);
    // Asking for the least it has changes nothing.
    expect(sized(w, { width: PRESET_WORLD.width })).toBeNull();
  });

  it('given a least its windows do not fit in is as large as they need: none overlaps that did not', () => {
    const w = policyWorld('sparse');
    const apart = overlapping(w);
    const before = wall(w);
    expect(sized(w, { width: 1, height: 1 })?.status).toBe('committed');
    const { world } = w.ws.getState();
    expect(world.least).toEqual({ width: 1, height: 1 });
    expect(world.width).toBeGreaterThan(1);
    expect(world.height).toBeGreaterThan(1);
    expect(world.width).toBeLessThanOrEqual(PRESET_WORLD.width);
    expect(overlapping(w)).toEqual(apart);
    expectPlaces(w, before);
    // An empty world is its least.
    const empty = policyWorld([]);
    expect(sized(empty, { width: 3, height: 2 })?.status).toBe('committed');
    expect(size(empty)).toEqual({ width: 3, height: 2 });
  });

  it('refuses a least that is no number or outside what it offers, naming the axis', () => {
    const w = policyWorld('sparse');
    expect(() => sized(w, { width: Number.NaN })).toThrow(/least width is a finite number/);
    expect(() => sized(w, { height: Number.POSITIVE_INFINITY })).toThrow(
      /least height is a finite number/,
    );
    expect(() => sized(w, { width: WORLD_SIZE.most.width + 1 })).toThrow(PolicyRefusal);
    expect(() => sized(w, { height: 0 })).toThrow(/least height is from 1 to 320/);
    expect(size(w)).toEqual(PRESET_WORLD);
  });
});
