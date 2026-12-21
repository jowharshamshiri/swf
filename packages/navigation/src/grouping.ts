import type { Id, NodeRecord, SceneCommand, SceneState } from '@swf/core';
import type { Vec3 } from '@swf/math';
import type * as Lean from '@swf/models';
import { models } from '@swf/models';
import { groupAtEye } from './composition.js';

/**
 * Grouping windows, as a vector editor groups shapes: windows, and groups of them, gathered into a
 * group that is then selected, moved and snapped as one shape, and broken apart again; groups nest.
 * A group is a scene node of kind `group` standing in the group the host's windows stand in (its
 * grouping root, never dissolved), its members its child nodes. The selection holds windows only:
 * a group is selected when every window it holds is. Every decision is the Lean model
 * `Swf.Grouping` (models/Swf/Grouping.lean), where it is proved: what a press, a press and release
 * or Ctrl+click selects, what grouping and ungrouping do, which groups are tidied away when their
 * members leave them (a group left with no window is removed, one left with one member dissolved)
 * and how a group moves as one. This module reads the scene into the model's tree and turns its
 * plans into scene commands.
 */

/** The ID the model gives the scene's root, for windows standing at it: no node's ID is blank. */
const SCENE_ROOT = '';

/** Grouping refused, naming the field at fault (`selection`) and why. */
export class GroupingRefusal extends Error {
  /** The field at fault. */
  readonly field: string;

  constructor(field: string, message: string) {
    super(message);
    this.name = 'GroupingRefusal';
    this.field = field;
  }
}

/** Whether a node is one grouping weighs: an active window or group. */
const grouped = (node: NodeRecord): boolean =>
  node.status === 'active' && (node.kind === 'window' || node.kind === 'group');

/**
 * The tree grouping weighs in `state`: every active window and group standing in `root` (null: the
 * scene's root) through groups alone, those of `gone` left out, as a scene being changed will hold
 * them once they are removed.
 */
export function groupTreeOf(
  state: SceneState,
  root: Id | null,
  gone: ReadonlySet<Id> = new Set(),
): Lean.GroupTree {
  /** Whether a node stands in the root through active groups alone. */
  const standsIn = (node: NodeRecord): boolean => {
    let parentId = node.parentId;
    while (parentId !== root) {
      if (parentId === null) {
        return false;
      }
      const parent = state.nodes.get(parentId);
      if (parent?.status !== 'active' || parent.kind !== 'group') {
        return false;
      }
      parentId = parent.parentId;
    }
    return true;
  };
  const nodes: Lean.GroupNode[] = [];
  for (const node of state.nodes.values()) {
    if (node.id !== root && grouped(node) && !gone.has(node.id) && standsIn(node)) {
      nodes.push({
        id: node.id,
        group: node.kind === 'group',
        parentId: node.parentId ?? SCENE_ROOT,
      });
    }
  }
  return { root: root ?? SCENE_ROOT, nodes };
}

/** A parent the model names, as the scene names it: null for the scene's root. */
const parentOf = (id: string): Id | null => (id === SCENE_ROOT ? null : id);

/**
 * The commands that tidy the groups `plan` leaves: each emptied group removed with what it holds,
 * each group left with one member dissolved, its member taking its place.
 */
function tidied(plan: Lean.Tidy): SceneCommand[] {
  return [
    ...plan.removed.map((id): SceneCommand => ({ type: 'node.delete', id, mode: 'subtree' })),
    ...plan.dissolved.map((id): SceneCommand => ({ type: 'node.ungroup', id })),
  ];
}

/**
 * What grouping the windows `selection` does in `state`, under `root`: the commands of the one change
 * that gathers what they make up into a new group named `label` standing at the camera (`eye`), as
 * every group does, and tidies the groups that leaves behind; with the new group's ID. Throws
 * {@link GroupingRefusal} when the model refuses it.
 */
export function groupCommands(
  state: SceneState,
  root: Id | null,
  selection: readonly Id[],
  eye: Vec3,
  label?: string,
): {
  /** The commands of the one change. */
  readonly commands: readonly SceneCommand[];
  /** The new group's ID. */
  readonly groupId: Id;
} {
  const plan = models.groupPlan(
    groupTreeOf(state, root),
    [...selection],
    [...state.nodes.ids(), ...state.surfaces.ids()],
  );
  switch (plan.kind) {
    case 'refused':
      throw new GroupingRefusal(plan.field, plan.reason);
    case 'ungroup':
      throw new Error('grouping was planned as ungrouping');
    case 'group': {
      const parentId = parentOf(plan.parentId);
      return {
        groupId: plan.id,
        commands: [
          {
            type: 'node.group',
            nodeIds: plan.members,
            group: {
              id: plan.id,
              label: label ?? null,
              parentId,
              ...groupAtEye(state, parentId, plan.members, eye),
            },
          },
          ...tidied({ dissolved: plan.dissolved, removed: plan.removed }),
        ],
      };
    }
  }
}

/**
 * What ungrouping the windows `selection` does in `state`, under `root`: the commands of the one
 * change that dissolves each group they hold wholly by one level. Throws {@link GroupingRefusal}
 * when the model refuses it.
 */
export function ungroupCommands(
  state: SceneState,
  root: Id | null,
  selection: readonly Id[],
): readonly SceneCommand[] {
  const plan = models.ungroupPlan(groupTreeOf(state, root), [...selection]);
  switch (plan.kind) {
    case 'refused':
      throw new GroupingRefusal(plan.field, plan.reason);
    case 'group':
      throw new Error('ungrouping was planned as grouping');
    case 'ungroup':
      return plan.groups.map((id): SceneCommand => ({ type: 'node.ungroup', id }));
  }
}

/**
 * The commands that tidy the groups under `root` once the nodes `gone` are removed from `state`:
 * to go in the same change as their removal, after it.
 */
export function tidyCommands(
  state: SceneState,
  root: Id | null,
  gone: ReadonlySet<Id>,
): readonly SceneCommand[] {
  return tidied(models.tidy(groupTreeOf(state, root, gone)));
}

/** The groups under `root` the windows `selection` hold wholly, the outermost: whose bounds show. */
export function selectedGroupsOf(
  state: SceneState,
  root: Id | null,
  selection: readonly Id[],
): readonly Id[] {
  return models.selectedGroups(groupTreeOf(state, root), [...selection]);
}

/**
 * What a press on window `id` selects in `state`: null when it is selected already (the selection
 * stays, so a drag moves all of it); else the windows of what it takes, `id` first.
 */
export function selectionOnPress(state: SceneState, root: Id | null, id: Id): readonly Id[] | null {
  return models.pressSelect(groupTreeOf(state, root), [...state.selection], id);
}

/**
 * What turning to window `id` (revealing it, or a host working on it) makes the selection in
 * `state`, as a press on it does: the window, first, with the group it stands in; or, when the
 * selection holds it already, so a group selected whole stays so, the same windows with it first,
 * the window worked on being the selection's first. Null when it is first already.
 */
export function selectionOnTurn(state: SceneState, root: Id | null, id: Id): readonly Id[] | null {
  return models.turnSelect(groupTreeOf(state, root), [...state.selection], id);
}

/** What a press and release on window `id`, with no drag, selects in `state`, `id` first. */
export function selectionOnTap(state: SceneState, root: Id | null, id: Id): readonly Id[] {
  return models.tapSelect(groupTreeOf(state, root), [...state.selection], id);
}

/** What Ctrl+click on window `id` makes the selection in `state`. */
export function selectionToggled(state: SceneState, root: Id | null, id: Id): readonly Id[] {
  return models.toggleSelect(groupTreeOf(state, root), [...state.selection], id);
}

/**
 * The windows that move as one with window `id` in `state`, besides it: those a press on it
 * selects with it, or, when it is selected, the rest of the selection. None for a node that is no
 * window grouping weighs.
 */
export function movesWith(state: SceneState, root: Id | null, id: Id): readonly Id[] {
  const tree = groupTreeOf(state, root);
  if (!tree.nodes.some((n) => n.id === id && !n.group)) {
    return [];
  }
  const moving = models.pressSelect(tree, [...state.selection], id) ?? state.selection;
  return moving.filter(
    (other) => other !== id && tree.nodes.some((n) => n.id === other && !n.group),
  );
}

/** Each group standing in `root` with its lead: the window arranging places it by. */
export function arrangeLeadsOf(state: SceneState, root: Id | null): readonly (readonly [Id, Id])[] {
  return models.arrangeLeads(groupTreeOf(state, root));
}

/** The windows a group holds, at any depth, in the scene's order. */
export function windowsIn(state: SceneState, groupId: Id): readonly Id[] {
  const node = state.nodes.get(groupId);
  if (node === undefined) {
    return [];
  }
  if (node.kind === 'window') {
    return [node.id];
  }
  return node.childIds.flatMap((child) => windowsIn(state, child));
}
