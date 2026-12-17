<script lang="ts">
  // THE VIEW'S OWN CONTROLS, across the top of the panorama: which way the camera faces (its
  // heading) and how high it stands in the world (its height, which wraps round the world's
  // height), side by side, then how wide it looks (its field of view, which zooms it) and how far
  // the workspace is turned about the camera. Each is the kit's slider with a number to type, and a
  // row too narrow for them all goes on to the next line; the camera's heading and height and the
  // field of view are view state, never undone, while turning the workspace changes the scene: it
  // previews as the slider moves and is one undoable change when let go. The world's size has
  // controls of its own (WorldControls), which a host places where it has room. With workspace
  // rotation off the workspace's turn has no control: drags and the sliders turn the camera alone.
  import { Button, Columns, Notice, Slider, Stack, Text, Toolbar } from '@wsb/uikit/components';
  import { handleOf } from '@wsb/uikit/handles';
  import {
    FIELD_OF_VIEW,
    VIEWPORT_ID,
    cameraHeading,
    cameraHeight,
    fieldOfViewOf,
    orbitHeading,
  } from '@swf/navigation';
  import type { NavigationMessageId } from './messages.js';
  import type { NavigationModel } from './model.svelte.js';

  interface Props {
    model: NavigationModel;
  }

  let { model }: Props = $props();
  const t = (id: NavigationMessageId) => model.messages.format(id);
  const DEGREES = 180 / Math.PI;
  /** The camera's height slider's steps over the world's height, whatever its height. */
  const HEIGHT_STEPS = 400;

  /** The view as the controls show it: read again on every commit. */
  const view = $derived.by(() => {
    void model.revision;
    const app = model.navigation;
    if (app === null) {
      return null;
    }
    const state = app.workspace.getState();
    const record = state.viewports.get(VIEWPORT_ID);
    if (record === undefined) {
      return null;
    }
    // With a window in focus the room holds still behind it: its field of view waits.
    const panoramic = record.maximized === null;
    const turned = orbitHeading(state);
    return {
      panoramic,
      fov: fieldOfViewOf(record.projection),
      heading: cameraHeading(state, VIEWPORT_ID) * DEGREES,
      height: cameraHeight(state, VIEWPORT_ID),
      world: state.world.height,
      turned: turned === null ? null : turned * DEGREES,
    };
  });
  const orbit = $derived(model.policies?.orbit ?? null);
  /** Whether workspace rotation is on, and so the workspace's turn has its control. */
  const turnable = $derived(orbit !== null && orbit.enabled);
  /** Why the workspace cannot be turned now, or null when it can. */
  const turnBlocked = $derived(
    orbit === null || orbit.rootId === null || view?.turned == null ? t('view.workspace.noroot') : null,
  );
  const refusal = $derived(
    model.refusal !== null && model.placeOf(model.refusal) === 'view' ? model.refusal : null,
  );
</script>

{#if view !== null}
  {#snippet camera()}
    <Stack gap="medium">
      <Stack gap="small">
        <Slider
          handle={handleOf`page.view.heading`}
          label={t('view.heading')}
          value={view.heading}
          min={-180}
          max={180}
          unit="°"
          field
          oninput={(degrees) => {
            void model.run('swf.view.heading', { degrees });
          }}
        />
      </Stack>
      <Stack gap="small">
        <!-- Half the world's height either way: the top and the bottom are the same place. -->
        <Slider
          handle={handleOf`page.view.height`}
          label={t('view.height')}
          value={view.height}
          min={-view.world / 2}
          max={view.world / 2}
          step={view.world / HEIGHT_STEPS}
          unit={t('view.height.units')}
          field
          oninput={(height) => {
            void model.run('swf.view.height', { height });
          }}
        />
      </Stack>
    </Stack>
  {/snippet}
  {#snippet sight()}
    <Stack gap="medium">
      <Stack gap="small">
        {#if view.fov < FIELD_OF_VIEW.min || view.fov > FIELD_OF_VIEW.max}
          <!-- A restored workspace may show the panorama wider or narrower than this control sets. -->
          <Text>{model.messages.format('view.fov.outside', { value: Number(view.fov.toFixed(1)) })}</Text>
          <Button
            handle={handleOf`page.view.fov.whole`}
            label={t('view.fov.whole')}
            size="small"
            onpress={() => {
              void model.run('swf.view.fov', { degrees: FIELD_OF_VIEW.max });
            }}
          />
        {:else}
          <Slider
            handle={handleOf`page.view.fov`}
            label={t('view.fov')}
            value={view.fov}
            min={FIELD_OF_VIEW.min}
            max={FIELD_OF_VIEW.max}
            unit="°"
            field
            disabled={!view.panoramic}
            oninput={(degrees) => {
              void model.run('swf.view.fov', { degrees });
            }}
          />
        {/if}
        {#if !view.panoramic}
          <Text quiet>{t('view.fov.focus')}</Text>
        {/if}
      </Stack>
      {#if turnable}
        <Stack gap="small">
          <Slider
            handle={handleOf`page.view.workspace`}
            label={t('view.workspace')}
            value={view.turned ?? 0}
            min={-180}
            max={180}
            unit="°"
            field
            disabled={turnBlocked !== null}
            oninput={(degrees) => {
              void model.run('swf.orbit.turnTo', { degrees, preview: true });
            }}
            onchange={(degrees) => {
              void model.run('swf.orbit.turnTo', { degrees });
            }}
          />
          {#if turnBlocked !== null}
            <Text quiet>{turnBlocked}</Text>
          {/if}
        </Stack>
      {/if}
    </Stack>
  {/snippet}
  <Toolbar ariaLabel={t('view.controls')}>
    <!-- The camera's look beside the view's width and turn, while each column has room to be read. -->
    <Stack grow>
      <Columns columns={[camera, sight]} />
    </Stack>
  </Toolbar>
  {#if refusal !== null}
    <Notice tone="danger" title={model.refusalText(refusal)} handle={handleOf`page.view.refusal`} />
  {/if}
{/if}
