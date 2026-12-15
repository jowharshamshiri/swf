import type { WorldRecord } from '@swf/core';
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

/** The world every preset's scene opens with. */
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

/** The places of every window round the camera: heading and height. */
function places(w: PolicyWorld, presented = false) {
  return windowIds(w).map((id) => {
    const c = centreOf(w.ws, id, presented);
    return { id, heading: headingOf(c), height: c[1] };
  });
}

const cameraHeight = (w: PolicyWorld, presented = false) =>
  (presented ? w.ws.getPresented() : w.ws.getState()).cameras.get(CAMERA_ID)?.position[1] ?? NaN;

const sized = (w: PolicyWorld, size: Partial<WorldRecord>, preview = false) =>
  w.policies.resizeWorld(size, { preview });

describe('the world’s size', () => {
  it('offers the sizes from the least that holds its windows apart to eight times a new world, a unit a step', () => {
    const w = policyWorld('sparse');
    const range = w.policies.worldSize();
    expect(range.world).toEqual(PRESET_WORLD);
    expect(range.step).toBe(WORLD_SIZE.step);
    // The windows need more than a unit each way, and the world they stand in now holds them.
    expect(range.least.width).toBeGreaterThan(WORLD_SIZE.least.width);
    expect(range.least.height).toBeGreaterThan(WORLD_SIZE.least.height);
    expect(range.least.width).toBeLessThanOrEqual(PRESET_WORLD.width);
    expect(range.least.height).toBeLessThanOrEqual(PRESET_WORLD.height);
    expect(range.most).toEqual(WORLD_SIZE.most);
    // Whole steps from the least to the most, as the kit's slider needs.
    for (const axis of ['width', 'height'] as const) {
      expect(Number.isInteger(range.least[axis])).toBe(true);
      expect(Number.isInteger((range.most[axis] - range.least[axis]) / range.step)).toBe(true);
    }
    // An empty world can shrink to a unit.
    expect(policyWorld([]).policies.worldSize().least).toEqual(WORLD_SIZE.least);
  });

  it('widens the world live while it previews, every window and the camera where they were, then commits it as one undoable change', () => {
    const w = policyWorld('sparse');
    const before = places(w);
    const history = w.ws.history().length;
    sized(w, { width: 30 }, true);
    // Shown, not committed.
    expect(w.ws.getPresented().world).toEqual({ width: 30, height: PRESET_WORLD.height });
    expect(w.ws.getState().world).toEqual(PRESET_WORLD);
    sized(w, { width: 40 }, true);
    expect(w.ws.getPresented().world.width).toBe(40);
    const result = sized(w, { width: 40 });
    expect(result?.status).toBe('committed');
    expect(w.ws.getState().world).toEqual({ width: 40, height: PRESET_WORLD.height });
    expect(w.ws.history()).toHaveLength(history + 1);
    // Every window at its heading and height: a wider world is more room round the same places.
    for (const [i, p] of places(w).entries()) {
      expect(p.heading).toBeCloseTo(before[i]?.heading ?? NaN, 12);
      expect(p.height).toBeCloseTo(before[i]?.height ?? NaN, 12);
    }
    // Drawn further apart: a turn spans more pixels.
    const view = viewGeometryOf(w.ws.getState(), VIEWPORT);
    expect(projectionFor(torus, view).periods(view).across).toBeCloseTo(40 * 80, 9);
    expect(w.ws.undo({ source: 'user' }).status).toBe('committed');
    expect(w.ws.getState().world).toEqual(PRESET_WORLD);
    // Asking for the size it has changes nothing.
    expect(sized(w, { width: PRESET_WORLD.width })).toBeNull();
  });

  it('keeps each window at its share of the world’s height, the camera too, and undo takes both back', () => {
    const w = policyWorld('sparse');
    expect(
      w.ws.transaction([{ type: 'camera.patch', id: CAMERA_ID, position: [0, 2, 0] }]).status,
    ).toBe('committed');
    const before = places(w);
    expect(sized(w, { height: 1.5 * PRESET_WORLD.height })?.status).toBe('committed');
    expect(w.ws.getState().world).toEqual({
      width: PRESET_WORLD.width,
      height: 1.5 * PRESET_WORLD.height,
    });
    for (const [i, p] of places(w).entries()) {
      const was = before[i];
      expect(p.heading).toBeCloseTo(was?.heading ?? NaN, 12);
      expect(p.height).toBeCloseTo((was?.height ?? NaN) * 1.5, 9);
    }
    expect(cameraHeight(w)).toBeCloseTo(3, 12);
    expect(w.ws.undo({ source: 'user' }).status).toBe('committed');
    for (const [i, p] of places(w).entries()) {
      expect(p.height).toBeCloseTo(before[i]?.height ?? NaN, 9);
    }
    // The camera, view state the history does not hold, follows the world back.
    expect(cameraHeight(w)).toBeCloseTo(2, 9);
    expect(w.ws.redo({ source: 'user' }).status).toBe('committed');
    expect(cameraHeight(w)).toBeCloseTo(3, 9);
  });

  it('shrinks no further than its windows allow, either way: at the least none overlaps that did not, a step less and one would', () => {
    // Across, the sparse preset's windows round the camera; down, two windows one above the other.
    const scenes = {
      width: () => policyWorld('sparse'),
      height: () =>
        policyWorld([
          note('a', { heading: 0, reach: 3, y: -1 }),
          note('b', { heading: 0, reach: 3, y: 1.5 }),
        ]),
    };
    for (const axis of ['width', 'height'] as const) {
      const w = scenes[axis]();
      // Room to shrink: a world four times the presets' each way.
      const large = { width: 4 * PRESET_WORLD.width, height: 4 * PRESET_WORLD.height };
      expect(sized(w, large)?.status).toBe('committed');
      const apart = overlapping(w);
      const least = w.policies.worldSize().least[axis];
      expect(least, axis).toBeLessThan(large[axis]);
      expect(sized(w, { [axis]: least })?.status).toBe('committed');
      expect(overlapping(w), axis).toEqual(apart);
      // Every window still in the world, its height wrapped into it.
      const { height } = w.ws.getState().world;
      for (const p of places(w)) {
        expect(p.height).toBeGreaterThanOrEqual(-height / 2);
        expect(p.height).toBeLessThan(height / 2);
      }
      // A step less is refused, naming the axis and the range.
      expect(() => sized(w, { [axis]: least - 1 })).toThrow(PolicyRefusal);
      expect(() => sized(w, { [axis]: least - 1 })).toThrow(
        new RegExp(`${axis} is from ${String(least)} `),
      );
      // A step less would have brought two windows together: the least is no larger than it must be.
      expect(
        w.ws.transaction([{ type: 'world.set', ...w.ws.getState().world, [axis]: least - 1 }])
          .status,
      ).toBe('committed');
      expect(overlapping(w).length, axis).toBeGreaterThan(apart.length);
    }
  });

  it('measures the windows once a commit, never for a preview: the same sizes while the world previews, new ones once it changes', () => {
    const w = policyWorld('sparse');
    const range = w.policies.worldSize();
    expect(w.policies.worldSize()).toBe(range);
    // A drag of a control previews: the committed scene is the same, and so are its sizes.
    sized(w, { width: 3 * PRESET_WORLD.width }, true);
    expect(w.policies.worldSize()).toBe(range);
    // Committed, the world is wider: its sizes are read again.
    expect(sized(w, { width: 3 * PRESET_WORLD.width })?.status).toBe('committed');
    const wider = w.policies.worldSize();
    expect(wider).not.toBe(range);
    expect(wider.world.width).toBe(3 * PRESET_WORLD.width);
  });

  it('refuses a size that is no number or past the most, naming the axis', () => {
    const w = policyWorld('sparse');
    expect(() => sized(w, { width: Number.NaN })).toThrow(/width is a finite number/);
    expect(() => sized(w, { height: Number.POSITIVE_INFINITY })).toThrow(
      /height is a finite number/,
    );
    expect(() => sized(w, { width: WORLD_SIZE.most.width + 1 })).toThrow(/width is from/);
    expect(w.ws.getState().world).toEqual(PRESET_WORLD);
  });

  it('moves a locked window with the world, as the world changes round it', () => {
    const w = policyWorld([note('a', { heading: 30, reach: 3, y: 2 })]);
    const node = w.ws.getState().nodes.get('a');
    expect(
      w.ws.transaction([{ type: 'node.patch', id: 'a', flags: { locked: true } }]).status,
    ).toBe('committed');
    expect(node).toBeDefined();
    expect(sized(w, { height: 2 * PRESET_WORLD.height })?.status).toBe('committed');
    expect(centreOf(w.ws, 'a')[1]).toBeCloseTo(4, 9);
  });
});
