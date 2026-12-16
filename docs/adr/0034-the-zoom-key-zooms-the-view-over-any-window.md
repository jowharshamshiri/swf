# 0034. The zoom key zooms the view over any window, from the first tick that carries it

- **Status:** Accepted; amends [0028](0028-zooming-goes-toward-the-pointer.md) and
  [0031](0031-a-window-too-small-to-read-takes-no-wheel.md): live content is offered no wheel that
  carries the zoom key
- **Date:** 2026-12-16
- **Requirements:** FR-106, FR-110, FR-125

## Context

The wheel over the background zooms the panorama toward the pointer
([0028](0028-zooming-goes-toward-the-pointer.md)), and so does the wheel over a window too small to
read ([0031](0031-a-window-too-small-to-read-takes-no-wheel.md)). Over a window near enough to read
the wheel is the window's: its content scrolls, its title bar moves it nearer or farther. A reader
close to one window who wants to zoom out to see the others has to find empty space first, and in
a room filled with near windows there may be none. Readers asked for a key that, held, makes the
wheel always zoom the room whatever the pointer is over, a key terminals do not use (2026-12-15).

The wheel with Ctrl is the pinch, which live content is offered first: a terminal zooms its own
text by it. Desktops take some keys with the wheel before the page sees them: openbox's stock
configuration takes Alt with the wheel over any window to switch desktops, and GNOME takes Super
with it. None of the common ones takes Ctrl with Shift.

A trackpad's scroll goes on for a second or more after the fingers leave it. A key that came in
the middle of a scroll begun over a window would be hidden by a rule that kept a scroll on what it
began over ([0031](0031-a-window-too-small-to-read-takes-no-wheel.md)).

## Decision

- **The zoom key** is Ctrl with Shift, or Alt (Option on macOS), read from each wheel event's own
  modifiers (`isZoomKey` of `@swf/interaction`). There is no held-key state and no key message:
  a frame of another document, which sees the wheel's modifiers as the page does, can tell from the
  wheel alone.
- **Where the wheel goes.** `Swf.Gesture.wheelRoute` has one more fact, `zoomKey`. With no press
  held, a wheel with it zooms the view toward the pointer (`zoomView`) over the background and over
  every part of any window, however near: its live content, a picture of it, its title bar and the
  buttons on it, its frame and its resize band, a sideways scroll included. Content is offered none
  of it and the window does not move. A press in progress still takes every wheel, a modal still
  blocks it, and over nothing spatial it is ignored. The router consumes such a wheel, so nothing
  of a window takes it and the DOM input cancels it.
- **The key wins from the first tick that carries it.** A scroll ([0031](0031-a-window-too-small-to-read-takes-no-wheel.md))
  any tick of which carried the key is keyed from that tick to its end, over what it began over:
  the key coming in the middle of a scroll begun over a window zooms the view from that tick, and
  letting the key go before the scroll ends keeps the zoom to its end. Once the wheel rests, the
  window under the pointer has its wheel back. `InteractionRouter.leavesWheelToContent` says no
  while a keyed scroll goes on, so content in a frame of its own document passes it to the view.
- **The browser does nothing of its own with it.** A consumed wheel is cancelled, so Firefox does
  not go back or forward in its history by Alt and the wheel, nor any browser zoom the page by Ctrl
  with Shift. Alt let go while the pointer is over the view is cancelled, so it opens no browser
  menu (Firefox's menu bar shows for Alt pressed and let go alone).
- **The hint line names Ctrl+Shift+wheel**, the key every desktop leaves to the page.

## Alternatives

- **Alt alone.** What the reader first asked for, but openbox's stock bindings take it over any
  window before the page sees it, and a reader on such a desktop would find the key does nothing.
- **Ctrl alone, the pinch.** Content that zooms itself by it, wsb's terminal, would lose it.
- **Super or Meta.** GNOME takes Super with the wheel, and macOS's Command with the wheel is the
  system's.
- **A held-key state from key events.** A key pressed while the page did not have focus, or in a
  frame of another document, is never seen; the wheel event says what is held every time.
- **The key judged per tick, the scroll's pick kept.** A key coming in the middle of a trackpad's
  scroll begun over a window would not zoom until the scroll ended, a second or more later.

## Consequences

With the zoom key held, the wheel anywhere over the room but outside a modal zooms it toward the
pointer. The interaction suite's "the wheel with the zoom key" tests zoom the view over a near
window's content, title bar and resize band and over the background, consumed, with Alt and with
Ctrl and Shift, content keeping a plain wheel, Shift and a pinch; zoom from the first keyed tick of
a scroll begun over content and to its end once the key is let go, content having its wheel back
once the wheel rests; and have `leavesWheelToContent` say no while a keyed scroll goes on. The DOM
input's zoom key browser test turns the real wheel with Alt and with Ctrl and Shift in Chromium,
Firefox and WebKit: offered with those keys, cancelled, seen by no content; and Alt let go over the
view is cancelled, and elsewhere is not. `wheelRoute`'s claim `zoom_key_zooms_the_view` says where
the zoom key sends the wheel; `content_keeps_the_wheel`, `native_only_when_readable` and
`depth_move_iff` say content and a window's depth take no wheel with it.

## Migration impact

A host calling `wheelRoute` of `@swf/models` gives the new `zoomKey` fact. A host whose content
takes the wheel ahead of the framework, in a frame of its own document, passes every wheel with
the zoom key to the view as well as those `leavesWheelToContent` says are not the content's.
Content that used Alt or Ctrl with Shift and the wheel itself no longer gets them. Nothing saved
changes. Reversing this would give such wheels back to the window under the pointer.
