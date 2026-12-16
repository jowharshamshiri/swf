import type { DispatchResult, InputIntent, WheelIntent } from '@swf/interaction';
import { isZoomKey } from '@swf/interaction';
import { afterEach, describe, expect, it } from 'vitest';
import { commands, userEvent } from 'vitest/browser';
import { createDomInput } from '../../src/index.js';

/**
 * The zoom key over the view, as the DOM input offers it: the real wheel with Alt (Option on macOS)
 * or with Ctrl and Shift reaches the framework with those keys, and once the framework takes it,
 * live content under it sees none of it and the browser does nothing of its own with it; Alt let go
 * over the view opens no browser menu.
 */

function answer(consumed: boolean, route: DispatchResult['route']): DispatchResult {
  return {
    consumed,
    route,
    region: 'content',
    target: null,
    gestureId: null,
    operation: null,
    reason: consumed ? null : 'left',
    pick: null,
  };
}

interface Bench {
  readonly root: HTMLElement;
  /** Every scroll the framework was offered. */
  readonly offered: WheelIntent[];
  /** The wheels live content saw, by their keys. */
  readonly reached: string[];
  /** Each wheel and key release, seen first on the window, read once it has been everywhere. */
  readonly settled: Event[];
  dispose(): void;
}

let bench: Bench | null = null;
afterEach(() => {
  bench?.dispose();
  bench = null;
});

/** A 400 × 200 view all live content, whose framework takes a scroll with the zoom key alone. */
function mount(): Bench {
  const root = document.createElement('div');
  root.style.cssText = 'position: relative; width: 400px; height: 200px; margin: 0;';
  const content = document.createElement('div');
  content.style.cssText = 'position: absolute; inset: 0; background: #eee;';
  root.append(content);
  document.body.append(root);
  const offered: WheelIntent[] = [];
  const input = createDomInput({ root, viewportId: 'v', events: () => () => undefined });
  const disconnect = input.connect((intent: InputIntent) => {
    if (intent.kind !== 'wheel') {
      return answer(false, 'ignored');
    }
    offered.push(intent);
    return isZoomKey(intent.modifiers) ? answer(true, 'command') : answer(false, 'native');
  });
  const reached: string[] = [];
  content.addEventListener('wheel', (e) => {
    reached.push(keysOf(e));
  });
  const settled: Event[] = [];
  // Seen in the capture phase, before the view: a wheel the view takes goes no farther.
  const seen = (event: Event) => {
    settled.push(event);
  };
  for (const type of ['wheel', 'keyup']) {
    window.addEventListener(type, seen, { capture: true });
  }
  return {
    root,
    offered,
    reached,
    settled,
    dispose() {
      disconnect();
      for (const type of ['wheel', 'keyup']) {
        window.removeEventListener(type, seen, { capture: true });
      }
      root.remove();
    },
  };
}

function keysOf(e: { ctrlKey: boolean; shiftKey: boolean; altKey: boolean }): string {
  return [e.ctrlKey ? 'ctrl' : '', e.shiftKey ? 'shift' : '', e.altKey ? 'alt' : '']
    .filter((k) => k !== '')
    .join('+');
}

describe('the zoom key over the view', () => {
  it('offers the real wheel with Alt, and with Ctrl and Shift, with those keys; taken, content sees none of it and the browser does nothing with it', async () => {
    bench = mount();
    const box = bench.root.getBoundingClientRect();
    const [x, y] = [box.left + 200, box.top + 100];
    await commands.wheel(x, y, 0, 60, ['Alt']);
    await commands.wheel(x, y, 0, 60, ['Control', 'Shift']);
    // Without the key the content has the wheel, left to it.
    await commands.wheel(x, y, 0, 60);
    await expect.poll(() => bench?.settled.filter((s) => s.type === 'wheel').length).toBe(3);
    expect(
      bench.offered.map((i) =>
        keysOf({ ctrlKey: i.modifiers.ctrl, shiftKey: i.modifiers.shift, altKey: i.modifiers.alt }),
      ),
    ).toEqual(['alt', 'ctrl+shift', '']);
    expect(bench.reached).toEqual(['']);
    expect(bench.settled.filter((s) => s.type === 'wheel').map((s) => s.defaultPrevented)).toEqual([
      true,
      true,
      false,
    ]);
  });

  it('cancels Alt let go over the view, so it opens no browser menu, and leaves it alone elsewhere', async () => {
    bench = mount();
    const box = bench.root.getBoundingClientRect();
    await commands.mouse('move', box.left + 200, box.top + 100);
    await userEvent.keyboard('{Alt}');
    await commands.mouse('move', box.left + 200, box.bottom + 40);
    await userEvent.keyboard('{Alt}');
    await expect
      .poll(
        () => bench?.settled.filter((s) => s instanceof KeyboardEvent && s.key === 'Alt').length,
      )
      .toBe(2);
    expect(
      bench.settled
        .filter((s) => s instanceof KeyboardEvent && s.key === 'Alt')
        .map((s) => s.defaultPrevented),
    ).toEqual([true, false]);
  });
});
