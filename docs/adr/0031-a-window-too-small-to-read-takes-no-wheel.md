# 0031. A window too small to read takes no wheel, and one scroll keeps what it began over

- **Status:** Accepted; amends [0028](0028-zooming-goes-toward-the-pointer.md): a window too small to
  read takes the wheel as the background does; amended by
  [0034](0034-the-zoom-key-zooms-the-view-over-any-window.md): a scroll that carried the zoom key
  zooms the view to its end
- **Date:** 2026-12-16
- **Requirements:** FR-106, FR-110, FR-125

## Context

The wheel over the background zooms the panorama toward the pointer
([0028](0028-zooming-goes-toward-the-pointer.md)), and the wheel over a window is the window's: live
content scrolls by it, and a title bar moves its window nearer or farther. Zoomed out to see many
windows at once, the room is mostly windows drawn a fraction of their size. A reader who wants to
zoom back in has to find empty space between them, and a wheel that lands on a window scrolls text
nobody can read there, or sends the window away. Readers asked for a far window to stop taking the
wheel once it is too small to read, the wheel zooming the room over it as over empty space
(2026-12-15).

Zooming in over such a window makes it grow under the pointer: a rule judged afresh at every tick
would hand the wheel back to the window in the middle of the zoom, and the rest of the scroll would
scroll its content.

## Decision

- **How small is too small to read** is how large the window's content is drawn: its card's scale,
  the CSS pixels drawn for each CSS pixel the content lays out, which its distance and the view's
  zoom decide together (`ProjectedFragment.scale`, given to every pick candidate as `scale`; its
  title bar, frame and content share it). The threshold is `READABLE_SCALE.threshold`, 0.5, chosen
  from screenshots of wsb's room: at 0.55 a terminal's 13 pixel text (drawn 7 pixels high) can be
  read with effort, at 0.46 (6 pixels) its file names run together, and at 0.39 nothing can be read.
  The wsb UI kit's 12 pixel text is drawn 6 pixels high at the threshold.
- **The slack.** A window decided one way keeps that verdict while it is drawn within
  `READABLE_SCALE.slack`, 0.05, of the threshold: one decided too small becomes readable only above
  0.55, and one decided readable becomes too small only below 0.45. A window not decided before goes
  by the threshold itself. The router keeps, for each viewport, the verdict of the last scroll and
  the window it was over (`Swf.Gesture.tooSmall`).
- **Where the wheel goes.** `Swf.Gesture.wheelRoute` has one more fact, `small`: a window too small
  to read takes the wheel as the background does over every part of it, its content, its title bar
  and the buttons on it, its frame and its resize band. A sideways scroll without Ctrl turns the
  view and every other wheel zooms it; its content is offered none of it, and its window does not
  move. A modal still blocks it. The router consumes such a wheel whether or not its host zooms, so
  nothing of the window takes it. Content of a window large enough to read is offered the wheel first
  as before, a pinch it declines zooming the view.
- **One scroll keeps what it began over.** A scroll is wheel ticks no more than `WHEEL_REST_MS`
  (300 ms) apart with the pointer within a mouse's slop (`slopPx.fine`) of the tick before, and no
  press between them (`Swf.Gesture.scrollGoesOn`). Its first tick picks what is under the pointer and
  decides whether that window is too small to read; every later tick of the scroll is routed over
  the same pick and verdict, whatever the scene now shows under the pointer, as browsers keep a
  scroll on the scroller it began over. So a zoom that began over a far window goes on zooming as
  the window grows past the threshold, and a wheel moving a window farther keeps moving it as it
  shrinks past it. A press, the wheel resting or the pointer moving begins a new scroll; a scroll
  whose window was removed meanwhile picks again.
- **One place decides.** The router keeps the scrolls, and `InteractionRouter.wheelRoute(intent)`
  answers where a wheel goes and what its scroll is over, recording the tick in its scroll as a
  dispatched wheel does. Navigation's wheel bursts take that answer instead of applying
  `wheelRoute` themselves, so the wheel they zoom or burst by and the wheel the router routes are one
  decision. `WHEEL_REST_MS` moved from navigation to `@swf/interaction`: the scroll's rest and the
  burst's are one.
- **Content the browser alone gives the wheel asks ahead.** Content in a frame of its own document
  gets each wheel over it before the framework sees one. `InteractionRouter.leavesWheelToContent(
viewportId, nodeId, now)` says, ahead of any wheel, whether a plain wheel over that window's
  content would be left to it now: not while a scroll under way is not the content's, nor while the
  window is too small to read. A host keeps the answer in the frame, which passes its wheels to the
  view while the answer is no; the host offers each to the view where the frame draws it, as a
  wheel over the room. A wheel the frame's content keeps, the host records with `wheelRoute`, so a
  scroll begun in the frame stays the content's past the frame's edge.

## Alternatives

- **A distance from the camera.** The same window is readable far off at a narrow field of view
  and unreadable near at the whole circle; the reader means what is seen, which is the drawn size.
- **One threshold with no slack.** A window drawn near it flips from one scroll to the next as the
  reader zooms in and out a step at a time, the wheel landing on its content one time and zooming
  the next.
- **Judging every tick afresh, with slack alone.** The slack holds a window near the threshold, but
  a zoom that grows a window well past it in one scroll still hands the rest of the scroll to the
  window, which is what readers named.
- **Taking every wheel from content when zoomed out past a field of view.** A window brought near
  stays readable at a wide view, and its content would lose the wheel for no reason.
- **The title bar keeping its depth move.** The title bar is drawn at its least size over a far
  window ([0030](0030-a-title-bar-keeps-a-least-size.md)), so it is the largest target a far window
  offers; a wheel there sending the window away is what a reader zooming in least expects.

## Consequences

Zoomed out, the wheel anywhere over the room zooms it toward the pointer except over a window large
enough to read, which keeps the wheel as before. The interaction suite's "the wheel over a window
too small to read" tests route every part of such a window to the view, consumed, its content and
depth untouched; leave a readable window's wheel as before; keep one scroll's route as the window
grows past the threshold and as a moved window shrinks past it, until a press or a rest ends it;
and keep a verdict within the slack across scrolls. The reference application's zoom suite zooms
over a far note whose content scrolls, nothing of it scrolled, one scroll going on zooming as the
note grows past readable, and the note scrolling once the wheel has rested. `wheelRoute`'s claims
say where a window too small to read sends the wheel (`small_window_wheels_as_background`,
`small_window_takes_no_wheel`, `native_only_when_readable`); `tooSmall`'s that a verdict holds within
the slack (`keeps_its_verdict_in_the_slack`).

The interaction suite's "ahead of any wheel" test has `leavesWheelToContent` say no over a far
window and yes over a readable one, no over every window while a scroll begun over the background
goes on and yes once it rests, yes while a scroll of readable content goes on, a window judged by
itself once a press ends a scroll, and its verdict kept within the slack. A host's frame of a page
that does not ask keeps the wheel over its content, as before.

## Migration impact

A host calling `wheelRoute` of `@swf/models` gives the new `small` fact. A host that applied it
itself in front of the router asks `InteractionRouter.wheelRoute` instead. A host whose content
takes the wheel ahead of the framework, in a frame, asks `leavesWheelToContent` to hand it over. A host constructing pick
candidates gives `scale`. Nothing saved changes. Reversing this would give the wheel back to every
window however small, and judge every tick afresh.
