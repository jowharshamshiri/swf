# 0021. The camera looks up and down, the panorama keeping the room upright

- **Status:** Superseded by [0025](0025-the-world-wraps-up-and-down-as-it-does-round.md); it
  superseded the level camera of [0015](0015-one-room-with-windows-drawn-as-flat-cards.md)
- **Date:** 2026-11-29
- **Requirements:** FR-106, FR-109, FR-122

## Context

Under [0015](0015-one-room-with-windows-drawn-as-flat-cards.md) the camera stayed level: navigation
turned it in heading alone, and the panorama spanned 130° down whatever its field of view, so that
every window's centre stood in view. A window's card keeps its own size in pixels, though, and is
drawn round its centre: a window standing high and near (4 units up at 2 out looks 63° up) has its
card, title bar first, reaching above the view's top, and one standing low has its bottom edge
below the view's bottom. Under a host's reading distance ([0020](0020-windows-in-full-drawn-by-perspective.md))
a near window is drawn larger still. Nothing let the reader look up to the title bar or down to
the bottom edge, short of moving the window (2026-11-29).

## Decision

- **The camera has a pitch.** It looks from straight down to straight up and never past either
  (`Swf.Room.pitchLimit`, `keepPitch`, `pitchedBy`). It is the camera's own, `cameraRotation(heading,
pitch)`, and view state like the heading: never undone, kept when the camera turns, and a camera
  never rolls.
- **The panorama keeps the room upright.** The equirectangular projection measures a direction
  from the camera's heading and the horizon, in the camera's level frame, and the camera's pitch
  moves the whole picture down as it looks up, a row of latitude for each: the horizon stays level,
  a vertical stays one column, and a card keeps its size and stands upright. The rows past straight
  up or down are no direction's image; a point there unprojects to that pole, so what of a card
  reaches there is still pressed and picked. A rolled camera is refused by name.
- **Every way the heading is set, the pitch is set too.** A drag on the room's background moves the
  room with the pointer both ways: across it turns as before, up and down it pitches (a drag down
  looks up), in camera and in workspace navigation alike. Alt with Up and Down steps it as Alt with
  Left and Right turn (`camera.pitch`, the `turn` step). The view's controls have a pitch slider
  beside the heading, and `swf.view.pitch` sets it. The wheel does not pitch: an upright scroll over
  the background zooms the field of view (`Swf.Gesture.wheelRoute` routes it `zoomView`), as map
  and 3D viewers zoom by the wheel, and a sideways one turns.
- **Its range, and its bound.** From -90° to 90°, any window wherever the room lets it stand, whose
  card with its title bar is no taller than the view, can be brought wholly into view: looking
  straight up, the zenith stands where the horizon stood, and the room's highest place is 26.6°
  below it, 0.7 of the view's height from its top. Cards keep their size in pixels, so the title bar
  of a card at the room's highest is in the pitch's reach only while the card, title bar included,
  is no taller than about 1.39 times the view's height. A taller one, a near window drawn large in a
  short view (under a host's reading distance R a window at the nearest place is drawn at 1.9 times
  its size), is reached by bringing it into view, which then shows it in focus, or by moving it
  farther.
- **Bringing a window into view pitches as well as turns.** `revealWindow` (the radar's Centre on,
  a window's Centre the view on it, a host turning to one) keeps the pitch when the window's outline
  is wholly in view, centres it down the view when it fits, and puts its title bar at the view's top
  when it is taller than the view (`Swf.Room.revealPitch`). Where no pitch brings its title bar into
  view, it shows the window in focus instead, which scales its card to the view, title bar on top
  (`Swf.Room.revealLook`); while focus is off it is refused, naming the window and saying why. So
  every way of bringing a window into view (focus, the radar, the overview, the Windows view, a
  host's own) puts its title bar in sight whatever the card's size. The outline is measured as the view
  draws it, looking at the window, so a window out of view is measured as well. While the camera
  stays where that left it, a change of the view's size (the panorama growing back as the overview
  or the map gives way) brings the window into view again. Focus frames its window as before.
- **Depth and picking are unchanged.** Depth order and picking (`Swf.Arbitration`, the presenter's
  order back to front) read each window's distance from the eye, which no turn of the camera
  changes, and picking hits the cards where they are drawn: their models need no change.

## Alternatives

- **Pitch the sphere: the camera's frame rotated.** The equirectangular image of a pitched camera
  bends the horizon into a wave across a wide view, higher behind the camera than in front, and
  leans the room's verticals; upright cards would stand on a tilted room.
- **Look past straight up and down as far as the cards reach.** A range that follows the windows,
  like a scroll extent: a pitch past 90° is the camera tilting on over the top, which a reader
  cannot follow as looking, and still ends at 180°; the slider's ends would move with the windows.
- **Cap a card's height at the view's.** Every top and bottom would come into reach, but a window
  brought near would stop growing, against [0020](0020-windows-in-full-drawn-by-perspective.md).
- **Move the panorama's horizon within the poles.** Keeping the image short of a pole leaves 26° of
  look up from the panorama's own horizon: a near, high window's centre then stands a fifth of the
  view from its top, and a card larger than that keeps its title bar out of view.
- **Narrow the span as focus does.** That is a zoom: every other window's height on the view
  changes with it, and the low windows leave the view.
- **Keep the camera level and move the window.** The reader asked to look, not to rearrange.
- **Pitch by the upright wheel over the background, as a page scrolls.** The reader wants the wheel
  over the room to zoom the view, as maps and 3D viewers do (2026-11-29); a drag up or down, the
  keys, the slider and the command look up and down.

## Consequences

- A window at any height a reader can place it is reached by looking at it, by every input that
  turns the view, and by every control that brings a window into view.
- The rows past straight up or down show nothing but card parts reaching there; the guides stop at
  their highest line.
- Tests: the projection's suite holds the picture to a shift of a row of latitude a degree with the
  columns kept, verticals and the horizon upright at any pitch, rows past a pole unprojecting to
  it, and a rolled camera refused (`packages/projections/test/equirectangular.test.ts`); the
  interaction suites hold the command, the keys and the drag in both navigations, the wheel left to
  the host's zoom, its
  cancel, and the limits (`packages/interaction/test/commands.test.ts`, `gestures.test.ts`); the
  navigation host's Chromium suite stands a window at the room's highest and lowest and finds its
  title bar and bottom edge on screen by `elementFromPoint` after each way of pitching and after the
  radar, the overview and focus bring it into view, and in a short view finds the title bar of a
  card more than 1.39 times its height out of sight looking straight up and in sight, in focus,
  after the radar, a window's actions and the overview bring it into view, and finds the wheel over
  the room zooming the field of view a notch at a time within its limits, the pitch kept
  (`examples/navigation-host/test/pitch.browser.test.ts`).

## Migration impact

A host that set a camera's rotation with a pitch saw the sphere turned; it now sees the picture
moved, the room upright. A host that sets a rolled camera is refused by the projection and gives a
rotation of a heading and a pitch (`cameraRotation`). `camera.turn` keeps the pitch it found where
it set the camera level. Saved layouts keep their cameras; nothing migrates. Reversing this record
would take `camera.pitch` and `swf.view.pitch` out and level the camera again.
