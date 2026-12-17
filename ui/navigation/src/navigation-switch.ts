import type { MenuEntry } from '@wsb/uikit/components';
import type { NavigationMessageId } from './messages.js';
import type { NavigationModel } from './model.svelte.js';

/**
 * Below this width in CSS pixels the panorama is compact (a phone, NFR-023): what a background drag
 * turns is left to the command list there.
 */
export const COMPACT_BELOW = 600;

const TARGET = 'orbit:';

/**
 * What a drag on the background turns, as an entry of a menu, for a host whose head has folded
 * {@link NavigationSwitch} into its "…" menu: the camera or the workspace, while workspace orbit is
 * on. Null while it is off, or the model has no status yet.
 */
export function navigationSwitchEntry(model: NavigationModel, value: string): MenuEntry | null {
  const policies = model.policies;
  if (model.status === null || !policies?.features.enabled.orbit) {
    return null;
  }
  const t = (id: NavigationMessageId) => model.messages.format(id);
  return {
    kind: 'choice',
    value,
    label: t('orbit.navigation'),
    options: [
      { value: `${TARGET}camera`, label: t('orbit.navigation.camera') },
      ...(policies.orbit.rootId === null
        ? []
        : [{ value: `${TARGET}orbit`, label: t('orbit.navigation.orbit') }]),
    ],
    selected: `${TARGET}${policies.orbit.navigation}`,
  };
}

/** One of {@link navigationSwitchEntry}'s values was chosen: what a background drag turns is set. */
export function chooseInNavigationSwitch(model: NavigationModel, chosen: string): void {
  const target = chosen.startsWith(TARGET) ? chosen.slice(TARGET.length) : null;
  if (target !== 'camera' && target !== 'orbit') {
    throw new Error(`the switch of what a drag turns offers no ${JSON.stringify(chosen)}`);
  }
  void model.runNavigation('swf.navigation.set', { target });
}
