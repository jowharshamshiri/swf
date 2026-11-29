import Lungo
import Swf.Order

/-!
The room every window stands in. The camera is at the room's centre, on its floor's level: a
window's place is its heading round the centre (radians, increasing to the right, 0 straight
ahead of the room), its distance from the centre along the floor, and its height above the
camera's level, both in world units. Every window shares the one floor, the one height scale and
the one horizon; how high a window looks (its elevation) is only derived, from its height and its
distance along the floor.

A window stays inside the room: no nearer the centre than its nearest floor distance, no farther
than its farthest, and between its lowest and highest heights. Moving a window by a pointer turns
its heading by the pointer's motion across the view, as the view maps headings to pixels, and
raises or lowers it by a fixed height for each pixel up or down, whatever its distance, so one
pixel is the same height near and far. Held with Shift, the motion up or down moves it along the
floor instead, nearer or farther; the wheel does too, by a factor per notch. A window dropped on the
floor plan stands where it was dropped, kept inside the room.

Numbers are compared by their order keys (`Swf.Order.floatKey`), which order finite doubles as
the numbers do.
-/
namespace Swf.Room

open Swf.Order (floatKey)

/-- A window's place in the room. -/
structure RoomPlace where
  /-- Its heading round the room's centre, in radians, increasing to the right. -/
  heading : Float
  /-- Its distance from the centre along the floor, in world units. -/
  floor : Float
  /-- Its height above the camera's level, in world units. -/
  height : Float
deriving Inhabited

/-- How far a window may stand from the centre and how high: inside these, in world units. -/
structure RoomLimits where
  /-- The nearest distance along the floor. -/
  nearest : Float
  /-- The farthest distance along the floor. -/
  farthest : Float
  /-- The lowest height. -/
  lowest : Float
  /-- The highest height. -/
  highest : Float
deriving Inhabited

/-- How a pointer's motion moves a window: per pixel, and per wheel notch. -/
structure RoomPace where
  /-- World units of height for each pixel up or down. -/
  heightPerPixel : Float
  /-- World units along the floor for each pixel up or down, Shift held. -/
  floorPerPixel : Float
  /-- The wheel's factor on the floor distance for each pixel it scrolls, as an exponent. -/
  floorPerWheel : Float
deriving Inhabited

/-- A value kept within `[lo, hi]`, by order keys; `lo` itself for anything below it, `hi` for
anything above, the value otherwise. -/
def keepWithin (v lo hi : Float) : Float :=
  if floatKey v < floatKey lo then lo else if floatKey hi < floatKey v then hi else v

/-- A heading turned into `(-π, π]`. -/
def wrapHeading (a : Float) : Float := Float.atan2 (Float.sin a) (Float.cos a)

/-- A place kept inside the room: its floor distance and height within the limits, its heading
wrapped. -/
def keepInRoom (l : RoomLimits) (p : RoomPlace) : RoomPlace :=
  { heading := wrapHeading p.heading,
    floor := keepWithin p.floor l.nearest l.farthest,
    height := keepWithin p.height l.lowest l.highest }

/-- How near a limit of the room a reading lies to read as the limit itself, in world units: a
billionth of a unit, far coarser than the rounding a point's coordinates carry once a place has been
turned into them (a few units in the last place of a double near the room's 13.5, through a heading's
sine and cosine and the windows' groups), and far finer than any place a window is put at. -/
def readTolerance : Float := 1e-9

/-- A distance or height read back against the room's limits `lo` and `hi`: a reading within
`readTolerance` of a limit is that limit exactly, so a window the room keeps at a wall reads as
standing at it; any other reading is left as it is, so no move that starts from it is changed. -/
def readAt (v lo hi : Float) : Float :=
  if (v - lo).abs ≤ readTolerance then lo
  else if (v - hi).abs ≤ readTolerance then hi
  else v

/-- The place of a point of the room, `x` to the right, `y` up and `z` toward the viewer as the
room starts (straight ahead is `-z`), its distance along the floor and its height read against the
room's limits (`readAt`), kept inside the room. -/
def placeOf (l : RoomLimits) (x y z : Float) : RoomPlace :=
  keepInRoom l
    { heading := Float.atan2 x (-z),
      floor := readAt (Float.sqrt (x * x + z * z)) l.nearest l.farthest,
      height := readAt y l.lowest l.highest }

/-- A point of the room relative to its centre, in world units: `x` to the right, `y` up, `z`
toward the viewer as the room starts (straight ahead is `-z`). -/
structure RoomPoint where
  /-- To the right. -/
  x : Float
  /-- Up. -/
  y : Float
  /-- Toward the viewer. -/
  z : Float
deriving Inhabited

/-- Where a place stands in the room. -/
def pointOf (p : RoomPlace) : RoomPoint :=
  { x := p.floor * Float.sin p.heading, y := p.height, z := -(p.floor * Float.cos p.heading) }

/-- How high a place looks from the camera: its elevation above the horizon, in radians, from its
height and its distance along the floor (a place at the centre looks level with the camera's
up, never through it). -/
def elevationOf (p : RoomPlace) : Float :=
  Float.atan2 p.height (if floatKey p.floor < floatKey 0.01 then 0.01 else p.floor)

/-- A pointer's motion over the view since a window was taken: across and down in pixels, the
view's width in pixels and its horizontal field of view in radians, and whether Shift moves it
along the floor. -/
structure RoomDrag where
  /-- Where the window stood when it was taken. -/
  start : RoomPlace
  /-- Pixels to the right since it was taken. -/
  dx : Float
  /-- Pixels down since it was taken. -/
  dy : Float
  /-- The view's width, in pixels. -/
  width : Float
  /-- The view's horizontal field of view, in radians. -/
  fieldOfView : Float
  /-- Shift is held: up and down move it along the floor. -/
  alongFloor : Bool
deriving Inhabited

/-- The heading a drag turns a window to: by the motion across, at the view's angle per pixel. -/
def dragHeading (d : RoomDrag) : Float :=
  d.start.heading + d.dx / d.width * d.fieldOfView

/-- Where a drag puts a window: turned by the motion across; raised or lowered by the motion down
(a fixed height a pixel), or, Shift held, moved along the floor by it; kept inside the room. -/
def dragStep (l : RoomLimits) (pace : RoomPace) (d : RoomDrag) : RoomPlace :=
  if d.alongFloor then
    keepInRoom l { heading := dragHeading d, floor := d.start.floor + d.dy * pace.floorPerPixel,
                   height := d.start.height }
  else
    keepInRoom l { heading := dragHeading d, floor := d.start.floor,
                   height := d.start.height - d.dy * pace.heightPerPixel }

/-- Where the wheel puts a window: nearer or farther along the floor by a factor for the pixels it
scrolls (down is farther), its heading and height kept, inside the room. -/
def wheelOnFloor (l : RoomLimits) (pace : RoomPace) (p : RoomPlace) (deltaY : Float) : RoomPlace :=
  keepInRoom l { p with floor := p.floor * Float.exp (deltaY * pace.floorPerWheel) }

/-- Where a window dropped on the floor plan stands: at the point of the floor it was dropped on
(`x` to the right, `z` toward the viewer), at its own height, inside the room. -/
def floorDrop (l : RoomLimits) (p : RoomPlace) (x z : Float) : RoomPlace :=
  placeOf l x p.height z

/-! ## The camera's look

The camera stands at the room's centre. It turns round (its heading) and looks up and down (its
pitch, in radians above the horizon), from straight down to straight up and never past either. The
room's every height lies between, so some pitch brings any window into view: the view keeps the
room upright and moves its picture down as the camera looks up, a window's card keeping its own
size in pixels. -/

/-- How steeply the camera may look up or down: straight up, π/2 radians. -/
def pitchLimit : Float := 1.5707963267948966

/-- A pitch kept from straight down to straight up. -/
def keepPitch (pitch : Float) : Float := keepWithin pitch (-pitchLimit) pitchLimit

/-- A pitch read back from a camera's rotation, against straight up and straight down: one within
`readTolerance` of either is that limit exactly, so a camera looking straight up reads as doing so
whatever rounding its rotation carries; any other is left as it is. -/
def readPitch (pitch : Float) : Float := readAt pitch (-pitchLimit) pitchLimit

/-- The camera's pitch once it looks `angle` radians further up than `pitch`, as read
(`readPitch`), or down for a negative angle: a drag on the room, the wheel or a key, stopping at
straight up or straight down. -/
def pitchedBy (pitch angle : Float) : Float := keepPitch (readPitch pitch + angle)

/-- What bringing a window into view decides the camera's pitch from: the pitch now, where the
window's outline (its card with its title bar) stands at that pitch, as rows of the view from its
top, the view's height, and how many pixels its picture moves down for each radian the camera
looks further up. -/
structure RevealFacts where
  /-- The camera's pitch now, in radians. -/
  pitch : Float
  /-- The outline's top row at that pitch, in pixels from the view's top (negative above it). -/
  top : Float
  /-- The outline's bottom row at that pitch, in pixels from the view's top. -/
  bottom : Float
  /-- The view's height, in pixels. -/
  height : Float
  /-- How far the picture moves down for each radian the camera looks further up, in pixels. -/
  perRadian : Float
deriving Inhabited

/-- The outline stands wholly in the view: its top at or below the view's top, its bottom at or
above the view's bottom. -/
def RevealFacts.inView (f : RevealFacts) : Bool :=
  decide (floatKey 0 ≤ floatKey f.top) && decide (floatKey f.bottom ≤ floatKey f.height)

/-- The outline is no taller than the view. -/
def RevealFacts.fits (f : RevealFacts) : Bool :=
  decide (floatKey (f.bottom - f.top) ≤ floatKey f.height)

/-- The pitch that brings a window into view as the camera turns to it: kept when its outline is
wholly in view already; else the outline centred down the view; else, taller than the view, its top
at the view's top so its title bar is in sight. Kept from straight down to straight up. -/
def revealPitch (f : RevealFacts) : Float :=
  if f.inView then keepPitch f.pitch
  else if f.fits then keepPitch (f.pitch + (f.height / 2 - (f.top + f.bottom) / 2) / f.perRadian)
  else keepPitch (f.pitch - f.top / f.perRadian)

/-- Where a window's outline's top stands at a pitch, in pixels from the view's top: moved down by
`perRadian` for each radian the pitch is above the pitch now. -/
def RevealFacts.topAt (f : RevealFacts) (pitch : Float) : Float :=
  f.top + (pitch - f.pitch) * f.perRadian

/-- How a window is brought into view: by looking to a pitch, or, where no pitch from straight down
to straight up brings its title bar into view, by showing it in focus, which scales its card to the
view. -/
inductive RevealLook where
  /-- The camera looks to this pitch, in radians, as it turns to the window. -/
  | pitch (to : Float)
  /-- The window is shown in focus: its card, taller than any pitch can bring its top into view,
  standing high or low, is scaled to the view, its title bar in sight. -/
  | focus
deriving Inhabited

/-- How a window is brought into view: at `revealPitch` when the window stays wholly in view or its
title bar comes into view there (its outline's top at or below the view's top); in focus otherwise,
a card taller than the reach of the pitch from where it stands. -/
def revealLook (f : RevealFacts) : RevealLook :=
  if f.inView || decide (floatKey 0 ≤ floatKey (f.topAt (revealPitch f))) then .pitch (revealPitch f)
  else .focus

/-! ## Invariants -/

/-- The limits are in order: the nearest no farther than the farthest, the lowest no higher than
the highest. -/
def RoomLimits.ordered (l : RoomLimits) : Prop :=
  floatKey l.nearest ≤ floatKey l.farthest ∧ floatKey l.lowest ≤ floatKey l.highest

/-- A place inside the room: its floor distance and height within the limits. -/
def RoomLimits.holds (l : RoomLimits) (p : RoomPlace) : Prop :=
  floatKey l.nearest ≤ floatKey p.floor ∧ floatKey p.floor ≤ floatKey l.farthest ∧
    floatKey l.lowest ≤ floatKey p.height ∧ floatKey p.height ≤ floatKey l.highest

theorem keepWithin_within (v lo hi : Float) (h : floatKey lo ≤ floatKey hi) :
    floatKey lo ≤ floatKey (keepWithin v lo hi) ∧ floatKey (keepWithin v lo hi) ≤ floatKey hi := by
  unfold keepWithin
  split
  · exact ⟨Int.le_refl _, h⟩
  · rename_i h1
    split
    · exact ⟨h, Int.le_refl _⟩
    · rename_i h2
      exact ⟨Int.not_lt.mp h1, Int.not_lt.mp h2⟩

/-- A place kept inside the room is inside it. -/
@[lungo_claim "lungo.law" subject keepInRoom]
theorem keepInRoom_holds (l : RoomLimits) (p : RoomPlace) (h : l.ordered) :
    l.holds (keepInRoom l p) := by
  have f := keepWithin_within p.floor l.nearest l.farthest h.1
  have g := keepWithin_within p.height l.lowest l.highest h.2
  exact ⟨f.1, f.2, g.1, g.2⟩

/-- A window a drag moves stays inside the room. -/
@[lungo_claim "lungo.law" subject dragStep]
theorem drag_stays_in_room (l : RoomLimits) (pace : RoomPace) (d : RoomDrag) (h : l.ordered) :
    l.holds (dragStep l pace d) := by
  unfold dragStep
  split <;> exact keepInRoom_holds l _ h

/-- A window the wheel moves stays inside the room. -/
@[lungo_claim "lungo.law" subject wheelOnFloor]
theorem wheel_stays_in_room (l : RoomLimits) (pace : RoomPace) (p : RoomPlace) (deltaY : Float)
    (h : l.ordered) : l.holds (wheelOnFloor l pace p deltaY) :=
  keepInRoom_holds l _ h

/-- A window dropped on the floor plan stands inside the room. -/
@[lungo_claim "lungo.law" subject floorDrop]
theorem drop_stays_in_room (l : RoomLimits) (p : RoomPlace) (x z : Float) (h : l.ordered) :
    l.holds (floorDrop l p x z) :=
  keepInRoom_holds l _ h

/-- A reading within the tolerance of the room's far limit, and not of its near one, is the far
limit exactly. -/
@[lungo_claim "lungo.law" subject readAt]
theorem read_at_far_limit (v lo hi : Float) (near : ¬ (v - lo).abs ≤ readTolerance)
    (far : (v - hi).abs ≤ readTolerance) : readAt v lo hi = hi := by
  simp [readAt, near, far]

/-- A reading within the tolerance of the room's near limit is the near limit exactly. -/
@[lungo_claim "lungo.law" subject readAt]
theorem read_at_near_limit (v lo hi : Float) (near : (v - lo).abs ≤ readTolerance) :
    readAt v lo hi = lo := by
  simp [readAt, near]

/-- A reading farther than the tolerance from both limits is left as it is. -/
@[lungo_claim "lungo.law" subject readAt]
theorem read_elsewhere_unchanged (v lo hi : Float) (near : ¬ (v - lo).abs ≤ readTolerance)
    (far : ¬ (v - hi).abs ≤ readTolerance) : readAt v lo hi = v := by
  simp [readAt, near, far]

/-- A point's place is read against the room's limits before it is kept inside the room. -/
@[lungo_claim "lungo.law" subject placeOf]
theorem place_read_at_limits (l : RoomLimits) (x y z : Float) :
    placeOf l x y z = keepInRoom l
      { heading := Float.atan2 x (-z),
        floor := readAt (Float.sqrt (x * x + z * z)) l.nearest l.farthest,
        height := readAt y l.lowest l.highest } := rfl

/-- Every point of the room has its place inside it. -/
@[lungo_claim "lungo.law" subject placeOf]
theorem place_in_room (l : RoomLimits) (x y z : Float) (h : l.ordered) :
    l.holds (placeOf l x y z) :=
  keepInRoom_holds l _ h

/-- A pixel up or down is the same height whatever the window's distance: two windows at the same
height and heading, at any floor distances, are raised or lowered alike by the same motion. -/
@[lungo_claim "lungo.law" subject dragStep]
theorem height_per_pixel_whatever_the_distance (l : RoomLimits) (pace : RoomPace) (d : RoomDrag)
    (r : Float) :
    (dragStep l pace { d with start := { d.start with floor := r } }).height =
      (dragStep l pace d).height := by
  unfold dragStep
  split <;> rfl

/-- A drag turns a window by the motion across alone, at the view's angle per pixel, whatever its
distance and height. -/
@[lungo_claim "lungo.law" subject dragStep]
theorem heading_by_motion_across (l : RoomLimits) (pace : RoomPace) (d : RoomDrag) :
    (dragStep l pace d).heading = wrapHeading (d.start.heading + d.dx / d.width * d.fieldOfView) := by
  unfold dragStep
  split <;> rfl

/-- Held with Shift, a drag moves a window along the floor and keeps its height (inside the
room). -/
@[lungo_claim "lungo.law" subject dragStep]
theorem along_the_floor_keeps_the_height (l : RoomLimits) (pace : RoomPace) (d : RoomDrag)
    (h : d.alongFloor = true) :
    (dragStep l pace d).height = keepWithin d.start.height l.lowest l.highest := by
  simp [dragStep, h, keepInRoom]

/-- Without Shift, a drag keeps a window's floor distance (inside the room). -/
@[lungo_claim "lungo.law" subject dragStep]
theorem across_and_up_keeps_the_floor (l : RoomLimits) (pace : RoomPace) (d : RoomDrag)
    (h : d.alongFloor = false) :
    (dragStep l pace d).floor = keepWithin d.start.floor l.nearest l.farthest := by
  simp [dragStep, h, keepInRoom]

/-- The wheel keeps a window's heading and height. -/
@[lungo_claim "lungo.law" subject wheelOnFloor]
theorem wheel_keeps_heading_and_height (l : RoomLimits) (pace : RoomPace) (p : RoomPlace)
    (deltaY : Float) :
    (wheelOnFloor l pace p deltaY).heading = wrapHeading p.heading ∧
      (wheelOnFloor l pace p deltaY).height = keepWithin p.height l.lowest l.highest := by
  simp [wheelOnFloor, keepInRoom]

/-- How high a place looks depends on its height and its distance along the floor alone, never on
its heading: every window shares the one horizon. -/
@[lungo_claim "lungo.law" subject elevationOf]
theorem elevation_whatever_the_heading (p : RoomPlace) (a : Float) :
    elevationOf { p with heading := a } = elevationOf p := rfl

/-- A place stands at its own height, whatever its heading and floor distance: the room has one
height scale. -/
@[lungo_claim "lungo.law" subject pointOf]
theorem point_at_its_height (p : RoomPlace) : (pointOf p).y = p.height := rfl

/-- Straight up lies above the horizon, and straight down, its opposite, below it: the pitch's
limits are in order either side of looking level. -/
@[lungo_claim "lungo.law" subject pitchLimit]
theorem pitch_limits_either_side_of_level :
    floatKey (-pitchLimit) < floatKey 0 ∧ floatKey 0 < floatKey pitchLimit := by
  decide

/-- Straight down is no steeper than straight up: the pitch's limits are in order. -/
theorem pitch_limits_ordered : floatKey (-pitchLimit) ≤ floatKey pitchLimit :=
  Int.le_of_lt (Int.lt_trans pitch_limits_either_side_of_level.1 pitch_limits_either_side_of_level.2)

/-- A value already within its limits is kept as it is. -/
theorem keepWithin_inside (v lo hi : Float) (lo_le : floatKey lo ≤ floatKey v)
    (le_hi : floatKey v ≤ floatKey hi) : keepWithin v lo hi = v := by
  have below : ¬ floatKey v < floatKey lo := Int.not_lt.mpr lo_le
  have above : ¬ floatKey hi < floatKey v := Int.not_lt.mpr le_hi
  simp [keepWithin, below, above]

/-- A pitch kept from straight down to straight up lies there. -/
@[lungo_claim "lungo.law" subject keepPitch]
theorem keepPitch_within (pitch : Float) :
    floatKey (-pitchLimit) ≤ floatKey (keepPitch pitch) ∧
      floatKey (keepPitch pitch) ≤ floatKey pitchLimit :=
  keepWithin_within pitch _ _ pitch_limits_ordered

/-- A pitch from straight down to straight up is kept as it is. -/
@[lungo_claim "lungo.law" subject keepPitch]
theorem keepPitch_inside (pitch : Float) (down : floatKey (-pitchLimit) ≤ floatKey pitch)
    (up : floatKey pitch ≤ floatKey pitchLimit) : keepPitch pitch = pitch :=
  keepWithin_inside pitch _ _ down up

/-- Looking up or down never takes the camera past straight up or straight down. -/
@[lungo_claim "lungo.law" subject pitchedBy]
theorem pitched_within (pitch angle : Float) :
    floatKey (-pitchLimit) ≤ floatKey (pitchedBy pitch angle) ∧
      floatKey (pitchedBy pitch angle) ≤ floatKey pitchLimit :=
  keepPitch_within _

/-- A pitch read within the tolerance of straight up is straight up exactly. -/
@[lungo_claim "lungo.law" subject readPitch]
theorem read_straight_up (pitch : Float) (down : ¬ (pitch - -pitchLimit).abs ≤ readTolerance)
    (up : (pitch - pitchLimit).abs ≤ readTolerance) : readPitch pitch = pitchLimit :=
  read_at_far_limit pitch _ _ down up

/-- A pitch read within the tolerance of straight down is straight down exactly. -/
@[lungo_claim "lungo.law" subject readPitch]
theorem read_straight_down (pitch : Float) (down : (pitch - -pitchLimit).abs ≤ readTolerance) :
    readPitch pitch = -pitchLimit :=
  read_at_near_limit pitch _ _ down

/-- A pitch read farther than the tolerance from straight up and straight down is left as it is. -/
@[lungo_claim "lungo.law" subject readPitch]
theorem read_pitch_elsewhere (pitch : Float) (down : ¬ (pitch - -pitchLimit).abs ≤ readTolerance)
    (up : ¬ (pitch - pitchLimit).abs ≤ readTolerance) : readPitch pitch = pitch :=
  read_elsewhere_unchanged pitch _ _ down up

/-- Looking no further up or down leaves a pitch as it is read. -/
@[lungo_claim "lungo.law" subject pitchedBy]
theorem pitched_by_nothing (pitch : Float)
    (down : floatKey (-pitchLimit) ≤ floatKey (readPitch pitch + 0))
    (up : floatKey (readPitch pitch + 0) ≤ floatKey pitchLimit) :
    pitchedBy pitch 0 = readPitch pitch + 0 :=
  keepPitch_inside _ down up

/-- Bringing a window into view never pitches the camera past straight up or straight down. -/
@[lungo_claim "lungo.law" subject revealPitch]
theorem reveal_within (f : RevealFacts) :
    floatKey (-pitchLimit) ≤ floatKey (revealPitch f) ∧
      floatKey (revealPitch f) ≤ floatKey pitchLimit := by
  unfold revealPitch
  split
  · exact keepPitch_within _
  · split <;> exact keepPitch_within _

/-- A window wholly in view already is brought into view without pitching the camera. -/
@[lungo_claim "lungo.law" subject revealPitch]
theorem reveal_keeps_a_window_in_view (f : RevealFacts) (h : f.inView = true)
    (down : floatKey (-pitchLimit) ≤ floatKey f.pitch) (up : floatKey f.pitch ≤ floatKey pitchLimit) :
    revealPitch f = f.pitch := by
  simp only [revealPitch, h, ↓reduceIte]
  exact keepPitch_inside _ down up

/-- A window partly out of view that fits the view is centred down it. -/
@[lungo_claim "lungo.law" subject revealPitch]
theorem reveal_centres_a_window_that_fits (f : RevealFacts) (out : f.inView = false)
    (fits : f.fits = true) :
    revealPitch f = keepPitch (f.pitch + (f.height / 2 - (f.top + f.bottom) / 2) / f.perRadian) := by
  simp [revealPitch, out, fits]

/-- A window partly out of view and taller than the view is brought in with its top, its title bar,
at the view's top. -/
@[lungo_claim "lungo.law" subject revealPitch]
theorem reveal_tops_a_window_taller_than_the_view (f : RevealFacts) (out : f.inView = false)
    (tall : f.fits = false) : revealPitch f = keepPitch (f.pitch - f.top / f.perRadian) := by
  simp [revealPitch, out, tall]

/-- Brought into view by looking, a window is looked at from `revealPitch`, within straight down
and straight up. -/
@[lungo_claim "lungo.law" subject revealLook]
theorem reveal_look_pitches_by_reveal_pitch (f : RevealFacts) (to : Float)
    (h : revealLook f = .pitch to) : to = revealPitch f := by
  unfold revealLook at h
  split at h
  · injection h with h; exact h.symm
  · cases h

/-- A window is shown in focus exactly when it is not wholly in view and its title bar does not come
into view at the pitch that would bring it in. -/
@[lungo_claim "lungo.law" subject revealLook]
theorem reveal_focuses_only_out_of_reach (f : RevealFacts) :
    revealLook f = .focus ↔
      f.inView = false ∧ ¬ floatKey 0 ≤ floatKey (f.topAt (revealPitch f)) := by
  unfold revealLook
  cases hv : f.inView <;> by_cases ht : floatKey 0 ≤ floatKey (f.topAt (revealPitch f)) <;>
    simp [ht]

/-- A window wholly in view is never shown in focus to bring it into view. -/
@[lungo_claim "lungo.law" subject revealLook]
theorem reveal_in_view_never_focuses (f : RevealFacts) (h : f.inView = true) :
    revealLook f = .pitch (revealPitch f) := by
  simp [revealLook, h]

end Swf.Room
