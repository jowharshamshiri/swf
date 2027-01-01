import Lungo
import Swf.Order
import Swf.Room

/-!
The world's size: how much room its windows have, a turn across and its height down, both in world
units, the units a window's own size is given in. The view draws a world unit the same number of
pixels across and down at any one zoom, so a window's outline keeps its size whatever the world's.

The world goes round both ways. Opposite its middle it has a seam, one line across and one down,
where nothing stands: cut open there it is a wall, and a window's place is how far it stands from
the wall's middle. A change of the world's size lets room in at the seam or takes it out there, and
leaves every window where it stands on the wall, so the windows neither spread apart nor gather.

The size follows the windows (`fitAxis`), along each axis alone: what they span on the wall, from
the first edge of any to the last, and a gap, brought up to a whole step; or the host's least, when
it holds them. The wall's middle moves to the middle of what they span, so the room to spare lies
evenly at both its ends. Before the world grows, the seam is moved to another line, past the edge of
a window, where the windows span so little that the world's size holds them: a window carried across
the seam makes no room that is not needed.

The fit is decided in whole ticks, a small part of a world unit the host chooses, so its claims are
about exact numbers: two windows clear of each other before the fit are clear after it, the gap is
free, and no smaller whole size would do.

Elsewhere numbers are compared by their order keys (`Swf.Order.floatKey`), which order finite
doubles as the numbers do.
-/
namespace Swf.World

open Swf.Order (floatKey)
open Swf.Room (turn wrap wrapHeading wrapped)

/-- The world's size, in world units. -/
structure WorldSize where
  /-- How far a whole turn spans across, in world units. -/
  width : Float
  /-- The world's height, in world units: heights wrap by it. -/
  height : Float
deriving Inhabited

/-- A window as the world's size sees it: where it stands, and the room its outline (its card with
its title bar) takes along each axis, as the view draws it, in world units. -/
structure Footprint where
  /-- Its heading round the camera, in radians. -/
  heading : Float
  /-- Its height in the world, in world units. -/
  height : Float
  /-- Its outline's width, in world units. -/
  across : Float
  /-- Its outline's height, in world units. -/
  down : Float
deriving Inhabited

/-- The share of a turn two windows' headings lie apart, the short way round: 0 to a half. -/
def shareAcross (a b : Footprint) : Float := (wrapHeading (a.heading - b.heading)).abs / turn

/-- How far apart two windows stand across a world `w`, the short way round, in world units. -/
def apartAcross (w : WorldSize) (a b : Footprint) : Float := shareAcross a b * w.width

/-- How far apart two windows stand up and down a world `w`, the short way round, in world units. -/
def apartDown (w : WorldSize) (a b : Footprint) : Float := (wrap (a.height - b.height) w.height).abs

/-- Two windows' outlines are clear of each other across: as far apart as half their two widths, or
farther. -/
def clearAcross (w : WorldSize) (a b : Footprint) : Bool :=
  decide (floatKey ((a.across + b.across) / 2) ≤ floatKey (apartAcross w a b))

/-- Two windows' outlines are clear of each other up and down: as far apart as half their two
heights, or farther. -/
def clearDown (w : WorldSize) (a b : Footprint) : Bool :=
  decide (floatKey ((a.down + b.down) / 2) ≤ floatKey (apartDown w a b))

/-- Two windows' outlines overlap: clear of each other along neither axis. -/
def overlap (w : WorldSize) (a b : Footprint) : Bool := !clearAcross w a b && !clearDown w a b

/-! ## The fit -/

/-- A window along one axis of the wall, in ticks: how far its middle lies from the wall's middle,
and half its outline. -/
structure WallSpan where
  /-- How far its middle lies from the wall's middle: negative to the west, or down. -/
  middle : Int
  /-- Half its outline's width, or height: never negative. -/
  half : Int
deriving DecidableEq, Inhabited

/-- What a world is fitted by along one axis, in ticks. -/
structure FitRule where
  /-- The least size the host allows. -/
  least : Int
  /-- The room left free at the seam. -/
  gap : Int
  /-- The step a size larger than the least comes in: it is a whole number of them. -/
  step : Int
deriving Inhabited

/-- A world's size along one axis, and where its middle goes. -/
structure AxisFit where
  /-- The size: the least, or a whole number of steps. -/
  size : Int
  /-- How far the wall's middle moves from where it was. -/
  middle : Int
  /-- The seam stays where it was: the wall is cut open there. -/
  kept : Bool
deriving DecidableEq, Inhabited

/-- How far round a world `size` long `v` lies from `cut`, going up from it: 0 up to `size`. -/
def fromCut (size cut v : Int) : Int := (v - cut) % size

/-- The first edge of any of `ws`, each `fromCut` of the cut; `m` when none is before it. -/
def firstEdge (size cut : Int) (ws : List WallSpan) (m : Int) : Int :=
  ws.foldl (fun m w => min m (fromCut size cut w.middle - w.half)) m

/-- The last edge of any of `ws`, each `fromCut` of the cut; `m` when none is past it. -/
def lastEdge (size cut : Int) (ws : List WallSpan) (m : Int) : Int :=
  ws.foldl (fun m w => max m (fromCut size cut w.middle + w.half)) m

/-- What windows take on the wall cut open at a line: where they start and end, from the cut. -/
structure WallReach where
  /-- Their first edge. -/
  first : Int
  /-- Their last edge. -/
  last : Int
deriving Inhabited

/-- What `w` and `ws` take on the wall of a world `size` long cut open at `cut`. -/
def reach (size cut : Int) (w : WallSpan) (ws : List WallSpan) : WallReach :=
  { first := firstEdge size cut ws (fromCut size cut w.middle - w.half),
    last := lastEdge size cut ws (fromCut size cut w.middle + w.half) }

/-- How much a wall holding what reaches so far needs: its length and the gap. -/
def needs (gap : Int) (r : WallReach) : Int := r.last - r.first + gap

/-- `v` brought up to a whole number of `step`s. -/
def wholeSteps (step v : Int) : Int := (v + step - 1) / step * step

/-- The cut among `cuts` at which `w` and `ws` need the least, the first of them on a tie, when
they need less there than at `best`; `best` otherwise. -/
def betterCut (size gap : Int) (w : WallSpan) (ws : List WallSpan) (best : Int)
    (cuts : List Int) : Int :=
  cuts.foldl
    (fun b c =>
      if needs gap (reach size c w ws) < needs gap (reach size b w ws) then c else b) best

/-- Where the wall is cut open: at the seam, opposite its middle, while the world's size holds the
windows there; else past the edge of the window where they need the least, if the size holds them
there; else at the seam, where the world then grows. -/
def cutFor (size gap : Int) (w : WallSpan) (ws : List WallSpan) : Int :=
  let seam := -(size / 2)
  let other := betterCut size gap w ws seam ((w :: ws).map fun o => o.middle + o.half)
  if needs gap (reach size seam w ws) ≤ size then seam
  else if needs gap (reach size other w ws) ≤ size then other
  else seam

/-- The size a wall takes that holds what reaches so far, by `rule`: the least when it does, else
what it needs brought up to a whole step. -/
def sizeOf (rule : FitRule) (r : WallReach) : Int :=
  if needs rule.gap r ≤ rule.least then rule.least else wholeSteps rule.step (needs rule.gap r)

/-- The size and the middle a world now `size` long takes along one axis to hold `windows`, by
`rule`. With no window it takes the least, its middle where it is. -/
def fitAxis (rule : FitRule) (size : Int) (windows : List WallSpan) : AxisFit :=
  match windows with
  | [] => { size := rule.least, middle := 0, kept := true }
  | w :: ws =>
    let cut := cutFor size rule.gap w ws
    let r := reach size cut w ws
    { size := sizeOf rule r, middle := cut + (r.first + r.last) / 2, kept := cut = -(size / 2) }

/-- How far apart two places lie round a world `size` long, the short way. -/
def roundApart (size a b : Int) : Int := min ((a - b) % size) ((b - a) % size)

/-! ## Claims -/

theorem foldl_min_le (f : WallSpan → Int) (ws : List WallSpan) :
    ∀ m, ws.foldl (fun m w => min m (f w)) m ≤ m ∧
      ∀ w ∈ ws, ws.foldl (fun m w => min m (f w)) m ≤ f w := by
  induction ws with
  | nil => intro m; exact ⟨Int.le_refl _, fun _ h => by cases h⟩
  | cons x xs ih =>
    intro m
    obtain ⟨h1, h2⟩ := ih (min m (f x))
    refine ⟨by simp only [List.foldl_cons]; omega, ?_⟩
    intro w hw
    simp only [List.foldl_cons]
    cases List.mem_cons.mp hw with
    | inl e => subst e; omega
    | inr h => exact h2 w h

theorem foldl_max_ge (f : WallSpan → Int) (ws : List WallSpan) :
    ∀ m, m ≤ ws.foldl (fun m w => max m (f w)) m ∧
      ∀ w ∈ ws, f w ≤ ws.foldl (fun m w => max m (f w)) m := by
  induction ws with
  | nil => intro m; exact ⟨Int.le_refl _, fun _ h => by cases h⟩
  | cons x xs ih =>
    intro m
    obtain ⟨h1, h2⟩ := ih (max m (f x))
    refine ⟨by simp only [List.foldl_cons]; omega, ?_⟩
    intro w hw
    simp only [List.foldl_cons]
    cases List.mem_cons.mp hw with
    | inl e => subst e; omega
    | inr h => exact h2 w h

theorem reach_holds (size cut : Int) (w : WallSpan) (ws : List WallSpan) (o : WallSpan)
    (ho : o ∈ w :: ws) :
    (reach size cut w ws).first ≤ fromCut size cut o.middle - o.half ∧
      fromCut size cut o.middle + o.half ≤ (reach size cut w ws).last := by
  have a := foldl_min_le (fun o => fromCut size cut o.middle - o.half) ws
    (fromCut size cut w.middle - w.half)
  have b := foldl_max_ge (fun o => fromCut size cut o.middle + o.half) ws
    (fromCut size cut w.middle + w.half)
  cases List.mem_cons.mp ho with
  | inl e => subst e; exact ⟨a.1, b.1⟩
  | inr h => exact ⟨a.2 o h, b.2 o h⟩

theorem wholeSteps_bounds (step v : Int) (hs : 0 < step) :
    v ≤ wholeSteps step v ∧ wholeSteps step v < v + step ∧ step ∣ wholeSteps step v := by
  unfold wholeSteps
  have h1 := Int.emod_add_mul_ediv (v + step - 1) step
  have h2 := Int.emod_nonneg (v + step - 1) (Int.ne_of_gt hs)
  have h3 := Int.emod_lt_of_pos (v + step - 1) hs
  rw [Int.mul_comm step] at h1
  exact ⟨by omega, by omega, Int.dvd_mul_left _ _⟩

theorem sizeOf_bounds (rule : FitRule) (r : WallReach) (hs : 0 < rule.step) :
    rule.least ≤ sizeOf rule r ∧ needs rule.gap r ≤ sizeOf rule r := by
  have := (wholeSteps_bounds rule.step (needs rule.gap r) hs).1
  unfold sizeOf
  split <;> omega

/-- The world is never smaller than the host's least. -/
@[lungo_claim "lungo.law" subject fitAxis]
theorem fit_at_least_the_least (rule : FitRule) (size : Int) (windows : List WallSpan)
    (hs : 0 < rule.step) : rule.least ≤ (fitAxis rule size windows).size := by
  cases windows with
  | nil => exact Int.le_refl _
  | cons w ws => exact (sizeOf_bounds rule (reach size (cutFor size rule.gap w ws) w ws) hs).1

/-- The world holds every window whole, and leaves the gap free besides: cut open where the fit
cuts it, the windows lie between two edges, and the size is their distance and the gap, or more. -/
@[lungo_claim "lungo.law" subject fitAxis]
theorem fit_holds_every_window (rule : FitRule) (size : Int) (w : WallSpan) (ws : List WallSpan)
    (hs : 0 < rule.step) :
    ∃ first last, last - first + rule.gap ≤ (fitAxis rule size (w :: ws)).size ∧
      ∀ o ∈ w :: ws, first ≤ fromCut size (cutFor size rule.gap w ws) o.middle - o.half ∧
        fromCut size (cutFor size rule.gap w ws) o.middle + o.half ≤ last :=
  ⟨(reach size (cutFor size rule.gap w ws) w ws).first,
    (reach size (cutFor size rule.gap w ws) w ws).last,
    (sizeOf_bounds rule (reach size (cutFor size rule.gap w ws) w ws) hs).2,
    fun o ho => reach_holds _ _ w ws o ho⟩

/-- No smaller whole size would do: the world has the least, or any whole number of steps that
holds the windows and the gap where the wall is cut open is its size or more. -/
@[lungo_claim "lungo.law" subject fitAxis]
theorem fit_no_larger_than_needed (rule : FitRule) (size : Int) (w : WallSpan)
    (ws : List WallSpan) (hs : 0 < rule.step) :
    (fitAxis rule size (w :: ws)).size = rule.least ∨
      ∀ n : Int, needs rule.gap (reach size (cutFor size rule.gap w ws) w ws) ≤ n * rule.step →
        (fitAxis rule size (w :: ws)).size ≤ n * rule.step := by
  show sizeOf rule _ = rule.least ∨ ∀ n : Int, _ → sizeOf rule _ ≤ _
  unfold sizeOf
  split
  · exact .inl rfl
  · right
    intro n hn
    obtain ⟨_, h2, k, hk⟩ := wholeSteps_bounds rule.step
      (needs rule.gap (reach size (cutFor size rule.gap w ws) w ws)) hs
    rw [hk] at h2 ⊢
    rw [Int.mul_comm rule.step k] at h2 ⊢
    have hlt : k * rule.step < (n + 1) * rule.step := by
      rw [Int.add_mul]; omega
    have := Int.lt_of_mul_lt_mul_right hlt (Int.le_of_lt hs)
    exact Int.mul_le_mul_of_nonneg_right (by omega) (Int.le_of_lt hs)

theorem apart_on_the_wall (size cut a b : Int) :
    roundApart size a b =
      roundApart size (fromCut size cut a) (fromCut size cut b) := by
  unfold roundApart fromCut
  have e (x y : Int) : (x - y) % size = ((x - cut) % size - (y - cut) % size) % size := by
    rw [← Int.sub_emod]; congr 1; omega
  rw [e a b, e b a]

theorem apart_within (size x y : Int) (hx : 0 ≤ x ∧ x < size) (hy : 0 ≤ y ∧ y < size)
    (h : y ≤ x) : (x - y) % size = x - y ∧ (x = y ∨ (y - x) % size = size - (x - y)) := by
  refine ⟨Int.emod_eq_of_lt (by omega) (by omega), ?_⟩
  by_cases he : x = y
  · exact .inl he
  · right
    have : (y - x) % size = (y - x + size) % size := by rw [Int.add_emod_right]
    rw [this, Int.emod_eq_of_lt (by omega) (by omega)]
    omega

/-- Two windows clear of each other before the fit are clear after it: standing where they stood on
the wall, they lie as far apart round the world's new size as half their two sizes, or farther. -/
@[lungo_claim "lungo.law" subject fitAxis]
theorem fit_keeps_windows_clear (rule : FitRule) (size : Int) (w : WallSpan) (ws : List WallSpan)
    (hs : 0 < rule.step) (hg : 0 ≤ rule.gap) (hp : 0 < size) (a b : WallSpan)
    (ha : a ∈ w :: ws) (hb : b ∈ w :: ws) (pos : 0 < a.half + b.half)
    (clear : a.half + b.half ≤ roundApart size a.middle b.middle) :
    a.half + b.half ≤ roundApart (fitAxis rule size (w :: ws)).size
      (fromCut size (cutFor size rule.gap w ws) a.middle)
      (fromCut size (cutFor size rule.gap w ws) b.middle) := by
  rw [apart_on_the_wall size (cutFor size rule.gap w ws)] at clear
  obtain ⟨first, last, hsize, hold⟩ := fit_holds_every_window rule size w ws hs
  have ra := hold a ha
  have rb := hold b hb
  have bound (v : Int) : 0 ≤ fromCut size (cutFor size rule.gap w ws) v ∧
      fromCut size (cutFor size rule.gap w ws) v < size :=
    ⟨Int.emod_nonneg _ (Int.ne_of_gt hp), Int.emod_lt_of_pos _ hp⟩
  have xa := bound a.middle
  have xb := bound b.middle
  generalize fromCut size (cutFor size rule.gap w ws) a.middle = x at *
  generalize fromCut size (cutFor size rule.gap w ws) b.middle = y at *
  generalize (fitAxis rule size (w :: ws)).size = n at *
  unfold roundApart at clear ⊢
  rcases Int.le_total y x with h | h
  · obtain ⟨e1, e2⟩ := apart_within size x y xa xb h
    have hd : a.half + b.half ≤ x - y := by omega
    have e3 : (x - y) % n = x - y := Int.emod_eq_of_lt (by omega) (by omega)
    have e4 : (y - x) % n = n - (x - y) := by
      have : (y - x) % n = (y - x + n) % n := by rw [Int.add_emod_right]
      rw [this, Int.emod_eq_of_lt (by omega) (by omega)]; omega
    omega
  · obtain ⟨e1, e2⟩ := apart_within size y x xb xa h
    have hd : a.half + b.half ≤ y - x := by omega
    have e3 : (y - x) % n = y - x := Int.emod_eq_of_lt (by omega) (by omega)
    have e4 : (x - y) % n = n - (y - x) := by
      have : (x - y) % n = (x - y + n) % n := by rw [Int.add_emod_right]
      rw [this, Int.emod_eq_of_lt (by omega) (by omega)]; omega
    omega

/-- The seam stays where it is while the world's size holds the windows there: the wall is cut open
opposite its middle, as it was, and its middle moves to the middle of what they span. -/
@[lungo_claim "lungo.law" subject fitAxis]
theorem fit_keeps_the_seam (rule : FitRule) (size : Int) (w : WallSpan) (ws : List WallSpan)
    (h : needs rule.gap (reach size (-(size / 2)) w ws) ≤ size) :
    fitAxis rule size (w :: ws) =
      { size := sizeOf rule (reach size (-(size / 2)) w ws),
        middle := -(size / 2) + ((reach size (-(size / 2)) w ws).first +
          (reach size (-(size / 2)) w ws).last) / 2,
        kept := true } := by
  have c : cutFor size rule.gap w ws = -(size / 2) := by simp [cutFor, h]
  simp [fitAxis, c]

/-- The seam moves only to where the world's size holds the windows: a world that has to grow grows
at the seam it has. -/
@[lungo_claim "lungo.law" subject fitAxis]
theorem fit_moves_the_seam_only_to_fit (rule : FitRule) (size : Int) (w : WallSpan)
    (ws : List WallSpan) (h : (fitAxis rule size (w :: ws)).kept = false) :
    needs rule.gap (reach size (cutFor size rule.gap w ws) w ws) ≤ size := by
  simp only [fitAxis, decide_eq_false_iff_not] at h
  unfold cutFor at h ⊢
  dsimp only at h ⊢
  split at h
  · exact absurd rfl h
  · split at h
    · rename_i a b
      simp only [a, b, ite_false, ite_true]
    · exact absurd rfl h

theorem betterCut_least (size gap : Int) (w : WallSpan) (ws : List WallSpan) (cuts : List Int) :
    ∀ best, needs gap (reach size (betterCut size gap w ws best cuts) w ws) ≤
        needs gap (reach size best w ws) ∧
      ∀ c ∈ cuts, needs gap (reach size (betterCut size gap w ws best cuts) w ws) ≤
        needs gap (reach size c w ws) := by
  induction cuts with
  | nil => intro best; exact ⟨Int.le_refl _, fun _ h => by cases h⟩
  | cons x xs ih =>
    intro best
    unfold betterCut at ih ⊢
    simp only [List.foldl_cons]
    split
    · rename_i h
      obtain ⟨h1, h2⟩ := ih x
      refine ⟨by omega, fun c hc => ?_⟩
      cases List.mem_cons.mp hc with
      | inl e => subst e; exact h1
      | inr h => exact h2 c h
    · rename_i h
      obtain ⟨h1, h2⟩ := ih best
      refine ⟨h1, fun c hc => ?_⟩
      cases List.mem_cons.mp hc with
      | inl e => subst e; omega
      | inr h => exact h2 c h

/-- The world grows only when it must: when its size, the least or a whole number of steps above
it, holds the windows and the gap cut open at the seam or past the edge of any window, the fitted
size is no more. -/
@[lungo_claim "lungo.law" subject fitAxis]
theorem fit_grows_only_when_it_must (rule : FitRule) (size : Int) (w : WallSpan)
    (ws : List WallSpan) (hs : 0 < rule.step) (hl : rule.least ≤ size)
    (hw : size = rule.least ∨ rule.step ∣ size)
    (cut : Int) (hc : cut = -(size / 2) ∨ cut ∈ (w :: ws).map fun o => o.middle + o.half)
    (h : needs rule.gap (reach size cut w ws) ≤ size) :
    (fitAxis rule size (w :: ws)).size ≤ size := by
  have need : needs rule.gap (reach size (cutFor size rule.gap w ws) w ws) ≤ size := by
    have b := betterCut_least size rule.gap w ws ((w :: ws).map fun o => o.middle + o.half)
      (-(size / 2))
    unfold cutFor
    dsimp only
    split
    · assumption
    · split
      · assumption
      · cases hc with
        | inl e => subst e; contradiction
        | inr m => exact absurd (Int.le_trans (b.2 cut m) h) (by assumption)
  cases fit_no_larger_than_needed rule size w ws hs with
  | inl least => omega
  | inr smallest =>
    cases hw with
    | inl e =>
      show sizeOf rule _ ≤ size
      unfold sizeOf
      split <;> omega
    | inr whole =>
      obtain ⟨n, hn⟩ := whole
      have e : n * rule.step = size := by rw [hn, Int.mul_comm]
      have := smallest n (by omega)
      omega

end Swf.World
