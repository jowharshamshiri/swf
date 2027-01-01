<script lang="ts">
  // THE WORLD'S LEAST SIZE: how many world units a turn round the camera spans at the least (its
  // width) and how many its height wraps by, each the kit's slider with a number to type, with the
  // size the world has now said under them. The world is as large as its windows need where they
  // stand, and never less than this: a larger least is more room round the reader, or up and down
  // it, let in at the seam, every window and the camera where they are. A slider previews as it
  // moves and is one undoable change when let go, the same for every viewer of the room. A host
  // places it where it has room, apart from the view's controls over the panorama.
  import { Notice, Slider, Stack, Text, Toolbar } from '@wsb/uikit/components';
  import { handleOf } from '@wsb/uikit/handles';
  import type { NavigationMessageId } from './messages.js';
  import type { NavigationModel } from './model.svelte.js';

  interface Props {
    model: NavigationModel;
  }

  let { model }: Props = $props();
  const t = (id: NavigationMessageId) => model.messages.format(id);

  /** The world, and the least sizes it can be given: read again on every commit. */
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
        value={size.world.least.width}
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
        value={size.world.least.height}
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
      <Text quiet>
        {model.messages.format('world.now', {
          width: size.world.width,
          height: size.world.height,
        })}
      </Text>
    </Stack>
  </Toolbar>
  {#if refusal !== null}
    <Notice tone="danger" title={model.refusalText(refusal)} handle={handleOf`page.world.refusal`} />
  {/if}
{/if}
