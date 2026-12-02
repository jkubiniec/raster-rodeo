// Each printing position belongs to one agent and produces one SVG impression.
(() => {
  'use strict';

  const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
  const number = n => String(Number(n.toFixed(6)));

  function randomGenerator(seed) {
    let state = 2166136261;
    for (const c of String(seed)) state = Math.imul(state ^ c.charCodeAt(0), 16777619);
    return () => {
      state = (state + 0x6d2b79f5) | 0;
      let n = Math.imul(state ^ state >>> 15, 1 | state);
      n ^= n + Math.imul(n ^ n >>> 7, 61 | n);
      return ((n ^ n >>> 14) >>> 0) / 4294967296;
    };
  }

  function inkField({width, height, tones}) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
        !tones || tones.length !== width * height) throw new Error('Expected one tone value per pixel.');
    const scale = tones.BYTES_PER_ELEMENT === 1 || tones.some(v => v > 1) ? 1 / 255 : 1;
    const stride = width + 1;
    const ink = new Float32Array(width * height);
    const mass = new Float64Array(stride * (height + 1));
    const clearance = new Uint32Array(ink.length);
    let left = width, top = height, right = 0, bottom = 0;
    for (let y = 0; y < height; y++) {
      let sum = 0;
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        const tone = ink[i] = clamp(tones[i] * scale, 0, 1);
        if (tone > 0) {
          // Density allocates more impressions to shadows. Size supplies the
          // remaining tonal variation so the lighter details still get marks.
          sum += Math.sqrt(tone);
          left = Math.min(left, x); right = Math.max(right, x + 1);
          top = Math.min(top, y); bottom = Math.max(bottom, y + 1);
          clearance[i] = Math.min(x + 1, width - x, y + 1, height - y);
          if (y && x && x + 1 < width) clearance[i] = Math.min(clearance[i],
            1 + Math.min(clearance[i - 1], clearance[i - width - 1], clearance[i - width], clearance[i - width + 1]));
        }
        const pos = (y + 1) * stride + x + 1;
        mass[pos] = sum + mass[pos - stride];
      }
    }
    // Chebyshev distance to paper. It bounds a square enclosing each motif,
    // including on narrow features and disconnected specks in a large raster.
    for (let y = height - 2; y >= 0; --y) {
      for (let x = width - 2; x > 0; --x) {
        const i = y * width + x;
        clearance[i] = Math.min(clearance[i], 1 + Math.min(clearance[i + 1], clearance[i + width - 1],
          clearance[i + width], clearance[i + width + 1]));
      }
    }

    function area(x0, y0, x1, y1) {
      return mass[y1 * stride + x1] - mass[y0 * stride + x1] -
        mass[y1 * stride + x0] + mass[y0 * stride + x0];
    }
    function sample(x, y) {
      return ink[clamp(Math.floor(y), 0, height - 1) * width + clamp(Math.floor(x), 0, width - 1)];
    }
    function room(x, y) {
      if (x < 0 || x >= width || y < 0 || y >= height) return 0;
      const px = Math.floor(x), py = Math.floor(y), layers = clearance[py * width + px];
      if (layers === 0) return 0;
      return layers - 1 + Math.min(x - px, px + 1 - x, y - py, py + 1 - y);
    }
    return {width, height, bounds:[left, top, right, bottom], total:mass[mass.length - 1], area, sample, room};
  }

  // Recursively divide the source by integrated ink mass. Empty rectangles
  // cost no sites. An over-subscribed single pixel becomes its own subpixel grid.
  function place(field, count, random) {
    const sites = [];
    const {area, sample, total} = field;
    function add(x, y) {
      const tone = sample(x, y);
      const pitch = Math.sqrt(total / (count * Math.sqrt(tone)));
      const radius = Math.max(1, pitch * 0.72);
      const west = sample(x - radius, y), east = sample(x + radius, y);
      const north = sample(x, y - radius), south = sample(x, y + radius);
      const gx = east - west, gy = south - north;
      const contrast = Math.max(tone, west, east, north, south) - Math.min(tone, west, east, north, south);
      const edge = Math.min(1, Math.hypot(gx, gy));
      const angle = edge > 0.025 ? Math.atan2(gy, gx) + Math.PI / 2 : -0.39;
      sites.push({id:sites.length, x, y, tone, contrast, edge, angle, pitch, threshold:random(), neighbors:[]});
    }
    function one(x0, y0, x1, y1, weight) {
      let lo = y0, hi = y1 - 1;
      const rowMass = weight * (0.2 + random() * 0.6);
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (area(x0, y0, x1, mid + 1) > rowMass) hi = mid;
        else lo = mid + 1;
      }
      const y = lo;
      lo = x0; hi = x1 - 1;
      const colMass = area(x0, y, x1, y + 1) * (0.2 + random() * 0.6);
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (area(x0, y, mid + 1, y + 1) > colMass) hi = mid;
        else lo = mid + 1;
      }
      add(lo + 0.24 + 0.52 * random(), y + 0.24 + 0.52 * random());
    }
    function divide(x0, y0, x1, y1, n, weight) {
      if (!n) return;
      if (n === 1) { one(x0, y0, x1, y1, weight); return; }
      const w = x1 - x0, h = y1 - y0;
      if (w === 1 && h === 1) {
        const rows = Math.max(1, Math.round(Math.sqrt(n)));
        for (let r = 0; r < rows; r++) {
          const cols = Math.round((r + 1) * n / rows) - Math.round(r * n / rows);
          for (let c = 0; c < cols; c++) add(x0 + (c + 0.25 + 0.5 * random()) / cols,
            y0 + (r + 0.25 + 0.5 * random()) / rows);
        }
        return;
      }
      const across = w >= h;
      const xm = across ? (x0 + x1) >>> 1 : x1;
      const ym = across ? y1 : (y0 + y1) >>> 1;
      const a = Math.max(0, area(x0, y0, xm, ym));
      const secondX = across ? xm : x0, secondY = across ? y0 : ym;
      const b = Math.max(0, area(secondX, secondY, x1, y1));
      const first = clamp(Math.round(n * a / (a + b)), 0, n);
      divide(x0, y0, xm, ym, first, a);
      divide(secondX, secondY, x1, y1, n - first, b);
    }
    if (total > 0) divide(...field.bounds, count, total);
    return sites;
  }

  // Spatial buckets split along their longest axis; a single dense pixel and
  // widely separated components both keep short buckets and bounded storage.
  function spatialBuckets(sites) {
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    for (const p of sites) {
      left = Math.min(left, p.x); right = Math.max(right, p.x);
      top = Math.min(top, p.y); bottom = Math.max(bottom, p.y);
    }
    const bucket = {left, right, top, bottom};
    if (sites.length <= 12) { bucket.sites = sites; return bucket; }
    const axis = right - left >= bottom - top ? 'x' : 'y';
    sites.sort((a, b) => a[axis] - b[axis] || a.id - b.id);
    const mid = sites.length >>> 1;
    bucket.a = spatialBuckets(sites.slice(0, mid));
    bucket.b = spatialBuckets(sites.slice(mid));
    return bucket;
  }

  function nearby(root, site) {
    const best = [];
    function lowerBound(b) {
      return Math.max(0, b.left - site.x, site.x - b.right) ** 2 +
        Math.max(0, b.top - site.y, site.y - b.bottom) ** 2;
    }
    function visit(b, bound) {
      if (best.length === 8 && bound > best[7].d) return;
      if (b.sites) {
        for (const other of b.sites) {
          if (other === site) continue;
          const d = (site.x - other.x) ** 2 + (site.y - other.y) ** 2;
          if (best.length === 8 && d >= best[7].d) continue;
          let j = best.length;
          while (j && best[j - 1].d > d) j--;
          best.splice(j, 0, {d, id:other.id});
          if (best.length > 8) best.pop();
        }
      } else {
        const da = lowerBound(b.a), db = lowerBound(b.b);
        if (da <= db) { visit(b.a, da); visit(b.b, db); }
        else { visit(b.b, db); visit(b.a, da); }
      }
    }
    visit(root, 0);
    return best.map(p => p.id);
  }

  function liesOnInk(a, b, field) {
    const steps = Math.ceil(2 * Math.max(Math.abs(a.x-b.x), Math.abs(a.y-b.y)));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (field.sample(a.x + t * (b.x-a.x), a.y + t * (b.y-a.y)) === 0) return false;
    }
    return true;
  }

  function analyze(input, population, seed = 0, options = {}) {
    if (!Number.isInteger(population) || population < 1 || population > 25000) {
      throw new RangeError('Choose between 1 and 25,000 printing positions.');
    }
    const field = inkField(input);
    const regions = place(field, population, randomGenerator(seed));
    if (regions.length) {
      const tree = spatialBuckets(regions.slice());
      for (const site of regions) {
        site.neighbors = nearby(tree, site).filter(id => liesOnInk(site, regions[id], field));
      }
    }
    const shapeTeams = options.shapeTeams === true;
    const screenCount = shapeTeams && !options.includeScreens ? 0 : 3;
    const markCount = options.markCoverages?.length || options.markKeys?.length || 1;
    const familyCount = shapeTeams ? screenCount + markCount : 4;
    const scale = Number.isFinite(options.markScale) ? clamp(options.markScale, 0.5, shapeTeams ? 3 : 1.5) : 1;
    const overlap = shapeTeams && Number.isFinite(options.tileOverlap) ? clamp(options.tileOverlap, 0, 1) : 0;
    return {width:input.width, height:input.height, field, regions, shapeTeams, screenCount, markCount,
      familyCount, scale, overlap, masks:options.markMasks || []};
  }

  function stamp(site, family, a, x, y, size) {
    if (family >= a.screenCount) {
      const slot = a.shapeTeams ? family - a.screenCount : Math.min(a.markCount - 1, Math.floor(site.tone * a.markCount));
      return '<use href="#plate-mark-' + slot + '" transform="translate(' + number(x) + ' ' + number(y) +
        ') scale(' + number(size) + ')"/>';
    }
    // Keep the corners of a rotated hatch or stair within the available paper.
    const screenSize = family === 0 ? size : 0.94 * size;
    const transform = 'translate(' + number(x) + ' ' + number(y) + ') rotate(' + number(site.angle * 180 / Math.PI) +
      ') scale(' + number(screenSize) + ')';
    let d;
    if (family === 0) d = 'M-.5 0a.5 .5 0 1 0 1 0a.5 .5 0 1 0 -1 0Z';
    else if (family === 1) d = 'M-.47 -.12L.46 -.12Q.5 -.12 .5 0Q.5 .12 .46 .12L-.47 .12Q-.5 .12 -.5 0Q-.5 -.12 -.47 -.12Z';
    else d = 'M-.46 .03H-.1V-.27H.44V-.05H.12V.25H-.46Z';
    return '<path fill="#000" transform="' + transform + '" d="' + d + '"/>';
  }

  function stencil(mask) {
    if (!mask?.length) return null;
    const side = Math.sqrt(mask.length);
    if (!Number.isInteger(side)) return null;
    let peak = 0;
    for (const value of mask) peak = Math.max(peak, value);
    const ink = Uint8Array.from(mask, value => Number(value > 0.48 * peak));
    const coverage = ink.reduce((sum, value) => sum + value, 0) / ink.length;
    return {side, ink, coverage};
  }

  function touching(p, q, firstMask, secondMask) {
    const left = Math.max(p.x-p.size/2, q.x-q.size/2), right = Math.min(p.x+p.size/2, q.x+q.size/2);
    const top = Math.max(p.y-p.size/2, q.y-q.size/2), bottom = Math.min(p.y+p.size/2, q.y+q.size/2);
    if (right <= left || bottom <= top) return false;
    if (!firstMask || !secondMask) {
      return Math.hypot(p.x-q.x, p.y-q.y) < 0.34 * (p.size+q.size);
    }
    // Search the intersection at each stencil cell's own spatial resolution.
    // Testing open rectangle intersections avoids accepting mere corner contact.
    const n = firstMask.side, m = secondMask.side;
    const minArea = 0.015 * Math.min(p.size ** 2 * firstMask.coverage, q.size ** 2 * secondMask.coverage);
    let sharedArea = 0;
    const x0 = p.x-p.size/2, y0 = p.y-p.size/2, u0 = q.x-q.size/2, v0 = q.y-q.size/2;
    const startX = Math.max(0, Math.floor((left-x0)*n/p.size)), endX = Math.min(n, Math.ceil((right-x0)*n/p.size));
    const startY = Math.max(0, Math.floor((top-y0)*n/p.size)), endY = Math.min(n, Math.ceil((bottom-y0)*n/p.size));
    for (let j = startY; j < endY; j++) for (let i = startX; i < endX; i++) {
      if (!firstMask.ink[j*n+i]) continue;
      const xL = Math.max(left,x0+i*p.size/n), xR = Math.min(right,x0+(i+1)*p.size/n);
      const yT = Math.max(top,y0+j*p.size/n), yB = Math.min(bottom,y0+(j+1)*p.size/n);
      for (let v=Math.max(0,Math.floor((yT-v0)*m/q.size)); v<Math.min(m,Math.ceil((yB-v0)*m/q.size)); v++) {
        for (let u=Math.max(0,Math.floor((xL-u0)*m/q.size)); u<Math.min(m,Math.ceil((xR-u0)*m/q.size)); u++) {
          if (secondMask.ink[v*m+u]) {
            const dx = Math.min(xR,u0+(u+1)*q.size/m) - Math.max(xL,u0+u*q.size/m);
            const dy = Math.min(yB,v0+(v+1)*q.size/m) - Math.max(yT,v0+v*q.size/m);
            sharedArea += Math.max(0,dx) * Math.max(0,dy);
            if (sharedArea > minArea) return true;
          }
        }
      }
    }
    return false;
  }

  function render(a, owners) {
    const sites = a.regions;
    if (!owners || owners.length !== sites.length) throw new Error('Each printing position needs an owner.');
    for (const family of owners) if (!Number.isInteger(family) || family < 0 || family >= a.familyCount) {
      throw new Error('Unknown printing family.');
    }
    const base = sites.map(site => Math.min(2 * a.field.room(site.x,site.y),
      site.pitch * Math.sqrt(site.tone)));
    const poses = sites.map((site,i) => {
      const multiplier = owners[i] >= a.screenCount ? a.scale : 1;
      let x = site.x, y = site.y, size = Math.min(base[i] * multiplier, 2 * a.field.room(x,y));
      if (a.overlap > 0) {
        const near = site.neighbors.find(id => owners[id] !== owners[i] &&
          Math.hypot(site.x-sites[id].x,site.y-sites[id].y) <= (base[i]+base[id]) * Math.max(1,a.scale));
        if (near !== undefined) {
          const other = sites[near], fraction = 0.24 * a.overlap;
          const nx = x + (other.x-x) * fraction, ny = y + (other.y-y) * fraction;
          const limit = 2 * a.field.room(nx,ny);
          if (limit >= size) { x = nx; y = ny; }
          size = Math.min(size * (1 + 0.55 * a.overlap), 2 * a.field.room(x,y));
        }
      }
      return {x,y,size};
    });
    const masks = a.masks.map(stencil);
    const regions = new Array(sites.length), partners = new Int32Array(sites.length).fill(-1);
    for (const site of sites) {
      const i = site.id, family = owners[i], p = poses[i];
      regions[i] = stamp(site,family,a,p.x,p.y,p.size);
      if (!a.shapeTeams || a.overlap === 0 || family < a.screenCount ||
          site.threshold > 0.76 * Math.sqrt(a.overlap)) continue;
      const match = site.neighbors.find(id => {
        const peer = owners[id];
        return peer !== family && peer >= a.screenCount &&
          touching(p,poses[id],masks[family-a.screenCount],masks[peer-a.screenCount]);
      });
      if (match !== undefined) partners[i] = match;
    }
    const solos = Array.from({length:a.familyCount}, (_, family) => sites.map((site,i) => {
      const size = Math.min(base[i] * (family >= a.screenCount ? a.scale : 1), 2 * a.field.room(site.x,site.y));
      return stamp(site, family, a, site.x, site.y, size);
    }).join(''));
    return {regions, solos, partners};
  }

  globalThis.PlateVectorPress = {analyze, render};
})();
