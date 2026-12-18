# 0039. A title bar's button may be a toggle

- **Status:** Accepted; amends [0024](0024-buttons-on-a-windows-title-bar.md)
- **Date:** 2026-12-18

## Context

A host's action on a window can switch something about it on and off: whether the agent a window
shows is woken on its schedule, for one. The reader should see from the room which way each window
stands, without a press, and switch it from the window itself. A button that only acts says what a
press will do, not how things stand: a pause icon on every window says nothing of which are paused.

Editors draw such an action in their toolbars as a toggle: the same icon either way, checked while
it is on, on a ground of its own and outlined, so the state shows at a glance and the action stays
where it was.

## Decision

A title bar's button may be a toggle (`TitleBarButton.pressed`): `true` while what it switches is
on, `false` while it is off, and absent for a button that is no toggle; anything else fails the
frame, naming the window, the button and the field (`titleButtonPressedIssue`). Both backends draw
one that is on grounded in its icon's ink at `TITLE_BUTTON_PRESSED`'s opacity, stronger than a
hovered button's ground, and outlined in that ink inside its square, `TITLE_BUTTON_PRESSED_STROKE`
wide at the bar's scale; hovering it grounds it further, at `TITLE_BUTTON_HOVER`'s opacity over it.
One that is off is drawn as every other button. In the icon's ink, the look reads on a bar of any
colour, and on a button with an attention badge it is drawn in the ground ink the icon takes there.
The DOM backend marks a toggle `data-swf-title-button-pressed` with its state. The look is drawn
only: the host's label says the state, as it says a badge's count. In `@swf/navigation` a host's
action carries its state through `WindowAction`, read at every frame as the actions are.

## Alternatives

- **Two icons, one for each state.** The icon then says what a press does, not how things stand,
  and a reader cannot tell a paused window from one whose pause is offered without reading the
  label.
- **A badge for the state.** A badge counts what waits behind an action; a toggle that is on has
  nothing waiting, and its tone would compete with the attention marks.
- **ARIA's pressed state.** The bar's buttons are images named by their labels, reached by the
  pointer and by `window.press`, not by the keyboard's focus; their label says the state to
  assistive technology as it says a badge's count.

## Consequences

- A host shows and switches a window's on-off state from the window's own bar, in the bar's own ink.
- Both backends' tests check the look on and off, under the hover and over a badge, and the
  refusal of a state that is neither.

## Migration impact

None for a host: the state is optional, and a button without one is drawn as before.
