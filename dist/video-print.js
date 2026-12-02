// Decode a selected clip and send each printed frame to its output writer.
(() => {
  'use strict';
  const ns = 'http://www.w3.org/2000/svg';
  const svg = name => document.createElementNS(ns, name);
  const fixed = number => Number(number.toFixed(6));
  const seconds = t => t.toFixed(2) + ' s';
  function timeline(start, length, fps, limit, allowSingle = false) {
    const requested = length === 'rest' ? limit-start : length;
    if (![start,requested,fps,limit].every(Number.isFinite) || start < 0 || start >= limit ||
        requested <= 0 || fps<=0 || fps>24) throw Error('Choose a valid source time and segment.');
    const duration = Math.min(requested,limit-start);
    // The movie header can round a track duration to milliseconds. Keep a
    // sub-millisecond rounding tail in the last frame instead of printing it twice.
    const count=Math.max(1,Math.ceil((duration-.00051)*fps));
    const times = Array.from({length:count}, (_,i)=>start+i/fps);
    if (times.length < 2 && !allowSingle) throw Error('Move the playhead earlier or raise the frame rate to print at least two frames.');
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
    return RodeoGif.dimensions(sourceWidth,sourceHeight);
  }

  function rasterAnimation(format,plan,paper,signal) {
    let encoder,width,height;
    async function add(sheet,i) {
      const direct=sheet instanceof HTMLCanvasElement;
      if (!encoder) {
        if (direct) { width=sheet.width; height=sheet.height; }
        else { const box=sheet.viewBox.baseVal; ({width,height}=outputSize(format,box.width,box.height)); }
        const options={width,height,fps:plan.fps,frameCount:plan.times.length,signal};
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

  function mount({prepareMovie,sourceFrame,printFrame,edition}) {
    const el=id=>document.getElementById(id), panel=el('video-tools'), stage=el('movie-stage');
    const preview=el('video-preview'), slider=el('video-time'), frameButton=el('print-video-frame');
    const movieButton=el('export-video-mp4'), gifButton=el('export-video-gif'), svgButton=el('export-video-print');
    const stopButton=el('cancel-video-print'), retryButton=el('retry-video-print'), meter=el('video-progress');
    const result=el('video-result'), player=el('video-printed-preview'), proof=el('movie-proof');
    const play=el('play-video-print'), share=el('save-video-photo'), save=el('download-video-print');
    const extra=el('video-extra-result'), extraSave=el('download-video-animation'), link=el('video-animation-preview');
    const hint=el('movie-save-hint'), range=el('video-range');
    const motionHelp=el('video-motion-help'), trackingHelp=motionHelp.textContent;
    const status=text=>{el('video-status').textContent=text;};
    let file=null, url='', samplePath='', sourceReady=false, outputURL='', extraURL='', movie=null, filename='';
    let loading=null, scrubbing=null, job=null, sourceFps=24;

    function controls() {
      const busy=Boolean(loading || job), disabled=busy || !sourceReady;
      for (const field of [slider,frameButton,movieButton,gifButton,svgButton]) field.disabled=disabled;
      stopButton.hidden=!busy;
    }
    function planFromControls(singleFrame=false) {
      const value=el('video-duration').value;
      const rate=el('video-fps').value;
      return timeline(Number(slider.value),value==='rest' ? value : Number(value),rate==='auto' ? sourceFps : Number(rate),preview.duration,singleFrame);
    }
    function updateRange() {
      if (!sourceReady) {range.textContent='The animation starts at the playhead.';return;}
      try {
        const plan=planFromControls(true);
        range.textContent=seconds(plan.start)+' – '+seconds(plan.start+plan.duration)+' · '+plan.times.length+' frames';
      } catch (error) {range.textContent=error.message;}
    }
    function setPreset() {
      prepareMovie();
      slider.value='0'; el('video-time-value').textContent=seconds(0);
      el('video-duration').value='rest'; el('video-fps').value='auto'; el('video-motion').value='track';
      motionHelp.textContent=trackingHelp;
      el('still-plate').hidden=true;
    }
    function resetResult() {
      player.pause();
      if (player.hasAttribute('src')) {player.removeAttribute('src');player.load();}
      player.hidden=play.hidden=share.hidden=result.hidden=true;
      save.removeAttribute('href'); hint.textContent='';
      if (outputURL) URL.revokeObjectURL(outputURL);
      movie=null; filename=''; outputURL='';
    }
    function resetExtra() {
      extra.hidden=true; extraSave.removeAttribute('href');link.removeAttribute('href');
      if (extraURL) URL.revokeObjectURL(extraURL);
      extraURL='';
    }
    function resetProof() {
      proof.hidden=true; proof.width=proof.height=1;
    }
    function cancel() {
      if (!job && !loading) return;
      job?.abort(); loading?.abort(); job=null; loading=null;
      if (movie) {resetProof();player.hidden=result.hidden=false;}
      meter.hidden=true; retryButton.hidden=!file;
      controls(); status(sourceReady ? 'Render canceled. You can reprint the whole video.' : 'Import canceled. You can retry this video.');
    }
    function clear() {
      cancel(); scrubbing?.abort(); scrubbing=null;
      if (url) {release(preview); URL.revokeObjectURL(url);}
      url=''; file=null; samplePath=''; sourceReady=false; sourceFps=24;
      resetResult(); resetExtra(); resetProof(); stage.hidden=panel.hidden=retryButton.hidden=meter.hidden=true;
      el('still-plate').hidden=false; el('video-options').open=false;
      updateRange(); controls();
    }
    async function load(next,sampleURL) {
      if (!next) return;
      clear(); setPreset(); stage.hidden=panel.hidden=false;
      const current=new AbortController();
      loading=current; file=next; samplePath=sampleURL || '';
      el('movie-caption').textContent=next.name;
      meter.removeAttribute('value'); meter.hidden=false;
      controls(); status('Reading video…');
      try {
        let input=next;
        if (sampleURL) {
          // A static host may omit byte ranges. Local Blob URLs stay seekable
          // through the entire bundled study, just like user-selected files.
          const response=await fetch(sampleURL,{signal:current.signal});
          if (!response.ok) throw Error('The ribbon study could not be loaded.');
          input=await response.blob();
        }
        current.signal.throwIfAborted();
        url=URL.createObjectURL(input);
        const [,rate]=await Promise.all([openVideo(preview,url,current.signal),RodeoVideoRate.detect(input,current.signal)]);
        current.signal.throwIfAborted();
        sourceFps=rate;
        sourceReady=true;
        slider.max=String(Math.max(0,Math.ceil(preview.duration*100)/100-.01));
        sourceFrame(preview,next.name,Boolean(sampleURL));
        updateRange(); loading=null;
        await render('mp4',true);
      } catch (error) {
        if (!current.signal.aborted) {
          if (url) URL.revokeObjectURL(url);
          release(preview); url=''; sourceReady=false; meter.hidden=true; retryButton.hidden=false;
          status(error.message || 'Choose a video that this device can play.');
        }
      } finally {if (loading===current) loading=null;controls();}
    }
    async function position(shouldPrint) {
      if (!file || job) return;
      scrubbing?.abort();
      const current=new AbortController(); scrubbing=current;
      const time=Number(slider.value);
      el('video-time-value').textContent=seconds(time); updateRange();
      try {
        await seek(preview,time,current.signal);
        current.signal.throwIfAborted();
        if (shouldPrint) {
          printFrame(preview,file.name+' · '+seconds(time));
          el('still-plate').scrollIntoView({block:'start'});
        }
      } catch (error) {if (!current.signal.aborted) status(error.message);}
      finally {if (scrubbing===current) scrubbing=null;}
    }
    function present(output,format,name) {
      resetProof();
      if (format!=='mp4') {
        resetExtra(); extraURL=URL.createObjectURL(output);
        link.href=extraSave.href=extraURL;extraSave.download=name;
        extraSave.textContent='Save '+format.toUpperCase(); extra.hidden=false;
        if (movie) player.hidden=result.hidden=false;
        extraSave.click();return;
      }
      resetResult(); outputURL=URL.createObjectURL(output);
      save.href=outputURL; save.download=name; result.hidden=false;
      movie=output; filename=name;
      player.muted=true; player.defaultMuted=true; player.playsInline=true;
      player.hidden=play.hidden=false; player.src=outputURL; player.load();
      save.textContent='Save to Files';
      share.hidden=!RodeoPhotos.canShareVideo(movie,filename);
      hint.textContent=share.hidden
        ? 'On iPhone, save the MP4 to Files, open it there, then tap Share and Save Video.'
        : 'Choose Save Video in the share sheet to add the movie to Photos.';
      play.textContent='Play print';
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) player.play().catch(()=>{});
    }
    async function render(format,whole=false) {
      if (!file || job || loading) return;
      scrubbing?.abort(); scrubbing=null;
      const current=new AbortController(), {signal}=current;
      job=current; controls(); resetProof();
      if (movie) {player.pause();player.hidden=result.hidden=true;}
      meter.hidden=false; retryButton.hidden=true;
      let press,writer;
      try {
        const plan=whole ? timeline(0,'rest',sourceFps,preview.duration,true) : planFromControls(format==='mp4');
        const motion=whole ? 'track' : el('video-motion').value;
        meter.max=plan.times.length; meter.value=0;
        status('Preparing '+plan.times.length+' frames. Keep the studio open while it prints.');
        press=await edition(signal,{motion,format});
        signal.throwIfAborted();
        const meta=press.metadata;
        el('movie-caption').textContent=[file.name,meta.agents.toLocaleString('en-US')+' agents',Math.round(meta.scale*100)+'%',seconds(plan.duration)].join(' · ');
        writer=format==='svg' ? animation(plan,file.name,meta) : rasterAnimation(format,plan,meta.paper,signal);
        // Once a frame has its own pixel buffer, the decoder can seek while the
        // worker prints it. Queue one seek and observe any rejection immediately.
        const decode=i=>{
          const time=plan.times[i], end=plan.times[i+1] ?? plan.start+plan.duration;
          // Read just inside the frame so rounded MP4 timestamps at 24 or
          // 23.976 fps can't select the preceding image on an exact boundary.
          return seek(preview,time+Math.min(.001,(end-time)/2),signal).catch(error=>error);
        };
        let decoded=decode(0), painted=-Infinity, lastStatus=-Infinity;
        for (const [i,time] of plan.times.entries()) {
          const error=await decoded;
          if (error) throw error;
          signal.throwIfAborted();
          const input=press.capture(preview,file.name+' · '+seconds(time));
          if (i+1<plan.times.length) decoded=decode(i+1);
          const sheet=await press.render(input);
          signal.throwIfAborted();
          if (sheet instanceof HTMLCanvasElement && performance.now()-painted>=350) {
            // The monitor is small. The encoder always receives the original print canvas.
            const ratio=Math.min(1,640/Math.max(sheet.width,sheet.height));
            const w=Math.max(1,Math.round(sheet.width*ratio)),h=Math.max(1,Math.round(sheet.height*ratio));
            if (proof.width!==w || proof.height!==h) {proof.width=w;proof.height=h;}
            proof.getContext('2d').drawImage(sheet,0,0,w,h);proof.hidden=false;painted=performance.now();
          }
          await writer.add(sheet,i);
          signal.throwIfAborted();
          meter.value=i+1;
          const now=performance.now();
          if (now-lastStatus>300 || i+1===plan.times.length) {
            status('Printed '+(i+1)+' of '+plan.times.length+' frames · '+seconds(time));
            lastStatus=now;
          }
        }
        status('Finishing '+format.toUpperCase()+'…');
        const output=await writer.blob();
        signal.throwIfAborted();
        const stem=file.name.replace(/\.[^.]+$/,'').replace(/[^\p{L}\p{N}_-]+/gu,'-').slice(0,70)||'clip';
        present(output,format,stem+'-raster-rodeo-'+fixed(plan.start)+'s.'+format);
        status('Ready · '+plan.times.length+' frames · '+seconds(plan.duration)+' · '+Number(plan.fps.toFixed(3))+' fps.');
        // Leave the source monitor on the frame selected in the advanced controls.
        preview.currentTime=Number(slider.value);
      } catch (error) {
        if (!signal.aborted) {if (movie) {resetProof();player.hidden=result.hidden=false;} retryButton.hidden=false;status(error.message||'The clip could not be printed.');}
      } finally {
        current.abort();
        writer?.close?.(); press?.close();
        if (job===current) {job=null;meter.hidden=true;controls();}
      }
    }
    el('video-file').addEventListener('change',event=>{
      const f=event.target.files[0];event.target.value='';load(f);
    });
    stopButton.addEventListener('click',cancel);
    retryButton.addEventListener('click',()=>{
      if (file) load(file,samplePath);
    });
    play.addEventListener('click',()=>{
      if (player.paused) {
        if (player.ended) player.currentTime=0;
        player.play().catch(()=>{hint.textContent='Try the native play control, or open the MP4 using Save to Files.';});
      } else player.pause();
    });
    player.addEventListener('play',()=>{play.textContent='Pause print';});
    player.addEventListener('pause',()=>{play.textContent=player.ended?'Replay print':'Play print';});
    player.addEventListener('ended',()=>{play.textContent='Replay print';});
    player.addEventListener('error',()=>{
      if (movie && player.hasAttribute('src')) hint.textContent='This player could not open the movie. Use Save to Photos or Save to Files to open the MP4.';
    });
    share.addEventListener('click',async()=>{
      if (!movie) return;
      const sharedMovie=movie;
      const outcome=await RodeoPhotos.shareVideo(movie,filename);
      if (movie===sharedMovie && outcome==='unavailable') hint.textContent='Save to Files, open the MP4 in Files, then tap Share and Save Video.';
    });
    slider.addEventListener('input',()=>position(false));
    frameButton.addEventListener('click',()=>position(true));
    movieButton.addEventListener('click',()=>render('mp4'));gifButton.addEventListener('click',()=>render('gif'));
    svgButton.addEventListener('click',()=>render('svg'));
    for (const id of ['video-duration','video-fps','video-motion']) el(id).addEventListener('change',()=>{
      cancel();updateRange();
      if (id==='video-motion') motionHelp.textContent=el(id).value==='track'
        ? trackingHelp : 'Run a fresh auction and choose emoji again for each frame.';
    });
    controls();
    return {clear,load,cancel,loadSample:()=>load({name:'Ribbon current'},'assets/ribbon-current.mp4')};
  }
  globalThis.PlateVideo=Object.freeze({mount,timeline,workerFrame,outputSize});
})();
