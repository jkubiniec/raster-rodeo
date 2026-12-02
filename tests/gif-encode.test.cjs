const {test}=require('node:test');
const assert=require('node:assert/strict');

// Independent GIF block inspection for 1-pixel frames. After the LZW clear
// code, the first data code is the literal palette index of the lone pixel.
function readSinglePixelGif(bytes) {
  assert.equal(bytes.subarray(0,6).toString(),'GIF89a');
  assert.equal(bytes.readUInt16LE(6),1); assert.equal(bytes.readUInt16LE(8),1);
  let at=13, delay, loop;
  function table(flags) {
    const length=3*(2 << (flags&7)), result=bytes.subarray(at,at+length);
    at+=length; return result;
  }
  function blocks() {
    const pieces=[]; let length;
    while ((length=bytes[at++])) {pieces.push(bytes.subarray(at,at+length));at+=length;}
    return Buffer.concat(pieces);
  }
  const global=table(bytes[10]), frames=[];
  while (at<bytes.length) {
    const marker=bytes[at++];
    if(marker===0x3b) {assert.equal(at,bytes.length);return {loop,frames};}
    if(marker===0x21) {
      const kind=bytes[at++], block=blocks();
      if(kind===0xf9) delay=block.readUInt16LE(1)*10;
      if(kind===0xff && block.subarray(0,11).toString()==='NETSCAPE2.0') loop=block.readUInt16LE(12);
      continue;
    }
    assert.equal(marker,0x2c);
    at+=8;const flags=bytes[at++], palette=flags&0x80 ? table(flags) : global;
    const min=bytes[at++], data=blocks(), width=min+1;
    const first=(data.readUIntLE(0,3) >> width) & ((1 << width)-1);
    frames.push({rgb:[...palette.subarray(first*3,first*3+3)],delay});
  }
  throw Error('GIF trailer missing');
}
test('frame packets produce a looping GIF with local colors, opaque paper and distinct delays',async()=>{
  const {packFrame}=await import('../dist/gif-worker.mjs');
  const colors=[[240,10,20,255],[20,72,219,255],[255,255,255,255],[0,0,0,255],[0,0,0,0]];
  const delays=[100,500,250,750,50];
  const chunks=colors.map((rgba,i)=>packFrame(new Uint8ClampedArray(rgba),1,1,delays[i],i===0));
  const file=Buffer.concat([...chunks,Buffer.from([0x3b])]);
  const expected=colors.map((rgba,i)=>({rgb:rgba[3]?rgba.slice(0,3):[255,255,255],delay:delays[i]}));
  assert.deepEqual(readSinglePixelGif(file),{loop:0,frames:expected});
});

test('24 fps video GIFs keep the original duration at centisecond precision',async()=>{
  const fs=require('node:fs'), vm=require('node:vm');
  const delays=[];
  class Worker {
    postMessage(frame) {
      delays.push(frame.delay);
      queueMicrotask(()=>this.onmessage({data:{packed:new Uint8Array(0)}}));
    }
    terminate() {}
  }
  const context=vm.createContext({document:{currentScript:{src:'https://example.org/gif-encode.js'}},
    URL,Worker,Blob,DOMException,Uint8Array,Uint8ClampedArray});
  vm.runInContext(fs.readFileSync(require.resolve('../dist/gif-encode.js'),'utf8'),context);
  const encoder=context.RodeoGif.create({width:1,height:1});
  const pixel={width:1,height:1,data:new Uint8ClampedArray(4)};
  for(let i=0;i<24;i++) await encoder.addFrame(pixel,1000/24);
  await encoder.finish();
  assert.equal(delays.reduce((sum,time)=>sum+time,0),1000);
  assert.deepEqual([...new Set(delays)].sort(),[40,50]);
});
