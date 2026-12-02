// Browser-local H.264, with explicit presentation times for offline rendering.
(() => {
  'use strict';
  const scriptUrl=typeof document==='undefined' ? null : document.currentScript?.src || location.href;
  const muxerUrl=scriptUrl && new URL('mp4-file.mjs',scriptUrl).href;
  const softwareUrl=scriptUrl && new URL('mp4-software.mjs',scriptUrl).href;
  let softwareModule;
  function software() {
    softwareModule??=import(softwareUrl).catch(error=>{softwareModule=null;throw error;});
    return softwareModule;
  }
  const profiles=new Map();
  let library;

  function dimensions(sourceWidth,sourceHeight,longEdge=960) {
    if (![sourceWidth,sourceHeight,longEdge].every(v=>Number.isFinite(v)&&v>0) || longEdge<2) {
      throw Error('Choose positive source dimensions and an MP4 long edge of at least two pixels.');
    }
    const edge=2*Math.floor(longEdge/2), factor=edge/Math.max(sourceWidth,sourceHeight);
    const even=n=>Math.max(2,2*Math.round(n*factor/2));
    return {width:even(sourceWidth),height:even(sourceHeight)};
  }
  function valid({width,height,fps}) {
    return [width,height].every(n=>Number.isInteger(n)&&n>=2&&n<=65534&&n%2===0) &&
      Number.isFinite(fps)&&fps>0&&fps<=120;
  }
  function avcRecord(meta) {
    const buffer=meta?.decoderConfig?.description;
    if (!buffer) return false;
    const data=ArrayBuffer.isView(buffer) ? new Uint8Array(buffer.buffer,buffer.byteOffset,buffer.byteLength) : new Uint8Array(buffer);
    return data.length>=7 && data[0]===1 && (data[5]&31)>0;
  }
  async function inspect(config) {
    let encoder,timer;
    try {
      if (!(await VideoEncoder.isConfigSupported(config)).supported) return false;
      let key=false, failure=false;
      encoder=new VideoEncoder({output(chunk,meta){key ||= chunk.type==='key' && chunk.byteLength>0 && avcRecord(meta);},
        error(){failure=true;}});
      encoder.configure(config);
      const canvas=document.createElement('canvas');
      canvas.width=config.width; canvas.height=config.height;
      const ctx=canvas.getContext('2d',{alpha:false});
      ctx.fillStyle='#774233';ctx.fillRect(0,0,canvas.width,canvas.height);
      const frame=new VideoFrame(canvas,{timestamp:0,duration:Math.round(1e6/config.framerate)});
      try { encoder.encode(frame,{keyFrame:true}); } finally { frame.close(); }
      await Promise.race([encoder.flush(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('H.264 probe timed out.')),5000);})]);
      return key && !failure;
    } catch {return false;}
    finally { clearTimeout(timer); if (encoder && encoder.state!=='closed') encoder.close(); }
  }
  async function select(options) {
    if (!valid(options) || typeof VideoEncoder==='undefined' || typeof VideoFrame==='undefined') return null;
    const {width,height,fps}=options, key=[width,height,fps].join('/');
    if (!profiles.has(key)) {
      profiles.set(key,(async()=>{
        const bitrate=Math.max(1800000,Math.min(14000000,Math.round(width*height*Math.max(12,fps)*.5)));
        // Baseline has no reordered B-frames. The real encoding probe also
        // checks that the browser produces AVC configuration data for an MP4.
        for (const codec of ['avc1.42E01F','avc1.42001F','avc1.42E028','avc1.420028']) {
          const config={codec,width,height,framerate:fps,bitrate,latencyMode:'realtime',avc:{format:'avc'}};
          if (await inspect(config)) return config;
        }
        return null;
      })());
    }
    return profiles.get(key);
  }
  async function supported(options={width:640,height:360,fps:12}) {
    if (!valid(options)) return false;
    if (await select(options)) return true;
    if (!softwareUrl || typeof Worker==='undefined') return false;
    try {return await (await software()).supported(options);} catch {return false;}
  }

  async function create({width,height,fps,signal,frameCount}) {
    const options={width,height,fps};
    if (!valid(options)) throw Error('MP4 requires even dimensions and a positive frame rate.');
    signal?.throwIfAborted();
    const config=await select(options);
    signal?.throwIfAborted();
    if (!config) {
      if (softwareUrl && typeof Worker!=='undefined') {
        const fallback=await software();
        if (await fallback.supported(options)) return fallback.create({...options,signal,frameCount});
      }
      throw Error('This browser cannot encode H.264 MP4 at these settings. Try another browser or export GIF.');
    }
    library ??= import(muxerUrl).catch(error=>{library=null;throw error;});
    const {movieFile}=await library;
    signal?.throwIfAborted();
    // Preserve the finer 57,600 Hz timescale for a clipped final frame.
    let file=movieFile(width,height,frameCount);
    const pending=new Map();
    let encoder,ended=null, elapsedMs=0,timestamp=0,lastOutput=-1,nextKey=0, sent=0,received=0;
    function stop(reason) {
      if (ended) return;
      ended=reason;
      signal?.removeEventListener('abort',cancel);
      if (encoder && encoder.state!=='closed') encoder.close();
      pending.clear();file=null;
    }
    function cancel() {stop(new DOMException('MP4 export canceled.','AbortError'));}
    function check() {if (ended) throw ended;signal?.throwIfAborted();}
    function output(chunk,meta) {
      if (ended) return;
      try {
        const duration=pending.get(chunk.timestamp);
        if (duration===undefined || chunk.timestamp<=lastOutput) throw Error('The browser changed the MP4 frame order.');
        if (!received && (chunk.type!=='key' || !avcRecord(meta))) throw Error('The browser returned incomplete H.264 headers.');
        const bytes=new Uint8Array(chunk.byteLength);chunk.copyTo(bytes);
        file.muxer.addVideoChunkRaw(bytes,chunk.type,chunk.timestamp,duration,meta);
        pending.delete(chunk.timestamp); lastOutput=chunk.timestamp;received++;
      } catch(error) {stop(error);}
    }
    try {
      encoder=new VideoEncoder({output,error:stop});
      encoder.configure(config);
    } catch(error) {stop(error);throw error;}
    signal?.addEventListener('abort',cancel,{once:true});

    async function addFrame(source,delayMs) {
      check();
      if (!Number.isFinite(delayMs) || delayMs<=0) throw Error('Choose a positive MP4 frame duration.');
      if ((source?.displayWidth ?? source?.width)!==width || (source?.displayHeight ?? source?.height)!==height) {
        throw Error('The MP4 frame dimensions changed.');
      }
      const end=Math.round((elapsedMs+delayMs)*1000), duration=end-timestamp;
      if (!Number.isSafeInteger(end) || duration<1) throw Error('The MP4 frame duration is out of range.');
      const frame=new VideoFrame(source,{timestamp,duration});
      try {
        pending.set(timestamp,duration);
        const keyFrame=timestamp>=nextKey;
        encoder.encode(frame,{keyFrame});
        if (keyFrame) nextKey=timestamp+2000000;
        sent++; elapsedMs+=delayMs;timestamp=end;
      } catch(error) {stop(error);throw error;}
      finally {frame.close();}
      // The application awaits each call. Bound queued input even if an
      // encoder accepts work faster than it returns its compressed samples.
      if (encoder.encodeQueueSize>=3 || pending.size>=5) {
        try {await encoder.flush();check();}
        catch(error) {stop(error);throw ended;}
      }
    }
    async function finish() {
      check();
      if (!sent) throw Error('Print at least one frame before saving the MP4.');
      try {
        await encoder.flush(); check();
        if (pending.size || received!==sent) throw Error('The browser dropped a printed frame during MP4 encoding.');
        const blob=file.finish();
        stop(Error('The MP4 has already been saved.'));
        return blob;
      } catch(error) {stop(error);throw ended;}
    }
    return {codec:config.codec,backend:'native',addFrame,finish,cancel};
  }
  globalThis.RodeoMp4=Object.freeze({dimensions,supported,create});
})();
