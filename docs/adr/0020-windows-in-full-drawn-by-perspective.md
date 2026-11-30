# 0020. Under a host's reading distance, a window in full is drawn at its size by perspective

- **Status:** Accepted; amends [0017](0017-a-hosts-reading-distance-draws-windows-at-their-own-size.md);
  amended by [0022](0022-the-field-of-view-zooms-as-a-lens.md): `R / r` holds at the host's reading
  field of view, and the field of view zooms it
- **Date:** 2026-11-29
- **Requirements:** FR-122, FR-125

## Context

Under [0017](0017-a-hosts-reading-distance-draws-windows-at-their-own-size.md), a host's reading
distance R divides every card's scale, as the card rules give it, by the rules' scale of a window in
full at R. That made a window in full exactly its own size at R, but left the rules' shape in
place everywhere else:

- with semantic depth on, the rules keep a card in full near one size (`0.91 + (6 − r) × 0.012`),
  so a window moved from R to the end of the full band shrinks by about 4%, then turns into a
  compact preview and, past the compact band, into its label alone;
- with semantic depth off, the rules' scale (`7.1 / r × 200 / (fov + 50)`) is held within 0.36 to
  1.5 before it is divided, so at a narrow field of view a window keeps one size from R out to
  about twice R, and at the widest it stops shrinking before the room's far wall.

A host whose windows are its reader's live work (editors, terminals, forms) wants the room's
distance read in each window's size: moved farther, a window gets smaller, continuously and whole,
the way a thing in a room does, not through a few steps to a label.

## Decision

Under a host's reading distance R (`NavigationOptions.readingDistance`), a window shown in full r
units out along the floor is drawn at `R / r` (`cardScale`):

- exactly its own size at R, larger nearer and smaller farther, by perspective alone, whatever the
  view's field of view and whether semantic depth is on: in a room 2 to 13.5 units deep and R
  3.8, from 1.9 at the nearest place to 0.28 at the far wall;
- a continuous function of distance with no step, falling strictly as the window moves out;
- a compact preview and a label alone keep the card rules' sizes (0.9 and 1);
- the window focus shows is framed as it is without one: focus's scale is its own.

`readingScale` goes: `cardScale` and `windowCard` take the reading distance themselves, null for
none, and the policies (`semanticDepth`, `focusCards`) and snapping (`CardMeasure`) pass it.

A host may also give its own settings of the capabilities (`NavigationOptions.features`, a change
to `DEFAULT_FEATURES`): navigation starts with them and putting the capabilities back
(`swf.feature.reset`, `Policies.reset`) returns to them. A host that wants every window drawn whole
at any distance gives semantic depth off there, and a reset keeps it off.

Without a reading distance nothing changes: every card takes the card rules' own scale, and the
reference application and the navigation host give none.

The scale stays decided in TypeScript, as 0017 says: it is one division, and the proved models
decide nothing that depends on it. Semantic depth's bands (`Swf.AppDepth`) and the order in which
windows are picked and drawn by depth (`Swf.Arbitration`, the presentation order back to front)
read distances, never card sizes, and are unchanged.

## Alternatives

- **Keep the division by the rules (0017).** A window in full stays nearly one size wherever it
  stands, and with semantic depth on, distance shows only as a change of representation.
- **Collapse semantic depth's bands to one boundary, a label alone past the size the host's
  smallest legible text allows.** Windows would turn into labels nearer than today's compact band
  for any usual text size, which is the opposite of what such a host asks; and the bands are
  validated as two ends, the compact one past the full one, so it would need a change to the
  proved settings model as well.
- **Hold the scale within bounds under a reading distance.** A bound below is a step in the depth
  cue at the far wall, and one above stops a window growing as it is brought near; the room's own
  limits already keep the scale between them.

## Consequences

- A host with a reading distance sees every window it draws in full at a size that follows its
  distance continuously: pixel-exact at R, smaller by `R / r` farther out, larger nearer.
- `cardScale` takes the reading distance; `CardInput.readingDistance` is new and required;
  `readingScale` is removed; `focusCards` is exported; `NavigationOptions.features` and
  `Policies.reset` are new.
- Tests: the card rules' suite samples the room from its nearest place to its farthest at every
  field of view, with semantic depth on and off, and holds each card to `R / r`, each farther
  sample smaller and no neighbouring samples further apart than the slope allows; the semantic
  depth suite does the same through the projector with both policies, focus unchanged; the
  navigation host's browser suite draws its live content at its own CSS pixels at R and measures it
  on the page across the room, and starts with, and puts back, the host's own settings, refusing a
  setting by its name.

## Migration impact

A host that gives a reading distance sees its windows in full drawn at `R / r`. A host calling
`cardScale` or `windowCard` itself passes the reading distance, null for none, and replaces
`readingScale(cardScale(…), R, …)` with `cardScale(…, R)`. Nothing saved records a scale.
