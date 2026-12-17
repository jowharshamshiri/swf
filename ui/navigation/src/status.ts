// THE VIEW'S ONE STATUS LINE: what the navigation says now, for the host to stand at the start of
// its centre's head (the kit's `CentreStatus`), beside the view's modes and their tools. One line,
// one thing at a time, so the view never moves when something is said or goes:
//
// 1. a problem: the host's own, a command refused over the panorama, a key that did nothing;
// 2. the gesture under way: what it does, where the window would be now, its snap, and Cancel;
// 3. a message with its action: a window removed, the last quick action, or the host's own (each
//    with Undo while undo takes back that and nothing later), the newest first; then how the last
//    gesture ended, which never hides a message still waiting, so one comes back once a gesture
//    ends;
// 4. a hint: with a window in focus, its name and its place among the windows at its distance,
//    with Previous, Next and Back to the room; elsewhere what background
//    drags turn while workspace orbit is on, or how windows are handled, with Undo.
//
// What the line says is announced once as it changes, never at each step of a drag: a gesture is
// announced by what it does, without its readings; a problem as an alert; a hint, and what the
// model says aloud itself (a quick action's outcome, a window held from the keyboard), not at all.
import type { SceneState } from '@swf/core';
import type { SnapConstraint } from '@swf/navigation';
import type { CentreStatus, CentreStatusControl } from '@wsb/uikit/surfaces/application';
import { handleOf } from '@wsb/uikit/handles';
import type { NavigationMessageId } from './messages.js';
import type { NavigationModel } from './model.svelte.js';
import { PANORAMA_PLACE } from './model.svelte.js';

/** What the host says in the line besides the navigation, each null while it says nothing. */
export interface HostStatus {
  /** The host's problem (its tone is `danger`): before anything the navigation says. */
  readonly problem?: CentreStatus | null | undefined;
  /** The host's message with its action: among the navigation's messages, the newest first. */
  readonly message?: CentreStatus | null | undefined;
}

/**
 * Gestures that change the scene: each shows where the window would be as it goes, its snap, its
 * cancel and its end. A window held from the keyboard (`gesture.grab`) is one too.
 */
const MODIFYING = ['node.move', 'node.resize', 'orbit.turn', 'gesture.grab'];

/**
 * The navigation's status line, read again whenever what it reads changes: `read` in a host's
 * `$derived`, with what the host says, gives the line to hand its centre (`CentreState.status`).
 * One per model: it remembers which message was said first.
 */
export class NavigationStatus {
  readonly #model: NavigationModel;
  /** When each message still said was first said, by what names it: the newest is shown. */
  readonly #said = new Map<unknown, number>();
  #count = 0;

  constructor(model: NavigationModel) {
    this.#model = model;
  }

  /** The line now: a problem, the gesture under way, a message, or a hint; null with none. */
  read(host: HostStatus = {}): CentreStatus | null {
    return (
      this.#problem(host.problem ?? null) ??
      this.#running() ??
      this.#message(host.message ?? null) ??
      this.#ended() ??
      this.#hint()
    );
  }

  #t(id: NavigationMessageId, params?: Readonly<Record<string, string | number>>): string {
    return this.#model.messages.format(id, params);
  }

  #problem(host: CentreStatus | null): CentreStatus | null {
    if (host !== null) {
      return { ...host, tone: 'danger' };
    }
    const model = this.#model;
    if (model.refusal !== null && model.placeOf(model.refusal) === PANORAMA_PLACE) {
      return {
        handle: handleOf`page.panorama.refusal`,
        label: this.#t('status.problem'),
        text: model.refusalText(model.refusal),
        tone: 'danger',
      };
    }
    if (model.keyRefusal !== null) {
      return {
        handle: handleOf`page.panorama.keys.refusal`,
        label: this.#t('status.problem'),
        text: model.keyRefusal,
        tone: 'danger',
      };
    }
    return null;
  }

  /**
   * The scene now, with the revision it is at. The scene is the navigation's, which Svelte does not
   * follow; reading the model's revision with it has the host's `$derived` read the line again at
   * each change of the scene.
   */
  #scene(): { readonly revision: number; readonly state: SceneState | null } {
    return {
      revision: this.#model.revision,
      state: this.#model.navigation?.workspace.getState() ?? null,
    };
  }

  #labelOf(id: string | null): string {
    const node = id === null ? undefined : this.#scene().state?.nodes.get(id);
    return node?.label ?? id ?? '';
  }

  /** Where the window a gesture works on would be now, read again on every frame drawn. */
  #reading(operation: string, nodeId: string | null): string | null {
    // Read with the last frame's measures, so the line is read again at each frame drawn.
    const drawn = {
      frame: this.#model.frame,
      pose: nodeId === null ? null : (this.#model.navigation?.poseOf(nodeId) ?? null),
    };
    const pose = drawn.pose;
    if (pose === null) {
      return null;
    }
    const round = (value: number, digits: number) => Number(value.toFixed(digits));
    switch (operation) {
      case 'node.resize':
        return this.#t('gesture.reading.size', {
          width: round(pose.width, 2),
          height: round(pose.height, 2),
        });
      case 'node.move':
      case 'gesture.grab':
        return this.#model.where(pose);
      default:
        return null;
    }
  }

  #constraint(c: SnapConstraint): string {
    switch (c.kind) {
      case 'edge':
        return this.#t(`snap.edge.${c.side}`, { label: c.neighbourLabel });
      case 'level':
        return this.#t(`snap.level.${c.side}`, { label: c.neighbourLabel });
      case 'align':
        return this.#t(`snap.align.${c.axis}`, { label: c.neighbourLabel });
      case 'spoke':
        return this.#t('snap.spoke.at', { degrees: Math.round(c.degrees) });
      case 'ring':
        return this.#t('snap.ring.at', { distance: Number(c.distance.toFixed(2)) });
    }
  }

  #snapped(constraints: readonly SnapConstraint[]): string {
    return this.#t('gesture.snapped', {
      constraints: constraints.map((c) => this.#constraint(c)).join(', '),
    });
  }

  #running(): CentreStatus | null {
    const model = this.#model;
    const gesture = model.policies?.gesture ?? null;
    if (gesture === null || !MODIFYING.includes(gesture.operation)) {
      return null;
    }
    const label = this.#labelOf(gesture.nodeId);
    const held = gesture.operation === 'gesture.grab';
    const what =
      gesture.operation === 'node.move'
        ? this.#t('gesture.node.move', { label })
        : gesture.operation === 'node.resize'
          ? this.#t('gesture.node.resize', { label })
          : held
            ? this.#t('gesture.gesture.grab', { label })
            : this.#t('gesture.orbit.turn');
    const detail = held
      ? this.#t('panorama.held.keys')
      : gesture.snaps
        ? `${
            gesture.snap !== null && gesture.snap.constraints.length > 0
              ? this.#snapped(gesture.snap.constraints)
              : this.#t('gesture.free')
          }. ${this.#t('gesture.free.key')}`
        : gesture.wheel
          ? this.#t('gesture.preview.wheel')
          : this.#t('gesture.preview');
    const reading = this.#reading(gesture.operation, gesture.nodeId);
    const controls: CentreStatusControl[] = [];
    if (held) {
      controls.push({
        handle: handleOf`page.gesture.drop`,
        label: this.#t('gesture.drop'),
        primary: true,
        onpress: () => {
          void model.run('swf.gesture.drop', {});
        },
      });
    }
    controls.push({
      handle: handleOf`page.gesture.cancel`,
      label: this.#t('gesture.cancel'),
      onpress: () => {
        void model.run('swf.gesture.cancel', {});
      },
    });
    return {
      handle: handleOf`page.gesture`,
      label: this.#t('gesture.label'),
      text: [what, reading, detail].filter((part) => part !== null).join(' · '),
      // Said once, by what it does: the model says a window held from the keyboard itself.
      announce: held ? null : what,
      controls,
    };
  }

  /** The navigation's messages and the host's, the newest first. */
  #message(host: CentreStatus | null): CentreStatus | null {
    const model = this.#model;
    const waiting: { readonly key: unknown; readonly status: CentreStatus }[] = [];
    const removal = model.removal;
    if (removal !== null) {
      waiting.push({
        key: removal,
        status: {
          handle: handleOf`page.removed`,
          label: this.#t('command.window.remove'),
          text: this.#t('removed.text', { label: removal.label }),
          controls: [
            {
              handle: handleOf`page.removed.undo`,
              label: this.#t('command.history.undo'),
              icon: 'undo',
              onpress: () => {
                void model.undoRemoval();
              },
            },
            {
              handle: handleOf`page.removed.dismiss`,
              label: this.#t('notice.dismiss'),
              icon: 'close',
              compact: true,
              onpress: () => {
                model.dismissRemoval();
              },
            },
          ],
        },
      });
    }
    const outcome = model.outcome;
    if (outcome !== null) {
      const controls: CentreStatusControl[] = [];
      if (outcome.transactionId !== null && model.history.undo) {
        controls.push({
          handle: handleOf`page.outcome.undo`,
          label: this.#t('command.history.undo'),
          icon: 'undo',
          onpress: () => {
            model.dismissOutcome();
            void model.run('swf.history.undo', {});
          },
        });
      }
      controls.push({
        handle: handleOf`page.outcome.dismiss`,
        label: this.#t('notice.dismiss'),
        icon: 'close',
        compact: true,
        onpress: () => {
          model.dismissOutcome();
        },
      });
      waiting.push({
        key: outcome,
        status: {
          handle: handleOf`page.outcome`,
          label: this.#t('outcome.label'),
          text: outcome.text,
          // The model says each outcome aloud itself, the same words said twice included.
          announce: null,
          controls,
        },
      });
    }
    if (host !== null) {
      waiting.push({ key: `${host.label}\n${host.text}`, status: host });
    }
    // Each message is dated by when it was first said; one no longer waiting is forgotten.
    const keys = new Set(waiting.map((each) => each.key));
    for (const key of [...this.#said.keys()]) {
      if (!keys.has(key)) {
        this.#said.delete(key);
      }
    }
    let newest: { readonly when: number; readonly status: CentreStatus } | null = null;
    for (const each of waiting) {
      let when = this.#said.get(each.key);
      if (when === undefined) {
        this.#count += 1;
        when = this.#count;
        this.#said.set(each.key, when);
      }
      if (newest === null || when > newest.when) {
        newest = { when, status: each.status };
      }
    }
    return newest?.status ?? null;
  }

  /** How the last gesture ended, until dismissed or another starts. */
  #ended(): CentreStatus | null {
    const model = this.#model;
    const last = model.policies?.ended ?? null;
    if (
      last === null ||
      last === model.endedDismissed ||
      !MODIFYING.includes(last.operation) ||
      last.outcome === 'unchanged'
    ) {
      return null;
    }
    const label = this.#labelOf(last.nodeId);
    const done =
      last.operation === 'node.move'
        ? this.#t('gesture.done.node.move', { label })
        : last.operation === 'node.resize'
          ? this.#t('gesture.done.node.resize', { label })
          : last.operation === 'gesture.grab'
            ? this.#t('gesture.done.gesture.grab', { label })
            : this.#t('gesture.done.orbit.turn');
    const committed = last.outcome === 'committed';
    const controls: CentreStatusControl[] = [];
    if (committed && model.history.undo) {
      controls.push({
        handle: handleOf`page.gesture.undo`,
        label: this.#t('command.history.undo'),
        icon: 'undo',
        onpress: () => {
          model.dismissEnded();
          void model.run('swf.history.undo', {});
        },
      });
    }
    controls.push({
      handle: handleOf`page.gesture.dismiss`,
      label: this.#t('gesture.dismiss'),
      icon: 'close',
      compact: true,
      onpress: () => {
        model.dismissEnded();
      },
    });
    return {
      handle: handleOf`page.gesture`,
      label: this.#t('gesture.label'),
      text: committed
        ? last.snap !== null && last.snap.constraints.length > 0
          ? `${done}. ${this.#snapped(last.snap.constraints)}`
          : done
        : this.#t('gesture.cancelled'),
      // The model says how a window held from the keyboard was put down or cancelled itself.
      announce: last.operation === 'gesture.grab' ? null : undefined,
      controls,
    };
  }

  #hint(): CentreStatus | null {
    const model = this.#model;
    const focus = this.#focus();
    if (focus !== null) {
      const controls: CentreStatusControl[] = [];
      if (!focus.alone) {
        controls.push(
          {
            handle: handleOf`page.focus.previous`,
            label: this.#t('focus.previous'),
            icon: 'back',
            onpress: () => {
              void model.run('swf.focus.step', { direction: 'previous' });
            },
          },
          {
            handle: handleOf`page.focus.next`,
            label: this.#t('focus.next'),
            icon: 'chevron-right',
            onpress: () => {
              void model.run('swf.focus.step', { direction: 'next' });
            },
          },
        );
      }
      controls.push({
        handle: handleOf`page.focus.leave`,
        label: this.#t('focus.leave'),
        icon: 'pane-unzoom',
        onpress: () => {
          void model.run('swf.focus.exit', {});
        },
      });
      return {
        handle: handleOf`page.focus`,
        label: this.#t('focus.hint.keys'),
        text: focus.alone
          ? this.#t('focus.hint.alone', { label: focus.label })
          : this.#t('focus.hint', { label: focus.label, at: focus.at, count: focus.count }),
        announce: null,
        controls,
      };
    }
    if (model.status === null) {
      return null;
    }
    const undo: CentreStatusControl = {
      handle: handleOf`page.gesture.idle.undo`,
      label: this.#t('command.history.undo'),
      icon: 'undo',
      disabled: !model.history.undo,
      onpress: () => {
        void model.run('swf.history.undo', {});
      },
    };
    const policies = model.policies;
    if (policies !== null && policies.orbit.navigation === 'orbit') {
      return {
        handle: handleOf`page.panorama.navigation`,
        label: this.#t('orbit.navigation'),
        text: this.#t('orbit.announce.orbit', { group: this.#labelOf(policies.orbit.rootId) }),
        tone: 'quiet',
        announce: null,
        controls: [undo],
      };
    }
    return {
      handle: handleOf`page.gesture.idle`,
      label: this.#t('gesture.label'),
      text: this.#t('gesture.help'),
      tone: 'quiet',
      announce: null,
      controls: [undo],
    };
  }

  /**
   * The window in focus, as the line says it: its name, and where it stands in the round of the
   * windows at its distance (one of how many), alone when it is the only one.
   */
  #focus(): {
    readonly label: string;
    readonly alone: boolean;
    readonly at: number;
    readonly count: number;
  } | null {
    const model = this.#model;
    const app = model.navigation;
    const state = this.#scene().state;
    const id = model.status?.focused ?? null;
    if (app === null || state === null || id === null) {
      return null;
    }
    const round = app.view.focusRound();
    return {
      label: state.nodes.get(id)?.label ?? id,
      alone: round.length <= 1,
      at: round.indexOf(id) + 1,
      count: round.length,
    };
  }
}
