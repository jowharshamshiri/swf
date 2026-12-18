# Changelog of @swf/backend-geometry

Each release of @swf/backend-geometry and what it changed for those who use it. Versions follow semantic
versioning: before 1.0.0, a minor version may change the public API incompatibly and a patch
version never does; from 1.0.0, only a major version does.

## 0.1.0

The first release. A drawing presentation backend, written independently of the DOM one. It draws adapter-supplied drawables, proxies, placeholders, window chrome and indicators for windows out of view on canvases, pairs with a native renderer through `LayeredRenderer`, and its `LayerCompositor` stacks live and drawn layers in one explicit order.

Drawn content is drawn into its surface's rectangle on its window's card, exactly, with `affine-2d`
transforms; the `meshCells` option and the mesh helpers are gone. Window frames are drawn round
each card (`WindowFrame.card`), and `windowFrames(frame)` takes no projection modules: they are
needed only for the indicators of windows out of view.

Each window drawn with a card has its title bar drawn across the top of its card at every place the
card is drawn, at the card's scale (`WindowFrame.scale`), named for the window at that scale and
cut short with an ellipsis where the bar is narrow, in the host's colours (`titleBars`) or the
inks. Frames are drawn round each card and its bar (`WindowFrame.cards`, every place the card is
drawn). The bar and the frame are the window's chrome (`chrome:<node>`), stacked right after its
last fragment, and each window's card is filled in the `ground` ink under its surfaces
(`ground:<node>`), stacked right before its first fragment, which a drawn layer names in its
`before`: everything of a window lies at its depth, so a nearer window covers every part of a
farther one. Floating names are written only for windows shown by their label alone, and every
name is measured with the font set once a frame.

`hover` edges the frame and title bar of the window a press would take in the `selected` ink, or
draws the edge of its band hovered.

A window in front (the one focus shows) is drawn over every other window, all of it.

The view's root clips what lies past it and is never scrolled (`overflow: clip`): the page bringing
live content laid over the canvas into view scrolled it away from where the camera had it.

A window's mark at the view's edge stands inside the latitudes the image shows at the camera's
pitch, measured from the camera's heading and the horizon.

A window's attention mark is drawn on its title bar after its name, its sentence in the ground
ink on its tone's (`GeometryInks.waiting`, `GeometryInks.alert`), each cut short with an ellipsis
by `titleBarShares` where the bar is too narrow. A host's `GeometryInks` gives the two new inks.

A title bar carries buttons at its right end (`GeometryRendererOptions.buttons`), each its icon
stroked in the name's ink, the one hovered (`WindowHover.button`) grounded in that ink, faint,
the name written in the rest of the bar; a button the renderer cannot draw fails the frame, naming
the window and the button. A window whose button is hovered is not edged as one a press would take.

The marks at a view's edges for windows out of it point the short way round the world, up and
down as round.

A title bar's button with a badge (`TitleBarButton.badge`) is drawn in the name's ink when
`neutral`, and on a ground of `GeometryInks.waiting` or `GeometryInks.alert` with its icon in the
ground ink otherwise; two or more are counted in a pill of the icon's ink at its top right corner,
the figures in the ink under the icon; a badge that is not one
fails the frame, naming the window, the button and the field. Each button's icon is drawn at the
bar's scale wherever the button stands, where it was sized by its place on the bar.

A title bar's button that is a toggle (`TitleBarButton.pressed`) and is on is grounded in its icon's
ink, faint, and outlined in it, under the hover's ground; one that is off is drawn as every other
button. A state that is neither fails the frame, naming the window, the button and the field.
