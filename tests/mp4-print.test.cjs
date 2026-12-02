const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../dist/mp4-print.js');

test('MP4 frames keep the source orientation and round both dimensions to even integers',()=>{
  assert.deepEqual(RodeoMp4.dimensions(9,16),{width:540,height:960});
  assert.deepEqual(RodeoMp4.dimensions(318,183),{width:960,height:552});
  assert.deepEqual(RodeoMp4.dimensions(10000,1,721),{width:720,height:2});
  for(const args of [[0,1],[-2,3],[1,Infinity],[1,1,1]]) assert.throws(()=>RodeoMp4.dimensions(...args));
});

test('MP4 detail follows the source or redraws small prints within the software pixel budget',()=>{
  const size=RodeoMp4.printDimensions;
  assert.deepEqual(size(3840,2160),{width:1920,height:1080});
  assert.deepEqual(size(1280,720),{width:1280,height:720});
  assert.deepEqual(size(320,180),{width:960,height:540});
  assert.deepEqual(size(540,960,'fine'),{width:1080,height:1920});
  assert.deepEqual(size(1080,1920,'standard'),{width:540,height:960});
  assert.deepEqual(size(2048,2048,'fine'),{width:1440,height:1440});
  for (const [w,h] of [[3840,2717],[1281,1280],[109,127],[9983,93]]) {
    for (const detail of ['auto','fine','standard']) {
      const {width,height}=size(w,h,detail);
      assert(width*height<=1920*1080 && Math.max(width,height)<=1920);
      assert(width>=2 && height>=2 && width%2===0 && height%2===0);
      assert(Math.abs(height-width*h/w)<3);
    }
  }
});

test('HD dense prints request a valid AVC level and fall back to the supported rate',async()=>{
  const vm=require('node:vm'),fs=require('node:fs');
  const accepted=[];
  class VideoEncoder {
    static async isConfigSupported(config) {return {supported:accepted.includes(config.codec)};}
    constructor({output}) {this.output=output;}
    configure(config) {observed.push(config);}
    encode() {this.output({type:'key',byteLength:20},
      {decoderConfig:{description:new Uint8Array([1,66,0,41,255,225,0])}});}
    async flush() {}
    close() {}
  }
  const observed=[];
  const sandbox=vm.createContext({URL,location:{href:'https://example.org/mp4-print.js'},setTimeout,clearTimeout,
    document:{createElement(){return {getContext(){return {fillRect(){}};}};}},
    VideoEncoder,VideoFrame:class {close(){}},Uint8Array});
  vm.runInContext(fs.readFileSync(require.resolve('../dist/mp4-print.js'),'utf8'),sandbox);
  const movie=sandbox.RodeoMp4;
  accepted.push('avc1.42E029','avc1.42E028','avc1.42E01F');
  assert(await movie.supported({width:1920,height:1080,fps:24,quality:'fine'}));
  assert.equal(observed.at(-1).codec,'avc1.42E029');
  assert.equal(observed.at(-1).bitrate,32000000);
  accepted.shift();
  assert(await movie.supported({width:1080,height:1920,fps:24000/1001,quality:'fine'}));
  assert.equal(observed.at(-1).codec,'avc1.42E028');
  assert.equal(observed.at(-1).bitrate,20000000);
  for (const quality of ['standard','auto']) assert(await movie.supported({width:960,height:540,fps:24,quality}));
  assert.equal(observed.at(-2).bitrate,6220800);
  assert.equal(observed.at(-1).bitrate,10575360);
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
