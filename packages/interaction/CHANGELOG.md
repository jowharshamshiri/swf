# Changelog of @swf/interaction

Each release of @swf/interaction and what it changed for those who use it. Versions follow semantic
versioning: before 1.0.0, a minor version may change the public API incompatibly and a patch
version never does; from 1.0.0, only a major version does.

## 0.1.0

The first release. Device-neutral input. Pointer, wheel, keyboard and programmatic intents; picking on the cards each view draws; input regions that keep content input native; a gesture arena with pointer capture; drags that preview and commit once; explicit cancellation; and a named command for every spatial operation.

Keyboard step sizes are no longer a router setting, where changing them alone changed no binding:
`defaultKeymap(steps)` takes the steps to build the default bindings from, any left out being
`DEFAULT_KEYBOARD_STEPS`', and a router takes them as the keymap it builds. A keymap given at
creation must bind only commands the router has, as `configure` requires. An input adapter's
dispatch refuses intents once the device is disconnected, or when its registration failed, and
`subscribe` refuses a listener once the router is disposed.

Picking refuses a number it cannot order: `pick` throws a `RangeError` when the depth tolerance is
not finite and at least zero, or when a hit's distance or presentation priority is not finite,
naming the hit and the field, where before such a hit was ordered by a meaningless key.

The wheel with the depth modifier held reads its turn one way on every platform: a dragged
window's depth and the wheel's move of a window take it from `deltaY`, or from `deltaX` when
`deltaY` is zero, as browsers on Windows and Linux deliver a wheel turned with Shift held. Before,
both read `deltaY` alone, so there the wheel did nothing. `wheelTurn(intent)` reads a wheel intent
so, for a host's own gestures.

While a press is held in a viewport, every wheel there is its gesture's: a gesture that uses it
has it, and any other wheel is consumed (`route: 'gesture'`) and does nothing, while the press is
pending and while a gesture with no `wheel`, or one that returns false, runs. Before, such a wheel
was routed as if no gesture ran, so Shift and the wheel during a resize, a turn or a pinch moved a
window in depth as a change of its own in the middle of the gesture. `captures()` names the
viewport each held pointer was pressed in (`viewportId`).

A pointer intent may carry `movement`, the motion since the pointer's previous sample while the
platform locks the pointer to the view, whose place then stays where the lock took it; each of its
numbers must be finite, as the intent's validation checks.

Every window stands in one room round the viewport's camera (`RoomPlace`, `ROOM_LIMITS`,
`ROOM_PACE`, `roomPlaceOf`, `standingInRoom`, decided by the Lean model `Swf.Room`). A window drag
turns its heading by the pointer's motion across and raises it a 68th of a unit a pixel at any
distance; Shift and the wheel move it along the floor; pressing Shift or turning the wheel mid-drag
goes on from where it stands (`RoomMotion`). `node.move` takes `heading`, `height` and `floor`;
`node.rotate` and the keys that turned a window are gone, and `camera.turn` turns the heading only.
The settings drop `dragMode`, `worldPlaneNormal`, `wheelDepthPerPixel` and `minDistance`;
`KeyboardSteps` are `heading`, `height`, `floor`, `resize` and `turn`. Picking hits the cards each
view draws, with the viewport's representation policy (the router's `representation` option), and
a candidate says its card's `pixelsPerUnit`. The plane drags (`dragFrame`, `dragAnchor`,
`withDepth`, `movedTransform`, `translatedBy`, `headingOf`, `DRAG_MODES`) and the scene index are
gone; `placementOf`, `worldOrigin` and `turnedAbout` stay.

Picking finds a window's title bar (the `title-bar` region), at its card's scale, which takes a
press, a drag and a double press as the window's own and lies at its window's depth, hidden by a
nearer window's card as the rest of that window is, and its resize band round the window's
outline; a finger's reach past the bar and the band are sized for the pointer: `pick` and the
router's `pick` take a `PointerPrecision` (a press by a finger or a pen is `coarse`).
`PickOptions.handlePx` and the `handlePx` setting are gone. A copy of a live window's card across a
seam picks as the window's card (`chrome`), not as content.

A press the router leaves to a window's live content is announced as a `content.pressed` event
(its viewport, window and surface); the router takes nothing of the press and changes nothing.

A pointer no gesture holds hovers: the router says what a press where it is would do as a
`pointer.hovered` event (`shows`, the window, the region and the edge of a band), whenever that
changes, after a gesture ends, and when the takeover control changes; a `leave` sample says the
pointer left the view. An input adapter offers a sample of the pointer where it is whenever a
modifier goes down or up, so a hover and a drag follow it.

The wheel goes as `wheelRoute` decides it: live content keeps every wheel whatever is held; over a
window's title bar, its frame or a picture of its content the wheel moves the window nearer or
farther, with no modifier (Ctrl there is the page's zoom); over the background a scroll sideways
turns the camera by the angle it crosses, and Ctrl and the wheel are left to the host that sets the
view's field of view. The `depthModifier` setting is gone.

A pick candidate says whether its window is in front (`front`): picked before every other window's
hits of the same priority.

The slop is the pointer's: `slopPx` is a distance for each `PointerPrecision`, 4 pixels for a mouse
and 10 for a finger or a pen (`PerPrecision`), patched by precision (`SettingsPatch`).
`pointerPrecision(type)` says how precisely a pointer of a type, or of the platform's name for it,
points. A tap on a window within `doublePressPx` (8 for a mouse, 22 for a finger or a pen) and
`doublePressMs` (500) of the tap before it there is announced as `pointer.doublePressed`.

A pick candidate says whether it lies in a handle's reach past what its window draws (`reach`): the
band outside a window's outline, or a coarse pointer's bar above the bar as drawn. A reach is picked
after every hit on something drawn and occludes nothing, so it never takes a press from another
window's content or card.

The takeover modifier takes a press on content over only where the content does not keep it: the
router asks its `takeover` lookup (`TakeoverLookup`) for the surface pressed or hovered, and the
host's takeover control still takes every content's presses. `ClaimContext.takeover` says whether
a takeover took the press.

The camera looks up and down: `camera.pitch` `{ viewportId, pitch }` looks it that many radians
further up, keeping its heading and stopping at straight up or down (`Swf.Room.pitchedBy`), and
`camera.turn` keeps the pitch it finds. A drag on the background pitches the camera by its motion up
and down, the room following the pointer, in either navigation, and its cancel puts the camera
back; Alt with Up and Down bind `camera.pitch` by the `turn` step. An upright scroll over the
background, Ctrl held or not, is left to the host that sets the view's field of view
(`wheelRoute`'s `zoomView`), which zooms it; no wheel pitches the camera. `swf.background-navigation/1`'s operations include
`camera.pitch`.

A press on a button of a window's title bar is the region `title-button`, with the button's ID
(`PickCandidate.button`), picked ahead of the resize band's corner it lies in; the router learns
each window's buttons from `InteractionRouterOptions.titleButtons`. Hovering one says `press` and
the button (`pointer.hovered`'s `button`), and a tap on one never pairs into a double press.

The world wraps up and down
([ADR 0025](../../docs/adr/0025-the-world-wraps-up-and-down-as-it-does-round.md)). `ROOM_LIMITS` is
gone: the floor's nearest and farthest are `ROOM_FLOOR`, and a scene's limits, with the world's
height, are `roomLimitsOf`. A window's height wraps by the world's height wherever it is moved (a
drag, the wheel, a drop, a command): `node.move` past the world's top comes in at its bottom, and a
drag raises or lowers a window by the pointer's motion at the view's `heightScale`, the grabbed
point under the pointer (`RoomMotion.moved` takes the pixels a unit of height spans). The camera
moves up and down the world in place of looking up and down: `camera.raise` `{ viewportId, height? }`
moves it up the world by world units, `camera.pitch` is gone, Alt with Up and Down bind
`camera.raise` by the new `raise` step (`KeyboardSteps.raise`, a world unit), and a background drag
up or down moves the camera, a drag down moving it up; `cameraHeightOf` reads its height, wrapped.
`swf.background-navigation/1`'s operations include `camera.raise`.

A router asks its host which windows move with a window (`movesWith`) and what a tap on one selects
(`selectionOnTap`); a drag, the wheel, a pinch over a window, `node.move` and a keyboard hold move
the window and those with it as one shape (`standTogether`, `NodeChange.together`), and the tap
policy selects what the host says. Both default to the window alone.
