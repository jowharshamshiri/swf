# 0030. A window's title bar keeps a least size on screen, however far the window is drawn

- **Status:** Accepted; amends [0019](0019-every-part-of-a-window-at-its-depth-and-scale.md): a
  title bar is drawn at its card's scale down to its least size, and
  [0024](0024-buttons-on-a-windows-title-bar.md): a narrow bar's name gives way before its buttons
- **Date:** 2026-12-16

## Context

A window's title bar was drawn at its card's scale, as every other part of the window
([ADR 0019](0019-every-part-of-a-window-at-its-depth-and-scale.md)). Under perspective and the
lens ([ADR 0020](0020-windows-in-full-drawn-by-perspective.md),
[ADR 0022](0022-the-field-of-view-zooms-as-a-lens.md)) a card shrinks without limit as its window
stands farther off or the view widens: in wsb's room, at the whole circle, a window on its opening
ring is drawn at a quarter of its size, its name written 3 pixels high and its close 6 pixels
across. A reader who zooms out to see many windows at once can then read none of their names, and
press none of their buttons. A map keeps its labels legible whatever its zoom; a title bar is a
window's label.

## Decision

A title bar has a least size on screen (`TITLE_BAR_LEAST_SCALE`, 11/12): its name is never written
smaller than 11 CSS pixels, the wsb UI kit's small text, and the bar and its buttons are never less
than 22 pixels high, their icons 12.8 across. `titleBarLook` decides how a window's bar is drawn
for its card's place, and every part of the framework that lays out or draws a bar reads it
(`titleBarOf`, `titleButtonsOf`, both backends):

- A card drawn at the least scale or larger draws its bar at its own scale, as before: a near
  window looks as it did.
- A card drawn smaller draws its bar at the least scale. The bar's top stays where the card's scale
  puts it, the top of the window's outline, and the rest of it lies over the top of the card. The
  outline, and so picking, stacking, revealing and focusing, which measure it, do not change: a
  bar kept at its least size never reaches over the window above it in a stack.
- A bar kept at its least size covers at most half of the window's outline
  (`TITLE_BAR_MOST_COVER`). A window too small for that has its bar drawn bare, at its card's own
  scale, with no name and no buttons: they would be too small to read or press, and the window
  keeps the rest of its outline to show what it holds.

As a window narrows, its bar gives way in one order (`titleButtonsOf`): its name is cut short
first, with an ellipsis, down to `TITLE_NAME_LEAST` (48 pixels at the bar's scale, a few letters
and the ellipsis) and its margins; then the buttons that do not fit beside that go, first ones
first, so the host's actions go before the close; then the name keeps what is left beside the
close, which stands while the bar holds it whole. A bar drawn as a label alone, or drawn bare,
carries no buttons.

In `@swf/navigation`, the pointer resting on a title bar, off its buttons and its resize band, says
the window's whole title as the view's tooltip, as an editor's tab says its whole name however
short it is cut; a button keeps saying what it does.

## Alternatives

- **The bar grows upward, above the outline.** A far window's bar would reach over the window
  above it in a stack, and every measure of the outline (picking, stacking, revealing) would read a
  size the scene does not hold.
- **A least size with no cover limit.** On a far window a few pixels high, the bar would hide all
  of it, and a room of such windows would be bars alone.
- **Hiding the name of a far window and showing it on hover alone.** The reader zooms out to see
  many windows at once, and reads their names there; a tooltip shows one at a time.
- **The close dropped before the name.** The name is the bar's purpose, but the close is the one
  thing a reader does to a window from its bar; the name is said whole on hover, and the close is
  dropped only when the bar cannot hold it whole.

## Consequences

- Zoomed out to the whole circle, every window on wsb's opening ring keeps a name 11 pixels high
  and a close 22 pixels across. The navigation browser suite draws a window near, far, zoomed out,
  and far and zoomed out, and measures its name, bar and buttons as the page draws them; presses
  each button where the page draws it, far off; hovers the bar for the whole title; and draws a
  window too small for the least size bare. The geometry backend's suite reads its kept bar's
  pixels over the top of the card.
- A far window's content loses the strip its bar covers.
- Hosts read the declared sizes from `@swf/presentation` (`TITLE_BAR_TEXT`, `TITLE_BAR_MARGIN`,
  `TITLE_BAR_LEAST_SCALE`, `TITLE_BAR_MOST_COVER`, `TITLE_NAME_LEAST`).

## Migration impact

None for saved layouts: no scene or snapshot field changes. A host that measured a far window's
bar as `TITLE_BAR_HEIGHT` at its card's scale reads `titleBarOf` instead; the outline it measured
is unchanged.
