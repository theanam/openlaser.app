// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const calibration = {
  image: [
    { x: 0.2, y: 0.2 },
    { x: 0.8, y: 0.2 },
    { x: 0.8, y: 0.8 },
    { x: 0.2, y: 0.8 },
  ],
  bed: [
    { x: 40, y: 360 },
    { x: 360, y: 360 },
    { x: 360, y: 40 },
    { x: 40, y: 40 },
  ],
  aspect: 16 / 9,
};

async function freshCamera() {
  vi.resetModules();
  return (await import('$app/state/camera.svelte')).camera;
}

function fakeStream(deviceId: string) {
  const track = { stop: vi.fn(), getSettings: () => ({ deviceId }), addEventListener: vi.fn() };
  return { getTracks: () => [track], getVideoTracks: () => [track], track };
}

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(HTMLMediaElement.prototype, 'play', {
    configurable: true,
    value: () => Promise.resolve(),
  });
  Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { configurable: true, get: () => 1920 });
  Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', { configurable: true, get: () => 1080 });
});

afterEach(() => {
  Reflect.deleteProperty(navigator, 'mediaDevices');
});

describe('camera state', () => {
  it('keeps alignments per machine profile across visits', async () => {
    let camera = await freshCamera();
    camera.setCalibration('a10', calibration);
    camera.setOpacity(0.5);
    camera = await freshCamera();
    expect(camera.calibration('a10')).toEqual(calibration);
    expect(camera.calibration('other')).toBeNull();
    expect(camera.opacity).toBe(0.5);
    camera.setCalibration('a10', null);
    expect((await freshCamera()).calibration('a10')).toBeNull();
  });

  it('ignores broken stored settings', async () => {
    localStorage.setItem('openlaser.camera.v1', '{"calibrations":{"x":{"image":[]}},"opacity":"loud"}');
    const camera = await freshCamera();
    expect(camera.calibration('x')).toBeNull();
    expect(camera.opacity).toBe(0.85);
  });

  it('says why when the browser has no camera support', async () => {
    const camera = await freshCamera();
    await camera.start();
    expect(camera.status).toBe('error');
    expect(camera.error).toMatch(/cannot open cameras/);
  });

  it('opens the remembered camera, lists the others and stops cleanly', async () => {
    const stream = fakeStream('ac2');
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    const enumerateDevices = vi.fn().mockResolvedValue([
      { kind: 'videoinput', deviceId: 'hp', label: 'HP Webcam-101' },
      { kind: 'videoinput', deviceId: 'ac2', label: 'USB Video' },
      { kind: 'audioinput', deviceId: 'mic', label: 'Mic' },
    ]);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia, enumerateDevices },
    });
    localStorage.setItem(
      'openlaser.camera.v1',
      JSON.stringify({ deviceId: 'ac2', opacity: 0.8, calibrations: {} }),
    );
    const camera = await freshCamera();
    await camera.start();
    expect(getUserMedia.mock.calls[0][0].video.deviceId).toEqual({ exact: 'ac2' });
    expect(camera.status).toBe('on');
    expect(camera.size).toEqual({ width: 1920, height: 1080 });
    expect(camera.devices.map((d) => d.label)).toEqual(['HP Webcam-101', 'USB Video']);
    camera.stop();
    expect(stream.track.stop).toHaveBeenCalled();
    expect(camera.status).toBe('off');
  });

  it('falls back to any camera when the remembered one is gone', async () => {
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('gone'), { name: 'OverconstrainedError' }))
      .mockResolvedValue(fakeStream('hp'));
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia, enumerateDevices: vi.fn().mockResolvedValue([]) },
    });
    localStorage.setItem(
      'openlaser.camera.v1',
      JSON.stringify({ deviceId: 'ac2', opacity: 0.8, calibrations: {} }),
    );
    const camera = await freshCamera();
    await camera.start();
    expect(camera.status).toBe('on');
    expect(camera.deviceId).toBe('hp');
  });

  it('explains a blocked permission', async () => {
    const getUserMedia = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('no'), { name: 'NotAllowedError' }));
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
    const camera = await freshCamera();
    await camera.start();
    expect(camera.status).toBe('error');
    expect(camera.error).toMatch(/blocked/);
  });
});
