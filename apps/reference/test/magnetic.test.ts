import { worldMatrix } from '@swf/core';
import type { Modifiers, RoomPlace } from '@swf/interaction';
import { ROOM_FLOOR } from '@swf/interaction';
import { cameraRotation } from '@swf/projections';
import { describe, expect, it } from 'vitest';
import type { Snap, SnapBox, SnapSettings } from '@swf/navigation';
import {
  CAMERA_ID,
  DEFAULT_FEATURES,
  isFreeKey,
  MAGNETIC_POLICY_ID,
  MAGNETIC_RESIZE_POLICY_ID,
  NO_SNAP,
  resolveSnap,
  SNAP_SPACING,
  snappedPlace,
  spacedPlace,
} from '@swf/navigation';
import type { PolicyWorld } from './policy-world.js';
import {
  cardOf,
  note,
  outlineEdges,
  policyWorld,
  titleBarCentre,
  VIEWPORT,
  W,
} from './policy-world.js';

const RAD = Math.PI / 180;
/** The defaults, without the spokes: the rule among neighbours alone. */
const SETTINGS: SnapSettings = { ...DEFAULT_FEATURES.snap, spoke: 0 };
/** The world's height these snaps are weighed in, in world units. */
const WORLD = 12;
/** The room these snaps keep a window inside. */
const LIMITS = { ...ROOM_FLOOR, height: WORLD };
/** A view drawing 400 pixels a radian across and 100 a unit of height down. */
const MEASURE = { across: 2 * Math.PI * 400, heightScale: 100 };
/** A pixel of that view, across in radians and down in units of height. */
const PX = { across: 1 / 400, down: 1 / 100 };

/** The snap among neighbours alone, moved whole. */
const snapAmong = (moving: SnapBox, neighbours: readonly SnapBox[], settings = SETTINGS) =>
  resolveSnap(moving, neighbours, settings, [], WORLD, MEASURE);

/** Half the angle and half the height an outline spans: 60 pixels across, 40 down. */
const HALF: readonly [number, number] = [60 * PX.across, 40 * PX.down];

/**
 * A window whose outline's centre stands at a heading (radians) and a height, a distance along the
 * floor out, spanning `half` either way.
 */
function box(
  id: string,
  heading: number,
  floor: number,
  height = 0,
  half: readonly [number, number] = HALF,
): SnapBox {
  return {
    id,
    label: id.toUpperCase(),
    place: { heading, floor, height },
    rise: 0,
    halfWidth: half[0],
    halfHeight: half[1],
  };
}

/** The kinds and sides a snap holds, as `edge:left`, `level:top`, `align:height`. */
const held = (snap: Snap) =>
  snap.constraints.map((c) =>
    c.kind === 'edge' || c.kind === 'level'
      ? `${c.kind}:${c.side}`
      : c.kind === 'align'
        ? `align:${c.axis}`
        : c.kind,
  );

describe('magnetic positioning, resolved (FR-125)', () => {
  it('snaps each of a window’s four edges flush to a neighbour’s facing edge within ten pixels, short of it or over it', () => {
    const across = 2 * HALF[0];
    const down = 2 * HALF[1];
    // Its right edge 6 pixels short of a neighbour's left; its left 6 pixels over a neighbour's
    // right: each goes to the neighbour's edge, with no gap.
    const right = snapAmong(box('m', 0, 3), [box('n', across + 6 * PX.across, 3, 0.3)]);
    expect(right.heading).toBeCloseTo(6 * PX.across, 12);
    expect(held(right)).toContain('edge:right');
    const left = snapAmong(box('m', 0, 3), [box('n', -(across - 6 * PX.across), 3, 0.3)]);
    expect(left.heading).toBeCloseTo(6 * PX.across, 12);
    expect(held(left)).toContain('edge:left');
    // Its top 6 pixels under a neighbour's bottom, and its bottom 6 pixels into a neighbour's top.
    const top = snapAmong(box('m', 0, 3), [box('n', 0.2, 3, down + 6 * PX.down)]);
    expect(top.height).toBeCloseTo(6 * PX.down, 12);
    expect(held(top)).toContain('edge:top');
    const bottom = snapAmong(box('m', 0, 3), [box('n', 0.2, 3, -(down - 6 * PX.down))]);
    expect(bottom.height).toBeCloseTo(6 * PX.down, 12);
    expect(held(bottom)).toContain('edge:bottom');
    // Each snapped edge meets the neighbour's as drawn: no gap.
    for (const snap of [right, left, top, bottom]) {
      expect(snap.guides.length).toBeGreaterThan(0);
    }
  });

  it('measures the reach in pixels, so a window snaps the same at any zoom', () => {
    const gap = (pixels: number, perRadian: number) =>
      resolveSnap(
        box('m', 0, 3),
        [box('n', 2 * HALF[0] + pixels / perRadian, 3, 0.3)],
        SETTINGS,
        [],
        WORLD,
        { across: 2 * Math.PI * perRadian, heightScale: 100 },
      );
    // 9 pixels off snaps, 11 does not, zoomed in or out.
    for (const perRadian of [400, 1600]) {
      expect(held(gap(9, perRadian))).toContain('edge:right');
      expect(held(gap(11, perRadian))).not.toContain('edge:right');
    }
    // A reach of none snaps to no neighbour a pixel off.
    expect(
      snapAmong(box('m', 0, 3), [box('n', 2 * HALF[0] + PX.across, 3, 0.3)], {
        ...SETTINGS,
        reach: 0,
      }),
    ).toEqual(NO_SNAP);
  });

  it('lines a window’s top up with a neighbour’s beside it, and its left with one it stands on, level edges after flush ones', () => {
    // Beside it, flush, its top 5 pixels under the neighbour's: tops level.
    const tall: readonly [number, number] = [HALF[0], HALF[1] + 20 * PX.down];
    const beside = snapAmong(box('m', 0, 3), [
      box('n', 2 * HALF[0], 3, 5 * PX.down - 20 * PX.down, tall),
    ]);
    expect(held(beside)).toEqual(['edge:right', 'level:top']);
    expect(beside.height).toBeCloseTo(5 * PX.down, 12);
    // On it, its left 4 pixels right of the neighbour's: lefts in line.
    const wide: readonly [number, number] = [HALF[0] + 30 * PX.across, HALF[1]];
    const stacked = snapAmong(box('m', 0, 3), [
      box('n', 30 * PX.across - 4 * PX.across, 3, -2 * HALF[1], wide),
    ]);
    expect(held(stacked)).toEqual(['level:left', 'edge:bottom']);
    expect(stacked.heading).toBeCloseTo(-4 * PX.across, 12);
    // Far apart, the same edges level do not line up: only windows side by side or stacked do.
    expect(
      held(snapAmong(box('m', 0, 3), [box('n', 1, 3, 5 * PX.down - 20 * PX.down, tall)])),
    ).toEqual([]);
  });

  it('meets a neighbour drawn at another distance where it is drawn', () => {
    // A neighbour three times as far, drawn a third the size: the edges meet as the view draws
    // them, whatever each one's distance.
    const far: readonly [number, number] = [HALF[0] / 3, HALF[1] / 3];
    const snap = snapAmong(box('m', 0, 3), [box('n', HALF[0] + far[0] + 7 * PX.across, 9, 0, far)]);
    expect(snap.heading).toBeCloseTo(7 * PX.across, 12);
    expect(held(snap)).toContain('edge:right');
    expect(snap.distance).toBe(0);
  });

  it('snaps across the world’s seams, round and up, the short way', () => {
    // Just left of the seam behind, a neighbour just right of it: 6 pixels apart through it.
    const round = snapAmong(box('m', Math.PI - HALF[0] - 3 * PX.across, 3), [
      box('n', -Math.PI + HALF[0] + 3 * PX.across, 3, 0.2),
    ]);
    expect(round.heading).toBeCloseTo(6 * PX.across, 9);
    expect(held(round)).toContain('edge:right');
    // Its bottom 3 pixels over the world's bottom, a neighbour's top 3 under the world's top.
    const up = snapAmong(box('m', 0.1, 3, -WORLD / 2 + HALF[1] + 3 * PX.down), [
      box('n', 0, 3, WORLD / 2 - HALF[1] - 3 * PX.down),
    ]);
    expect(up.height).toBeCloseTo(-6 * PX.down, 9);
    expect(held(up)).toContain('edge:bottom');
    const place = snappedPlace(
      { heading: 0.1, floor: 3, height: -WORLD / 2 + HALF[1] + 3 * PX.down },
      up,
      LIMITS,
    );
    expect(place.height).toBeCloseTo(WORLD / 2 - HALF[1] - 3 * PX.down + 2 * HALF[1] - WORLD, 9);
  });

  it('takes the nearest snap on each axis, a flush edge first at the same distance', () => {
    const near = box('near', 2 * HALF[0] + 5 * PX.across, 3, 0.3);
    const nearer = box('nearer', -(2 * HALF[0] + 3 * PX.across), 3, 0.3);
    const snap = snapAmong(box('m', 0, 3), [near, nearer]);
    expect(snap.heading).toBeCloseTo(-3 * PX.across, 12);
    expect(snap.constraints[0]).toMatchObject({
      kind: 'edge',
      side: 'left',
      neighbourId: 'nearer',
    });
  });

  it('snaps nothing for a window dragged freely', () => {
    const snap = resolveSnap(
      box('m', 0, 3),
      [box('n', 2 * HALF[0] + 4 * PX.across, 3, 0.3)],
      { ...SETTINGS, spoke: 15 },
      [3],
      WORLD,
      MEASURE,
      { grip: { kind: 'move', outward: true }, free: true },
    );
    expect(snap).toEqual(NO_SNAP);
  });

  it('snaps only the edges a resize drags, and moves only them', () => {
    const neighbour = box('n', 2 * HALF[0] + 4 * PX.across, 3, 0.3);
    const right = resolveSnap(box('m', 0, 3), [neighbour], SETTINGS, [], WORLD, MEASURE, {
      grip: { kind: 'resize', sides: ['right'] },
      free: false,
    });
    expect(held(right)).toEqual(['edge:right']);
    expect(right.heading).toBeCloseTo(4 * PX.across, 12);
    // Dragged by its left, the right edge's neighbour offers nothing; nor do centres.
    const left = resolveSnap(box('m', 0, 3), [neighbour], SETTINGS, [], WORLD, MEASURE, {
      grip: { kind: 'resize', sides: ['left'] },
      free: false,
    });
    expect(left).toEqual(NO_SNAP);
  });

  it('snaps a window passing slowly by a neighbour once in and once out, holding it still between', () => {
    const neighbour = box('n', 2 * HALF[0], 3, 0.3);
    const states: string[] = [];
    const places: number[] = [];
    // From 20 pixels short of the neighbour's edge to 20 pixels over it, a tenth of a pixel a step.
    for (let tenth = -200; tenth <= 200; tenth += 1) {
      const heading = (tenth / 10) * PX.across;
      const snap = snapAmong(box('m', heading, 3), [neighbour]);
      const edge = held(snap).includes('edge:right');
      states.push(edge ? 'snapped' : 'free');
      if (edge) {
        places.push(heading + snap.heading);
      }
    }
    const changes = states.filter((s, i) => i > 0 && s !== states[i - 1]).length;
    expect(changes).toBe(2);
    expect(states[0]).toBe('free');
    expect(states.at(-1)).toBe('free');
    // While it holds, the window stands exactly where the edges meet.
    expect(places.length).toBeGreaterThan(150);
    for (const at of places) {
      expect(at).toBeCloseTo(0, 12);
    }
  });

  it('snaps a heading to the nearest spoke within ten pixels, and a distance taken nearer or farther to the nearest ring within reach', () => {
    const spokes = { ...SETTINGS, spoke: 15 };
    // 9 pixels short of the spoke at 15°.
    const spoke = snapAmong(box('m', 15 * RAD - 9 * PX.across, 3, 0.5), [], spokes);
    expect(spoke.heading).toBeCloseTo(9 * PX.across, 12);
    expect(spoke.constraints).toHaveLength(1);
    expect(spoke.constraints[0]?.kind === 'spoke' ? spoke.constraints[0].degrees : NaN).toBeCloseTo(
      15,
      9,
    );
    // Left of ahead too, and across the seam behind the camera.
    expect(snapAmong(box('m', -30 * RAD - 9 * PX.across, 3, 0.5), [], spokes).heading).toBeCloseTo(
      9 * PX.across,
      12,
    );
    expect(snapAmong(box('m', 180 * RAD - 9 * PX.across, 3, 0.5), [], spokes).heading).toBeCloseTo(
      9 * PX.across,
      12,
    );
    // 11 pixels short, past the reach: no spoke, though well within a degree or two of it.
    expect(snapAmong(box('m', 15 * RAD - 11 * PX.across, 3, 0.5), [], spokes)).toEqual(NO_SNAP);
    // Rings: taken nearer or farther, within 0.3 of the ring at 4.75 its distance goes to it;
    // 0.45 off, it stays.
    const rings = [3, 4.75, 6.3];
    const outward = { grip: { kind: 'move', outward: true }, free: false } as const;
    const at = (floor: number) => box('m', 7 * RAD, floor, 0.5);
    const ringed = resolveSnap(at(4.9), [], SETTINGS, rings, WORLD, MEASURE, outward);
    expect(ringed.distance).toBeCloseTo(-0.15, 12);
    expect(ringed.constraints).toEqual([{ kind: 'ring', distance: 4.75 }]);
    expect(resolveSnap(at(5.2), [], SETTINGS, rings, WORLD, MEASURE, outward)).toEqual(NO_SNAP);
    // Moved across the screen, its distance kept, no ring takes it, however near.
    expect(resolveSnap(at(4.9), [], SETTINGS, rings, WORLD, MEASURE)).toEqual(NO_SNAP);
    expect(
      resolveSnap(at(4.9), [], SETTINGS, rings, WORLD, MEASURE, {
        grip: { kind: 'resize', sides: ['right'] },
        free: false,
      }),
    ).toEqual(NO_SNAP);
  });

  it('moves a window snapped to a ring out along the floor, keeping its heading and its height', () => {
    const place: RoomPlace = { heading: 20 * RAD, floor: 3, height: 0.6 };
    const moved = snappedPlace(
      place,
      {
        heading: 0,
        height: 0,
        distance: 1.5,
        constraints: [{ kind: 'ring', distance: 4.5 }],
        guides: [],
      },
      LIMITS,
    );
    expect(moved.heading).toBeCloseTo(20 * RAD, 12);
    expect(moved.floor).toBeCloseTo(4.5, 12);
    expect(moved.height).toBe(0.6);
    // A ring past the room's far wall stands it at the wall.
    const out = snappedPlace(
      { heading: 0, floor: 13, height: 0 },
      {
        heading: 0,
        height: 0,
        distance: 2,
        constraints: [{ kind: 'ring', distance: 15 }],
        guides: [],
      },
      LIMITS,
    );
    expect(out.floor).toBe(ROOM_FLOOR.farthest);
  });
});

describe('spacing a window dropped on a spoke', () => {
  const spokes = { ...SETTINGS, spoke: 15 };
  /** A window on the floor at a heading (degrees) and a distance, as snapping sees it. */
  const at = (id: string, degrees: number, floor: number) => box(id, degrees * RAD, floor);
  const spokeSnap = (moving: SnapBox) => resolveSnap(moving, [], spokes, [], WORLD, MEASURE);

  it('moves a window snapped onto a spoke where another stands to the nearest clear spoke, left first', () => {
    expect(SNAP_SPACING).toBe(1.8);
    // 14° out at 3 units snaps to the spoke at 15°; a neighbour stands 0.3 from that place.
    const moving = at('m', 14, 3);
    const snap = spokeSnap(moving);
    const spokeOf = (constraints: readonly { kind: string; degrees?: number }[]) =>
      constraints.find((c) => c.kind === 'spoke')?.degrees ?? NaN;
    expect(spokeOf(snap.constraints)).toBeCloseTo(15, 9);
    const crowd = at('n', 15, 3.3);
    const spaced = spacedPlace(
      snappedPlace(moving.place, snap, LIMITS),
      snap,
      [crowd],
      spokes,
      LIMITS,
    );
    // Tried in turn: 0° and 30° (0.88 from the neighbour along the floor), -15° and 45° (1.66),
    // all nearer than 1.8; three spokes left, at -30°, is the first clear.
    expect((spaced.place.heading * 180) / Math.PI).toBeCloseTo(-30, 9);
    expect(spaced.place.floor).toBeCloseTo(3, 12);
    expect(spokeOf(spaced.snap.constraints)).toBeCloseTo(-30, 9);
    expect(spaced.snap.heading).toBeCloseTo(-44 * RAD, 12);
  });

  it('leaves a window clear of the others, or one not on a spoke, where its snap put it', () => {
    const moving = at('m', 14, 3);
    const snap = spokeSnap(moving);
    const snapped = snappedPlace(moving.place, snap, LIMITS);
    const clear = spacedPlace(snapped, snap, [at('far', 90, 3)], spokes, LIMITS);
    expect(clear.place).toBe(snapped);
    expect(clear.snap).toBe(snap);
    // Off every spoke (no spokes at all): a crowded place is left as it is.
    const free = spacedPlace(moving.place, NO_SNAP, [at('n', 14, 3.2)], SETTINGS, LIMITS);
    expect(free).toEqual({ place: moving.place, snap: NO_SNAP });
  });

  it('keeps the snapped place where no tried spoke is clear', () => {
    const moving = at('m', 14, 3);
    const snap = spokeSnap(moving);
    // A ring of windows all the way round, every 15°: nowhere is clear.
    const ring = Array.from({ length: 24 }, (_, i) => at(`r${String(i)}`, i * 15, 3));
    const snapped = snappedPlace(moving.place, snap, LIMITS);
    expect(spacedPlace(snapped, snap, ring, spokes, LIMITS).place).toBe(snapped);
  });
});

/** The pixels a whole turn spans across the policy world's view: the whole circle in 800. */
const TURN = W;

/** `value` taken a whole turn of the view to lie within half a turn of none. */
const short = (value: number) => value - TURN * Math.round(value / TURN);

/** How far `b`'s side `bSide` stands from `a`'s side `aSide`, as drawn, along the view. */
function apart(
  w: PolicyWorld,
  b: string,
  bSide: 'left' | 'right' | 'top' | 'bottom',
  a: string,
  aSide: 'left' | 'right' | 'top' | 'bottom',
  presented = true,
): number {
  const gap = outlineEdges(w, b, presented)[bSide] - outlineEdges(w, a, presented)[aSide];
  return bSide === 'left' || bSide === 'right' ? short(gap) : gap;
}

/**
 * Drags a window by its title bar by (dx, dy) pixels, in steps, the keys held at every sample;
 * released at the end unless `hold`.
 */
function dragBar(
  w: PolicyWorld,
  id: string,
  [dx, dy]: readonly [number, number],
  options: { readonly modifiers?: Partial<Modifiers>; readonly hold?: boolean } = {},
): [number, number] {
  const [x, y] = titleBarCentre(w, id);
  const modifiers = options.modifiers ?? {};
  w.input.pointer('down', VIEWPORT, x, y, { modifiers });
  const steps = 8;
  for (let i = 1; i <= steps; i += 1) {
    w.input.pointer('move', VIEWPORT, x + (dx * i) / steps, y + (dy * i) / steps, { modifiers });
  }
  const at: [number, number] = [x + dx, y + dy];
  if (options.hold !== true) {
    w.input.pointer('up', VIEWPORT, at[0], at[1], { buttons: 0, modifiers });
  }
  return at;
}

/** The snap the running move or resize shows now. */
const shownSnap = (w: PolicyWorld) => w.policies.status().gesture?.snap ?? null;

describe('a magnetic move (FR-125, UX-007, BR-004)', () => {
  /**
   * a 3 out along the floor 5° to the right, and b beside it: at `heading`, `y` up and `reach`
   * out, of `height` units high.
   */
  const scene = (b: { heading: number; y?: number; reach?: number; height?: number }) =>
    policyWorld([
      note('a', { heading: 5, reach: 3 }),
      note('b', {
        heading: b.heading,
        reach: b.reach ?? 3,
        y: b.y ?? 0,
        height: b.height ?? 0.6,
      }),
    ]);

  it('snaps a window dragged near another flush from each of the four sides, its edge on the neighbour’s as drawn, committed once', () => {
    const cases = [
      // b's left to a's right, from the right; b's right to a's left, from the left.
      { side: 'left', b: { heading: 60 }, to: 'right', across: true },
      { side: 'right', b: { heading: -50 }, to: 'left', across: true },
      // b's bottom to a's top, from above; b's top to a's bottom, from below.
      { side: 'bottom', b: { heading: 5, y: 2.5 }, to: 'top', across: false },
      { side: 'top', b: { heading: 5, y: -2.5 }, to: 'bottom', across: false },
    ] as const;
    for (const c of cases) {
      const w = scene(c.b);
      expect(w.router.policyIds()).toContain(MAGNETIC_POLICY_ID);
      const history = w.ws.history().length;
      // Brought to 6 pixels short of a's facing edge.
      const off = apart(w, 'b', c.side, 'a', c.to, false);
      const toward = c.side === 'left' || c.side === 'top' ? 6 - off : -6 - off;
      dragBar(w, 'b', c.across ? [toward, 0] : [0, toward], { hold: true });
      expect(Math.abs(apart(w, 'b', c.side, 'a', c.to))).toBeLessThan(0.5);
      expect(shownSnap(w)?.constraints).toContainEqual({
        kind: 'edge',
        side: c.side,
        neighbourId: 'a',
        neighbourLabel: 'a',
      });
      w.input.pointer('up', VIEWPORT, 0, 0, { buttons: 0 });
      expect(w.ws.history()).toHaveLength(history + 1);
      expect(Math.abs(apart(w, 'b', c.side, 'a', c.to, false))).toBeLessThan(0.5);
      expect(w.policies.status().ended).toMatchObject({
        operation: 'node.move',
        outcome: 'committed',
      });
    }
  });

  it('lines up a dragged window’s top with a neighbour’s beside it, and its left with one it stacks on', () => {
    // Beside a, flush, 5 pixels low and taller: tops level.
    const beside = scene({ heading: 60, height: 0.9 });
    const offTop = apart(beside, 'b', 'top', 'a', 'top', false);
    dragBar(beside, 'b', [4 - apart(beside, 'b', 'left', 'a', 'right', false), 5 - offTop], {
      hold: true,
    });
    expect(Math.abs(apart(beside, 'b', 'top', 'a', 'top'))).toBeLessThan(0.5);
    expect(Math.abs(apart(beside, 'b', 'left', 'a', 'right'))).toBeLessThan(0.5);
    expect(shownSnap(beside)?.constraints).toContainEqual(
      expect.objectContaining({ kind: 'level', side: 'top', neighbourId: 'a' }),
    );
    // Under a, 4 pixels right of its left: lefts in line, b's top on a's bottom.
    const stacked = scene({ heading: 20, y: -2.5 });
    dragBar(
      stacked,
      'b',
      [
        4 - apart(stacked, 'b', 'left', 'a', 'left', false),
        6 - apart(stacked, 'b', 'top', 'a', 'bottom', false),
      ],
      { hold: true },
    );
    expect(Math.abs(apart(stacked, 'b', 'left', 'a', 'left'))).toBeLessThan(0.5);
    expect(Math.abs(apart(stacked, 'b', 'top', 'a', 'bottom'))).toBeLessThan(0.5);
    expect(shownSnap(stacked)?.constraints).toContainEqual(
      expect.objectContaining({ kind: 'level', side: 'left', neighbourId: 'a' }),
    );
  });

  it('meets a neighbour standing at another distance where the two are drawn, within half a pixel', () => {
    // b twice as far as a, drawn about half its size: beside it, then on it.
    const beside = scene({ heading: 60, reach: 6 });
    dragBar(beside, 'b', [6 - apart(beside, 'b', 'left', 'a', 'right', false), 0]);
    expect(Math.abs(apart(beside, 'b', 'left', 'a', 'right', false))).toBeLessThan(0.5);
    const under = scene({ heading: 5, reach: 6, y: -2.2 });
    dragBar(under, 'b', [0, 6 - apart(under, 'b', 'top', 'a', 'bottom', false)]);
    expect(Math.abs(apart(under, 'b', 'top', 'a', 'bottom', false))).toBeLessThan(0.5);
  });

  it('pulls a snapped window apart as the pointer goes on past ten pixels, moving it exactly as the pointer goes, and snaps it again as it comes back', () => {
    const w = scene({ heading: 60 });
    // The room's spokes off: they snap a heading of their own, beside the neighbours'.
    w.policies.configure({ snap: { spoke: 0 } });
    const off = apart(w, 'b', 'left', 'a', 'right', false);
    const [x, y] = titleBarCentre(w, 'b');
    w.input.pointer('down', VIEWPORT, x, y);
    const to = (gap: number) => {
      w.input.pointer('move', VIEWPORT, x + gap - off, y);
    };
    for (const gap of [off / 2, 20, 6]) {
      to(gap);
    }
    expect(Math.abs(apart(w, 'b', 'left', 'a', 'right'))).toBeLessThan(0.5);
    // On past the reach, nothing holds it: it stands where the pointer puts it.
    to(14);
    expect(apart(w, 'b', 'left', 'a', 'right')).toBeCloseTo(14, 1);
    expect(shownSnap(w)?.constraints ?? []).not.toContainEqual(
      expect.objectContaining({ kind: 'edge', neighbourId: 'a' }),
    );
    to(5);
    expect(Math.abs(apart(w, 'b', 'left', 'a', 'right'))).toBeLessThan(0.5);
    to(14);
    w.input.pointer('up', VIEWPORT, x + 14 - off, y, { buttons: 0 });
    expect(apart(w, 'b', 'left', 'a', 'right', false)).toBeCloseTo(14, 1);
    // Not glued: a stayed where it was.
    expect(cardOf(w, 'a')).toEqual(cardOf(w, 'a', true));
  });

  it('pulls a snapped window slowly apart with the room’s spokes on, never standing more than ten pixels from where the pointer puts it', () => {
    // The room's lens, 85°: a degree is some 9 pixels, so a spoke caught within a degree or two
    // would pull a window farther than the reach.
    const w = scene({ heading: 30 });
    expect(w.modes.fieldOfView(85).status).toBe('committed');
    expect(w.policies.status().features.snap.spoke).toBe(15);
    dragBar(w, 'b', [6 - apart(w, 'b', 'left', 'a', 'right', false), 0]);
    expect(Math.abs(apart(w, 'b', 'left', 'a', 'right', false))).toBeLessThan(0.5);
    const from = outlineEdges(w, 'b', false).left;
    const [x, y] = titleBarCentre(w, 'b');
    w.input.pointer('down', VIEWPORT, x, y);
    const offsets: number[] = [];
    let free = 0;
    // A pixel at a time, past the next spoke round, 15° on.
    for (let dx = 1; dx <= 160; dx += 1) {
      w.input.pointer('move', VIEWPORT, x + dx, y);
      if (w.policies.status().gesture === null) {
        // Within the router's slop the press is not yet a drag.
        continue;
      }
      const offset = short(outlineEdges(w, 'b', true).left - (from + dx));
      offsets.push(offset);
      if ((shownSnap(w)?.heading ?? 0) === 0) {
        free += 1;
        // Nothing within reach across (its top may stay level with a's): exactly where the
        // pointer puts it.
        expect(Math.abs(offset)).toBeLessThan(0.5);
      }
    }
    w.input.pointer('up', VIEWPORT, x + 160, y, { buttons: 0 });
    expect(Math.max(...offsets.map(Math.abs))).toBeLessThanOrEqual(10.5);
    // Some of the way a spoke or a's edge held it, and most of the way nothing across did.
    expect(offsets.some((o) => Math.abs(o) > 0.5)).toBe(true);
    expect(free).toBeGreaterThan(100);
  });

  it('moves a window freely with Ctrl, or ⌘ on a Mac, held, read at every sample, selecting and zooming nothing more', () => {
    for (const key of [{ ctrl: true }, { meta: true }]) {
      const w = scene({ heading: 60 });
      w.ws.transaction([{ type: 'selection.set', ids: ['a'] }], { source: 'user' });
      const lens = w.ws.getState().viewports.get(VIEWPORT)?.projection;
      const off = apart(w, 'b', 'left', 'a', 'right', false);
      const [x, y] = dragBar(w, 'b', [6 - off, 0], { modifiers: key, hold: true });
      // Held: 6 pixels off, where the pointer put it, and nothing snapped.
      expect(apart(w, 'b', 'left', 'a', 'right')).toBeCloseTo(6, 1);
      expect(shownSnap(w)?.constraints).toEqual([]);
      // Let go mid-drag, it snaps at the next sample; held again, it lets go.
      w.input.pointer('move', VIEWPORT, x, y);
      expect(Math.abs(apart(w, 'b', 'left', 'a', 'right'))).toBeLessThan(0.5);
      w.input.pointer('move', VIEWPORT, x, y, { modifiers: key });
      expect(apart(w, 'b', 'left', 'a', 'right')).toBeCloseTo(6, 1);
      w.input.pointer('up', VIEWPORT, x, y, { buttons: 0, modifiers: key });
      expect(apart(w, 'b', 'left', 'a', 'right', false)).toBeCloseTo(6, 1);
      // The window taken is the one selected, as a plain press selects it, and the view's lens
      // is as it was.
      expect(w.ws.getState().selection).toEqual(['b']);
      expect(w.ws.getState().viewports.get(VIEWPORT)?.projection).toEqual(lens);
    }
    // The key is Ctrl or Meta, never Shift or Alt (the takeover key).
    expect(isFreeKey({ shift: false, ctrl: true, alt: false, meta: false })).toBe(true);
    expect(isFreeKey({ shift: false, ctrl: false, alt: false, meta: true })).toBe(true);
    expect(isFreeKey({ shift: true, ctrl: false, alt: true, meta: false })).toBe(false);
  });

  it('snaps within the same ten pixels on the screen when the view is zoomed in', () => {
    for (const degrees of [360, 180]) {
      for (const [gap, snaps] of [
        [8, true],
        [13, false],
      ] as const) {
        const w = scene({ heading: 60 });
        w.policies.configure({ snap: { spoke: 0 } });
        if (degrees !== 360) {
          expect(w.modes.fieldOfView(degrees).status).toBe('committed');
        }
        dragBar(w, 'b', [gap - apart(w, 'b', 'left', 'a', 'right', false), 0]);
        const now = apart(w, 'b', 'left', 'a', 'right', false);
        if (snaps) {
          expect(Math.abs(now)).toBeLessThan(0.5);
        } else {
          expect(now).toBeCloseTo(gap, 1);
        }
      }
    }
  });

  it('snaps a window to a neighbour across the seam behind the camera', () => {
    const w = policyWorld([
      note('a', { heading: 172, reach: 3 }),
      note('b', { heading: -140, reach: 3 }),
    ]);
    // Facing the seam, the two stand either side of it.
    w.ws.transaction([{ type: 'camera.patch', id: CAMERA_ID, rotation: cameraRotation(Math.PI) }]);
    const off = apart(w, 'b', 'left', 'a', 'right', false);
    dragBar(w, 'b', [6 - off, 0]);
    expect(Math.abs(apart(w, 'b', 'left', 'a', 'right', false))).toBeLessThan(0.5);
  });

  it('does not make a window picked up near another jump before it has moved ten pixels', () => {
    const w = scene({ heading: 60 });
    // Put down 7 pixels from a, freely.
    dragBar(w, 'b', [7 - apart(w, 'b', 'left', 'a', 'right', false), 0], {
      modifiers: { ctrl: true },
    });
    expect(apart(w, 'b', 'left', 'a', 'right', false)).toBeCloseTo(7, 1);
    // Picked up again and moved 6 pixels away, past the drag's slop: it follows the pointer, 13
    // pixels off, though it stood within reach when picked up.
    dragBar(w, 'b', [6, 0], { hold: true });
    expect(apart(w, 'b', 'left', 'a', 'right')).toBeCloseTo(13, 1);
    w.input.pointer('up', VIEWPORT, 0, 0, { buttons: 0 });
  });

  it('cancels with Escape, leaving the window where it was', () => {
    const w = scene({ heading: 60 });
    const before = w.ws.getState();
    const history = w.ws.history().length;
    dragBar(w, 'b', [6 - apart(w, 'b', 'left', 'a', 'right', false), 0], { hold: true });
    w.input.key('Escape', { viewportId: VIEWPORT });
    expect(w.ws.getState().nodes).toStrictEqual(before.nodes);
    expect(w.ws.history()).toHaveLength(history);
    expect(worldMatrix(w.ws.getPresented().nodes, 'b')).toEqual(worldMatrix(before.nodes, 'b'));
    expect(w.policies.status().ended).toMatchObject({ outcome: 'cancelled', reason: 'escape' });
  });

  it('moves and resizes without snapping once magnetic positioning is turned off', () => {
    const w = scene({ heading: 60 });
    w.policies.configure({ enabled: { snap: false } });
    expect(w.router.policyIds()).not.toContain(MAGNETIC_POLICY_ID);
    expect(w.router.policyIds()).not.toContain(MAGNETIC_RESIZE_POLICY_ID);
    dragBar(w, 'b', [6 - apart(w, 'b', 'left', 'a', 'right', false), 0]);
    expect(apart(w, 'b', 'left', 'a', 'right', false)).toBeCloseTo(6, 1);
    w.policies.configure({ enabled: { snap: true } });
    expect(w.router.policyIds()).toContain(MAGNETIC_POLICY_ID);
    expect(w.router.policyIds()).toContain(MAGNETIC_RESIZE_POLICY_ID);
  });
});

describe('a magnetic resize (FR-125)', () => {
  it('snaps the edge a resize drags flush to a neighbour’s, that edge alone moving, committed once', () => {
    const w = policyWorld([
      note('a', { heading: 5, reach: 3 }),
      note('b', { heading: 60, reach: 3 }),
    ]);
    expect(w.router.policyIds()).toContain(MAGNETIC_RESIZE_POLICY_ID);
    const history = w.ws.history().length;
    const before = outlineEdges(w, 'b');
    const gap = apart(w, 'b', 'left', 'a', 'right', false);
    expect(gap).toBeGreaterThan(30);
    // Pressed on b's left edge, just outside it, half way down its card.
    const [cx, cy, , ch] = cardOf(w, 'b');
    const updates: string[][] = [];
    const stop = w.ws.subscribe((event) => {
      if (event.type === 'node.updated' && event.payload.nodeId === 'b') {
        updates.push([...event.payload.fields]);
      }
    });
    const x = cx - 2;
    const y = cy + ch / 2;
    w.input.pointer('down', VIEWPORT, x, y);
    const toward = gap - 6;
    for (let i = 1; i <= 8; i += 1) {
      w.input.pointer('move', VIEWPORT, x - (toward * i) / 8, y);
    }
    // The left edge on a's right; the right edge where the pointer's resize put it, about the
    // centre: as far out as the left edge was pulled.
    expect(Math.abs(apart(w, 'b', 'left', 'a', 'right'))).toBeLessThan(0.5);
    expect(outlineEdges(w, 'b', true).right - before.right).toBeCloseTo(toward, 0);
    expect(w.policies.status().gesture).toMatchObject({
      operation: 'node.resize',
      snaps: true,
      snap: {
        constraints: [{ kind: 'edge', side: 'left', neighbourId: 'a', neighbourLabel: 'a' }],
      },
    });
    expect(updates).toEqual([]);
    w.input.pointer('up', VIEWPORT, x - toward, y, { buttons: 0 });
    stop();
    expect(w.ws.history()).toHaveLength(history + 1);
    // One change of its size: a terminal in it is sized once.
    expect(updates.filter((fields) => fields.includes('bounds'))).toHaveLength(1);
    expect(Math.abs(apart(w, 'b', 'left', 'a', 'right', false))).toBeLessThan(0.5);
    expect(w.policies.status().ended).toMatchObject({
      operation: 'node.resize',
      outcome: 'committed',
    });
  });

  it('resizes freely with Ctrl held, as the pointer goes', () => {
    const w = policyWorld([
      note('a', { heading: 5, reach: 3 }),
      note('b', { heading: 60, reach: 3 }),
    ]);
    const gap = apart(w, 'b', 'left', 'a', 'right', false);
    const [cx, cy, , ch] = cardOf(w, 'b');
    const x = cx - 2;
    const y = cy + ch / 2;
    w.input.pointer('down', VIEWPORT, x, y, { modifiers: { ctrl: true } });
    for (let i = 1; i <= 8; i += 1) {
      w.input.pointer('move', VIEWPORT, x - ((gap - 6) * i) / 8, y, { modifiers: { ctrl: true } });
    }
    w.input.pointer('up', VIEWPORT, x - (gap - 6), y, { buttons: 0, modifiers: { ctrl: true } });
    expect(apart(w, 'b', 'left', 'a', 'right', false)).toBeCloseTo(6, 0);
  });
});
