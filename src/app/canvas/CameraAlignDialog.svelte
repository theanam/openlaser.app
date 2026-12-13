<script lang="ts">
  import { untrack } from 'svelte';
  import Dialog from '$lib/ui/Dialog.svelte';
  import { toast } from '$lib/ui/toasts.svelte';
  import type { Vec2 } from 'libopenlaser/geometry';
  import { cameraFit, DEFAULT_IMAGE_POINTS, fitsFrame, isConvexQuad } from '../lib/camera-calibration';
  import { findGridMarks } from '../lib/camera-grid';
  import { toGray } from '../lib/camera-refine';
  import { cameraMarkPoints, parkHead } from '../camera-marks';
  import { machine } from '../state/machine.svelte';
  import { camera } from '../state/camera.svelte';
  import { profiles } from '../state/profiles.svelte';

  /**
   * Lines the camera up with the bed: a still of the burned marks, with four numbered points to
   * drag onto the crosses. A loupe magnifies the spot under the point being dragged. With a lens grid
   * burned, the other marks are then found in the still and fitted along with the corners.
   */
  let { open = $bindable() }: { open: boolean } = $props();

  const LOUPE = 160;
  const ZOOM = 4;
  /** mm: how far from where the corners predict it a grid mark is looked for. */
  const REACH = 16;

  let still = $state<HTMLCanvasElement | null>(null);
  let loupe = $state<HTMLCanvasElement | null>(null);
  let box = $state<HTMLDivElement | null>(null);
  let points = $state<Vec2[]>([...DEFAULT_IMAGE_POINTS]);
  let dragging = $state<number | null>(null);
  let size = $state<{ width: number; height: number } | null>(null);
  /** Bed positions of the marks in the design, corners first. */
  let marks = $state<Vec2[]>([]);
  /** For each grid mark after the corners: found in the still, or placed by hand. */
  let found = $state<boolean[]>([]);

  const valid = $derived(isConvexQuad(points));
  const corners = $derived(points.slice(0, 4));
  const grid = $derived(marks.length > 4);

  $effect(() => {
    if (open && still) untrack(() => capture(true));
  });

  /** Copies the current frame. On opening, starts from the saved alignment when it fits. */
  function capture(first: boolean) {
    const video = camera.video;
    if (!still || !video || !camera.size) return;
    const { width, height } = camera.size;
    still.width = width;
    still.height = height;
    still.getContext('2d')?.drawImage(video, 0, 0, width, height);
    size = { width, height };
    if (first) {
      marks = cameraMarkPoints();
      const saved = camera.calibration(profiles.active.id);
      const usable = saved && fitsFrame(saved, width, height) ? saved : null;
      const all = usable?.image.length === marks.length;
      const start = usable
        ? usable.image.slice(0, all ? undefined : 4).map((p) => ({ ...p }))
        : [...DEFAULT_IMAGE_POINTS];
      points = start;
      found = start.slice(4).map(() => true);
    }
  }

  /** Looks for the grid's other marks where the four corners say they should be. */
  function findMarks() {
    const ctx = still?.getContext('2d', { willReadFrequently: true });
    if (!ctx || !size || !valid) return;
    const rgba = ctx.getImageData(0, 0, size.width, size.height).data;
    const result = findGridMarks(toGray(rgba, size.width, size.height), corners, marks, REACH);
    if (!result) return;
    points = [...corners, ...result.points];
    found = result.found;
    const n = found.filter(Boolean).length;
    if (n === found.length) toast.success(`Found all ${n} marks`);
    else
      toast.info(
        `Found ${n} of ${found.length} marks. Drag the hollow ones onto their crosses, or leave them out.`,
      );
  }

  function toImage(e: PointerEvent): Vec2 {
    const r = box!.getBoundingClientRect();
    return {
      x: Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1),
      y: Math.min(Math.max((e.clientY - r.top) / r.height, 0), 1),
    };
  }

  function down(e: PointerEvent, k: number) {
    dragging = k;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drawLoupe();
  }

  function move(e: PointerEvent) {
    if (dragging === null) return;
    points[dragging] = toImage(e);
    if (dragging >= 4) found[dragging - 4] = true;
    drawLoupe();
  }

  function up() {
    dragging = null;
  }

  /** Arrow keys nudge the focused point by one camera pixel (Shift: ten). */
  function key(e: KeyboardEvent, k: number) {
    const step = (e.shiftKey ? 10 : 1) / (size?.width ?? 1000);
    const stepY = (e.shiftKey ? 10 : 1) / (size?.height ?? 1000);
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -stepY], ArrowDown: [0, stepY] }[
      e.key
    ];
    if (!d) return;
    e.preventDefault();
    if (k >= 4) found[k - 4] = true;
    points[k] = {
      x: Math.min(Math.max(points[k].x + d[0], 0), 1),
      y: Math.min(Math.max(points[k].y + d[1], 0), 1),
    };
  }

  function drawLoupe() {
    const ctx = loupe?.getContext('2d');
    if (!ctx || !still || !size || dragging === null) return;
    const p = points[dragging];
    const span = LOUPE / ZOOM;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, LOUPE, LOUPE);
    ctx.drawImage(
      still,
      p.x * size.width - span / 2,
      p.y * size.height - span / 2,
      span,
      span,
      0,
      0,
      LOUPE,
      LOUPE,
    );
    ctx.strokeStyle = getComputedStyle(loupe!).borderColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(LOUPE / 2, 0);
    ctx.lineTo(LOUPE / 2, LOUPE);
    ctx.moveTo(0, LOUPE / 2);
    ctx.lineTo(LOUPE, LOUPE / 2);
    ctx.stroke();
  }

  function save() {
    if (!size || !valid) return;
    const use = points.map((_, k) => k < 4 || found[k - 4]);
    const calibration = {
      image: points.filter((_, k) => use[k]).map((p) => ({ ...p })),
      bed: marks.slice(0, points.length).filter((_, k) => use[k]),
      aspect: size.width / size.height,
    };
    const fit = cameraFit(calibration);
    if (!fit) {
      toast.error('These points do not make a usable alignment. Check the dots.');
      return;
    }
    camera.setCalibration(profiles.active.id, calibration);
    const error = `${fit.rmsMm.toFixed(1)} mm average error`;
    if (calibration.image.length <= 4) toast.success('Camera aligned');
    else if (fit.rmsMm <= 2) toast.success(`Camera aligned, ${error}`);
    else toast.warning(`Camera aligned, ${error}. Check for a dot on the wrong cross.`);
    open = false;
  }
</script>

<Dialog
  bind:open
  title="Align camera"
  description="Drag each number onto the centre of its burned cross. Arrow keys nudge the selected point."
  width={960}
  testid="camera-align-dialog"
>
  {#if camera.status !== 'on'}
    <p class="muted">Turn the camera on first.</p>
  {/if}
  <div
    class="stage"
    bind:this={box}
    style:aspect-ratio={size ? `${size.width} / ${size.height}` : '16 / 9'}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
    role="presentation"
  >
    <canvas bind:this={still} class="still" data-testid="camera-still"></canvas>
    <svg class="marks" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
      <polygon
        points={corners.map((p) => `${p.x},${p.y}`).join(' ')}
        class:bad={!valid}
        vector-effect="non-scaling-stroke"
      />
    </svg>
    {#each points.slice(4) as p, j (j)}
      <button
        type="button"
        class="dot"
        class:hollow={!found[j]}
        class:active={dragging === j + 4}
        style:left="{p.x * 100}%"
        style:top="{p.y * 100}%"
        aria-label="Grid mark {j + 5}"
        onpointerdown={(e) => down(e, j + 4)}
        onkeydown={(e) => key(e, j + 4)}
        data-testid="camera-grid-point"
      ></button>
    {/each}
    {#each corners as p, k (k)}
      <button
        type="button"
        class="point"
        class:active={dragging === k}
        style:left="{p.x * 100}%"
        style:top="{p.y * 100}%"
        aria-label="Mark {k + 1}"
        onpointerdown={(e) => down(e, k)}
        onkeydown={(e) => key(e, k)}
        data-testid="camera-point-{k + 1}"><span>{k + 1}</span></button
      >
    {/each}
    <canvas
      bind:this={loupe}
      class="loupe"
      class:shown={dragging !== null}
      class:left={dragging !== null && points[dragging].x > 0.5}
      width={LOUPE}
      height={LOUPE}
    ></canvas>
  </div>
  {#if !valid}
    <p class="warn" data-testid="camera-align-invalid">
      Two points are swapped. Go round the crosses in order 1, 2, 3, 4.
    </p>
  {:else if grid}
    <p class="muted" data-testid="camera-grid-hint">
      {points.length > 4
        ? 'Hollow dots were not found and are left out unless you drag them.'
        : 'Place 1 to 4, then find the other marks.'}
    </p>
  {/if}

  {#snippet footer()}
    <button type="button" class="btn" onclick={() => capture(false)} disabled={camera.status !== 'on'}
      >Retake</button
    >
    <button
      type="button"
      class="btn"
      disabled={!machine.connected || machine.jobActive}
      title="Moves the head to the middle of the bed with the laser off. Retake once it stops"
      onclick={parkHead}
      data-testid="camera-align-park">Park head</button
    >
    {#if grid}
      <button
        type="button"
        class="btn"
        disabled={!valid || !size}
        onclick={findMarks}
        data-testid="camera-find-marks">Find marks</button
      >
    {/if}
    <span class="spacer"></span>
    <button type="button" class="btn" onclick={() => (open = false)}>Cancel</button>
    <button
      type="button"
      class="btn start"
      disabled={!valid || !size}
      onclick={save}
      data-testid="camera-align-save">Save</button
    >
  {/snippet}
</Dialog>

<style>
  .stage {
    position: relative;
    width: 100%;
    max-height: 70vh;
    background: var(--ol-bg);
    border-radius: var(--ol-radius-sm);
    overflow: hidden;
    touch-action: none;
  }
  .still,
  .marks {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  polygon {
    fill: none;
    stroke: var(--ol-beam);
    stroke-width: 1.5;
    stroke-dasharray: 6 4;
  }
  polygon.bad {
    stroke: var(--ol-hold);
  }
  .point {
    position: absolute;
    width: 28px;
    height: 28px;
    margin: -14px 0 0 -14px;
    padding: 0;
    border-radius: 50%;
    border: 2px solid var(--ol-beam);
    background: transparent;
    cursor: grab;
  }
  .point::before,
  .point::after {
    content: '';
    position: absolute;
    background: var(--ol-beam);
  }
  .point::before {
    left: 50%;
    top: 4px;
    bottom: 4px;
    width: 1px;
  }
  .point::after {
    top: 50%;
    left: 4px;
    right: 4px;
    height: 1px;
  }
  .point span {
    position: absolute;
    left: 22px;
    top: -20px;
    min-width: 18px;
    padding: 1px 5px;
    border-radius: var(--ol-radius-xs);
    font-size: var(--ol-fs-sm);
    font-weight: 600;
    line-height: 16px;
    color: var(--ol-bg);
    background: var(--ol-beam);
  }
  .point.active {
    cursor: grabbing;
    border-color: var(--ol-signal);
  }
  .dot {
    position: absolute;
    width: 12px;
    height: 12px;
    margin: -6px 0 0 -6px;
    padding: 0;
    border-radius: 50%;
    border: 2px solid var(--ol-beam);
    background: var(--ol-beam);
    cursor: grab;
  }
  .dot.hollow {
    background: transparent;
    border-color: var(--ol-hold);
  }
  .dot.active {
    cursor: grabbing;
    border-color: var(--ol-signal);
  }
  .loupe {
    position: absolute;
    top: 8px;
    right: 8px;
    width: 160px;
    height: 160px;
    border-radius: 50%;
    border: 2px solid var(--ol-beam);
    background: var(--ol-bg);
    pointer-events: none;
    display: none;
  }
  .loupe.left {
    right: auto;
    left: 8px;
  }
  .loupe.shown {
    display: block;
  }
  .muted,
  .warn {
    font-size: var(--ol-fs-sm);
    margin: 8px 0 0;
  }
  .warn {
    color: var(--ol-hold);
  }
  .spacer {
    flex: 1;
  }
</style>
