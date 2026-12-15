import type { JsonValue } from '@swf/core';
import type { Vec3 } from '@swf/math';
import { length, mat4InvertAffine, mat4TransformPoint, normalize } from '@swf/math';
import { models } from '@swf/models';
import type { ScreenPoint, ViewGeometry } from '@swf/presentation';
import { CARD_PIXELS_PER_UNIT, DEFAULT_READING } from '@swf/presentation';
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
/** Slack for edges that are inclusive, in periods. */
const EPS = 1e-12;

/**
 * Configuration of the torus panorama: its field of view across, in degrees, the lens it is drawn
 * through. A world unit is drawn `CARD_PIXELS_PER_UNIT × θref / horizontal` pixels across and
 * down, θref being the field of view the host reads its windows at, so a narrower field of view
 * magnifies the windows and the spacing between them alike.
 */
export interface TorusConfig {
  /** In (0, 360]: the lens, 360 the widest. */
  readonly horizontal: number;
}

/** The torus panorama's default configuration, frozen: the widest lens, the whole circle. */
export const DEFAULT_TORUS_CONFIG = Object.freeze({
  /** The widest field of view, 360°. */
  horizontal: 360,
}) satisfies TorusConfig;

function configIssue(config: JsonValue): string | null {
  if (typeof config !== 'object' || config === null || Array.isArray(config)) {
    return 'must be an object { horizontal }: the field of view across, in degrees';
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
 * The torus panorama read at a field of view `readingFieldOfView` (degrees in (0, 360]): heading
 * across, height down, the room unrolled as the torus it is. A place is given by its offset from
 * the camera: in the camera's level frame (turned by its heading), its longitude is `atan2(x, -z)`
 * (positive to the right), and its height above the camera is the offset's `y`, brought within half
 * the world's height of the camera's own by the room's wrap (`Swf.Room.wrap`). A world unit is drawn
 * the same pixels across and down: `CARD_PIXELS_PER_UNIT` at the reading field of view, times
 * `readingFieldOfView / horizontal` through the configured lens, as a window's card is. A whole
 * turn spans the world's width (`worldWidth`) of those across and the world's height
 * (`worldHeight`) down, centred on the camera's heading and height, higher up: so the view shows
 * as much of the turn and of the world's height as it has room for, the whole world and more when
 * the world is smaller than the view, its seams then inside it. A place has an image every period
 * along each axis that lands in the view. The camera always looks level, turned in heading alone
 * (`cameraRotation`). Its inverse is exact: a point gives its longitude and its rise above the
 * camera's height.
 *
 * Its configuration is a {@link TorusConfig}; `configIssue` names a missing, out-of-range or
 * unknown setting, and `create` throws a RangeError for one. With continuity, an interaction
 * place's longitude follows the drag across the seam instead of jumping a full turn. Its methods
 * throw a RangeError for a view whose camera matrix cannot be inverted, or whose camera does not
 * look level (looking up or down, or rolled). `projectOffset` and `placeOffset` throw one for a
 * zero or non-finite offset. Throws a RangeError for a reading field of view outside (0, 360].
 */
export function torusAt(readingFieldOfView: number): ProjectionModule {
  if (!(
    Number.isFinite(readingFieldOfView) &&
    readingFieldOfView > 0 &&
    readingFieldOfView <= 360
  )) {
    throw new RangeError(
      `the torus is read at a field of view in (0, 360] degrees (got ${String(readingFieldOfView)})`,
    );
  }
  return Object.freeze({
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
      return new Torus(c.horizontal, readingFieldOfView);
    },
  });
}

/**
 * The CSS pixels a world unit spans across and down in the torus panorama through a field of view
 * `horizontal`, read at `readingFieldOfView` (both in degrees): `CARD_PIXELS_PER_UNIT` at the
 * reading field of view, magnified as the field of view narrows, as a window's card is.
 */
export function torusUnit(horizontal: number, readingFieldOfView: number): number {
  return (CARD_PIXELS_PER_UNIT * readingFieldOfView) / horizontal;
}

/** The torus panorama read at the default reading's field of view (`DEFAULT_READING`, 360°). */
export const torus: ProjectionModule = torusAt(DEFAULT_READING.fieldOfView);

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

class Torus implements Projection {
  readonly id = 'torus/1';
  /** The lens, in radians. */
  readonly #fieldOfView: number;
  /** The CSS pixels a world unit spans across and down through this lens. */
  readonly #unit: number;

  constructor(horizontal: number, reading: number) {
    this.#fieldOfView = (horizontal * Math.PI) / 180;
    this.#unit = torusUnit(horizontal, reading);
  }

  describeDomain(): ProjectionDomain {
    return Object.freeze({
      fieldOfView: this.#fieldOfView,
      orientationDependent: true,
      // Every place has an image a turn round and a world's height above and below it.
      nonInjective: true,
      inverse: 'exact',
      maxInverseError: 0,
    });
  }

  periods(view: ViewGeometry): ProjectionPeriods {
    return Object.freeze({
      across: view.worldWidth * this.#unit,
      down: view.worldHeight * this.#unit,
      heightScale: this.#unit,
    });
  }

  projectOffset(offset: Vec3, view: ViewGeometry): ProjectedOffset {
    const [x, y] = this.placeOffset(offset, view);
    const frame = frameOf(view);
    const behind = toLevel(offset, frame)[2] > 0;
    const { across, down } = this.periods(view);
    const images: ScreenPoint[] = [];
    // Across: every column a turn apart that lands in the view.
    const columns: number[] = [];
    const left = Math.ceil(-x / across - EPS);
    const right = Math.floor((view.width - x) / across + EPS);
    for (let k = left; k <= right; k += 1) {
      columns.push(Math.min(view.width, Math.max(0, x + k * across)));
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
    const { across, heightScale } = this.periods(view);
    return {
      kind: 'place',
      longitude: ((x - view.width / 2) / across) * TWO_PI,
      rise: (view.height / 2 - y) / heightScale,
      error: 0,
    };
  }

  interactionPlace(x: number, y: number, view: ViewGeometry, continuity?: Continuity): PlaceResult {
    const result = this.unprojectPoint(x, y, view);
    if (result.kind !== 'place' || continuity === undefined) {
      return result;
    }
    // Choose the branch of the longitude nearest the drag's previous one, so a drag across the
    // seam keeps moving the same way instead of jumping a full turn.
    const branch = Math.round((continuity.previousLongitude - result.longitude) / TWO_PI);
    return { ...result, longitude: result.longitude + TWO_PI * branch };
  }

  #x(longitude: number, view: ViewGeometry): number {
    return view.width / 2 + (longitude / TWO_PI) * this.periods(view).across;
  }
}
