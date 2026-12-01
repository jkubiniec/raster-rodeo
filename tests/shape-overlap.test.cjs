const test = require('node:test');
const assert = require('node:assert/strict');
require('../dist/geometry.js');

const width = 192;
const height = 144;
const input = { width, height, tones: Uint8Array.from({ length: width * height }, (_, i) =>
  Math.round(36 + 211 * (i % width) / (width - 1))) };

function plate(options = {}, image = input) {
  return PlateGeometry.analyze(image, 17, { shapeTeams: true, markCoverages: [0.3, 0.7], ...options });
}

function uses(svg) {
  return [...svg.matchAll(/<use href="#plate-mark-(\d+)" transform="translate\(([-.\d]+) ([-.\d]+)\) scale\(([.\d]+)\)"\/>/g)]
    .map(([, slot, x, y, size]) => ({ slot: Number(slot), x: Number(x), y: Number(y), size: Number(size) }));
}

function overprints(svg) {
  return [...svg.matchAll(/<g data-overprint="true" data-from-region="(\d+)" data-into-region="(\d+)" transform="translate\(([-.\d]+) ([-.\d]+)\)">(.*?)<\/g>/g)]
    .map(([, origin, destination, dx, dy, glyph]) => ({ origin: +origin, destination: +destination, dx: +dx, dy: +dy, glyph }));
}

function ownersFor(analysis) { return analysis.regions.map(({ id }) => id % analysis.solos.length); }

test('winning shape teams retain their own motifs across the full tonal range', () => {
  const a = plate({ markCoverages: [0.8, 0.1, 0.45] });
  const owners = ownersFor(a);
  const proof = PlateGeometry.render(a, owners);
  assert.equal(proof.solos.length, 3);
  for (const [slot, solo] of proof.solos.entries()) {
    const stamps = uses(solo);
    assert.equal(stamps.length, a.marks.length);
    assert.ok(stamps.every(stamp => stamp.slot === slot));
    assert.ok(new Set(stamps.map(stamp => stamp.size)).size > 8);
  }
  for (const [id, svg] of proof.regions.entries()) {
    assert.deepEqual(new Set(uses(svg).map(stamp => stamp.slot)), new Set([owners[id]]));
    assert.equal(overprints(svg).length, 0);
  }
  const keyed = plate({ markCoverages: [], markKeys: ['key', 'leaf', 'shell'] });
  assert.equal(keyed.solos.length, 3);
});

test('optional screens precede the team slots, with an individual full solo for every participant', () => {
  const a = plate({ includeScreens: true });
  const proof = PlateGeometry.render(a, ownersFor(a));
  assert.equal(proof.solos.length, 5);
  assert.ok(proof.solos.slice(0, 3).every(solo => solo.startsWith('<path ')));
  assert.deepEqual(proof.solos.slice(3).map(solo => [...new Set(uses(solo).map(stamp => stamp.slot))]), [[0], [1]]);
  for (const [id, region] of proof.regions.entries()) {
    if (id % 5 < 3) assert.ok(region.startsWith('<path '));
    else assert.deepEqual([...new Set(uses(region).map(stamp => stamp.slot))], [id % 5 - 3]);
  }
  const fullyInked = { ...input, tones: new Uint8Array(width * height).fill(255) };
  const maxSize = uses(plate({ markScale: 7 }, fullyInked).solos[0])[0].size;
  const baseSize = uses(plate({ markScale: 1 }, fullyInked).solos[0])[0].size;
  assert.ok(Math.abs(maxSize - 3 * baseSize) < 0.001);
  const legacy = PlateGeometry.analyze(fullyInked, 17, { markScale: 7 });
  assert.ok(maxSize > 3 * uses(legacy.solos[3])[0].size);
});

test('overlap adds intersecting offset impressions belonging to the incoming winner', () => {
  const levels = [0, 0.25, 0.6, 1].map(tileOverlap => {
    const a = plate({ tileOverlap });
    const owners = ownersFor(a);
    const proof = PlateGeometry.render(a, owners);
    return { a, owners, proof, extra: proof.regions.map(overprints) };
  });
  const counts = levels.map(({ extra }) => extra.flat().length);
  assert.equal(counts[0], 0);
  assert.ok(counts.every((n, i) => i === 0 || n > counts[i - 1]));
  const baseline = levels[0].proof;
  const { a, owners, proof, extra } = levels.at(-1);
  assert.deepEqual(proof.solos, baseline.solos);
  const resident = baseline.regions.map(svg => new Set(uses(svg).map(({ x, y, size }) => [x, y, size].join('/'))));
  for (const [id, strokes] of extra.entries()) {
    for (const { origin, destination, dx, dy, glyph } of strokes) {
      assert.equal(origin, id);
      assert.notEqual(owners[origin], owners[destination]);
      assert.ok(a.regions[origin].neighbors.includes(destination));
      const [incoming] = uses(glyph);
      assert.equal(incoming.slot, owners[origin]);
      // The resident and incoming shapes share a site. The offset gives two
      // different, intersecting silhouettes for unit-diameter circular marks.
      assert.ok(resident[destination].has([incoming.x, incoming.y, incoming.size].join('/')));
      const offset = Math.hypot(dx, dy);
      assert.ok(offset > 0 && offset < incoming.size * 0.5);
    }
  }
  const same = PlateGeometry.render(a, owners.map(() => 0));
  assert.ok(same.regions.every(svg => !svg.includes('data-overprint')));
  const partial = owners.map((owner, i) => i % 3 ? owner : -1);
  for (const [id, svg] of PlateGeometry.render(a, partial).regions.entries()) {
    if (partial[id] < 0) assert.equal(svg, '');
    for (const { origin, destination } of overprints(svg)) {
      assert.ok(partial[origin] >= 0 && partial[destination] >= 0);
    }
  }
});

test('empty paper and protected white space receive no added impressions', () => {
  const empty = plate({ tileOverlap: 1 }, { ...input, tones: new Uint8Array(width * height) });
  assert.deepEqual(PlateGeometry.render(empty, []), { solos: ['', ''], regions: [] });
  const leftInk = plate({ tileOverlap: 1 }, { ...input,
    tones: Uint8Array.from({ length: width * height }, (_, i) => i % width < width / 2 ? 200 : 0) });
  const extras = PlateGeometry.render(leftInk, ownersFor(leftInk)).regions.flatMap(overprints);
  assert.ok(extras.length > 0);
  assert.ok(extras.every(({ dx, glyph }) => uses(glyph)[0].x + dx < width / 2 + 1));
});
