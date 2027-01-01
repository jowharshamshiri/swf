import Lungo
import Swf.Wall

/-!
A place of its own, for a window that belongs to nothing in the room: a stretch of the wall, from
its top to its bottom, in which nothing else stands. The places so stand side by side in a row, and
what comes to belong to a window has the whole height above it and below it.

It is looked for from where the reader looks (`look`, the middle a window there would have): there,
or against the left or the right of one of the stretches the windows take (`offersAcross`), each
given by the host with the room it wants kept free beside it. The nearest of them in which the
window stands clear of every stretch is taken, the first on a tie (`rowPlace`). Past the last stretch
the wall is free without end, so there is always one; the world is then fitted to hold it.
-/
namespace Swf.Row

/-- A stretch of the wall a window takes, in ticks, with the room to keep free beside it. -/
structure Stretch where
  /-- Where it starts. -/
  first : Int
  /-- Where it ends. -/
  last : Int
deriving DecidableEq, Inhabited

/-- A window `across` wide standing from `left` is clear of every stretch, but for `slack`. -/
def freeAt (slack : Int) (taken : List Stretch) (across : Nat) (left : Int) : Bool :=
  taken.all fun s => decide (left + across ≤ s.first + slack) || decide (s.last ≤ left + slack)

/-- Where a window `across` wide is tried, by its left edge: looked at, then against the right and
the left of each stretch. -/
def offersAcross (taken : List Stretch) (look : Int) (across : Nat) : List Int :=
  (look - across / 2) :: taken.flatMap fun s => [s.last, s.first - across]

/-- How far a window `across` wide standing from `left` is from where the reader looks. -/
def away (look : Int) (across : Nat) (left : Int) : Nat := (left + across / 2 - look).natAbs

/-- The nearer of two places to where the reader looks, the first on a tie. -/
def nearerTo (look : Int) (across : Nat) (a b : Int) : Int :=
  if away look across b < away look across a then b else a

/-- Where a window `across` wide that belongs to nothing stands, by its left edge, among the
stretches `taken`. -/
def rowPlace (slack : Int) (taken : List Stretch) (look : Int) (across : Nat) : Option Int :=
  match (offersAcross taken look across).filter (freeAt slack taken across) with
  | [] => none
  | v :: vs => some (vs.foldl (nearerTo look across) v)

/-! ## Claims -/

theorem foldl_nearerTo (look : Int) (across : Nat) (vs : List Int) : ∀ v,
    vs.foldl (nearerTo look across) v ∈ v :: vs ∧
      ∀ q ∈ v :: vs, away look across (vs.foldl (nearerTo look across) v) ≤ away look across q := by
  induction vs with
  | nil => intro v; exact ⟨List.mem_cons_self, fun q h => by cases List.mem_singleton.mp h; exact Nat.le_refl _⟩
  | cons x xs ih =>
    intro v
    simp only [List.foldl_cons]
    obtain ⟨a, b⟩ := ih (nearerTo look across v x)
    have step : (nearerTo look across v x = v ∨ nearerTo look across v x = x) ∧
        away look across (nearerTo look across v x) ≤ away look across v ∧
        away look across (nearerTo look across v x) ≤ away look across x := by
      unfold nearerTo; split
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

theorem last_of_all (taken : List Stretch) : ∀ m : Int,
    (∀ s ∈ taken, s.last ≤ taken.foldl (fun m s => max m s.last) m) ∧
      m ≤ taken.foldl (fun m s => max m s.last) m ∧
      (taken.foldl (fun m s => max m s.last) m = m ∨
        ∃ s ∈ taken, taken.foldl (fun m s => max m s.last) m = s.last) := by
  induction taken with
  | nil => intro m; exact ⟨fun _ h => (by cases h), Int.le_refl _, .inl rfl⟩
  | cons x xs ih =>
    intro m
    simp only [List.foldl_cons]
    obtain ⟨a, b, c⟩ := ih (max m x.last)
    refine ⟨?_, by omega, ?_⟩
    · intro s hs
      cases List.mem_cons.mp hs with
      | inl e => subst e; omega
      | inr t => exact a s t
    · cases c with
      | inl e =>
        rcases Int.le_total m x.last with l | l
        · right; exact ⟨x, List.mem_cons_self, by omega⟩
        · left; omega
      | inr t => obtain ⟨s, hs, e⟩ := t; exact .inr ⟨s, List.mem_cons_of_mem _ hs, e⟩

/-- A window in a place of its own has nothing above it, below it or within the room beside it. -/
@[lungo_claim "lungo.law" subject rowPlace]
theorem row_place_is_free (slack : Int) (taken : List Stretch) (look : Int) (across : Nat)
    (left : Int) (h : rowPlace slack taken look across = some left) :
    freeAt slack taken across left = true := by
  unfold rowPlace at h
  split at h
  · cases h
  · rename_i v vs e
    have m := (foldl_nearerTo look across vs v).1
    rw [Option.some.inj h, ← e] at m
    exact (List.mem_filter.mp m).2

/-- None of the places tried that is free is nearer to where the reader looks. -/
@[lungo_claim "lungo.law" subject rowPlace]
theorem row_place_is_nearest (slack : Int) (taken : List Stretch) (look : Int) (across : Nat)
    (left : Int) (h : rowPlace slack taken look across = some left) (q : Int)
    (hq : q ∈ offersAcross taken look across) (hf : freeAt slack taken across q = true) :
    away look across left ≤ away look across q := by
  unfold rowPlace at h
  have m : q ∈ (offersAcross taken look across).filter (freeAt slack taken across) :=
    List.mem_filter.mpr ⟨hq, hf⟩
  split at h
  · rename_i e; rw [e] at m; cases m
  · rename_i v vs e
    rw [e] at m
    have := (foldl_nearerTo look across vs v).2 q m
    rw [Option.some.inj h] at this
    exact this

/-- There is always a place of its own. -/
@[lungo_claim "lungo.law" subject rowPlace]
theorem row_place_always (slack : Int) (hs : 0 ≤ slack) (taken : List Stretch) (look : Int)
    (across : Nat) : (rowPlace slack taken look across).isSome = true := by
  obtain ⟨a, b, c⟩ := last_of_all taken (look - across / 2)
  have offered : taken.foldl (fun m s => max m s.last) (look - across / 2) ∈
      offersAcross taken look across := by
    unfold offersAcross
    cases c with
    | inl e => rw [e]; exact List.mem_cons_self
    | inr t =>
      obtain ⟨s, hs', e⟩ := t
      rw [e]
      exact List.mem_cons_of_mem _ (List.mem_flatMap.mpr ⟨s, hs', List.mem_cons_self⟩)
  have free : freeAt slack taken across
      (taken.foldl (fun m s => max m s.last) (look - across / 2)) = true := by
    unfold freeAt
    rw [List.all_eq_true]
    intro s hs'
    have : s.last ≤ taken.foldl (fun m s => max m s.last) (look - across / 2) + slack := by
      have := a s hs'; omega
    simp [this]
  have m : _ ∈ (offersAcross taken look across).filter (freeAt slack taken across) :=
    List.mem_filter.mpr ⟨offered, free⟩
  unfold rowPlace
  split
  · rename_i e; rw [e] at m; cases m
  · rfl

end Swf.Row
