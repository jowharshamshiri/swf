import { describe, expect, it } from 'vitest';
import type { Attention, SceneCommand } from '../src/index.js';
import { serializeScene } from '../src/index.js';
import { at, committed, makeWorkspace, record, rejected, window } from './helpers.js';

const waiting: Attention = { tone: 'waiting', sentence: 'Waiting for a permission prompt' };
const alert: Attention = { tone: 'alert', sentence: 'The build failed' };

const mark = (id: string, attention: Attention | null): SceneCommand => ({
  type: 'attention.set',
  id,
  attention,
});

/** Each marked node's mark, in the order the scene keeps them. */
function marks(ws: ReturnType<typeof makeWorkspace>): [string, Attention][] {
  const { attention } = ws.getState();
  return [...attention.ids()].map((id) => {
    const held = attention.get(id);
    if (held === undefined) {
      throw new Error(`the attention table lists "${id}" but holds no mark for it`);
    }
    return [id, held];
  });
}

describe('a window’s attention mark', () => {
  it('is set on an active node, set again in its place, and cleared', () => {
    const ws = makeWorkspace();
    committed(ws.transaction([window('a'), window('b')]));
    expect(marks(ws)).toEqual([]);
    committed(ws.dispatch(mark('a', waiting)));
    committed(ws.dispatch(mark('b', alert)));
    expect(marks(ws)).toEqual([
      ['a', waiting],
      ['b', alert],
    ]);
    // Set again: in place, the other kept.
    committed(ws.dispatch(mark('a', alert)));
    expect(marks(ws)).toEqual([
      ['a', alert],
      ['b', alert],
    ]);
    expect(Object.isFrozen(ws.getState().attention.get('a'))).toBe(true);
    committed(ws.dispatch(mark('a', null)));
    expect(marks(ws)).toEqual([['b', alert]]);
    // Clearing a node that has none changes nothing but the revision.
    committed(ws.dispatch(mark('a', null)));
    expect(marks(ws)).toEqual([['b', alert]]);
  });

  it('is refused for no node, an archived node, a tone it does not know and a sentence a mark cannot say, naming the field', () => {
    const ws = makeWorkspace();
    committed(ws.transaction([window('a'), window('g'), window('c', { parentId: 'g' })]));
    committed(ws.dispatch({ type: 'node.archive', id: 'g' }));
    const before = ws.getState();
    const refusal = (command: unknown) => rejected(ws.transaction([command as SceneCommand])).error;

    const unknown = refusal(mark('nobody', waiting));
    expect(unknown.code).toBe('UNKNOWN_ENTITY');
    expect(unknown.path).toBe('commands[0].id');
    expect(unknown.entityId).toBe('nobody');
    // Clearing names a node too.
    expect(refusal(mark('nobody', null)).code).toBe('UNKNOWN_ENTITY');

    // An archived node, and one an archived ancestor deactivates, take no mark; clearing either is
    // taken, as neither has one.
    for (const id of ['g', 'c']) {
      const archived = refusal(mark(id, waiting));
      expect(archived.code).toBe('INVALID_INPUT');
      expect(archived.path).toBe('commands[0].id');
      expect(archived.message).toContain('not active');
      committed(ws.dispatch(mark(id, null)));
    }

    const field = (attention: unknown) =>
      refusal({ type: 'attention.set', id: 'a', attention }).path;
    expect(field({ tone: 'urgent', sentence: 'Now' })).toBe('commands[0].attention.tone');
    expect(field({ tone: 'waiting' })).toBe('commands[0].attention.sentence');
    expect(field({ tone: 'waiting', sentence: 3 })).toBe('commands[0].attention.sentence');
    expect(field({ tone: 'waiting', sentence: 'Hi', colour: 'red' })).toBe(
      'commands[0].attention.colour',
    );
    expect(field('waiting')).toBe('commands[0].attention');
    expect(refusal({ type: 'attention.set', id: 'a' }).path).toBe('commands[0].attention');

    const sentence = (text: string) => refusal(mark('a', { tone: 'waiting', sentence: text }));
    for (const [text, says] of [
      ['', 'blank'],
      ['   ', 'blank'],
      [' Waiting', 'spaces'],
      ['Waiting ', 'spaces'],
      ['Waiting\nfor you', 'one line'],
      ['Waiting\tfor you', 'one line'],
      ['Waiting for you', 'one line'],
      ['x'.repeat(201), 'at most 200'],
    ] as const) {
      const error = sentence(text);
      expect(error.code, JSON.stringify(text)).toBe('INVALID_INPUT');
      expect(error.path, JSON.stringify(text)).toBe('commands[0].attention.sentence');
      expect(error.message, JSON.stringify(text)).toContain(says);
    }
    // At the limit, counted in UTF-16 code units as JavaScript counts a string, and with spaces
    // inside, it is taken.
    committed(ws.dispatch(mark('a', { tone: 'waiting', sentence: 'x'.repeat(200) })));
    committed(ws.dispatch(mark('a', { tone: 'waiting', sentence: '😀'.repeat(100) })));
    expect(sentence('😀'.repeat(100) + 'x').path).toBe('commands[0].attention.sentence');
    committed(ws.dispatch(mark('a', { tone: 'alert', sentence: 'Waiting for you now' })));
    expect(before.attention.size).toBe(0);
  });

  it('is view state: never recorded for undo, and a reader’s undo and redo neither take it back nor are refused for it', () => {
    const ws = makeWorkspace();
    committed(ws.dispatch(window('a')));
    committed(ws.dispatch({ type: 'node.patch', id: 'a', transform: at([2, 0, 0]) }));
    const history = ws.history();
    committed(ws.dispatch(mark('a', waiting)));
    // Nothing was recorded: the move is still the undo.
    expect(ws.history()).toEqual(history);
    committed(ws.undo());
    expect(ws.getState().nodes.get('a')?.transform.position).toEqual([0, 0, 0]);
    expect(marks(ws)).toEqual([['a', waiting]]);
    committed(ws.redo());
    expect(ws.getState().nodes.get('a')?.transform.position).toEqual([2, 0, 0]);
    expect(marks(ws)).toEqual([['a', waiting]]);
    // Set in a transaction with a reader's change, the change is recorded and the mark is not.
    committed(
      ws.transaction([{ type: 'node.patch', id: 'a', transform: at([3, 0, 0]) }, mark('a', alert)]),
    );
    committed(ws.undo());
    expect(ws.getState().nodes.get('a')?.transform.position).toEqual([2, 0, 0]);
    expect(marks(ws)).toEqual([['a', alert]]);
  });

  it('lasts exactly as long as its node is active: archiving, deleting or undoing it away drops it, and nothing brings it back', () => {
    const ws = makeWorkspace();
    committed(
      ws.transaction([window('g'), window('a', { parentId: 'g' }), window('b'), window('c')]),
    );
    committed(
      ws.transaction([mark('a', waiting), mark('b', alert), mark('c', waiting), mark('g', alert)]),
    );
    // Archiving a group deactivates what is in it: both lose their marks.
    committed(ws.dispatch({ type: 'node.archive', id: 'g' }));
    expect(marks(ws)).toEqual([
      ['b', alert],
      ['c', waiting],
    ]);
    committed(ws.dispatch({ type: 'node.restoreArchived', id: 'g' }));
    expect(marks(ws).map(([id]) => id)).toEqual(['b', 'c']);
    // Hidden, a node keeps its mark: it is still active.
    committed(ws.dispatch({ type: 'node.patch', id: 'c', flags: { visible: false } }));
    expect(marks(ws).map(([id]) => id)).toEqual(['b', 'c']);
    committed(ws.dispatch({ type: 'node.delete', id: 'b', mode: 'subtree' }));
    expect(marks(ws)).toEqual([['c', waiting]]);
    // Undone back, the node comes back without its mark; undoing a node's creation away drops it.
    committed(ws.undo());
    expect(ws.getState().nodes.has('b')).toBe(true);
    expect(marks(ws)).toEqual([['c', waiting]]);
    committed(ws.dispatch(window('d')));
    committed(ws.dispatch(mark('d', alert)));
    committed(ws.undo());
    expect(ws.getState().nodes.has('d')).toBe(false);
    expect(marks(ws)).toEqual([['c', waiting]]);
  });

  it('is announced as it is set, changed, cleared and dropped, once each', () => {
    const ws = makeWorkspace();
    committed(ws.transaction([window('a'), window('b')]));
    const events = record(ws);
    const said = () => events.flatMap((e) => (e.type === 'attention.changed' ? [e.payload] : []));
    committed(ws.dispatch(mark('a', waiting)));
    committed(ws.dispatch(mark('a', waiting)));
    committed(ws.dispatch(mark('a', alert)));
    committed(ws.transaction([mark('a', null), mark('b', waiting)]));
    committed(ws.dispatch({ type: 'node.archive', id: 'b' }));
    expect(said()).toEqual([
      { nodeId: 'a', attention: waiting, previous: null },
      { nodeId: 'a', attention: alert, previous: waiting },
      { nodeId: 'b', attention: waiting, previous: null },
      { nodeId: 'a', attention: null, previous: alert },
      { nodeId: 'b', attention: null, previous: waiting },
    ]);
  });

  it('is live state no snapshot carries: a restore keeps the marks of the nodes active after it', () => {
    const ws = makeWorkspace();
    committed(ws.transaction([window('a'), window('b')]));
    committed(ws.transaction([mark('a', waiting), mark('b', alert)]));
    const snapshot = serializeScene(ws.getState());
    expect(JSON.stringify(snapshot)).not.toContain('attention');
    expect(JSON.stringify(snapshot)).not.toContain(waiting.sentence);
    committed(ws.dispatch({ type: 'node.delete', id: 'a', mode: 'subtree' }));
    committed(ws.dispatch({ type: 'node.archive', id: 'b' }));
    committed(ws.dispatch(window('c')));
    committed(ws.dispatch(mark('c', waiting)));
    // The snapshot brings a and b back unmarked and takes c away; c's mark goes with it.
    committed(ws.restore(snapshot));
    expect(marks(ws)).toEqual([]);
    committed(ws.dispatch(mark('a', alert)));
    committed(ws.restore(snapshot));
    expect(marks(ws)).toEqual([['a', alert]]);
  });
});
