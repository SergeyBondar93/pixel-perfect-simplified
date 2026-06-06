import {
  test as base,
  expect,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const EXTENSION_PATH = path.resolve(__dirname, '../../../.output/chrome-mv3');
export const TEST_PAGE_URL = 'http://127.0.0.1:3456/test-page.html';
export const TEST_PAGE_B_PATH = '/test-page-b.html';
export const TEST_PAGE_B_URL = `http://127.0.0.1:3456${TEST_PAGE_B_PATH}`;
export const FIXTURES_DIR = path.resolve(__dirname, '../fixtures');

export type ExtensionFixtures = {
  extensionContext: BrowserContext;
  extensionId: string;
  testPage: Page;
  sidePanel: Page;
};

async function getExtensionId(context: BrowserContext): Promise<string> {
  let sw = context.serviceWorkers()[0];
  if (!sw) {
    sw = await context.waitForEvent('serviceworker', { timeout: 20000 });
  }
  const id = sw.url().split('/')[2];
  if (!id) throw new Error(`Cannot parse extension id from ${sw.url()}`);
  return id;
}

async function openSidePanel(context: BrowserContext, extensionId: string, targetPage: Page): Promise<Page> {
  const existing = context.pages().find((p) => p.url().includes('sidepanel.html'));
  if (existing) {
    await targetPage.bringToFront();
    return existing;
  }

  await targetPage.bringToFront();

  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`, { waitUntil: 'domcontentloaded' });
  await panel.waitForSelector('#app', { timeout: 10000 });
  await targetPage.bringToFront();
  return panel;
}

async function chromiumLaunchWithExtension(userDataDir: string): Promise<BrowserContext> {
  const { chromium } = await import('@playwright/test');
  const extPath = EXTENSION_PATH.replace(/\\/g, '/');
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: false,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [
      `--disable-extensions-except=${extPath}`,
      `--load-extension=${extPath}`,
      '--no-first-run',
      '--no-default-browser-check',
    ],
  });

  if (context.serviceWorkers().length === 0) {
    await context.waitForEvent('serviceworker', { timeout: 20000 });
  }
  return context;
}

export const test = base.extend<ExtensionFixtures>({
  extensionContext: [
    async ({}, use) => {
      if (!fs.existsSync(EXTENSION_PATH)) {
        throw new Error(`Extension not built. Run npm run build first. Missing: ${EXTENSION_PATH}`);
      }

      const userDataDir = path.join(EXTENSION_PATH, '..', '..', '.playwright-profile');
      const context = await chromiumLaunchWithExtension(userDataDir);

      await use(context);
      await context.close();
    },
    { scope: 'worker' },
  ],

  extensionId: [
    async ({ extensionContext }, use) => {
      await use(await getExtensionId(extensionContext));
    },
    { scope: 'worker' },
  ],

  testPage: [
    async ({ extensionContext }, use) => {
      const page =
        extensionContext.pages().find((p) => p.url().includes('test-page.html')) ??
        (await (async () => {
          const p =
            extensionContext.pages().find((tab) => !tab.url().startsWith('chrome-extension://')) ??
            (await extensionContext.newPage());
          await p.goto(TEST_PAGE_URL, { waitUntil: 'domcontentloaded' });
          try {
            await waitForContentScript(p);
          } catch {
            await p.reload({ waitUntil: 'domcontentloaded' });
            await waitForContentScript(p);
          }
          return p;
        })());

      await use(page);
    },
    { scope: 'worker' },
  ],

  sidePanel: [
    async ({ extensionContext, extensionId, testPage }, use) => {
      const panel = await openSidePanel(extensionContext, extensionId, testPage);
      await use(panel);
    },
    { scope: 'worker' },
  ],
});

export { expect };

export async function waitForContentScript(page: Page): Promise<void> {
  await expect.poll(async () => {
    return page.evaluate(() => !!document.getElementById('pixel-perfect-root'));
  }, { timeout: 15000, intervals: [200, 500, 1000] }).toBe(true);
}

export async function waitForOverlayCanvas(page: Page): Promise<void> {
  await expect.poll(async () => {
    return isOverlayCanvasVisible(page);
  }, { timeout: 20000, intervals: [300, 500, 1000] }).toBe(true);
}

export async function isOverlayCanvasVisible(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const canvas = document.getElementById('pixel-perfect-root')
      ?.shadowRoot?.querySelector('canvas.pp-layer') as HTMLCanvasElement | null;
    if (!canvas) return false;
    return canvas.width > 0 && canvas.height > 0 && getComputedStyle(canvas).display !== 'none';
  });
}

export async function waitForOverlayCanvasHidden(page: Page): Promise<void> {
  await expect.poll(async () => {
    return !(await isOverlayCanvasVisible(page));
  }, { timeout: 10000, intervals: [200, 400, 800] }).toBe(true);
}

export async function getOverlayCanvasSize(page: Page): Promise<{ width: number; height: number }> {
  return page.evaluate(() => {
    const canvas = document.getElementById('pixel-perfect-root')
      ?.shadowRoot?.querySelector('canvas.pp-layer') as HTMLCanvasElement | null;
    return { width: canvas?.width ?? 0, height: canvas?.height ?? 0 };
  });
}

export async function uploadLayer(sidePanel: Page, testPage: Page, filename: string): Promise<void> {
  await testPage.bringToFront();
  await sidePanel.bringToFront();
  const before = await thumbCount(sidePanel);
  const filePath = path.join(FIXTURES_DIR, filename);
  await sidePanel.locator('#file-input').setInputFiles(filePath);
  await expect.poll(() => thumbCount(sidePanel), { timeout: 20000 }).toBeGreaterThan(before);
}

export async function pasteImageLayer(
  sidePanel: Page,
  testPage: Page,
  filename: string,
): Promise<void> {
  await testPage.bringToFront();
  await sidePanel.bringToFront();
  await sidePanel.locator('#app').click();

  const before = await thumbCount(sidePanel);
  const filePath = path.join(FIXTURES_DIR, filename);
  const bytes = fs.readFileSync(filePath);

  await sidePanel.evaluate(async (payload) => {
    const file = new File([Uint8Array.from(payload.bytes)], payload.name, { type: 'image/png' });
    const dt = new DataTransfer();
    dt.items.add(file);
    const event = new ClipboardEvent('paste', {
      clipboardData: dt,
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(event);
  }, { bytes: [...bytes], name: filename });

  await expect.poll(() => thumbCount(sidePanel), { timeout: 20000 }).toBeGreaterThan(before);
}

export async function thumbCount(sidePanel: Page): Promise<number> {
  return sidePanel.locator('.thumb').count();
}

export async function syncSidePanel(sidePanel: Page, page: Page): Promise<void> {
  await page.bringToFront();
  await sidePanel.bringToFront();
  await sidePanel.waitForTimeout(300);
}

export function overlayCanvas(page: Page) {
  return page.locator('#pixel-perfect-root >> canvas.pp-layer');
}

export async function getOverlayPosition(page: Page): Promise<{ left: number; top: number }> {
  return page.evaluate(() => {
    const canvas = document.getElementById('pixel-perfect-root')
      ?.shadowRoot?.querySelector('canvas.pp-layer') as HTMLCanvasElement | null;
    return {
      left: parseInt(canvas?.style.left ?? '0', 10),
      top: parseInt(canvas?.style.top ?? '0', 10),
    };
  });
}

export async function dragOverlay(page: Page, deltaX: number, deltaY: number): Promise<void> {
  const canvas = overlayCanvas(page);
  await expect(canvas).toBeVisible({ timeout: 10000 });
  const box = await canvas.boundingBox();
  if (!box) throw new Error('Canvas bounding box not found');
  const startX = box.x + Math.min(box.width / 2, 50);
  const startY = box.y + Math.min(box.height / 2, 50);
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + deltaX, startY + deltaY, { steps: 12 });
  await page.mouse.up();
}

export async function uploadMultipleLayers(
  sidePanel: Page,
  testPage: Page,
  filenames: string[],
): Promise<void> {
  await testPage.bringToFront();
  await sidePanel.bringToFront();
  const before = await thumbCount(sidePanel);
  const paths = filenames.map((f) => path.join(FIXTURES_DIR, f));
  await sidePanel.locator('#file-input').setInputFiles(paths);
  await expect.poll(() => thumbCount(sidePanel), { timeout: 25000 }).toBe(before + filenames.length);
}

export async function navigateSpa(page: Page, pathname: string): Promise<void> {
  await page.evaluate((path) => {
    history.pushState({}, '', path);
  }, pathname);
  await page.waitForTimeout(400);
}
