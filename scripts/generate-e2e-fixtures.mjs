import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = join(__dirname, '../tests/e2e/fixtures');
mkdirSync(outDir, { recursive: true });

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const t = Buffer.from(type);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}

function createPng(width, height, fillFn) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;

  const raw = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    const row = y * (1 + width * 3);
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const i = row + 1 + x * 3;
      const [r, g, b] = fillFn(x, y, width, height);
      raw[i] = r;
      raw[i + 1] = g;
      raw[i + 2] = b;
    }
  }

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

writeFileSync(
  join(outDir, 'mockup-red.png'),
  createPng(400, 300, () => [220, 60, 60]),
);
writeFileSync(
  join(outDir, 'mockup-blue.png'),
  createPng(400, 300, (x, y, w) => [60, 100, x < w / 2 ? 220 : 180]),
);
writeFileSync(join(outDir, 'not-an-image.txt'), 'not an image');
writeFileSync(join(outDir, 'invalid-import.json'), '{ not valid json');
writeFileSync(join(outDir, 'test-page-b.html'), `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Pixel Perfect E2E — Page B</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; background: #e8e8ff; }
    main { padding: 40px; }
    h1 { color: #222; }
  </style>
</head>
<body>
  <main>
    <h1>Test Page B</h1>
    <p id="marker">e2e-page-b</p>
  </main>
</body>
</html>
`);
writeFileSync(join(outDir, 'test-page.html'), `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Pixel Perfect E2E</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; background: #f0f0f0; }
    main { padding: 40px; max-width: 800px; }
    h1 { color: #333; }
    .box { width: 200px; height: 100px; background: #ccc; margin: 20px 0; }
  </style>
</head>
<body>
  <main>
    <h1>Pixel Perfect Test Page</h1>
    <p id="marker">e2e-fixture</p>
    <div class="box">Reference block</div>
  </main>
</body>
</html>
`);
console.log('E2E fixtures generated in tests/e2e/fixtures');
