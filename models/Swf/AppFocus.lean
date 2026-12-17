import Lungo

/-!
Focus: one window maximized over the whole view, the room behind it left exactly as it was.

While a window is in focus, next and previous move the focus to another window at the same
distance from the camera, so a reader who focused one of a kind of window (a host gives each kind a
distance) goes through every window of that kind and no other. The windows at a distance are taken
in the panorama's order round the camera, from its left to its right, the higher first where two
stand at one heading, then by ID, and the round wraps: past the last comes the first. The caller
measures each window's distance, heading and height and gives them here as whole numbers, so the
order is exact.

A double press on a window's title bar focuses it, and on the window in focus leaves the focus, as
a second double press on a title bar undoes the first on every desktop.
-/
namespace Swf.AppFocus

/-- A window as focus steps among windows: its ID, the distance it stands at (its tier: windows at
one tier are a round), and where it stands round the camera and up, each a whole number of the
caller's units. -/
structure Seat where
  /-- The window's ID. -/
  id : String
  /-- Its distance from the camera, as the caller measures tiers: equal for windows of one round. -/
  tier : Int
  /-- Its heading round the camera, larger to the right as the panorama shows it. -/
  heading : Int
  /-- Its height above the camera, larger higher. -/
  rise : Int
deriving DecidableEq, Repr

/-- Which way focus steps. -/
inductive FocusDirection where
  /-- To the next window of the round: the one to the right, past the last the first. -/
  | next
  /-- To the previous one: the one to the left, before the first the last. -/
  | previous
deriving DecidableEq, Repr

/-- Whether seat `a` comes before seat `b` in the panorama's order: left of it, or at its heading
and higher, or as high and before it by ID. -/
def before (a b : Seat) : Bool :=
  decide (a.heading < b.heading) ||
    (decide (a.heading = b.heading) &&
      (decide (b.rise < a.rise) || (decide (a.rise = b.rise) && decide (a.id ≤ b.id))))

/-- The round of window `window`: the IDs of every seat at its tier, its own included, in the
panorama's order. Empty when the window has no seat. -/
def focusRound (seats : List Seat) (window : String) : List String :=
  match seats.find? (·.id == window) with
  | none => []
  | some w => ((seats.filter (·.tier == w.tier)).mergeSort before).map (·.id)

/-- The window `direction` of `window` in its round, wrapping at either end: none when the window
has no seat. A window alone at its distance is its own next and previous. -/
def focusStep (seats : List Seat) (window : String) (direction : FocusDirection) : Option String :=
  let r := focusRound seats window
  match r.findIdx? (· == window) with
  | none => none
  | some i =>
    let n := r.length
    match direction with
    | .next => r[(i + 1) % n]?
    | .previous => r[(i + n - 1) % n]?

/-! ## Invariants of the round -/

/-- A window without a seat has no round, and focus does not step from it. -/
@[lungo_claim "lungo.law" subject focusStep]
theorem unseated_none (seats : List Seat) (window : String) (d : FocusDirection)
    (h : seats.find? (·.id == window) = none) : focusStep seats window d = none := by
  simp [focusStep, focusRound, h]

/-- Every window of a round stands at the tier of the window whose round it is. -/
@[lungo_claim "lungo.law" subject focusRound]
theorem round_same_tier (seats : List Seat) (window v : String) (hv : v ∈ focusRound seats window) :
    ∃ w s, seats.find? (·.id == window) = some w ∧ s ∈ seats ∧ s.id = v ∧ s.tier = w.tier := by
  unfold focusRound at hv
  cases hw : seats.find? (·.id == window) with
  | none => simp [hw] at hv
  | some w =>
    simp only [hw] at hv
    obtain ⟨s, hs, rfl⟩ := List.mem_map.mp hv
    have hs' := (List.mergeSort_perm _ _).mem_iff.mp hs
    obtain ⟨hin, htier⟩ := List.mem_filter.mp hs'
    exact ⟨w, s, rfl, hin, rfl, by simpa using htier⟩

/-- Focus steps only within the round: to a window at the same distance. -/
@[lungo_claim "lungo.law" subject focusStep]
theorem step_in_round (seats : List Seat) (window v : String) (d : FocusDirection)
    (h : focusStep seats window d = some v) : v ∈ focusRound seats window := by
  unfold focusStep at h
  cases hi : (focusRound seats window).findIdx? (· == window) with
  | none => simp [hi] at h
  | some i =>
    simp only [hi] at h
    cases d <;> simp only at h <;> exact List.mem_of_getElem? h

/-- Past the last window of a round, next is the first. -/
@[lungo_claim "lungo.law" subject focusStep]
theorem next_wraps (seats : List Seat) (window : String)
    (h : (focusRound seats window).findIdx? (· == window) = some ((focusRound seats window).length - 1)) :
    focusStep seats window .next = (focusRound seats window).head? := by
  have hpos : 0 < (focusRound seats window).length := by
    obtain ⟨hlt, _⟩ := List.findIdx?_eq_some_iff_getElem.mp h
    omega
  simp only [focusStep, h]
  rw [Nat.sub_add_cancel hpos, Nat.mod_self]
  cases hr : focusRound seats window with
  | nil => simp [hr] at hpos
  | cons a t => simp

/-- Before the first window of a round, previous is the last. -/
@[lungo_claim "lungo.law" subject focusStep]
theorem previous_wraps (seats : List Seat) (window : String)
    (h : (focusRound seats window).findIdx? (· == window) = some 0) :
    focusStep seats window .previous = (focusRound seats window).getLast? := by
  have hpos : 0 < (focusRound seats window).length := by
    obtain ⟨hlt, _⟩ := List.findIdx?_eq_some_iff_getElem.mp h
    omega
  simp only [focusStep, h, Nat.zero_add]
  rw [Nat.mod_eq_of_lt (by omega), List.getLast?_eq_getElem?]

/-! ## A double press on a window -/

/-- What a double press on a window does. -/
inductive DoublePress where
  /-- Focus the window: maximize it, or move the focus to it. -/
  | focus (window : String)
  /-- Leave the focus: the room shown again as it was. -/
  | leave
deriving DecidableEq, Repr

/-- What a double press on `window` does while `focused` is the window in focus, if any: on the
window in focus it leaves the focus; on any other window it focuses it. -/
def doublePress (focused : Option String) (window : String) : DoublePress :=
  if focused = some window then .leave else .focus window

/-- A double press leaves the focus exactly when it is on the window in focus. -/
@[lungo_claim "lungo.law" subject doublePress]
theorem leaves_iff_focused (focused : Option String) (window : String) :
    doublePress focused window = .leave ↔ focused = some window := by
  unfold doublePress
  split <;> simp_all

/-- Otherwise it focuses the window pressed, and no other. -/
@[lungo_claim "lungo.law" subject doublePress]
theorem focuses_the_pressed (focused : Option String) (window other : String) :
    doublePress focused window = .focus other → other = window := by
  unfold doublePress
  split <;> simp_all

end Swf.AppFocus
