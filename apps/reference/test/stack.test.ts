import { roomPlaceOf, standingInRoom } from '@swf/interaction';
import { models } from '@swf/models';
import type { Wall } from '@swf/navigation';
import {
  ARRANGE_RINGS,
  arrangedAround,
  CAMERA_ID,
  hostDistances,
  ringDistances,
  standing,
  stackOf,
  stackedPlace,
  wallOf,
  wallWith,
} from '@swf/navigation';
import type { ScreenRect } from '@swf/presentation';
import { outlineOf, viewGeometryOf } from '@swf/presentation';
import { projectionFor, projectorOf, torus } from '@swf/projections';
import { describe, expect, it } from 'vitest';
import type { PolicyWorld } from './policy-world.js';
import { note, policyWorld, VIEWPORT } from './policy-world.js';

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

function rectOf(w: PolicyWorld, id: string): ScreenRect {
  const rect = drawn(w).get(id);
  if (rect === undefined) {
    throw new Error(`window "${id}" has no outline in the panorama`);
  }
  return rect;
}

/** The pixels the panorama repeats by: a turn across, the world's height down. */
function periodsOf(w: PolicyWorld): { readonly across: number; readonly down: number } {
  const view = viewGeometryOf(w.ws.getState(), VIEWPORT);
  return projectionFor(torus, view).periods(view);
}

/** The rows the panorama draws the world's height in: heights repeat by it. */
function rowsDown(w: PolicyWorld): number {
  return periodsOf(w).down;
}

/** How far `b`'s top lies below `a`'s bottom on the screen, the short way round the world's height. */
function gapBelow(w: PolicyWorld, a: ScreenRect, b: ScreenRect): number {
  return models.wrap(b[1] - (a[1] + a[3]), rowsDown(w));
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
 * Put window `id` on the stack on `base`, as a host does: where `stackedPlace` says, at its size,
 * `floor` units out (the base's distance, when left out).
 */
function putOn(w: PolicyWorld, base: string, id: string, floor?: number): 'above' | 'below' {
  const state = w.ws.getState();
  const node = state.nodes.get(id);
  if (node === undefined) {
    throw new Error(`no window "${id}"`);
  }
  const eye = eyeOf(w);
  const wall = wallBut(w, id);
  const put = stackedPlace(wall, base, node.bounds[1], floor);
  if (put === null) {
    throw new Error(`no stack on "${base}"`);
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
  return put.side;
}

/** `upper` stands directly on `lower`: in its column, as wide, its bottom edge on the other's top. */
function expectOn(w: PolicyWorld, upper: string, lower: string): void {
  const [a, b] = [rectOf(w, upper), rectOf(w, lower)];
  expect(a[0], `${upper} in ${lower}'s column`).toBeCloseTo(b[0], 6);
  expect(a[2], `${upper} as wide as ${lower}`).toBeCloseTo(b[2], 6);
  expect(gapBelow(w, a, b), `${upper} edge to edge on ${lower}`).toBeCloseTo(0, 6);
}

/**
 * `upper` stands on `lower` as the panorama draws them, whatever their distances: in the middle of
 * its column, its bottom edge on the other's top.
 */
function expectBeside(w: PolicyWorld, upper: string, lower: string): void {
  const [a, b] = [rectOf(w, upper), rectOf(w, lower)];
  const across = models.wrap(a[0] + a[2] / 2 - (b[0] + b[2] / 2), periodsOf(w).across);
  expect(across, `${upper} in the middle of ${lower}'s column`).toBeCloseTo(0, 6);
  expect(gapBelow(w, a, b), `${upper} edge to edge on ${lower}`).toBeCloseTo(0, 6);
}

/** How far out along the floor window `id` stands from the camera. */
function floorOf(w: PolicyWorld, id: string): number {
  return roomPlaceOf(w.ws.getState(), id, eyeOf(w)).floor;
}

describe('a stack of windows (Swf.Stack)', () => {
  it('puts a window on a stack at a distance of its own: in the middle of the base’s column, edge to edge as drawn, drawn smaller farther out', () => {
    const w = policyWorld([
      note('base', { heading: 0, reach: 4, y: 0, width: 2, height: 1 }),
      note('far', { heading: 90, reach: 6, y: 3, width: 1, height: 0.8 }),
      note('farther', { heading: -90, reach: 6, y: 3, width: 1, height: 0.8 }),
    ]);
    expect(putOn(w, 'base', 'far', 8)).toBe('above');
    expect(putOn(w, 'base', 'farther', 10)).toBe('below');
    expect(floorOf(w, 'far')).toBeCloseTo(8, 9);
    expect(floorOf(w, 'farther')).toBeCloseTo(10, 9);
    expectBeside(w, 'far', 'base');
    expectBeside(w, 'base', 'farther');
    // As wide as the base in the world, so drawn narrower than it farther out, and narrower still farther.
    expect(rectOf(w, 'far')[2]).toBeLessThan(rectOf(w, 'base')[2]);
    expect(rectOf(w, 'farther')[2]).toBeLessThan(rectOf(w, 'far')[2]);
    expect(stackOf(wallBut(w, ''), 'base')).toEqual({
      above: ['far'],
      below: ['farther'],
    });
  });

  it('puts a window on a base with nothing stacked on it immediately above it, edge to edge, as wide as the base', () => {
    const w = policyWorld([
      note('base', { heading: 0, reach: 4, y: 0, width: 2, height: 1 }),
      note('new', { heading: 90, reach: 6, y: 3, width: 1, height: 0.8 }),
    ]);
    expect(putOn(w, 'base', 'new')).toBe('above');
    expectOn(w, 'new', 'base');
    expect(stackOf(wallBut(w, ''), 'base')).toEqual({
      above: ['new'],
      below: [],
    });
  });

  it('puts a window above the topmost of the windows stacked above, and below the bottommost when that end is nearer', () => {
    const w = policyWorld([
      note('base', { heading: 0, reach: 4, y: 0, width: 2, height: 1 }),
      note('a', { heading: 60, reach: 4, y: 0, width: 1, height: 0.6 }),
      note('b', { heading: 120, reach: 4, y: 0, width: 1, height: 0.6 }),
      note('c', { heading: -60, reach: 4, y: 0, width: 1, height: 0.6 }),
      note('d', { heading: -120, reach: 4, y: 0, width: 1, height: 0.6 }),
    ]);
    // Nothing stacked: above. Then the end below is nearer, then the tie goes above, then below.
    expect(putOn(w, 'base', 'a')).toBe('above');
    expect(putOn(w, 'base', 'b')).toBe('below');
    expect(putOn(w, 'base', 'c')).toBe('above');
    expect(putOn(w, 'base', 'd')).toBe('below');
    expectOn(w, 'a', 'base');
    expectOn(w, 'base', 'b');
    expectOn(w, 'c', 'a');
    expectOn(w, 'b', 'd');
    expect(stackOf(wallBut(w, ''), 'base')).toEqual({
      above: ['a', 'c'],
      below: ['b', 'd'],
    });
  });

  it('takes two ends as far from the base as a tie, whatever rounding their windows’ places carry, so the third of three windows as high goes above', () => {
    // Stacks whose two ends lie a few units in the last place apart once the windows stand.
    for (const [base, y, floor] of [
      [1, 4.1, undefined],
      [1.4, 0.37, 7.3],
    ] as const) {
      const w = policyWorld([
        note('base', { heading: 30, reach: 3.8, y, width: 2, height: base }),
        note('a', { heading: 90, reach: 6, y: 0, width: 1, height: 0.6 }),
        note('b', { heading: 120, reach: 6, y: 0, width: 1, height: 0.6 }),
        note('c', { heading: -60, reach: 6, y: 0, width: 1, height: 0.6 }),
      ]);
      expect(putOn(w, 'base', 'a', floor)).toBe('above');
      expect(putOn(w, 'base', 'b', floor)).toBe('below');
      expect(
        putOn(w, 'base', 'c', floor),
        `on a base ${String(base)} high, ${floor === undefined ? 'at its distance' : `${String(floor)} out`}`,
      ).toBe('above');
      expectBeside(w, 'c', 'a');
    }
  });

  it('measures the nearer end to the new window’s middle, so a tall window above sends the next below', () => {
    const w = policyWorld([
      note('base', { heading: 0, reach: 4, y: 0, width: 2, height: 1 }),
      note('tall', { heading: 60, reach: 4, y: 0, width: 1, height: 2 }),
      note('next', { heading: 120, reach: 4, y: 0, width: 1, height: 0.6 }),
    ]);
    expect(putOn(w, 'base', 'tall')).toBe('above');
    expect(putOn(w, 'base', 'next')).toBe('below');
    expectOn(w, 'base', 'next');
  });

  it('leaves out of a stack a window resting on it that does not overlap the base across', () => {
    const w = policyWorld([
      note('base', { heading: 0, reach: 4, y: 0, width: 2, height: 1 }),
      note('beside', { heading: 120, reach: 4, y: 0, width: 1, height: 0.6 }),
      note('new', { heading: -90, reach: 4, y: 0, width: 1, height: 0.6 }),
    ]);
    putOn(w, 'base', 'beside');
    // Moved round to straight behind the camera, clear of the base across, at the height it rested at.
    const state = w.ws.getState();
    const node = state.nodes.get('beside');
    const [x, y, z] = node?.transform.position ?? [0, 0, 0];
    const done = w.ws.transaction([
      {
        type: 'node.patch',
        id: 'beside',
        transform: {
          ...(node?.transform ?? { rotation: [0, 0, 0, 1], scale: [1, 1, 1] }),
          position: [-x, y, -z],
        },
      },
    ]);
    expect(done.status).toBe('committed');
    expect(stackOf(wallBut(w, 'new'), 'base')).toEqual({
      above: [],
      below: [],
    });
    expect(putOn(w, 'base', 'new')).toBe('above');
    expectOn(w, 'new', 'base');
  });

  it('follows a stack past the world’s top, which wraps to its bottom', () => {
    const w = policyWorld([
      note('base', { heading: 0, reach: 4, y: 0, width: 2, height: 1 }),
      note('a', { heading: 60, reach: 4, y: 0, width: 1, height: 0.6 }),
      note('b', { heading: 120, reach: 4, y: 0, width: 1, height: 0.6 }),
    ]);
    // The base at the world's top: what goes above it comes in at the bottom.
    const half = w.ws.getState().world.height / 2;
    const base = w.ws.getState().nodes.get('base');
    const [x, , z] = base?.transform.position ?? [0, 0, 0];
    expect(
      w.ws.transaction([
        {
          type: 'node.patch',
          id: 'base',
          transform: {
            ...(base?.transform ?? { rotation: [0, 0, 0, 1], scale: [1, 1, 1] }),
            position: [x, half - 0.7, z],
          },
        },
      ]).status,
    ).toBe('committed');
    expect(putOn(w, 'base', 'a')).toBe('above');
    expect(w.ws.getState().nodes.get('a')?.transform.position[1]).toBeLessThan(0);
    expect(putOn(w, 'base', 'b')).toBe('below');
    expectOn(w, 'a', 'base');
    expectOn(w, 'base', 'b');
    expect(stackOf(wallBut(w, ''), 'base')).toEqual({
      above: ['a'],
      below: ['b'],
    });
  });
});

describe('arranging round the camera with stacks', () => {
  it('lays the bases round the circle as before and stacks each base’s windows on it, alternating above and below', () => {
    const plan = [
      note('swing-1', { heading: 0, reach: 4, width: 2, height: 1 }),
      note('swing-2', { heading: 40, reach: 4, width: 1.5, height: 1 }),
      note('worker-1a', { heading: 80, reach: 6, width: 1, height: 0.6 }),
      note('worker-1b', { heading: 120, reach: 6, width: 1, height: 0.6 }),
      note('worker-1c', { heading: 160, reach: 6, width: 1, height: 0.6 }),
      note('worker-2a', { heading: -80, reach: 6, width: 1, height: 0.6 }),
      note('lone', { heading: -120, reach: 6, width: 1, height: 0.6 }),
    ];
    const baseOf: Record<string, string> = {
      'worker-1a': 'swing-1',
      'worker-1b': 'swing-1',
      'worker-1c': 'swing-1',
      'worker-2a': 'swing-2',
    };
    const w = policyWorld(plan);
    const unstacked = policyWorld(plan.filter((p) => !(p.id in baseOf)));
    const state = w.ws.getState();
    const commands = arrangedAround(state, VIEWPORT, ringDistances(ARRANGE_RINGS), () => '', {
      stackOn: (node) => baseOf[node.id] ?? null,
      style: () => 'stack',
      measure: w.policies.measure(state),
      gap: 0,
      besideGap: 0.3,
    });
    expect(w.ws.transaction(commands).status).toBe('committed');
    // The bases and the lone window stand where arranging puts them with no stacked window at all.
    const plain = arrangedAround(
      unstacked.ws.getState(),
      VIEWPORT,
      ringDistances(ARRANGE_RINGS),
      () => '',
      { measure: unstacked.policies.measure(unstacked.ws.getState()), gap: 0, besideGap: 0.3 },
    );
    expect(unstacked.ws.transaction(plain).status).toBe('committed');
    for (const id of ['swing-1', 'swing-2', 'lone']) {
      const at = w.ws.getState().nodes.get(id)?.transform.position ?? [];
      const alone = unstacked.ws.getState().nodes.get(id)?.transform.position ?? [];
      for (const [i, v] of at.entries()) {
        expect(v, id).toBeCloseTo(alone[i] ?? NaN, 9);
      }
    }
    // In arrangement order, each worker at its base's nearer end: above, below, above again.
    expectOn(w, 'worker-1a', 'swing-1');
    expectOn(w, 'swing-1', 'worker-1b');
    expectOn(w, 'worker-1c', 'worker-1a');
    expectOn(w, 'worker-2a', 'swing-2');
    const after = w.ws.getState();
    expect(stackOf(wallOf(after, eyeOf(w), w.policies.measure(after)), 'swing-1')).toEqual({
      above: ['worker-1a', 'worker-1c'],
      below: ['worker-1b'],
    });
    // One undoable change.
    expect(w.ws.undo({ source: 'user' }).status).toBe('committed');
    expect(w.ws.getState().nodes.get('worker-1a')?.bounds[0]).toBe(
      state.nodes.get('worker-1a')?.bounds[0],
    );
  });

  it('stands every window at the distance the host gives it, whatever its stack’s size: a base with three windows on it as large as one with none, each stacked window at its own distance beside its base', () => {
    const plan = [
      note('swing-1', { heading: 0, reach: 6, width: 2, height: 1 }),
      note('swing-2', { heading: 40, reach: 9, width: 2, height: 1 }),
      note('worker-1a', { heading: 80, reach: 6, width: 1, height: 0.6 }),
      note('worker-1b', { heading: 120, reach: 6, width: 1, height: 0.6 }),
      note('worker-1c', { heading: 160, reach: 6, width: 1, height: 0.6 }),
      note('lone', { heading: -120, reach: 3, width: 1, height: 0.6 }),
      note('other', { heading: -60, reach: 3, width: 1, height: 0.6 }),
    ];
    const baseOf: Record<string, string> = {
      'worker-1a': 'swing-1',
      'worker-1b': 'swing-1',
      'worker-1c': 'swing-1',
    };
    const distanceOf = (id: string): number =>
      id.startsWith('swing') ? 4 : id.startsWith('worker') ? 8 : 6;
    const w = policyWorld(plan);
    const state = w.ws.getState();
    const commands = arrangedAround(
      state,
      VIEWPORT,
      hostDistances((node) => distanceOf(node.id)),
      () => '',
      {
        stackOn: (node) => baseOf[node.id] ?? null,
        style: () => 'stack',
        measure: w.policies.measure(state),
        gap: 0,
        besideGap: 0.3,
      },
    );
    expect(w.ws.transaction(commands).status).toBe('committed');
    for (const { id } of plan) {
      expect(floorOf(w, id), `${id}'s distance`).toBeCloseTo(distanceOf(id), 9);
    }
    // The windows round the circle stand at the camera's height.
    for (const id of ['swing-1', 'swing-2', 'lone', 'other']) {
      expect(w.ws.getState().nodes.get(id)?.transform.position[1], id).toBeCloseTo(eyeOf(w)[1], 9);
    }
    // A base with three windows stacked on it is drawn as large as one with none.
    const [one, two] = [rectOf(w, 'swing-1'), rectOf(w, 'swing-2')];
    expect(one[2]).toBeCloseTo(two[2], 6);
    expect(one[3]).toBeCloseTo(two[3], 6);
    // Each stacked window beside its base as the camera sees it, at the nearer end in turn.
    expectBeside(w, 'worker-1a', 'swing-1');
    expectBeside(w, 'swing-1', 'worker-1b');
    expectBeside(w, 'worker-1c', 'worker-1a');
    const after = w.ws.getState();
    expect(stackOf(wallOf(after, eyeOf(w), w.policies.measure(after)), 'swing-1')).toEqual({
      above: ['worker-1a', 'worker-1c'],
      below: ['worker-1b'],
    });
  });

  it('refuses a distance outside the room’s floor, naming the window', () => {
    const w = policyWorld([note('a', { heading: 0, reach: 4, width: 1, height: 0.6 })]);
    const state = w.ws.getState();
    for (const floor of [1, 14, Number.NaN]) {
      expect(() =>
        arrangedAround(
          state,
          VIEWPORT,
          hostDistances(() => floor),
          () => '',
          { measure: w.policies.measure(state), gap: 0, besideGap: 0.3 },
        ),
      ).toThrow(/window "a" is to be arranged .* outside the room's floor/);
    }
  });

  it('stands a window on the circle whose base is not arranged', () => {
    const w = policyWorld([
      note('a', { heading: 0, reach: 4, width: 1, height: 0.6 }),
      note('b', { heading: 90, reach: 4, width: 1, height: 0.6 }),
    ]);
    const state = w.ws.getState();
    const stacked = arrangedAround(state, VIEWPORT, ringDistances(ARRANGE_RINGS), () => '', {
      stackOn: (node) => (node.id === 'b' ? 'gone' : null),
      style: () => 'stack',
      measure: w.policies.measure(state),
      gap: 0,
      besideGap: 0.3,
    });
    expect(stacked).toEqual(
      arrangedAround(state, VIEWPORT, ringDistances(ARRANGE_RINGS), () => '', {
        measure: w.policies.measure(state),
        gap: 0,
        besideGap: 0.3,
      }),
    );
  });
});
