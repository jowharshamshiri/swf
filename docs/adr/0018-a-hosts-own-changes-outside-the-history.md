# 0018. A host keeps its own changes outside the reader's history

- **Status:** Accepted; amended by [0042](0042-the-world-is-as-large-as-its-windows-need.md)
- **Date:** 2026-11-28
- **Requirements:** FR-020 to FR-032

## Context

Every committed transaction that changes a node, a surface or the root order is recorded for undo
(`Swf.Kernel.commit`). That suits a host whose scene is the reader's work: each change was made
by the reader, or for them, and taking it back is theirs to do.

A host whose windows stand for state it holds elsewhere is different. A workbench stands a window
for each document open in a daemon's list, and removes it when the list closes the document,
whichever page closed it. Recorded for undo, those changes would let a reader's undo remove a
window whose document is still open, or bring back one whose document is closed: the scene would
disagree with the state it stands for, and the host could only guess which way to mend it.

## Decision

A transaction may say it is kept outside the history (`TxOptions.history: 'outside'`; `record`
is the default). The kernel model takes it as part of the change (`Change.commands` carries
`recorded`):

- a change kept outside records nothing for undo and leaves what could be redone, whatever it
  changed (`commit_outside_keeps_history`);
- every other law of the commit holds with it: the revision moves on by one, the counts mirror
  the records, and the ledger stays within its bounds;
- an undo or redo whose transaction such a change has since touched is refused with `CONFLICT`,
  as an undo always is when what it would put back has changed;
- a replayed idempotency key must ask for the same `history`.

A restore keeps its own `history` (`RestoreOptions.history`: `record` or `fresh`).

## Alternatives

- **Let the host undo its own changes back after a reader's undo.** The host would mend the scene
  after the fact, by guessing which of the undone changes were its own; a removed window would
  flash out and back.
- **Clear the history whenever the host changes the scene.** The reader would lose the undo of
  their own moves each time another page opened a document.
- **Record nothing at all for such a host.** The reader's own moves, resizes and arrangements
  would no longer be undone.

## Consequences

- The reader's undo and redo take back only what was done as the reader's change; the host's own
  windows come and go with the state they stand for.
- The kernel model's `commit` takes `recorded`; its laws are proved for it, and the core suite
  holds the workspace to it (the transactions suite: a host's change outside the history, the
  reader's undo beside it, redo kept, an undo touched since refused, the option refused by name).

## Migration impact

None for a host that gives no `history`: every transaction is recorded as before.
