# 0035. Windows snap to each other's edges from every side, within ten pixels on the screen

- **Status:** Accepted; amends [0027](0027-windows-stack-on-a-base.md): the magnetic snap stands
  stacked windows edge to edge, as the stack's rule measures them; amended by
  [0040](0040-windows-group-as-shapes-do-in-a-vector-editor.md): what moves together snaps as one
- **Date:** 2026-12-16
- **Requirements:** FR-125, UX-007

## Context

Readers asked for windows that come close to snap together from every direction, so putting
windows side by side or stacking them is easy, and for taking them apart to be as easy
(2026-12-15). Magnetic positioning already snapped a moved window to its neighbours, but its edge
reach was in world units, so it reached a different number of pixels at every zoom and distance.
It kept a gap between snapped edges. It measured a window's card without its title bar, so stacked
windows overlapped by a bar. It lined up only centres, snapped no resize, and offered no way to
drag without snapping. Nothing on the screen showed what had snapped.

The room is a torus. It draws a heading at the same place across the view and a height at the same
place down it, whatever a window's distance; only a window's size depends on its distance. So
edges compared by the heading and height they are drawn at meet on the screen, whichever windows
stand nearer.

Desktop window managers and design tools agree on most of this. KWin and openbox snap a window's
edge to another's within 10 pixels by default. Windows' Snap and macOS's tiling stand windows edge
to edge with no gap. Figma snaps edges and centres, draws a line along what lines up, and drags
freely with Ctrl (⌘ on a Mac) held. VS Code's sashes snap to their neighbours'. The keys a page
can be given are limited: openbox takes Alt with a drag to move windows, and GNOME takes Super.
SWF's takeover key is Alt, which takes a window by its content.

## Decision

- **A window is its outline as drawn:** its card with its title bar, measured by the angle and
  the height it spans on the screen. Headings are compared a turn apart and heights the world's
  height apart, the short way round, so a neighbour across a seam is as near as it looks.
- **What a neighbour offers.** A neighbour offers its facing edge (left to right, right to left,
  top to bottom, bottom to top) when the two overlap on the other axis, so the edges meet flush,
  short of each other or over. It offers its like edge when the two stand side by side (tops and
  bottoms level) or one on the other (lefts and rights in line), their facing edges within reach.
  Its centre is offered too. The room's spokes (every 15° round the camera) and rings stay.
- **The reach is 10 CSS pixels on the screen** (`SnapSettings.reach`), the same at any zoom and
  any distance, for a neighbour's snaps and the spokes alike: a spoke takes a heading only within
  10 pixels across, and the separate angle it had is gone. Flush edges meet with no gap
  (`padding` defaults to none).
- **Rings are measured in the room, and only while the distance changes.** A ring is offered only
  while the gesture takes the window nearer or farther (Shift with a drag, the wheel during a move,
  a drag on the map), within `SnapSettings.ring`, 0.3 world units. A drag across the screen keeps
  the window's distance, so no ring moves it. A distance is a depth, not a place on the screen: the
  panorama shows it only as a card's size, which semantic depth keeps nearly the same at every
  distance and which is held at its least or most for far and near windows, so a reach in pixels
  would pull a window onto a ring from two units away with nothing seen to move.
- **Which wins, on each axis.** A neighbour's snap within reach wins over the room's: a window
  brought near another meets it, whatever spoke lies near. Of the neighbours' snaps, the nearest
  wins. On a tie, a flush edge wins, then a level edge, then a centre. With no neighbour's snap in
  reach, the nearest spoke or ring wins.
- **A resize snaps only the edges it drags,** and moves only them. The window grows or shrinks by
  the difference and its centre by half of it, so the opposite edge stays where the pointer put
  it. The result is committed once, when the pointer is released.
- **Taking windows apart.** The snap is worked out at every sample from where the pointer would
  put the window, so a window dragged more than the reach past its neighbour's edge moves exactly
  with the pointer, and nothing it then comes to pulls it more than the reach. Nothing is glued: each window moves on its own. Ctrl, or ⌘ on a Mac (Meta, as
  the Mac's pages report it), drags freely. The key is read at every sample, so pressing or
  releasing it mid-drag frees the window or snaps it again. A window picked up does not snap until
  the pointer has moved more than the reach from where it pressed, so a window that already stands
  near another does not jump when it is picked up.
- **A guide line shows what holds:** 2 pixels wide, in the UI kit's focus-border colour, over the
  windows. It runs along where the edges meet, or the edges or centres line up, from the far end of
  one window to the far end of the other. It is gone as soon as the snap lets go.
- **The rule is the Lean model `Swf.AppSnap`.** Its claims are proved: a flush snap puts the edge
  exactly on its neighbour's facing edge (`flush_edge_meets`), and a level snap exactly level
  (`level_edge_meets`). A resize snaps only an edge it drags (`resize_snaps_a_dragged_edge`). A
  free drag goes exactly where the pointer takes it (`free_drag_follows_the_pointer`). A
  neighbour's snap within reach wins, and the nearest of its kind wins (`nearest_wins`). A spoke
  turns a window no more than the reach, and a ring moves it no more than the ring threshold
  (`room_snaps_within_reach`). A gesture that does not change a window's distance never moves it
  nearer or farther (`distance_kept_unless_changed`).
- **Not snapped.** The side panels and the Focus view do not snap. A window dragged on the map
  snaps to the windows as the panorama draws them, as before.

## Alternatives

- **A reach in world units:** what magnetic positioning had. The pixels it reached changed with the
  lens and with each window's distance, so a window snapped from afar at one zoom and not at all
  at another.
- **Spokes within an angle,** 2° as before: at the 85° lens wsb's room opens at, 2° is some 38
  pixels, so a window pulled 10 pixels clear of a neighbour jumped on to a spoke.
- **Rings in pixels,** by how far a window's edges move when it is drawn at the ring: where a card
  keeps nearly one size, every ring was within reach, and a sideways drag moved windows out to
  rings.
- **The nearest snap of any kind:** the agreed rule at first. With the room's spokes on, a spoke a
  few pixels nearer than a neighbour's edge took the axis, and a window brought beside another
  sometimes landed off its edge.
- **Alt to drag freely,** as openbox and many Linux desktops use it: Alt is SWF's takeover key, and
  openbox takes Alt with a drag before the page sees it.
- **Glued windows that move together:** neither the operating systems nor Figma glue snapped
  windows. A group would need a selection of its own, which SWF does not have.
- **Snapping the resize about the centre:** moving both edges by the snap would move the edge the
  reader did not drag.

## Consequences

- Side-by-side and stacked windows line up with no gap and no overlap, title bars included. A
  window stood flush on another rests on it as a stack sees it ([0027](0027-windows-stack-on-a-base.md)).
- `SnapSettings.linear` is gone and `reach` (pixels) takes its place. A patch naming `linear` is
  refused as an unknown setting.
- Each axis now prefers a neighbour's edge or centre to a spoke. `SnapSettings.angular` is gone:
  a patch naming it is refused. A plain drag no longer takes a window out to a ring.
- Tests: `apps/reference/test/magnetic.test.ts` drives a snap from each of the four sides, level
  edges, windows at different distances, a pull-apart, a slow pull-apart with the spokes on at
  85°, the free key, two zooms, the seam, a slow pass, spokes and rings, and a resize. `navigation.browser.test.ts` checks the guide line in Chromium.

## Migration impact

Saved layouts are unchanged: the snap is applied when a window moves, and no snapshot holds it. A
host that configured `snap.linear` sets `snap.reach` in pixels instead. A host that wants the old
gap sets `snap.padding`.
