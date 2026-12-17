import type { CancelReason, Id, JsonValue, SwfError } from '@swf/core';
import { makeError, SwfFailure } from '@swf/core';
import type {
  ClaimContext,
  CommandOutcome,
  GestureClaim,
  GestureFinish,
  InteractionCommand,
  InteractionPolicy,
} from '@swf/interaction';
import { INTERACTION_API_VERSION } from '@swf/interaction';
import type { IconDrawing, TitleBarButton } from '@swf/presentation';

/**
 * The buttons on a window's title bar: the host's actions on the window, then navigation's own:
 * on the window in focus previous and next, then focus, which focuses the window and on the window
 * in focus leaves the focus, while focus is on, and close at the bar's right end, as an editor's
 * title bar shows its actions before the tab's close. A press on one presses it, and nothing else:
 * it neither moves nor selects the window, and never pairs into a double press.
 */

/** The ID of navigation's own button on every window's title bar, which removes the window. */
export const CLOSE_BUTTON_ID = 'swf.close';

/**
 * The ID of navigation's own button on every window's title bar while focus is on: it focuses the
 * window, over the whole view, and on the window in focus leaves the focus.
 */
export const FOCUS_BUTTON_ID = 'swf.focus';

/** The ID of the button on the title bar of the window in focus that focuses the next window. */
export const NEXT_BUTTON_ID = 'swf.focus.next';

/** The ID of the button on the title bar of the window in focus that focuses the previous one. */
export const PREVIOUS_BUTTON_ID = 'swf.focus.previous';

/** Navigation's own buttons: a host's action takes none of these IDs. */
export const NAVIGATION_BUTTON_IDS: readonly string[] = Object.freeze([
  CLOSE_BUTTON_ID,
  FOCUS_BUTTON_ID,
  NEXT_BUTTON_ID,
  PREVIOUS_BUTTON_ID,
]);

/** The command that presses a button on a window's title bar, as a press on it does. */
export const PRESS_COMMAND_ID = 'window.press';

/** The policy that takes a press on a button of a window's title bar. */
export const TITLE_BUTTON_POLICY_ID = 'swf.navigation.title-button/1';

/**
 * An action the host gives a window, shown as a button on its title bar, before navigation's own.
 * Its ID is the host's, and none of {@link NAVIGATION_BUTTON_IDS}.
 */
export interface WindowAction extends TitleBarButton {
  /**
   * Does the action, when its button is pressed or {@link PRESS_COMMAND_ID} names it. It changes
   * nothing in the scene through navigation: what it does is the host's, and the host says how it
   * went. A throw is the press's failure, which reaches the caller of the command, or the router's
   * listener errors for a press.
   */
  run(): void;
}

/**
 * The icons navigation draws its own controls with on each window's title bar, each an icon drawing
 * (`iconDrawingIssue`).
 */
export interface NavigationIcons {
  /** The close. */
  readonly close: IconDrawing;
  /** Focus, on a window not in focus: the window given the whole view. */
  readonly focus: IconDrawing;
  /** Focus, on the window in focus: the room shown again. */
  readonly leaveFocus: IconDrawing;
  /** The next window at the focused window's distance. */
  readonly next: IconDrawing;
  /** The previous window at the focused window's distance. */
  readonly previous: IconDrawing;
}

/**
 * Presses the button `button` on window `nodeId`'s title bar: navigation's own close removes the
 * window (`removeWindows`), its focus focuses the window or leaves the focus (`swf.focus.toggle`),
 * its next and previous move the focus, and any other runs the host's action. Throws {@link SwfFailure}
 * (`INVALID_INPUT`) naming the argument at fault for a window that is not one, or a button its bar
 * does not have.
 */
export type PressTitleButton = (nodeId: Id, button: string) => CommandOutcome;

const reasonOf = (error: SwfError): CancelReason =>
  error.code === 'CONSTRAINT_REJECTED' || error.code === 'LOCKED'
    ? 'constraint-rejected'
    : 'commit-rejected';

/** How a press of a button ended, as a gesture finishes: what its command came to. */
function finished(outcome: CommandOutcome): GestureFinish {
  switch (outcome.status) {
    case 'committed':
      return { outcome: 'committed', transactionId: outcome.transactionId };
    case 'rejected':
      return { outcome: 'cancelled', reason: reasonOf(outcome.error), error: outcome.error };
    default:
      return { outcome: 'unchanged' };
  }
}

/**
 * The command {@link PRESS_COMMAND_ID} `{ nodeId, button }`: presses the button named on the
 * window's title bar, as a press on it does, so a program or a key presses it too.
 */
export function pressCommand(press: PressTitleButton): InteractionCommand {
  const fail = (key: string, message: string) =>
    new SwfFailure(
      makeError('INVALID_INPUT', `command ${PRESS_COMMAND_ID}: ${key} ${message}`, {
        path: `args.${key}`,
      }),
    );
  return Object.freeze({
    id: PRESS_COMMAND_ID,
    run(args: JsonValue): CommandOutcome {
      if (typeof args !== 'object' || args === null || Array.isArray(args)) {
        throw fail('args', 'must be an object');
      }
      const extra = Object.keys(args).find((key) => key !== 'nodeId' && key !== 'button');
      if (extra !== undefined) {
        throw fail(extra, 'is not an argument of this command');
      }
      const { nodeId, button } = args as Readonly<Record<string, JsonValue>>;
      if (typeof nodeId !== 'string' || nodeId === '') {
        throw fail('nodeId', 'must name a window');
      }
      if (typeof button !== 'string' || button === '') {
        throw fail('button', 'must name a button on its title bar');
      }
      return press(nodeId, button);
    },
  });
}

/**
 * Takes a press of one pointer on a button of a window's title bar, whatever modifier is held, as
 * a tap: released before it moves past the slop, it presses the button
 * ({@link PRESS_COMMAND_ID}); moved further, it does nothing, as a button let go of elsewhere
 * does.
 */
export function titleButtonPolicy(press: PressTitleButton): InteractionPolicy {
  return Object.freeze({
    id: TITLE_BUTTON_POLICY_ID,
    apiVersion: INTERACTION_API_VERSION,
    // Over every other policy that takes a press on a window: the button is not the window.
    priority: 10,
    operations: Object.freeze([PRESS_COMMAND_ID]),
    claim(context: ClaimContext): GestureClaim | null {
      const { pick } = context;
      if (
        context.pointers.length !== 1 ||
        context.region !== 'title-button' ||
        pick.kind !== 'hit' ||
        pick.target.button === null
      ) {
        return null;
      }
      const { nodeId, button } = pick.target;
      return {
        kind: 'tap',
        pointers: 1,
        operation: PRESS_COMMAND_ID,
        nodeId,
        begin: () => ({
          update: () => undefined,
          finish: () => finished(press(nodeId, button)),
          cancel: () => undefined,
        }),
      };
    },
  });
}
