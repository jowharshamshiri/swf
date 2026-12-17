# Changelog of @swf/projections

Each release of @swf/projections and what it changed for those who use it. Versions follow semantic
versioning: before 1.0.0, a minor version may change the public API incompatibly and a patch
version never does; from 1.0.0, only a major version does.

## 0.1.0

The first release. The projection contract (forward and inverse mapping, placing each window's card at its projected centre, interaction rays), registration that validates a projection before use, and the equirectangular reference projection with seam-continuous inverse mapping.

The equirectangular projection has a pole band, `EQUIRECTANGULAR_POLE_BAND` (2⁻²⁶ radians), shared
by both directions of its mapping: a direction within it of straight up or down is `singular`,
imaged at the centre of its pole's row, and a point whose row lies within it of a pole unprojects
to the pole itself, with latitude ±π/2 and its column's longitude. Before, a direction counted as a
pole only within about 10⁻¹² radians, and a point a hair from the top or bottom edge could come back
from its own ray at another column. A view shows the poles when its vertical angle reaches the bands
(at least π − 2 × the band). A direction lies on a side edge or the seam to within 10⁻¹² radians of
arc rather than of longitude, so one near a pole keeps both its seam images.

A projection places each window's card: `placeDirection` gives where a direction's card is centred,
past the view's edges too, and registration probes it. `projectorOf` projects every shown surface
onto its window's card, with the viewport's representation policy; a card across the seam is drawn
at both edges, and a window or surface with a rotation of its own, or a surface not a `rect`, is
placed `approximate`. `projectGeometry`, `clipVisibility`, `Visibility` and `pickAt` are gone: the
interaction router picks on the cards. The equirectangular projection takes a `horizon` (a share of
the view's height from the top) and refuses a configuration that passes a pole.

The equirectangular projection's horizon may lie past its image's top or bottom, the image then
wholly below or above it, so long as the image reaches no further than a pole either way.

The equirectangular projection keeps the room upright at any camera pitch: it measures a direction
from the camera's heading and the horizon, and the camera's pitch moves the whole image down as it
looks up, a row of latitude for each. Rows past straight up or down unproject to that pole. A camera
turned about its line of sight (rolled) is refused with a RangeError saying by how much. The
domain's `poles` and `nonInjective` are always true, since some pitch brings a pole into any image.
`headingPitchOf` reads the pitch exactly to rounding near straight up and down.

`projectDirection` shows a pole whenever the image's rows reach that pole's band, where every point
unprojects to the pole, so a point of such a row comes back to itself; before, a view whose top or
bottom row lay within the band but a hair short of the pole showed no image of it.

The projector draws a card at the card rules' scale read at `DEFAULT_READING` where the viewport has
no representation policy, so a narrower view magnifies its cards as it spreads their places, as a
lens does (ADR 0022); a policy's scale carries a host's own reading.

The world wraps up and down as it does round
([ADR 0025](../../docs/adr/0025-the-world-wraps-up-and-down-as-it-does-round.md)). The
equirectangular projection is gone, its pole band (`EQUIRECTANGULAR_POLE_BAND`) with it: the
reference projection is `torus` (`torus/1`, `TorusConfig` `{ horizontal }`,
`DEFAULT_TORUS_CONFIG`), rows linear in height. The world has a width as well as a height
([ADR 0026](../../docs/adr/0026-the-world-has-a-width-and-a-height.md)): the torus draws a world unit the same pixels across
and down, `CARD_PIXELS_PER_UNIT` at the host's reading field of view and zoomed by the field of view
as a lens (`torusAt(reading)`, `torusUnit`; `torus` reads at 360°), so a turn spans the world's
width and the world's height its height, the view repeating the world where it shows it whole. The
contract is version 3: a projection's domain says its field of view (`ProjectionDomain.fieldOfView`)
in place of `horizontalCoverage`, `verticalShare`, `seamWrapping` and `fullCircle`, every module's
profile wraps at a seam, and a module of contract version 1 or 2 is refused, naming both versions.
A projection maps places by their offset from the camera (`projectOffset` giving a
`ProjectedOffset` with every image, `placeOffset`), unprojects a point to a place (`unprojectPoint`
and `interactionPlace` giving a `PlaceResult` of a longitude and a rise), and says the pixels a
whole period spans (`periods`, `ProjectionPeriods`: `across`, `down`, `heightScale`); `RayResult`,
`ProjectedDirection` and `RayInfo` are gone. The projector draws a card across the world's top or bottom on both, and one across
a corner four times, each copy at its own depth. The camera looks level: `cameraRotation(heading)`
takes a heading alone and `headingOf` reads it, in place of `headingPitchOf`; a tilted or rolled
camera is refused, naming it.

A viewport that shows a window maximized draws it alone: its card the whole view under its title
bar, at scale 1, so its content is laid out at the view's own size, in front.
