// Run on macOS with Apple Color Emoji, Chrome, and Playwright installed.
// Serve the original studio edition in a browser (see edition in comparison-views.json),
// then run: node scripts/render-comparison-detail.cjs concert /tmp/plates http://localhost:8000
// Feed the resulting images to compose-comparison.py with the same work directory.
'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const views = require('./comparison-views.json');

async function capture(page, study, studioUrl) {
  const url = new URL(studioUrl);
  url.searchParams.set('study', study);
  await page.goto(url.toString());
  await page.locator('#sequence-video:enabled').waitFor();
  await page.evaluate(() => {
    const recording = window.comparisonRecording = { frames: [] };
    const frame = document.createElement('canvas');
    frame.width = frame.height = 16;
    // The normal studio tasks still seek every source frame and run the original
    // tracking/auction. Intercept the last draw before rasterization.
    window.RodeoEmojiFilm = { ...RodeoEmojiFilm, create(options) {
      recording.meta = {
        width: options.sourceWidth, height: options.sourceHeight, paper: options.paper,
        entries: options.entries.map(({ id, name, apple }) => ({ id, name, apple }))
      };
      return {
        async render(order, glyphs, poses) {
          const result = new Uint16Array(order.length * 5);
          for (let i = 0; i < order.length; i++) {
            const id = order[i], k = 4 * id, j = i * 5;
            result[j] = Math.max(0, Math.min(65535, Math.round((poses[k] + 32) * 64)));
            result[j + 1] = Math.max(0, Math.min(65535, Math.round((poses[k + 1] + 32) * 64)));
            result[j + 2] = Math.max(0, Math.min(65535, Math.round(poses[k + 2] * 64)));
            result[j + 3] = Math.round(((poses[k + 3] % 360 + 360) % 360) * 100);
            result[j + 4] = glyphs[id];
          }
          recording.next = result;
          return frame;
        },
        close() {}
      };
    }};
    window.RodeoMp4 = { ...RodeoMp4, async create() {
      return {
        async addFrame() { recording.frames.push(recording.next); },
        async finish() { recording.done = true; return new Blob([], { type: 'video/mp4' }); },
        cancel() {}
      };
    }};
  });
  await page.locator('#sequence-video').click();
  await page.waitForFunction(() => window.comparisonRecording.done, null, { timeout: 600000 });
}

async function enlarge(page, work, study, view) {
  const directory = path.join(work, study + '-detail');
  await fs.mkdir(directory, { recursive: true });
  await page.evaluate(view => {
    const { frames, meta } = window.comparisonRecording;
    if (frames.length !== view.locations.length) throw Error('Camera and film frame counts differ.');
    const [w, h] = view.size;
    const scale = Math.min(w / meta.width, h / meta.height);
    const offsetX = (w - meta.width * scale) / 2, offsetY = (h - meta.height * scale) / 2;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = w;
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.imageSmoothingQuality = 'high';
    const tiles = new Map();
    window.comparisonDetail = index => {
      const poses = frames[index], [left, top] = view.locations[index];
      const x0 = (left - offsetX) / scale, y0 = (top - offsetY) / scale;
      const side = view.side / scale, zoom = w / side;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = meta.paper;
      ctx.fillRect(0, 0, w, w);
      for (let i = 0; i < poses.length; i += 5) {
        const x = poses[i] / 64 - 32, y = poses[i + 1] / 64 - 32, d = poses[i + 2] / 64;
        const radius = d * Math.SQRT1_2;
        if (!d || x + radius < x0 || x - radius > x0 + side ||
            y + radius < y0 || y - radius > y0 + side) continue;
        const id = poses[i + 4];
        if (!tiles.has(id)) {
          const original = PlateAppleEmoji.raster(meta.entries[id]);
          if (!original) throw Error('Missing Apple glyph ' + meta.entries[id].id);
          const tile = document.createElement('canvas');
          tile.width = original.width;
          tile.height = original.height;
          tile.getContext('2d').drawImage(original, 0, 0);
          tiles.set(id, tile);
        }
        const angle = poses[i + 3] * Math.PI / 18000;
        const cs = Math.cos(angle) * d * zoom, sn = Math.sin(angle) * d * zoom;
        ctx.setTransform(cs, sn, -sn, cs, (x - x0) * zoom, (y - y0) * zoom);
        ctx.drawImage(tiles.get(id), -.5, -.5, 1, 1);
      }
      return canvas.toDataURL('image/png').split(',')[1];
    };
  }, view);
  for (let i = 0; i < view.locations.length; i++) {
    const data = await page.evaluate(i => window.comparisonDetail(i), i);
    const name = 'f' + String(i).padStart(3, '0') + '.png';
    await fs.writeFile(path.join(directory, name), Buffer.from(data, 'base64'));
  }
}

(async () => {
  const [study, work, url] = process.argv.slice(2);
  if (!views[study] || !work || !url) throw Error('Usage: render-comparison-detail.cjs STUDY WORK_DIRECTORY STUDIO_URL');
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    page.setDefaultTimeout(240000);
    await capture(page, study, url);
    await enlarge(page, work, study, views[study]);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
