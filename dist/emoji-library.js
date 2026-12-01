// The browser and the press share the same measured palette and artwork.
(() => {
  'use strict';
  const base='assets/emoji/', chunks=new Map(), pageSize=24;
  let indexRequest,noticeRequest;
  async function json(path) {
    const response=await fetch(base+path);
    if (!response.ok) throw new Error('Could not load the local emoji catalog.');
    return response.json();
  }
  function catalog() {
    if (!indexRequest) indexRequest=json('index.json').then(async index=>{
      if (PlateAppleEmoji.available()) {
        const entries=await PlateAppleEmoji.prepare(index.entries);
        const printEntries=entries.filter(entry=>entry.apple);
        if (printEntries.length) return {...index,entries,printEntries,apple:true,
          attribution:'Emoji rendered with Apple Color Emoji on the device that made this print. Unicode Emoji '+index.version+' names and sequences © Unicode, Inc.'};
      }
      return {...index,printEntries:index.entries,apple:false};
    }).catch(error=>{indexRequest=null;throw error;});
    return indexRequest;
  }
  async function notices(palette) {
    if (!noticeRequest) noticeRequest=fetch(base+'NOTICE.txt').then(response=>{
      if (!response.ok) throw new Error('Could not load the emoji artwork credits.');
      return response.text();
    }).catch(error=>{noticeRequest=null;throw error;});
    const notice=await noticeRequest;
    if (!palette.apple) return notice;
    const unicode=notice.slice(notice.indexOf('Unicode data license\n'));
    return palette.attribution+'\n\n'+unicode;
  }
  async function artwork(entries) {
    const vectors=entries.filter(entry=>!entry.apple);
    for (const chunk of new Set(vectors.map(entry=>entry.chunk))) {
      if (!chunks.has(chunk)) chunks.set(chunk,json(chunk).catch(error=>{chunks.delete(chunk);throw error;}));
    }
    const result=new Map();
    await Promise.all(vectors.map(async entry=>{
      const drawing=(await chunks.get(entry.chunk))[entry.id];
      if (typeof drawing!=='string' || !drawing.length) throw new Error('Missing emoji drawing: '+entry.name);
      result.set(entry.id,drawing);
    }));
    let sliceStart=performance.now();
    for (const entry of entries) {
      if (!entry.apple) continue;
      result.set(entry.id,PlateAppleEmoji.artwork(entry));
      if (performance.now()-sliceStart>12) {
        await new Promise(resolve=>setTimeout(resolve,0));
        sliceStart=performance.now();
      }
    }
    return result;
  }
  const glyph=entry=>String.fromCodePoint(...entry.id.split('-').map(hex=>parseInt(hex,16)));
  function thumbnail(entry, drawingMarkup) {
    if (entry.apple) {
      const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
      icon.setAttribute('viewBox','0 0 36 36');
      icon.setAttribute('aria-hidden','true');
      icon.setAttribute('focusable','false');
      icon.innerHTML=drawingMarkup;
      return icon;
    }
    const image=document.createElement('img');
    image.alt=''; image.width=36; image.height=36;
    const svg='<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 36 36">'+drawingMarkup+'</svg>';
    image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
    return image;
  }
  function browse(onSelectionChange) {
    const el=id=>document.getElementById(id);
    const search=el('emoji-search'), category=el('emoji-category'), results=el('emoji-results');
    const chips=el('emoji-roster'), clear=el('clear-emoji-teams'), run=el('run-emoji-teams');
    const selection=new Map();
    let data=[], apple=false, page=0, revision=0;

    function selectionChanged() {
      const count=selection.size;
      for (const button of results.querySelectorAll('button[data-emoji-id]')) {
        button.setAttribute('aria-pressed',String(selection.has(button.dataset.emojiId)));
      }
      clear.disabled=count===0;
      run.textContent=count===0?'Run full catalog':count===1?'Run solo proof':'Run team match';
      el('emoji-roster-state').textContent=count===0?'Automatic matching from the full printable catalog.'
        :count===1?'One team selected for a solo proof.':count.toLocaleString('en-US')+' teams selected to compete.';
      onSelectionChange?.(Array.from(selection.values(),pick=>pick.entry));
    }
    function removePick(id, fromChip) {
      const {chip}=selection.get(id);
      const nearby=chip.nextElementSibling || chip.previousElementSibling;
      selection.delete(id);
      chip.remove();
      selectionChanged();
      if (fromChip) (nearby?.querySelector('button') || search).focus();
    }
    function togglePick(entry, icon) {
      if (selection.has(entry.id)) {
        removePick(entry.id,false);
        return;
      }
      const chip=document.createElement('li'), remove=document.createElement('button'), cross=document.createElement('span');
      remove.type='button';
      remove.setAttribute('aria-label','Remove '+entry.name);
      cross.setAttribute('aria-hidden','true'); cross.textContent='×';
      remove.append(icon.cloneNode(true),document.createTextNode(entry.name),cross);
      remove.addEventListener('click',()=>removePick(entry.id,true));
      chip.append(remove); chips.append(chip);
      selection.set(entry.id,{entry,chip});
      selectionChanged();
    }
    clear.addEventListener('click',()=>{
      selection.clear(); chips.replaceChildren();
      selectionChanged();
      search.focus();
    });
    async function render() {
      const ticket=++revision, query=search.value.trim().toLowerCase();
      const matches=data.filter(entry=>(!category.value || entry.group===category.value) &&
        (!query || entry.name.toLowerCase().includes(query) || glyph(entry).includes(query) || entry.id===query));
      const pages=Math.ceil(matches.length/pageSize);
      page=Math.max(0,Math.min(page,pages-1));
      const visible=matches.slice(page*pageSize,(page+1)*pageSize);
      el('emoji-count').textContent=matches.length.toLocaleString('en-US')+' of '+data.length.toLocaleString('en-US')+' emoji';
      el('emoji-prev').disabled=page===0;
      el('emoji-next').disabled=page+1>=pages;
      el('emoji-page').textContent=pages?'Page '+(page+1)+' of '+pages:'No matches';
      try {
        const art=await artwork(visible);
        if (ticket!==revision) return;
        const cards=document.createDocumentFragment();
        for (const entry of visible) {
          const item=document.createElement('li'), icon=thumbnail(entry,art.get(entry.id));
          item.dataset.artSource=entry.apple?'apple':'bundled';
          item.dataset.emojiId=entry.id;
          if (apple && !entry.apple) {
            const label=document.createElement('small'); label.className='emoji-reference';
            label.textContent='Reference only';
            item.className='reference-card';
            item.append(icon,document.createTextNode(entry.name),label);
          } else {
            const button=document.createElement('button');
            button.type='button'; button.dataset.emojiId=entry.id;
            button.setAttribute('aria-label',entry.name);
            button.setAttribute('aria-pressed',String(selection.has(entry.id)));
            button.append(icon,document.createTextNode(entry.name));
            button.addEventListener('click',()=>togglePick(entry,icon));
            item.append(button);
          }
          cards.append(item);
        }
        results.replaceChildren(cards);
      } catch {
        if (ticket===revision) el('emoji-count').textContent='The emoji artwork could not load. Change the search to retry.';
      }
    }
    async function load() {
      try {
        const palette=await catalog();
        data=palette.entries; apple=palette.apple;
        el('emoji-art-status').textContent=apple
          ? 'Apple Color Emoji · '+palette.printEntries.length.toLocaleString('en-US')+' available to print on this device. Reference-only entries show a bundled drawing.'
          : 'Twemoji and Noto Emoji · This device uses the bundled artwork. Open on an iPhone, iPad, or Mac with Apple Color Emoji for the iPhone artwork.';
        el('press-mode').querySelector('option[value="emoji"]').textContent=apple?'iPhone emoji raster':'Emoji raster';
        category.replaceChildren(new Option('All categories',''));
        for (const group of new Set(data.map(entry=>entry.group))) category.add(new Option(group,group));
        await render();
      } catch { el('emoji-count').textContent='The emoji catalog could not load. Search again to retry.'; }
    }
    function filter() { page=0; if (data.length) render(); else load(); }
    search.addEventListener('input',filter); category.addEventListener('change',filter);
    el('emoji-prev').addEventListener('click',()=>{page--;render();});
    el('emoji-next').addEventListener('click',()=>{page++;render();});
    load();
  }
  globalThis.PlateEmojiLibrary=Object.freeze({catalog,artwork,notices,browse,thumbnail});
})();
