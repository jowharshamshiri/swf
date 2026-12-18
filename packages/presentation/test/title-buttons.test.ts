import { describe, expect, it } from 'vitest';
import type { CardPlace } from '../src/index.js';
import {
  iconDrawingIssue,
  outlineOf,
  TITLE_BAR_HEIGHT,
  TITLE_BAR_LEAST_SCALE,
  TITLE_BAR_MARGIN,
  TITLE_BAR_MOST_COVER,
  TITLE_BAR_TEXT,
  TITLE_NAME_LEAST,
  titleBarLook,
  titleBarOf,
  TITLE_BUTTON_COUNT,
  TITLE_BUTTON_HOVER,
  TITLE_BUTTON_PRESSED,
  TITLE_BUTTON_PRESSED_STROKE,
  TITLE_BUTTON_TONES,
  titleButtonBadgeIssue,
  titleButtonCountOf,
  titleButtonCountText,
  titleButtonPressedIssue,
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
    // Nearly as near, the bar and its buttons are as high as the card's scale draws them.
    expect(titleButtonsOf(card(0.9375), 1)).toEqual([[377.5, 177.5, 22.5, 22.5]]);
    // At half the scale they keep the bar's least size, 22 pixels, the bar's top where the card's
    // scale puts it, still ending at the card's edge.
    expect(titleButtonsOf(card(0.5), 1)).toEqual([[378, 188, 22, 22]]);
    expect(titleButtonsWidth(card(1), 2)).toBe(2 * TITLE_BAR_HEIGHT);
    expect(titleButtonsOf(card(1), 0)).toEqual([]);
  });

  it('reaches above the bar by a coarse pointer’s reach, as the bar does, and no wider', () => {
    expect(titleButtonsOf(card(1), 1, 20)).toEqual([[376, 156, 24, 44]]);
  });

  it('gives way in one order as the window narrows: the name to its least, then the first buttons, then the name, then the last button', () => {
    // The name's least, with its margins: 64 pixels at scale 1. Three buttons of 24 stand beside
    // it on a bar 136 wide; one pixel less, and the first of them goes.
    const least = TITLE_NAME_LEAST + 2 * TITLE_BAR_MARGIN;
    expect(least).toBe(64);
    const kept = (width: number) =>
      titleButtonsOf(card(1, width), 3)
        .map((place) => (place === null ? 0 : 1))
        .join('');
    expect(kept(136)).toBe('111');
    expect(kept(135)).toBe('011');
    expect(kept(112)).toBe('011');
    expect(kept(111)).toBe('001');
    // Then the name keeps what is left beside the last button, the close, down to nothing; the
    // close stands while the bar holds it whole.
    expect(kept(60)).toBe('001');
    expect(kept(24)).toBe('001');
    expect(kept(23)).toBe('000');
    expect(titleButtonsOf(card(1, 111), 3)).toEqual([null, null, [187, 176, 24, 24]]);
    expect(titleButtonsWidth(card(1, 60), 3)).toBe(24);
    // On a bar kept at its least size, the same order at that size.
    const side = TITLE_BAR_HEIGHT * TITLE_BAR_LEAST_SCALE;
    const room = least * TITLE_BAR_LEAST_SCALE;
    const far = (width: number) =>
      titleButtonsOf(card(0.5, width), 2)
        .map((place) => (place === null ? 0 : 1))
        .join('');
    expect(far(Math.ceil(room + 2 * side))).toBe('11');
    expect(far(Math.floor(room + 2 * side) - 1)).toBe('01');
    expect(far(Math.ceil(side))).toBe('01');
    expect(far(Math.floor(side) - 1)).toBe('00');
  });

  it('gives a window shown by its label alone none, the label standing for the whole window', () => {
    expect(titleButtonsOf({ ...card(1), representation: 'label' }, 2)).toEqual([null, null]);
  });

  it('gives a bar drawn bare none: a window too small to hold its bar at its least size', () => {
    // A card 40 pixels high at scale 0.1: its outline, 42.4 high, cannot hold a bar of 22 over no
    // more than half of it.
    const small: CardPlace = { card: [0, 100, 300, 40], representation: 'full', scale: 0.1 };
    expect(titleBarLook(small)).toEqual({ scale: 0.1, legible: false });
    expect(titleButtonsOf(small, 2)).toEqual([null, null]);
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

describe("a window's title bar on screen", () => {
  /** A window 8 by 5.5 units, as wsb opens one, its card drawn at `scale`. */
  const window = (scale: number, representation: CardPlace['representation'] = 'full') =>
    ({
      card: [50, 300, 640 * scale, 440 * scale],
      representation,
      scale,
    }) satisfies CardPlace;

  it('declares its least size: its name 11 pixels, the bar and its buttons 22, at most half the window', () => {
    expect(TITLE_BAR_TEXT * TITLE_BAR_LEAST_SCALE).toBeCloseTo(11, 9);
    expect(TITLE_BAR_HEIGHT * TITLE_BAR_LEAST_SCALE).toBeCloseTo(22, 9);
    expect(TITLE_BAR_MOST_COVER).toBe(1 / 2);
  });

  it('never draws its bar, its name or its buttons smaller than that, however small its card, or draws them not at all', () => {
    for (let scale = 1.5; scale > 0.01; scale *= 0.9) {
      for (const representation of ['full', 'compact'] as const) {
        const place = window(scale, representation);
        const look = titleBarLook(place);
        const bar = titleBarOf(place);
        const buttons = titleButtonsOf(place, 2);
        const at = `a card of scale ${String(scale)}, ${representation}`;
        if (look.legible) {
          expect(TITLE_BAR_TEXT * look.scale, at).toBeGreaterThanOrEqual(11 - 1e-9);
          expect(bar[3], at).toBeGreaterThanOrEqual(22 - 1e-9);
          for (const button of buttons) {
            if (button !== null) {
              expect(Math.min(button[2], button[3]), at).toBeGreaterThanOrEqual(22 - 1e-9);
            }
          }
          // It lies within the window's outline, covering no more than half of it.
          const outline = outlineOf(place);
          expect(bar[1], at).toBeCloseTo(outline[1], 9);
          expect(bar[3], at).toBeLessThanOrEqual(outline[3] * TITLE_BAR_MOST_COVER + 1e-9);
        } else {
          expect(buttons, at).toEqual([null, null]);
          expect(bar[3], at).toBeCloseTo(TITLE_BAR_HEIGHT * scale, 9);
        }
      }
    }
  });

  it('draws a near window’s bar as before: at its card’s scale, over no part of the card', () => {
    for (const scale of [TITLE_BAR_LEAST_SCALE, 0.95, 1, 1.25, 1.5]) {
      const place = window(scale);
      expect(titleBarLook(place)).toEqual({ scale, legible: true });
      const [x, y, w] = place.card;
      expect(titleBarOf(place)).toEqual([x, y - 24 * scale, w, 24 * scale]);
      expect(titleBarOf(place, 20)).toEqual([x, y - 24 * scale - 20, w, 24 * scale + 20]);
    }
  });

  it('keeps a window shown by its label alone as its label, at its own scale', () => {
    const place = window(0.2, 'label');
    expect(titleBarLook(place)).toEqual({ scale: 0.2, legible: true });
    expect(titleBarOf(place)).toEqual(place.card);
  });
});

describe("a title bar's button's badge", () => {
  it('is a whole count of at least one and a tone of the bar’s name’s ink or an attention mark’s, refused naming the field', () => {
    expect(TITLE_BUTTON_TONES).toEqual(['neutral', 'waiting', 'alert']);
    for (const tone of TITLE_BUTTON_TONES) {
      expect(titleButtonBadgeIssue({ count: 1, tone })).toBeNull();
    }
    expect(titleButtonBadgeIssue(null)).toBe('badge: a count and a tone');
    expect(titleButtonBadgeIssue({ count: 0, tone: 'alert' })).toBe(
      'badge.count: a whole number, at least 1 (got 0)',
    );
    expect(titleButtonBadgeIssue({ count: 1.5, tone: 'alert' })).toBe(
      'badge.count: a whole number, at least 1 (got 1.5)',
    );
    expect(titleButtonBadgeIssue({ count: 2, tone: 'urgent' })).toBe(
      'badge.tone: one of neutral, waiting, alert (got "urgent")',
    );
  });

  it('counts two or more in figures, and past 99 as 99+; one is shown by its tone alone', () => {
    expect(titleButtonCountText(1)).toBeNull();
    expect(titleButtonCountText(2)).toBe('2');
    expect(titleButtonCountText(99)).toBe('99');
    expect(titleButtonCountText(100)).toBe('99+');
    expect(() => titleButtonCountText(0)).toThrow(RangeError);
  });

  it('writes its count in a pill at the button’s top right corner, as wide as its figures and never narrower than high, at the bar’s scale', () => {
    const [spot] = titleButtonsOf(card(1), 1);
    if (spot === undefined || spot === null) {
      throw new Error('a card of 300 pixels stands its one button');
    }
    expect(spot).toEqual([376, 176, 24, 24]);
    // One figure, 5 pixels wide: a round dot as high as the pill, its right edge the button's.
    expect(titleButtonCountOf(spot, 1, 5)).toEqual([388, 176, 12, 12]);
    // Three figures, 15 pixels wide, with their margins.
    expect(titleButtonCountOf(spot, 1, 15)).toEqual([400 - 21, 176, 21, 12]);
    // At twice the scale, twice as large, still at the corner.
    expect(titleButtonCountOf([352, 152, 48, 48], 2, 5)).toEqual([
      400 - 2 * TITLE_BUTTON_COUNT.height,
      152,
      24,
      24,
    ]);
    expect(() => titleButtonCountOf(spot, 0, 5)).toThrow(RangeError);
    expect(() => titleButtonCountOf(spot, 1, -1)).toThrow(RangeError);
  });
});

describe("a title bar's toggle", () => {
  it('is on or off, and anything else is refused naming the field', () => {
    expect(titleButtonPressedIssue(true)).toBeNull();
    expect(titleButtonPressedIssue(false)).toBeNull();
    expect(titleButtonPressedIssue('yes')).toBe('pressed: true or false (got "yes")');
    expect(titleButtonPressedIssue(1)).toBe('pressed: true or false (got 1)');
    expect(titleButtonPressedIssue(null)).toBe('pressed: true or false (got null)');
  });

  it('is grounded more strongly while on than a hovered button is, so the two never read alike', () => {
    expect(TITLE_BUTTON_PRESSED).toBeGreaterThan(TITLE_BUTTON_HOVER);
    expect(TITLE_BUTTON_PRESSED + TITLE_BUTTON_HOVER).toBeLessThan(1);
    expect(TITLE_BUTTON_PRESSED_STROKE).toBeGreaterThan(0);
  });
});
