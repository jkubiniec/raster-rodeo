const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const dist=path.join(__dirname,'../dist');

test('bundled software encoder makes real AVC key/delta samples for even cropped dimensions',async()=>{
  const module=await WebAssembly.compile(fs.readFileSync(path.join(dist,'vendor/minih264/film.wasm')));
  assert.deepEqual(WebAssembly.Module.imports(module),[]);
  let result;
  const self={postMessage:data=>{result=structuredClone(data);}};
  vm.runInNewContext(fs.readFileSync(path.join(dist,'mp4-software-worker.js'),'utf8'),{self,WebAssembly});
  const width=114,height=82;
  await self.onmessage({data:{module,width,height,fps:8,bitrate:1800000}});
  assert.equal(result.ready,true);
  const rgba=new Uint8Array(width*height*4);
  const samples=[];
  for (let i=0;i<24;i++) {
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const p=(y*width+x)*4;rgba[p]=(x+i*9)%256;rgba[p+1]=y;rgba[p+2]=i*7;rgba[p+3]=255;
    }
    await self.onmessage({data:{rgba:rgba.buffer,key:i%16===0}});
    assert(!result.error,result.error);assert.equal(result.key,i%16===0);
    if(result.key)assert.deepEqual(Array.from(result.description.slice(0,2)),[1,66]);
    const raw=Buffer.from(result.sample),length=raw.readUInt32BE(0);
    assert(length>0 && length<=raw.length-4);
    assert.equal(raw[4]&31,result.key?5:1);
    samples.push(result);
  }
  const {movieFile}=await import('../dist/mp4-file.mjs');
  // Both target modes yield byte-identical compressed samples and valid seek tables.
  for (const count of [undefined,samples.length]) {
    const file=movieFile(width,height,count);
    samples.forEach((r,i)=>file.muxer.addVideoChunkRaw(r.sample,r.key?'key':'delta',125000*i,i===23?71000:125000,
      r.key?{decoderConfig:{codec:'avc1.42c00a',description:r.description}}:undefined));
    const blob=file.finish(),data=Buffer.from(await blob.arrayBuffer());
    assert.equal(blob.type,'video/mp4');
    const boxes=new Map();
    for(let offset=0;offset<data.length;){
      const size=data.readUInt32BE(offset),name=data.toString('ascii',offset+4,offset+8);
      assert(size>=8 && offset+size<=data.length);boxes.set(name,offset);offset+=size;
    }
    assert(boxes.get('moov')<boxes.get('mdat'));
    const first=data.indexOf(Buffer.from(samples[0].sample),boxes.get('mdat'));
    assert(first>0);
    assert.deepEqual(data.subarray(first),Buffer.concat(samples.map(r=>Buffer.from(r.sample))));
    const stts=data.indexOf('stts'),entries=data.readUInt32BE(stts+8);
    assert.equal(data.readUInt32BE(stts+12+(entries-1)*8+4),Math.round(71000*.0576));
  }
});

test('Share Video uses the same MP4 File on the fresh tap and retains cancellation and file fallback',async()=>{
  const document={getElementById:()=>({addEventListener(){}})};
  const File=globalThis.File || require('node:buffer').File;
  let checked,shared;
  const navigator={canShare({files}) {checked=files[0];return checked.type==='video/mp4';},
    async share({files}){shared=files[0];}};
  const sandbox={document,navigator,File,Blob};
  vm.runInNewContext(fs.readFileSync(path.join(dist,'photo-save.js'),'utf8'),sandbox);
  const movie=new Blob([new Uint8Array([0,0,0,24])],{type:'video/mp4'});
  assert.equal(sandbox.RodeoPhotos.canShareVideo(movie,'my print.mp4'),true);
  const before=checked;
  assert.equal(await sandbox.RodeoPhotos.shareVideo(movie,'my print.mp4'),'shared');
  assert.equal(before,shared);assert.equal(shared.name,'my-print.mp4');assert.equal(shared.size,movie.size);
  navigator.share=async()=>{throw new DOMException('Canceled','AbortError');};
  assert.equal(await sandbox.RodeoPhotos.shareVideo(movie,'my print.mp4'),'canceled');
  navigator.canShare=()=>false;
  assert.equal(await sandbox.RodeoPhotos.shareVideo(movie,'my print.mp4'),'unavailable');
});
