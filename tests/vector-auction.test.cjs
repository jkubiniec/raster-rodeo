const test = require('node:test');
const assert = require('node:assert/strict');
require('../dist/auction.js');

const config = {singleImpression:true, shapeTeams:true, markKeys:['Swallow','Oak leaf','Hare'], markCoverages:[.2254,.4507,.3699]};

function sites(n) {
  const width = Math.ceil(Math.sqrt(n));
  return Array.from({length:n}, (_, id) => {
    const x = id % width, y = Math.floor(id / width);
    const neighbors = [];
    if (x > 0) neighbors.push(id - 1);
    if (x + 1 < width && id + 1 < n) neighbors.push(id + 1);
    if (y > 0) neighbors.push(id - width);
    if (id + width < n) neighbors.push(id + width);
    return {id,x,y,tone:x/width,contrast:y/width,edge:(id % 17)/17,neighbors};
  });
}

test('each successful bidder leaves after one site, including the final uncontested bid', () => {
  const board = sites(61);
  const match = PlateAuction.run(board, board.length, 'imprint', config);
  const activeWinners = new Set();
  const activeSites = new Set();
  const scoreboard = [0,0,0];
  for (const [round, move] of match.moves.entries()) {
    assert.ok(!activeWinners.has(move.agent));
    assert.ok(!activeWinners.has(move.runnerUp));
    assert.ok(!activeSites.has(move.vector));
    assert.equal(move.vector, move.region);
    assert.equal(move.bidders, board.length - round);
    assert.equal(match.owners[move.vector], move.family);
    assert.ok(move.bid > 0 && move.bid <= match.summary.initialCredits);
    assert.ok(move.runnerUpBid <= move.bid);
    if (move.bidders > 1) {
      assert.ok(move.runnerUp >= 0 && move.runnerUp !== move.agent && move.runnerUpBid >= 1);
    } else {
      assert.equal(move.runnerUp, -1); assert.equal(move.runnerUpBid, -1); assert.equal(move.runnerUpFamily, -1);
    }
    const contacts = board[move.vector].neighbors.filter(id => activeSites.has(id) && match.owners[id] === move.family).length;
    assert.equal(move.points, 1 + Math.round(4*board[move.vector].contrast) + Math.min(2,contacts));
    activeWinners.add(move.agent); activeSites.add(move.vector);
    scoreboard[move.family] += move.points;
    assert.deepEqual(move.leaders,scoreboard);
  }
  assert.equal(match.summary.winningAgents, board.length);
  assert.equal(match.summary.bids,board.length*(board.length+1)/2);
  assert.equal(match.summary.champion.points,Math.max(...match.moves.map(m=>m.points)));
  assert.deepEqual(match,PlateAuction.run([...board].reverse(), board.length, 'imprint', config));
});

test('undersubscribed editions keep losing bidders eligible and reject excess sites', () => {
  const small = PlateAuction.run(sites(7), 30, 17, config);
  assert.equal(small.summary.winningAgents,7);
  assert.equal(small.summary.bids,30+29+28+27+26+25+24);
  assert.equal(small.moves.at(-1).bidders,24);
  assert.notEqual(small.moves.at(-1).runnerUp,-1);
  assert.throws(() => PlateAuction.run(sites(8),7,17,config), /one agent per vector/);
});

test('white paper produces zero sites and zero bids in either auction roster', () => {
  for (const opt of [config, {singleImpression:true}]) {
    const blank = PlateAuction.run([], 3000, 17, opt);
    assert.deepEqual(blank.owners,[]);assert.deepEqual(blank.moves,[]);
    assert.equal(blank.summary.winningAgents,0);assert.equal(blank.summary.bids,0);assert.equal(blank.summary.champion,null);
    assert.equal(blank.summary.teamAgents.reduce((sum,v)=>sum+v,0),3000);
  }
});

test('a single selected vector and a single bidder print one shape', () => {
  const single = PlateAuction.run(sites(1),1,17,{...config,markKeys:['Hare'],markCoverages:[0.3699]});
  assert.equal(single.summary.bids,1);
  assert.equal(single.moves[0].bidders,1);
  assert.equal(single.moves[0].runnerUp,-1);
  assert.equal(single.moves[0].agent,0);
});

test('10,000 local agents jointly evaluate all 50,005,000 bids', () => {
  const n=10000;
  const result=PlateAuction.run(sites(n),n,17,config);
  assert.equal(result.summary.bids,50005000);
  assert.equal(result.summary.winningAgents,n);
  assert.equal(new Set(result.moves.map(m=>m.agent)).size,n);
  assert.equal(new Set(result.moves.map(m=>m.vector)).size,n);
  const teamWins = new Array(result.summary.teamAgents.length).fill(0);
  for (const family of result.owners) teamWins[family]++;
  assert.deepEqual(teamWins,result.summary.teamAgents);
});

test('25,000 bidders preserve outright wins, seeded ties, and runners-up', () => {
  const match = PlateAuction.run(sites(9), 25000, 'density', config);
  assert.equal(match.summary.bids, 224964);
  // Reference bids from evaluating every active agent on all nine lots.
  assert.deepEqual(match.moves.map(m => [m.agent, m.bid, m.runnerUp, m.runnerUpBid]), [
    [16266,90,22353,90], [16094,100,5810,100], [21906,100,22182,100],
    [3818,100,22838,100], [4568,95,18146,95], [4360,90,9189,90],
    [12477,95,1095,94], [1194,99,3213,99], [894,95,8615,95]
  ]);
});
