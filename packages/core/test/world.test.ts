import { mat4Decompose } from '@swf/math';
import { describe, expect, it } from 'vitest';
import type { SceneCommand, Workspace } from '../src/index.js';
import { DEFAULT_WORLD, serializeScene, worldMatrix } from '../src/index.js';
import { at, committed, makeWorkspace, record, rejected, window } from './helpers.js';

const TURN = 2 * Math.PI;

/** Where a window stands in the world: how far across and up, in world units, and how far out. */
function wall(ws: Workspace, id: string): { across: number; up: number; out: number } {
  const state = ws.getState();
  const m = worldMatrix(state.nodes, id);
  if (m === undefined) {
    throw new Error(`no window "${id}"`);
  }
  return {
    across: (Math.atan2(m[12], -m[14]) / TURN) * state.world.width,
    up: m[13],
    out: Math.hypot(m[12], m[14]),
  };
}

/** The window `id` placed `across` and `up` a world `width` wide, `out` from its centre line. */
function placed(width: number, across: number, up = 0, out = 4) {
  const heading = (across / width) * TURN;
  return at([out * Math.sin(heading), up, -out * Math.cos(heading)], -heading);
}

const create = (id: string, across: number, up = 0, width = 80): SceneCommand =>
  window(id, { transform: placed(width, across, up) });

const grow = (
  width: number,
  height: number,
  middle?: { across: number; height: number },
): SceneCommand => ({
  type: 'world.set',
  width,
  height,
  least: { width: 80, height: 40 },
  ...(middle === undefined ? {} : { middle }),
});

const outside = { source: 'host', history: 'outside' } as const;

function expectAt(ws: Workspace, id: string, across: number, up = 0): void {
  const place = wall(ws, id);
  expect(place.across, `${id} across`).toBeCloseTo(across, 9);
  expect(place.up, `${id} up`).toBeCloseTo(up, 9);
  expect(place.out, `${id} out`).toBeCloseTo(4, 9);
}

describe('a change of the world’s size', () => {
  it('leaves every window where it stands on the wall, facing as it did, a locked one too', () => {
    const ws = makeWorkspace();
    committed(ws.transaction([create('a', 9, 5), create('b', -30, -12), create('c', 0)]));
    committed(ws.dispatch({ type: 'node.patch', id: 'b', flags: { locked: true } }));
    committed(ws.transaction([grow(120, 60)]));
    expectAt(ws, 'a', 9, 5);
    expectAt(ws, 'b', -30, -12);
    expectAt(ws, 'c', 0);
    // Turned with its heading, so it faces the centre line as it did.
    const m = worldMatrix(ws.getState().nodes, 'a');
    const t = m === undefined ? undefined : mat4Decompose(m);
    const heading = (9 / 120) * TURN;
    expect(t?.ok === true && t.transform.rotation[1]).toBeCloseTo(Math.sin(-heading / 2), 9);
  });

  it('lets the room in at the seam, opposite the middle it is given', () => {
    const ws = makeWorkspace();
    // Straight behind, either side of it: 39 and -39 are 2 apart in a world 80 round.
    committed(ws.transaction([create('a', 39), create('b', -39), create('c', 10)]));
    // The middle behind the reader: the seam is straight ahead, and the two stay together.
    committed(ws.transaction([grow(80, 40, { across: 40, height: 0 }), grow(100, 40)]));
    const [a, b, c] = ['a', 'b', 'c'].map((id) => wall(ws, id).across);
    const apart = Math.abs((a ?? 0) - (b ?? 0));
    expect(Math.min(apart, 100 - apart)).toBeCloseTo(2, 9);
    expect(c).toBeCloseTo(10, 9);
  });

  it('takes a height past the world’s old seam up to the same place on the wall', () => {
    const ws = makeWorkspace();
    committed(ws.transaction([create('a', 0, 15)]));
    // With the middle at -18 the wall reaches from -38 to 2: 15 is -25 on it.
    committed(ws.transaction([grow(80, 40, { across: 0, height: -18 }), grow(80, 60)]));
    expectAt(ws, 'a', 0, -25);
  });

  it('grows at the seam it had when its middle moves with its size', () => {
    const ws = makeWorkspace();
    committed(ws.transaction([create('a', -38), create('b', 20)]));
    // To hold something 70 to the right: the wall then reaches from -44 to 76.
    committed(ws.transaction([grow(120, 40, { across: 16, height: 0 })]));
    const [a, b] = ['a', 'b'].map((id) => wall(ws, id).across);
    expect((b ?? 0) - (a ?? 0)).toBeCloseTo(58, 9);
  });

  it('keeps a window in a turned group, and one inside another, where they are', () => {
    const ws = makeWorkspace();
    committed(
      ws.transaction([
        {
          type: 'node.create',
          node: { id: 'g', kind: 'group', bounds: [1, 1, 1], transform: at([0, 1, 0], 0.4) },
        },
        window('a', { parentId: 'g', transform: placed(80, 9, 2) }),
        window('in', { parentId: 'a', transform: at([0.5, 0, 0]) }),
      ]),
    );
    const before = wall(ws, 'a');
    const inside = ws.getState().nodes.get('in');
    committed(ws.transaction([grow(120, 40)]));
    expect(wall(ws, 'a').across).toBeCloseTo(before.across, 9);
    expect(wall(ws, 'a').up).toBeCloseTo(before.up, 9);
    expect(ws.getState().nodes.get('in')).toBe(inside);
  });

  it('keeps a camera looking at the same place on the wall', () => {
    const ws = makeWorkspace();
    committed(ws.transaction([{ type: 'camera.create', camera: { id: 'eye' } }]));
    committed(
      ws.transaction([
        {
          type: 'camera.patch',
          id: 'eye',
          rotation: at([0, 0, 0], -(20 / 80) * TURN).rotation,
          position: [0, 3, 0],
        },
      ]),
    );
    committed(ws.transaction([grow(160, 60)]));
    const camera = ws.getState().cameras.get('eye');
    expect(camera?.rotation[1]).toBeCloseTo(Math.sin(-((20 / 160) * TURN) / 2), 9);
    expect(camera?.position).toEqual([0, 3, 0]);
  });

  it('is refused with a least larger than the size, or a middle that is no point, naming it', () => {
    const ws = makeWorkspace();
    const set = (more: object) =>
      rejected(ws.dispatch({ type: 'world.set', width: 80, height: 40, ...more })).error;
    expect(set({ least: { width: 81, height: 40 } }).path).toBe('commands[0].least.width');
    expect(set({ least: { width: 80, height: 41 } }).path).toBe('commands[0].least.height');
    expect(set({ middle: { across: NaN, height: 0 } }).path).toBe('commands[0].middle.across');
    expect(ws.getState().world).toBe(DEFAULT_WORLD);
  });
});

describe('undo past a change of the world’s size kept outside the history', () => {
  it('puts a window back at its place on the wall, and leaves the world the size it is', () => {
    const ws = makeWorkspace();
    committed(ws.transaction([create('a', 9), create('b', -20)]));
    committed(ws.dispatch({ type: 'node.patch', id: 'a', transform: placed(80, 30, 6) }));
    committed(ws.transaction([grow(120, 60)], outside));
    committed(ws.transaction([grow(91, 40)], outside));
    committed(ws.undo());
    expectAt(ws, 'a', 9);
    expectAt(ws, 'b', -20);
    expect(ws.getState().world.width).toBe(91);
    committed(ws.transaction([grow(140, 44)], outside));
    committed(ws.redo());
    expectAt(ws, 'a', 30, 6);
    expect(ws.getState().world).toMatchObject({ width: 140, height: 44 });
    committed(ws.undo());
    committed(ws.undo());
    expect(ws.getState().nodes.size).toBe(0);
    committed(ws.redo());
    expectAt(ws, 'a', 9);
  });

  it('is still refused for a window another change outside the history moved', () => {
    const ws = makeWorkspace();
    committed(ws.transaction([create('a', 9)]));
    committed(ws.dispatch({ type: 'node.patch', id: 'a', transform: placed(80, 30) }));
    committed(
      ws.transaction(
        [grow(120, 40), { type: 'node.patch', id: 'a', transform: placed(120, 5) }],
        outside,
      ),
    );
    expect(rejected(ws.undo()).error.code).toBe('CONFLICT');
    expectAt(ws, 'a', 5);
  });

  it('of a least size the reader set gives it back, never so small that a window passes the seam', () => {
    const ws = makeWorkspace();
    committed(ws.transaction([create('a', 9)]));
    committed(ws.dispatch({ type: 'node.patch', id: 'a', transform: placed(80, 12) }));
    committed(ws.dispatch({ type: 'world.set', width: 200, height: 40 }));
    // Opened since, by the host, where only the wider world has room.
    committed(ws.transaction([create('late', 70, 0, 200)], outside));
    committed(ws.undo());
    const { world } = ws.getState();
    expect(world.least).toEqual({ width: 80, height: 40 });
    expect(world.width).toBeGreaterThan(140);
    expectAt(ws, 'late', 70);
    expectAt(ws, 'a', 12);
    committed(ws.undo());
    expectAt(ws, 'a', 9);
    committed(ws.redo());
    committed(ws.redo());
    expect(ws.getState().world.least).toEqual({ width: 200, height: 40 });
    expectAt(ws, 'a', 12);
    expectAt(ws, 'late', 70);
  });

  it('follows a world that came back to its size exactly enough to be taken again and again', () => {
    const ws = makeWorkspace();
    committed(ws.transaction([create('a', 33.3, 7.7)]));
    committed(ws.dispatch({ type: 'node.patch', id: 'a', transform: placed(80, -17.1, -3) }));
    for (let i = 0; i < 50; i += 1) {
      committed(ws.transaction([grow(80 + ((i * 7) % 60), 40 + ((i * 3) % 20))], outside));
    }
    committed(ws.undo());
    expectAt(ws, 'a', 33.3, 7.7);
  });
});

describe('the world’s record', () => {
  it('says its least and its middle in its snapshot, and comes back with them', () => {
    const ws = makeWorkspace();
    committed(ws.transaction([grow(120, 60, { across: 7, height: -3 })]));
    const snapshot = serializeScene(ws.getState());
    expect(snapshot.world).toEqual({
      width: 120,
      height: 60,
      least: { width: 80, height: 40 },
      middle: { across: 7, height: -3 },
    });
    const other = makeWorkspace();
    committed(other.restore(snapshot));
    expect(other.getState().world).toEqual(snapshot.world);
  });

  it('is announced when its middle alone moves, which no step of undo records', () => {
    const ws = makeWorkspace();
    committed(ws.transaction([create('a', 9)]));
    const events = record(ws);
    const steps = ws.history().length;
    const a = ws.getState().nodes.get('a');
    committed(ws.transaction([grow(80, 40, { across: 9, height: 0 })]));
    expect(events.filter((e) => e.type === 'world.changed')).toHaveLength(1);
    expect(ws.history()).toHaveLength(steps);
    expect(ws.getState().nodes.get('a')).toBe(a);
  });
});
