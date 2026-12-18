# Changelog of @swf/presentation

Each release of @swf/presentation and what it changed for those who use it. Versions follow semantic
versioning: before 1.0.0, a minor version may change the public API incompatibly and a patch
version never does; from 1.0.0, only a major version does.

## 0.1.0

The first release. The contracts between the scene and whatever draws it. What renderers, compositors and projections advertise; how each surface's presentation is negotiated from their capabilities; how a viewport's representation policy shows a surface in full, as a compact preview or by its label alone; the fragments a view is made of; the stages from a committed scene to a presented frame; and the presenter, which runs those stages frame by frame within a budget, delivers advisory hints, and hands viewports between backends transactionally. It depends on no concrete renderer or compositor.

A representation policy's ID is checked against core's `VERSIONED_ID`, as every other versioned
ID is, so upper case and `_` are accepted (`Host.Depth_A/1`), and a refusal says what a versioned
ID looks like.

A backend handoff contains every host failure. A candidate whose loss cannot be watched fails in
`swapping` and releases every session it made; a loss watch whose stop throws is a `backend.failed`
event of the `releasing` phase, and the backend is released all the same. A rollback checks each
undo step and goes on past a refused one: a `kept` outcome names each surface it could not put
back in `unrestored` (`UnrestoredSurface`), and the failed candidate's error lists their IDs in
`details.unrestored`. A handoff a viewport begins on its own (a loss, an unregistration, a
preferred backend registered again) that fails is kept as a `BACKGROUND_FAILED` diagnostic, never
an unhandled rejection, and a function `showDegraded` returned that throws is kept as `HOST_THREW`
and never called again. Degrading releases the previous backend even when hiding a surface is
refused or `showDegraded` throws.

A viewport's handoff state follows the handoff model through every candidate: when a candidate
fails, the viewport is back on the previous backend (`active`, or `presentation-degraded` when that
no longer works) before `backend.failed` is sent and the next candidate is begun, where before it
stayed in the stage that failed. A handoff is never begun while one is under way.

Windows are drawn as cards: each surface lies on its window's card, a flat, upright rectangle at the
window's projected centre (ADR 0015). A `ProjectedFragment` carries its `card`, its `scale` and its
`representation`, and no corners; `cardScale`, `windowCard`, `CARD_PIXELS_PER_UNIT`, `COMPACT_CARD`
and `LABEL_CARD` give the card rules. A `ViewProjector` projects with the viewport's representation
policy, which may give a card's scale outright (`RepresentationPolicy.scaleOf`, `cardScaleFor`);
`FrameInput` no longer takes the policy. A `ProjectionProfile` no longer declares a `mapping`: a card
is never bent, so negotiation asks only for transforms that scale it (`affine-2d` or more) to present
content exactly or natively, and a renderer declares a handle kind `exact` only with such transforms.

Every window drawn with a card has a title bar across the top of it, `TITLE_BAR_HEIGHT` (24) CSS
pixels high at the card's scale, as the rest of the window, and a resize band round its outline; a
window shown by its label alone has its small card as its title bar. `WINDOW_HANDLES` gives the
pointer's sizes for each `PointerPrecision`, the same at any distance: how far above the bar a press
still counts on it (`barReach`: nothing for a mouse, 20 px for a finger or a pen) and the band's
reach (8 px out and 4 in for a mouse; 16 and 6 for a finger or a pen). `titleBarOf`, `outlineOf`,
`bandEdgeAt` and `bandZones` lay them out for picking and renderers alike from a card's place
(`CardPlace`: its rectangle, representation and scale, as a projected fragment carries them).
`ResizeEdge` is defined here. `TitleBarColours` and
`TitleBarColouring` are how a host colours each window's bar. `windowNames` names only the windows
shown by their label alone, keeping their names clear of every other window's outline; a window
drawn with a card is named on its bar (`windowTitle` gives the name).

`WindowHover` and `HoverLookup` say which window a press would take where the pointer hovers, for
renderers to show it.

A representation policy may bring a window in front of every other (`frontOf`, held to its contract by `frontFor`): its fragments are `front`, ordered after every
other, drawn over them and picked first.

`readingScale` divides a card's scale by the scale of a window shown in full at a host's reading
distance, so such a window is drawn at exactly its own size and every other card in proportion; with
no reading distance it is the card rules' scale.

Under a host's reading distance R, a window shown in full r units out is drawn at `R / r` of its
size (`cardScale`), by perspective alone: its own size at R, smaller farther and larger nearer,
continuously, at any field of view and whether semantic depth is on. Before, the card rules' scale
was divided by theirs at R, so a window kept nearly one size wherever it stood. `cardScale` takes
the reading distance, null for none, and `windowCard` takes it as `CardInput.readingDistance`;
`readingScale` is removed: `readingScale(cardScale(…), R, …)` is `cardScale(…, R)`.

The field of view zooms the cards as a lens does (ADR 0022). A host's reading (`CardReading`) is
the field of view at which cards take their own sizes and, if it gives one, its reading distance;
`DEFAULT_READING` reads at the whole circle with no reading distance, and `cardReadingIssue` names
the field of a reading that is not one. A card's scale (`cardScale`) is its size by distance at the
reading field of view θref times `θref / θ` (`lensZoom`) at a view θ across, the factor by which the
spacing of the cards' centres grows as the view narrows; a label alone under semantic depth keeps
its own size. `cardScale` and `windowCard` (`CardInput.reading`) take the reading in place of the
reading distance, and refuse a view's field of view outside (0, 360]. `apparentDistance` gives the
distance at which a window would be drawn its present size at θref, `r × θ / θref`, which semantic
depth's bands read.

A presented scene whose attention marks changed is drawn again (`DirtyFlag` `content`).
`titleBarShares` shares a title bar between a window's name and its attention mark: both whole
where they fit, else the name keeps up to half the bar and the mark the rest.

A title bar's buttons: `TitleBarButton` (an ID, a label and an `IconDrawing`, SVG's shapes on the
24-unit `ICON_GRID`, checked by `iconDrawingIssue`), `TitleBarButtons` for each window,
`titleButtonsOf` and `titleButtonsWidth` for where they stand at the bar's right end, and
`TITLE_BUTTON_ICON`, `TITLE_BUTTON_RADIUS`, `TITLE_BUTTON_HOVER` and `ICON_STROKE` for how they
are drawn. `WindowHover`
gains `button`, the button hovered.

A view knows the world's width and height (`ViewGeometry.worldWidth`, `worldHeight`, from the
scene's world), which a projection spans a turn and wraps heights by; a view without a positive,
finite one is refused, naming it.

A title bar's button may carry a badge (`TitleButtonBadge`: a whole count, at least 1, and a
`TitleButtonTone`, `neutral` or an attention tone; `TITLE_BUTTON_TONES`, checked by
`titleButtonBadgeIssue`). `titleButtonCountText` says what its pill writes (none for one, `99+`
past `TITLE_BUTTON_COUNT_MOST`), and `titleButtonCountOf` where the pill stands, at the button's top
right corner at the bar's scale (`TITLE_BUTTON_COUNT`).

A title bar's button may be a toggle (`TitleBarButton.pressed`: `true` while what it switches is on,
`false` while it is off, checked by `titleButtonPressedIssue`). One that is on is drawn grounded in
its icon's ink at `TITLE_BUTTON_PRESSED`'s opacity and outlined in that ink
`TITLE_BUTTON_PRESSED_STROKE` wide at the bar's scale; its label says the state.
