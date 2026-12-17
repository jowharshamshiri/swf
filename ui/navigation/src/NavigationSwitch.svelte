<script lang="ts">
  // WHAT A DRAG ON THE BACKGROUND TURNS, for the editor's actions over the panorama: while workspace
  // orbit is on, the camera or the workspace, as the kit's segmented control; nothing while it is
  // off, or while the panorama is too narrow for it (the command list switches it then).
  import { Segmented } from '@wsb/uikit/components';
  import { handleOf } from '@wsb/uikit/handles';
  import type { NavigationMessageId } from './messages.js';
  import type { NavigationModel } from './model.svelte.js';
  import { COMPACT_BELOW } from './navigation-switch.js';

  interface Props {
    model: NavigationModel;
  }

  let { model }: Props = $props();
  const t = (id: NavigationMessageId) => model.messages.format(id);
  const policies = $derived(model.policies);
  const compact = $derived(model.viewWidth !== null && model.viewWidth < COMPACT_BELOW);
</script>

{#if policies !== null && policies.features.enabled.orbit && !compact}
  <!-- What a background drag turns is said where the view is, and changed there. -->
  <Segmented
    handle={handleOf`editor.actions.navigation`}
    ariaLabel={t('orbit.navigation')}
    items={[
      { value: 'camera', label: t('orbit.navigation.camera'), title: t('command.navigation.camera') },
      {
        value: 'orbit',
        label: t('orbit.navigation.orbit'),
        disabled: policies.orbit.rootId === null,
        title: policies.orbit.rootId === null ? t('orbit.navigation.noroot') : t('command.navigation.orbit'),
      },
    ]}
    selected={policies.orbit.navigation}
    onselect={(target) => {
      void model.runNavigation('swf.navigation.set', { target: target as 'camera' | 'orbit' });
    }}
  />
{/if}
