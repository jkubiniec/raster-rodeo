// Rebuild-only dependency installed in the generator's external source cache.
const fs = require('node:fs');
const path = require('node:path');
const { Resvg } = require(path.resolve(process.argv[2], 'node_modules/@resvg/resvg-js'));
const destination = process.argv[3];
const manifest = JSON.parse(fs.readFileSync(process.argv[4], 'utf8'));
const side = 64;
const render = inner => new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="' + side +
  '" height="' + side + '" viewBox="0 0 36 36">' + inner + '</svg>',
  { font: { loadSystemFonts: false } }).render().pixels;
const probe = render('<rect width="36" height="36" fill="red" opacity="0.5"/>');
const premultiplied = Math.abs(probe[0] - probe[3]) < 2;
let lastChunk, art;
for (const entry of manifest.entries) {
  if (entry.chunk !== lastChunk) {
    art = JSON.parse(fs.readFileSync(path.join(destination, entry.chunk), 'utf8'));
    lastChunk = entry.chunk;
  }
  const pixels = render(art[entry.id]);
  let alpha = 0, red = 0, green = 0, blue = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const a = pixels[i + 3];
    const weight = premultiplied ? 255 : a;
    alpha += a;
    red += pixels[i] * weight;
    green += pixels[i + 1] * weight;
    blue += pixels[i + 2] * weight;
  }
  if (!alpha) throw Error('Empty artwork for ' + entry.id);
  entry.rgb = [red, green, blue].map(sum => Math.min(255, Math.round(sum / alpha)));
  entry.coverage = Number((alpha / (255 * side * side)).toFixed(5));
}
const output = path.join(destination, 'index.json');
fs.writeFileSync(output + '.tmp', JSON.stringify(manifest) + '\n');
fs.renameSync(output + '.tmp', output);
