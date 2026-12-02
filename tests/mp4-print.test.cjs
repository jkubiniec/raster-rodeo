const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../dist/mp4-print.js');

test('MP4 frames keep the source orientation and round both dimensions to even integers',()=>{
  assert.deepEqual(RodeoMp4.dimensions(9,16),{width:540,height:960});
  assert.deepEqual(RodeoMp4.dimensions(318,183),{width:960,height:552});
  assert.deepEqual(RodeoMp4.dimensions(10000,1,721),{width:720,height:2});
  for(const args of [[0,1],[-2,3],[1,Infinity],[1,1,1]]) assert.throws(()=>RodeoMp4.dimensions(...args));
});

test('missing or unsupported native encoding is explicit and aborts before creating an encoder',async()=>{
  const options={width:960,height:540,fps:12};
  assert.equal(await RodeoMp4.supported(options),false);
  await assert.rejects(RodeoMp4.create(options),/cannot encode H.264/);
  await assert.rejects(RodeoMp4.create({...options,width:961}),/even dimensions/);
  const controller=new AbortController();controller.abort();
  await assert.rejects(RodeoMp4.create({...options,signal:controller.signal}),{name:'AbortError'});
});

test('the non-fragmented MP4 records every requested duration, including the clipped final sample',async()=>{
  const {Muxer,ArrayBufferTarget}=await import('../dist/vendor/mp4-muxer/mp4-muxer.mjs');
  const target=new ArrayBufferTarget(),muxer=new Muxer({target,video:{codec:'avc',width:32,height:16},fastStart:'in-memory'});
  const durations=[250000,250000,125000,125000,173000], chunk=new Uint8Array([0,0,0,2,0x65,0x88]);
  const config={decoderConfig:{codec:'avc1.42E01F',description:new Uint8Array([1,66,224,31,255,225,0,1,103,1,0,1,104])}};
  let time=0;for(const [i,d] of durations.entries()) {muxer.addVideoChunkRaw(chunk,i?'delta':'key',time,d,i?undefined:config);time+=d;}
  muxer.finalize();
  const bytes=Buffer.from(target.buffer), stts=bytes.indexOf(Buffer.from('stts'));
  assert(stts>0 && bytes.indexOf(Buffer.from('moov'))<bytes.indexOf(Buffer.from('mdat')));
  const n=bytes.readUInt32BE(stts+8), actual=[];
  for(let i=0;i<n;i++) {
    const at=stts+12+8*i;actual.push(...Array(bytes.readUInt32BE(at)).fill(bytes.readUInt32BE(at+4)));
  }
  assert.deepEqual(actual,durations.map(us=>Math.round(us*57600/1e6)));
});
