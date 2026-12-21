import type { NodeRecord } from '@swf/core';
import type { Navigation } from '@swf/navigation';
import { CAMERA_ID, VIEWPORT_ID, createNavigation } from '@swf/navigation';
import type { SurfaceAdapter, SurfaceCapabilities } from '@swf/surfaces';
import { ADAPTER_API_VERSION } from '@swf/surfaces';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * The view navigation keeps in a host's element is exactly as large as the element, so the scene
 * never reaches past it: in a container that scrolls, as a host's page puts it, the container
 * never gains scrollbars from the scene's own size, and the view holds still.
 *
 * The element here is as a scrolling container fills it (a box that scrolls, a sizer filling it, and
 * the element filling the sizer), at a size half a pixel past a whole one: a view rounded to whole
 * pixels was laid out half a pixel past the element, which the container counted as overflow; its
 * scrollbars came, the element shrank by their width, the view was laid out smaller, the overflow
 * and the scrollbars went, and the view grew back, flipping between the two sizes every frame. It
 * shows where the browser draws scrollbars that take room and lays out a device's pixels, as a
 * Chromium the scaled instance starts does (`--force-device-scale-factor=2`, scrollbars shown).
 */

const CAPABILITIES: SurfaceCapabilities = Object.freeze({
  attachStrategy: 'native-dom',
  nativeInteraction: 'full',
  uvAddressing: true,
  transformFidelity: 'approximate',
  transparency: false,
  clipping: true,
  cursorMapping: true,
  resize: 'spatial',
  viewportSharing: 'shared',
  safeDetach: true,
  rebinding: true,
  placeholder: false,
  snapshotHooks: false,
  takeover: true,
});

/** An adapter that knows no document: the view holds windows alone. */
const NOTHING: SurfaceAdapter<never> = {
  id: 'host.nothing/1',
  apiVersion: ADAPTER_API_VERSION,
  declaredCapabilities: CAPABILITIES,
  resolve: () => Promise.resolve(null),
  capabilities: () => CAPABILITIES,
  attach: () => undefined,
  update: () => undefined,
  detach: () => undefined,
};

const started: { navigation: Navigation; box: HTMLElement }[] = [];

afterEach(async () => {
  for (const { navigation, box } of started.splice(0)) {
    await navigation.dispose();
    box.remove();
  }
});

const frame = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      resolve();
    });
  });

/**
 * Navigation started in an element that fills a box that scrolls, `width` × `height` CSS pixels,
 * with one window ahead of the camera.
 */
async function startIn(
  width: number,
  height: number,
): Promise<{ navigation: Navigation; box: HTMLElement; element: HTMLElement }> {
  const box = document.createElement('div');
  box.style.cssText = `position: absolute; left: 0; top: 0; width: ${String(width)}px; height: ${String(height)}px; overflow: auto;`;
  const sizer = document.createElement('div');
  sizer.style.cssText = 'position: relative; width: 100%; height: 100%;';
  const element = document.createElement('div');
  element.style.cssText = 'position: absolute; inset: 0;';
  sizer.append(element);
  box.append(sizer);
  document.body.append(box);
  const navigation = await createNavigation({
    root: element,
    id: 'view-size',
    adapters: [NOTHING],
    groupRoot: null,
    windows: {
      partOfKey: 'host.partOf',
      searchKeys: [],
      category: () => null,
      titleBar: () => null,
      arrangeKey: (node: NodeRecord) => node.id,
      newWindowFor: () => ({ tags: [], metadata: {} }),
    },
    backend: 'dom',
    chrome: {
      frame: '--frame',
      selected: '--selected',
      focused: '--focused',
      text: '--text',
      ground: '--ground',
      waiting: '--waiting',
      alert: '--alert',
    },
    words: {
      role: 'workspace',
      label: 'The workspace',
      keys: 'Arrows turn the view',
      close: 'Remove from the workspace',
      focus: 'Focus',
      leaveFocus: 'Back to the room',
      next: 'Next window',
      previous: 'Previous window',
      standIn: (reason) => `Not shown: ${reason}`,
    },
    icons: {
      close: [
        { kind: 'path', d: 'M18 6 6 18' },
        { kind: 'path', d: 'm6 6 12 12' },
      ],
      focus: [{ kind: 'path', d: 'M4 4h16v16H4z' }],
      leaveFocus: [{ kind: 'path', d: 'M8 8h8v8H8z' }],
      next: [{ kind: 'path', d: 'm9 6 6 6-6 6' }],
      previous: [{ kind: 'path', d: 'm15 6-6 6 6 6' }],
    },
  });
  started.push({ navigation, box });
  const opened = navigation.workspace.transaction(
    [
      {
        type: 'node.create',
        node: {
          id: 'ahead',
          kind: 'window',
          label: 'Ahead',
          bounds: [1.6, 0.9, 0.01],
          transform: { position: [0, 0, -3], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
        },
      },
    ],
    { source: 'system' },
  );
  expect(opened.status).toBe('committed');
  return { navigation, box, element };
}

/** What the view is at one frame: its size, the camera's pose, and the room the box gives it. */
function reading(navigation: Navigation, box: HTMLElement): string {
  const state = navigation.workspace.getState();
  const size = state.viewports.get(VIEWPORT_ID)?.size;
  const camera = state.cameras.get(CAMERA_ID);
  if (size === undefined || camera === undefined) {
    throw new Error('navigation has no viewport or camera');
  }
  return JSON.stringify({
    size: [size.width, size.height],
    position: camera.position,
    rotation: camera.rotation,
    room: [box.clientWidth, box.clientHeight],
  });
}

describe('the view in a container that scrolls', () => {
  it('at a size half a pixel past a whole one, the view is exactly its element and holds still: no scrollbars come, and its size and the camera stay the same from frame to frame', async () => {
    const { navigation, box, element } = await startIn(640.5, 360.5);
    for (let i = 0; i < 5; i++) {
      await frame();
    }
    const readings = new Set<string>();
    for (let i = 0; i < 40; i++) {
      await frame();
      readings.add(reading(navigation, box));
    }
    expect([...readings], 'one state, frame after frame').toHaveLength(1);
    const placed = element.getBoundingClientRect();
    const size = navigation.workspace.getState().viewports.get(VIEWPORT_ID)?.size;
    expect(size?.width).toBe(placed.width);
    expect(size?.height).toBe(placed.height);
    // The scene's own element ends where the host's does.
    const scene = element.querySelector<HTMLElement>('[data-swf-viewport]');
    if (scene === null) {
      throw new Error('the view presents no scene');
    }
    const drawn = scene.getBoundingClientRect();
    expect(drawn.right).toBeLessThanOrEqual(placed.right);
    expect(drawn.bottom).toBeLessThanOrEqual(placed.bottom);
    // Nothing scrolls: the box's room is its whole size.
    expect(box.scrollWidth).toBe(box.clientWidth);
    expect(box.scrollHeight).toBe(box.clientHeight);
  });
});
