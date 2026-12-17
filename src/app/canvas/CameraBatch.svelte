<script lang="ts">
  import ScanSearch from '@lucide/svelte/icons/scan-search';
  import Toggle from '$lib/ui/Toggle.svelte';
  import { toast } from '$lib/ui/toasts.svelte';
  import { captureEmptyBed, placeOnItems, type BatchOptions } from '../camera-batch';
  import { camera } from '../state/camera.svelte';
  import { editor } from '../state/editor.svelte';
  import { profiles } from '../state/profiles.svelte';

  /** Automatic batch: a photo of the empty bed, then the selection copied onto every item found. */
  let options = $state<BatchOptions>({ rotate: true, fit: false, margin: 2 });

  const hasEmpty = $derived(camera.emptyBed(profiles.active.id) !== null);
  const designing = $derived(editor.view === 'design' && editor.project !== null && editor.gcode === null);
  const canPlace = $derived(hasEmpty && designing && editor.selection.size > 0);

  function empty() {
    if (captureEmptyBed()) toast.success('Empty bed saved. Now put the items on the bed.');
    else toast.warning('Turn the camera on and align it first.');
  }

  function place() {
    const n = placeOnItems(options);
    if (n > 0) toast.success(n === 1 ? 'Placed on 1 item' : `Placed on ${n} items`);
    else
      toast.warning(
        'No items found. Take the empty-bed photo without the items, and keep the light the same.',
      );
  }
</script>

<div class="batch">
  <p class="muted lede">
    Batch: photograph the empty bed, add the items, select your design, then place it on every item.
  </p>
  <div class="row">
    <button type="button" class="btn" onclick={empty} data-testid="camera-empty-bed"
      >{hasEmpty ? 'Retake empty bed' : 'Empty bed'}</button
    >
    <button type="button" class="btn start" disabled={!canPlace} onclick={place} data-testid="camera-place"
      ><ScanSearch size={14} />Place on items</button
    >
  </div>
  <Toggle
    label="Turn with each item"
    hint="Turns each copy to line up with its item. Images stay upright"
    checked={options.rotate}
    onchange={(v) => (options.rotate = v)}
    testid="camera-batch-rotate"
  />
  <Toggle
    label="Fit inside each item"
    hint="Scales each copy to fit 2 mm inside its item"
    checked={options.fit}
    onchange={(v) => (options.fit = v)}
    testid="camera-batch-fit"
  />
</div>

<style>
  .batch {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-top: 8px;
    border-top: 1px solid var(--ol-border);
  }
  .muted {
    font-size: var(--ol-fs-sm);
    margin: 0;
  }
  .row {
    display: flex;
    gap: 8px;
  }
  .row .btn {
    flex: 1;
  }
</style>
