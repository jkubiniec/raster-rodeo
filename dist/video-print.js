// Decode a selected clip and send each printed frame to its output writer.
(() => {
  'use strict';
  const ns = 'http://www.w3.org/2000/svg';
  const svg = name => document.createElementNS(ns, name);
  const fixed = number => Number(number.toFixed(6));
  const seconds = t => t.toFixed(2) + ' s';
  function timeline(start, length, fps, limit) {
    const requested = length === 'rest' ? limit-start : length;
    if (![start,requested,fps,limit].every(Number.isFinite) || start < 0 || start >= limit ||
        requested <= 0 || ![2,4,8,12,24].includes(fps)) throw Error('Choose a valid source time and segment.');
    const duration = Math.min(requested,limit-start);
    const times = Array.from({length:Math.ceil(duration*fps-1e-7)}, (_,i)=>start+i/fps);
    if (times.length < 2) throw Error('Move the playhead earlier or raise the frame rate to print at least two frames.');
    return {start,duration,fps,times};
  }
  function mediaEvent(video,name,signal,action) {
    return new Promise((resolve,reject)=>{
      signal.throwIfAborted();
      const done = error=>{
        clearTimeout(timer);
        video.removeEventListener(name,ready);
        video.removeEventListener('error',failed);
        signal.removeEventListener('abort',aborted);
        error ? reject(error) : resolve();
      };
      const ready=()=>done(), failed=()=>done(Error('This browser could not decode the video file.'));
      const aborted=()=>done(signal.reason);
      const timer=setTimeout(()=>done(Error('The browser could not read this part of the video.')),15000);
      video.addEventListener(name,ready);
      video.addEventListener('error',failed);
      signal.addEventListener('abort',aborted,{once:true});
      try { action?.(); } catch (error) { done(error); }
    });
  }
  async function openVideo(video,url,signal) {
    await mediaEvent(video,'loadedmetadata',signal,()=>{video.src=url; video.load();});
    if (!Number.isFinite(video.duration)) {
      // Some browser-recorded WebM files omit duration until the last packet is read.
      await mediaEvent(video,'seeked',signal,()=>{video.currentTime=1e9;});
      await mediaEvent(video,'seeked',signal,()=>{video.currentTime=0;});
    }
    if (!(video.duration>0) || !Number.isFinite(video.duration) || !video.videoWidth) {
      throw Error('Choose a video with a playable image track and a finite duration.');
    }
    if (video.readyState<2) await mediaEvent(video,'loadeddata',signal);
  }
  async function seek(video,time,signal) {
    signal.throwIfAborted();
    if (video.currentTime===time && !video.seeking && video.readyState>=2) return;
    await mediaEvent(video,'seeked',signal,()=>{if (video.currentTime!==time || !video.seeking) video.currentTime=time;});
  }
  function release(video) { video.removeAttribute('src'); video.load(); }
  function workerFrame(worker,send,signal) {
    return new Promise((resolve,reject)=>{
      signal.throwIfAborted();
      const end = (error,data)=>{
        signal.removeEventListener('abort',abort);
        worker.removeEventListener('message',message);
        worker.removeEventListener('error',failure);
        error ? reject(error) : resolve(data);
      };
      const abort=()=>end(signal.reason), failure=()=>end(Error('The frame press stopped.'));
      const message=({data})=>{
        if(data.phase==='ready') end(null,data);
        if(data.phase==='error') end(Error(data.message));
      };
      worker.addEventListener('message',message);
      worker.addEventListener('error',failure);
      signal.addEventListener('abort',abort,{once:true});
      try { send(); } catch(error) { end(error); }
    });
  }
  function animation(plan,name,settings) {
    const root=svg('svg'), defs=svg('defs'), ids=new Set(), parts=[];
    const title=svg('title'), metadata=svg('metadata'), serialize=new XMLSerializer();
    const counts=[];
    title.textContent=name+' · animated print';
    root.setAttribute('role','img');
    root.append(title,metadata,defs);
    function add(frame,i) {
      if (!i) for (const key of ['width','height','viewBox']) root.setAttribute(key,frame.getAttribute(key));
      for (const block of Array.from(frame.children).filter(n=>n.localName==='defs')) {
        for (const art of Array.from(block.children)) {
          if (!ids.has(art.id)) { ids.add(art.id); defs.append(art); }
        }
        block.remove();
      }
      counts.push(frame.querySelectorAll('[data-vector]').length);
      const group=svg('g'), step=svg('animate');
      group.setAttribute('data-video-frame',i);
      group.setAttribute('data-source-time',fixed(plan.times[i]));
      group.setAttribute('display',i===0?'inline':'none');
      step.setAttribute('attributeName','display');
      step.setAttribute('calcMode','discrete');
      // Each frame has only two transitions, regardless of the total clip length.
      const times=[0], values=[i===0?'inline':'none'];
      if (i) { times.push((plan.times[i]-plan.start)/plan.duration); values.push('inline'); }
      if (i+1<plan.times.length) { times.push((plan.times[i+1]-plan.start)/plan.duration); values.push('none'); }
      times.push(1); values.push(i===0?'inline':'none');
      step.setAttribute('keyTimes',times.join(';'));
      step.setAttribute('values',values.join(';'));
      step.setAttribute('dur',fixed(plan.duration)+'s');
      step.setAttribute('repeatCount','indefinite');
      group.append(step,frame);
      // Serialize each completed frame immediately to bound live DOM memory.
      parts.push(new Blob([serialize.serializeToString(group)]));
    }
    function blob() {
      metadata.textContent=JSON.stringify({studio:'Raster Rodeo',type:'animated-print',source:name,
        start:fixed(plan.start),duration:fixed(plan.duration),fps:plan.fps,sourceTimes:plan.times.map(fixed),
        frameVectors:counts,...settings});
      const header=serialize.serializeToString(root).replace(/<\/svg>$/,'');
      return new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n',header,...parts,'</svg>'],
        {type:'image/svg+xml;charset=utf-8'});
    }
    return {add,blob};
  }

  function outputSize(format,sourceWidth,sourceHeight) {
    if (format==='mp4') return RodeoMp4.dimensions(sourceWidth,sourceHeight);
    const scale=600/Math.max(sourceWidth,sourceHeight);
    return {width:Math.max(1,Math.round(sourceWidth*scale)),height:Math.max(1,Math.round(sourceHeight*scale))};
  }

  function rasterAnimation(format,plan,paper,signal) {
    let encoder,width,height;
    async function add(sheet,i) {
      const direct=sheet instanceof HTMLCanvasElement;
      if (!encoder) {
        if (direct) { width=sheet.width; height=sheet.height; }
        else { const box=sheet.viewBox.baseVal; ({width,height}=outputSize(format,box.width,box.height)); }
        const options={width,height,fps:plan.fps,signal};
        encoder=format==='mp4' ? await RodeoMp4.create(options) : RodeoGif.create(options);
      }
      const frame=direct ? sheet : await RodeoGif.rasterize(sheet,width,height,paper,signal);
      try {
        const next=plan.times[i+1] ?? plan.start+plan.duration;
        await encoder.addFrame(frame,(next-plan.times[i])*1000);
      } finally { if (!direct) frame.width=frame.height=0; }
    }
    return {add,blob:()=>encoder.finish(),close:()=>encoder?.cancel()};
  }

  function mount({printFrame,edition}) {
    const el=id=>document.getElementById(id), panel=el('video-tools'), preview=el('video-preview');
    const slider=el('video-time'), frameButton=el('print-video-frame'), exportButton=el('export-video-print');
    const gifButton=el('export-video-gif'), stopButton=el('cancel-video-print'), result=el('video-result'), save=el('download-video-print');
    const movieButton=el('export-video-mp4'), player=el('video-printed-preview');
    const movieHelp=el('video-mp4-help'), rangeHint=el('video-range');
    const status=text=>{el('video-status').textContent=text;};
    let file=null, sourceURL='', ownsSourceURL=false, lastURL='', loading=null, scrubbing=null, job=null;
    let canMakeMovie=false, capabilityCheck=0;
    function segmentLength() {
      const value=el('video-duration').value;
      return value==='rest' ? value : Number(value);
    }
    function planFromControls() {
      return timeline(Number(slider.value),segmentLength(),Number(el('video-fps').value),preview.duration);
    }
    function updateRange() {
      if (!file) { rangeHint.textContent='The animation starts at the playhead.'; return; }
      try {
        const plan=planFromControls();
        rangeHint.textContent=seconds(plan.start)+' – '+seconds(plan.start+plan.duration)+' · '+plan.times.length+' frames';
      } catch (error) { rangeHint.textContent=error.message; }
    }
    async function checkMovie() {
      const check=++capabilityCheck;
      canMakeMovie=false; movieHelp.hidden=true; controls();
      if (!file) return;
      try {
        const dims=RodeoMp4.dimensions(preview.videoWidth,preview.videoHeight);
        const supported=await RodeoMp4.supported({...dims,fps:Number(el('video-fps').value)});
        if (check!==capabilityCheck) return;
        canMakeMovie=supported;
      } catch { if (check!==capabilityCheck) return; }
      if (!canMakeMovie) {
        movieHelp.textContent='This browser has no H.264 MP4 encoder. You can export a GIF or animated SVG here.';
        movieHelp.hidden=false;
      }
      controls();
    }
    function controls() {
      frameButton.disabled=exportButton.disabled=gifButton.disabled=!file || Boolean(loading) || Boolean(job);
      movieButton.disabled=exportButton.disabled || !canMakeMovie;
      slider.disabled=!file || Boolean(loading);
      stopButton.hidden=!job;
    }
    function cancel() {
      if (!job) return;
      job.abort(); job=null; controls(); status('Animation canceled.');
    }
    function resetResult() {
      player.pause(); player.removeAttribute('src'); player.hidden=true;
      if (lastURL) { player.load(); URL.revokeObjectURL(lastURL); }
      lastURL=''; result.hidden=true;
      save.removeAttribute('href'); el('video-animation-preview').removeAttribute('href');
    }
    function clear() {
      cancel(); loading?.abort(); loading=null; scrubbing?.abort(); scrubbing=null;
      if (sourceURL) { release(preview); if (ownsSourceURL) URL.revokeObjectURL(sourceURL); }
      ++capabilityCheck; canMakeMovie=false; movieHelp.hidden=true; ownsSourceURL=false;
      sourceURL=''; file=null; resetResult(); panel.hidden=true; updateRange(); controls();
    }
    async function load(next,sampleURL) {
      if(!next) return;
      clear(); panel.hidden=false;
      const current=new AbortController();
      loading=current; controls(); status('Reading local video…');
      ownsSourceURL=!sampleURL;
      sourceURL=sampleURL || URL.createObjectURL(next);
      try {
        await openVideo(preview,sourceURL,current.signal);
        current.signal.throwIfAborted();
        file=next; slider.max=String(Math.max(0,Math.ceil(preview.duration*100)/100-.01)); slider.value='0';
        el('video-time-value').textContent=seconds(0);
        status(file.name+' · '+seconds(preview.duration));
        updateRange(); checkMovie();
        if (sampleURL) { printFrame(preview,next.name); el('sample-source').value='motion'; }
      } catch(error) {
        if (!current.signal.aborted) {
          release(preview); if (ownsSourceURL) URL.revokeObjectURL(sourceURL); sourceURL=''; ownsSourceURL=false;
          status(error.message);
        }
      } finally { if(loading===current) { loading=null; controls(); } }
    }
    async function position(shouldPrint) {
      cancel(); scrubbing?.abort();
      if (!file) return;
      const current=new AbortController(); scrubbing=current;
      const time=Number(slider.value);
      el('video-time-value').textContent=seconds(time); updateRange();
      try {
        await seek(preview,time,current.signal);
        current.signal.throwIfAborted();
        if (shouldPrint) {
          printFrame(preview,file.name+' · '+seconds(time));
          status('Sent '+seconds(time)+' to the press.');
        }
      } catch(error) { if(!current.signal.aborted) status(error.message); }
      finally { if(scrubbing===current) scrubbing=null; }
    }
    async function render(format) {
      if(!file || job) return;
      const current=new AbortController(), {signal}=current;
      const clip=file, url=sourceURL, decoder=document.createElement('video');
      let press, writer;
      decoder.preload='auto'; decoder.muted=true; decoder.playsInline=true;
      job=current; controls();
      try {
        const plan=planFromControls();
        status('Preparing '+plan.times.length+' printed frames…');
        await openVideo(decoder,url,signal);
        press=await edition(signal,{motion:el('video-motion').value,format});
        signal.throwIfAborted();
        writer=format==='svg' ? animation(plan,clip.name,press.metadata) : rasterAnimation(format,plan,press.metadata.paper,signal);
        for (const [i,time] of plan.times.entries()) {
          status('Printing frame '+(i+1)+' of '+plan.times.length+' · '+seconds(time));
          await seek(decoder,time,signal);
          const sheet=await press.render(decoder,clip.name+' · '+seconds(time));
          signal.throwIfAborted();
          await writer.add(sheet,i);
          // Let the status update and cancellation through between frames.
          await new Promise(resolve=>setTimeout(resolve,0));
        }
        signal.throwIfAborted();
        const output=await writer.blob();
        signal.throwIfAborted();
        resetResult(); lastURL=URL.createObjectURL(output);
        const stem=clip.name.replace(/\.[^.]+$/,'').replace(/[^\p{L}\p{N}_-]+/gu,'-').slice(0,70)||'clip';
        save.href=lastURL; save.download=stem+'-raster-rodeo-'+fixed(plan.start)+'s.'+format;
        save.textContent='Save '+format.toUpperCase();
        el('video-animation-preview').href=lastURL; result.hidden=false;
        if (format==='mp4') { player.src=lastURL; player.hidden=false; }
        status(plan.times.length+' printed frames · '+seconds(plan.duration)+' · '+plan.fps+' fps.');
        save.click();
      } catch(error) { if(!signal.aborted) status(error.message||'The clip could not be printed.'); }
      finally { writer?.close?.(); press?.close(); release(decoder); if(job===current) {job=null;controls();} }
    }
    el('video-file').addEventListener('change',e=>{ const f=e.target.files[0]; e.target.value=''; load(f); });
    slider.addEventListener('input',()=>position(false));
    frameButton.addEventListener('click',()=>position(true));
    exportButton.addEventListener('click',()=>render('svg')); gifButton.addEventListener('click',()=>render('gif'));
    movieButton.addEventListener('click',()=>render('mp4'));
    stopButton.addEventListener('click',cancel);
    for (const id of ['video-duration','video-fps','video-motion']) el(id).addEventListener('change',()=>{
      cancel(); updateRange();
      if (id==='video-fps') checkMovie();
      if (id==='video-motion') el('video-motion-help').textContent=el(id).value==='track'
        ? 'Each agent keeps its emoji and follows its patch of color.'
        : 'Run a fresh auction and choose emoji again for each frame.';
    });
    controls();
    return {clear,load,cancel,loadSample:()=>load({name:'Ribbon current'},'assets/ribbon-current.mp4')};
  }
  globalThis.PlateVideo=Object.freeze({mount,timeline,workerFrame,outputSize});
})();
