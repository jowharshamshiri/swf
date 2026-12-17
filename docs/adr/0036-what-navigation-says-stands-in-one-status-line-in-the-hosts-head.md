# 0036. What navigation says stands in one status line in the host's head

- **Status:** Accepted; amends [0014](0014-navigation-as-a-framework-package-and-kit-controls.md):
  a host no longer passes the panorama notices or bars; amended by [0037](0037-one-view-and-a-window-in-focus-over-it.md): the hint of a window in focus
- **Date:** 2026-12-16
- **Requirements:** UX-011, UX-013

## Context

The panorama drew what navigation said in bars across its own head, under the view's controls: the
gesture under way with its readings and Cancel, how the last gesture ended, a window removed with
Undo, the last quick action with Undo, the window in focus with Next and Close focus, what
background drags turn while workspace orbit is on, and a hint with Undo while none of those
showed. A refused command and a key that did nothing were notices above it, and a host added its
own notices and bars through the panorama's `notices` and `bars` snippets. Each bar that came or
went, and a bar whose words wrapped onto a second line, moved the panorama and the windows in it
under the pointer, in the middle of the reader's work. The host's own head, the kit's centre head
that holds the view modes and their tools at its end, stood empty at its start.

## Decision

Navigation says one thing at a time, in one line, which the host stands at the start of its
centre's head (the kit's `CentreState.status`): `NavigationStatus.read` gives the line now, from
the model and what the host says (`HostStatus`: its problem, its message). The order is a problem
(the host's, a command refused over the panorama, a key that did nothing), the gesture under way,
a message with its action (a window removed, the last quick action, the host's message, the newest
first, then how the last gesture ended, which never hides a message still waiting), and a hint (in
focus, the window focused with Next and Close focus; with orbit on, what background drags turn;
otherwise how windows are handled), each with its controls. The line is announced once as it
changes: a gesture by what it does, never its readings; a problem as an alert; a hint, a quick
action's outcome and a window held from the keyboard not by the line, the model saying those
itself. The kit keeps the line one line, in the room the head's actions leave it: the head folds
its actions as it would with no line, so they never move with what it says, and the line's words
end in an ellipsis, whole in their tooltip, its controls standing whole after them. The panorama draws no bar and no notice of its own,
and has no `notices` or `bars`.

## Alternatives

- **Keep the bars, reserving their height.** A fixed bar under the head keeps the panorama still
  but spends a second line of the centre on words the head's empty start can hold, and still
  wraps at a narrow width.
- **Toasts over the panorama.** They cover windows the reader is working on and go by themselves,
  taking Undo with them; the kit's notifications already float over the centre's foot for what
  the page tells the reader at large.
- **A status bar at the foot.** The panel's head is there, and a gesture's words belong where the
  modes and their tools are, at the top, as VS Code's editor title holds an editor's actions.

## Consequences

The panorama and its windows never move when navigation says something or stops saying it, at any
width. A host has one place to say its problems and messages, beside navigation's, and one reader
of them (`NavigationStatus`). Only one thing shows at a time: a message waiting is hidden while a
gesture runs and comes back when it ends, and in focus Next and Close focus give way to a message,
Escape still closing focus. The reference application's and the navigation host's browser tests
read the line by the same handles the bars had.

## Migration impact

A host that passed `Panorama` notices or bars says them through `HostStatus` instead, and gives its
centre `status`. Reversing this would put bars back in the panorama's head and take the line out of
every host's head.
