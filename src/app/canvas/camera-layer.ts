/** Draws the live camera image on the bed, under the grid and the design. */
import type { LensModel } from 'libopenlaser/geometry';
import { cameraModel, fitsFrame } from '../lib/camera-calibration';
import type { BedRaster } from '../lib/camera-items';
import { camera } from '../state/camera.svelte';
import { profiles } from '../state/profiles.svelte';
import { CameraWarp } from './camera-warp';
import { bedToScreenMatrix, type BedFrame, type View } from './viewport';

/** Resolution of bed snapshots for finding items: 2 px per mm. */
const SNAPSHOT_PX_PER_MM = 2;

let warp: CameraWarp | null = null;
let snapWarp: CameraWarp | null = null;

/** The profile's camera model when the camera is on and aligned for this frame shape. */
function liveMap(): LensModel | null {
  if (camera.status !== 'on' || !camera.size) return null;
  const calibration = camera.calibration(profiles.active.id);
  if (!calibration || !fitsFrame(calibration, camera.size.width, camera.size.height)) return null;
  return cameraModel(calibration);
}

/** Paints the straightened camera image over the bed rectangle; does nothing until it is aligned. */
export function drawCamera(ctx: CanvasRenderingContext2D, view: View, bed: BedFrame): void {
  const h = liveMap();
  const source = camera.source;
  if (!h || !camera.visible || !source || !camera.size) return;
  warp ??= new CameraWarp();
  if (!warp.render(source, h, bed.width, bed.height, camera.size)) return;
  ctx.save();
  ctx.globalAlpha = camera.opacity;
  ctx.transform(...bedToScreenMatrix(view, bed));
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(warp.canvas, 0, 0, bed.width, bed.height);
  ctx.restore();
}

/**
 * What the camera shows (the held frame while frozen) straightened onto the bed as pixels, row 0
 * at bed y = 0; null when it cannot.
 */
export function bedSnapshot(bed: { width: number; height: number }): BedRaster | null {
  const h = liveMap();
  const source = camera.source;
  if (!h || !source || !camera.size) return null;
  snapWarp ??= new CameraWarp();
  if (!snapWarp.render(source, h, bed.width, bed.height, camera.size)) return null;
  const width = Math.max(1, Math.round(bed.width * SNAPSHOT_PX_PER_MM));
  const height = Math.max(1, Math.round(bed.height * SNAPSHOT_PX_PER_MM));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(snapWarp.canvas, 0, 0, width, height);
  return { width, height, pxPerMm: SNAPSHOT_PX_PER_MM, data: ctx.getImageData(0, 0, width, height).data };
}
