import type { DispatchResult, InputIntent, PointerIntent } from '@swf/interaction';
import { SwfFailure } from '@swf/core';
import { afterEach, describe, expect, it } from 'vitest';
import { commands, server, userEvent } from 'vitest/browser';
import type { DomInput, PointerLockChange } from '../../src/index.js';
import { createDomInput } from '../../src/index.js';
import { pageOf } from './fixture.js';

/**
 * Whether the browser locks a pointer to an element soon after a press. Playwright's Chromium and
 * Firefox do; its WebKit offers the lock but refuses it outside the press itself.
 */
const LOCKS = server.browser !== 'webkit';

/** How a browser says it refuses a pointer lock. */
const REFUSALS = {
  /** `pointerlockerror` on the document, and its promise rejected after it with the reason. */
  promise: () => {
    queueMicrotask(() => document.dispatchEvent(new Event('pointerlockerror')));
    return Promise.reject(new DOMException('The pointer lock was refused', 'NotAllowedError'));
  },
  /** `pointerlockerror` on the document alone, which carries no reason. */
  event: () => {
    queueMicrotask(() => document.dispatchEvent(new Event('pointerlockerror')));
    return undefined;
  },
  /** An error thrown by the request itself. */
  throw: () => {
    throw new DOMException('The pointer lock was refused', 'NotAllowedError');
  },
};

/** Makes the platform refuse to lock the pointer to `element`, as `how` says a browser does. */
function refusingLocks(element: HTMLElement, how: keyof typeof REFUSALS): () => void {
  Object.defineProperty(element, 'requestPointerLock', {
    configurable: true,
    value: REFUSALS[how],
  });
  return () => {
    delete (element as { requestPointerLock?: unknown }).requestPointerLock;
  };
}

const answer = (consumed: boolean): DispatchResult => ({
  consumed,
  route: consumed ? 'gesture' : 'native',
  region: null,
  target: null,
  gestureId: null,
  operation: null,
  reason: null,
  pick: null,
});

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
  if (document.pointerLockElement !== null) {
    document.exitPointerLock();
  }
});

/** A view's root on the page, its DOM input connected to a framework that takes every press. */
function view(): {
  root: HTMLElement;
  input: DomInput;
  seen: PointerIntent[];
  changes: PointerLockChange[];
  disconnect: () => void;
} {
  const root = document.createElement('div');
  root.style.setProperty('position', 'absolute');
  root.style.setProperty('left', '0');
  root.style.setProperty('top', '0');
  root.style.setProperty('width', '400px');
  root.style.setProperty('height', '300px');
  document.body.append(root);
  const input = createDomInput({ root, viewportId: 'v', events: () => () => undefined });
  const seen: PointerIntent[] = [];
  const changes: PointerLockChange[] = [];
  const stopChanges = input.pointerLock.subscribe((change) => changes.push(change));
  let connected = true;
  const stopInput = input.connect((intent: InputIntent) => {
    if (intent.kind === 'pointer') {
      seen.push(intent);
    }
    return answer(intent.kind === 'pointer');
  });
  const disconnect = () => {
    if (connected) {
      connected = false;
      stopInput();
    }
  };
  cleanup = () => {
    disconnect();
    stopChanges();
    root.remove();
  };
  return { root, input, seen, changes, disconnect };
}

/** Motion of the locked pointer, as the platform reports it, at the place the lock froze. */
function lockedMotion(root: HTMLElement, pointerId: number, dx: number, dy: number): void {
  root.dispatchEvent(
    new PointerEvent('pointermove', {
      pointerId,
      pointerType: 'mouse',
      isPrimary: true,
      buttons: 1,
      clientX: 390,
      clientY: 100,
      movementX: dx,
      movementY: dy,
      bubbles: true,
      cancelable: true,
      composed: true,
    }),
  );
}

describe('the pointer lock on a view (FR-107, FR-123)', () => {
  it.runIf(LOCKS)(
    'locks a pressed pointer to the view, keeps its drag through the capture the lock takes, and reports its motion',
    async () => {
      const { root, input, seen, changes } = view();
      expect(input.pointerLock.available).toBe(true);
      const [x, y] = pageOf(root, 100, 100);
      await commands.mouse('move', x, y);
      await commands.mouse('down', x, y);
      await commands.mouse('move', x + 290, y);
      const pointerId = seen[0]?.pointerId ?? -1;
      expect(root.hasPointerCapture(pointerId)).toBe(true);
      // Not locked yet: no motion is reported.
      expect(seen.every((i) => i.movement === undefined)).toBe(true);
      input.pointerLock.request();
      // Answered after the call, never during it.
      expect(changes).toEqual([]);
      await expect.poll(() => changes).toEqual([{ kind: 'locked' }]);
      expect(document.pointerLockElement).toBe(root);
      // Asking again while it is held is refused.
      expect(() => {
        input.pointerLock.request();
      }).toThrow(SwfFailure);
      // The lock took the capture: that is no loss of the pointer, which is not cancelled.
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(seen.filter((i) => i.phase === 'cancel')).toEqual([]);
      lockedMotion(root, pointerId, 30, -5);
      expect(seen.at(-1)).toMatchObject({ phase: 'move', pointerId, movement: { x: 30, y: -5 } });
      await commands.mouse('release', 0, 0);
      await expect.poll(() => seen.some((i) => i.phase === 'up')).toBe(true);
      // Nothing cancelled the drag before its release.
      const up = seen.findIndex((i) => i.phase === 'up');
      expect(seen.slice(0, up).filter((i) => i.phase === 'cancel')).toEqual([]);
      input.pointerLock.exit();
      await expect.poll(() => changes).toEqual([{ kind: 'locked' }, { kind: 'unlocked' }]);
      expect(document.pointerLockElement).toBeNull();
    },
  );

  it.runIf(LOCKS)(
    'says the lock took hold before the first sample under it, when the sample comes before the browser says so',
    async () => {
      const { root, input, seen, changes } = view();
      // The browser's word that the lock changed, held back: under load it can follow the first
      // sample the lock carries, which is the browser's own motion to where it holds the pointer.
      const held: Event[] = [];
      const holdBack = (event: Event) => {
        held.push(event);
        event.stopImmediatePropagation();
      };
      window.addEventListener('pointerlockchange', holdBack, { capture: true });
      try {
        let samplesWhenLocked = -1;
        input.pointerLock.subscribe((change) => {
          if (change.kind === 'locked') samplesWhenLocked = seen.length;
        });
        const [x, y] = pageOf(root, 100, 100);
        await commands.mouse('move', x, y);
        await commands.mouse('down', x, y);
        const pointerId = seen[0]?.pointerId ?? -1;
        input.pointerLock.request();
        await expect.poll(() => document.pointerLockElement).toBe(root);
        lockedMotion(root, pointerId, 140, 0);
        // Its word held back, the lock is told by the first sample under it, before that sample.
        expect(held.length).toBeGreaterThan(0);
        expect(changes).toEqual([{ kind: 'locked' }]);
        expect(seen.slice(0, samplesWhenLocked).every((i) => i.movement === undefined)).toBe(true);
        expect(seen.slice(samplesWhenLocked).every((i) => i.movement !== undefined)).toBe(true);
        expect(seen.at(-1)).toMatchObject({ phase: 'move', movement: { x: 140, y: 0 } });
        // The browser's word, when it comes, changes nothing more.
        window.removeEventListener('pointerlockchange', holdBack, { capture: true });
        document.dispatchEvent(new Event('pointerlockchange'));
        expect(changes).toEqual([{ kind: 'locked' }]);
      } finally {
        window.removeEventListener('pointerlockchange', holdBack, { capture: true });
        await commands.mouse('release', 0, 0);
      }
    },
  );

  it.runIf(LOCKS)('lets the lock go when it is taken off the device', async () => {
    const { root, input, changes, disconnect } = view();
    const [x, y] = pageOf(root, 100, 100);
    await commands.mouse('move', x, y);
    await commands.mouse('down', x, y);
    input.pointerLock.request();
    await expect.poll(() => changes).toEqual([{ kind: 'locked' }]);
    disconnect();
    expect(changes).toEqual([{ kind: 'locked' }, { kind: 'unlocked' }]);
    await expect.poll(() => document.pointerLockElement).toBeNull();
    await commands.mouse('release', 0, 0);
    // Not connected, it asks for nothing.
    expect(() => {
      input.pointerLock.request();
    }).toThrow(/not connected/);
  });

  it.runIf(LOCKS)(
    'lets go a lock the browser grants after it is taken off the device',
    async () => {
      const { root, input, changes, disconnect } = view();
      // Whether the view held the pointer at each change of the lock, seen before the input is told.
      const held: boolean[] = [];
      const note = () => held.push(document.pointerLockElement === root);
      window.addEventListener('pointerlockchange', note, { capture: true });
      try {
        const [x, y] = pageOf(root, 100, 100);
        await commands.mouse('move', x, y);
        await commands.mouse('down', x, y);
        input.pointerLock.request();
        disconnect();
        await expect.poll(() => held).toEqual([true, false]);
        expect(document.pointerLockElement).toBeNull();
        // Taken off before the answer, its listeners are told of no lock.
        expect(changes).toEqual([]);
      } finally {
        window.removeEventListener('pointerlockchange', note, { capture: true });
        await commands.mouse('release', 0, 0);
      }
    },
  );

  it.runIf(LOCKS)(
    'locks a pointer pressed on the page after Tab took the keyboard past its last control',
    async () => {
      const { root, input, changes } = view();
      const last = document.createElement('button');
      document.body.append(last);
      last.focus();
      expect(document.activeElement).toBe(last);
      // One Tab past the page's last control: the browser's own controls have the keyboard.
      await userEvent.tab();
      expect(document.activeElement).not.toBe(last);
      last.remove();
      const [x, y] = pageOf(root, 100, 100);
      await commands.mouse('move', x, y);
      await commands.mouse('down', x, y);
      input.pointerLock.request();
      await expect.poll(() => changes).toEqual([{ kind: 'locked' }]);
      await commands.mouse('release', 0, 0);
    },
  );

  it.runIf(LOCKS)('reports a lock the browser ends on Escape as ended', async () => {
    const { root, input, changes } = view();
    const [x, y] = pageOf(root, 100, 100);
    await commands.mouse('move', x, y);
    await commands.mouse('down', x, y);
    input.pointerLock.request();
    await expect.poll(() => changes).toEqual([{ kind: 'locked' }]);
    await userEvent.keyboard('{Escape}');
    await commands.mouse('release', 0, 0);
    // The browser lets the lock go itself, or the page's Escape does: either way it ends.
    if (document.pointerLockElement !== null) {
      input.pointerLock.exit();
    }
    await expect.poll(() => changes).toEqual([{ kind: 'locked' }, { kind: 'unlocked' }]);
  });

  it.each([
    ['the reason its promise gives', 'promise', 'NotAllowedError: The pointer lock was refused'],
    ['the error it throws', 'throw', 'NotAllowedError: The pointer lock was refused'],
    ['that it gave no reason', 'event', null],
  ] as const)(
    'says the browser refused a lock, with %s, after asking, once',
    async (_, how, reason) => {
      const { root, input, seen, changes } = view();
      const restore = refusingLocks(root, how);
      expect(input.pointerLock.available).toBe(true);
      const [x, y] = pageOf(root, 100, 100);
      await commands.mouse('move', x, y);
      await commands.mouse('down', x, y);
      await commands.mouse('move', x + 20, y);
      input.pointerLock.request();
      expect(changes).toEqual([]);
      await expect.poll(() => changes).toEqual([{ kind: 'refused', reason }]);
      expect(document.pointerLockElement).toBeNull();
      // Refused, it may be asked again; the pointer stays captured, its drag going on.
      expect(root.hasPointerCapture(seen[0]?.pointerId ?? -1)).toBe(true);
      await commands.mouse('up', x + 20, y);
      // Nothing cancelled the drag before its release.
      const up = seen.findIndex((i) => i.phase === 'up');
      expect(up).toBeGreaterThan(0);
      expect(seen.slice(0, up).filter((i) => i.phase === 'cancel')).toEqual([]);
      expect(changes).toEqual([{ kind: 'refused', reason }]);
      restore();
    },
  );
});
