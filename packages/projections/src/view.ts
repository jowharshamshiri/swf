import type { Quat, Vec3 } from '@swf/math';
import { quatFromAxisAngle, quatMultiply, quatRotate } from '@swf/math';

/**
 * A camera rotation from a heading (radians to the right of the -Z axis, about +Y) and a pitch
 * (radians above the horizon). A camera looks along its local -Z with +Y up. Any finite angles are
 * accepted, beyond a turn or past straight up included; the rotation is a new value.
 *
 * @throws RangeError when either angle is not finite.
 */
export function cameraRotation(heading: number, pitch: number): Quat {
  if (!Number.isFinite(heading) || !Number.isFinite(pitch)) {
    throw new RangeError(
      `heading and pitch must be finite (got ${String(heading)}, ${String(pitch)})`,
    );
  }
  return quatMultiply(quatFromAxisAngle([0, 1, 0], -heading), quatFromAxisAngle([1, 0, 0], pitch));
}

/**
 * The heading and pitch a camera rotation looks along, as {@link cameraRotation} defines them;
 * heading is in (-π, π] and pitch in [-π/2, π/2]. Looking straight up or down, the heading is that
 * of the camera's up vector, so it stays defined.
 */
export function headingPitchOf(rotation: Quat): {
  /** Radians to the right of the -Z axis, about +Y. */
  heading: number;
  /** Radians above the horizon. */
  pitch: number;
} {
  return lookOf(quatRotate(rotation, [0, 0, -1]), quatRotate(rotation, [0, 1, 0]));
}

/**
 * The heading and pitch of a camera looking along the unit vector `forward` with the unit vector
 * `up` as its up, as {@link headingPitchOf} gives them.
 */
export function lookOf(
  forward: Vec3,
  up: Vec3,
): {
  heading: number;
  pitch: number;
} {
  const horizontal = Math.hypot(forward[0], forward[2]);
  // The angle above the horizon from both parts, exact to rounding near straight up or down too,
  // where an arcsine of the upright part alone loses half the digits.
  const pitch = Math.atan2(forward[1], horizontal);
  if (horizontal > 1e-9) {
    return { heading: Math.atan2(forward[0], -forward[2]), pitch };
  }
  // Straight up, the camera's up vector points along its heading; straight down, against it.
  const sign = forward[1] > 0 ? -1 : 1;
  return { heading: Math.atan2(sign * up[0], -sign * up[2]), pitch };
}
