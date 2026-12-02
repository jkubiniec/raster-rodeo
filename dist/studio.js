'use strict';
(() => {
  const el = id => document.getElementById(id);
  const screens = [
    {name:'Dot', icon:'dot', description:'Dot size follows the darkness of the source.'},
    {name:'Hatch', icon:'hatch', description:'Local tone and edges shape each hatch stroke.'},
    {name:'Stair', icon:'stair', description:'Stepped strokes build up the darker tones.'},
    {name:'Object Raster', icon:'object', description:'The selected artwork grows as the source darkens.'}
  ];
  const number = new Intl.NumberFormat('en-US');
  const ns = 'http://www.w3.org/2000/svg';
  const progress = el('progress');
  const play = el('play-match');
  const run = el('run-match');
  const save = el('export-svg'), savePng = el('export-png');
  let encodingPng = false;
  const dialog = el('proof-dialog');
  const strategies = [{name:'Highlights'}, {name:'Midtones'}, {name:'Shadows'}];
  let emojiDraft = [], submittedEmoji = [];
  let press=el('press-mode').value;
  const library = [...PlateClipArt, PlateMark.defaultMark];
  const presetCount = library.length;
  const markInkKeys = library.map(mark=>'shape/'+mark.name);
  const inkAssignments = new Map();
  for (const key of [...markInkKeys,...screens.map(team=>'screen/'+team.name)]) {
    inkAssignments.set(key,PlateInk.defaultColor(key));
  }
  const startingTeams = ['Swallow','Oak leaf','Hare'].map(name=>library.findIndex(mark=>mark.name===name));
  const choices = {teams:startingTeams, tones:null, single:null};
  let mode = el('mark-mode').value, selection = startingTeams.slice();
  const moviePreset = {population:10000, scale:285};
  const scales = {emoji:moviePreset.scale, teams:170, tones:100, single:100};
  let markRead = 0, readingMarks = false, scaleTimer = 0;
  let source = null, match = null, worker = null;
  let generation = 0, sourceGeneration = 0, decoding = false;
  let position = 0, clock = 0, videoPress, replayGif;

  function say(text) { el('status').textContent = text; }
  function svgNode(tag, attrs = {}) {
    const node = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
  }
  function newSheet(width, height, label, stamps = [], sheetID = '', onlySlot) {
    const node = svgNode('svg', {viewBox:'0 0 ' + width + ' ' + height, width, height,
      role:'img', 'aria-label':label, fill:'currentColor', style:'isolation:isolate', 'shape-rendering':'geometricPrecision'});
    const title = svgNode('title');
    title.textContent = label;
    node.append(title, svgNode('rect', {width, height, 'data-paper':'', fill:'#000000'}));
    if (stamps.length) {
      const defs = svgNode('defs');
      stamps.forEach((mark, slot) => {
        if (onlySlot !== undefined && onlySlot !== slot) return;
        const shape = svgNode('g', {id:sheetID+'-mark-'+slot, 'data-mark-name':mark.name});
        shape.innerHTML = mark.markup;
        PlateInk.prepare(shape);
        defs.append(shape);
      });
      node.append(defs);
    }
    return node;
  }
  function stampReferences(markup, sheetID) {
    return markup.replaceAll('href="#plate-mark-', 'href="#'+sheetID+'-mark-');
  }
  function markThumbnail(mark) {
    const svg = svgNode('svg', {viewBox:'-0.6 -0.6 1.2 1.2', 'aria-hidden':'true', focusable:'false'});
    svg.innerHTML = mark.markup;
    return svg;
  }
  function renderChoices() {
    const grid = el('mark-library');
    library.forEach((mark, index) => {
      let button = grid.children[index];
      if (!button) {
        button = document.createElement('button');
        button.type = 'button'; button.className = 'mark-choice';
        button.addEventListener('click', () => chooseMark(index));
        grid.append(button);
      }
      if (button._mark !== mark) {
        const label = document.createElement('span'); label.textContent = mark.name;
        button.replaceChildren(markThumbnail(mark), label);
        button._mark = mark;
      }
      button.setAttribute('aria-pressed', String(selection.includes(index)));
    });
    const chosen = selection.map(i=>library[i]);
    el('mark-preview').replaceChildren(markThumbnail(chosen[0]));
    el('mark-name').textContent = chosen.length===1 ? chosen[0].name : chosen.length+' shapes';
    el('mark-order').textContent = mode==='teams' ? 'In the match · '+chosen.map(mark=>mark.name).join(' · ')
      : mode==='tones' ? 'Light to dark · '+chosen.map((mark,i)=>(i+1)+'. '+mark.name).join('  ·  ') : '';
    el('mark-scale-value').textContent = el('mark-scale').value+'%';
    el('tile-overlap-value').textContent = el('tile-overlap').value+'%';
    const population = el('population');
    const minimum = press==='emoji' ? (emojiDraft.length || strategies.length) : mode==='teams' ? selection.length+(el('include-screens').checked?3:0) : 4;
    const first = population.options[0];
    const value = Number(population.value), wasMinimum = population.selectedIndex===0;
    first.value = String(minimum); first.textContent = number.format(minimum);
    for (const option of Array.from(population.options).slice(1)) option.disabled = Number(option.value)<=minimum;
    if (wasMinimum || value<=minimum) population.selectedIndex=0;
  }
  function chooseMark(index) {
    if (mode==='single') selection = [index];
    else if (!selection.includes(index)) selection = [...selection,index];
    else if (selection.length>1) selection = selection.filter(id=>id!==index);
    else return;
    el('mark-status').textContent = '';
    renderChoices();
    startMatch(false);
  }
  async function readMarks(files) {
    if (!files.length) return;
    const ticket = ++markRead;
    readingMarks = true; replayGif?.cancel(); stop(); controls();
    el('mark-status').textContent = 'Reading SVG artwork…';
    const added=[], errors=[];
    for (const file of files) {
      try {
        const mark = await PlateMark.read(file);
        if (ticket!==markRead) return;
        added.push(mark);
      } catch (error) {
        if (ticket!==markRead) return;
        errors.push(file.name+' — '+(error.message || 'Could not read the vector artwork.'));
      }
    }
    const indices = [];
    for (const mark of added) {
      let index = library.findIndex((entry,i)=>i>=presetCount && entry.name===mark.name && entry.markup===mark.markup);
      if (index<0) {
        index=library.length; library.push(mark);
        const key='import/'+mark.name+'/'+mark.markup;
        markInkKeys.push(key);
        inkAssignments.set(key,PlateInk.defaultColor(key,Array.from(inkAssignments.values())));
      }
      if (!indices.includes(index)) indices.push(index);
    }
    readingMarks = false;
    if (indices.length) {
      if (mode==='single') {
        if (indices.length>1) changeMode('tones');
        selection = indices;
      } else selection = [...new Set([...selection,...indices])];
      renderChoices();
      startMatch(false);
    }
    el('mark-status').textContent = errors.length ? errors.join(' ') :
      (indices.length===1 ? 'Imported '+added[0].name+'.' : 'Imported '+indices.length+' shapes.');
    controls();
  }
  function controls() {
    const busy = Boolean(worker) || decoding || readingMarks || Boolean(scaleTimer);
    const current=match?.press===press;
    run.disabled = !source || busy;
    el('run-emoji-teams').disabled = press!=='emoji' || run.disabled;
    play.disabled = !current || busy || !match.moves.length;
    progress.disabled = play.disabled;
    save.disabled = !current || busy;
    savePng.disabled = save.disabled || encodingPng;
    replayGif?.setAvailable(!play.disabled);
    el('inspect-shared').disabled = !current || busy;
    for (const button of el('solo-grid').children) button.disabled = !current || busy;
    el('shared-print').setAttribute('aria-busy', String(busy));
  }
  function stop() {
    cancelAnimationFrame(clock); clock = 0;
    play.textContent = match && position >= match.moves.length ? 'Replay match' : position ? 'Resume match' : 'Play match';
  }
  function cancelExports() {
    videoPress?.cancel();
    replayGif?.cancel();
  }
  function cancelWork() {
    replayGif?.cancel();
    generation++;
    if (worker) worker.terminate();
    worker = null;
    stop();
  }
  function toInk(image, preview = false, needTones = true, canvas = document.createElement('canvas')) {
    // A little white paper on a very thin image keeps its original proportions intact.
    const sw = image.videoWidth || image.naturalWidth, sh = image.videoHeight || image.naturalHeight;
    const scale = 768 / Math.max(sw, sh);
    const w = Math.max(1, Math.round(sw * scale));
    const h = Math.max(1, Math.round(sh * scale));
    const width = Math.max(16, w), height = Math.max(16, h);
    if (canvas.width!==width) canvas.width=width;
    if (canvas.height!==height) canvas.height=height;
    const context = canvas.getContext('2d', {willReadFrequently:true});
    context.clearRect(0,0,width,height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, Math.floor((width-w)/2), Math.floor((height-h)/2), w, h);
    const {data} = context.getImageData(0, 0, width, height);
    const tones = needTones ? new Uint8Array(width * height) : null;
    if (tones) for (let i=0; i<tones.length; i++) {
      const p = i*4;
      tones[i] = Math.round((255 - (0.2126*data[p] + 0.7152*data[p+1] + 0.0722*data[p+2]))*data[p+3]/255);
    }
    return {width, height, tones,rgba:data,...(preview ? {url:canvas.toDataURL('image/png')} : {})};
  }
  const imageStudies = {
    color: ['Scarlet Macaws', 'assets/macaws-source.jpg', 10000, 270, '#ffffff'],
    'great-wave': ['Under the Wave off Kanagawa', 'assets/great-wave-source.jpg', 10000, 225, '#ffffff'],
    carina: ['Carina in Infrared', 'assets/carina-source.jpg', 10000, 265, '#000000'],
    lava: ['Kīlauea Lava Fountain', 'assets/lava-source.jpg', 15000, 270, '#000000']
  };
  async function readImage(file,sample='color') {
    videoPress?.clear(); replayGif?.cancel();
    const ticket = ++sourceGeneration;
    decoding = true;
    stop(); controls(); say('Reading image…');
    const study = imageStudies[sample] || imageStudies.color;
    const url = file ? URL.createObjectURL(file) : study[1];
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      if (ticket !== sourceGeneration) return;
      if (!image.naturalWidth || !image.naturalHeight) throw new Error('Empty image');
      const frame = toInk(image);
      const name = file ? file.name : study[0];
      // Keep the last complete edition intact until the new source has a valid result.
      const previous = source;
      source = {...frame, name, url, local:Boolean(file)};
      el('sample-source').value=file?'imported':sample;
      decoding = false;
      if (previous?.local) URL.revokeObjectURL(previous.url);
      startMatch(false, Boolean(file));
    } catch {
      if (ticket !== sourceGeneration) return;
      say(file ? 'This image could not be read. Try a JPEG, PNG or WebP.' : 'Choose an image to start the press.');
    } finally {
      if (file && source?.url !== url) URL.revokeObjectURL(url);
      if (ticket === sourceGeneration) { decoding = false; controls(); }
    }
  }
  function importFile(file) {
    if (!file) return;
    if (file.type.startsWith('video/')) { videoPress.load(file); return; }
    if (!/\.(jpe?g|jfif|png|webp|gif|avif|bmp)$/i.test(file.name) &&
        !/^image\/(jpeg|png|webp|gif|avif|bmp|x-ms-bmp)$/i.test(file.type)) {
      say('Choose a JPEG, PNG, WebP, GIF, AVIF or BMP image.');
      return;
    }
    readImage(file);
  }
  function settings(teamEntries) {
    const seed = el('seed').valueAsNumber;
    const population = Number(el('population').value);
    if (!Number.isInteger(seed) || seed<0 || seed>4294967295) {
      say('Enter a whole-number seed from 0 through 4,294,967,295.'); el('seed').focus();
      return null;
    }
    if (press==='emoji') {
      const emojiTeams=teamEntries.length>0;
      const roster=emojiTeams ? teamEntries.map(entry=>({name:entry.name,emojiId:entry.id})) : strategies;
      return {press,population:Math.max(population,roster.length),seed,marks:[],mode:'emoji',roster,emojiTeams,teamEntries,
        markScale:Number(el('mark-scale').value)/100,tileOverlap:0,includeScreens:false};
    }
    const marks = selection.map(index=>library[index]);
    const includeScreens = mode==='teams' && el('include-screens').checked;
    const roster = mode==='teams' ? [
      ...(includeScreens ? screens.slice(0,3) : []),
      ...marks.map((mark,slot)=>({name:mark.name,slot,inkKey:markInkKeys[selection[slot]],
        description:'One shape, scaled by the darkness of the image.'}))
    ] : screens;
    const markScale = Number(el('mark-scale').value)/100;
    const tileOverlap = mode==='teams' ? Number(el('tile-overlap').value)/100 : 0;
    return {press,population, seed, marks, roster, mode, markScale, tileOverlap, includeScreens,
      markKeys:selection.map(index=>index<presetCount ? library[index].name : 'import/'+library[index].name+'/'+library[index].markup)};
  }
  async function preparePress(config) {
    let entries, markOptions;
    if (config.press==='emoji') {
      config.catalog=await PlateEmojiLibrary.catalog();
      config.notices=await PlateEmojiLibrary.notices(config.catalog);
      entries=config.emojiTeams ? config.teamEntries : config.catalog.printEntries;
      config.printEntries=entries;
      markOptions=config.emojiTeams
        ? {shapeTeams:true,markKeys:entries.map(e=>e.id),markCoverages:entries.map(e=>e.coverage),markScale:config.markScale}
        : {shapeTeams:true,markKeys:strategies.map(t=>t.name),markCoverages:[0.12,0.5,0.88],toneStrategies:true,markScale:1};
    } else {
      markOptions={markScale:config.markScale, markCoverages:config.marks.map(m=>m.coverage),markKeys:config.markKeys,
        shapeTeams:config.mode==='teams',includeScreens:config.includeScreens,tileOverlap:config.tileOverlap};
    }
    return {press:config.press,emojiTeams:config.emojiTeams,population:config.population,seed:config.seed,
      markScale:config.markScale,markOptions,entries};
  }
  function sendFrame(target, request, input) {
    const tones=input.tones.slice(), rgba=request.press==='emoji' ? input.rgba.slice() : undefined;
    target.postMessage({...request,width:input.width,height:input.height,tones,rgba},
      rgba ? [tones.buffer,rgba.buffer] : [tones.buffer]);
  }
  async function startMatch(animate, revealProofs = false, teamEntries = submittedEmoji) {
    cancelExports();
    clearTimeout(scaleTimer); scaleTimer = 0;
    const config = settings(teamEntries);
    if (!source || !config) { controls(); return; }
    el('still-plate').hidden=false;
    if (config.press==='emoji') submittedEmoji=teamEntries;
    cancelWork();
    const ticket = generation;
    const submitted = source;
    if (dialog.open) dialog.close();
    say('Sampling tone and edges…');
    const fail = message => {
      if (ticket !== generation) return;
      cancelWork(); controls(); say(message);
    };
    try {
      worker = new Worker('press-worker.js');
      controls();
      worker.onerror = () => fail('The press stopped. Run the match again, or try a different image.');
      worker.onmessage = async ({data}) => {
        if (ticket !== generation) return;
        if (data.phase === 'auction') say('Collecting bids from ' + number.format(config.population) + ' agents…');
        if (data.phase === 'drawing') say('Drawing proofs and blending the shared plate…');
        if (data.phase === 'error') fail('The press stopped. ' + data.message);
        if (data.phase === 'ready') {
          worker.terminate();
          try {
            await install(data, submitted, config, animate, revealProofs,ticket);
          } catch {
            fail('The drawing could not be displayed. Run a new match to retry.');
          }
        }
      };
      if (config.press==='emoji') say('Preparing the emoji palette…');
      const request = await preparePress(config);
      if (ticket===generation) sendFrame(worker, request, submitted);
    } catch {
      fail('The press could not start. Open the hosted studio or serve the source over HTTP.');
    }
  }
  function setIcon(icon, team, marks) {
    if (team.slot!==undefined) icon.append(markThumbnail(marks[team.slot]));
    else icon.classList.add(team.icon+'-icon');
  }
  function inkKey(team) { return team.inkKey ?? 'screen/'+team.name; }
  function printSettings() {
    const proof=document.querySelector('[name="ink-proof"]:checked').value;
    return {proof, paper:proof==='black' ? '#ffffff' : '#000000', blend:proof==='team' ? 'screen' : 'normal'};
  }
  function updateInks() {
    if (!match || match.press==='emoji') return;
    const {proof,paper,blend}=printSettings();
    match.shared.querySelector('[data-paper]').setAttribute('fill',paper);
    match.roster.forEach((team,i)=>{
      const assigned=inkAssignments.get(inkKey(team));
      const printed=proof==='team' ? assigned : proof==='white' ? '#ffffff' : '#000000';
      const layer=match.layers[i], solo=match.solos[i], fields=match.scoreFields[i];
      layer.setAttribute('color',printed);
      layer.style.mixBlendMode=blend;
      solo.setAttribute('color',printed);
      solo.querySelector('[data-paper]').setAttribute('fill',paper);
      fields.swatch.style.setProperty('--team-ink',assigned);
      fields.dot.style.setProperty('--team-ink',assigned);
    });
  }
  function inkSwatch(team) {
    const swatch=document.createElement('label'), input=document.createElement('input'), chip=document.createElement('span');
    swatch.className='team-ink-swatch'; swatch.title='Change '+team.name+' ink';
    chip.className='ink-chip'; chip.setAttribute('aria-hidden','true');
    input.type='color'; input.value=inkAssignments.get(inkKey(team));
    input.setAttribute('aria-label',swatch.title);
    const apply=()=>{
      cancelExports();
      if (inkAssignments.get(inkKey(team))===input.value) return;
      inkAssignments.set(inkKey(team),input.value);
      updateInks();
    };
    input.addEventListener('input',apply);
    input.addEventListener('change',apply);
    swatch.append(input,chip);
    return swatch;
  }
  async function sharedPlate(data, input, config, paper, artCache) {
    const {moves, proof} = data;
    const {roster} = config;
    const emoji=config.press==='emoji';
    const shared = newSheet(input.width, input.height, input.name + ' · shared plate', config.marks, 'pr-match');
    let emojiLayer, drawings;
    if (emoji) {
      shared.setAttribute('fill','#000000');
      shared.setAttribute('color','#000000');
      const used=Array.from(new Set(moves.map(m=>data.placements[m.region].index))).sort((a,b)=>a-b)
        .map(i=>config.printEntries[i]);
      const needed=artCache ? used.filter(entry=>!artCache.has(entry.id)) : config.emojiTeams ? config.teamEntries : used;
      if (!artCache || needed.length) drawings=await PlateEmojiLibrary.artwork(needed);
      const defs=svgNode('defs');
      for (const entry of used) {
        let shape=artCache?.get(entry.id);
        if (!shape) {
          shape=svgNode('g',{id:'pr-emoji-'+entry.id,'data-emoji-name':entry.name,
            'data-art-source':entry.apple?'apple':'bundled'});
          const centered=svgNode('g',{transform:'translate(-18 -18)'});
          centered.innerHTML=drawings.get(entry.id);
          shape.append(centered);
          artCache?.set(entry.id,shape);
        }
        defs.append(artCache ? shape.cloneNode(true) : shape);
      }
      shared.querySelector('[data-paper]').setAttribute('fill',paper);
      emojiLayer=svgNode('g',{'data-emoji-print':''});
      shared.append(defs,emojiLayer);
      config.usedEmoji=used.length;
    }
    // Each team's ink composites once where its own vectors overlap.
    const layers = emoji ? [] : roster.map((team,i)=>{
      const layer=svgNode('g',{'data-ink-layer':i, 'data-team-name':team.name});
      const title=svgNode('title'); title.textContent=team.name; layer.append(title);
      shared.append(layer);
      return layer;
    });
    const wins = Array(roster.length).fill(0);
    const groups = moves.map(move => {
      const team = roster[move.family];
      const g = svgNode('g', {'data-vector':move.region+1, 'data-family':team.name, 'data-team':team.name,
        'data-team-index':move.family, 'data-agent':move.agent+1});
      if (emoji) {
        const pose=data.placements[move.region], entry=config.printEntries[pose.index];
        if (config.emojiTeams) {
          g.dataset.teamId=team.emojiId;
          g.dataset.points=move.points;
          g.dataset.colorPoints=move.colorPoints;
        }
        g.dataset.emoji=entry.id; g.dataset.emojiName=entry.name;
        g.dataset.sourceColor='#'+pose.rgb.map(n=>Math.round(n).toString(16).padStart(2,'0')).join('');
        g.dataset.rotation=Number(pose.angle.toFixed(2)); g.dataset.scale=Number(pose.scale.toFixed(4));
        g.dataset.size=Number(pose.size.toFixed(3));
        g.append(svgNode('use',{href:'#pr-emoji-'+entry.id,
          transform:'translate('+pose.x.toFixed(3)+' '+pose.y.toFixed(3)+') rotate('+g.dataset.rotation+') scale('+(pose.size/36).toFixed(7)+')'}));
        emojiLayer.append(g);
      } else {
        g.innerHTML=stampReferences(proof.regions[move.region],'pr-match');
        if (team.icon && team.icon!=='object') PlateInk.prepare(g);
        layers[move.family].append(g);
      }
      wins[move.family]++;
      return g;
    });
    return {shared,layers,wins,groups,drawings};
  }
  async function install(data, input, config, animate, revealProofs, ticket) {
    const {summary,moves,proof}=data, {roster}=config, emoji=config.press==='emoji';
    const {shared,layers,wins,groups,drawings}=await sharedPlate(data,input,config,el('emoji-paper').value);
    if (ticket!==generation) return;
    worker=null;
    const cards = document.createDocumentFragment(), standings = document.createDocumentFragment();
    const scoreFields = [];
    const solos = emoji ? [] : proof.solos.map((markup,i) => {
      const team = roster[i], sheetID = 'pr-proof-'+i;
      const stamps = team.slot!==undefined || team.icon==='object' ? config.marks : [];
      const sheet = newSheet(input.width,input.height,team.name+' solo proof',stamps,sheetID,team.slot);
      const marks = svgNode('g');
      marks.innerHTML = stampReferences(markup,sheetID);
      if (team.icon && team.icon!=='object') PlateInk.prepare(marks);
      sheet.append(marks);
      const card = el('solo-template').content.firstElementChild.cloneNode(true);
      card.dataset.family = i;
      card.setAttribute('aria-label','Inspect '+team.name+' solo proof');
      card.querySelector('.proof-name').textContent = team.name;
      card.querySelector('.proof-description').textContent = team.description;
      setIcon(card.querySelector('.family-icon'),team,config.marks);
      const dot=document.createElement('span');
      dot.className='ink-dot'; dot.setAttribute('aria-hidden','true');
      card.querySelector('.proof-title').append(dot);
      const art = card.querySelector('.proof-art');
      art.id = 'family-'+i; art.append(sheet);
      cards.append(card);
      return sheet;
    });
    roster.forEach((team,i)=>{
      const row=document.createElement('div'), title=document.createElement('dt'), score=document.createElement('dd');
      const label=document.createElement('span'), detail=document.createElement('small');
      let swatch,dot;
      if (config.emojiTeams) {
        const entry=config.teamEntries[i], thumb=PlateEmojiLibrary.thumbnail(entry,drawings.get(entry.id));
        thumb.classList.add('emoji-team-thumbnail');
        title.append(thumb); row.dataset.teamId=entry.id;
      } else if (!emoji) {
        const icon=document.createElement('i');
        icon.className='family-icon'; icon.setAttribute('aria-hidden','true'); setIcon(icon,team,config.marks);
        swatch=inkSwatch(team); dot=cards.children[i].querySelector('.ink-dot');
        title.append(swatch,icon);
      }
      label.append(team.name,detail); title.append(label);
      score.id='family-score-'+i; row.append(title,score); standings.append(row);
      scoreFields.push({score,detail,swatch,dot});
    });
    el('source-preview').src = input.url;
    el('source-name').textContent = input.name;
    document.body.style.setProperty('--sheet-ratio',String(input.width/input.height));
    el('shared-print').replaceChildren(shared);
    el('solo-grid').replaceChildren(cards);
    el('team-standings').replaceChildren(standings);
    if (emoji) {
      el('press-help').querySelector('.emoji-only').textContent=config.emojiTeams
        ? 'Each agent bids for its team’s emoji, then sets its size and angle. Select a mark in Inspect print to see its team and color score.'
        : 'Each agent matches one emoji to the image’s local colors, then sets its size and angle. Select a mark in Inspect print to see how its agent chose it.';
      el('emoji-standings-title').textContent=config.emojiTeams ? (roster.length===1?'Solo team score':'Emoji team standings') : 'Strategy standings';
      el('emoji-strategy-hint').textContent=config.emojiTeams
        ? 'Each agent prints its team’s emoji once. Matching the image color earns up to 4 extra points. Contrast and nearby teammates also score.'
        : 'Highlights, Midtones and Shadows bid for different tones in the source image.';
    }
    match = {...config, summary, moves, groups, layers, shared, solos, scoreFields, wins,
      scores:summary.familyPoints.slice(),finalWins:wins.slice(), name:input.name};
    updateInks();
    position = moves.length;
    progress.max = moves.length; progress.value = position;
    setPosition(animate ? 0 : moves.length);
    controls();
    say(number.format(summary.agents)+' agents · '+number.format(summary.bids)+' bids · '+number.format(moves.length)+' vectors'+
      (emoji?' · '+number.format(config.usedEmoji)+' distinct emoji':''));
    if (animate && moves.length && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) startPlayback();
    else stop();
    if (revealProofs) el(emoji?'shared-heading':'proofs-heading').scrollIntoView({block:'start'});
  }
  function setPosition(next) {
    if (!match) return;
    const n = Math.max(0, Math.min(match.moves.length, next));
    for (let i = Math.min(position, n); i<Math.max(position, n); i++) {
      const move = match.moves[i], visible = i<n;
      match.wins[move.family]+=visible ? 1 : -1;
      match.scores[move.family]+=visible ? move.points : -move.points;
      if (visible) match.groups[i].removeAttribute('display');
      else match.groups[i].setAttribute('display','none');
    }
    position = n; progress.value = n;
    el('turn-count').textContent = number.format(n) + ' / ' + number.format(match.moves.length);
    progress.setAttribute('aria-valuetext', 'Vector ' + n + ' of ' + match.moves.length);
    const last = match.moves[n-1], scores = match.scores;
    const names = match.roster.map(team=>team.name);
    scores.forEach((score,i) => {
      const fields=match.scoreFields[i], agents=match.summary.teamAgents[i], wins=match.wins[i];
      fields.score.textContent = number.format(score);
      fields.detail.textContent = number.format(agents)+(agents===1?' agent':' agents')+' · '+number.format(wins)+(wins===1?' vector':' vectors');
    });
    const max = Math.max(...scores);
    el('current-winner').textContent = max ? names.filter((_,i)=>scores[i]===max).join(' / ') : '—';
    if (!last) {
      el('move-info').textContent = match.moves.length ? 'The plate is clear. The agents are bidding for their placements.' : 'This image produced an empty plate.';
    } else {
      let info = names[last.family]+' #'+number.format(last.agent+1)+' claimed vector '+number.format(last.region+1)+' with '+number.format(last.bid)+' credits.';
      if (match.press==='emoji') {
        const glyph=match.groups[n-1].dataset;
        info+=' It printed '+glyph.emojiName+' at '+glyph.rotation+'°.';
        if (match.emojiTeams) info+=' Color match '+last.colorPoints+'/4.';
      }
      if (last.runnerUp>=0) info += ' '+names[last.runnerUpFamily]+' #'+number.format(last.runnerUp+1)+' bid '+
        number.format(last.runnerUpBid)+(last.bid===last.runnerUpBid?' (seeded tiebreak).':'.');
      const champion = match.summary.champion;
      el('move-info').textContent = n===match.moves.length && champion
        ? 'Top agent · '+names[champion.family]+' #'+number.format(champion.agent+1)+' with '+number.format(champion.points)+' points.' : info;
    }
  }
  function startPlayback() {
    if (!match?.moves.length) return;
    stop();
    if (position>=match.moves.length) setPosition(0);
    const start = performance.now(), startAt = position;
    const interval = Math.min(250, Math.max(2, 20000/match.moves.length));
    play.textContent = 'Pause match';
    const frame = now => {
      const next = Math.min(match.moves.length, startAt + Math.floor((now-start)/interval));
      if (next !== position) setPosition(next);
      if (next >= match.moves.length) { stop(); return; }
      clock = requestAnimationFrame(frame);
    };
    clock = requestAnimationFrame(frame);
  }
  function embedLayerColors(sheet, roster=match.roster) {
    // Some SVG importers resolve currentColor inside <defs> before expanding
    // a <use>. Each definition belongs to one ink, so write that ink explicitly.
    function embed(art, ink) {
      for (const node of [art,...art.querySelectorAll('[fill="currentColor"], [stroke="currentColor"]')]) {
        if (node.getAttribute('fill')==='currentColor') node.setAttribute('fill',ink);
        if (node.getAttribute('stroke')==='currentColor') node.setAttribute('stroke',ink);
      }
    }
    for (const layer of sheet.querySelectorAll('[data-ink-layer]')) {
      const ink=layer.getAttribute('color');
      layer.setAttribute('fill',ink);
      embed(layer,ink);
      const team=roster[Number(layer.dataset.inkLayer)];
      if (team.slot!==undefined) {
        embed(sheet.querySelector('#pr-match-mark-'+team.slot),ink);
      }
      else if (team.icon==='object') {
        for (const mark of sheet.querySelectorAll('defs > [data-mark-name]')) embed(mark,ink);
      }
    }
    sheet.removeAttribute('fill');
  }
  function completedSheet() {
    const sheet = match.shared.cloneNode(true);
    sheet.querySelectorAll('[data-vector][display]').forEach(g=>g.removeAttribute('display'));
    if (match.press!=='emoji') embedLayerColors(sheet);
    return sheet;
  }
  function printBasename() {
    const stem=match.name.replace(/\.[a-z0-9]{1,5}$/i,'').replace(/[^\p{L}\p{N}_-]+/gu,'-').replace(/^-+|-+$/g,'').slice(0,90) || 'print';
    const type=match.emojiTeams?'emoji-teams':match.press==='emoji'?'emoji':printSettings().proof+'-ink';
    return stem+'-raster-rodeo-'+match.seed+'-'+type;
  }
  function completePrint(longEdge) {
    const sheet=completedSheet();
    const emoji=match.press==='emoji';
    const print=emoji ? {proof:'emoji',paper:sheet.querySelector('[data-paper]').getAttribute('fill'),blend:'normal'} : printSettings();
    const details=emoji ? {emojiRaster:{unicodeVersion:match.catalog.version,catalogSize:match.catalog.entries.length,
      mode:match.emojiTeams?'selected-teams':'full-catalog',
      selectedEmoji:match.teamEntries.map(entry=>({id:entry.id,name:entry.name})),
      printableEmoji:match.catalog.printEntries.length,artwork:match.catalog.apple?'Apple Color Emoji':'Twemoji and Noto Emoji',
      glyphFormat:match.catalog.apple?'embedded-png':'vector',
      distinctEmoji:match.usedEmoji,scale:match.markScale,attribution:match.catalog.attribution,licenses:match.notices}}
      : {objectRaster:{mode:match.mode,marks:match.marks.map(m=>m.name),scale:match.markScale,
        shapeOverlap:match.tileOverlap,includeScreens:match.includeScreens}};
    const metadata=svgNode('metadata');
    metadata.textContent=JSON.stringify({studio:'Raster Rodeo',version:8,image:match.name,seed:match.seed,print,
      ownership:'one-vector-per-agent',...details,teams:match.roster.map((team,i)=>({name:team.name,
        ...(team.emojiId?{emojiId:team.emojiId}:{}),
        ...(emoji?{}:{ink:inkAssignments.get(inkKey(team))}),
        agents:match.summary.teamAgents[i],vectors:match.finalWins[i],points:match.summary.familyPoints[i]})),
      agents:match.population,vectors:match.moves.length,bids:match.summary.bids,familyPoints:match.summary.familyPoints});
    if (emoji) {
      const credit=svgNode('desc');credit.textContent=match.catalog.attribution;sheet.insertBefore(credit,sheet.firstChild);
    }
    sheet.insertBefore(metadata,sheet.firstChild);
    if (sheet.querySelector('use')) {
      // Include SVG 1.1 links for vector editors as well as the SVG 2 href.
      const xlink='http://www.w3.org/1999/xlink';
      sheet.setAttributeNS('http://www.w3.org/2000/xmlns/','xmlns:xlink',xlink);
      for (const node of sheet.querySelectorAll('use[href], image[href]')) {
        node.setAttributeNS(xlink,'xlink:href',node.getAttribute('href'));
        // A glyph bitmap can be large. A single SVG 1.1 link works in browsers and vector editors.
        if (node.localName==='image') node.removeAttribute('href');
      }
    }
    const box=sheet.viewBox.baseVal;
    const scale=longEdge ? longEdge/Math.max(box.width,box.height) : 1;
    const width=Math.max(1,Math.round(box.width*scale)), height=Math.max(1,Math.round(box.height*scale));
    if (longEdge) {
      // Give the SVG decoder the final pixel dimensions, including its vector paths.
      sheet.setAttribute('width',width); sheet.setAttribute('height',height);
    }
    const text = '<?xml version="1.0" encoding="UTF-8"?>\n'+new XMLSerializer().serializeToString(sheet);
    const blob=new Blob([text],{type:'image/svg+xml;charset=utf-8'});
    return {blob,basename:printBasename(),width,height,paper:print.paper};
  }
  function saveBlob(blob,name) {
    const url=URL.createObjectURL(blob);
    try {
      const link=document.createElement('a');
      link.href=url; link.download=name;
      document.body.append(link);
      try { link.click(); } finally { link.remove(); }
    } finally { setTimeout(()=>URL.revokeObjectURL(url),30000); }
  }
  function download() {
    if (!match || save.disabled) return;
    try {
      const {blob,basename}=completePrint();
      saveBlob(blob,basename+'.svg');
    } catch { say('The SVG could not be exported. Try exporting the print again.'); }
  }
  async function downloadPng() {
    if (!match || savePng.disabled) return;
    encodingPng=true; controls();
    savePng.textContent='Exporting PNG…'; savePng.setAttribute('aria-busy','true');
    const status=el('export-status');
    status.textContent='Preparing the complete PNG print.';
    let url;
    try {
      const {blob,basename,width,height,paper}=completePrint(2048);
      const image=new Image();
      url=URL.createObjectURL(blob); image.src=url;
      await image.decode();
      const canvas=document.createElement('canvas');
      canvas.width=width; canvas.height=height;
      const ctx=canvas.getContext('2d',{alpha:false});
      if (!ctx) throw Error('Canvas unavailable');
      // Rounded aspect ratios can leave a fractional pixel outside the SVG paper.
      ctx.fillStyle=paper; ctx.fillRect(0,0,width,height);
      ctx.drawImage(image,0,0,width,height);
      const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      if (!png) throw Error('PNG encoding failed');
      const name=basename+'.png';
      if (!RodeoPhotos.present(png,name)) saveBlob(png,name);
      status.textContent='Prepared a '+width+' by '+height+' pixel PNG.';
    } catch {
      const message='The PNG could not be exported. Try the PNG again or save the SVG.';
      status.textContent=message; say(message);
    } finally {
      if (url) URL.revokeObjectURL(url);
      encodingPng=false;
      savePng.textContent='Export PNG'; savePng.removeAttribute('aria-busy'); controls();
    }
  }
  el('sample-source').addEventListener('change',e=>{
    if (e.target.value==='motion') {
      ++sourceGeneration; decoding=false; cancelExports(); controls();
      videoPress.loadSample();
    } else readImage(null,e.target.value);
  });
  el('emoji-paper').addEventListener('change',event=>{
    cancelExports();
    const paper=event.target.value;
    document.body.style.setProperty('--emoji-paper',paper);
    if (match?.press==='emoji') match.shared.querySelector('[data-paper]').setAttribute('fill',paper);
  });
  el('press-mode').addEventListener('change',()=>{
    scales[press==='emoji'?'emoji':mode]=Number(el('mark-scale').value);
    press=el('press-mode').value; document.body.dataset.pressMode=press;
    el('mark-scale').max=press==='emoji'||mode==='teams'?300:150;
    el('mark-scale').value=scales[press==='emoji'?'emoji':mode];
    renderChoices(); startMatch(false);
  });
  el('file-input').addEventListener('change', e => {
    const file = e.target.files[0]; e.target.value = ''; importFile(file);
  });
  el('mark-input').addEventListener('change', e=>{
    const files=Array.from(e.target.files); e.target.value=''; readMarks(files);
  });
  function changeMode(next) {
    choices[mode]=selection.slice(); scales[mode]=Number(el('mark-scale').value);
    selection=choices[next]?.slice() ?? (next==='single' ? selection.slice(0,1) : selection.slice());
    mode=next; el('mark-mode').value=next;
    el('mark-scale').max = next==='teams' ? 300 : 150;
    el('mark-scale').value = scales[next];
  }
  el('mark-mode').addEventListener('change',()=>{
    changeMode(el('mark-mode').value);
    el('mark-status').textContent = '';
    renderChoices(); startMatch(false);
  });
  el('include-screens').addEventListener('change',()=>{ renderChoices(); startMatch(false); });
  function tune() {
    cancelExports();
    el('mark-scale-value').textContent=el('mark-scale').value+'%';
    el('tile-overlap-value').textContent=el('tile-overlap').value+'%';
    clearTimeout(scaleTimer);
    cancelWork();
    scaleTimer=setTimeout(()=>startMatch(false),180); controls();
  }
  el('mark-scale').addEventListener('input',tune);
  el('tile-overlap').addEventListener('input',tune);
  const drop = el('drop-zone');
  let depth = 0;
  for (const eventName of ['dragenter','dragover','dragleave','drop']) drop.addEventListener(eventName, e => {
    e.preventDefault();
    if (eventName==='dragenter') depth++;
    if (eventName==='dragleave') depth = Math.max(0,depth-1);
    if (eventName==='drop') { depth = 0; importFile(e.dataTransfer.files[0]); }
    drop.classList.toggle('is-dragging',depth>0);
  });
  el('seed').min = '0'; el('seed').max = '4294967295';
  run.addEventListener('click',()=>startMatch(true,false,emojiDraft));
  el('run-emoji-teams').addEventListener('click',()=>startMatch(true,true,emojiDraft));
  [el('seed'),el('population')].forEach(field=>field.addEventListener('change',()=>{
    cancelExports();
    if (source && !worker) say('Run a new match to use these settings.');
  }));
  save.addEventListener('click',download);
  savePng.addEventListener('click',downloadPng);
  replayGif=RodeoReplayGif.mount({save:saveBlob,snapshot:()=>({
    sheet:completedSheet(),order:match.moves.map(move=>move.region+1),basename:printBasename()
  })});
  el('video-file').addEventListener('change',()=>replayGif.cancel());
  for (const radio of document.querySelectorAll('[name="ink-proof"]')) radio.addEventListener('change',()=>{ cancelExports(); updateInks(); });
  progress.addEventListener('input',()=>{setPosition(Number(progress.value));stop();});
  play.addEventListener('click',()=>{ if(clock) stop(); else startPlayback(); });
  document.querySelectorAll('.watch-link').forEach(link=>link.addEventListener('click',()=>{
    if (match && !clock && !play.disabled) startPlayback();
  }));
  let inspected=null;
  function returnInspectedSheet() {
    if (!inspected) return;
    inspected.placeholder.replaceWith(inspected.sheet);
    inspected=null;
  }
  function inspect(sheet, title) {
    returnInspectedSheet();
    el('detail-title').textContent=title;
    // Reuse the actual print. A 10,000-agent emoji plate can have many more
    // drawing elements inside its SVG instances than there are placements.
    const placeholder=document.createComment('Inspected proof');
    sheet.replaceWith(placeholder);
    inspected={sheet,placeholder};
    el('detail-print').replaceChildren(sheet);
    const info=el('detail-vector-info');
    info.hidden=sheet!==match.shared;
    info.textContent=info.hidden ? '' : 'Select a printed vector to see its agent.';
    el('detail-print').setAttribute('aria-label',title);
    el('proof-zoom').value = '1';
    el('detail-print').style.removeProperty('--proof-size');
    dialog.showModal();
  }
  el('detail-print').addEventListener('click',event=>{
    const vector=event.target.closest('[data-vector]');
    if (!vector) return;
    let info=vector.dataset.team+' agent #'+number.format(Number(vector.dataset.agent))+
      ' owns vector #'+number.format(Number(vector.dataset.vector))+'.';
    if (vector.dataset.emoji) {
      info+=vector.dataset.teamId ? ' It earned '+vector.dataset.colorPoints+'/4 color points for '+vector.dataset.sourceColor+
        ', rotated its team emoji ' : ' It chose '+vector.dataset.emojiName+' for '+vector.dataset.sourceColor+', rotated it ';
      info+=vector.dataset.rotation+'°, and scaled it to '+Math.round(100*Number(vector.dataset.scale))+'%.';
    }
    el('detail-vector-info').textContent=info;
  });
  el('solo-grid').addEventListener('click',event=>{
    const card=event.target.closest('.open-proof');
    if (!match || !card || card.disabled) return;
    const i=Number(card.dataset.family);
    inspect(match.solos[i],match.roster[i].name+' · solo proof');
  });
  el('inspect-shared').addEventListener('click',()=>{
    if (!match) return;
    stop();
    inspect(match.shared,'Shared plate · '+number.format(position)+' of '+number.format(match.moves.length)+' vectors');
  });
  el('proof-zoom').addEventListener('change',()=>{
    const panel = el('detail-print');
    const x = (panel.scrollLeft + panel.clientWidth / 2) / panel.scrollWidth;
    const y = (panel.scrollTop + panel.clientHeight / 2) / panel.scrollHeight;
    panel.style.setProperty('--proof-size',Number(el('proof-zoom').value)*100+'%');
    panel.scrollTo(x*panel.scrollWidth-panel.clientWidth/2,y*panel.scrollHeight-panel.clientHeight/2);
  });
  el('close-detail').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});
  dialog.addEventListener('close',()=>{if (!dialog.open) returnInspectedSheet();});
  function selectVideoFrame(video,name) {
    const frame=toInk(video,true);
    ++sourceGeneration;
    decoding=false;
    if (source?.local) URL.revokeObjectURL(source.url);
    source={...frame,name,local:false};
    el('sample-source').value='video';
    el('source-preview').src=frame.url;
    el('source-name').textContent=name;
  }
  videoPress = PlateVideo.mount({
    prepareMovie(study) {
      ++sourceGeneration;
      decoding=false;
      clearTimeout(scaleTimer); scaleTimer=0;
      cancelWork(); match=null;
      if (dialog.open) dialog.close();
      if (source?.local) URL.revokeObjectURL(source.url);
      source=null;
      for (const id of ['shared-print','solo-grid','team-standings']) el(id).replaceChildren();
      if (press!=='emoji') scales[mode]=Number(el('mark-scale').value);
      press='emoji'; el('press-mode').value=press; document.body.dataset.pressMode=press;
      const population=el('population');
      if (study) {
        population.value=String(study.population);
        el('emoji-paper').value=study.paper;
        document.body.style.setProperty('--emoji-paper',study.paper);
      } else if (Number(population.value)<moviePreset.population) {
        population.value=String(moviePreset.population);
      }
      scales.emoji=moviePreset.scale;
      el('mark-scale').max=300; el('mark-scale').value=moviePreset.scale;
      if (!el('seed').checkValidity() || !Number.isInteger(el('seed').valueAsNumber)) el('seed').value='17';
      renderChoices(); controls(); say('');
    },
    sourceFrame(video,name,sample) {
      selectVideoFrame(video,name);
      if (sample) el('sample-source').value=sample==='assets/concert-source.mp4'?'motion':'gallery-video';
      controls();
    },
    printFrame(video,name) {
      selectVideoFrame(video,name);
      startMatch(false,false,emojiDraft);
    },
    async edition(signal, {motion='independent',format='svg',dimensions}={}) {
      const config=settings(emojiDraft.slice());
      if (!config) throw new Error('Choose valid press settings before rendering a clip.');
      const inks=config.roster.map(team=>inkAssignments.get(inkKey(team)));
      const emoji=config.press==='emoji', proof=printSettings();
      const paper=emoji ? el('emoji-paper').value : proof.paper;
      const request=await preparePress(config);
      signal.throwIfAborted();
      const pressWorker=new Worker('press-worker.js');
      const tracking=emoji && motion==='track';
      const artCache=emoji ? new Map() : undefined;
      const sourceCanvas=document.createElement('canvas');
      let firstMoves=null, film=null, order=null, glyphs=null, geometry=null, lastFilmFrame=null;
      if (tracking) {request.motion='track';request.rasterMotion=format!=='svg';}
      return {
        metadata:{press:config.press,mode:config.emojiTeams?'selected-teams':config.mode,motion:tracking?'track':'independent',seed:config.seed,
          agents:config.population,scale:config.markScale,shapeOverlap:config.tileOverlap,includeScreens:config.includeScreens,
          paper,proof:emoji?'emoji':proof.proof,teams:config.roster.map((t,i)=>({name:t.name,emoji:t.emojiId,ink:inks[i]})),
          marks:config.marks.map(m=>m.name),attribution:config.catalog?.attribution,licenses:config.notices},
        capture(video,name) {
          const input=toInk(video,false,!firstMoves && !order,sourceCanvas);
          input.name=name;
          return input;
        },
        async render(input) {
          const advancing=Boolean(firstMoves || order);
          const data=await PlateVideo.workerFrame(pressWorker,()=>{
            if (!advancing) {sendFrame(pressWorker,request,input);return;}
            const transfer=[input.rgba.buffer];
            if (geometry) transfer.push(geometry.buffer);
            pressWorker.postMessage({motion:'track',width:input.width,height:input.height,rgba:input.rgba,geometry},transfer);
          },signal);
          if (data.geometry) {
            geometry=data.geometry;
            if (data.order) order=data.order;
            if (data.glyphs) glyphs=data.glyphs;
            if (data.held && lastFilmFrame) return lastFilmFrame;
          } else if (data.tracked) data.moves=firstMoves.filter(move=>data.placements[move.region]);
          else if (tracking && data.moves.length) firstMoves=data.moves;
          if (emoji && format!=='svg') {
            if (!film) {
              const size=dimensions || PlateVideo.outputSize(format,input.width,input.height);
              film=RodeoEmojiFilm.create({...size,entries:config.printEntries,paper,
                sourceWidth:input.width,sourceHeight:input.height,signal});
            }
            lastFilmFrame=await film.render(order || data.moves,glyphs || data.placements,geometry);
            return lastFilmFrame;
          }
          const {shared,layers}=await sharedPlate(data,input,config,paper,artCache);
          signal.throwIfAborted();
          if (!emoji) {
            shared.querySelector('[data-paper]').setAttribute('fill',paper);
            layers.forEach((layer,i)=>{
              layer.setAttribute('color',proof.proof==='team' ? inks[i] : proof.proof==='white' ? '#ffffff' : '#000000');
              layer.style.mixBlendMode=proof.blend;
            });
            embedLayerColors(shared,config.roster);
          }
          return shared;
        },
        close(){pressWorker.terminate();film?.close();sourceCanvas.width=sourceCanvas.height=0;}
      };
    }
  });
  PlateEmojiLibrary.browse(entries=>{ cancelExports(); emojiDraft=entries.slice(); renderChoices(); });
  document.body.dataset.pressMode=press;
  el('mark-scale').value=scales[press==='emoji'?'emoji':mode];
  const query=new URLSearchParams(location.search);
  const movingStudy=query.get('study'), print=query.get('print');
  if (!movingStudy && Object.hasOwn(imageStudies,print)) {
    const [, , population, scale, paper]=imageStudies[print];
    el('population').value=population;
    scales.emoji=scale;
    el('mark-scale').value=scale;
    el('emoji-paper').value=paper;
    document.body.style.setProperty('--emoji-paper',paper);
  }
  renderChoices(); controls();
  if (!movingStudy || !videoPress.loadSample(movingStudy)) {
    readImage(null, Object.hasOwn(imageStudies,print) ? print : 'color');
  }
})();
