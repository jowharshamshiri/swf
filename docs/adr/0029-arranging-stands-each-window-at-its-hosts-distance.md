# 0029. Arranging stands each window at the distance its host gives it, stacked windows included

- **Status:** Accepted; amended by
  [0044](0044-a-new-window-stands-by-what-it-belongs-to.md); amended by [0032](0032-windows-on-a-base-stand-on-a-spiral-or-a-stack.md), where `Navigation.stackedPlace` becomes `Navigation.placeOnBase`, following the base's style
- **Date:** 2026-12-16
- **Requirements:** FR-125

## Context

Arranging round the camera laid the windows standing on their own over three rings in turn, the
first near, the next in the middle, the next far, and stood each stacked window at its base's
distance (ADR 0027). How far out a window stood, and so how large it was drawn, came from its place
in the arrangement's order, never from what it is: a swing's window landed on the far ring or the
near one depending on how many windows were sorted before it, and its workers with it. wsb's reader
asked for each kind of window to have a distance of its own, swings near and workers farther, so a
swing reads the same size however many workers it has, and for the distances to be the reader's
to set (2026-12-15).

## Decision

- **A host gives each window's distance.** `WindowTraits.arrangeDistance(node, state)` is how far
  out along the floor arranging stands a window, in world units within the room's floor
  (`ROOM_FLOOR`). A host gives it from what the window is (wsb, from its window's type); arranging
  refuses a distance outside the floor with a RangeError naming the window.
- **On the circle, at the camera's height.** With a host's distances, every window on the circle
  stands at its distance, spread evenly round it as before, at the camera's height: nothing about
  its place round the circle or its stack changes how far out it stands.
- **A stacked window at its own distance, beside its base as the camera sees it.** A window put on
  a stack stands at the base's heading at a distance of its own (`stackedPlace`'s `floor`,
  `Navigation.stackedPlace(baseId, height, floor)`), as wide as the base in world units, edge to
  edge at the stack's nearer end as the view draws the two (`Swf.Stack.stackPlace`, measured on
  the outlines as drawn). A window farther out than its base is drawn smaller, in the middle of the
  base's column, so a base's stack stays beside it in the view at any distances. The Lean model is
  unchanged: it decides the stack and the place on outlines as drawn, whatever distance drew them.
- **Ends as far are a tie, however they were rounded.** The windows' places carry rounding, so the
  two ends of a stack of a window above its base and one as high below it lie a few units in the
  last place apart, which sent the next window below where ADR 0027 puts it above. `Swf.Stack`
  takes the ends as a tie when they lie no farther apart than `Swf.Room.readTolerance`
  (`takesAbove`), and proves that a window goes above whenever its middle is no farther there.
- **One path for both.** `arrangedAround` takes `ArrangeDistances`: the distance and rise of a
  window by its place round the circle, and the distance of a stacked window, null for its base's.
  `hostDistances` is the host's distances; `ringDistances(ARRANGE_RINGS)` is the three rings and
  the base's distance, which a host that gives no distances arranges by, as before.

## Alternatives

- **Keep the distances in the scene.** A setting of the workspace, saved with it, would need SWF to
  know a host's kinds of window. The host knows them and keeps its own settings (wsb keeps them
  with the room, in its saved snapshot), so SWF asks for a distance and keeps none.
- **Stand a stacked window as wide as its base as drawn.** It would grow in the world the farther
  out it stood, and a worker set farther to read smaller would read as large as its swing.

## Consequences

- A swing's window is drawn the same size whether it has no workers or many, and a host can test
  it by measuring the two.
- A window the reader moves after arranging, or brings nearer or farther, keeps its place until
  the next arrangement: arranging is the one act that sets the distances.
- Tests in `apps/reference/test/stack.test.ts` stand windows at the host's distances whatever
  their stacks, put a window on a stack at a distance of its own, put the third of three windows
  above on a tie rounding had broken, and refuse a distance outside the floor.

## Migration impact

`arrangedAround` takes `ArrangeDistances` in place of its rings: a caller with rings passes
`ringDistances(rings)`. Saved layouts are unchanged.
