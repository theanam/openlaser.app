/**
 * Project → LaserPecker job: one file per burn setting (laser, power, depth, passes), burned in turn
 * as one job, plus the framing rectangle and the accessory the job needs. On an LP4 or LP5, a
 * setting's line layers get a G-code file of their own after its bitmap, unless the project's
 * `lines` setting is 'image'.
 */
import { activeAccessory, layerSource, objectDiameter } from '../../project/accessories';
import { depthFromSpeed } from '../../project/depth';
import type { Id, JobSettings, Layer, MachineProfile } from '../../project/types';
import { DEFAULT_FILL_SETTINGS } from '../vector/fill';
import type { JobEncoder } from '../encoders';
import type { CamWarning } from '../types';
import type { JobFile } from './file';
import { laserPeckerJob } from './job';
import { encodeGcodeFile, vectorFrame, vectorizeJob } from './vector';

export interface LaserPeckerEncodeOptions {
  dpi: number;
  /** The device's step code for the resolution. */
  px: number;
  /** 1-bit packed image, for firmware that takes it. */
  packed: boolean;
}

export interface LaserPeckerFilePart {
  /** Null on one-laser machines. */
  sourceId: Id | null;
  /** The device's laser type (0 blue, 1 infrared). */
  laserType: number;
  /** A file burns at one setting: its layers' power (percent), depth (1–100) and passes. */
  power: number;
  depth: number;
  passes: number;
  /** mm/s for a G-code file, which moves at exactly this; 0 on bitmaps, where depth decides. */
  speed: number;
  /** A G-code file (tag 0x20); else a bitmap. */
  vector: boolean;
  file: JobFile;
}

export interface LaserPeckerPayload {
  parts: LaserPeckerFilePart[];
  /** mm on the work area, top-left origin: around every part. */
  frame: { x: number; y: number; width: number; height: number };
  layers: number;
  accessory: 'rotary' | 'slide' | null;
  /** mm, on a rotary; 0 on the flat bed. */
  objectDiameter: number;
}

type Rect = LaserPeckerPayload['frame'];

function union(a: Rect | null, b: Rect): Rect {
  if (!a) return b;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

/** What one file burns with: the device takes one laser, power, depth and pass count per file. */
function burnKey(profile: MachineProfile, layer: Layer): string {
  const power = Math.max(1, Math.min(100, Math.round(layer.power)));
  return [layerSource(profile, layer)?.id ?? '', power, depthFromSpeed(layer.speed), layer.passes].join('|');
}

/**
 * The device draws one bitmap at its own resolution: fills become solid at that pitch, and scan
 * settings that only steer a moving head (angle, overscan, direction, cross-hatch) do not apply.
 * Passes repeat on the device, not in the bitmap.
 */
function asRaster(layer: Layer, dpi: number): Layer {
  const fill = { ...(layer.fill ?? DEFAULT_FILL_SETTINGS) };
  Object.assign(fill, {
    interval: 25.4 / dpi,
    angle: 0,
    overscan: 0,
    crossHatch: false,
    bidirectional: true,
  });
  return { ...layer, passes: 1, fill, ...(layer.image ? { image: { ...layer.image, overscan: 0 } } : {}) };
}

/** LP4 and LP5 take G-code files on LaserPecker's own protocol, so their lines can cut. */
export function takesVectorLines(profile: Pick<MachineProfile, 'name'>): boolean {
  return /\bLP[45]\b/.test(profile.name);
}

/** The job's line layers go as G-code files that follow the lines, as LaserPecker's software does. */
export function sendsVectorLines(
  profile: Pick<MachineProfile, 'name'>,
  settings: Pick<JobSettings, 'lines'> | undefined,
): boolean {
  return takesVectorLines(profile) && settings?.lines !== 'image';
}

/** Why a line layer cannot cut when it goes into the bitmap. */
export function lineLimit(profile: Pick<MachineProfile, 'name'>): string {
  return takesVectorLines(profile)
    ? 'Lines engrave as an image, scanned row by row, so they cannot cut. To cut, set Lines to Vector in the Machine panel.'
    : 'Lines engrave as an image on this laser, scanned row by row, so they cannot cut.';
}

export const laserPeckerEncoder: JobEncoder<LaserPeckerEncodeOptions, LaserPeckerPayload> = {
  encode(input, options) {
    const { project, profile } = input;
    // In layer order, one file per laser, power, depth and pass count.
    const keys = [...new Set(project.layers.filter((l) => l.output).map((l) => burnKey(profile, l)))];
    const parts: LaserPeckerFilePart[] = [];
    let frame: Rect | null = null;
    let layers = 0;
    const warnings = new Map<string, CamWarning>();
    const vectors = sendsVectorLines(profile, project.jobSettings);
    const isVector = (l: Layer) => vectors && l.mode === 'line';
    // In the bitmap, a line layer is scanned row by row and cannot cut.
    for (const l of project.layers.filter((x) => x.output && x.mode === 'line' && !isVector(x))) {
      const message = `${l.name}: ${lineLimit(profile)}`;
      warnings.set(message, { code: 'line-as-raster', message, blocking: false, layerId: l.id });
    }
    // A setting with nothing to burn is not news while another one burns.
    const empty: CamWarning[] = [];
    const keep = (w: CamWarning) => {
      if (w.code === 'empty-job') empty.push(w);
      else warnings.set(w.message, w);
    };
    for (const key of keys) {
      const group = project.layers.filter((l) => l.output && burnKey(profile, l) === key);
      const first = group[0]!;
      const source = layerSource(profile, first);
      const setting = {
        sourceId: source?.id ?? null,
        laserType: source?.deviceCode ?? 0,
        power: Math.max(1, Math.min(100, Math.round(first.power))),
        depth: depthFromSpeed(first.speed),
        passes: Math.max(1, Math.round(first.passes)),
      };
      const raster = group.filter((l) => !isVector(l));
      if (raster.length) {
        const only = {
          ...project,
          layers: project.layers.map((l) => asRaster({ ...l, output: raster.includes(l) }, options.dpi)),
        };
        const job = laserPeckerJob({ ...input, project: only }, options);
        job.warnings.forEach(keep);
        if (job.file && job.frame) {
          parts.push({ ...setting, speed: 0, vector: false, file: job.file });
          frame = union(frame, job.frame);
          layers += job.layers;
        }
      }
      const lines = group.filter(isVector);
      if (lines.length) {
        const only = { ...project, layers: project.layers.map((l) => ({ ...l, output: lines.includes(l) })) };
        const job = vectorizeJob({ ...input, project: only }, setting.power);
        job.warnings.forEach(keep);
        if (job.gcode && job.bounds) {
          const file = encodeGcodeFile(job.gcode, job.bounds, project.name);
          const speed = Math.max(1, Math.min(15000, Math.round(first.speed / 60)));
          parts.push({ ...setting, speed, vector: true, file });
          frame = union(frame, vectorFrame(file));
          layers += job.layers;
        }
      }
    }
    if (!parts.length && empty[0]) warnings.set(empty[0].message, empty[0]);
    const accessory = activeAccessory(profile, project.jobSettings);
    const payload: LaserPeckerPayload | null = frame
      ? {
          parts,
          frame,
          layers,
          accessory: accessory?.kind ?? null,
          objectDiameter: accessory?.kind === 'rotary' ? objectDiameter(project.jobSettings) : 0,
        }
      : null;
    return { payload, warnings: [...warnings.values()] };
  },
};
