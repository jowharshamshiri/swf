import type { MenuEntry } from '@wsb/uikit/components';
import type { NavigationMessageId } from './messages.js';
import type { NavigationModel } from './model.svelte.js';
import { offeredModes } from './modes.js';

const MODE = 'mode:';
const TARGET = 'orbit:';

/**
 * The view's switcher as an entry of a menu, for a host whose head has folded it into its "…"
 * menu: the view modes as a choice, and, while workspace orbit is on, what a background drag turns
 * as another. One mode is said, not offered. Null while the model has no status yet.
 */
export function modeSwitcherEntry(model: NavigationModel, value: string): MenuEntry | null {
  const status = model.status;
  if (status === null) return null;
  const t = (id: NavigationMessageId) => model.messages.format(id);
  const modes = offeredModes(model);
  const entries: MenuEntry[] = [];
  if (modes.length === 1) {
    entries.push({ kind: 'note', text: `${t('mode.label')}: ${modes[0]?.label ?? status.mode}` });
  } else if (modes.length > 1) {
    entries.push({
      kind: 'choice',
      value: `${value}-mode`,
      label: t('mode.label'),
      options: modes
        .filter((mode) => !mode.disabled)
        .map((mode) => ({ value: `${MODE}${mode.value}`, label: mode.label })),
      selected: `${MODE}${status.mode}`,
    });
  }
  const policies = model.policies;
  if (policies?.features.enabled.orbit) {
    entries.push({
      kind: 'choice',
      value: `${value}-orbit`,
      label: t('orbit.navigation'),
      options: [
        { value: `${TARGET}camera`, label: t('orbit.navigation.camera') },
        ...(policies.orbit.rootId === null
          ? []
          : [{ value: `${TARGET}orbit`, label: t('orbit.navigation.orbit') }]),
      ],
      selected: `${TARGET}${policies.orbit.navigation}`,
    });
  }
  if (entries.length === 0) return null;
  return { kind: 'submenu', value, label: t('mode.label'), items: entries };
}

/** One of {@link modeSwitcherEntry}'s values was chosen: the mode switched, or what a drag turns set. */
export function chooseInModeSwitcher(model: NavigationModel, chosen: string): void {
  if (chosen.startsWith(MODE)) {
    void model.runNavigation('swf.mode.switch', { mode: chosen.slice(MODE.length) });
    return;
  }
  if (chosen.startsWith(TARGET)) {
    const target = chosen.slice(TARGET.length);
    if (target !== 'camera' && target !== 'orbit')
      throw new Error(`the view's switcher has no drag target ${JSON.stringify(target)}`);
    void model.runNavigation('swf.navigation.set', { target });
    return;
  }
  throw new Error(`the view's switcher offers no ${JSON.stringify(chosen)}`);
}
