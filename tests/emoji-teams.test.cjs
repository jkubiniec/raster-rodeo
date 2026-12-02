const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');
require('../dist/vector-press.js');
require('../dist/auction.js');
require('../dist/emoji-press.js');
const worker = new vm.Script(readFileSync(require.resolve('../dist/press-worker.js'),'utf8'));
const red={id:'red',rgb:[230,30,32],coverage:.65}, green={id:'green',rgb:[20,92,31],coverage:.65};

function image(swapped=false,alpha=255) {
  const width=96,height=40, tones=new Uint8Array(width*height), rgba=new Uint8ClampedArray(4*tones.length);
  // Equal luminance on both sides, so swapping hue cannot move any site.
  tones.fill(Math.round(182*alpha/255));
  for (let i=0;i<tones.length;i++) {
    const warm=((i%width)<width/2)!==swapped;
    rgba.set([...(warm ? red : green).rgb,alpha],4*i);
  }
  return {width,height,tones,rgba};
}

function run(source,entries,population=500,emojiTeams=true) {
  const messages=[];
  const self={postMessage: message=>messages.push(message)};
  worker.runInNewContext({self,PlateAuction,PlateEmojiPress,PlateVectorPress,importScripts() {}});
  self.onmessage({data:{ ...source,entries,population,emojiTeams,press:'emoji',seed:'palette duel',markScale:1.4,
    markOptions:{shapeTeams:true,markKeys:entries.map(e=>e.id),markCoverages:entries.map(e=>e.coverage)} }});
  const last=messages.at(-1);
  assert.equal(last.phase,'ready',last.message);
  return last;
}

test('equal-luminance colors change real team bids, each winner prints its own emoji, and scores include color accuracy',()=>{
  const data=image(), reversed=image(true), roster=[red,green], result=run(data,roster), swapped=run(reversed,roster);
  assert.deepEqual(run(data,roster).moves,result.moves);
  const agents=new Set(), totals=[0,0];
  let matched=0, changed=0, interior=0;
  for (let i=0;i<result.moves.length;i++) {
    const m=result.moves[i], other=swapped.moves[i], pose=result.placements[m.region];
    assert.equal(m.family,pose.index);
    assert.equal(other.family,swapped.placements[m.region].index);
    assert.equal(m.region,other.region);
    assert.ok(!agents.has(m.agent));agents.add(m.agent);
    assert.ok(!Object.hasOwn(m,'leaders'));
    assert.ok(m.colorPoints>=0 && m.colorPoints<=4 && m.points>=1+m.colorPoints);
    totals[m.family]+=m.points;
    if (Math.abs(pose.x-data.width/2)>3) {
      interior++;
      if (m.family===(pose.x<data.width/2?0:1)) {
        matched++;
        assert.equal(m.colorPoints,4);
      }
      if (m.family!==other.family) changed++;
    }
  }
  assert.ok(matched/interior>.92,'matching team won '+matched+' of '+interior);
  assert.ok(changed/interior>.88,'changing only the image hue should change auction winners');
  assert.deepEqual(totals,result.summary.familyPoints);
  assert.equal(result.summary.bids,500*501/2);
  assert.ok(new Set(result.placements.map(p=>p.angle)).size>40);
});

test('one team can play even against a mismatched source, and transparent paper has no bids or poses',()=>{
  const mono=run(image(),[green],1);
  assert.equal(mono.moves.length,1);assert.equal(mono.moves[0].family,0);assert.equal(mono.placements[0].index,0);
  assert.equal(mono.moves[0].runnerUp,-1);
  const matching=run(image(),[red],60), opposing=run(image(true),[red],60);
  assert.ok(matching.moves.some((m,i)=>m.bid!==opposing.moves[i].bid && m.colorPoints!==opposing.moves[i].colorPoints));
  for (const m of opposing.moves) assert.equal(opposing.placements[m.region].index,0);
  const blank=run(image(false,0),[red,green]);
  assert.equal(blank.moves.length,0);assert.equal(blank.placements.length,0);assert.equal(blank.summary.bids,0);
  const full=run(image(),[red,green],80,false);
  assert.ok(full.moves.every(m=>Array.isArray(m.leaders) && !Object.hasOwn(m,'colorPoints')));
});

test('15,000 selected-team bidders make 112,507,500 bids and retire after their only impression',()=>{
  const entries=[green,red], population=15000, result=run(image(),entries,population);
  const s=result.summary;
  assert.equal(s.bids,112507500);assert.equal(s.winningAgents,population);
  assert.equal(new Set(result.moves.map(m=>m.agent)).size,population);
  assert.equal(new Set(result.moves.map(m=>m.region)).size,population);
  assert.equal(result.placements.length,population);
  let rightTeam=0, interior=0;
  for (const p of result.placements) {
    if (Math.abs(p.x-48)>3) { interior++; if ((p.x<48)===(p.index===1)) rightTeam++; }
  }
  assert.ok(rightTeam/interior>.94);
});

test('the placement engine and auction reject populations above 25,000',()=>{
  assert.throws(()=>PlateVectorPress.analyze(image(),25001),/25,000/);
  assert.throws(()=>PlateAuction.run([],25001,0,{singleImpression:true}),/25,000/);
});
