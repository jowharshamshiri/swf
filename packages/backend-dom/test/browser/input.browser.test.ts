import { afterEach, describe, expect, it } from 'vitest';
import { commands, userEvent } from 'vitest/browser';
import { TITLE_BUTTON_HOVER, type TitleBarButton, type WindowHover } from '@swf/presentation';
import { DEFAULT_CHROME_INKS, DOM_ATTRIBUTES } from '../../src/index.js';
import type { Stage } from './fixture.js';
import { drag, onCard, pageOf, stage, W } from './fixture.js';

/**
 * A computed CSS colour as its red, green and blue, 0 to 255, and its alpha, 0 to 1: written
 * `rgb()`, `rgba()` or `color(srgb …)`, as the page computes a colour mixed with `color-mix()`.
 */
function rgba(colour: string): [number, number, number, number] {
  const legacy = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/u.exec(colour);
  if (legacy !== null) {
    return [Number(legacy[1]), Number(legacy[2]), Number(legacy[3]), Number(legacy[4] ?? 1)];
  }
  const srgb = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/u.exec(colour);
  if (srgb !== null) {
    const channel = (text: string | undefined) => Math.round(Number(text) * 255);
    return [channel(srgb[1]), channel(srgb[2]), channel(srgb[3]), Number(srgb[4] ?? 1)];
  }
  throw new Error(`not a colour this test reads: ${colour}`);
}

let current: Stage | null = null;
afterEach(async () => {
  await current?.dispose();
  current = null;
});

/** A window with a wide frame around its surface: 3 × 2 units, the surface 2 × 1, at 3 units. */
const framed = {
  id: 'a',
  heading: 0,
  distance: 3,
  size: [3, 2] as const,
  inset: 1,
  label: 'Notes',
};

const story = (s: Stage) =>
  s.events.flatMap((e) =>
    e.type === 'gesture.started'
      ? [`start ${e.operation}`]
      : e.type === 'gesture.ended'
        ? [`end ${e.finish.outcome}`]
        : [],
  );

describe('native input stays native (FR-053, FR-110, SEC-014)', () => {
  it('lets content receive the browser’s own, trusted events, with nothing taken by the framework', async () => {
    current = await stage([framed]);
    const live = current.lives.get('key-a');
    if (live === undefined) {
      throw new Error('no live content');
    }
    const before = current.ws.getState().nodes.get('a')?.transform;
    await userEvent.click(live.button);
    expect(live.received.map((r) => r.type)).toEqual(['pointerdown', 'pointerup', 'click']);
    expect(live.received.every((r) => r.trusted)).toBe(true);
    expect(story(current)).toEqual([]);
    expect(current.router.captures()).toEqual([]);
    expect(current.ws.getState().nodes.get('a')?.transform).toBe(before);
  });

  it('lets keys typed into content reach it, even keys the workspace binds', async () => {
    current = await stage([framed]);
    const live = current.lives.get('key-a');
    if (live === undefined) {
      throw new Error('no live content');
    }
    expect(current.ws.dispatch({ type: 'selection.set', ids: ['a'] }).status).toBe('committed');
    const before = current.ws.getState().nodes.get('a')?.transform;
    await userEvent.type(live.input, 'hello');
    // Arrow keys move the selected window, but not while typing in content.
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}x');
    expect(live.input.value).toBe('helxlo');
    expect(current.ws.getState().nodes.get('a')?.transform).toBe(before);
  });

  it('gives content in a cross-origin frame its input from the browser alone', async () => {
    current = await stage([framed]);
    const live = current.lives.get('key-a');
    if (live === undefined) {
      throw new Error('no live content');
    }
    const frame = document.createElement('iframe');
    frame.style.setProperty('width', '100%');
    frame.style.setProperty('height', '100%');
    const loaded = new Promise((resolve) => {
      frame.addEventListener('load', resolve, { once: true });
    });
    frame.src = 'data:text/html,<body style="margin:0;height:100vh">cross-origin</body>';
    live.element.replaceChildren(frame);
    await loaded;
    let reached = 0;
    const count = () => {
      reached += 1;
    };
    document.addEventListener('pointerdown', count, true);
    // The frame's document has another origin: the framework can neither read nor reach it.
    expect(() => frame.contentDocument?.body).not.toThrow();
    expect(frame.contentDocument).toBeNull();
    const box = frame.getBoundingClientRect();
    const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
    await commands.mouse('move', x, y);
    await commands.mouse('down', x, y);
    await commands.mouse('up', x, y);
    document.removeEventListener('pointerdown', count, true);
    // The press went into the frame: nothing reached this document, so nothing was routed.
    expect(reached).toBe(0);
    expect(story(current)).toEqual([]);
  });
});

/** What the last hover said a press would do, null once the pointer left the view. */
const lastHover = (s: Stage) =>
  s.events.filter((e) => e.type === 'pointer.hovered').at(-1) as
    { readonly shows: string | null } | undefined;

describe('what content shows above the view (FR-053, FR-110)', () => {
  it('leaves an open popover and a modal dialog of content’s to themselves where they float over the room, and the pointer over one has left the view', async () => {
    current = await stage([framed]);
    const view = current.views.get('v');
    const live = current.lives.get('key-a');
    if (view === undefined || live === undefined) {
      throw new Error('no view');
    }
    // A corner of the view far from the window: only the room is under it.
    const box = view.root.getBoundingClientRect();
    const [x, y] = [box.left + 40, box.top + 40];
    expect(live.element.contains(document.elementFromPoint(x, y))).toBe(false);
    for (const kind of ['popover', 'dialog'] as const) {
      // Content's, opened from inside the window — as a menu opens from a row — and floated in
      // the page's top layer over the corner.
      const above = document.createElement(kind === 'dialog' ? 'dialog' : 'div');
      if (kind === 'popover') {
        above.setAttribute('popover', 'manual');
      }
      above.style.cssText = `position: fixed; inset: auto; margin: 0; padding: 0; left: ${x - 20}px; top: ${y - 20}px; width: 80px; height: 80px; overflow: auto;`;
      const inside = document.createElement('button');
      inside.textContent = 'In it';
      inside.style.cssText = 'display: block; width: 100%; height: 240px;';
      const received: { type: string; prevented: boolean }[] = [];
      for (const type of ['pointerdown', 'pointerup', 'click', 'wheel']) {
        inside.addEventListener(type, (e) => {
          // Seen after the framework's own listener, so whether it was taken shows here.
          queueMicrotask(() => received.push({ type: e.type, prevented: e.defaultPrevented }));
        });
      }
      above.append(inside);
      live.element.append(above);
      // The room hovered before it shows; moved onto it once it shows, the pointer has left the view.
      await commands.mouse('move', x + 2, y + 2);
      expect(lastHover(current)?.shows, `${kind}: the room was hovered`).not.toBeNull();
      if (above instanceof HTMLDialogElement) {
        above.showModal();
      } else {
        above.showPopover();
      }
      expect(document.elementFromPoint(x, y), kind).toBe(inside);
      const before = current.ws.getState();
      await commands.mouse('move', x, y);
      expect(lastHover(current)?.shows, `${kind}: over it, the view is left`).toBeNull();
      await commands.mouse('down', x, y);
      await commands.mouse('up', x, y);
      await commands.wheel(x, y, 0, 120);
      await expect
        .poll(() => received.map((r) => r.type), { message: kind })
        .toEqual(['pointerdown', 'pointerup', 'click', 'wheel']);
      expect(
        received.every((r) => !r.prevented),
        `${kind}: nothing taken`,
      ).toBe(true);
      await expect
        .poll(() => above.scrollTop, { message: `${kind}: the wheel scrolls what it is over` })
        .toBeGreaterThan(0);
      expect(story(current), kind).toEqual([]);
      expect(current.router.captures(), kind).toEqual([]);
      expect(current.ws.getState(), kind).toBe(before);
      above.remove();
    }
  });
});

describe('chrome on its own layers (FR-054, FR-089)', () => {
  it('draws frame and title without taking input, and handles that take it', async () => {
    current = await stage([framed]);
    const view = current.views.get('v');
    const chrome = view?.root.querySelector<HTMLElement>(`[${DOM_ATTRIBUTES.layer}="chrome"]`);
    if (view === undefined || chrome === null || chrome === undefined) {
      throw new Error('no chrome');
    }
    expect(getComputedStyle(chrome).pointerEvents).toBe('none');
    const frame = chrome.querySelector<HTMLElement>(`[${DOM_ATTRIBUTES.layer}="chrome-frame"]`);
    expect(getComputedStyle(frame ?? document.body).pointerEvents).toBe('none');
    const handles = [...chrome.querySelectorAll<HTMLElement>(`[${DOM_ATTRIBUTES.handle}]`)];
    expect(handles.map((h) => h.getAttribute(DOM_ATTRIBUTES.handle)).sort()).toEqual(
      ['e', 'n', 'ne', 'nw', 's', 'se', 'sw', 'w'].sort(),
    );
    expect(handles.every((h) => getComputedStyle(h).pointerEvents === 'auto')).toBe(true);
    // Over the content, the browser finds the content, not the chrome above it.
    const [cx, cy] = pageOf(view.root, ...onCard(current, 'a', [0, 0]));
    const hit = document.elementFromPoint(cx, cy);
    expect(hit?.closest('[data-test-content]')).not.toBeNull();
    expect(hit?.closest(`[${DOM_ATTRIBUTES.layer}="chrome"]`)).toBeNull();
    // The chrome is a layer of its own, not inside the content's.
    expect(chrome.closest(`[${DOM_ATTRIBUTES.layer}="content-native"]`)).toBeNull();
  });

  it('draws the frame, and marks the selected and the focused window, in the host’s inks (WCAG 2.4.7, 1.4.11)', async () => {
    current = await stage([framed], {
      inks: {
        frame: 'var(--test-frame)',
        selected: 'rgb(0, 0, 200)',
        focused: 'rgb(200, 0, 0)',
        text: 'rgb(20, 20, 20)',
        ground: 'rgb(250, 250, 250)',
        waiting: 'rgb(150, 70, 0)',
        alert: 'rgb(180, 0, 0)',
      },
    });
    const view = current.views.get('v');
    const container = current.containers.get('v');
    if (view === undefined || container === undefined) {
      throw new Error('no view');
    }
    container.style.setProperty('--test-frame', 'rgb(0, 120, 0)');
    const frame = () => {
      const element = view.root.querySelector<HTMLElement>(
        `[${DOM_ATTRIBUTES.layer}="chrome-frame"]`,
      );
      if (element === null) {
        throw new Error('no frame');
      }
      const style = getComputedStyle(element);
      return {
        colour: style.borderTopColor,
        width: style.borderTopWidth,
        line: style.borderTopStyle,
      };
    };
    expect(frame()).toEqual({ colour: 'rgb(0, 120, 0)', width: '1px', line: 'solid' });
    current.ws.dispatch({ type: 'selection.set', ids: ['a'] });
    await view.update();
    expect(frame()).toEqual({ colour: 'rgb(0, 0, 200)', width: '3px', line: 'solid' });
    current.ws.dispatch({ type: 'focus.set', id: 'a' });
    await view.update();
    expect(frame()).toEqual({ colour: 'rgb(200, 0, 0)', width: '3px', line: 'solid' });
    current.ws.transaction([
      { type: 'selection.set', ids: [] },
      { type: 'focus.set', id: null },
    ]);
    await view.update();
    expect(frame()).toEqual({ colour: 'rgb(0, 120, 0)', width: '1px', line: 'solid' });
  });

  it('says a window’s attention mark on its title bar after its name, its sentence in the ground ink on its tone’s, and clears it', async () => {
    current = await stage([framed], {
      inks: { ...DEFAULT_CHROME_INKS, waiting: 'rgb(150, 70, 0)', alert: 'rgb(180, 0, 0)' },
    });
    const view = current.views.get('v');
    if (view === undefined) {
      throw new Error('no view');
    }
    const bar = () => {
      const element = view.root.querySelector<HTMLElement>(`[${DOM_ATTRIBUTES.titleBar}="a"]`);
      const name = element?.querySelector<HTMLElement>(`[${DOM_ATTRIBUTES.titleName}]`);
      const mark = element?.querySelector<HTMLElement>(`[${DOM_ATTRIBUTES.attention}]`);
      if (element == null || name == null || mark == null) {
        throw new Error('no title bar, or one without its name or mark');
      }
      return { element, name, mark };
    };
    const shown = () => {
      const { element, name, mark } = bar();
      const box = mark.getBoundingClientRect();
      const style = getComputedStyle(mark);
      return {
        text: element.textContent,
        name: name.textContent,
        tone: mark.getAttribute(DOM_ATTRIBUTES.attention),
        sentence: box.width > 0 && box.height > 0 ? mark.textContent : null,
        colour: style.color,
        fill: style.backgroundColor,
        after: box.left >= name.getBoundingClientRect().right,
        inside: box.right <= element.getBoundingClientRect().right,
      };
    };
    expect(shown()).toMatchObject({ text: 'Notes', name: 'Notes', tone: '', sentence: null });

    current.ws.dispatch({
      type: 'attention.set',
      id: 'a',
      attention: { tone: 'waiting', sentence: 'Waiting for a permission prompt' },
    });
    await view.update();
    expect(shown()).toEqual({
      text: 'NotesWaiting for a permission prompt',
      name: 'Notes',
      tone: 'waiting',
      sentence: 'Waiting for a permission prompt',
      colour: 'rgb(255, 255, 255)',
      fill: 'rgb(150, 70, 0)',
      after: true,
      inside: true,
    });

    current.ws.dispatch({
      type: 'attention.set',
      id: 'a',
      attention: { tone: 'alert', sentence: 'The build failed' },
    });
    await view.update();
    expect(shown()).toMatchObject({
      tone: 'alert',
      sentence: 'The build failed',
      fill: 'rgb(180, 0, 0)',
    });

    // A sentence longer than the bar is cut short with the name, each to its share, inside it.
    current.ws.dispatch({
      type: 'attention.set',
      id: 'a',
      attention: { tone: 'waiting', sentence: 'Waiting for you '.repeat(12).trim() },
    });
    await view.update();
    const { element, name, mark } = bar();
    expect(mark.scrollWidth).toBeGreaterThan(mark.clientWidth);
    expect(name.getBoundingClientRect().width).toBeGreaterThan(0);
    expect(mark.getBoundingClientRect().right).toBeLessThanOrEqual(
      element.getBoundingClientRect().right,
    );

    current.ws.dispatch({ type: 'attention.set', id: 'a', attention: null });
    await view.update();
    expect(shown()).toMatchObject({ text: 'Notes', name: 'Notes', tone: '', sentence: null });
  });

  it('stands the buttons on a title bar at its right end, each its icon in the name’s ink and named, the name given the rest', async () => {
    const close: TitleBarButton = {
      id: 'close',
      label: 'Remove from workspace',
      icon: [
        { kind: 'path', d: 'M18 6 6 18' },
        { kind: 'line', x1: 6, y1: 6, x2: 18, y2: 18 },
      ],
    };
    const jolt: TitleBarButton = {
      id: 'jolt',
      label: 'Jolt',
      icon: [
        {
          kind: 'polygon',
          points: [
            [13, 2],
            [3, 14],
            [12, 14],
            [11, 22],
          ],
        },
      ],
    };
    let hover: WindowHover | null = null;
    current = await stage([{ ...framed, label: 'A window named at length, longer than its bar' }], {
      inks: { ...DEFAULT_CHROME_INKS, text: 'rgb(20, 20, 20)' },
      buttons: (nodeId) => (nodeId === 'a' ? [jolt, close] : []),
      hover: () => hover,
    });
    const view = current.views.get('v');
    if (view === undefined) {
      throw new Error('no view');
    }
    const bar = view.root.querySelector<HTMLElement>(`[${DOM_ATTRIBUTES.titleBar}="a"]`);
    const name = bar?.querySelector<HTMLElement>(`[${DOM_ATTRIBUTES.titleName}]`);
    const shown = (id: string) => {
      const button = bar?.querySelector<HTMLElement>(`[${DOM_ATTRIBUTES.titleButton}="${id}"]`);
      if (bar == null || button == null) {
        throw new Error(`no title bar, or one without its button "${id}"`);
      }
      return {
        box: button.getBoundingClientRect(),
        label: button.getAttribute('aria-label'),
        colour: getComputedStyle(button).color,
        ground: getComputedStyle(button).backgroundColor,
        hovered: button.hasAttribute(DOM_ATTRIBUTES.hovered),
        parts: [...(button.querySelector('svg')?.children ?? [])].map((part) => part.tagName),
      };
    };
    if (bar == null || name == null) {
      throw new Error('no title bar, or one without its name');
    }
    const barBox = bar.getBoundingClientRect();
    const [first, last] = [shown('jolt'), shown('close')];
    // Squares as high as the bar, side by side, the close at the bar's right end.
    expect(last.box.height).toBeCloseTo(barBox.height, 0);
    expect(last.box.width).toBeCloseTo(barBox.height, 0);
    expect(last.box.right).toBeCloseTo(barBox.right, 0);
    expect(first.box.right).toBeCloseTo(last.box.left, 0);
    expect(last.box.top).toBeCloseTo(barBox.top, 0);
    // Named, drawn in the name's ink, on no ground of their own until hovered.
    expect([first.label, last.label]).toEqual(['Jolt', 'Remove from workspace']);
    expect(last.colour).toBe('rgb(20, 20, 20)');
    expect(last.parts).toEqual(['path', 'line']);
    expect(first.parts).toEqual(['polygon']);
    expect(last.ground).toBe('rgba(0, 0, 0, 0)');
    // The name stops short of the buttons.
    expect(name.getBoundingClientRect().right).toBeLessThanOrEqual(first.box.left + 0.5);
    // The close hovered: grounded in its own ink, faint, so it reads on a bar of any colour; the
    // other as it was.
    hover = { nodeId: 'a', edge: null, button: 'close' };
    await view.update();
    expect(shown('close').hovered).toBe(true);
    expect(rgba(shown('close').ground)).toEqual([20, 20, 20, TITLE_BUTTON_HOVER]);
    expect(shown('jolt')).toMatchObject({ ground: 'rgba(0, 0, 0, 0)', hovered: false });
    // On a bar in a host's colour, its name in white: the ground is white, faint, never a colour
    // of its own that the white icon would vanish on.
    await current.dispose();
    current = await stage([{ ...framed, label: 'A window' }], {
      inks: { ...DEFAULT_CHROME_INKS, text: 'rgb(20, 20, 20)' },
      buttons: (nodeId) => (nodeId === 'a' ? [jolt, close] : []),
      hover: () => hover,
      titleBars: () => ({ fill: 'rgb(37, 99, 235)', text: 'rgb(255, 255, 255)' }),
    });
    const tinted = current.views
      .get('v')
      ?.root.querySelector<HTMLElement>(
        `[${DOM_ATTRIBUTES.titleBar}="a"] [${DOM_ATTRIBUTES.titleButton}="close"]`,
      );
    if (tinted == null) {
      throw new Error('no close on the tinted bar');
    }
    expect(getComputedStyle(tinted).color).toBe('rgb(255, 255, 255)');
    expect(rgba(getComputedStyle(tinted).backgroundColor)).toEqual([
      255,
      255,
      255,
      TITLE_BUTTON_HOVER,
    ]);
  });

  it('keeps only the buttons a title bar has room for, the last ones first', async () => {
    const button = (id: string): TitleBarButton => ({
      id,
      label: id,
      icon: [{ kind: 'circle', cx: 12, cy: 12, r: 4 }],
    });
    // A window far off, its card narrow: room for a few buttons only.
    current = await stage([{ ...framed, distance: 30 }], {
      buttons: () => Array.from({ length: 12 }, (_, i) => button(`b${String(i)}`)),
    });
    const view = current.views.get('v');
    const bar = view?.root.querySelector<HTMLElement>(`[${DOM_ATTRIBUTES.titleBar}="a"]`);
    if (bar == null) {
      throw new Error('no title bar');
    }
    const shown = [...bar.querySelectorAll<HTMLElement>(`[${DOM_ATTRIBUTES.titleButton}]`)].map(
      (element) => element.getBoundingClientRect().width > 0,
    );
    expect(shown).toHaveLength(12);
    expect(shown.at(-1)).toBe(true);
    expect(shown[0]).toBe(false);
    // Hidden ones come first, then those shown, every one shown inside the bar.
    expect(shown).toEqual([...shown].sort((a, b) => Number(a) - Number(b)));
    for (const element of bar.querySelectorAll<HTMLElement>(`[${DOM_ATTRIBUTES.titleButton}]`)) {
      const box = element.getBoundingClientRect();
      if (box.width > 0) {
        expect(box.left).toBeGreaterThanOrEqual(bar.getBoundingClientRect().left - 0.5);
      }
    }
  });

  it('draws in inks that stand out on a light page by default', () => {
    expect(DEFAULT_CHROME_INKS).toEqual({
      frame: 'rgb(118, 118, 118)',
      selected: 'rgb(0, 95, 184)',
      focused: 'rgb(168, 74, 0)',
      text: 'rgb(30, 30, 30)',
      ground: 'rgb(255, 255, 255)',
      waiting: 'rgb(146, 64, 14)',
      alert: 'rgb(185, 28, 28)',
    });
  });

  it('moves a window dragged by its frame, holding the pointer outside the view until release', async () => {
    current = await stage([framed]);
    const view = current.views.get('v');
    if (view === undefined) {
      throw new Error('no view');
    }
    const before = current.ws.getState().nodes.get('a')?.transform.position;
    const start = onCard(current, 'a', [0, 0.6]);
    // Between the surface and the resize band: the frame, where the content does not reach.
    const [px, py] = pageOf(view.root, ...start);
    expect(document.elementFromPoint(px, py)?.closest('[data-test-content]')).toBeNull();
    let capturedDuring = false;
    view.root.addEventListener(
      'pointermove',
      (e) => {
        capturedDuring ||= view.root.hasPointerCapture(e.pointerId);
      },
      // In the capture phase, where the input adapter sees it too, before it stops the event.
      { capture: true },
    );
    await drag(view.root, start, [
      [start[0] + 30, start[1]],
      [W + 40, start[1]],
      [start[0] + 60, start[1] + 10],
    ]);
    expect(capturedDuring).toBe(true);
    expect(story(current)).toEqual(['start node.move', 'end committed']);
    expect(current.events.filter((e) => e.type === 'capture.released')).toHaveLength(1);
    expect(current.router.captures()).toEqual([]);
    const after = current.ws.getState().nodes.get('a')?.transform.position;
    expect(after?.[0]).toBeGreaterThan((before?.[0] ?? 0) + 0.1);
  });

  it('releases the pointer when Escape cancels a drag, with the button still down', async () => {
    current = await stage([framed]);
    const view = current.views.get('v');
    if (view === undefined) {
      throw new Error('no view');
    }
    const before = current.ws.getState().nodes.get('a')?.transform;
    const start = onCard(current, 'a', [0, 0.6]);
    const [x, y] = pageOf(view.root, ...start);
    let pointerId = -1;
    view.root.addEventListener(
      'pointerdown',
      (e) => {
        pointerId = e.pointerId;
      },
      { capture: true },
    );
    await commands.mouse('move', x, y);
    await commands.mouse('down', x, y);
    await commands.mouse('move', x + 30, y);
    expect(view.root.hasPointerCapture(pointerId)).toBe(true);
    view.root.tabIndex = 0;
    view.root.focus();
    await userEvent.keyboard('{Escape}');
    expect(story(current)).toEqual(['start node.move', 'end cancelled']);
    expect(view.root.hasPointerCapture(pointerId)).toBe(false);
    await commands.mouse('up', x + 30, y);
    expect(current.ws.getState().nodes.get('a')?.transform).toBe(before);
  });

  it('lets a proxy stand in front of what lies behind it', async () => {
    current = await stage([framed], { viewports: ['w', 'v'] });
    // `w` holds the live element; `v` shows a proxy.
    const v = current.views.get('v');
    const proxy = v?.root.querySelector<HTMLElement>(`[${DOM_ATTRIBUTES.layer}="proxy"]`);
    if (v === undefined || proxy === null || proxy === undefined) {
      throw new Error('no proxy');
    }
    const box = proxy.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    expect(hit?.closest(`[${DOM_ATTRIBUTES.layer}="proxy"]`)).toBe(proxy);
    expect(getComputedStyle(proxy).pointerEvents).toBe('auto');
  });

  it('resizes a window dragged by a handle, even over its content', async () => {
    current = await stage([{ ...framed, inset: 0 }]);
    const view = current.views.get('v');
    const handle = view?.root.querySelector<HTMLElement>(`[${DOM_ATTRIBUTES.handle}="e"]`);
    if (view === undefined || handle === null || handle === undefined) {
      throw new Error('no handle');
    }
    const box = handle.getBoundingClientRect();
    const root = view.root.getBoundingClientRect();
    const from: [number, number] = [
      box.left + box.width / 2 - root.left,
      box.top + box.height / 2 - root.top,
    ];
    // The handle lies over the content, yet the press is the framework's.
    expect(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)).toBe(
      handle,
    );
    await drag(view.root, from, [
      [from[0] + 10, from[1]],
      [from[0] + 40, from[1]],
    ]);
    expect(story(current)).toEqual(['start node.resize', 'end committed']);
    expect(current.ws.getState().nodes.get('a')?.bounds[0]).toBeGreaterThan(3.2);
    expect(current.lives.get('key-a')?.received).toEqual([]);
  });

  it('takes a press on content only under the takeover modifier, and then content sees none of it', async () => {
    current = await stage([framed]);
    const view = current.views.get('v');
    const live = current.lives.get('key-a');
    if (view === undefined || live === undefined) {
      throw new Error('no view');
    }
    const at = onCard(current, 'a', [0, 0.25]);
    const [x, y] = pageOf(view.root, ...at);
    expect(document.elementFromPoint(x, y)).toBe(live.button);
    await commands.mouse('move', x, y);
    await commands.mouse('down', x, y, ['Alt']);
    await commands.mouse('up', x, y);
    // A tap: the window is selected, and the button received nothing, not even the click.
    expect(story(current)).toEqual(['start selection.set', 'end committed']);
    expect(current.ws.getState().selection).toEqual(['a']);
    expect(live.received).toEqual([]);
    // Without the modifier the same press is the content's again.
    await commands.mouse('down', x, y);
    await commands.mouse('up', x, y);
    expect(live.received.map((r) => r.type)).toEqual(['pointerdown', 'pointerup', 'click']);
  });
});
