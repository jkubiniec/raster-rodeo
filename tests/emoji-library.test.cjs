const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../dist/emoji-library.js'), 'utf8');

function library(hasAppleFont, supportedIds = []) {
  const entries = ['new', 'face', 'flag'].map(id => ({id, name:id, chunk:'vector.json', rgb:[1,2,3]}));
  const index = {entries, version:'18.0', attribution:'Vector credits'};
  const requests = [];
  const context = {setTimeout, performance, PlateAppleEmoji:{
    available:() => hasAppleFont,
    prepare:async items => items.map(entry => supportedIds.includes(entry.id)
      ? {...entry, apple:true, rgb:[65,76,87]} : {...entry, apple:false}),
    artwork:entry => 'Apple ' + entry.id
  }, fetch:async path => {
    requests.push(path);
    return {ok:true, text:async () => 'Vector notices\nUnicode data license\nUnicode terms',
      json:async () => path.endsWith('index.json') ? index : {new:'Vector new',face:'Vector face',flag:'Vector flag'}};
  }};
  vm.runInNewContext(source, context);
  return {api:context.PlateEmojiLibrary, requests};
}

test('Apple matches use measured native colors and exclude unsupported entries while retaining reference previews', async () => {
  const {api, requests} = library(true, ['face', 'flag']);
  const [palette, same] = await Promise.all([api.catalog(), api.catalog()]);
  assert.equal(same, palette);
  assert.equal(palette.apple, true);
  assert.equal(palette.entries.length, 3);
  assert.deepEqual(Array.from(palette.printEntries, e => e.id), ['face','flag']);
  assert.deepEqual(palette.printEntries[0].rgb, [65,76,87]);
  const printed = await api.artwork(palette.printEntries);
  assert.equal(printed.get('face'), 'Apple face');
  assert.deepEqual(requests, ['assets/emoji/index.json']);
  const browserPage = await api.artwork(palette.entries);
  assert.equal(browserPage.get('new'), 'Vector new');
  const notices = await api.notices(palette);
  assert.match(notices, /Apple Color Emoji/);
  assert.match(notices, /Unicode terms/);
  assert.doesNotMatch(notices, /Vector notices/);
});

test('devices with no usable Apple glyphs can print the complete bundled vector catalog', async () => {
  for (const reportedApple of [true, false]) {
    const {api} = library(reportedApple);
    const palette = await api.catalog();
    assert.equal(palette.apple, false);
    assert.equal(palette.printEntries.length, 3);
    const printed = await api.artwork(palette.printEntries);
    assert.equal(printed.get('face'), 'Vector face');
    assert.match(await api.notices(palette), /Vector notices/);
  }
});
