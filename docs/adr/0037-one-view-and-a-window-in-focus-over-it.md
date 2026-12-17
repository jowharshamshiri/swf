# 0037. One view: the room, and one window in focus over the whole of it

- **Status:** Accepted; amends [0002](0002-canonical-scene-separate-from-presentation.md),
  [0014](0014-navigation-as-a-framework-package-and-kit-controls.md),
  [0019](0019-every-part-of-a-window-at-its-depth-and-scale.md),
  [0023](0023-attention-marks-as-view-state.md) and
  [0036](0036-what-navigation-says-stands-in-one-status-line-in-the-hosts-head.md): the view modes
  are gone
- **Date:** 2026-12-17
- **Requirements:** FR-120, FR-124, FR-128, FR-129

## Context

Navigation showed the one scene four ways, switched across the top of the centre: the panorama;
focus, which turned the camera to face a window, drew its card larger and laid a strip of every
other window under it; the map, the scene from above over the panorama; and the overview, every
window as a card on an unrolled board beside a search. wsb's reader found focus useless as it was
(the window not given the view, the strip taking a third of it) and asked for one view: the
panorama, with no name and no switch; focus as one window maximized to the whole view, from a
button on its title bar, pressed again to give the panorama back as it was, with next and previous
among the windows at the same distance from the camera; no map; and of the overview only its
search, which the host's own search now does (2026-12-17).

## Decision

- **One view.** A viewport's record no longer holds a view mode. It holds the window it shows
  maximized, `maximized`, or null: view state, never undone, an active and visible window, cleared
  when that window is removed, hidden or archived. The snapshot format is `swf.workspace/5`, whose
  step from `/4` drops the mode, naming a viewport that showed another than the panorama in a
  warning.
- **Focus draws one window over the whole view.** The projector draws the maximized window's card
  as the viewport under its title bar, at scale 1, so its content is laid out at the view's own
  size, and draws no other window. The camera, the field of view and every window are left as they
  are, so leaving the focus shows the room exactly as it was, by construction.
- **Focus is on every title bar.** Navigation's own focus button stands beside its close on every
  window's bar while the focus capability is on; on the window in focus previous and next stand
  before it and it gives the room back. A double press on a bar does the same
  (`Swf.AppFocus.doublePress`).
- **Next and previous stay at one distance.** They go to the next or previous window at the
  focused one's distance from the camera, the host's distance for it (`arrangeDistance`) or how
  far it stands along the floor, in the panorama's order round the camera, wrapping
  (`Swf.AppFocus.focusRound`, `focusStep`, with their claims proved).
- **The room holds still while a window is in focus.** The keys that would move it are unbound (the
  arrows step the focus instead), a drag on the focused window's bar or frame moves nothing, the
  wheel scrolls only content that takes it, and going to a window from a list moves the focus.
- **Removed whole:** the map mode and its view (the radar keeps the room from above), the overview
  and its board, the focus strip, the mode switcher and the mode machine (`Swf.ViewMode`), the
  view's transitions into and out of focus, the 'map' capability and experiment, and the content
  pictures only the strip and the overview drew.

## Alternatives

- **Keep the modes and add maximize as a fifth.** The reader asked for none: a switch that offers
  views nobody uses costs the head its room and the reader a choice.
- **Maximize by resizing the window in the world.** It would be a change of the scene, undone and
  saved with it, and the panorama could not come back exactly after another change in between.

## Consequences

- A host's kept layouts migrate on restore; a host that switched modes (`swf.mode.switch`) uses
  `swf.focus.*` and `Navigation.view`.
- Tests: the projector draws a maximized window alone over the view; the core keeps it only while
  it is an active, visible window; the title bar's focus button maximizes, previous and next step
  within the distance and wrap, and the room comes back exactly
  (`packages/navigation/test/browser/title-buttons.browser.test.ts`); the snapshot step's fixtures.

## Migration impact

Reversing it would bring back a stored view per viewport and a migration of `maximized` into it.
