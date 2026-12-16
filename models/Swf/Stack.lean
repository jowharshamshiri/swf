import Lungo
import Swf.Order
import Swf.Room
import Swf.World

/-!
A stack of windows: a window, its base, and the windows resting edge to edge on it, above it and
below it, each overlapping the base across. Windows are their outlines (`Swf.World.Footprint`: a
card with its title bar, as the view draws it), so windows stacked edge to edge show no gap and no
overlap.

A window rests on another above it when its bottom edge and the other's top edge lie within the
host's `reach` of each other, short of it or over it, and its middle is above the other's; below
it, when its top edge and the other's bottom edge do, and its middle is below. Heights wrap by the
world's height (`Swf.Room.wrap`), so a stack is never cut off at the world's top or bottom: edges
are compared the short way round.

The stack is found from its base by following the windows resting on its end, upwards and then
downwards (`stackChain`): of the windows resting on the end, the one reaching farthest takes it,
the first of them on a tie; every window is taken once at most, so a stack as tall as the world
ends where it would meet itself.

A window put on a stack (`stackPlace`) stands at the base's heading, as wide as the base, at the
nearer end: directly above the topmost window, or directly below the bottommost, edge to edge,
whichever puts its middle nearer the base's middle along the stack. Above wins a tie, so on a base
with nothing stacked on it the window goes immediately above it; two ends whose distances differ by
no more than `Swf.Room.readTolerance` are a tie, since the windows' places carry rounding that
breaks an exact one (a stack of a window above its base and one as high below it).

Numbers are compared by their order keys (`Swf.Order.floatKey`), which order finite doubles as the
numbers do; the host gives finite numbers.
-/
namespace Swf.Stack

open Swf.Order (floatKey)
open Swf.Room (wrap)
open Swf.World (WorldSize Footprint clearAcross)

/-- The windows of a stack besides its base, each by its place in the windows given, from the base
outwards, and how far each end of the stack reaches past the base's edge. -/
structure StackChain where
  /-- The windows resting above the base, nearest first. -/
  above : List Nat
  /-- The windows resting below the base, nearest first. -/
  below : List Nat
  /-- How far the topmost window's top edge lies above the base's top edge, in world units. -/
  rise : Float
  /-- How far the bottommost window's bottom edge lies below the base's bottom edge, in world
  units. -/
  fall : Float
deriving Inhabited

/-- Which end of a stack a window put on it goes to. -/
inductive StackSide where
  /-- Directly above the topmost window. -/
  | above
  /-- Directly below the bottommost window. -/
  | below
deriving DecidableEq, Inhabited

/-- Where a window put on a stack stands: its outline's heading, the height of its middle and its
width, and how far its middle lies from the base's along the stack. -/
structure StackPlace where
  /-- The end it goes to. -/
  side : StackSide
  /-- Its heading round the camera, in radians: the base's. -/
  heading : Float
  /-- The height of its outline's middle, in world units, wrapped by the world's height. -/
  height : Float
  /-- Its outline's width, in world units: the base's. -/
  across : Float
  /-- How far its middle lies from the base's middle along the stack, in world units. -/
  distance : Float
deriving Inhabited

/-- A window's top edge. -/
def top (f : Footprint) : Float := f.height + f.down / 2

/-- A window's bottom edge. -/
def bottom (f : Footprint) : Float := f.height - f.down / 2

/-- `b` up from `a` in a world `w`, the short way round: negative when it lies below. -/
def upFrom (w : WorldSize) (a b : Float) : Float := wrap (b - a) w.height

/-- Whether two heights lie within `reach` of each other, the short way round. -/
def near (w : WorldSize) (reach a b : Float) : Bool :=
  decide (floatKey (upFrom w a b).abs ≤ floatKey reach)

/-- `c` rests on `e` from above: its bottom edge at `e`'s top edge within `reach`, its middle above
`e`'s. -/
def restsAbove (w : WorldSize) (reach : Float) (e c : Footprint) : Bool :=
  near w reach (top e) (bottom c) && decide (floatKey 0 < floatKey (upFrom w e.height c.height))

/-- `c` rests on `e` from below: its top edge at `e`'s bottom edge within `reach`, its middle below
`e`'s. -/
def restsBelow (w : WorldSize) (reach : Float) (e c : Footprint) : Bool :=
  near w reach (bottom e) (top c) && decide (floatKey (upFrom w e.height c.height) < floatKey 0)

/-- How far the end of a stack moves up when `c` resting above `e` becomes it: from `e`'s top edge
to `c`'s. -/
def moveUp (w : WorldSize) (e c : Footprint) : Float := upFrom w (top e) (top c)

/-- How far the end of a stack moves down when `c` resting below `e` becomes it: from `e`'s bottom
edge to `c`'s. -/
def moveDown (w : WorldSize) (e c : Footprint) : Float := upFrom w (bottom c) (bottom e)

/-- The window of `ps` that `score` rates highest, the first of them on a tie; none of none. -/
def best (score : Footprint → Float) : List (Footprint × Nat) → Option (Footprint × Nat)
  | [] => none
  | p :: ps =>
    match best score ps with
    | none => some p
    | some q => if floatKey (score p.1) < floatKey (score q.1) then some q else some p

/-- The stack followed from its end `e` among the windows `left` (each with its place in the
windows given), at most `fuel` windows: the windows taken, nearest first, how far the end moved,
and the windows left untaken. Of the windows resting on the end (`rests`), the one moving the end
farthest (`move`) takes it. -/
def climb (rests : Footprint → Footprint → Bool) (move : Footprint → Footprint → Float) :
    Nat → Footprint → List (Footprint × Nat) → List Nat × Float × List (Footprint × Nat)
  | 0, _, left => ([], 0, left)
  | fuel + 1, e, left =>
    match best (move e) (left.filter fun p => rests e p.1) with
    | none => ([], 0, left)
    | some p =>
      let rest := climb rests move fuel p.1 (left.filter fun q => q.2 != p.2)
      (p.2 :: rest.1, move e p.1 + rest.2.1, rest.2.2)

/-- The stack on `base` among `others` (the windows besides the base) in a world `w`, its windows
resting on each other within `reach`: the windows overlapping the base across, followed upwards
from it, then downwards from it among those left. -/
def stackChain (w : WorldSize) (reach : Float) (base : Footprint) (others : List Footprint) :
    StackChain :=
  let beside := others.zipIdx.filter fun p => !clearAcross w base p.1
  let up := climb (restsAbove w reach) (moveUp w) others.length base beside
  let down := climb (restsBelow w reach) (moveDown w) others.length base up.2.2
  { above := up.1, below := down.1, rise := up.2.1, fall := down.2.1 }

/-- How far the middle of a window whose outline is `down` high lies from the base's middle when it
goes above the stack `c` on `base`. -/
def reachUp (base : Footprint) (c : StackChain) (down : Float) : Float :=
  base.down / 2 + c.rise + down / 2

/-- How far the middle of a window whose outline is `down` high lies from the base's middle when it
goes below the stack `c` on `base`. -/
def reachDown (base : Footprint) (c : StackChain) (down : Float) : Float :=
  base.down / 2 + c.fall + down / 2

/-- Whether a window whose outline is `down` high goes above the stack `c` on `base`: when its
middle would be no farther from the base's there than below, or farther by no more than
`Swf.Room.readTolerance`, the rounding a window's place carries, so ends as far are a tie. -/
def takesAbove (base : Footprint) (c : StackChain) (down : Float) : Bool :=
  decide (floatKey (reachUp base c down) ≤ floatKey (reachDown base c down)) ||
    decide (floatKey (reachUp base c down - reachDown base c down) ≤
      floatKey Swf.Room.readTolerance)

/-- Where a window whose outline is `down` high goes on the stack `c` on `base` in a world `w`: at
the base's heading and width, edge to edge above the topmost window or below the bottommost,
whichever end puts its middle nearer the base's, above on a tie (`takesAbove`). -/
def placeOn (w : WorldSize) (base : Footprint) (c : StackChain) (down : Float) : StackPlace :=
  if takesAbove base c down then
    { side := .above, heading := base.heading, across := base.across,
      height := wrap (base.height + reachUp base c down) w.height,
      distance := reachUp base c down }
  else
    { side := .below, heading := base.heading, across := base.across,
      height := wrap (base.height - reachDown base c down) w.height,
      distance := reachDown base c down }

/-- Where a window whose outline is `down` high goes on the stack on `base` among `others` in a
world `w`, its windows resting on each other within `reach` (`stackChain`, `placeOn`). -/
def stackPlace (w : WorldSize) (reach : Float) (base : Footprint) (others : List Footprint)
    (down : Float) : StackPlace :=
  placeOn w base (stackChain w reach base others) down

/-! ## Claims -/

theorem best_mem (score : Footprint → Float) :
    ∀ (ps : List (Footprint × Nat)) (p : Footprint × Nat), best score ps = some p → p ∈ ps
  | [], _, h => by simp [best] at h
  | q :: qs, p, h => by
    unfold best at h
    cases hb : best score qs with
    | none =>
      rw [hb] at h
      simp at h
      exact h ▸ List.mem_cons_self
    | some r =>
      rw [hb] at h
      simp only at h
      split at h
      · simp at h
        exact List.mem_cons_of_mem _ (h ▸ best_mem score qs r hb)
      · simp at h
        exact h ▸ List.mem_cons_self

/-- What a climb takes and leaves it takes from the windows it was given. -/
theorem climb_from (rests : Footprint → Footprint → Bool) (move : Footprint → Footprint → Float) :
    ∀ (fuel : Nat) (e : Footprint) (left : List (Footprint × Nat)),
      (∀ i ∈ (climb rests move fuel e left).1, ∃ p ∈ left, p.2 = i) ∧
        (∀ q ∈ (climb rests move fuel e left).2.2, q ∈ left)
  | 0, _, left => by simp [climb]
  | fuel + 1, e, left => by
    unfold climb
    cases hb : best (move e) (left.filter fun p => rests e p.1) with
    | none => simp
    | some p =>
      simp only
      have hp : p ∈ left := (List.mem_filter.mp (best_mem _ _ p hb)).1
      have ih := climb_from rests move fuel p.1 (left.filter fun q => q.2 != p.2)
      constructor
      · intro i hi
        cases hi with
        | head => exact ⟨p, hp, rfl⟩
        | tail _ hi =>
          obtain ⟨q, hq, rfl⟩ := ih.1 i hi
          exact ⟨q, (List.mem_filter.mp hq).1, rfl⟩
      · intro q hq
        exact (List.mem_filter.mp (ih.2 q hq)).1

/-- A climb takes a window it was given once at most: the windows it takes are distinct, and none
is left after it, when the windows given are by distinct places. -/
theorem climb_distinct (rests : Footprint → Footprint → Bool)
    (move : Footprint → Footprint → Float) :
    ∀ (fuel : Nat) (e : Footprint) (left : List (Footprint × Nat)),
      (climb rests move fuel e left).1.Nodup ∧
        (∀ i ∈ (climb rests move fuel e left).1, ∀ q ∈ (climb rests move fuel e left).2.2, q.2 ≠ i)
  | 0, _, left => by simp [climb]
  | fuel + 1, e, left => by
    unfold climb
    cases hb : best (move e) (left.filter fun p => rests e p.1) with
    | none => simp
    | some p =>
      simp only
      have ih := climb_distinct rests move fuel p.1 (left.filter fun q => q.2 != p.2)
      have from_ := climb_from rests move fuel p.1 (left.filter fun q => q.2 != p.2)
      constructor
      · refine List.nodup_cons.mpr ⟨?_, ih.1⟩
        intro hin
        obtain ⟨q, hq, hqi⟩ := from_.1 p.2 hin
        have := (List.mem_filter.mp hq).2
        simp [hqi] at this
      · intro i hi q hq
        cases hi with
        | head =>
          have := (List.mem_filter.mp (from_.2 q hq)).2
          simpa using this
        | tail _ hi => exact ih.2 i hi q hq

theorem zipIdx_place (others : List Footprint) (p : Footprint × Nat) (h : p ∈ others.zipIdx) :
    others[p.2]? = some p.1 := by
  have := List.mem_zipIdx_iff_getElem?.mp h
  simpa using this

/-- Every window of a stack is one of the windows given, and overlaps the base across. -/
@[lungo_claim "lungo.law" subject stackChain]
theorem chain_overlaps_the_base (w : WorldSize) (reach : Float) (base : Footprint)
    (others : List Footprint) (i : Nat)
    (h : i ∈ (stackChain w reach base others).above ∨ i ∈ (stackChain w reach base others).below) :
    ∃ f, others[i]? = some f ∧ clearAcross w base f = false := by
  simp only [stackChain] at h
  let beside := others.zipIdx.filter fun p => !clearAcross w base p.1
  have up := climb_from (restsAbove w reach) (moveUp w) others.length base beside
  have down := climb_from (restsBelow w reach) (moveDown w) others.length base
    (climb (restsAbove w reach) (moveUp w) others.length base beside).2.2
  have fromBeside : ∃ p ∈ beside, p.2 = i := by
    cases h with
    | inl h => exact up.1 i h
    | inr h =>
      obtain ⟨p, hp, hpi⟩ := down.1 i h
      exact ⟨p, up.2 p hp, hpi⟩
  obtain ⟨p, hp, rfl⟩ := fromBeside
  have hm := List.mem_filter.mp hp
  refine ⟨p.1, zipIdx_place others p hm.1, ?_⟩
  simpa using hm.2

/-- No window is in a stack twice: above and below, each is taken once at most. -/
@[lungo_claim "lungo.law" subject stackChain]
theorem chain_takes_each_window_once (w : WorldSize) (reach : Float) (base : Footprint)
    (others : List Footprint) :
    (stackChain w reach base others).above.Nodup ∧ (stackChain w reach base others).below.Nodup ∧
      ∀ i ∈ (stackChain w reach base others).above, i ∉ (stackChain w reach base others).below := by
  simp only [stackChain]
  let beside := others.zipIdx.filter fun p => !clearAcross w base p.1
  have up := climb_distinct (restsAbove w reach) (moveUp w) others.length base beside
  let left := (climb (restsAbove w reach) (moveUp w) others.length base beside).2.2
  have down := climb_distinct (restsBelow w reach) (moveDown w) others.length base left
  have downFrom := climb_from (restsBelow w reach) (moveDown w) others.length base left
  refine ⟨up.1, down.1, ?_⟩
  intro i hi hin
  obtain ⟨q, hq, hqi⟩ := downFrom.1 i hin
  exact up.2 i hi q hq hqi

/-- A base with nothing stacked on it reaches no farther than its own edges. -/
@[lungo_claim "lungo.law" subject stackChain]
theorem lone_base_has_no_stack (w : WorldSize) (reach : Float) (base : Footprint) :
    stackChain w reach base [] = { above := [], below := [], rise := 0, fall := 0 } := by
  simp [stackChain, climb]

/-- A window put on a stack stands at the base's heading and is as wide as the base. -/
@[lungo_claim "lungo.law" subject stackPlace]
theorem placed_in_the_base's_column (w : WorldSize) (reach : Float) (base : Footprint)
    (others : List Footprint) (down : Float) :
    (stackPlace w reach base others down).heading = base.heading ∧
      (stackPlace w reach base others down).across = base.across := by
  simp only [stackPlace, placeOn]
  split <;> exact ⟨rfl, rfl⟩

/-- A window put on a stack goes to the nearer end: above when its middle is no farther from the
base's there, or farther by no more than the rounding a place carries, below only when that end
is nearer by more; its distance is the one from that end. -/
@[lungo_claim "lungo.law" subject stackPlace]
theorem placed_at_the_nearer_end (w : WorldSize) (reach : Float) (base : Footprint)
    (others : List Footprint) (down : Float) :
    ((stackPlace w reach base others down).side = .above ↔
        takesAbove base (stackChain w reach base others) down = true) ∧
      (stackPlace w reach base others down).distance =
        (if takesAbove base (stackChain w reach base others) down then
          reachUp base (stackChain w reach base others) down
         else reachDown base (stackChain w reach base others) down) := by
  unfold stackPlace placeOn
  by_cases h : takesAbove base (stackChain w reach base others) down = true
  · simp [h]
  · simp [h]

/-- A window goes above whenever its middle is no farther from the base's there than below. -/
@[lungo_claim "lungo.law" subject stackPlace]
theorem no_farther_end_above (w : WorldSize) (reach : Float) (base : Footprint)
    (others : List Footprint) (down : Float)
    (h : floatKey (reachUp base (stackChain w reach base others) down) ≤
      floatKey (reachDown base (stackChain w reach base others) down)) :
    (stackPlace w reach base others down).side = .above := by
  simp [stackPlace, placeOn, takesAbove, h]

/-- A window put above a stack stands edge to edge on its topmost window: its middle half its own
height above the stack's top edge; one put below, edge to edge under its bottommost. -/
@[lungo_claim "lungo.law" subject stackPlace]
theorem placed_edge_to_edge (w : WorldSize) (reach : Float) (base : Footprint)
    (others : List Footprint) (down : Float) :
    ((stackPlace w reach base others down).side = .above →
        (stackPlace w reach base others down).height =
          wrap (base.height + (base.down / 2 + (stackChain w reach base others).rise + down / 2))
            w.height) ∧
      ((stackPlace w reach base others down).side = .below →
        (stackPlace w reach base others down).height =
          wrap (base.height - (base.down / 2 + (stackChain w reach base others).fall + down / 2))
            w.height) := by
  unfold stackPlace placeOn
  by_cases h : takesAbove base (stackChain w reach base others) down = true
  · simp [h, reachUp]
  · simp [h, reachDown]

/-- On a base with nothing stacked on it, a window goes immediately above it: both ends are as far,
and the tie goes above. -/
@[lungo_claim "lungo.law" subject stackPlace]
theorem lone_base_takes_it_above (w : WorldSize) (reach : Float) (base : Footprint) (down : Float) :
    (stackPlace w reach base [] down).side = .above := by
  simp [stackPlace, placeOn, takesAbove, lone_base_has_no_stack, reachUp, reachDown]

end Swf.Stack
