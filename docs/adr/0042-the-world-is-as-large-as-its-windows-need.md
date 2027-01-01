# 0042. The world is as large as its windows need, and changes size at its seam

- **Status:** Accepted; amends [0026](0026-the-world-has-a-width-and-a-height.md) (what the reader
  sets, and where windows stand after a change of size) and
  [0018](0018-a-hosts-own-changes-outside-the-history.md) (what undo does past a change kept outside)
- **Date:** 2027-01-01
- **Requirements:** FR-020 to FR-032, FR-106, FR-122, FR-125

## Context

The world had a width and a height the reader set
([0026](0026-the-world-has-a-width-and-a-height.md)). A reader whose windows needed more room had to
notice it, and make it. A block of columns longer than the world was high met its base from the
other side, and a window with no place left was refused. The world is to make room by itself: as
large at all times as its windows need where they stand, and no larger than it has to be.

A change of size could not simply be made for the reader. It kept every window at its _share_ of
the world, so windows standing edge to edge came apart as the world grew. Across, it kept headings,
so neighbours drew apart. And a change kept outside the history touched every window, so the
reader's next undo was refused as stale.

## Decision

- **The world is a wall, joined at a seam.** `SceneState.world` holds, beside its size, its `middle`,
  a point in world units; the seam is opposite it. Cut open there, the world is a wall, and a
  window's place is so many world units across and up. `world.set` changes the size at the seam:
  every window and camera keeps its place on the wall, its size and its distance. Across, the same
  place is another heading in a wider world, so windows and cameras turn with it; heights are
  places on the wall already.
- **The size follows the windows.** Navigation fits the world after every commit that changed its
  windows, its size or its least (`Swf.World.fitAxis`, `fittedWorld`). Along each axis it is what
  the windows span as drawn, from the first edge of any to the last, and the host's `worldGap`, in
  whole units; or the world's `least`, when that holds them. Each window is measured as it is drawn
  in full, so neither what the camera shows, how large the view is nor what semantic depth shows of
  a window enters. While a preview is open the fit waits for it to end, so nothing being
  dragged jumps.
- **The seam stays, unless moving it saves growing.** When the windows no longer fit at the seam,
  a window carried across it say, and another line, past the edge of a window, is free with the
  world's size as it is, that line becomes the seam. Otherwise the world grows at the seam it has.
- **The reader sets the least.** `swf.world.size` and `WorldControls` set `world.least`, from a unit
  to 640 by 320, in steps of a unit, whatever the windows need, and the controls say the size the
  world has now. It is one undoable change.
- **Undo goes past a fit.** A change of size kept outside the history is carried into every recorded
  step that stands in the world it changed: each step's windows are set down anew at their places
  on the wall. So no step becomes stale by it, each puts its windows back where they stood on the
  wall, and the world keeps the size it has. Undoing a change of the least gives the least back, in
  a world never so small that a window standing now would pass the seam.
- **Exact numbers.** The fit is decided in whole ticks, a millionth of a unit, and its claims are
  proved on them: the size is the least or more; it holds every window and the gap; no smaller whole
  size would; windows clear of each other before are clear after; the seam moves only to where the
  size holds the windows; the world grows only when it must.
- **Saved layouts migrate.** `swf.workspace/6` holds the least and the middle. A `swf.workspace/5`
  snapshot restores with the size it had as its least and its middle straight ahead, every window
  and camera where it was.

## Alternatives

- **Keep each window's share, and grow by that.** Every distance would change at every growth, and
  blocks edge to edge would come apart.
- **Grow evenly round the camera, or beside the window that needs it.** The windows on one side of
  it would move in the view.
- **Close the gap a closed window leaves in the middle.** The windows beyond it would move. The
  world comes back when its outermost windows close.
- **Places across in world units in the scene, in place of headings.** A change of size would then
  touch no window, but every transform, gesture, projection and saved layout would change meaning.
- **Clear the history at each fit.** The reader would lose the undo of their own moves whenever a
  window opened.
- **Hold a world that lacks a free line as it is.** A wall with no seam has no end to grow at.

## Consequences

- A heading is a share of the turn, and means another number of units once the world's size
  changes. A host that keeps places of its own keeps them in units across (`heading / 2π × width`).
- `world.changed` is sent also when the middle or the least alone changes.
- A wider world shows less of itself at the widest field of view; the radar shows it whole.
- `Swf.World.leastSize`, `axisRange` and `resizedHeight` are gone: no size is refused for what the
  windows need.
- Tests: `packages/core/test/world.test.ts` holds places through a change of size, in a turned group
  and at the seam, and undo past it; `apps/reference/test/world-size.test.ts` holds the fit, its
  coming back, the seam, a preview it waits for, and the least; the Chromium suite drives the
  sliders and finds the size after a reload; the persistence suite holds the migration.

## Migration impact

A host that set the world with `world.set` sets its least by it too, and may give a smaller one. One
that gave navigation no `worldGap` has a world that grows only when its windows span more than it.
A host that read `worldSize().least` for what its windows need reads `worldSize().world` instead.
Reversing this record would take the fit, the middle and the least out and keep shares again.
