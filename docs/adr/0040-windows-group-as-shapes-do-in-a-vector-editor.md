# 0040. Windows group as shapes do in a vector editor

- **Status:** Accepted; amends [0016](0016-title-bars-and-live-content-keeping-its-input.md): a
  press selects the group the window pressed stands in; amends
  [0035](0035-windows-snap-to-each-others-edges-from-every-side.md): what moves together snaps as
  one outline
- **Date:** 2026-12-21
- **Requirements:** FR-125, FR-126, UX-007

## Context

Readers asked to group windows as shapes are grouped in a vector editor (2026-12-20): some windows
gathered so they are selected and moved together, kept so, and broken apart again, with the same
habits as alignment and snapping, as a general function that later features build on (a window with
a document beside it in a window of its own, say).

Figma, Illustrator and Keynote agree on most of it. Cmd or Ctrl with G groups what is selected and
Cmd or Ctrl with Shift and G ungroups it; no single key does either. A press on any shape of a
group selects the whole group, and a drag of it moves the group; the group is entered to work on
one shape (a double click in Figma and Illustrator; in Keynote and PowerPoint a second click on a
shape of the selected group selects that shape). Groups nest. Grouping shapes from different
groups takes them out of those groups. A group left with one shape is no group. A selected group
shows its bounds. Snapping and alignment treat a group as one shape.

In the room a double press on a window's title bar focuses it ([ADR 0037](0037-one-view-and-a-window-in-focus-over-it.md)),
and Ctrl or ⌘ with a click adds a window to the selection, so neither can enter a group.

The scene already has group nodes: a group holds its members as child nodes, each keeping its
place in the world, and composition gathered windows into a group of its own
(`Swf.AppComposition`'s `group` step, which left a group with one window standing).

## Decision

- **A group is a scene node of kind `group`** standing in the group the host's windows stand in,
  its grouping root (`NavigationOptions.groupRoot`, null for the scene's root), never dissolved.
  Its members are its child nodes, windows and groups; it stands at the camera
  (`groupAtEye`), so it takes no press meant for its windows. Groups are kept in the snapshot with
  the windows, so they come back with the layout.
- **The selection holds windows only.** A group is selected when every window it holds is. The
  window worked on is the selection's first, the one pressed.
- **What a press selects** (`pressSelect`): a window already selected keeps the selection, so a
  drag moves all of it; any other window is selected first, with every window of the outermost
  group it stands in, seen from the group the selection stands in: inside a group, a press on
  another member of it selects that member, and outside it the outermost group there. Live content
  pressed selects as a press on its title bar does, its content keeping the press.
- **Turning to a window** (`turnSelect`): revealing it (`revealWindow`, search) or a host working on
  it selects it as a press does, and keeps a selection that holds it, the window first, so a
  group selected whole stays so.
- **Entering a group** (`tapSelect`): a press and release, with no drag, on a window of the group
  that is the whole selection selects the member of that group the window stands in, one level in
  at each press, as Keynote does. Ctrl or ⌘ with a click (`toggleSelect`) puts a window in with
  what a press would take, or takes it out with the outermost group of it wholly selected.
- **Grouping** (`groupPlan`, Ctrl+G or ⌘G, `swf.window.group`): what is selected, each wholly
  selected group as one member, goes into a new group in the innermost group holding them all,
  each keeping its place in the world; two members at least. **Ungrouping** (`ungroupPlan`,
  Ctrl+Shift+G, `swf.window.ungroup`) dissolves each wholly selected group, the outermost, by one
  level, its members going to its parent. Each is one change in the history.
- **A group is tidied whenever its members leave it** (`tidy`): grouping elsewhere, or windows
  removed. A group left with no window is removed; one left with one member is dissolved, its member
  taking its place; one left with two or more stays. The tidying goes in the same change as what
  left the group, so one undo puts both back.
- **A group moves as one shape** (`moveTogether`): a drag of any of its windows, the wheel over
  one, the keys and a keyboard hold move every window of the selection the move takes by the same
  turn round the camera and the same rise, and nearer or farther by the same distance, which stops
  where the first of them reaches a wall. The router asks the host which windows move with a
  window (`movesWith`) and what a tap selects (`selectionOnTap`); navigation answers from grouping.
- **A group snaps as one shape:** the one outline round its windows, as drawn, snaps to the
  windows outside it, as one window's does; its own windows are no neighbours.
- **Arranging places a group as one** (`arrangeLeads`): its lead, its first window, is placed as
  any window is, and every other window keeps its place relative to the lead.
- **A selected group shows its bounds:** a one-pixel rectangle in the UI kit's focus-border colour,
  4 pixels outside its outline (`GroupBounds`).
- **The decisions are the Lean model `Swf.Grouping`,** with their claims proved. Composition's own
  `group` step is gone: gathering windows into a group is grouping's.

## Alternatives

- **The selection holding the group node.** Closer to a layers panel, but every host and control
  that reads the selection as windows (the inspector, the radar, the window worked on) would have
  to tell groups from windows; a group being all its windows selected needs no such change.
- **A modifier with a click to select a member.** Ctrl and ⌘ already add to the selection, Alt
  takes a window by its content, and Shift moves along the floor; a second press, as Keynote's,
  needs none.
- **A double press to enter a group.** It focuses a window.
- **Keeping a group of one.** Composition did; no vector editor does, and a group of one moves and
  shows bounds as its window alone does, saying nothing.
- **Groups as metadata on windows.** The scene's group nodes already keep places relative to a
  parent and are kept in the snapshot; a second record of membership would be a parallel one.

## Consequences

- A host states its grouping root: one whose windows stand in a group of its own and named none
  would have a press take that whole group. The option is required, so none is left unsaid.
- A press on a grouped window selects its group, and a drag of a window among several selected
  moves them all, as in vector editors; a window alone still moves alone.
- `apps/reference/test/grouping.test.ts` checks grouping and ungrouping as one change each, undo
  and redo, nesting, tidying, refusals, the selection rules, a drag, the keys and a snap moving a
  group as one, arranging by the lead, and the snapshot keeping groups.

## Migration impact

Hosts pass `groupRoot`. `swf.window.group` takes the selection when given no windows and no
longer needs a name; `CompositionStep` has no `group` kind and `groupWindows` is gone, replaced by
`Navigation.group`. `Swf.Gesture.selectionOnPress` is `Swf.Grouping.pressSelect`, which with no
group decides as it did. Saved layouts need nothing: a layout with no group has none.
