import Lungo
import Swf.Order
import Swf.Room
import Swf.World

/-!
A spiral of windows round a base: the windows standing round it edge to edge, layer after layer,
in place of a stack's column above and below it.

The places round a base are the cells of a grid centred on it, each by its column across (negative
to the west, where headings are smaller) and its row (positive up). Layer `k` is the ring of cells
`k` columns or rows out: `8k` places. The first place of a layer is directly north of the base;
the places then go counter-clockwise round it, west along the top row to the north-west corner,
down the west column to the south-west corner, east along the bottom row to the south-east
corner, up the east column to the north-east corner and west along the top row back to the place
beside the first (`placeAt`), so a layer closes round the base with no gap, corners included, and
the next layer goes round it the same way.

The base's own column is as wide as the base is drawn and its own row as high; every other
column is a cell wide and every other row a cell high, the cell the host gives (the size a
window of the spiral is drawn at). A window on a place is drawn the size of its cell: a column's
width by a row's height, so windows on the base's column are as wide as the base, those on its
row as high, and the rest a cell; every two neighbouring places share an edge, and the grid holds
no gap and no overlap (`cellOf`).

A window put on a spiral (`spiralPlace`) takes the first place, layer by layer and in each layer's
order, whose cell no other window's outline overlaps, the base's included, beyond the host's
`slack` (the rounding a drawn outline carries): so the spiral fills each layer before the next,
and a window never covers another; a place covered by a window standing elsewhere is passed over.
Heights wrap by the world's height and headings by a turn, so a place far enough round meets the
base again and is covered by it.

Numbers are compared by their order keys (`Swf.Order.floatKey`), which order finite doubles as the
numbers do; the host gives finite numbers.
-/
namespace Swf.Spiral

open Swf.Order (floatKey)
open Swf.Room (wrap wrapHeading turn)
open Swf.World (WorldSize Footprint apartAcross apartDown)

/-- A place round a base: its column across, negative to the west, and its row, positive up. -/
structure Place where
  /-- Its column: 0 the base's, negative to the west. -/
  col : Int
  /-- Its row: 0 the base's, positive up. -/
  row : Int
deriving DecidableEq, Inhabited

/-- Where a window put on a spiral stands: its layer and its place in the layer's order, its place
round the base, and its outline there. -/
structure SpiralPlace where
  /-- Its layer, 1 next to the base. -/
  layer : Nat
  /-- Its place in its layer's order, 0 directly north of the base. -/
  index : Nat
  /-- Its place round the base. -/
  place : Place
  /-- Its outline there: the cell's middle, heading and height, and its width and height. -/
  outline : Footprint
deriving Inhabited

/-- The place `i` (from 0, below `8k`) of layer `k`: directly north of the base at 0, then
counter-clockwise round it, west along the top row, down the west column, east along the bottom
row, up the east column, and west along the top row to the place beside the first. -/
def placeAt (k i : Nat) : Place :=
  if i ≤ k then ⟨-(i : Int), k⟩
  else if i ≤ 3 * k then ⟨-(k : Int), (k : Int) - ((i : Int) - k)⟩
  else if i ≤ 5 * k then ⟨-(k : Int) + ((i : Int) - 3 * k), -(k : Int)⟩
  else if i ≤ 7 * k then ⟨k, -(k : Int) + ((i : Int) - 5 * k)⟩
  else ⟨(k : Int) - ((i : Int) - 7 * k), k⟩

/-- A place's position in its layer `k`'s order: `placeAt` read backwards. -/
def indexIn (k : Nat) (p : Place) : Nat :=
  if p.row = k ∧ p.col ≤ 0 then (-p.col).toNat
  else if p.col = -(k : Int) then ((k : Int) + ((k : Int) - p.row)).toNat
  else if p.row = -(k : Int) then (3 * (k : Int) + (p.col + k)).toNat
  else if p.col = k then (5 * (k : Int) + (p.row + k)).toNat
  else (7 * (k : Int) + ((k : Int) - p.col)).toNat

/-- A place lies on layer `k`: `k` columns or rows out, and no farther either way. -/
def OnLayer (k : Nat) (p : Place) : Prop :=
  (p.col = k ∨ p.col = -(k : Int) ∨ p.row = k ∨ p.row = -(k : Int)) ∧
    -(k : Int) ≤ p.col ∧ p.col ≤ k ∧ -(k : Int) ≤ p.row ∧ p.row ≤ k

/-- Two places share an edge: in one column, a row apart, or in one row, a column apart. -/
def Touching (p q : Place) : Prop :=
  (p.col = q.col ∧ (p.row - q.row = 1 ∨ q.row - p.row = 1)) ∨
    (p.row = q.row ∧ (p.col - q.col = 1 ∨ q.col - p.col = 1))

/-- The places of the first `layers` layers, each with its layer, in the order a spiral fills them:
layer by layer, each in its order. -/
def places (layers : Nat) : List (Nat × Nat × Place) :=
  (List.range layers).flatMap fun j =>
    (List.range (8 * (j + 1))).map fun i => (j + 1, i, placeAt (j + 1) i)

/-- How far the middle of column or row `n` lies from the base's middle, in world units: the
base's own `own` wide, every other `cell` wide, edge to edge. -/
def offset (own cell : Float) (n : Int) : Float :=
  if n = 0 then 0
  else
    let out := own / 2 + Float.ofNat (n.natAbs - 1) * cell + cell / 2
    if 0 < n then out else -out

/-- How wide column `n` is, or how high row `n`: the base's own `own`, every other `cell`. -/
def extent (own cell : Float) (n : Int) : Float := if n = 0 then own else cell

/-- The cell of place `p` round `base` in a world `w`, every column but the base's `across` wide and
every row but the base's `down` high: its middle and its size. -/
def cellOf (w : WorldSize) (base : Footprint) (across down : Float) (p : Place) : Footprint :=
  { heading := wrapHeading (base.heading + offset base.across across p.col / w.width * turn)
    height := wrap (base.height + offset base.down down p.row) w.height
    across := extent base.across across p.col
    down := extent base.down down p.row }

/-- Two outlines stand clear of each other in a world `w`, but for `slack`: apart across or up and
down by half their two sizes less `slack`, or more. -/
def clearBy (w : WorldSize) (slack : Float) (a b : Footprint) : Bool :=
  decide (floatKey ((a.across + b.across) / 2 - slack) ≤ floatKey (apartAcross w a b)) ||
    decide (floatKey ((a.down + b.down) / 2 - slack) ≤ floatKey (apartDown w a b))

/-- A cell is free among `windows` when it stands clear of each, but for `slack`. -/
def free (w : WorldSize) (slack : Float) (windows : List Footprint) (c : Footprint) : Bool :=
  windows.all fun o => clearBy w slack c o

/-- Where a window goes on the spiral round `base` among `others` (the windows besides the base) in
a world `w`, each place a cell `across` wide and `down` high off the base's column and row: the
first place, layer by layer, whose cell stands clear of the base and of every other window but for
`slack`, among as many layers as there are windows and one more; none when all are covered. -/
def spiralPlace (w : WorldSize) (slack : Float) (base : Footprint) (others : List Footprint)
    (across down : Float) : Option SpiralPlace :=
  ((places (others.length + 1)).find? fun q =>
      free w slack (base :: others) (cellOf w base across down q.2.2)).map fun q =>
    { layer := q.1, index := q.2.1, place := q.2.2, outline := cellOf w base across down q.2.2 }

/-! ## Claims -/

/-- Every layer starts directly north of the base. -/
@[lungo_claim "lungo.law" subject placeAt]
theorem layer_starts_north (k : Nat) : placeAt k 0 = ⟨0, k⟩ := by
  simp [placeAt]

/-- Each place of layer `k`'s order lies on layer `k`. -/
@[lungo_claim "lungo.law" subject placeAt]
theorem places_on_their_layer (k i : Nat) (hk : 0 < k) (hi : i < 8 * k) :
    OnLayer k (placeAt k i) := by
  unfold placeAt OnLayer
  repeat' split
  all_goals dsimp only
  all_goals omega

/-- Layer `k`'s order takes each of its places once: its position read back from the place is the
one it was taken at. -/
@[lungo_claim "lungo.law" subject placeAt]
theorem each_place_once (k i : Nat) (hk : 0 < k) (hi : i < 8 * k) :
    indexIn k (placeAt k i) = i := by
  unfold placeAt
  repeat' split
  all_goals unfold indexIn
  all_goals dsimp only
  all_goals (repeat' split) <;> omega

/-- Layer `k`'s order takes every place on the layer, corners included: each is the place at its
position, a position within the layer's `8k`. -/
@[lungo_claim "lungo.law" subject placeAt]
theorem every_place_of_the_layer (k : Nat) (p : Place) (hk : 0 < k) (h : OnLayer k p) :
    indexIn k p < 8 * k ∧ placeAt k (indexIn k p) = p := by
  obtain ⟨col, row⟩ := p
  unfold OnLayer at h
  dsimp only at h
  unfold indexIn
  dsimp only
  repeat' split
  all_goals unfold placeAt
  all_goals (repeat' split)
  all_goals
    first
    | omega
    | (constructor; omega; simp only [Place.mk.injEq]; omega)
    | (simp only [Place.mk.injEq]; omega)

/-- Each place in a layer's order shares an edge with the one after it, and the last with the
first, so a layer fills round the base without a gap and closes. -/
@[lungo_claim "lungo.law" subject placeAt]
theorem each_place_touches_the_last (k i : Nat) (hk : 0 < k) :
    Touching (placeAt k i) (placeAt k (i + 1)) ∧ Touching (placeAt k (8 * k - 1)) (placeAt k 0) := by
  unfold placeAt Touching
  constructor
  · repeat' split
    all_goals dsimp only
    all_goals omega
  · repeat' split
    all_goals dsimp only
    all_goals omega

/-- A window put on a spiral stands on the cell of its place, and the cell stands clear of the base
and of every other window, but for the slack. -/
@[lungo_claim "lungo.law" subject spiralPlace]
theorem placed_clear (w : WorldSize) (slack : Float) (base : Footprint) (others : List Footprint)
    (across down : Float) (s : SpiralPlace)
    (h : spiralPlace w slack base others across down = some s) :
    s.outline = cellOf w base across down s.place ∧
      ∀ o ∈ base :: others, clearBy w slack s.outline o = true := by
  unfold spiralPlace at h
  obtain ⟨q, hq, rfl⟩ := Option.map_eq_some_iff.mp h
  have hfree := List.find?_some hq
  refine ⟨rfl, ?_⟩
  intro o ho
  exact (List.all_eq_true.mp hfree) o ho

/-- A window put on a spiral takes the first free place: every place before it, layer by layer and
in each layer's order, is covered. -/
@[lungo_claim "lungo.law" subject spiralPlace]
theorem first_free_place (w : WorldSize) (slack : Float) (base : Footprint)
    (others : List Footprint) (across down : Float) (s : SpiralPlace)
    (h : spiralPlace w slack base others across down = some s) :
    ∃ before after, places (others.length + 1) = before ++ (s.layer, s.index, s.place) :: after ∧
      ∀ q ∈ before, free w slack (base :: others) (cellOf w base across down q.2.2) = false := by
  unfold spiralPlace at h
  obtain ⟨q, hq, rfl⟩ := Option.map_eq_some_iff.mp h
  obtain ⟨_, before, after, hsplit, hbefore⟩ := List.find?_eq_some_iff_append.mp hq
  refine ⟨before, after, hsplit, ?_⟩
  intro r hr
  simpa using hbefore r hr

end Swf.Spiral
