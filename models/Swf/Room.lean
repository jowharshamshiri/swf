import Lungo
import Swf.Order

/-!
The room every window stands in: a torus. The camera stands on the room's centre line: a window's
place is its heading round that line (radians, increasing to the right, 0 straight ahead of the
room), its distance from it along the floor, and its height in the world, both in world units.
Headings wrap by a whole turn and heights by the world's height, by one rule (`wrap`): a window
moved past the top of the world comes in at its bottom, as one turned past straight behind comes
in on the other side. Every window shares the one floor and the one height scale.

A window stays inside the room along the floor: no nearer the centre line than its nearest floor
distance and no farther than its farthest; round and up and down it has no limit. Moving a window
by a pointer turns its heading by the pointer's motion across the view, as the view maps headings
to pixels (a turn to the pixels the world's width spans), and raises or lowers it by the pointer's
motion down, as the view maps heights to rows, whatever its distance: the window moves with the
pointer both ways. Held with Shift, the motion up or down moves it along the floor instead, nearer
or farther; the wheel does too, by a factor per notch. A window dropped on the floor plan stands
where it was dropped, kept inside the room.

Numbers are compared by their order keys (`Swf.Order.floatKey`), which order finite doubles as
the numbers do.
-/
namespace Swf.Room

open Swf.Order (floatKey)

/-- A window's place in the room. -/
structure RoomPlace where
  /-- Its heading round the room's centre line, in radians, increasing to the right. -/
  heading : Float
  /-- Its distance from the centre line along the floor, in world units. -/
  floor : Float
  /-- Its height in the world, in world units. -/
  height : Float
deriving Inhabited

/-- What the room keeps a window within: how far from the centre line it may stand along the floor,
and the world's height, which heights wrap by. -/
structure RoomLimits where
  /-- The nearest distance along the floor. -/
  nearest : Float
  /-- The farthest distance along the floor. -/
  farthest : Float
  /-- The world's height, in world units: heights wrap by it, as headings wrap by a turn. -/
  height : Float
deriving Inhabited

/-- How a pointer's motion moves a window along the floor: per pixel, and per wheel notch. -/
structure RoomPace where
  /-- World units along the floor for each pixel up or down, Shift held. -/
  floorPerPixel : Float
  /-- The wheel's factor on the floor distance for each pixel it scrolls, as an exponent. -/
  floorPerWheel : Float
deriving Inhabited

/-- A value kept within `[lo, hi]`, by order keys; `lo` itself for anything below it, `hi` for
anything above, the value otherwise. -/
def keepWithin (v lo hi : Float) : Float :=
  if floatKey v < floatKey lo then lo else if floatKey hi < floatKey v then hi else v

/-! ## Wrapping

One rule wraps every axis of the room that has no end: a value is brought by whole periods into
the half-open range of one period centred on 0. Headings wrap by a whole turn, heights by the
world's height. -/

/-- A whole turn, 2π radians: the period headings wrap by. -/
def turn : Float := 6.283185307179586

/-- Whether `v` lies within half a period of 0, from `-period / 2` up to but not including
`period / 2`: the range `wrap` brings values into. -/
def wrapped (v period : Float) : Bool :=
  decide (floatKey (-(period / 2)) ≤ floatKey v) && decide (floatKey v < floatKey (period / 2))

/-- `v` moved by the whole periods that bring it nearest the range, as arithmetic gives it. -/
def wrapStep (v period : Float) : Float :=
  v - period * Float.floor ((v + period / 2) / period)

/-- `v` brought by whole periods within half a period of 0 (`wrapped`): left as it is when it
lies there already, so wrapping a wrapped value changes nothing. A value whose arithmetic rounds
onto the range's open end is the range's start, the same place a period on. The period is
positive and finite and the value finite; `wrap` is given nothing else. -/
def wrap (v period : Float) : Float :=
  if wrapped v period then v
  else if wrapped (wrapStep v period) period then wrapStep v period
  else -(period / 2)

/-- A heading turned into half a turn either way of straight ahead. -/
def wrapHeading (a : Float) : Float := wrap a turn

/-- A place kept inside the room: its floor distance within the limits, its heading wrapped by a
turn and its height by the world's height. -/
def keepInRoom (l : RoomLimits) (p : RoomPlace) : RoomPlace :=
  { heading := wrapHeading p.heading,
    floor := keepWithin p.floor l.nearest l.farthest,
    height := wrap p.height l.height }

/-- How near a limit of the floor a reading lies to read as the limit itself, in world units: a
billionth of a unit, far coarser than the rounding a point's coordinates carry once a place has been
turned into them (a few units in the last place of a double near the room's 13.5, through a heading's
sine and cosine and the windows' groups), and far finer than any place a window is put at. -/
def readTolerance : Float := 1e-9

/-- A distance read back against the floor's limits `lo` and `hi`: a reading within
`readTolerance` of a limit is that limit exactly, so a window the room keeps at a wall reads as
standing at it; any other reading is left as it is, so no move that starts from it is changed. -/
def readAt (v lo hi : Float) : Float :=
  if (v - lo).abs ≤ readTolerance then lo
  else if (v - hi).abs ≤ readTolerance then hi
  else v

/-- The place of a point of the room, `x` to the right, `y` up and `z` toward the viewer as the
room starts (straight ahead is `-z`), its distance along the floor read against the floor's limits
(`readAt`), kept inside the room. -/
def placeOf (l : RoomLimits) (x y z : Float) : RoomPlace :=
  keepInRoom l
    { heading := Float.atan2 x (-z),
      floor := readAt (Float.sqrt (x * x + z * z)) l.nearest l.farthest,
      height := y }

/-- A point of the room relative to its centre line, in world units: `x` to the right, `y` up,
`z` toward the viewer as the room starts (straight ahead is `-z`). -/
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

/-- A pointer's motion over the view since a window was taken: across and down in pixels, the
pixels a whole turn spans across the view (the world's width, drawn at the view's zoom), the rows it
draws a world unit of height in, and whether Shift moves it along the floor. -/
structure RoomDrag where
  /-- Where the window stood when it was taken. -/
  start : RoomPlace
  /-- Pixels to the right since it was taken. -/
  dx : Float
  /-- Pixels down since it was taken. -/
  dy : Float
  /-- The pixels a whole turn spans across the view. -/
  across : Float
  /-- The view's pixels down for each world unit of height. -/
  perUnit : Float
  /-- Shift is held: up and down move it along the floor. -/
  alongFloor : Bool
deriving Inhabited

/-- The heading a drag turns a window to: by the motion across, at the view's angle per pixel, a
turn for the pixels a turn spans. -/
def dragHeading (d : RoomDrag) : Float :=
  d.start.heading + d.dx / d.across * turn

/-- The height a drag raises or lowers a window to: by the motion down, at the view's rows per
unit of height (down is lower). -/
def dragHeight (d : RoomDrag) : Float :=
  d.start.height - d.dy / d.perUnit

/-- Where a drag puts a window: turned by the motion across; raised or lowered by the motion down,
or, Shift held, moved along the floor by it; kept inside the room. -/
def dragStep (l : RoomLimits) (pace : RoomPace) (d : RoomDrag) : RoomPlace :=
  if d.alongFloor then
    keepInRoom l { heading := dragHeading d, floor := d.start.floor + d.dy * pace.floorPerPixel,
                   height := d.start.height }
  else
    keepInRoom l { heading := dragHeading d, floor := d.start.floor, height := dragHeight d }

/-- Where the wheel puts a window: nearer or farther along the floor by a factor for the pixels it
scrolls (down is farther), its heading and height kept, inside the room. -/
def wheelOnFloor (l : RoomLimits) (pace : RoomPace) (p : RoomPlace) (deltaY : Float) : RoomPlace :=
  keepInRoom l { p with floor := p.floor * Float.exp (deltaY * pace.floorPerWheel) }

/-- Where a window dropped on the floor plan stands: at the point of the floor it was dropped on
(`x` to the right, `z` toward the viewer), at its own height, inside the room. -/
def floorDrop (l : RoomLimits) (p : RoomPlace) (x z : Float) : RoomPlace :=
  placeOf l x p.height z

/-! ## The camera

The camera stands on the room's centre line at a height of its own and always looks level: it turns
round (its heading) and moves up and down the world (its height). Its height wraps by the world's
height as a window's does, so it moves up or down without end, as it turns round without end. The
view draws the room's heights in rows, a fixed number of pixels a unit, the camera's own height at
its middle row: moving the camera up moves the picture down. -/

/-- The camera's height once it moves `amount` world units up from `height` (down for a negative
amount): a drag on the room or a key, wrapping by the world's height. -/
def raisedBy (l : RoomLimits) (height amount : Float) : Float := wrap (height + amount) l.height

/-- What bringing a window into view decides the camera's height from: the height now, where the
window's outline (its card with its title bar) stands at that height, as rows of the view from its
top, the view's height, how many pixels the picture moves down for each world unit the camera moves
up, and the world's height. -/
structure RevealFacts where
  /-- The camera's height now, in world units. -/
  height : Float
  /-- The outline's top row at that height, in pixels from the view's top (negative above it). -/
  top : Float
  /-- The outline's bottom row at that height, in pixels from the view's top. -/
  bottom : Float
  /-- The view's height, in pixels. -/
  rows : Float
  /-- How far the picture moves down for each world unit the camera moves up, in pixels. -/
  perUnit : Float
  /-- The world's height, in world units, which the camera's height wraps by. -/
  world : Float
deriving Inhabited

/-- The outline stands wholly in the view: its top at or below the view's top, its bottom at or
above the view's bottom. -/
def RevealFacts.inView (f : RevealFacts) : Bool :=
  decide (floatKey 0 ≤ floatKey f.top) && decide (floatKey f.bottom ≤ floatKey f.rows)

/-- The outline is no taller than the view. -/
def RevealFacts.fits (f : RevealFacts) : Bool :=
  decide (floatKey (f.bottom - f.top) ≤ floatKey f.rows)

/-- The height the camera moves to as it turns to bring a window into view: kept when its outline is
wholly in view already; else the outline centred down the view; else, taller than the view, its top
at the view's top so its title bar is in sight. Wrapped by the world's height. -/
def revealHeight (f : RevealFacts) : Float :=
  if f.inView then wrap f.height f.world
  else if f.fits then wrap (f.height + (f.rows / 2 - (f.top + f.bottom) / 2) / f.perUnit) f.world
  else wrap (f.height - f.top / f.perUnit) f.world

/-! ## Invariants -/

/-- The limits are in order: the nearest no farther than the farthest, and the world has a height
above zero, so half of it below 0 lies below half of it above. -/
def RoomLimits.ordered (l : RoomLimits) : Prop :=
  floatKey l.nearest ≤ floatKey l.farthest ∧ floatKey (-(l.height / 2)) < floatKey (l.height / 2)

/-- A place inside the room: its floor distance within the limits, its heading within half a turn
of straight ahead and its height within half the world's height of 0. -/
def RoomLimits.holds (l : RoomLimits) (p : RoomPlace) : Prop :=
  floatKey l.nearest ≤ floatKey p.floor ∧ floatKey p.floor ≤ floatKey l.farthest ∧
    wrapped p.heading turn = true ∧ wrapped p.height l.height = true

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

/-- Half a turn below straight ahead lies below half a turn above it. -/
theorem turn_ordered : floatKey (-(turn / 2)) < floatKey (turn / 2) := by
  decide

/-- Wrapping by a period above zero lands within half a period of 0. -/
@[lungo_claim "lungo.law" subject wrap]
theorem wrap_within (v period : Float) (h : floatKey (-(period / 2)) < floatKey (period / 2)) :
    wrapped (wrap v period) period = true := by
  unfold wrap
  split
  · assumption
  · split
    · assumption
    · simp [wrapped, h]

/-- A value already within half a period of 0 is left as it is: wrapping twice is wrapping once. -/
@[lungo_claim "lungo.law" subject wrap]
theorem wrap_inside (v period : Float) (h : wrapped v period = true) : wrap v period = v := by
  simp [wrap, h]

/-- A heading wrapped lies within half a turn of straight ahead. -/
theorem wrapHeading_within (a : Float) : wrapped (wrapHeading a) turn = true :=
  wrap_within a turn turn_ordered

/-- A place kept inside the room is inside it. -/
@[lungo_claim "lungo.law" subject keepInRoom]
theorem keepInRoom_holds (l : RoomLimits) (p : RoomPlace) (h : l.ordered) :
    l.holds (keepInRoom l p) := by
  have f := keepWithin_within p.floor l.nearest l.farthest h.1
  exact ⟨f.1, f.2, wrapHeading_within p.heading, wrap_within p.height l.height h.2⟩

/-- Headings and heights wrap by the one rule, each by its own period: a turn and the world's
height. -/
@[lungo_claim "lungo.law" subject keepInRoom]
theorem keepInRoom_wraps_both_ways (l : RoomLimits) (p : RoomPlace) :
    (keepInRoom l p).heading = wrap p.heading turn ∧
      (keepInRoom l p).height = wrap p.height l.height := ⟨rfl, rfl⟩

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

/-- A reading within the tolerance of the floor's far limit, and not of its near one, is the far
limit exactly. -/
@[lungo_claim "lungo.law" subject readAt]
theorem read_at_far_limit (v lo hi : Float) (near : ¬ (v - lo).abs ≤ readTolerance)
    (far : (v - hi).abs ≤ readTolerance) : readAt v lo hi = hi := by
  simp [readAt, near, far]

/-- A reading within the tolerance of the floor's near limit is the near limit exactly. -/
@[lungo_claim "lungo.law" subject readAt]
theorem read_at_near_limit (v lo hi : Float) (near : (v - lo).abs ≤ readTolerance) :
    readAt v lo hi = lo := by
  simp [readAt, near]

/-- A reading farther than the tolerance from both limits is left as it is. -/
@[lungo_claim "lungo.law" subject readAt]
theorem read_elsewhere_unchanged (v lo hi : Float) (near : ¬ (v - lo).abs ≤ readTolerance)
    (far : ¬ (v - hi).abs ≤ readTolerance) : readAt v lo hi = v := by
  simp [readAt, near, far]

/-- A point's distance along the floor is read against the floor's limits before it is kept inside
the room; its height is wrapped as it is. -/
@[lungo_claim "lungo.law" subject placeOf]
theorem place_read_at_limits (l : RoomLimits) (x y z : Float) :
    placeOf l x y z = keepInRoom l
      { heading := Float.atan2 x (-z),
        floor := readAt (Float.sqrt (x * x + z * z)) l.nearest l.farthest,
        height := y } := rfl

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
    (dragStep l pace d).heading = wrap (d.start.heading + d.dx / d.across * turn) turn := by
  unfold dragStep
  split <;> rfl

/-- Without Shift, a drag raises or lowers a window by the motion down alone, at the view's rows
per unit, wrapping by the world's height as the heading wraps by a turn. -/
@[lungo_claim "lungo.law" subject dragStep]
theorem height_by_motion_down (l : RoomLimits) (pace : RoomPace) (d : RoomDrag)
    (h : d.alongFloor = false) :
    (dragStep l pace d).height = wrap (d.start.height - d.dy / d.perUnit) l.height := by
  simp [dragStep, h, keepInRoom, dragHeight]

/-- Held with Shift, a drag moves a window along the floor and keeps its height (wrapped). -/
@[lungo_claim "lungo.law" subject dragStep]
theorem along_the_floor_keeps_the_height (l : RoomLimits) (pace : RoomPace) (d : RoomDrag)
    (h : d.alongFloor = true) :
    (dragStep l pace d).height = wrap d.start.height l.height := by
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
      (wheelOnFloor l pace p deltaY).height = wrap p.height l.height := by
  simp [wheelOnFloor, keepInRoom]

/-- A place stands at its own height, whatever its heading and floor distance: the room has one
height scale. -/
@[lungo_claim "lungo.law" subject pointOf]
theorem point_at_its_height (p : RoomPlace) : (pointOf p).y = p.height := rfl

/-- The camera moves up and down without end: wherever it moves, its height stays within half the
world's height of 0. -/
@[lungo_claim "lungo.law" subject raisedBy]
theorem raised_within (l : RoomLimits) (height amount : Float) (h : l.ordered) :
    wrapped (raisedBy l height amount) l.height = true :=
  wrap_within _ _ h.2

/-- The camera's height moves by the one rule a window's height wraps by. -/
@[lungo_claim "lungo.law" subject raisedBy]
theorem raised_wraps (l : RoomLimits) (height amount : Float) :
    raisedBy l height amount = wrap (height + amount) l.height := rfl

/-- Bringing a window into view leaves the camera's height within half the world's height of 0. -/
@[lungo_claim "lungo.law" subject revealHeight]
theorem reveal_within (f : RevealFacts)
    (h : floatKey (-(f.world / 2)) < floatKey (f.world / 2)) :
    wrapped (revealHeight f) f.world = true := by
  unfold revealHeight
  split
  · exact wrap_within _ _ h
  · split <;> exact wrap_within _ _ h

/-- A window wholly in view already is brought into view without moving the camera up or down. -/
@[lungo_claim "lungo.law" subject revealHeight]
theorem reveal_keeps_a_window_in_view (f : RevealFacts) (h : f.inView = true)
    (inside : wrapped f.height f.world = true) : revealHeight f = f.height := by
  simp only [revealHeight, h, ↓reduceIte]
  exact wrap_inside _ _ inside

/-- A window partly out of view that fits the view is centred down it. -/
@[lungo_claim "lungo.law" subject revealHeight]
theorem reveal_centres_a_window_that_fits (f : RevealFacts) (out : f.inView = false)
    (fits : f.fits = true) :
    revealHeight f = wrap (f.height + (f.rows / 2 - (f.top + f.bottom) / 2) / f.perUnit) f.world := by
  simp [revealHeight, out, fits]

/-- A window partly out of view and taller than the view is brought in with its top, its title bar,
at the view's top: no window is so tall or stands so high or low that its title bar is out of
reach. -/
@[lungo_claim "lungo.law" subject revealHeight]
theorem reveal_tops_a_window_taller_than_the_view (f : RevealFacts) (out : f.inView = false)
    (tall : f.fits = false) : revealHeight f = wrap (f.height - f.top / f.perUnit) f.world := by
  simp [revealHeight, out, tall]

end Swf.Room
