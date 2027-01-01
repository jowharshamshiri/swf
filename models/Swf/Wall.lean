import Lungo

/-!
The wall the world makes when it is cut open at its seam, opposite its middle: a plane without end,
on which every window's outline is a rectangle. A place for a window is looked for on the wall,
never asking whether the world is large enough to hold it there; the world is fitted to its windows
afterwards (`Swf.World.fitAxis`), so a place is always found, and no window comes round the world
to the other side of what it was put beside.

The wall is measured in whole ticks, a small part of a world unit the host chooses, so what is
proved of it is about exact numbers. Two outlines stand clear of each other when one ends before
the other starts along either axis, but for a `slack`: the rounding a drawn outline carries.
-/
namespace Swf.Wall

/-- A window's outline on the wall, in ticks: across from left to right, up from bottom to top. -/
structure WallRect where
  /-- Its left edge. -/
  left : Int
  /-- Its right edge. -/
  right : Int
  /-- Its bottom edge. -/
  bottom : Int
  /-- Its top edge. -/
  top : Int
deriving DecidableEq, Inhabited

/-- Two outlines stand clear of each other across, but for `slack`. -/
def asideOf (slack : Int) (a b : WallRect) : Bool :=
  decide (a.right ≤ b.left + slack) || decide (b.right ≤ a.left + slack)

/-- Two outlines stand clear of each other up and down, but for `slack`. -/
def overOf (slack : Int) (a b : WallRect) : Bool :=
  decide (a.top ≤ b.bottom + slack) || decide (b.top ≤ a.bottom + slack)

/-- Two outlines stand clear of each other on the wall, but for `slack`. -/
def clearOf (slack : Int) (a b : WallRect) : Bool := asideOf slack a b || overOf slack a b

/-- An outline is clear of every one of `windows`, but for `slack`. -/
def clearOfAll (slack : Int) (windows : List WallRect) (a : WallRect) : Bool :=
  windows.all fun o => clearOf slack a o

/-- The wall upside down: what stood above stands below. -/
def overturned (a : WallRect) : WallRect :=
  { left := a.left, right := a.right, bottom := -a.top, top := -a.bottom }

theorem overturned_twice (a : WallRect) : overturned (overturned a) = a := by
  cases a; simp [overturned]

theorem clear_overturned (slack : Int) (a b : WallRect) :
    clearOf slack (overturned a) (overturned b) = clearOf slack a b := by
  simp only [clearOf, asideOf, overOf, overturned]
  congr 1
  rw [Bool.or_comm]
  congr 1 <;> exact decide_eq_decide.mpr (by omega)

/-- The wall turned on its side: what stood to the right stands above. -/
def transposed (a : WallRect) : WallRect :=
  { left := a.bottom, right := a.top, bottom := a.left, top := a.right }

theorem transposed_twice (a : WallRect) : transposed (transposed a) = a := rfl

theorem clear_transposed (slack : Int) (a b : WallRect) :
    clearOf slack (transposed a) (transposed b) = clearOf slack a b :=
  Bool.or_comm (overOf slack a b) (asideOf slack a b)

theorem clear_map (slack : Int) (turn : WallRect → WallRect)
    (keeps : ∀ a b, clearOf slack (turn a) (turn b) = clearOf slack a b) (ws : List WallRect)
    (a : WallRect) : clearOfAll slack (ws.map turn) (turn a) = clearOfAll slack ws a := by
  unfold clearOfAll
  rw [List.all_map]
  congr 1
  funext o
  exact keeps a o

theorem clear_map_overturned (slack : Int) (ws : List WallRect) (a : WallRect) :
    clearOfAll slack (ws.map overturned) a = clearOfAll slack ws (overturned a) := by
  unfold clearOfAll
  rw [List.all_map]
  congr 1
  funext o
  have := clear_overturned slack (overturned a) o
  rw [overturned_twice] at this
  exact this

/-! ## The first free place along a line -/

/-- The bottom edges a window going up from `start` between `left` and `left + across` is offered:
`start`, and past the top edge of each of `windows` that reaches between them and ends above it. -/
def offersUp (slack start : Int) (windows : List WallRect) (left : Int) (across : Nat) : List Int :=
  start :: (windows.filter fun o =>
    !asideOf slack { left := left, right := left + across, bottom := start, top := start } o &&
      decide (start ≤ o.top)).map (·.top)

/-- The least of `v` and `vs`. -/
def leastOf (v : Int) (vs : List Int) : Int := vs.foldl min v

/-- The lowest place at `start` or above it, `across` wide from `left` and `down` high, that stands
clear of every one of `windows`: at `start`, or edge to edge past one of them. None when every
place offered is covered, which is never (`always_first_up`). -/
def firstUp (slack start : Int) (windows : List WallRect) (left : Int) (across down : Nat) :
    Option WallRect :=
  let stand (b : Int) : WallRect :=
    { left := left, right := left + across, bottom := b, top := b + down }
  match (offersUp slack start windows left across).filter fun b =>
      clearOfAll slack windows (stand b) with
  | [] => none
  | v :: vs => some (stand (leastOf v vs))

theorem leastOf_mem (vs : List Int) : ∀ v, leastOf v vs ∈ v :: vs := by
  induction vs with
  | nil => intro v; exact List.mem_cons_self
  | cons x xs ih =>
    intro v
    have h := ih (min v x)
    show leastOf (min v x) xs ∈ _
    cases List.mem_cons.mp h with
    | inl e =>
      rw [e]
      rcases Int.le_total v x with l | l
      · rw [Int.min_eq_left l]; exact List.mem_cons_self
      · rw [Int.min_eq_right l]; exact List.mem_cons_of_mem _ List.mem_cons_self
    | inr m => exact List.mem_cons_of_mem _ (List.mem_cons_of_mem _ m)

theorem leastOf_le (vs : List Int) : ∀ v, ∀ x ∈ v :: vs, leastOf v vs ≤ x := by
  induction vs with
  | nil => intro v x hx; cases List.mem_singleton.mp hx; exact Int.le_refl _
  | cons y ys ih =>
    intro v x hx
    have base := ih (min v y) (min v y) List.mem_cons_self
    show leastOf (min v y) ys ≤ x
    cases List.mem_cons.mp hx with
    | inl e => subst e; omega
    | inr m =>
      cases List.mem_cons.mp m with
      | inl e => subst e; omega
      | inr t => exact ih (min v y) x (List.mem_cons_of_mem _ t)

theorem foldl_max_spec (ws : List WallRect) : ∀ m : Int,
    (m ≤ ws.foldl (fun m o => max m o.top) m ∧
      ∀ o ∈ ws, o.top ≤ ws.foldl (fun m o => max m o.top) m) ∧
    (ws.foldl (fun m o => max m o.top) m = m ∨
      ∃ o ∈ ws, ws.foldl (fun m o => max m o.top) m = o.top) := by
  induction ws with
  | nil => intro m; exact ⟨⟨Int.le_refl _, fun _ h => by cases h⟩, .inl rfl⟩
  | cons x xs ih =>
    intro m
    simp only [List.foldl_cons]
    obtain ⟨⟨a, b⟩, c⟩ := ih (max m x.top)
    refine ⟨⟨by omega, ?_⟩, ?_⟩
    · intro o ho
      cases List.mem_cons.mp ho with
      | inl e => subst e; omega
      | inr t => exact b o t
    · cases c with
      | inl e =>
        rcases Int.le_total m x.top with l | l
        · right; exact ⟨x, List.mem_cons_self, by omega⟩
        · left; omega
      | inr t => obtain ⟨o, ho, e⟩ := t; exact .inr ⟨o, List.mem_cons_of_mem _ ho, e⟩

/-- What the first place up is: between the lines it was asked for, at `start` or above it, clear of
every window, at `start` or edge to edge on one of them. -/
theorem firstUp_spec (slack start : Int) (windows : List WallRect) (left : Int)
    (across down : Nat) (p : WallRect)
    (h : firstUp slack start windows left across down = some p) :
    p = { left := left, right := left + across, bottom := p.bottom, top := p.bottom + down } ∧
      start ≤ p.bottom ∧ clearOfAll slack windows p = true ∧
      (p.bottom = start ∨ ∃ o ∈ windows, p.bottom = o.top) := by
  unfold firstUp at h
  dsimp only at h
  split at h
  · cases h
  · rename_i v vs e
    have hp := (Option.some.inj h).symm
    have m := leastOf_mem vs v
    rw [← e] at m
    obtain ⟨m1, m2⟩ := List.mem_filter.mp m
    generalize leastOf v vs = b at *
    subst hp
    refine ⟨rfl, ?_, m2, ?_⟩
    · show start ≤ b
      cases List.mem_cons.mp m1 with
      | inl s => omega
      | inr t =>
        obtain ⟨o, ho, rfl⟩ := List.mem_map.mp t
        have := (List.mem_filter.mp ho).2
        simp only [Bool.and_eq_true, decide_eq_true_eq] at this
        exact this.2
    · cases List.mem_cons.mp m1 with
      | inl s => exact .inl s
      | inr t =>
        obtain ⟨o, ho, rfl⟩ := List.mem_map.mp t
        exact .inr ⟨o, (List.mem_filter.mp ho).1, rfl⟩

/-- Going up there is always a place: past everything reaching between the lines. -/
theorem always_first_up (slack : Int) (hs : 0 ≤ slack) (start : Int) (windows : List WallRect)
    (left : Int) (across down : Nat) :
    (firstUp slack start windows left across down).isSome = true := by
  let into := windows.filter fun o =>
    !asideOf slack { left := left, right := left + across, bottom := start, top := start } o &&
      decide (start ≤ o.top)
  obtain ⟨⟨above, past⟩, which⟩ := foldl_max_spec into start
  let far := into.foldl (fun m o => max m o.top) start
  have offered : far ∈ offersUp slack start windows left across := by
    unfold offersUp
    cases which with
    | inl e => rw [show far = start from e]; exact List.mem_cons_self
    | inr t =>
      obtain ⟨o, ho, e⟩ := t
      exact List.mem_cons_of_mem _ (List.mem_map.mpr ⟨o, ho, e.symm⟩)
  have free : clearOfAll slack windows
      { left := left, right := left + across, bottom := far, top := far + down } = true := by
    unfold clearOfAll
    rw [List.all_eq_true]
    intro o t
    by_cases aside : asideOf slack
        { left := left, right := left + across, bottom := start, top := start } o = true
    · have : asideOf slack
          { left := left, right := left + across, bottom := far, top := far + down } o = true := aside
      simp [clearOf, this]
    · have low : o.top ≤ far := by
        by_cases up : start ≤ o.top
        · exact past o (List.mem_filter.mpr ⟨t, by simp [aside, up]⟩)
        · have := above; omega
      have : o.top ≤ far + slack := by omega
      simp [clearOf, overOf, this]
  have mem : far ∈ (offersUp slack start windows left across).filter fun b =>
      clearOfAll slack windows
        { left := left, right := left + across, bottom := b, top := b + down } :=
    List.mem_filter.mpr ⟨offered, free⟩
  unfold firstUp
  dsimp only
  split
  · rename_i e; rw [e] at mem; cases mem
  · rfl

end Swf.Wall
