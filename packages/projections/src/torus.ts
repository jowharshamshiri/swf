import type { JsonValue } from '@swf/core';
import type { Vec3 } from '@swf/math';
import { length, mat4InvertAffine, mat4TransformPoint, normalize } from '@swf/math';
import { models } from '@swf/models';
import type { ScreenPoint, ViewGeometry } from '@swf/presentation';
import type {
  Continuity,
  PlaceResult,
  ProjectedOffset,
  Projection,
  ProjectionDomain,
  ProjectionModule,
  ProjectionPeriods,
} from './contract.js';
import { PROJECTION_API_VERSION } from './contract.js';

const TWO_PI = 2 * Math.PI;
/** Angular slack for edges that are inclusive, in radians of arc. */
const EPS = 1e-12;

/**
 * Configuration of the torus panorama: the horizontal angle the viewport covers, in degrees,
 * centred on the camera's heading. It covers the same share of the world's height down, centred on
 * the camera's height.
 */
export interface TorusConfig {
  /**
   * In (0, 360]. 360 shows the full circle with a wrapping seam behind the camera, and the whole
   * world's height with one above and below it.
   */
  readonly horizontal: number;
}

/** The torus panorama's default configuration, frozen: the full circle, and the whole height. */
export const DEFAULT_TORUS_CONFIG = Object.freeze({
  /** The full 360°, with a wrapping seam behind the camera. */
  horizontal: 360,
}) satisfies TorusConfig;

function configIssue(config: JsonValue): string | null {
  if (typeof config !== 'object' || config === null || Array.isArray(config)) {
    return 'must be an object { horizontal }: the angle across, in degrees';
  }
  const unknown = Object.keys(config).find((k) => k !== 'horizontal');
  if (unknown !== undefined) {
    return `${unknown} is not a setting (expected horizontal)`;
  }
  const record = config as Record<string, unknown>;
  const horizontal = record['horizontal'];
  if (!(
    typeof horizontal === 'number' &&
    Number.isFinite(horizontal) &&
    horizontal > 0 &&
    horizontal <= 360
  )) {
    return `horizontal must be a number of degrees in (0, 360] (got ${JSON.stringify(horizontal)})`;
  }
  return null;
}

/**
 * The torus panorama: heading across, height down, the room unrolled as the torus it is. A place
 * is given by its offset from the camera: in the camera's level frame (turned by its heading), its
 * longitude is `atan2(x, -z)` (positive to the right), and its height above the camera is the
 * offset's `y`, brought within half the world's height of the camera's own by the room's wrap
 * (`Swf.Room.wrap`). The viewport spans the configured angle across, centred on the camera's
 * heading, and the same share of the world's height down, centred on the camera's height, higher
 * up, heights in rows evenly. A whole turn spans `width × 360 / horizontal` pixels across and the
 * world's height `height × 360 / horizontal` down: at 360° the view shows exactly one of each, its
 * left and right edges meeting at a seam behind the camera and its top and bottom at the world's
 * seam, half its height above and below the camera. A place has an image every period along each
 * axis that lands in the view. The camera always looks level, turned in heading alone
 * (`cameraRotation`). Its inverse is exact: a point gives its longitude and its rise above the
 * camera's height.
 *
 * Its configuration is a {@link TorusConfig}; `configIssue` names a missing, out-of-range or
 * unknown setting, and `create` throws a RangeError for one. With continuity, an interaction
 * place's longitude follows the drag across the seam instead of jumping a full turn. Its methods
 * throw a RangeError for a view whose camera matrix cannot be inverted, or whose camera does not
 * look level (looking up or down, or rolled). `projectOffset` and `placeOffset` throw one for a
 * zero or non-finite offset.
 */
export const torus: ProjectionModule = Object.freeze({
  id: 'torus/1',
  apiVersion: PROJECTION_API_VERSION,
  profile: Object.freeze({
    id: 'torus/1',
    seamWrapping: true,
    exactInverse: true,
  }),
  defaultConfig: DEFAULT_TORUS_CONFIG,
  configIssue,
  create(config: JsonValue): Projection {
    const issue = configIssue(config);
    if (issue !== null) {
      throw new RangeError(`torus configuration ${issue}`);
    }
    const c = config as unknown as TorusConfig;
    return new Torus((c.horizontal * Math.PI) / 180);
  },
});

interface Frame {
  readonly eye: Vec3;
  /** The cosine and sine of the camera's heading. */
  readonly cos: number;
  readonly sin: number;
}

/**
 * How far a camera's up may lean from straight up and still count as level: a billionth, far
 * coarser than the rounding a rotation built from a heading carries, far finer than any tilt.
 */
const LEVEL = 1e-9;

const frames = new WeakMap<ViewGeometry, Frame>();

function frameOf(view: ViewGeometry): Frame {
  let frame = frames.get(view);
  if (frame === undefined) {
    if (mat4InvertAffine(view.camera) === null) {
      throw new RangeError(`the camera of viewport "${view.viewportId}" is singular`);
    }
    const c = view.camera;
    const up = normalize([c[4], c[5], c[6]]);
    const lean = Math.hypot(up[0], up[1] - 1, up[2]);
    if (!(lean <= LEVEL)) {
      const tilt = (2 * Math.asin(Math.min(1, lean / 2)) * 180) / Math.PI;
      throw new RangeError(
        `the camera of viewport "${view.viewportId}" is tilted ${String(tilt)}° from level: the torus panorama shows a camera turned in heading alone, which moves up and down instead of looking up and down`,
      );
    }
    const forward = normalize([-c[8], -c[9], -c[10]]);
    const heading = Math.atan2(forward[0], -forward[2]);
    frame = {
      eye: mat4TransformPoint(c, [0, 0, 0]),
      cos: Math.cos(heading),
      sin: Math.sin(heading),
    };
    frames.set(view, frame);
  }
  return frame;
}

/** An offset in the camera's level frame: turned by its heading alone, +Y up, -Z ahead. */
function toLevel(d: Vec3, f: Frame): Vec3 {
  return [d[0] * f.cos + d[2] * f.sin, d[1], d[2] * f.cos - d[0] * f.sin];
}

/** `a` limited to [-limit, limit]. */
function clamp(a: number, limit: number): number {
  return Math.max(-limit, Math.min(limit, a));
}

class Torus implements Projection {
  readonly id = 'torus/1';
  readonly #h: number;
  readonly #fullCircle: boolean;

  constructor(horizontal: number) {
    this.#h = horizontal;
    this.#fullCircle = horizontal >= TWO_PI - EPS;
  }

  describeDomain(): ProjectionDomain {
    return Object.freeze({
      horizontalCoverage: this.#h,
      verticalShare: this.#fullCircle ? 1 : this.#h / TWO_PI,
      seamWrapping: this.#fullCircle,
      fullCircle: this.#fullCircle,
      orientationDependent: true,
      // Every place has an image a world's height above and below it.
      nonInjective: true,
      inverse: 'exact',
      maxInverseError: 0,
    });
  }

  periods(view: ViewGeometry): ProjectionPeriods {
    // The share of each period the view shows: exactly all of it at the full circle.
    const share = this.#fullCircle ? 1 : this.#h / TWO_PI;
    const down = view.height / share;
    return Object.freeze({
      across: view.width / share,
      down,
      heightScale: down / view.worldHeight,
    });
  }

  projectOffset(offset: Vec3, view: ViewGeometry): ProjectedOffset {
    const [x, y] = this.placeOffset(offset, view);
    const frame = frameOf(view);
    const behind = toLevel(offset, frame)[2] > 0;
    const { down } = this.periods(view);
    const longitude = (x / view.width - 0.5) * this.#h;
    const images: ScreenPoint[] = [];
    // Across: the place's own branch and, at the full circle, a turn either way.
    const columns: number[] = [];
    for (const k of [-1, 0, 1]) {
      const l = longitude + TWO_PI * k;
      if (Math.abs(l) <= this.#h / 2 + EPS) {
        columns.push(this.#x(clamp(l, this.#h / 2), view));
      }
    }
    // Down: every row a world's height apart that lands in the view.
    const first = Math.ceil(-y / down - EPS);
    const last = Math.floor((view.height - y) / down + EPS);
    for (let j = first; j <= last; j += 1) {
      const row = Math.min(view.height, Math.max(0, y + j * down));
      for (const column of columns) {
        images.push([column, row]);
      }
    }
    return { images, behind };
  }

  placeOffset(offset: Vec3, view: ViewGeometry): ScreenPoint {
    if (!(length(offset) > 0)) {
      throw new RangeError('a placed offset must be finite and non-zero');
    }
    const frame = frameOf(view);
    const d = toLevel(offset, frame);
    const longitude = Math.atan2(d[0], -d[2]);
    const rise = models.wrap(d[1], view.worldHeight);
    return [this.#x(longitude, view), view.height / 2 - rise * this.periods(view).heightScale];
  }

  unprojectPoint(x: number, y: number, view: ViewGeometry): PlaceResult {
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      x < 0 ||
      x > view.width ||
      y < 0 ||
      y > view.height
    ) {
      return {
        kind: 'outside',
        reason: `(${String(x)}, ${String(y)}) is outside the ${String(view.width)}×${String(view.height)} image`,
      };
    }
    frameOf(view);
    return {
      kind: 'place',
      longitude: (x / view.width - 0.5) * this.#h,
      rise: (view.height / 2 - y) / this.periods(view).heightScale,
      error: 0,
    };
  }

  interactionPlace(x: number, y: number, view: ViewGeometry, continuity?: Continuity): PlaceResult {
    const result = this.unprojectPoint(x, y, view);
    if (result.kind !== 'place' || continuity === undefined || !this.#fullCircle) {
      return result;
    }
    // Choose the branch of the longitude nearest the drag's previous one, so a drag across the
    // seam keeps moving the same way instead of jumping a full turn.
    const branch = Math.round((continuity.previousLongitude - result.longitude) / TWO_PI);
    return { ...result, longitude: result.longitude + TWO_PI * branch };
  }

  #x(longitude: number, view: ViewGeometry): number {
    return (longitude / this.#h + 0.5) * view.width;
  }
}
