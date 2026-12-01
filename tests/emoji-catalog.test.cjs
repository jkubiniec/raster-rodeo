const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../dist/assets/emoji');
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'index.json'), 'utf8'));
const byId = new Map(catalog.entries.map(entry => [entry.id, entry]));
const chunks = new Map();
function art(entry) {
  assert.match(entry.chunk, /^art\/\d\d\.json$/);
  if (!chunks.has(entry.chunk)) chunks.set(entry.chunk, JSON.parse(fs.readFileSync(path.join(root, entry.chunk), 'utf8')));
  return chunks.get(entry.chunk)[entry.id];
}

test('all canonical Unicode 18.0 drawings are bundled, including sequences and components', () => {
  assert.equal(catalog.version, '18.0');
  assert.equal(byId.size, 3972);
  assert.equal(catalog.entries.length, byId.size);
  assert.equal(catalog.entries.filter(e => e.group === 'Component').length, 9);
  assert.equal(catalog.entries.filter(e => e.source === 'twemoji').length, 3953);
  assert.equal(catalog.entries.filter(e => e.source === 'noto').length, 19);
  for (const key of ['1f3ff', '1f9b0', '1f1ef-1f1f5', '1f3f4-e0067-e0062-e0077-e006c-e0073-e007f',
    '1f469-1f3fd-200d-1f4bb', '1f1e8-1f1f6', '23-fe0f-20e3', '1faf9-1f3ff', '1f6d9', '1facc']) {
    assert.ok(byId.has(key), key);
  }
  assert.equal(byId.get('1f6d9').name, 'lighthouse');
  assert.match(catalog.attribution, /CC BY 4\.0/);
  assert.match(catalog.attribution, /Apache 2\.0/);
  const notice = fs.readFileSync(path.join(root, 'NOTICE.txt'), 'utf8');
  for (const part of ['Creative Commons', 'Apache License', 'UNICODE LICENSE']) assert.ok(notice.includes(part), part);
});

test('vector chunks have only local graphics and independently resolvable references', () => {
  const allIds = new Set();
  for (const entry of catalog.entries) {
    assert.match(entry.id, /^[0-9a-f]+(?:-[0-9a-f]+)*$/);
    const inner = art(entry);
    assert.match(inner, /<(?:path|circle|ellipse|rect|polygon)\b/);
    assert.doesNotMatch(inner, /<(?:image|text|script|foreignObject|style)\b|(?:https?:|data:|javascript:|\bon\w+=)/i);
    const ids = Array.from(inner.matchAll(/\bid="([^"]+)"/g), m => m[1]);
    const localIds = new Set(ids);
    assert.equal(localIds.size, ids.length);
    for (const id of ids) {
      assert.ok(!allIds.has(id), id);
      allIds.add(id);
    }
    for (const match of inner.matchAll(/(?:url\(#([^)]*)\)|href="#([^"]+)")/g)) {
      assert.ok(localIds.has(match[1] || match[2]), entry.id);
    }
    assert.ok(entry.coverage > 0 && entry.coverage <= 1, entry.id);
    assert.ok(entry.rgb.length === 3 && entry.rgb.every(n => Number.isInteger(n) && n >= 0 && n <= 255));
  }
  assert.equal([...chunks.values()].reduce((count, page) => count + Object.keys(page).length, 0), byId.size);
});

test('area-weighted colors describe the rendered paint and preserve coverage', () => {
  const red = byId.get('1f534'), blue = byId.get('1f535'), black = byId.get('26ab'), white = byId.get('26aa');
  assert.ok(red.rgb[0] > red.rgb[1] + 90 && red.rgb[0] > red.rgb[2] + 90);
  assert.ok(blue.rgb[2] > blue.rgb[0] + 80);
  assert.ok(Math.max(...black.rgb) < 90);
  assert.ok(Math.min(...white.rgb) > 190);
  assert.ok(red.coverage > .6 && red.coverage < .83);
  assert.ok(Math.abs(red.coverage - blue.coverage) < .01);
});
