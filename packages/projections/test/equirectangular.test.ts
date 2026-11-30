import type { JsonValue } from '@swf/core';
import type { Quat, Vec3 } from '@swf/math';
import { cross, dot, length, normalize, quatFromAxisAngle, quatMultiply } from '@swf/math';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { cameraRotation, EQUIRECTANGULAR_POLE_BAND, equirectangular } from '../src/index.js';
import type { EquirectangularConfig } from '../src/index.js';
import { H, setup, W } from './fixtures.js';

/** A camera turned in heading and pitch: any heading, any pitch from straight down to straight up. */
interface Look {
  readonly heading: number;
  readonly pitch: number;
}

const look = fc.oneof(
  fc.record({
    heading: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
    pitch: fc.double({ min: -Math.PI / 2, max: Math.PI / 2, noNaN: true }),
  }),
  fc.record({
    heading: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
    pitch: fc.constantFrom(-Math.PI / 2, 0, Math.PI / 2),
  }),
);

const rotationOf = (l: Look): Quat => cameraRotation(l.heading, l.pitch);

/** Slack for rounding at the very edge of a pole band, in radians. */
const BAND_EDGE = 1e-14;

/**
 * A share of the image's height: anywhere, or within a hair of the top or bottom edge, where the
 * pole bands of a view reaching the poles lie (a band is about 5e-9 of a 180° image's height).
 */
const row = fc.oneof(
  fc.double({ min: 0, max: 1, noNaN: true }),
  fc.double({ min: 0, max: 2e-8, noNaN: true }),
  fc.double({ min: 0, max: 2e-8, noNaN: true }).map((d) => 1 - d),
);

/** A direction from longitude (right of -Z) and latitude (up): of a camera looking level ahead. */
function local(longitude: number, latitude: number): Vec3 {
  const c = Math.cos(latitude);
  return [c * Math.sin(longitude), Math.sin(latitude), -c * Math.cos(longitude)];
}

/** A world direction `longitude` right of a camera's heading and `latitude` above the horizon. */
function around(l: Look, longitude: number, latitude: number): Vec3 {
  return local(l.heading + longitude, latitude);
}

/** The angle between two directions, accurate near zero (unlike acos of their dot product). */
const angleBetween = (a: Vec3, b: Vec3) =>
  Math.atan2(length(cross(normalize(a), normalize(b))), dot(normalize(a), normalize(b)));

describe('equirectangular configuration', () => {
  it('defaults to 360° across and 120° up and down, adjustable to 180°', () => {
    expect(equirectangular.defaultConfig).toEqual({ horizontal: 360, vertical: 120 });
    const domain = equirectangular.create(equirectangular.defaultConfig).describeDomain();
    expect(domain).toMatchObject({ fullCircle: true, seamWrapping: true });
    expect(domain.horizontalCoverage).toBeCloseTo(2 * Math.PI, 15);
    expect(domain.verticalCoverage).toBeCloseTo((2 * Math.PI) / 3, 15);
    // Some pitch brings a pole into any image, a whole row standing for it: the mapping is never
    // one to one.
    for (const config of [
      { horizontal: 360, vertical: 180 },
      { horizontal: 360, vertical: 120 },
      { horizontal: 90, vertical: 60 },
    ]) {
      expect(equirectangular.create(config).describeDomain()).toMatchObject({
        poles: true,
        nonInjective: true,
      });
    }
    expect(equirectangular.create({ horizontal: 90, vertical: 60 }).describeDomain()).toMatchObject(
      { fullCircle: false, seamWrapping: false },
    );
  });

  it('accepts exactly the angles in range, naming the setting at fault', () => {
    const issue = (config: JsonValue) => equirectangular.configIssue(config);
    expect(issue({ horizontal: 360, vertical: 180 })).toBeNull();
    expect(issue({ horizontal: 0.5, vertical: 0.5 })).toBeNull();
    expect(issue({ horizontal: 360.0001, vertical: 120 })).toMatch(/^horizontal/);
    expect(issue({ horizontal: 0, vertical: 120 })).toMatch(/^horizontal/);
    expect(issue({ horizontal: 360, vertical: 180.5 })).toMatch(/^vertical/);
    expect(issue({ horizontal: 360 })).toMatch(/^vertical/);
    expect(issue({ horizontal: 360, vertical: 120, fov: 3 })).toMatch(/^fov is not a setting/);
    expect(issue(null)).not.toBeNull();
    expect(issue([360, 120])).not.toBeNull();
    expect(() => equirectangular.create({ horizontal: 400, vertical: 120 })).toThrow(RangeError);
  });
});

describe('equirectangular mapping (QA-002)', () => {
  it('maps the reference directions to their documented places', () => {
    const { projection, view } = setup();
    const at = (longitudeDeg: number, latitudeDeg = 0) =>
      projection.projectDirection(
        local((longitudeDeg * Math.PI) / 180, (latitudeDeg * Math.PI) / 180),
        view,
      );
    const near = (images: readonly (readonly [number, number])[], expected: [number, number][]) => {
      expect(images).toHaveLength(expected.length);
      images.forEach(([x, y], i) => {
        expect(x).toBeCloseTo(expected[i]?.[0] ?? NaN, 9);
        expect(y).toBeCloseTo(expected[i]?.[1] ?? NaN, 9);
      });
    };
    near(at(0).images, [[W / 2, H / 2]]);
    near(at(90).images, [[(3 * W) / 4, H / 2]]);
    near(at(-90).images, [[W / 4, H / 2]]);
    near(at(0, 60).images, [[W / 2, 0]]);
    near(at(0, -60).images, [[W / 2, H]]);
    expect(at(0, 61).images).toEqual([]);
    // 180° is the seam: one direction, two images, on the left and right edges.
    const seam = at(180);
    near(seam.images, [
      [0, H / 2],
      [W, H / 2],
    ]);
    expect(seam.behind).toBe(true);
    expect(at(0).behind).toBe(false);
  });

  it('shows a narrower view only within its angles, edges included', () => {
    const { projection, view } = setup({ config: { horizontal: 180, vertical: 90 } });
    expect(projection.projectDirection(local(Math.PI / 2, 0), view).images).toEqual([[W, H / 2]]);
    expect(projection.projectDirection(local(-Math.PI / 2, 0), view).images).toEqual([[0, H / 2]]);
    const behind = projection.projectDirection(local(Math.PI, 0), view);
    expect(behind).toEqual({ images: [], singular: false, behind: true });
  });

  it('round-trips every image point to a ray and back, for any camera and size', () => {
    // A point 3e-13 of the height below the top edge of a 180° view: its ray's longitude is lost
    // to rounding through the camera, so it must be the pole.
    const nearPole: [Look, number, number, number, number, EquirectangularConfig] = [
      { heading: 0.4, pitch: 0 },
      1,
      1,
      0,
      3.1832869673564806e-13,
      { horizontal: 360, vertical: 180 },
    ];
    // A point on the seam just beyond the bottom pole band: rounding moves its ray by a hair of arc
    // but by 1e-12 of longitude, and it must keep its images on both edges.
    const onSeamNearPole: [Look, number, number, number, number, EquirectangularConfig] = [
      { heading: -3.0000000001, pitch: 0 },
      1,
      1,
      0,
      0.999999992500363,
      { horizontal: 360, vertical: 180 },
    ];
    // Looking straight up, the image's top half lies past the pole: every point there is the pole.
    const pastPole: [Look, number, number, number, number, EquirectangularConfig] = [
      { heading: 1, pitch: Math.PI / 2 },
      300,
      200,
      0.3,
      0.2,
      { horizontal: 360, vertical: 120 },
    ];
    // The top row of a view 180° down looking a hair below level lies within the north pole's band:
    // the point is the pole, and the image, reaching that band, shows the pole there.
    const topInPoleBand: [Look, number, number, number, number, EquirectangularConfig] = [
      { heading: 0, pitch: -1.0001999228848037e-12 },
      1,
      1,
      0,
      0,
      { horizontal: 120, vertical: 180 },
    ];
    fc.assert(
      fc.property(
        look,
        fc.integer({ min: 1, max: 4000 }),
        fc.integer({ min: 1, max: 4000 }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        row,
        fc.constantFrom<EquirectangularConfig>(
          { horizontal: 360, vertical: 120 },
          { horizontal: 360, vertical: 180 },
          { horizontal: 120, vertical: 90 },
          { horizontal: 120, vertical: 180 },
        ),
        (l, width, height, u, v, config) => {
          const { projection, view } = setup({ rotation: rotationOf(l), width, height, config });
          const x = u * width;
          const y = v * height;
          const result = projection.unprojectPoint(x, y, view);
          if (result.kind !== 'ray') {
            return false;
          }
          expect(result.error).toBe(0);
          const horizontal = (config.horizontal * Math.PI) / 180;
          const vertical = (config.vertical * Math.PI) / 180;
          // The point's latitude from its row alone (the horizon in the middle while level, moved
          // down by the pitch), and its angle from the nearer pole: negative past it.
          const top = vertical / 2 + l.pitch;
          const row = top - (y / height) * vertical;
          const colatitude = Math.PI / 2 - Math.abs(row);
          const projected = projection.projectDirection(result.ray.direction, view);
          if (colatitude < EQUIRECTANGULAR_POLE_BAND - BAND_EDGE) {
            // Within a pole band, or past the pole, the point is the pole, whatever its column:
            // its ray is straight up or down, its longitude its column's, and the pole's one
            // image the centre of the pole's own row.
            const north = row > 0;
            const pole: Vec3 = [0, north ? 1 : -1, 0];
            expect(angleBetween(result.ray.direction, pole)).toBeLessThan(1e-12);
            expect(result.latitude).toBe(north ? Math.PI / 2 : -Math.PI / 2);
            expect(result.longitude).toBeCloseTo((u - 0.5) * horizontal, 12);
            expect(projected.singular).toBe(true);
            const poleRow = ((top - (north ? Math.PI / 2 : -Math.PI / 2)) / vertical) * height;
            expect(projected.images).toHaveLength(1);
            expect(projected.images[0]?.[0]).toBe(width / 2);
            expect(projected.images[0]?.[1]).toBeCloseTo(poleRow, 6);
            return true;
          }
          if (projected.singular) {
            // Rounding may take a point on the very edge of a band for the pole, and no other.
            expect(colatitude).toBeLessThan(EQUIRECTANGULAR_POLE_BAND + BAND_EDGE);
            return true;
          }
          const tolerance = 1e-7 * Math.max(width, height);
          return projected.images.some(([px, py]) => Math.hypot(px - x, py - y) <= tolerance);
        },
      ),
      { numRuns: 500, examples: [nearPole, onSeamNearPole, pastPole, topInPoleBand] },
    );
  });

  it('takes every direction within a pole band for the pole, and round-trips every other', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
        fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
        fc.oneof(
          fc.double({ min: 0, max: 3 * EQUIRECTANGULAR_POLE_BAND, noNaN: true }),
          fc.double({ min: 0, max: Math.PI / 2, noNaN: true }),
        ),
        fc.boolean(),
        (heading, longitude, colatitude, north) => {
          // Level, 180° down: the poles are the top and bottom rows.
          const l = { heading, pitch: 0 };
          const { projection, view } = setup({
            rotation: rotationOf(l),
            config: { horizontal: 360, vertical: 180 },
          });
          const latitude = (north ? 1 : -1) * (Math.PI / 2 - colatitude);
          const direction = around(l, longitude, latitude);
          const projected = projection.projectDirection(direction, view);
          if (colatitude < EQUIRECTANGULAR_POLE_BAND - BAND_EDGE) {
            // The pole's image is its row's centre, and that point is the pole: the direction
            // comes back to within the band.
            expect(projected.singular).toBe(true);
            expect(projected.images).toEqual([[W / 2, north ? 0 : H]]);
            const back = projection.unprojectPoint(W / 2, north ? 0 : H, view);
            expect(back.kind === 'ray' && angleBetween(back.ray.direction, direction)).toBeLessThan(
              EQUIRECTANGULAR_POLE_BAND,
            );
            return;
          }
          if (projected.singular) {
            expect(colatitude).toBeLessThan(EQUIRECTANGULAR_POLE_BAND + BAND_EDGE);
            return;
          }
          expect(projected.images.length).toBeGreaterThanOrEqual(1);
          for (const [x, y] of projected.images) {
            const back = projection.unprojectPoint(x, y, view);
            expect(back.kind === 'ray' && angleBetween(back.ray.direction, direction)).toBeLessThan(
              1e-9,
            );
          }
        },
      ),
      { numRuns: 500 },
    );
  });

  it('round-trips every covered direction to each of its images and back', () => {
    fc.assert(
      fc.property(
        look,
        fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
        fc.double({ min: -Math.PI / 3, max: Math.PI / 3, noNaN: true }),
        (l, longitude, shown) => {
          const { projection, view } = setup({ rotation: rotationOf(l) });
          // A latitude the image shows at this pitch (the 120° image's rows, moved by the pitch).
          const latitude = Math.max(
            -Math.PI / 2 + 1e-6,
            Math.min(Math.PI / 2 - 1e-6, shown + l.pitch),
          );
          const direction = around(l, longitude, latitude);
          const { images } = projection.projectDirection(direction, view);
          expect(images.length).toBeGreaterThanOrEqual(1);
          for (const [x, y] of images) {
            const back = projection.unprojectPoint(x, y, view);
            expect(back.kind).toBe('ray');
            if (back.kind === 'ray') {
              expect(angleBetween(back.ray.direction, direction)).toBeLessThan(1e-9);
            }
          }
        },
      ),
      { numRuns: 500 },
    );
  });

  it('maps both seam edges to the same direction, exactly behind the camera', () => {
    fc.assert(
      fc.property(look, fc.double({ min: 0, max: 1, noNaN: true }), (l, v) => {
        const { projection, view } = setup({ rotation: rotationOf(l) });
        const left = projection.unprojectPoint(0, v * H, view);
        const right = projection.unprojectPoint(W, v * H, view);
        if (left.kind !== 'ray' || right.kind !== 'ray') {
          return false;
        }
        expect(angleBetween(left.ray.direction, right.ray.direction)).toBeLessThan(1e-12);
        expect(left.longitude).toBeCloseTo(-Math.PI, 15);
        expect(right.longitude).toBeCloseTo(Math.PI, 15);
        return true;
      }),
    );
  });

  it('maps a pole to its whole row when the view reaches it, and hides it otherwise', () => {
    const up: Vec3 = [0, 1, 0];
    const full = setup({ config: { horizontal: 360, vertical: 180 } });
    expect(full.projection.projectDirection(up, full.view)).toEqual({
      images: [[W / 2, 0]],
      singular: true,
      behind: false,
    });
    expect(full.projection.projectDirection([0, -1, 0], full.view).images).toEqual([[W / 2, H]]);
    for (const x of [0, W / 3, W]) {
      const ray = full.projection.unprojectPoint(x, 0, full.view);
      expect(ray.kind === 'ray' && angleBetween(ray.ray.direction, up)).toBeLessThan(1e-12);
    }
    const partial = setup();
    expect(partial.projection.projectDirection(up, partial.view)).toMatchObject({
      images: [],
      singular: true,
    });
    // 120° down, looking 30° up: straight up is the top row; 60° up, a quarter of the way down,
    // and every row above it is straight up as well.
    const degrees = Math.PI / 180;
    const up30 = setup({ rotation: cameraRotation(0.3, 30 * degrees) });
    expect(up30.projection.projectDirection(up, up30.view).images[0]?.[1]).toBeCloseTo(0, 9);
    const up60 = setup({ rotation: cameraRotation(0.3, 60 * degrees) });
    expect(up60.projection.projectDirection(up, up60.view).images[0]?.[1]).toBeCloseTo(H / 4, 9);
    for (const [x, y] of [
      [0, 0],
      [W / 3, H / 8],
      [W, H / 4 - 1],
    ] as const) {
      const ray = up60.projection.unprojectPoint(x, y, up60.view);
      expect(ray.kind === 'ray' && angleBetween(ray.ray.direction, up)).toBeLessThan(1e-12);
      expect(ray.kind === 'ray' && ray.latitude).toBe(Math.PI / 2);
    }
    // Looking down, straight down likewise.
    const down60 = setup({ rotation: cameraRotation(-2, -60 * degrees) });
    expect(down60.projection.projectDirection([0, -1, 0], down60.view).images[0]?.[1]).toBeCloseTo(
      (3 * H) / 4,
      9,
    );
  });

  it('scales every image with the viewport on resize, without changing the directions', () => {
    fc.assert(
      fc.property(
        look,
        fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
        fc.double({ min: -1, max: 1, noNaN: true }),
        fc.integer({ min: 1, max: 4000 }),
        fc.integer({ min: 1, max: 4000 }),
        (l, longitude, latitude, width, height) => {
          const a = setup({ rotation: rotationOf(l) });
          const b = setup({ rotation: rotationOf(l), width, height });
          const direction = around(l, longitude, latitude);
          const before = a.projection.projectDirection(direction, a.view).images;
          const after = b.projection.projectDirection(direction, b.view).images;
          expect(after).toHaveLength(before.length);
          after.forEach(([x, y], i) => {
            const [x0, y0] = before[i] ?? [NaN, NaN];
            expect(Math.abs(x - (x0 * width) / W)).toBeLessThan(1e-7 * width);
            expect(Math.abs(y - (y0 * height) / H)).toBeLessThan(1e-7 * height);
          });
        },
      ),
    );
  });

  it('reports points outside the image as outside, never as a ray', () => {
    const { projection, view } = setup();
    for (const [x, y] of [
      [-0.001, 10],
      [W + 0.001, 10],
      [10, -1],
      [10, H + 1],
      [NaN, 1],
      [1, Infinity],
    ] as const) {
      expect(projection.unprojectPoint(x, y, view).kind).toBe('outside');
      expect(projection.interactionRay(x, y, view, { previousLongitude: 0 }).kind).toBe('outside');
    }
  });

  it('rejects a zero direction, a singular camera and a rolled one', () => {
    const { projection, view } = setup();
    expect(() => projection.projectDirection([0, 0, 0], view)).toThrow(RangeError);
    const flat = { ...view, camera: view.camera.map((v, i) => (i === 0 ? 0 : v)) as never };
    expect(() => projection.unprojectPoint(1, 1, flat)).toThrow(/singular/);
    // A camera turned about its own line of sight, by a little or upside down, is not turned in
    // heading and pitch alone: refused, saying by how much.
    const look = cameraRotation(0.5, 0.3);
    for (const [roll, said] of [
      [0.01, /rolled 0\.57\d*°/],
      [Math.PI, /rolled 180°|rolled 179\.9\d*°/],
    ] as const) {
      const rolled = setup({ rotation: quatMultiply(look, quatFromAxisAngle([0, 0, 1], roll)) });
      expect(() => rolled.projection.projectDirection([0, 0, -1], rolled.view)).toThrow(said);
      expect(() => rolled.projection.unprojectPoint(1, 1, rolled.view)).toThrow(
        /heading and pitch alone/,
      );
    }
  });
});

describe('seam-continuous interaction (FR-070, FR-071)', () => {
  it('unwraps the longitude to the branch nearest the drag, for any previous longitude', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -50, max: 50, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (previous, u) => {
          const { projection, view } = setup();
          const raw = projection.unprojectPoint(u * W, H / 2, view);
          const result = projection.interactionRay(u * W, H / 2, view, {
            previousLongitude: previous,
          });
          if (raw.kind !== 'ray' || result.kind !== 'ray') {
            return false;
          }
          const turns = (result.longitude - raw.longitude) / (2 * Math.PI);
          expect(Math.abs(turns - Math.round(turns))).toBeLessThan(1e-9);
          expect(Math.abs(result.longitude - previous)).toBeLessThanOrEqual(Math.PI + 1e-9);
          expect(result.ray).toEqual(raw.ray);
          return true;
        },
      ),
    );
  });

  it('keeps a drag across the seam moving the same way instead of jumping a turn', () => {
    const { projection, view } = setup();
    const xs = [W - 30, W - 20, W - 10, W, 10, 20, 30];
    let previous = 0.9 * Math.PI;
    const longitudes: number[] = [];
    for (const x of xs) {
      const result = projection.interactionRay(x, H / 2, view, { previousLongitude: previous });
      if (result.kind !== 'ray') {
        throw new Error('expected a ray');
      }
      longitudes.push(result.longitude);
      previous = result.longitude;
    }
    for (let i = 1; i < longitudes.length; i++) {
      const step = (longitudes[i] ?? NaN) - (longitudes[i - 1] ?? NaN);
      expect(step).toBeGreaterThanOrEqual(0);
      expect(step).toBeLessThan(0.1);
    }
    expect(longitudes.at(-1)).toBeGreaterThan(Math.PI);
  });

  it('leaves the longitude as it is where the view has no seam', () => {
    const { projection, view } = setup({ config: { horizontal: 180, vertical: 90 } });
    const result = projection.interactionRay(W / 2, H / 2, view, { previousLongitude: 7 });
    expect(result.kind === 'ray' && result.longitude).toBe(0);
  });
});

describe('the horizon and places past the edges', () => {
  it('puts the horizon where the configuration says, and the image spans the vertical angle from it', () => {
    const { projection, view } = setup({
      config: { horizontal: 360, vertical: 130, horizon: 0.49 },
    });
    const level = projection.projectDirection([0, 0, -1], view).images[0];
    expect(level?.[1]).toBeCloseTo(0.49 * H, 9);
    // 63.7° up is the top row, 66.3° down the bottom.
    const top = (0.49 * 130 * Math.PI) / 180;
    expect(projection.projectDirection(local(0, top - 1e-9), view).images[0]?.[1]).toBeCloseTo(
      0,
      6,
    );
    const bottom = (0.51 * 130 * Math.PI) / 180;
    expect(projection.projectDirection(local(0, -bottom + 1e-9), view).images[0]?.[1]).toBeCloseTo(
      H,
      6,
    );
    expect(projection.projectDirection(local(0, top + 0.01), view).images).toEqual([]);
    // And back: the horizon's row looks level.
    const ray = projection.unprojectPoint(W / 2, 0.49 * H, view);
    expect(ray.kind === 'ray' ? ray.latitude : NaN).toBeCloseTo(0, 12);
  });

  it('refuses a horizon that is no number, or one that reaches past a pole', () => {
    expect(
      equirectangular.configIssue({ horizontal: 360, vertical: 120, horizon: Number.NaN }),
    ).toMatch(/horizon must be a finite share of the image's height/);
    expect(equirectangular.configIssue({ horizontal: 360, vertical: 180, horizon: 0.2 })).toMatch(
      /past a pole/,
    );
    // Below the image's bottom, so far the image's top reaches past the pole above.
    expect(equirectangular.configIssue({ horizontal: 360, vertical: 120, horizon: 1.2 })).toMatch(
      /past a pole/,
    );
    expect(
      equirectangular.configIssue({ horizontal: 360, vertical: 130, horizon: 0.49 }),
    ).toBeNull();
  });

  it('shows an image wholly above the horizon when the horizon lies below its bottom', () => {
    // 40° down, the horizon one and a half heights from the top: 20° to 60° above it.
    const { projection, view } = setup({ config: { horizontal: 360, vertical: 40, horizon: 1.5 } });
    const at = (degrees: number) =>
      projection.projectDirection(local(0, (degrees * Math.PI) / 180), view).images[0]?.[1];
    expect(at(40)).toBeCloseTo(H / 2, 6);
    expect(at(60 - 1e-6)).toBeCloseTo(0, 3);
    expect(at(20 + 1e-6)).toBeCloseTo(H, 3);
    expect(projection.projectDirection(local(0, (10 * Math.PI) / 180), view).images).toEqual([]);
    const ray = projection.unprojectPoint(W / 2, H / 2, view);
    expect(ray.kind === 'ray' ? (ray.latitude * 180) / Math.PI : NaN).toBeCloseTo(40, 9);
  });

  it('places a direction past the view’s edge just past it, on the branch nearest the centre', () => {
    const { projection, view } = setup({ config: { horizontal: 90, vertical: 60 } });
    // 50° right in a 90° view: 5° past the right edge, an eighteenth of the width beyond it.
    const [x, y] = projection.placeDirection(local((50 * Math.PI) / 180, 0), view);
    expect(x).toBeCloseTo(W + W / 18, 9);
    expect(y).toBeCloseTo(H / 2, 9);
    expect(projection.projectDirection(local((50 * Math.PI) / 180, 0), view).images).toEqual([]);
    // Behind the camera, nearest the centre the long way round is never taken.
    const [behind] = projection.placeDirection(local((179 * Math.PI) / 180, 0), view);
    expect(behind).toBeCloseTo(W / 2 + (179 / 90) * W, 6);
    expect(() => projection.placeDirection([0, 0, 0], view)).toThrow(RangeError);
  });
});

describe('the camera’s pitch', () => {
  it('moves the whole image down as the camera looks up, a row of latitude for each, columns kept', () => {
    const config = { horizontal: 360, vertical: 130, horizon: 0.49 };
    const span = (130 * Math.PI) / 180;
    fc.assert(
      fc.property(
        fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
        fc.double({ min: -Math.PI / 2, max: Math.PI / 2, noNaN: true }),
        fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
        fc.double({ min: -1.4, max: 1.4, noNaN: true }),
        (heading, pitch, longitude, latitude) => {
          const level = setup({ rotation: cameraRotation(heading, 0), config });
          const pitched = setup({ rotation: cameraRotation(heading, pitch), config });
          const direction = local(heading + longitude, latitude);
          const [x0, y0] = level.projection.placeDirection(direction, level.view);
          const [x1, y1] = pitched.projection.placeDirection(direction, pitched.view);
          expect(Math.abs(x1 - x0)).toBeLessThan(1e-9 * W);
          expect(Math.abs(y1 - (y0 + (pitch / span) * H))).toBeLessThan(1e-9 * H);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('keeps the room upright: a vertical stays one column and the horizon one row at any pitch', () => {
    const degrees = Math.PI / 180;
    for (const pitch of [-90, -45, -10, 0, 25, 63, 90]) {
      const { projection, view } = setup({
        rotation: cameraRotation(0.7, pitch * degrees),
        config: { horizontal: 120, vertical: 130, horizon: 0.49 },
      });
      const columns = [-70, -30, 0, 40, 80].map(
        (up) => projection.placeDirection(local(0.7 + 0.4, up * degrees), view)[0],
      );
      for (const x of columns) {
        expect(x).toBeCloseTo(columns[0] ?? NaN, 9);
      }
      const rows = [-50, -10, 0, 20, 55].map(
        (across) => projection.placeDirection(local(0.7 + across * degrees, 0), view)[1],
      );
      for (const y of rows) {
        expect(y).toBeCloseTo((0.49 + pitch / 130) * H, 9);
      }
      // And the horizon's row unprojects to a level ray.
      const ray = projection.unprojectPoint(W / 2, (0.49 + pitch / 130) * H, view);
      if ((0.49 + pitch / 130) * H <= H && (0.49 + pitch / 130) * H >= 0) {
        expect(ray.kind === 'ray' ? ray.latitude : NaN).toBeCloseTo(0, 12);
        expect(ray.kind === 'ray' ? ray.ray.direction[1] : NaN).toBeCloseTo(0, 12);
      }
    }
  });
});
