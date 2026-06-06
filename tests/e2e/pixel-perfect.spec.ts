import path from 'node:path';
import fs from 'node:fs';
import {
  test,
  expect,
  waitForOverlayCanvas,
  waitForOverlayCanvasHidden,
  getOverlayCanvasSize,
  uploadLayer,
  pasteImageLayer,
  uploadMultipleLayers,
  thumbCount,
  syncSidePanel,
  getOverlayPosition,
  dragOverlay,
  navigateSpa,
  FIXTURES_DIR,
  TEST_PAGE_URL,
  TEST_PAGE_B_PATH,
  TEST_PAGE_B_URL,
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

  test('export with no layers shows status message', async ({ sidePanel }) => {
    await expect.poll(() => thumbCount(sidePanel)).toBe(0);
    await sidePanel.locator('#export-btn').click();
    await expect(sidePanel.locator('#status')).toContainText('Nothing to export', { timeout: 5000 });
  });

  test('upload layer shows thumbnail and overlay canvas at full resolution', async ({ testPage, sidePanel }) => {
    await uploadLayer(sidePanel, testPage, 'mockup-red.png');
    await testPage.bringToFront();
    await waitForOverlayCanvas(testPage);

    const size = await getOverlayCanvasSize(testPage);
    expect(size.width).toBe(400);
    expect(size.height).toBe(300);
  });

  test('paste image from clipboard adds layer when side panel is focused', async ({ testPage, sidePanel }) => {
    const before = await thumbCount(sidePanel);
    await pasteImageLayer(sidePanel, testPage, 'mockup-red.png');
    expect(await thumbCount(sidePanel)).toBeGreaterThan(before);

    await testPage.bringToFront();
    await waitForOverlayCanvas(testPage);
    const size = await getOverlayCanvasSize(testPage);
    expect(size.width).toBe(400);
    expect(size.height).toBe(300);
  });

  test('skip non-image file keeps thumbnail count unchanged', async ({ testPage, sidePanel }) => {
    const before = await thumbCount(sidePanel);
    await sidePanel.bringToFront();
    await sidePanel.locator('#file-input').setInputFiles(path.join(FIXTURES_DIR, 'not-an-image.txt'));
    await sidePanel.waitForTimeout(500);
    expect(await thumbCount(sidePanel)).toBe(before);
  });

  test('multi-file upload adds multiple layers at once', async ({ testPage, sidePanel }) => {
    const before = await thumbCount(sidePanel);
    await uploadMultipleLayers(sidePanel, testPage, ['mockup-red.png', 'mockup-blue.png']);
    expect(await thumbCount(sidePanel)).toBe(before + 2);
  });

  test('opacity slider updates value', async ({ testPage, sidePanel }) => {
    await sidePanel.locator('.thumb').last().click();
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

    await expect.poll(async () => getOverlayPosition(testPage)).toEqual({ left: 100, top: 150 });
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

  test('lock blocks keyboard nudge', async ({ testPage, sidePanel }) => {
    await testPage.bringToFront();
    await waitForOverlayCanvas(testPage);
    await expect(sidePanel.locator('#lock-btn')).toContainText('Unlock');

    const before = await getOverlayPosition(testPage);
    await testPage.keyboard.press('ArrowRight');
    await testPage.waitForTimeout(200);
    const after = await getOverlayPosition(testPage);
    expect(after).toEqual(before);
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

  test('fit to width scales layer then reset restores defaults', async ({ testPage, sidePanel }) => {
    await waitForOverlayCanvas(testPage);
    const viewport = await testPage.evaluate(() => window.innerWidth);
    const expectedScale = viewport / 400;

    await sidePanel.locator('#fit-btn').click();
    await expect.poll(async () => {
      const text = await sidePanel.locator('#scale-val').textContent();
      return parseFloat(text ?? '0');
    }).toBeCloseTo(expectedScale, 1);

    await sidePanel.locator('#reset-btn').click();
    await expect.poll(async () => sidePanel.locator('#scale-val').textContent()).toBe('1.00');
  });

  test('upload second layer and switch via thumbnail', async ({ testPage, sidePanel }) => {
    const before = await thumbCount(sidePanel);
    await uploadLayer(sidePanel, testPage, 'mockup-blue.png');
    expect(await thumbCount(sidePanel)).toBeGreaterThan(before);

    const thumbs = sidePanel.locator('.thumb');
    await thumbs.first().click();
    await testPage.waitForTimeout(300);
    await waitForOverlayCanvas(testPage);
    expect((await getOverlayCanvasSize(testPage)).width).toBe(400);

    await thumbs.last().click();
    await testPage.waitForTimeout(300);
    await waitForOverlayCanvas(testPage);
    expect((await getOverlayCanvasSize(testPage)).width).toBe(400);
  });

  test('click active thumbnail hides layer; click again shows it', async ({ testPage, sidePanel }) => {
    await waitForOverlayCanvas(testPage);
    const activeThumb = sidePanel.locator('.thumb.active');
    await expect(activeThumb).toHaveCount(1);

    await activeThumb.click();
    await waitForOverlayCanvasHidden(testPage);
    await expect(activeThumb).toHaveClass(/hidden/);

    await activeThumb.click();
    await waitForOverlayCanvas(testPage);
    await expect(activeThumb).not.toHaveClass(/hidden/);
  });

  test('uploaded layer is visible even when overlay was hidden', async ({ testPage, sidePanel }) => {
    await waitForOverlayCanvas(testPage);
    await sidePanel.locator('#toggle-overlay').click();
    await waitForOverlayCanvasHidden(testPage);

    await uploadLayer(sidePanel, testPage, 'mockup-blue.png');
    await waitForOverlayCanvas(testPage);
    await expect(sidePanel.locator('.thumb.active')).not.toHaveClass(/hidden/);
  });

  test('drag overlay updates position and syncs to side panel', async ({ testPage, sidePanel }) => {
    await testPage.bringToFront();
    await sidePanel.locator('.thumb').last().click();
    await waitForOverlayCanvas(testPage);
    if ((await sidePanel.locator('#lock-btn').textContent())?.includes('Unlock')) {
      await sidePanel.locator('#lock-btn').click();
    }

    const before = await getOverlayPosition(testPage);
    await dragOverlay(testPage, 80, 40);
    await testPage.waitForTimeout(400);

    const after = await getOverlayPosition(testPage);
    expect(after.left).toBeGreaterThan(before.left);
    expect(after.top).toBeGreaterThan(before.top);

    await sidePanel.bringToFront();
    await expect.poll(async () => {
      const x = parseInt(await sidePanel.locator('#x').inputValue(), 10);
      const y = parseInt(await sidePanel.locator('#y').inputValue(), 10);
      return { x, y };
    }).toEqual({ x: after.left, y: after.top });
  });

  test('keyboard H toggles overlay on page', async ({ testPage }) => {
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

  test('arrow keys nudge layer in all directions', async ({ testPage, sidePanel }) => {
    await testPage.bringToFront();
    await sidePanel.locator('.thumb').last().click();
    await waitForOverlayCanvas(testPage);

    let pos = await getOverlayPosition(testPage);

    await testPage.keyboard.press('ArrowRight');
    await testPage.waitForTimeout(150);
    pos = await getOverlayPosition(testPage);
    const afterRight = pos.left;

    await testPage.keyboard.press('ArrowLeft');
    await testPage.waitForTimeout(150);
    expect((await getOverlayPosition(testPage)).left).toBe(afterRight - 1);

    await testPage.keyboard.press('ArrowDown');
    await testPage.waitForTimeout(150);
    const afterDown = (await getOverlayPosition(testPage)).top;

    await testPage.keyboard.press('ArrowUp');
    await testPage.waitForTimeout(150);
    expect((await getOverlayPosition(testPage)).top).toBe(afterDown - 1);
  });

  test('shift+arrow nudges layer by 10px', async ({ testPage, sidePanel }) => {
    await testPage.bringToFront();
    await waitForOverlayCanvas(testPage);
    const before = await getOverlayPosition(testPage);

    await testPage.keyboard.press('Shift+ArrowRight');
    await testPage.waitForTimeout(200);

    const after = await getOverlayPosition(testPage);
    expect(after.left).toBe(before.left + 10);
  });

  test('export downloads JSON with layer payload', async ({ sidePanel }) => {
    const [download] = await Promise.all([
      sidePanel.waitForEvent('download', { timeout: 10000 }),
      sidePanel.locator('#export-btn').click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^pixel-perfect-\d+\.json$/);

    const exportPath = path.join(FIXTURES_DIR, 'e2e-export-verify.json');
    await download.saveAs(exportPath);
    const payload = JSON.parse(fs.readFileSync(exportPath, 'utf-8')) as {
      version: number;
      layers: Array<{ meta: { name: string }; imageBase64: string; mimeType: string }>;
    };
    expect(payload.version).toBe(1);
    expect(payload.layers.length).toBeGreaterThan(0);
    expect(payload.layers[0]!.imageBase64.length).toBeGreaterThan(0);
    expect(payload.layers[0]!.mimeType).toMatch(/^image\//);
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

  test('SPA navigation loads empty state for new urlKey', async ({ testPage, sidePanel }) => {
    await sidePanel.bringToFront();
    const thumbsOnA = await thumbCount(sidePanel);
    expect(thumbsOnA).toBeGreaterThan(0);

    await testPage.bringToFront();
    await navigateSpa(testPage, TEST_PAGE_B_PATH);
    await sidePanel.reload({ waitUntil: 'domcontentloaded' });
    await sidePanel.waitForSelector('#app');
    await expect.poll(async () => sidePanel.locator('#url-display').textContent()).toContain(TEST_PAGE_B_URL);
    await expect.poll(() => thumbCount(sidePanel), { timeout: 10000 }).toBe(0);

    // Restore page A for subsequent tests
    await testPage.goto(TEST_PAGE_URL, { waitUntil: 'domcontentloaded' });
    await waitForOverlayCanvas(testPage);
    await sidePanel.reload({ waitUntil: 'domcontentloaded' });
    await sidePanel.waitForSelector('#app');
    await expect.poll(() => thumbCount(sidePanel), { timeout: 15000 }).toBeGreaterThanOrEqual(thumbsOnA);
  });

  test('delete cancel keeps thumbnail count', async ({ sidePanel }) => {
    await sidePanel.locator('.thumb').first().click();
    const before = await thumbCount(sidePanel);

    sidePanel.once('dialog', (dialog) => {
      void dialog.dismiss();
    });
    await sidePanel.locator('#delete-btn').click();
    await sidePanel.waitForTimeout(300);
    expect(await thumbCount(sidePanel)).toBe(before);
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

  test('import restores layers with custom opacity from JSON export', async ({ testPage, sidePanel }) => {
    if (await thumbCount(sidePanel) === 0) {
      await uploadLayer(sidePanel, testPage, 'mockup-red.png');
    }

    await sidePanel.locator('.thumb').last().click();
    await sidePanel.locator('#opacity').fill('0.33');
    await expect(sidePanel.locator('#opacity-val')).toHaveText('0.33');

    const [download] = await Promise.all([
      sidePanel.waitForEvent('download'),
      sidePanel.locator('#export-btn').click(),
    ]);
    const exportPath = path.join(FIXTURES_DIR, 'e2e-export.json');
    await download.saveAs(exportPath);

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
    await expect(sidePanel.locator('#opacity-val')).toHaveText('0.33');
    await testPage.bringToFront();
    await waitForOverlayCanvas(testPage);
  });

  test('invalid import shows error status', async ({ sidePanel }) => {
    await sidePanel.bringToFront();
    await sidePanel.locator('#import-input').setInputFiles(path.join(FIXTURES_DIR, 'invalid-import.json'));
    await expect(sidePanel.locator('#status')).toContainText('Invalid import file', { timeout: 10000 });
  });
});
