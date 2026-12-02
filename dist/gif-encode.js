(() => {
  'use strict';
  const workerURL=new URL('gif-worker.mjs',document.currentScript.src);
  // Render the original artwork at print resolution for both kinds of GIF.
  function dimensions(width,height) {
    const scale=2048/Math.max(width,height);
    return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
  }
  function create({width,height,signal}) {
    if (![width,height].every(n=>Number.isInteger(n)&&n>0&&n<=65535)) throw Error('Choose valid GIF dimensions.');
    signal?.throwIfAborted();
    const worker=new Worker(workerURL,{type:'module'}), parts=[];
    let pending=null, closed=null, elapsedMs=0, writtenMs=0;
    function close(reason) {
      if (closed) return;
      closed=reason;
      worker.terminate();
      signal?.removeEventListener('abort',cancel);
      if (pending) { pending.reject(reason); pending=null; }
      parts.length=0;
    }
    function cancel() { close(new DOMException('GIF export canceled.','AbortError')); }
    worker.onmessage=({data})=>{
      if (!pending) return;
      if (data.error) { close(Error(data.error)); return; }
      parts.push(new Blob([data.packed]));
      const {resolve}=pending; pending=null; resolve();
    };
    worker.onerror=()=>close(Error('The local GIF encoder could not be loaded.'));
    signal?.addEventListener('abort',cancel,{once:true});
    async function addFrame(frame,delayMs) {
      if (closed) throw closed;
      if (pending) throw Error('Wait for the preceding GIF frame to finish.');
      if (!Number.isFinite(delayMs) || delayMs<=0 || delayMs>655350) throw Error('Choose a valid GIF frame duration.');
      let data;
      if (frame?.data && frame.width===width && frame.height===height && frame.data.length===width*height*4) {
        data=new Uint8ClampedArray(frame.data); // Keep caller-owned ImageData intact.
      } else {
        const context=frame?.getImageData ? frame : frame?.getContext?.('2d',{willReadFrequently:true});
        if (context?.canvas.width!==width || context.canvas.height!==height) throw Error('The GIF frame dimensions changed.');
        data=context.getImageData(0,0,width,height).data;
      }
      return new Promise((resolve,reject)=>{
        pending={resolve,reject};
        try {
          // GIF time is quantized to 10 ms. Carry the remainder so a 24 fps
          // clip alternates 40 and 50 ms holds and keeps its original duration.
          elapsedMs+=delayMs;
          const delay=Math.max(10,Math.round(elapsedMs/10)*10-writtenMs);
          writtenMs+=delay;
          worker.postMessage({rgba:data.buffer,width,height,delay,first:parts.length===0},[data.buffer]);
        } catch(error) { close(error); }
      });
    }
    async function finish() {
      if (closed) throw closed;
      if (pending || !parts.length) throw Error('Finish encoding the GIF frames before saving.');
      const blob=new Blob([...parts,new Uint8Array([0x3b])],{type:'image/gif'});
      close(Error('The GIF has already been saved.'));
      return blob;
    }
    return {addFrame,finish,cancel};
  }
  async function rasterize(sheet,width,height,paper,signal) {
    signal?.throwIfAborted();
    // Serialize at the destination resolution. Restore the caller's attributes
    // synchronously so a live proof is never resized on screen.
    const oldWidth=sheet.getAttribute('width'), oldHeight=sheet.getAttribute('height');
    let text;
    try {
      sheet.setAttribute('width',width); sheet.setAttribute('height',height);
      text=new XMLSerializer().serializeToString(sheet);
    } finally {
      if (oldWidth===null) sheet.removeAttribute('width'); else sheet.setAttribute('width',oldWidth);
      if (oldHeight===null) sheet.removeAttribute('height'); else sheet.setAttribute('height',oldHeight);
    }
    const url=URL.createObjectURL(new Blob([text],{type:'image/svg+xml;charset=utf-8'})), image=new Image();
    const abort=()=>image.removeAttribute('src');
    signal?.addEventListener('abort',abort,{once:true});
    try {
      image.src=url; await image.decode(); signal?.throwIfAborted();
      const canvas=document.createElement('canvas');
      canvas.width=width; canvas.height=height;
      const ctx=canvas.getContext('2d',{alpha:!paper,willReadFrequently:true});
      if (!ctx) throw Error('The browser could not draw this GIF frame.');
      if (paper) {ctx.fillStyle=paper;ctx.fillRect(0,0,width,height);}
      ctx.drawImage(image,0,0,width,height);
      return canvas;
    } catch(error) {
      signal?.throwIfAborted();
      throw error;
    } finally {signal?.removeEventListener('abort',abort);URL.revokeObjectURL(url);}
  }
  globalThis.RodeoGif=Object.freeze({dimensions,create,rasterize});
})();
