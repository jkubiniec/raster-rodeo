const test = require('node:test');
const assert = require('node:assert/strict');
require('../dist/geometry.js');
require('../dist/auction.js');

function gradient() {
  const width = 88, height = 64;
  const tones = Uint8Array.from({ length: width * height }, (_, i) =>
    Math.round(255 * (i % width) / (width - 1)));
  return PlateGeometry.analyze({ width, height, tones }, 17);
}

function flatPlate(value, options = {}) {
  const width = 16, height = 16;
  return PlateGeometry.analyze({ width, height, tones: new Uint8Array(width * height).fill(value) }, 17, options);
}

function stampScales(proof) {
  return Array.from(proof.matchAll(/<use href="#plate-mark-\d+" transform="translate\([-.\d]+ [-.\d]+\) scale\(([.\d]+)\)"\/>/g),
    match => Number(match[1]));
}

test('large four-family matches replay every bidder and printable region exactly', () => {
  const analysis = gradient();
  const match = PlateAuction.run(analysis.regions, 10000, 17);
  assert.deepEqual(PlateAuction.run(analysis.regions, 10000, 17), match);
  assert.equal(match.summary.bids, 10000 * analysis.regions.length);
  assert.equal(new Set(match.moves.map(move => move.region)).size, analysis.regions.length);
  assert.deepEqual(new Set(match.owners), new Set([0, 1, 2, 3]));
  for (const move of match.moves) {
    assert.notEqual(move.agent, move.runnerUp);
    assert.ok(move.bid >= move.runnerUpBid);
    assert.equal(move.leaders.length, 4);
  }
  const { solos, regions } = PlateGeometry.render(analysis, match.owners);
  assert.equal(new Set(solos).size, 4);
  assert.match(solos[0], /C/);
  assert.ok(!solos[1].includes('C') && solos[1].includes('<path'));
  assert.ok(solos[2].split('L').length > solos[1].split('L').length);
  assert.equal(stampScales(solos[3]).length, analysis.marks.length);
  assert.equal(regions.length, match.moves.length);
  for (const move of match.moves) {
    const markup = regions[move.region];
    assert.ok(markup.startsWith(move.family === 3 ? '<use ' : '<path '));
    if (move.family === 3) {
      const expected = analysis.marks.filter(mark => mark.source === move.region);
      assert.equal(stampScales(markup).length, expected.length);
    }
  }
});

test('stamp width is uniform in both axes and source area follows local darkness', () => {
  const pitch = 1.05;
  // An upright triangle spanning a unit by half a unit has area 1/4.
  const sourceArea = 0.25;
  let previousWidth = 0;
  for (const byte of [32, 64, 128, 255]) {
    const plate = flatPlate(byte);
    const scales = stampScales(plate.solos[3]);
    assert.equal(scales.length, plate.marks.length);
    assert.equal(new Set(scales).size, 1);
    const width = scales[0];
    assert.ok(width > previousWidth);
    assert.ok(Math.abs(width - pitch * Math.sqrt(byte / 255)) < 0.0001);
    const printedArea = sourceArea * width ** 2;
    assert.ok(Math.abs(printedArea - sourceArea * pitch ** 2 * byte / 255) < 0.0001);
    previousWidth = width;
  }
});

test('a tonal set switches from its first motif to its last while scale stays continuous', () => {
  const markCoverages = [0.15, 0.33, 0.6, 0.86];
  for (const [value, slot] of [[1, 0], [63, 0], [64, 1], [127, 1], [128, 2], [191, 2], [192, 3], [255, 3]]) {
    const scaled = flatPlate(value, { markCoverages });
    const ids = [...scaled.solos[3].matchAll(/href="#plate-mark-(\d+)"/g)].map(match => Number(match[1]));
    assert.equal(ids.length, scaled.marks.length);
    assert.deepEqual(new Set(ids), new Set([slot]));
    assert.deepEqual(stampScales(scaled.solos[3]), stampScales(flatPlate(value).solos[3]));
  }
  assert.match(flatPlate(255, { markCoverages: [] }).solos[3], /href="#plate-mark-0"/);
  assert.deepEqual(flatPlate(0, { markCoverages }).solos, ['', '', '', '']);
});

test('mark size and coverage clamp, with scale independent of source density', () => {
  const sizeAt = options => stampScales(flatPlate(255, options).solos[3])[0];
  assert.equal(sizeAt({ markScale: -3 }), 1.05 * 0.5);
  assert.equal(sizeAt({ markScale: 7 }), 1.575);
  assert.equal(sizeAt({ markScale: NaN }), sizeAt({}));
  assert.equal(sizeAt({ markCoverage: 0.15 }), sizeAt({ markCoverage: 0.95 }));
  const board = gradient().regions;
  const bids = options => PlateAuction.run(board, 3000, 17, options);
  const light = bids({ markCoverage: 0, markScale: 0.5 });
  const dense = bids({ markCoverage: 1, markScale: 1.5 });
  assert.deepEqual(bids({ markCoverage: -2, markScale: -1 }), light);
  assert.deepEqual(bids({ markCoverage: 8, markScale: 4 }), dense);
  assert.notDeepEqual(light.owners, dense.owners);
});

test('four-agent matches cover the full roster and three-agent matches remain playable', () => {
  const board = gradient().regions;
  for (const population of [4, 3000]) {
    const match = PlateAuction.run(board, population, 17);
    assert.deepEqual(new Set(match.owners), new Set([0, 1, 2, 3]));
    assert.equal(match.summary.bids, population * board.length);
  }
  assert.deepEqual(new Set(PlateAuction.run(board, 3, 17).owners), new Set([0, 1, 2]));
});

test('swapping light and dark motifs changes the bidding strategy', () => {
  const board = gradient().regions;
  const bidders = coverages => PlateAuction.run(board, 3000, 17, {markCoverages:coverages});
  assert.notDeepEqual(bidders([.16,.9]).moves, bidders([.9,.16]).moves);
});

test('white paper contributes no marks or empty auctions', () => {
  const analysis = PlateGeometry.analyze({width:16, height:160, tones:new Uint8Array(2560)}, 17);
  assert.equal(analysis.regions.length, 0);
  assert.deepEqual(PlateGeometry.render(analysis, []), {solos:['','','',''],regions:[]});
});
