# Changelog of @swf/persistence

Each release of @swf/persistence and what it changed for those who use it. Versions follow semantic
versioning: before 1.0.0, a minor version may change the public API incompatibly and a patch
version never does; from 1.0.0, only a major version does.

## 0.1.0

The first release. Versioned, canonical workspace snapshots with a published JSON Schema and a validator that matches it, policy parameters and opaque extension state with size limits, two-phase restore with format migrations, a replaceable storage interface with in-memory, Web Storage and IndexedDB stores, and the save state machine.

Named spaces: `createSpaces` keeps several workspaces in one store, each under `space/<name>`, one
shown at a time and switched in one call. A switch saves the space shown first and restores the
other with the workspace's history started afresh; when that save fails it asks (`asking`) until
`answer` switches without saving or stays. Seeded spaces are made by the host until they are
stored; `saveAs`, `remove` (a seeded space is reset) and `clear` keep the store in step, and
`spaceNameIssue`, `spaceKey` and `spaceOfKey` name and key the spaces. `persistence.restore` takes
`history: 'fresh'`, passed to the workspace, to start its history afresh with the restored scene.

Snapshots are of format `swf.workspace/2`, its schema published as
`@swf/persistence/schema/swf.workspace-2.schema.json`. The step from `swf.workspace/1` stands every
window and surface upright, as the room draws them, naming each one in a warning.

The snapshot format is `swf.workspace/4`, which holds the world's width and height (`world`), its
schema published as `@swf/persistence/schema/swf.workspace-4.schema.json`. The step from
`swf.workspace/2` draws every panorama as the torus at its field of view across, levels every
camera that looked up or down, naming it and how far in a warning, and gives the scene a world 40
units high, every window's position kept; the step from `swf.workspace/3` gives the world a width
of twice its height. A snapshot whose world is missing or has no positive width or height is
refused, naming the field.

The snapshot format is `swf.workspace/5`, its schema published as
`@swf/persistence/schema/swf.workspace-5.schema.json`: a viewport holds the window it shows
maximized (`maximized`) in place of a view mode. The step from `swf.workspace/4` gives each none,
naming in a warning each viewport that showed another mode than the panorama.

The snapshot format is `swf.workspace/6`, its schema published as
`@swf/persistence/schema/swf.workspace-6.schema.json`: the world holds its least size (`least`) and
its middle (`middle`). The step from `swf.workspace/5` gives it the size it had as its least, and its
middle straight ahead at height 0, every window and camera at its place.
