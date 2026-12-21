<script lang="ts">
  // THE PANORAMA: the workspace presented in the surface the kit hands out, which the host makes
  // its navigation in, under the view's controls. An empty workspace shows what the host gives to
  // fill it. What the navigation says (a problem, the gesture under way, a message with its undo,
  // a hint, the window in focus) is no bar of the panorama's: the host stands it in its centre's
  // head, one line that never moves the panorama (`NavigationStatus`).
  import { ScaledView, Stack } from '@wsb/uikit/components';
  import { handleOf } from '@wsb/uikit/handles';
  import type { Snippet } from 'svelte';
  import { onMount } from 'svelte';
  import type { NavigationMessageId } from './messages.js';
  import type { NavigationModel } from './model.svelte.js';
  import { PanoramaGuides } from './panorama-guides.js';
  import { GroupBounds } from './group-bounds.js';
  import { SnapGuides } from './snap-guides.js';
  import ViewControls from './ViewControls.svelte';

  interface Props {
    model: NavigationModel;
    /**
     * Given once the element the panorama is presented in: the host makes its navigation there and
     * attaches it to the model, and the promise settles once it has (or could not).
     */
    onsurface: (surface: HTMLElement) => Promise<void>;
    /** What the panorama shows while the workspace has no window: the host's way to fill it. */
    empty?: Snippet;
    /** The view's own controls above it: the package's unless the host gives its own; none with null. */
    controls?: Snippet | null | undefined;
  }

  let { model, onsurface, empty, controls }: Props = $props();
  const t = (id: NavigationMessageId, params?: Readonly<Record<string, string | number>>) =>
    model.messages.format(id, params);

  let surface: HTMLElement | undefined = $state();

  onMount(() => {
    if (surface === undefined) {
      throw new Error('the panorama has no surface to present in');
    }
    const element = surface;
    // The guides under the windows: what lies behind the camera, and the seam.
    let guides: PanoramaGuides | null = null;
    // The lines over the windows while a snap holds.
    let snapGuides: SnapGuides | null = null;
    // The bounds of each group the selection holds, over the windows.
    let groupBounds: GroupBounds | null = null;
    let stopDoublePress: (() => void) | null = null;
    let gone = false;
    void onsurface(element).then(() => {
      const app = model.navigation;
      if (app === null || gone) {
        return;
      }
      guides = new PanoramaGuides({ app, messages: model.messages, container: element });
      snapGuides = new SnapGuides({ app, container: element });
      groupBounds = new GroupBounds({ app, container: element });
      // A window pressed twice (`pointer.doublePressed`: on its title bar, frame or stand-in, near
      // in time and place) is shown in focus, and the window in focus pressed twice closes the
      // focus. Its live content keeps its own presses: a double press there selects a word, as
      // anywhere else.
      stopDoublePress = app.router.subscribe((event) => {
        if (
          event.type === 'pointer.doublePressed' &&
          event.viewportId === app.viewport.viewportId &&
          model.policies?.features.enabled.focus === true &&
          app.workspace.getState().nodes.get(event.nodeId)?.kind === 'window'
        ) {
          void model.run('swf.focus.toggle', { id: event.nodeId });
        }
      });
    });
    // Whether the panorama itself has the keyboard, so its keys can be shown where hints are, or
    // which window's live content in it has, so the way out of it can be. Read once the change
    // that moved the keyboard has ended: a host's own Svelte update that removes the part holding
    // the keyboard makes the browser say so in the middle of that update, where no state may be
    // written, and only after it is it known where the keyboard went. Firefox and WebKit say
    // nothing when the part holding the keyboard is removed, so while the keyboard is in the
    // panorama, what is removed from it is watched too.
    const removals = new MutationObserver(() => {
      follow();
    });
    let following = false;
    const follow = () => {
      if (following) {
        return;
      }
      following = true;
      queueMicrotask(() => {
        following = false;
        if (!gone) {
          read();
        }
      });
    };
    const read = () => {
      const active = element.ownerDocument.activeElement;
      model.panoramaFocused = active === element;
      const slot = active !== null && element.contains(active) ? active.closest('[data-swf-slot]') : null;
      const surfaceId = slot?.getAttribute('data-swf-slot') ?? null;
      model.contentFocused =
        surfaceId === null
          ? null
          : (model.navigation?.workspace.getState().surfaces.get(surfaceId)?.ownerNodeId ?? null);
      if (active !== null && element.contains(active)) {
        removals.observe(element, { childList: true, subtree: true });
      } else {
        removals.disconnect();
      }
    };
    element.addEventListener('focusin', follow);
    element.addEventListener('focusout', follow);
    return () => {
      stopDoublePress?.();
      stopDoublePress = null;
      gone = true;
      guides?.dispose();
      guides = null;
      snapGuides?.dispose();
      snapGuides = null;
      groupBounds?.dispose();
      groupBounds = null;
      element.removeEventListener('focusin', follow);
      element.removeEventListener('focusout', follow);
      removals.disconnect();
      model.panoramaFocused = false;
    };
  });
</script>

{#snippet head()}
  {#if controls === undefined}
    <ViewControls {model} />
  {:else if controls}
    {@render controls()}
  {/if}
{/snippet}

<Stack fill gap="small">
  {#if model.status !== null && model.status.windows === 0}
    {@render empty?.()}
  {/if}
  <Stack grow>
    <ScaledView
      ariaLabel={t('view.label')}
      handle={handleOf`page.panorama`}
      head={controls === null ? undefined : head}
      bind:surface
    />
  </Stack>
</Stack>
