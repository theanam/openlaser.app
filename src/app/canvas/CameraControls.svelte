<script lang="ts">
  import { Popover } from 'bits-ui';
  import Camera from '@lucide/svelte/icons/camera';
  import Crosshair from '@lucide/svelte/icons/crosshair';
  import Snowflake from '@lucide/svelte/icons/snowflake';
  import Move from '@lucide/svelte/icons/move';
  import Toggle from '$lib/ui/Toggle.svelte';
  import { toast } from '$lib/ui/toasts.svelte';
  import { fitsFrame } from '../lib/camera-calibration';
  import { addCameraMarks, LENS_GRID } from '../camera-marks';
  import { camera } from '../state/camera.svelte';
  import { editor } from '../state/editor.svelte';
  import { parkHead } from '../camera-marks';
  import { machine } from '../state/machine.svelte';
  import { profiles } from '../state/profiles.svelte';
  import CameraAlignDialog from './CameraAlignDialog.svelte';
  import CameraBatch from './CameraBatch.svelte';

  /** The bed camera: pick a camera, show it on the bed, and line it up with burned marks. */
  let open = $state(false);
  let aligning = $state(false);

  const on = $derived(camera.status === 'on');
  const calibration = $derived(camera.calibration(profiles.active.id));
  const aligned = $derived(
    !!calibration && !!camera.size && fitsFrame(calibration, camera.size.width, camera.size.height),
  );
  const designing = $derived(editor.view === 'design' && editor.project !== null && editor.gcode === null);

  function addMarks(grid: boolean) {
    if (!addCameraMarks(grid ? LENS_GRID : {})) return;
    open = false;
    toast.success('Marks added. Move or shrink them to clear the camera, frame, burn, then align.');
  }

  function align() {
    open = false;
    aligning = true;
  }
</script>

<Popover.Root bind:open>
  <Popover.Trigger
    class="icon-btn"
    aria-label="Camera"
    aria-pressed={on}
    data-testid="camera-button"
    title="Camera"
  >
    <Camera size={16} />
  </Popover.Trigger>
  <Popover.Portal>
    <Popover.Content
      class="ol-menu camera-menu"
      side="top"
      align="end"
      sideOffset={8}
      data-testid="camera-menu"
    >
      <div class="head">
        <h3>Camera</h3>
        <span class="muted" data-testid="camera-status">
          {#if camera.status === 'starting'}Starting…{:else if on}{aligned
              ? 'Aligned'
              : 'Not aligned'}{:else}Off{/if}
        </span>
      </div>

      {#if camera.error}
        <p class="warn" data-testid="camera-error">{camera.error}</p>
      {/if}

      {#if on}
        {#if camera.devices.length > 1}
          <label class="field">
            Source
            <select
              class="input"
              value={camera.deviceId}
              onchange={(e) => camera.start(e.currentTarget.value)}
              data-testid="camera-device"
            >
              {#each camera.devices as d, k (d.deviceId)}
                <option value={d.deviceId}>{d.label || `Camera ${k + 1}`}</option>
              {/each}
            </select>
          </label>
        {/if}
        <Toggle
          label="Show on bed"
          checked={camera.visible}
          onchange={(v) => {
            camera.visible = v;
            camera.notify();
          }}
          testid="camera-visible"
        />
        <label class="field">
          Opacity
          <input
            type="range"
            min="10"
            max="100"
            value={Math.round(camera.opacity * 100)}
            oninput={(e) => camera.setOpacity(Number(e.currentTarget.value) / 100)}
            data-testid="camera-opacity"
          />
        </label>
        <button
          type="button"
          class="btn"
          aria-pressed={camera.frozen}
          onclick={() => camera.setFrozen(!camera.frozen)}
          data-testid="camera-freeze"><Snowflake size={14} />{camera.frozen ? 'Live' : 'Freeze'}</button
        >

        <div class="align">
          <p class="muted lede">
            {aligned
              ? 'Re-align after moving the camera.'
              : 'Burn the marks on a flat sheet, then drag each number onto its cross.'}
          </p>
          <div class="row">
            <button
              type="button"
              class="btn"
              disabled={!designing}
              onclick={() => addMarks(false)}
              data-testid="camera-add-marks">Add marks</button
            >
            <button
              type="button"
              class="btn"
              disabled={!designing}
              title="25 marks across the bed, so Align also straightens the lens's bend"
              onclick={() => addMarks(true)}
              data-testid="camera-add-grid">Lens grid</button
            >
            <button type="button" class="btn start" onclick={align} data-testid="camera-align"
              ><Crosshair size={14} />Align</button
            >
          </div>
          <button
            type="button"
            class="btn"
            disabled={!machine.connected || machine.jobActive}
            title="Moves the head to the middle of the bed with the laser off"
            onclick={parkHead}
            data-testid="camera-park"><Move size={14} />Park head in the middle</button
          >
        </div>
        {#if aligned}
          <CameraBatch />
        {/if}
        <button type="button" class="btn ghost" onclick={() => camera.stop()} data-testid="camera-off"
          >Turn off</button
        >
      {:else}
        <p class="muted lede">Shows the bed through a USB camera, so you can place art on the material.</p>
        <button
          type="button"
          class="btn start"
          disabled={camera.status === 'starting'}
          onclick={() => camera.start()}
          data-testid="camera-on">Turn on</button
        >
      {/if}
    </Popover.Content>
  </Popover.Portal>
</Popover.Root>

<CameraAlignDialog bind:open={aligning} />

<style>
  :global(.camera-menu) {
    width: 300px;
    min-width: 0;
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
  }
  h3 {
    margin: 0;
    font-size: var(--ol-fs-md);
    font-weight: 600;
  }
  .muted,
  .warn {
    font-size: var(--ol-fs-sm);
    margin: 0;
  }
  .warn {
    color: var(--ol-hold);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: var(--ol-fs-sm);
    color: var(--ol-text-2);
  }
  input[type='range'] {
    width: 100%;
    accent-color: var(--ol-signal);
  }
  .align {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-top: 8px;
    border-top: 1px solid var(--ol-border);
  }
  .row {
    display: flex;
    gap: 8px;
  }
  .row .btn {
    flex: 1;
  }
</style>
