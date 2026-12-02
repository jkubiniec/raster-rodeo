// A film reuses decoded glyphs across its frames. Pack the glyphs into small
// transparent sheets so thousands of impressions can share a few canvas images.
(() => {
  'use strict';
  const maxBytes=32*1024*1024, padding=2;
  const yieldUI=()=>new Promise(resolve=>setTimeout(resolve,0));

  function create({entries,paper,width,height,sourceWidth,sourceHeight,signal}) {
    if (!Array.isArray(entries) || ![width,height,sourceWidth,sourceHeight].every(n=>Number.isInteger(n)&&n>0)) {
      throw Error('The emoji film needs a catalog and positive source and output dimensions.');
    }
    signal?.throwIfAborted();
    const canvas=document.createElement('canvas');
    canvas.width=width; canvas.height=height;
    const ctx=canvas.getContext('2d',{alpha:false});
    if (!ctx) throw Error('The browser could not open a film canvas.');
    // SVG defaults to xMidYMid meet; integer codec dimensions occasionally
    // leave a fraction of a pixel of extra paper along one side.
    const scale=Math.min(width/sourceWidth,height/sourceHeight);
    const left=(width-sourceWidth*scale)/2, top=(height-sourceHeight*scale)/2;
    const tiles=new Array(entries.length), peaks=new Float64Array(entries.length), sheets=[];
    let bytes=0,frameNumber=0,closed=false,drawing=false;

    function check() {
      signal?.throwIfAborted();
      if (closed) throw new DOMException('Emoji film closed.','AbortError');
    }
    function discard(page) {
      for (const index of page.indices) if (tiles[index]?.page===page) tiles[index]=null;
      bytes-=page.canvas.width*page.canvas.height*4;
      page.canvas.width=page.canvas.height=1;
    }
    function close() {
      if (closed) return;
      closed=true;signal?.removeEventListener('abort',close);
      sheets.forEach(discard); sheets.length=0;tiles.fill(null);
      canvas.width=canvas.height=1;
    }
    signal?.addEventListener('abort',close,{once:true});
    function trim() {
      if (bytes<=maxBytes) return;
      sheets.sort((a,b)=>a.used-b.used);
      while (sheets.length && bytes>maxBytes) discard(sheets.shift());
    }
    function slot(index,size) {
      let page=sheets.find(p=>p.size===size && p.indices.length<p.cols*p.cols);
      const cell=size+2*padding;
      if (!page) {
        const cols=Math.max(1,Math.floor(512/cell)), surface=document.createElement('canvas');
        surface.width=surface.height=cols*cell;
        const pen=surface.getContext('2d');
        if (!pen) throw Error('The browser could not cache emoji artwork.');
        pen.imageSmoothingQuality='high';
        page={canvas:surface,pen,size,cols,indices:[],used:frameNumber};
        sheets.push(page); bytes+=surface.width*surface.height*4;
      }
      const n=page.indices.length;
      page.indices.push(index);page.used=frameNumber;
      return {page,size,x:(n%page.cols)*cell+padding,y:Math.floor(n/page.cols)*cell+padding};
    }
    function resolution(entry,size) {
      // Native glyph artwork contains 128 pixels. Vectors can be rasterized at
      // higher resolution when a small population prints a handful of large marks.
      const ceiling=entry.apple ? 128 : 1024;
      // Pre-filter bitmaps near their projected size to retain fine ink tones.
      // Vector contours benefit from extra samples before a rotated draw.
      const target=entry.apple ? size*.75 : size*2;
      let pixels=entry.apple ? 8 : 32;
      while (pixels<ceiling && pixels<target) pixels*=2;
      return pixels;
    }
    function storeGlyph(index,size,image) {
      const tile=slot(index,size);
      tile.page.pen.drawImage(image,tile.x,tile.y,size,size);
      tiles[index]=tile;
    }
    async function load(index,size,markup) {
      check();
      const entry=entries[index];
      if (entry.apple) {
        const glyph=PlateAppleEmoji.raster(entry);
        if (!glyph) throw Error('Missing film artwork for '+entry.name+'.');
        storeGlyph(index,size,glyph);
        return;
      }
      if (typeof markup!=='string') throw Error('Missing film artwork for '+entry.name+'.');
      const url=URL.createObjectURL(new Blob([
        '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="'+size+'" height="'+size+'" viewBox="0 0 36 36">',
        markup,'</svg>'],{type:'image/svg+xml;charset=utf-8'}));
      const image=new Image();
      try {
        image.src=url; await image.decode(); check();
        storeGlyph(index,size,image);
      } finally { URL.revokeObjectURL(url); }
    }

    // A tracked raster reuses the first auction's region order and glyph
    // indices; geometry then holds four doubles (x, y, size, angle) per region.
    async function render(moves,placements,geometry=null) {
      check();
      if (drawing) throw Error('Wait for the current film frame to finish.');
      drawing=true;frameNumber++;
      try {
        const missing=new Map(), visibleGlyphs=[];
        peaks.fill(0);
        for (const move of moves) {
          const p=geometry ? null : placements[move.region];
          const diameter=geometry ? geometry[move*4+2] : p?.size;
          if (!(diameter>0)) continue;
          const index=geometry ? placements[move] : p.index;
          if (!entries[index]) throw Error('A frame refers to an unknown emoji.');
          if (!peaks[index]) visibleGlyphs.push(index);
          if (diameter>peaks[index]) peaks[index]=diameter;
        }
        for (const index of visibleGlyphs) {
          const size=resolution(entries[index],peaks[index]*scale), tile=tiles[index];
          if (tile) tile.page.used=frameNumber;
          if (!tile || tile.size<size) missing.set(index,size);
        }
        const indexes=Array.from(missing.keys());
        for (let i=0;i<indexes.length;i+=24) {
          check();
          const batch=indexes.slice(i,i+24);
          const artwork=await PlateEmojiLibrary.artwork(batch.map(index=>entries[index]).filter(entry=>!entry.apple));
          for (let j=0;j<batch.length;j+=6) {
            await Promise.all(batch.slice(j,j+6).map(index=>load(index,missing.get(index),artwork.get(entries[index].id))));
          }
          if (i+24<indexes.length) await yieldUI();
        }
        check();
        ctx.setTransform(1,0,0,1,0,0);
        ctx.fillStyle=paper;ctx.fillRect(0,0,width,height);
        let slice=performance.now();
        for (let i=0;i<moves.length;i++) {
          const region=geometry ? moves[i] : moves[i].region, slot=4*region;
          const p=geometry ? null : placements[region];
          const size=geometry ? geometry[slot+2] : p?.size;
          if (!(size>0)) continue;
          const tile=tiles[geometry ? placements[region] : p.index];
          const radians=(geometry ? geometry[slot+3] : p.angle)*Math.PI/180, diameter=size*scale;
          const a=Math.cos(radians)*diameter,b=Math.sin(radians)*diameter;
          const x=geometry ? geometry[slot] : p.x, y=geometry ? geometry[slot+1] : p.y;
          ctx.setTransform(a,b,-b,a,left+x*scale,top+y*scale);
          ctx.drawImage(tile.page.canvas,tile.x,tile.y,tile.size,tile.size,-.5,-.5,1,1);
          if (i%512===511 && performance.now()-slice>16) {await yieldUI();check();slice=performance.now();}
        }
        ctx.setTransform(1,0,0,1,0,0);
        trim();return canvas;
      } finally {drawing=false;}
    }
    return {render,close};
  }
  globalThis.RodeoEmojiFilm=Object.freeze({create});
})();
