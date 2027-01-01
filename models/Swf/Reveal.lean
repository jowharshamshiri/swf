import Lungo

/-!
How far the view moves to show a window, along one axis, when it is to move no more than it must:
the window's outline on the view as it is, from `low` to `high`, in a view `size` long, all in
whole parts of a pixel the host chooses. A window in view already moves nothing; one past an end is
brought in from that end, whole; one larger than the view starts where the view does, so its title
bar, or its left side, is in sight.
-/
namespace Swf.Reveal

/-- How far on along the axis the view moves: back when negative. -/
def showBy (size low high : Int) : Int :=
  if size < high - low then low
  else if low < 0 then low
  else if size < high then high - size
  else 0

/-- A window that fits in the view is wholly in it once the view has moved. -/
@[lungo_claim "lungo.law" subject showBy]
theorem shown_whole (size low high : Int) (fits : high - low ≤ size) :
    0 ≤ low - showBy size low high ∧ high - showBy size low high ≤ size := by
  unfold showBy; split <;> (try split) <;> (try split) <;> omega

/-- No shorter move shows it whole. -/
@[lungo_claim "lungo.law" subject showBy]
theorem moved_the_least (size low high by' : Int) (fits : high - low ≤ size)
    (shows : 0 ≤ low - by' ∧ high - by' ≤ size) :
    (showBy size low high).natAbs ≤ by'.natAbs := by
  unfold showBy; split <;> (try split) <;> (try split) <;> omega

/-- A window in view already moves nothing. -/
@[lungo_claim "lungo.law" subject showBy]
theorem in_view_moves_nothing (size low high : Int) (h : 0 ≤ low ∧ high ≤ size) :
    showBy size low high = 0 := by
  unfold showBy; split <;> (try split) <;> (try split) <;> omega

/-- A window larger than the view starts where the view does. -/
@[lungo_claim "lungo.law" subject showBy]
theorem larger_starts_with_the_view (size low high : Int) (h : size < high - low) :
    low - showBy size low high = 0 := by
  unfold showBy; split <;> omega

end Swf.Reveal
