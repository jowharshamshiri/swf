import Lungo
import Swf.Wall

/-!
Columns of windows on one side of a base: the windows standing on it in a block above it, or in
one below it, in place of a stack's one column over both ends or a spiral all round it.

The block holds as many columns as fit side by side within the base's width as drawn, and a
`leeway` of it more, in thousandths: the most columns, one at least, whose widths together are no
more (`columnCount`). The columns are as wide as a window put in the block is drawn (`across`), edge
to edge, and the block of them is centred on the base (`columnLeft`), whether or not every column
holds a window yet, so a window opened later moves none that stands.

A window put in a column stands edge to edge on something: on the base's edge, or beyond the far
edge of a window that reaches into the column (`Swf.Wall.firstUp`). It takes, in each column, the one of
these nearest the base that no window covers, and of the columns the one where that is nearest, the
westmost on a tie (`columnPlace`); two offers whose distances differ by no more than `near` are a
tie, since a window's place carries rounding. So windows of one height fill the block row by row
away from the base, west to east; each column is a stack, whatever its windows' heights; a place a
closed window left is taken first; and a window standing elsewhere is passed over, never covered.

The block is laid on the wall the world makes (`Swf.Wall`), which has no end: past the far edge of
everything reaching into a column there is always a place. A block below is a block above with the
wall upside down.
-/
namespace Swf.Columns

open Swf.Wall (WallRect clearOfAll firstUp firstUp_spec always_first_up overturned)

/-- The side of its base a block of columns stands on. -/
inductive BlockSide where
  /-- Above the base. -/
  | above
  /-- Below the base. -/
  | below
deriving DecidableEq, Inhabited

/-- What a block of columns is laid by, in ticks. -/
structure BlockRule where
  /-- How much wider than its base a block may be, in thousandths of the base's width. -/
  leeway : Nat
  /-- How far two outlines may overlap and still stand clear. -/
  slack : Int
  /-- How much farther from the base a place may lie and still be as near. -/
  near : Int
deriving Inhabited

/-- Where a window put in a block stands: its column and its outline there. -/
structure ColumnPlace where
  /-- Its column, 0 the westmost. -/
  column : Nat
  /-- Its outline there. -/
  outline : WallRect
deriving DecidableEq, Inhabited

/-- How many columns `across` wide the block on a base `width` wide has: as many as fit within the
base's width and `leeway` thousandths of it more, one at least. -/
def columnCount (leeway width across : Nat) : Nat :=
  max 1 (width * (1000 + leeway) / (1000 * across))

/-- The left edge of column `column` of `count`, each `across` wide, edge to edge and centred on
`base`. -/
def columnLeft (base : WallRect) (across count column : Nat) : Int :=
  (base.left + base.right - count * across) / 2 + column * across

/-- The lowest place above `base` in column `column` of `count` that stands clear of the base and of
`others`: on the base's edge, or past the far edge of a window reaching into the column
(`Swf.Wall.firstUp`). -/
def lowest (slack : Int) (base : WallRect) (others : List WallRect)
    (across down count column : Nat) : Option ColumnPlace :=
  (firstUp slack base.top (base :: others) (columnLeft base across count column) across down).map
    fun o => { column := column, outline := o }

/-- The nearer to the base of two places above it, the first when the second is not nearer by more
than `near`. -/
def nearer (near : Int) (p q : ColumnPlace) : ColumnPlace :=
  if q.outline.bottom + near < p.outline.bottom then q else p

/-- Where a window `across` wide and `down` high goes in the block above `base` among `others`. -/
def placeAbove (rule : BlockRule) (base : WallRect) (others : List WallRect)
    (across down : Nat) : Option ColumnPlace :=
  let count := columnCount rule.leeway (base.right - base.left).toNat across
  match (List.range count).filterMap (lowest rule.slack base others across down count) with
  | [] => none
  | p :: ps => some (ps.foldl (nearer rule.near) p)

/-- Where a window drawn `across` wide and `down` high goes in the block on side `side` of `base`
among `others` (the windows besides the base): the nearest to the base of the places its columns
offer that stand clear of the base and of every other window, the westmost on a tie. -/
def columnPlace (rule : BlockRule) (side : BlockSide) (base : WallRect) (others : List WallRect)
    (across down : Nat) : Option ColumnPlace :=
  match side with
  | .above => placeAbove rule base others across down
  | .below =>
    (placeAbove rule (overturned base) (others.map overturned) across down).map fun p =>
      { p with outline := overturned p.outline }

/-! ## Claims -/

/-- A block has one column at least. -/
@[lungo_claim "lungo.law" subject columnCount]
theorem at_least_one_column (leeway width across : Nat) : 1 ≤ columnCount leeway width across :=
  Nat.le_max_left _ _

/-- A block of more than one column is no wider than its base as drawn and the leeway. -/
@[lungo_claim "lungo.law" subject columnCount]
theorem block_within_the_leeway (leeway width across : Nat)
    (h : 1 < columnCount leeway width across) :
    columnCount leeway width across * (1000 * across) ≤ width * (1000 + leeway) := by
  unfold columnCount at h ⊢
  have e : max 1 (width * (1000 + leeway) / (1000 * across)) =
      width * (1000 + leeway) / (1000 * across) := by omega
  rw [e]
  exact Nat.div_mul_le_self _ _

/-- A block has as many columns as fit: one more would be wider than the base and the leeway. -/
@[lungo_claim "lungo.law" subject columnCount]
theorem no_more_columns_fit (leeway width across : Nat) (ha : 0 < across) :
    width * (1000 + leeway) < (columnCount leeway width across + 1) * (1000 * across) := by
  have h := Nat.lt_mul_div_succ (width * (1000 + leeway)) (b := 1000 * across) (by omega)
  have g : width * (1000 + leeway) / (1000 * across) + 1 ≤ columnCount leeway width across + 1 := by
    unfold columnCount; omega
  refine Nat.lt_of_lt_of_le h ?_
  rw [Nat.mul_comm (1000 * across)]
  exact Nat.mul_le_mul_right _ g

theorem lowest_spec (slack : Int) (base : WallRect) (others : List WallRect)
    (across down count column : Nat) (p : ColumnPlace)
    (h : lowest slack base others across down count column = some p) :
    p.column = column ∧
      firstUp slack base.top (base :: others) (columnLeft base across count column) across down =
        some p.outline := by
  obtain ⟨o, ho, rfl⟩ := Option.map_eq_some_iff.mp h
  exact ⟨rfl, ho⟩

theorem nearer_either (near : Int) (p q : ColumnPlace) :
    nearer near p q = p ∨ nearer near p q = q := by
  unfold nearer; split
  · exact .inr rfl
  · exact .inl rfl

theorem foldl_nearer (near : Int) (hn : 0 ≤ near) (ps : List ColumnPlace) : ∀ p,
    ps.foldl (nearer near) p ∈ p :: ps ∧
      (ps.foldl (nearer near) p).outline.bottom ≤ p.outline.bottom ∧
      ∀ q ∈ ps, (ps.foldl (nearer near) p).outline.bottom ≤ q.outline.bottom + near := by
  induction ps with
  | nil => intro p; exact ⟨List.mem_cons_self, Int.le_refl _, fun _ h => by cases h⟩
  | cons x xs ih =>
    intro p
    simp only [List.foldl_cons]
    obtain ⟨a, b, c⟩ := ih (nearer near p x)
    have step : (nearer near p x).outline.bottom ≤ p.outline.bottom ∧
        (nearer near p x).outline.bottom ≤ x.outline.bottom + near := by
      unfold nearer; split <;> constructor <;> omega
    refine ⟨?_, by omega, ?_⟩
    · cases List.mem_cons.mp a with
      | inl e =>
        rw [e]
        cases nearer_either near p x with
        | inl h => rw [h]; exact List.mem_cons_self
        | inr h => rw [h]; exact List.mem_cons_of_mem _ List.mem_cons_self
      | inr t => exact List.mem_cons_of_mem _ (List.mem_cons_of_mem _ t)
    · intro q hq
      cases List.mem_cons.mp hq with
      | inl e => subst e; omega
      | inr t => exact c q t

theorem placeAbove_spec (rule : BlockRule) (base : WallRect) (others : List WallRect)
    (across down : Nat) (p : ColumnPlace)
    (h : placeAbove rule base others across down = some p) :
    p.column < columnCount rule.leeway (base.right - base.left).toNat across ∧
      lowest rule.slack base others across down
        (columnCount rule.leeway (base.right - base.left).toNat across) p.column = some p := by
  unfold placeAbove at h
  dsimp only at h
  split at h
  · cases h
  · rename_i v vs e
    have hp := Option.some.inj h
    have fold : ∀ (ps : List ColumnPlace) q, ps.foldl (nearer rule.near) q ∈ q :: ps := by
      intro ps
      induction ps with
      | nil => intro q; exact List.mem_cons_self
      | cons x xs ih =>
        intro q
        simp only [List.foldl_cons]
        cases List.mem_cons.mp (ih (nearer rule.near q x)) with
        | inl e =>
          rw [e]
          cases nearer_either rule.near q x with
          | inl h => rw [h]; exact List.mem_cons_self
          | inr h => rw [h]; exact List.mem_cons_of_mem _ List.mem_cons_self
        | inr t => exact List.mem_cons_of_mem _ (List.mem_cons_of_mem _ t)
    have m := fold vs v
    rw [hp, ← e] at m
    obtain ⟨c, hc, low⟩ := List.mem_filterMap.mp m
    have : p.column = c := (lowest_spec _ _ _ _ _ _ _ _ low).1
    exact ⟨by rw [this]; exact List.mem_range.mp hc, by rw [this]; exact low⟩

/-- A window put in a block stands clear of the base and of every other window, but for the
slack. -/
@[lungo_claim "lungo.law" subject columnPlace]
theorem placed_clear (rule : BlockRule) (side : BlockSide) (base : WallRect)
    (others : List WallRect) (across down : Nat) (p : ColumnPlace)
    (h : columnPlace rule side base others across down = some p) :
    clearOfAll rule.slack (base :: others) p.outline = true := by
  cases side with
  | above =>
    obtain ⟨_, low⟩ := placeAbove_spec rule base others across down p h
    have free := (firstUp_spec _ _ _ _ _ _ _ (lowest_spec _ _ _ _ _ _ _ _ low).2).2.2.1
    exact free
  | below =>
    obtain ⟨q, hq, rfl⟩ := Option.map_eq_some_iff.mp h
    obtain ⟨_, low⟩ := placeAbove_spec rule _ _ across down q hq
    have free := (firstUp_spec _ _ _ _ _ _ _ (lowest_spec _ _ _ _ _ _ _ _ low).2).2.2.1
    rw [← List.map_cons, Swf.Wall.clear_map_overturned] at free
    exact free

/-- A window put above its base stands above it, and one put below stands below it, however many
stand there: its near edge is at the base's or farther from it. -/
@[lungo_claim "lungo.law" subject columnPlace]
theorem placed_on_its_side (rule : BlockRule) (side : BlockSide) (base : WallRect)
    (others : List WallRect) (across down : Nat) (p : ColumnPlace)
    (h : columnPlace rule side base others across down = some p) :
    match side with
    | .above => base.top ≤ p.outline.bottom
    | .below => p.outline.top ≤ base.bottom := by
  have up (b : WallRect) (os : List WallRect) (q : ColumnPlace)
      (hq : placeAbove rule b os across down = some q) : b.top ≤ q.outline.bottom := by
    obtain ⟨_, low⟩ := placeAbove_spec rule b os across down q hq
    exact (firstUp_spec _ _ _ _ _ _ _ (lowest_spec _ _ _ _ _ _ _ _ low).2).2.1
  cases side with
  | above => exact up base others p h
  | below =>
    obtain ⟨q, hq, rfl⟩ := Option.map_eq_some_iff.mp h
    have := up _ _ q hq
    simp only [overturned] at this ⊢
    omega

/-- A window put in a block stands in one of its columns, as wide as it and as high as asked. -/
@[lungo_claim "lungo.law" subject columnPlace]
theorem placed_in_a_column (rule : BlockRule) (side : BlockSide) (base : WallRect)
    (others : List WallRect) (across down : Nat) (p : ColumnPlace)
    (h : columnPlace rule side base others across down = some p) :
    p.column < columnCount rule.leeway (base.right - base.left).toNat across ∧
      p.outline.left = columnLeft base across
        (columnCount rule.leeway (base.right - base.left).toNat across) p.column ∧
      p.outline.right = p.outline.left + across ∧ p.outline.top = p.outline.bottom + down := by
  cases side with
  | above =>
    obtain ⟨c, low⟩ := placeAbove_spec rule base others across down p h
    have at' := (firstUp_spec _ _ _ _ _ _ _ (lowest_spec _ _ _ _ _ _ _ _ low).2).1
    exact ⟨c, by rw [at'], by rw [at'], by rw [at']⟩
  | below =>
    obtain ⟨q, hq, rfl⟩ := Option.map_eq_some_iff.mp h
    obtain ⟨c, low⟩ := placeAbove_spec rule _ _ across down q hq
    have at' := (firstUp_spec _ _ _ _ _ _ _ (lowest_spec _ _ _ _ _ _ _ _ low).2).1
    refine ⟨c, ?_, ?_, ?_⟩
    · show q.outline.left = _
      rw [at']; rfl
    · show q.outline.right = q.outline.left + _
      rw [at']
    · show -q.outline.bottom = -q.outline.top + _
      rw [at']; dsimp only; omega

/-- There is always a place: no window is turned away. -/
@[lungo_claim "lungo.law" subject columnPlace]
theorem always_placed (rule : BlockRule) (hs : 0 ≤ rule.slack) (side : BlockSide) (base : WallRect)
    (others : List WallRect) (across down : Nat) :
    (columnPlace rule side base others across down).isSome = true := by
  have up (b : WallRect) (os : List WallRect) :
      (placeAbove rule b os across down).isSome = true := by
    have one := at_least_one_column rule.leeway (b.right - b.left).toNat across
    unfold placeAbove
    dsimp only
    split
    · rename_i e
      have := List.filterMap_eq_nil_iff.mp e 0 (List.mem_range.mpr one)
      have some' := always_first_up rule.slack hs b.top (b :: os)
        (columnLeft b across (columnCount rule.leeway (b.right - b.left).toNat across) 0) across down
      unfold lowest at this
      rw [Option.map_eq_none_iff.mp this] at some'
      cases some'
    · rfl
  cases side with
  | above => exact up base others
  | below => simpa [columnPlace] using up (overturned base) (others.map overturned)

/-- No column has a place above the base nearer to it by more than `near`. -/
@[lungo_claim "lungo.law" subject columnPlace]
theorem placed_nearest (rule : BlockRule) (hn : 0 ≤ rule.near) (base : WallRect)
    (others : List WallRect) (across down : Nat) (p : ColumnPlace)
    (h : columnPlace rule .above base others across down = some p) (column : Nat)
    (hc : column < columnCount rule.leeway (base.right - base.left).toNat across) (q : ColumnPlace)
    (hl : lowest rule.slack base others across down
      (columnCount rule.leeway (base.right - base.left).toNat across) column = some q) :
    p.outline.bottom ≤ q.outline.bottom + rule.near := by
  change placeAbove rule base others across down = some p at h
  unfold placeAbove at h
  dsimp only at h
  have m : q ∈ (List.range (columnCount rule.leeway (base.right - base.left).toNat across)).filterMap
      (lowest rule.slack base others across down
        (columnCount rule.leeway (base.right - base.left).toNat across)) :=
    List.mem_filterMap.mpr ⟨column, List.mem_range.mpr hc, hl⟩
  split at h
  · rename_i e'; rw [e'] at m; cases m
  · rename_i v vs e'
    have hp := Option.some.inj h
    obtain ⟨_, l1, l2⟩ := foldl_nearer rule.near hn vs v
    rw [hp] at l1 l2
    rw [e'] at m
    cases List.mem_cons.mp m with
    | inl s => subst s; omega
    | inr t => exact l2 q t

end Swf.Columns
