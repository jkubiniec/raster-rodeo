const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../dist/video-rate.js');

const u32 = number => { const bytes = Buffer.alloc(4); bytes.writeUInt32BE(number); return bytes; };
const four = text => Buffer.from(text, 'ascii');
function box(id, ...parts) {
  const body = Buffer.concat(parts);
  return Buffer.concat([u32(body.length + 8), four(id), body]);
}
function track(kind, scale, runs, version = 0) {
  const mdhd = Buffer.alloc(version === 1 ? 36 : 24);
  mdhd[0] = version; mdhd.writeUInt32BE(scale, version === 1 ? 20 : 12);
  const rows = Buffer.alloc(runs.length * 8);
  runs.forEach(([samples, ticks], i) => { rows.writeUInt32BE(samples, i * 8); rows.writeUInt32BE(ticks, i * 8 + 4); });
  const stts = box('stts', u32(0), u32(runs.length), rows);
  const media = box('mdia', box('mdhd', mdhd), box('minf', box('stbl', stts)),
    box('hdlr', Buffer.alloc(8), four(kind), Buffer.alloc(12)));
  return box('trak', media);
}
const movie = (...tracks) => new Blob([box('ftyp', four('qt  '), u32(0)), box('moov', ...tracks)]);
const detect = (blob, signal) => RodeoVideoRate.detect(blob, signal);

test('MOV and MP4 clocks preserve fractional, slow, and exact rates while capping faster sources at 24', async () => {
  for (const [scale, delta, expected] of [[24000, 1001, 24000 / 1001], [90000, 3750, 24],
    [30000, 1001, 24], [60, 1, 24], [15, 2, 7.5], [1, 2, .5], [12000, 1001, 12000 / 1001]]) {
    for (const version of [0, 1]) {
      const clip = movie(track('soun', 48000, [[3000, 1024]]), track('vide', scale, [[1009, delta]], version));
      assert.equal(await detect(clip), expected);
    }
  }
});

test('timing runs distinguish integer-clock jitter, held frames, and shortened terminal samples', async () => {
  assert.equal(await detect(movie(track('vide', 24000, [[239, 1001], [1, 98], [1, 24000]]))), 24000 / 1001);
  assert.equal(await detect(movie(track('vide', 1000, [[8, 41], [16, 42]]))), 24);
  assert.equal(await detect(movie(track('vide', 1000, [[7, 41], [17, 42]]))), 24000 / 1001);
  assert.equal(await detect(movie(track('vide', 600, [[60, 50], [10, 100]]))), 12);
});

// Emulate a sparse File. Any accidental read from payload instead of metadata
// is detected, without allocating a multi-gigabyte movie for the test.
test('a 64-bit mdat can precede a tail moov without reading a single media sample', async () => {
  const length = 2 ** 32 + 400, mdat = Buffer.concat([u32(1), four('mdat'), u32(1), u32(400)]);
  const meta = box('moov', track('vide', 600, [[200, 40]])); meta.writeUInt32BE(0);
  const reads = [];
  const file = {size: length + meta.length, slice(start, end) {
    reads.push([start, end]);
    if (start >= length) return new Blob([meta.subarray(start - length, end - length)]);
    assert.ok(end <= mdat.length, 'the detector tried to read media payload');
    return new Blob([mdat.subarray(start, end)]);
  }};
  assert.equal(await detect(file), 15);
  assert.ok(reads.every(([start, end]) => end <= mdat.length || start >= length));
});

test('long variable-rate sample tables use bounded reads', async () => {
  const runs = Array.from({length: 65000}, (_, i) => [20, i % 4 ? 1000 : 2000]);
  const clip = movie(track('vide', 15000, runs));
  let bytes = 0, largest = 0;
  const watched = {size: clip.size, slice(start, end) {
    bytes += end - start; largest = Math.max(largest, end - start); return clip.slice(start, end);
  }};
  assert.equal(await detect(watched), 15);
  assert.ok(bytes < 128 * 1024 && largest < 96 * 1024, 'expected a bounded timing sample');
});

function ebml(id, ...pieces) {
  const data = Buffer.concat(pieces);
  assert.ok(data.length < 127);
  return Buffer.concat([Buffer.from(id, 'hex'), Buffer.from([0x80 | data.length]), data]);
}
function webmTrack(type, duration) {
  return ebml('ae', ebml('23e383', u32(duration)), ebml('83', Buffer.from([type])));
}

test('WebM uses the video DefaultDuration, including streams with an unknown Segment size', async () => {
  for (const [ns, expected] of [[80000000, 12.5], [133333333, 7.5], [41708333, 24000 / 1001], [41666667, 24], [16666667, 24]]) {
    const tracks = ebml('1654ae6b', webmTrack(2, 20000000), webmTrack(1, ns));
    const clip = new Blob([ebml('1a45dfa3'), Buffer.from('1853806701ffffffffffffff', 'hex'), tracks]);
    assert.equal(await detect(clip), expected);
  }
});

test('unsupported containers, missing tables, and malformed sizes safely fall back to 24', async () => {
  const badExt = Buffer.from('000000016d6f6f76ffffffffffffffff', 'hex');
  for (const input of [null, new Blob([Uint8Array.of(0, 1, 2)]), new Blob([four('unknown content')]),
    new Blob([badExt]), movie(track('soun', 48000, [[100, 1024]])), movie(track('vide', 0, [[1, 300]])),
    movie(track('vide', 48000, [])), new Blob([box('moov', Buffer.from('000000077472616b', 'hex'))])]) {
    assert.equal(await detect(input), 24);
  }
});

test('aborting a pending metadata slice rejects immediately and prevents additional reads', async () => {
  const controller = new AbortController();
  let complete, calls = 0;
  const slow = {size: 128, slice() { calls++; return {arrayBuffer: () => new Promise(resolve => {complete = resolve;})}; }};
  const pending = detect(slow, controller.signal);
  controller.abort();
  await assert.rejects(pending, {name: 'AbortError'});
  complete(new ArrayBuffer(4));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 1);
  await assert.rejects(detect(null, controller.signal), {name: 'AbortError'});
});
