import { expect, test } from '@playwright/test';
import { alignCameraAndSeeIt, newProject, prepare } from './helpers';

// Chrome turns WebGL off on graphics chips it does not trust; the camera must still draw.
test.use({
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--disable-webgl',
      '--disable-3d-apis',
    ],
  },
  permissions: ['camera'],
});

test.beforeEach(async ({ page }) => {
  await prepare(page);
});

test('draws the camera image on the bed without WebGL', async ({ page }) => {
  await newProject(page);
  expect(await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))).toBe(false);
  await alignCameraAndSeeIt(page);
});
