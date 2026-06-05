import path from 'node:path';
import fs from 'node:fs';
import {
  test,
  expect,
  waitForOverlayCanvas,
  getOverlayCanvasSize,
  uploadLayer,
  thumbCount,
  syncSidePanel,
  FIXTURES_DIR,
} from './helpers/extension';

test.describe('Pixel Perfect E2E', () => {
  test.describe.configure({ mode: 'serial' });

  test('content script injects shadow overlay host', async ({ testPage }) => {
    const hasHost = await testPage.evaluate(() => {
      const host = document.getElementById('pixel-perfect-root');
      return !!host?.shadowRoot?.querySelector('.pp-overlay');
    });
    expect(hasHost).toBe(true);
  });

  test('side panel loads with title and file input', async ({ sidePanel }) => {
    await expect(sidePanel.locator('h1')).toHaveText('Pixel Perfect');
    await expect(sidePanel.locator('#file-input')).toBeAttached();
  });

  test('upload layer shows thumbnail and overlay canvas at full resolution', async ({ testPage, sidePanel }) => {
    await uploadLayer(sidePanel, testPage, 'mockup-red.png');
    await testPage.bringToFront();
    await waitForOverlayCanvas(testPage);

    const size = await getOverlayCanvasSize(testPage);
    expect(size.width).toBe(400);
    expect(size.height).toBe(300);
  });

  test('opacity slider updates value', async ({ testPage, sidePanel }) => {
    await waitForOverlayCanvas(testPage);
    const opacity = sidePanel.locator('#opacity');
    await opacity.fill('0.25');
    await expect(sidePanel.locator('#opacity-val')).toHaveText('0.25');

    const canvasOpacity = await testPage.evaluate(() => {
      const canvas = document.getElementById('pixel-perfect-root')
        ?.shadowRoot?.querySelector('canvas.pp-layer') as HTMLCanvasElement | null;
      return canvas ? parseFloat(getComputedStyle(canvas).opacity) : -1;
    });
    expect(canvasOpacity).toBeCloseTo(0.25, 1);
  });

  test('scale slider updates transform', async ({ testPage, sidePanel }) => {
    await waitForOverlayCanvas(testPage);
    const scale = sidePanel.locator('#scale');
    await scale.fill('0.5');
    await expect(sidePanel.locator('#scale-val')).toHaveText('0.50');

    const transform = await testPage.evaluate(() => {
      const canvas = document.getElementById('pixel-perfect-root')
        ?.shadowRoot?.querySelector('canvas.pp-layer') as HTMLCanvasElement | null;
      return canvas ? getComputedStyle(canvas).transform : '';
    });
    expect(transform).toContain('matrix');
  });

  test('x/y coordinates update overlay position', async ({ testPage, sidePanel }) => {
    await waitForOverlayCanvas(testPage);
    await sidePanel.locator('#scale').fill('1');
    await sidePanel.locator('#x').fill('100');
    await sidePanel.locator('#x').press('Tab');
    await sidePanel.locator('#y').fill('150');
    await sidePanel.locator('#y').press('Tab');
    await expect(sidePanel.locator('#y')).toHaveValue('150');

    await expect.poll(async () => {
      return testPage.evaluate(() => {
        const canvas = document.getElementById('pixel-perfect-root')
          ?.shadowRoot?.querySelector('canvas.pp-layer') as HTMLCanvasElement | null;
        return canvas ? { left: canvas.style.left, top: canvas.style.top } : null;
      });
    }).toEqual({ left: '100px', top: '150px' });
  });

  test('toggle overlay hides canvas', async ({ testPage, sidePanel }) => {
    await waitForOverlayCanvas(testPage);
    await sidePanel.locator('#toggle-overlay').click();

    await expect.poll(async () => {
      return testPage.evaluate(() => {
        const canvas = document.getElementById('pixel-perfect-root')
          ?.shadowRoot?.querySelector('canvas.pp-layer') as HTMLCanvasElement | null;
        return canvas?.style.display ?? '';
      });
    }).toBe('none');

    await sidePanel.locator('#toggle-overlay').click();
    await waitForOverlayCanvas(testPage);
  });

  test('lock layer disables pointer events on canvas', async ({ testPage, sidePanel }) => {
    await waitForOverlayCanvas(testPage);
    await sidePanel.locator('#lock-btn').click();
    await expect(sidePanel.locator('#lock-btn')).toContainText('Unlock');

    const pe = await testPage.evaluate(() => {
      const canvas = document.getElementById('pixel-perfect-root')
        ?.shadowRoot?.querySelector('canvas.pp-layer') as HTMLCanvasElement | null;
      return canvas ? getComputedStyle(canvas).pointerEvents : '';
    });
    expect(pe).toBe('none');
  });

  test('click-through mode disables pointer events', async ({ testPage, sidePanel }) => {
    await sidePanel.locator('#lock-btn').click(); // unlock
    await sidePanel.locator('#click-through').check();

    const pe = await testPage.evaluate(() => {
      const canvas = document.getElementById('pixel-perfect-root')
        ?.shadowRoot?.querySelector('canvas.pp-layer') as HTMLCanvasElement | null;
      return canvas ? getComputedStyle(canvas).pointerEvents : '';
    });
    expect(pe).toBe('none');

    await sidePanel.locator('#click-through').uncheck();
  });

  test('fit to width and reset position', async ({ testPage, sidePanel }) => {
    await waitForOverlayCanvas(testPage);
    await sidePanel.locator('#fit-btn').click();
    await sidePanel.locator('#reset-btn').click();

    await expect.poll(async () => {
      return sidePanel.locator('#scale-val').textContent();
    }).toBe('1.00');
  });

  test('upload second layer and switch via thumbnail', async ({ testPage, sidePanel }) => {
    await uploadLayer(sidePanel, testPage, 'mockup-blue.png');
    await syncSidePanel(sidePanel, testPage);
    await expect.poll(() => thumbCount(sidePanel), { timeout: 15000 }).toBeGreaterThanOrEqual(2);

    const thumbs = sidePanel.locator('.thumb');
    await thumbs.first().click();
    await testPage.waitForTimeout(500);
    await waitForOverlayCanvas(testPage);

    let size = await getOverlayCanvasSize(testPage);
    expect(size.width).toBe(400);

    await thumbs.last().click();
    await testPage.waitForTimeout(500);
    await waitForOverlayCanvas(testPage);
    size = await getOverlayCanvasSize(testPage);
    expect(size.width).toBe(400);
  });

  test('keyboard H toggles overlay on page', async ({ testPage, sidePanel }) => {
    await testPage.bringToFront();
    await waitForOverlayCanvas(testPage);
    await testPage.keyboard.press('h');

    await expect.poll(async () => {
      return testPage.evaluate(() => {
        const canvas = document.getElementById('pixel-perfect-root')
          ?.shadowRoot?.querySelector('canvas.pp-layer') as HTMLCanvasElement | null;
        return canvas?.style.display ?? '';
      });
    }).toBe('none');

    await testPage.keyboard.press('h');
    await waitForOverlayCanvas(testPage);
  });

  test('arrow keys nudge layer position', async ({ testPage }) => {
    await testPage.bringToFront();
    await waitForOverlayCanvas(testPage);

    const before = await testPage.evaluate(() => {
      const canvas = document.getElementById('pixel-perfect-root')
        ?.shadowRoot?.querySelector('canvas.pp-layer') as HTMLCanvasElement | null;
      return parseInt(canvas?.style.left ?? '0', 10);
    });

    await testPage.keyboard.press('ArrowRight');
    await testPage.waitForTimeout(300);

    const after = await testPage.evaluate(() => {
      const canvas = document.getElementById('pixel-perfect-root')
        ?.shadowRoot?.querySelector('canvas.pp-layer') as HTMLCanvasElement | null;
      return parseInt(canvas?.style.left ?? '0', 10);
    });

    expect(after).toBe(before + 1);
  });

  test('export downloads JSON file', async ({ sidePanel }) => {
    const downloadPromise = sidePanel.waitForEvent('download', { timeout: 10000 });
    await sidePanel.locator('#export-btn').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^pixel-perfect-\d+\.json$/);
  });

  test('persistence survives page reload', async ({ testPage, sidePanel }) => {
    await syncSidePanel(sidePanel, testPage);
    await expect.poll(() => thumbCount(sidePanel), { timeout: 10000 }).toBeGreaterThanOrEqual(1);

    await testPage.reload({ waitUntil: 'domcontentloaded' });
    await waitForOverlayCanvas(testPage);

    await sidePanel.bringToFront();
    await expect.poll(() => thumbCount(sidePanel), { timeout: 10000 }).toBeGreaterThanOrEqual(1);
    await waitForOverlayCanvas(testPage);
  });

  test('delete layer removes thumbnail', async ({ sidePanel }) => {
    await sidePanel.locator('.thumb').first().click();
    const before = await thumbCount(sidePanel);
    expect(before).toBeGreaterThan(0);

    sidePanel.once('dialog', (dialog) => {
      void dialog.accept();
    });
    await sidePanel.locator('#delete-btn').click();

    await expect.poll(() => thumbCount(sidePanel), { timeout: 10000 }).toBeLessThan(before);
  });

  test('import restores layers from JSON export', async ({ testPage, sidePanel }) => {
    if (await thumbCount(sidePanel) === 0) {
      await uploadLayer(sidePanel, testPage, 'mockup-red.png');
    }

    const [download] = await Promise.all([
      sidePanel.waitForEvent('download'),
      sidePanel.locator('#export-btn').click(),
    ]);
    const exportPath = path.join(FIXTURES_DIR, 'e2e-export.json');
    await download.saveAs(exportPath);

    const payload = JSON.parse(fs.readFileSync(exportPath, 'utf-8')) as { layers: unknown[] };
    expect(payload.layers.length).toBeGreaterThan(0);

    while (await thumbCount(sidePanel) > 0) {
      const countBefore = await thumbCount(sidePanel);
      await sidePanel.locator('.thumb').first().click();
      sidePanel.once('dialog', (dialog) => {
        void dialog.accept();
      });
      await sidePanel.locator('#delete-btn').click();
      await expect.poll(() => thumbCount(sidePanel), { timeout: 10000 }).toBeLessThan(countBefore);
    }

    await sidePanel.bringToFront();
    await sidePanel.locator('#import-input').setInputFiles(exportPath);
    await expect(sidePanel.locator('#status')).toContainText('Imported', { timeout: 20000 });
    await expect.poll(() => thumbCount(sidePanel), { timeout: 15000 }).toBeGreaterThanOrEqual(1);
    await waitForOverlayCanvas(testPage);
  });
});
