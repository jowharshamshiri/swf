# Changelog of @swf/navigation

Each release of @swf/navigation and what it changed for those who use it. Versions follow semantic
versioning: before 1.0.0, a minor version may change the public API incompatibly and a patch
version never does; from 1.0.0, only a major version does.

## 0.1.0

The first release. A host's own content in one viewport with the whole navigation experience:
the panorama, focus with its strip, the map and radar, the overview with search, workspace orbit,
the wrapped cursor, magnetic snapping, semantic depth and composition, each a capability switched
on and off on its own and isolated by an experiment, and every action of the navigation controls a
named `swf.*` command. `createNavigation` starts it in the host's element with the host's surface
adapters; navigation never looks into the content.

The wrapped cursor locks the pointer to the view for a mouse drag that reaches the panorama's edge
and carries the drag on by the mouse's motion; its decisions are the Lean model `Swf.AppCursor`.
`wrappedInput` takes the view's `lock` (the DOM input's `pointerLock`, or null where the device
offers none), the `viewportId` its samples land in and the router's `events`, and its `frame` gives
the view's `height` as well as its width; the policies' `input(device, lock)` passes the lock on.
The step functions it was built from (`wrapPointer`, `afterDispatch`, `NO_POINTERS`, `WrapState`,
`Wrapped`) are no longer exported.

Navigation works in the room. A `Pose` gives a window's heading, its `reach` along the floor and how
far it stands `above` the camera's level, with its elevation derived from them; `turned` and
`rotatable` are gone, and `swf.window.pose` keeps a window inside the room. Semantic depth reads the
distance along the floor, with bands at 6.7 and 9.3 by default. Focus faces its window with a level
camera and scales its card to read (`FocusOptions` is `fill` and `maxMagnification`; `FocusFrame`
is a heading and a scale). Magnetic positioning snaps room places measured on the cards the view
draws (`SnapBox`, `CardMeasure`, `cardMeasureOf`) to `SNAP_RINGS` and the spokes, and keeps a
window let go on a spoke clear of its neighbours (`spacedPlace`, `SNAP_SPACING`, decided by
`Swf.AppSpacing`). Arrange lays windows on `ARRANGE_RINGS`. The map and the radar reach
`MAP_REACH` (`radarReach` is gone); a map starts holding the whole room (`roomMapView`;
`MAP_SCALE.initial` is gone). The panorama spans 130° down with its horizon at 0.49
(`PANORAMA_VERTICAL`). The depth-drag and turn-drag policies are gone. The viewport stays the size
of its element when a restored scene or an undo gives it another size.

A host says how each window's title bar is coloured (`WindowTraits.titleBar`, or null for the
chrome's own colours); both backends draw the bars.

A press in a window's live content makes it the selection unless it is already among the selected,
as a drag that takes a window does, decided by `selectionOnPress`; the content keeps the press.

A double press on a window focuses it, and on the window in focus closes the focus: the command
`swf.focus.toggle`, decided by `Swf.AppFocus.doublePress`, from the panorama, the radar and map's
dots, the overview's cards and a host's lists alike. Focus stands its window's card and title bar
in the middle of the view by the panorama's horizon, narrowing the panorama's span down only as
far as a window standing high or low needs (`FocusFrame.vertical`; `panoramaProjection` takes the
span and horizon, the panorama's own by default), and scales its card so its outline, its title bar
at the card's scale, fills `fill` of the view; `focusFrame` refuses a view with no height
(`ModeRefusal`). The move into and out of focus moves the horizon evenly too, where
it dropped it before. `framingOf` gives what the viewport frames, as the focus model takes it.

Both backends show the window a press would take where the pointer hovers, from the router's
`pointer.hovered`.

The navigation's wheel follows `wheelRoute` too: the wheel over a window's title bar or its picture
moves it nearer or farther in one burst; in workspace navigation a scroll sideways over the
background turns the workspace round the camera, in one burst; and an upright scroll, Ctrl and the
wheel, or a trackpad's pinch, over the background widen or narrow the panorama's field of view
(`WheelBurstOptions.zoom`, `ZOOM_PACE`). A burst reports what it carries (`node.move` or
`orbit.turn`). The panorama's element carries no scroll past it (`overscroll-behavior: none`), so a
trackpad's swipe sideways turns the view instead of going back a page.

The window in focus stands in front of every other, all of every other included, in both focus
policies (`frontOf`). `swf.content.leave` takes the keyboard out of a window's live content to the
view, the window selected.

`Navigation.windowAt` is gone: the router says which window a double press took
(`pointer.doublePressed`).

The router's takeover lookup answers from each surface's bound handle: its `takeover` capability,
or on for a surface shown by the framework's placeholder.

A window's pose (`poseOf`) is its place as the room reads it (`roomPlaceOf`): the inspector and the
announcements read the same place every move starts from, inside the room. A window wheeled or
dragged to the room's far wall reads exactly 13.5 units out; before, its distance was taken again
from its world position and could read 13.500000000000002, which the inspector's slider refused.

A host may give a reading distance (`NavigationOptions.readingDistance`, `Navigation.readingDistance`):
a window shown in full at that distance along the floor is drawn at exactly its own size, every
other card in proportion, the window focus shows framed as without it. `semanticDepth`, `focusCards`
and `cardMeasureOf` take the reading distance, null for none, and snapping measures cards as they
are drawn with it. Without one, every card takes the card rules' scale as before.

Under a reading distance R, semantic depth and `focusCards` draw a window in full at `R / r` of its
size, continuously, and snapping measures cards so. `focusCards`, the policy the viewport takes while
semantic depth is off, is exported.

A host may give its own settings of the capabilities (`NavigationOptions.features`, a change to
`DEFAULT_FEATURES`): navigation starts with them, and `swf.feature.reset` (`Policies.reset`) puts
them back, where it put back `DEFAULT_FEATURES` whatever the host had set. A setting that cannot be
used is refused, naming it (`features.<field>`).

The camera looks up and down: `pitchCamera` and `swf.view.pitch` set its pitch in degrees within
`PITCH` (-90 to 90), refusing any other, and `cameraPitch` reads it. `revealWindow` looks up or down
as far as the window's outline, title bar included, needs to be in sight (kept when it is wholly in
view, centred when it fits, its title bar at the top when taller than the view), shows it in focus
where no pitch brings its title bar into view (refused, as a `ModeRefusal` naming `id`, while focus
is off), and brings it into view again when the view's size changes while the camera stays there.

The field of view is a lens (ADR 0022). A host gives the field of view it reads at
(`NavigationOptions.readingFieldOfView`, within `FIELD_OF_VIEW`, the whole circle by default): the
panorama opens there, and there every card takes its own size; at a field of view θ every card is
`readingFieldOfView / θ` of that size, its spacing across and down growing by the same factor.
`Navigation.reading` (a `CardReading`) replaces `Navigation.readingDistance`. The panorama's span
down follows the field of view, `130° × θ / readingFieldOfView` up to 176.47°
(`panoramaVertical`, `panoramaAt`; `panoramaProjection` takes its span), and a panorama recorded
with another span is given its own at once, as view state; `createModes` takes the reading field of
view. The field of view runs from 24° (`FIELD_OF_VIEW.min`, was 85°) to the whole circle, so a host
reading at 85° zooms in as well as out. Semantic depth reads each window's apparent distance
(`r × θ / readingFieldOfView`): zooming in on a far window brings it back to full, zooming out
reduces a near one; `representationAt` takes the view's field of view and the reading.
`semanticDepth`, `focusCards` and `cardMeasureOf` (`CardMeasure.reading`) take the reading in place
of the reading distance.

A map or radar marker and an overview entry carry their window's attention mark
(`MapMarker.attention`, `OverviewEntry.attention`), and `ChromeTokens` names the inks of its tones
(`waiting`, `alert`), which the window chrome draws it in.

A window's title bar carries the host's actions on it (`WindowTraits.actions`, `WindowAction`),
then navigation's own close (`CLOSE_BUTTON_ID`), which removes the window as `removeWindows` does;
a tap on one presses it (`titleButtonPolicy`), and so does the command `window.press`
(`PRESS_COMMAND_ID`, `pressCommand`), which refuses a window or a button that is not there, naming
the argument. A hovered button's label is the view's tooltip. `Navigation.onRemoved` says each
removal of windows (`WindowsRemoved`). A host gives `NavigationWords.close` and
`NavigationOptions.icons` (`NavigationIcons`). The button the pointer hovers is grounded in its
own ink, faint (`TITLE_BUTTON_HOVER`), so it reads on a bar of any colour.

Arranging stands each window at the distance its host gives it
([ADR 0029](../../docs/adr/0029-arranging-stands-each-window-at-its-hosts-distance.md)):
`WindowTraits.arrangeDistance` stands a window on the circle at its distance, at the camera's height,
and a stacked one at its own distance in its base's column, edge to edge as drawn; a distance outside
the room's floor is refused, naming the window. `arrangedAround` takes `ArrangeDistances` in place of
its rings (`hostDistances`, or `ringDistances(rings)` for the three rings, which a host giving no
distances arranges by). `stackedPlace` and `Navigation.stackedPlace` take the `floor` a window stands
at on the stack, its base's when left out.

The windows on a base stand on a spiral round it or on its stack
([ADR 0032](../../docs/adr/0032-windows-on-a-base-stand-on-a-spiral-or-a-stack.md)):
`WindowTraits.arrangeStyle` says which for each base (`ArrangeStyle`, `ARRANGE_STYLES`), stacks when
a host gives none; a style it cannot give or navigation does not know is refused (field
`arrangeStyle`). `spiralPlace` puts a window on the first place round its base no window covers,
layer by layer from north, counter-clockwise, drawn its cell's size (`SpiralPlaced`, `SPIRAL_SLACK`).
`ArrangeStacks` has `style`, which arranging follows. `Navigation.stackedPlace` is
`Navigation.placeOnBase`, which follows the base's style and gives a `BasePlace`.

The world has a width and a height ([ADR 0026](../../docs/adr/0026-the-world-has-a-width-and-a-height.md)).
`swf.world.size` `{ width?, height?, preview? }` sizes it through `Policies.resizeWorld`: a preview
while a control is dragged, then one undoable change; every window keeps its heading and its
height's share of the world's height, locked ones too, and the camera keeps its own, following an
undo or redo of it. `Policies.worldSize()` gives the sizes it can take (`WorldSizeRange`): from the
least that brings no two windows to overlap that do not now, as the panorama draws them
(`Swf.World.leastSize`), to `WORLD_SIZE`'s most, 640 by 320, a unit a step
(`Swf.World.axisRange`); a size outside it is refused, naming the axis. `FocusOptions` takes the
host's `readingFieldOfView`; `viewShares` says the share of a turn and of the world's height a view
shows. A world unit is the same number of pixels in a view of any size, so a larger view shows more
of the world and no window moves or grows with it: `CardMeasure` no longer carries the view's
`width` and `height`. `windowsInView` gives every window the view shows, projecting the scene once,
in place of `inView`, which projected it for one window.

The world wraps up and down
([ADR 0025](../../docs/adr/0025-the-world-wraps-up-and-down-as-it-does-round.md)). The panorama is
the torus at a field of view across (`panoramaProjection(horizontal)`); `PANORAMA_VERTICAL`,
`PITCH`, `panoramaAt`, `panoramaVertical` and `cameraPitch` are gone, and `cameraHeight` reads the
camera's height in the world, wrapped. `swf.view.height` `{ height }` moves the camera to a height,
any value, wrapped, in place of `swf.view.pitch`. Bringing a window into view (`revealWindow`,
`revealLook`'s `Look` of a heading and a height) moves the camera to the height that shows its
outline, centred or its title bar at the top, and never falls back to focus; focus stands the camera
at its window's height (`CameraPose`, a rotation and a position, is what a mode returns to), and a
transition moves the camera up or down the world the short way round. Snapping lines a window up
with a neighbour's column or row, rows compared the short way round the world, and no longer with a
horizon (`Snap.height`, the `height` line-up axis; `resolveSnap` takes the world's height,
`snappedPlace` and `spacedPlace` the room's limits). The overview lays a window down its board by its
height above the camera's (`OverviewEntry.above`, `layOverview` given the world's height), the map's
markers say theirs (`MapMarker.above`) and its camera its height, and `radarView` leaves room beside
the radar (`aside`) for a gauge. The wrapped cursor brings a pointer past the view's top or bottom
back in by the world's height when the view shows all of it, and asks for the lock there too.

Windows snap to each other's edges from every side
([ADR 0035](../../docs/adr/0035-windows-snap-to-each-others-edges-from-every-side.md)). A moved
window is measured with its title bar (`SnapBox.rise`). A neighbour within `SnapSettings.reach`,
10 CSS pixels on the screen at any zoom and distance, takes it flush to its facing edge, level with
its like edge (the `level` constraint, `SnapSide`), or centred with it. A neighbour's snap wins over
a spoke or ring on its axis. A spoke takes a heading within the same reach; `angular` is gone. A
ring takes a distance, within `ring` world units, only while the gesture takes the window nearer or
farther (`SnapGrip`'s `outward`), so a drag across the screen keeps its distance. `linear` is gone,
`reach` takes its place, and `padding` defaults to none. `resolveSnap` takes the view's measure, for pixels, and a `SnapTaking`: the grip (`MOVE_GRIP`,
or a resize's dragged sides) and whether the drag is free. `Snap.guides` gives the lines along what
meets (`SnapGuide`). A resize snaps only the edges it drags, through its own policy
(`MAGNETIC_RESIZE_POLICY_ID`), and commits once. Ctrl, or ⌘ on a Mac (`isFreeKey`), read at every
sample, drags freely, and a window picked up snaps only once the pointer has moved past the reach.

One view ([ADR 0037](../../docs/adr/0037-one-view-and-a-window-in-focus-over-it.md)): the view
modes are gone, with `Modes`, `createModes`, `PANORAMA`, `MAP`, `OVERVIEW`, `ModeRefusal`, the
mode machine, `focusFrame`, `focusContext`, `FocusOptions`, the view's transitions
(`createViewTransitions`), the strip's and the overview's layouts, `showInMap`, `focusNeighbours`,
`MAP_SCALE`, `roomMapView`, `zoomed`, the `map` capability and its experiment, `swf.mode.switch`,
`swf.mode.back` and `swf.window.map`. `Navigation.view` (`createView`, `View`, `ViewRefusal`) holds
the panorama's field of view and the window in focus: `focus`, `leaveFocus`, `stepFocus` and
`focusRound`, focus drawn over the whole view by the projector and the room left exactly as it was.
Next and previous go through the windows at the focused one's distance (`arrangeDistance`, else
along the floor) in the panorama's order, wrapping (`focusSeats`, `focusRound`, `focusTarget`;
`Swf.AppFocus`). Every window's title bar carries focus beside its close (`FOCUS_BUTTON_ID`), and
the window in focus previous and next (`PREVIOUS_BUTTON_ID`, `NEXT_BUTTON_ID`), named and drawn by
`NavigationWords` and `NavigationIcons` (`focus`, `leaveFocus`, `next`, `previous`). While a window
is in focus the room holds still: `focusKeymap` steps the focus by the arrows and binds no other
room key, `focusHoldPolicy` takes a drag on its bar or frame and moves nothing, and the wheel leaves
the room as it is. `Navigation.titleButtonsOf` says the buttons a window's bar holds. A view's geometry carries the
window it shows maximized (`ViewGeometry.maximized`), so a change of it makes a frame due.
`swf.focus.step` takes `next` or `previous`; `NavigationStatus.focused` says the
window in focus. `focusCards` is `readingCards`; semantic depth no longer knows focus.

A host's action (`WindowAction`) may carry a badge, drawn on its button on the window's title bar:
how many things wait behind it, and the tone it is drawn in.

A host's action (`WindowAction`) may be a toggle (`pressed`), drawn pressed on the window's title bar
while what it switches is on.

Windows group as shapes in a vector editor (ADR 0040). A host names the group its windows stand in
(`groupRoot`, required; null for the scene's root). `Navigation.group` and `Navigation.ungroup`
(`swf.window.group`, which takes the selection when given no windows and needs no name, and
`swf.window.ungroup`) group what is selected and break it apart a level, each one change; a press
selects a window's group whole and a press and release on a window of the selected group enters
it; a drag, the keys, the wheel, magnetic snapping (the group's one outline, `unionBox`,
`outlineOf`) and arranging (by each group's lead) move a group as one; removing windows tidies the
groups they leave in the same change (`tidyCommands`). `groupCommands`, `ungroupCommands`,
`groupTreeOf`, `selectionOnPress`, `selectionOnTap`, `selectionToggled`, `selectedGroupsOf`,
`movesWith`, `arrangeLeadsOf`, `windowsIn`, `selectionOnTurn` and `GroupingRefusal` are exported;
`revealWindow` selects a window as a press does (`selectionOnTurn`), its group with it. `CompositionStep`
has no `group` kind and `groupWindows` is gone.

The windows on a base may stand in a block of columns above it or below it
([ADR 0041](../../docs/adr/0041-windows-on-a-base-may-stand-in-a-block-of-columns.md)):
`ArrangeStyle` has `stack-top` and `stack-bottom`. The block has as many columns as fit within the
base's width as drawn and 15% more (`BLOCK_LEEWAY`), one at least, centred on the base and filled row
by row away from it, each window the size the host gives (`WindowTraits.columnSize`,
`ArrangeStacks.columnSize`; the base's own when it gives none; one that is no size is refused, field
`columnSize`). `columnPlace` puts a window on the nearest place no window covers (`ColumnPlaced`).

The world is as large as its windows need where they stand, and never smaller than its least:
navigation fits it after every commit that changed them (`Swf.World.fitAxis`), outside the history,
keeping the host's `worldGap` free at its seam (`NavigationOptions.worldGap`, 0 by default).
`swf.world.size` and `Policies.resizeWorld` set the least, which no window's place restricts, and
`Policies.worldSize` gives the world with the leasts offered.

Places on a base are found on the wall the world makes, past its ends if need be, and the world grows
to hold them: a window put in a block of columns always has a place, on the side it is put on, where
a full block was refused and a long one came round to the other side. `placeOnBase` takes how the
window stands on its base (`OnBase`: its style, height, size in columns and distance) and answers
with a `Standing`, whose `commands` make the world large enough and go before the window's own.
`WindowTraits.arrangeStyle` and `columnSize` take the window, then its base, so one base may hold a
block above it and another below it. `wallOf`, `wallWith`, `standing` and `inRoom` take the place of
`outlinesOf`, and `columnPlace`, `spiralPlace` and `stackedPlace` take a `Wall`.

`placeBeside` says where a new window goes beside the one it belongs to, and `placeApart` where one
that belongs to nothing stands, in a place of its own in the row: each clear of every window, none
of which moves, with the `commands` that make the world hold it. `NavigationOptions.besideGap` is the
room between a window and one beside it, 0.3 units by default. Arranging stands the places side by
side from straight ahead to the right, each with what belongs to its window (`stackOn`, and the new
`WindowTraits.beside`), where it spread the windows evenly round the whole circle; `arrangedAround`
takes `ArrangeRules` in place of `ArrangeStacks`. `revealWindow` takes `least`, to move the camera no
more than it takes for the window to be wholly in sight.
