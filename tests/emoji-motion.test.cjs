const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
require('../dist/emoji-flow.js');
require('../dist/emoji-motion.js');

const red=[211,44,54], blue=[42,101,205];
function frame(boxes,width=160,height=80) {
  const rgba=new Uint8ClampedArray(width*height*4).fill(255),tones=new Uint8Array(width*height);
  for(const {x,y,w,h,rgb} of boxes)for(let row=y;row<y+h;row++)for(let col=x;col<x+w;col++){
    const i=row*width+col;
    rgba.set(rgb,i*4);tones[i]=Math.round(255-.2126*rgb[0]-.7152*rgb[1]-.0722*rgb[2]);
  }
  return {width,height,rgba,tones};
}
const rect=(x,y,w,h,rgb)=>({x,y,w,h,rgb});
function poses(boxes) {
  const result=[];
  boxes.forEach((box,index)=>{
    for(let y=box.y+1;y<box.y+box.h;y+=2)for(let x=box.x+1;x<box.x+box.w;x+=2){
      result.push({x:x+.25,y:y+.25,index,size:2.4,angle:index? -17:23,scale:.95,rgb:box.rgb});
    }
  });
  return result;
}

test('stable stamps follow moving local pigments in opposite directions and stop on still source frames',()=>{
  const boxes=[rect(6,12,24,16,red),rect(111,45,20,14,blue)], initial=frame(boxes), original=poses(boxes);
  const tracking=PlateEmojiMotion.start(initial,original);
  for(const dx of [6,12,18,24]){
    const f=frame([rect(6+dx,12+dx/3,24,16,red),rect(111-dx,45-dx/3,20,14,blue)]);
    const result=tracking.advance(f);
    let good=0,err=0;
    for(let i=0;i<original.length;i++)if(result[i]){
      const p=original[i],r=result[i],sign=p.index?-1:1;
      assert.equal(r.index,p.index);
      err+=Math.hypot(r.x-p.x-sign*dx,r.y-p.y-sign*dx/3);good++;
    }
    assert.ok(good>original.length*.93);
    assert.ok(err/good<1);
    assert.deepEqual(result,tracking.advance(f));
  }
});

test('a codec-sized change on a held video frame preserves the exact previous visibility and pose',()=>{
  const boxes=[rect(22,22,28,14,red),rect(83,16,18,34,blue)];
  const initial=frame(boxes),original=poses(boxes),tracker=PlateEmojiMotion.start(initial,original);
  const scene=frame([rect(33,22,28,14,red),rect(80,16,18,34,blue)]);
  const accepted=tracker.advance(scene);
  const held={...scene,rgba:scene.rgba.slice()};
  held.rgba[0]-=2;
  held.rgba[4*(scene.width*10+65)+1]-=1;
  assert.deepEqual(tracker.advance(held),accepted);
  const repeat=PlateEmojiMotion.start(initial,original).advance(scene);
  assert.deepEqual(repeat,accepted);
});

test('occluded agents disappear, then their original identities and relative layout return after blank frames',()=>{
  const boxes=[rect(12,14,24,18,red),rect(96,39,24,18,blue)], original=poses(boxes);
  const track=PlateEmojiMotion.start(frame(boxes),original);
  const covered=track.advance(frame([boxes[1]]));
  assert.ok(covered.filter((p,i)=>original[i].index===0&&p===null).length>original.length*.48);
  assert.ok(covered.filter((p,i)=>original[i].index===1&&p).length>original.length*.48);
  assert.ok(track.advance(frame([])).every(p=>p===null));
  const back=track.advance(frame([rect(32,21,24,18,red),rect(76,30,24,18,blue)]));
  assert.ok(back.filter(Boolean).length>.95*original.length);
  back.forEach((p,i)=>{if(p){assert.equal(p.index,original[i].index);assert.ok(Math.abs(p.x-original[i].x-(p.index?-20:20))<2);}});
});

test('larger, rotated objects change stamp size and angle, and a cut retains glyph identity',()=>{
  const boxes=[rect(15,25,32,12,red)], original=poses(boxes), scan=PlateEmojiMotion.start(frame(boxes),original);
  const turned=scan.advance(frame([rect(56,8,18,48,red)]));
  assert.ok(turned.filter(Boolean).length>original.length*.9);
  const mid=turned.filter(Boolean)[20];
  assert.ok(Math.abs(mid.angle-23)>70);assert.ok(mid.size>2.4*1.32);
  const shot=scan.advance(frame([rect(98,30,24,36,blue)]));
  assert.ok(shot.filter(Boolean).length>original.length*.70);
  for(const p of shot.filter(Boolean)){assert.equal(p.index,0);assert.ok(p.x>=98&&p.x<122);assert.deepEqual(p.rgb,blue);}
});

test('the dedicated worker waits for a nonblank roster and runs one auction across subsequent frames',()=>{
  const directory=path.resolve(__dirname,'../dist'),messages=[];
  const context=vm.createContext({self:{postMessage:m=>messages.push(m)}});
  context.importScripts=(...names)=>{for(const name of names)vm.runInContext(fs.readFileSync(path.join(directory,name),'utf8'),context);};
  context.importScripts('press-worker.js');
  const settings={press:'emoji',motion:'track',population:60,seed:17,markScale:1.15,emojiTeams:true,
    markOptions:{shapeTeams:true,markKeys:['red','blue'],markCoverages:[.7,.7]},
    entries:[{id:'red',rgb:red,coverage:.7},{id:'blue',rgb:blue,coverage:.7}]};
  function run(data){messages.length=0;context.self.onmessage({data});assert.equal(messages.at(-1).phase,'ready');return messages.at(-1);}
  assert.equal(run({...settings,...frame([])}).moves.length,0);
  const start=run({...settings,...frame([rect(8,12,28,18,red),rect(99,40,24,17,blue)])});
  assert.ok(messages.some(m=>m.phase==='auction'));assert.equal(start.moves.length,60);
  const original=start.moves.map(m=>[m.agent,m.family,start.placements[m.region].index]);
  const moved=run({...frame([rect(26,18,28,18,red),rect(77,35,24,17,blue)]),motion:'track'});
  assert.deepEqual(messages.map(m=>m.phase),['ready']);assert.equal(moved.tracked,true);
  assert.ok(moved.placements.filter(Boolean).length>52);
  start.moves.forEach((m,i)=>{const p=moved.placements[m.region];if(p)assert.deepEqual([m.agent,m.family,p.index],original[i]);});
});

test('transferable raster geometry matches the complete SVG poses through motion, holds and occlusion',()=>{
  const boxes=[rect(12,14,24,18,red),rect(96,39,24,18,blue)], start=frame(boxes);
  const stamps=poses(boxes).map(p=>({...p,size:p.size*2.85}));
  const svg=PlateEmojiMotion.start(start,stamps),film=PlateEmojiMotion.start(start,stamps);
  const coordinates=film.initialGeometry();
  const redMove=rect(24,19,24,18,red),blueMove=rect(83,32,24,18,blue);
  const moved=frame([redMove,blueMove]),blank=frame([]);
  for (const [image,held] of [[start,true],[moved,false],[moved,true],[frame([blueMove]),false],
    [blank,false],[blank,true],[moved,false],[frame([rect(45,8,11,54,blue)]),false]]) {
    const poses=svg.advance(image);
    assert.equal(film.updateGeometry(image,coordinates),held);
    poses.forEach((p,i)=>{
      const offset=i*4;
      if(!p){assert.equal(coordinates[offset+2],0);return;}
      assert.deepEqual(Array.from(coordinates.subarray(offset,offset+4)),[p.x,p.y,p.size,p.angle]);
    });
  }
});
