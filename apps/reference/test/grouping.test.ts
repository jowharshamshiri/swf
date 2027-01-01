import type { Id, SceneState, Workspace } from '@swf/core';
import { nodeFrameGeometry, worldMatrix } from '@swf/core';
import type { RoomPlace } from '@swf/interaction';
import { roomPlaceOf } from '@swf/interaction';
import type { Vec3 } from '@swf/math';
import { mat4ApproxEquals } from '@swf/math';
import { createPersistence } from '@swf/persistence';
import { describe, expect, it } from 'vitest';
import {
  ARRANGE_RINGS,
  arrangedAround,
  arrangeLeadsOf,
  CAMERA_ID,
  GroupingRefusal,
  groupCommands,
  movesWith,
  ringDistances,
  selectedGroupsOf,
  selectionOnPress,
  selectionOnTap,
  selectionOnTurn,
  selectionToggled,
  tidyCommands,
  ungroupCommands,
  windowsIn,
} from '@swf/navigation';
import { WORKSPACE_GROUP_ID } from '../src/presets.js';
import type { PolicyWorld } from './policy-world.js';
import { note, outlineEdges, policyWorld, titleBarCentre, VIEWPORT } from './policy-world.js';

/** The group the presets' windows stand in, which grouping groups them in. */
const ROOT = WORKSPACE_GROUP_ID;

/** Four notes round the camera: a, b and c near one another, d farther round. */
const scene = () =>
  policyWorld([
    note('a', { heading: -20, reach: 3 }),
    note('b', { heading: 0, reach: 3 }),
    note('c', { heading: 20, reach: 3, y: 0.3 }),
    note('d', { heading: 120, reach: 4 }),
  ]);

const eyeOf = (state: SceneState): Vec3 => {
  const eye = state.cameras.get(CAMERA_ID)?.position;
  if (eye === undefined) {
    throw new Error('the scene has no camera');
  }
  return eye;
};

/** Groups windows `ids` as the reader's one change: the new group's ID. */
function group(ws: Workspace, ids: readonly Id[]): Id {
  const state = ws.getState();
  const { commands, groupId } = groupCommands(state, ROOT, ids, eyeOf(state));
  expect(ws.transaction(commands, { source: 'user' }).status).toBe('committed');
  return groupId;
}

/** Ungroups what windows `ids` hold wholly, as the reader's one change. */
function ungroup(ws: Workspace, ids: readonly Id[]): void {
  expect(ws.transaction(ungroupCommands(ws.getState(), ROOT, ids), { source: 'user' }).status).toBe(
    'committed',
  );
}

/** Every node's world matrix, by ID. */
const worlds = (state: SceneState) =>
  new Map([...state.nodes.values()].map(({ id }) => [id, worldMatrix(state.nodes, id)]));

const same = (a: ReturnType<typeof worldMatrix>, b: ReturnType<typeof worldMatrix>) =>
  a !== undefined && b !== undefined && mat4ApproxEquals(a, b, 1e-9);

const parentOf = (ws: Workspace, id: Id) => ws.getState().nodes.get(id)?.parentId ?? null;

const placeOf = (ws: Workspace, id: Id, presented = false): RoomPlace => {
  const state = presented ? ws.getPresented() : ws.getState();
  return roomPlaceOf(state, id, eyeOf(state));
};

/** `a` less `b`, a turn taken off to lie within half a turn either way. */
const turned = (a: number, b: number) => {
  const d = a - b;
  return d - 2 * Math.PI * Math.round(d / (2 * Math.PI));
};

describe('grouping windows, as a vector editor groups shapes (Swf.Grouping)', () => {
  it('groups what is selected into one group in the room, each window kept where it stands, and ungroups it, each one undoable change', () => {
    const { ws } = scene();
    const before = worlds(ws.getState());
    const history = ws.history().length;
    const g = group(ws, ['a', 'b']);
    expect(ws.getState().nodes.get(g)).toMatchObject({ kind: 'group', parentId: ROOT });
    expect(ws.getState().nodes.get(g)?.childIds).toEqual(['a', 'b']);
    expect(ws.history()).toHaveLength(history + 1);
    for (const id of ['a', 'b', 'c', 'd']) {
      expect(same(worlds(ws.getState()).get(id), before.get(id)), id).toBe(true);
    }
    ungroup(ws, ['a', 'b']);
    expect(ws.getState().nodes.has(g)).toBe(false);
    expect([parentOf(ws, 'a'), parentOf(ws, 'b')]).toEqual([ROOT, ROOT]);
    expect(ws.history()).toHaveLength(history + 2);
    for (const id of ['a', 'b']) {
      expect(same(worlds(ws.getState()).get(id), before.get(id)), id).toBe(true);
    }
    // Ungrouping undone in one step brings the group back; grouping undone, it is gone; redone, back.
    expect(ws.undo({ source: 'user' }).status).toBe('committed');
    expect(ws.getState().nodes.get(g)?.childIds).toEqual(['a', 'b']);
    expect(ws.undo({ source: 'user' }).status).toBe('committed');
    expect(ws.getState().nodes.has(g)).toBe(false);
    expect(parentOf(ws, 'a')).toBe(ROOT);
    expect(ws.redo({ source: 'user' }).status).toBe('committed');
    expect(ws.getState().nodes.get(g)?.childIds).toEqual(['a', 'b']);
  });

  it('nests groups: a wholly selected group is one member of the next, and ungrouping dissolves one level', () => {
    const { ws } = scene();
    const inner = group(ws, ['a', 'b']);
    const outer = group(ws, ['a', 'b', 'c']);
    expect(ws.getState().nodes.get(outer)).toMatchObject({ parentId: ROOT });
    expect(ws.getState().nodes.get(outer)?.childIds).toEqual([inner, 'c']);
    expect(parentOf(ws, inner)).toBe(outer);
    // The selection shows the outermost group it holds wholly.
    expect(selectedGroupsOf(ws.getState(), ROOT, ['a', 'b', 'c'])).toEqual([outer]);
    expect(selectedGroupsOf(ws.getState(), ROOT, ['a', 'b'])).toEqual([inner]);
    expect(selectedGroupsOf(ws.getState(), ROOT, ['a'])).toEqual([]);
    ungroup(ws, ['a', 'b', 'c']);
    expect(ws.getState().nodes.has(outer)).toBe(false);
    expect(parentOf(ws, inner)).toBe(ROOT);
    expect(parentOf(ws, 'c')).toBe(ROOT);
    expect(ws.getState().nodes.get(inner)?.childIds).toEqual(['a', 'b']);
  });

  it('dissolves a group left with one member in the change that leaves it so, and keeps one left with two', () => {
    const { ws } = scene();
    const first = group(ws, ['a', 'b']);
    const history = ws.history().length;
    // b and c gathered elsewhere: the first group is left with a alone, and goes, a taking its place.
    const second = group(ws, ['b', 'c']);
    expect(ws.history()).toHaveLength(history + 1);
    expect(ws.getState().nodes.has(first)).toBe(false);
    expect(parentOf(ws, 'a')).toBe(ROOT);
    expect(ws.getState().nodes.get(second)?.childIds).toEqual(['b', 'c']);
    // One undo puts both groups back as they were.
    expect(ws.undo({ source: 'user' }).status).toBe('committed');
    expect(ws.getState().nodes.get(first)?.childIds).toEqual(['a', 'b']);
    expect(ws.getState().nodes.has(second)).toBe(false);
  });

  it('keeps the rest grouped when a window of a group closes, dissolves a group left with one, and removes one left with none', () => {
    const { ws } = scene();
    const g = group(ws, ['a', 'b', 'c']);
    const remove = (ids: readonly Id[]) => {
      const state = ws.getState();
      const result = ws.transaction(
        [
          ...ids.map((id) => ({ type: 'node.delete', id, mode: 'subtree' }) as const),
          ...tidyCommands(state, ROOT, new Set(ids)),
        ],
        { source: 'user' },
      );
      expect(result.status).toBe('committed');
    };
    remove(['c']);
    expect(ws.getState().nodes.get(g)?.childIds).toEqual(['a', 'b']);
    remove(['b']);
    expect(ws.getState().nodes.has(g)).toBe(false);
    expect(parentOf(ws, 'a')).toBe(ROOT);
    // Both windows of a group closed at once: the group goes with them.
    const h = group(ws, ['a', 'd']);
    remove(['a', 'd']);
    expect(ws.getState().nodes.has(h)).toBe(false);
  });

  it('refuses to group fewer than two members, or anything but the room’s windows, and to ungroup what holds no group, naming the selection', () => {
    const { ws } = scene();
    const state = ws.getState();
    const refusal = (run: () => unknown) => {
      try {
        run();
      } catch (error) {
        return error;
      }
      throw new Error('it was not refused');
    };
    expect(refusal(() => groupCommands(state, ROOT, ['a'], eyeOf(state)))).toMatchObject({
      field: 'selection',
    });
    expect(
      refusal(() => groupCommands(state, ROOT, ['a', 'nowhere'], eyeOf(state))),
    ).toBeInstanceOf(GroupingRefusal);
    expect(refusal(() => groupCommands(state, ROOT, ['a', ROOT], eyeOf(state)))).toMatchObject({
      field: 'selection',
      message: `"${ROOT}" is no window of the room`,
    });
    expect(refusal(() => ungroupCommands(state, ROOT, ['a', 'b']))).toMatchObject({
      field: 'selection',
      message: 'no group is selected: select a group to ungroup it',
    });
    group(ws, ['a', 'b']);
    // The whole of a group is one member already.
    expect(refusal(() => groupCommands(ws.getState(), ROOT, ['a', 'b'], [0, 0, 0]))).toMatchObject({
      field: 'selection',
    });
  });

  it('selects the outermost group a press lands in, enters the selected group at a press and release on one of its windows, and adds or takes out a whole group with Ctrl+click', () => {
    const { ws } = scene();
    const inner = group(ws, ['a', 'b']);
    group(ws, ['a', 'b', 'c']);
    const select = (ids: readonly Id[]) => {
      expect(ws.transaction([{ type: 'selection.set', ids: [...ids] }]).status).toBe('committed');
    };
    const state = () => ws.getState();
    select([]);
    // The press takes every window of the outermost group, the one pressed first.
    expect(selectionOnPress(state(), ROOT, 'b')).toEqual(['b', 'a', 'c']);
    select(['b', 'a', 'c']);
    // A window already selected keeps the selection, so the drag moves it all.
    expect(selectionOnPress(state(), ROOT, 'a')).toBeNull();
    // A press and release on a window of the selected group enters it, a level at a time.
    expect(selectionOnTap(state(), ROOT, 'a')).toEqual(['a', 'b']);
    select(['a', 'b']);
    expect(selectedGroupsOf(state(), ROOT, ['a', 'b'])).toEqual([inner]);
    expect(selectionOnTap(state(), ROOT, 'a')).toEqual(['a']);
    select(['a']);
    // Inside the group, a press on another member takes that member alone; outside, the
    // outermost group there.
    expect(selectionOnPress(state(), ROOT, 'b')).toEqual(['b']);
    expect(selectionOnPress(state(), ROOT, 'd')).toEqual(['d']);
    select(['d']);
    // Ctrl+click puts a whole group in, first, and takes it out whole.
    expect(selectionToggled(state(), ROOT, 'c')).toEqual(['c', 'a', 'b', 'd']);
    select(['c', 'a', 'b', 'd']);
    expect(selectionToggled(state(), ROOT, 'a')).toEqual(['d']);
    // With nothing grouped, a press takes the window alone, as it always did.
    const plain = scene();
    expect(selectionOnPress(plain.ws.getState(), ROOT, 'b')).toEqual(['b']);
  });

  it('selects a window turned to as a press does: with its group, or keeping a selection that holds it, the window first', () => {
    const { ws } = scene();
    group(ws, ['a', 'b']);
    const select = (ids: readonly Id[]) => {
      expect(ws.transaction([{ type: 'selection.set', ids: [...ids] }]).status).toBe('committed');
    };
    select(['d']);
    expect(selectionOnTurn(ws.getState(), ROOT, 'b')).toEqual(['b', 'a']);
    select(['a', 'b']);
    // The group stays selected whole, the window turned to first.
    expect(selectionOnTurn(ws.getState(), ROOT, 'b')).toEqual(['b', 'a']);
    select(['b', 'a']);
    expect(selectionOnTurn(ws.getState(), ROOT, 'b')).toBeNull();
    expect(selectionOnTurn(ws.getState(), ROOT, 'c')).toEqual(['c']);
  });

  it('makes groups that take no press meant for their windows: their frame lies in a plane through the camera', () => {
    const { ws } = scene();
    const g = group(ws, ['a', 'b']);
    const state = ws.getState();
    const eye = eyeOf(state);
    const frame = nodeFrameGeometry(state, g);
    for (const id of ['a', 'b']) {
      const m = worldMatrix(state.nodes, id);
      const [tx, ty, tz] = [
        (m?.[12] ?? 0) - eye[0],
        (m?.[13] ?? 0) - eye[1],
        (m?.[14] ?? 0) - eye[2],
      ];
      const length = Math.hypot(tx, ty, tz);
      const hit = frame?.intersect({
        origin: eye,
        direction: [tx / length, ty / length, tz / length],
      });
      expect(hit === null || hit === undefined || hit.distance < 1e-9, id).toBe(true);
    }
  });

  it('keeps a group and where each of its windows stands in a saved snapshot, and restores them', async () => {
    const { ws } = scene();
    const inner = group(ws, ['a', 'b']);
    const outer = group(ws, ['a', 'b', 'c']);
    const saved = worlds(ws.getState());
    const persistence = createPersistence({ workspace: ws.persistence() });
    const text = persistence.export((await persistence.capture()).document);
    const reloaded = scene().ws;
    const restoring = createPersistence({ workspace: reloaded.persistence() });
    expect((await restoring.restore(text)).status).toBe('restored');
    const back = reloaded.getState();
    expect(back.nodes.get(outer)?.childIds).toEqual([inner, 'c']);
    expect(back.nodes.get(inner)?.childIds).toEqual(['a', 'b']);
    for (const [id, matrix] of saved) {
      expect(same(worldMatrix(back.nodes, id), matrix), id).toBe(true);
    }
  });
});

/** Drags window `id` by its title bar by (dx, dy) pixels, in steps, released at the end. */
function dragBar(w: PolicyWorld, id: string, [dx, dy]: readonly [number, number]): void {
  const [x, y] = titleBarCentre(w, id);
  w.input.pointer('down', VIEWPORT, x, y);
  for (let i = 1; i <= 8; i += 1) {
    w.input.pointer('move', VIEWPORT, x + (dx * i) / 8, y + (dy * i) / 8);
  }
  w.input.pointer('up', VIEWPORT, x + dx, y + dy, { buttons: 0 });
}

/** Presses and releases on window `id`'s title bar, moving nothing. */
function tapBar(w: PolicyWorld, id: string): void {
  const [x, y] = titleBarCentre(w, id);
  w.input.pointer('down', VIEWPORT, x, y);
  w.input.pointer('up', VIEWPORT, x, y, { buttons: 0 });
}

describe('a group moves as one shape', () => {
  it('moves every window of a group dragged by any of them, each keeping its place relative to the others, as one change', () => {
    const w = scene();
    group(w.ws, ['a', 'b']);
    const was = { a: placeOf(w.ws, 'a'), b: placeOf(w.ws, 'b'), c: placeOf(w.ws, 'c') };
    const history = w.ws.history().length;
    dragBar(w, 'b', [90, -40]);
    expect(w.ws.history()).toHaveLength(history + 1);
    const now = { a: placeOf(w.ws, 'a'), b: placeOf(w.ws, 'b'), c: placeOf(w.ws, 'c') };
    // b went with the pointer, and a by the same turn and rise.
    expect(turned(now.b.heading, was.b.heading)).toBeGreaterThan(0.3);
    expect(turned(now.a.heading, was.a.heading)).toBeCloseTo(
      turned(now.b.heading, was.b.heading),
      9,
    );
    expect(now.a.height - was.a.height).toBeCloseTo(now.b.height - was.b.height, 9);
    expect(now.a.floor).toBeCloseTo(was.a.floor, 9);
    // The window not in the group stays.
    expect(now.c).toEqual(was.c);
    // The press took the whole group, the window pressed first.
    expect(w.ws.getState().selection).toEqual(['b', 'a']);
  });

  it('moves one window of a group alone once the group is entered by a press and release on it', () => {
    const w = scene();
    group(w.ws, ['a', 'b']);
    tapBar(w, 'b');
    expect(w.ws.getState().selection).toEqual(['b', 'a']);
    tapBar(w, 'a');
    expect(w.ws.getState().selection).toEqual(['a']);
    const was = { a: placeOf(w.ws, 'a'), b: placeOf(w.ws, 'b') };
    dragBar(w, 'a', [-60, 0]);
    expect(turned(placeOf(w.ws, 'a').heading, was.a.heading)).toBeLessThan(-0.2);
    expect(placeOf(w.ws, 'b')).toEqual(was.b);
    // Still grouped: a press outside it and back takes the group again.
    tapBar(w, 'd');
    expect(movesWith(w.ws.getState(), ROOT, 'a')).toEqual(['b']);
  });

  it('moves the whole group by the keys and the wheel, along the floor as one shape that stops where its first window meets the wall', () => {
    const w = policyWorld([
      note('a', { heading: -15, reach: 3 }),
      note('b', { heading: 15, reach: 12 }),
    ]);
    group(w.ws, ['a', 'b']);
    const was = { a: placeOf(w.ws, 'a'), b: placeOf(w.ws, 'b') };
    const move = (args: Record<string, number>) =>
      w.router.dispatch({
        kind: 'command',
        command: 'node.move',
        args: { nodeId: 'a', viewportId: VIEWPORT, ...args },
        deviceId: 'keyboard',
        timestamp: 0,
      });
    move({ heading: 0.2, height: 0.5 });
    expect(turned(placeOf(w.ws, 'b').heading, was.b.heading)).toBeCloseTo(0.2, 9);
    expect(placeOf(w.ws, 'b').height - was.b.height).toBeCloseTo(0.5, 9);
    // Out along the floor by 3: b, 12 out, reaches the far wall (13.5) after 1.5, and the group
    // stops there, a with it.
    move({ floor: 3 });
    expect(placeOf(w.ws, 'b').floor).toBeCloseTo(13.5, 9);
    expect(placeOf(w.ws, 'a').floor).toBeCloseTo(4.5, 9);
  });

  it('snaps a group as one shape: the edge of its outline meets a neighbour’s, and its own windows are no neighbours', () => {
    // a and b side by side, 2 pixels apart, a group; n to their right.
    const w = policyWorld([
      note('a', { heading: -10, reach: 3 }),
      note('b', { heading: 2, reach: 3 }),
      note('n', { heading: 60, reach: 3 }),
    ]);
    group(w.ws, ['a', 'b']);
    // Dragged by a, the group's right edge (b's) brought 6 pixels short of n's left.
    const gap = outlineEdges(w, 'n').left - outlineEdges(w, 'b').right;
    const [x, y] = titleBarCentre(w, 'a');
    w.input.pointer('down', VIEWPORT, x, y);
    for (let i = 1; i <= 8; i += 1) {
      w.input.pointer('move', VIEWPORT, x + ((gap - 6) * i) / 8, y);
    }
    const snap = w.policies.status().gesture?.snap ?? null;
    expect(snap?.constraints).toContainEqual({
      kind: 'edge',
      side: 'right',
      neighbourId: 'n',
      neighbourLabel: 'n',
    });
    expect(snap?.constraints.some((c) => 'neighbourId' in c && c.neighbourId === 'b')).toBe(false);
    expect(
      Math.abs(outlineEdges(w, 'n', true).left - outlineEdges(w, 'b', true).right),
    ).toBeLessThan(0.5);
    // a and b went together, the 2 pixels between them kept.
    expect(outlineEdges(w, 'b', true).left - outlineEdges(w, 'a', true).right).toBeCloseTo(
      outlineEdges(w, 'b').left - outlineEdges(w, 'a').right,
      6,
    );
    w.input.pointer('up', VIEWPORT, x + gap - 6, y, { buttons: 0 });
    expect(Math.abs(outlineEdges(w, 'n').left - outlineEdges(w, 'b').right)).toBeLessThan(0.5);
  });

  it('arranges a group as one, by its lead, every other window keeping its place relative to it', () => {
    const w = scene();
    const g = group(w.ws, ['b', 'c']);
    const state = w.ws.getState();
    const leads = arrangeLeadsOf(state, ROOT);
    expect(leads).toEqual([[g, 'b']]);
    const was = { b: placeOf(w.ws, 'b'), c: placeOf(w.ws, 'c') };
    const commands = arrangedAround(
      state,
      VIEWPORT,
      ringDistances(ARRANGE_RINGS),
      (node) => node.id,
      { measure: w.policies.measure(state), gap: 0, besideGap: 0.3 },
      new Map(
        leads.map(([group, lead]) => [lead, windowsIn(state, group).filter((id) => id !== lead)]),
      ),
    );
    // Three places: a's, b's, which c follows it to, and d's.
    expect(commands.filter((c) => c.type === 'node.patch').map((c) => 'id' in c && c.id)).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
    expect(w.ws.transaction(commands, { source: 'user' }).status).toBe('committed');
    const now = { b: placeOf(w.ws, 'b'), c: placeOf(w.ws, 'c') };
    expect(turned(now.c.heading, now.b.heading)).toBeCloseTo(
      turned(was.c.heading, was.b.heading),
      9,
    );
    expect(now.c.height - now.b.height).toBeCloseTo(was.c.height - was.b.height, 9);
    expect(now.c.floor - now.b.floor).toBeCloseTo(was.c.floor - was.b.floor, 9);
  });
});
