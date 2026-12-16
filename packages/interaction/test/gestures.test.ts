import type { CancelReason, Constraint, Workspace } from '@swf/core';
import { SwfFailure } from '@swf/core';
import { models } from '@swf/models';
import { headingOf } from '@swf/projections';
import { describe, expect, it } from 'vitest';
import type { InteractionEvent, InteractionPolicy, Modifiers, PointerType } from '../src/index.js';
import {
  createSyntheticInput,
  INTERACTION_API_VERSION,
  READABLE_SCALE,
  ROOM_FLOOR,
  roomPlaceOf,
  WHEEL_REST_MS,
} from '../src/index.js';
import type { World } from './fixtures.js';
import {
  barOf,
  cardOf,
  contentOf,
  H,
  onCard,
  scaleOf,
  titleBar,
  W,
  world,
  WORLD,
} from './fixtures.js';

/** Pixels down the view for each unit of height: the whole world's height is the view's. */
const PER_UNIT = H / WORLD;

const ahead = { id: 'a', heading: 0, distance: 3 } as const;

/** Which gestures started and how each ended, in order. */
function story(events: readonly InteractionEvent[]): string[] {
  return events.flatMap((e) => {
    switch (e.type) {
      case 'gesture.started':
        return [`start ${e.operation}`];
      case 'gesture.ended':
        return [
          `end ${e.finish.outcome}${e.finish.outcome === 'cancelled' ? ` ${e.finish.reason}` : ''}`,
        ];
      case 'content.pressed':
      case 'pointer.hovered':
      case 'pointer.doublePressed':
      case 'capture.released':
      case 'settings.changed':
        return [];
    }
  });
}

const transformOf = (ws: Workspace, id: string) => ws.getState().nodes.get(id)?.transform;
/** Where a window stands in the room, seen from the camera at the centre. */
const placeOf = (ws: Workspace, id: string) => roomPlaceOf(ws.getState(), id, [0, 0, 0]);
/** Radians of heading a pointer moves a window by for each pixel across the 360° view. */
const PER_PIXEL = (2 * Math.PI) / W;

/** Starts dragging window `a` by its title bar and moves it by (dx, dy). */
function drag(w: World, dx: number, dy: number, modifiers: { shift?: boolean } = {}) {
  const [x, y] = titleBar(w.ws, 'a');
  expect(w.input.pointer('down', 'v', x, y, { modifiers })).toMatchObject({
    consumed: true,
    route: 'gesture',
    gestureId: null,
    region: 'title-bar',
  });
  const moved = w.input.pointer('move', 'v', x + dx, y + dy, { modifiers });
  expect(moved.gestureId).not.toBeNull();
  return { x, y, gestureId: moved.gestureId ?? '' };
}

describe('window drags (§13.3, FR-105, BR-004)', () => {
  it('wait for the slop, preview each move, and commit once on release', () => {
    const w = world([ahead]);
    const { ws, input, router, events } = w;
    const before = transformOf(ws, 'a');
    const [x, y] = titleBar(ws, 'a');
    input.pointer('down', 'v', x, y);
    expect(router.captures()).toEqual([
      { deviceId: 'synthetic', pointerId: 1, viewportId: 'v', gestureId: null },
    ]);
    // Within the slop: still pending, nothing previewed.
    expect(input.pointer('move', 'v', x + 3, y).gestureId).toBeNull();
    const moved = input.pointer('move', 'v', x + 40, y + 10);
    const gestureId = moved.gestureId ?? '';
    expect(story(events)).toEqual(['start node.move']);
    const preview = ws.getPreview(`interaction:${gestureId}`);
    expect(preview?.nodes.get('a')?.transform).not.toEqual(before);
    // The committed scene is untouched until release.
    expect(transformOf(ws, 'a')).toBe(before);
    input.pointer('move', 'v', x + 60, y + 15);
    const history = ws.history().length;
    const up = input.pointer('up', 'v', x + 60, y + 15);
    expect(up.operation).toMatchObject({ name: 'node.move', outcome: { outcome: 'committed' } });
    expect(ws.history()).toHaveLength(history + 1);
    expect(ws.getPreview(`interaction:${gestureId}`)).toBeUndefined();
    // Across in heading by the view's angle a pixel, down in height by the view's rows a unit,
    // as far out along the floor as it was.
    const place = placeOf(ws, 'a');
    expect(place.heading).toBeCloseTo(60 * PER_PIXEL, 12);
    expect(place.height).toBeCloseTo(-15 / PER_UNIT, 12);
    expect(place.floor).toBeCloseTo(3, 12);
    expect(story(events)).toEqual(['start node.move', 'end committed']);
    expect(events.filter((e) => e.type === 'capture.released')).toHaveLength(1);
    expect(router.captures()).toEqual([]);
    // A late release from the same pointer is ignored.
    expect(input.pointer('up', 'v', x, y)).toMatchObject({ consumed: false, route: 'ignored' });
    expect(ws.history()).toHaveLength(history + 1);
  });

  it('raise a window as far for a pixel whatever its distance, keeping it upright', () => {
    const raised = (distance: number) => {
      const w = world([{ id: 'a', heading: 0.4, distance }]);
      const rotation = transformOf(w.ws, 'a')?.rotation;
      const { x, y } = drag(w, -20, -10);
      w.input.pointer('up', 'v', x - 20, y - 10);
      expect(transformOf(w.ws, 'a')?.rotation).toEqual(rotation);
      return placeOf(w.ws, 'a');
    };
    for (const place of [raised(2.5), raised(9)]) {
      expect(place.height).toBeCloseTo(0.5, 12);
      expect(place.heading).toBeCloseTo(0.4 - 20 * PER_PIXEL, 12);
    }
    expect(raised(2.5).floor).toBeCloseTo(2.5, 12);
    expect(raised(9).floor).toBeCloseTo(9, 12);
  });

  it('move a window along the floor with Shift, keeping its height, from where it stands when Shift changes', () => {
    const w = world([ahead]);
    const { x, y } = drag(w, 0, 27, { shift: true });
    // Down with Shift held: a 27th of a unit farther a pixel, the height kept.
    w.input.pointer('move', 'v', x, y + 54, { modifiers: { shift: true } });
    // Shift let go: the motion from here on raises and lowers it again.
    w.input.pointer('move', 'v', x, y + 20);
    w.input.pointer('up', 'v', x, y + 20);
    const place = placeOf(w.ws, 'a');
    expect(place.floor).toBeCloseTo(5, 12);
    expect(place.height).toBeCloseTo(34 / PER_UNIT, 12);
    expect(place.heading).toBeCloseTo(0, 12);
  });

  it('bring a window dragged past the world’s bottom in at its top, and past its top in at its bottom', () => {
    const w = world([ahead]);
    // 300 px down, 15 units: past the bottom, 10 under the camera, by 5.
    const { x, y } = drag(w, 0, 300);
    w.input.pointer('up', 'v', x, y + 300);
    expect(placeOf(w.ws, 'a').height).toBeCloseTo(5, 9);
    expect(placeOf(w.ws, 'a').floor).toBeCloseTo(3, 12);
    const up = world([ahead]);
    const at = drag(up, 0, -260);
    up.input.pointer('up', 'v', at.x, at.y - 260);
    expect(placeOf(up.ws, 'a').height).toBeCloseTo(-7, 9);
    // However far: round the world.
    const far = world([ahead]);
    const from = drag(far, 0, 1010);
    far.input.pointer('up', 'v', from.x, from.y + 1010);
    expect(placeOf(far.ws, 'a').height).toBeCloseTo(models.wrap(-1010 / PER_UNIT, WORLD), 9);
  });

  it('keep a window inside the room along the floor however far it is dragged', () => {
    const near = world([ahead]);
    const at = drag(near, 0, -1000, { shift: true });
    near.input.pointer('up', 'v', at.x, at.y - 1000, { modifiers: { shift: true } });
    expect(placeOf(near.ws, 'a')).toMatchObject({ floor: ROOM_FLOOR.nearest, height: 0 });
  });

  it('move a window along the floor by the wheel mid-drag, the drag carrying on from there', () => {
    const w = world([ahead]);
    const { x, y } = drag(w, 30, 0);
    // A wheel during the drag: down is farther, by e^(0.0012 a pixel); up nearer.
    expect(w.input.wheel('v', x + 30, y, -100)).toMatchObject({ consumed: true, route: 'gesture' });
    w.input.pointer('move', 'v', x + 40, y);
    w.input.pointer('up', 'v', x + 40, y);
    const place = placeOf(w.ws, 'a');
    expect(place.floor).toBeCloseTo(3 * Math.exp(-0.12), 12);
    expect(place.heading).toBeCloseTo(40 * PER_PIXEL, 12);
    expect(place.height).toBeCloseTo(0, 12);
  });

  it('move a window as far by a wheel turned sideways as by one turned upright', () => {
    /** How far out a drag 30 px across leaves the window after one wheel scroll with Shift held. */
    const after = (deltaX: number, deltaY: number) => {
      const w = world([ahead]);
      const { x, y } = drag(w, 30, 0);
      expect(
        w.input.wheel('v', x + 30, y, deltaY, { deltaX, modifiers: { shift: true } }),
      ).toMatchObject({ consumed: true, route: 'gesture' });
      w.input.pointer('up', 'v', x + 30, y);
      return placeOf(w.ws, 'a').floor;
    };
    const upright = after(0, 100);
    // 100 px turned down: farther, whether in deltaY or, as browsers on Windows and Linux turn
    // a wheel with Shift held, in deltaX with deltaY zero (or minus zero).
    expect(upright).toBeCloseTo(3 * Math.exp(0.12), 12);
    expect(after(100, 0)).toBeCloseTo(upright, 12);
    expect(after(100, -0)).toBeCloseTo(upright, 12);
    // A scroll with a vertical part is read by that part alone.
    expect(after(-40, 100)).toBeCloseTo(upright, 12);
  });

  it('commit only what constraints allow, and cancel when the commit is refused', () => {
    let allowed = true;
    const gate: Constraint = {
      id: 'test.gate',
      order: 0,
      required: true,
      resolve: (input) =>
        allowed
          ? { kind: 'accept', transform: input.transform }
          : { kind: 'reject', reason: 'closed' },
    };
    const w = world([ahead]);
    w.ws.registerConstraint(gate);
    const before = transformOf(w.ws, 'a');
    const { x, y } = drag(w, 40, 0);
    allowed = false;
    const up = w.input.pointer('up', 'v', x + 40, y);
    expect(up.operation?.outcome).toMatchObject({
      outcome: 'cancelled',
      reason: 'constraint-rejected',
      error: { code: 'CONSTRAINT_REJECTED' },
    });
    expect(transformOf(w.ws, 'a')).toBe(before);
    expect(story(w.events)).toEqual(['start node.move', 'end cancelled constraint-rejected']);
    expect(w.router.captures()).toEqual([]);
  });
});

describe('pointer capture (FR-104, BR-009, AC-003)', () => {
  it('keeps the window moving with the pointer outside the viewport', () => {
    const w = world([ahead]);
    const { x, y } = drag(w, 20, 0);
    expect(w.input.pointer('move', 'v', W + 50, y)).toMatchObject({
      consumed: true,
      route: 'gesture',
    });
    w.input.pointer('move', 'v', x + 70, y);
    w.input.pointer('up', 'v', x + 70, y);
    expect(placeOf(w.ws, 'a').heading).toBeCloseTo(70 * PER_PIXEL, 12);
  });

  it('keeps its target over other windows and across a viewport resize', () => {
    const w = world([ahead, { id: 'b', heading: 1.2, distance: 2.5 }]);
    const { x, y } = drag(w, 10, 0);
    const [bx, by] = contentOf(w.ws, 'b');
    expect(w.input.pointer('move', 'v', bx, by).gestureId).not.toBeNull();
    expect(
      w.ws.dispatch({
        type: 'viewport.patch',
        id: 'v',
        size: { width: W / 2, height: H / 2, devicePixelRatio: 1 },
      }).status,
    ).toBe('committed');
    w.input.pointer('move', 'v', (x + 60) / 2, y / 2);
    w.input.pointer('up', 'v', (x + 60) / 2, y / 2);
    expect(story(w.events)).toEqual(['start node.move', 'end committed']);
    expect(placeOf(w.ws, 'a').heading).not.toBeCloseTo(0, 3);
    expect(w.ws.getState().nodes.get('b')?.transform.position).toEqual([
      2.5 * Math.sin(1.2),
      0,
      -2.5 * Math.cos(1.2),
    ]);
  });

  it('drags a surface across the seam continuously, as one Surface ID (AC-003)', () => {
    const w = world([{ id: 'a', heading: Math.PI - 0.05, distance: 3 }]);
    // Grab the left end of the title bar, so the window's centre lies right of the pointer.
    const [x, y] = onCard(w.ws, 'a', [-0.85, 0.5]);
    w.input.pointer('down', 'v', x, y);
    const headings: number[] = [];
    for (let px = x + 5; px <= W - 1; px += 5) {
      w.input.pointer('move', 'v', px, y);
      const id = w.events.find((e) => e.type === 'gesture.started');
      const preview = w.ws.getPreview(
        `interaction:${id?.type === 'gesture.started' ? id.gestureId : ''}`,
      );
      const p = preview?.nodes.get('a')?.transform.position ?? [0, 0, 0];
      headings.push(Math.atan2(p[0], -p[2]));
    }
    w.input.pointer('up', 'v', W - 1, y);
    // The window's centre crossed the seam (heading through ±π) with no jump in between.
    const unwrapped = headings.map((h) => (h < 0 ? h + 2 * Math.PI : h));
    expect(unwrapped.at(-1)).toBeGreaterThan(Math.PI);
    for (let i = 1; i < unwrapped.length; i++) {
      const step = (unwrapped[i] ?? 0) - (unwrapped[i - 1] ?? 0);
      expect(step).toBeGreaterThan(0);
      expect(step).toBeLessThan(0.05);
    }
    // Both copies of its card now pick as the same window.
    const left = w.router.pick('v', 2, y);
    const right = w.router.pick('v', W - 2, y);
    expect(left.kind === 'hit' && left.target.nodeId).toBe('a');
    expect(right.kind === 'hit' && right.target.nodeId).toBe('a');
  });
});

describe('cancellation (FR-112)', () => {
  const triggers: [CancelReason, (w: World, x: number, y: number) => void][] = [
    ['escape', (w) => void w.input.key('Escape')],
    ['capture-lost', (w, x, y) => void w.input.pointer('cancel', 'v', x, y)],
    ['view-disposed', (w) => void w.ws.dispatch({ type: 'viewport.delete', id: 'v' })],
    [
      'target-detached',
      (w) => void w.ws.dispatch({ type: 'node.delete', id: 'a', mode: 'subtree' }),
    ],
    ['host', (w) => void w.router.cancel()],
    [
      'view-disposed',
      (w) => {
        w.router.dispose();
      },
    ],
  ];

  for (const [reason, trigger] of triggers) {
    it(`ends a drag on ${reason}, restoring the pre-drag state and releasing the pointer`, () => {
      const w = world([ahead]);
      const before = transformOf(w.ws, 'a');
      const history = w.ws.history().length;
      const { x, y, gestureId } = drag(w, 40, 0);
      trigger(w, x + 40, y);
      expect(story(w.events)).toEqual(['start node.move', `end cancelled ${reason}`]);
      expect(w.events.filter((e) => e.type === 'capture.released')).toHaveLength(1);
      expect(w.ws.getPreview(`interaction:${gestureId}`)).toBeUndefined();
      expect(w.ws.history()).toHaveLength(reason === 'target-detached' ? history + 1 : history);
      if (reason !== 'target-detached') {
        expect(transformOf(w.ws, 'a')).toBe(before);
      }
      if (reason !== 'view-disposed') {
        expect(w.router.captures()).toEqual([]);
        // The pointer's later release belongs to no gesture.
        expect(w.input.pointer('up', 'v', x + 40, y).route).toBe('ignored');
      }
    });
  }

  it('ends a drag when the workspace is disposed', async () => {
    const w = world([ahead]);
    drag(w, 40, 0);
    await w.ws.dispose();
    expect(story(w.events)).toEqual(['start node.move', 'end cancelled workspace-disposed']);
  });

  it('drops a pending press whose window is deleted before it moves', () => {
    const w = world([ahead]);
    const [x, y] = titleBar(w.ws, 'a');
    w.input.pointer('down', 'v', x, y);
    expect(w.ws.dispatch({ type: 'node.delete', id: 'a', mode: 'subtree' }).status).toBe(
      'committed',
    );
    expect(w.router.captures()).toEqual([]);
    expect(w.events.map((e) => e.type)).toEqual(['capture.released']);
    expect(w.input.pointer('move', 'v', x + 40, y).route).toBe('ignored');
  });

  it('treats a second press of a held pointer as a lost capture', () => {
    const w = world([ahead]);
    const { x, y } = drag(w, 40, 0);
    w.input.pointer('down', 'v', x, y);
    expect(story(w.events)).toEqual(['start node.move', 'end cancelled capture-lost']);
    expect(w.router.captures()).toHaveLength(1);
  });

  it('cancels when another commit makes the preview impossible', () => {
    const w = world([ahead]);
    drag(w, 40, 0);
    // Locking the window makes the operator's preview of it invalid.
    expect(w.ws.dispatch({ type: 'node.patch', id: 'a', flags: { locked: true } }).status).toBe(
      'committed',
    );
    expect(story(w.events)).toEqual(['start node.move', 'end cancelled invalidated']);
    expect(w.router.captures()).toEqual([]);
  });

  it('turns a cancelled camera drag back', () => {
    const w = world([]);
    const before = w.ws.getState().cameras.get('cam')?.rotation;
    w.input.pointer('down', 'v', W / 2, H / 2);
    w.input.pointer('move', 'v', W / 2 + 80, H / 2 + 20);
    expect(w.ws.getState().cameras.get('cam')?.rotation).not.toEqual(before);
    w.input.key('Escape');
    expect(w.ws.getState().cameras.get('cam')?.rotation).toEqual(before);
    expect(story(w.events)).toEqual(['start camera.turn', 'end cancelled escape']);
  });

  it('cancels a gesture whose policy fails, and reports the failure', () => {
    const failing: InteractionPolicy = {
      id: 'test.failing/1',
      apiVersion: INTERACTION_API_VERSION,
      priority: 1000,
      operations: ['node.move'],
      claim: (context) =>
        context.region === 'title-bar'
          ? {
              kind: 'drag',
              pointers: 1,
              operation: 'node.move',
              nodeId: 'a',
              begin: (session) => ({
                update: () => {
                  session.preview([{ type: 'node.patch', id: 'a', bounds: [3, 3, 0.01] }]);
                  throw new Error('broken policy');
                },
                finish: () => ({ outcome: 'unchanged' }),
                cancel: () => undefined,
              }),
            }
          : null,
    };
    const w = world([ahead]);
    w.router.registerPolicy(failing);
    const [x, y] = titleBar(w.ws, 'a');
    w.input.pointer('down', 'v', x, y);
    expect(() => w.input.pointer('move', 'v', x + 30, y)).toThrow('broken policy');
    expect(story(w.events)).toEqual(['start node.move', 'end cancelled host']);
    expect(w.router.captures()).toEqual([]);
    expect(w.ws.getState().nodes.get('a')?.bounds).toEqual([2, 1.2, 0.01]);
  });
});

describe('native content and takeover (FR-103, FR-108, FR-110)', () => {
  it('leaves presses on content native unless a takeover is active', () => {
    const w = world([ahead]);
    const [x, y] = contentOf(w.ws, 'a');
    expect(w.input.pointer('down', 'v', x, y)).toMatchObject({
      consumed: false,
      route: 'native',
      region: 'content',
    });
    expect(w.router.captures()).toEqual([]);
    expect(w.input.pointer('move', 'v', x + 40, y).route).toBe('ignored');
    w.input.pointer('up', 'v', x + 40, y);
    // The takeover modifier turns the same press into a window drag.
    expect(w.input.pointer('down', 'v', x, y, { modifiers: { alt: true } }).route).toBe('gesture');
    w.input.pointer('move', 'v', x + 40, y, { modifiers: { alt: true } });
    expect(w.input.pointer('up', 'v', x + 40, y).operation?.name).toBe('node.move');
    // So does the named takeover control.
    w.router.setTakeover(true);
    const [cx, cy] = contentOf(w.ws, 'a');
    expect(w.input.pointer('down', 'v', cx, cy).route).toBe('gesture');
    w.input.pointer('up', 'v', cx, cy);
    w.router.setTakeover(false);
    expect(w.input.pointer('down', 'v', cx, cy).route).toBe('native');
  });

  it('leaves Alt and a press to content that keeps the takeover modifier, and says so as it hovers', () => {
    // b's content keeps Alt and a press as its own, as a terminal does.
    const w = world([ahead, { id: 'b', heading: 1.6, distance: 3 }], {
      router: { takeover: (surfaceId) => surfaceId !== 'b-view' },
    });
    const alt = { modifiers: { alt: true } };
    const hovered = () => {
      const last = w.events.filter((e) => e.type === 'pointer.hovered').at(-1);
      return last?.type === 'pointer.hovered' ? last.shows : null;
    };
    const [bx, by] = contentOf(w.ws, 'b');
    w.input.pointer('move', 'v', bx, by, alt);
    expect(hovered()).toBe('content');
    expect(w.input.pointer('down', 'v', bx, by, alt)).toMatchObject({
      consumed: false,
      route: 'native',
      region: 'content',
    });
    expect(w.events.at(-1)).toEqual({
      type: 'content.pressed',
      viewportId: 'v',
      nodeId: 'b',
      surfaceId: 'b-view',
    });
    w.input.pointer('up', 'v', bx, by, alt);
    // a's content does not: Alt takes a press on it over.
    const [ax, ay] = contentOf(w.ws, 'a');
    w.input.pointer('move', 'v', ax, ay, alt);
    expect(hovered()).toBe('takeover');
    expect(w.input.pointer('down', 'v', ax, ay, alt).route).toBe('gesture');
    w.input.pointer('up', 'v', ax, ay, alt);
    // The host's takeover control takes every content's presses, b's too.
    w.router.setTakeover(true);
    expect(w.input.pointer('down', 'v', bx, by).route).toBe('gesture');
    w.input.pointer('up', 'v', bx, by);
  });

  it('says a press was left to a window’s content, once, taking nothing of it', () => {
    const w = world([ahead]);
    const [x, y] = contentOf(w.ws, 'a');
    const before = w.ws.getState();
    expect(w.input.pointer('down', 'v', x, y)).toMatchObject({ consumed: false, route: 'native' });
    expect(w.events).toEqual([
      { type: 'content.pressed', viewportId: 'v', nodeId: 'a', surfaceId: 'a-view' },
    ]);
    // The router changes nothing of the scene: what the press means is the host's.
    expect(w.ws.getState()).toBe(before);
    w.input.pointer('up', 'v', x, y);
    expect(w.events).toHaveLength(1);
    // A press the router takes is no press on content.
    const [tx, ty] = titleBar(w.ws, 'a');
    w.input.pointer('down', 'v', tx, ty);
    w.input.pointer('up', 'v', tx, ty);
    expect(w.events.filter((e) => e.type === 'content.pressed')).toHaveLength(1);
  });

  it('activates a proxy surface on a tap instead of passing input to content', () => {
    const w = world([ahead], {
      router: { presentation: () => 'proxy' },
    });
    const [x, y] = contentOf(w.ws, 'a');
    expect(w.input.pointer('down', 'v', x, y).route).toBe('gesture');
    w.input.pointer('up', 'v', x, y);
    expect(w.ws.getState().selection).toEqual(['a']);
    expect(w.ws.getState().focusedId).toBe('a');
  });

  it('leaves every wheel over live content to it, and moves a window along the floor by the wheel over its title bar', () => {
    const w = world([ahead]);
    const [x, y] = contentOf(w.ws, 'a');
    const before = transformOf(w.ws, 'a');
    // Content is offered the wheel first, whatever is held but the zoom key (Ctrl with Shift, or
    // Alt), which is the view's: it scrolls, sideways too, or zooms.
    for (const modifiers of [{}, { shift: true }, { ctrl: true }, { meta: true }]) {
      expect(w.input.wheel('v', x, y, 120, { modifiers })).toMatchObject({
        consumed: false,
        route: 'native',
      });
    }
    expect(transformOf(w.ws, 'a')).toBe(before);
    // The resize band takes no wheel.
    const [ex, ey] = onCard(w.ws, 'a', [0.99, 0]);
    expect(w.input.wheel('v', ex, ey, 120)).toMatchObject({ consumed: false, route: 'ignored' });
    // Over its title bar the plain wheel moves it along the floor; with Ctrl, the view zooms.
    const [tx, ty] = titleBar(w.ws, 'a');
    expect(w.input.wheel('v', tx, ty, 120, { modifiers: { ctrl: true } })).toMatchObject({
      consumed: false,
      region: 'title-bar',
      reason: 'the view is zoomed by its host',
    });
    expect(w.input.wheel('v', tx, ty, -100)).toMatchObject({
      consumed: true,
      route: 'command',
      operation: { name: 'node.move' },
    });
    // 100 px of wheel turned up: nearer along the floor by e^(−0.12), its heading and height kept.
    expect(placeOf(w.ws, 'a')).toMatchObject({ heading: 0, height: 0 });
    expect(placeOf(w.ws, 'a').floor).toBeCloseTo(3 * Math.exp(-0.12), 12);
  });

  it('leaves a pinch over any part of a window to the host that zooms the view, and one over live content once the content declines it', () => {
    const w = world([ahead]);
    const before = w.ws.getState();
    const pinch = { modifiers: { ctrl: true } };
    const zoomed = (region: string) => ({
      consumed: false,
      route: 'ignored',
      region,
      target: { nodeId: 'a' },
      reason: 'the view is zoomed by its host',
    });
    // Its title bar, its frame and its resize band: never the page's, never the window's depth.
    const [tx, ty] = titleBar(w.ws, 'a');
    expect(w.input.wheel('v', tx, ty, -40, pinch)).toMatchObject(zoomed('title-bar'));
    const [ex, ey] = onCard(w.ws, 'a', [0.99, 0]);
    expect(w.input.wheel('v', ex, ey, -40, pinch)).toMatchObject(zoomed('resize-handle'));
    // Live content is offered it first; once it has left it, it is the view's.
    const [cx, cy] = contentOf(w.ws, 'a');
    expect(w.input.wheel('v', cx, cy, -40, pinch)).toMatchObject({
      consumed: false,
      route: 'native',
    });
    expect(w.input.wheel('v', cx, cy, -40, { ...pinch, declined: true })).toMatchObject(
      zoomed('content'),
    );
    // A plain scroll content declines is still its own.
    expect(w.input.wheel('v', cx, cy, -40, { declined: true })).toMatchObject({
      consumed: false,
      route: 'native',
    });
    expect(w.ws.getState()).toBe(before);
    // A picture of content: the plain wheel moves the window, a pinch zooms the view.
    const p = world([ahead], { router: { presentation: () => 'proxy' } });
    const [px, py] = contentOf(p.ws, 'a');
    expect(p.input.wheel('v', px, py, -40, pinch)).toMatchObject(zoomed('content'));
  });

  it('moves a window as far by the wheel turned sideways over its title bar as upright', () => {
    const w = world([ahead]);
    const [x, y] = titleBar(w.ws, 'a');
    // Browsers on Windows and Linux deliver a wheel turned with Shift held sideways: deltaX, with
    // deltaY zero. 100 px up, then 100 px down: nearer, then back.
    expect(w.input.wheel('v', x, y, 0, { deltaX: -100, modifiers: { shift: true } })).toMatchObject(
      { consumed: true, route: 'command', operation: { name: 'node.move' } },
    );
    expect(placeOf(w.ws, 'a').floor).toBeCloseTo(3 * Math.exp(-0.12), 12);
    w.input.wheel('v', x, y, 0, { deltaX: 100, modifiers: { shift: true } });
    expect(placeOf(w.ws, 'a').floor).toBeCloseTo(3, 12);
  });

  it('turns the camera by a scroll sideways over the background, by the angle it crosses, and leaves Ctrl to the host', () => {
    const w = world([ahead]);
    const history = w.ws.history().length;
    const heading = () => {
      const rotation = w.ws.getState().cameras.get('cam')?.rotation ?? [0, 0, 0, 1];
      return headingOf(rotation);
    };
    // 80 px across in an 800 px view of the whole circle: 36°, to the right.
    expect(w.input.wheel('v', 2, H / 2, 0, { deltaX: 80 })).toMatchObject({
      consumed: true,
      route: 'command',
      operation: { name: 'camera.turn' },
    });
    expect(heading()).toBeCloseTo((80 / W) * 2 * Math.PI, 9);
    // View state: no undo step.
    expect(w.ws.history()).toHaveLength(history);
    // Ctrl is the host's (its field of view).
    expect(w.input.wheel('v', 2, H / 2, 120, { modifiers: { ctrl: true } })).toMatchObject({
      consumed: false,
    });
    expect(heading()).toBeCloseTo((80 / W) * 2 * Math.PI, 9);
  });

  it('leaves an upright scroll over the background to the host that zooms the field of view, the camera neither raised nor turned, in either navigation', () => {
    const w = world([ahead], {
      extra: [
        { type: 'node.create', node: { id: 'root', kind: 'group', bounds: [1, 1, 1] } },
        { type: 'orbitRoot.set', nodeId: 'root' },
      ],
    });
    const history = w.ws.history().length;
    const rotation = () => w.ws.getState().cameras.get('cam')?.rotation;
    const before = rotation();
    for (const navigation of ['camera', 'orbit'] as const) {
      expect(w.ws.dispatch({ type: 'viewport.patch', id: 'v', navigation }).status).not.toBe(
        'rejected',
      );
      // Down and up, with Shift held too: the host's, the field of view.
      for (const [deltaY, modifiers] of [
        [60, {}],
        [-100, {}],
        [120, { shift: true }],
      ] as const) {
        expect(w.input.wheel('v', 2, H / 2, deltaY, { modifiers }), navigation).toMatchObject({
          consumed: false,
          region: 'background',
          reason: 'the view is zoomed by its host',
        });
      }
      expect(rotation(), navigation).toEqual(before);
    }
    expect(w.ws.history()).toHaveLength(history);
  });

  it('stops presses outside an active modal', () => {
    const w = world([ahead, { id: 'b', heading: 1, distance: 3 }]);
    w.router.setModal(['b']);
    const [x, y] = titleBar(w.ws, 'a');
    expect(w.input.pointer('down', 'v', x, y)).toMatchObject({ consumed: true, route: 'blocked' });
    expect(w.router.captures()).toEqual([]);
  });
});

describe('the wheel over a window too small to read', () => {
  const { threshold, slack } = READABLE_SCALE;
  /** Ten units out, its card drawn at 129.6 / fov of its size: 0.36 at the whole circle. */
  const far = { id: 'a', heading: 0, distance: 10 } as const;
  /** Zooms the view to `fov` degrees across, about its middle. */
  const zoomTo = (ws: Workspace, fov: number) => {
    expect(
      ws.dispatch({
        type: 'viewport.patch',
        id: 'v',
        projection: { id: 'torus/1', config: { horizontal: fov } },
      }).status,
    ).toBe('committed');
  };
  /** A world with a clocked input, each wheel a second after the one before unless told. */
  const clocked = (placements: Parameters<typeof world>[0]) => {
    const w = world(placements);
    let clock = 1000;
    const input = createSyntheticInput({ id: 'test.clocked/1', now: () => clock });
    w.router.registerInputAdapter(input);
    const wheel = (x: number, y: number, deltaY: number, after = 1000, deltaX = 0) => {
      clock += after;
      return input.wheel('v', x, y, deltaY, { deltaX });
    };
    /** Where the router says a wheel `after` ms on would go, as a host asks before dispatching. */
    const route = (x: number, y: number, after = 0) => {
      clock += after;
      return w.router.wheelRoute({
        kind: 'wheel',
        viewportId: 'v',
        deviceId: 'test',
        x,
        y,
        deltaX: 0,
        deltaY: 120,
        modifiers: { shift: false, ctrl: false, alt: false, meta: false },
        timestamp: clock,
      });
    };
    return { ...w, wheel, route, now: () => clock };
  };
  const zoomed = (region: string) => ({
    consumed: true,
    route: 'ignored',
    region,
    target: { nodeId: 'a' },
    reason: 'the view is zoomed by its host',
  });

  it('zooms the view over every part of it, its content scrolled by none of it and the window not moved', () => {
    const w = clocked([far]);
    expect(scaleOf(w.ws, 'a')).toBeLessThan(threshold - slack);
    const before = transformOf(w.ws, 'a');
    // Its content, upright and with Shift: the view's, consumed so the content scrolls nothing.
    const [cx, cy] = contentOf(w.ws, 'a');
    expect(w.wheel(cx, cy, 120)).toMatchObject(zoomed('content'));
    expect(w.wheel(cx, cy, -40)).toMatchObject(zoomed('content'));
    expect(w.route(cx, cy)).toMatchObject({
      route: 'zoomView',
      small: true,
    });
    // Its title bar and its resize band: the view zooms, the window stays where it stands.
    const [tx, ty] = titleBar(w.ws, 'a');
    expect(w.wheel(tx, ty, -100)).toMatchObject(zoomed('title-bar'));
    const [ex, ey] = onCard(w.ws, 'a', [0.99, 0]);
    expect(w.wheel(ex, ey, 120)).toMatchObject(zoomed('resize-handle'));
    expect(transformOf(w.ws, 'a')).toBe(before);
    // A scroll sideways turns the camera, as over the background, and scrolls nothing.
    expect(w.wheel(cx, cy, 0, 1000, 80)).toMatchObject({
      consumed: true,
      route: 'command',
      region: 'content',
      operation: { name: 'camera.turn' },
    });
  });

  it('leaves the wheel to a window drawn large enough to read, as before', () => {
    const w = clocked([{ ...far, distance: 6 }]);
    expect(scaleOf(w.ws, 'a')).toBeGreaterThan(threshold + slack);
    const [cx, cy] = contentOf(w.ws, 'a');
    expect(w.wheel(cx, cy, 120)).toMatchObject({ consumed: false, route: 'native' });
    const [tx, ty] = titleBar(w.ws, 'a');
    expect(w.wheel(tx, ty, -100)).toMatchObject({
      consumed: true,
      route: 'command',
      operation: { name: 'node.move' },
    });
  });

  it('keeps one scroll on what its first tick was over: a zoom over a window too small to read stays one as the window grows past the threshold', () => {
    const w = clocked([far]);
    const [cx, cy] = contentOf(w.ws, 'a');
    expect(w.wheel(cx, cy, -120)).toMatchObject(zoomed('content'));
    // The view zooms in about its middle, where the window stands, which grows past the threshold.
    zoomTo(w.ws, 150);
    expect(scaleOf(w.ws, 'a')).toBeGreaterThan(threshold + slack);
    expect(contentOf(w.ws, 'a')).toEqual([cx, cy]);
    // The same scroll, ticks within its rest and a hand's wobble apart: still the view's.
    expect(w.wheel(cx, cy, -120, 100)).toMatchObject(zoomed('content'));
    expect(w.wheel(cx + 3, cy, -120, 250)).toMatchObject(zoomed('content'));
    expect(w.route(cx + 3, cy)).toMatchObject({
      route: 'zoomView',
    });
    // Once the wheel has rested, a new scroll goes by what is under it: the window, readable now.
    expect(w.wheel(cx + 3, cy, -120, WHEEL_REST_MS + 1)).toMatchObject({
      consumed: false,
      route: 'native',
    });
  });

  it('keeps one scroll that moves a window moving it as it shrinks past the threshold', () => {
    const w = clocked([{ ...far, distance: 6 }]);
    const [tx, ty] = titleBar(w.ws, 'a');
    const moved = { consumed: true, route: 'command', operation: { name: 'node.move' } };
    expect(w.wheel(tx, ty, 120)).toMatchObject(moved);
    // Sent farther, past where it can be read: the same scroll keeps moving it.
    expect(
      w.ws.dispatch({
        type: 'node.patch',
        id: 'a',
        transform: { position: [0, 0, -10], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
      }).status,
    ).toBe('committed');
    expect(scaleOf(w.ws, 'a')).toBeLessThan(threshold - slack);
    expect(w.wheel(tx, ty, 120, 50)).toMatchObject({ ...moved, target: { nodeId: 'a' } });
    // A press ends the scroll: the next wheel there goes by what is under it.
    const [cx, cy] = contentOf(w.ws, 'a');
    w.input.pointer('down', 'v', cx, cy);
    w.input.pointer('up', 'v', cx, cy);
    expect(w.wheel(cx, cy, 120, 10)).toMatchObject(zoomed('content'));
  });

  it('says ahead of any wheel whether one over a window’s content would be left to it, for content in a frame of its own document', () => {
    const w = clocked([far, { id: 'b', heading: 1.5, distance: 6 }]);
    const leaves = (id: string, after = 0) =>
      w.router.leavesWheelToContent('v', id, w.now() + after);
    // Too small to read: the view's. Large enough: its content's.
    expect(leaves('a')).toBe(false);
    expect(leaves('b')).toBe(true);
    // A scroll under way over the background is the view's over every window, until it rests.
    expect(w.wheel(2, H / 2, -40)).toMatchObject({ region: 'background' });
    expect(leaves('b', WHEEL_REST_MS)).toBe(false);
    expect(leaves('b', WHEEL_REST_MS + 1)).toBe(true);
    // A scroll under way over readable content leaves every window's content its wheel.
    const [bx, by] = contentOf(w.ws, 'b');
    expect(w.wheel(bx, by, -40)).toMatchObject({ route: 'native' });
    expect(leaves('b', 10)).toBe(true);
    // A press ends the scroll: a window is judged by itself again.
    w.wheel(2, H / 2, -40);
    expect(leaves('b')).toBe(false);
    w.input.pointer('down', 'v', 2, H / 2);
    w.input.pointer('up', 'v', 2, H / 2);
    expect(leaves('b')).toBe(true);
    // Its verdict keeps within the slack: grown to just past the threshold, still too small.
    zoomTo(w.ws, 249);
    expect(scaleOf(w.ws, 'a')).toBeGreaterThan(threshold);
    expect(leaves('a', 1000)).toBe(false);
    zoomTo(w.ws, 220);
    expect(leaves('a', 2000)).toBe(true);
    expect(() => w.router.leavesWheelToContent('v', 'nope', w.now())).toThrow(SwfFailure);
  });

  it('keeps the verdict it had of a window drawn within the slack of the threshold, from one scroll to the next', () => {
    const w = clocked([far]);
    const [cx, cy] = contentOf(w.ws, 'a');
    const native = { consumed: false, route: 'native' };
    const at = (fov: number) => {
      zoomTo(w.ws, fov);
      return scaleOf(w.ws, 'a');
    };
    // Too small at the whole circle.
    expect(w.wheel(cx, cy, -120)).toMatchObject(zoomed('content'));
    // Grown to within the slack above the threshold: still too small.
    expect(at(249)).toBeGreaterThan(threshold);
    expect(scaleOf(w.ws, 'a')).toBeLessThan(threshold + slack);
    expect(w.wheel(cx, cy, -120)).toMatchObject(zoomed('content'));
    // Grown past the slack: readable.
    expect(at(220)).toBeGreaterThan(threshold + slack);
    expect(w.wheel(cx, cy, 120)).toMatchObject(native);
    // Shrunk to within the slack below the threshold: still readable.
    expect(at(276)).toBeLessThan(threshold);
    expect(scaleOf(w.ws, 'a')).toBeGreaterThan(threshold - slack);
    expect(w.wheel(cx, cy, 120)).toMatchObject(native);
    // Shrunk past the slack: too small again.
    expect(at(300)).toBeLessThan(threshold - slack);
    expect(w.wheel(cx, cy, 120)).toMatchObject(zoomed('content'));
    // A window seen for the first time goes by the threshold itself, either side of it.
    const fresh = clocked([far]);
    zoomTo(fresh.ws, 249);
    expect(fresh.wheel(cx, cy, 120)).toMatchObject(native);
    const other = clocked([far]);
    zoomTo(other.ws, 276);
    expect(other.wheel(cx, cy, 120)).toMatchObject(zoomed('content'));
  });
});

describe('the wheel with the zoom key, Ctrl with Shift or Alt', () => {
  /** Six units out: drawn large enough to read, its content keeping the wheel without the key. */
  const near = { id: 'a', heading: 0, distance: 6 } as const;
  const ALT = { alt: true } as const;
  const CTRL_SHIFT = { ctrl: true, shift: true } as const;
  /** A world with a clocked input, each wheel a second after the one before unless told. */
  const clocked = (placements: Parameters<typeof world>[0]) => {
    const w = world(placements);
    let clock = 1000;
    const input = createSyntheticInput({ id: 'test.keyed/1', now: () => clock });
    w.router.registerInputAdapter(input);
    const wheel = (
      x: number,
      y: number,
      deltaY: number,
      modifiers: Partial<Modifiers> = {},
      after = 1000,
      deltaX = 0,
    ) => {
      clock += after;
      return input.wheel('v', x, y, deltaY, { deltaX, modifiers });
    };
    return { ...w, wheel, now: () => clock };
  };
  const zoomed = (region: string, nodeId: string | null = 'a') => ({
    consumed: true,
    route: 'ignored',
    region,
    target: nodeId === null ? null : { nodeId },
    reason: 'the view is zoomed by its host',
  });
  const native = { consumed: false, route: 'native' } as const;

  it('zooms the view over every part of a window near enough to read, its content scrolled by none of it and the window not moved', () => {
    for (const key of [ALT, CTRL_SHIFT]) {
      const w = clocked([near]);
      expect(scaleOf(w.ws, 'a')).toBeGreaterThan(READABLE_SCALE.threshold + READABLE_SCALE.slack);
      const before = transformOf(w.ws, 'a');
      const [cx, cy] = contentOf(w.ws, 'a');
      // Without the key its content keeps the wheel, a pinch (Ctrl alone) included.
      expect(w.wheel(cx, cy, 120)).toMatchObject(native);
      expect(w.wheel(cx, cy, 120, { ctrl: true })).toMatchObject(native);
      expect(w.wheel(cx, cy, 120, { shift: true })).toMatchObject(native);
      // With it, its content, its title bar and its resize band are the view's, consumed.
      expect(w.wheel(cx, cy, 120, key)).toMatchObject(zoomed('content'));
      expect(w.wheel(cx, cy, -40, key)).toMatchObject(zoomed('content'));
      const [tx, ty] = titleBar(w.ws, 'a');
      expect(w.wheel(tx, ty, -100, key)).toMatchObject(zoomed('title-bar'));
      const [ex, ey] = onCard(w.ws, 'a', [0.99, 0]);
      expect(w.wheel(ex, ey, 120, key)).toMatchObject(zoomed('resize-handle'));
      // Turned sideways (as Shift turns a wheel on some platforms), it still zooms: no turn.
      expect(w.wheel(cx, cy, 0, key, 1000, 80)).toMatchObject(zoomed('content'));
      // Over the background too, consumed, so the browser does nothing of its own with it.
      expect(w.wheel(2, H / 2, 0, key, 1000, 80)).toMatchObject(zoomed('background', null));
      expect(transformOf(w.ws, 'a')).toBe(before);
      expect(
        w.router.wheelRoute({
          kind: 'wheel',
          viewportId: 'v',
          deviceId: 'test',
          x: cx,
          y: cy,
          deltaX: 0,
          deltaY: 120,
          modifiers: { shift: false, ctrl: false, alt: false, meta: false, ...key },
          timestamp: w.now() + 1000,
        }),
      ).toMatchObject({ route: 'zoomView', small: false });
    }
  });

  it('wins from the first tick that carries it in a scroll begun over content, and keeps the zoom to the end of that scroll once let go', () => {
    const w = clocked([near]);
    const [cx, cy] = contentOf(w.ws, 'a');
    expect(w.wheel(cx, cy, 40)).toMatchObject(native);
    expect(w.wheel(cx, cy, 40, {}, 50)).toMatchObject(native);
    // The key comes in mid-scroll, as a trackpad's momentum goes on: the view's from that tick.
    expect(w.wheel(cx, cy, 40, ALT, 50)).toMatchObject(zoomed('content'));
    // Let go before the scroll ends: it keeps zooming to its end.
    expect(w.wheel(cx + 2, cy, 40, {}, 50)).toMatchObject(zoomed('content'));
    expect(w.wheel(cx + 2, cy, 40, {}, WHEEL_REST_MS)).toMatchObject(zoomed('content'));
    // The wheel rested: the window has its wheel back.
    expect(w.wheel(cx + 2, cy, 40, {}, WHEEL_REST_MS + 1)).toMatchObject(native);
  });

  it('says ahead of any wheel that content in a frame of its own document keeps none of a scroll that carried it', () => {
    const w = clocked([near]);
    const leaves = (after = 0) => w.router.leavesWheelToContent('v', 'a', w.now() + after);
    expect(leaves()).toBe(true);
    const [cx, cy] = contentOf(w.ws, 'a');
    // A scroll begun in the frame's content, then keyed: the view's until it rests.
    expect(w.wheel(cx, cy, 40)).toMatchObject(native);
    expect(leaves(10)).toBe(true);
    expect(w.wheel(cx, cy, 40, CTRL_SHIFT, 50)).toMatchObject(zoomed('content'));
    expect(leaves(WHEEL_REST_MS)).toBe(false);
    expect(leaves(WHEEL_REST_MS + 1)).toBe(true);
  });
});

describe('gesture arena (FR-113)', () => {
  it('gives two pointers pressed on one window to the two-pointer gesture', () => {
    const w = world([{ id: 'a', heading: 0.3, distance: 6, y: 0.5 }]);
    const [x, y] = titleBar(w.ws, 'a');
    w.input.pointer('down', 'v', x - 12, y, { pointerId: 1, pointerType: 'touch' });
    w.input.pointer('down', 'v', x + 12, y, { pointerId: 2, pointerType: 'touch' });
    // Spreading the fingers to twice the distance (each past a finger's slop) brings the window to
    // half its distance along the floor.
    w.input.pointer('move', 'v', x - 24, y, { pointerId: 1, pointerType: 'touch' });
    w.input.pointer('move', 'v', x + 24, y, { pointerId: 2, pointerType: 'touch' });
    const up = w.input.pointer('up', 'v', x + 24, y, { pointerId: 2, pointerType: 'touch' });
    expect(up.operation).toMatchObject({ name: 'node.move', outcome: { outcome: 'committed' } });
    expect(story(w.events)).toEqual(['start node.move', 'end committed']);
    expect(w.events.filter((e) => e.type === 'capture.released')).toHaveLength(2);
    const started = w.events.find((e) => e.type === 'gesture.started');
    expect(started?.type === 'gesture.started' && started.policyId).toBe('swf.pinch-depth/1');
    const place = placeOf(w.ws, 'a');
    expect(place.floor).toBeCloseTo(3, 12);
    expect(place.heading).toBeCloseTo(0.3, 12);
    expect(place.height).toBeCloseTo(0.5, 12);
    // The other finger's release belongs to no gesture now.
    expect(
      w.input.pointer('up', 'v', x - 20, y, { pointerId: 1, pointerType: 'touch' }).route,
    ).toBe('ignored');
  });

  it('keeps a running drag when another pointer presses its window', () => {
    const w = world([ahead]);
    const { x, y } = drag(w, 30, 0);
    const second = w.input.pointer('down', 'v', x, y, { pointerId: 2 });
    expect(second).toMatchObject({ consumed: true, route: 'ignored' });
    w.input.pointer('move', 'v', x + 50, y);
    w.input.pointer('up', 'v', x + 50, y);
    expect(story(w.events)).toEqual(['start node.move', 'end committed']);
    expect(w.input.pointer('up', 'v', x, y, { pointerId: 2 }).route).toBe('ignored');
  });

  it('runs independent gestures on different windows side by side', () => {
    const w = world([ahead, { id: 'b', heading: 1, distance: 3 }]);
    const [ax, ay] = titleBar(w.ws, 'a');
    const [bx, by] = titleBar(w.ws, 'b');
    w.input.pointer('down', 'v', ax, ay, { pointerId: 1 });
    w.input.pointer('down', 'v', bx, by, { pointerId: 2 });
    w.input.pointer('move', 'v', ax + 30, ay, { pointerId: 1 });
    w.input.pointer('move', 'v', bx - 30, by, { pointerId: 2 });
    w.input.pointer('up', 'v', ax + 30, ay, { pointerId: 1 });
    w.input.pointer('up', 'v', bx - 30, by, { pointerId: 2 });
    expect(story(w.events)).toEqual([
      'start node.move',
      'start node.move',
      'end committed',
      'end committed',
    ]);
  });

  it('resolves a press that does not move as a tap, and one that moves as a drag', () => {
    const w = world([ahead]);
    const [x, y] = titleBar(w.ws, 'a');
    w.input.pointer('down', 'v', x, y);
    w.input.pointer('move', 'v', x + 2, y);
    expect(w.input.pointer('up', 'v', x + 2, y).operation?.name).toBe('selection.set');
    expect(w.ws.getState().selection).toEqual(['a']);
    w.input.pointer('down', 'v', 2, H / 2);
    expect(w.input.pointer('up', 'v', 2, H / 2).operation?.name).toBe('selection.set');
    expect(w.ws.getState().selection).toEqual([]);
  });

  it('lets a finger or a pen wobble farther than a mouse and still press', () => {
    const w = world([ahead]);
    const [x, y] = titleBar(w.ws, 'a');
    const before = transformOf(w.ws, 'a');
    // 7 px: past a mouse's 4 px slop, within a finger's 10.
    for (const pointerType of ['touch', 'pen'] as const) {
      w.input.pointer('down', 'v', x, y, { pointerType });
      expect(w.input.pointer('move', 'v', x + 7, y, { pointerType }).gestureId).toBeNull();
      expect(w.input.pointer('up', 'v', x + 7, y, { pointerType }).operation?.name).toBe(
        'selection.set',
      );
      expect(transformOf(w.ws, 'a')).toBe(before);
    }
    w.input.pointer('down', 'v', x, y, { pointerType: 'mouse' });
    expect(
      w.input.pointer('move', 'v', x + 7, y, { pointerType: 'mouse' }).gestureId,
    ).not.toBeNull();
    expect(w.input.pointer('up', 'v', x + 7, y, { pointerType: 'mouse' }).operation?.name).toBe(
      'node.move',
    );
    // A finger moved past its own slop drags.
    w.input.pointer('down', 'v', x, y, { pointerType: 'touch' });
    expect(
      w.input.pointer('move', 'v', x + 11, y, { pointerType: 'touch' }).gestureId,
    ).not.toBeNull();
    w.input.pointer('up', 'v', x + 11, y, { pointerType: 'touch' });
  });

  it('says a window was pressed twice when two presses lift on it near each other in time and place', () => {
    const w = world([ahead, { id: 'b', heading: 1.2, distance: 3 }]);
    let clock = 1000;
    const input = createSyntheticInput({ id: 'test.clocked/1', now: () => clock });
    w.router.registerInputAdapter(input);
    const twice = () =>
      w.events.flatMap((e) => (e.type === 'pointer.doublePressed' ? [[e.nodeId, e.x, e.y]] : []));
    const [x, y] = titleBar(w.ws, 'a');
    const tap = (px: number, py: number, after: number, pointerType: PointerType = 'mouse') => {
      clock += after;
      input.pointer('down', 'v', px, py, { pointerType });
      input.pointer('up', 'v', px, py, { pointerType });
    };
    // Two presses 400 ms and 7 px apart on the title bar: one double press, at the second.
    tap(x, y, 0);
    expect(twice()).toEqual([]);
    tap(x + 7, y, 400);
    expect(twice()).toEqual([['a', x + 7, y]]);
    // A third press soon after starts afresh: it is a first press, not a second double.
    tap(x + 7, y, 100);
    expect(twice()).toHaveLength(1);
    // Too late (over 500 ms), too far (over 8 px for a mouse), or on another window: no double.
    tap(x, y, 1000);
    tap(x, y, 501);
    tap(x, y, 1000);
    tap(x + 9, y, 100);
    const [bx, by] = titleBar(w.ws, 'b');
    tap(bx, by, 100);
    expect(twice()).toHaveLength(1);
    // A drag between two presses breaks them apart.
    tap(x, y, 1000);
    clock += 50;
    input.pointer('down', 'v', x, y, { pointerType: 'mouse' });
    input.pointer('move', 'v', x + 30, y, { pointerType: 'mouse' });
    input.pointer('up', 'v', x + 30, y, { pointerType: 'mouse' });
    const [ax, ay] = titleBar(w.ws, 'a');
    tap(ax, ay, 50);
    expect(twice()).toHaveLength(1);
    // A finger's two taps may land farther apart: 20 px.
    tap(ax, ay, 1000, 'touch');
    tap(ax + 20, ay, 300, 'touch');
    expect(twice()).toEqual([
      ['a', x + 7, y],
      ['a', ax + 20, ay],
    ]);
    // Pressing the background, or a window's live content, never pairs with a press before it.
    tap(ax, ay, 1000);
    tap(2, H / 2, 100);
    tap(ax, ay, 100);
    const [cx, cy] = contentOf(w.ws, 'a');
    tap(cx, cy, 100);
    tap(ax, ay, 100);
    expect(twice()).toHaveLength(2);
    // Both presses are settings: a host may ask for them nearer in place and time.
    w.router.configure({ doublePressPx: { fine: 4 }, doublePressMs: 200 });
    tap(ax, ay, 1000);
    tap(ax + 6, ay, 100);
    tap(ax + 6, ay, 300);
    expect(twice()).toHaveLength(2);
    tap(ax + 3, ay, 100);
    expect(twice()).toHaveLength(3);
  });

  it('presses a button on a window’s title bar alone: never a move of the window, nor half of a double press', () => {
    const w = world([ahead], { router: { titleButtons: () => ['swf.close'] } });
    // A button's own policy, as its host registers one: a tap on it presses it.
    const pressed: string[] = [];
    const buttons: InteractionPolicy = {
      id: 'test.buttons/1',
      apiVersion: INTERACTION_API_VERSION,
      priority: 10,
      operations: ['selection.set'],
      claim(context) {
        const { pick } = context;
        if (context.region !== 'title-button' || pick.kind !== 'hit') {
          return null;
        }
        return {
          kind: 'tap',
          pointers: 1,
          operation: 'selection.set',
          nodeId: pick.target.nodeId,
          begin: () => ({
            update: () => undefined,
            finish: () => {
              pressed.push(pick.target.button ?? '');
              return { outcome: 'unchanged' };
            },
            cancel: () => undefined,
          }),
        };
      },
    };
    w.router.registerPolicy(buttons);
    let clock = 1000;
    const input = createSyntheticInput({ id: 'test.clocked/1', now: () => clock });
    w.router.registerInputAdapter(input);
    const [x, y, cw] = cardOf(w.ws, 'a');
    const bar = barOf(w.ws, 'a');
    const [bx, by] = [x + cw - bar / 2, y - bar / 2];
    const tap = (px: number, py: number, after: number) => {
      clock += after;
      input.pointer('down', 'v', px, py);
      input.pointer('up', 'v', px, py);
    };
    tap(bx, by, 0);
    tap(bx, by, 100);
    // Nor does a press on the bar beside it pair with a press on the button.
    tap(bx - bar, by, 100);
    expect(pressed).toEqual(['swf.close', 'swf.close']);
    expect(w.events.filter((e) => e.type === 'pointer.doublePressed')).toEqual([]);
    // A drag from the button takes nothing: the window stays where it stands.
    const before = transformOf(w.ws, 'a');
    const heard = w.events.length;
    clock += 1000;
    input.pointer('down', 'v', bx, by);
    input.pointer('move', 'v', bx + 40, by + 10);
    input.pointer('up', 'v', bx + 40, by + 10);
    expect(transformOf(w.ws, 'a')).toEqual(before);
    expect(story(w.events.slice(heard))).toEqual([]);
    expect(pressed).toHaveLength(2);
  });

  it('does not move a locked window', () => {
    const w = world([ahead]);
    expect(w.ws.dispatch({ type: 'node.patch', id: 'a', flags: { locked: true } }).status).toBe(
      'committed',
    );
    const before = transformOf(w.ws, 'a');
    const [x, y] = titleBar(w.ws, 'a');
    w.input.pointer('down', 'v', x, y);
    expect(w.input.pointer('move', 'v', x + 40, y)).toMatchObject({ gestureId: null });
    expect(w.input.pointer('up', 'v', x + 40, y).route).toBe('ignored');
    expect(transformOf(w.ws, 'a')).toBe(before);
  });

  it('resizes from an edge by the pointer’s motion on both sides, keeping the centre in place', () => {
    const w = world([ahead]);
    const before = transformOf(w.ws, 'a');
    const [, , cardWidth] = cardOf(w.ws, 'a');
    const [x, y] = onCard(w.ws, 'a', [0.99, 0]);
    expect(w.input.pointer('down', 'v', x, y).region).toBe('resize-handle');
    w.input.pointer('move', 'v', x + 40, y);
    const up = w.input.pointer('up', 'v', x + 40, y);
    expect(up.operation?.name).toBe('node.resize');
    const node = w.ws.getState().nodes.get('a');
    // The card's pixels a unit: 40 px is so many units on each side.
    expect(node?.bounds[0]).toBeCloseTo(2 + (2 * 40) / (cardWidth / 2), 9);
    expect(node?.bounds[1]).toBe(1.2);
    expect(node?.transform).toEqual(before);
  });

  it('keeps every wheel in a viewport for the press held there: a resize commits nothing else mid-gesture', () => {
    const w = world([ahead, { id: 'b', heading: 1, distance: 3 }]);
    const before = w.ws.getState();
    const history = w.ws.history().length;
    const [x, y] = onCard(w.ws, 'a', [0.99, 0]);
    const [bx, by] = contentOf(w.ws, 'b');
    const [cx, cy] = contentOf(w.ws, 'a');
    const [tbx, tby] = titleBar(w.ws, 'b');
    /** The wheel over the resized window, over another's title bar, and over content. */
    const wheels = (px: number) => [
      w.input.wheel('v', px, y, -100),
      w.input.wheel('v', px, y, 0, { deltaX: -100, modifiers: { shift: true } }),
      w.input.wheel('v', tbx, tby, -100),
      w.input.wheel('v', bx, by, -100, { modifiers: { shift: true } }),
      w.input.wheel('v', cx, cy, 120),
    ];
    const unchanged = () => {
      expect(w.ws.history()).toHaveLength(history);
      for (const id of ['a', 'b']) {
        expect(w.ws.getState().nodes.get(id)).toBe(before.nodes.get(id));
      }
    };
    expect(w.input.pointer('down', 'v', x, y).region).toBe('resize-handle');
    // Pressed, not yet a drag: the press holds the wheel, which does nothing.
    for (const result of wheels(x)) {
      expect(result).toMatchObject({ consumed: true, route: 'gesture', operation: null });
    }
    unchanged();
    const moved = w.input.pointer('move', 'v', x - 40, y);
    expect(moved.gestureId).not.toBeNull();
    const shown = w.ws.getPresented().nodes.get('a');
    // The resize runs and has no use for the wheel: consumed, nothing changed, the resize as shown.
    for (const result of wheels(x - 40)) {
      expect(result).toMatchObject({
        consumed: true,
        route: 'gesture',
        gestureId: moved.gestureId,
        operation: null,
      });
    }
    unchanged();
    expect(w.ws.getPresented().nodes.get('a')).toEqual(shown);
    const up = w.input.pointer('up', 'v', x - 40, y);
    expect(up.operation?.name).toBe('node.resize');
    // One change, the resize alone; one undo puts the window back.
    expect(w.ws.history()).toHaveLength(history + 1);
    expect(w.ws.getState().nodes.get('a')?.bounds).toEqual(shown?.bounds);
    expect(w.ws.getState().nodes.get('b')).toBe(before.nodes.get('b'));
    expect(w.ws.undo().status).toBe('committed');
    expect(w.ws.getState().nodes.get('a')?.bounds).toEqual(before.nodes.get('a')?.bounds);
    expect(w.ws.getState().nodes.get('a')?.transform).toEqual(before.nodes.get('a')?.transform);
    // With no press held, the wheel is routed as before.
    expect(w.input.wheel('v', tbx, tby, -100)).toMatchObject({
      route: 'command',
      operation: { name: 'node.move' },
    });
  });
});

describe('background navigation (FR-106)', () => {
  it('turns the camera in camera navigation, as view state', () => {
    const w = world([]);
    const history = w.ws.history().length;
    w.input.pointer('down', 'v', W / 2, H / 2);
    w.input.pointer('move', 'v', W / 2 + 100, H / 2);
    w.input.pointer('up', 'v', W / 2 + 100, H / 2);
    const heading = headingOf(w.ws.getState().cameras.get('cam')?.rotation ?? [0, 0, 0, 1]);
    // Dragging right by 100 of 800 px pulls the view left by 45°.
    expect(heading).toBeCloseTo(-Math.PI / 4, 9);
    expect(w.ws.history()).toHaveLength(history);
  });

  it('moves the camera up and down the world by the drag up and down, the room following the pointer, as view state', () => {
    const w = world([]);
    const history = w.ws.history().length;
    const camera = () => w.ws.getState().cameras.get('cam');
    const height = () => camera()?.position[1] ?? Number.NaN;
    const heading = () => headingOf(camera()?.rotation ?? [0, 0, 0, 1]);
    w.input.pointer('down', 'v', W / 2, H / 2);
    // 100 px down, the room coming down with the pointer: the camera rises 5 units.
    w.input.pointer('move', 'v', W / 2 + 100, H / 2 + 100);
    expect(height()).toBeCloseTo(100 / PER_UNIT, 9);
    expect(heading()).toBeCloseTo(-Math.PI / 4, 9);
    // The camera looks level all the while.
    expect(camera()?.rotation[0]).toBeCloseTo(0, 12);
    expect(camera()?.rotation[2]).toBeCloseTo(0, 12);
    // Past the world's top the camera comes in at its bottom, and never stops.
    w.input.pointer('move', 'v', W / 2 + 100, H / 2 + 1010);
    expect(height()).toBeCloseTo(models.wrap(1010 / PER_UNIT, WORLD), 9);
    w.input.pointer('move', 'v', W / 2 + 100, H / 2 - 260);
    expect(height()).toBeCloseTo(-260 / PER_UNIT + WORLD, 9);
    w.input.pointer('up', 'v', W / 2 + 100, H / 2 - 260);
    expect(height()).toBeCloseTo(7, 9);
    expect(w.ws.history()).toHaveLength(history);
    // Escape puts the camera back as the drag found it.
    const before = camera();
    w.input.pointer('down', 'v', W / 2, H / 2);
    w.input.pointer('move', 'v', W / 2 + 30, H / 2 + 50);
    expect(camera()?.position).not.toEqual(before?.position);
    w.input.key('Escape', { viewportId: 'v' });
    expect(camera()?.rotation).toEqual(before?.rotation);
    expect(camera()?.position).toEqual(before?.position);
  });

  it('moves the camera up and down by the drag up and down in orbit navigation too, the turn previewed and committed once', () => {
    const w = world([ahead], {
      extra: [
        { type: 'node.create', node: { id: 'root', kind: 'group', bounds: [1, 1, 1] } },
        { type: 'orbitRoot.set', nodeId: 'root' },
        { type: 'viewport.patch', id: 'v', navigation: 'orbit' },
      ],
    });
    const history = w.ws.history().length;
    const camera = () => w.ws.getState().cameras.get('cam');
    const height = () => camera()?.position[1] ?? Number.NaN;
    w.input.pointer('down', 'v', 2, H / 2);
    w.input.pointer('move', 'v', 2 + 100, H / 2 - 50);
    expect(headingOf(camera()?.rotation ?? [0, 0, 0, 1])).toBeCloseTo(0, 9);
    expect(height()).toBeCloseTo(-50 / PER_UNIT, 9);
    expect(w.ws.history()).toHaveLength(history);
    w.input.pointer('up', 'v', 2 + 100, H / 2 - 50);
    // One undoable change, the workspace's turn; the height is the camera's view state.
    expect(w.ws.history()).toHaveLength(history + 1);
    expect(
      headingOf(w.ws.getState().nodes.get('root')?.transform.rotation ?? [0, 0, 0, 1]),
    ).toBeCloseTo(Math.PI / 4, 9);
    expect(w.ws.undo().status).toBe('committed');
    expect(height()).toBeCloseTo(-50 / PER_UNIT, 9);
    // Escape puts back both the turn and the height.
    w.input.pointer('down', 'v', 2, H / 2);
    w.input.pointer('move', 'v', 2 + 100, H / 2 + 50);
    w.input.key('Escape', { viewportId: 'v' });
    expect(height()).toBeCloseTo(-50 / PER_UNIT, 9);
  });

  it('turns the orbit root in orbit navigation, previewed and committed once', () => {
    const w = world([ahead], {
      extra: [
        { type: 'node.create', node: { id: 'root', kind: 'group', bounds: [1, 1, 1] } },
        { type: 'orbitRoot.set', nodeId: 'root' },
        { type: 'viewport.patch', id: 'v', navigation: 'orbit' },
      ],
    });
    const history = w.ws.history().length;
    w.input.pointer('down', 'v', 2, H / 2);
    w.input.pointer('move', 'v', 2 + 100, H / 2);
    expect(w.ws.history()).toHaveLength(history);
    w.input.pointer('up', 'v', 2 + 100, H / 2);
    expect(w.ws.history()).toHaveLength(history + 1);
    const heading = headingOf(
      w.ws.getState().nodes.get('root')?.transform.rotation ?? [0, 0, 0, 1],
    );
    expect(heading).toBeCloseTo(Math.PI / 4, 9);
    expect(w.ws.getState().cameras.get('cam')?.rotation).toEqual([0, 0, 0, 1]);
  });

  it('does not turn anything in orbit navigation without an orbit root', () => {
    const w = world([], { extra: [{ type: 'viewport.patch', id: 'v', navigation: 'orbit' }] });
    w.input.pointer('down', 'v', W / 2, H / 2);
    const moved = w.input.pointer('move', 'v', W / 2 + 100, H / 2);
    expect(moved.gestureId).toBeNull();
    expect(w.ws.getState().cameras.get('cam')?.rotation).toEqual([0, 0, 0, 1]);
  });

  it('refuses input for an unknown viewport', () => {
    const w = world([]);
    expect(() => w.input.pointer('down', 'nope', 1, 1)).toThrow(SwfFailure);
  });
});

describe('hovering', () => {
  /** What the router said a hovering pointer is over, in order. */
  const said = (w: World) =>
    w.events.flatMap((e) =>
      e.type === 'pointer.hovered' ? [[e.shows, e.nodeId, e.region, e.edge] as const] : [],
    );

  it('says what a press would do where a pointer no gesture holds hovers, once for each change', () => {
    const w = world([ahead]);
    const [cx, cy, cw, ch] = cardOf(w.ws, 'a');
    const [tx, ty] = titleBar(w.ws, 'a');
    const [kx, ky] = contentOf(w.ws, 'a');
    w.input.pointer('move', 'v', tx, ty);
    w.input.pointer('move', 'v', tx + 2, ty);
    w.input.pointer('move', 'v', kx, ky);
    w.input.pointer('move', 'v', cx + cw + 4, cy + ch / 2);
    w.input.pointer('move', 'v', 2, H / 2);
    w.input.pointer('leave', 'v', 2, H / 2);
    expect(said(w)).toEqual([
      ['grab', 'a', 'title-bar', null],
      ['content', 'a', 'content', null],
      ['resize', 'a', 'resize-handle', 'e'],
      // Behind the camera, the background: a press there turns the view.
      ['grab', null, 'background', null],
      [null, null, null, null],
    ]);
  });

  it('says content would be taken while the takeover modifier is held, sampled where it is', () => {
    const w = world([ahead]);
    const [kx, ky] = contentOf(w.ws, 'a');
    w.input.pointer('move', 'v', kx, ky);
    // An input adapter offers the pointer where it is as the modifier goes down, then up.
    w.input.pointer('move', 'v', kx, ky, { modifiers: { alt: true } });
    w.input.pointer('move', 'v', kx, ky);
    expect(said(w).map(([shows]) => shows)).toEqual(['content', 'takeover', 'content']);
    // So does the named takeover control, for the pointer where it hovers.
    w.router.setTakeover(true);
    expect(said(w).at(-1)?.[0]).toBe('takeover');
  });

  it('says a press would press a button on a window’s title bar, and which', () => {
    const w = world([ahead], { router: { titleButtons: () => ['jolt', 'swf.close'] } });
    const [x, y, cw] = cardOf(w.ws, 'a');
    const bar = barOf(w.ws, 'a');
    const button = (event: InteractionEvent) =>
      event.type === 'pointer.hovered' ? event.button : undefined;
    w.input.pointer('move', 'v', x + cw - bar / 2, y - bar / 2);
    w.input.pointer('move', 'v', x + cw - bar / 2 - 2, y - bar / 2);
    w.input.pointer('move', 'v', x + cw - bar * 1.5, y - bar / 2);
    w.input.pointer('move', 'v', x + cw / 2, y - bar / 2);
    expect(said(w)).toEqual([
      ['press', 'a', 'title-button', null],
      ['press', 'a', 'title-button', null],
      ['grab', 'a', 'title-bar', null],
    ]);
    expect(w.events.map(button).filter((b) => b !== undefined)).toEqual([
      'swf.close',
      'jolt',
      null,
    ]);
  });

  it('says again what lies under a pointer let go where its gesture moved things', () => {
    const w = world([ahead]);
    const [tx, ty] = titleBar(w.ws, 'a');
    w.input.pointer('down', 'v', tx, ty);
    w.input.pointer('move', 'v', tx + 40, ty);
    w.input.pointer('up', 'v', tx + 40, ty);
    // The window moved with the pointer: its title bar is under it still.
    expect(said(w).at(-1)).toEqual(['grab', 'a', 'title-bar', null]);
  });
});
