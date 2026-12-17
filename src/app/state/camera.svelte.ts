/**
 * The bed camera: any camera the browser can open (USB webcams such as the AtomStack AC2, or a
 * virtual camera fed from a network stream). The stream plays in a detached video element; the
 * canvas draws it onto the bed through the profile's alignment. Settings and alignments are
 * remembered in this browser, alignments per machine profile.
 */
import { parseCalibration, type CameraCalibration } from '../lib/camera-calibration';
import type { BedRaster } from '../lib/camera-items';

const KEY = 'openlaser.camera.v1';
/** Redraws at most this often, so a 30 fps camera does not redraw the whole scene 30 times a second. */
const FRAME_MS = 66;

interface Stored {
  deviceId: string | null;
  opacity: number;
  calibrations: Record<string, CameraCalibration>;
}

function load(): Stored {
  const empty: Stored = { deviceId: null, opacity: 0.85, calibrations: {} };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Stored> | null;
    if (!v || typeof v !== 'object') return empty;
    const calibrations: Record<string, CameraCalibration> = {};
    for (const [id, c] of Object.entries(v.calibrations ?? {})) {
      const parsed = parseCalibration(c);
      if (parsed) calibrations[id] = parsed;
    }
    return {
      deviceId: typeof v.deviceId === 'string' ? v.deviceId : null,
      opacity: typeof v.opacity === 'number' ? Math.min(Math.max(v.opacity, 0.1), 1) : empty.opacity,
      calibrations,
    };
  } catch {
    return empty;
  }
}

export type CameraStatus = 'off' | 'starting' | 'on' | 'error';

class Camera {
  status = $state<CameraStatus>('off');
  error = $state<string | null>(null);
  devices = $state.raw<MediaDeviceInfo[]>([]);
  deviceId = $state<string | null>(null);
  opacity = $state(0.85);
  /** Draw the camera on the bed. Turning the camera on shows it. */
  visible = $state(true);
  /** Hold the last frame. */
  frozen = $state(false);
  /** The held frame while frozen. */
  readonly still: HTMLCanvasElement | null =
    typeof document === 'undefined' ? null : document.createElement('canvas');
  /** Frame size in px once the stream plays. */
  size = $state.raw<{ width: number; height: number } | null>(null);
  private calibrations = $state.raw<Record<string, CameraCalibration>>({});
  /** Photos of the empty bed for automatic batch, per profile, for this visit; dropped on re-align. */
  private emptyBeds = $state.raw<Record<string, BedRaster>>({});

  readonly video: HTMLVideoElement | null =
    typeof document === 'undefined' ? null : document.createElement('video');
  private stream: MediaStream | null = null;
  private listeners = new Set<() => void>();
  private lastFrame = 0;

  constructor() {
    const s = load();
    this.deviceId = s.deviceId;
    this.opacity = s.opacity;
    this.calibrations = s.calibrations;
    if (this.video) {
      this.video.muted = true;
      this.video.playsInline = true;
    }
  }

  get supported(): boolean {
    return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  }

  calibration(profileId: string): CameraCalibration | null {
    return this.calibrations[profileId] ?? null;
  }

  emptyBed(profileId: string): BedRaster | null {
    return this.emptyBeds[profileId] ?? null;
  }

  setEmptyBed(profileId: string, raster: BedRaster | null): void {
    const next = { ...this.emptyBeds };
    if (raster) next[profileId] = raster;
    else delete next[profileId];
    this.emptyBeds = next;
  }

  setCalibration(profileId: string, c: CameraCalibration | null): void {
    // An empty-bed photo straightened with the old alignment no longer lines up.
    this.setEmptyBed(profileId, null);
    const next = { ...this.calibrations };
    if (c) next[profileId] = c;
    else delete next[profileId];
    this.calibrations = next;
    this.save();
    this.notify();
  }

  setOpacity(v: number): void {
    this.opacity = Math.min(Math.max(v, 0.1), 1);
    this.save();
    this.notify();
  }

  /** Holds the current frame, or goes live again. */
  setFrozen(frozen: boolean): void {
    if (frozen && this.still && this.video && this.size) {
      this.still.width = this.size.width;
      this.still.height = this.size.height;
      this.still.getContext('2d')?.drawImage(this.video, 0, 0, this.size.width, this.size.height);
    }
    this.frozen = frozen;
    this.notify();
  }

  /** What to draw: the held frame while frozen, the live video otherwise. */
  get source(): HTMLVideoElement | HTMLCanvasElement | null {
    return this.frozen ? this.still : this.video;
  }

  /** Called when a new frame is worth drawing; returns the unsubscribe function. */
  onFrame(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Opens the remembered camera (or the default one) and lists the others. */
  async start(deviceId: string | null = this.deviceId): Promise<void> {
    if (!this.supported || !this.video) {
      this.fail('This browser cannot open cameras here. Use Chrome or Edge on localhost or https.');
      return;
    }
    this.stopStream();
    this.status = 'starting';
    this.error = null;
    try {
      const video: MediaTrackConstraints = { width: { ideal: 1920 }, height: { ideal: 1080 } };
      if (deviceId) video.deviceId = { exact: deviceId };
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
      } catch (e) {
        // A remembered camera that is unplugged: fall back to any camera.
        if (!deviceId || (e as DOMException).name !== 'OverconstrainedError') throw e;
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      this.stream = stream;
      const track = stream.getVideoTracks()[0];
      this.deviceId = track?.getSettings().deviceId ?? deviceId;
      this.video.srcObject = stream;
      await this.video.play();
      this.size = { width: this.video.videoWidth, height: this.video.videoHeight };
      this.status = 'on';
      this.visible = true;
      this.frozen = false;
      this.save();
      this.watchFrames();
      track?.addEventListener('ended', () => this.fail('The camera was disconnected.'));
      this.devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    } catch (e) {
      this.stopStream();
      this.fail(describe(e));
    }
  }

  stop(): void {
    this.stopStream();
    this.status = 'off';
    this.error = null;
    this.notify();
  }

  private fail(message: string): void {
    this.stopStream();
    this.status = 'error';
    this.error = message;
    this.notify();
  }

  private stopStream(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.size = null;
    if (this.video) this.video.srcObject = null;
  }

  private watchFrames(): void {
    const video = this.video;
    if (!video) return;
    const tick = () => {
      if (!this.stream || video.srcObject !== this.stream) return;
      const now = performance.now();
      if (!this.frozen && now - this.lastFrame >= FRAME_MS) {
        this.lastFrame = now;
        if (video.videoWidth !== this.size?.width || video.videoHeight !== this.size?.height)
          this.size = { width: video.videoWidth, height: video.videoHeight };
        this.notify();
      }
      if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(tick);
      else requestAnimationFrame(tick);
    };
    tick();
  }

  notify(): void {
    for (const l of this.listeners) l();
  }

  private save(): void {
    try {
      const stored: Stored = {
        deviceId: this.deviceId,
        opacity: this.opacity,
        calibrations: this.calibrations,
      };
      localStorage.setItem(KEY, JSON.stringify(stored));
    } catch {
      // Storage unavailable: settings hold for this visit.
    }
  }
}

function describe(e: unknown): string {
  const name = (e as DOMException)?.name;
  if (name === 'NotAllowedError')
    return 'Camera access was blocked. Allow it in the address bar and try again.';
  if (name === 'NotFoundError') return 'No camera found. Plug it in and try again.';
  if (name === 'NotReadableError') return 'The camera is busy in another app.';
  return (e as Error)?.message || 'The camera could not start.';
}

export const camera = new Camera();
