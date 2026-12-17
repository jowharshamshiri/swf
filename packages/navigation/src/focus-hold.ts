import type { Id, JsonValue, TxResult } from '@swf/core';
import { makeError, SwfFailure } from '@swf/core';
import type {
  ClaimContext,
  CommandOutcome,
  GestureClaim,
  InteractionCommand,
  InteractionPolicy,
  KeyBinding,
} from '@swf/interaction';
import { INTERACTION_API_VERSION } from '@swf/interaction';
import type { FocusDirection } from './focus.js';
import { FOCUS_DIRECTIONS } from './focus.js';
import type { View } from './view.js';
import { ViewRefusal } from './view.js';

/**
 * While a window is in focus, the room behind it holds still, so leaving the focus shows it exactly
 * as it was: the keys that would turn the camera, raise it, or move, resize or pick out windows
 * step the focus instead (the arrows across) or do nothing; a drag on the focused window's bar or
 * frame moves nothing; and the wheel there does nothing (navigation's wheel holds it,
 * `WheelBurstOptions.still`). Its live content keeps its own input.
 */

/** The router's command that moves the focus to the next or previous window at its distance. */
export const FOCUS_STEP_COMMAND_ID = 'focus.step';

/** The router's command a drag on the focused window's bar or frame names: it moves nothing. */
export const FOCUS_HOLD_COMMAND_ID = 'focus.hold';

/** The policy that takes a drag on the focused window's bar or frame. */
export const FOCUS_HOLD_POLICY_ID = 'swf.navigation.focus-hold/1';

/** A view change said as a command's outcome, a refusal of the view's as nothing done. */
function outcomeOf(change: () => TxResult, name: string): CommandOutcome {
  try {
    const result = change();
    if (result.status === 'queued') {
      throw new SwfFailure(
        makeError(
          'INVALID_TRANSITION',
          `command ${name} cannot run inside a workspace event listener`,
        ),
      );
    }
    return result;
  } catch (error) {
    if (error instanceof ViewRefusal) {
      return { status: 'unchanged', reason: error.message };
    }
    throw error;
  }
}

/**
 * The command {@link FOCUS_STEP_COMMAND_ID} `{ direction }`: moves the focus to the next or the
 * previous window at the focused window's distance (`View.stepFocus`), or says why it did not.
 */
export function focusStepCommand(view: View): InteractionCommand {
  return Object.freeze({
    id: FOCUS_STEP_COMMAND_ID,
    run(args: JsonValue): CommandOutcome {
      const direction =
        typeof args === 'object' && args !== null && !Array.isArray(args)
          ? (args as Readonly<Record<string, JsonValue>>)['direction']
          : undefined;
      if (!(FOCUS_DIRECTIONS as readonly unknown[]).includes(direction)) {
        throw new SwfFailure(
          makeError(
            'INVALID_INPUT',
            `command ${FOCUS_STEP_COMMAND_ID}: direction must be one of ${FOCUS_DIRECTIONS.join(', ')}`,
            { path: 'args.direction' },
          ),
        );
      }
      return outcomeOf(() => view.stepFocus(direction as FocusDirection), FOCUS_STEP_COMMAND_ID);
    },
  });
}

/** The command {@link FOCUS_HOLD_COMMAND_ID}: it moves nothing, saying why. */
export const focusHoldCommand: InteractionCommand = Object.freeze({
  id: FOCUS_HOLD_COMMAND_ID,
  run: (): CommandOutcome => ({
    status: 'unchanged',
    reason: 'a window is in focus: the room behind it holds still',
  }),
});

/**
 * Takes one pointer's drag on the bar or the frame of the window in focus, over every policy that
 * moves or resizes a window, and does nothing with it: the window stays where it stands in the
 * room. A press that does not drag, and every button on the bar, are left as they are.
 */
export function focusHoldPolicy(view: View, viewportId: Id): InteractionPolicy {
  return Object.freeze({
    id: FOCUS_HOLD_POLICY_ID,
    apiVersion: INTERACTION_API_VERSION,
    priority: 1000,
    operations: Object.freeze([FOCUS_HOLD_COMMAND_ID]),
    claim(context: ClaimContext): GestureClaim | null {
      const focused = view.inFocus();
      if (
        focused === null ||
        context.viewportId !== viewportId ||
        context.pointers.length !== 1 ||
        !(
          context.region === 'title-bar' ||
          context.region === 'chrome' ||
          context.region === 'resize-handle' ||
          context.region === 'background'
        )
      ) {
        return null;
      }
      return {
        kind: 'drag',
        pointers: 1,
        operation: FOCUS_HOLD_COMMAND_ID,
        nodeId: focused,
        begin: () => ({
          update: () => undefined,
          finish: () => ({ outcome: 'unchanged' }),
          cancel: () => undefined,
        }),
      };
    },
  });
}

/**
 * The keymap while a window is in focus: undo and redo as `base` binds them, and the arrows across
 * stepping the focus, right to the next window and left to the previous; every other key of the
 * room's is unbound, so none moves the room behind the window.
 */
export function focusKeymap(base: readonly KeyBinding[]): KeyBinding[] {
  return [
    ...base.filter(
      (binding) => binding.command === 'history.undo' || binding.command === 'history.redo',
    ),
    {
      key: 'ArrowRight',
      modifiers: [],
      command: FOCUS_STEP_COMMAND_ID,
      args: { direction: 'next' },
    },
    {
      key: 'ArrowLeft',
      modifiers: [],
      command: FOCUS_STEP_COMMAND_ID,
      args: { direction: 'previous' },
    },
  ];
}
