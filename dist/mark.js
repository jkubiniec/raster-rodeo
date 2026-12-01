(() => {
  'use strict';

  const ns = 'http://www.w3.org/2000/svg';
  const xlink = 'http://www.w3.org/1999/xlink';
  const defaultMark = Object.freeze({
    name: 'Folded lozenge',
    markup: '<path fill="#000" fill-rule="evenodd" d="M-.5 .1 .03-.5 .5-.13 .21 .19 .12 .08 .13 .29-.06 .5Z M-.2 .03 .02-.22 .14-.13-.08 .12Z"/>',
    coverage: 0.4303
  });
  const lengths = { '': 1, px: 1, mm: 96 / 25.4, cm: 96 / 2.54, q: 96 / 101.6, in: 96, pt: 96 / 72, pc: 16 };
  const numeric = /[+-]?(?:\d*\.\d+|\d+\.?\d*)(?:e[+-]?\d+)?/ig;
  const shapes = {
    path: [], rect: ['x','y','width','height','rx','ry'], circle: ['cx','cy','r'],
    ellipse: ['cx','cy','rx','ry'], line: ['x1','y1','x2','y2'], polyline: [], polygon: []
  };
  const defaults = {
    fill: 'black', stroke: 'none', 'fill-rule': 'nonzero', 'fill-opacity': '1',
    'stroke-opacity': '1', 'stroke-width': '1', 'stroke-linecap': 'butt', 'stroke-linejoin': 'miter',
    'stroke-miterlimit': '4', 'stroke-dasharray': 'none', 'stroke-dashoffset': '0', visibility: 'visible'
  };
  const styleProperties = [...Object.keys(defaults), 'display', 'opacity', 'transform', 'clip-path', 'mask',
    'filter', 'marker-start', 'marker-mid', 'marker-end', 'marker', 'vector-effect', 'mix-blend-mode'];
  const ignored = new Set(['title','desc','metadata','style','defs','symbol','namedview']);
  const create = tag => document.createElementNS(ns, tag);
  const fail = message => { throw new Error(message); };
  const compact = number => String(Number(number.toPrecision(12)));

  function sequence(text) {
    const input = text.trim();
    const values = input.match(numeric) || [];
    if (input.replace(numeric, '').replace(/[\s,]/g, '') || values.some(n => !Number.isFinite(Number(n)))) {
      fail('The mark contains an invalid coordinate list.');
    }
    return values.map(Number);
  }
  function length(text, reference) {
    const value = String(text).trim().toLowerCase();
    const m = /^([+-]?(?:\d*\.\d+|\d+\.?\d*)(?:e[+-]?\d+)?)(%|[a-z]*)$/.exec(value);
    if (!m || (m[2] !== '%' && !Object.hasOwn(lengths, m[2]))) {
      fail('Use SVG coordinates, pixels, physical units or percentages for mark dimensions.');
    }
    const number = Number(m[1]) * (m[2] === '%' ? reference / 100 : lengths[m[2]]);
    if (!Number.isFinite(number)) fail('The mark contains a non-finite coordinate.');
    return number;
  }
  function fraction(text) {
    const value = String(text).trim();
    const n = value.endsWith('%') ? Number(value.slice(0, -1)) / 100 : Number(value);
    if (!Number.isFinite(n)) fail('The mark contains an invalid opacity.');
    return Math.min(1, Math.max(0, n));
  }
  function transform(text) {
    const counts = {matrix: [6], translate: [1,2], scale: [1,2], rotate: [1,3], skewX: [1], skewY: [1]};
    const parts = [];
    const leftovers = text.replace(/([A-Za-z]+)\s*\(([^()]*)\)/g, (_, key, args) => {
      const values = sequence(args);
      if (!counts[key]?.includes(values.length)) fail('Use ordinary SVG translate, scale, rotate, skew or matrix transforms.');
      parts.push(key + '(' + values.map(compact).join(' ') + ')');
      return '';
    });
    if (!parts.length || leftovers.replace(/[\s,]/g, '')) fail('The mark contains an unsupported transform.');
    return parts.join(' ');
  }

  function declarations(text) {
    const result = {};
    for (const item of text.split(';')) {
      const colon = item.indexOf(':');
      if (colon < 0) continue;
      const key = item.slice(0, colon).trim().toLowerCase();
      const value = item.slice(colon + 1).trim();
      if (value.includes('!important')) fail('Remove !important rules or export with presentation attributes.');
      if (styleProperties.includes(key)) result[key] = value;
      else if (['d','x','y','cx','cy','r','rx','ry','width','height','transform-origin'].includes(key)) {
        fail('Export the mark with geometry and transforms as SVG attributes.');
      }
    }
    return result;
  }
  function cssRules(root) {
    const rules = [];
    for (const style of root.getElementsByTagNameNS(ns, 'style')) {
      const css = style.textContent.replace(/\/\*[\s\S]*?\*\//g, '');
      if (/@/.test(css)) fail('The mark cannot use imported fonts, stylesheets or CSS at-rules.');
      const leftovers = css.replace(/([^{}]+)\{([^{}]*)\}/g, (_, selectors, body) => {
        const styles = declarations(body);
        for (const raw of selectors.split(',')) {
          const selector = raw.trim();
          if (!/^(?:\*|[a-z_][\w-]*)?(?:[.#][a-z_][\w-]*)*$/i.test(selector) || !selector) {
            fail('Use simple SVG class, ID or element styles, or export with presentation attributes.');
          }
          const rank = (selector.match(/#/g) || []).length * 10000 + (selector.match(/\./g) || []).length * 100
            + Number(/^[a-z]/i.test(selector));
          rules.push({ selector, styles, rank });
        }
        return '';
      });
      if (leftovers.trim()) fail('The mark contains an unsupported stylesheet.');
    }
    if (rules.length > 512) fail('Simplify the mark to fewer than 512 style rules.');
    return rules.sort((a, b) => a.rank - b.rank);
  }
  function viewBox(node) {
    if (!node.hasAttribute('viewBox')) return null;
    const box = sequence(node.getAttribute('viewBox'));
    if (box.length !== 4 || box[2] <= 0 || box[3] <= 0) fail('The SVG viewBox must have positive width and height.');
    return box;
  }

  function reconstruct(root) {
    const rules = cssRules(root);
    const ids = new Map(Array.from(root.querySelectorAll('[id]'), el => [el.id, el]));
    const colorCanvas = document.createElement('canvas').getContext('2d', {willReadFrequently:true});
    const colorCache = new Map([['none', 'none'], ['black', '#000'], ['currentcolor', '#000']]);
    const outlines = [];
    let visits = 0;
    let geometryCharacters = 0;
    function ink(value) {
      const text = value.trim().toLowerCase();
      if (colorCache.has(text)) return colorCache.get(text);
      if (!CSS.supports('color', text) || /(?:url|var|env|light-dark|attr)\s*\(/i.test(text) || /^(inherit|initial|unset|revert)/.test(text)) {
        fail('Use solid fills and strokes. Expand gradients, patterns or paint servers before importing.');
      }
      colorCanvas.clearRect(0, 0, 1, 1); colorCanvas.fillStyle = 'black'; colorCanvas.fillStyle = text;
      colorCanvas.fillRect(0, 0, 1, 1);
      const alpha = colorCanvas.getImageData(0, 0, 1, 1).data[3];
      const paint = alpha === 0 ? 'none' : alpha === 255 ? '#000' : 'rgba(0,0,0,' + compact(alpha / 255) + ')';
      colorCache.set(text, paint); return paint;
    }

    function build(node, into, inherited, viewport, refs, depth, instance = false) {
      const tag = node.localName;
      if (++visits > 12000 || depth > 60) fail('Simplify this mark before importing it.');
      if (node.namespaceURI !== ns || (ignored.has(tag) && !(tag === 'symbol' && instance))) return;
      const props = {};
      for (const key of styleProperties) if (node.hasAttribute(key)) props[key] = node.getAttribute(key);
      for (const rule of rules) if (node.matches(rule.selector)) Object.assign(props, rule.styles);
      Object.assign(props, declarations(node.getAttribute('style') || ''));
      if (props.display === 'none' || fraction(props.opacity ?? '1') === 0) return;
      for (const key of ['clip-path','mask','filter','marker','marker-start','marker-mid','marker-end','vector-effect','mix-blend-mode']) {
        if (props[key] && !['none','normal','initial','inherit'].includes(props[key])) {
          fail('Expand or flatten the mark’s ' + key + ' effect to ordinary vector shapes.');
        }
      }
      const styles = {...inherited};
      for (const key of Object.keys(defaults)) {
        if (props[key] != null && !['inherit','unset'].includes(props[key])) styles[key] = props[key] === 'initial' ? defaults[key] : props[key];
      }
      const group = create('g');
      if (props.transform && props.transform !== 'none') group.setAttribute('transform', transform(props.transform));
      if (props.opacity != null && fraction(props.opacity) < 1) group.setAttribute('opacity', compact(fraction(props.opacity)));
      into.append(group);
      if (tag === 'use') {
        const href = node.getAttribute('href') ?? node.getAttributeNS(xlink, 'href') ?? '';
        if (!href.startsWith('#') || !ids.has(href.slice(1))) fail('Use references must point to a symbol or shape inside this file.');
        const target = ids.get(href.slice(1));
        if (refs.includes(target)) fail('The mark has a circular symbol reference.');
        const x = length(node.getAttribute('x') || 0, viewport[0]), y = length(node.getAttribute('y') || 0, viewport[1]);
        let placement = create('g');
        placement.setAttribute('transform', 'translate(' + x + ' ' + y + ')');
        let childView = viewport;
        if (target.localName === 'symbol' || target.localName === 'svg') {
          const box = viewBox(target);
          if (box) {
            const w = length(node.getAttribute('width') || target.getAttribute('width') || viewport[0], viewport[0]);
            const h = length(node.getAttribute('height') || target.getAttribute('height') || viewport[1], viewport[1]);
            if (w <= 0 || h <= 0) return;
            const align = (target.getAttribute('preserveAspectRatio') || 'xMidYMid meet').trim();
            const [alignment, fit = 'meet'] = align.split(/\s+/);
            if (!/^(none|x(Min|Mid|Max)Y(Min|Mid|Max))$/.test(alignment) || !['meet','slice'].includes(fit)) {
              fail('The mark contains an unsupported symbol viewport.');
            }
            placement = create('svg');
            for (const [key,value] of Object.entries({x,y,width:w,height:h})) placement.setAttribute(key, compact(value));
            placement.setAttribute('viewBox',box.map(compact).join(' '));
            placement.setAttribute('preserveAspectRatio', alignment + ' ' + fit);
            if (target.getAttribute('overflow') === 'visible') placement.setAttribute('overflow','visible');
            childView = box.slice(2);
          }
        }
        group.append(placement);
        build(target, placement, styles, childView, [...refs,target], depth+1, true); return;
      }
      if (tag === 'g' || (tag === 'svg' && (node === root || instance)) || (tag === 'symbol' && instance)) {
        for (const child of node.children) build(child, group, styles, viewport, refs, depth+1);
        return;
      }
      if (!Object.hasOwn(shapes, tag)) fail('Unsupported SVG element <' + tag + '>. Convert it to ordinary vector paths before importing.');
      if (styles.visibility === 'hidden' || styles.visibility === 'collapse') return;
      const shape = create(tag);
      const diag = Math.hypot(...viewport) / Math.SQRT2;
      geometryCharacters += (node.getAttribute('d') || node.getAttribute('points') || '').length + 100;
      if (geometryCharacters > 2000000) fail('Simplify the mark or reduce the number of repeated symbols.');
      if (tag === 'path') {
        const d = node.getAttribute('d') || '';
        if (/[^MmZzLlHhVvCcSsQqTtAa0-9eE+.\s,-]/.test(d)) fail('The mark contains unsupported path data.');
        shape.setAttribute('d', d);
      } else if (tag === 'polygon' || tag === 'polyline') {
        const points = sequence(node.getAttribute('points') || '');
        if (points.length % 2) fail('Polygons and polylines need coordinate pairs.');
        shape.setAttribute('points', points.map(compact).join(' '));
      } else {
        for (const key of shapes[tag]) if (node.hasAttribute(key)) {
          const ref = key === 'r' ? diag : /^(?:x|cx|rx|width)/.test(key) ? viewport[0] : viewport[1];
          shape.setAttribute(key, compact(length(node.getAttribute(key), ref)));
        }
      }
      const fill = ink(styles.fill), stroke = ink(styles.stroke);
      const fillAlpha = fraction(styles['fill-opacity']), strokeAlpha = fraction(styles['stroke-opacity']);
      const strokeWidth = length(styles['stroke-width'], diag);
      const hasStroke = stroke !== 'none' && strokeAlpha > 0 && strokeWidth > 0;
      if ((!fillAlpha || fill === 'none' || tag === 'line') && !hasStroke) return;
      shape.setAttribute('fill', fillAlpha ? fill : 'none');
      if (fillAlpha < 1) shape.setAttribute('fill-opacity', compact(fillAlpha));
      if (!['evenodd','nonzero'].includes(styles['fill-rule'])) fail('The mark contains an unsupported fill rule.');
      if (styles['fill-rule'] === 'evenodd') shape.setAttribute('fill-rule','evenodd');
      let padding = 0;
      if (hasStroke) {
        shape.setAttribute('stroke', stroke); shape.setAttribute('stroke-width', compact(strokeWidth));
        if (strokeAlpha < 1) shape.setAttribute('stroke-opacity',compact(strokeAlpha));
        const miter = Number(styles['stroke-miterlimit']);
        if (!Number.isFinite(miter) || miter < 1) fail('The stroke miter limit must be at least one.');
        if (!['butt','round','square'].includes(styles['stroke-linecap']) || !['bevel','round','miter'].includes(styles['stroke-linejoin'])) {
          fail('Expand the custom stroke caps or joins before importing.');
        }
        for (const key of ['stroke-linecap','stroke-linejoin']) shape.setAttribute(key, styles[key]);
        shape.setAttribute('stroke-miterlimit', compact(miter));
        if (styles['stroke-dasharray'] !== 'none') {
          const dashes = styles['stroke-dasharray'].trim().split(/[\s,]+/).map(v=>length(v,diag));
          if (dashes.some(v=>v<0)) fail('Stroke dash lengths must be positive.');
          shape.setAttribute('stroke-dasharray',dashes.map(compact).join(' '));
        }
        shape.setAttribute('stroke-dashoffset', compact(length(styles['stroke-dashoffset'],diag)));
        padding = strokeWidth * (styles['stroke-linejoin'] === 'miter' && tag === 'path' ? miter : Math.SQRT2) / 2;
        if (['polygon','polyline','rect'].includes(tag) && styles['stroke-linejoin'] === 'miter') padding = Math.max(padding,strokeWidth*miter/2);
      }
      if (node.hasAttribute('pathLength')) {
        const n = Number(node.getAttribute('pathLength'));
        if (!Number.isFinite(n) || n <= 0) fail('The mark has an invalid path length.');
        shape.setAttribute('pathLength',compact(n));
      }
      group.append(shape); outlines.push({shape,padding});
    }
    const box = viewBox(root);
    const viewport = box ? box.slice(2) : [
      length(root.getAttribute('width') || 300, 300), length(root.getAttribute('height') || 150, 150)];
    const art = create('g'); build(root,art,defaults,viewport,[],0);
    return {art,outlines};
  }

  function measuringSquare(art, outlines) {
    const stage = create('svg'); stage.setAttribute('width','1'); stage.setAttribute('height','1');
    stage.style.cssText='position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;overflow:hidden';
    stage.append(art); document.body.append(stage);
    let left=Infinity, top=Infinity, right=-Infinity, bottom=-Infinity;
    try {
      const screenToStage=stage.getScreenCTM().inverse();
      for (const {shape,padding} of outlines) {
        const b=shape.getBBox(), m=screenToStage.multiply(shape.getScreenCTM());
        for (const x of [b.x-padding,b.x+b.width+padding]) for (const y of [b.y-padding,b.y+b.height+padding]) {
          const px=m.a*x+m.c*y+m.e, py=m.b*x+m.d*y+m.f;
          left=Math.min(left,px); right=Math.max(right,px); top=Math.min(top,py); bottom=Math.max(bottom,py);
        }
      }
    } finally { stage.remove(); }
    const side=Math.max(right-left,bottom-top)*1.01;
    if (!(side>0) || !Number.isFinite(side)) fail('This SVG has no visible vector ink. Expand the artwork and try again.');
    return {x:(left+right-side)/2,y:(top+bottom-side)/2,side};
  }

  async function rasterBounds(markup, square) {
    const size=640;
    const svg='<svg xmlns="'+ns+'" width="'+size+'" height="'+size+'" viewBox="'+
      [square.x,square.y,square.side,square.side].map(compact).join(' ')+'">'+markup+'</svg>';
    const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
    const img=new Image();
    try {
      img.src=url; await img.decode();
      const canvas=document.createElement('canvas'); canvas.width=size; canvas.height=size;
      const ctx=canvas.getContext('2d',{willReadFrequently:true}); ctx.drawImage(img,0,0);
      const data=ctx.getImageData(0,0,size,size).data;
      let left=size,top=size,right=-1,bottom=-1,total=0;
      for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
        const alpha=data[(y*size+x)*4+3]; if (!alpha) continue;
        total+=alpha;
        left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
      }
      if (!total) fail('This SVG has no measurable ink. Check the fills, stroke widths and opacity.');
      const pixel=square.side/size;
      return {cx:square.x+pixel*(left+right+1)/2,cy:square.y+pixel*(top+bottom+1)/2,
        side:pixel*Math.max(right-left+1,bottom-top+1),coverage:total/(255*size*size)};
    } finally { URL.revokeObjectURL(url); }
  }

  async function read(file) {
    if (!file || typeof file.text !== 'function') fail('Choose an SVG file to import.');
    if (file.size>1024*1024) fail('Simplify the mark to an SVG smaller than 1 MB.');
    const xml=await file.text();
    if (/<!ENTITY\s|<!DOCTYPE[^>]*\[|<\?xml-stylesheet/i.test(xml)) fail('Export a self-contained SVG with no XML entities or external stylesheets.');
    const doc=new DOMParser().parseFromString(xml,'image/svg+xml');
    const root=doc.documentElement;
    if (doc.getElementsByTagName('parsererror').length || root.localName!=='svg' || root.namespaceURI!==ns) {
      fail('This file is not a valid SVG. Export it as SVG and try again.');
    }
    if (root.getElementsByTagName('*').length>6000) fail('Simplify the mark to fewer than 6,000 SVG elements.');
    const {art,outlines}=reconstruct(root), square=measuringSquare(art,outlines);
    const markup=new XMLSerializer().serializeToString(art);
    const bounds=await rasterBounds(markup,square);
    const normalized='<g transform="matrix('+[1/bounds.side,0,0,1/bounds.side,-bounds.cx/bounds.side,-bounds.cy/bounds.side].map(compact).join(' ')+')">'+markup+'</g>';
    const {coverage}=await rasterBounds(normalized,{x:-.5,y:-.5,side:1});
    return {name:(file.name || 'Custom mark').replace(/\.svg$/i,'').trim() || 'Custom mark',markup:normalized,coverage};
  }

  globalThis.PlateMark=Object.freeze({defaultMark,read});
})();
