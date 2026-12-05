<script lang="ts">
  import { Popover } from 'bits-ui';
  import Grid2x2Check from '@lucide/svelte/icons/grid-2x2-check';
  import NumberField from '$lib/ui/NumberField.svelte';
  import { MATERIAL_TEST_MAX_STEPS, type MaterialTestOptions } from 'libopenlaser/project';
  import { addMaterialTest, materialTestSize } from '../material-test';
  import { speedFromUnit, speedToUnit } from '../lib/units';
  import { profiles } from '../state/profiles.svelte';
  import { currentBed } from '../state/work-area';
  import { ui } from '../state/ui.svelte';

  /** Material test: a grid of squares with power down the rows and speed across the columns. */
  let { disabled }: { disabled: boolean } = $props();

  const o = $derived(ui.materialTest);
  const unit = $derived(profiles.active.speedUnit === 'mm/s' ? 'mm/s' : 'mm/min');
  const maxS = $derived(profiles.active.maxS);
  const size = $derived(materialTestSize(o));
  const bed = $derived(currentBed());
  const fits = $derived(size.width <= bed.width && size.height <= bed.height);
  const sValue = (percent: number) => Math.round((percent / 100) * maxS);

  function set(patch: Partial<MaterialTestOptions>) {
    ui.materialTest = { ...ui.materialTest, ...patch };
  }

  function apply() {
    if (addMaterialTest(ui.materialTest)) ui.materialTestOpen = false;
  }
</script>

<Popover.Root bind:open={ui.materialTestOpen}>
  <Popover.Trigger
    class="icon-btn tool"
    aria-label="Material test"
    aria-pressed={ui.materialTestOpen}
    {disabled}
    data-testid="tool-material-test"
  >
    <Grid2x2Check size={18} />
  </Popover.Trigger>
  <Popover.Portal>
    <Popover.Content
      class="ol-menu material-test-menu"
      side="right"
      align="start"
      sideOffset={8}
      interactOutsideBehavior="ignore"
      data-testid="material-test-menu"
    >
      <div class="head">
        <h3>Material test</h3>
        <span class="muted">{o.rows * o.columns} squares</span>
      </div>
      <p class="muted lede">
        Power steps down the rows, speed across the columns. Each square gets its own layer.
      </p>

      <div class="grid">
        <NumberField
          label="Rows"
          hint="Power steps"
          min={1}
          max={MATERIAL_TEST_MAX_STEPS}
          value={o.rows}
          onchange={(v) => set({ rows: v })}
          compact
          testid="mt-rows"
        />
        <NumberField
          label="Columns"
          hint="Speed steps"
          min={1}
          max={MATERIAL_TEST_MAX_STEPS}
          value={o.columns}
          onchange={(v) => set({ columns: v })}
          compact
          testid="mt-columns"
        />
        <NumberField
          label="Power from"
          hint="Top row. On this machine {o.powerMin} % is S{sValue(o.powerMin)}"
          unit="%"
          decimals={1}
          min={0}
          max={100}
          value={o.powerMin}
          onchange={(v) => set({ powerMin: v })}
          compact
          testid="mt-power-min"
        />
        <NumberField
          label="to"
          hint="Bottom row. On this machine {o.powerMax} % is S{sValue(o.powerMax)}"
          unit="%"
          decimals={1}
          min={0}
          max={100}
          value={o.powerMax}
          onchange={(v) => set({ powerMax: v })}
          compact
          testid="mt-power-max"
        />
        <NumberField
          label="Speed from"
          hint="Left column"
          {unit}
          decimals={unit === 'mm/s' ? 1 : 0}
          step={unit === 'mm/s' ? 1 : 100}
          min={speedToUnit(1, unit)}
          value={speedToUnit(o.speedMin, unit)}
          onchange={(v) => set({ speedMin: speedFromUnit(v, unit) })}
          compact
          testid="mt-speed-min"
        />
        <NumberField
          label="to"
          hint="Right column"
          {unit}
          decimals={unit === 'mm/s' ? 1 : 0}
          step={unit === 'mm/s' ? 1 : 100}
          min={speedToUnit(1, unit)}
          value={speedToUnit(o.speedMax, unit)}
          onchange={(v) => set({ speedMax: speedFromUnit(v, unit) })}
          compact
          testid="mt-speed-max"
        />
        <NumberField
          label="Square"
          hint="Side of each square"
          unit="mm"
          decimals={1}
          min={1}
          max={200}
          value={o.cellSize}
          onchange={(v) => set({ cellSize: v })}
          compact
          testid="mt-cell"
        />
        <NumberField
          label="Gap"
          hint="Space between squares"
          unit="mm"
          decimals={1}
          min={0}
          max={50}
          value={o.gap}
          onchange={(v) => set({ gap: v })}
          compact
          testid="mt-gap"
        />
        <NumberField
          label="Interval"
          hint="Distance between fill lines. 0.1 mm is 254 lines per inch"
          unit="mm"
          decimals={2}
          step={0.01}
          min={0.01}
          max={5}
          value={o.interval}
          presets={[0.05, 0.08, 0.1, 0.15, 0.2]}
          onchange={(v) => set({ interval: v })}
          compact
          testid="mt-interval"
        />
        <NumberField
          label="Passes"
          min={1}
          max={20}
          value={o.passes}
          onchange={(v) => set({ passes: v })}
          compact
          testid="mt-passes"
        />
        <NumberField
          label="Labels"
          hint="Height of the burned numbers. 0 leaves them out. Their power and speed are on the Test labels layer"
          unit="mm"
          decimals={1}
          min={0}
          max={20}
          value={o.labelSize}
          onchange={(v) => set({ labelSize: v })}
          compact
          testid="mt-label-size"
        />
      </div>

      <p class="muted size" class:warn={!fits} data-testid="mt-size">
        {size.width.toFixed(1)} × {size.height.toFixed(1)} mm{fits ? '' : ': bigger than the bed'}
      </p>
      <div class="actions">
        <button type="button" class="btn" onclick={() => (ui.materialTestOpen = false)}>Cancel</button>
        <button type="button" class="btn start" disabled={!fits} onclick={apply} data-testid="mt-apply"
          >Add test</button
        >
      </div>
    </Popover.Content>
  </Popover.Portal>
</Popover.Root>

<style>
  :global(.material-test-menu) {
    width: 320px;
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

  .muted {
    font-size: var(--ol-fs-sm);
  }

  .lede,
  .size {
    margin: 0;
  }

  .warn {
    color: var(--ol-hold);
  }

  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
</style>
