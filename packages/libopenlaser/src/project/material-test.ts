/**
 * Material test grid: a grid of filled squares, one layer each, with power stepping down the rows
 * and speed across the columns, labelled with their values. Burn it once on a new material and
 * read off the settings that look right.
 */
import { multiply, translation } from '../geometry/mat2d';
import { depthFromSpeed, speedFromDepth } from './depth';
import { DEFAULT_FILL_SETTINGS, defaultLayer } from './layer-defaults';
import { makeId, type MakeId } from './ids';
import { rectanglePath } from './shapes';
import { strokeLabelPaths, strokeLabelWidth } from './stroke-label';
import type { Layer, Mat2D, SpeedUnit, VectorObject } from './types';

export interface MaterialTestOptions {
  /** Power steps, top row to bottom row. */
  rows: number;
  /** Speed steps, left column to right column. */
  columns: number;
  /** Percent, top row. */
  powerMin: number;
  /** Percent, bottom row. */
  powerMax: number;
  /** mm/min, left column. */
  speedMin: number;
  /** mm/min, right column. */
  speedMax: number;
  /** mm, side of each square. */
  cellSize: number;
  /** mm between squares. */
  gap: number;
  /** mm between fill lines. */
  interval: number;
  passes: number;
  /** mm, height of the numbers; 0 leaves the labels out. */
  labelSize: number;
  /** Percent, for the labels layer. */
  labelPower: number;
  /** mm/min, for the labels layer. */
  labelSpeed: number;
}

/**
 * 4 × 4 around a common diode setting on painted or coated surfaces: 15–30 % at 2000–5000 mm/min,
 * 10 mm squares filled at 0.1 mm.
 */
export const DEFAULT_MATERIAL_TEST: Readonly<MaterialTestOptions> = Object.freeze({
  rows: 4,
  columns: 4,
  powerMin: 15,
  powerMax: 30,
  speedMin: 2000,
  speedMax: 5000,
  cellSize: 10,
  gap: 2,
  interval: DEFAULT_FILL_SETTINGS.interval,
  passes: 1,
  labelSize: 3,
  labelPower: 20,
  labelSpeed: 3000,
});

export const MATERIAL_TEST_MAX_STEPS = 10;
export const MATERIAL_TEST_LABEL_LAYER = 'Test labels';

export interface MaterialTest {
  /** One fill layer per square in burn order (row by row), then the labels layer. */
  layers: Layer[];
  objects: VectorObject[];
  /** mm, of the whole grid with its labels. */
  width: number;
  height: number;
}

/** `count` evenly spaced values from `min` to `max`, rounded to `decimals`. */
export function testSteps(min: number, max: number, count: number, decimals = 0): number[] {
  const n = Math.max(1, Math.round(count));
  const f = 10 ** decimals;
  if (n === 1) return [Math.round(min * f) / f];
  return Array.from({ length: n }, (_, i) => Math.round((min + ((max - min) * i) / (n - 1)) * f) / f);
}

/** Options clamped to what makes a sensible grid. */
export function clampMaterialTest(o: MaterialTestOptions): MaterialTestOptions {
  const within = (v: number, lo: number, hi: number) =>
    Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
  const steps = (v: number) => Math.round(within(v, 1, MATERIAL_TEST_MAX_STEPS));
  return {
    rows: steps(o.rows),
    columns: steps(o.columns),
    powerMin: within(o.powerMin, 0, 100),
    powerMax: within(o.powerMax, 0, 100),
    speedMin: within(o.speedMin, 1, 1e6),
    speedMax: within(o.speedMax, 1, 1e6),
    cellSize: within(o.cellSize, 1, 200),
    gap: within(o.gap, 0, 50),
    interval: within(o.interval, 0.01, 5),
    passes: Math.round(within(o.passes, 1, 20)),
    labelSize: within(o.labelSize, 0, 20),
    labelPower: within(o.labelPower, 0, 100),
    labelSpeed: within(o.labelSpeed, 1, 1e6),
  };
}

/** How speeds read on the labels, in the machine's own unit: mm/min, mm/s or LaserPecker depth. */
function speedLabel(speed: number, unit: SpeedUnit): string {
  if (unit === 'depth') return String(depthFromSpeed(speed));
  return unit === 'mm/s' ? String(Math.round((speed / 60) * 10) / 10) : String(Math.round(speed));
}

/**
 * Column speeds in mm/min. Depth machines step evenly in depth, since the device burns whole
 * depths and even speed steps would bunch up at the shallow end.
 */
function columnSpeeds(o: MaterialTestOptions, unit: SpeedUnit): number[] {
  if (unit !== 'depth') return testSteps(o.speedMin, o.speedMax, o.columns);
  return testSteps(depthFromSpeed(o.speedMin), depthFromSpeed(o.speedMax), o.columns).map(speedFromDepth);
}

/** Light to dark by power, so the grid on screen reads like the burn will. */
function shade(t: number): string {
  const channel = (from: number, to: number) =>
    Math.round(from + (to - from) * t)
      .toString(16)
      .padStart(2, '0');
  return `#${channel(0xbf, 0x0b)}${channel(0xe9, 0x5e)}${channel(0xff, 0x8a)}`.toUpperCase();
}

/**
 * Builds the grid. Object space is Y-up with the grid's top-left (as drawn) at (0, height);
 * `place` maps it onto the bed.
 */
export function materialTest(
  options: MaterialTestOptions,
  config: { place?: Mat2D; speedUnit?: SpeedUnit; id?: MakeId } = {},
): MaterialTest {
  const o = clampMaterialTest(options);
  const place = config.place ?? [1, 0, 0, 1, 0, 0];
  const unit = config.speedUnit ?? 'mm/min';
  const id = config.id ?? makeId;
  // Depth machines burn whole percents, so the labels show what the device gets.
  const powers = testSteps(o.powerMin, o.powerMax, o.rows, unit === 'depth' ? 0 : 1);
  const speeds = columnSpeeds(o, unit);
  const powerText = powers.map((p) => `${p}%`);
  const speedText = speeds.map((s) => speedLabel(s, unit));

  const label = o.labelSize;
  const left =
    label > 0 ? Math.max(...powerText.map((t) => strokeLabelWidth(t, label))) + o.gap + label / 2 : 0;
  const top = label > 0 ? label + o.gap + label / 2 : 0;
  const pitch = o.cellSize + o.gap;
  const width = left + o.columns * pitch - o.gap;
  const height = top + o.rows * pitch - o.gap;

  const layers: Layer[] = [];
  const objects: VectorObject[] = [];
  const vector = (
    layerId: string,
    name: string,
    paths: VectorObject['paths'],
    transform: Mat2D,
  ): VectorObject => ({
    id: id(),
    kind: 'vector',
    layerId,
    name,
    locked: false,
    visible: true,
    transform,
    paths,
  });

  powers.forEach((power, r) => {
    speeds.forEach((speed, c) => {
      const name = `${powerText[r]} ${speedText[c]}`;
      const layer = defaultLayer({
        id: id(),
        mode: 'fill',
        name,
        color: shade(o.rows * o.columns > 1 ? (r * o.columns + c) / (o.rows * o.columns - 1) : 0.5),
        power,
        speed,
        passes: o.passes,
        fill: { ...DEFAULT_FILL_SETTINGS, interval: o.interval },
        testGrid: true,
      });
      layers.push(layer);
      const x = left + c * pitch;
      const y = height - top - r * pitch - o.cellSize;
      objects.push(
        vector(layer.id, name, [rectanglePath(o.cellSize, o.cellSize)], multiply(place, translation(x, y))),
      );
    });
  });

  if (label > 0) {
    const labels = defaultLayer({
      id: id(),
      mode: 'line',
      name: MATERIAL_TEST_LABEL_LAYER,
      power: o.labelPower,
      speed: o.labelSpeed,
      testGrid: true,
    });
    layers.push(labels);
    const paths = [
      ...powerText.flatMap((t, r) =>
        strokeLabelPaths(t, label, {
          x: left - o.gap - label / 2 - strokeLabelWidth(t, label),
          y: height - top - r * pitch - (o.cellSize + label) / 2,
        }),
      ),
      ...speedText.flatMap((t, c) =>
        strokeLabelPaths(t, label, {
          x: left + c * pitch + (o.cellSize - strokeLabelWidth(t, label)) / 2,
          y: height - label,
        }),
      ),
    ];
    objects.push(vector(labels.id, MATERIAL_TEST_LABEL_LAYER, paths, place));
  }

  return { layers, objects, width, height };
}
