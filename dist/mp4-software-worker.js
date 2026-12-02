// Encode one transferred RGBA image at a time. Each movie owns a worker and
// WebAssembly instance, so canceling frees the codec's working set immediately.
'use strict';
let codec, input, bytesPerFrame;

// MP4 stores length-prefixed NALs and puts the SPS and PPS in its avcC box.
function avcSample(bytes) {
  const units=[];
  let start=0, zeros=0;
  for (let i=0;i<bytes.length;i++) {
    if (bytes[i]===0) {zeros++;continue;}
    if (bytes[i]===1 && zeros>=2) {
      if (start) units.push(bytes.subarray(start,i-zeros));
      start=i+1;
    }
    zeros=0;
  }
  if (start && start<bytes.length) units.push(bytes.subarray(start));
  const sps=units.find(u=>(u[0]&31)===7), pps=units.find(u=>(u[0]&31)===8);
  const data=units.filter(u=>u.length && ![7,8,9].includes(u[0]&31));
  const key=data.some(u=>(u[0]&31)===5);
  if (!data.length || key && (!sps || !pps)) throw Error('Incomplete H.264 frame.');
  let description;
  if (sps && pps) {
    description=Uint8Array.from([1,sps[1],sps[2],sps[3],255,225,sps.length>>8,sps.length&255,
      ...sps,1,pps.length>>8,pps.length&255,...pps]);
  }
  const sample=new Uint8Array(data.reduce((sum,u)=>sum+4+u.length,0));
  const view=new DataView(sample.buffer);
  let offset=0;
  for (const unit of data) {
    view.setUint32(offset,unit.length);sample.set(unit,offset+4);offset+=unit.length+4;
  }
  return {sample,description,key};
}

self.onmessage=async({data})=>{
  try {
    if (data.module) {
      const instance=await WebAssembly.instantiate(data.module,{});
      codec=instance.exports;
      codec._initialize?.();
      input=codec.setup(data.width,data.height,Math.max(1,Math.round(data.fps)));
      if (!input) throw Error('Insufficient memory for the software movie encoder.');
      const bitrate=data.bitrate ?? Math.min(14000000,Math.max(1800000,data.width*data.height*Math.max(12,data.fps)*.5));
      bytesPerFrame=Math.round(bitrate/(8*data.fps));
      self.postMessage({ready:true});return;
    }
    new Uint8Array(codec.memory.buffer,input,data.rgba.byteLength).set(new Uint8Array(data.rgba));
    const length=codec.encode(data.key ? 1 : 0,bytesPerFrame);
    if (length<=0) throw Error('The software H.264 encoder could not produce a frame.');
    const result=avcSample(new Uint8Array(codec.memory.buffer,codec.sample(),length));
    self.postMessage(result,result.description ? [result.sample.buffer,result.description.buffer] : [result.sample.buffer]);
  } catch(error) {self.postMessage({error:error.message || 'Software movie encoding failed.'});}
};
