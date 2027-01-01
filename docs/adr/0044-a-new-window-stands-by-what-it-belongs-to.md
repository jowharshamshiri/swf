# 0044. A new window stands beside what it belongs to, or in a place of its own, and arranging keeps the places

- **Status:** Accepted; amends [0029](0029-arranging-stands-each-window-at-its-hosts-distance.md)
  (where arranging stands the windows)
- **Date:** 2027-01-01
- **Requirements:** FR-106, FR-125

## Context

A host that opened a window had one answer from the framework: the place on a base. For every other
window it looked for a heading of its own on a ring round the camera. A ring holds few windows; once
it was full the next went behind the nearer ones, covered by them, and a window to stand beside
another went wherever the ring had room, behind the reader at worst. Arranging spread every window
on no base evenly round the whole circle, whatever it had to do with its neighbours. And bringing a
window into view turned the camera to face it, so what it was opened from left the view.

## Decision

- **Beside what it belongs to.** `Navigation.placeBeside` answers where a window goes that belongs to
  another (`Swf.Beside`): to its right, its left, below it or above it, `besideGap` away (0.3 units
  by default), their tops or their left sides on one line; then at its corners; then farther out in
  the same order. It is as few windows out as any side allows, it covers nothing and nothing covers
  it, and there always is such a place.
- **Or in a place of its own.** `Navigation.placeApart` answers for a window that belongs to nothing
  (`Swf.Row`): a stretch of the wall with nothing above it, below it or within `worldGap` beside it,
  the nearest to where the camera faces, its top on the line where most of the windows that stand on
  no other have theirs. The places stand so in a row, and what comes to belong to a window has the
  whole height over and under it. The world grows to hold one more.
- **No window that stands moves.** Each answer is a place for the new window, and what makes the
  world large enough (`Standing`, [0043](0043-places-are-found-on-the-wall-and-one-base-holds-several-blocks.md)).
- **Arranging keeps the places.** Each window that belongs to nothing starts a place; the places
  stand side by side from straight ahead of the camera to the right, `worldGap` apart, each as wide
  as all that stands at it. What belongs to a window goes to it: on it (`WindowTraits.stackOn`), or
  beside it (`WindowTraits.beside`), and so on from those. A group follows its lead, but for a
  window that stands on another of its group, which is put there.
- **The least move brings a window into view.** `revealWindow(id, { least: true })` turns the
  camera, and moves it up or down, no more than it takes for the window to be wholly in sight,
  24 pixels clear of the view's edge where there is room (`Swf.Reveal`), and not at all when it is
  already: the edge that resizes it can be taken, even where a host draws a narrow handle
  over the view's own edge.

## Alternatives

- **Push the neighbours aside.** The windows the reader placed would move each time one opens.
- **Fill the rows above and below before the world grows wider.** They are where the windows that
  belong to those of the row go.
- **Spread the places over the whole circle when arranging.** The more room the world has, the
  farther apart they would stand.
- **Always move the least.** A reader who asks for a window by name is turned to face it.

## Consequences

- `arrangedAround` takes `ArrangeRules` in place of `ArrangeStacks`, always with how the cards are
  measured.
- A host with no `worldGap` has places `besideGap` apart.
- Tests: `apps/reference/test/places.test.ts` fills the sides of a window and a row, closes them
  again, arranges windows by what they belong to, a ring of them included, and moves the view the
  least; `examples/navigation-host/test/places.browser.test.ts` does so through the navigation a host
  makes, in the page.

## Migration impact

A host opens windows at `placeOnBase`, `placeBeside` or `placeApart` and commits the `commands` that
come with the place before the window's own. Arranging now stands windows side by side; a host gives
`beside` to keep together what belongs together. Saved layouts are unchanged.
