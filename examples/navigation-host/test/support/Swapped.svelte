<script lang="ts">
  // A part of a host's own Svelte content that swaps what it shows: a button
  // that can have the keyboard, then words in its place, as a host's view
  // swaps its parts while the reader is in them. `swapper.swap` puts the
  // words in the button's place, as the host's own update does.
  import { onMount } from 'svelte';

  let { swapper }: { swapper: { swap: () => void } } = $props();
  let shown = $state(true);
  onMount(() => {
    swapper.swap = () => {
      shown = false;
    };
  });
</script>

{#if shown}
  <button type="button" data-swapped="button">Has the keyboard</button>
{:else}
  <p data-swapped="words">Swapped</p>
{/if}
