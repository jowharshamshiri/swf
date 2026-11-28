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
card is drawn, in a layer over every card (`overlay:bars`), named for the window and cut short with
an ellipsis where the bar is narrow, in the host's colours (`titleBars`) or the inks. Frames are
drawn round each card and its bar (`WindowFrame.cards`, every place the card is drawn), and
floating names are written only for windows shown by their label alone, measured with the font set
once a frame.

`hover` edges the frame and title bar of the window a press would take in the `selected` ink, or
draws the edge of its band hovered.

A window in front (the one focus shows) is drawn over every other window's title bar, the others'
bars stacked under its cards and its own in a layer of its own over everything
(`overlay:front-bars`).

The view's root clips what lies past it and is never scrolled (`overflow: clip`): the page bringing
live content laid over the canvas into view scrolled it away from where the camera had it.
