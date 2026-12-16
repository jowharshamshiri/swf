# 0028. Zooming goes toward the pointer, and a pinch over the view is the view's

- **Status:** Accepted; amends [0022](0022-the-field-of-view-zooms-as-a-lens.md); amended by
  [0031](0031-a-window-too-small-to-read-takes-no-wheel.md): a window too small to read takes the
  wheel as the background does; amended by
  [0034](0034-the-zoom-key-zooms-the-view-over-any-window.md): live content is offered no wheel
  with the zoom key
- **Date:** 2026-12-16
- **Requirements:** FR-106, FR-110, FR-125

## Context

The wheel over the room, and a trackpad's pinch over it, zoomed the panorama's field of view
([0022](0022-the-field-of-view-zooms-as-a-lens.md)) about the view's middle: whatever the pointer
was over slid away from it as the view zoomed. Readers asked for the zoom to go toward the pointer,
as an image viewer, a map or a game zooms, by the wheel, a trackpad's pinch and a touchscreen's
pinch alike (2026-12-15). A pinch over a window zoomed the page instead (browsers send a trackpad's
pinch as the wheel with Ctrl, and zoom the page by one nothing cancels; Safari sends gesture events
and zooms the page by those), and two fingers on the background did nothing.

Live content may use the wheel with Ctrl itself: wsb's terminal zooms its own text by it. A pinch
taken from content before it sees it would end that.

## Decision

- Every zoom of the panorama by the wheel or a pinch goes toward a point: the wheel's and a
  trackpad's pinch toward the pointer, two fingers' toward their middle. The place of the world
  drawn under the point stays drawn under it. The torus panorama draws a turn and a world unit at a
  fixed number of pixels each, the camera's heading and height at the view's middle, so a place `L`
  radians right of the middle and `R` units above it is drawn at `L / f` and `R / f` once the field
  of view widens `f` times: the camera turns `L (1 − f)` and rises `R (1 − f)`, its heading wrapping
  by the turn and its height by the world's height (`Swf.Room.raisedBy`), so a zoom crosses either
  seam as a drag does. `f` is the factor the field of view's limits (24° to 360°) let it change by.
  The field of view and the camera change in one view-state commit, not undoable
  (navigation's `createViewZoom`).
- A zoom with no pointer keeps the view's middle: the field of view's control, `swf.view.fov`, and
  the router command `view.zoom` (`{ factor }`) that navigation registers.
- One rule decides where a wheel goes, `Swf.Gesture.wheelRoute`, from what is under it and what is
  held. A wheel with Ctrl zooms the view wherever over it the pointer is: over the background, a
  window's title bar, a button on it, its frame, a picture of its content and its resize band. Live
  content is offered every wheel first; a pinch it leaves uncancelled is offered to the framework
  again, `declined` (`WheelIntent.declined`), and then zooms the view. The DOM input does this as
  the event bubbles back to the view's root, and cancels a pinch there whatever the framework did
  with it, so a pinch over the view never zooms the page.
- Safari's trackpad pinch (`gesturestart`, `gesturechange`, `gestureend`) is offered as the wheel
  with Ctrl: a change of its scale by `s` times as `100 ln(1 / s)` pixels down, the measure Chromium
  and Firefox give a pinch, at the point it is over.
- Two fingers pressed on the background zoom the panorama by how far they spread, toward the place
  under their middle as they went down, which follows their middle as it moves
  (`swf.pinch-zoom/1`, operation `view.zoom`): view state applied as they go, put back if the
  gesture is cancelled. Two fingers on a window still move it nearer or farther (`swf.pinch-depth/1`).

## Alternatives

- **Zoom about the middle and pan after**: two changes where one is meant, and the view jumps
  between them.
- **Take every pinch from live content**: the simplest rule, and what a canvas application does,
  but content that zooms itself by the wheel with Ctrl, as wsb's terminal does, would lose it.
- **Leave a pinch content does not take to the page**: the page zooms, the shell and the view with
  it, which the reader never means over the view.

## Consequences

The place under the pointer stays within a pixel of it through a wheel zoom in and out, near the
view's edges and across both seams; a trackpad's pinch zooms toward the pointer and a touchscreen's
toward its middle, and neither changes the page's zoom (the reference application's
`zoom.browser.test.ts`). A pinch content leaves is offered again and cancelled, one it cancels is
the content's, and Safari's pinch is offered as the wheel (the DOM input's `pinch.browser.test.ts`).
`wheelRoute`'s claims say where a pinch goes (`pinch_zooms_the_view`, `content_keeps_the_wheel`).
Content that stops a pinch from bubbling without cancelling it leaves it to the page, and content
in a frame of its own document gets a pinch from the browser alone: its host passes it on, as wsb's
room does for a paired machine's document.

## Migration impact

A host that set the field of view itself keeps doing so; one that zoomed by the wheel through the
navigation now zooms toward the pointer with no change. An input adapter of a host's own may mark a
scroll `declined` when it offers it to content first. Reversing this would put the zoom back about
the view's middle and the pinch back to the page.
