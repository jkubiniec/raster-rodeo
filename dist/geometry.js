// Original vector screens. Each mark lives in a curved, shared coordinate grid.
// Neighbouring screens therefore share a registration even where ownership changes.
(() => {
  'use strict';

  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const smooth = value => value * value * (3 - 2 * value);

  function seedNumber(seed) {
    let hash = 2166136261;
    for (const char of String(seed ?? 0)) {
      hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    }
    return hash >>> 0;
  }

  function noise(x, y, seed) {
    let hash = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ seed;
    hash = Math.imul(hash ^ (hash >>> 13), 1274126177);
    return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
  }

  function makeSampler(width, height, tones) {
    const stride = width + 1;
    const integral = new Float64Array(stride * (height + 1));
    // Typed bytes are always ink coverage. Float arrays may also contain
    // normalized coverage supplied by callers constructing a plate by hand.
    const scale = tones.BYTES_PER_ELEMENT === 1 || tones.some(value => value > 1) ? 1 / 255 : 1;
    for (let y = 0; y < height; ++y) {
      let sum = 0;
      for (let x = 0; x < width; ++x) {
        const i = (y + 1) * stride + x + 1;
        sum += clamp(tones[y * width + x] * scale, 0, 1);
        integral[i] = integral[i - stride] + sum;
      }
    }

    return function sample(x, y, radius) {
      x = clamp(x, 0.5, width - 0.5);
      y = clamp(y, 0.5, height - 0.5);
      const x0 = clamp(Math.floor(x - radius), 0, width - 1);
      const y0 = clamp(Math.floor(y - radius), 0, height - 1);
      const x1 = clamp(Math.ceil(x + radius), x0 + 1, width);
      const y1 = clamp(Math.ceil(y + radius), y0 + 1, height);
      const area = (x1 - x0) * (y1 - y0);
      return (integral[y1 * stride + x1] - integral[y0 * stride + x1]
        - integral[y1 * stride + x0] + integral[y0 * stride + x0]) / area;
    };
  }

  function makeRegions(width, height, seed, sample) {
    const target = 145;
    const cols = Math.max(1, Math.round(Math.sqrt(target * width / height)));
    const rows = Math.max(1, Math.round(target / cols));
    const w = width / cols;
    const h = height / rows;
    const pitch = Math.sqrt(w * h);
    const regions = [];
    for (let row = 0; row < rows; ++row) {
      for (let col = 0; col < cols; ++col) {
        const x = (col + 0.16 + 0.68 * noise(col, row, seed)) * w;
        const y = (row + 0.16 + 0.68 * noise(col, row, seed ^ 0x15b9)) * h;
        regions.push({ id: regions.length, x, y, tone: 0, contrast: 0, edge: 0, neighbors: [] });
      }
    }

    const phase = noise(17, 31, seed) * 2 * Math.PI;
    const phase2 = noise(89, 71, seed) * 2 * Math.PI;
    function territory(x, y) {
      // A bounded warp bends Voronoi boundaries without moving the mark lattice.
      const dx = w * (0.14 * Math.sin(y / h * 1.6 + x / w * 0.35 + phase)
        + 0.065 * Math.sin(y / h * 3.1 - x / w * 1.4 + phase2));
      const dy = h * (0.14 * Math.sin(x / w * 1.7 - y / h * 0.42 + phase2)
        + 0.065 * Math.sin(x / w * 2.8 + y / h * 1.6 + phase));
      const px = clamp(x + dx, 0, width);
      const py = clamp(y + dy, 0, height);
      const col = clamp(Math.floor(px / w), 0, cols - 1);
      const row = clamp(Math.floor(py / h), 0, rows - 1);
      let first = -1, second = -1, best = Infinity, runnerUp = Infinity;
      for (let j = Math.max(0, row - 2); j <= Math.min(rows - 1, row + 2); ++j) {
        for (let i = Math.max(0, col - 2); i <= Math.min(cols - 1, col + 2); ++i) {
          const site = regions[j * cols + i];
          const distance = (px - site.x) ** 2 + (py - site.y) ** 2;
          if (distance < best) {
            second = first; runnerUp = best;
            first = site.id; best = distance;
          } else if (distance < runnerUp) {
            second = site.id; runnerUp = distance;
          }
        }
      }
      const gap = (Math.sqrt(runnerUp) - Math.sqrt(best)) / pitch;
      return { first, second, gap, mix: 0.5 * smooth(clamp(1 - gap / 0.44, 0, 1)) };
    }

    const counts = new Uint32Array(regions.length);
    const contacts = regions.map(() => new Set());
    const step = Math.max(1, Math.ceil(Math.sqrt(width * height / 110000)));
    const radius = Math.max(0.5, pitch * 0.065);
    for (let y = 0.5; y < height; y += step) {
      for (let x = 0.5; x < width; x += step) {
        const { first, second, mix } = territory(x, y);
        const region = regions[first];
        const tone = sample(x, y, 0.4);
        const gx = sample(x + radius, y, radius) - sample(x - radius, y, radius);
        const gy = sample(x, y + radius, radius) - sample(x, y - radius, radius);
        ++counts[first];
        region.tone += tone;
        region.contrast += tone * tone;
        region.edge += Math.min(1, Math.hypot(gx, gy) * 2);
        if (mix > 0.025 && second >= 0) {
          contacts[first].add(second);
          contacts[second].add(first);
        }
      }
    }
    for (const region of regions) {
      const n = counts[region.id];
      region.tone = n ? clamp(region.tone / n, 0, 1) : sample(region.x, region.y, radius);
      region.contrast = n ? clamp(2 * Math.sqrt(Math.max(0, region.contrast / n - region.tone ** 2)), 0, 1) : 0;
      region.edge = n ? region.edge / n : 0;
      if (!contacts[region.id].size) {
        const { first, second } = territory(region.x, region.y);
        const neighbor = first === region.id ? second : first;
        if (neighbor >= 0) {
          contacts[region.id].add(neighbor);
          contacts[neighbor].add(region.id);
        }
      }
    }
    for (const region of regions) region.neighbors = Array.from(contacts[region.id]).sort((a, b) => a - b);
    return { regions, territory };
  }

  // A unit cell has four shared corner points. The bilinear transform keeps
  // swollen dots and wide ribbons registered even in the darkest passages.
  function cellMap(a, b, c, d) {
    return (u, v) => {
      const x = (1 - v) * (a[0] + (b[0] - a[0]) * u) + v * (d[0] + (c[0] - d[0]) * u);
      const y = (1 - v) * (a[1] + (b[1] - a[1]) * u) + v * (d[1] + (c[1] - d[1]) * u);
      return coordinate(x) + ' ' + coordinate(y);
    };
  }

  function coordinate(n) { return String(Math.round(n * 100) / 100); }

  function dot(map, tone) {
    // A disk grows to touch its neighbours, then its counters close.
    const pi4 = Math.PI / 4;
    const half = tone < pi4 ? 0.5 * Math.sqrt(tone / pi4) : 0.5;
    const radius = tone < pi4 ? half : Math.sqrt((1 - tone) / (4 - Math.PI));
    const lo = 0.5 - half, hi = 0.5 + half, s = radius * 0.552285;
    const t = lo + radius, u = hi - radius;
    let path = 'M' + map(t, lo);
    if (u > t + 0.001) path += 'L' + map(u, lo);
    path += 'C' + map(u + s, lo) + ' ' + map(hi, t - s) + ' ' + map(hi, t);
    if (u > t + 0.001) path += 'L' + map(hi, u);
    path += 'C' + map(hi, u + s) + ' ' + map(u + s, hi) + ' ' + map(u, hi);
    if (u > t + 0.001) path += 'L' + map(t, hi);
    path += 'C' + map(t - s, hi) + ' ' + map(lo, u + s) + ' ' + map(lo, u);
    if (u > t + 0.001) path += 'L' + map(lo, t);
    return path + 'C' + map(lo, t - s) + ' ' + map(t - s, lo) + ' ' + map(t, lo) + 'Z';
  }

  function ribbon(map, left, middle, right, stair) {
    const point = (u, offset, thickness, side) => map(u, 0.5 + offset * (1 - thickness) + side * thickness / 2);
    // The two offset risers have finite width. Correct for their extra ink
    // before drawing the stair, so switching screens keeps the same tone.
    if (stair) {
      const correct = tone => tone / (1 + 0.28 * (1 - tone));
      left = correct(left);
      middle = correct(middle);
      right = correct(right);
    }
    let path = 'M' + point(0, 0, left, -1);
    if (stair) {
      const rise = 0.5 - 0.32 * middle;
      path += 'L' + point(rise, 0.22, middle, -1) + 'L' + point(rise, -0.22, middle, -1);
    } else {
      path += 'L' + point(0.5, 0, middle, -1);
    }
    path += 'L' + point(1, 0, right, -1) + 'L' + point(1, 0, right, 1);
    if (stair) {
      const rise = 0.5 + 0.32 * middle;
      path += 'L' + point(rise, -0.22, middle, 1) + 'L' + point(rise, 0.22, middle, 1);
    } else {
      path += 'L' + point(0.5, 0, middle, 1);
    }
    return path + 'L' + point(0, 0, left, 1) + 'Z';
  }

  function inkPath(data) { return data.length ? '<path fill="#000" d="' + data.join('') + '"/>' : ''; }

  // Stamp instances keep the coordinates and proportions of their source
  // definition. A square root makes printed area proportional to local ink.
  function objectStamp(x, y, size, slot) {
    return '<use href="#plate-mark-' + slot + '" transform="translate('
      + coordinate(x) + ' ' + coordinate(y) + ') scale('
      + Math.round(size * 10000) / 10000 + ')"/>';
  }

  function familyMarkup(parts, family, screenCount) {
    return family < screenCount ? inkPath(parts) : parts.join('');
  }

  function analyze(input, seed = 0, options = {}) {
    const { width, height, tones } = input;
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
        !tones || tones.length !== width * height) throw new Error('Expected one tone value per pixel.');
    const shapeTeams = options.shapeTeams === true;
    const screenCount = shapeTeams && !options.includeScreens ? 0 : 3;
    const tileOverlap = Number.isFinite(options.tileOverlap) ? clamp(options.tileOverlap, 0, 1) : 0;
    const markScale = Number.isFinite(options.markScale) ? clamp(options.markScale, 0.5, shapeTeams ? 3 : 1.5) : 1;
    // The caller orders motifs from highlights to shadows. Equal-width tone
    // bands switch the source shape while scale remains continuous across bands.
    const markKeys = options.markKeys ?? options.markKey;
    const markCount = options.markCoverages?.length || (Array.isArray(markKeys) && markKeys.length) || 1;
    const familyCount = shapeTeams ? screenCount + markCount : 4;
    const hash = seedNumber(seed);
    const sample = makeSampler(width, height, tones);
    const { regions, territory } = makeRegions(width, height, hash, sample);
    // Larger impressions give each team's silhouette room to read at normal
    // viewing size. The legacy tonal screens keep their fine engraving grid.
    const pitch = Math.max(1.05, Math.sqrt(width * height) / (shapeTeams ? 43 : 81));
    const slope = 0.46;
    const phase = noise(32, 9, hash) * 2 * Math.PI;
    const columns = Math.ceil(width / pitch) + 1;
    const rowStarts = [];
    const columnsOfPoints = [];
    for (let col = -1; col <= columns; ++col) {
      const start = Math.floor(slope * col) - 4;
      const end = Math.ceil(height / pitch + slope * col) + 4;
      const nodes = [];
      for (let row = start; row <= end; ++row) {
        const x = col * pitch, y = (row - slope * col) * pitch;
        const wash = sample(x, y, 3.1 * pitch);
        const drift = 0.25 * Math.sin(0.13 * col + 0.08 * row + phase)
          + 0.19 * Math.sin(0.05 * col - 0.16 * row - phase);
        nodes.push([x, y + pitch * (drift + 1.65 * (wash - 0.5))]);
      }
      columnsOfPoints.push(nodes);
      rowStarts.push(start);
    }
    const at = (col, row) => columnsOfPoints[col + 1][row - rowStarts[col + 1]];
    const marks = [];
    const plates = Array.from({ length: familyCount }, () => []);
    for (let col = 0; col < columns; ++col) {
      const start = Math.floor(slope * col) - 3;
      const end = Math.ceil(height / pitch + slope * col) + 3;
      for (let row = start; row < end; ++row) {
        const a = at(col, row), b = at(col + 1, row);
        const c = at(col + 1, row + 1), d = at(col, row + 1);
        const lx = a[0], rx = b[0], ly = (a[1] + d[1]) / 2, ry = (b[1] + c[1]) / 2;
        if (lx >= width || Math.min(a[1], b[1], c[1], d[1]) >= height
            || Math.max(a[1], b[1], c[1], d[1]) <= 0) continue;
        const x = (lx + rx) / 2, y = (ly + ry) / 2;
        const radius = Math.max(0.32, pitch * 0.34);
        const mid = clamp(sample(x, y, radius), 0, 1);
        const left = clamp(sample(lx, ly, radius), 0, 1), right = clamp(sample(rx, ry, radius), 0, 1);
        const dotTone = (left + 4 * mid + right) / 6;
        if (dotTone < 0.003) continue;
        const paths = [];
        if (screenCount) {
          const map = cellMap(a, b, c, d);
          paths.push(dot(map, dotTone), ribbon(map, left, mid, right, false), ribbon(map, left, mid, right, true));
        }
        const size = pitch * markScale * Math.sqrt(dotTone);
        if (shapeTeams) {
          for (let slot = 0; slot < markCount; slot++) paths.push(objectStamp(x, y, size, slot));
        } else {
          const slot = Math.min(markCount - 1, Math.floor(dotTone * markCount));
          paths.push(objectStamp(x, y, size, slot));
        }
        const { first, second, gap, mix } = territory(x, y);
        const source = second >= 0 && noise(col, row, hash ^ 0xee137) < mix ? second : first;
        const mark = { source, paths };
        // A neighbour can send a second impression INTO the resident's mark.
        // Move it slightly deeper into that region, keeping the two silhouettes
        // in contact. Increase the band of participating sites as overlap grows.
        const threshold = gap / 0.85 + 0.22 * noise(col, row, hash ^ 0x71fd3);
        if (tileOverlap > 0 && tileOverlap >= threshold && source === first && second >= 0
            && regions[first].neighbors.includes(second) && sample(x, y, 0.25) > 0.01) {
          const vx = regions[first].x - regions[second].x, vy = regions[first].y - regions[second].y;
          const length = Math.hypot(vx, vy) || 1;
          const advance = Math.min(0.34 * pitch, 0.24 * size);
          const dx = advance * vx / length, dy = advance * vy / length;
          if (x + dx >= 0 && x + dx < width && y + dy >= 0 && y + dy < height
              && sample(x + dx, y + dy, 0.25) > 0.01) {
            mark.overprint = { from: second, dx, dy };
          }
        }
        marks.push(mark);
        for (let family = 0; family < paths.length; ++family) plates[family].push(paths[family]);
      }
    }
    // Only auction land that owns printable marks after boundary feathering.
    const active = new Set(marks.map(mark => mark.source));
    const printable = regions.filter(region => active.has(region.id));
    const ids = new Map(printable.map((region, id) => [region.id, id]));
    for (const region of printable) {
      region.id = ids.get(region.id);
      region.neighbors = region.neighbors.filter(id => ids.has(id)).map(id => ids.get(id));
    }
    for (const mark of marks) {
      mark.source = ids.get(mark.source);
      if (mark.overprint) {
        if (ids.has(mark.overprint.from)) mark.overprint.from = ids.get(mark.overprint.from);
        else delete mark.overprint;
      }
    }
    const solos = plates.map((parts, family) => familyMarkup(parts, family, screenCount));
    return { width, height, regions: printable, marks, solos, screenCount, shapeTeams };
  }

  function render(analysis, owners) {
    const groups = analysis.regions.map(() => []);
    const extras = analysis.regions.map(() => []);
    const families = analysis.regions.map(({ id }) => {
      const family = owners[id];
      return Number.isInteger(family) && family >= 0 && family < analysis.solos.length ? family : -1;
    });
    for (const mark of analysis.marks) {
      const family = families[mark.source];
      if (family < 0) {
        // The legacy preview falls back to dots when callers omit an owner.
        if (!analysis.shapeTeams) groups[mark.source].push(mark.paths[0]);
        continue;
      }
      groups[mark.source].push(mark.paths[family]);
      if (!mark.overprint) continue;
      const { from, dx, dy } = mark.overprint;
      const neighbor = families[from];
      if (neighbor < 0 || neighbor === family) continue;
      const impression = familyMarkup([mark.paths[neighbor]], neighbor, analysis.screenCount);
      // Store the impression on the originating bidder's plate, even though
      // its ink falls in the destination. Both IDs survive isolated SVG export.
      extras[from].push('<g data-overprint="true" data-from-region="' + from
        + '" data-into-region="' + mark.source + '" transform="translate('
        + coordinate(dx) + ' ' + coordinate(dy) + ')">' + impression + '</g>');
    }
    const regions = groups.map((parts, id) =>
      familyMarkup(parts, families[id], analysis.screenCount) + extras[id].join(''));
    return { solos: analysis.solos, regions };
  }

  globalThis.PlateGeometry = { analyze, render };
})();
