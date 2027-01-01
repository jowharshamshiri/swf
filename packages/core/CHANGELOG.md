# Changelog of @swf/core

Each release of @swf/core and what it changed for those who use it. Versions follow semantic
versioning: before 1.0.0, a minor version may change the public API incompatibly and a patch
version never does; from 1.0.0, only a major version does.

## 0.1.0

The first release. The scene kernel. Spatial nodes and their hierarchy, surface associations with their geometry, cameras and viewports, constraints, atomic revisioned transactions, previews, undo and redo, idempotency keys, typed events and the workspace lifecycle. It needs no DOM, renderer or UI framework.

A host callback that throws or answers what it may not inside a transaction, preview, undo, redo
or restore (a constraint's `appliesTo` or `resolve`, a geometry provider's `validate`, a projection
kind's `configIssue`, the workspace's `createId`, `now` or `timer`) rejects the operation, naming
the callback and what it threw or answered, and leaves the workspace unchanged; before, an
`appliesTo`, `createId` or clock that threw escaped the call as an exception. An operation queued
from a listener always settles its `completion`, which is rejected only when the operation
itself throws, and the operations queued after it still run. The clock is read once as each
operation begins, so every event of one operation carries the same `timestamp`, and a
diagnostic carries the time of the event it concerns. A `frameBoundary` that throws makes the
held preview events go out at once and is recorded as the new `FRAME_BOUNDARY_THREW`
diagnostic. `cancelPreview` throws, and `dispose()` returns a rejected promise without disposing,
when the workspace's clock fails.

A restored snapshot's surface geometry is held to the workspace's `maxParamsBytes` limit, as a
transaction's is: params over it are refused with `SNAPSHOT_INVALID` at the geometry's `params`,
and a transaction's refusal now names the limit (`more than the maxParamsBytes limit of …`).
Resizing a surface checks its geometry against the new bounds and, when it does not fit, refuses
with the path of `bounds`; resizing a surface whose geometry kind is no longer registered is
refused there too, since its geometry cannot be checked, unless the same command gives a new
geometry. A table never changes once made: a `TableDraft` copies the entries it is given, and
`Table` has no factory that wraps a caller's map. Presence checks read a value's own fields only:
a geometry's `params`, a projection's `config` and a rebind's `bindingKey` inherited from a
prototype count as missing, a snapshot's flag must be the snapshot's own, and a `geometryLimits`
entry named after a prototype member (`constructor`, `toString`, `__proto__`) is refused as an
unknown limit.

A host's `causeId` is carried as `causationId` on every event of a commit, its entity events
included, for a transaction, an undo, a redo and a restore alike; before, the entity events
carried the transaction's own ID, as they still do when no `causeId` is given. A preview's
`causeId` is carried on the `preview.cancelled` that ends it however it ends, as on its
`transform.preview` events; before, only the disposal's `preview.cancelled` carried it.

A restore can start the history afresh: `restore(snapshot, { history: 'fresh' })` replaces the
scene and leaves nothing to undo or redo, so that a snapshot of another document opened in the
workspace's place is never undone back into the scene it replaced. The default, `record`, records
the restore as one undoable revision as before; any other `history` is refused with
`INVALID_INPUT` naming `options.history`.

A host can keep its own change outside the history: `transaction(commands, { history: 'outside' })`
records nothing for undo and leaves what could be redone, so no reader's undo takes back what the
host did on its own account; an undo or redo whose transaction such a change has since touched is
refused with `CONFLICT`. The default, `record`, records a change to the layout as before; any other
`history` is refused with `INVALID_INPUT` naming `options.history`, and a replayed idempotency key
must ask for the same.

A window can carry an attention mark (`Attention`: a tone, `waiting` or `alert`, and a one-line
sentence): the scene command `attention.set` (`SetAttentionCommand`) gives an active node its mark
in the place of any it had, or clears it with `attention: null`, and `SceneState.attention` holds
each active node's mark. A mark is view state: never recorded for undo, never in a snapshot, and
dropped once its node is archived, deleted, restored away or undone away; `attention.changed`
announces each mark set, changed, cleared or dropped. A mark on a node that is not active, a tone
other than `ATTENTION_TONES`, and a sentence that is blank, padded with spaces, more than one line
or longer than 200 UTF-16 code units are refused with `INVALID_INPUT` naming the field, and an ID
that names no node with `UNKNOWN_ENTITY`.

The scene has a world (`SceneState.world`, a `WorldRecord` of its width and height in world units,
`DEFAULT_WORLD` 80 by 40): a turn spans its width and heights wrap by its height.
`world.set` (`SetWorldCommand`, `{ width, height }`) sets it, undoably, and announces
`world.changed` with the new world and the previous one; a width or height that is not positive and
finite is refused, naming it.

A viewport holds the window it shows maximized, `maximized` (an active, visible window, or null),
in place of a view mode: `viewport.create` and `viewport.patch` take it, a viewport's update names
it, and a window removed, archived or hidden is no longer maximized.

The world holds the least size it is to have (`WorldRecord.least`, a `WorldSize`) and its `middle` (a
`WallPoint`), which its seam is opposite. `world.set` takes both, the least being the size given when
it is left out, changes the size at the seam the world has, and keeps every window and camera at its place in world units: room is let in or
taken out at the seam, where before a change of the width kept each heading and so its share of the
turn. A change of the world's size kept outside the history leaves every recorded step able to be
undone, each at its places in the world as it is now; before, the next undo was refused with
`CONFLICT`. An undo changes the world's size only when its step set the size or the least.
`world.changed` is sent when any part of the world changes.
