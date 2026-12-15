# 0025. The world wraps up and down as it does round: the camera moves up and down it, looking level

- **Status:** Accepted; supersedes [0021](0021-the-camera-looks-up-and-down.md), the room's
  bounded heights of [0015](0015-one-room-with-windows-drawn-as-flat-cards.md) and the span down
  of [0022](0022-the-field-of-view-zooms-as-a-lens.md); its periods amended by
  [0026](0026-the-world-has-a-width-and-a-height.md), the world having a width and a unit the same
  at every view
- **Date:** 2026-12-14
- **Requirements:** FR-106, FR-107, FR-109, FR-122, FR-123, FR-125

## Context

The room wrapped round the camera and was bounded up and down: a window stood from 3 units below
the camera's level to 4 above it, and the camera looked up and down from straight down to straight
up ([0021](0021-the-camera-looks-up-and-down.md)). A reader carrying a window down past the view's
bottom found it stopped at the room's floor, and one panning the view up found it stopped at
straight up. Round the camera, neither stopped: a window carried past the right edge came in at the
left, and the view turned without limit. The reader asked for the same in every direction, a
window moved and the view panned without limit up and down as round (2026-12-14).

Looking up and down cannot wrap: past straight up the camera tips over and the room turns upside
down. A world that wraps up and down is a flat torus: its heading wraps by a turn, its height by the
world's height, and the camera moves along both.

## Decision

- **One rule wraps both axes.** `Swf.Room.wrap v period` brings a value into
  `[-period / 2, period / 2)`: a heading by a turn (`wrapHeading`), a height by the world's height.
  A window's place (`RoomPlace`) is its heading, its distance along the floor and its height, and
  `keepInRoom` wraps the heading and the height and keeps the distance within the floor's nearest
  and farthest (`RoomLimits`: `nearest`, `farthest`, `height`). Every move of a window wraps by it:
  a drag (`dragStep`), the wheel along the floor, a drop on the map, the keys, a pose, a snap.
- **The world has a height.** `SceneState.world.height`, in world units, set by `world.set`
  (undoable, `world.changed` saying the new height and the old) and kept with the scene; by default
  `DEFAULT_WORLD.height`, 40. A host whose cards are drawn smaller per unit sets a smaller world, as
  the reference application's presets set 12 (`PRESET_WORLD_HEIGHT`).
- **The camera moves up and down the world, looking level.** The camera's height is its position's
  `y`, any value, read wrapped by the world's height (`cameraHeight`). Its rotation is a heading
  alone (`cameraRotation(heading)`); a camera tilted or rolled is refused by the projection, naming
  it. Every way that pitched the camera moves it instead: a drag on the room's background up or down
  (a drag down moves it up, the picture following the pointer), Alt with Up and Down
  (`camera.raise`, the `raise` step, a world unit), the view's height slider and `swf.view.height`.
  It is view state, never undone. Bringing a window into view moves the camera to the height that
  shows the window's outline, title bar included, wholly, centred, or with the title bar at the
  view's top when it is taller than the view (`Swf.Room.revealHeight`); some height always does, so
  nothing falls back to focus. Focus stands the camera at its window's height, its outline in the
  view's middle.
- **The panorama is the torus.** The projection `torus/1` takes the field of view across
  (`horizontal`) alone. The view shows the same share of the world's height down as of the turn
  across: a whole turn spans `width / share` pixels across and the world's height `height / share`
  down, `share` being the field of view over 360°. At 360° the view shows the whole world both ways
  and its edges meet: left with right, top with bottom. Rows are linear in height, a unit of height
  the same pixels at every height (`heightScale`); a window's card keeps its size and stands
  upright. A window across a seam is drawn on both sides of it, and one across a corner four times:
  the projector draws each copy a whole period away on either axis, each at its own depth.
- **The pointer wraps at the top and bottom as at the sides.** The wrapped cursor brings a pointer
  carried past an edge back in by whole periods along each axis the view shows whole
  (`Swf.AppCursor`: `WrapFrame.wrapsAcross`, `wrapsDown`), and asks for the pointer lock at the top
  and bottom edges as at the sides.
- **Snapping lines rows up instead of the horizon.** The world has no horizon to line up with:
  a window's centre lines up with a neighbour's column (heading) or row (height), the rows compared
  the short way round the world (`Swf.AppSnap`, given the world's height).
- **The overview and the radar show the unrolled torus.** The overview lays every window across by
  its heading and down by its height above the camera's, the short way round, the camera's height
  across the board's middle and the world's seam at its top and bottom. The radar has a gauge at its
  right: the world's height round the camera, the share the view shows, each window a tick.
- **Saved layouts migrate.** The snapshot schema is `swf.workspace/3`, which holds the world. A
  `swf.workspace/2` snapshot restores through the migration: its panorama becomes `torus/1` at its
  field of view across, a pitched camera is levelled with a warning naming it and its pitch, and the
  world is the default height. A window's position is kept as it was saved.

## Alternatives

- **Keep the pitch and wrap only the windows.** A window carried past the room's floor would come
  in at its ceiling, but the view would still stop at straight up and down: the reader asked for
  both.
- **Wrap the pitch over the poles.** Past straight up the camera tips over and the room is drawn
  upside down; a reader cannot follow it as looking.
- **Rows by elevation, as the equirectangular panorama drew them.** A height's row would depend on
  the window's distance, so a window's place down the view would change as it moved out along the
  floor, and the world's height would span a different number of rows at each distance: no one
  period to wrap by.
- **A world's height of its own field of view down.** A second field of view would be a second
  zoom: heights and widths zoomed apart, and a second slider for the same lens. The share of the turn
  shown across is the share of the height shown down.
- **Wrap up and down only at 360°.** That is what follows from the share: narrower, the view shows
  less than the world's height, and panning past it moves the camera on, as turning does.

## Consequences

- A window can be moved and the view panned without limit in every direction, by every input that
  moves either, and a window anywhere in the world can be brought into view by any control that
  brings one.
- The world's height is one parameter of the same wrapping rule as the turn: a host sizes its world
  by `world.set`, the turn being fixed.
- Looking up and down is gone: `camera.pitch`, `swf.view.pitch` and the pitch slider are replaced
  by `camera.raise`, `swf.view.height` and the height slider; `headingPitchOf` by `headingOf`;
  `ROOM_LIMITS` by `ROOM_FLOOR` and the world's height; the equirectangular projection by the torus.
- Tests: the projection's suite holds the periods, rows linear in height, the seam images at the
  top and bottom and the four at a corner, and a tilted camera refused
  (`packages/projections/test/torus.test.ts`, `projector.test.ts`); the interaction suites hold a
  window dragged past the world's bottom into its top and the camera moved up and down it by the
  drag and the keys (`packages/interaction/test/gestures.test.ts`, `room.test.ts`,
  `commands.test.ts`); the persistence suite holds the migration from `swf.workspace/2` and a
  window's height and the world's kept through a save and a restore
  (`packages/persistence/test/restore.test.ts`); the cursor model's suite holds the top and bottom
  wrap (`apps/reference/test/wrapped-cursor.test.ts`); the reference application's Chromium suite
  carries a window past the view's bottom into its top with the pointer locked and with the lock
  refused, finds it there after a reload, and moves the camera up the world past its top looking
  level (`apps/reference/test/browser/policies.browser.test.ts`); the navigation host's Chromium
  suite brings a window high or low in the world into sight by every way the camera moves and every
  way a window is brought into view, and moves the camera on through the world's top
  (`examples/navigation-host/test/height.browser.test.ts`).

## Migration impact

A host that set a camera's pitch gives a rotation of a heading (`cameraRotation(heading)`) and moves
the camera's position up and down instead; a host that used `equirectangular/1` registers `torus`
and gives `torus/1` its field of view across. Saved layouts migrate on restore, their pitched
cameras levelled with a warning. Reversing this record would take the world's height and the
camera's height out, bound the room's heights again and bring the pitch back.
