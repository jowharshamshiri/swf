import {
  TITLE_BAR_HEIGHT,
  TITLE_BAR_LEAST_SCALE,
  titleBarLook,
  viewGeometryOf,
} from '@swf/presentation';
import { projectorOf, torus } from '@swf/projections';
import { afterEach, describe, expect, it } from 'vitest';
import { DOM_ATTRIBUTES } from '../../src/index.js';
import type { Stage, View } from './fixture.js';
import { stage } from './fixture.js';

let current: Stage | null = null;
afterEach(async () => {
  await current?.dispose();
  current = null;
});

type Part = 'bar' | 'content' | 'card' | 'margin';

/** Where each part of a window is found on the page. */
const PARTS: Readonly<Record<Exclude<Part, 'margin'>, (nodeId: string) => string>> = {
  bar: (nodeId) => `[${DOM_ATTRIBUTES.titleBar}="${nodeId}"]`,
  content: (nodeId) => `[data-test-content="key-${nodeId}"]`,
  card: (nodeId) => `[${DOM_ATTRIBUTES.layer}="ground"][${DOM_ATTRIBUTES.node}="${nodeId}"]`,
};

/**
 * The pairs of parts checked, a nearer window's first: its title bar and content over the other's,
 * then its card (the whole of it under its title bar) over each, and the margin of its card above
 * its content, where the card shows none of it.
 */
const PAIRS: readonly (readonly [Part, Part])[] = [
  ['bar', 'bar'],
  ['bar', 'content'],
  ['content', 'bar'],
  ['content', 'content'],
  ['card', 'bar'],
  ['card', 'content'],
  ['card', 'card'],
  ['bar', 'card'],
  ['margin', 'bar'],
  ['margin', 'content'],
];

/** A window's title bar, live content, card, or its card's margin above its content, on the page. */
function partOf(view: View, nodeId: string, part: Part): DOMRect {
  if (part === 'margin') {
    const card = partOf(view, nodeId, 'card');
    const content = partOf(view, nodeId, 'content');
    return new DOMRect(card.left, card.top, card.width, content.top - card.top);
  }
  const element = view.root.querySelector<HTMLElement>(PARTS[part](nodeId));
  if (element === null) {
    throw new Error(`window "${nodeId}" has no ${part} on the page`);
  }
  return element.getBoundingClientRect();
}

/** The middle of where two rectangles overlap, or null where they do not. */
function overlap(a: DOMRect, b: DOMRect): [number, number] | null {
  const left = Math.max(a.left, b.left);
  const right = Math.min(a.right, b.right);
  const top = Math.max(a.top, b.top);
  const bottom = Math.min(a.bottom, b.bottom);
  return right - left >= 4 && bottom - top >= 4 ? [(left + right) / 2, (top + bottom) / 2] : null;
}

/** Which window the page's own hit-testing finds at a point of the page, by any part of it. */
function windowAt(x: number, y: number): string | null {
  const element = document.elementFromPoint(x, y);
  const content = element?.closest('[data-test-content]')?.getAttribute('data-test-content');
  if (content !== null && content !== undefined) {
    return content.replace(/^key-/, '');
  }
  return element?.closest(`[${DOM_ATTRIBUTES.node}]`)?.getAttribute(DOM_ATTRIBUTES.node) ?? null;
}

/**
 * At every point where a part of one window (its title bar, its content or its card) overlaps a
 * part of the other, the page finds `nearer`; returns the overlaps it checked, as `<farther part>
 * under <nearer part>`.
 */
function nearerEverywhere(view: View, nearer: string, farther: string): string[] {
  const checked: string[] = [];
  for (const [near, far] of PAIRS) {
    const at = overlap(partOf(view, nearer, near), partOf(view, farther, far));
    if (at === null) {
      continue;
    }
    checked.push(`${far} under ${near}`);
    expect(windowAt(...at), `${farther}'s ${far} under ${nearer}'s ${near}`).toBe(nearer);
  }
  return checked;
}

/** The scale each window's title bar is drawn at in the view (`titleBarLook`), as its card is projected. */
function barScaleOf(s: Stage, nodeId: string): number {
  const state = s.ws.getState();
  const own = projectorOf(torus)
    .project(state, viewGeometryOf(state, 'v'), (id) => s.ws.surfaceGeometry(id), null)
    .find((f) => f.nativeOwner && state.surfaces.get(f.surfaceId)?.ownerNodeId === nodeId);
  if (own === undefined) {
    throw new Error(`window ${nodeId} has no card`);
  }
  return titleBarLook(own).scale;
}

describe('every part of a window at its depth (FR-102, ARCH-013)', () => {
  it('draws a nearer window over the whole of a farther one, title bar included, and swaps them when the farther comes nearer', async () => {
    // A farther window whose title bar and content lie under a nearer window's content.
    current = await stage([
      { id: 'near', heading: 0, distance: 3, label: 'Near' },
      { id: 'far', heading: 0.15, distance: 5, y: -0.6, size: [3, 1.2], label: 'Far' },
    ]);
    const s = current;
    const view = s.views.get('v');
    if (view === undefined) {
      throw new Error('no view');
    }
    expect(nearerEverywhere(view, 'near', 'far')).toEqual(
      expect.arrayContaining(['bar under content', 'content under content']),
    );
    // Each bar is drawn at its scale, as the page lays it out (to a 64th of a pixel): its card's,
    // or its least for the farther window's card, drawn smaller than that; so the farther's is the
    // smaller still, and no smaller than its least.
    for (const nodeId of ['near', 'far']) {
      expect(partOf(view, nodeId, 'bar').height).toBeCloseTo(
        TITLE_BAR_HEIGHT * barScaleOf(s, nodeId),
        1,
      );
    }
    expect(barScaleOf(s, 'far')).toBe(TITLE_BAR_LEAST_SCALE);
    expect(partOf(view, 'far', 'bar').height).toBeLessThan(partOf(view, 'near', 'bar').height);

    // The farther window brought nearer than the other, and 0.275 units lower (22 px, at the view's
    // 80 px a unit): now it covers the other, bar and all, its card's margin over the other's
    // content.
    s.ws.dispatch({
      type: 'node.patch',
      id: 'far',
      transform: {
        position: [2 * Math.sin(0.15), -0.275, -2 * Math.cos(0.15)],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    });
    await view.update();
    expect(nearerEverywhere(view, 'far', 'near')).toEqual(
      expect.arrayContaining(['bar under bar', 'content under content', 'content under margin']),
    );
    expect(partOf(view, 'far', 'bar').height).toBeGreaterThan(partOf(view, 'near', 'bar').height);
  });
});
