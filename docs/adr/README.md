# Architecture decisions

Each record states one decision that shapes the framework: its context, the decision, the
alternatives weighed and why each was not taken, and what changing it would cost. A decision is
changed only by a new record that supersedes it ([Change a contract](../how-to/change-a-contract.md));
records are never rewritten to say something else.

To add one, copy [`template.md`](template.md) to the next number with a short title.

| Record                                                                   | Decision                                                                                                | Status                                                        |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| [0001](0001-record-architecture-decisions.md)                            | Record architecture decisions                                                                           | Accepted                                                      |
| [0002](0002-canonical-scene-separate-from-presentation.md)               | A canonical 3D scene, separate from every presentation of it                                            | Accepted                                                      |
| [0003](0003-two-presentation-paths-with-declared-fidelity.md)            | Two presentation paths, live DOM and drawn geometry, with declared fidelity                             | Accepted; placement superseded by 0015                        |
| [0004](0004-negotiated-capabilities-and-explicit-fallback.md)            | Negotiated capabilities and explicit, reported fallback                                                 | Accepted                                                      |
| [0005](0005-atomic-revisioned-transactions.md)                           | Atomic, revisioned transactions with undo as a new commit                                               | Accepted                                                      |
| [0006](0006-decisions-proved-in-lean.md)                                 | State machines and decision logic proved in Lean and run as WebAssembly                                 | Accepted                                                      |
| [0007](0007-versioned-snapshots-with-two-phase-restore.md)               | Versioned snapshots, migration chains and two-phase restore                                             | Accepted                                                      |
| [0008](0008-esm-packages-without-a-bundler.md)                           | ES module packages compiled without a bundler, tree-shakeable and size-budgeted                         | Accepted                                                      |
| [0009](0009-independent-versions-with-exact-sibling-pins.md)             | Independent package versions with exact sibling pins, released from one commit                          | Superseded by 0013                                            |
| [0010](0010-reference-application-on-the-host-ui-kit.md)                 | The reference application is built on its future host's UI kit                                          | Accepted                                                      |
| [0011](0011-performance-verdict-machines.md)                             | Performance verdicts only from named verdict machines                                                   | Accepted                                                      |
| [0012](0012-documented-api-gate.md)                                      | A generated API reference that fails on an undocumented public declaration                              | Accepted                                                      |
| [0013](0013-released-as-git-refs.md)                                     | Packages released as git refs of the repository, installed by git URL                                   | Accepted                                                      |
| [0014](0014-navigation-as-a-framework-package-and-kit-controls.md)       | Navigation is a framework package, and its controls a separate package on the host's kit                | Accepted                                                      |
| [0015](0015-one-room-with-windows-drawn-as-flat-cards.md)                | One room round the camera, with every window drawn as a flat card at its projected centre               | Accepted; focus span superseded by 0016, level camera by 0021 |
| [0016](0016-title-bars-and-live-content-keeping-its-input.md)            | Every window moved by its title bar, live content keeping its input, every target sized for the pointer | Accepted; bars' layer and size superseded by 0019             |
| [0017](0017-a-hosts-reading-distance-draws-windows-at-their-own-size.md) | A host's reading distance draws its windows in full at their own size there                             | Accepted; scale superseded by 0020                            |
| [0018](0018-a-hosts-own-changes-outside-the-history.md)                  | A host keeps its own changes outside the reader's history                                               | Accepted                                                      |
| [0019](0019-every-part-of-a-window-at-its-depth-and-scale.md)            | Every part of a window at its depth and its card's scale                                                | Accepted                                                      |
| [0020](0020-windows-in-full-drawn-by-perspective.md)                     | Under a host's reading distance, a window in full is drawn at its size by perspective                   | Accepted                                                      |
| [0021](0021-the-camera-looks-up-and-down.md)                             | The camera looks up and down, the panorama keeping the room upright                                     | Accepted                                                      |
