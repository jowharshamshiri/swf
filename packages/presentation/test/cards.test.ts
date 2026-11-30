import { describe, expect, it } from 'vitest';
import type { CardReading, Representation } from '../src/index.js';
import {
  apparentDistance,
  CARD_PIXELS_PER_UNIT,
  cardReadingIssue,
  cardScale,
  COMPACT_CARD,
  DEFAULT_READING,
  LABEL_CARD,
  lensZoom,
  windowCard,
} from '../src/index.js';

/** A reading at `fieldOfView` degrees, with a reading distance or none. */
const at = (fieldOfView: number, distance: number | null = null): CardReading => ({
  distance,
  fieldOfView,
});

describe('the cards windows are drawn on', () => {
  it('keeps a card near one size by semantic depth at the reading field of view, distance changing what it shows', () => {
    // In full: 0.91 + (6 − r) × 0.012, kept within 0.75 to 1.08.
    expect(cardScale('full', 6, 360, true, DEFAULT_READING)).toBeCloseTo(0.91, 12);
    expect(cardScale('full', 2, 360, true, DEFAULT_READING)).toBeCloseTo(0.958, 12);
    expect(cardScale('full', 40, 360, true, DEFAULT_READING)).toBe(0.75);
    // At the centre, read as 0.01 units out, the largest a card in full grows.
    expect(cardScale('full', 0, 360, true, DEFAULT_READING)).toBeCloseTo(
      0.91 + (6 - 0.01) * 0.012,
      12,
    );
    expect(cardScale('compact', 8, 85, true, at(85))).toBe(0.9);
    expect(cardScale('label', 12, 85, true, at(85))).toBe(1);
  });

  it('scales a card by its distance at the reading field of view when every window is shown in full', () => {
    // 7.1 / r × 200 / (θref + 50), kept within 0.36 to 1.5.
    expect(cardScale('full', 5, 150, false, at(150))).toBeCloseTo((7.1 / 5) * (200 / 200), 12);
    expect(cardScale('full', 2, 85, false, at(85))).toBe(1.5);
    expect(cardScale('full', 13.5, 360, false, DEFAULT_READING)).toBe(0.36);
  });

  it('zooms every card as a lens does: θref / θ of its size, whatever its distance and representation', () => {
    const fields = [24, 40, 85, 160, 250, 360];
    const representations: readonly Representation[] = ['full', 'compact'];
    for (const reading of [at(85, 3.8), at(160), at(360), at(85)]) {
      for (const semantic of [true, false]) {
        for (const representation of representations) {
          if (!semantic && representation !== 'full') {
            continue;
          }
          for (const r of [2, 3.8, 6, 9, 13.5]) {
            const own = cardScale(representation, r, reading.fieldOfView, semantic, reading);
            for (const fov of fields) {
              // The same factor the spacing of the cards' centres takes: θref / θ.
              expect(cardScale(representation, r, fov, semantic, reading)).toBeCloseTo(
                (own * reading.fieldOfView) / fov,
                12,
              );
            }
          }
        }
      }
    }
    // Narrowing from 160° to 40° magnifies four times, widening from 85° to 340° shrinks to a quarter.
    expect(cardScale('full', 3.8, 40, false, at(160, 3.8))).toBeCloseTo(4, 12);
    expect(cardScale('full', 3.8, 340, false, at(85, 3.8))).toBeCloseTo(0.25, 12);
    expect(lensZoom(40, at(160))).toBe(4);
  });

  it('keeps a label alone at its own size whatever the zoom, so its name stays legible', () => {
    for (const fov of [24, 85, 360]) {
      expect(cardScale('label', 12, fov, true, at(85, 3.8))).toBe(1);
      expect(cardScale('label', 12, fov, true, DEFAULT_READING)).toBe(1);
    }
  });

  it('measures how far a window looks: its distance along the floor as the field of view zooms it', () => {
    expect(apparentDistance(8, 85, at(85))).toBe(8);
    // Zoomed in twice, it looks half as far; zoomed out twice, twice as far.
    expect(apparentDistance(8, 42.5, at(85))).toBe(4);
    expect(apparentDistance(8, 170, at(85))).toBe(16);
    expect(() => apparentDistance(-1, 85, at(85))).toThrow(/finite and zero or more/);
    expect(() => apparentDistance(Number.NaN, 85, at(85))).toThrow(/finite and zero or more/);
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
      reading: DEFAULT_READING,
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
      reading: DEFAULT_READING,
    });
    expect(compact.width).toBeCloseTo(2.2 * 2 * 80 * 0.9 * COMPACT_CARD.width, 9);
    expect(compact.height).toBeCloseTo(1.575 * 80 * 0.9 * COMPACT_CARD.height, 9);
    const label = windowCard({
      bounds: [3, 2],
      worldScale: [1, 1],
      floor: 12,
      representation: 'label',
      fieldOfView: 90,
      semantic: true,
      reading: DEFAULT_READING,
    });
    expect([label.width, label.height]).toEqual([LABEL_CARD.width, LABEL_CARD.height]);
  });

  it("draws a window in full at a host's reading distance R at R / r at the reading field of view: 1 there, continuous and falling all the way across the room at any field of view", () => {
    const R = 3.8;
    for (const reading of [85, 160, 360]) {
      for (const fov of [24, 85, 150, 360]) {
        const zoom = reading / fov;
        for (const semantic of [true, false]) {
          // At the reading distance a card in full is 1:1 at the reading field of view.
          expect(cardScale('full', R, reading, semantic, at(reading, R))).toBe(1);
          expect(cardScale('full', 5, reading, semantic, at(reading, 5))).toBe(1);
          // Either side by perspective, times the zoom: twice as far is half the size.
          for (const r of [2, 3, 4.5, 7.6, 9, 13.5]) {
            expect(cardScale('full', r, fov, semantic, at(reading, R))).toBeCloseTo(
              (R / r) * zoom,
              12,
            );
          }
          // Sampled across the whole room, from its nearest to its farthest place: no step
          // between neighbouring samples bigger than the slope allows, and every farther sample
          // smaller, at this field of view.
          const nearest = 2;
          const farthest = 13.5;
          const samples = 2300;
          const step = (farthest - nearest) / samples;
          let previous = cardScale('full', nearest, fov, semantic, at(reading, R));
          expect(previous).toBeCloseTo(1.9 * zoom, 12);
          for (let i = 1; i <= samples; i += 1) {
            const scale = cardScale('full', nearest + i * step, fov, semantic, at(reading, R));
            expect(scale).toBeLessThan(previous);
            // The steepest the scale falls, at the nearest place, is R / 2² a unit, zoomed.
            expect(previous - scale).toBeLessThanOrEqual((R / nearest ** 2) * zoom * step + 1e-12);
            previous = scale;
          }
          expect(previous).toBeCloseTo((R / farthest) * zoom, 12);
        }
      }
    }
    // A compact preview is drawn at the rules' own size, zoomed; with no reading distance, every
    // card is.
    expect(cardScale('compact', 8, 150, true, at(150, R))).toBe(0.9);
    expect(cardScale('compact', 8, 75, true, at(150, R))).toBeCloseTo(1.8, 12);
    expect(cardScale('full', 3.8, 150, true, at(150))).toBeCloseTo(0.91 + 2.2 * 0.012, 12);
  });

  it('refuses a reading or a field of view that is not one, naming the field', () => {
    for (const wrong of [0, -2, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => cardScale('full', 4, 150, true, at(150, wrong))).toThrow(
        /^distance: a reading distance/,
      );
    }
    for (const wrong of [0, -10, 361, Number.NaN]) {
      expect(cardReadingIssue(at(wrong))).toMatch(/^fieldOfView: a reading field of view/);
      expect(() => cardScale('full', 4, 150, true, at(wrong))).toThrow(/^fieldOfView:/);
      expect(() => cardScale('full', 4, wrong, true, at(150))).toThrow(
        /a view's field of view is a number of degrees in \(0, 360\]/,
      );
    }
    expect(cardReadingIssue(at(85, 3.8))).toBeNull();
    expect(cardReadingIssue(DEFAULT_READING)).toBeNull();
  });

  it('takes a scale given in place of the rules', () => {
    const card = windowCard({
      bounds: [2, 1],
      worldScale: [1, 1],
      floor: 6,
      representation: 'full',
      fieldOfView: 360,
      semantic: true,
      reading: DEFAULT_READING,
      scale: 2.5,
    });
    expect([card.scale, card.width, card.height]).toEqual([2.5, 400, 200]);
  });
});
