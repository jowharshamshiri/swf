# Changelog of @swf/navigation-ui

Each release of @swf/navigation-ui and what it changed for those who use it. Versions follow
semantic versioning: before 1.0.0, a minor version may change the public API incompatibly and a
patch version never does; from 1.0.0, only a major version does.

## 0.1.0

The first release. The navigation controls as Svelte components on the wsb UI kit, each taking a
`NavigationModel` and nothing else: the panorama with its guides, the centre by mode, the view switcher, the view's controls, the radar, the inspector with
each window's actions, the focus strip, the map, the overview with search, and the experiment
panel. A host mounts the ones it wants, leaves out or replaces the view's controls, the focus strip,
the map and the overview, and gives navigation's keys its page (`navigationKey`). The controls'
English messages, every navigation command's name, and the kit's chrome tokens come with them.

The inspector places a window by its angle, its distance along the floor and its height, with no
turn; a window's place is said by its heading, its distance along the floor and its height. The
panorama's key help and the held window's hint offer no turning of a window.

A double press on a window's dot on the radar or the map focuses it, or closes its focus when it is
the window in focus (`MapDrawerOptions.onopen`), as a double press on its title bar in the panorama
and on its card in the overview do.

The key help says the wheel over a title bar brings a window nearer or farther, a scroll sideways
over the background turns the view, and the wheel over it, or a pinch, narrows or widens it.

`navigationKey` takes every key, those typed in a window's content too, and there takes only the
key that leaves it (`NavigationKeys.leaveContent`, F6 by default, `DEFAULT_NAVIGATION_KEYS`), which
runs `swf.content.leave`. `NavigationModel.contentFocused` says which window's content has the
keyboard, and the messages say how to leave it. It follows the keyboard out of a window's content in
every browser when the host's own update removes the part that held it, Svelte's included.

The panorama focuses a window on the router's double press (`pointer.doublePressed`), not on the
browser's `dblclick`: two presses on a window near in time and place, never two drags. A marker on
the map moves past the slop of the pointer that pressed it.

A finger or a pen takes a window's mark on the radar or the map within 22 pixels of it (a 44 pixel
target), a mouse within 12; a double press there reaches as far as the presses before it.

The view's controls have a camera pitch slider beside the heading (`page.view.pitch`), from -90° to
90°, running `swf.view.pitch`. The controls stand in two columns, the camera's heading and pitch
beside the field of view and the workspace's turn, while each column has room to be read, and one
under another where it has not (the kit's `Columns`), where a row squeezed their labels a letter to
a line. The panorama's keys say a drag on the room and Alt with Up and Down look up and down.

The view's switcher can be listed in a menu, for a host whose head folds it away when it is too
narrow (the kit's centre actions): `modeSwitcherEntry` gives it as a menu entry, the view modes and,
while workspace orbit is on, what a background drag turns, each a choice; `chooseInModeSwitcher`
runs what is chosen there as the switcher does.

The inspector no longer removes a window: the close on the window's title bar does, and the removal
notice with its undo says every removal, by the close or by a control.
`navigationWords` gives the close's words (`window.close`; `inspector.remove` and
`inspector.remove.detail` are gone), and
`kitIcon` and `kitNavigationIcons` read the kit's icons as drawings for a title bar's buttons.

`WorldControls` sizes the world
([ADR 0026](../../docs/adr/0026-the-world-has-a-width-and-a-height.md)), wherever a host places
it: a world width slider (`page.world.width`) and a world height slider (`page.world.height`), the
kit's sliders with a number to type, from the least size that keeps the room's windows apart to the
most, previewing as they move and one undoable change when let go (`swf.world.size`; a refusal is
said under them, `page.world.refusal`). The radar's wedge
and gauge show the share of the turn and of the world's height the view shows, and the panorama's
guides dash the seams wherever the view shows the whole turn or the world's whole height. The
inspector's height slider reaches round a world of any height, its ends the whole steps just past
half of it. The map, the radar and the overview find the windows the view shows by projecting the
scene once a drawing, where they projected it once a window.

The world wraps up and down
([ADR 0025](../../docs/adr/0025-the-world-wraps-up-and-down-as-it-does-round.md)). The view's
controls have a camera height slider (`page.view.height`, half the world's height either way) in
place of the pitch slider; the panorama's guides draw a line of height every eighth of the world's,
the world's level strongest, and dash the seams at the top and bottom of the world's whole height;
the overview's board is the world unrolled round the camera, its height across the middle and the
world's seam at the top and bottom; the radar has a gauge at its right (`RADAR_GAUGE`): the world's
height round the camera, the share the view shows, each window a tick; the inspector's height
spans the world's.

With workspace rotation off, the view's controls have no Workspace turned slider, as the view's
switcher has no choice of what a background drag turns: a capability switched off takes its
controls away, and drags and the sliders turn the camera alone.

The panorama draws a guide line while a moved or resized window snaps (`SnapGuides`,
`SNAP_GUIDES_LAYER`): 2 pixels (`SNAP_GUIDE_WIDTH`) in the kit's focus-border colour, along where the
edges meet or line up, gone when the snap lets go. The gesture bar names a level edge and says that
Ctrl or ⌘ drags freely. The experiment panel's snap reach is in pixels (`snap.reach`), and its spoke angle is gone.

What navigation says stands in one status line at the start of the host's centre head
([ADR 0036](../../docs/adr/0036-what-navigation-says-stands-in-one-status-line-in-the-hosts-head.md)):
`NavigationStatus.read` gives the kit's `CentreStatus` for `CentreState.status`, one thing at a
time: a problem (the host's, a refused command, a key that did nothing), the gesture under way with
Cancel, a message with Undo (a window removed, the last quick action, the host's message, the newest
first, then how the last gesture ended), or a hint (the window in focus with Next and Close focus,
what background drags turn, how windows are handled). The panorama draws no bars or notices, and
its `notices` and `bars` are gone: a host says its own through `HostStatus`.
`NavigationModel.dismissEnded` stops saying how the last gesture ended.

One view ([ADR 0037](../../docs/adr/0037-one-view-and-a-window-in-focus-over-it.md)):
`NavigationCentre`, `ModeSwitcher`, `modeSwitcherEntry`, `chooseInModeSwitcher`, `offeredModes`,
`compactView`, `FocusStrip`, `MapView` and `Overview` are gone, with `ContentPreview` and
`HostContent.preview`, `NavigationModel.modes`, `mapRequest` and `showInMap`, and their messages;
a host shows `Panorama` as its centre. What a drag on the background turns is its own control,
`NavigationSwitch` (`editor.actions.navigation`), with `navigationSwitchEntry` and
`chooseInNavigationSwitch` for a head that folds it into its menu. The radar draws through `RadarDrawer` alone. With a window
in focus the status line says it and its place among the windows at its distance, with Previous,
Next and Back to the room (`page.focus.previous`, `page.focus.next`, `page.focus.leave`); F gives the
selected window the whole view and Escape gives the room back. `kitNavigationIcons` draws focus,
back to the room, next and previous with the kit's pane zoom, pane unzoom, chevron and back.

Ctrl+G (⌘G on a Mac) groups what is selected and Ctrl+Shift+G ungroups it, wherever the keyboard is
but in a field or a window's content (`navigationKey`); no key alone does either. A selected group
shows its bounds over the panorama, a one-pixel rectangle in the kit's focus-border colour 4 pixels
outside its windows (`GroupBounds`, layer `swf-group-bounds`). The inspector's Selected together
groups with an optional name (`page.inspector.together.group`) and ungroups a selected group
(`page.inspector.together.ungroup`), each naming its keys.

No key removes, closes or hides a window: Delete and Backspace no longer remove what is selected
while the panorama has the keyboard (`navigationKey`), which a press on a window's title bar gives it
while its reader is typing in the window. Its close control or a command that names it
(`swf.window.remove`) removes one.

The status line names the group background drags turn as its host labels it, with no words round the
label: "Background drags turn The room round the camera".

`WorldControls` sets the world's least width and least height, and says the size the world has now
(`world.now`).
