import Lungo
import Swf.Order
import Swf.AppFeatures
import Swf.Room

/-!
The reference application's magnetic positioning, decided around the camera. Windows in a
panorama stand around the viewer in the room, a torus: where a window is means its heading round
the camera, its height in the world and how far away it is. The torus draws a heading at the same
place across the screen and a height at the same place down it whatever the window's distance, a
radian of heading always the same pixels across and a unit of height the same pixels down; only a
window's size is drawn by its distance. So a window here is its outline as the view draws it (its
card with its title bar): its centre's heading and height, and half the angle and half the height
its outline spans on the screen. Two edges compared in these terms meet on the screen when they
meet here, whatever the two windows' distances, and the reach, given in CSS pixels, is converted
by the pixels a radian and a unit of height span (`SnapScale`). Headings are compared a turn apart
and heights the world's height apart by the room's one rule (`Swf.Room.wrap`), so a neighbour
across a seam is as near as it looks.

A window being moved or resized snaps, within reach, to the windows the view draws round it:
- **flush**: one of its edges to a neighbour's facing edge (its left to the neighbour's right, its
  right to the left, its top to the bottom, its bottom to the top), short of it or over it, when
  the two overlap on the other axis, leaving the padding between them (none by default);
- **level**: one of its edges to the same edge of a neighbour (lefts level, rights level, tops
  level, bottoms level) standing side by side with it (for tops and bottoms) or one above the other
  (for lefts and rights) within reach, so side-by-side windows line up and stacked ones share a
  column;
- its centre's heading or height to a neighbour's;
- its heading to a spoke round the camera (every so many degrees), within the same reach;
- its distance from the camera to a ring (each ring a distance the application gives), within the
  ring threshold, in world units, and only while the gesture changes its distance: a drag across
  the screen never moves a window nearer or farther. A distance is a depth, not a place on the
  screen, so it is measured in the room: a card drawn nearly one size at every distance (semantic
  depth, or sizes held at their least or most) shows no change in pixels however far it goes.
A move weighs every one of these; a resize only those that put an edge it drags in place, moving
that edge alone. Each axis (across, down, out) takes a neighbour's snap over the room's (a spoke or
a ring) whenever one is within reach on it, so a window brought near another meets it whatever
spoke lies near; of those, the nearest, measured by how far it moves the window; at the same
distance flush edges win over level edges, level edges over centres, and then the first found. A window whose edge snaps to a
neighbour's keeps its distance: no ring moves it out of line. A window dragged freely (the host's
free modifier held) does not snap: it goes exactly where the pointer takes it.
-/
namespace Swf.AppSnap

open Swf.Order (floatKey magnitudeKey)
open Swf.AppFeatures (SnapSettings)

/-- A window's outline as the view draws it round the camera: its centre's heading (to the right),
in radians, and height, in world units, its distance in world units, half the angle its outline
spans across and half the height it spans down, in world units of height. -/
structure SnapSeen where
  /-- The centre's heading, in radians, increasing to the right. -/
  heading : Float
  /-- The outline's centre's height in the world, in world units. -/
  height : Float
  /-- The distance from the camera, in world units; a window at no distance does not snap. -/
  distance : Float
  /-- Half the angle the window's outline spans across, in radians. -/
  halfWidth : Float
  /-- Half the height the window's outline spans as the view draws it, in world units of height. -/
  halfHeight : Float
deriving Inhabited

/-- A window the moving one may snap to. -/
structure SnapNeighbour where
  /-- The window's node ID; the moving window's own ID is passed over. -/
  id : String
  /-- How the window is drawn round the camera. -/
  seen : SnapSeen
deriving Inhabited

/-- How the view draws the room: the CSS pixels a radian of heading spans across the screen and a
world unit of height spans down it, the same at any distance. -/
structure SnapScale where
  /-- CSS pixels a radian of heading spans across. -/
  across : Float
  /-- CSS pixels a world unit of height spans down. -/
  down : Float
deriving Inhabited

/-- An edge of a window. -/
inductive SnapSide where
  | left
  | right
  | top
  | bottom
deriving DecidableEq

/-- The edge a side faces on a neighbour: left faces right, top faces bottom. -/
def SnapSide.facing : SnapSide → SnapSide
  | .left => .right
  | .right => .left
  | .top => .bottom
  | .bottom => .top

/-- What a centre lines up along. -/
inductive SnapLine where
  /-- The centres take the same heading. -/
  | heading
  /-- The centres take the same height. -/
  | height
deriving DecidableEq

/-- What the moving window lines up with; a neighbour is named by its place in the neighbours. -/
inductive SnapConstraint where
  /-- Its `side` edge goes flush to the facing edge of `neighbour`, leaving the padding between. -/
  | edge (side : SnapSide) (neighbour : Nat)
  /-- Its `side` edge goes level with the same edge of `neighbour`. -/
  | level (side : SnapSide) (neighbour : Nat)
  /-- Its centre lines up with the centre of `neighbour` along `line`. -/
  | align (line : SnapLine) (neighbour : Nat)
  /-- Its centre's heading goes to the nearest spoke round the camera. -/
  | spoke
  /-- Its distance from the camera goes to ring `ring`, by its place in the rings. -/
  | ring (ring : Nat)
deriving DecidableEq

/-- Whether a snap is the room's own, a spoke or a ring, rather than a neighbour's. -/
def SnapConstraint.ofRoom : SnapConstraint → Bool
  | .spoke => true
  | .ring _ => true
  | _ => false

/-- Which snap wins a tie of distance: flush edges, then level edges, then centres, then the spokes
and the rings. -/
def SnapConstraint.rank : SnapConstraint → Nat
  | .edge .. => 0
  | .level .. => 1
  | .align .. => 2
  | .spoke => 3
  | .ring _ => 3

/-- The edge a snap puts in place, if it puts one: a resize takes only those of the edges it drags. -/
def SnapConstraint.moves : SnapConstraint → Option SnapSide
  | .edge side _ => some side
  | .level side _ => some side
  | _ => none

/-- The axis a snap moves the window along: across (heading), down (height) or out (distance). -/
inductive SnapAxis where
  | across
  | down
  | out
deriving DecidableEq

/-- The axis an edge moves along: left and right across, top and bottom down. -/
def SnapSide.axis : SnapSide → SnapAxis
  | .left | .right => .across
  | .top | .bottom => .down

/-- The axis a snap moves the window along. -/
def SnapConstraint.axis : SnapConstraint → SnapAxis
  | .edge side _ => side.axis
  | .level side _ => side.axis
  | .align .heading _ => .across
  | .align .height _ => .down
  | .spoke => .across
  | .ring _ => .out

/-- A snap on one axis: how far to move the window, and why. -/
structure SnapCandidate where
  /-- How far to move the window, or the edge being dragged, along the axis: across, a turn in
  radians, positive to the right; down, a height in world units, positive upwards; out, how far
  away from the camera, in world units. -/
  delta : Float
  /-- What the window lines up with. -/
  constraint : SnapConstraint

/-- A snap the window could take, and the threshold within which it takes it, in its axis's own
measure. -/
structure SnapOption where
  candidate : SnapCandidate
  threshold : Float

/-- The axis an option moves the window along. -/
def SnapOption.axis (o : SnapOption) : SnapAxis := o.candidate.constraint.axis

/-- How a window is taken: moved whole, or resized by dragging some of its edges. -/
inductive SnapGrip where
  /-- Moved whole: every snap applies but a ring's, which applies only when the gesture changes the
  window's distance (`outward`). -/
  | move (outward : Bool)
  /-- Resized by dragging `sides`: only a snap that puts one of them in place applies. -/
  | resize (sides : List SnapSide)

/-- Whether a grip takes a snap. -/
def SnapGrip.takes : SnapGrip → SnapConstraint → Bool
  | .move outward, .ring _ => outward
  | .move _, _ => true
  | .resize sides, c => match c.moves with
    | some side => sides.contains side
    | none => false

/-- The magnetic snap for a moved or resized window. -/
inductive SnapOutcome where
  /-- Nothing to snap to, or the window is dragged freely. -/
  | unsnapped
  /-- The snap on each axis, where there is one (at least one is). -/
  | snapped (across : Option SnapCandidate) (down : Option SnapCandidate) (out : Option SnapCandidate)
  /-- A number at this field is not finite, or a scale is not above zero. -/
  | invalid (field : String)

/-- π, as the double nearest it. -/
def pi : Float := 3.141592653589793

/-- How near a snap must be on one axis to be taken, and the padding left between flush edges, in
that axis's own measure. -/
structure SnapReach where
  /-- A snap that moves the window by no more than this is taken. -/
  reach : Float
  /-- The room left between two flush edges. -/
  pad : Float

/-- Where a neighbour's centre and edges stand from the moving window's centre, as near as the
room's wraps allow: across in radians, down in world units of height. -/
structure Relative where
  /-- Its centre's heading from the moving window's. -/
  h : Float
  /-- Its centre's height from the moving window's. -/
  v : Float
  /-- Its left edge. -/
  left : Float
  /-- Its right edge. -/
  right : Float
  /-- Its top edge. -/
  top : Float
  /-- Its bottom edge. -/
  bottom : Float

/-- Where neighbour `n` stands from the moving window `m`, in a world `world` high: a turn round
and the world's height up and down, the short way. -/
def relative (m n : SnapSeen) (world : Float) : Relative :=
  let h := Swf.Room.wrap (n.heading - m.heading) Swf.Room.turn
  let v := Swf.Room.wrap (n.height - m.height) world
  { h, v, left := h - n.halfWidth, right := h + n.halfWidth, top := v + n.halfHeight,
    bottom := v - n.halfHeight }

/-- Where a neighbour's edge stands from the moving window's centre. -/
def Relative.edge (r : Relative) : SnapSide → Float
  | .left => r.left
  | .right => r.right
  | .top => r.top
  | .bottom => r.bottom

/-- Where the moving window's own edge stands from its centre. -/
def SnapSeen.edge (m : SnapSeen) : SnapSide → Float
  | .left => -m.halfWidth
  | .right => m.halfWidth
  | .top => m.halfHeight
  | .bottom => -m.halfHeight

/-- Where an edge `side` goes flush against a neighbour's facing edge standing at `there`: the
padding `pad` away from it, outwards from the neighbour. -/
def padded (side : SnapSide) (there pad : Float) : Float :=
  match side with
  | .left | .bottom => there + pad
  | .right | .top => there - pad

/-- The reach on the axis an edge moves along. -/
def reachOf (across down : SnapReach) (side : SnapSide) : SnapReach :=
  match side.axis with
  | .across => across
  | _ => down

/-- How far a neighbour's snap moves the window (or the edge it puts in place): from where the
window's edge stands to where it goes, flush or level; or from its centre to the neighbour's. -/
def deltaFor (m : SnapSeen) (r : Relative) (across down : SnapReach) : SnapConstraint → Float
  | .edge side _ => padded side (r.edge side.facing) (reachOf across down side).pad - m.edge side
  | .level side _ => r.edge side - m.edge side
  | .align .heading _ => r.h
  | .align .height _ => r.v
  | .spoke => 0
  | .ring _ => 0

/-- The reach within which a neighbour's snap is taken: the reach of its axis. -/
def reachFor (across down : SnapReach) (c : SnapConstraint) : Float :=
  match c.axis with
  | .across => across.reach
  | _ => down.reach

/-- The snaps a neighbour can offer, in the order they are weighed. -/
def neighbourConstraints (index : Nat) : List SnapConstraint :=
  [.edge .left index, .edge .right index, .edge .bottom index, .edge .top index,
   .level .left index, .level .right index, .level .top index, .level .bottom index,
   .align .heading index, .align .height index]

/-- Whether a neighbour standing at `r` offers a snap to the moving window `m`: a flush edge when
the two overlap on the other axis; a level edge when they stand side by side (for tops and bottoms)
or one above the other (for lefts and rights), their facing edges within reach; a centre always. -/
def offers (m : SnapSeen) (r : Relative) (across down : SnapReach) : SnapConstraint → Bool
  | .edge side _ =>
    match side.axis with
    | .across => min r.top m.halfHeight - max r.bottom (-m.halfHeight) > 0
    | _ => min r.right m.halfWidth - max r.left (-m.halfWidth) > 0
  | .level side _ =>
    match side.axis with
    | .across =>
      (r.bottom - m.halfHeight).abs ≤ down.reach || (-m.halfHeight - r.top).abs ≤ down.reach
    | _ => (r.left - m.halfWidth).abs ≤ across.reach || (-m.halfWidth - r.right).abs ≤ across.reach
  | .align .. => true
  | _ => false

/-- The snaps neighbour `n`, at `index` among the neighbours, offers the moving window `m`, in the
order they are weighed. -/
def neighbourOptions (m : SnapSeen) (world : Float) (across down : SnapReach) (index : Nat)
    (n : SnapSeen) : List SnapOption :=
  let r := relative m n world
  ((neighbourConstraints index).filter (offers m r across down)).map fun c =>
    { candidate := ⟨deltaFor m r across down c, c⟩, threshold := reachFor across down c }

/-- The spoke round the camera nearest a heading, as a turn from it, for spokes `spoke` radians
apart; none when there are no spokes. -/
def spokeTurn (heading spoke : Float) : Option Float :=
  if spoke > 0 then some (Swf.Room.wrap ((heading / spoke).round * spoke - heading) Swf.Room.turn)
  else none

/-- The reach across and down for a window seen as `m`: the settings' reach in pixels, through the
view's scale; the padding in world units at the window's distance across, and as it is down. -/
def reaches (m : SnapSeen) (settings : SnapSettings) (scale : SnapScale) : SnapReach × SnapReach :=
  ({ reach := settings.reach / scale.across, pad := settings.padding / m.distance },
   { reach := settings.reach / scale.down, pad := settings.padding })

/-- Every snap the moving window could take, in a world `world` high, in the order they are weighed:
each neighbour's (not itself, and not one seen from no distance), then the nearest spoke and each
ring (`rings`, distances from the camera in world units); of them, those the grip takes. -/
def snapOptions (grip : SnapGrip) (movingId : String) (m : SnapSeen)
    (neighbours : Array SnapNeighbour) (settings : SnapSettings) (scale : SnapScale)
    (rings : Array Float) (world : Float) : List SnapOption :=
  let across := (reaches m settings scale).1
  let down := (reaches m settings scale).2
  let beside := (List.range neighbours.size).flatMap fun i =>
    let n := neighbours[i]!
    if n.id = movingId || !(n.seen.distance > 0) then []
    else neighbourOptions m world across down i n.seen
  let spokes := match spokeTurn m.heading (settings.spoke * (pi / 180)) with
    | some turn => [{ candidate := ⟨turn, .spoke⟩, threshold := across.reach }]
    | none => []
  let ringOptions := (List.range rings.size).map fun i =>
    { candidate := ⟨rings[i]! - m.distance, .ring i⟩, threshold := settings.ring }
  (beside ++ spokes ++ ringOptions).filter fun o => grip.takes o.candidate.constraint

/-- A snap is within reach when the magnitude of how far it moves the window is within its
threshold. -/
def SnapOption.reachable (o : SnapOption) : Bool :=
  (magnitudeKey o.candidate.delta : Int) ≤ floatKey o.threshold

/-- The bound of a magnitude's order key, the size of a double's bits: what keeps a room's snap after
every neighbour's in a score. -/
def keyBound : Nat := 2 ^ 64

/-- How a snap weighs against the others: a neighbour's before the room's, then by the magnitude of
its move, then by its rank. Lower wins. -/
def SnapCandidate.score (c : SnapCandidate) : Nat :=
  (if c.constraint.ofRoom then 4 * keyBound else 0) + magnitudeKey c.delta * 4 + c.constraint.rank

def pickStep (best : Option SnapCandidate) (c : SnapCandidate) : Option SnapCandidate :=
  match best with
  | none => some c
  | some a => if c.score < a.score then some c else some a

/-- The winning snap among candidates: the lowest score, the first of equals. -/
def snapPick (cs : List SnapCandidate) : Option SnapCandidate := cs.foldl pickStep none

/-- The snaps within reach on an axis, in the order they are weighed. -/
def reachableOn (axis : SnapAxis) (os : List SnapOption) : List SnapCandidate :=
  (os.filter fun o => o.axis = axis && o.reachable).map (·.candidate)

/-- The first field whose number is not finite, or the world's height or a scale when it is not
above zero, if any. -/
def snapInvalid (m : SnapSeen) (neighbours : Array SnapNeighbour) (settings : SnapSettings)
    (scale : SnapScale) (rings : Array Float) (world : Float) : Option String :=
  let finite (s : SnapSeen) :=
    s.heading.isFinite && s.height.isFinite && s.distance.isFinite && s.halfWidth.isFinite &&
      s.halfHeight.isFinite
  if !finite m then some "moving"
  else match (List.range neighbours.size).find? (fun i => !finite neighbours[i]!.seen) with
    | some i => some s!"neighbours[{i}]"
    | none =>
      if !settings.reach.isFinite then some "settings.reach"
      else if !settings.padding.isFinite then some "settings.padding"
      else if !settings.spoke.isFinite then some "settings.spoke"
      else if !settings.ring.isFinite then some "settings.ring"
      else if !scale.across.isFinite || !(scale.across > 0) then some "scale.across"
      else if !scale.down.isFinite || !(scale.down > 0) then some "scale.down"
      else match (List.range rings.size).find? (fun i => !rings[i]!.isFinite) with
        | some i => some s!"rings[{i}]"
        | none => if !world.isFinite || !(world > 0) then some "world" else none

/-- Whether a snap takes an edge to a neighbour's, flush or level. -/
def edged : Option SnapCandidate → Bool
  | some ⟨_, .edge ..⟩ => true
  | some ⟨_, .level ..⟩ => true
  | _ => false

/-- The ring snap a window takes: none when an edge snaps, since it stands beside that neighbour. -/
def ringOut (across down out : Option SnapCandidate) : Option SnapCandidate :=
  if edged across || edged down then none else out

/-- The outcome of the snaps on the three axes: unsnapped when there is none. -/
def snapOf (across down out : Option SnapCandidate) : SnapOutcome :=
  if across.isNone && down.isNone && out.isNone then .unsnapped else .snapped across down out

/-- The snap for the window `movingId`, seen as `m`, taken by `grip`, among `neighbours` (in a
stable order: ties go to the first) and the `rings`, drawn at `scale`; none when it is dragged
`free`. A window seen from no distance does not snap. -/
def snapResolve (grip : SnapGrip) (free : Bool) (movingId : String) (m : SnapSeen)
    (neighbours : Array SnapNeighbour) (settings : SnapSettings) (scale : SnapScale)
    (rings : Array Float) (world : Float) : SnapOutcome :=
  match snapInvalid m neighbours settings scale rings world with
  | some field => .invalid field
  | none =>
    if free || !(m.distance > 0) then .unsnapped
    else
      let os := snapOptions grip movingId m neighbours settings scale rings world
      let across := snapPick (reachableOn .across os)
      let down := snapPick (reachableOn .down os)
      snapOf across down (ringOut across down (snapPick (reachableOn .out os)))

/-! ## Invariants -/

theorem foldl_pick (cs : List SnapCandidate) (init : Option SnapCandidate) (c : SnapCandidate)
    (h : cs.foldl pickStep init = some c) :
    (init = some c ∨ c ∈ cs) ∧ (∀ a, init = some a → c.score ≤ a.score) ∧ ∀ x ∈ cs, c.score ≤ x.score := by
  induction cs generalizing init with
  | nil => simp at h; subst h; simp
  | cons x xs ih =>
    simp only [List.foldl_cons] at h
    obtain ⟨hm, hi, hx⟩ := ih _ h
    cases init with
    | none =>
      simp only [pickStep] at hm hi
      refine ⟨?_, by simp, ?_⟩
      · rcases hm with hm | hm
        · cases hm; simp
        · simp [hm]
      · intro y hy
        simp at hy
        rcases hy with rfl | hy
        · exact hi _ rfl
        · exact hx y hy
    | some a =>
      simp only [pickStep] at hm hi
      by_cases hs : x.score < a.score
      · simp only [hs, ite_true] at hm hi
        have := hi _ rfl
        refine ⟨?_, fun b hb => by cases hb; omega, ?_⟩
        · rcases hm with hm | hm
          · cases hm; simp
          · simp [hm]
        · intro y hy
          simp at hy
          rcases hy with rfl | hy
          · omega
          · exact hx y hy
      · simp only [hs, ite_false] at hm hi
        have := hi _ rfl
        refine ⟨?_, fun b hb => by cases hb; omega, ?_⟩
        · rcases hm with hm | hm
          · exact .inl hm
          · simp [hm]
        · intro y hy
          simp at hy
          rcases hy with rfl | hy
          · omega
          · exact hx y hy

theorem snapPick_some {cs : List SnapCandidate} {c : SnapCandidate} (h : snapPick cs = some c) :
    c ∈ cs ∧ ∀ x ∈ cs, c.score ≤ x.score := by
  obtain ⟨hm, -, hx⟩ := foldl_pick cs none c h
  exact ⟨by simpa using hm, hx⟩

theorem foldl_pick_some (cs : List SnapCandidate) (a : SnapCandidate) :
    ∃ c, cs.foldl pickStep (some a) = some c := by
  induction cs generalizing a with
  | nil => exact ⟨a, rfl⟩
  | cons x xs ih =>
    simp only [List.foldl_cons, pickStep]
    split
    · exact ih x
    · exact ih a

theorem snapPick_none {cs : List SnapCandidate} : snapPick cs = none ↔ cs = [] := by
  cases cs with
  | nil => simp [snapPick]
  | cons x xs =>
    simp only [snapPick, List.foldl_cons, pickStep, reduceCtorEq, iff_false]
    obtain ⟨c, hc⟩ := foldl_pick_some xs x
    simp [hc]

theorem snapOf_snapped {x y z a d u : Option SnapCandidate} (h : snapOf x y z = .snapped a d u) :
    x = a ∧ y = d ∧ z = u := by
  unfold snapOf at h
  split at h
  · cases h
  · cases h
    exact ⟨rfl, rfl, rfl⟩

theorem snapOf_unsnapped {x y z : Option SnapCandidate} :
    snapOf x y z = .unsnapped ↔ x = none ∧ y = none ∧ z = none := by
  unfold snapOf
  cases x <;> cases y <;> cases z <;> simp

theorem snapResolve_snapped {grip : SnapGrip} {free : Bool} {movingId : String} {m : SnapSeen}
    {neighbours : Array SnapNeighbour} {settings : SnapSettings} {scale : SnapScale}
    {rings : Array Float} {world : Float} {a d u : Option SnapCandidate}
    (h : snapResolve grip free movingId m neighbours settings scale rings world = .snapped a d u) :
    a = snapPick (reachableOn .across (snapOptions grip movingId m neighbours settings scale rings world)) ∧
      d = snapPick (reachableOn .down (snapOptions grip movingId m neighbours settings scale rings world)) ∧
      u = (if edged a || edged d then none
        else snapPick (reachableOn .out (snapOptions grip movingId m neighbours settings scale rings world))) := by
  unfold snapResolve at h
  split at h
  · cases h
  · split at h
    · cases h
    · obtain ⟨ha, hd, hu⟩ := snapOf_snapped h
      subst ha hd hu
      exact ⟨rfl, rfl, rfl⟩

/-- A candidate picked on an axis is one of the options within reach on it. -/
theorem picked_is_option {axis : SnapAxis} {os : List SnapOption} {c : SnapCandidate}
    (h : snapPick (reachableOn axis os) = some c) :
    ∃ o ∈ os, o.axis = axis ∧ o.candidate = c ∧ o.reachable = true := by
  obtain ⟨hm, -⟩ := snapPick_some h
  simp only [reachableOn, List.mem_map, List.mem_filter, Bool.and_eq_true, decide_eq_true_eq] at hm
  obtain ⟨o, ⟨ho, hx, hr⟩, rfl⟩ := hm
  exact ⟨o, ho, hx, rfl, hr⟩

/-- A snap is always one of the snaps the window could take on its axis, and one within reach:
how far it moves the window is within the threshold. -/
@[lungo_claim "lungo.law" subject snapResolve]
theorem snap_is_candidate (grip : SnapGrip) (free : Bool) (movingId : String) (m : SnapSeen)
    (neighbours : Array SnapNeighbour) (settings : SnapSettings) (scale : SnapScale)
    (rings : Array Float) (world : Float) (a d u : Option SnapCandidate)
    (h : snapResolve grip free movingId m neighbours settings scale rings world = .snapped a d u) :
    ∀ axis c, (axis = .across ∧ a = some c) ∨ (axis = .down ∧ d = some c) ∨ (axis = .out ∧ u = some c) →
      ∃ o ∈ snapOptions grip movingId m neighbours settings scale rings world,
        o.axis = axis ∧ o.candidate = c ∧ o.reachable = true := by
  obtain ⟨ha, hd, hu⟩ := snapResolve_snapped h
  rintro axis c (⟨rfl, hc⟩ | ⟨rfl, hc⟩ | ⟨rfl, hc⟩)
  · subst ha; exact picked_is_option hc
  · subst hd; exact picked_is_option hc
  · subst hu
    split at hc
    · cases hc
    · exact picked_is_option hc

/-- A snap's move is within its threshold, compared as numbers through their order keys. -/
@[lungo_claim "lungo.law" subject snapResolve]
theorem snap_within_threshold (grip : SnapGrip) (free : Bool) (movingId : String) (m : SnapSeen)
    (neighbours : Array SnapNeighbour) (settings : SnapSettings) (scale : SnapScale)
    (rings : Array Float) (world : Float) (a d u : Option SnapCandidate)
    (h : snapResolve grip free movingId m neighbours settings scale rings world = .snapped a d u)
    (c : SnapCandidate) (hc : a = some c ∨ d = some c ∨ u = some c) :
    ∃ o ∈ snapOptions grip movingId m neighbours settings scale rings world, o.candidate = c ∧
      (magnitudeKey c.delta : Int) ≤ floatKey o.threshold := by
  have hs := snap_is_candidate grip free movingId m neighbours settings scale rings world a d u h
  rcases hc with hc | hc | hc
  · obtain ⟨o, ho, -, hx, hr⟩ := hs .across c (.inl ⟨rfl, hc⟩)
    exact ⟨o, ho, hx, by subst hx; simpa [SnapOption.reachable] using hr⟩
  · obtain ⟨o, ho, -, hx, hr⟩ := hs .down c (.inr (.inl ⟨rfl, hc⟩))
    exact ⟨o, ho, hx, by subst hx; simpa [SnapOption.reachable] using hr⟩
  · obtain ⟨o, ho, -, hx, hr⟩ := hs .out c (.inr (.inr ⟨rfl, hc⟩))
    exact ⟨o, ho, hx, by subst hx; simpa [SnapOption.reachable] using hr⟩

/-- A magnitude's order key is below the bound: a double has 64 bits. -/
theorem magnitudeKey_lt (x : Float) : magnitudeKey x < keyBound := by
  unfold magnitudeKey keyBound
  exact UInt64.toNat_lt _

/-- A score orders snaps a neighbour's before the room's, then by the magnitude of their move, then
by rank (flush edges, level edges, centres, spokes and rings). -/
theorem score_lt_iff (b c : SnapCandidate) :
    b.score < c.score ↔ (b.constraint.ofRoom = false ∧ c.constraint.ofRoom = true) ∨
      (b.constraint.ofRoom = c.constraint.ofRoom ∧
        (magnitudeKey b.delta < magnitudeKey c.delta ∨
          (magnitudeKey b.delta = magnitudeKey c.delta ∧
            b.constraint.rank < c.constraint.rank))) := by
  have hb : b.constraint.rank < 4 := by cases b.constraint <;> simp [SnapConstraint.rank]
  have hc : c.constraint.rank < 4 := by cases c.constraint <;> simp [SnapConstraint.rank]
  have kb := magnitudeKey_lt b.delta
  have kc := magnitudeKey_lt c.delta
  unfold SnapCandidate.score
  cases b.constraint.ofRoom <;> cases c.constraint.ofRoom <;> simp <;> omega


/-- The snap that wins on each axis is a neighbour's whenever one is within reach on it, and the
nearest of its kind: no other snap within reach on that axis is a neighbour's where the winner is the
room's, and none of the winner's kind moves the window less, or as much with a lower rank. -/
@[lungo_claim "lungo.law" subject snapResolve]
theorem nearest_wins (grip : SnapGrip) (free : Bool) (movingId : String) (m : SnapSeen)
    (neighbours : Array SnapNeighbour) (settings : SnapSettings) (scale : SnapScale)
    (rings : Array Float) (world : Float) (a d u : Option SnapCandidate)
    (h : snapResolve grip free movingId m neighbours settings scale rings world = .snapped a d u)
    (c : SnapCandidate) (o : SnapOption)
    (ho : o ∈ snapOptions grip movingId m neighbours settings scale rings world)
    (hr : o.reachable = true)
    (hc : (o.axis = .across ∧ a = some c) ∨ (o.axis = .down ∧ d = some c) ∨
      (o.axis = .out ∧ u = some c)) :
    ¬ ((o.candidate.constraint.ofRoom = false ∧ c.constraint.ofRoom = true) ∨
      (o.candidate.constraint.ofRoom = c.constraint.ofRoom ∧
        (magnitudeKey o.candidate.delta < magnitudeKey c.delta ∨
          (magnitudeKey o.candidate.delta = magnitudeKey c.delta ∧
            o.candidate.constraint.rank < c.constraint.rank)))) := by
  rw [← score_lt_iff]
  obtain ⟨ha, hd, hu⟩ := snapResolve_snapped h
  have mem : ∀ axis, o.axis = axis →
      o.candidate ∈ reachableOn axis (snapOptions grip movingId m neighbours settings scale rings world) := by
    intro axis hx
    simp only [reachableOn, List.mem_map, List.mem_filter, Bool.and_eq_true, decide_eq_true_eq]
    exact ⟨o, ⟨ho, hx, hr⟩, rfl⟩
  rcases hc with ⟨hx, hc⟩ | ⟨hx, hc⟩ | ⟨hx, hc⟩
  · subst ha
    have := (snapPick_some hc).2 _ (mem _ hx)
    omega
  · subst hd
    have := (snapPick_some hc).2 _ (mem _ hx)
    omega
  · subst hu
    split at hc
    · cases hc
    · have := (snapPick_some hc).2 _ (mem _ hx)
      omega

/-- With nothing within reach on any axis the window does not snap; a window not dragged freely
snaps whenever something is within reach. -/
@[lungo_claim "lungo.law" subject snapResolve]
theorem unsnapped_iff_nothing_reachable (grip : SnapGrip) (movingId : String) (m : SnapSeen)
    (neighbours : Array SnapNeighbour) (settings : SnapSettings) (scale : SnapScale)
    (rings : Array Float) (world : Float)
    (hv : snapInvalid m neighbours settings scale rings world = none) (hd : m.distance > 0) :
    snapResolve grip false movingId m neighbours settings scale rings world = .unsnapped ↔
      ∀ o ∈ snapOptions grip movingId m neighbours settings scale rings world, o.reachable = false := by
  have key : ∀ axis,
      reachableOn axis (snapOptions grip movingId m neighbours settings scale rings world) = [] ↔
      ∀ o ∈ snapOptions grip movingId m neighbours settings scale rings world,
        o.axis = axis → o.reachable = false := by
    intro axis
    simp only [reachableOn, List.map_eq_nil_iff, List.filter_eq_nil_iff, Bool.and_eq_true,
      decide_eq_true_eq, not_and, Bool.not_eq_true]
  unfold snapResolve
  simp only [hv, hd, decide_true, Bool.not_true, Bool.false_or, Bool.false_eq_true, ite_false]
  rw [snapOf_unsnapped]
  constructor
  · rintro ⟨ha, hd', hu⟩ o ho
    have h1 := (key .across).1 (snapPick_none.1 ha)
    have h2 := (key .down).1 (snapPick_none.1 hd')
    rw [ha, hd'] at hu
    simp only [ringOut, edged, Bool.or_self, Bool.false_eq_true, ite_false] at hu
    have h3 := (key .out).1 (snapPick_none.1 hu)
    cases hx : o.axis
    · exact h1 o ho hx
    · exact h2 o ho hx
    · exact h3 o ho hx
  · intro h
    have h1 := snapPick_none.2 ((key .across).2 fun o ho _ => h o ho)
    have h2 := snapPick_none.2 ((key .down).2 fun o ho _ => h o ho)
    have h3 := snapPick_none.2 ((key .out).2 fun o ho _ => h o ho)
    simp [h1, h2, h3, ringOut, edged]

/-- A window dragged freely does not snap: it goes exactly where the pointer takes it. -/
@[lungo_claim "lungo.law" subject snapResolve]
theorem free_drag_follows_the_pointer (grip : SnapGrip) (movingId : String) (m : SnapSeen)
    (neighbours : Array SnapNeighbour) (settings : SnapSettings) (scale : SnapScale)
    (rings : Array Float) (world : Float)
    (hv : snapInvalid m neighbours settings scale rings world = none) :
    snapResolve grip true movingId m neighbours settings scale rings world = .unsnapped := by
  simp [snapResolve, hv]

/-- A window seen from no distance does not snap. -/
@[lungo_claim "lungo.law" subject snapResolve]
theorem unseen_no_snap (grip : SnapGrip) (free : Bool) (movingId : String) (m : SnapSeen)
    (neighbours : Array SnapNeighbour) (settings : SnapSettings) (scale : SnapScale)
    (rings : Array Float) (world : Float)
    (hv : snapInvalid m neighbours settings scale rings world = none) (hd : ¬ m.distance > 0) :
    snapResolve grip free movingId m neighbours settings scale rings world = .unsnapped := by
  simp [snapResolve, hv, hd]

/-- A number that is not finite, or a scale not above zero, is refused, naming where it is, before
anything is weighed. -/
@[lungo_claim "lungo.law" subject snapResolve]
theorem invalid_input_refused (grip : SnapGrip) (free : Bool) (movingId : String) (m : SnapSeen)
    (neighbours : Array SnapNeighbour) (settings : SnapSettings) (scale : SnapScale)
    (rings : Array Float) (world : Float) (field : String)
    (hv : snapInvalid m neighbours settings scale rings world = some field) :
    snapResolve grip free movingId m neighbours settings scale rings world = .invalid field := by
  simp [snapResolve, hv]

/-- Each option a neighbour offers is one of its snaps, naming that neighbour, moving the window by
`deltaFor` it, within the reach of its axis. -/
theorem neighbour_option_shape {m : SnapSeen} {world : Float} {across down : SnapReach}
    {index : Nat} {n : SnapSeen} {o : SnapOption}
    (ho : o ∈ neighbourOptions m world across down index n) :
    o.candidate.constraint ∈ neighbourConstraints index ∧
      o.candidate.delta = deltaFor m (relative m n world) across down o.candidate.constraint ∧
      o.threshold = reachFor across down o.candidate.constraint := by
  unfold neighbourOptions at ho
  simp only [List.mem_map, List.mem_filter] at ho
  obtain ⟨c, ⟨hc, -⟩, rfl⟩ := ho
  exact ⟨hc, rfl, rfl⟩

/-- A neighbour's snap names the neighbour it came from. -/
theorem neighbourConstraints_name {index : Nat} {c : SnapConstraint}
    (h : c ∈ neighbourConstraints index) :
    (∃ side, c = .edge side index) ∨ (∃ side, c = .level side index) ∨
      (∃ line, c = .align line index) := by
  simp only [neighbourConstraints, List.mem_cons, List.not_mem_nil, or_false] at h
  rcases h with h | h | h | h | h | h | h | h | h | h <;> subst h <;> simp

/-- Where each option the window could take comes from: a neighbour's snap, a spoke, or a ring. -/
theorem option_source {grip : SnapGrip} {movingId : String} {m : SnapSeen}
    {neighbours : Array SnapNeighbour} {settings : SnapSettings} {scale : SnapScale}
    {rings : Array Float} {world : Float} {o : SnapOption}
    (ho : o ∈ snapOptions grip movingId m neighbours settings scale rings world) :
    grip.takes o.candidate.constraint = true ∧
    ((∃ i, ∃ _ : i < neighbours.size,
        o ∈ neighbourOptions m world (reaches m settings scale).1 (reaches m settings scale).2 i
          neighbours[i].seen) ∨
      (o.candidate.constraint = .spoke ∧ o.threshold = (reaches m settings scale).1.reach) ∨
      ∃ i, i < rings.size ∧ o.candidate.constraint = .ring i ∧
        o.candidate.delta = rings[i]! - m.distance ∧ o.threshold = settings.ring) := by
  unfold snapOptions at ho
  simp only [List.mem_filter] at ho
  obtain ⟨ho, ht⟩ := ho
  refine ⟨ht, ?_⟩
  simp only [List.mem_append, List.mem_flatMap, List.mem_map, List.mem_range] at ho
  rcases ho with (⟨j, hj, hm⟩ | ho) | ⟨j, hj, rfl⟩
  · split at hm
    · simp at hm
    · left
      refine ⟨j, hj, ?_⟩
      have e : neighbours[j]! = neighbours[j] := by simp [hj]
      rw [e] at hm
      exact hm
  · right; left
    cases hs : spokeTurn m.heading (settings.spoke * (pi / 180)) <;> rw [hs] at ho
    · simp at ho
    · simp only [List.mem_cons, List.not_mem_nil, or_false] at ho
      subst ho; exact ⟨rfl, rfl⟩
  · right; right
    exact ⟨j, hj, rfl, rfl, rfl⟩

/-- An option that names neighbour `i` by an edge, flush or level, came from that neighbour. -/
theorem named_neighbour_offered {grip : SnapGrip} {movingId : String} {m : SnapSeen}
    {neighbours : Array SnapNeighbour} {settings : SnapSettings} {scale : SnapScale}
    {rings : Array Float} {world : Float} {o : SnapOption} {i : Nat} {side : SnapSide}
    (ho : o ∈ snapOptions grip movingId m neighbours settings scale rings world)
    (hn : o.candidate.constraint = .edge side i ∨ o.candidate.constraint = .level side i) :
    ∃ _ : i < neighbours.size,
      o ∈ neighbourOptions m world (reaches m settings scale).1 (reaches m settings scale).2 i
        neighbours[i].seen := by
  obtain ⟨-, hs⟩ := option_source ho
  rcases hs with ⟨j, hj, hm⟩ | ⟨hs, -⟩ | ⟨k, -, hk, -⟩
  · obtain ⟨hc, -⟩ := neighbour_option_shape hm
    have : j = i := by
      rcases neighbourConstraints_name hc with ⟨s, e⟩ | ⟨s, e⟩ | ⟨l, e⟩ <;>
        rcases hn with hn | hn <;> rw [hn] at e <;> cases e <;> rfl
    subst this
    exact ⟨hj, hm⟩
  · rcases hn with hn | hn <;> rw [hn] at hs <;> cases hs
  · rcases hn with hn | hn <;> rw [hn] at hk <;> cases hk

/-- A chosen snap across or down is an option on that axis. -/
theorem chosen_option {grip : SnapGrip} {free : Bool} {movingId : String} {m : SnapSeen}
    {neighbours : Array SnapNeighbour} {settings : SnapSettings} {scale : SnapScale}
    {rings : Array Float} {world : Float} {a d u : Option SnapCandidate}
    (h : snapResolve grip free movingId m neighbours settings scale rings world = .snapped a d u)
    {c : SnapCandidate} (hc : a = some c ∨ d = some c) :
    ∃ o ∈ snapOptions grip movingId m neighbours settings scale rings world, o.candidate = c := by
  have hs := snap_is_candidate grip free movingId m neighbours settings scale rings world a d u h
  rcases hc with hc | hc
  · obtain ⟨o, ho, -, hoc, -⟩ := hs .across c (.inl ⟨rfl, hc⟩)
    exact ⟨o, ho, hoc⟩
  · obtain ⟨o, ho, -, hoc, -⟩ := hs .down c (.inr (.inl ⟨rfl, hc⟩))
    exact ⟨o, ho, hoc⟩

/-- A flush snap puts the window's edge exactly against the neighbour's facing edge, as the view
draws them: it moves the edge from where it stands to the neighbour's facing edge, the padding
outwards from it (`padded`; none by default), on the screen at either window's distance. -/
@[lungo_claim "lungo.law" subject snapResolve]
theorem flush_edge_meets (grip : SnapGrip) (free : Bool) (movingId : String) (m : SnapSeen)
    (neighbours : Array SnapNeighbour) (settings : SnapSettings) (scale : SnapScale)
    (rings : Array Float) (world : Float) (a d u : Option SnapCandidate)
    (h : snapResolve grip free movingId m neighbours settings scale rings world = .snapped a d u)
    (c : SnapCandidate) (hc : a = some c ∨ d = some c) (side : SnapSide) (i : Nat)
    (he : c.constraint = .edge side i) :
    ∃ hi : i < neighbours.size,
      c.delta = padded side ((relative m neighbours[i].seen world).edge side.facing)
          (reachOf (reaches m settings scale).1 (reaches m settings scale).2 side).pad -
        m.edge side := by
  obtain ⟨o, ho, rfl⟩ := chosen_option h hc
  obtain ⟨hi, hm⟩ := named_neighbour_offered ho (.inl he)
  obtain ⟨-, hd, -⟩ := neighbour_option_shape hm
  exact ⟨hi, by rw [hd, he]; rfl⟩

/-- A level snap puts the window's edge exactly level with the same edge of the neighbour, as the
view draws them: it moves the edge from where it stands to where the neighbour's stands. -/
@[lungo_claim "lungo.law" subject snapResolve]
theorem level_edge_meets (grip : SnapGrip) (free : Bool) (movingId : String) (m : SnapSeen)
    (neighbours : Array SnapNeighbour) (settings : SnapSettings) (scale : SnapScale)
    (rings : Array Float) (world : Float) (a d u : Option SnapCandidate)
    (h : snapResolve grip free movingId m neighbours settings scale rings world = .snapped a d u)
    (c : SnapCandidate) (hc : a = some c ∨ d = some c) (side : SnapSide) (i : Nat)
    (he : c.constraint = .level side i) :
    ∃ hi : i < neighbours.size,
      c.delta = (relative m neighbours[i].seen world).edge side - m.edge side := by
  obtain ⟨o, ho, rfl⟩ := chosen_option h hc
  obtain ⟨hi, hm⟩ := named_neighbour_offered ho (.inr he)
  obtain ⟨-, hd, -⟩ := neighbour_option_shape hm
  exact ⟨hi, by rw [hd, he]; rfl⟩

/-- A resize snaps only an edge it drags: every snap it takes puts one of the dragged edges in
place, and none moves its centre or its distance. -/
@[lungo_claim "lungo.law" subject snapResolve]
theorem resize_snaps_a_dragged_edge (sides : List SnapSide) (free : Bool) (movingId : String)
    (m : SnapSeen) (neighbours : Array SnapNeighbour) (settings : SnapSettings) (scale : SnapScale)
    (rings : Array Float) (world : Float) (a d u : Option SnapCandidate)
    (h : snapResolve (.resize sides) free movingId m neighbours settings scale rings world =
      .snapped a d u)
    (c : SnapCandidate) (hc : a = some c ∨ d = some c ∨ u = some c) :
    ∃ side ∈ sides, c.constraint.moves = some side := by
  obtain ⟨o, ho, rfl, -⟩ := snap_within_threshold _ free movingId m neighbours settings scale rings
    world a d u h c hc
  obtain ⟨ht, -⟩ := option_source ho
  simp only [SnapGrip.takes] at ht
  split at ht
  · rename_i side hs
    exact ⟨side, by simpa using ht, hs⟩
  · cases ht

/-- A ring snap takes the window's distance to one of the rings given, out from the camera. -/
@[lungo_claim "lungo.law" subject snapResolve]
theorem ring_snap_reaches_a_ring (grip : SnapGrip) (free : Bool) (movingId : String) (m : SnapSeen)
    (neighbours : Array SnapNeighbour) (settings : SnapSettings) (scale : SnapScale)
    (rings : Array Float) (world : Float) (a d u : Option SnapCandidate)
    (h : snapResolve grip free movingId m neighbours settings scale rings world = .snapped a d u)
    (c : SnapCandidate) (hc : u = some c) :
    ∃ i, i < rings.size ∧ c.constraint = .ring i ∧ c.delta = rings[i]! - m.distance := by
  obtain ⟨o, ho, hx, rfl, -⟩ := snap_is_candidate grip free movingId m neighbours settings scale
    rings world a d u h .out c (.inr (.inr ⟨rfl, hc⟩))
  obtain ⟨-, hs⟩ := option_source ho
  rcases hs with ⟨j, hj, hm⟩ | ⟨hs, -⟩ | ⟨k, hk, hc', hd, -⟩
  · obtain ⟨hc', -⟩ := neighbour_option_shape hm
    simp only [SnapOption.axis] at hx
    rcases neighbourConstraints_name hc' with ⟨s, e⟩ | ⟨s, e⟩ | ⟨l, e⟩ <;> rw [e] at hx <;>
      first
      | (cases s <;> simp [SnapConstraint.axis, SnapSide.axis] at hx)
      | (cases l <;> simp [SnapConstraint.axis] at hx)
  · simp only [SnapOption.axis, hs, SnapConstraint.axis] at hx; cases hx
  · exact ⟨k, hk, hc', hd⟩

/-- A spoke turns the window by no more than the reach across, the same CSS pixels a neighbour's
snap is taken within; a ring moves it out by no more than the ring threshold, in world units. -/
@[lungo_claim "lungo.law" subject snapResolve]
theorem room_snaps_within_reach (grip : SnapGrip) (free : Bool) (movingId : String) (m : SnapSeen)
    (neighbours : Array SnapNeighbour) (settings : SnapSettings) (scale : SnapScale)
    (rings : Array Float) (world : Float) (a d u : Option SnapCandidate)
    (h : snapResolve grip free movingId m neighbours settings scale rings world = .snapped a d u)
    (c : SnapCandidate) (hc : a = some c ∨ d = some c ∨ u = some c) :
    (c.constraint = .spoke →
      (magnitudeKey c.delta : Int) ≤ floatKey (reaches m settings scale).1.reach) ∧
    (∀ i, c.constraint = .ring i → (magnitudeKey c.delta : Int) ≤ floatKey settings.ring) := by
  obtain ⟨o, ho, rfl, hr⟩ := snap_within_threshold grip free movingId m neighbours settings scale
    rings world a d u h c hc
  obtain ⟨-, src⟩ := option_source ho
  rcases src with ⟨j, hj, hm⟩ | ⟨hsp, hth⟩ | ⟨k, -, hk, -, hth⟩
  · obtain ⟨hc', -⟩ := neighbour_option_shape hm
    constructor
    · intro e
      rcases neighbourConstraints_name hc' with ⟨s, e'⟩ | ⟨s, e'⟩ | ⟨l, e'⟩ <;> rw [e'] at e <;>
        cases e
    · intro i e
      rcases neighbourConstraints_name hc' with ⟨s, e'⟩ | ⟨s, e'⟩ | ⟨l, e'⟩ <;> rw [e'] at e <;>
        cases e
  · refine ⟨fun _ => hth ▸ hr, fun i e => ?_⟩
    rw [hsp] at e; cases e
  · refine ⟨fun e => ?_, fun _ _ => hth ▸ hr⟩
    rw [hk] at e; cases e

/-- A gesture that does not change the window's distance never moves it nearer or farther: a move
across the screen, or a resize, takes no ring. -/
@[lungo_claim "lungo.law" subject snapResolve]
theorem distance_kept_unless_changed (grip : SnapGrip) (free : Bool) (movingId : String)
    (m : SnapSeen) (neighbours : Array SnapNeighbour) (settings : SnapSettings) (scale : SnapScale)
    (rings : Array Float) (world : Float) (a d u : Option SnapCandidate)
    (h : snapResolve grip free movingId m neighbours settings scale rings world = .snapped a d u)
    (hg : grip ≠ .move true) : u = none := by
  cases hu : u with
  | none => rfl
  | some c =>
    exfalso
    obtain ⟨i, -, hci, -⟩ := ring_snap_reaches_a_ring grip free movingId m neighbours settings
      scale rings world a d u h c hu
    obtain ⟨o, ho, -, hoc, -⟩ := snap_is_candidate grip free movingId m neighbours settings scale
      rings world a d u h .out c (.inr (.inr ⟨rfl, hu⟩))
    obtain ⟨ht, -⟩ := option_source ho
    rw [hoc, hci] at ht
    cases grip with
    | move outward =>
      cases outward
      · simp [SnapGrip.takes] at ht
      · exact hg rfl
    | resize sides => simp [SnapGrip.takes, SnapConstraint.moves] at ht

/-- Without spokes (a spacing of zero) a window's heading never snaps to one. -/
@[lungo_claim "lungo.law" subject snapResolve]
theorem no_spoke_without_spokes (grip : SnapGrip) (free : Bool) (movingId : String) (m : SnapSeen)
    (neighbours : Array SnapNeighbour) (settings : SnapSettings) (scale : SnapScale)
    (rings : Array Float) (world : Float) (a d u : Option SnapCandidate)
    (h : snapResolve grip free movingId m neighbours settings scale rings world = .snapped a d u)
    (hs : ¬ settings.spoke * (pi / 180) > 0) (c : SnapCandidate) (hc : a = some c) :
    c.constraint ≠ .spoke := by
  obtain ⟨o, ho, -, rfl, -⟩ := snap_is_candidate grip free movingId m neighbours settings scale
    rings world a d u h .across c (.inl ⟨rfl, hc⟩)
  obtain ⟨-, src⟩ := option_source ho
  rcases src with ⟨j, hj, hm⟩ | ⟨hsp, -⟩ | ⟨k, -, hk, -⟩
  · obtain ⟨hc', -⟩ := neighbour_option_shape hm
    rcases neighbourConstraints_name hc' with ⟨s, e⟩ | ⟨s, e⟩ | ⟨l, e⟩ <;> rw [e] <;>
      exact fun e => nomatch e
  · exfalso
    unfold snapOptions at ho
    simp only [List.mem_filter, List.mem_append, List.mem_flatMap, List.mem_map,
      List.mem_range] at ho
    obtain ⟨ho, -⟩ := ho
    rcases ho with (⟨j, -, hj⟩ | ho) | ⟨j, -, rfl⟩
    · split at hj
      · simp at hj
      · obtain ⟨hc', -⟩ := neighbour_option_shape hj
        rcases neighbourConstraints_name hc' with ⟨s, e⟩ | ⟨s, e⟩ | ⟨l, e⟩ <;> rw [e] at hsp <;>
          cases hsp
    · simp only [spokeTurn, hs, ite_false] at ho
      simp at ho
    · cases hsp
  · rw [hk]; exact fun e => nomatch e

/-- A window whose edge snaps to a neighbour's, flush or level, keeps its distance: no ring moves
it. -/
@[lungo_claim "lungo.law" subject snapResolve]
theorem edge_keeps_distance (grip : SnapGrip) (free : Bool) (movingId : String) (m : SnapSeen)
    (neighbours : Array SnapNeighbour) (settings : SnapSettings) (scale : SnapScale)
    (rings : Array Float) (world : Float) (a d u : Option SnapCandidate)
    (h : snapResolve grip free movingId m neighbours settings scale rings world = .snapped a d u)
    (he : edged a = true ∨ edged d = true) : u = none := by
  obtain ⟨-, -, hu⟩ := snapResolve_snapped h
  rcases he with he | he <;> simp [hu, he]

end Swf.AppSnap
