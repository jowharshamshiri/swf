import { roomPlaceOf, standingInRoom } from '@swf/interaction';
import { models } from '@swf/models';
import type { ArrangeStyle, ColumnPlaced } from '@swf/navigation';
import {
  arrangedAround,
  BLOCK_LEEWAY,
  CAMERA_ID,
  columnPlace,
  DEFAULT_FEATURES,
  hostDistances,
  outlinesOf,
  updateFeatures,
} from '@swf/navigation';
import type { ScreenRect } from '@swf/presentation';
import { outlineOf, viewGeometryOf } from '@swf/presentation';
import { projectorOf, torus } from '@swf/projections';
import { describe, expect, it } from 'vitest';
import type { PlannedWindow } from '../src/presets.js';
import type { PolicyWorld } from './policy-world.js';
import { note, policyWorld, VIEWPORT } from './policy-world.js';

/** Every window drawn in full whatever its distance, as a host that turns semantic depth off. */
const FULL = updateFeatures(DEFAULT_FEATURES, { enabled: { depth: false } });

/** How far out the bases and the windows on them stand: a window on a base is drawn half as large. */
const [BASE_FLOOR, WINDOW_FLOOR] = [4, 8];

const eyeOf = (w: PolicyWorld) => w.ws.getState().cameras.get(CAMERA_ID)?.position ?? [0, 0, 0];

/** Every window's outline (its card with its title bar) as the panorama draws it, by window. */
function drawn(w: PolicyWorld): (id: string) => ScreenRect {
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
  return (id) => {
    const rect = rects.get(id);
    if (rect === undefined) {
      throw new Error(`window "${id}" has no outline in the panorama`);
    }
    return rect;
  };
}

/** No two of the windows `ids` overlap as drawn, beyond a thousandth of a pixel. */
function expectNoOverlap(rectOf: (id: string) => ScreenRect, ids: readonly string[]): void {
  for (const [i, a] of ids.entries()) {
    for (const b of ids.slice(i + 1)) {
      const [p, q] = [rectOf(a), rectOf(b)];
      const across = Math.min(p[0] + p[2], q[0] + q[2]) - Math.max(p[0], q[0]);
      const down = Math.min(p[1] + p[3], q[1] + q[3]) - Math.max(p[1], q[1]);
      expect(Math.min(across, down), `${a} and ${b} overlap`).toBeLessThan(1e-3);
    }
  }
}

/** Planned windows, `count` of them, away from the base, of a size a block gives them another in place of. */
function workers(count: number): PlannedWindow[] {
  return Array.from({ length: count }, (_, i) =>
    note(`w${String(i + 1).padStart(2, '0')}`, {
      heading: 100 + i * 8,
      reach: 5,
      y: 2,
      width: 0.5 + (i % 3) * 0.3,
      height: 0.4 + (i % 2) * 0.3,
    }),
  );
}

/** A room with one base `width` wide and `count` windows arranged on it as `style` says. */
function arranged(
  style: ArrangeStyle,
  width: number,
  count: number,
  size: readonly [number, number],
): { readonly w: PolicyWorld; readonly ids: readonly string[] } {
  const plan = workers(count);
  const w = policyWorld(
    [note('base', { heading: 0, reach: BASE_FLOOR, width, height: 0.8 }), ...plan],
    FULL,
  );
  const state = w.ws.getState();
  const commands = arrangedAround(
    state,
    VIEWPORT,
    hostDistances((node) => (node.id === 'base' ? BASE_FLOOR : WINDOW_FLOOR)),
    () => '',
    {
      stackOn: (node) => (node.id === 'base' ? null : 'base'),
      style: () => style,
      columnSize: () => size,
      measure: w.policies.measure(state),
    },
  );
  expect(w.ws.transaction(commands).status).toBe('committed');
  return { w, ids: plan.map((each) => each.id) };
}

/** Put window `id` in the block above the base, as a host opening it does. */
function put(w: PolicyWorld, id: string, size: readonly [number, number]): ColumnPlaced {
  const state = w.ws.getState();
  const eye = eyeOf(w);
  const measure = w.policies.measure(state);
  const outlines = outlinesOf(state, eye, measure).filter((each) => each.id !== id);
  const place = columnPlace(
    state,
    'base',
    'above',
    size,
    eye,
    measure,
    outlines,
    new Map(),
    WINDOW_FLOOR,
  );
  const transform = place === null ? null : standingInRoom(state, id, eye, place.place);
  if (place === null || transform === null) {
    throw new Error(`window "${id}" has no place on the base`);
  }
  const done = w.ws.transaction([
    {
      type: 'node.patch',
      id,
      transform,
      bounds: [place.bounds[0], place.bounds[1], state.nodes.get(id)?.bounds[2] ?? 0],
    },
  ]);
  expect(done.status).toBe('committed');
  return place;
}

describe('a block of columns on a base (Swf.Columns)', () => {
  it('has as many columns as fit within the base’s width and the leeway, one at least', () => {
    const count = (width: number, across: number) =>
      Number(models.columnCount(BLOCK_LEEWAY, width, across));
    // Two windows drawn 52% of the base's width are 104% of it: within the leeway.
    expect(count(8, 8 * 0.52)).toBe(2);
    expect(count(8, 8 * 0.57)).toBe(2);
    expect(count(8, 8 * 0.58)).toBe(1);
    expect(count(16, 8 * 0.52)).toBe(4);
    expect(count(8, 1)).toBe(9);
    // Wider than the base and its leeway, a window still has a column.
    expect(count(8, 20)).toBe(1);
  });

  for (const [style, side] of [
    ['stack-top', 'above'],
    ['stack-bottom', 'below'],
  ] as const) {
    for (const { width, size, count, columns } of [
      { width: 1, size: [1, 0.4], count: 5, columns: 2 },
      { width: 2, size: [1, 0.4], count: 9, columns: 4 },
      { width: 2, size: [1.4, 0.3], count: 7, columns: 3 },
      { width: 3, size: [0.8, 0.5], count: 11, columns: 8 },
      { width: 0.8, size: [2.4, 0.3], count: 3, columns: 1 },
    ] as const) {
      it(`${style} stands ${String(count)} windows ${size.join(' by ')} on a base ${String(width)} wide in ${String(columns)} columns ${side} it, row by row, within its width and the leeway`, () => {
        const { w, ids } = arranged(style, width, count, size);
        const rectOf = drawn(w);
        const base = rectOf('base');
        const first = rectOf(ids[0] ?? '');
        expect(Math.max(1, Math.floor((base[2] * (1 + BLOCK_LEEWAY)) / first[2]))).toBe(columns);
        expectNoOverlap(rectOf, ['base', ...ids]);
        const west = base[0] + base[2] / 2 - (columns * first[2]) / 2;
        ids.forEach((id, i) => {
          const [col, row] = [i % columns, Math.floor(i / columns)];
          const rect = rectOf(id);
          expect(rect[2], `${id}'s width`).toBeCloseTo(first[2], 6);
          expect(rect[3], `${id}'s height`).toBeCloseTo(first[3], 6);
          expect(rect[0], `${id} in column ${String(col)}`).toBeCloseTo(west + col * first[2], 6);
          expect(rect[1], `${id} in row ${String(row)}`).toBeCloseTo(
            side === 'above' ? base[1] - (row + 1) * first[3] : base[1] + base[3] + row * first[3],
            6,
          );
          expect(roomPlaceOf(w.ws.getState(), id, eyeOf(w)).floor).toBeCloseTo(WINDOW_FLOOR, 9);
          expect(w.ws.getState().nodes.get(id)?.bounds.slice(0, 2)).toEqual([...size]);
        });
        if (columns > 1) {
          expect(columns * first[2]).toBeLessThanOrEqual(base[2] * (1 + BLOCK_LEEWAY) + 1e-6);
        }
      });
    }
  }

  it('gives a window opened later the next place, a place a closed window left first, and never one another window covers', () => {
    const size = [1, 0.4] as const;
    const w = policyWorld(
      [note('base', { heading: 0, reach: BASE_FLOOR, y: 0, width: 1, height: 0.8 }), ...workers(6)],
      FULL,
    );
    const [a, b, c] = [put(w, 'w01', size), put(w, 'w02', size), put(w, 'w03', size)];
    expect([a, b, c].map((each) => [each.column, each.columns])).toEqual([
      [0, 2],
      [1, 2],
      [0, 2],
    ]);
    expect(b.place.height).toBeCloseTo(a.place.height, 9);
    expect(c.place.height).toBeGreaterThan(a.place.height);
    // The second window closes: the next takes its place, and the one after goes on past the third.
    expect(w.ws.transaction([{ type: 'node.delete', id: 'w02', mode: 'subtree' }]).status).toBe(
      'committed',
    );
    const d = put(w, 'w04', size);
    expect([d.column, d.place.height]).toEqual([1, b.place.height]);
    const e = put(w, 'w05', size);
    expect(e.column).toBe(1);
    expect(e.place.height).toBeCloseTo(c.place.height, 9);
    expectNoOverlap(drawn(w), ['base', 'w01', 'w03', 'w04', 'w05']);
  });

  it('passes over a place a window standing elsewhere covers', () => {
    const w = policyWorld(
      [
        note('base', { heading: 0, reach: BASE_FLOOR, y: 0, width: 1, height: 0.8 }),
        // Over the base's edge, across both columns.
        note('blocker', { heading: 0, reach: BASE_FLOOR, y: 0.9, width: 0.6, height: 0.3 }),
        ...workers(2),
      ],
      FULL,
    );
    put(w, 'w01', [1, 0.4]);
    put(w, 'w02', [1, 0.4]);
    expectNoOverlap(drawn(w), ['base', 'blocker', 'w01', 'w02']);
  });

  it('refuses a window once its columns are full all round the world, naming the base', () => {
    const w = policyWorld(
      [note('base', { heading: 0, reach: BASE_FLOOR, y: 0, width: 1, height: 0.8 }), ...workers(6)],
      FULL,
    );
    const tall = [1, 4] as const;
    for (const id of ['w01', 'w02', 'w03', 'w04']) {
      put(w, id, tall);
    }
    expect(() => put(w, 'w05', tall)).toThrow(/no place above window "base" is free/);
  });
});
