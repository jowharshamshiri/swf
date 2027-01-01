import { roomPlaceOf, standingInRoom } from '@swf/interaction';
import { models } from '@swf/models';
import type { Wall, SpiralPlaced } from '@swf/navigation';
import {
  arrangedAround,
  CAMERA_ID,
  DEFAULT_FEATURES,
  hostDistances,
  standing,
  spiralPlace,
  updateFeatures,
  wallOf,
  wallWith,
} from '@swf/navigation';
import type { ScreenRect } from '@swf/presentation';
import { outlineOf, viewGeometryOf } from '@swf/presentation';
import { projectionFor, projectorOf, torus } from '@swf/projections';
import { describe, expect, it } from 'vitest';
import type { PlannedWindow } from '../src/presets.js';
import type { PolicyWorld } from './policy-world.js';
import { note, policyWorld, VIEWPORT } from './policy-world.js';

/** Every window drawn in full whatever its distance, as a host that turns semantic depth off. */
const FULL = updateFeatures(DEFAULT_FEATURES, { enabled: { depth: false } });

/** Every window's outline (its card with its title bar) as the panorama draws it, by window. */
function drawn(w: PolicyWorld): Map<string, ScreenRect> {
  const state = w.ws.getState();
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

function rectOf(rects: ReadonlyMap<string, ScreenRect>, id: string): ScreenRect {
  const rect = rects.get(id);
  if (rect === undefined) {
    throw new Error(`window "${id}" has no outline in the panorama`);
  }
  return rect;
}

const eyeOf = (w: PolicyWorld) => w.ws.getState().cameras.get(CAMERA_ID)?.position ?? [0, 0, 0];

/** The wall a window `moving` is put on: every window shown but itself. */
function wallBut(w: PolicyWorld, moving: string): Wall {
  const state = w.ws.getState();
  const wall = wallOf(state, eyeOf(w), w.policies.measure(state));
  return wallWith(
    wall,
    wall.windows.filter((each) => each.id !== moving),
  );
}

/**
 * Put window `id` on the spiral round `base`, as a host does: where `spiralPlace` says, at the
 * size it gives, `floor` units out.
 */
function putRound(w: PolicyWorld, base: string, id: string, floor: number): SpiralPlaced {
  const state = w.ws.getState();
  const node = state.nodes.get(id);
  if (node === undefined) {
    throw new Error(`no window "${id}"`);
  }
  const eye = eyeOf(w);
  const wall = wallBut(w, id);
  const put = spiralPlace(wall, base, floor);
  if (put === null) {
    throw new Error(`no spiral round "${base}"`);
  }
  const stood = standing(wall, put, 0);
  const transform = standingInRoom(state, id, eye, stood.place);
  if (transform === null) {
    throw new Error(`window "${id}" cannot stand there`);
  }
  const done = w.ws.transaction([
    ...stood.commands,
    { type: 'node.patch', id, transform, bounds: [put.bounds[0], put.bounds[1], node.bounds[2]] },
  ]);
  expect(done.status).toBe('committed');
  return put;
}

/** How far two drawn outlines overlap, in pixels: the smaller of the overlaps across and down. */
function overlapOf(a: ScreenRect, b: ScreenRect): number {
  const across = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]);
  const down = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]);
  return Math.min(across, down);
}

/** No two of the windows `ids` overlap as drawn, beyond a thousandth of a pixel. */
function expectNoOverlap(rects: ReadonlyMap<string, ScreenRect>, ids: readonly string[]): void {
  for (const [i, a] of ids.entries()) {
    for (const b of ids.slice(i + 1)) {
      expect(overlapOf(rectOf(rects, a), rectOf(rects, b)), `${a} and ${b} overlap`).toBeLessThan(
        1e-3,
      );
    }
  }
}

/**
 * Window `b` stands against `a` on the side `side` as drawn: their facing edges on one line, and
 * the two overlapping along it, so they share an edge.
 */
function expectAgainst(
  rects: ReadonlyMap<string, ScreenRect>,
  a: string,
  b: string,
  side: 'north' | 'south' | 'west' | 'east',
): void {
  const [p, q] = [rectOf(rects, a), rectOf(rects, b)];
  const edge =
    side === 'north'
      ? p[1] - (q[1] + q[3])
      : side === 'south'
        ? q[1] - (p[1] + p[3])
        : side === 'west'
          ? p[0] - (q[0] + q[2])
          : q[0] - (p[0] + p[2]);
  expect(edge, `${b} edge to edge ${side} of ${a}`).toBeCloseTo(0, 6);
  const along =
    side === 'north' || side === 'south'
      ? Math.min(p[0] + p[2], q[0] + q[2]) - Math.max(p[0], q[0])
      : Math.min(p[1] + p[3], q[1] + q[3]) - Math.max(p[1], q[1]);
  expect(along, `${b} shares an edge with ${a}`).toBeGreaterThan(1);
}

/** Planned windows `count` of them, away from the base, to be put round it. */
function workers(count: number): PlannedWindow[] {
  return Array.from({ length: count }, (_, i) =>
    note(`w${String(i + 1).padStart(2, '0')}`, {
      heading: 100 + i * 12,
      reach: 5,
      y: 2,
      width: 1.2,
      height: 0.7,
    }),
  );
}

/** The place `i` of layer `k`, as column and row. */
const placeAt = (k: number, i: number): [number, number] => {
  const p = models.placeAt(BigInt(k), BigInt(i));
  return [Number(p.col), Number(p.row)];
};

describe('a spiral of windows (Swf.Spiral)', () => {
  it('orders each layer’s places from north, counter-clockwise round the base, corners included, each place once', () => {
    const layer = (k: number) => Array.from({ length: 8 * k }, (_, i) => placeAt(k, i));
    expect(layer(1)).toEqual([
      [0, 1],
      [-1, 1],
      [-1, 0],
      [-1, -1],
      [0, -1],
      [1, -1],
      [1, 0],
      [1, 1],
    ]);
    expect(layer(2)).toEqual([
      [0, 2],
      [-1, 2],
      [-2, 2],
      [-2, 1],
      [-2, 0],
      [-2, -1],
      [-2, -2],
      [-1, -2],
      [0, -2],
      [1, -2],
      [2, -2],
      [2, -1],
      [2, 0],
      [2, 1],
      [2, 2],
      [1, 2],
    ]);
    for (const k of [1, 2, 3, 4]) {
      const places = layer(k);
      expect(new Set(places.map((p) => p.join(','))).size, `layer ${String(k)}`).toBe(8 * k);
      for (const [col, row] of places) {
        expect(Math.max(Math.abs(col), Math.abs(row)), `(${String(col)}, ${String(row)})`).toBe(k);
      }
    }
  });

  it('puts windows round a base one by one, layer after layer from north, edge to edge without overlapping: those on its column as wide as it is drawn, those on its row as high, the rest the size of its bounds at their distance', () => {
    const w = policyWorld(
      [note('base', { heading: 0, reach: 4, y: 0, width: 2, height: 1.2 }), ...workers(12)],
      FULL,
    );
    const ids = workers(12).map((each) => each.id);
    const put = ids.map((id) => putRound(w, 'base', id, 8));
    // Layer 1's eight places in order, then layer 2's from its north.
    expect(put.map((p) => [p.col, p.row])).toEqual([
      ...Array.from({ length: 8 }, (_, i) => placeAt(1, i)),
      ...Array.from({ length: 4 }, (_, i) => placeAt(2, i)),
    ]);
    expect(put.map((p) => p.layer)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2]);
    for (const id of ids) {
      expect(roomPlaceOf(w.ws.getState(), id, eyeOf(w)).floor, `${id}'s distance`).toBeCloseTo(
        8,
        9,
      );
    }
    const rects = drawn(w);
    const at = (col: number, row: number) => {
      const i = put.findIndex((p) => p.col === col && p.row === row);
      return i < 0 ? 'base' : (ids[i] ?? 'base');
    };
    expectNoOverlap(rects, ['base', ...ids]);
    // Layer 1 closes round the base: north, west, south and east against it, each corner against
    // its two neighbours.
    expectAgainst(rects, 'base', at(0, 1), 'north');
    expectAgainst(rects, 'base', at(-1, 0), 'west');
    expectAgainst(rects, 'base', at(0, -1), 'south');
    expectAgainst(rects, 'base', at(1, 0), 'east');
    expectAgainst(rects, at(0, 1), at(-1, 1), 'west');
    expectAgainst(rects, at(-1, 0), at(-1, 1), 'north');
    expectAgainst(rects, at(-1, 0), at(-1, -1), 'south');
    expectAgainst(rects, at(0, -1), at(1, -1), 'east');
    expectAgainst(rects, at(1, 0), at(1, 1), 'north');
    expectAgainst(rects, at(0, 1), at(1, 1), 'east');
    // Layer 2 goes round layer 1 from its north.
    expectAgainst(rects, at(0, 1), at(0, 2), 'north');
    expectAgainst(rects, at(0, 2), at(-1, 2), 'west');
    expectAgainst(rects, at(-1, 1), at(-1, 2), 'north');
    expectAgainst(rects, at(-1, 2), at(-2, 2), 'west');
    expectAgainst(rects, at(-2, 2), at(-2, 1), 'south');
    // On the base's column as wide as it is drawn, on its row as high; the rest all one size,
    // smaller than the base as they stand farther out.
    const base = rectOf(rects, 'base');
    expect(rectOf(rects, at(0, 1))[2]).toBeCloseTo(base[2], 6);
    expect(rectOf(rects, at(0, 2))[2]).toBeCloseTo(base[2], 6);
    expect(rectOf(rects, at(-1, 0))[3]).toBeCloseTo(base[3], 6);
    const corner = rectOf(rects, at(-1, 1));
    expect(corner[2]).toBeLessThan(base[2]);
    expect(corner[3]).toBeLessThan(base[3]);
    for (const [col, row] of [
      [1, 1],
      [-1, -1],
      [-2, 2],
    ] as const) {
      const r = rectOf(rects, at(col, row));
      expect(r[2]).toBeCloseTo(corner[2], 6);
      expect(r[3]).toBeCloseTo(corner[3], 6);
    }
  });

  it('passes over a place another window covers, and never puts a window over it', () => {
    const w = policyWorld(
      [
        note('base', { heading: 0, reach: 4, y: 0, width: 2, height: 1.2 }),
        // Over the base's north, where the first window would go.
        note('blocker', { heading: 0, reach: 4, y: 1.3, width: 1, height: 0.5 }),
        ...workers(2),
      ],
      FULL,
    );
    const [first, second] = [putRound(w, 'base', 'w01', 8), putRound(w, 'base', 'w02', 8)];
    expect([first.col, first.row]).toEqual(placeAt(1, 1));
    expect([second.col, second.row]).toEqual(placeAt(1, 2));
    expectNoOverlap(drawn(w), ['base', 'blocker', 'w01', 'w02']);
  });

  it('arranges a base’s windows on its spiral when its style says so, at their own distance, and a base with ten windows round it as large as one with none', () => {
    const plan = [
      note('swing-1', { heading: 0, reach: 6, width: 2, height: 1.2 }),
      note('swing-2', { heading: 40, reach: 9, width: 2, height: 1.2 }),
      note('stacked', { heading: -60, reach: 3, width: 1, height: 0.6 }),
      ...workers(10),
    ];
    const ids = workers(10).map((each) => each.id);
    const baseOf = (id: string): string | null =>
      id.startsWith('w') ? 'swing-1' : id === 'stacked' ? 'swing-2' : null;
    const distanceOf = (id: string): number =>
      id.startsWith('swing') ? 4 : id.startsWith('w') ? 8 : 6;
    const w = policyWorld(plan, FULL);
    const state = w.ws.getState();
    const commands = arrangedAround(
      state,
      VIEWPORT,
      hostDistances((node) => distanceOf(node.id)),
      () => '',
      {
        stackOn: (node) => baseOf(node.id),
        style: (_node, base) => (base.id === 'swing-1' ? 'spiral' : 'stack'),
        measure: w.policies.measure(state),
        gap: 0,
        besideGap: 0.3,
      },
    );
    expect(w.ws.transaction(commands).status).toBe('committed');
    for (const { id } of plan) {
      expect(roomPlaceOf(w.ws.getState(), id, eyeOf(w)).floor, `${id}'s distance`).toBeCloseTo(
        distanceOf(id),
        9,
      );
    }
    const rects = drawn(w);
    const [one, two] = [rectOf(rects, 'swing-1'), rectOf(rects, 'swing-2')];
    expect(one[2]).toBeCloseTo(two[2], 6);
    expect(one[3]).toBeCloseTo(two[3], 6);
    expectNoOverlap(rects, ['swing-1', 'swing-2', 'stacked', ...ids]);
    // In the arrangement's order: the first north of its base, the next three round to its south,
    // the eighth closing the layer at the north-east, the ninth starting the next layer north.
    const [n, nw, west, sw, , , , ne, n2, nw2] = ids as [string, ...string[]];
    expectAgainst(rects, 'swing-1', n, 'north');
    expectAgainst(rects, n, nw ?? '', 'west');
    expectAgainst(rects, 'swing-1', west ?? '', 'west');
    expectAgainst(rects, west ?? '', sw ?? '', 'south');
    expectAgainst(rects, n, ne ?? '', 'east');
    expectAgainst(rects, n, n2 ?? '', 'north');
    expectAgainst(rects, n2 ?? '', nw2 ?? '', 'west');
    // The base stacked on still stacks: its window directly above it.
    const [stacked, base2] = [rectOf(rects, 'stacked'), two];
    const view = viewGeometryOf(w.ws.getState(), VIEWPORT);
    const rows = projectionFor(torus, view).periods(view).down;
    expect(models.wrap(base2[1] - (stacked[1] + stacked[3]), rows)).toBeCloseTo(0, 6);
  });
});
