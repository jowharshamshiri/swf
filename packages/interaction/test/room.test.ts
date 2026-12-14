import { createWorkspace } from '@swf/core';
import { models } from '@swf/models';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { RoomPlace } from '../src/index.js';
import { ROOM_FLOOR, ROOM_PACE, RoomMotion, roomPlaceOf, standingInRoom } from '../src/index.js';
import { windowCommands } from './fixtures.js';

const W = 800;
const FULL_CIRCLE = 2 * Math.PI;
/** The world's height in these rooms, in world units. */
const WORLD = 20;
const LIMITS = { ...ROOM_FLOOR, height: WORLD };
/** Pixels down for each unit of height in these views. */
const PER_UNIT = 68;

/** A drag of `dx`, `dy` pixels from `start` in a view `W` wide showing the whole circle. */
const drag = (start: RoomPlace, dx: number, dy: number, alongFloor = false) =>
  models.dragStep(LIMITS, ROOM_PACE, {
    start,
    dx,
    dy,
    width: W,
    fieldOfView: FULL_CIRCLE,
    perUnit: PER_UNIT,
    alongFloor,
  });

const inside = (p: RoomPlace) =>
  p.floor >= ROOM_FLOOR.nearest &&
  p.floor <= ROOM_FLOOR.farthest &&
  p.height >= -WORLD / 2 &&
  p.height < WORLD / 2 &&
  p.heading > -Math.PI - 1e-12 &&
  p.heading <= Math.PI + 1e-12;

const place = fc.record({
  heading: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
  floor: fc.double({ min: 2, max: 13.5, noNaN: true }),
  height: fc.double({ min: -WORLD / 2, max: WORLD / 2, maxExcluded: true, noNaN: true }),
});
const pixels = fc.double({ min: -5000, max: 5000, noNaN: true });

describe('the room every window stands in (Swf.Room)', () => {
  it('brings a window dragged a whole view across, the full circle, back where it began', () => {
    const start = { heading: 0.4, floor: 5.2, height: 1.1 };
    const round = drag(start, W, 0);
    expect(round.heading).toBeCloseTo(start.heading, 12);
    expect(round.floor).toBe(start.floor);
    expect(round.height).toBe(start.height);
    // In steps across the seam, the same.
    let at = start;
    for (let i = 0; i < 16; i += 1) {
      at = drag(at, W / 16, 0);
    }
    expect(at.heading).toBeCloseTo(start.heading, 9);
  });

  it('turns a window by the motion across at the view’s angle a pixel, and keeps it inside the room', () => {
    fc.assert(
      fc.property(place, pixels, pixels, fc.boolean(), (start, dx, dy, alongFloor) => {
        const moved = drag(start, dx, dy, alongFloor);
        expect(inside(moved)).toBe(true);
        const turned = start.heading + (dx / W) * FULL_CIRCLE;
        expect(Math.cos(moved.heading - turned)).toBeCloseTo(1, 9);
      }),
    );
  });

  it('brings a window dragged a whole world’s height up or down back where it began, as across', () => {
    fc.assert(
      fc.property(place, fc.integer({ min: -3, max: 3 }), (start, k) => {
        const round = drag(start, 0, k * WORLD * PER_UNIT);
        expect(round.floor).toBe(start.floor);
        expect(Math.abs(models.wrap(round.height - start.height, WORLD))).toBeLessThan(1e-9);
      }),
    );
  });

  it('brings a window dragged past the world’s top in at its bottom, and past its bottom in at its top', () => {
    // Half a unit under the top, raised a unit: half a unit over the bottom.
    const over = drag({ heading: 0, floor: 5, height: WORLD / 2 - 0.5 }, 0, -PER_UNIT);
    expect(over.height).toBeCloseTo(-WORLD / 2 + 0.5, 9);
    const under = drag({ heading: 0, floor: 5, height: -WORLD / 2 + 0.5 }, 0, PER_UNIT);
    expect(under.height).toBeCloseTo(WORLD / 2 - 0.5, 9);
    // However far: the height goes round the world.
    expect(drag({ heading: 0, floor: 5, height: 0 }, 0, 1000).height).toBeCloseTo(
      models.wrap(-1000 / PER_UNIT, WORLD),
      9,
    );
  });

  it('wraps a value into the half-open period about 0, by one rule for heading and height', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -1e4, max: 1e4, noNaN: true }),
        fc.double({ min: 0.5, max: 100, noNaN: true }),
        (value, period) => {
          const wrapped = models.wrap(value, period);
          expect(wrapped).toBeGreaterThanOrEqual(-period / 2);
          expect(wrapped).toBeLessThan(period / 2);
          const turns = (value - wrapped) / period;
          expect(Math.abs(turns - Math.round(turns))).toBeLessThan(1e-6);
        },
      ),
    );
    expect(models.wrap(WORLD / 2, WORLD)).toBe(-WORLD / 2);
    expect(models.wrap(-WORLD / 2, WORLD)).toBe(-WORLD / 2);
  });

  it('raises a window the same height for a pixel whatever its distance, and Shift moves it along the floor instead', () => {
    const near = drag({ heading: 0, floor: 2, height: 0 }, 0, -PER_UNIT);
    const far = drag({ heading: 0, floor: 13, height: 0 }, 0, -PER_UNIT);
    expect(near.height).toBeCloseTo(1, 12);
    expect(far.height).toBeCloseTo(1, 12);
    expect(near.floor).toBe(2);
    expect(far.floor).toBe(13);
    const out = drag({ heading: 0, floor: 5, height: 1 }, 0, 27, true);
    expect(out.floor).toBeCloseTo(6, 12);
    expect(out.height).toBe(1);
    // Never out past the room's edge along the floor.
    expect(drag({ heading: 0, floor: 13, height: 0 }, 0, 1000, true).floor).toBe(13.5);
  });

  it('moves a window along the floor with the wheel, down farther, and stands a dropped window where it lands', () => {
    const start = { heading: 1, floor: 5, height: 0.5 };
    const farther = models.wheelOnFloor(LIMITS, ROOM_PACE, start, 100);
    expect(farther.floor).toBeCloseTo(5 * Math.exp(0.12), 12);
    expect(farther.heading).toBeCloseTo(1, 12);
    expect(farther.height).toBe(0.5);
    expect(models.wheelOnFloor(LIMITS, ROOM_PACE, start, -100000).floor).toBe(2);
    const dropped = models.floorDrop(LIMITS, start, 3, -4);
    expect(dropped.floor).toBeCloseTo(5, 12);
    expect(dropped.heading).toBeCloseTo(Math.atan2(3, 4), 12);
    expect(dropped.height).toBe(0.5);
  });

  it('raises a camera by a height round the world, and keeps a place inside the room', () => {
    expect(models.raisedBy(LIMITS, 9, 2)).toBeCloseTo(-9, 12);
    expect(models.raisedBy(LIMITS, -9, -2)).toBeCloseTo(9, 12);
    expect(models.raisedBy(LIMITS, 1, WORLD)).toBeCloseTo(1, 12);
    const kept = models.keepInRoom(LIMITS, { heading: 4, floor: 20, height: 13 });
    expect(kept.floor).toBe(13.5);
    expect(kept.height).toBeCloseTo(-7, 12);
    expect(kept.heading).toBeCloseTo(4 - FULL_CIRCLE, 12);
  });

  it('reads a window’s place from the scene and stands it at a place, in its group too', () => {
    const ws = createWorkspace({ id: 'room' });
    const made = ws.transaction([
      {
        type: 'node.create',
        node: {
          id: 'g',
          kind: 'group',
          bounds: [1, 1, 1],
          transform: {
            position: [0, 0, 0],
            rotation: [0, Math.sin(0.35), 0, Math.cos(0.35)],
            scale: [1, 1, 1],
          },
        },
      },
      ...windowCommands([
        { id: 'a', heading: 0.5, distance: 5, y: 1 },
        { id: 'b', heading: -1, distance: 4, y: 0, parentId: 'g' },
      ]),
    ]);
    expect(made.status).toBe('committed');
    const eye = [0, 0, 0] as const;
    const a = roomPlaceOf(ws.getState(), 'a', eye);
    expect(a.heading).toBeCloseTo(0.5, 9);
    expect(a.height).toBeCloseTo(1, 9);
    const there = { heading: 2.5, floor: 9, height: -2 };
    // The camera's own height does not change a window's: it stands at its own in the world.
    expect(roomPlaceOf(ws.getState(), 'a', [0, 7, 0]).height).toBeCloseTo(1, 9);
    for (const id of ['a', 'b']) {
      const transform = standingInRoom(ws.getState(), id, eye, there);
      if (transform === null) throw new Error('no placement');
      ws.dispatch({ type: 'node.patch', id, transform });
      const now = roomPlaceOf(ws.getState(), id, eye);
      expect(now.heading).toBeCloseTo(there.heading, 9);
      expect(now.floor).toBeCloseTo(there.floor, 9);
      expect(now.height).toBeCloseTo(there.height, 9);
    }
  });
});

describe('a pointer’s motion of a window round the room', () => {
  const at = (x: number, y: number, shift = false) => ({ x, y, modifiers: { shift } });
  const start: RoomPlace = { heading: 0, floor: 5, height: 0 };

  it('starts afresh when Shift changes, from where the pointer was last, losing no motion', () => {
    const motion = new RoomMotion(start, at(100, 100), LIMITS);
    const raised = motion.moved(at(100, 66), W, FULL_CIRCLE, PER_UNIT);
    expect(raised.height).toBeCloseTo(0.5, 12);
    motion.accept(raised);
    // Shift pressed at the next position: the 27 px since then move it along the floor.
    const out = motion.moved(at(100, 93, true), W, FULL_CIRCLE, PER_UNIT);
    expect(out).toMatchObject({ height: raised.height });
    expect(out.floor).toBeCloseTo(6, 12);
  });

  it('carries on from where the wheel put the window, counting no motion twice', () => {
    const motion = new RoomMotion(start, at(0, 0), LIMITS);
    motion.accept(motion.moved(at(100, 0), W, FULL_CIRCLE, PER_UNIT));
    const wheeled = motion.wheeled(100);
    expect(wheeled.floor).toBeCloseTo(5 * Math.exp(0.12), 12);
    motion.accept(wheeled);
    motion.restart();
    const on = motion.moved(at(150, 0), W, FULL_CIRCLE, PER_UNIT);
    expect(on.heading).toBeCloseTo((150 / W) * FULL_CIRCLE, 12);
    expect(on.floor).toBeCloseTo(wheeled.floor, 12);
  });

  it('leaves the window where it stood when a proposed place is refused', () => {
    const motion = new RoomMotion(start, at(0, 0), LIMITS);
    motion.moved(at(0, -68), W, FULL_CIRCLE, PER_UNIT);
    expect(motion.place).toBe(start);
    // The wheel turns from where it stands, not from the place refused.
    expect(motion.wheeled(0)).toEqual(start);
  });
});
