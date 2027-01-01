# 0043. Places on a base are found on the wall, and one base holds windows arranged in several ways

- **Status:** Accepted; amends [0041](0041-windows-on-a-base-may-stand-in-a-block-of-columns.md),
  [0032](0032-windows-on-a-base-stand-on-a-spiral-or-a-stack.md) and
  [0027](0027-windows-stack-on-a-base.md)
- **Date:** 2027-01-01
- **Requirements:** FR-125

## Context

A block of columns was laid round the world: "away from the base" was measured up and round its
height. In a world 40 high, a base with two columns below it had room for twelve windows there; the
thirteenth came round and stood above the base, and once every place all round was covered the next
window was refused. A host that wants one kind of window above a base and another below it could
not have it either, since a base had one style for everything on it.

The world is now as large as its windows need
([0042](0042-the-world-is-as-large-as-its-windows-need.md)), so a place need not be looked for
inside it.

## Decision

- **Places are found on the wall.** `wallOf` measures every window shown where it stands on the wall
  the world makes, cut open at its seam (`Wall`, `WallOutline`). `stackedPlace`, `spiralPlace` and
  `columnPlace` take a wall and answer with a place on it (`WallPlace`), past its ends if need be.
  Nothing comes round to the other side of its base.
- **Then the world is made to hold them.** `standing` turns a place on the wall into a place in the
  room and the command that makes the world large enough (`Standing.commands`), which goes before the
  window's own in one transaction. `Navigation.placeOnBase` answers with both, and arranging commits
  the world with the windows.
- **A block always has a place, on its own side.** `Swf.Columns` is decided on outlines in whole
  ticks (`Swf.Wall`), and its claims are about exact numbers: a window put in a block is clear of the
  base and of every other; it stands above the base when put above, below when put below; no column
  offers a nearer place; and there is always one.
- **How a window stands on its base is the window's.** `WindowTraits.arrangeStyle` and `columnSize`
  take the window and its base, and `placeOnBase` is told how (`OnBase`), so a base may hold a block
  above it and another below it, or a spiral and a block. Each is laid by its own rule among all the
  windows there: what stands in the way is passed over.

## Alternatives

- **Grow the world first, then place.** How much it has to grow depends on the place.
- **Refuse a window when the block is full.** The world has room for it as soon as it grows.
- **A second style for a base's other side.** A base would know of two kinds of window, and no more.

## Consequences

- `ArrangeStacks` has the world's `gap`; `outlinesOf`, `Outline` and `BasePlace` are gone.
- A spiral still refuses a window when a window so large stands by it that it covers every place of
  as many layers as there are windows.
- Arranging weighs a group's other windows where they follow their lead to, so nothing is put on
  them.
- Tests: `apps/reference/test/columns.test.ts` puts 27 windows below a base in a world 6 high, all of
  them below it, and sees the world come back when they close; stands a block on each side of one
  base and arranges them; `stack.test.ts` and `spiral.test.ts` put windows past the world's seam.

## Migration impact

A host's `arrangeStyle` and `columnSize` take the window first, then its base. `placeOnBase(base,
height, floor)` is `placeOnBase(base, { style, height, size, floor })`, and the host commits its
`commands` before the window. A host that called `columnPlace`, `spiralPlace` or `stackedPlace`
gives them a `Wall`. Saved layouts are unchanged.
