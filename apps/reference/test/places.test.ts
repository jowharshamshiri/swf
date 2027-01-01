import { standingInRoom } from '@swf/interaction';
import type { Wall, WallOutline, WallPlace } from '@swf/navigation';
import {
  arrangedAround,
  besidePlace,
  CAMERA_ID,
  DEFAULT_FEATURES,
  hostDistances,
  ownPlace,
  standing,
  updateFeatures,
  wallOf,
} from '@swf/navigation';
import { describe, expect, it } from 'vitest';
import { revealLeast, revealLook } from '../../../packages/navigation/src/reveal.js';
import type { PolicyWorld } from './policy-world.js';
import { note, policyWorld, VIEWPORT } from './policy-world.js';

/** Every window drawn in full whatever its distance, as a host that turns semantic depth off. */
const FULL = updateFeatures(DEFAULT_FEATURES, { enabled: { depth: false } });
const GAP = 0.3;
const ROW_GAP = 1;
const SIZE = [1, 0.6] as const;
const OUT = 4;

const roomOf = (windows: Parameters<typeof policyWorld>[0]) =>
  policyWorld(windows, FULL, { worldGap: ROW_GAP });

const eyeOf = (w: PolicyWorld) => w.ws.getState().cameras.get(CAMERA_ID)?.position ?? [0, 0, 0];
const wall = (w: PolicyWorld): Wall =>
  wallOf(w.ws.getState(), eyeOf(w), w.policies.measure(w.ws.getState()));

function outlineOn(w: PolicyWorld, id: string): WallOutline {
  const found = wall(w).windows.find((each) => each.id === id);
  if (found === undefined) {
    throw new Error(`window "${id}" does not stand on the wall`);
  }
  return found.outline;
}

/** Opens window `id` at a place of the wall, as a host does. */
function open<P extends WallPlace>(w: PolicyWorld, id: string, place: P | null): P {
  if (place === null) {
    throw new Error(`window "${id}" has no place`);
  }
  const stood = standing(wall(w), place, ROW_GAP);
  const first = [...w.ws.getState().nodes.values()].find((node) => node.kind === 'window');
  const transform = standingInRoom(w.ws.getState(), first?.id ?? '', eyeOf(w), stood.place);
  if (first === undefined || transform === null) {
    throw new Error('the room has no window to copy');
  }
  const done = w.ws.transaction(
    [
      ...stood.commands,
      { type: 'node.duplicate', id: first.id, ids: { [first.id]: id }, transform },
      { type: 'node.patch', id, bounds: [stood.bounds[0], stood.bounds[1], 0.01] },
    ],
    { source: 'host', history: 'outside' },
  );
  expect(done.status).toBe('committed');
  return place;
}

/** No two windows of the room overlap, going round it either way. */
function expectClear(w: PolicyWorld): void {
  const { windows } = wall(w);
  const { world } = w.ws.getState();
  const apart = (a: number, b: number, period: number) => {
    const d = (((a - b) % period) + period) % period;
    return Math.min(d, period - d);
  };
  windows.forEach((a, i) => {
    for (const b of windows.slice(i + 1)) {
      const across =
        apart(a.outline.across, b.outline.across, world.width) -
        (a.outline.width + b.outline.width) / 2;
      const down =
        apart(a.outline.height, b.outline.height, world.height) -
        (a.outline.down + b.outline.down) / 2;
      expect(Math.max(across, down), `${a.id} and ${b.id}`).toBeGreaterThan(-1e-6);
    }
  });
}

const places = (w: PolicyWorld) => new Map(wall(w).windows.map((each) => [each.id, each.outline]));
function expectStill(w: PolicyWorld, before: ReturnType<typeof places>): void {
  const now = places(w);
  for (const [id, was] of before) {
    expect(now.get(id)?.across, `${id} across`).toBeCloseTo(was.across, 9);
    expect(now.get(id)?.height, `${id} up`).toBeCloseTo(was.height, 9);
  }
}

describe('a place beside a window (Swf.Beside)', () => {
  it('goes round the window it belongs to, right, left, below, above and the corners, then a place farther out, moving none and covering none', () => {
    const w = roomOf([note('base', { heading: 0, reach: OUT, width: 1, height: 0.6 })]);
    const base = outlineOn(w, 'base');
    const sides = Array.from({ length: 10 }, (_, i) => {
      const before = places(w);
      const put = open(w, `n${String(i)}`, besidePlace(wall(w), 'base', SIZE, GAP));
      expectStill(w, before);
      return [put.toward, put.out] as const;
    });
    expect(sides).toEqual([
      ['right', 0],
      ['left', 0],
      ['below', 0],
      ['above', 0],
      ['right', 0],
      ['left', 0],
      ['right', 0],
      ['left', 0],
      ['right', 2],
      ['left', 2],
    ]);
    expectClear(w);
    const right = outlineOn(w, 'n0');
    expect(right.across - base.across).toBeCloseTo(base.width + GAP, 6);
    expect(right.height).toBeCloseTo(base.height, 6);
    expect(outlineOn(w, 'n2').height - base.height).toBeCloseTo(-(base.down + GAP), 6);
  });

  it('lines a window of another size up with its base: their tops beside it, their left sides below it', () => {
    const w = roomOf([
      note('base', { heading: 0, reach: OUT, width: 1.6, height: 1 }),
      note('left', { heading: -120, reach: OUT }),
    ]);
    const base = outlineOn(w, 'base');
    open(w, 'a', besidePlace(wall(w), 'base', [0.8, 0.4], GAP));
    const a = outlineOn(w, 'a');
    expect(a.height + a.down / 2).toBeCloseTo(base.height + base.down / 2, 6);
    open(w, 'b', besidePlace(wall(w), 'base', [0.8, 0.4], GAP));
    open(w, 'c', besidePlace(wall(w), 'base', [0.8, 0.4], GAP));
    const c = outlineOn(w, 'c');
    expect(c.across - c.width / 2).toBeCloseTo(base.across - base.width / 2, 6);
  });
});

describe('a place of its own (Swf.Row)', () => {
  const apart = (w: PolicyWorld, look: number) =>
    ownPlace(wall(w), SIZE, OUT, { look, gap: ROW_GAP, top: null, height: 0 });

  it('is the nearest stretch with nothing above, below or beside it, and the world grows by one place when none is left', () => {
    const w = roomOf([note('p0', { heading: 0, reach: OUT, width: 1, height: 0.6 })]);
    const widths = [w.ws.getState().world.width];
    for (let i = 1; i < 12; i += 1) {
      const before = places(w);
      open(w, `p${String(i)}`, apart(w, 0));
      expectStill(w, before);
      widths.push(w.ws.getState().world.width);
    }
    expectClear(w);
    // Ten units hold the first ones; from there each needs its width and the gap.
    expect(widths[1]).toBe(widths[0]);
    expect(widths.at(-1)).toBeGreaterThan(widths[0] ?? 0);
    const { width } = outlineOn(w, 'p0');
    const row = [...places(w).values()].map((each) => each.across).sort((a, b) => a - b);
    row.slice(1).forEach((at, i) => {
      expect(at - (row[i] ?? 0)).toBeCloseTo(width + ROW_GAP, 6);
    });
    expect(widths.at(-1)).toBe(Math.ceil(12 * (width + ROW_GAP) - 1e-6));
    // They close: the world comes back.
    const ids = Array.from({ length: 11 }, (_, i) => `p${String(i + 1)}`);
    expect(
      w.ws.transaction(
        ids.map((id) => ({ type: 'node.delete', id, mode: 'subtree' })),
        { source: 'host', history: 'outside' },
      ).status,
    ).toBe('committed');
    expect(w.ws.getState().world.width).toBe(widths[0]);
  });

  it('is not under a window that stands high above the row', () => {
    const w = roomOf([note('high', { heading: 0, reach: OUT, y: 2, width: 1, height: 0.6 })]);
    const put = apart(w, 0.2);
    const high = outlineOn(w, 'high');
    expect(Math.abs(put.outline.across - high.across)).toBeCloseTo(high.width + ROW_GAP, 6);
  });
});

describe('arranging by places', () => {
  it('stands each place side by side, what belongs to a window at it: on it, beside it, and beside that', () => {
    const w = roomOf([
      note('a', { heading: 100, reach: 6, y: 2 }),
      note('b', { heading: 200, reach: 5 }),
      note('b-on', { heading: 20, reach: 5, y: -2 }),
      note('b-side', { heading: 40, reach: 5 }),
      note('b-side-side', { heading: 60, reach: 5, y: 1 }),
      note('c', { heading: 300, reach: 5 }),
    ]);
    const state = w.ws.getState();
    const beside: Record<string, string> = { 'b-side': 'b', 'b-side-side': 'b-side' };
    const commands = arrangedAround(
      state,
      VIEWPORT,
      hostDistances(() => OUT),
      () => '',
      {
        stackOn: (node) => (node.id === 'b-on' ? 'b' : null),
        beside: (node) => beside[node.id] ?? null,
        style: () => 'stack-top',
        columnSize: () => [0.5, 0.3],
        gap: ROW_GAP,
        besideGap: GAP,
        measure: w.policies.measure(state),
      },
    );
    expect(w.ws.transaction(commands, { source: 'user' }).status).toBe('committed');
    expectClear(w);
    const [a, b, on, side, far, c] = ['a', 'b', 'b-on', 'b-side', 'b-side-side', 'c'].map((id) =>
      outlineOn(w, id),
    ) as [WallOutline, WallOutline, WallOutline, WallOutline, WallOutline, WallOutline];
    expect(a.across).toBeCloseTo(0, 6);
    // Each place against the last, the gap of the row between what stands at them.
    const from = (o: WallOutline) => o.across - o.width / 2;
    const to = (o: WallOutline) => o.across + o.width / 2;
    expect(from(b) - to(a)).toBeCloseTo(ROW_GAP, 6);
    expect(from(side) - to(b)).toBeCloseTo(GAP, 6);
    expect(from(far) - to(side)).toBeCloseTo(GAP, 6);
    expect(from(c) - to(far)).toBeCloseTo(ROW_GAP, 6);
    expect(on.height - on.down / 2).toBeCloseTo(b.height + b.down / 2, 6);
    for (const each of [b, side, far, c]) {
      expect(each.height).toBeCloseTo(a.height, 6);
    }
    // One step of undo, whatever the world did.
    expect(w.ws.undo({ source: 'user' }).status).toBe('committed');
    expect(w.ws.getState().nodes.get('b-on')?.bounds[0]).toBe(1);
  });

  it('starts a place for windows that belong to each other in a ring', () => {
    const w = roomOf([note('a', { heading: 0, reach: 5 }), note('b', { heading: 90, reach: 5 })]);
    const state = w.ws.getState();
    const commands = arrangedAround(
      state,
      VIEWPORT,
      hostDistances(() => OUT),
      () => '',
      {
        beside: (node) => (node.id === 'a' ? 'b' : 'a'),
        gap: ROW_GAP,
        besideGap: GAP,
        measure: w.policies.measure(state),
      },
    );
    expect(w.ws.transaction(commands).status).toBe('committed');
    expectClear(w);
    expect(outlineOn(w, 'b').across - outlineOn(w, 'a').across).toBeCloseTo(
      outlineOn(w, 'a').width + GAP,
      6,
    );
  });
});

describe('bringing a window into view by the least move (Swf.Reveal)', () => {
  const look = (w: PolicyWorld, id: string, least: boolean) =>
    (least ? revealLeast : revealLook)(
      w.ws.getState(),
      VIEWPORT,
      id,
      w.projections,
      (surfaceId) => w.ws.surfaceGeometry(surfaceId),
      w.representation(),
    );

  it('moves nothing for a window in view, and turns only as far as one past the edge needs', () => {
    const w = roomOf([
      note('near', { heading: 10, reach: OUT, y: 0.1 }),
      note('far', { heading: 60, reach: OUT }),
    ]);
    // A quarter of the turn in view.
    expect(
      w.ws.transaction([
        {
          type: 'viewport.patch',
          id: VIEWPORT,
          projection: { id: 'torus/1', config: { horizontal: 90 } },
        },
      ]).status,
    ).toBe('committed');
    expect(look(w, 'near', true)).toEqual({ heading: 0, height: 0 });
    const facing = look(w, 'far', false).heading;
    const turned = look(w, 'far', true).heading;
    expect(facing).toBeCloseTo((60 * Math.PI) / 180, 9);
    expect(turned).toBeGreaterThan(0);
    expect(turned).toBeLessThan(facing);
    expect(look(w, 'far', true).height).toBe(0);
  });
});
