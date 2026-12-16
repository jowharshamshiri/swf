import Lungo
import Swf.Order

/-!
Gestures (spec §13.3) and the keyboard hold. A pressed target's gesture goes `idle → pending →
dragging → committed → idle`, or from `pending` or `dragging` to `cancelled → idle`; the commit is
made once, a failed one cancels, and a release from a pointer no gesture holds is ignored. A node
can also be held from the keyboard, one at a time, and put down once. The router picks, runs the
policies' handlers and previews; this model decides where each intent goes and each phase.
-/
namespace Swf.Gesture

open Swf.Order (magnitudeKey)

/-- What a pointer sample reports. -/
inductive PointerPhase where
  /-- The pointer went down: a press. -/
  | down
  /-- The pointer moved. -/
  | move
  /-- The pointer was released. -/
  | up
  /-- The platform cancelled the pointer. -/
  | cancel
  /-- The pointer left the view. -/
  | leave

/-- Where a pointer sample goes, from whether a gesture holds (has captured) the pointer. -/
inductive PointerRoute where
  /-- A press: picked and offered to the policies. -/
  | press
  /-- A press of a pointer still held: its release was lost, so its gesture is cancelled first. -/
  | pressAfterLost
  /-- A move of a held pointer: its gesture follows it. -/
  | move
  /-- A release of a held pointer: its gesture ends the press or drag. -/
  | release
  /-- The platform took the pointer away: its gesture is cancelled. -/
  | lost
  /-- A move of a pointer no gesture holds: it hovers, and what a press there would do is said. -/
  | hover
  /-- A pointer no gesture holds left the view: nothing is under it any more. -/
  | unhover
  /-- A sample of a pointer no gesture holds (one ended or cancelled), or a held pointer leaving
  the view, which its gesture keeps: ignored. -/
  | ignore
deriving DecidableEq

/-- Where a pointer sample goes. A press is `press`, or `pressAfterLost` when a gesture still holds
the pointer. A move, release or cancel of a held pointer is `move`, `release` or `lost`, and its
leaving the view is `ignore` (its gesture keeps it). Of a pointer no gesture holds, a move is
`hover` and leaving the view `unhover`; a release or cancel is `ignore`, so a late release from an
old pointer never reaches a gesture. -/
def pointerRoute (phase : PointerPhase) (captured : Bool) : PointerRoute :=
  match phase, captured with
  | .down, false => .press
  | .down, true => .pressAfterLost
  | .move, true => .move
  | .up, true => .release
  | .cancel, true => .lost
  | .move, false => .hover
  | .leave, false => .unhover
  | _, _ => .ignore

/-- What a press landed on. -/
inductive PressPick where
  /-- A node in the view. -/
  | hit
  /-- The view's background: no window. -/
  | background
  /-- Outside the view, or on nothing that can be picked. -/
  | none

/-- What part of the workspace a point is over. -/
inductive Region where
  /-- A surface's content, whose input stays native unless a takeover takes it. -/
  | content
  /-- A window's frame, a surface that only shows something, or a picture of content. -/
  | chrome
  /-- A window's title bar. -/
  | titleBar
  /-- A button on a window's title bar: its close, or an action its host gives the window. -/
  | titleButton
  /-- The band round a resizable window's outline. -/
  | resizeHandle
  /-- No window. -/
  | background
  /-- Anything outside an active modal, which takes no input. -/
  | modalOverlay

/-- What a press is decided from. -/
structure PressFacts where
  /-- What the press landed on. -/
  pick : PressPick
  /-- The region of what it landed on. -/
  region : Region
  /-- The host's takeover is on: every press on content may be claimed. -/
  control : Bool
  /-- The takeover modifier is held. -/
  modifier : Bool
  /-- The content pressed keeps a press with the takeover modifier held as its own: its surface
  turns the takeover modifier off (content that uses it, such as a terminal or an editor). -/
  keepsModifier : Bool
  /-- The target is shown by a proxy, whose input is the framework's. -/
  proxy : Bool
  /-- The target is already in a gesture (a pointer's or a keyboard hold). -/
  busy : Bool

/-- Where a press goes. -/
inductive PressRoute where
  /-- Not the framework's: nothing there. -/
  | ignore
  /-- A modal blocks it: consumed, acted on by nothing. -/
  | blocked
  /-- Live content keeps its input. -/
  | native
  /-- One gesture per target: consumed, joining nothing. -/
  | busy
  /-- Offered to the policies' claims. -/
  | claim
deriving DecidableEq

/-- Whether a takeover takes a press on content: the host's takeover is on, or the takeover
modifier is held over content that does not keep it. -/
def takesOver (f : PressFacts) : Bool :=
  f.control || (f.modifier && !f.keepsModifier)

/-- A takeover takes a press on content exactly when the host's takeover is on, or the takeover
modifier is held over content that does not keep it. -/
@[lungo_claim "lungo.decides" subject takesOver]
theorem takes_over_iff (f : PressFacts) :
    takesOver f = true ↔ f.control = true ∨ (f.modifier = true ∧ f.keepsModifier = false) := by
  simp [takesOver]

/-- Where a press goes: `ignore` on nothing pickable; `blocked` outside an active modal; `native`
on live content when no takeover takes it (`takesOver`) and the target is not a proxy; otherwise
`busy` when the target is already in a gesture, and `claim` when it is free. Only a press on
something pickable, outside a modal, not on live content keeping its input, and on a free target
reaches the policies. -/
def pressRoute (f : PressFacts) : PressRoute :=
  match f.pick, f.region with
  | .none, _ => .ignore
  | _, .modalOverlay => .blocked
  | _, .content => if !takesOver f && !f.proxy then .native else if f.busy then .busy else .claim
  | _, _ => if f.busy then .busy else .claim

/-- What a press on a window does to the selection, whether a gesture takes the window or its live
content keeps the press: the window becomes the selection, unless it is already among the selected,
which then stay as they are (`none`: nothing to change). So working in a window's content makes it
the window the keys, the inspector and the map act on, as an operating system activates the window
pressed, and a press on one of several selected windows does not undo the selection. -/
def selectionOnPress (selection : List String) (window : String) : Option (List String) :=
  if window ∈ selection then none else some [window]

/-- After a press on a window it is among the selected: the selection is left as it was only when
it already held the window. -/
@[lungo_claim "lungo.law" subject selectionOnPress]
theorem pressed_selected (selection : List String) (window : String) :
    window ∈ (selectionOnPress selection window).getD selection := by
  unfold selectionOnPress
  split <;> simp_all

/-- The selection is changed exactly when it does not hold the window pressed, and then to that
window alone. -/
@[lungo_claim "lungo.law" subject selectionOnPress]
theorem changed_iff_not_selected (selection : List String) (window : String) :
    (selectionOnPress selection window = some [window] ↔ window ∉ selection) ∧
      (selectionOnPress selection window = none ↔ window ∈ selection) := by
  unfold selectionOnPress
  constructor <;> split <;> simp_all

/-- What a pointer hovering shows, as its cursor and outline: what a press there would do. -/
inductive HoverShows where
  /-- Nothing a press could act on: outside the view or on nothing pickable. -/
  | nothing
  /-- A modal blocks it. -/
  | blocked
  /-- Live content, which would keep the press: the content's own cursor. -/
  | content
  /-- A window or the background a press would take, to move it or turn the view. -/
  | grab
  /-- A button on a window's title bar, which a press would press. -/
  | press
  /-- A window's resize band, which a press would resize by. -/
  | resize
  /-- Live content the takeover would take: a press would move its window. -/
  | takeover
  /-- A target already in a gesture, which a press would not join. -/
  | busy
deriving DecidableEq

/-- What a pointer hovering shows: what `pressRoute` would do with a press there, the region telling
a resize band, a title bar's button and taken-over content from the rest. -/
def hoverShows (f : PressFacts) : HoverShows :=
  match pressRoute f with
  | .ignore => .nothing
  | .blocked => .blocked
  | .native => .content
  | .busy => .busy
  | .claim =>
    match f.region with
    | .resizeHandle => .resize
    | .titleButton => .press
    | .content => if f.proxy then .grab else .takeover
    | _ => .grab

/-- The cursor tells the truth: a pointer hovering shows content's own cursor exactly where the
content would keep a press, and a grab, a resize, a button's press or a takeover exactly where the
policies would be offered it. -/
@[lungo_claim "lungo.law" subject hoverShows]
theorem shows_what_a_press_does (f : PressFacts) :
    (hoverShows f = .content ↔ pressRoute f = .native) ∧
      ((hoverShows f = .grab ∨ hoverShows f = .resize ∨ hoverShows f = .press ∨
          hoverShows f = .takeover) ↔
        pressRoute f = .claim) := by
  obtain ⟨pick, region, control, modifier, keeps, proxy, busy⟩ := f
  cases pick <;> cases region <;> cases control <;> cases modifier <;> cases keeps <;>
    cases proxy <;> cases busy <;> simp [hoverShows, pressRoute, takesOver]

/-- A button on a title bar shows that a press would press it exactly where it is free and outside
any modal, and a press there is then offered to the policies, never kept by content: the button is
the window's chrome, whatever the window shows under it. -/
@[lungo_claim "lungo.law" subject hoverShows]
theorem a_button_shows_its_press (f : PressFacts) :
    hoverShows f = .press ↔
      f.region = .titleButton ∧ f.pick ≠ .none ∧ f.busy = false ∧ pressRoute f = .claim := by
  obtain ⟨pick, region, control, modifier, keeps, proxy, busy⟩ := f
  cases pick <;> cases region <;> cases control <;> cases modifier <;> cases keeps <;>
    cases proxy <;> cases busy <;> simp [hoverShows, pressRoute, takesOver]

/-- A pressed pointer moved this far from where it went down: whether that is beyond the slop, past
which a press becomes a drag. -/
def beyondSlop (distance slop : Float) : Bool := distance > slop

/-- A press that lifted before it moved beyond the slop, on a window: which window, where (CSS
pixels in its viewport) and when (milliseconds). -/
structure Tap where
  /-- The window pressed. -/
  node : String
  x : Float
  y : Float
  /-- When it went down, in milliseconds. -/
  time : Float
deriving Inhabited

/-- Whether a tap is the second press of a double press: on the window of the tap before it,
`first`, within `distance` pixels of it and no more than `within` milliseconds after it. With no
tap before it (the last press lay elsewhere, was dragged, or was itself a double press's second),
it is a first press. -/
def pressedTwice (first : Option Tap) (now : Tap) (distance within : Float) : Bool :=
  match first with
  | none => false
  | some f =>
    f.node == now.node &&
      decide ((now.x - f.x) * (now.x - f.x) + (now.y - f.y) * (now.y - f.y) ≤ distance * distance) &&
      decide (f.time ≤ now.time) && decide (now.time - f.time ≤ within)

/-- How far a wheel turned, in CSS pixels, from its scroll's deltas: its vertical delta, or its
horizontal one when the vertical is zero (plus or minus). Browsers on Windows and Linux, and macOS
itself, turn a wheel with Shift held into a sideways scroll, carrying the turn in `deltaX` with
`deltaY` zero, and keep its sign: turned up (away from the user) is negative either way. So a
turn reads the same whichever way the platform delivers it, while a scroll that has a vertical
part, a trackpad's diagonal included, is read by that part alone. -/
def wheelTurn (deltaX deltaY : Float) : Float :=
  if magnitudeKey deltaY = 0 then deltaX else deltaY

/-- What a wheel over a viewport is decided from. -/
structure WheelFacts where
  /-- A press is held in the viewport: a pointer's gesture there is pending or running. -/
  pressed : Bool
  /-- What is under the wheel. -/
  pick : PressPick
  /-- The region of what is under it. -/
  region : Region
  /-- What is under it is content shown only as a picture here (a proxy): it cannot scroll. -/
  proxy : Bool
  /-- Ctrl is held: a mouse's zoom, or a trackpad's pinch, which browsers send as Ctrl and the
  wheel. -/
  zoom : Bool
  /-- It scrolls more sideways than upright: a trackpad swiped across, or a wheel tilted. -/
  sideways : Bool
  /-- Live content under it was offered it first and left it: the content did not cancel it. -/
  declined : Bool
  /-- The window under it is drawn too small to read (`tooSmall`): every part of it, its title bar
  included, takes the wheel as the background does. -/
  small : Bool
  /-- The zoom key came with the wheel: Ctrl with Shift, or Alt (Option on a Mac), read from the
  wheel's own modifiers. The view is zoomed wherever the pointer is, over any window however near,
  so a reader holding it zooms out over windows without first finding empty space. -/
  zoomKey : Bool

/-- Where a wheel goes. -/
inductive WheelRoute where
  /-- The press held in the viewport takes it: its running gesture may use it (a move takes it as
  depth); whether it does or not, the wheel is consumed and nothing else acts on it. -/
  | press
  /-- Nothing spatial is under it. -/
  | ignore
  /-- A modal blocks it: consumed, acted on by nothing. -/
  | blocked
  /-- Content keeps it: it scrolls the content natively, or the content zooms itself with Ctrl. -/
  | native
  /-- A window's resize band: nothing takes it. -/
  | ignored
  /-- The window under it is moved nearer or farther along the floor, as a change of its own. -/
  | depthMove
  /-- The view is turned round: what a drag across the background turns. -/
  | turnView
  /-- The view's field of view is zoomed toward the point under the wheel, narrower as the wheel
  turns up and wider as it turns down: taken by the host that sets the view's field of view. -/
  | zoomView
deriving DecidableEq

/-- Where a wheel over the background goes, with Ctrl held (`zoom`) or not and scrolling more
sideways than upright (`sideways`) or not: a sideways scroll without Ctrl turns the view, and every
other wheel zooms it. -/
def backgroundWheel (zoom sideways : Bool) : WheelRoute :=
  if sideways && !zoom then .turnView else .zoomView

/-- Where a wheel goes. While a press is held in the viewport, every wheel there is the press's
(`press`): a gesture is one change, so nothing else may change the scene in the middle of it, and
a gesture with no use for the wheel (a resize, a turn, a pinch, or a press not yet a drag) takes
it as nothing, just as a move takes every wheel as its depth. With no press held, the wheel goes by
what is under it. Live content is offered every wheel first (`native`), whatever is held: it
scrolls, or zooms itself with Ctrl. A wheel with Ctrl (a mouse's zoom, or a trackpad's pinch,
which browsers send as Ctrl and the wheel) zooms the view (`zoomView`) everywhere else in it, and
over live content once the content has declined it, so a pinch never zooms the page. Without
Ctrl, over a window's title bar or a button on it, its frame or a picture of its content, the
wheel moves the window nearer or farther (`depthMove`), and over its resize band nothing takes it
(`ignored`); over the background an upright scroll zooms the view (`zoomView`), as map and 3D
viewers zoom by the wheel, and a scroll sideways turns the view (`turnView`), as a drag across
there does. Every zoom by the wheel goes toward the point under it. No wheel looks up or down:
that is a drag up or down the background, the keys, the view's controls and their command.
A window drawn too small to read (`small`) takes the wheel as the background does, every part of
it, its title bar and its content included: its content is offered none of it, so a reader zoomed
out zooms in over far windows as over empty space. Outside an active modal it is `blocked`, and
over nothing spatial `ignore`. With the zoom key (`zoomKey`: Ctrl with Shift, or Alt) the wheel
zooms the view (`zoomView`) over everything else, a sideways scroll included: the background and
every part of a window however near, its live content offered none of it, so the key always zooms
the room whatever the pointer is over. A keyboard hold holds no press: the wheel goes by what is
under it, and the hold takes a depth move of its own node into itself. -/
def wheelRoute (f : WheelFacts) : WheelRoute :=
  if f.pressed then .press
  else
    match f.pick, f.region with
    | .none, _ => .ignore
    | .background, _ => if f.zoomKey then .zoomView else backgroundWheel f.zoom f.sideways
    | .hit, .modalOverlay => .blocked
    -- A hit is never on the background; were one so, nothing would take its wheel.
    | .hit, .background => .ignore
    | .hit, .content =>
      if f.zoomKey then .zoomView
      else if f.small then backgroundWheel f.zoom f.sideways
      else if f.proxy then (if f.zoom then .zoomView else .depthMove)
      else if f.zoom && f.declined then .zoomView
      else .native
    | .hit, .resizeHandle =>
      if f.zoomKey then .zoomView
      else if f.small then backgroundWheel f.zoom f.sideways
      else if f.zoom then .zoomView else .ignored
    | .hit, _ =>
      if f.zoomKey then .zoomView
      else if f.small then backgroundWheel f.zoom f.sideways
      else if f.zoom then .zoomView else .depthMove

/-- Whether the window under a scroll is too small to read, from how large its content is drawn,
`scale` (the CSS pixels its card draws for each CSS pixel the content lays out, its distance and
the view's zoom together), and what the scroll before over the same window decided of it, `was`:
a window not decided before is too small below `middle`; one decided too small stays so until it is
drawn larger than `readable`, and one decided readable stays so until it is drawn smaller than
`least`. So a window near the threshold keeps the verdict it had, and does not flip between the
two from one scroll to the next. -/
def tooSmall (scale least middle readable : Float) (was : Option Bool) : Bool :=
  match was with
  | none => scale < middle
  | some true => !(scale > readable)
  | some false => scale < least

/-- A wheel tick: where it is (CSS pixels in its viewport) and when (milliseconds). -/
structure WheelTick where
  x : Float
  y : Float
  /-- When it came, in milliseconds. -/
  time : Float
deriving Inhabited

/-- Whether a wheel tick goes on with the scroll whose last tick was `last`: no more than `rest`
milliseconds after it and within `slop` pixels of it. A scroll keeps what its first tick was over
to its end, whatever comes under the pointer meanwhile, so a scroll that began as a zoom of the
view stays one as windows grow under the pointer, and a scroll that moves a window keeps moving it,
as browsers keep a scroll on the scroller it began over. With no scroll before (none, or one a press
ended), or once the wheel rested or the pointer moved, a tick begins a scroll. -/
def scrollGoesOn (last : Option WheelTick) (now : WheelTick) (slop rest : Float) : Bool :=
  match last with
  | none => false
  | some l =>
    decide ((now.x - l.x) * (now.x - l.x) + (now.y - l.y) * (now.y - l.y) ≤ slop * slop) &&
      decide (l.time ≤ now.time) && decide (now.time - l.time ≤ rest)

/-- Where a pressed target's gesture is. -/
inductive GesturePhase where
  /-- No gesture. -/
  | idle
  /-- A press was claimed; the arena has not yet decided between drag and tap. -/
  | pending
  /-- A gesture runs: a drag, a tap's action or a keyboard hold, previewing what it changes. -/
  | dragging
  /-- The gesture's commit was made, once. -/
  | committed
  /-- The running gesture was cancelled, or its commit rejected; what it previewed is restored. -/
  | cancelled
deriving DecidableEq

/-- How a gesture's handler finished. -/
inductive Finish where
  /-- Its commit was made. -/
  | committed
  /-- Nothing to commit (it was put back where it was). -/
  | unchanged
  /-- Its commit was rejected, or it was cancelled. -/
  | rejected

/-- What happens to a gesture. -/
inductive GestureEvent where
  /-- Some policy claimed the press. -/
  | claimed
  /-- A node is picked up from the keyboard: its gesture runs at once. -/
  | held
  /-- A pointer moved beyond the slop; `winner` says whether a drag claim wins the arena. -/
  | movedBeyond (winner : Bool)
  /-- The pointers were released before any drag; `winner` says whether a tap claim wins. -/
  | releasedPending (winner : Bool)
  /-- The running gesture's handler finished. -/
  | finished (f : Finish)
  /-- The gesture is cancelled (Escape, capture lost, its target gone, the view disposed…). -/
  | cancel
  /-- The arena is ended: its pointers released. -/
  | ended

/-- The phase after an event, or none when the event does not follow from the phase. A press no
policy wants, a drag or tap no claim wins, and a finish with nothing to commit end the gesture
(back to `idle`). -/
def gestureStep (p : GesturePhase) (e : GestureEvent) : Option GesturePhase :=
  match p, e with
  | .idle, .claimed => some .pending
  | .idle, .held => some .dragging
  | .pending, .movedBeyond true => some .dragging
  | .pending, .movedBeyond false => some .idle
  | .pending, .releasedPending true => some .dragging
  | .pending, .releasedPending false => some .idle
  | .dragging, .finished .committed => some .committed
  | .dragging, .finished .unchanged => some .idle
  | .dragging, .finished .rejected => some .cancelled
  | .pending, .cancel => some .idle
  | .dragging, .cancel => some .cancelled
  | .committed, .ended => some .idle
  | .cancelled, .ended => some .idle
  | .idle, .ended => some .idle
  | _, _ => none

/-- The keys that put a held node down, pressed with no modifier. -/
def putDownKey (key : String) : Bool := key = "Enter" || key = " "

/-- What a key event reports. -/
inductive KeyPhase where
  /-- The key was pressed. -/
  | down
  /-- The key was released. -/
  | up

/-- What a key decides from. -/
structure KeyFacts where
  /-- Whether the key was pressed or released. -/
  phase : KeyPhase
  /-- The key's value, as the platform names it (`Escape`, `Enter`, `" "` for Space). -/
  key : String
  /-- Keyboard focus is in live content, which keeps its keys. -/
  inContent : Bool
  /-- Any gesture is running or pending. -/
  gestures : Bool
  /-- A node is held from the keyboard. -/
  holding : Bool
  /-- Shift, Ctrl, Alt or Meta is held. -/
  modified : Bool

/-- Where a key goes. -/
inductive KeyRoute where
  /-- Escape: every gesture is cancelled. -/
  | cancelAll
  /-- Live content has focus and keeps the key. -/
  | native
  /-- Key releases run nothing. -/
  | ignoreRelease
  /-- The held node is put down. -/
  | putDown
  /-- The key map decides. -/
  | keymap
deriving DecidableEq

/-- Where a key goes. A press of Escape while any gesture runs or is pending cancels every gesture,
whatever has focus. Otherwise live content with focus keeps its keys (`native`); a held node is put
down by Enter or Space with no modifier (`putDown`); any other press goes to the key map, and any
other release is ignored. -/
def keyRoute (k : KeyFacts) : KeyRoute :=
  match k.phase with
  | .down =>
    if k.key = "Escape" && k.gestures then .cancelAll
    else if k.inContent then .native
    else if k.holding && !k.modified && putDownKey k.key then .putDown
    else .keymap
  | .up => if k.inContent then .native else .ignoreRelease

/-- Picking up a node from the keyboard. -/
inductive HoldGate where
  /-- A node is already held: one at a time. -/
  | alreadyHolding
  /-- The viewport is not there. -/
  | unknownViewport
  /-- The node is not there, or archived. -/
  | unknownNode
  /-- The node is in a pointer's gesture. -/
  | busy
  /-- Admitted: the node is held. -/
  | hold
deriving DecidableEq

/-- Whether a node may be picked up from the keyboard, checked in this order: refused while a node
is already held (`alreadyHolding`), for a viewport that is not there (`unknownViewport`), for a
node that is not there or archived (`unknownNode`), and for one in a pointer's gesture (`busy`);
otherwise `hold`. One node is held at a time, only an active one. -/
def holdGate (holding viewportKnown nodeActive inGesture : Bool) : HoldGate :=
  if holding then .alreadyHolding
  else if !viewportKnown then .unknownViewport
  else if !nodeActive then .unknownNode
  else if inGesture then .busy
  else .hold

/-! ## Invariants -/

/-- A sample of a pointer no gesture holds is ignored, unless it is a new press: a late release
from an old pointer never reaches a gesture. -/
@[lungo_claim "lungo.law" subject pointerRoute]
theorem late_pointer_ignored (phase : PointerPhase) :
    pointerRoute phase false = .ignore ↔ phase = .up ∨ phase = .cancel := by
  cases phase <;> simp [pointerRoute]

/-- A pointer no gesture holds hovers when it moves and stops hovering when it leaves the view; a
held one never hovers, its gesture keeping it. -/
@[lungo_claim "lungo.law" subject pointerRoute]
theorem hovers_only_free (phase : PointerPhase) (captured : Bool) :
    (pointerRoute phase captured = .hover ↔ phase = .move ∧ captured = false) ∧
      (pointerRoute phase captured = .unhover ↔ phase = .leave ∧ captured = false) := by
  cases phase <;> cases captured <;> simp [pointerRoute]

/-- A held pointer pressed again lost its release: its gesture is cancelled before the new press. -/
@[lungo_claim "lungo.law" subject pointerRoute]
theorem repress_cancels_lost (phase : PointerPhase) :
    pointerRoute phase true = .pressAfterLost ↔ phase = .down := by
  cases phase <;> simp [pointerRoute]

/-- Only a press on something pickable, outside a modal, and not on live content keeping its input,
reaches the policies; one on a target already in a gesture is consumed and joins nothing. -/
@[lungo_claim "lungo.law" subject pressRoute]
theorem press_claims_only_free_targets (f : PressFacts) (h : pressRoute f = .claim) :
    f.busy = false ∧ (f.pick = .hit ∨ f.pick = .background) ∧
      (f.region = .content → takesOver f = true ∨ f.proxy = true) := by
  obtain ⟨pick, region, control, modifier, keeps, proxy, busy⟩ := f
  cases pick <;> cases region <;> cases control <;> cases modifier <;> cases keeps <;>
    cases proxy <;> cases busy <;> simp_all [pressRoute, takesOver]

/-- Content that keeps the takeover modifier keeps a press with it held: unless the host's takeover
is on or the content is a proxy, the press is the content's, whatever modifier is held. -/
@[lungo_claim "lungo.law" subject pressRoute]
theorem kept_modifier_stays_native (f : PressFacts) (hp : f.pick ≠ .none)
    (hr : f.region = .content) (hk : f.keepsModifier = true) (hc : f.control = false)
    (hx : f.proxy = false) : pressRoute f = .native := by
  obtain ⟨pick, region, control, modifier, keeps, proxy, busy⟩ := f
  simp only at hp hr hk hc hx
  subst hr hk hc hx
  cases pick <;> cases modifier <;> simp_all [pressRoute, takesOver]

/-- Over content that does not keep it, the takeover modifier takes a press: it reaches the
policies, or is consumed while the window is in a gesture. -/
@[lungo_claim "lungo.law" subject pressRoute]
theorem modifier_takes_free_content (f : PressFacts) (hp : f.pick ≠ .none)
    (hr : f.region = .content) (hm : f.modifier = true) (hk : f.keepsModifier = false) :
    pressRoute f = (if f.busy then .busy else .claim) := by
  obtain ⟨pick, region, control, modifier, keeps, proxy, busy⟩ := f
  simp only at hp hr hm hk ⊢
  subst hr hm hk
  cases pick <;> cases control <;> cases proxy <;> cases busy <;> simp_all [pressRoute, takesOver]

/-- A gesture commits at most once: a committed gesture takes no other finish, nor a cancel, and
only ends. -/
@[lungo_claim "lungo.law" subject gestureStep]
theorem commit_at_most_once (e : GestureEvent) :
    (gestureStep .committed e).isSome = true ↔ e = .ended := by
  cases e <;> simp [gestureStep] <;> rename_i x <;> cases x <;> simp [gestureStep]

/-- A gesture commits only from `dragging`, by a finish that committed; a rejected commit cancels. -/
@[lungo_claim "lungo.law" subject gestureStep]
theorem commit_only_by_finish (p : GesturePhase) (e : GestureEvent)
    (h : gestureStep p e = some .committed) : p = .dragging ∧ e = .finished .committed := by
  cases p <;> cases e <;> simp_all [gestureStep] <;> rename_i x <;> cases x <;> simp_all

@[lungo_claim "lungo.law" subject gestureStep]
theorem failed_commit_cancels : gestureStep .dragging (.finished .rejected) = some .cancelled := rfl

/-- `cancelled` is entered only from `dragging` (a cancelled pending press is simply forgotten), and
every ended gesture returns to `idle`. -/
@[lungo_claim "lungo.law" subject gestureStep]
theorem every_end_returns_idle (p : GesturePhase) (e : GestureEvent) :
    (gestureStep p e = some .cancelled → p = .dragging) ∧
      gestureStep .committed .ended = some .idle ∧ gestureStep .cancelled .ended = some .idle := by
  refine ⟨fun h => ?_, rfl, rfl⟩
  cases p <;> cases e <;> simp_all [gestureStep] <;> rename_i x <;> cases x <;> simp_all

/-- A press drags only beyond the slop. -/
@[lungo_claim "lungo.decides" subject beyondSlop]
theorem beyond_slop_iff (distance slop : Float) :
    beyondSlop distance slop = true ↔ distance > slop := by
  simp [beyondSlop]

/-- A tap is a double press's second exactly when a tap came before it on the same window, near
enough and soon enough after it. -/
@[lungo_claim "lungo.decides" subject pressedTwice]
theorem pressed_twice_iff (first : Option Tap) (now : Tap) (distance within : Float) :
    pressedTwice first now distance within = true ↔
      ∃ f, first = some f ∧ f.node = now.node ∧
        (now.x - f.x) * (now.x - f.x) + (now.y - f.y) * (now.y - f.y) ≤ distance * distance ∧
        f.time ≤ now.time ∧ now.time - f.time ≤ within := by
  cases first with
  | none => simp [pressedTwice]
  | some f => simp [pressedTwice, and_assoc]

/-- A wheel's turn is its vertical delta whenever that is not zero, and its horizontal delta when
it is. -/
@[lungo_claim "lungo.law" subject wheelTurn]
theorem wheel_turn_reads (deltaX deltaY : Float) :
    (magnitudeKey deltaY ≠ 0 → wheelTurn deltaX deltaY = deltaY) ∧
      (magnitudeKey deltaY = 0 → wheelTurn deltaX deltaY = deltaX) := by
  constructor <;> intro h <;> simp [wheelTurn, h]

/-- A wheel turned sideways by the platform (its turn in `deltaX`, a zero in `deltaY`) turns as
far, in the same direction, as the same wheel delivered upright (the turn in `deltaY`, a zero in
`deltaX`). -/
@[lungo_claim "lungo.law" subject wheelTurn]
theorem sideways_turns_as_upright (turn zero : Float) (hz : magnitudeKey zero = 0)
    (ht : magnitudeKey turn ≠ 0) : wheelTurn turn zero = wheelTurn zero turn := by
  simp [wheelTurn, hz, ht]

/-- A wheel turns by nothing exactly when neither delta moved. -/
@[lungo_claim "lungo.law" subject wheelTurn]
theorem no_turn_iff_still (deltaX deltaY : Float) :
    magnitudeKey (wheelTurn deltaX deltaY) = 0 ↔
      magnitudeKey deltaX = 0 ∧ magnitudeKey deltaY = 0 := by
  by_cases h : magnitudeKey deltaY = 0 <;> simp [wheelTurn, h]

/-- While a press is held in a viewport, every wheel there is the press's, whatever is under it
and whatever modifier is held: nothing else changes the scene in the middle of a gesture. -/
@[lungo_claim "lungo.law" subject wheelRoute]
theorem pressed_wheel_is_the_press (f : WheelFacts) (h : f.pressed = true) :
    wheelRoute f = .press := by
  simp [wheelRoute, h]

/-- A wheel is the press's only while a press is held. -/
@[lungo_claim "lungo.law" subject wheelRoute]
theorem press_route_only_pressed (f : WheelFacts) :
    wheelRoute f = .press ↔ f.pressed = true := by
  obtain ⟨pressed, pick, region, proxy, zoom, sideways, declined, small, zoomKey⟩ := f
  cases pressed <;> cases pick <;> cases region <;> cases proxy <;> cases zoom <;>
    cases sideways <;> cases declined <;> cases small <;> cases zoomKey <;> simp [wheelRoute, backgroundWheel]

/-- The wheel moves a window nearer or farther exactly when no press is held in the viewport, Ctrl
is not, nor the zoom key, the window is not too small to read, and its title bar, a button on it, its frame or a
picture of its content is under it. -/
@[lungo_claim "lungo.law" subject wheelRoute]
theorem depth_move_iff (f : WheelFacts) :
    wheelRoute f = .depthMove ↔
      f.pressed = false ∧ f.pick = .hit ∧ f.zoom = false ∧ f.small = false ∧ f.zoomKey = false ∧
        (f.region = .titleBar ∨ f.region = .titleButton ∨ f.region = .chrome ∨
          (f.region = .content ∧ f.proxy = true)) := by
  obtain ⟨pressed, pick, region, proxy, zoom, sideways, declined, small, zoomKey⟩ := f
  cases pressed <;> cases pick <;> cases region <;> cases proxy <;> cases zoom <;>
    cases sideways <;> cases declined <;> cases small <;> cases zoomKey <;> simp [wheelRoute, backgroundWheel]

/-- Live content of a window large enough to read keeps every wheel it is offered with no press
held and no zoom key, whatever else is held: SWF takes no scroll, zoom or sideways scroll from it.
Only a pinch it has declined is the view's. -/
@[lungo_claim "lungo.law" subject wheelRoute]
theorem content_keeps_the_wheel (zoom sideways declined : Bool) :
    wheelRoute ⟨false, .hit, .content, false, zoom, sideways, declined, false, false⟩ = .native ↔
      ¬(zoom = true ∧ declined = true) := by
  cases zoom <;> cases sideways <;> cases declined <;> simp [wheelRoute]

/-- Content is offered a wheel only over a window large enough to read: live content, not too
small, with no press held and no zoom key. -/
@[lungo_claim "lungo.law" subject wheelRoute]
theorem native_only_when_readable (f : WheelFacts) :
    wheelRoute f = .native →
      f.pressed = false ∧ f.pick = .hit ∧ f.region = .content ∧ f.proxy = false ∧
        f.small = false ∧ f.zoomKey = false := by
  obtain ⟨pressed, pick, region, proxy, zoom, sideways, declined, small, zoomKey⟩ := f
  cases pressed <;> cases pick <;> cases region <;> cases proxy <;> cases zoom <;>
    cases sideways <;> cases declined <;> cases small <;> cases zoomKey <;> simp [wheelRoute, backgroundWheel]

/-- With no press held, a window too small to read takes the wheel as the background would, over
every part of it (its content, its title bar and the buttons on it, its frame and its resize band),
whatever is held and whether content declined it: its content is offered none of it, and nothing
of the window moves. Outside an active modal it is still blocked. -/
@[lungo_claim "lungo.law" subject wheelRoute]
theorem small_window_wheels_as_background (f : WheelFacts) (hp : f.pressed = false)
    (hh : f.pick = .hit) (hs : f.small = true) (hm : f.region ≠ .modalOverlay)
    (hb : f.region ≠ .background) :
    wheelRoute f = wheelRoute { f with pick := .background } := by
  obtain ⟨pressed, pick, region, proxy, zoom, sideways, declined, small, zoomKey⟩ := f
  simp only at hp hh hs hm hb
  subst hp hh hs
  cases region <;> simp_all [wheelRoute]

/-- A window too small to read is the view's to zoom or turn: a wheel over it, with no press held
and outside an active modal, zooms the view or turns it and is never its content's, nor its
window's depth, nor left to nothing. -/
@[lungo_claim "lungo.law" subject wheelRoute]
theorem small_window_takes_no_wheel (f : WheelFacts) (hp : f.pressed = false)
    (hh : f.pick = .hit) (hs : f.small = true) (hm : f.region ≠ .modalOverlay)
    (hb : f.region ≠ .background) :
    wheelRoute f = .zoomView ∨ wheelRoute f = .turnView := by
  obtain ⟨pressed, pick, region, proxy, zoom, sideways, declined, small, zoomKey⟩ := f
  simp only at hp hh hs hm hb
  subst hp hh hs
  cases region <;> cases zoom <;> cases sideways <;> cases zoomKey <;>
    simp_all [wheelRoute, backgroundWheel]

/-- With no press held, a wheel with Ctrl (a trackpad's pinch) zooms the view wherever in it the
pointer is, but over live content of a window large enough to read that has not declined it,
outside an active modal and over nothing spatial: never the page under the view. With the zoom
key it zooms the view over that content too. -/
@[lungo_claim "lungo.law" subject wheelRoute]
theorem pinch_zooms_the_view (f : WheelFacts) (hp : f.pressed = false) (hz : f.zoom = true) :
    wheelRoute f = .zoomView ↔
      (f.pick = .background ∨
        (f.pick = .hit ∧ f.region ≠ .modalOverlay ∧ f.region ≠ .background ∧
          (f.region = .content →
            f.proxy = true ∨ f.declined = true ∨ f.small = true ∨ f.zoomKey = true))) := by
  obtain ⟨pressed, pick, region, proxy, zoom, sideways, declined, small, zoomKey⟩ := f
  simp only at hp hz
  subst hp hz
  cases pick <;> cases region <;> cases proxy <;> cases sideways <;> cases declined <;>
    cases small <;> cases zoomKey <;> simp [wheelRoute, backgroundWheel]

/-- With no press held, no Ctrl and no zoom key, the view is zoomed or turned over the background
alone, and over a window too small to read outside an active modal: a sideways scroll turns it and
every other scroll zooms it. -/
@[lungo_claim "lungo.law" subject wheelRoute]
theorem background_turns_and_zooms (f : WheelFacts) (hz : f.zoom = false)
    (hk : f.zoomKey = false) :
    (wheelRoute f = .zoomView ↔
        f.pressed = false ∧ f.sideways = false ∧
          (f.pick = .background ∨
            (f.pick = .hit ∧ f.small = true ∧ f.region ≠ .modalOverlay ∧
              f.region ≠ .background))) ∧
      (wheelRoute f = .turnView ↔
        f.pressed = false ∧ f.sideways = true ∧
          (f.pick = .background ∨
            (f.pick = .hit ∧ f.small = true ∧ f.region ≠ .modalOverlay ∧
              f.region ≠ .background))) := by
  obtain ⟨pressed, pick, region, proxy, zoom, sideways, declined, small, zoomKey⟩ := f
  simp only at hz hk
  subst hz hk
  cases pressed <;> cases pick <;> cases region <;> cases proxy <;> cases sideways <;>
    cases declined <;> cases small <;> simp [wheelRoute, backgroundWheel]

/-- Only a scroll without Ctrl or the zoom key over the background, or over a window too small to
read outside an active modal, turns the view. -/
@[lungo_claim "lungo.law" subject wheelRoute]
theorem turn_view_iff (f : WheelFacts) :
    wheelRoute f = .turnView ↔
      f.pressed = false ∧ f.zoom = false ∧ f.zoomKey = false ∧ f.sideways = true ∧
        (f.pick = .background ∨
          (f.pick = .hit ∧ f.small = true ∧ f.region ≠ .modalOverlay ∧
            f.region ≠ .background)) := by
  obtain ⟨pressed, pick, region, proxy, zoom, sideways, declined, small, zoomKey⟩ := f
  cases pressed <;> cases pick <;> cases region <;> cases proxy <;> cases zoom <;>
    cases sideways <;> cases declined <;> cases small <;> cases zoomKey <;> simp [wheelRoute, backgroundWheel]

/-- An upright scroll over the background, with no press held, zooms the view's field of view
whether Ctrl or the zoom key is held or not, whatever the region the background is picked in. -/
@[lungo_claim "lungo.law" subject wheelRoute]
theorem upright_background_wheel_zooms (region : Region)
    (proxy zoom declined small zoomKey : Bool) :
    wheelRoute ⟨false, .background, region, proxy, zoom, false, declined, small, zoomKey⟩ =
      .zoomView := by
  cases zoom <;> cases zoomKey <;> simp [wheelRoute, backgroundWheel]

/-- With no press held, a wheel outside an active modal is blocked and one over nothing spatial is
ignored, whatever is held, the zoom key included, and however small the window; one over the
resize band of a window large enough to read, without Ctrl or the zoom key, is taken by nothing. -/
@[lungo_claim "lungo.law" subject wheelRoute]
theorem free_wheel_routes (proxy zoom sideways declined small zoomKey : Bool) :
    wheelRoute ⟨false, .hit, .modalOverlay, proxy, zoom, sideways, declined, small, zoomKey⟩ =
        .blocked ∧
      wheelRoute ⟨false, .none, .background, proxy, zoom, sideways, declined, small, zoomKey⟩ =
        .ignore ∧
      wheelRoute ⟨false, .hit, .resizeHandle, proxy, false, sideways, declined, false, false⟩ =
        .ignored := by
  simp [wheelRoute]

/-- With no press held, the zoom key zooms the view wherever in it the pointer is, over the
background and over every part of a window however near (its live content, a picture of it, its
title bar and the buttons on it, its frame and its resize band), a sideways scroll included,
whether content declined it and however large the window is drawn; only outside an active modal
and over nothing spatial does it not. Content is offered none of it. -/
@[lungo_claim "lungo.law" subject wheelRoute]
theorem zoom_key_zooms_the_view (f : WheelFacts) (hp : f.pressed = false) (hk : f.zoomKey = true) :
    wheelRoute f = .zoomView ↔
      (f.pick = .background ∨
        (f.pick = .hit ∧ f.region ≠ .modalOverlay ∧ f.region ≠ .background)) := by
  obtain ⟨pressed, pick, region, proxy, zoom, sideways, declined, small, zoomKey⟩ := f
  simp only at hp hk
  subst hp hk
  cases pick <;> cases region <;> cases proxy <;> cases zoom <;> cases sideways <;>
    cases declined <;> cases small <;> simp [wheelRoute]

/-- A window is too small to read exactly as decided: below `middle` when not decided before, not
drawn larger than `readable` when decided too small before, below `least` when decided readable
before. -/
@[lungo_claim "lungo.decides" subject tooSmall]
theorem too_small_iff (scale least middle readable : Float) (was : Option Bool) :
    tooSmall scale least middle readable was = true ↔
      (was = none ∧ scale < middle) ∨ (was = some true ∧ ¬scale > readable) ∨
        (was = some false ∧ scale < least) := by
  cases was with
  | none => simp [tooSmall]
  | some b => cases b <;> simp [tooSmall]

/-- A window decided before keeps its verdict while it is drawn between `least` and `readable`:
neither smaller than the one nor larger than the other. -/
@[lungo_claim "lungo.law" subject tooSmall]
theorem keeps_its_verdict_in_the_slack (scale least middle readable : Float) (was : Bool)
    (hl : ¬scale < least) (hr : ¬scale > readable) :
    tooSmall scale least middle readable (some was) = was := by
  cases was <;> simp [tooSmall, hl, hr]

/-- Drawn larger than `readable` and not below `least`, a window is never too small, whatever was
decided of it before; drawn smaller than `least` and not larger than `readable`, it always is. -/
@[lungo_claim "lungo.law" subject tooSmall]
theorem beyond_the_slack_decides (scale least middle readable : Float) (was : Bool) :
    (scale > readable → ¬scale < least → tooSmall scale least middle readable (some was) = false) ∧
      (scale < least → ¬scale > readable →
        tooSmall scale least middle readable (some was) = true) := by
  constructor <;> intro h1 h2 <;> cases was <;> simp [tooSmall, h1, h2]

/-- A tick goes on with a scroll exactly when a scroll came before it, its last tick near enough
and recent enough. -/
@[lungo_claim "lungo.decides" subject scrollGoesOn]
theorem scroll_goes_on_iff (last : Option WheelTick) (now : WheelTick) (slop rest : Float) :
    scrollGoesOn last now slop rest = true ↔
      ∃ l, last = some l ∧
        (now.x - l.x) * (now.x - l.x) + (now.y - l.y) * (now.y - l.y) ≤ slop * slop ∧
        l.time ≤ now.time ∧ now.time - l.time ≤ rest := by
  cases last with
  | none => simp [scrollGoesOn]
  | some l => simp [scrollGoesOn, and_assoc]

/-- Escape cancels every gesture whatever has focus; otherwise live content keeps its keys; a held
node is put down by Enter or Space with no modifier. -/
@[lungo_claim "lungo.law" subject keyRoute]
theorem key_routes (k : KeyFacts) :
    (k.phase = .down → k.key = "Escape" → k.gestures = true → keyRoute k = .cancelAll) ∧
      (keyRoute k = .putDown →
        k.holding = true ∧ k.modified = false ∧ (k.key = "Enter" ∨ k.key = " ") ∧ k.inContent = false) := by
  obtain ⟨phase, key, inContent, gestures, holding, modified⟩ := k
  simp only
  constructor
  · rintro rfl rfl rfl; simp [keyRoute]
  · cases phase <;> cases inContent <;> cases holding <;> cases modified <;> cases gestures <;>
      by_cases hE : key = "Escape" <;> by_cases hP : putDownKey key = true <;>
      simp_all [keyRoute] <;> simp_all [putDownKey]

/-- One node is held at a time, only an active one, and never one already in a pointer's gesture. -/
@[lungo_claim "lungo.law" subject holdGate]
theorem one_hold_at_a_time (holding viewportKnown nodeActive inGesture : Bool) :
    (holding = true → holdGate holding viewportKnown nodeActive inGesture = .alreadyHolding) ∧
      (holdGate holding viewportKnown nodeActive inGesture = .hold ↔
        holding = false ∧ viewportKnown = true ∧ nodeActive = true ∧ inGesture = false) := by
  cases holding <;> cases viewportKnown <;> cases nodeActive <;> cases inGesture <;> simp [holdGate]

end Swf.Gesture
