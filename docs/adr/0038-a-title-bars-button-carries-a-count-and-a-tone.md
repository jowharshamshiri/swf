# 0038. A title bar's button carries a count and a tone

- **Status:** Accepted; amends [0024](0024-buttons-on-a-windows-title-bar.md)
- **Date:** 2026-12-17

## Context

A host's action on a window can stand for things that wait behind it: notifications a session sent
its reader and he has not seen, each more or less urgent. The reader should see from the room, at a
glance, that something waits on that window, how much, and how urgent the most urgent of it is,
without a press. The button's label says it to assistive technology and as its tooltip, but a
label is not seen until the pointer rests on the button.

A window's attention mark ([0023](0023-attention-marks-as-view-state.md)) says what the window wants
of the reader in a sentence after its name. It is one mark per window, kept as view state, and says
nothing of the action that would answer it.

## Decision

A title bar's button may carry a badge (`TitleButtonBadge`): a count, a whole number at least 1,
and a tone (`TitleButtonTone`): `neutral`, the bar's name's ink as every other button, or an
attention tone, `waiting` or `alert`, the ink of the attention marks of that tone, so a host needs
no ink of its own for it. Both backends draw a `neutral` button as every other, its icon in the
name's ink, and a `waiting` or `alert` one as the attention mark of that tone is drawn: on a ground
of the tone's ink, its icon in the ground ink, so it reads on a bar of any colour. Two or more are
counted in a pill of the icon's ink at the button's top right corner (`titleButtonCountOf`), the
figures in the ink under the icon (the ground ink on a `neutral` button, the tone's on a toned one),
`99+` past 99 (`titleButtonCountText`); one is shown by the tone alone. The pill is
drawn only: the label says the count. A badge that is not one (`titleButtonBadgeIssue`) fails the
frame, naming the window, the button and the field. The DOM backend marks the button
`data-swf-title-button-tone` and the pill `data-swf-title-button-count`. In `@swf/navigation` a
host's action carries its badge through `WindowAction`.

## Alternatives

- **The window's attention mark.** It is one per window and a sentence, and the action that answers
  what waits stays apart from it; the count would be written in words.
- **A count beside the button, taking room of its own.** The bar's room goes to the name first, and
  a narrow bar would lose a button to its count.
- **An ink of the host's for the badge.** Two more inks every host gives, when the attention marks'
  already say waiting and alert.
- **The icon alone in the tone's ink.** On a bar the host colours, an icon in the alert red over a
  dark blue bar barely shows: the room's pictures of a swing's alarm showed it. The ground of the
  tone's ink reads on any bar, as the attention marks do.

## Consequences

- A host counts what waits behind an action on the action's own button, in the inks the reader
  already knows from the attention marks.
- The geometry backend draws each button's icon at the bar's scale wherever the button stands;
  before, an icon was sized by its button's place on the bar. The geometry renderer's tests check
  every icon's size, and both backends' tests the badge's inks and its pill.

## Migration impact

None for a host: the badge is optional, and a button without one is drawn as before. Removing it
would leave hosts that count on their buttons with the label alone.
