import type { Quat } from '@swf/math';
import { quatFromAxisAngle, quatRotate } from '@swf/math';

/**
 * A camera rotation from a heading: radians to the right of the -Z axis, about +Y. A camera in the
 * room always looks level: it looks along its local -Z with +Y up. Any finite heading is accepted,
 * beyond a turn included; the rotation is a new value.
 *
 * @throws RangeError when the heading is not finite.
 */
export function cameraRotation(heading: number): Quat {
  if (!Number.isFinite(heading)) {
    throw new RangeError(`a heading must be finite (got ${String(heading)})`);
  }
  return quatFromAxisAngle([0, 1, 0], -heading);
}

/**
 * The heading a camera rotation looks along, as {@link cameraRotation} defines it: radians to the
 * right of the -Z axis, in (-π, π]. A rotation that does not look level gives the heading of its
 * forward vector's horizontal part, or, looking straight up or down, of its up vector.
 */
export function headingOf(rotation: Quat): number {
  const forward = quatRotate(rotation, [0, 0, -1]);
  if (Math.hypot(forward[0], forward[2]) > 1e-9) {
    return Math.atan2(forward[0], -forward[2]);
  }
  const up = quatRotate(rotation, [0, 1, 0]);
  const sign = forward[1] > 0 ? -1 : 1;
  return Math.atan2(sign * up[0], -sign * up[2]);
}
