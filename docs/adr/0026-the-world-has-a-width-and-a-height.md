# 0026. The world has a width and a height, which the reader sets, a world unit the same at every view

- **Status:** Accepted; amended by [0042](0042-the-world-is-as-large-as-its-windows-need.md); amends [0025](0025-the-world-wraps-up-and-down-as-it-does-round.md) (how
  much of the world the panorama shows) and [0022](0022-the-field-of-view-zooms-as-a-lens.md) (what
  the field of view's degrees mean)
- **Date:** 2026-12-14
- **Requirements:** FR-106, FR-107, FR-109, FR-122, FR-125

## Context

The world was a flat torus with a height and no width
([0025](0025-the-world-wraps-up-and-down-as-it-does-round.md)): a turn spanned the view's width
times 360° over the field of view, whatever the view's size, and the world's height spanned the same
share of the view's height. So the room a reader had round them, and up and down, was the room
their screen had: a larger window held more, a smaller one less, and two viewers of one room had
different rooms. Changing the world's height changed no room at all, only how many pixels a unit of
height took. The reader asked for sliders that make the world wider or narrower and higher or
lower, "to increase or decrease available space in any direction" (2026-12-14), and the space has to
be the same for every viewer of the room.

## Decision

- **The world has a width.** `SceneState.world` is `{ width, height }` in world units, both set by
  `world.set` (undoable, `world.changed` saying the new world and the previous one), and kept with
  the scene; a new workspace's is `DEFAULT_WORLD`, 80 by 40. A turn round the camera spans the
  world's width, and the world's height wraps heights as before.
- **A world unit is the same pixels at every view.** The torus draws a unit the same pixels across
  and down: `CARD_PIXELS_PER_UNIT` (80) at the host's reading field of view, and `reading / θ` of
  that at a field of view θ (`torusUnit`; the host registers `torusAt(reading)`, as navigation does
  with its `readingFieldOfView`; `torus` reads at 360°). A turn spans `width × unit` pixels and the
  world's height `height × unit` (`periods`). Windows and their spacing are drawn by the same unit,
  so a window's card and the room round it agree. Nothing in the geometry reads the view's size: a
  view made larger or smaller, a side panel opened or closed, shows more or less of the world round
  its centre, every window drawn as large and as far from the others as it was.
- **The field of view stays a lens.** It zooms the room, windows and spacing alike
  ([0022](0022-the-field-of-view-zooms-as-a-lens.md)), from 24° to 360°, but its degrees are no
  longer the angle the view shows across: the view shows `viewWidth / (width × unit)` of a turn.
  Where the view is wider than a turn, or higher than the world, it shows the whole world that way
  and repeats it, its seam where the copies meet; the radar's wedge and gauge and the panorama's
  guides show the share the view holds. A projection's domain says its field of view
  (`ProjectionDomain.fieldOfView`); `horizontalCoverage`, `verticalShare`, `seamWrapping` and
  `fullCircle` are gone, and every projection's profile wraps at a seam (contract version 3).
- **The reader sizes the world.** `swf.world.size` (`Policies.resizeWorld`) gives the world a width,
  a height or both, as a preview while a control is dragged and then one undoable change. Every
  window keeps its place relative to the world: its heading, and its height's share of the world's
  height (`Swf.World.resizedHeight`), locked windows too, since the world changes round them; the
  camera keeps its own share, and follows an undo or redo of the change. The controls are
  `WorldControls` (`page.world.width`, `page.world.height`), the kit's sliders with a number to
  type, which a host places where it has room: wsb's room panel under the view's controls, the
  reference application's side panel under the inspector.
- **The least size keeps the windows apart.** `Swf.World.leastSize` decides the least size the
  world can take with the windows in it, as the panorama draws them at its field of view: no world
  narrower or lower than a window's outline, and none so small that it brings two windows to
  overlap that do not overlap now, a pair kept apart across needing the width where they would meet,
  and one kept apart down the height. Shrinking keeps every window inside the world: a heading is
  always in it, and a height keeps its share. The controls offer whole units from that least,
  rounded up, or from the world's size now when that is less, to 640 by 320, eight times a new
  workspace's world (`Swf.World.axisRange`, `WORLD_SIZE`); a size outside is refused, naming the
  axis.
- **Saved layouts migrate.** The snapshot format is `swf.workspace/4`, which holds the world's
  width. A `swf.workspace/3` snapshot restores with a width of twice its world's height: a turn
  then spans about what a view twice as wide as it is high showed of it at the reading field of
  view, so a room saved before looks about as it did.
- **Each host sizes its world for its reading.** wsb reads windows at 85°, so a unit is 80 pixels
  there and the default world, 80 by 40, spans 1511 by 755 pixels at 360°, about a desktop room
  panel. The reference application reads at the whole circle, where a unit is 80 pixels: its
  presets' world, 10 by 6 (`PRESET_WORLD_WIDTH`, `PRESET_WORLD_HEIGHT`), spans 800 by 480 pixels
  there, so the reference shows the whole circle at 360° only when its world fits the screen, as
  its panorama does on a laptop's page with both sides open; a smaller panorama shows part of it, a
  larger one repeats it. The example host opens a world 20 by 10 at its reading, 160°, a turn of
  1600 pixels.

## Alternatives

- **A width that only scales the turn to the view.** Keeping a turn at the view's width and the
  world's width a number of units round it would change how many units the view shows, not how
  much room the reader has: a window's card would keep its pixels, so the room round it would still
  be the screen's, and differ between viewers.
- **Two geometries, fitted and fixed.** A projection setting that kept the old fit for hosts
  without a reading distance would hold two meanings of the field of view, and the world's width
  would mean nothing in a fitted host.
- **A least size from the windows' own sizes only.** A world as narrow as its widest window would
  bring windows standing side by side on top of each other; the least keeps every pair that is
  apart apart.
- **Moving windows apart when the world shrinks.** Spreading them out again would change places
  the reader chose; the least size never needs it, and a height keeps its share.

## Consequences

- The room round a reader, and up and down, is the room's own, the same at every screen and for
  every viewer; a larger screen shows more of it.
- The field of view's degrees no longer say how much of the turn the view shows; the radar's wedge
  and gauge do.
- A host chooses its reading field of view and its world together: a world unit is 80 pixels at
  its reading.
- Tests: the projection's suite holds a turn and the world's height spanning the world's width and
  height in units at any field of view, a wider world drawn wider, a world smaller than the view
  repeated, and the unit at the host's reading (`packages/projections/test/torus.test.ts`); the Lean
  model's claims hold the least size and the range (`models/Swf/World.lean`); the reference
  application's suite holds the size's range, a resize previewed and committed once, the windows'
  headings and shares of the height kept, the camera following an undo, the least keeping every
  pair apart where a unit less would not, and a locked window moved with the world
  (`apps/reference/test/world-size.test.ts`); its Chromium suite drives both sliders, by the keys
  and by a drag, and finds the size after a reload
  (`apps/reference/test/browser/navigation.browser.test.ts`); the persistence suite holds the
  migration from `swf.workspace/3` (`packages/persistence/test/restore.test.ts`).

## Migration impact

A host gives `world.set` a width as well as a height, registers `torusAt(reading)` at its reading
field of view, and reads how much of the turn a view shows from `viewShares` or a projection's
`periods`, not from the field of view. A projection module declares contract version 3 and its
field of view. Saved layouts migrate on restore. Reversing this record would take the world's
width out and fit a turn to the view again.
