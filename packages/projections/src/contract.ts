import type { JsonValue, ProjectionKind } from '@swf/core';
import type { Vec3 } from '@swf/math';
import type { ProjectionProfile, ScreenPoint, ViewGeometry } from '@swf/presentation';

/** The version of the projection contract this package defines. */
export const PROJECTION_API_VERSION = 2;

/**
 * What a projection covers and how its mapping behaves, for a given configuration. The room it
 * shows wraps round by a whole turn and up and down by the world's height (the view's
 * `worldHeight`): headings map across the image, heights down it, the same share of each.
 */
export interface ProjectionDomain {
  /** Horizontal angle covered, in radians: in (0, 2π]. */
  readonly horizontalCoverage: number;
  /**
   * The share of the world's height covered down the image: in (0, 1], the share of a turn
   * covered across.
   */
  readonly verticalShare: number;
  /** The left and right edges meet, so content crossing them wraps around. */
  readonly seamWrapping: boolean;
  /** The full 360° around the camera is shown. */
  readonly fullCircle: boolean;
  /** The image depends on the camera's orientation, not only its position. */
  readonly orientationDependent: boolean;
  /** Some places have several images on screen (across a seam, or a world's height apart). */
  readonly nonInjective: boolean;
  /** Whether screen points map back to exact places, or to approximations within `maxInverseError`. */
  readonly inverse: 'exact' | 'approximate';
  /** The largest error of an inverse's heading, in radians; 0 when exact. */
  readonly maxInverseError: number;
}

/** How many CSS pixels a whole period of the room spans on a view's image, along each axis. */
export interface ProjectionPeriods {
  /** CSS pixels across for a whole turn: the view's width exactly when it shows the full circle. */
  readonly across: number;
  /** CSS pixels down for the world's height: the view's height exactly when it shows all of it. */
  readonly down: number;
  /** CSS pixels down for each world unit of height: `down` over the world's height. */
  readonly heightScale: number;
}

/** Where a place, given by its offset from the camera, appears on screen. */
export interface ProjectedOffset {
  /**
   * Every image of the place in the view, in viewport CSS pixels; empty when none is inside it. A
   * place on a seam, or seen across a view taller than the world, has several.
   */
  readonly images: readonly ScreenPoint[];
  /** The place lies behind the camera: more than a quarter turn from where it faces. */
  readonly behind: boolean;
}

/**
 * The place a screen point shows, or why there is none. A point that has none is reported, never
 * guessed: callers decide what an `outside` or `unpickable` point means for them. A place is a
 * heading and a height, at any distance along the floor: every window standing there is drawn
 * through the point.
 */
export type PlaceResult =
  | {
      /** The point shows a place. */
      readonly kind: 'place';
      /** Angle right of the camera's heading, in radians (unwrapped when continuity is given). */
      readonly longitude: number;
      /**
       * World units above the camera's height, as the point's row says: from minus to plus half
       * the view's height in rows, never wrapped.
       */
      readonly rise: number;
      /** Bound on the error of the longitude, in radians; 0 when exact. */
      readonly error: number;
    }
  /** The point lies outside the image. */
  | {
      /** The point is outside the view, or not a finite number. */
      readonly kind: 'outside';
      /** Why, in words for diagnostics, naming the point and the image size. */
      readonly reason: string;
    }
  /** The point lies inside the image where the projection has no valid inverse. */
  | {
      /** The point is inside the view, where the projection has no inverse to give. */
      readonly kind: 'unpickable';
      /** Why, in words for diagnostics. */
      readonly reason: string;
    };

/** Continuity for interaction: the previous longitude of a drag in progress, unwrapped. */
export interface Continuity {
  /**
   * The longitude the drag's previous place reported, in radians, as {@link PlaceResult} gives it:
   * already unwrapped, so it may lie outside (-π, π].
   */
  readonly previousLongitude: number;
}

/**
 * A projection for one configuration. It maps between places of the room, given by their offset
 * from the camera in world units, and viewport pixels; it reads the view only, and keeps no state
 * of its own. Windows are drawn as cards at the image of their centre (`projectorOf`), never warped
 * by it. Screen coordinates are viewport CSS pixels with (0, 0) at the top-left corner, x to the
 * right and y down; offsets are in the right-handed, +Y-up world, and the camera looks along its
 * local -Z. Every method expects a view that passes `viewGeometryIssue` and uses this projection's
 * ID and configuration, as {@link projectionFor} checks.
 */
export interface Projection {
  /** The versioned ID of the module that created it; registration refuses any other. */
  readonly id: string;
  /**
   * What this configuration covers and how its mapping behaves. Registration checks it against
   * the module's profile (seam wrapping, exact inverse) and refuses a contradiction.
   */
  describeDomain(): ProjectionDomain;
  /** How many CSS pixels a whole turn and the world's height span on the view's image. */
  periods(view: ViewGeometry): ProjectionPeriods;
  /** Every image of the place at an offset from the camera (world units, any but none across). */
  projectOffset(offset: Vec3, view: ViewGeometry): ProjectedOffset;
  /**
   * Where the place at an offset from the camera (world units) stands on the image's plane: its
   * heading and its height each as near the camera's as the room's wraps allow, carried on past
   * the view's edges, so a point just beyond an edge lies just beyond it. A card whose centre is
   * beyond an edge can still show in part this way; its other images are whole periods
   * ({@link Projection.periods}) away.
   */
  placeOffset(offset: Vec3, view: ViewGeometry): ScreenPoint;
  /**
   * The place a viewport point shows, or `outside` for a point beyond the image or not finite. Its
   * longitude is never unwrapped; {@link Projection.interactionPlace} unwraps it for a drag.
   */
  unprojectPoint(x: number, y: number, view: ViewGeometry): PlaceResult;
  /**
   * The place under a pointer at a viewport point. With `continuity`, the longitude is unwrapped to
   * the branch nearest the drag's previous longitude, so angles stay continuous across a seam.
   */
  interactionPlace(x: number, y: number, view: ViewGeometry, continuity?: Continuity): PlaceResult;
}

/**
 * A projection kind as a module: what the scene needs to accept viewports that use it (its ID and
 * a configuration check), what negotiation needs (its profile), and a factory for configured
 * projections.
 */
export interface ProjectionModule extends ProjectionKind {
  /**
   * The contract version it implements; registration refuses any but
   * {@link PROJECTION_API_VERSION} with `UNSUPPORTED_CAPABILITY`.
   */
  readonly apiVersion: number;
  /** What negotiation knows of it; its `id` must be the module's own. */
  readonly profile: ProjectionProfile;
  /** A configuration the module accepts, used to validate it on registration. */
  readonly defaultConfig: JsonValue;
  /**
   * A projection for `config`. It throws for a configuration `configIssue` rejects; a projection
   * holds no resources, so there is nothing to release.
   */
  create(config: JsonValue): Projection;
}
