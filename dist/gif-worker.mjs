// Each worker response owns one compressed frame. Previous raw frames can be
// reclaimed immediately, and the shared canvas stays on the main thread.
import {GIFEncoder,quantize,applyPalette} from './vendor/gifenc/index.js';

export function packFrame(rgba,width,height,delay,first) {
  let black=false, white=false;
  for (let i=0;i<rgba.length;i+=4) {
    const alpha=rgba[i+3];
    if (alpha!==255) {
      for (let c=0;c<3;c++) rgba[i+c]=Math.round(255+(rgba[i+c]-255)*alpha/255);
      rgba[i+3]=255;
    }
    const sum=rgba[i]+rgba[i+1]+rgba[i+2];
    if (sum===0) black=true;
    if (sum===765) white=true;
  }
  // Paper can occupy almost the entire frame. Preserve its exact color.
  // Bound the quantizer to at most 4,096 occupied bins per frame; the
  // resulting palette entries keep their measured 8-bit RGB colors.
  const palette=quantize(rgba,256-Number(black)-Number(white),{format:'rgb444'});
  function paperIndex(level) {
    const found=palette.findIndex(rgb=>rgb.every(v=>v===level));
    if (found>=0) return found;
    return palette.push([level,level,level])-1;
  }
  const blackIndex=black ? paperIndex(0) : -1, whiteIndex=white ? paperIndex(255) : -1;
  const index=applyPalette(rgba,palette);
  if (black || white) for (let i=0;i<index.length;i++) {
    const p=i*4, sum=rgba[p]+rgba[p+1]+rgba[p+2];
    if (sum===0) index[i]=blackIndex;
    else if (sum===765) index[i]=whiteIndex;
  }
  const encoder=GIFEncoder({auto:false});
  if (first) encoder.writeHeader();
  encoder.writeFrame(index,width,height,{palette,delay,first,repeat:0,dispose:1});
  return encoder.bytes();
}

if (typeof WorkerGlobalScope!=='undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage=({data})=>{
    try {
      const packed=packFrame(new Uint8ClampedArray(data.rgba),data.width,data.height,data.delay,data.first);
      self.postMessage({packed:packed.buffer},[packed.buffer]);
    } catch(error) { self.postMessage({error:error.message||'A GIF frame could not be encoded.'}); }
  };
}
