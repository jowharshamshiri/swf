import '@wsb/uikit/styles/uikit.scss';
import { createNavigation } from '@swf/navigation';
import { KIT_CHROME, navigationWords } from '@swf/navigation-ui';
import { afterEach, describe, expect, it } from 'vitest';
import { createHostViews } from '../src/content.js';
import { hostMessages } from '../src/messages.js';

/**
 * A host's reading distance, as a host gives it to the navigation: the distance at which its
 * windows shown in full are drawn at their own size. The drawing itself is held to it in the
 * reference application's suites of the card rules, semantic depth and snapping.
 */

const roots: HTMLElement[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) {
    root.remove();
  }
});

/** What a host gives the navigation, in an element of the page's own, 800 by 500. */
function hostOptions() {
  const root = document.createElement('div');
  root.style.setProperty('width', '800px');
  root.style.setProperty('height', '500px');
  document.body.append(root);
  roots.push(root);
  const views = createHostViews(document);
  return {
    root,
    id: 'reading',
    adapters: views.adapters,
    windows: views.windows,
    backend: 'dom' as const,
    chrome: KIT_CHROME,
    words: navigationWords(hostMessages()),
  };
}

describe("a host's reading distance", () => {
  it('is the navigation’s as the host gives it, none when it gives none, and refused naming the option when it is not a distance', async () => {
    const given = await createNavigation({ ...hostOptions(), readingDistance: 3.8 });
    expect(given.readingDistance).toBe(3.8);
    await given.dispose();

    const none = await createNavigation(hostOptions());
    expect(none.readingDistance).toBeNull();
    await none.dispose();

    for (const wrong of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(createNavigation({ ...hostOptions(), readingDistance: wrong })).rejects.toThrow(
        /^readingDistance: /,
      );
    }
  });
});
