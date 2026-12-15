import Lungo
import Swf.Order
import Swf.Room

/-!
The world's size: how much room its windows have, a turn across and its height down, both in world
units, the units a window's own size is given in. The view draws a world unit the same number of
pixels across and down at any one zoom, so a wider world spreads the windows round the turn farther
apart, and a taller one spreads them farther apart up and down; a window's outline keeps its size.

A change of size keeps every window where it stands relative to the world: across, its heading, its
share of the turn; down, its height's share of the world's height (`resizedHeight`), so the windows
spread apart or gather together along the axis that changed. Nothing is lost: the room wraps both
ways, so every share of the world is in it.

The smallest size the world can take (`leastSize`) is the one that makes no two windows overlap that
do not overlap now: gathering them, a pair kept apart along one axis alone comes together along it,
and meets when the world is so small that their distance is half their two extents along that axis.
It is also no smaller than any window's own extent, so no window overlaps its own image a whole
period away, and no smaller than the host's floor. Windows that overlap already are left to
overlap; a pair kept apart along the other axis stays apart whatever this one's size.

Numbers are compared by their order keys (`Swf.Order.floatKey`), which order finite doubles as the
numbers do.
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

/-- The larger of two numbers, by their order keys. -/
def larger (a b : Float) : Float := if floatKey a < floatKey b then b else a

/-- `need` over `share`: the size along an axis at which two windows `share` of it apart are `need`
apart; nothing when they are not apart at all, which a pair kept apart along the axis never is. -/
def sizeFor (need share : Float) : Float :=
  if floatKey 0 < floatKey share then need / share else 0

/-- The width two windows need so as not to come to overlap: where they are kept apart across
alone, the width at which they would meet; nothing otherwise. -/
def pairWidth (w : WorldSize) (a b : Footprint) : Float :=
  if clearAcross w a b && !clearDown w a b then sizeFor ((a.across + b.across) / 2) (shareAcross a b)
  else 0

/-- The height two windows need so as not to come to overlap: where they are kept apart up and
down alone, the height at which they would meet; nothing otherwise. -/
def pairHeight (w : WorldSize) (a b : Footprint) : Float :=
  if clearDown w a b && !clearAcross w a b then
    sizeFor ((a.down + b.down) / 2) (apartDown w a b / w.height)
  else 0

/-- What the world's width must be at least: each window's own width, and each pair's
(`pairWidth`). -/
def widthNeeds (w : WorldSize) (ws : List Footprint) : List Float :=
  ws.flatMap fun a => a.across :: ws.map (pairWidth w a)

/-- What the world's height must be at least: each window's own height, and each pair's
(`pairHeight`). -/
def heightNeeds (w : WorldSize) (ws : List Footprint) : List Float :=
  ws.flatMap fun a => a.down :: ws.map (pairHeight w a)

/-- The largest of `m` and of what each window of `ws` needs on its own (`own`) and with each window
of `ws` (`pair`), taken window by window without listing the needs. -/
def largestNeed (own : Footprint → Float) (pair : Footprint → Footprint → Float)
    (ws : List Footprint) (m : Float) : Float :=
  ws.foldl (fun m a => ws.foldl (fun m b => larger m (pair a b)) (larger m (own a))) m

/-- The smallest size a world `w` holding the windows `ws` can take, along each axis, `floor` the
least the host allows: the largest of the floor and of what each window and each pair needs
(`widthNeeds`, `heightNeeds`, as `leastSize_is_the_largest_need` says). -/
def leastSize (floor : WorldSize) (w : WorldSize) (ws : List Footprint) : WorldSize :=
  { width := largestNeed (·.across) (pairWidth w) ws floor.width,
    height := largestNeed (·.down) (pairHeight w) ws floor.height }

/-- The sizes a control offers along one axis, on a grid of steps from its least. -/
structure AxisRange where
  /-- The least size offered. -/
  least : Float
  /-- The most size offered: a whole number of steps, at least one, above the least. -/
  most : Float
deriving Inhabited

/-- `v` brought up to the next whole number of steps. -/
def stepUp (v step : Float) : Float := Float.ceil (v / step) * step

/-- How many whole steps from `least` the control reaches: as many as fit below `most`, one at
least, and enough to reach `now` when the world is larger already. -/
def stepsUp (least most now step : Float) : Float :=
  larger (Float.ceil ((now - least) / step)) (larger (Float.floor ((most - least) / step)) 1)

/-- The least size a control offers along one axis whose size is `now`, whose windows need at least
`need`: `need` brought up to a whole number of steps, or `now` when that is less. -/
def rangeLeast (step now need : Float) : Float :=
  if floatKey now < floatKey (stepUp need step) then now else stepUp need step

/-- The sizes a control offers along one axis whose size is `now`, whose windows need at least
`need` (`leastSize`), in steps of `step`, up to about `most`: from `need` brought up to a whole step,
or from `now` when that is less (a world whose windows need more than it has never has to grow), to
the most whole number of steps above that the host allows, one step at least, and at least `now`. -/
def axisRange (most step now need : Float) : AxisRange :=
  { least := rangeLeast step now need,
    most := rangeLeast step now need + stepsUp (rangeLeast step now need) most now step * step }

/-- A height in a world `old` high, in a world `new` high: at the same share of the world's height,
wrapped by the new height. -/
def resizedHeight (old new y : Float) : Float := wrap (y / old * new) new

/-! ## Claims -/

theorem larger_left (a b : Float) : floatKey a ≤ floatKey (larger a b) := by
  unfold larger
  split
  · rename_i h
    exact Int.le_of_lt h
  · exact Int.le_refl _

theorem larger_right (a b : Float) : floatKey b ≤ floatKey (larger a b) := by
  unfold larger
  split
  · exact Int.le_refl _
  · rename_i h
    exact Int.not_lt.mp h

theorem foldl_larger_start (xs : List Float) (m : Float) :
    floatKey m ≤ floatKey (xs.foldl larger m) := by
  induction xs generalizing m with
  | nil => exact Int.le_refl _
  | cons x xs ih => exact Int.le_trans (larger_left m x) (ih (larger m x))

theorem foldl_larger_mem (xs : List Float) (m x : Float) (h : x ∈ xs) :
    floatKey x ≤ floatKey (xs.foldl larger m) := by
  induction xs generalizing m with
  | nil => cases h
  | cons y ys ih =>
    cases h with
    | head => exact Int.le_trans (larger_right m x) (foldl_larger_start ys _)
    | tail _ h => exact ih (larger m y) h

theorem fold_of_pairs (own : Footprint → Float) (pair : Footprint → Footprint → Float)
    (vs : List Footprint) :
    ∀ (us : List Footprint) (m : Float),
      us.foldl (fun m a => vs.foldl (fun m b => larger m (pair a b)) (larger m (own a))) m =
        (us.flatMap fun a => own a :: vs.map (pair a)).foldl larger m
  | [], _ => rfl
  | a :: us, m => by
    simp only [List.foldl_cons, List.flatMap_cons, List.foldl_append, List.foldl_map]
    exact fold_of_pairs own pair vs us _

theorem largestNeed_is_the_largest (own : Footprint → Float)
    (pair : Footprint → Footprint → Float) (ws : List Footprint) (m : Float) :
    largestNeed own pair ws m = (ws.flatMap fun a => own a :: ws.map (pair a)).foldl larger m :=
  fold_of_pairs own pair ws ws m

/-- What `leastSize` takes the largest of: the floor, and each window's and each pair's needs. -/
theorem leastSize_is_the_largest_need (floor w : WorldSize) (ws : List Footprint) :
    leastSize floor w ws =
      { width := (widthNeeds w ws).foldl larger floor.width,
        height := (heightNeeds w ws).foldl larger floor.height } := by
  simp only [leastSize, widthNeeds, heightNeeds, largestNeed_is_the_largest]

/-- The world is never smaller than the host's floor. -/
@[lungo_claim "lungo.law" subject leastSize]
theorem least_at_least_the_floor (floor w : WorldSize) (ws : List Footprint) :
    floatKey floor.width ≤ floatKey (leastSize floor w ws).width ∧
      floatKey floor.height ≤ floatKey (leastSize floor w ws).height := by
  rw [leastSize_is_the_largest_need]
  exact ⟨foldl_larger_start _ _, foldl_larger_start _ _⟩

/-- The world is never narrower or lower than a window's own outline, so no window overlaps its own
image a period away. -/
@[lungo_claim "lungo.law" subject leastSize]
theorem least_holds_every_window (floor w : WorldSize) (ws : List Footprint) (a : Footprint)
    (h : a ∈ ws) :
    floatKey a.across ≤ floatKey (leastSize floor w ws).width ∧
      floatKey a.down ≤ floatKey (leastSize floor w ws).height := by
  rw [leastSize_is_the_largest_need]
  constructor
  · exact foldl_larger_mem _ _ _ (List.mem_flatMap.mpr ⟨a, h, List.mem_cons_self⟩)
  · exact foldl_larger_mem _ _ _ (List.mem_flatMap.mpr ⟨a, h, List.mem_cons_self⟩)

/-- The world is never narrower than two windows kept apart across alone need not to meet, nor lower
than two kept apart up and down alone need: gathering the windows never makes a pair overlap. -/
@[lungo_claim "lungo.law" subject leastSize]
theorem least_keeps_every_pair_apart (floor w : WorldSize) (ws : List Footprint) (a b : Footprint)
    (ha : a ∈ ws) (hb : b ∈ ws) :
    floatKey (pairWidth w a b) ≤ floatKey (leastSize floor w ws).width ∧
      floatKey (pairHeight w a b) ≤ floatKey (leastSize floor w ws).height := by
  rw [leastSize_is_the_largest_need]
  constructor
  · exact foldl_larger_mem _ _ _
      (List.mem_flatMap.mpr ⟨a, ha, List.mem_cons_of_mem _ (List.mem_map_of_mem hb)⟩)
  · exact foldl_larger_mem _ _ _
      (List.mem_flatMap.mpr ⟨a, ha, List.mem_cons_of_mem _ (List.mem_map_of_mem hb)⟩)

/-- Two windows kept apart across alone need the width at which half their two widths is their
share of the turn: the width at which they would meet. -/
theorem pair_width_where_they_meet (w : WorldSize) (a b : Footprint)
    (h : clearAcross w a b = true) (only : clearDown w a b = false) :
    pairWidth w a b = sizeFor ((a.across + b.across) / 2) (shareAcross a b) := by
  simp [pairWidth, h, only]

/-- Two windows clear of each other up and down need nothing of the width: they stay apart however
narrow the world is. -/
theorem pair_apart_down_needs_no_width (w : WorldSize) (a b : Footprint)
    (h : clearDown w a b = true) : pairWidth w a b = 0 := by
  simp [pairWidth, h]

/-- Two windows overlapping already need nothing of the width: they are left as they are. -/
theorem overlapping_needs_no_width (w : WorldSize) (a b : Footprint)
    (h : overlap w a b = true) : pairWidth w a b = 0 := by
  simp only [overlap, Bool.and_eq_true, Bool.not_eq_true'] at h
  simp [pairWidth, h.1]

/-- Two windows kept apart up and down alone need the height at which half their two heights is
their share of the world's height: the height at which they would meet. -/
theorem pair_height_where_they_meet (w : WorldSize) (a b : Footprint)
    (h : clearDown w a b = true) (only : clearAcross w a b = false) :
    pairHeight w a b = sizeFor ((a.down + b.down) / 2) (apartDown w a b / w.height) := by
  simp [pairHeight, h, only]

/-- Two windows clear of each other across need nothing of the height. -/
theorem pair_apart_across_needs_no_height (w : WorldSize) (a b : Footprint)
    (h : clearAcross w a b = true) : pairHeight w a b = 0 := by
  simp [pairHeight, h]

/-- The world is never narrower than the width at which two windows kept apart across alone would
meet: half their two widths over their share of the turn. -/
@[lungo_claim "lungo.law" subject leastSize]
theorem least_width_keeps_a_pair_apart_across (floor w : WorldSize) (ws : List Footprint)
    (a b : Footprint) (ha : a ∈ ws) (hb : b ∈ ws) (h : clearAcross w a b = true)
    (only : clearDown w a b = false) :
    floatKey (sizeFor ((a.across + b.across) / 2) (shareAcross a b)) ≤
      floatKey (leastSize floor w ws).width := by
  rw [← pair_width_where_they_meet w a b h only]
  exact (least_keeps_every_pair_apart floor w ws a b ha hb).1

/-- The world is never lower than the height at which two windows kept apart up and down alone
would meet: half their two heights over their share of the world's height. -/
@[lungo_claim "lungo.law" subject leastSize]
theorem least_height_keeps_a_pair_apart_down (floor w : WorldSize) (ws : List Footprint)
    (a b : Footprint) (ha : a ∈ ws) (hb : b ∈ ws) (h : clearDown w a b = true)
    (only : clearAcross w a b = false) :
    floatKey (sizeFor ((a.down + b.down) / 2) (apartDown w a b / w.height)) ≤
      floatKey (leastSize floor w ws).height := by
  rw [← pair_height_where_they_meet w a b h only]
  exact (least_keeps_every_pair_apart floor w ws a b ha hb).2

/-- A control never offers less than the world's size now or than its windows need brought up to a
step, whichever is less: no window is brought to overlap another, unless the world is already
smaller than they need. -/
@[lungo_claim "lungo.law" subject axisRange]
theorem range_least_is_the_need_or_now (most step now need : Float) :
    (axisRange most step now need).least = stepUp need step ∨
      (axisRange most step now need).least = now := by
  simp only [axisRange, rangeLeast]
  split
  · exact Or.inr rfl
  · exact Or.inl rfl

/-- A control's least is never more than the world's size now, so the size it has is offered. -/
@[lungo_claim "lungo.law" subject axisRange]
theorem range_least_at_most_now (most step now need : Float) :
    floatKey (axisRange most step now need).least ≤ floatKey now := by
  simp only [axisRange, rangeLeast]
  split
  · exact Int.le_refl _
  · rename_i h
    exact Int.not_lt.mp h

/-- A control's most is a whole number of steps, one at least, above its least. -/
@[lungo_claim "lungo.law" subject axisRange]
theorem range_whole_steps (most step now need : Float) :
    (axisRange most step now need).most =
        (axisRange most step now need).least +
          stepsUp (axisRange most step now need).least most now step * step ∧
      floatKey 1 ≤ floatKey (stepsUp (axisRange most step now need).least most now step) :=
  ⟨rfl, Int.le_trans (larger_right _ _) (larger_right _ _)⟩

/-- A resized height lies in the new world: within half its height of 0. -/
@[lungo_claim "lungo.law" subject resizedHeight]
theorem resized_within (old new y : Float) (h : floatKey (-(new / 2)) < floatKey (new / 2)) :
    wrapped (resizedHeight old new y) new = true :=
  Swf.Room.wrap_within _ _ h

/-- A height keeps its share of the world's height: scaled by the new height over the old, by the
one rule heights wrap by. -/
@[lungo_claim "lungo.law" subject resizedHeight]
theorem resized_keeps_its_share (old new y : Float) :
    resizedHeight old new y = wrap (y / old * new) new := rfl

end Swf.World
