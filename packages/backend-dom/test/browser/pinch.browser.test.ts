import type { DispatchResult, InputIntent, WheelIntent } from '@swf/interaction';
import { afterEach, describe, expect, it } from 'vitest';
import { commands } from 'vitest/browser';
import { createDomInput } from '../../src/index.js';

/**
 * A pinch over the view, as the DOM input offers it: the wheel with Ctrl (Chromium and Firefox), or
 * Safari's gesture events. Live content is offered one first; one it leaves goes to the framework,
 * and none zooms the page.
 */

/** What the framework answers a scroll: taken, or left to the content under it. */
function answer(consumed: boolean, route: DispatchResult['route']): DispatchResult {
  return {
    consumed,
    route,
    region: route === 'native' ? 'content' : 'background',
    target: null,
    gestureId: null,
    operation: null,
    reason: consumed ? null : 'left',
    pick: null,
  };
}

interface Bench {
  readonly root: HTMLElement;
  /** Live content in the view's middle: a 200 × 100 block. */
  readonly content: HTMLElement;
  /** Every scroll the framework was offered. */
  readonly offered: WheelIntent[];
  /** Whether each wheel and gesture event was cancelled once it had been everywhere. */
  readonly settled: { readonly type: string; readonly prevented: boolean }[];
  dispose(): void;
}

let bench: Bench | null = null;
afterEach(() => {
  bench?.dispose();
  bench = null;
});

/** A 400 × 200 view whose framework leaves every scroll over its content to the content. */
function mount(): Bench {
  const root = document.createElement('div');
  root.style.cssText = 'position: relative; width: 400px; height: 200px; margin: 0;';
  const content = document.createElement('div');
  content.style.cssText =
    'position: absolute; left: 100px; top: 50px; width: 200px; height: 100px; background: #eee;';
  root.append(content);
  document.body.append(root);
  const offered: WheelIntent[] = [];
  const input = createDomInput({ root, viewportId: 'v', events: () => () => undefined });
  const disconnect = input.connect((intent: InputIntent) => {
    if (intent.kind !== 'wheel') {
      return answer(false, 'ignored');
    }
    offered.push(intent);
    // As the router answers: over content, content is offered it first; a pinch it declined is the
    // view's, as is any over the room.
    const overContent = intent.x >= 100 && intent.x < 300 && intent.y >= 50 && intent.y < 150;
    if (overContent && !(intent.modifiers.ctrl && intent.declined === true)) {
      return answer(false, 'native');
    }
    return answer(true, 'command');
  });
  const settled: Bench['settled'] = [];
  const seen = (event: Event) => {
    settled.push({ type: event.type, prevented: event.defaultPrevented });
  };
  for (const type of ['wheel', 'gesturestart', 'gesturechange', 'gestureend']) {
    window.addEventListener(type, seen);
  }
  return {
    root,
    content,
    offered,
    settled,
    dispose() {
      disconnect();
      for (const type of ['wheel', 'gesturestart', 'gesturechange', 'gestureend']) {
        window.removeEventListener(type, seen);
      }
      root.remove();
    },
  };
}

/** A point of the view on the page. */
function onPage(b: Bench, x: number, y: number): [number, number] {
  const box = b.root.getBoundingClientRect();
  return [box.left + x, box.top + y];
}

/** Safari's gesture event of a pinch, at a point of the page, scaled by `scale` from its start. */
function gestureEvent(type: string, x: number, y: number, scale: number): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    scale: { value: scale },
    clientX: { value: x },
    clientY: { value: y },
    shiftKey: { value: false },
    altKey: { value: false },
    metaKey: { value: false },
  });
  return event;
}

describe('a pinch over the view (FR-110)', () => {
  it('offers a pinch live content leaves to the framework again, declined, and never lets it zoom the page', async () => {
    bench = mount();
    const [x, y] = onPage(bench, 200, 100);
    await commands.wheel(x, y, 0, -30, ['Control']);
    await expect.poll(() => bench?.settled.length).toBe(1);
    expect(bench.offered.map((i) => [i.modifiers.ctrl, i.declined ?? false, i.x, i.y])).toEqual([
      [true, false, 200, 100],
      [true, true, 200, 100],
    ]);
    expect(bench.settled).toEqual([{ type: 'wheel', prevented: true }]);
  });

  it('leaves a pinch live content cancels to the content, offered once', async () => {
    bench = mount();
    const kept: boolean[] = [];
    bench.content.addEventListener('wheel', (e) => {
      // The content zooms itself, as wsb's terminal does by Ctrl and the wheel.
      e.preventDefault();
      kept.push(e.ctrlKey);
    });
    const [x, y] = onPage(bench, 200, 100);
    await commands.wheel(x, y, 0, -30, ['Control']);
    await expect.poll(() => bench?.settled.length).toBe(1);
    expect(kept).toEqual([true]);
    expect(bench.offered.map((i) => i.declined ?? false)).toEqual([false]);
  });

  it('leaves a plain scroll over live content to it, uncancelled, offered once', async () => {
    bench = mount();
    const [x, y] = onPage(bench, 200, 100);
    await commands.wheel(x, y, 0, 60);
    await expect.poll(() => bench?.settled.length).toBe(1);
    expect(bench.offered).toHaveLength(1);
    expect(bench.settled).toEqual([{ type: 'wheel', prevented: false }]);
  });

  it("offers Safari's trackpad pinch as the wheel with Ctrl, by how far its scale changed, where it is, never zooming the page", () => {
    bench = mount();
    const [x, y] = onPage(bench, 40, 30);
    // Whether each was cancelled: Safari zooms the page by any it is not.
    const cancelled = (
      [
        ['gesturestart', 1],
        ['gesturechange', 1.25],
        ['gesturechange', 1.5],
        ['gestureend', 1.5],
      ] as const
    ).map(([type, scale]) => !bench?.root.dispatchEvent(gestureEvent(type, x, y, scale)));
    expect(cancelled).toEqual([true, true, true, true]);
    expect(bench.offered).toHaveLength(2);
    const [first, second] = bench.offered;
    expect(first).toMatchObject({ kind: 'wheel', x: 40, y: 30, deltaX: 0 });
    expect(first?.modifiers).toEqual({ shift: false, ctrl: true, alt: false, meta: false });
    // Opened to 1.25 times, then to 1.2 times that: 100 ln(1 / s) pixels each, up.
    expect(first?.deltaY).toBeCloseTo(100 * Math.log(1 / 1.25), 9);
    expect(second?.deltaY).toBeCloseTo(100 * Math.log(1.25 / 1.5), 9);
    // Over content that leaves it, the same pinch is offered again, declined.
    bench.offered.length = 0;
    const [cx, cy] = onPage(bench, 200, 100);
    bench.content.dispatchEvent(gestureEvent('gesturestart', cx, cy, 1));
    bench.content.dispatchEvent(gestureEvent('gesturechange', cx, cy, 0.8));
    expect(bench.offered.map((i) => i.declined ?? false)).toEqual([false, true]);
  });
});
