// Draw a gallery figure from a studio SVG export with Playwright and Chrome.
// node scripts/make-print-figure.cjs print.svg figure.jpg centerX centerY width
// The center coordinates are fractions of the page. Width is a fraction of its width.
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');

async function main() {
  const [source, destination, ...coordinates] = process.argv.slice(2);
  const [centerX, centerY, fraction] = coordinates.map(Number);
  if (!source || !destination || coordinates.length !== 3 ||
      ![centerX, centerY, fraction].every(value => Number.isFinite(value) && value > 0 && value <= 1)) {
    throw new Error('Expected print.svg figure.jpg centerX centerY width; use normalized coordinates.');
  }
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage();
    // Serve the two local inputs at a private origin in this browser context.
    await page.route('https://figure.invalid/**', route => {
      const resource = new URL(route.request().url()).pathname;
      if (resource === '/print.svg') return route.fulfill({ path: source, contentType: 'image/svg+xml' });
      if (resource === '/gif-encode.js') {
        return route.fulfill({ path: path.resolve(__dirname, '../dist/gif-encode.js'), contentType: 'text/javascript' });
      }
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Print figure</title>' });
    });
    await page.goto('https://figure.invalid/');
    await page.addScriptTag({ url: '/gif-encode.js' });
    const encoded = await page.evaluate(async ({ centerX, centerY, fraction }) => {
      const svg = await (await fetch('/print.svg')).text();
      const sheet = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
      const { x, y, width, height } = sheet.viewBox.baseVal;
      const side = width * fraction;
      const left = x + width * centerX - side / 2;
      const top = y + height * centerY - side / 2;
      if (!(side > 0 && left >= x && top >= y && left + side <= x + width && top + side <= y + height)) {
        throw new Error('The square must fit inside the SVG viewBox.');
      }

      const size = 1280;
      const overviewHeight = Math.round(size * height / width);
      const paper = sheet.querySelector('[data-paper]')?.getAttribute('fill') || '#fff';
      const overview = await RodeoGif.rasterize(sheet, size, overviewHeight, paper);
      sheet.setAttribute('viewBox', [left, top, side, side].join(' '));
      const detail = await RodeoGif.rasterize(sheet, size, size, paper);

      const band = 86;
      const gutter = 12;
      const figure = document.createElement('canvas');
      figure.width = size + 2 * gutter;
      figure.height = band * 2 + overviewHeight + size + gutter;
      const ctx = figure.getContext('2d');
      ctx.fillStyle = '#faf9f5';
      ctx.fillRect(0, 0, figure.width, figure.height);
      ctx.textBaseline = 'middle';
      function heading(panel, title, y, magnification = '') {
        ctx.font = 'bold 42px Helvetica, Arial, sans-serif';
        const tagWidth = Math.ceil(ctx.measureText(panel).width) + 26;
        ctx.fillStyle = '#171819';
        ctx.fillRect(gutter, y + 13, tagWidth, 58);
        ctx.fillStyle = 'white';
        ctx.fillText(panel, gutter + 13, y + 44);
        ctx.fillStyle = '#171819';
        ctx.fillText(title, gutter + tagWidth + 18, y + 44);
        if (magnification) {
          ctx.textAlign = 'right';
          ctx.font = '40px Helvetica, Arial, sans-serif';
          ctx.fillText(magnification, figure.width - gutter - 4, y + 44);
          ctx.textAlign = 'left';
        }
      }
      heading('B', 'Emoji print', 0);
      ctx.drawImage(overview, gutter, band);
      const pixelScale = size / width;
      const roiX = gutter + (left - x) * pixelScale;
      const roiY = band + (top - y) * overviewHeight / height;
      const roiSize = side * pixelScale;
      ctx.lineJoin = 'miter';
      ctx.strokeStyle = '#171819';
      ctx.lineWidth = 13;
      ctx.strokeRect(roiX, roiY, roiSize, roiSize);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 5;
      ctx.strokeRect(roiX, roiY, roiSize, roiSize);

      // Put the key outside the crop, leaving the enlarged pixels unobscured.
      ctx.font = 'bold 42px Helvetica, Arial, sans-serif';
      const keyWidth = Math.ceil(ctx.measureText('B1').width) + 22;
      const keyY = roiY - band >= 62 ? roiY - 60 : roiY + roiSize + 3;
      ctx.fillStyle = '#171819';
      ctx.fillRect(roiX - 5, keyY, keyWidth, 57);
      ctx.fillStyle = '#fff';
      ctx.fillText('B1', roiX + 6, keyY + 30);

      const dividerY = band + overviewHeight;
      heading('B1', 'Enlarged detail', dividerY, (size / roiSize).toFixed(1) + '×');
      ctx.drawImage(detail, gutter, dividerY + band);
      return figure.toDataURL('image/jpeg', 0.95).split(',')[1];
    }, { centerX, centerY, fraction });
    await fs.writeFile(destination, Buffer.from(encoded, 'base64'));
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
