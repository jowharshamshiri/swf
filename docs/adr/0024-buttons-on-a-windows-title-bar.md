# 0024. A window's title bar carries its buttons: the host's actions, then its close

- **Status:** Accepted; amended by [0030](0030-a-title-bar-keeps-a-least-size.md): a bar's buttons
  are as high as the bar at its least size on a far window, and a narrow bar's name gives way to
  its least before its buttons do; and by [0038](0038-a-title-bars-button-carries-a-count-and-a-tone.md):
  a button may carry a count and a tone; and by [0039](0039-a-title-bars-button-may-be-a-toggle.md):
  a button may be a toggle, drawn pressed while it is on
- **Date:** 2026-12-14

## Context

A reader removed a window from the workspace through the inspector: select the window, open the
panel, find the section at its foot, press its button. Removing a window is among the commonest
things done to one, and every windowing system the reader knows puts it on the window itself.

A host also has actions that belong to one window and not to the workspace: restarting what a
window shows, waking it, reloading it. With nowhere on the window to put them, a host built
controls of its own beside the panorama, apart from the window they act on.

Editors show both in the same place: a tab's or an editor group's title carries the editor's
actions, then its close, at its right end.

## Decision

A window's title bar carries buttons at its right end, side by side, each a square as high as the
bar at the card's scale (`titleButtonsOf`), drawn by both backends from the renderer's
`chrome.buttons`, each its icon (an `IconDrawing`: SVG's shapes on lucide's 24-unit grid, stroked
and never filled) in the bar's name's ink, the one the pointer hovers grounded in that same ink at
`TITLE_BUTTON_HOVER`'s opacity, as the wsb UI kit grounds a tab's close: a ground of a colour of its
own would vanish under a light icon on a dark bar, or a dark icon on a light one. A bar too
narrow for them all keeps the last ones whole and leaves out the first; a window shown by its label
alone shows none. The name is written in the rest of the bar.

Picking reports a press on a button in the `title-button` region with the button's ID, ahead of the
resize band's corner it lies in and, for a coarse pointer, as far above it as the bar reaches. The
Lean model `Swf.Gesture` gives the region its own hover, `press`, shown as a pointer, and routes a
press there to the policies as a bar's; arbitration orders it as the bar it lies on. A tap on a
button never pairs into a double press, and no policy that moves or selects a window takes it.

In `@swf/navigation`, a window's buttons are the host's actions (`WindowTraits.actions`), then
navigation's own close, which removes the window (`removeWindows`) as one undoable change and
leaves its content as it is. A tap on a button presses it; the command `window.press` presses it
from a key or a program, and refuses a window or a button that is not there, naming the argument.
`Navigation.onRemoved` says each removal, so the controls say a removal by the close with its undo
as they say any other. The inspector no longer removes a window.

## Alternatives

- **The close alone, in the framework.** The host's actions would still need a place of their own,
  and the bar would be laid out twice.
- **The host's actions in a menu on the window.** A menu hides what is offered behind a press, and
  the few actions a window has are seen at once on its bar.
- **Buttons as live DOM over the bar.** The geometry backend draws the bar on its canvas, where no
  element can stand; a drawing both backends draw keeps them one.
- **The removal kept in the inspector beside the close.** Two places for one action, one of them
  far from the window.

## Consequences

- A reader removes a window from its own bar, and a host puts its actions on the window they act
  on. The reference application's browser suite presses the close in both backends and sees the
  window leave and come back on undo.
- `NavigationWords` gains `close`, and `NavigationOptions` the `icons` its close is drawn with; no
  ink is added, the hovered ground being the bar's own name's ink.
- `@swf/navigation-ui` reads an icon of the wsb UI kit as a drawing (`kitIcon`,
  `kitNavigationIcons`), so the close is the kit's.

## Migration impact

A host of `@swf/navigation` gives `words.close` and `icons.close`. A host that removed windows
through the inspector's button finds the close on each window's bar. Snapshots are unchanged.
