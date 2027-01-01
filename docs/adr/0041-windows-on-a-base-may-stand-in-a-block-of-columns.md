# 0041. The windows on a base may stand in a block of columns above or below it

- **Status:** Accepted; amended by
  [0043](0043-places-are-found-on-the-wall-and-one-base-holds-several-blocks.md); amends [0032](0032-windows-on-a-base-stand-on-a-spiral-or-a-stack.md): two
  styles more
- **Date:** 2026-12-21
- **Requirements:** FR-125

## Context

A base's windows stand on its stack, one column over both its ends, or on a spiral all round it
(ADRs 0027 and 0032). wsb's reader asked for a third way (2026-12-20): the windows above the base,
or below it, side by side in several columns, since a window on a base usually stands farther from
the camera than the base and is drawn smaller, so more than one fits within the base's width. The
columns may together be 10 to 15% wider than the base.

## Decision

- **Two styles more.** `WindowTraits.arrangeStyle` may give `'stack-top'`, a block of columns above
  the base, or `'stack-bottom'`, one below it. Arranging and `Navigation.placeOnBase` follow them as
  they do the others.
- **As many columns as fit.** The block has the most columns whose widths together are no more than
  the base's width and `BLOCK_LEEWAY` of it more, 15%, both as the view draws them, the windows at
  their own distance; one column at least, whatever its width (`Swf.Columns.columnCount`). Its
  columns lie edge to edge, and the block is centred on the base whether or not every column holds
  a window yet, so a window opened later moves none that stands.
- **One size for the block.** Every window in it is given the size the host says
  (`WindowTraits.columnSize`), the base's own when the host says none, so the columns are of one
  width and the rows of one height, and a base made wider holds more columns.
- **Row by row, away from the base.** A window takes the place nearest the base that no window
  covers, the westmost on a tie, among those the columns offer: against the base's edge, or against
  the far edge of a window reaching into the column (`Swf.Columns.columnPlace`). The block so fills
  west to east, a row at a time; a place a closed window left is taken first; and a window standing
  elsewhere is passed over, never covered.
- **Proved in Lean.** The model proves that a block has one column at least; that one of more is no
  wider than the base and the leeway, and that one column more would be; that a window put in it
  stands clear of the base and of every other window, but for `SPIRAL_SLACK`; that it stands in one
  of the block's columns, edge to edge on the base or on another window; and that every window gets
  a place while the columns offer a free one, a column free at the base's edge always being one.

## Alternatives

- **Each window its own width.** Columns of one width need windows of one width; the widest would
  set it, and the count would change as windows come and go, moving the block's columns.
- **As wide as the base in world units, as on a stack.** The count would then depend on the two
  distances alone, never on how wide the base is.
- **Centring each row on the base.** A row's windows would move each time one is added to it.

## Consequences

- The world wraps up and down, so a block with more rows than the world has room for meets its base
  from the other side; a window with no free place left is refused, naming the base, as on a spiral.
- `apps/reference/test/columns.test.ts` arranges windows on bases of several widths, of several
  sizes and counts, above and below, and checks the columns, the rows, the block's width and that
  none overlap; puts windows one by one, a closed window's place taken first; passes over a window
  in the way; and refuses one once the columns are full.

## Migration impact

None for a host that gives `'stack'` or `'spiral'`. A host with a control that lists
`ARRANGE_STYLES` names the two new styles. Saved layouts are unchanged.
