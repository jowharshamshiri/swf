# 0027. Windows stack on a base, edge to edge, and a window put on a stack goes at its nearer end

- **Status:** Accepted; amended by
  [0043](0043-places-are-found-on-the-wall-and-one-base-holds-several-blocks.md); amended by [0029](0029-arranging-stands-each-window-at-its-hosts-distance.md), where a host gives a stacked window a distance of its own, and by [0032](0032-windows-on-a-base-stand-on-a-spiral-or-a-stack.md), where a host may have a base's windows stand on a spiral round it instead, and by [0035](0035-windows-snap-to-each-others-edges-from-every-side.md), where the magnetic snap stands stacked windows edge to edge as a stack measures them
- **Date:** 2026-12-15
- **Requirements:** FR-125

## Context

A host stands windows that belong with another window: wsb's room stands each session a swing
starts beside the swing's own window. Its reader asked for each such window to go "on top of
whatever stack of windows the swing window is a part of", then "both above and below, which ever is
closest to the base swing window", and for arranging the room to lay every swing's windows on it
the same way (2026-12-15). Edge snapping between windows (a later change) needs the same notion of
windows resting on one another. Nothing in SWF said which windows stand on which, or where a window
put among them goes.

## Decision

- **A stack is a base and the windows resting on it.** A window rests on another above it when its
  bottom edge and the other's top edge lie within `STACK_REACH` (half a world unit) of each other,
  short or over, and its middle is above the other's; below it, the same with the edges swapped.
  Windows are their outlines, each card with its title bar as the view draws it
  (`Swf.World.Footprint`), so windows stacked edge to edge show no gap and no overlap. A stack is
  followed from its base upwards, then downwards, through the windows resting on its end that
  overlap the base across; of several resting on the end, the one reaching farthest takes it, the
  first of them on a tie; each window is taken once at most, so a stack as tall as the world ends
  where it would meet itself. Heights are compared the short way round the world's height, so a
  stack is never cut off at the world's top or bottom.
- **A window put on a stack goes at its nearer end.** It stands at the base's heading and distance,
  as wide as the base and drawn at its scale, edge to edge directly above the topmost window or
  directly below the bottommost, whichever puts its middle nearer the base's middle along the
  stack. Above wins a tie, so a window put on a base with nothing stacked on it goes immediately
  above it, and windows put on one base one after another alternate above and below it.
- **The rule is a Lean model.** `Swf.Stack` decides the stack (`stackChain`) and the place
  (`stackPlace`), with their claims proved: a stack's windows are windows given that overlap the
  base across, each taken once; a window put on it stands in the base's column, as wide, at the
  nearer end, edge to edge. `@swf/navigation` measures the outlines (`outlinesOf`) and turns the
  model's answer into a place in the room (`stackOf`, `stackedPlace`,
  `Navigation.stackedPlace`).
- **Arranging stacks what the host stacks.** A host says which window a window stands on by default
  (`WindowTraits.stackOn`). Arranging round the camera lays the circle without those windows, as it
  lays every window standing on its own, then puts each on its base's stack in the arrangement's
  order, one at a time. A window whose base is not arranged (locked, nested, gone, or itself
  stacked) stands on the circle.

## Consequences

- A host places a window it stands for another with one call, and the place is the host's to keep:
  SWF never moves a window back onto a stack after the reader moves it.
- `STACK_REACH` is generous enough for windows stood one above the other by hand. The magnetic snap
  stands them edge to edge, outlines and all ([0035](0035-windows-snap-to-each-others-edges-from-every-side.md)),
  so a window snapped onto another rests on it.
- Arranging a host that stacks nothing is unchanged.
