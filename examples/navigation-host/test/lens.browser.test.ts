import '@wsb/uikit/styles/uikit.scss';
import type { NodeRecord } from '@swf/core';
import { DOM_ATTRIBUTES } from '@swf/backend-dom';
import { READABLE_SCALE, ROOM_PACE } from '@swf/interaction';
import type { Navigation } from '@swf/navigation';
import { CAMERA_ID, FIELD_OF_VIEW, VIEWPORT_ID, createNavigation } from '@swf/navigation';
import { KIT_CHROME, kitNavigationIcons, navigationWords } from '@swf/navigation-ui';
import { afterEach, describe, expect, it } from 'vitest';
import { commands } from 'vitest/browser';
import { createHostViews, DESK_GROUP_ID, openingCommands } from '../src/content.js';
import { hostMessages } from '../src/messages.js';

/**
 * The field of view is a lens: narrowing it magnifies every window and the spacing between them
 * alike, widening it shrinks both, read from the host's reading field of view, where a window at
 * the reading distance is drawn at its own size. A window's distance keeps its own effect, by
 * perspective, and the wheel over its title bar still moves it nearer or farther. Under semantic
 * depth, what a window shows follows its size on the screen. Measured on the page as Chromium draws
 * the host's live content with the DOM backend.
 */

declare module 'vitest/browser' {
  interface BrowserCommands {
    wheel: (
      x: number,
      y: number,
      deltaX: number,
      deltaY: number,
      modifiers?: readonly string[],
    ) => Promise<void>;
  }
}

/** The host's reading, as a host whose windows are live work gives it: 3.8 out, at 85°. */
const R = 3.8;
const READING = 85;

const opened: { navigation: Navigation; root: HTMLElement }[] = [];
afterEach(async () => {
  for (const { navigation, root } of opened.splice(0)) {
    await navigation.dispose();
    root.remove();
  }
});

/** The host's views in a navigation 1000 by 640 at the page's top left, its camera level ahead. */
async function host(depth: boolean) {
  const root = document.createElement('div');
  root.style.setProperty('position', 'absolute');
  root.style.setProperty('inset', '0 auto auto 0');
  root.style.setProperty('width', '1000px');
  root.style.setProperty('height', '640px');
  document.body.append(root);
  const views = createHostViews(document);
  const navigation = await createNavigation({
    root,
    id: 'lens',
    adapters: views.adapters,
    windows: views.windows,
    backend: 'dom',
    chrome: KIT_CHROME,
    words: navigationWords(hostMessages()),
    icons: kitNavigationIcons(document),
    groupRoot: DESK_GROUP_ID,
    readingDistance: R,
    readingFieldOfView: READING,
    features: { enabled: { depth, snap: false } },
  });
  opened.push({ navigation, root });
  expect(navigation.workspace.transaction(openingCommands()).status).toBe('committed');
  expect(
    navigation.workspace.dispatch({ type: 'camera.patch', id: CAMERA_ID, rotation: [0, 0, 0, 1] })
      .status,
  ).toBe('committed');
  const nodeOf = (label: string): NodeRecord => {
    const node = [...navigation.workspace.getState().nodes.values()].find(
      (each) => each.label === label,
    );
    if (node === undefined) {
      throw new Error(`the host's ${label} window is not in the room`);
    }
    return node;
  };
  /** Stands a window `heading` degrees right of ahead, `r` out along the floor, `y` up, upright. */
  const stand = async (label: string, heading: number, r: number, y = 0) => {
    const node = nodeOf(label);
    const a = (heading * Math.PI) / 180;
    const moved = navigation.workspace.dispatch({
      type: 'node.patch',
      id: node.id,
      transform: {
        ...node.transform,
        position: [r * Math.sin(a), y, -r * Math.cos(a)],
        rotation: [0, 0, 0, 1],
      },
    });
    expect(moved.status).toBe('committed');
    await redrawn(navigation);
  };
  /** Stands every window but those labelled behind the camera, out of the way. */
  const clear = async (...kept: readonly string[]) => {
    const others = [...navigation.workspace.getState().nodes.values()].filter(
      (node) => node.kind === 'window' && !kept.includes(node.label ?? ''),
    );
    const moved = navigation.workspace.transaction(
      others.map((node, i) => {
        const a = ((150 + 20 * i) * Math.PI) / 180;
        return {
          type: 'node.patch' as const,
          id: node.id,
          transform: { ...node.transform, position: [6 * Math.sin(a), 0, -6 * Math.cos(a)] },
        };
      }),
    );
    expect(moved.status).toBe('committed');
    await redrawn(navigation);
  };
  const zoom = async (degrees: number) => {
    expect(navigation.view.fieldOfView(degrees).status).toBe('committed');
    await redrawn(navigation);
  };
  return { navigation, views, nodeOf, stand, clear, zoom };
}

/** Resolves once the navigation's viewport has drawn the scene as it is now, in a frame asked for. */
async function redrawn(navigation: Navigation): Promise<void> {
  const presented = framed(navigation);
  navigation.viewport.invalidate();
  await presented;
}

/** Resolves once the navigation's viewport has presented its next frame. */
function framed(navigation: Navigation): Promise<void> {
  return new Promise((resolve) => {
    const stop = navigation.presenter.subscribe((event) => {
      if (event.type === 'frame' && event.viewportId === VIEWPORT_ID) {
        stop();
        resolve();
      }
    });
  });
}

/**
 * Turns the wheel over a window's point by `deltaY` pixels and waits until the burst is committed,
 * when the wheel has rested and the window stands at another distance, and drawn.
 */
async function wheeled(navigation: Navigation, id: string, x: number, y: number, deltaY: number) {
  const before = floorOf(navigation, id);
  await commands.wheel(x, y, 0, deltaY);
  const deadline = performance.now() + 5000;
  while (floorOf(navigation, id) === before) {
    if (performance.now() > deadline) {
      throw new Error('the wheel moved nothing');
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  await redrawn(navigation);
}

/** An element's rectangle on the page: its width, height and centre. */
function boxOf(element: Element) {
  const r = element.getBoundingClientRect();
  return { width: r.width, height: r.height, x: r.x + r.width / 2, y: r.y + r.height / 2 };
}

/** How far a window stands from the camera along the floor. */
function floorOf(navigation: Navigation, id: string): number {
  const position = navigation.workspace.getState().nodes.get(id)?.transform.position;
  if (position === undefined) {
    throw new Error(`window "${id}" is gone`);
  }
  return Math.hypot(position[0], position[2]);
}

describe('the field of view as a lens', () => {
  it('magnifies two windows and the gap between their centres, across and down, by the same factor as it narrows, and shrinks them alike as it widens', async () => {
    const { views, nodeOf, stand, clear, zoom } = await host(false);
    await clear('Notes', 'Tasks');
    await zoom(READING);
    await stand('Notes', -9, R);
    await stand('Tasks', 11, 6.5, 0.9);
    /** A window's card, as the page draws it under its title bar. */
    const cardOf = (label: string) => {
      const card = document.querySelector(
        `[${DOM_ATTRIBUTES.layer}="ground"][${DOM_ATTRIBUTES.node}="${nodeOf(label).id}"]`,
      );
      if (card === null) {
        throw new Error(`the ${label} window has no card`);
      }
      return boxOf(card);
    };
    const measure = () => {
      const notes = cardOf('Notes');
      const tasks = cardOf('Tasks');
      return {
        notes: boxOf(views.element('notes')).width,
        tasks: boxOf(views.element('tasks')).width,
        tall: notes.height,
        across: tasks.x - notes.x,
        down: notes.y - tasks.y,
      };
    };
    const atReading = measure();
    // At the reading field of view the window at the reading distance is its own size.
    expect(atReading.notes).toBeCloseTo(views.element('notes').offsetWidth, 3);
    expect(atReading.across).toBeGreaterThan(0);
    expect(atReading.down).toBeGreaterThan(0);
    for (const degrees of [200, 110, 40]) {
      await zoom(degrees);
      const now = measure();
      const factor = READING / degrees;
      // Down as across: the view shows the share of the world's height that it shows of the
      // turn, so heights spread with the zoom as widths do, at every field of view.
      for (const key of ['notes', 'tasks', 'tall', 'across', 'down'] as const) {
        expect(now[key] / atReading[key], `${key} at ${String(degrees)}°`).toBeCloseTo(factor, 3);
      }
    }
  });

  it('moves a window nearer or farther by the wheel over its title bar at any field of view, its drawn size falling strictly and continuously with its distance', async () => {
    const { navigation, views, nodeOf, stand, clear, zoom } = await host(false);
    const id = nodeOf('Notes').id;
    await clear('Notes');
    const element = views.element('notes');
    const notches = 8;
    for (const degrees of [READING, 150, 50]) {
      await zoom(degrees);
      // 3 out, or nearer where the notches would take it past where it can be read: a window drawn
      // too small to read takes no wheel, which zooms the view over it instead.
      const readable =
        (R * (READING / degrees)) /
        (READABLE_SCALE.threshold * Math.exp(ROOM_PACE.floorPerWheel * 60 * notches));
      await stand('Notes', 0, Math.min(3, readable));
      const own = element.offsetWidth;
      expect(own).toBeGreaterThan(0);
      // Down is farther: notch by notch, the window moves out and is drawn smaller, by perspective
      // at this field of view's zoom, with no jump.
      let previous = { r: floorOf(navigation, id), width: element.getBoundingClientRect().width };
      expect(previous.width / own).toBeCloseTo((R / previous.r) * (READING / degrees), 3);
      for (let notch = 0; notch < notches; notch += 1) {
        const bar = document.querySelector(`[${DOM_ATTRIBUTES.titleBar}="${id}"]`);
        if (bar === null) {
          throw new Error('the notes window has no title bar');
        }
        const { x, y } = boxOf(bar);
        await wheeled(navigation, id, x, y, 60);
        const r = floorOf(navigation, id);
        const width = element.getBoundingClientRect().width;
        expect(r, `${String(degrees)}°, notch ${String(notch)}`).toBeGreaterThan(previous.r);
        expect(width).toBeLessThan(previous.width);
        expect(width / own).toBeCloseTo((R / r) * (READING / degrees), 3);
        // A notch moves it by e^(0.0012 × 60) at most: the size follows by as much, no more.
        expect(previous.width / width).toBeLessThanOrEqual(
          Math.exp(ROOM_PACE.floorPerWheel * 60) + 1e-3,
        );
        previous = { r, width };
      }
      // And up brings it back nearer, larger.
      const bar = document.querySelector(`[${DOM_ATTRIBUTES.titleBar}="${id}"]`);
      if (bar === null) {
        throw new Error('the notes window has no title bar');
      }
      const { x, y } = boxOf(bar);
      await wheeled(navigation, id, x, y, -120);
      expect(floorOf(navigation, id)).toBeLessThan(previous.r);
      expect(element.getBoundingClientRect().width).toBeGreaterThan(previous.width);
    }
  }, 60_000);

  it('shows a window by its size on the screen under semantic depth: zooming in on one shown compact or as a label brings it back in full, zooming out reduces it', async () => {
    const { navigation, nodeOf, stand, clear, zoom } = await host(true);
    await clear('Notes', 'Tasks');
    const surfaceOf = (label: string) => {
      const node = nodeOf(label);
      const surface = [...navigation.workspace.getState().surfaces.values()].find(
        (each) => each.ownerNodeId === node.id,
      );
      if (surface === undefined) {
        throw new Error(`the ${label} window has no surface`);
      }
      return surface.id;
    };
    /** What the page shows of a window: its stand-in's representation, or `full` for none. */
    const shown = (label: string): string => {
      const standIn = document.querySelector(
        `[${DOM_ATTRIBUTES.surface}="${surfaceOf(label)}"][${DOM_ATTRIBUTES.representation}]`,
      );
      return standIn?.getAttribute(DOM_ATTRIBUTES.representation) ?? 'full';
    };
    const { full, compact } = navigation.policies.status().features.depth;
    await zoom(READING);
    // At the reading field of view, by distance along the floor: in full nearer than the full
    // band's end, a compact preview between the ends, a label alone past them.
    const between = (full + compact) / 2;
    await stand('Notes', -5, between);
    await stand('Tasks', 5, 3);
    expect([shown('Notes'), shown('Tasks')]).toEqual(['compact', 'full']);
    // Zoomed out until the window in full at 3 out looks as far as the compact one stood: it is
    // reduced to a compact preview, and the compact one to its label alone.
    await zoom((READING * between) / 3);
    expect([shown('Notes'), shown('Tasks')]).toEqual(['label', 'compact']);
    // Back at the reading field of view, each as before.
    await zoom(READING);
    expect([shown('Notes'), shown('Tasks')]).toEqual(['compact', 'full']);
    // A window past the compact band shows its label alone; zoomed in until both look nearer than
    // the full band's end, both are in full again.
    await stand('Tasks', 5, compact + 2);
    expect([shown('Notes'), shown('Tasks')]).toEqual(['compact', 'label']);
    const inward = (READING * full) / (compact + 2) - 1;
    expect(inward).toBeGreaterThanOrEqual(FIELD_OF_VIEW.min);
    await zoom(inward);
    expect([shown('Notes'), shown('Tasks')]).toEqual(['full', 'full']);
  });
});
