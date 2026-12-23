# Changelog of @swf/backend-dom

Each release of @swf/backend-dom and what it changed for those who use it. Versions follow semantic
versioning: before 1.0.0, a minor version may change the public API incompatibly and a patch
version never does; from 1.0.0, only a major version does.

## 0.1.0

The first release. A browser-native presentation backend. Live DOM content stays browser-owned and natively interactive: it is placed flat on its window's card by a translation and a scale, its fidelity declared, clipped, stacked explicitly and never mounted twice; window chrome sits in layers of its own and labels are text. It also draws a virtual cursor for input policies that move where input acts without moving the platform's pointer.

`createDomInput` returns a `DomInput`, whose `pointerLock` locks the pointer to the view's root
for a drag that must go on past the screen's edge: `available` says whether the platform offers it,
`request` asks for it and `exit` lets it go, and `subscribe` hears each answer and change
(its `kind` is `locked`, `refused` or `unlocked`, and a refusal carries the browser's `reason`, null
where it gives none), a request's answer never arriving during the request. While the lock holds, each
pointer intent carries the platform's `movement`; disconnecting the input lets a held lock go,
and one the platform grants only after it.

A live element is laid out at its size on its window's card before the card's scale and placed by
a translation and that scale: exact in a panorama too, and `approximated` (said in
`data-swf-anchor` and `data-swf-shape`) for a window carrying a rotation of its own. The renderer
declares `affine-2d` transforms. The `pixelsPerUnit` option, `ChromeOptions.projections` and
`data-swf-placement` are gone; chrome is drawn round each card, at both edges for a card across the
seam. The package no longer depends on `@swf/projections`.

Each window drawn with a card has a title bar element (`data-swf-title-bar`, with its
`data-swf-node`) across the top of its card, `TITLE_BAR_HEIGHT` high at the card's scale, named for
the window at that scale, in the host's colours (`chrome.titleBars`) or the inks, taking input; its
resize handles lie round its outline as `bandZones` lays them out. The bar is in its window's
chrome (`chrome:<node>`), stacked right after the window's last fragment, and each window's card
has a ground in the `ground` ink (`data-swf-layer="ground"`, taking input) stacked right before its
first fragment: everything of a window lies at its depth, so a nearer window covers every part of a
farther one. Floating names are written only for windows shown by their label alone.
`chrome.handlePx` is gone.

The view's cursor says what a press would do (`pointer.hovered`): a grab on a title bar, a card or
the background, the edge's resize cursor on a band, a move on taken-over content, the content's
own cursor on content, and a grabbing hand while a window or the view is carried; resize handles
carry no cursor of their own. `createDomInput` offers `leave` when the pointer leaves the view, and
a sample of the pointer where it is when a modifier goes down or up anywhere on the page.
`chrome.hover` edges the window a press would take in the `selected` ink, or draws the edge of its
band hovered.

A window in front (the one focus shows) is drawn over every other window, all of it.

The resize handles lie where the band lies on the window's card, and nowhere outside it, so a press
just past a window's edge reaches whatever is drawn there. They are a finger's on a page whose every
pointer is coarse, else a mouse's.

A sample that reaches the view under a newly taken pointer lock before the browser says the lock
took hold is reported after `locked`, as the first sample under the lock. Before, a drag carried to
the panorama's seam could take the browser's own motion to where it holds the pointer as the
mouse's, and jump half the view.

The view, each live surface's clip box and each representation clip what lies past them and are
never scrolled (`overflow: clip`): the page bringing a part of a window into view, a focus or a find,
scrolled the view's `overflow: hidden` root and drew every window away from where the camera had it,
while picking still went by the camera.

A window's attention mark is written on its title bar after its name (`data-swf-title-name`), its
sentence in the `ground` ink on its tone's (`ChromeInks.waiting`, `ChromeInks.alert`), in an
element `data-swf-attention` with the tone; where the bar is too narrow for both, each is cut short
with an ellipsis by `titleBarShares`. A host's `ChromeInks` gives the two new inks.

A title bar carries buttons at its right end (`ChromeOptions.buttons`, a `TitleBarButtons`), each
a square as high as the bar with its icon drawn as SVG in the name's ink, in an element
`data-swf-title-button` with the button's ID and named by its label; the one hovered
(`WindowHover.button`) is grounded in its own ink, faint (`TITLE_BUTTON_HOVER`), so it reads on a
bar of any colour, and marked `data-swf-hovered`, and those
the bar is too narrow for are left out, the first ones first. The name is written in the rest of the
bar. A button with an ID given twice, a blank label or an icon that is not a drawing fails the frame,
naming the window and the button. The DOM input shows a pointer where a press would press a button.

A title bar's button with a badge (`TitleBarButton.badge`) is marked `data-swf-title-button-tone`:
a `neutral` one is drawn in the name's ink, and a `waiting` or `alert` one on a ground of
`ChromeInks.waiting` or `ChromeInks.alert`, its icon in the ground ink. Two or more are counted in a
pill of the icon's ink at its top right corner, the figures in the ink under the icon, marked `data-swf-title-button-count` and hidden from assistive
technology; a badge that is not one fails the frame, naming the window, the button and the field.

A title bar's button that is a toggle (`TitleBarButton.pressed`) is marked
`data-swf-title-button-pressed` with its state; one that is on is grounded in its icon's ink, faint,
and outlined in it, under the hover's ground, and one that is off is drawn as every other button. A
state that is neither fails the frame, naming the window, the button and the field.
