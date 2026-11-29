import { describe, expect, it } from 'vitest';
import {
  CARD_PIXELS_PER_UNIT,
  cardScale,
  COMPACT_CARD,
  LABEL_CARD,
  windowCard,
} from '../src/index.js';

describe('the cards windows are drawn on', () => {
  it('keeps a card near one size by semantic depth, distance changing what it shows', () => {
    // In full: 0.91 + (6 − r) × 0.012, kept within 0.75 to 1.08.
    expect(cardScale('full', 6, 360, true, null)).toBeCloseTo(0.91, 12);
    expect(cardScale('full', 2, 360, true, null)).toBeCloseTo(0.958, 12);
    expect(cardScale('full', 40, 360, true, null)).toBe(0.75);
    // At the centre, read as 0.01 units out, the largest a card in full grows.
    expect(cardScale('full', 0, 360, true, null)).toBeCloseTo(0.91 + (6 - 0.01) * 0.012, 12);
    expect(cardScale('compact', 8, 85, true, null)).toBe(0.9);
    expect(cardScale('label', 12, 85, true, null)).toBe(1);
  });

  it('scales a card by its distance and the field of view when every window is shown in full', () => {
    // 7.1 / r × 200 / (fov + 50), kept within 0.36 to 1.5.
    expect(cardScale('full', 5, 150, false, null)).toBeCloseTo((7.1 / 5) * (200 / 200), 12);
    expect(cardScale('full', 2, 85, false, null)).toBe(1.5);
    expect(cardScale('full', 13.5, 360, false, null)).toBe(0.36);
  });

  it('draws a window its own size at 80 pixels a unit, a compact preview and a label smaller', () => {
    expect(CARD_PIXELS_PER_UNIT).toBe(80);
    const full = windowCard({
      bounds: [2.2, 1.575],
      worldScale: [1, 1],
      floor: 6,
      representation: 'full',
      fieldOfView: 360,
      semantic: true,
      readingDistance: null,
    });
    expect(full.width).toBeCloseTo(2.2 * 80 * 0.91, 9);
    expect(full.height).toBeCloseTo(1.575 * 80 * 0.91, 9);
    expect(full.perUnit[0]).toBeCloseTo(80 * 0.91, 9);
    const compact = windowCard({
      bounds: [2.2, 1.575],
      worldScale: [2, 1],
      floor: 8,
      representation: 'compact',
      fieldOfView: 360,
      semantic: true,
      readingDistance: null,
    });
    expect(compact.width).toBeCloseTo(2.2 * 2 * 80 * 0.9 * COMPACT_CARD.width, 9);
    expect(compact.height).toBeCloseTo(1.575 * 80 * 0.9 * COMPACT_CARD.height, 9);
    const label = windowCard({
      bounds: [3, 2],
      worldScale: [1, 1],
      floor: 12,
      representation: 'label',
      fieldOfView: 360,
      semantic: true,
      readingDistance: null,
    });
    expect([label.width, label.height]).toEqual([LABEL_CARD.width, LABEL_CARD.height]);
  });

  it("draws a window in full at a host's reading distance R at R / r: 1 there, continuous and falling all the way across the room", () => {
    const R = 3.8;
    for (const fov of [85, 150, 360]) {
      for (const semantic of [true, false]) {
        // At the reading distance a card in full is 1:1, at any field of view.
        expect(cardScale('full', R, fov, semantic, R)).toBe(1);
        expect(cardScale('full', 5, fov, semantic, 5)).toBe(1);
        // Either side by perspective alone: twice as far is half the size, nearer is larger.
        for (const r of [2, 3, 4.5, 7.6, 9, 13.5]) {
          expect(cardScale('full', r, fov, semantic, R)).toBeCloseTo(R / r, 12);
        }
        // Sampled across the whole room, from its nearest to its farthest place: no step between
        // neighbouring samples bigger than the slope allows, and every farther sample smaller.
        const nearest = 2;
        const farthest = 13.5;
        const samples = 2300;
        const step = (farthest - nearest) / samples;
        let previous = cardScale('full', nearest, fov, semantic, R);
        expect(previous).toBeCloseTo(1.9, 12);
        for (let i = 1; i <= samples; i += 1) {
          const scale = cardScale('full', nearest + i * step, fov, semantic, R);
          expect(scale).toBeLessThan(previous);
          // The steepest the scale falls, at the nearest place, is R / 2² a unit.
          expect(previous - scale).toBeLessThanOrEqual((R / nearest ** 2) * step + 1e-12);
          previous = scale;
        }
        expect(previous).toBeCloseTo(R / farthest, 12);
      }
    }
    // A compact preview and a label are drawn at the rules' own size; with none, every card is.
    expect(cardScale('compact', 8, 150, true, R)).toBe(0.9);
    expect(cardScale('label', 12, 150, true, R)).toBe(1);
    expect(cardScale('full', 3.8, 150, true, null)).toBeCloseTo(0.91 + 2.2 * 0.012, 12);
    for (const wrong of [0, -2, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => cardScale('full', 4, 150, true, wrong)).toThrow(/reading distance/);
    }
  });

  it('takes a scale given in place of the rules', () => {
    const card = windowCard({
      bounds: [2, 1],
      worldScale: [1, 1],
      floor: 6,
      representation: 'full',
      fieldOfView: 360,
      semantic: true,
      readingDistance: null,
      scale: 2.5,
    });
    expect([card.scale, card.width, card.height]).toEqual([2.5, 400, 200]);
  });
});
