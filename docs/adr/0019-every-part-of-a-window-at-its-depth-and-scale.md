# 0019. Every part of a window at its depth and its card's scale

- **Status:** Accepted; supersedes the title bars drawn over every card, reached over nearer cards
  and drawn 24 pixels high whatever the card's scale, of
  [0016](0016-title-bars-and-live-content-keeping-its-input.md); amended by
  [0030](0030-a-title-bar-keeps-a-least-size.md): a title bar is drawn at its card's scale down to
  its least size, and kept at that over the top of a card drawn smaller; amended by [0037](0037-one-view-and-a-window-in-focus-over-it.md): the overview, the map and the strip are gone
- **Date:** 2026-11-29
- **Requirements:** FR-102, FR-103, ARCH-013

## Context

A window's title bar was drawn in one layer over every card, so a farther window's bar lay over a
nearer window's content, and picking ordered a bar before every other hit however near, never
occluded. The bar was 24 CSS pixels high whatever its card's scale, so a far window's bar stood as
large as a near one's over a card a fraction of the size, and the card itself had no ground: where a
nearer card showed none of its surfaces, what lay behind it showed through and took the press.
Everything else of a window, its content, frame and resize band, followed its place and depth. A
host asked for everything that belongs to a window to follow the window's place in the space, as
the window does: a nearer window covers all of a farther one, and a window drawn smaller is drawn
smaller in all its parts (2026-11-29).

## Decision

- **A window's parts lie at its depth.** Each window's card has a ground in the `ground` ink under
  its surfaces, stacked right before its first fragment; its chrome, the title bar and the frame
  with its resize handles, is stacked right after its last fragment. Both renderers draw them so
  (the geometry renderer's drawn layer names the fragment it stacks before, `before`, or after,
  `after`). A nearer window covers every part of a farther one; brought nearer than another, a
  window covers it in turn. The window a view brings in front (the one focus shows) is drawn after
  every other, all of it.
- **Picking agrees.** `Swf.Arbitration` gives a title bar no layer of its own: it is occluded by a
  nearer occluding hit as any other hit is (`titleBar_hidden_by_nearer`), and what is drawn and not
  occluded ranks before what is occluded (`unoccluded_before_occluded`). A surface under its own
  window's bar still does not count (`titleBar_covers_own_surface`).
- **A window's parts are drawn at its card's scale.** The title bar is `TITLE_BAR_HEIGHT` (24) CSS
  pixels high at the card's scale, its name written at that scale, whatever decides the scale (the
  card rules, a host's reading distance, focus). Focus fits a window's outline, its bar at the
  card's scale, into the view.
- **The pointer keeps its own sizes.** The resize band (8 pixels out and 4 in for a mouse, 16 and 6
  for a finger) and a finger's reach of 20 pixels above the bar as drawn are the pointer's, the same
  at any distance (`WINDOW_HANDLES`). A window too small to press, or wholly covered, is reached from
  the views that list windows (the radar, the overview, the map and the focus strip) and from the
  keyboard.

## Alternatives

- **Title bars over every card, as before.** A farther window's bar covers a nearer window's
  content: the picture contradicts the room's depth, and a press meant for the nearer window's
  content moves the farther one.
- **Bars at their window's depth, kept 24 pixels high.** A far window's bar stands as large as a
  near one's above a small card and reads as a different thing from the window; the window no
  longer shrinks with its distance as one piece.
- **Bars scaled, with a 24 pixel minimum.** Below the scale where the minimum binds, the bar stops
  shrinking while the card goes on, so the window again is not drawn as one thing; the views that
  list windows already reach every window at any distance.
- **No card ground, the card's margin left clear.** What a nearer card hides would show through
  its margin and take the press there, natively, though picking gives the press to the nearer card.

## Consequences

A window behind a nearer card is no longer reached by its bar: it is reached by what of it shows,
or from the radar, the overview, the map, the focus strip or the keyboard. A far window's bar is
smaller than a mouse's minimum target, by the host's choice, so the views that list windows stay the
way to reach any window. The decisions are proved in Lean (`Swf.Arbitration`). Tests: picking a bar
under a nearer card and after the two swap, and a bar's size at its card's scale
(`packages/interaction/test/pick.test.ts`); the layers' order in both renderers
(`packages/backend-geometry/test/renderer.test.ts`, `drawing.browser.test.ts`); and the page's own
hit-testing at every point where a part of one window overlaps a part of another, before and after a
swap (`packages/backend-dom/test/browser/depth.browser.test.ts`).

## Migration impact

`titleBarOf`, `outlineOf`, `bandEdgeAt` and `bandZones` take a card's place (`CardPlace`: its
rectangle, representation and scale, which a projected fragment carries) in place of a rectangle
and a representation. `HandleSizes.titleBar` is `barReach`, the pointer's reach above the bar as
drawn. The renderers' layers of title bars (`overlay:bars`, `overlay:front-bars`, and the DOM's
`data-swf-layer="title-bars"`) are gone: each bar is in its window's chrome (`chrome:<node>`), and
each card has a ground (`ground:<node>`, the DOM's `data-swf-layer="ground"`). A drawn layer of the geometry renderer
has `before`. `WindowFrame` has the card's `scale`. Reversing this record would put the bars back in
a layer over every card, give `Swf.Arbitration` a layer for them again and fix their height.
