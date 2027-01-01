# Changelog of @swf/models

Each release of @swf/models and what it changed for those who use it. Versions follow semantic
versioning: before 1.0.0, a minor version may change the public API incompatibly and a patch
version never does; from 1.0.0, only a major version does.

## 0.1.0

The first release. The framework's and the reference application's state machines and decision logic, written in Lean with their invariants proved, and compiled by lungo into one WebAssembly program that this package loads once when it is first imported. Only the packages that decide something through it depend on it.

The models refuse input they cannot decide on. `wrapPointerStep` answers `invalidX` for a pointer
place that is not finite. `workspacesStep` refuses every event once the workspaces are disposed,
saving now among them, and takes a second disposal as done.
`bestBid` answers a `BidOutcome` (`winner`, `noBid`, or `invalidPriority` naming the first bid
whose priority is not finite), and `pickOrder` a `PickOutcome` (`ordered`, `invalidTolerance`, or
`invalidHit` naming the hit and the field that is not finite). `compositionPlan` refuses to move
the last surface out of a window that holds other nodes, as it refuses to merge that window, for
the same reason. `surfaceStep` announces a step exactly when it changes the state or the handle
fails.

`guideStep` advances the reference application's guided scenarios, starting each at its first
step and ticking a step off only when its condition holds while it is due, in order, never undone.
`challengeTarget` names the window a timed window-finding run asks for, never the selected one and
behind the camera whenever one is, and `challengeStep` counts a run's actions, ends it only when
that window is selected, and keeps its record.

`experimentPlan` gives the reference application's experiments: the modules each turns on (the
capability it isolates alone, or all eight), and the view it sets up from what the scene offers
(focus only on a window there is, drags turning the workspace only while a group is designated,
the whole circle for seamless 360°). `experimentOf` names the experiment a combination of the
modules' switches is, or none for a custom combination.

`handoffStep` begins a handoff only from `active` or `degraded`, refusing a `begin` while one is
under way, and takes the new `failed` event, which returns a handoff under way to the previous
backend: `active` when it still works, `degraded` otherwise. `viewportOpened` is the state a
viewport opens in, `degraded`, with no backend yet.

`wheelTurn` says how far a wheel turned from its scroll's deltas: `deltaY`, or `deltaX` when
`deltaY` is zero, so a wheel the platform turned sideways reads as it does upright.

`wheelRoute` says where a wheel goes: to the press held in its viewport whenever one is, pending
or running, whatever is under it and whatever modifier is held, so nothing else changes the scene
in the middle of a gesture; with no press held, by what is under it and the depth modifier.

`commit` takes a restore that starts the history afresh (`fresh`), emptying both stacks and
recording nothing, and says so (`clearUndo`). `Swf.Spaces` decides named spaces: `spacesNameIssue`,
`spacesInitial` and `spacesStep`, which opens another space only once the space shown is saved or
its changes are given up. `workspacesMigration` decides which entries the reference application
stored before spaces become which spaces; the visit and named-save decisions it replaces
(`workspacesNameIssue`, `workspacesNewest`, `workspacesStale`, `workspacesSavedAt` and the
`restored` event of `workspacesStep`) are gone.

`Swf.Room` decides where windows stand in the room: places and their limits, the drag, the wheel, a
drop on the floor plan and the derived elevation. `Swf.AppSpacing` keeps a window put on a spoke
clear of its neighbours. `Swf.Fallback` no longer weighs whether a projection is nonlinear: exact
and native presentation need transforms that scale a card (`cards_need_scaling`). A wheel burst
counts the wheel's turn in pixels (`Burst.turned`).

`Swf.Arbitration` knows a window's title bar (`HitRegion.titleBar`): a title bar lies at its
window's depth, occluded by a nearer window's occluding card as any other hit is
(`titleBar_hidden_by_nearer`), what is drawn and not occluded ranks before what is occluded
(`unoccluded_before_occluded`), and a surface under its own window's title bar does not count
(`titleBar_covers_own_surface`). `Swf.Gesture`'s `Region` has the title bar too.

`Swf.Gesture.selectionOnPress` decides the selection after a press on a window: the window alone,
unless it is already among the selected (claims `pressed_selected`, `changed_iff_not_selected`).

`Swf.AppFocus.doublePress` decides a double press on a window: it closes the focus on the window in
focus and focuses any other (claims `leaves_iff_focused`, `focuses_the_pressed`).

`Swf.Gesture.pointerRoute` takes a pointer leaving the view and routes a pointer no gesture holds
as hovering (`hover`, `unhover`; `hovers_only_free`), and `hoverShows` says what a press would do
where it hovers, from `pressRoute` itself (`shows_what_a_press_does`).

`Swf.Gesture.wheelRoute` takes what is under the wheel, whether it is a picture, Ctrl and a sideways
scroll, and routes the wheel over a window's title bar, frame or picture to move it, over live
content always to the content, and over the background to turn or zoom the view
(`depth_move_iff`, `content_keeps_the_wheel`, `background_turns_and_zooms`). `Swf.AppWheel`'s bursts
carry a window along the floor or the workspace round the camera (`Carries`).

`Swf.Arbitration` orders a window in front before every other window's hits of the same priority,
and never marks it occluded (`Hit.front`, `front_before`).

`Swf.Gesture.pressedTwice` says whether a tap is a double press's second: on the window of the tap
before it, near enough and soon enough (`pressed_twice_iff`). `Swf.Arbitration` orders a handle's
reach past what its window draws after every hit on something drawn, and never lets one occlude
(`Hit.reach`, `reach_after`, `reach_hides_nothing`).

`Swf.Gesture`'s press facts tell the host's takeover control (`control`), the takeover modifier
held (`modifier`) and content that keeps it (`keepsModifier`) apart; `takesOver` decides whether a
takeover takes a press (`takes_over_iff`), and content that keeps the modifier keeps the press
(`kept_modifier_stays_native`, `modifier_takes_free_content`).

`Swf.Room.placeOf` reads a point's distance along the floor and its height against the room's
limits (`readAt`): a reading within a billionth of a unit of a limit is that limit exactly, so a
window the room keeps at a wall reads as standing at it, and every other reading is left as it is
(`read_at_far_limit`, `read_at_near_limit`, `read_elsewhere_unchanged`, `place_read_at_limits`).

`Swf.Gesture.wheelRoute` routes an upright scroll over the background, Ctrl held or not, `zoomView`,
and a sideways one without Ctrl `turnView` (`background_turns_and_zooms`,
`upright_background_wheel_zooms`); no wheel pitches the camera. `Swf.Room` has the camera's pitch: `pitchLimit` (straight
up), `keepPitch`, `readPitch` (a pitch within a billionth of a limit is the limit) and `pitchedBy`,
never past straight up or down, and `revealPitch`, the pitch that brings a window into view: kept
when it is in view, centred when it fits, its top at the view's top when taller
(`reveal_within`, `reveal_keeps_a_window_in_view`, `reveal_centres_a_window_that_fits`,
`reveal_tops_a_window_taller_than_the_view`), and `revealLook`, which shows the window in focus
where that pitch leaves its title bar out of view (`reveal_look_pitches_by_reveal_pitch`,
`reveal_focuses_only_out_of_reach`, `reveal_in_view_never_focuses`).

`Swf.Attention` decides each window's attention mark: `attentionStep`, what `attention.set` does
to the marks, setting a mark only on an active node with a sentence a mark can say and in the place
of any it had (`unknown_refused`, `set_only_valid`, `set_marks`, `clear_clears`,
`one_mark_each`), and `attentionSettle`, which marks a commit keeps: those of active nodes, in
order (`settle_keeps_active`, `settle_one_each`).

`Swf.Gesture` knows a button on a window's title bar (`Region.titleButton`): a press there is
routed as a bar's, hovering it says `press` (`a_button_shows_its_press`), and the wheel over it
moves the window nearer or farther as over its bar.

The world has a width and a height (`Swf.World`): `leastSize` decides the least size a world can
take with its windows (no window wider or higher than the world, no two that do not overlap brought
to overlap), `axisRange` the sizes a control offers, and `resizedHeight` where a height goes when the
world's height changes, keeping its share. A drag turns a window by the pixels a turn spans
(`RoomDrag.across`), in place of the view's width and field of view.

The world wraps up and down by the same rule as round (`Swf.Room.wrap`): a window's height wraps
by the world's height wherever it is moved (`keepInRoom`, `dragStep`, `raisedBy`), the room's limits
are the floor's nearest and farthest and the world's height (`RoomLimits`), and bringing a window
into view decides the camera's height (`revealHeight`) in place of its pitch. The wrapped cursor
wraps a pointer past the view's top or bottom when it shows the world's whole height
(`WrapFrame`'s `across` and `down`, `wrapsDown`); snapping compares rows the short way round the
world (`Swf.AppSnap`, given the world's height) and has no horizon; a mode returns to a camera's
rotation and position (`Swf.ViewMode`); the overview places a card down by its height above the
camera's (`Swf.AppOverview`).

A window put on a stack goes above when the two ends lie no farther apart than the rounding a
window's place carries (`Swf.Stack.takesAbove`, within `Swf.Room.readTolerance`): an exact
comparison sent the third of three windows as high below, the stack's two ends a few units in the
last place apart once the windows stood.

`Swf.Spiral` decides a spiral of windows round a base: `placeAt` the order of each layer's places,
from north counter-clockwise round the base, corners included, and `spiralPlace` the first place,
layer by layer, whose cell no window covers, a cell the size of its column by its row (the base's
column and row as the base is drawn, the rest the cell the host gives). It proves that each layer
starts north, takes every place on it once and closes round the base, each place sharing an edge
with the next, and that the place given is clear of every window and the first such.

`Swf.AppSnap` snaps a window's outline to a neighbour's edges from every side, within a reach in
screen pixels (`SnapScale`, `SnapSettings.reach`): flush to the facing edge, level with
the like edge, or centred, and a spoke within the same reach. A ring takes a distance within the
ring threshold, in world units, only while a move changes the window's distance
(`SnapGrip.move`'s `outward`). A resize snaps only the sides it drags (`SnapGrip`), and a free drag
snaps nothing. A neighbour's snap within reach wins over a spoke or a ring, then the nearest, then
flush, level and centre in that order. It proves that a flush edge meets its neighbour's exactly,
that a level one is exactly level, that a resize moves only a dragged edge, that a free drag follows
the pointer, that spokes and rings pull no farther than their reach, that a gesture keeping a
window's distance never moves it nearer or farther, and which snap wins.

One view: `Swf.ViewMode` and `Swf.AppOverview` are gone, and `Swf.AppFocus` decides a window in
focus: `focusRound` the windows at its distance in the panorama's order, `focusStep` the next or
previous, wrapping (claims `round_same_tier`, `step_in_round`, `next_wraps`, `previous_wraps`,
`unseated_none`), and `doublePress` focusing a window or giving the room back. `Swf.AppFeatures`
and `Swf.AppExperiments` have seven capabilities, without the map; `Swf.AppDepth` no longer takes a
focused window.

`Swf.Grouping` decides grouping windows as shapes in a vector editor (ADR 0040): `pressSelect`
(what a press selects: a group whole, the window pressed first; nothing changed for a window
already selected), `tapSelect` (a press and release entering the selected group a level),
`turnSelect` (a window turned to selected as a press selects it), `toggleSelect`, `selectedGroups`,
`groupPlan`, `ungroupPlan`, `tidy` (a group left with no window
removed, one left with one member dissolved), `moveTogether` (a group moved as one shape, along the
floor stopping where its first window meets a wall) and `arrangeLeads`, each with its claims
proved. `Swf.Gesture.selectionOnPress` is gone for `pressSelect`, and `Swf.AppComposition` has no
`group` step: gathering windows into a group is grouping's.

`Swf.Columns` decides a block of columns of windows above or below a base (ADR 0041): `columnCount`
the most columns that fit within the base's width as drawn and a leeway, one at least, and
`columnPlace` where a window put in the block goes, the place nearest the base, edge to edge in one
of its columns, that no window covers, the westmost on a tie, each with its claims proved.

`fitAxis` gives a world's size along one axis from the windows on it, in whole ticks: what they span
and a gap in whole steps, or the least, with where its middle goes and whether its seam stayed.
`leastSize`, `axisRange` and `resizedHeight` are gone.

`columnCount` and `columnPlace` are decided on outlines in whole ticks on the wall the world makes
(`WallRect`): a window in a block always has a place, on the side asked.

`besidePlace`, `rowPlace` and `showBy` are new: a place beside a window, a place of its own in the row,
and the least move that shows a window.
