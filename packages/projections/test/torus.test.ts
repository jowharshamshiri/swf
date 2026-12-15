import type { Vec3 } from '@swf/math';
import { quatFromAxisAngle } from '@swf/math';
import { models } from '@swf/models';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { cameraRotation, DEFAULT_TORUS_CONFIG, torus, torusAt, torusUnit } from '../src/index.js';
import { H, READING, setup, W, WORLD, WORLD_WIDTH } from './fixtures.js';

/** An offset `rise` above the camera, `distance` out at `longitude` radians to its right. */
function offset(longitude: number, rise: number, distance = 5): Vec3 {
  return [distance * Math.sin(longitude), rise, -distance * Math.cos(longitude)];
}

const turn = 2 * Math.PI;

describe('torus configuration', () => {
  it('defaults to the whole circle across', () => {
    expect(DEFAULT_TORUS_CONFIG).toEqual({ horizontal: 360 });
    expect(torus.configIssue(DEFAULT_TORUS_CONFIG)).toBeNull();
  });

  it('accepts exactly the angles in (0, 360], naming the setting at fault', () => {
    expect(torus.configIssue({ horizontal: 24 })).toBeNull();
    expect(torus.configIssue({ horizontal: 0 })).toMatch(/horizontal must be/);
    expect(torus.configIssue({ horizontal: 361 })).toMatch(/horizontal must be/);
    expect(torus.configIssue({ horizontal: Number.NaN })).toMatch(/horizontal must be/);
    expect(torus.configIssue({ horizontal: 90, vertical: 60 })).toMatch(
      /vertical is not a setting/,
    );
    expect(torus.configIssue(null)).toMatch(/must be an object/);
    expect(() => torus.create({ horizontal: 400 })).toThrow(RangeError);
  });
});

describe('the torus panorama', () => {
  it('spans the world’s width a turn and its height down, a world unit the same both ways', () => {
    const { projection, view } = setup();
    expect(projection.periods(view)).toEqual({ across: W, down: H, heightScale: H / WORLD });
    expect(projection.describeDomain().fieldOfView).toBe(turn);
    fc.assert(
      fc.property(
        fc.double({ min: 1, max: 640, noNaN: true }),
        fc.double({ min: 1, max: 320, noNaN: true }),
        fc.double({ min: 10, max: 360, noNaN: true }),
        (width, height, horizontal) => {
          const sized = setup({ config: { horizontal }, worldWidth: width, worldHeight: height });
          const periods = sized.projection.periods(sized.view);
          const unit = torusUnit(horizontal, READING);
          expect(periods.heightScale).toBeCloseTo(unit, 9);
          expect(periods.across).toBeCloseTo(width * unit, 6);
          expect(periods.down).toBeCloseTo(height * unit, 6);
        },
      ),
    );
  });

  it('draws a wider world with more of a turn’s pixels, the same view showing less of it', () => {
    const narrow = setup();
    const wide = setup({ worldWidth: 2 * WORLD_WIDTH });
    const d = offset(Math.PI / 4, 0);
    // An eighth of a turn right: a tenth of the narrow world's view from the middle, a fifth of the wide one's.
    expect(narrow.projection.placeOffset(d, narrow.view)[0]).toBeCloseTo(W / 2 + W / 8, 9);
    expect(wide.projection.placeOffset(d, wide.view)[0]).toBeCloseTo(W / 2 + W / 4, 9);
    // Heights are drawn as before: a unit is a unit.
    const up = offset(0, 1.5);
    expect(wide.projection.placeOffset(up, wide.view)[1]).toBeCloseTo(
      narrow.projection.placeOffset(up, narrow.view)[1],
      9,
    );
  });

  it('tiles a world smaller than the view, each place drawn once a turn across', () => {
    const { projection, view } = setup({ worldWidth: WORLD_WIDTH / 4 });
    const images = projection.projectOffset(offset(0, 0), view).images.map(([x]) => x);
    expect([...new Set(images)].sort((p, q) => p - q)).toEqual([0, 200, 400, 600, 800]);
  });

  it('reads cards at the host’s reading: a unit is 80 pixels there, whatever the reading', () => {
    for (const reading of [45, 90, 360]) {
      const at = torusAt(reading).create({ horizontal: reading });
      const { view } = setup({ config: { horizontal: reading } });
      expect(at.periods(view).heightScale).toBeCloseTo(80, 9);
    }
    expect(() => torusAt(0)).toThrow(RangeError);
    expect(() => torusAt(361)).toThrow(RangeError);
  });

  it('shows the same share of the world down as of the turn across', () => {
    fc.assert(
      fc.property(fc.double({ min: 10, max: 359, noNaN: true }), (horizontal) => {
        const { projection, view } = setup({ config: { horizontal } });
        const periods = projection.periods(view);
        expect(W / periods.across).toBeCloseTo(horizontal / 360, 12);
        expect(H / periods.down).toBeCloseTo(horizontal / 360, 12);
        expect(periods.heightScale * WORLD).toBeCloseTo(periods.down, 9);
      }),
    );
  });

  it('places headings across and heights down, evenly, the camera’s own in the middle', () => {
    const { projection, view } = setup();
    const scale = H / WORLD;
    expect(projection.placeOffset(offset(0, 0), view)).toEqual([W / 2, H / 2]);
    expect(projection.placeOffset(offset(Math.PI / 2, 0), view)[0]).toBeCloseTo((3 * W) / 4, 9);
    expect(projection.placeOffset(offset(-Math.PI / 2, 0), view)[0]).toBeCloseTo(W / 4, 9);
    for (const rise of [-2.25, -1.5, 0.25, 1, 2.4]) {
      const [, y] = projection.placeOffset(offset(0.3, rise), view);
      expect(y).toBeCloseTo(H / 2 - rise * scale, 9);
    }
    // Rows are linear in height, whatever the distance: no latitude.
    for (const distance of [2, 5, 13]) {
      expect(projection.placeOffset(offset(0, 1.5, distance), view)[1]).toBeCloseTo(
        H / 2 - 1.5 * scale,
        9,
      );
    }
  });

  it('wraps a height by the world’s: a place half the world up or more is drawn below', () => {
    const { projection, view } = setup();
    fc.assert(
      fc.property(
        fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
        fc.double({ min: -3 * WORLD, max: 3 * WORLD, noNaN: true }),
        fc.integer({ min: -3, max: 3 }),
        (longitude, rise, k) => {
          const a = projection.placeOffset(offset(longitude, rise), view);
          const b = projection.placeOffset(offset(longitude, rise + k * WORLD), view);
          expect(b[0]).toBeCloseTo(a[0], 9);
          expect(b[1]).toBeCloseTo(a[1], 6);
          expect(a[1]).toBeGreaterThan(-1e-9);
          expect(a[1]).toBeLessThanOrEqual(H + 1e-9);
        },
      ),
    );
    // Just past the top of the world comes in at the bottom of the view.
    const [, top] = projection.placeOffset(offset(0, WORLD / 2 - 0.125), view);
    const [, under] = projection.placeOffset(offset(0, WORLD / 2 + 0.125), view);
    expect(top).toBeCloseTo(10, 9);
    expect(under).toBeCloseTo(H - 10, 9);
  });

  it('gives a place on the world’s seam an image at the top and the bottom, as one behind gets both sides', () => {
    const { projection, view } = setup();
    const onSeam = projection.projectOffset(offset(0, -WORLD / 2), view);
    expect(onSeam.images.map(([, y]) => y).sort((p, q) => p - q)).toEqual([0, H]);
    const behind = projection.projectOffset(offset(Math.PI, 0), view);
    expect(behind.behind).toBe(true);
    expect(behind.images.map(([x]) => x).sort((p, q) => p - q)).toEqual([0, W]);
    const corner = projection.projectOffset(offset(Math.PI, -WORLD / 2), view);
    expect(corner.images).toHaveLength(4);
  });

  it('moves the image with the camera’s height, a world’s height round to the same place', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -WORLD, max: WORLD, noNaN: true }),
        fc.double({ min: -WORLD / 2, max: WORLD / 2, noNaN: true }),
        (eye, y) => {
          const point: Vec3 = [1, y, -4];
          const at = (height: number) => {
            const { projection, view } = setup({ position: [0, height, 0] });
            const d: Vec3 = [point[0], point[1] - height, point[2]];
            return projection.placeOffset(d, view)[1];
          };
          const expected = H / 2 - models.wrap(y - eye, WORLD) * (H / WORLD);
          // The world's top and bottom are one place: a row on the seam is either edge.
          expect(Math.abs(models.wrap(at(eye) - expected, H))).toBeLessThan(1e-6);
          expect(Math.abs(models.wrap(at(eye + WORLD) - expected, H))).toBeLessThan(1e-6);
        },
      ),
    );
  });

  it('turns the image with the camera’s heading', () => {
    const heading = 0.7;
    const { projection, view } = setup({ rotation: cameraRotation(heading) });
    const [x, y] = projection.placeOffset(offset(heading, 2), view);
    expect(x).toBeCloseTo(W / 2, 9);
    expect(y).toBeCloseTo(H / 2 - 2 * (H / WORLD), 9);
  });

  it('round-trips every point of the image to its place and back, at any field of view', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 30, max: 360, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
        (horizontal, u, v, heading) => {
          const { projection, view } = setup({
            config: { horizontal },
            rotation: cameraRotation(heading),
          });
          const x = u * W;
          const y = v * H;
          const place = projection.unprojectPoint(x, y, view);
          if (place.kind !== 'place') {
            throw new Error(`expected a place, got ${place.kind}`);
          }
          expect(place.error).toBe(0);
          const a = heading + place.longitude;
          const back = projection.placeOffset(
            [5 * Math.sin(a), place.rise, -5 * Math.cos(a)],
            view,
          );
          // A point on the seam comes back at its other edge.
          const across = projection.periods(view).across;
          const down = projection.periods(view).down;
          expect(Math.abs(models.wrap(back[0] - x, across))).toBeLessThan(1e-6);
          expect(Math.abs(models.wrap(back[1] - y, down))).toBeLessThan(1e-6);
        },
      ),
    );
  });

  it('reports a point outside the image as outside', () => {
    const { projection, view } = setup();
    for (const [x, y] of [
      [-1, 10],
      [W + 1, 10],
      [10, -1],
      [10, H + 1],
      [Number.NaN, 0],
    ] as const) {
      expect(projection.unprojectPoint(x, y, view).kind).toBe('outside');
    }
  });

  it('keeps a drag across the side seam moving the same way instead of jumping a turn', () => {
    const { projection, view } = setup();
    const place = projection.interactionPlace(2, H / 2, view, {
      previousLongitude: Math.PI - 0.01,
    });
    expect(place.kind === 'place' && place.longitude).toBeCloseTo(
      -Math.PI + (2 / W) * turn + turn,
      9,
    );
    // A narrower view keeps its drag on the turn it was on too.
    const narrow = setup({ config: { horizontal: 90 } });
    const raw = (2 / W - 0.5) * (Math.PI / 2);
    const kept = narrow.projection.interactionPlace(2, H / 2, narrow.view, {
      previousLongitude: raw + turn - 0.1,
    });
    expect(kept.kind === 'place' && kept.longitude).toBeCloseTo(raw + turn, 9);
  });

  it('shows more of the world in a larger viewport, each place as far from the middle', () => {
    const small = setup();
    const large = setup({ width: 2 * W, height: 2 * H });
    const d = offset(0.4, 1.5);
    const [x, y] = small.projection.placeOffset(d, small.view);
    const [x2, y2] = large.projection.placeOffset(d, large.view);
    expect(x2 - W).toBeCloseTo(x - W / 2, 9);
    expect(y2 - H).toBeCloseTo(y - H / 2, 9);
  });

  it('refuses a zero offset, a singular camera, and a camera that looks up or is rolled', () => {
    const { projection, view } = setup();
    expect(() => projection.placeOffset([0, 0, 0], view)).toThrow(RangeError);
    const singular = { ...view, camera: new Float64Array(16) as unknown as typeof view.camera };
    expect(() => projection.placeOffset([0, 0, -1], singular)).toThrow(/singular/);
    const up = setup({ rotation: quatFromAxisAngle([1, 0, 0], 0.2) });
    expect(() => up.projection.placeOffset([0, 0, -1], up.view)).toThrow(/tilted .*° from level/);
    const rolled = setup({ rotation: quatFromAxisAngle([0, 0, 1], 0.1) });
    expect(() => rolled.projection.placeOffset([0, 0, -1], rolled.view)).toThrow(/tilted/);
  });
});
