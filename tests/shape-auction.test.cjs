const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../dist/auction.js');

const options = {
  shapeTeams: true, markKeys: ['Swallow', 'Oak leaf', 'House key'], markCoverages: [0.2254, 0.4507, 0.2525]
};

function board(size, flat = false) {
  const regions = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const id = regions.length;
      const nx = x / (size - 1), ny = y / (size - 1);
      const neighbors = [];
      if (x > 0) neighbors.push(id - 1);
      if (x < size - 1) neighbors.push(id + 1);
      if (y > 0) neighbors.push(id - size);
      if (y < size - 1) neighbors.push(id + size);
      regions.push({ id, x, y, neighbors, tone: flat ? 0.5 : nx, edge: flat ? 0 : ny, contrast: flat ? 0 : nx * ny });
    }
  }
  return regions;
}

test('each selected shape competes as its own team at every population', () => {
  const regions = board(13);
  for (const population of [3, 3000, 10000]) {
    const { moves, owners, summary } = PlateAuction.run(regions, population, 17, options);
    assert.equal(summary.bids, population * regions.length);
    assert.equal(summary.teamAgents.reduce((sum, count) => sum + count, 0), population);
    assert.ok(Math.max(...summary.teamAgents) - Math.min(...summary.teamAgents) <= 1);
    assert.deepEqual(new Set(owners), new Set([0, 1, 2]));
    assert.equal(summary.familyPoints.length, 3);
    const purses = new Array(population).fill(summary.initialCredits);
    const scores = [0, 0, 0];
    for (const [round, move] of moves.entries()) {
      assert.equal(move.family, owners[move.region]);
      assert.notEqual(move.agent, move.runnerUp);
      assert.ok(move.bid >= move.runnerUpBid && move.runnerUpBid > 0);
      purses[move.agent] -= move.bid;
      assert.ok(purses[move.agent] >= regions.length - 1 - round);
      scores[move.family] += move.points;
      assert.deepEqual(move.leaders, scores);
    }
    assert.deepEqual(summary.familyPoints, scores);
  }
});

test('replay follows stable shape identities when input regions and selection slots are reordered', () => {
  const regions = board(9);
  const first = PlateAuction.run(regions, 3000, 'edition', options);
  assert.deepEqual(PlateAuction.run([...regions].reverse(), 3000, 'edition', options), first);
  const reorder = [2, 0, 1];
  const config = {...options,
    markCoverages: reorder.map(i => options.markCoverages[i]), markKeys: reorder.map(i => options.markKeys[i])};
  const second = PlateAuction.run(regions, 3000, 'edition', config);
  for (const [i, move] of first.moves.entries()) {
    assert.equal(second.moves[i].agent, move.agent);
    assert.equal(second.moves[i].bid, move.bid);
    assert.equal(reorder[second.moves[i].family], move.family);
  }
  assert.notDeepEqual(PlateAuction.run(regions, 3000, 'another edition', options).owners, first.owners);
});

test('similar marks vie for the same flat tone and optional screen teams can win alongside them', () => {
  const config = {...options, markCoverages: [0.3, 0.3, 0.3]};
  const flat = PlateAuction.run(board(15, true), 3000, 17, config);
  for (const i of [0, 1, 2]) assert.ok(flat.owners.filter(n => n === i).length > 15);
  const combined = PlateAuction.run(board(17), 3000, 17, {...config, includeScreens: true});
  assert.equal(combined.summary.teamAgents.length, 6);
  assert.deepEqual(new Set(combined.owners), new Set([0, 1, 2, 3, 4, 5]));
  assert.equal(combined.moves.at(-1).leaders.length, 6);
});

test('coverage and impression scale affect real bids through the 300% limit', () => {
  const regions = board(12);
  const config = {...options, markCoverages: [0.08, 0.12, 0.2]};
  const match = (markScale, configOverride = {}) => PlateAuction.run(regions, 3000, 17, {...config, markScale, ...configOverride});
  assert.notDeepEqual(match(1.5).moves, match(3).moves);
  assert.notDeepEqual(match(1).moves, match(1, {markCoverages:[0.8, 0.12, 0.2]}).moves);
  assert.deepEqual(match(3), match(9));
  assert.deepEqual(match(0.5), match(-2));
});

test('solo play, blank paper and insufficient rosters have explicit outcomes', () => {
  const config = {shapeTeams:true, markKeys:['Cut'], markCoverages:[0.4]};
  const solo = PlateAuction.run(board(4), 1, 17, config);
  assert.deepEqual(solo.summary.teamAgents, [1]);
  assert.equal(solo.summary.bids, 16);
  for (const move of solo.moves) {
    assert.equal(move.family, 0); assert.equal(move.runnerUp, -1);
    assert.equal(move.runnerUpFamily, -1); assert.equal(move.runnerUpBid, -1);
  }
  const empty = PlateAuction.run([], 3, 17, options);
  assert.equal(empty.summary.champion, null);
  assert.equal(empty.summary.bids, 0);
  assert.deepEqual(empty.summary.teamAgents, [1, 1, 1]);
  assert.deepEqual(empty.summary.familyPoints, [0, 0, 0]);
  assert.throws(() => PlateAuction.run(board(4), 2, 17, options), RangeError);
  assert.throws(() => PlateAuction.run(board(4), 3, 17, {...options, markKeys:['A','A','B']}), RangeError);
});

test('team indices above 255 survive assignment and scoring', () => {
  const count = 270;
  const config = {shapeTeams:true, markKeys:Array.from({length:count}, (_, i) => 'shape-'+i), markCoverages:Array(count).fill(0.4)};
  const match = PlateAuction.run(board(18), count, 17, config);
  assert.deepEqual(match.summary.teamAgents, Array(count).fill(1));
  assert.equal(match.summary.familyPoints.length, count);
  assert.ok(match.owners.some(owner => owner > 255));
});
