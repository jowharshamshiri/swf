<script lang="ts">
  // THE WORLD'S SIZE: how many world units a turn round the camera spans (its width) and how many
  // its height wraps by, each the kit's slider with a number to type. A wider world is more room
  // round the reader, a higher one more room up and down it: every window keeps its place in the
  // world, its heading and its share of the world's height, and the camera its own. A slider
  // previews as it moves and is one undoable change when let go, the same for every viewer of the
  // room. It reaches down to the least size that brings no two windows to overlap that do not now
  // (and no window wider or higher than the world), and up to eight times a new workspace's world.
  // A host places it where it has room, apart from the view's controls over the panorama.
  import { Notice, Slider, Stack, Toolbar } from '@wsb/uikit/components';
  import { handleOf } from '@wsb/uikit/handles';
  import type { NavigationMessageId } from './messages.js';
  import type { NavigationModel } from './model.svelte.js';

  interface Props {
    model: NavigationModel;
  }

  let { model }: Props = $props();
  const t = (id: NavigationMessageId) => model.messages.format(id);

  /** The world's size and the sizes it can take: read again on every commit. */
  const size = $derived.by(() => {
    void model.revision;
    return model.navigation?.policies.worldSize() ?? null;
  });
  const refusal = $derived(
    model.refusal !== null && model.placeOf(model.refusal) === 'world' ? model.refusal : null,
  );
</script>

{#if size !== null}
  <Toolbar ariaLabel={t('world.controls')}>
    <Stack grow gap="medium">
      <Slider
        handle={handleOf`page.world.width`}
        label={t('world.width')}
        value={size.world.width}
        min={size.least.width}
        max={size.most.width}
        step={size.step}
        unit={t('world.units')}
        field
        oninput={(width) => {
          void model.run('swf.world.size', { width, preview: true });
        }}
        onchange={(width) => {
          void model.run('swf.world.size', { width });
        }}
      />
      <Slider
        handle={handleOf`page.world.height`}
        label={t('world.height')}
        value={size.world.height}
        min={size.least.height}
        max={size.most.height}
        step={size.step}
        unit={t('world.units')}
        field
        oninput={(height) => {
          void model.run('swf.world.size', { height, preview: true });
        }}
        onchange={(height) => {
          void model.run('swf.world.size', { height });
        }}
      />
    </Stack>
  </Toolbar>
  {#if refusal !== null}
    <Notice tone="danger" title={model.refusalText(refusal)} handle={handleOf`page.world.refusal`} />
  {/if}
{/if}
