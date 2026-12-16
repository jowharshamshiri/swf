import type { Modifiers } from './intents.js';

/**
 * How long the wheel rests before a scroll ends, in milliseconds. Ticks that come no more than this
 * apart, the pointer within its slop, are one scroll: it keeps what its first tick was over to its
 * end (`scrollGoesOn` of `@swf/models`), and the navigation commits a burst of it as one change.
 */
export const WHEEL_REST_MS = 300;

/**
 * How large a window's content must be drawn for the wheel over it to be the window's: its card's
 * scale, the CSS pixels drawn for each CSS pixel its content lays out, its distance and the view's
 * zoom together. A window drawn smaller than `threshold` is too small to read, and the wheel over any
 * part of it, its title bar included, zooms or turns the view as over the background. A window
 * decided one way keeps that verdict while it is drawn within `slack` of the threshold either way,
 * so one near it does not flip between the two from one scroll to the next (`tooSmall` of
 * `@swf/models`).
 *
 * At 0.5, the wsb UI kit's 12 pixel text is drawn 6 pixels high and a terminal's 13 pixel text 6.5:
 * the letters run together and the text cannot be read. At 0.55 and above it can, with effort.
 */
export const READABLE_SCALE: Readonly<{
  /** The scale below which a window not judged before is too small to read. */
  threshold: number;
  /** How far past the threshold a window judged one way must be drawn to be judged the other. */
  slack: number;
}> = Object.freeze({
  threshold: 0.5,
  slack: 0.05,
});

/**
 * Whether a wheel carries the zoom key: Ctrl with Shift, or Alt (Option on macOS), read from the
 * wheel's own modifiers. The wheel with it zooms the view toward the pointer wherever it is, over
 * any window however near, its content offered none of it (`zoomKey` of `wheelRoute` in
 * `@swf/models`). A scroll the key came into at any tick zooms to its end, so a trackpad's momentum
 * after the key is let go does not hand the rest of it to the window under the pointer.
 *
 * Two keys, since desktops take some: openbox's stock bindings take Alt with the wheel over any
 * window to switch desktops, and GNOME takes Super with it, while none of the common ones takes Ctrl
 * with Shift. Plain Ctrl stays the pinch, which live content is offered first.
 */
export function isZoomKey(modifiers: Modifiers): boolean {
  return (modifiers.ctrl && modifiers.shift) || modifiers.alt;
}
