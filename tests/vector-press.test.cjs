const test = require('node:test');
const assert = require('node:assert/strict');
require('../dist/vector-press.js');
const {analyze, render} = PlateVectorPress;
const filledMask = new Uint8Array(32 * 32).fill(255);
const teams = {shapeTeams:true, markCoverages:[0.3, 0.6], markMasks:[filledMask, filledMask],
  markScale:1.7, tileOverlap:0.55};

function image(width, height, tone) {
  return {width,height,tones:Uint8Array.from({length:width*height}, (_,i)=>tone(i%width,Math.floor(i/width)))};
}
function usePose(markup) {
  const match = /^<use href="#plate-mark-(\d+)" transform="translate\(([\d.e+-]+) ([\d.e+-]+)\) scale\(([\d.e+-]+)\)"\/>$/.exec(markup);
  assert.ok(match,markup);
  return {slot:Number(match[1]),x:Number(match[2]),y:Number(match[3]),size:Number(match[4])};
}

test('all requested positions are distinct, deterministic, and weighted by printable tone', () => {
  const source=image(48,32,(x,y)=>y<4 ? 0 : x<24 ? 64 : 255);
  const plate=analyze(source,300,17,teams);
  assert.equal(plate.regions.length,300);
  assert.deepEqual(plate.regions,analyze(source,300,17,teams).regions);
  assert.notDeepEqual(plate.regions,analyze(source,300,19,teams).regions);
  assert.equal(new Set(plate.regions.map(r=>r.x+','+r.y)).size,300);
  const dark=plate.regions.filter(r=>r.x>=24).length;
  assert.ok(dark>=196 && dark<=203);
  for(const site of plate.regions) {
    assert.ok(site.y>=4);
    assert.ok(site.tone>0 && site.tone<=1 && site.contrast>=0 && site.edge>=0);
    assert.ok(site.neighbors.length<=8 && !site.neighbors.includes(site.id));
    assert.equal(plate.regions[site.id],site);
  }
  const blank=analyze(image(12,20,()=>0),10000,17,teams);
  const proof=render(blank,[]);
  assert.deepEqual(proof.regions,[]); assert.deepEqual(proof.solos,['','']); assert.equal(proof.partners.length,0);
});

test('one very faint pixel supports 10,000 separate, contained vector impressions', () => {
  const source=image(13,111,(x,y)=>x===8 && y===32 ? 1 : 0);
  const plate=analyze(source,10000,21,teams);
  const proof=render(plate,plate.regions.map(p=>p.id%2));
  assert.equal(proof.regions.length,10000);
  assert.equal(new Set(proof.regions.map(s=>{const p=usePose(s); return p.x+','+p.y;})).size,10000);
  for (const mark of proof.regions) {
    const {x,y,size}=usePose(mark);
    assert.ok(size>0 && x-size/2>=8-1e-6 && x+size/2<=9+1e-6 && y-size/2>=32-1e-6 && y+size/2<=33+1e-6);
  }
  assert.equal(proof.solos[0].match(/<use /g).length,10000);
});

test('a white gap never creates a partner between sparse or thin components', () => {
  const source=image(80,27,(x,y)=>(x===7 || x===74) && y>1 && y<20 ? 255 : 0);
  const plate=analyze(source,30,4,teams);
  const proof=render(plate,plate.regions.map(r=>Number(r.x>40)));
  assert.equal(proof.regions.length,30);
  for (const s of plate.regions) assert.ok(s.neighbors.every(id=>(plate.regions[id].x<40)===(s.x<40)));
  assert.ok([...proof.partners].every(id=>id===-1));
});

test('overlap changes a single impression, requiring different families and actual ink contact', () => {
  const source=image(80,60,()=>230);
  const plate=analyze(source,256,17,teams), owners=plate.regions.map(p=>p.id%2);
  const proof=render(plate,owners);
  const base=render(analyze(source,256,17,{...teams,tileOverlap:0}),owners);
  assert.notDeepEqual(base.regions,proof.regions);
  assert.ok([...base.partners].every(n=>n===-1));
  const contact=proof.partners.filter(n=>n!==-1).length;
  assert.ok(contact>0 && contact<256);
  for(let i=0;i<256;i++) {
    const mark=usePose(proof.regions[i]), peer=proof.partners[i];
    assert.equal(mark.slot,owners[i]);
    if(peer<0)continue;
    const other=usePose(proof.regions[peer]);
    assert.notEqual(owners[i],owners[peer]);assert.ok(plate.regions[i].neighbors.includes(peer));
    assert.ok(Math.abs(mark.x-other.x)<(mark.size+other.size)/2);
    assert.ok(Math.abs(mark.y-other.y)<(mark.size+other.size)/2);
  }
  const emptyStencil=new Uint8Array(32*32);
  const sparseMasks=render({...plate,masks:[emptyStencil,filledMask]},owners);
  assert.ok([...sparseMasks.partners].every(n=>n===-1));
  assert.deepEqual(sparseMasks.regions,proof.regions);
});

test('all screens, tonal bands, and shape teams emit one element per placement', () => {
  const source=image(60,35,x=>x<30 ? 20 : 240);
  for (const options of [{...teams,includeScreens:true},{markCoverages:[.2,.8],markScale:1.3}]) {
    const plate=analyze(source,81,4,options), n=options.shapeTeams?5:4;
    const owners=plate.regions.map(p=>p.id%n), proof=render(plate,owners);
    assert.equal(proof.solos.length,n);
    for(const solo of proof.solos) assert.equal(solo.match(/<(?:use|path) /g).length,81);
    for (const [i,mark] of proof.regions.entries()) {
      assert.equal(mark.match(/<(?:use|path) /g).length,1);
      if(owners[i]<3){assert.match(mark,/^<path.*\/>$/);assert.equal(proof.partners[i],-1);}
      else {const p=usePose(mark);assert.equal(p.slot,options.shapeTeams?owners[i]-3:Number(plate.regions[i].tone>=0.5));}
    }
  }
});
