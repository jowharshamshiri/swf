import Lungo
import Swf.Room
import Swf.AppComposition

/-!
Grouping windows, as a vector editor groups shapes. Windows, and groups of them, are gathered into
a group, which is then selected, moved and snapped as one shape; a group is broken apart again by
ungrouping it, and groups nest. A group is a node of the scene of its own kind, standing in one
group that is never dissolved (the root: the room's own group, or the workspace's); its members are
its child nodes, windows and groups.

The selection holds windows only. A group is selected when every window it holds is: a press on a
window selects the outermost group it stands in (`pressSelect`), so a drag of any member moves the
group; a press on a window already selected keeps the selection, so the drag moves everything
selected. A member is worked on alone by entering its group, as Keynote and PowerPoint do: a press
and release on a window of the group that is the whole selection selects the member of that group
the window stands in (`tapSelect`), one level in at each press; from there a press on another member
of the same group selects that member, and a press outside it the outermost group there.

Grouping (`groupPlan`) gathers what is selected, each wholly selected group as one member, into a
new group, made in the innermost group that holds them all. Ungrouping (`ungroupPlan`) dissolves
each wholly selected group by one level: its members go to its parent. Whenever members leave a
group, by grouping or by their windows closing, the groups left behind are tidied (`tidy`): a group
left with no window is removed, and a group left with one member is dissolved, its member taking
its place. A group of the selection moves as one shape (`moveTogether`): every member by the same
turn round the camera and the same rise, and nearer or farther by the same distance, which the
room's floor limits as one: the group stops at a wall when its member nearest that wall reaches it.
-/
namespace Swf.Grouping

open Swf.Room (RoomPlace RoomLimits keepInRoom keepWithin)
open Swf.Order (floatKey)

/-- A node of the tree grouping weighs: a window, or a group. -/
structure GroupNode where
  /-- The node's ID. -/
  id : String
  /-- A group (true), or a window (false). -/
  group : Bool
  /-- Its parent's ID: the root, or a group; `none` for a node standing nowhere. -/
  parentId : Option String

/-- The windows and groups standing in one root group, every one below it, in the scene's order. -/
structure GroupTree where
  /-- The group every other stands in, which is never dissolved: the room's own group. -/
  root : String
  /-- Every window and group below the root; the root itself is not among them. -/
  nodes : Array GroupNode

/-- What grouping or ungrouping the selection does, or why it cannot be done. -/
inductive GroupingPlan where
  /-- Nothing changes: `field` names the argument at fault (`selection` or `windowIds`), `reason`
  says why, in English. -/
  | refused (field : String) (reason : String)
  /-- `members` (windows and groups, in the selection's order) go into a new group `id`, made in
  `parentId` (the root or a group); then the groups `dissolved` are dissolved, each member going to
  its parent, and the groups `removed` (with no window left) removed. -/
  | group (members : Array String) (id : String) (parentId : String) (dissolved : Array String)
      (removed : Array String)
  /-- Each group of `groups` is dissolved: its members go to its parent, at its place. -/
  | ungroup (groups : Array String)

/-- What tidying a tree does: the groups `dissolved` (one member left, which takes the group's
place) and the groups `removed` (no window left; only the outermost of such groups, each removed
with every empty group in it). -/
structure Tidy where
  /-- Groups left with exactly one member. -/
  dissolved : Array String
  /-- Groups left with no window, outermost first: each goes with every group in it. -/
  removed : Array String

def GroupTree.node? (t : GroupTree) (id : String) : Option GroupNode := t.nodes.find? (·.id == id)

/-- Whether `id` is a group below the root. -/
def GroupTree.isGroup (t : GroupTree) (id : String) : Bool :=
  match t.node? id with
  | some n => n.group
  | none => false

/-- Whether `id` is a window below the root. -/
def GroupTree.isWindow (t : GroupTree) (id : String) : Bool :=
  match t.node? id with
  | some n => !n.group
  | none => false

/-- The groups a node stands in, below the root, the innermost first, climbing at most `n` steps. -/
def climb (t : GroupTree) : Nat → String → List String
  | 0, _ => []
  | n + 1, id =>
    match (t.node? id).bind (·.parentId) with
    | some p => if p != t.root && t.isGroup p then p :: climb t n p else []
    | none => []

/-- The groups a node stands in, below the root, the innermost first. A tree has no more levels
than nodes, so climbing as many steps as there are nodes reaches the root. -/
def ancestors (t : GroupTree) (id : String) : List String := climb t t.nodes.size id

/-- The windows `u` holds: itself, when it is a window; every window in it, when it is a group. -/
def windowsOf (t : GroupTree) (u : String) : List String :=
  (t.nodes.toList.filter (fun n => !n.group && (n.id == u || (ancestors t n.id).contains u))).map (·.id)

/-- The innermost group that holds every one of `ids` (strictly: never one of them), or `none` when
only the root does. -/
def commonGroup (t : GroupTree) : List String → Option String
  | [] => none
  | x :: rest => (ancestors t x).find? (fun g => rest.all (fun y => (ancestors t y).contains g))

/-- Of a node `x` and the groups it stands in (`up`, the innermost first), the one standing directly
in `c`; the outermost when `c` is none of them. -/
def towards (c : String) (x : String) : List String → String
  | [] => x
  | y :: rest => if y == c then x else towards c y rest

/-- What a press on window `w` selects, seen from the group `ctx` the selection stands in (`none`:
the root): the member of `ctx` that holds `w` when `ctx` holds it, else the outermost group `w`
stands in, or `w` itself when it stands in none. -/
def unitOf (t : GroupTree) (ctx : Option String) (w : String) : String :=
  towards (ctx.getD t.root) w (ancestors t w)

/-- The windows a press on `w` selects, `w` first: the windows of its unit (`unitOf`). -/
def unitWindows (t : GroupTree) (ctx : Option String) (w : String) : List String :=
  w :: (windowsOf t (unitOf t ctx w)).erase w

/-- What a press on window `w` does to the selection `sel`: nothing (`none`) when `w` is already
selected, so a drag moves everything selected; otherwise the windows of what the press takes
(`unitWindows`), `w` first, seen from the innermost group holding the selection. -/
def pressSelect (t : GroupTree) (sel : List String) (w : String) : Option (List String) :=
  if sel.contains w then none else some (unitWindows t (commonGroup t sel) w)

/-- What turning to window `w` (revealing it, or a host working on it) does to the selection: as a
press does, the windows of what it takes, `w` first; or, when `w` is selected already, so a group
selected whole stays so, the same windows with `w` first, the window worked on being the
selection's first; nothing (`none`) when it is first already. -/
def turnSelect (t : GroupTree) (sel : List String) (w : String) : Option (List String) :=
  match pressSelect t sel w with
  | some next => some next
  | none => if sel.head? = some w then none else some (w :: sel.filter (· != w))

/-- Whether two lists hold the same IDs. -/
def sameSet (a b : List String) : Bool := a.all (b.contains ·) && b.all (a.contains ·)

/-- What a press and release on window `w`, with no drag, selects: when the selection is exactly
the windows of a group `w` stands in, the member of that group holding `w` (entering the group, one
level in); otherwise what a press there selects (`unitWindows`). `w` comes first. -/
def tapSelect (t : GroupTree) (sel : List String) (w : String) : List String :=
  if sel.contains w then
    match (ancestors t w).reverse.find? (fun u => sameSet (windowsOf t u) sel) with
    | some u => w :: (windowsOf t (towards u w (ancestors t w))).erase w
    | none => unitWindows t (commonGroup t sel) w
  else unitWindows t (commonGroup t sel) w

/-- Whether every window `u` holds is selected. -/
def covered (t : GroupTree) (sel : List String) (u : String) : Bool :=
  (windowsOf t u).all (sel.contains ·)

/-- The outermost group holding window `w` whose every window is selected, or `w` itself. -/
def coveredUnit (t : GroupTree) (sel : List String) (w : String) : String :=
  ((ancestors t w).reverse.find? (covered t sel)).getD w

/-- What adding window `w` to the selection, or taking it out, does (Ctrl+click): a selected `w`
goes out with the outermost wholly selected group it stands in; another goes in first, with the
windows a press on it would select. -/
def toggleSelect (t : GroupTree) (sel : List String) (w : String) : List String :=
  if sel.contains w then
    let out := windowsOf t (coveredUnit t sel w)
    sel.filter (fun x => !out.contains x && x != w)
  else
    let add := unitWindows t (commonGroup t sel) w
    add ++ sel.filter (fun x => !add.contains x)

/-- The IDs of a list in its order, each once: where it first stands. -/
def keepFirst : List String → List String
  | [] => []
  | x :: rest => x :: (keepFirst rest).filter (· != x)

/-- What the selection is made of, in its order, each once: each wholly selected group as one
(the outermost), and each other window. -/
def unitsOf (t : GroupTree) (sel : List String) : List String :=
  keepFirst (sel.map (coveredUnit t sel))

/-- The groups the selection holds wholly, each the outermost: what a selection shows the bounds
of, and what ungrouping dissolves. -/
def selectedGroups (t : GroupTree) (sel : List String) : Array String :=
  ((unitsOf t sel).filter (fun u => t.isGroup u && covered t sel u)).toArray

/-- The first ID of the selection that is no window below the root, if there is one. -/
def strayId (t : GroupTree) (sel : List String) : Option String := sel.find? (fun w => !t.isWindow w)

/-- The members of a group: the nodes standing directly in it. -/
def membersOf (t : GroupTree) (g : String) : List String :=
  (t.nodes.toList.filter (·.parentId == some g)).map (·.id)

/-- Whether a node holds a window: a window, or a group with a window in it. -/
def live (t : GroupTree) (c : String) : Bool := !(windowsOf t c).isEmpty

/-- Whether a group's parent is the root or holds a window: an empty group in it is outermost. -/
def parentLive (t : GroupTree) (n : GroupNode) : Bool :=
  match n.parentId with
  | some p => p == t.root || live t p
  | none => true

/-- What tidying the tree does: each group with no window, the outermost of them, is removed, and
each group with exactly one member that holds a window is dissolved. -/
def tidy (t : GroupTree) : Tidy :=
  let groups := t.nodes.toList.filter (fun n => n.group && n.id != t.root)
  { dissolved := ((groups.filter (fun n => live t n.id &&
        ((membersOf t n.id).filter (live t)).length == 1)).map (·.id)).toArray,
    removed := ((groups.filter (fun n => !live t n.id && parentLive t n)).map (·.id)).toArray }

/-- The tree once `members` go into a new group `id` made in `parentId`. -/
def gathered (t : GroupTree) (members : List String) (id parentId : String) : GroupTree :=
  { t with
    nodes := (t.nodes.map (fun n => if members.contains n.id then { n with parentId := some id } else n)).push
      { id, group := true, parentId := some parentId } }

/-- What grouping the selection `sel` does, in a scene whose nodes and surfaces hold the IDs
`taken`: refused when the selection names a node that is no window of the tree, or holds fewer than
two members (`unitsOf`); otherwise its members go into a new group under a free ID made from
`group`, in the innermost group holding them all, and the groups that leaves behind are tidied. -/
def groupPlan (t : GroupTree) (sel : Array String) (taken : Array String) : GroupingPlan :=
  match strayId t sel.toList with
  | some w => .refused "selection" s!"\"{w}\" is no window of the room"
  | none =>
    let members := unitsOf t sel.toList
    if members.length < 2 then
      .refused "selection" "select two windows or groups or more to group them: what is selected is one already"
    else
      let id := Swf.AppComposition.compositionFreeId taken "group"
      let parentId := (commonGroup t members).getD t.root
      let after := tidy (gathered t members id parentId)
      .group members.toArray id parentId after.dissolved after.removed

/-- What ungrouping the selection `sel` does: refused when it names a node that is no window of the
tree, or holds no group wholly; otherwise each group it holds wholly, the outermost, is dissolved. -/
def ungroupPlan (t : GroupTree) (sel : Array String) : GroupingPlan :=
  match strayId t sel.toList with
  | some w => .refused "selection" s!"\"{w}\" is no window of the room"
  | none =>
    let groups := selectedGroups t sel.toList
    if groups.isEmpty then .refused "selection" "no group is selected: select a group to ungroup it"
    else .ungroup groups

/-- How arranging the room places each group standing in the root, as one: by its lead, its first
window in the scene's order, which arranging places as it places any window, every other window of
the group keeping its place relative to the lead. Each pair is (group, lead); a group with no window
has none. -/
def arrangeLeads (t : GroupTree) : Array (String × String) :=
  ((t.nodes.toList.filter (fun n => n.group && n.parentId == some t.root)).filterMap (fun n =>
    (windowsOf t n.id).head?.map (fun w => (n.id, w)))).toArray

/-- The greater of two numbers, by their order keys. -/
def higher (a b : Float) : Float := if floatKey a < floatKey b then b else a

/-- The lesser of two numbers, by their order keys. -/
def lower (a b : Float) : Float := if floatKey b < floatKey a then b else a

/-- Where each of the places `starts` goes when the selection they stand for moves as one shape,
the move being the one that takes `from` to `to` (the shape's reference place, before and after):
each turned round the camera by the same angle and raised by the same height, and nearer or
farther by the same distance, which stops where the first member reaches a wall; each kept inside
the room. -/
def moveTogether (l : RoomLimits) (starts : Array RoomPlace) (fro to : RoomPlace) : Array RoomPlace :=
  let turned := to.heading - fro.heading
  let raised := to.height - fro.height
  let lo := starts.foldl (fun m p => higher m (l.nearest - p.floor)) (l.nearest - fro.floor)
  let hi := starts.foldl (fun m p => lower m (l.farthest - p.floor)) (l.farthest - fro.floor)
  let out := keepWithin (to.floor - fro.floor) lo hi
  starts.map (fun p =>
    keepInRoom l { heading := p.heading + turned, floor := p.floor + out, height := p.height + raised })

/-! ## Invariants -/

/-- A press on a window already selected leaves the selection as it is, so a drag moves everything
selected; a press on any other window selects it, first, with what it takes along. -/
@[lungo_claim "lungo.law" subject pressSelect]
theorem press_keeps_or_leads (t : GroupTree) (sel : List String) (w : String) :
    (pressSelect t sel w = none ↔ w ∈ sel) ∧
      ∀ next, pressSelect t sel w = some next → next.head? = some w := by
  unfold pressSelect
  constructor
  · by_cases h : sel.contains w <;> simp_all
  · intro next h
    by_cases hc : w ∈ sel
    · simp [hc] at h
    · simp only [List.contains_iff_mem, hc, ↓reduceIte, Option.some.injEq] at h
      rw [← h]
      simp [unitWindows]

/-- Turning to a window leaves it the selection's first, the window worked on: the selection is
changed only when it is not first already, and a selection holding it keeps every window it held. -/
@[lungo_claim "lungo.law" subject turnSelect]
theorem turn_puts_window_first (t : GroupTree) (sel : List String) (w : String) :
    (turnSelect t sel w = none ↔ sel.head? = some w) ∧
      (∀ next, turnSelect t sel w = some next → next.head? = some w) ∧
      (w ∈ sel → ∀ next, turnSelect t sel w = some next → ∀ x ∈ sel, x ∈ next) := by
  have hpress := press_keeps_or_leads t sel w
  unfold turnSelect
  cases hp : pressSelect t sel w with
  | some next =>
    have hn : w ∉ sel := fun h => by simp [hpress.1.mpr h] at hp
    refine ⟨?_, ?_, ?_⟩
    · constructor
      · intro h; cases h
      · intro h
        cases sel with
        | nil => simp at h
        | cons x rest => simp at h; subst h; simp at hn
    · intro n h; cases h; exact hpress.2 next hp
    · intro h; exact absurd h hn
  | none =>
    have hw : w ∈ sel := hpress.1.mp hp
    refine ⟨?_, ?_, ?_⟩
    · by_cases h : sel.head? = some w <;> simp [h]
    · intro n h
      by_cases hh : sel.head? = some w
      · simp [hh] at h
      · simp [hh] at h; subst h; simp
    · intro _ n h x hx
      by_cases hh : sel.head? = some w
      · simp [hh] at h
      · simp [hh] at h
        subst h
        by_cases hxw : x = w
        · simp [hxw]
        · simp [hxw, hx]

/-- A press and release on a window always leaves it selected, first: the window worked on. -/
@[lungo_claim "lungo.law" subject tapSelect]
theorem tap_selects_window_first (t : GroupTree) (sel : List String) (w : String) :
    (tapSelect t sel w).head? = some w := by
  unfold tapSelect
  split
  · split <;> simp [unitWindows]
  · simp [unitWindows]

/-- Ctrl+click takes a selected window out of the selection and puts any other in, first. -/
@[lungo_claim "lungo.law" subject toggleSelect]
theorem toggle_takes_out_or_puts_first (t : GroupTree) (sel : List String) (w : String) :
    (w ∈ sel → w ∉ toggleSelect t sel w) ∧
      (w ∉ sel → (toggleSelect t sel w).head? = some w) := by
  unfold toggleSelect
  constructor
  · intro h
    simp [h]
  · intro h
    simp [h, unitWindows]

theorem climb_groups (t : GroupTree) :
    ∀ (n : Nat) (id g : String), g ∈ climb t n id → t.isGroup g = true ∧ g ≠ t.root
  | 0, _, _, h => by simp [climb] at h
  | n + 1, id, g, h => by
    simp only [climb] at h
    split at h
    · rename_i p _
      split at h
      · rename_i hc
        simp only [Bool.and_eq_true, bne_iff_ne, ne_eq] at hc
        simp only [List.mem_cons] at h
        rcases h with rfl | h
        · exact ⟨hc.2, hc.1⟩
        · exact climb_groups t n p g h
      · simp at h
    · simp at h

theorem ancestors_groups (t : GroupTree) (id g : String) (h : g ∈ ancestors t id) :
    t.isGroup g = true ∧ g ≠ t.root :=
  climb_groups t _ id g h

theorem coveredUnit_spec (t : GroupTree) (sel : List String) (w : String) :
    coveredUnit t sel w = w ∨
      (coveredUnit t sel w ∈ ancestors t w ∧ covered t sel (coveredUnit t sel w) = true) := by
  unfold coveredUnit
  cases hf : (ancestors t w).reverse.find? (covered t sel) with
  | none => exact .inl rfl
  | some u =>
    right
    have hm := List.mem_of_find?_eq_some hf
    have hp := List.find?_some hf
    exact ⟨by simpa using hm, hp⟩


/-- The groups a selection shows the bounds of, and ungrouping dissolves, are groups below the root
whose every window is selected. -/
@[lungo_claim "lungo.law" subject selectedGroups]
theorem selected_groups_wholly_selected (t : GroupTree) (sel : List String) (g : String)
    (h : g ∈ selectedGroups t sel) :
    t.isGroup g = true ∧ ∀ w ∈ windowsOf t g, w ∈ sel := by
  simp only [selectedGroups, List.mem_toArray, List.mem_filter, Bool.and_eq_true] at h
  obtain ⟨-, hg, hc⟩ := h
  refine ⟨hg, fun w hw => ?_⟩
  have := List.all_eq_true.mp hc w hw
  simpa using this

theorem mem_keepFirst : ∀ (l : List String) (y : String), y ∈ keepFirst l ↔ y ∈ l
  | [], _ => by simp [keepFirst]
  | x :: rest, y => by
    simp only [keepFirst, List.mem_cons, List.mem_filter, bne_iff_ne, ne_eq, mem_keepFirst rest y]
    by_cases h : y = x <;> simp [h]

theorem nodup_keepFirst : ∀ (l : List String), (keepFirst l).Nodup
  | [] => by simp [keepFirst]
  | x :: rest => by
    simp only [keepFirst, List.nodup_cons, List.mem_filter, bne_self_eq_false, Bool.false_eq_true,
      and_false, not_false_eq_true, true_and]
    exact (nodup_keepFirst rest).filter _

/-- Grouping gathers two members or more, each once, into a new group under an ID nothing in the
scene holds, made in the root or a group; a selection naming anything but the tree's windows is
refused. -/
@[lungo_claim "lungo.law" subject groupPlan]
theorem group_gathers_two_or_more (t : GroupTree) (sel taken : Array String) (members : Array String)
    (id parentId : String) (dissolved removed : Array String)
    (h : groupPlan t sel taken = .group members id parentId dissolved removed) :
    2 ≤ members.size ∧ members.toList.Nodup ∧ id ∉ taken ∧
      (∀ w ∈ sel, t.isWindow w = true) ∧ (parentId = t.root ∨ t.isGroup parentId = true) := by
  unfold groupPlan at h
  dsimp only at h
  split at h
  · cases h
  · rename_i hstray
    split at h
    · cases h
    · rename_i hlen
      simp only [GroupingPlan.group.injEq] at h
      obtain ⟨hm, hid, hp, -, -⟩ := h
      subst hm hid hp
      refine ⟨by simpa using Nat.le_of_not_lt hlen, by simpa [unitsOf] using nodup_keepFirst _,
        Swf.AppComposition.free_id_unused taken "group", ?_, ?_⟩
      · intro w hw
        have hnone := List.find?_eq_none.mp hstray w (by simpa using hw)
        simpa using hnone
      · cases hc : commonGroup t (unitsOf t sel.toList) with
        | none => exact .inl rfl
        | some g =>
          right
          simp only [Option.getD_some]
          cases hx : unitsOf t sel.toList with
          | nil => rw [hx] at hc; simp [commonGroup] at hc
          | cons x rest =>
            rw [hx] at hc
            simp only [commonGroup] at hc
            exact (ancestors_groups t x g (List.mem_of_find?_eq_some hc)).1

/-- Ungrouping dissolves at least one group, and only groups below the root whose every window is
selected. -/
@[lungo_claim "lungo.law" subject ungroupPlan]
theorem ungroup_dissolves_selected_groups (t : GroupTree) (sel groups : Array String)
    (h : ungroupPlan t sel = .ungroup groups) :
    0 < groups.size ∧ ∀ g ∈ groups, t.isGroup g = true ∧ ∀ w ∈ windowsOf t g, w ∈ sel := by
  unfold ungroupPlan at h
  dsimp only at h
  split at h
  · cases h
  · split at h
    · cases h
    · rename_i hne
      simp only [GroupingPlan.ungroup.injEq] at h
      subst h
      refine ⟨by simpa [Array.isEmpty_iff_size_eq_zero, Nat.pos_iff_ne_zero] using hne, ?_⟩
      intro g hg
      obtain ⟨hgrp, hall⟩ := selected_groups_wholly_selected t sel.toList g hg
      exact ⟨hgrp, fun w hw => by simpa using hall w hw⟩

/-- Tidying removes only groups with no window left, and dissolves only groups with exactly one
member holding a window; a window is never removed or dissolved, and neither is the root. -/
@[lungo_claim "lungo.law" subject tidy]
theorem tidy_removes_empty_dissolves_lone (t : GroupTree) :
    (∀ g ∈ (tidy t).removed, ∃ n ∈ t.nodes.toList, n.id = g ∧ n.group = true ∧ g ≠ t.root ∧
        windowsOf t g = []) ∧
      (∀ g ∈ (tidy t).dissolved, ∃ n ∈ t.nodes.toList, n.id = g ∧ n.group = true ∧ g ≠ t.root ∧
        ((membersOf t g).filter (live t)).length = 1) := by
  constructor
  · intro g hg
    simp only [tidy, List.mem_toArray, List.mem_map, List.mem_filter, Bool.and_eq_true,
      bne_iff_ne, ne_eq, Bool.not_eq_true'] at hg
    obtain ⟨n, ⟨⟨hn, hgr, hroot⟩, hlive, -⟩, rfl⟩ := hg
    refine ⟨n, hn, rfl, hgr, hroot, ?_⟩
    simpa [live] using hlive
  · intro g hg
    simp only [tidy, List.mem_toArray, List.mem_map, List.mem_filter, Bool.and_eq_true,
      bne_iff_ne, ne_eq, beq_iff_eq] at hg
    obtain ⟨n, ⟨⟨hn, hgr, hroot⟩, -, hone⟩, rfl⟩ := hg
    exact ⟨n, hn, rfl, hgr, hroot, hone⟩

/-- Moving together moves every member: one place out for each place in, each inside the room. -/
@[lungo_claim "lungo.law" subject moveTogether]
theorem move_together_keeps_each_in_room (l : RoomLimits) (starts : Array RoomPlace)
    (fro to : RoomPlace) (h : l.ordered) :
    (moveTogether l starts fro to).size = starts.size ∧
      ∀ p ∈ moveTogether l starts fro to, l.holds p := by
  unfold moveTogether
  refine ⟨by simp, ?_⟩
  intro p hp
  simp only [Array.mem_map] at hp
  obtain ⟨_, -, rfl⟩ := hp
  exact Swf.Room.keepInRoom_holds l _ h

/-- Every member is turned round the camera by the same angle and raised by the same height: the
turn and the rise that take `fro` to `to`. -/
@[lungo_claim "lungo.law" subject moveTogether]
theorem move_together_turns_and_raises_alike (l : RoomLimits) (starts : Array RoomPlace)
    (fro to : RoomPlace) (i : Nat) (hi : i < starts.size) :
    ((moveTogether l starts fro to)[i]'(by simp [moveTogether, hi])).heading =
        Swf.Room.wrap (starts[i].heading + (to.heading - fro.heading)) Swf.Room.turn ∧
      ((moveTogether l starts fro to)[i]'(by simp [moveTogether, hi])).height =
        Swf.Room.wrap (starts[i].height + (to.height - fro.height)) l.height := by
  simp [moveTogether, keepInRoom, Swf.Room.wrapHeading]

/-- Arranging places a group standing in the root by its lead, a window of that group. -/
@[lungo_claim "lungo.law" subject arrangeLeads]
theorem arrange_lead_is_a_window_of_its_group (t : GroupTree) :
    ∀ p ∈ arrangeLeads t, p.2 ∈ windowsOf t p.1 ∧ t.nodes.toList.any (fun n => n.id == p.1 && n.group) := by
  intro p hp
  simp only [arrangeLeads, List.mem_toArray, List.mem_filterMap, List.mem_filter,
    Option.map_eq_some_iff, Bool.and_eq_true] at hp
  obtain ⟨n, ⟨hn, hg, -⟩, w, hw, rfl⟩ := hp
  refine ⟨List.mem_of_head? hw, ?_⟩
  simp only [List.any_eq_true, Bool.and_eq_true, beq_iff_eq]
  exact ⟨n, hn, rfl, hg⟩

end Swf.Grouping
