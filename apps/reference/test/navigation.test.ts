import type { Workspace } from '@swf/core';
import { DEFAULT_READING } from '@swf/presentation';
import { cameraRotation, headingOf as headingOfRotation } from '@swf/projections';
import { describe, expect, it } from 'vitest';
import {
  CAMERA_ID,
  DEFAULT_FEATURES,
  FIELD_OF_VIEW,
  MAP_REACH,
  MarkerDrag,
  ViewRefusal,
  PolicyRefusal,
  aroundCamera,
  arrangedAround,
  ringDistances,
  cardMeasureOf,
  mapScene,
  orbitHeading,
  panoramaProjection,
  radarView,
  ringStep,
  wallOf,
} from '@swf/navigation';
import { models } from '@swf/models';
import { PART_OF_KEY } from '../src/presets.js';
import { centreOf, note, policyWorld, VIEWPORT, worldOf } from './policy-world.js';

const DEGREES = 180 / Math.PI;

/** Heading of a point round the camera at the origin, in degrees to the right. */
const headingOf = ([x, , z]: readonly number[]) => Math.atan2(x ?? 0, -(z ?? 0)) * DEGREES;
/** Distance of a point from the camera at the origin, on the ground. */
const groundDistance = ([x, , z]: readonly number[]) => Math.hypot(x ?? 0, z ?? 0);

/** Every node's world matrix: where everything in the scene is. */
function worldPlaces(ws: Workspace): Record<string, readonly number[]> {
  return Object.fromEntries(
    [...ws.getState().nodes.values()].map((n) => [n.id, [...worldOf(ws, n.id)]]),
  );
}

/** The scene's layout: everything but view state. */
function layout(ws: Workspace): string {
  const s = ws.serialize();
  return JSON.stringify([s.rootIds, s.nodes, s.surfaces, s.selection, s.focusedId, s.orbitRootId]);
}

const turnCamera = (ws: Workspace, degrees: number) => {
  const result = ws.dispatch(
    { type: 'camera.patch', id: CAMERA_ID, rotation: cameraRotation(degrees / DEGREES) },
    { source: 'user' },
  );
  expect(result.status).toBe('committed');
};

describe('the panorama’s field of view', () => {
  it('zooms the panorama as a lens does, the share of the world down following the share of the turn across, and changes nothing but the view', () => {
    const { ws, view } = policyWorld('sparse');
    const before = layout(ws);
    const history = ws.history().length;
    expect(ws.getState().viewports.get(VIEWPORT)?.projection).toEqual({
      id: 'torus/1',
      config: { horizontal: 360 },
    });
    expect(view.fieldOfView(150).status).toBe('committed');
    // Zoomed in 360 / 150 times: heights spread as headings do, the torus panorama showing the
    // same share of the world's height down as of the turn across.
    expect(ws.getState().viewports.get(VIEWPORT)?.projection).toEqual({
      id: 'torus/1',
      config: { horizontal: 150 },
    });
    expect(view.panorama()).toEqual(panoramaProjection(150));
    expect(layout(ws)).toBe(before);
    // View state: nothing to undo.
    expect(ws.history()).toHaveLength(history);
  });

  it('keeps a panorama restored at another field of view as the panorama, as view state', async () => {
    const { ws, view } = policyWorld('sparse');
    const history = ws.history().length;
    const restored = ws.dispatch({
      type: 'viewport.patch',
      id: VIEWPORT,
      projection: panoramaProjection(200),
    });
    expect(restored.status).toBe('committed');
    await Promise.resolve();
    expect(ws.getState().viewports.get(VIEWPORT)?.projection).toEqual(panoramaProjection(200));
    expect(view.panorama()).toEqual(panoramaProjection(200));
    // View state, as the restore was: nothing to undo.
    expect(ws.history().length).toBe(history);
  });

  it('is kept while a window is in focus over the room, and the room comes back at it', () => {
    const { ws, view, policies } = policyWorld('sparse');
    expect(view.fieldOfView(120).status).toBe('committed');
    const projection = () => ws.getState().viewports.get(VIEWPORT)?.projection;
    expect(policies.status().features.enabled.focus).toBe(true);
    expect(view.focus('window-01').status).toBe('committed');
    expect(projection()).toEqual(panoramaProjection(120));
    expect(view.leaveFocus().status).toBe('committed');
    expect(projection()).toEqual(panoramaProjection(120));
  });

  it('refuses a field of view out of range, or while a window is in focus', () => {
    const { ws, view } = policyWorld('sparse');
    for (const degrees of [FIELD_OF_VIEW.min - 1, FIELD_OF_VIEW.max + 1, Number.NaN]) {
      expect(() => view.fieldOfView(degrees)).toThrow(
        expect.objectContaining({ name: 'ViewRefusal', field: 'degrees' }) as Error,
      );
    }
    view.focus('window-01');
    const framed = ws.getState().viewports.get(VIEWPORT)?.projection;
    expect(() => view.fieldOfView(200)).toThrow(ViewRefusal);
    expect(() => view.fieldOfView(200)).toThrow(
      expect.objectContaining({ field: 'focus' }) as Error,
    );
    expect(ws.getState().viewports.get(VIEWPORT)?.projection).toEqual(framed);
  });
});

describe('turning the camera or the workspace', () => {
  it('switching what a background drag turns leaves every scene coordinate as it was', () => {
    const { ws, policies } = policyWorld('sparse');
    turnCamera(ws, 40);
    const places = worldPlaces(ws);
    const before = layout(ws);
    const history = ws.history().length;
    for (const target of ['orbit', 'camera', 'orbit', 'camera'] as const) {
      policies.navigate(target);
      expect(ws.getState().viewports.get(VIEWPORT)?.navigation).toBe(target);
      expect(worldPlaces(ws)).toEqual(places);
      expect(layout(ws)).toBe(before);
    }
    const camera = ws.getState().cameras.get(CAMERA_ID);
    if (camera === undefined) {
      throw new Error('no camera');
    }
    expect(headingOfRotation(camera.rotation)).toBeCloseTo(40 / DEGREES, 12);
    expect(ws.history()).toHaveLength(history);
  });

  it('turns the workspace to a heading: previewed while dragged, then one undoable change', () => {
    const { ws, policies } = policyWorld('sparse');
    const history = ws.history().length;
    const revision = ws.getState().revision;
    const before = centreOf(ws, 'window-01');
    expect(policies.turnWorkspaceTo(30, { preview: true })?.status).toBe('previewed');
    expect(policies.turnWorkspaceTo(60, { preview: true })?.status).toBe('previewed');
    // Nothing is committed while it is dragged; every view reads the preview.
    expect(ws.getState().revision).toBe(revision);
    expect(headingOf(centreOf(ws, 'window-01', true)) - headingOf(before)).toBeCloseTo(60, 9);
    expect(policies.turnWorkspaceTo(75, { preview: false })?.status).toBe('committed');
    expect(ws.history()).toHaveLength(history + 1);
    expect((orbitHeading(ws.getState()) ?? Number.NaN) * DEGREES).toBeCloseTo(75, 9);
    const after = centreOf(ws, 'window-01');
    expect(headingOf(after) - headingOf(before)).toBeCloseTo(75, 9);
    // Turned about the camera: as far away as it was, as high.
    expect(groundDistance(after)).toBeCloseTo(groundDistance(before), 12);
    expect(after[1]).toBeCloseTo(before[1], 12);
    // The shorter way round, past the seam behind the camera too.
    expect(policies.turnWorkspaceTo(-170, { preview: false })?.status).toBe('committed');
    expect((orbitHeading(ws.getState()) ?? Number.NaN) * DEGREES).toBeCloseTo(-170, 9);
    ws.undo();
    ws.undo();
    expect(centreOf(ws, 'window-01')[0]).toBeCloseTo(before[0], 12);
    expect(centreOf(ws, 'window-01')[2]).toBeCloseTo(before[2], 12);
    // Already so: nothing to commit.
    expect(policies.turnWorkspaceTo(0, { preview: false })).toBeNull();
  });

  it('refuses to turn the workspace with orbit off or no group designated', () => {
    const off = policyWorld('sparse', {
      ...DEFAULT_FEATURES,
      enabled: { ...DEFAULT_FEATURES.enabled, orbit: false },
    });
    expect(() => off.policies.turnWorkspaceTo(20, { preview: true })).toThrow(
      expect.objectContaining({ field: 'feature' }) as Error,
    );
    const { policies } = policyWorld('sparse');
    policies.designate(null);
    expect(() => policies.turnWorkspaceTo(20, { preview: false })).toThrow(PolicyRefusal);
    expect(() => policies.turnWorkspaceTo(Number.POSITIVE_INFINITY, { preview: false })).toThrow(
      expect.objectContaining({ field: 'degrees' }) as Error,
    );
  });
});

describe('quick actions: in front of the camera and behind it', () => {
  it('puts a window straight ahead or straight behind, at its distance along the floor and its height, upright', () => {
    const { ws } = policyWorld('sparse');
    turnCamera(ws, 30);
    const before = centreOf(ws, 'window-03');
    const rotation = ws.getState().nodes.get('window-03')?.transform.rotation;
    for (const [side, heading] of [
      ['front', 30],
      ['behind', -150],
    ] as const) {
      const transform = aroundCamera(ws.getState(), 'window-03', VIEWPORT, side);
      if (transform === null) {
        throw new Error('window-03 cannot be placed');
      }
      ws.dispatch({ type: 'node.patch', id: 'window-03', transform }, { source: 'user' });
      const after = centreOf(ws, 'window-03');
      expect(headingOf(after)).toBeCloseTo(heading, 9);
      expect(groundDistance(after)).toBeCloseTo(groundDistance(before), 12);
      expect(after[1]).toBeCloseTo(before[1], 12);
      expect(ws.getState().nodes.get('window-03')?.transform.rotation).toEqual(rotation);
    }
  });

  it('refuses a window standing at the camera, which has no distance to keep', () => {
    const { ws } = policyWorld([note('n', { heading: 0, reach: 3 })]);
    ws.dispatch(
      {
        type: 'node.patch',
        id: 'n',
        transform: { position: [0, 0.5, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
      },
      { source: 'user' },
    );
    expect(() => aroundCamera(ws.getState(), 'n', VIEWPORT, 'front')).toThrow(RangeError);
  });
});

describe('arranging the windows round the camera', () => {
  it('stands them side by side from straight ahead, by what they show, on three rings, round a locked one', () => {
    const w = policyWorld('sparse');
    const { ws } = w;
    turnCamera(ws, 10);
    ws.dispatch(
      { type: 'node.patch', id: 'window-04', flags: { locked: true } },
      { source: 'user' },
    );
    const before = wallOf(ws.getState(), [0, 0, 0], w.policies.measure(ws.getState()));
    const commands = arrangedAround(
      ws.getState(),
      VIEWPORT,
      ringDistances([3, 4.75, 6.3]),
      () => '',
      { measure: w.policies.measure(ws.getState()), gap: 0, besideGap: 0.3 },
    );
    const order = commands.flatMap((c) => (c.type === 'node.patch' ? [c.id] : []));
    expect(order).toHaveLength(5);
    expect(ws.transaction(commands, { source: 'user' }).status).toBe('committed');
    const state = ws.getState();
    // Notes first, then tiles, each by name.
    const kinds = order.map((id) => state.nodes.get(id)?.tags[0]);
    expect(kinds).toEqual([...kinds].sort());
    const after = wallOf(state, [0, 0, 0], w.policies.measure(state));
    const outline = (wall: typeof after, id: string) =>
      wall.windows.find((each) => each.id === id)?.outline ?? expect.fail(`no window ${id}`);
    const ahead = headingOf(centreOf(ws, order[0] ?? ''));
    const camera = ws.getState().cameras.get(CAMERA_ID);
    expect(ahead).toBeCloseTo(
      headingOfRotation(camera?.rotation ?? expect.fail('no camera')) * DEGREES,
      6,
    );
    order.forEach((id, i) => {
      expect(groundDistance(centreOf(ws, id))).toBeCloseTo([3, 4.75, 6.3][i % 3] ?? 0, 9);
    });
    // None nearer another across than the room kept between places.
    const spans = after.windows
      .map((each) => [
        each.outline.across - each.outline.width / 2,
        each.outline.across + each.outline.width / 2,
      ])
      .sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
    spans.slice(1).forEach(([from], i) => {
      expect((from ?? 0) - (spans[i]?.[1] ?? 0)).toBeGreaterThan(0.3 - 1e-6);
    });
    // The locked window keeps its place on the wall.
    expect(outline(after, 'window-04').height).toBeCloseTo(outline(before, 'window-04').height, 9);
    expect(
      models.wrap(
        outline(after, 'window-04').across - outline(before, 'window-04').across,
        before.scene.world.width,
      ),
    ).toBeCloseTo(0, 9);
    expect(() => ringDistances([3, 2, 5])).toThrow(RangeError);
  });
});

describe('the radar', () => {
  it('reaches past the room’s far wall, and fits that reach inside its rim', () => {
    expect(ringStep(4)).toBe(1);
    expect(ringStep(9)).toBe(5);
    expect(ringStep(0.3)).toBeCloseTo(0.1, 12);
    const { ws } = policyWorld([
      note('near', { heading: 0, reach: 2 }),
      note('far', { heading: 170, reach: 6 }),
    ]);
    const scene = mapScene(ws.getState(), VIEWPORT, PART_OF_KEY);
    // The whole room, 13.5 out, whatever stands in it.
    expect(MAP_REACH).toBe(14);
    const view = radarView(scene, 300, 200, 20, 0);
    expect(view.centre).toEqual([0, 0]);
    expect(view.scale).toBeCloseTo((100 - 20) / 14, 12);
    // Room set aside at its right for its height gauge: the disc fits what is left, the camera at
    // its middle.
    const beside = radarView(scene, 300, 200, 20, 140);
    expect(beside.scale).toBeCloseTo((80 - 20) / 14, 12);
    expect(beside.centre[0] * beside.scale).toBeCloseTo(70, 12);
    // Every window's height above the camera's, the short way round the world, for the gauge.
    expect(scene.world).toBe(ws.getState().world.height);
    expect(scene.markers.map((m) => m.above)).toEqual(scene.markers.map((m) => m.y));
  });

  it('snaps a window dragged on it to the windows beside it while magnetic positioning is on', () => {
    const { ws, policies } = policyWorld([
      note('a', { heading: 0, reach: 3 }),
      note('b', { heading: 40, reach: 3, y: 3 * Math.tan(20 / DEGREES) }),
    ]);
    const [bx, , bz] = centreOf(ws, 'b');
    // Spokes and rings off: what is checked is the line-up with a.
    policies.configure({ snap: { spoke: 0, ring: 0 } });
    const settings = () => ({
      settings: policies.status().features.snap,
      rings: [],
      measure: cardMeasureOf(
        ws.getState(),
        VIEWPORT,
        policies.status().features.depth,
        DEFAULT_READING,
      ),
    });
    const drag = new MarkerDrag(ws, VIEWPORT, 'b', [bx, bz], settings);
    // On the ground to 1.2° right of straight ahead: within the 2° line-up with a's heading.
    const target = 1.2 / DEGREES;
    const r = Math.hypot(bx, bz);
    expect(drag.moveTo(r * Math.sin(target), -r * Math.cos(target))).toBe(true);
    expect(drag.snap.constraints).toContainEqual(
      expect.objectContaining({ kind: 'align', axis: 'heading', neighbourId: 'a' }),
    );
    expect(drag.commit()?.status).toBe('committed');
    expect(headingOf(centreOf(ws, 'b'))).toBeCloseTo(0, 6);
    // Without it, the same drag lands where the pointer put it.
    const [cx, , cz] = centreOf(ws, 'b');
    const free = new MarkerDrag(ws, VIEWPORT, 'b', [cx, cz], () => null);
    expect(free.moveTo(r * Math.sin(target), -r * Math.cos(target))).toBe(true);
    expect(free.snap.constraints).toEqual([]);
    expect(free.commit()?.status).toBe('committed');
    expect(headingOf(centreOf(ws, 'b'))).toBeCloseTo(1.2, 6);
  });
});
