// A fallback for browsers without a working native H.264 encoder. Only the
// encoded samples grow with movie length. The pixel and codec buffers are reused.
import {movieFile} from './mp4-file.mjs';

let compiled;
function load() {
  compiled??=fetch(new URL('vendor/minih264/film.wasm',import.meta.url)).then(async response=>{
    if (!response.ok) throw Error('The local H.264 encoder could not be loaded.');
    return WebAssembly.compile(await response.arrayBuffer());
  }).catch(error=>{compiled=null;throw error;});
  return compiled;
}
export async function supported({width,height}) {
  if (typeof Worker==='undefined' || typeof WebAssembly==='undefined' || Math.max(width,height)>1920 || width*height>1920*1080) return false;
  try {await load();return true;} catch {return false;}
}
export async function create({width,height,fps,signal,frameCount,bitrate}) {
  const module=await load();signal?.throwIfAborted();
  const worker=new Worker(new URL('mp4-software-worker.js',import.meta.url));
  let file=movieFile(width,height,frameCount);
  let waiter,ended,elapsedMs=0,time=0,keyAt=0,count=0,stage;
  function stop(error) {
    if (ended) return;
    ended=error;worker.terminate();signal?.removeEventListener('abort',cancel);
    waiter?.reject(error);waiter=null;stage=null;file=null;
  }
  function cancel() {stop(new DOMException('MP4 export canceled.','AbortError'));}
  function check() {if (ended) throw ended;signal?.throwIfAborted();}
  function message(data,transfer=[]) {
    check();
    if (waiter) throw Error('Wait for the previous MP4 frame to finish.');
    return new Promise((resolve,reject)=>{
      waiter={resolve,reject};
      try {worker.postMessage(data,transfer);} catch(error) {stop(error);}
    });
  }
  worker.onmessage=({data})=>{
    if (data.error) {stop(Error(data.error));return;}
    if (waiter) {const {resolve}=waiter;waiter=null;resolve(data);}
  };
  worker.onerror=()=>stop(Error('The local software movie encoder stopped.'));
  signal?.addEventListener('abort',cancel,{once:true});
  try {await message({module,width,height,fps,bitrate});} catch(error) {stop(error);throw error;}

  function readPixels(source) {
    const context=source.getContext?.('2d');
    if (context) return context.getImageData(0,0,width,height);
    if (!stage) {
      const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
      stage=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
    }
    stage.drawImage(source,0,0);return stage.getImageData(0,0,width,height);
  }
  async function addFrame(source,delayMs) {
    check();
    if (!Number.isFinite(delayMs) || delayMs<=0) throw Error('Choose a positive MP4 frame duration.');
    if ((source?.displayWidth ?? source?.width)!==width || (source?.displayHeight ?? source?.height)!==height) throw Error('The MP4 frame dimensions changed.');
    const end=Math.round((elapsedMs+delayMs)*1000),duration=end-time;
    if (!Number.isSafeInteger(end) || duration<1) throw Error('The MP4 frame duration is out of range.');
    if (waiter) throw Error('Wait for the previous MP4 frame to finish.');
    try {
      const rgba=readPixels(source).data.buffer;
      const result=await message({rgba,key:time>=keyAt},[rgba]);
      check();
      let meta;
      if (result.description) {
        const header=result.description.slice(1,4);
        const codec='avc1.'+Array.from(header,v=>v.toString(16).padStart(2,'0')).join('');
        // Match the sRGB canvas and the limited-range BT.601 conversion in film.c.
        meta={decoderConfig:{codec,description:result.description,
          colorSpace:{primaries:'bt709',transfer:'iec61966-2-1',matrix:'smpte170m',fullRange:false}}};
      }
      if (result.key) keyAt=time+2000000;
      file.muxer.addVideoChunkRaw(result.sample,result.key?'key':'delta',time,duration,meta);
      time=end;elapsedMs+=delayMs;count++;
    } catch(error) {stop(error);throw error;}
  }
  async function finish() {
    check();
    if (waiter) throw Error('Wait for the previous MP4 frame to finish.');
    if (!count) throw Error('Print at least one frame before saving the MP4.');
    try {
      const blob=file.finish();
      stop(Error('The MP4 has already been saved.'));
      return blob;
    } catch(error) {stop(error);throw error;}
  }
  return {codec:'avc1',backend:'software',addFrame,finish,cancel};
}
