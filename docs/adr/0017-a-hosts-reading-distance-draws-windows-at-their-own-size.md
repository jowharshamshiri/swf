# 0017. A host's reading distance draws its windows in full at their own size there

- **Status:** Accepted; the scale of a window in full under a reading distance superseded by
  [0020](0020-windows-in-full-drawn-by-perspective.md)
- **Date:** 2026-11-28
- **Requirements:** FR-122, FR-125

## Context

The card rules ([0015](0015-one-room-with-windows-drawn-as-flat-cards.md)) draw a window shown in
full at `0.91 + (6 − r) × 0.012` of its own size under semantic depth, within 0.75 to 1.08, and
at `7.1 / r × 200 / (fov + 50)` without it. Under semantic depth that is never 1 at any distance a
window stands at in a room (r = 3.8 draws it at 0.936), so a window's content is resampled to
about 94% wherever it stands.

For the reference application and the navigation host that is right: their windows are seen far
more than worked in, and the scale is what the acceptance evidence was recorded at. A host whose
windows hold live content read and worked in where they stand (editors, terminals, forms) needs
that content at the CSS pixels it laid it out in: text resampled to 94% reads soft, and a 24 pixel
target or an 11.5 pixel text drawn at 94% falls below the minimums the host's UI kit holds its
controls to (WCAG 2.2's 24 pixel target among them).

## Decision

A host may give the navigation a reading distance (`NavigationOptions.readingDistance`, in world
units along the floor). Every card's scale, as the card rules give it, is then divided by the
scale the rules give a window shown in full at that distance (`readingScale` in
`@swf/presentation`):

- a window shown in full at the reading distance is drawn at exactly its own size, a scale of 1;
- every other card, nearer or farther, in full, as a compact preview or as a label, is drawn in
  proportion: the rules' scale over theirs at the reading distance;
- the window focus shows is framed as it is without one: focus's scale is its own;
- snapping measures every card as it is drawn (`CardMeasure.readingDistance`), so windows line up
  edge to edge as the reader sees them.

Without a reading distance, every card takes the card rules' own scale, as before: the default is
unchanged, and the reference application and the navigation host give none.

The card scale is decided in TypeScript (`cardScale`), not in a Lean model: semantic depth's bands
are the proved part (`Swf.AppDepth`), and the reading distance changes no band. Dividing every
card by one positive number keeps the order of their sizes: a nearer card is never drawn smaller
than a farther one where the rules did not draw it so.

## Alternatives

- **Keep the rules' scale for every host, and measure a window's content in its own size.** A
  host's tests would pass, but its content would stay below its own minimum sizes on the screen,
  and read soft.
- **Draw such a host without semantic depth** (focus's cards: `7.1 / r × 200 / (fov + 50)`).
  About 1.1 at 3.8 at the usual fields of view, so nearer than 1:1 is reached, but the depth
  bands go, and with them the room's reading of near and far that the navigation's depth
  parity rests on.
- **Draw every card in full at a scale of 1.** Content would be exact everywhere, but distance
  would no longer show in a card's size, and the depth cue would be lost.
- **Change the card rules' constants so that 1 falls at the usual distance.** It would move the
  default for every host, the acceptance evidence included, to serve one kind of host.

## Consequences

- A host with live content gives its reading distance, typically the distance it opens windows
  at, and its content there is pixel-exact; nearer windows are drawn larger and farther ones
  smaller by the same cues as without one.
- `readingScale` and `NavigationOptions.readingDistance` are public API; `cardMeasureOf` and the
  `semanticDepth` and `focusCards` policies take the reading distance, null for none.
- Tests: the card rules' suite holds a window at the reading distance to a scale of exactly 1 and
  every other card to the rules' proportion, the order of sizes by distance kept; the semantic
  depth suite draws windows through the projector at and either side of it, the window focus
  shows unchanged; the snapping suite lines up two cards drawn 1:1 edge to edge; the navigation
  host's browser suite holds the option and its refusal.

## Migration impact

None for a host that gives no reading distance. A host that gives one and later removes it sees
its cards drawn at the rules' scale again; nothing saved records it. A host calling `cardMeasureOf`,
`semanticDepth` or `focusCards` itself passes the reading distance, null for none.
