import Lungo
import Swf.Order
import Swf.Room
import Swf.Spiral
import Swf.World

/-!
Columns of windows on one side of a base: the windows standing on it in a block above it, or in
one below it, in place of a stack's one column over both ends or a spiral all round it.

The block holds as many columns as fit side by side within the base's width as drawn, and a
`leeway` of it more: the most columns, one at least, whose widths together are no more
(`columnCount`). The columns are as wide as a window put in the block is drawn (`across`), edge to
edge, and the block of them is centred on the base (`columnHeading`), whether or not every column
holds a window yet, so a window opened later moves none that stands.

A window put in a column stands edge to edge on something: on the base's edge, or beyond the far
edge of a window that reaches into the column (`offers`). A window put in the block
(`columnPlace`) takes, of every column's offers whose outline no window covers beyond the host's
`slack`, the base's included, the one nearest the base, the westmost column on a tie; two offers
whose distances differ by no more than `Swf.Room.readTolerance` are a tie, since a window's place
carries rounding. So windows of one height fill the block row by row away from the base, west to
east; each column is a stack, whatever its windows' heights; a place a closed window left is taken
first; and a window standing elsewhere is passed over, never covered.

Distances from the base are measured away from it on the block's side, from middle to middle,
round the world's height (`outward`), so a column is not cut off at the world's top or bottom and
ends where it meets the base again from the other side.

Numbers are compared by their order keys (`Swf.Order.floatKey`), which order finite doubles as the
numbers do; the host gives finite numbers, the widths positive.
-/
namespace Swf.Columns

open Swf.Order (floatKey)
open Swf.Room (wrap wrapHeading turn)
open Swf.Spiral (free)
open Swf.World (WorldSize Footprint clearAcross)

/-- The side of its base a block of columns stands on. -/
inductive BlockSide where
  /-- Above the base. -/
  | above
  /-- Below the base. -/
  | below
deriving DecidableEq, Inhabited

/-- Where a window put in a block stands: its column, how far its middle lies from the base's, and
its outline there. -/
structure ColumnPlace where
  /-- Its column, 0 the westmost. -/
  column : Nat
  /-- How far its middle lies from the base's middle, away from the base, in world units. -/
  distance : Float
  /-- Its outline there. -/
  outline : Footprint
deriving Inhabited

/-- Whether `n` columns each `across` wide are together no wider than a base `width` wide as drawn
and `leeway` of it more. -/
def fits (leeway width across : Float) (n : Nat) : Bool :=
  decide (floatKey (Float.ofNat n * across) ≤ floatKey (width * (1 + leeway)))

/-- The columns counted from `n` up while one more fits, at most `fuel` more. -/
def countFrom (leeway width across : Float) : Nat → Nat → Nat
  | 0, n => n
  | fuel + 1, n => if fits leeway width across (n + 1) then countFrom leeway width across fuel (n + 1) else n

/-- The most columns a block counts to: past it a window would be drawn a thousandth of its base's
width, too small to be one. -/
def mostColumns : Nat := 1000

/-- How many columns `across` wide the block on a base `width` wide as drawn has: as many as fit
within the base's width and `leeway` of it more, one at least, `mostColumns` at most. -/
def columnCount (leeway width across : Float) : Nat :=
  countFrom leeway width across (mostColumns - 1) 1

/-- The heading of column `column` of `count`, each `across` wide, edge to edge and centred on
`base` in a world `w`. -/
def columnHeading (w : WorldSize) (base : Footprint) (across : Float) (count column : Nat) : Float :=
  wrapHeading
    (base.heading +
      (Float.ofNat column - (Float.ofNat count - 1) / 2) * across / w.width * turn)

/-- How far height `y` lies from the base's middle, away from the base on side `side`, round the
world's height: never negative. -/
def outward (w : WorldSize) (side : BlockSide) (base : Footprint) (y : Float) : Float :=
  let up := match side with
    | .above => wrap (y - base.height) w.height
    | .below => wrap (base.height - y) w.height
  if floatKey up < floatKey 0 then up + w.height else up

/-- The height a distance `far` from the base's middle, away from the base on side `side`. -/
def heightAt (w : WorldSize) (side : BlockSide) (base : Footprint) (far : Float) : Float :=
  match side with
  | .above => wrap (base.height + far) w.height
  | .below => wrap (base.height - far) w.height

/-- The place `far` from the base's middle in column `column` of `count`, for a window drawn
`across` wide and `down` high. -/
def placeAt (w : WorldSize) (side : BlockSide) (base : Footprint) (across down : Float)
    (count column : Nat) (far : Float) : ColumnPlace :=
  { column := column, distance := far,
    outline :=
      { heading := columnHeading w base across count column, height := heightAt w side base far,
        across := across, down := down } }

/-- The places column `column` offers a window `across` wide and `down` high, edge to edge on what
stands there: on the base's edge, and beyond the far edge of each of `others` that reaches into
the column. -/
def offers (w : WorldSize) (side : BlockSide) (base : Footprint) (others : List Footprint)
    (across down : Float) (count column : Nat) : List ColumnPlace :=
  let onBase := placeAt w side base across down count column (base.down / 2 + down / 2)
  onBase ::
    (others.filter fun o => !clearAcross w onBase.outline o).map fun o =>
      placeAt w side base across down count column
        (outward w side base o.height + o.down / 2 + down / 2)

/-- The nearer to the base of two places, the first on a tie: the second only when it is nearer by
more than `Swf.Room.readTolerance`. -/
def nearer (p q : ColumnPlace) : ColumnPlace :=
  if floatKey Swf.Room.readTolerance < floatKey (p.distance - q.distance) then q else p

/-- The nearest to the base of `ps`, the first of them on a tie (`nearer`); none of none. -/
def nearest : List ColumnPlace → Option ColumnPlace
  | [] => none
  | p :: ps => some (ps.foldl nearer p)

/-- Every place the block on `base` offers a window, column by column from the west. -/
def blockOffers (w : WorldSize) (leeway : Float) (side : BlockSide) (base : Footprint)
    (others : List Footprint) (across down : Float) : List ColumnPlace :=
  let count := columnCount leeway base.across across
  (List.range count).flatMap (offers w side base others across down count)

/-- Where a window drawn `across` wide and `down` high goes in the block on side `side` of `base`
among `others` (the windows besides the base) in a world `w`: the nearest to the base of the places
its columns offer that stand clear of the base and of every other window but for `slack`, the
westmost on a tie; none when every one of them is covered. -/
def columnPlace (w : WorldSize) (slack leeway : Float) (side : BlockSide) (base : Footprint)
    (others : List Footprint) (across down : Float) : Option ColumnPlace :=
  nearest ((blockOffers w leeway side base others across down).filter fun p =>
    free w slack (base :: others) p.outline)

/-! ## Claims -/

theorem countFrom_least (leeway width across : Float) :
    ∀ fuel n, n ≤ countFrom leeway width across fuel n
  | 0, _ => Nat.le_refl _
  | fuel + 1, n => by
    unfold countFrom
    split
    · exact Nat.le_trans (Nat.le_succ n) (countFrom_least leeway width across fuel (n + 1))
    · exact Nat.le_refl _

theorem countFrom_fits (leeway width across : Float) :
    ∀ fuel n, countFrom leeway width across fuel n = n ∨
      fits leeway width across (countFrom leeway width across fuel n) = true
  | 0, _ => .inl rfl
  | fuel + 1, n => by
    unfold countFrom
    split
    · rename_i h
      cases countFrom_fits leeway width across fuel (n + 1) with
      | inl same => exact .inr (by rw [same]; exact h)
      | inr fit => exact .inr fit
    · exact .inl rfl

theorem countFrom_full (leeway width across : Float) :
    ∀ fuel n, countFrom leeway width across fuel n = n + fuel ∨
      fits leeway width across (countFrom leeway width across fuel n + 1) = false
  | 0, _ => .inl rfl
  | fuel + 1, n => by
    unfold countFrom
    split
    · cases countFrom_full leeway width across fuel (n + 1) with
      | inl all => exact .inl (by rw [all]; omega)
      | inr full => exact .inr full
    · rename_i h
      exact .inr (by simpa using h)

/-- A block has one column at least. -/
@[lungo_claim "lungo.law" subject columnCount]
theorem at_least_one_column (leeway width across : Float) :
    1 ≤ columnCount leeway width across :=
  countFrom_least leeway width across _ 1

/-- A block of more than one column is no wider than its base as drawn and the leeway. -/
@[lungo_claim "lungo.law" subject columnCount]
theorem block_within_the_leeway (leeway width across : Float)
    (h : 1 < columnCount leeway width across) :
    floatKey (Float.ofNat (columnCount leeway width across) * across) ≤
      floatKey (width * (1 + leeway)) := by
  cases countFrom_fits leeway width across (mostColumns - 1) 1 with
  | inl same =>
    unfold columnCount at h
    omega
  | inr fit => exact of_decide_eq_true fit

/-- A block has as many columns as fit: one more would be wider than the base and the leeway,
unless it has the most columns a block counts to. -/
@[lungo_claim "lungo.law" subject columnCount]
theorem no_more_columns_fit (leeway width across : Float) :
    columnCount leeway width across = mostColumns ∨
      fits leeway width across (columnCount leeway width across + 1) = false :=
  countFrom_full leeway width across (mostColumns - 1) 1

theorem nearer_either (p q : ColumnPlace) : nearer p q = p ∨ nearer p q = q := by
  unfold nearer
  split
  · exact .inr rfl
  · exact .inl rfl

theorem foldl_nearer_mem (ps : List ColumnPlace) (p : ColumnPlace) :
    ps.foldl nearer p ∈ p :: ps := by
  induction ps generalizing p with
  | nil => exact List.mem_cons_self
  | cons q qs ih =>
    have h := ih (nearer p q)
    rw [List.foldl_cons]
    cases List.mem_cons.mp h with
    | inl same =>
      rw [same]
      cases nearer_either p q with
      | inl hp => rw [hp]; exact List.mem_cons_self
      | inr hq => rw [hq]; exact List.mem_cons_of_mem _ List.mem_cons_self
    | inr later => exact List.mem_cons_of_mem _ (List.mem_cons_of_mem _ later)

theorem nearest_mem (ps : List ColumnPlace) (p : ColumnPlace) (h : nearest ps = some p) :
    p ∈ ps := by
  cases ps with
  | nil => cases h
  | cons q qs =>
    simp only [nearest, Option.some.injEq] at h
    exact h ▸ foldl_nearer_mem qs q

theorem nearest_none (ps : List ColumnPlace) (h : nearest ps = none) : ps = [] := by
  cases ps with
  | nil => rfl
  | cons q qs => cases h

/-- A window put in a block stands clear of the base and of every other window, but for the
slack. -/
@[lungo_claim "lungo.law" subject columnPlace]
theorem placed_clear (w : WorldSize) (slack leeway : Float) (side : BlockSide) (base : Footprint)
    (others : List Footprint) (across down : Float) (p : ColumnPlace)
    (h : columnPlace w slack leeway side base others across down = some p) :
    ∀ o ∈ base :: others, Swf.Spiral.clearBy w slack p.outline o = true := by
  have hm := (List.mem_filter.mp (nearest_mem _ p h)).2
  exact fun o ho => List.all_eq_true.mp hm o ho

/-- A window put in a block stands in one of its columns, on that column's heading and as wide as
it, at its distance from the base on the block's side. -/
@[lungo_claim "lungo.law" subject columnPlace]
theorem placed_in_a_column (w : WorldSize) (slack leeway : Float) (side : BlockSide)
    (base : Footprint) (others : List Footprint) (across down : Float) (p : ColumnPlace)
    (h : columnPlace w slack leeway side base others across down = some p) :
    p.column < columnCount leeway base.across across ∧
      p = placeAt w side base across down (columnCount leeway base.across across) p.column
        p.distance := by
  have hm := (List.mem_filter.mp (nearest_mem _ p h)).1
  obtain ⟨c, hc, hp⟩ := List.mem_flatMap.mp hm
  have hc := List.mem_range.mp hc
  unfold offers at hp
  cases List.mem_cons.mp hp with
  | inl first => subst first; exact ⟨hc, rfl⟩
  | inr later =>
    obtain ⟨o, _, rfl⟩ := List.mem_map.mp later
    exact ⟨hc, rfl⟩

/-- A window put in a block stands edge to edge on the base or on another window: its middle half
the two heights beyond the base's middle, or beyond that window's. -/
@[lungo_claim "lungo.law" subject columnPlace]
theorem placed_edge_to_edge (w : WorldSize) (slack leeway : Float) (side : BlockSide)
    (base : Footprint) (others : List Footprint) (across down : Float) (p : ColumnPlace)
    (h : columnPlace w slack leeway side base others across down = some p) :
    p.distance = base.down / 2 + down / 2 ∨
      ∃ o ∈ others, p.distance = outward w side base o.height + o.down / 2 + down / 2 := by
  have hm := (List.mem_filter.mp (nearest_mem _ p h)).1
  obtain ⟨c, _, hp⟩ := List.mem_flatMap.mp hm
  unfold offers at hp
  cases List.mem_cons.mp hp with
  | inl first => subst first; exact .inl rfl
  | inr later =>
    obtain ⟨o, ho, rfl⟩ := List.mem_map.mp later
    exact .inr ⟨o, (List.mem_filter.mp ho).1, rfl⟩

/-- Every window gets a place while one is free: none is given only when every place every column
offers is covered. -/
@[lungo_claim "lungo.law" subject columnPlace]
theorem placed_while_a_place_is_free (w : WorldSize) (slack leeway : Float) (side : BlockSide)
    (base : Footprint) (others : List Footprint) (across down : Float)
    (h : columnPlace w slack leeway side base others across down = none) :
    ∀ p ∈ blockOffers w leeway side base others across down,
      free w slack (base :: others) p.outline = false := by
  intro p hp
  have hf := nearest_none _ h
  have := List.filter_eq_nil_iff.mp hf p hp
  simpa using this

/-- A window put in a block gets a place whenever a column has one free on the base's edge. -/
@[lungo_claim "lungo.law" subject columnPlace]
theorem placed_when_a_column_is_free_at_the_base (w : WorldSize) (slack leeway : Float)
    (side : BlockSide) (base : Footprint) (others : List Footprint) (across down : Float)
    (column : Nat) (hc : column < columnCount leeway base.across across)
    (hf : free w slack (base :: others)
      (placeAt w side base across down (columnCount leeway base.across across) column
        (base.down / 2 + down / 2)).outline = true) :
    (columnPlace w slack leeway side base others across down).isSome = true := by
  cases h : columnPlace w slack leeway side base others across down with
  | some p => rfl
  | none =>
    have covered := placed_while_a_place_is_free w slack leeway side base others across down h _
      (List.mem_flatMap.mpr ⟨column, List.mem_range.mpr hc, List.mem_cons_self⟩)
    rw [covered] at hf
    cases hf

end Swf.Columns
