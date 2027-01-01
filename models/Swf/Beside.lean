import Lungo
import Swf.Wall

/-!
A place beside a window: where a window goes that belongs to another standing in the room, next to
it, covering nothing and covered by nothing.

It is looked for in eight directions from the window, each in this order: to its right, its left,
below it and above it; then to the right and the left of what lies right below it, and of what lies
right above it. To the right and the left the two line up at their tops, below and above at their
left edges, so their title bars, or their sides, lie on one line. Along each direction it is the
first place clear of every window (`Swf.Wall.firstUp`): against the window itself, or past one that
stands in the way. Of the eight the one the fewest window-places out is taken, the first in order
on a tie (`besidePlace`): so a window goes next to what it belongs to whenever any side is free, and
otherwise one place farther out, its right side first.

The host gives every window's outline with the room it wants kept free round it, so windows stand
that far apart, and the window's own outline besides, which the new one lines up with. The wall has
no end, so there is always a place.
-/
namespace Swf.Beside

open Swf.Wall (WallRect clearOfAll firstUp firstUp_spec always_first_up overturned transposed
  clear_overturned clear_transposed overturned_twice transposed_twice clear_map)

/-- A direction from a window. -/
inductive Toward where
  /-- To its right. -/
  | right
  /-- To its left. -/
  | left
  /-- Below it. -/
  | below
  /-- Above it. -/
  | above
deriving DecidableEq, Inhabited

/-- Where a window put beside another stands. -/
structure BesidePlace where
  /-- The direction it lies in. -/
  toward : Toward
  /-- How far out it lies, in windows of its size begun: 0 against the window. -/
  out : Nat
  /-- Its outline there. -/
  outline : WallRect
deriving DecidableEq, Inhabited

/-- The wall turned so that `toward` is up. -/
def turnUp : Toward → WallRect → WallRect
  | .right, a => transposed a
  | .left, a => overturned (transposed a)
  | .below, a => overturned a
  | .above, a => a

/-- The wall turned back from `turnUp`. -/
def turnBack : Toward → WallRect → WallRect
  | .right, a => transposed a
  | .left, a => transposed (overturned a)
  | .below, a => overturned a
  | .above, a => a

/-- The first free place in direction `toward` from `near`, the window with its room, among
`windows`, on the line starting at `line` across the direction: a window `wide` across it and `long`
along it. -/
def along (slack : Int) (near : WallRect) (windows : List WallRect) (toward : Toward) (line : Int)
    (wide long : Nat) : Option BesidePlace :=
  let start := (turnUp toward near).top
  (firstUp slack start (windows.map (turnUp toward)) line wide long).map fun p =>
    { toward := toward, out := ((p.bottom - start).toNat + long - 1) / long,
      outline := turnBack toward p }

/-- The places the eight directions give, in order. -/
def places (slack : Int) (base near : WallRect) (windows : List WallRect) (across down : Nat) :
    List BesidePlace :=
  [ along slack near windows .right (base.top - down) down across,
    along slack near windows .left (base.top - down) down across,
    along slack near windows .below base.left across down,
    along slack near windows .above base.left across down,
    along slack near windows .right (near.bottom - down) down across,
    along slack near windows .left (near.bottom - down) down across,
    along slack near windows .right near.top down across,
    along slack near windows .left near.top down across ].filterMap id

/-- The fewer places out of two, the first on a tie. -/
def fewer (p q : BesidePlace) : BesidePlace := if q.out < p.out then q else p

/-- Where a window `across` wide and `down` high goes beside the window `base`, whose outline with
the room round it is `near`, among `others`, each with the room round it. -/
def besidePlace (slack : Int) (base near : WallRect) (others : List WallRect)
    (across down : Nat) : Option BesidePlace :=
  match places slack base near (near :: others) across down with
  | [] => none
  | p :: ps => some (ps.foldl fewer p)

/-! ## Claims -/

theorem turn_keeps_clear (slack : Int) (t : Toward) (a b : WallRect) :
    Swf.Wall.clearOf slack (turnUp t a) (turnUp t b) = Swf.Wall.clearOf slack a b := by
  cases t
  · exact clear_transposed slack a b
  · show Swf.Wall.clearOf slack (overturned _) (overturned _) = _
    rw [clear_overturned, clear_transposed]
  · exact clear_overturned slack a b
  · rfl

theorem turned_back (t : Toward) (a : WallRect) : turnUp t (turnBack t a) = a := by
  cases t
  · rfl
  · show overturned (transposed (transposed (overturned a))) = a
    rw [transposed_twice, overturned_twice]
  · exact overturned_twice a
  · rfl

theorem along_clear (slack : Int) (near : WallRect) (windows : List WallRect) (toward : Toward)
    (line : Int) (wide long : Nat) (p : BesidePlace)
    (h : along slack near windows toward line wide long = some p) :
    clearOfAll slack windows p.outline = true := by
  obtain ⟨q, hq, rfl⟩ := Option.map_eq_some_iff.mp h
  have free := (firstUp_spec _ _ _ _ _ _ _ hq).2.2.1
  rw [← turned_back toward q, clear_map slack _ (turn_keeps_clear slack toward)] at free
  exact free

theorem foldl_fewer (ps : List BesidePlace) : ∀ p,
    ps.foldl fewer p ∈ p :: ps ∧ ∀ q ∈ p :: ps, (ps.foldl fewer p).out ≤ q.out := by
  induction ps with
  | nil => intro p; exact ⟨List.mem_cons_self, fun q h => by cases List.mem_singleton.mp h; exact Nat.le_refl _⟩
  | cons x xs ih =>
    intro p
    simp only [List.foldl_cons]
    obtain ⟨a, b⟩ := ih (fewer p x)
    have step : (fewer p x = p ∨ fewer p x = x) ∧ (fewer p x).out ≤ p.out ∧
        (fewer p x).out ≤ x.out := by
      unfold fewer; split
      · exact ⟨.inr rfl, by omega, by omega⟩
      · exact ⟨.inl rfl, by omega, by omega⟩
    have first := b _ List.mem_cons_self
    refine ⟨?_, ?_⟩
    · cases List.mem_cons.mp a with
      | inl e =>
        rw [e]
        cases step.1 with
        | inl h => rw [h]; exact List.mem_cons_self
        | inr h => rw [h]; exact List.mem_cons_of_mem _ List.mem_cons_self
      | inr t => exact List.mem_cons_of_mem _ (List.mem_cons_of_mem _ t)
    · intro q hq
      cases List.mem_cons.mp hq with
      | inl e => subst e; omega
      | inr t =>
        cases List.mem_cons.mp t with
        | inl e => subst e; omega
        | inr u => exact b q (List.mem_cons_of_mem _ u)

theorem placed_among (slack : Int) (base near : WallRect) (others : List WallRect)
    (across down : Nat) (p : BesidePlace)
    (h : besidePlace slack base near others across down = some p) :
    p ∈ places slack base near (near :: others) across down ∧
      ∀ q ∈ places slack base near (near :: others) across down, p.out ≤ q.out := by
  unfold besidePlace at h
  split at h
  · cases h
  · rename_i v vs e
    have hp := Option.some.inj h
    have m := foldl_fewer vs v
    rw [hp] at m
    rw [e]
    exact m

/-- A window put beside another stands clear of it and of every other window, each with the room
round it. -/
@[lungo_claim "lungo.law" subject besidePlace]
theorem beside_clear (slack : Int) (base near : WallRect) (others : List WallRect)
    (across down : Nat) (p : BesidePlace)
    (h : besidePlace slack base near others across down = some p) :
    clearOfAll slack (near :: others) p.outline = true := by
  have m := (placed_among slack base near others across down p h).1
  unfold places at m
  obtain ⟨o, ho, e⟩ := List.mem_filterMap.mp m
  simp only [id_eq] at e
  subst e
  simp only [List.mem_cons, List.not_mem_nil, or_false] at ho
  rcases ho with h | h | h | h | h | h | h | h
  all_goals exact along_clear _ _ _ _ _ _ _ p h.symm

/-- It is the fewest places out of the eight directions: against the window whenever one of them is
free there. -/
@[lungo_claim "lungo.law" subject besidePlace]
theorem beside_nearest (slack : Int) (base near : WallRect) (others : List WallRect)
    (across down : Nat) (p : BesidePlace)
    (h : besidePlace slack base near others across down = some p) :
    ∀ q ∈ places slack base near (near :: others) across down, p.out ≤ q.out :=
  (placed_among slack base near others across down p h).2

/-- There is always a place beside a window. -/
@[lungo_claim "lungo.law" subject besidePlace]
theorem beside_always (slack : Int) (hs : 0 ≤ slack) (base near : WallRect)
    (others : List WallRect) (across down : Nat) :
    (besidePlace slack base near others across down).isSome = true := by
  have some' := always_first_up slack hs (turnUp .right near).top
    ((near :: others).map (turnUp .right)) (base.top - down) down across
  have first : ∃ q, along slack near (near :: others) .right (base.top - down) down across =
      some q := by
    unfold along
    obtain ⟨q, hq⟩ := Option.isSome_iff_exists.mp some'
    exact ⟨_, Option.map_eq_some_iff.mpr ⟨q, hq, rfl⟩⟩
  obtain ⟨q, hq⟩ := first
  have m : q ∈ places slack base near (near :: others) across down := by
    unfold places
    exact List.mem_filterMap.mpr ⟨some q, by rw [hq]; exact List.mem_cons_self, rfl⟩
  unfold besidePlace
  split
  · rename_i e; rw [e] at m; cases m
  · rfl

end Swf.Beside
