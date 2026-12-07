import Lungo
import Swf.Spaces

/-!
A window's attention: what a host says a window wants of the person while it wants it, a tone
and a sentence, or nothing. The scene holds each node's mark beside its record, as it holds the
selection and the focus, never in the reader's history. This model decides which requests set or
clear a mark, what a sentence may be, and which marks a commit keeps: a mark is set only on an
active node with a sentence that can be written on one line of a title bar; a node has one mark
at most, set again in its place and cleared on request; and a mark lasts exactly as long as its node
is active, so archiving, deleting or undoing a node away drops it, and nothing brings it back but
the host setting it again. The package checks the request's shape, reads which nodes are active
and draws the marks; this model decides.
-/
namespace Swf.Attention

open Swf.Spaces (jsSpace utf16Units)

/-! ## Marks -/

/-- What a mark says of its window. -/
inductive Tone where
  /-- It waits on the person: an answer, a choice, a permission. -/
  | waiting
  /-- Something happened that the person should see. -/
  | alert
deriving DecidableEq, Inhabited

/-- The longest sentence a mark can say, in UTF-16 code units. -/
def maxSentenceLength : Nat := 200

/-- A character that breaks a sentence's line: a control character, or a line or paragraph
separator. -/
def breaksLine (c : Char) : Bool :=
  let v := c.val
  v < 0x20 || (0x7F ≤ v && v ≤ 0x9F) || v = 0x2028 || v = 0x2029

/-- Why a sentence cannot be a mark's. -/
inductive SentenceIssue where
  /-- There is no sentence: none given, or only spaces. -/
  | missing
  /-- It starts or ends with spaces. -/
  | padded
  /-- It holds a control character or a line break: a mark says one line. -/
  | broken
  /-- It is longer than `max` characters. -/
  | tooLong (max : Nat)

/-- Why characters cannot be a mark's sentence, or none when they can. -/
def sentenceIssueOf (cs : List Char) : Option SentenceIssue :=
  if cs.all jsSpace then some .missing
  else if cs.head?.any jsSpace || cs.getLast?.any jsSpace then some .padded
  else if cs.any breaksLine then some .broken
  else if utf16Units cs > maxSentenceLength then some (.tooLong maxSentenceLength)
  else none

/-- A node's mark. -/
structure Mark where
  /-- The node it is on. -/
  node : String
  tone : Tone
  /-- What it says, on one line. -/
  sentence : String
deriving DecidableEq, Inhabited

/-- Where the node a request names stands in the scene. -/
inductive NodeState where
  /-- No node has the ID. -/
  | absent
  /-- It is archived: no part of the active scene. -/
  | archived
  /-- It is part of the active scene. -/
  | active
deriving DecidableEq

/-- What a host asks of a node's mark. -/
inductive AttentionRequest where
  /-- Mark `node` with `tone` and `sentence`, in place of any mark it has. -/
  | set (node : String) (tone : Tone) (sentence : String)
  /-- Clear `node`'s mark, if it has one. -/
  | clear (node : String)

/-- Why a request is refused. -/
inductive AttentionRefusal where
  /-- No node has the ID. -/
  | unknown
  /-- The node is archived: only an active node is marked. -/
  | archived
  /-- The sentence cannot be a mark's. -/
  | sentence (issue : SentenceIssue)

/-- What a request comes to: refused, or the marks after it. -/
inductive AttentionStep where
  | refused (why : AttentionRefusal)
  | marked (marks : Array Mark)

/-- `marks` without `node`'s. -/
def clearIn (marks : List Mark) (node : String) : List Mark := marks.filter (·.node != node)

/-- `m` set in `marks`: in place of its node's first mark, any other of its node's dropped, or after
every mark when its node has none. -/
def setIn : List Mark → Mark → List Mark
  | [], m => [m]
  | o :: rest, m => if o.node = m.node then m :: clearIn rest m.node else o :: setIn rest m

/-- What a request does to the marks, given where its node stands. A request naming no node is
refused; setting a mark needs an active node and a sentence that can be a mark's, and puts it in
place of the node's mark or after the others; clearing takes the node's mark away, and is a request
an archived node takes too, having none. -/
def attentionStep (marks : Array Mark) (r : AttentionRequest) (node : NodeState) : AttentionStep :=
  match node, r with
  | .absent, _ => .refused .unknown
  | _, .clear n => .marked (clearIn marks.toList n).toArray
  | .archived, .set .. => .refused .archived
  | .active, .set n t s =>
    match sentenceIssueOf s.toList with
    | some i => .refused (.sentence i)
    | none => .marked (setIn marks.toList ⟨n, t, s⟩).toArray

/-- The marks a commit keeps: those whose node is active after it, in their order. `active` names
the active nodes, at least every marked one that is. -/
def attentionSettle (marks : Array Mark) (active : Array String) : Array Mark :=
  (marks.toList.filter fun m => active.toList.contains m.node).toArray

/-! ## Invariants -/

/-- A node's mark among `marks`, if it has one. -/
def markOf (marks : List Mark) (node : String) : Option Mark := marks.find? (·.node == node)

/-- Every node has one mark at most. -/
def OneEach (marks : List Mark) : Prop := (marks.map (·.node)).Nodup

theorem markOf_clearIn_same (marks : List Mark) (n : String) : markOf (clearIn marks n) n = none := by
  induction marks with
  | nil => rfl
  | cons o rest ih =>
    unfold markOf clearIn at *
    by_cases h : o.node = n <;> simp_all

theorem markOf_clearIn_other (marks : List Mark) (n o : String) (h : o ≠ n) :
    markOf (clearIn marks n) o = markOf marks o := by
  induction marks with
  | nil => rfl
  | cons x rest ih =>
    unfold markOf clearIn at *
    by_cases hx : x.node = n
    · have : x.node ≠ o := by rw [hx]; exact fun e => h e.symm
      simp_all
    · simp_all [List.find?_cons]

theorem markOf_setIn_same (marks : List Mark) (m : Mark) : markOf (setIn marks m) m.node = some m := by
  induction marks with
  | nil => simp [setIn, markOf]
  | cons o rest ih =>
    unfold setIn
    by_cases h : o.node = m.node
    · simp [h, markOf]
    · simp only [h, ite_false]
      unfold markOf at *
      simp [h, ih]

theorem markOf_setIn_other (marks : List Mark) (m : Mark) (n : String) (hn : n ≠ m.node) :
    markOf (setIn marks m) n = markOf marks n := by
  induction marks with
  | nil =>
    have : m.node ≠ n := fun e => hn e.symm
    simp [setIn, markOf, this]
  | cons o rest ih =>
    unfold setIn
    by_cases h : o.node = m.node
    · have hm : m.node ≠ n := fun e => hn e.symm
      have ho : o.node ≠ n := by rw [h]; exact hm
      have := markOf_clearIn_other rest m.node n hn
      simp only [h, ite_true]
      unfold markOf at *
      simp [hm, ho, this]
    · simp only [h, ite_false]
      unfold markOf at *
      by_cases ho : o.node = n <;> simp [ho, ih]

theorem nodes_clearIn (marks : List Mark) (n : String) (x : String)
    (hx : x ∈ (clearIn marks n).map (·.node)) : x ≠ n ∧ x ∈ marks.map (·.node) := by
  simp only [clearIn, List.mem_map, List.mem_filter, bne_iff_ne, ne_eq] at hx
  obtain ⟨m, ⟨hm, hne⟩, rfl⟩ := hx
  exact ⟨hne, List.mem_map.2 ⟨m, hm, rfl⟩⟩

theorem oneEach_sublist {a b : List Mark} (s : a.Sublist b) (h : OneEach b) : OneEach a :=
  (s.map _).nodup h

theorem oneEach_clearIn (marks : List Mark) (n : String) (h : OneEach marks) :
    OneEach (clearIn marks n) :=
  oneEach_sublist List.filter_sublist h

theorem nodes_setIn (marks : List Mark) (m : Mark) (x : String)
    (hx : x ∈ (setIn marks m).map (·.node)) : x = m.node ∨ x ∈ marks.map (·.node) := by
  induction marks with
  | nil => simp [setIn] at hx; exact .inl hx
  | cons o rest ih =>
    unfold setIn at hx
    by_cases h : o.node = m.node
    · simp only [h, ite_true, List.map_cons, List.mem_cons] at hx
      rcases hx with hx | hx
      · exact .inl hx
      · exact .inr (List.mem_cons_of_mem _ (nodes_clearIn rest m.node x hx).2)
    · simp only [h, ite_false, List.map_cons, List.mem_cons] at hx
      rcases hx with hx | hx
      · exact .inr (by simp [hx])
      · rcases ih hx with e | e
        · exact .inl e
        · exact .inr (List.mem_cons_of_mem _ e)

theorem oneEach_setIn (marks : List Mark) (m : Mark) (h : OneEach marks) : OneEach (setIn marks m) := by
  induction marks with
  | nil => simp [setIn, OneEach]
  | cons o rest ih =>
    unfold OneEach at h
    simp only [List.map_cons, List.nodup_cons] at h
    unfold setIn
    by_cases ho : o.node = m.node
    · simp only [ho, ite_true, OneEach, List.map_cons, List.nodup_cons]
      exact ⟨fun hm => (nodes_clearIn rest m.node m.node hm).1 rfl, oneEach_clearIn rest m.node h.2⟩
    · simp only [ho, ite_false, OneEach, List.map_cons, List.nodup_cons]
      refine ⟨fun hm => ?_, ih h.2⟩
      rcases nodes_setIn rest m o.node hm with e | e
      · exact ho e
      · exact h.1 e

/-- A request naming no node is refused, whatever it asks. -/
@[lungo_claim "lungo.law" subject attentionStep]
theorem unknown_refused (marks : Array Mark) (r : AttentionRequest) :
    attentionStep marks r .absent = .refused .unknown := by
  cases r <;> rfl

/-- A mark is set only on an active node, and only with a sentence that can be a mark's: one that
is not blank, starts and ends with no space, breaks no line and is at most `maxSentenceLength`
long. -/
@[lungo_claim "lungo.law" subject attentionStep]
theorem set_only_valid (marks after : Array Mark) (n : String) (t : Tone) (s : String)
    (st : NodeState) (h : attentionStep marks (.set n t s) st = .marked after) :
    st = .active ∧ sentenceIssueOf s.toList = none := by
  cases st with
  | absent => simp [attentionStep] at h
  | archived => simp [attentionStep] at h
  | active =>
    refine ⟨rfl, ?_⟩
    simp only [attentionStep] at h
    split at h
    · cases h
    · assumption

/-- Setting a valid mark on an active node marks it with exactly that, and leaves every other
node's mark as it was. -/
@[lungo_claim "lungo.law" subject attentionStep]
theorem set_marks (marks : Array Mark) (n : String) (t : Tone) (s : String)
    (hs : sentenceIssueOf s.toList = none) :
    ∃ after, attentionStep marks (.set n t s) .active = .marked after ∧
      markOf after.toList n = some ⟨n, t, s⟩ ∧
      ∀ o, o ≠ n → markOf after.toList o = markOf marks.toList o := by
  refine ⟨(setIn marks.toList ⟨n, t, s⟩).toArray, ?_, ?_, ?_⟩
  · simp [attentionStep, hs]
  · exact markOf_setIn_same marks.toList ⟨n, t, s⟩
  · intro o ho
    exact markOf_setIn_other marks.toList ⟨n, t, s⟩ o ho

/-- Clearing takes a known node's mark away, and leaves every other node's mark as it was. -/
@[lungo_claim "lungo.law" subject attentionStep]
theorem clear_clears (marks : Array Mark) (n : String) (st : NodeState) (hs : st ≠ .absent) :
    ∃ after, attentionStep marks (.clear n) st = .marked after ∧ markOf after.toList n = none ∧
      ∀ o, o ≠ n → markOf after.toList o = markOf marks.toList o := by
  refine ⟨(clearIn marks.toList n).toArray, ?_, ?_, ?_⟩
  · cases st with
    | absent => exact absurd rfl hs
    | archived => rfl
    | active => rfl
  · exact markOf_clearIn_same marks.toList n
  · intro o ho
    exact markOf_clearIn_other marks.toList n o ho

/-- A node has one mark at most, after every request. -/
@[lungo_claim "lungo.law" subject attentionStep]
theorem one_mark_each (marks after : Array Mark) (r : AttentionRequest) (st : NodeState)
    (h1 : OneEach marks.toList) (h : attentionStep marks r st = .marked after) :
    OneEach after.toList := by
  match st, r with
  | .absent, r => cases r <;> simp [attentionStep] at h
  | .archived, .set .. => simp [attentionStep] at h
  | .archived, .clear n =>
    simp only [attentionStep, AttentionStep.marked.injEq] at h
    subst h
    simpa using oneEach_clearIn marks.toList n h1
  | .active, .clear n =>
    simp only [attentionStep, AttentionStep.marked.injEq] at h
    subst h
    simpa using oneEach_clearIn marks.toList n h1
  | .active, .set n t s =>
    simp only [attentionStep] at h
    split at h
    · cases h
    · simp only [AttentionStep.marked.injEq] at h
      subst h
      simpa using oneEach_setIn marks.toList _ h1

/-- A commit keeps exactly the marks whose node is active, in their order. -/
@[lungo_claim "lungo.law" subject attentionSettle]
theorem settle_keeps_active (marks : Array Mark) (active : Array String) (m : Mark) :
    m ∈ (attentionSettle marks active).toList ↔ m ∈ marks.toList ∧ m.node ∈ active.toList := by
  simp [attentionSettle, List.mem_filter]

/-- Settling keeps one mark at most for each node. -/
@[lungo_claim "lungo.law" subject attentionSettle]
theorem settle_one_each (marks : Array Mark) (active : Array String) (h : OneEach marks.toList) :
    OneEach (attentionSettle marks active).toList := by
  simpa [attentionSettle] using oneEach_sublist List.filter_sublist h

end Swf.Attention
