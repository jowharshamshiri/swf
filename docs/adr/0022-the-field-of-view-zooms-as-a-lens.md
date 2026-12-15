# 0022. The field of view zooms the room as a lens does, and distance by perspective

- **Status:** Accepted; amends [0020](0020-windows-in-full-drawn-by-perspective.md), and
  supersedes the fixed vertical span of [0015](0015-one-room-with-windows-drawn-as-flat-cards.md)
  and its card sizes' independence from the field of view; its span down and its horizon
  superseded by [0025](0025-the-world-wraps-up-and-down-as-it-does-round.md); what its degrees say
  of the view amended by [0026](0026-the-world-has-a-width-and-a-height.md); the wheel's zoom made
  toward the pointer by [0028](0028-zooming-goes-toward-the-pointer.md)
- **Date:** 2026-11-30
- **Requirements:** FR-106, FR-122, FR-125

## Context

The field of view set how many degrees of the panorama each pixel spans, so the places of the
windows spread apart as it narrowed and packed together as it widened. A window's size ignored it:
under a host's reading distance R a window in full r units out was drawn at `R / r` whatever the
field of view ([0020](0020-windows-in-full-drawn-by-perspective.md)), and without one the card
rules' `7.1 / r × 200 / (fov + 50)` followed it only part of the way and was held within 0.36 to
1.5. The panorama's vertical span stayed 130° at every field of view
([0015](0015-one-room-with-windows-drawn-as-flat-cards.md)). So a change of the field of view moved
windows without magnifying them, which no lens does, and the wheel over the room, which zooms the
field of view ([0021](0021-the-camera-looks-up-and-down.md)), read as a rearrangement rather than
a zoom. Readers asked for the field of view to be a real zoom, keeping the wheel over a window's
title bar to move that window nearer or farther, both factoring into how a window is drawn
(2026-11-30).

A lens narrowed from θ1 to θ2 magnifies everything in frame by the same factor, each thing's size and
the gaps between things alike: on the panorama, where degrees map linearly to pixels, that factor
is θ1 / θ2. Moving one thing nearer or farther (a dolly) changes its size by perspective alone.

## Decision

- **A reading.** A host reads its windows at a field of view θref and, if it gives one, a reading
  distance R (`CardReading`, `NavigationOptions.readingFieldOfView` and `readingDistance`): at
  θref cards take their own sizes, and a window in full at R is drawn at exactly its own size. The
  panorama opens at θref. A host gives the field of view it opens with, where its content is to be
  read; one that gives none reads at the whole circle (`DEFAULT_READING`), the panorama's default
  opening, so a host that gives none is drawn at the whole circle exactly as before. _Why:_ the
  reading field of view is where a host's content is pixel-exact; a host knows where it opens, and
  the framework does not.
- **The lens.** At a field of view θ every card's scale is its size by distance at θref times the
  lens's zoom `θref / θ` (`cardScale`, `lensZoom`), and the panorama's places spread by the same
  `θref / θ` across. A change of the field of view is a uniform zoom of the whole scene from the
  camera, continuous and with no step.
- **Distance keeps its own effect.** A window's size by distance at θref is the card rules' as
  before, read at θref: under a reading distance, `R / r` for a window in full; otherwise, under
  semantic depth, `0.91 + (6 − r) × 0.012` within 0.75 to 1.08 in full and 0.9 for a compact
  preview, and with every window in full, `7.1 / r × 200 / (θref + 50)` within 0.36 to 1.5. The
  wheel over a window's title bar, frame or picture still moves it along the floor (the gesture
  model's `depthMove`, unchanged), and its drawn size falls continuously and strictly with distance
  at any fixed field of view. The two compose: a window's on-screen size is its perspective scale at
  its distance times the zoom.
- **Heights zoom too.** The panorama's vertical span follows the same factor: `130° × θ / θref`
  (`panoramaVertical`, `panoramaAt`), its horizon kept 0.49 of the height from the top, up to the
  widest the projection shows with that horizon, `90 / 0.51 = 176.47°`, where a level image reaches
  a pole. Zooming in, the direction that matters, magnifies heights as it does headings and sizes;
  past the cap (above `θref × 176.47 / 130`, about 115° for a host reading at 85°) heights stop
  spreading while headings and sizes still shrink. A panorama recorded with another span (a workspace
  restored from another host's reading, or saved before this record) is given its own at once, as
  view state. Focus frames its window with a span of its own, as before.
- **The range.** The field of view runs from 24° to 360° (`FIELD_OF_VIEW`), no longer from 85°: a
  host reading at 85° must be able to zoom in from where it opens, and 24° is narrow enough that a
  window at the room's far wall (13.5 units out) zooms to the size it has at the nearest ring (3.8
  units out) seen at 85°: `85 × 3.8 / 13.5 = 23.9°`, a telephoto's angle. 85° was a floor of taste
  ("never so narrow that the panorama stops being one"); nothing in the projection, the pitch or
  the cards depends on it. The wheel over the room keeps its pace, a third a notch, so nine notches
  go from the narrowest to the widest.
- **No clamp on the zoom.** A window's on-screen scale is perspective times zoom, unclamped: the
  room's limits (2 to 13.5 units out) and the range of the field of view bound it (for a host
  reading at 85° with R 3.8, from 0.066 at the far wall at 360° to 6.7 at the nearest place at
  24°). A card taller than the view is reached as [0021](0021-the-camera-looks-up-and-down.md)
  reaches one: by looking up or down, and, where no pitch brings its title bar into view, by
  showing it in focus. _Why:_ a clamp stops a clamped window growing or shrinking while the spacing
  of the others still follows, which breaks the lens exactly where it is most visible. Zoomed in,
  live content is magnified past its own pixels, as zooming in does.
- **A label alone keeps its own size.** Under semantic depth, a window shown by its label alone is
  drawn at its own size (112 by 31 pixels) whatever the zoom. _Why:_ the label is an annotation
  standing for a window too small to show, not a picture of it; shrunk with the lens it would be
  unreadable, and a map keeps its labels' size whatever its zoom. A compact preview is a miniature
  of the window and zooms with it.
- **The view's size does not enter.** The zoom is `θref / θ`, not pixels per degree: a card keeps
  its size in pixels however large the view is, as [0015](0015-one-room-with-windows-drawn-as-flat-cards.md)
  decided, so a window at R is pixel-exact at θref in a view of any size, and a small view stays
  readable. A larger view spreads the places further apart, as before.
- **What a window shows follows its size on the screen.** Semantic depth's bands read each window's
  apparent distance, `r × θ / θref` (`apparentDistance`): the distance at which, seen at θref, it
  would be drawn the size it is now. Zooming in on a far window brings it back to full; zooming out
  of a near one reduces it to a compact preview or its label; at θref nothing changes, and moving a
  window behaves as before. The decision itself, the bands and their claims (farther never shows
  more, the window focus shows in full), stays the Lean model `Swf.AppDepth`, unchanged: it is given
  apparent distances, measured in TypeScript as the distances along the floor were, since the
  product is geometry and Lean's floating point offers nothing to prove it by.
- **Snapping and placing measure as drawn.** Snapping's card measure (`CardMeasure.reading`) and a
  host placing windows by their drawn widths (`windowCard`'s `reading`) take the reading, so a card
  spans the same angle at every field of view.

## Alternatives

- **Keep sizes independent of the field of view (0015, 0020).** Windows move without magnifying:
  no lens does this, and readers asked for a zoom.
- **Make the reference field of view a framework constant.** One constant cannot be where every
  host's content is exact: 85° for a host of live work, 160° for one of views round the reader, the
  whole circle for the reference application. Each host opens where it reads.
- **Scale cards with the view's pixels per degree.** A physical camera would, but a window would be
  pixel-exact at one view size alone, and an embedded view's windows unreadable (0015).
- **Keep the vertical span fixed.** Windows would grow while their heights stayed in place: windows
  stacked one above another overlap as the view narrows, and the zoom does not read as a lens.
  0015 kept it fixed so that no window's height left the view; since
  [0021](0021-the-camera-looks-up-and-down.md) the camera looks up and down, and reaches it.
- **Cap the vertical span at 180°.** The projection refuses a level image reaching past a pole, so
  with the horizon at 0.49 the widest it shows is 176.47°; moving the horizon to the middle to
  reach 180° would move every window's height on the screen at the reading field of view.
- **Clamp a card's on-screen size.** See above: a clamp breaks the uniform zoom where it shows most.
- **Shrink a label with the lens.** Its name would fall below any legible size zoomed out.
- **Put the zoom into `Swf.AppDepth`.** Its claims would then rest on floating-point products, which
  Lean's `Float` gives no lemmas for; the bands' decision is unchanged by the zoom, so it stays as
  it is and is given the apparent distance.
- **Keep 85° as the narrowest.** A host reading at 85° could only zoom out from where it opens.

## Consequences

- Narrowing the field of view from θ1 to θ2 magnifies every window's drawn size by θ1 / θ2, as it
  magnifies the spacing of their centres across, and down within the cap; widening shrinks both
  alike. The wheel over the room is a zoom.
- `CardReading`, `DEFAULT_READING`, `cardReadingIssue`, `lensZoom`, `apparentDistance`,
  `panoramaVertical`, `panoramaAt` and `NavigationOptions.readingFieldOfView` are new;
  `cardScale`, `windowCard` (`CardInput.reading`), `cardMeasureOf` (`CardMeasure.reading`),
  `semanticDepth` and `focusCards` (`reading`), `representationAt` (the field of view and the
  reading) and `createModes` (the reading field of view) take the reading in place of the reading
  distance; `Navigation.reading` replaces `Navigation.readingDistance`; `panoramaProjection` takes
  its vertical span. `FIELD_OF_VIEW.min` is 24.
- Tests: the card rules' suite holds every card, at every distance, representation and reading, to
  `θref / θ` of its size at θref, a label to its own size, and a window in full under R to
  `R / r × θref / θ`, continuous and falling across the room at every field of view
  (`packages/presentation/test/cards.test.ts`); the projector's suite holds two cards and the gap
  between their centres to the same factor (`packages/projections/test/projector.test.ts`); the
  reference application's suites hold the panorama's span down to the zoom and a restored span to
  its own, and semantic depth to the apparent distance, a far window brought back to full by
  zooming in and a near one reduced by zooming out (`apps/reference/test/navigation.test.ts`,
  `semantic-depth.test.ts`); the navigation host's Chromium suite measures two windows' widths and
  the gaps between their centres across and down at three fields of view and finds the zoom's
  ratio, moves a window out by the wheel over its title bar at three fields of view and finds its
  drawn size falling strictly with its distance at each, and finds a compact window and a label
  shown in full once zoomed in on and reduced once zoomed out
  (`examples/navigation-host/test/lens.browser.test.ts`).

## Migration impact

A host that gave a reading distance gives its reading field of view too, the one it opened at, and
no longer sets the field of view on opening: the panorama opens there. A host calling `cardScale`,
`windowCard`, `cardMeasureOf`, `semanticDepth`, `focusCards` or `representationAt` itself passes a
`CardReading` (`DEFAULT_READING` for none), and `createModes` the reading field of view. Saved
layouts keep their fields of view; a panorama saved with another span down is given its own when
shown. Reversing this record would take the zoom out of `cardScale`, fix the span again, and put the
narrowest field of view back.
