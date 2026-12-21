import '@wsb/uikit/styles/uikit.scss';
import type { Navigation } from '@swf/navigation';
import {
  CAMERA_ID,
  DEFAULT_FEATURES,
  FIELD_OF_VIEW,
  VIEWPORT_ID,
  createNavigation,
  createNavigationCommands,
  fieldOfViewOf,
} from '@swf/navigation';
import { KIT_CHROME, kitNavigationIcons, navigationWords } from '@swf/navigation-ui';
import { afterEach, describe, expect, it } from 'vitest';
import { createHostViews, DESK_GROUP_ID, openingCommands } from '../src/content.js';
import { hostMessages } from '../src/messages.js';

/**
 * A host's reading distance, as a host gives it to the navigation: the distance R at which its
 * windows shown in full are drawn at their own size, every other one at R / r as far as it stands.
 * The rules themselves are held to it in the reference application's suites of the card rules,
 * semantic depth and snapping; here, the host's own live content as the page draws it. And the
 * host's own settings of the capabilities, which navigation starts with and puts back.
 */

const roots: HTMLElement[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) {
    root.remove();
  }
});

/** What a host gives the navigation, in an element of the page's own, 800 by 500. */
function hostOptions() {
  return hostPage().options;
}

/** A host page: what it gives the navigation, and its views. */
function hostPage() {
  const root = document.createElement('div');
  root.style.setProperty('width', '800px');
  root.style.setProperty('height', '500px');
  document.body.append(root);
  roots.push(root);
  const views = createHostViews(document);
  return {
    views,
    options: {
      root,
      id: 'reading',
      adapters: views.adapters,
      windows: views.windows,
      backend: 'dom' as const,
      chrome: KIT_CHROME,
      words: navigationWords(hostMessages()),
      icons: kitNavigationIcons(document),
      groupRoot: DESK_GROUP_ID,
    },
  };
}

describe("a host's reading distance", () => {
  it('is the navigation’s as the host gives it with its reading field of view, where the panorama opens, the whole circle and no distance when it gives none, and refused naming the option when it is not one', async () => {
    const given = await createNavigation({
      ...hostOptions(),
      readingDistance: 3.8,
      readingFieldOfView: 85,
    });
    expect(given.reading).toEqual({ distance: 3.8, fieldOfView: 85 });
    expect(fieldOfViewOf(given.view.panorama())).toBe(85);
    await given.dispose();

    const none = await createNavigation(hostOptions());
    expect(none.reading).toEqual({ distance: null, fieldOfView: FIELD_OF_VIEW.max });
    expect(fieldOfViewOf(none.view.panorama())).toBe(FIELD_OF_VIEW.max);
    await none.dispose();

    for (const wrong of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(createNavigation({ ...hostOptions(), readingDistance: wrong })).rejects.toThrow(
        /^readingDistance: /,
      );
    }
    for (const wrong of [FIELD_OF_VIEW.min - 1, FIELD_OF_VIEW.max + 1, Number.NaN]) {
      await expect(
        createNavigation({ ...hostOptions(), readingFieldOfView: wrong }),
      ).rejects.toThrow(/^readingFieldOfView: /);
    }
  });

  it("draws a window's live content at its own CSS pixels at the reading distance, and smaller in proportion farther away, continuously across the room", async () => {
    const { views, options } = hostPage();
    const navigation = await createNavigation({
      ...options,
      readingDistance: 3.8,
      features: { enabled: { depth: false } },
    });
    expect(navigation.workspace.transaction(openingCommands()).status).toBe('committed');
    const node = [...navigation.workspace.getState().nodes.values()].find(
      (each) => each.label === 'Notes',
    );
    if (node === undefined) {
      throw new Error("the host's notes window is not in the room");
    }
    const element = views.element('notes');
    // Straight ahead of a camera facing straight ahead (as the host opens it), r units out along
    // the floor at the camera's height, upright.
    expect(
      navigation.workspace.dispatch({ type: 'camera.patch', id: CAMERA_ID, rotation: [0, 0, 0, 1] })
        .status,
    ).toBe('committed');
    const drawnAt = async (r: number): Promise<number> => {
      const presented = framed(navigation);
      const moved = navigation.workspace.dispatch({
        type: 'node.patch',
        id: node.id,
        transform: { ...node.transform, position: [0, 0, -r], rotation: [0, 0, 0, 1] },
      });
      expect(moved.status).toBe('committed');
      await presented;
      return element.getBoundingClientRect().width;
    };
    // At the reading distance, the content's CSS pixels are the screen's.
    const atReading = await drawnAt(3.8);
    const own = element.offsetWidth;
    expect(own).toBeGreaterThan(0);
    expect(atReading).toBeCloseTo(own, 3);
    // From the room's nearest place to its farthest, in steps of a twentieth of a unit: always
    // smaller farther out, by perspective, with no jump between neighbouring places.
    let previous = Infinity;
    for (let i = 0; i <= 230; i += 1) {
      const r = 2 + i / 20;
      const width = await drawnAt(r);
      expect(width / own, `${r.toFixed(2)} units out`).toBeCloseTo(3.8 / r, 3);
      if (previous !== Infinity) {
        expect(width).toBeLessThan(previous);
        // The steepest the size falls, at the nearest place: R / 2² of the window a unit.
        expect(previous - width).toBeLessThanOrEqual(own * (3.8 / 4) * (1 / 20) + 0.01);
      }
      previous = width;
    }
    // Drawn whole at the far wall: its live content on the page, never a label in its place.
    expect(navigation.root.contains(element)).toBe(true);
    await navigation.dispose();
  });

  it("starts with the host's own settings of the capabilities and puts them back, refusing one it cannot use by its name", async () => {
    const navigation = await createNavigation({
      ...hostOptions(),
      features: { enabled: { depth: false, composition: false } },
    });
    const enabled = () => navigation.policies.status().features.enabled;
    expect(enabled()).toEqual({ ...DEFAULT_FEATURES.enabled, depth: false, composition: false });
    const commands = createNavigationCommands(() => navigation);
    expect(
      await commands.run('swf.feature.set', { feature: 'depth', enabled: true }),
    ).toMatchObject({
      status: 'done',
    });
    expect(enabled().depth).toBe(true);
    // Put back as the host has them, not as the framework's defaults.
    expect(await commands.run('swf.feature.reset', {})).toMatchObject({ status: 'done' });
    expect(enabled()).toEqual({ ...DEFAULT_FEATURES.enabled, depth: false, composition: false });
    await navigation.dispose();

    // A host that gives none starts with the defaults, and is put back to them.
    const plain = await createNavigation(hostOptions());
    expect(plain.policies.status().features).toBe(DEFAULT_FEATURES);
    await plain.dispose();

    await expect(
      createNavigation({ ...hostOptions(), features: { depth: { full: 9, compact: 3 } } }),
    ).rejects.toThrow(/^features\.depth\.compact: /);
    await expect(
      createNavigation({ ...hostOptions(), features: { enabled: { depth: 'no' } } as never }),
    ).rejects.toThrow(/^features\.enabled\.depth: /);
  });
});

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
