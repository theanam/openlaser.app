/**
 * Automatic batch: copies the selected design onto every item the camera finds on the bed. Items
 * are found by comparing the bed with a photo of it empty; each gets a copy centred on it, turned
 * to match it and, when asked, scaled to fit inside it.
 */
import {
  multiply,
  rotation,
  scaling,
  translation,
  type Mat2D,
  type RotatedRect,
} from 'libopenlaser/geometry';
import { addObjects, makeId, setObjectTransforms, type Id, type SceneObject } from 'libopenlaser/project';
import { toast } from '$lib/ui/toasts.svelte';
import { bedSnapshot } from './canvas/camera-layer';
import { findItems } from './lib/camera-items';
import { boundsOf, selectedObjects } from './lib/selection';
import { camera } from './state/camera.svelte';
import { editor } from './state/editor.svelte';
import { profiles } from './state/profiles.svelte';
import { currentBed } from './state/work-area';

export interface BatchOptions {
  /** Turn each copy to line up with its item. Images stay upright: they cannot burn turned. */
  rotate: boolean;
  /** Scale each copy to fit inside its item, `margin` mm in from its edges. */
  fit: boolean;
  margin: number;
}

/** Degrees folded into (−90, 90]. */
function fold(degrees: number): number {
  let a = degrees % 180;
  if (a <= -90) a += 180;
  if (a > 90) a -= 180;
  return a;
}

/**
 * Where a design `size` (centred on `center`) goes for one item: centre on the item, long side
 * along the item's long side, optionally scaled to fit.
 */
export function placementFor(
  item: RotatedRect,
  design: { center: { x: number; y: number }; width: number; height: number },
  options: BatchOptions,
): Mat2D {
  let angle = 0;
  let along = design.width;
  let across = design.height;
  if (options.rotate) {
    const designWide = design.width >= design.height;
    const itemWide = item.width >= item.height;
    angle = designWide === itemWide ? item.angle : fold(item.angle + 90);
    if (designWide !== itemWide) [along, across] = [design.height, design.width];
  }
  // Without turning, the item's width still runs within 45° of across, so the same sizes apply.
  let scale = 1;
  if (options.fit && design.width > 0 && design.height > 0) {
    const room = (n: number) => Math.max(n - 2 * options.margin, 1);
    scale = Math.min(room(item.width) / along, room(item.height) / across);
  }
  return [
    translation(item.center.x, item.center.y),
    rotation(angle),
    scaling(scale),
    translation(-design.center.x, -design.center.y),
  ].reduce((m, next) => multiply(m, next));
}

/** Puts the empty-bed photo aside for this profile. False when the camera is not showing. */
export function captureEmptyBed(): boolean {
  const raster = bedSnapshot(currentBed());
  if (!raster) return false;
  camera.setEmptyBed(profiles.active.id, raster);
  return true;
}

/** Finds the items and places the selection on each, as one undo step. Returns the item count. */
export function placeOnItems(options: BatchOptions): number {
  const project = editor.project;
  const empty = camera.emptyBed(profiles.active.id);
  const current = bedSnapshot(currentBed());
  if (!project || !empty || !current) return 0;
  const selection = selectedObjects(project, editor.selection);
  const bounds = boundsOf(selection);
  if (!bounds) return 0;
  const items = findItems(current, empty);
  if (items.length === 0) return 0;
  const hasImage = selection.some((o) => o.kind === 'image');
  const used = { ...options, rotate: options.rotate && !hasImage };
  const design = {
    center: { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 },
    width: bounds.maxX - bounds.minX,
    height: bounds.maxY - bounds.minY,
  };
  const ids: Id[] = [];
  editor.commit((p) => {
    const first = placementFor(items[0], design, used);
    const moved = new Map<Id, Mat2D>(selection.map((o) => [o.id, multiply(first, o.transform)]));
    const copies: SceneObject[] = items.slice(1).flatMap((item) => {
      const m = placementFor(item, design, used);
      return selection.map((o) => ({ ...o, id: makeId(), transform: multiply(m, o.transform) }));
    });
    ids.push(...moved.keys(), ...copies.map((c) => c.id));
    return addObjects(setObjectTransforms(p, moved), copies);
  });
  editor.select(ids);
  if (options.rotate && hasImage) toast.info('Images stay upright: they cannot be burned turned.');
  return items.length;
}
