/**
 * Line layers as a LaserPecker G-code file (tag 0x20): plain G-code in the device's millimetres
 * behind a 64-byte header. Layout from the LaserPecker protocol notes by nerdocs
 * (https://github.com/nerdocs/pyrograph/blob/main/docs/protocol.md). Implemented independently from
 * that description; no code from pyrograph is included.
 *
 * The device moves and fires at print start's speed and power; the file's F and S only say "move"
 * and "laser on". S still carries the layer's power on LaserPecker's 0–255 scale.
 */
import { compileJob } from '../compile';
import type { CamWarning, CompileInput } from '../types';
import { fnv1a, HEADER_BYTES, nameBytes, NAME_OFFSET, type JobFile } from './file';
import { toDeviceFrame } from './raster';

export const TAG_GCODE = 0x20;
/** Vector boxes go at 254 dpi, so header and print start positions are 0.1 mm. */
export const VECTOR_DPI = 254;
const UNITS_PER_MM = 10;

export interface VectorBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface VectorizeResult {
  /** G-code lines, null when nothing burns. */
  gcode: string[] | null;
  /** mm on the work area, top-left origin. */
  bounds: VectorBounds | null;
  layers: number;
  warnings: CamWarning[];
}

const num = (v: number) => String(Math.round(v * 1000) / 1000);

/**
 * Burning runs become G1 moves at the layer's power, travel becomes G0 with the laser off. Passes
 * are left to the device's repeat count.
 */
export function vectorizeJob(input: CompileInput, power: number): VectorizeResult {
  const project = {
    ...input.project,
    jobSettings: { ...input.project.jobSettings, origin: 'absolute' as const },
    layers: input.project.layers.map((l) => ({ ...l, passes: 1 })),
  };
  const plan = compileJob({ ...input, project });
  const layers = new Set(plan.toolpaths.map((tp) => tp.layerId)).size;
  const map = toDeviceFrame(input.profile);
  const s = Math.max(1, Math.min(255, Math.round(power * 2.55)));
  const out = ['G90', 'G21'];
  const box: VectorBounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const grow = (x: number, y: number) => {
    box.minX = Math.min(box.minX, x);
    box.minY = Math.min(box.minY, y);
    box.maxX = Math.max(box.maxX, x);
    box.maxY = Math.max(box.maxY, y);
  };

  for (const toolpath of plan.toolpaths) {
    const feed = Math.max(1, Math.round(toolpath.feed));
    for (const run of toolpath.runs) {
      let on = false;
      for (let i = 0; i + 3 < run.points.length; i += 2) {
        const segmentPower = Array.isArray(run.power) ? run.power[i / 2] : run.power;
        const b = map(run.points[i + 2], run.points[i + 3]);
        if (!(segmentPower > 0)) {
          if (on) out.push('M5');
          on = false;
          continue;
        }
        if (!on) {
          const a = map(run.points[i], run.points[i + 1]);
          out.push(`G0 X${num(a.x)} Y${num(a.y)}`, `M3 S${s}`, `G1 X${num(b.x)} Y${num(b.y)} F${feed}`);
          grow(a.x, a.y);
          on = true;
        } else {
          out.push(`G1 X${num(b.x)} Y${num(b.y)}`);
        }
        grow(b.x, b.y);
      }
      if (on) out.push('M5');
    }
  }

  if (box.minX === Infinity) return { gcode: null, bounds: null, layers, warnings: plan.warnings };
  return { gcode: out, bounds: box, layers, warnings: plan.warnings };
}

/**
 * Header: tag, width and height (2 each, at 1), file id (4, at 5), line count (4, at 9), origin
 * (2 each, at 13), dpi (2, at 17), name (from 34). An LP5 reads the box as 0.1 mm whatever the dpi,
 * so it goes at 254 dpi.
 */
export function encodeGcodeFile(gcode: string[], bounds: VectorBounds, name: string): JobFile {
  const text = gcode.join('\n');
  const payload = new TextEncoder().encode(text);
  const x = Math.max(0, Math.floor(bounds.minX * UNITS_PER_MM));
  const y = Math.max(0, Math.floor(bounds.minY * UNITS_PER_MM));
  const width = Math.max(1, Math.ceil(bounds.maxX * UNITS_PER_MM) - x);
  const height = Math.max(1, Math.ceil(bounds.maxY * UNITS_PER_MM) - y);
  const header = new Uint8Array(HEADER_BYTES);
  const view = new DataView(header.buffer);
  header[0] = TAG_GCODE;
  view.setUint16(1, width);
  view.setUint16(3, height);
  view.setUint32(9, text.split('\n').length);
  view.setUint16(13, x);
  view.setUint16(15, y);
  view.setUint16(17, VECTOR_DPI);
  // Geometry and G-code only: the name does not change what burns.
  const id = fnv1a(header.subarray(0, NAME_OFFSET), payload) || 1;
  view.setUint32(5, id);
  header.set(nameBytes(name), NAME_OFFSET);
  const data = new Uint8Array(HEADER_BYTES + payload.length);
  data.set(header);
  data.set(payload, HEADER_BYTES);
  return { id, data, x, y };
}

/** The file's box in mm, for framing. */
export function vectorFrame(file: JobFile) {
  const view = new DataView(file.data.buffer, file.data.byteOffset, HEADER_BYTES);
  return {
    x: file.x / UNITS_PER_MM,
    y: file.y / UNITS_PER_MM,
    width: view.getUint16(1) / UNITS_PER_MM,
    height: view.getUint16(3) / UNITS_PER_MM,
  };
}
