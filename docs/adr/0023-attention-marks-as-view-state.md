# 0023. A window's attention mark is view state beside its node

- **Status:** Accepted; amended by [0037](0037-one-view-and-a-window-in-focus-over-it.md): the overview and the map are gone
- **Date:** 2026-12-07

## Context

A host's windows often stand for something that can need its reader: an agent's session waiting on
an answer, a build that failed, a document whose save was refused. The reader looks for such a
window wherever they are looking: at the window itself, at the radar while it is out of view, at
the overview while they are looking for one among many. Each place showing it its own way, from
state the host would hand each control apart, would let them disagree, and a host with no
navigation controls of its own would have nowhere to say it.

What a window needs is not the reader's work. It changes when the thing the window stands for
changes, often many times a minute, and the reader cannot take it back.

## Decision

A node carries an attention mark: a tone (`waiting` or `alert`) and a one-line sentence, set and
cleared by the scene command `attention.set` and kept in the scene's `attention` table, beside the
node records rather than in them. The Lean model `Swf.Attention` decides it:

- a mark is set on an active node alone, in the place of any it had, so each node has one mark at
  most (`set_marks`, `one_mark_each`); an ID that names no node is refused (`unknown_refused`),
  and so is a sentence a mark cannot say: blank, padded with spaces, more than one line or longer
  than 200 UTF-16 code units (`set_only_valid`);
- clearing takes the node's mark and nothing else (`clear_clears`);
- every commit keeps the marks of the nodes that are still active and drops the rest, in order
  (`settle_keeps_active`, `settle_one_each`), so a node archived, deleted, restored away or undone
  away loses its mark by whatever command, and nothing brings it back.

A mark is view state: no transaction records it for undo, an undo or redo neither takes it back nor
is refused for it, no snapshot carries it, and `attention.changed` announces each mark set,
changed, cleared or dropped. The title bar writes it after the window's name, the radar and the
map badge the window's dot, and the overview badges its card, says its sentence first and lists
it in its row, each in the tone's ink (`ChromeInks.waiting`, `ChromeInks.alert`), which a host
on the wsb UI kit takes from the kit's warning and danger tones.

## Alternatives

- **A field of the node record.** Every mark would be a node patch: recorded for undo unless the
  host keeps it outside the history, written into every snapshot, and brought back by a restore
  after what it said had passed.
- **A host's own state handed to each control.** The title bar, the radar and the overview would
  each read it apart and could disagree, and a backend could not draw it on the bar it owns.
- **Free colours instead of tones.** A host would pick colours per window and each control would
  have to check their contrast; two tones the host's design system already checks keep every
  control legible.

## Consequences

- A host marks a window with one command and every place that shows the window shows the mark.
- The kernel keeps a table of marks beside the nodes and settles it at every commit; the core
  suite holds it to the model (set, set again and cleared; refused naming the field; never undone;
  gone with its node; announced once each; never in a snapshot).
- `ChromeInks`, `GeometryInks` and `ChromeTokens` gain `waiting` and `alert`.

## Migration impact

A host that builds its own `ChromeInks`, `GeometryInks` or `ChromeTokens` gives the two new inks.
Snapshots are unchanged.
