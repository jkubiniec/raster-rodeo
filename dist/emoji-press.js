// A local color neighborhood determines the artwork. Each winning agent makes
// its own reproducible choices among nearby pigments and eligible poses.
(() => {
  'use strict';

  const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
  const rounded = n => Math.round(n * 1e6) / 1e6;
  const palettes = new WeakMap();

  function hash(text) {
    let n = 2166136261;
    for (const c of String(text)) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
    return n >>> 0;
  }

  function mix(value) {
    let n = value | 0;
    n = Math.imul(n ^ (n >>> 16), 0x21f0aaad);
    n = Math.imul(n ^ (n >>> 15), 0x735a2d97);
    return (n ^ (n >>> 15)) >>> 0;
  }
  const unit = value => mix(value) / 4294967296;

  const linear = Float64Array.from({length:256}, (_,i) => {
    const s = i / 255;
    return s <= 0.04045 ? s / 12.92 : ((s+0.055)/1.055) ** 2.4;
  });

  function oklab([r,g,b]) {
    r = linear[r]; g = linear[g]; b = linear[b];
    const l = Math.cbrt(0.4122214708*r + 0.5363325363*g + 0.0514459929*b);
    const m = Math.cbrt(0.2119034982*r + 0.6806995451*g + 0.1073969566*b);
    const s = Math.cbrt(0.0883024619*r + 0.2817188376*g + 0.6299787005*b);
    return [0.2104542553*l + 0.793617785*m - 0.0040720468*s,
      1.9779984951*l - 2.428592205*m + 0.4505937099*s,
      0.0259040371*l + 0.7827717662*m - 0.808675766*s];
  }

  // Interpolating at fractional integral-image coordinates gives the exact
  // pixel-area contribution of the rectangle. Alpha weights source pigments
  // without compositing them onto the white output paper.
  function colorField({width,height,rgba}) {
    if (!Number.isInteger(width) || width < 1 || !Number.isInteger(height) || height < 1 ||
        !rgba || rgba.length !== width*height*4) throw new Error('Expected RGBA source pixels.');
    const stride = width+1;
    const sums = Array.from({length:4}, () => new Float64Array(stride*(height+1)));
    for (let y=0; y<height; y++) {
      const row = [0,0,0,0];
      for (let x=0; x<width; x++) {
        const i=(y*width+x)*4, dest=(y+1)*stride+x+1, alpha=rgba[i+3]/255;
        for (let c=0; c<4; c++) {
          row[c] += c===3 ? alpha : rgba[i+c]*alpha;
          sums[c][dest] = sums[c][dest-stride]+row[c];
        }
      }
    }
    function prefix(plane,x,y) {
      const col=Math.floor(x), row=Math.floor(y), i=row*stride+col;
      const dx=x-col, dy=y-row, j=i+(col<width ? 1 : 0), below=row<height ? stride : 0;
      const top=plane[i]+dx*(plane[j]-plane[i]);
      const bottom=plane[i+below]+dx*(plane[j+below]-plane[i+below]);
      return top+dy*(bottom-top);
    }
    return function mean(x,y,radius) {
      const left=clamp(x-radius,0,width), right=clamp(x+radius,0,width);
      const top=clamp(y-radius,0,height), bottom=clamp(y+radius,0,height);
      function area(plane) {
        return prefix(plane,right,bottom)-prefix(plane,left,bottom)-
          prefix(plane,right,top)+prefix(plane,left,top);
      }
      const weight=area(sums[3]);
      if (weight<=1e-9) return null;
      return [area(sums[0])/weight,area(sums[1])/weight,area(sums[2])/weight];
    };
  }

  function paletteIndex(entries) {
    const cached = palettes.get(entries);
    if (cached) return cached;
    const sameColor = new Map();
    entries.forEach((entry,index) => {
      if (!entry?.rgb || entry.rgb.length!==3 || ![...entry.rgb].every(Number.isFinite) || entry.coverage===0) return;
      const rgb=Array.from(entry.rgb, n => clamp(Math.round(n),0,255));
      const key=(rgb[0]<<16)|(rgb[1]<<8)|rgb[2];
      if (!sameColor.has(key)) sameColor.set(key,{lab:oklab(rgb),variants:[],key});
      sameColor.get(key).variants.push({index,coverage:clamp(entry.coverage??0.65,0.01,1),group:hash(entry.group??'')});
    });
    if (!sameColor.size) throw new Error('Choose a catalog containing printable emoji.');
    function build(groups) {
      if (!groups.length) return null;
      const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
      for (const {lab} of groups) for (let i=0;i<3;i++) {
        min[i]=Math.min(min[i],lab[i]); max[i]=Math.max(max[i],lab[i]);
      }
      const spans=max.map((n,i)=>n-min[i]);
      const axis=spans.indexOf(Math.max(...spans));
      groups.sort((a,b)=>a.lab[axis]-b.lab[axis] || a.key-b.key);
      const mid=groups.length>>>1;
      return {axis,group:groups[mid],left:build(groups.slice(0,mid)),right:build(groups.slice(mid+1))};
    }
    const tree=build([...sameColor.values()]);
    palettes.set(entries,tree);
    return tree;
  }

  function nearestColors(tree,rgb) {
    const target=oklab(rgb), best=[];
    // Search all three perceptual dimensions. The far branch is excluded only
    // when its closest possible point is farther than the current shortlist.
    function visit(node) {
      if (!node) return;
      const {lab}=node.group;
      const delta=target[node.axis]-lab[node.axis];
      const d=(target[0]-lab[0])**2+(target[1]-lab[1])**2+(target[2]-lab[2])**2;
      if (best.length<10 || d<best[best.length-1].d) {
        let i=best.length;
        while (i && best[i-1].d>d) i--;
        best.splice(i,0,{d,group:node.group});
        if (best.length>10) best.pop();
      }
      visit(delta<0 ? node.left : node.right);
      if (best.length<10 || delta*delta<=best[best.length-1].d) visit(delta<0 ? node.right : node.left);
    }
    visit(tree);
    for (const item of best) item.d=Math.sqrt(item.d);
    return best;
  }

  function choose(shortlist,site,key,familyKey) {
    const targetCoverage=clamp(0.29+0.47*site.tone+0.27*unit(key^0x89166d0e),0,1);
    let chosen=null, best=Infinity;
    const nearest=shortlist[0].d;
    for (const item of shortlist) {
      // Personal preferences break close color matches without choosing a
      // radically different pigment on a saturated or neutral source patch.
      if (item.d>nearest+0.035) break;
      const {variants,key:color}=item.group;
      const start=mix(key^color)%variants.length;
      const samples=Math.min(variants.length,5);
      for (let j=0;j<samples;j++) {
        // Every equal-colored catalog entry can be selected, even if thousands
        // share the same RGB. No scan through that entire tie group is needed.
        const v=variants[(start+Math.floor(j*variants.length/samples))%variants.length];
        const score=item.d+0.022*Math.abs(v.coverage-targetCoverage)+
          0.007*unit(v.group^familyKey)+0.010*unit(key^Math.imul(v.index+1,0x045d9f3b));
        if (score<best) { chosen=v; best=score; }
      }
    }
    return chosen;
  }

  function contourAngle(mean,site,rgb,key) {
    const distance=Math.max(1,site.pitch*0.76), radius=Math.max(0.55,distance*0.48);
    const west=mean(site.x-distance,site.y,radius)??rgb, east=mean(site.x+distance,site.y,radius)??rgb;
    const north=mean(site.x,site.y-distance,radius)??rgb, south=mean(site.x,site.y+distance,radius)??rgb;
    let xx=0, yy=0, xy=0;
    for (let c=0;c<3;c++) {
      const dx=east[c]-west[c], dy=south[c]-north[c];
      xx+=dx*dx; yy+=dy*dy; xy+=dx*dy;
    }
    const difference=Math.hypot(xx-yy,2*xy);
    const confidence=Math.min(1,Math.sqrt((xx+yy+difference)/2)/85)*difference/Math.max(1,xx+yy);
    let tangent=0.5*Math.atan2(2*xy,xx-yy)*180/Math.PI+90;
    if (tangent>90) tangent-=180;
    return Math.round((confidence*tangent+(2*unit(key^0x165667b1)-1)*(26-21*confidence))*10)/10;
  }

  function localColor(mean,site) {
    return mean(site.x,site.y,Math.max(0.48,site.pitch*0.29)) ?? [255,255,255];
  }

  const toRgb = values => values.map(v => clamp(Math.round(v),0,255));

  // Capture the alpha-weighted source color once per site. Every team uses the
  // same local sample for bidding, points, the exported pose and its rotation.
  function teamColors(analysis,source,entries) {
    if (analysis.width!==source.width || analysis.height!==source.height) {
      throw new Error('Color samples must align with printing sites.');
    }
    const colors=entries.map(entry=>{
      if (entry?.rgb?.length!==3 || !entry.rgb.every(Number.isFinite) || !Number.isFinite(entry.coverage) || entry.coverage<=0) {
        throw new Error('Each selected emoji needs a measured color and printable artwork.');
      }
      return oklab(toRgb(entry.rgb));
    });
    if (!colors.length) throw new Error('Choose at least one emoji team.');
    const mean=analysis.regions.length ? colorField(source) : null;
    const samples=new Array(analysis.regions.length), labs=new Array(samples.length);
    for (const site of analysis.regions) {
      samples[site.id]=localColor(mean,site);
      labs[site.id]=oklab(toRgb(samples[site.id]));
    }
    // Do not build a sites-by-teams table. This runs once per team per round,
    // outside the individual bidder loop. All entries live in the same OKLab.
    function fit(region,family) {
      const a=labs[region], b=colors[family];
      const dl=a[0]-b[0], da=a[1]-b[1], db=a[2]-b[2];
      return Math.max(0,1-2*Math.sqrt(dl*dl+da*da+db*db));
    }
    return {mean,samples,fit};
  }

  function render(analysis,moves,source,entries,{seed=0,markScale=1,emojiTeams=false,colors}={}) {
    const {regions}=analysis;
    if (moves.length!==regions.length) throw new Error('Each printing site needs exactly one winning agent.');
    if (!regions.length) return [];
    if (analysis.width!==source.width || analysis.height!==source.height) throw new Error('Color samples must align with printing sites.');
    const teams=emojiTeams ? (colors ?? teamColors(analysis,source,entries)) : null;
    const mean=teams ? teams.mean : colorField(source), tree=teams ? null : paletteIndex(entries);
    const base=hash(seed), scale=Number.isFinite(markScale) ? clamp(markScale,0.5,3) : 1;
    const shortlistCache=new Map(), placements=new Array(regions.length);
    for (const {region,agent,family} of moves) {
      const site=regions[region];
      if (!site || placements[region] || site.id!==region) throw new Error('Invalid or duplicate winning site.');
      const key=mix(base^Math.imul(agent+1,0x85ebca6b));
      const familyKey=mix(base^Math.imul(family+1,0x27d4eb2d));
      const local=teams ? teams.samples[region] : localColor(mean,site);
      const rgb=toRgb(local);
      let choice;
      if (teams) {
        if (!Number.isInteger(family) || !entries[family]) throw new Error('The winning team needs a selected emoji.');
        choice={index:family,coverage:clamp(entries[family].coverage,0.01,1)};
      } else {
        const color=(rgb[0]<<16)|(rgb[1]<<8)|rgb[2];
        if (!shortlistCache.has(color)) shortlistCache.set(color,nearestColors(tree,rgb));
        choice=choose(shortlistCache.get(color),site,key,familyKey);
      }
      const angle=contourAngle(mean,site,local,key);
      const radians=angle*Math.PI/180;
      const agentScale=0.77+0.48*unit(key^0x7f4a7c15);
      const room=analysis.field?.room(site.x,site.y) ??
        Math.min(site.x,source.width-site.x,site.y,source.height-site.y);
      const rotatedExtent=Math.abs(Math.cos(radians))+Math.abs(Math.sin(radians));
      const coverageScale=clamp(Math.sqrt(0.64/choice.coverage),0.88,1.2);
      const diameter=site.pitch*Math.sqrt(site.tone)*scale*agentScale*coverageScale;
      const size=Math.min(diameter,2*room/rotatedExtent);
      placements[region]={index:choice.index,x:site.x,y:site.y,size:rounded(size),
        angle,scale:rounded(agentScale),rgb};
    }
    return placements;
  }

  globalThis.PlateEmojiPress = Object.freeze({render,teamColors});
})();
