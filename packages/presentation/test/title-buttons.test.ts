import { describe, expect, it } from 'vitest';
import type { CardPlace } from '../src/index.js';
import {
  iconDrawingIssue,
  TITLE_BAR_HEIGHT,
  titleButtonsOf,
  titleButtonsWidth,
} from '../src/index.js';

/** A card at (100, 200), 300 by 160 pixels, shown in full at `scale`. */
const card = (scale: number, width = 300): CardPlace => ({
  card: [100, 200, width, 160],
  representation: 'full',
  scale,
});

describe("the buttons on a window's title bar", () => {
  it('stands them side by side at the bar’s right end, squares as high as the bar at the card’s scale', () => {
    expect(titleButtonsOf(card(1), 2)).toEqual([
      [352, 176, 24, 24],
      [376, 176, 24, 24],
    ]);
    // At half the scale the bar and its buttons are half as high, still ending at the card's edge.
    expect(titleButtonsOf(card(0.5), 1)).toEqual([[388, 188, 12, 12]]);
    expect(titleButtonsWidth(card(1), 2)).toBe(2 * TITLE_BAR_HEIGHT);
    expect(titleButtonsOf(card(1), 0)).toEqual([]);
  });

  it('reaches above the bar by a coarse pointer’s reach, as the bar does, and no wider', () => {
    expect(titleButtonsOf(card(1), 1, 20)).toEqual([[376, 156, 24, 44]]);
  });

  it('keeps whole buttons only, the last ones first, on a bar too narrow for them all', () => {
    // 60 pixels hold two 24-pixel buttons: the first of three stands nowhere.
    expect(titleButtonsOf(card(1, 60), 3)).toEqual([null, [112, 176, 24, 24], [136, 176, 24, 24]]);
    expect(titleButtonsWidth(card(1, 60), 3)).toBe(48);
    expect(titleButtonsOf(card(1, 10), 2)).toEqual([null, null]);
  });

  it('gives a window shown by its label alone none, the label standing for the whole window', () => {
    expect(titleButtonsOf({ ...card(1), representation: 'label' }, 2)).toEqual([null, null]);
  });

  it('refuses a count that is not a whole number of buttons', () => {
    expect(() => titleButtonsOf(card(1), -1)).toThrow(RangeError);
    expect(() => titleButtonsOf(card(1), 1.5)).toThrow(/count/);
  });
});

describe('an icon drawn on a title bar', () => {
  it('takes the kit’s shapes on its grid, and refuses a drawing that is not one, naming the field', () => {
    expect(
      iconDrawingIssue([
        { kind: 'path', d: 'M18 6 6 18' },
        { kind: 'line', x1: 6, y1: 6, x2: 18, y2: 18 },
        { kind: 'circle', cx: 12, cy: 12, r: 3 },
        { kind: 'ellipse', cx: 12, cy: 12, rx: 3, ry: 2 },
        { kind: 'rect', x: 3, y: 3, width: 18, height: 18, rx: 2, ry: 2 },
        {
          kind: 'polyline',
          points: [
            [1, 2],
            [3, 4],
          ],
        },
        {
          kind: 'polygon',
          points: [
            [1, 2],
            [3, 4],
            [5, 1],
          ],
        },
      ]),
    ).toBeNull();
    expect(iconDrawingIssue([])).toMatch(/at least one part/);
    expect(iconDrawingIssue([{ kind: 'path', d: ' ' }])).toBe(
      "parts[0].d: a path's data is not blank",
    );
    expect(iconDrawingIssue([{ kind: 'line', x1: 6, y1: 6, x2: Number.NaN, y2: 18 }])).toBe(
      'parts[0].x2: a finite number',
    );
    expect(
      iconDrawingIssue([
        { kind: 'circle', cx: 1, cy: 1, r: 1 },
        { kind: 'circle', cx: 1, cy: 1, r: -1 },
      ]),
    ).toBe('parts[1].r: a size is not below zero');
    expect(iconDrawingIssue([{ kind: 'polyline', points: [[1, 2]] }])).toMatch(
      /^parts\[0\]\.points/,
    );
    expect(iconDrawingIssue([{ kind: 'polygon', points: [[1, 2], [3]] }])).toMatch(
      /^parts\[0\]\.points\[1\]/,
    );
    expect(iconDrawingIssue([{ kind: 'text' }])).toMatch(/^parts\[0\]\.kind/);
  });
});
