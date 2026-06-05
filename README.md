# Pixel Perfect

Chrome extension for overlaying design mockups on any webpage for pixel-perfect comparison.

## Features

- Multiple image layers with thumbnail switching
- Per-layer opacity (default 0.5), scale (default 1), X/Y position (centered by default)
- Drag-and-drop positioning on the page
- Keyboard nudge: arrow keys (1px), Shift+arrows (10px), H to toggle overlay
- Lock layer, fit to width, reset position
- Click-through mode
- Export/import layer sets as JSON
- Per-URL persistence between sessions

## Development

```bash
npm install
npm run dev
```

Load the extension from `.output/chrome-mv3` in `chrome://extensions` (Developer mode → Load unpacked).

## Usage

1. Click the extension icon to open the Side Panel
2. Add layers with the **+** button
3. Click a thumbnail to activate a layer
4. Drag the overlay on the page or use controls in the panel
