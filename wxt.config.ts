import { defineConfig } from 'wxt';
import { resolve } from 'node:path';

export default defineConfig({
  alias: {
    '@': resolve(__dirname, '.'),
  },
  manifest: {
    name: 'Pixel Perfect',
    description: 'Overlay design mockups on any webpage for pixel-perfect comparison',
    permissions: ['storage', 'activeTab', 'sidePanel', 'tabs', 'scripting'],
    host_permissions: ['<all_urls>'],
    side_panel: {
      default_path: 'sidepanel.html',
    },
    action: {
      default_title: 'Open Pixel Perfect',
    },
    icons: {
      16: 'icons/16.png',
      48: 'icons/48.png',
      128: 'icons/128.png',
    },
  },
});
