const test = require('node:test');
const assert = require('node:assert/strict');
require('../dist/video-print.js');

test('clip sampling keeps source time, the end boundary and the declared frame rate',()=>{
  const {timeline}=PlateVideo;
  assert.deepEqual(timeline(.25,1,4,3).times,[.25,.5,.75,1]);
  const end=timeline(1.75,3,2,3);
  assert.equal(end.duration,1.25);
  assert.deepEqual(end.times,[1.75,2.25,2.75]);
  assert.equal(timeline(0,3,4,3).times.length,12);
  const full=timeline(1.5,'rest',12,14.55);
  assert.equal(full.times.length,157);
  assert.equal(full.times[0],1.5);
  assert(full.times.at(-1)<14.55);
  assert.equal(timeline(0,60,24,120).times.length,1440);
  const filmRate=24000/1001;
  assert.equal(timeline(0,'rest',filmRate,2.002,true).times.length,48);
  assert.equal(timeline(0,'rest',24,1.042,true).times.length,25);
  assert.equal(timeline(0,'rest',24,3,true).times[71],71/24);
  const veryShort=timeline(0,'rest',8,.04,true);
  assert.deepEqual(veryShort.times,[0]);assert.equal(veryShort.duration,.04);
  for (const args of [[0,1,2,.3],[3,1,2,3],[0,0,4,5],[0,1,48,5],[NaN,2,4,5]]) {
    assert.throws(()=>timeline(...args));
  }
});

test('each frame waits for its ready result and canceled and failed jobs discard listeners',async()=>{
  const worker=new EventTarget();
  const emit=(phase,message)=>worker.dispatchEvent(new MessageEvent('message',{data:{phase,message}}));
  const controller=new AbortController();
  const canceled=PlateVideo.workerFrame(worker,()=>emit('auction'),controller.signal);
  controller.abort();
  await assert.rejects(canceled,{name:'AbortError'});
  const signal=new AbortController().signal;
  await assert.rejects(PlateVideo.workerFrame(worker,()=>emit('error','invalid pixels'),signal),/invalid pixels/);
  const printed=await PlateVideo.workerFrame(worker,()=>{emit('auction');emit('drawing');emit('ready');},signal);
  assert.equal(printed.phase,'ready');
  await assert.rejects(PlateVideo.workerFrame(worker,()=>{throw Error('transfer failed');},signal),/transfer failed/);
});
