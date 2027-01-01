# 0032. The windows on a base stand on a spiral round it or on a stack

- **Status:** Accepted; amended by
  [0043](0043-places-are-found-on-the-wall-and-one-base-holds-several-blocks.md); amended by [0041](0041-windows-on-a-base-may-stand-in-a-block-of-columns.md),
  with two styles more
- **Date:** 2026-12-16
- **Requirements:** FR-125

## Context

A window a host puts on another, its base, went on the base's stack: above or below it in its
column, edge to edge (ADR 0027). A base with many windows grew into a tall column, its windows far
above and below it, and wsb's reader asked for a second way to arrange them: round the base, north
first, then west, south and east, a layer at a time, each layer closing round the one inside it
with no gap, corners included (2026-12-15). Either way is to be the host's choice, a default its
reader picks.

## Decision

- **A host chooses each base's style.** `WindowTraits.arrangeStyle(base, state)` says how the
  windows on a base are arranged round it: `'stack'`, as ADR 0027 decides, or `'spiral'`. A host
  that gives none has every base stack. Arranging and `Navigation.placeOnBase`, which says where a
  new window goes on a base, both follow it; a style the host cannot give, or one navigation does
  not know (`ARRANGE_STYLES`), is refused (field `arrangeStyle`).
- **The places of a spiral are a grid's, layer by layer.** The places round a base are the cells of
  a grid centred on it, each by its column (negative to the west, where headings are smaller) and
  its row (positive up). Layer `k` is the ring of cells `k` columns or rows out, `8k` places. Its
  first place is directly north of the base; the rest go counter-clockwise round it: west along the
  top row to the north-west corner, down the west column to the south-west corner, east along the
  bottom row to the south-east corner, up the east column to the north-east corner, and west along
  the top row to the place beside the first. Layer 1 is north, north-west, west, south-west, south,
  south-east, east, north-east (`Swf.Spiral.placeAt`). The Lean model proves that each layer starts
  north, that each place in its order lies on the layer, that the order takes every place of the
  layer once, corners included, and that each place shares an edge with the one after it and the
  last with the first, so a layer fills round the base with no gap and closes.
- **Windows of unequal size stay edge to edge by taking their cell's size.** The base's column is
  as wide as the base is drawn and its row as high; every other column is a cell wide and every
  other row a cell high, the cell being the base's bounds as drawn at the distance the window
  stands at. A window on a place is drawn the size of its cell, a column's width by a row's height:
  those on the base's column are as wide as the base is drawn, those on its row as high, the rest a
  cell. The columns and rows lie edge to edge, so every two neighbouring windows share an edge and
  none overlaps. Navigation turns the cell into the window's bounds at its distance (its card's
  pixels per world unit, less its title bar); a window drawn by its label alone keeps the base's
  bounds, in its cell's middle.
- **A window takes the first free place.** A window put on a spiral (`Swf.Spiral.spiralPlace`)
  takes the first place, layer by layer and in each layer's order, whose cell no window's outline
  overlaps, the base's included, beyond `SPIRAL_SLACK`, a hundredth of a world unit, the rounding
  outlines carry. Arranging clears a base's windows and puts them back one by one in the
  arrangement's order, so they fill the places in order; a new window takes the next free one, and
  one the reader has moved keeps its place until the next arrangement. A place covered by a window
  standing elsewhere is passed over. The model proves the place it gives is clear of every window
  and that every place before it is covered.

## Alternatives

- **Keep each window's own size in the spiral, in a cell as large as the largest.** Windows of
  unequal size would leave gaps round the smaller ones, and a base drawn larger than its windows
  (a swing nearer than its workers) would leave a gap all round it.
- **Lay a spiral's windows edge to edge one after another, each against the last.** Each would
  touch the window before it, but a layer would not close round the base: a window's place would
  depend on every size before it, and a corner could overlap the layer's first window.
- **One style for the whole room, kept by SWF.** A host keeps its own settings, and a style per
  base lets a host choose by what the base is.

## Consequences

- A base's spiral is a block round it, its cross (the base's column and row) drawn as wide or as
  high as the base and its corners the size of the base's bounds at the windows' distance.
- `Navigation.stackedPlace` is `Navigation.placeOnBase`, which follows the base's style and gives
  a place and bounds (`BasePlace`); `StackedPlace` and `SpiralPlaced` are both one.
- Tests in `apps/reference/test/spiral.test.ts` read the order of two layers' places, put a dozen
  windows round a base one by one and check them edge to edge without overlapping, pass over a
  place another window covers, and arrange one base's windows on a spiral beside a base that
  stacks.

## Migration impact

`ArrangeStacks` has `style`; a caller that stacks every base gives `() => 'stack'`. A host calling
`Navigation.stackedPlace` calls `Navigation.placeOnBase`. Saved layouts are unchanged.
