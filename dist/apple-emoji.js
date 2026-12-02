// Apple artwork comes from the device's installed color font. Only metrics and
// a bounded cache of glyphs already requested for this page are kept in memory.
(() => {
  'use strict';
  const size = 40, outputSize = 128, em = size * 118 / outputSize, batchSize = 32;
  const appleFont = em + 'px "Apple Color Emoji", monospace';
  const testInk = '#04fb21';
  const secondInk = '#d617bb';
  const metrics = new Map(), prepared = new WeakMap(), images = new Map();
  const imageBudget = 4 * 1024 * 1024;
  let imageBytes = 0, supported, pen, baseline, cell, batch, output;

  function context(width, height, fontSize, read) {
    const surface = document.createElement('canvas');
    surface.width = width;
    surface.height = height;
    const ctx = surface.getContext('2d', { willReadFrequently: read });
    if (ctx) {
      ctx.font = fontSize + 'px "Apple Color Emoji", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = testInk;
    }
    return ctx;
  }

  function initialize() {
    pen = context(size, size, em, true);
    if (!pen) return false;
    const sample = pen.measureText('🙂');
    cell = sample.width;
    baseline = (size + sample.actualBoundingBoxAscent - sample.actualBoundingBoxDescent) / 2;
    return cell > 0 && Number.isFinite(baseline);
  }

  // Adjacent glyph cells share one pixel read. On a Mac, the synchronous
  // readback for each individual glyph costs much more than drawing the glyph.
  function analyzePixels(pixels, stride, slot, probe) {
    let a = 0, r = 0, g = 0, b = 0, tinted = 0, chroma = 0;
    let signature = 2166136261;
    for (let y = 0; y < size; y++) {
      const row = (y * stride + slot * size) * 4;
      for (let x = 0; x < size; x++) {
        const i = row + x * 4, opacity = pixels[i + 3];
        if (!opacity) continue;
        const red = pixels[i], green = pixels[i + 1], blue = pixels[i + 2];
        a += opacity;
        r += red * opacity;
        g += green * opacity;
        b += blue * opacity;
        if (red < 12 && green > 242 && blue >= 24 && blue <= 42) tinted += opacity;
        if (probe && Math.max(red, green, blue) - Math.min(red, green, blue) > 28) chroma += opacity;
        signature = Math.imul(signature ^ (y * size + x + (red << 16) + (green << 8) + blue + (opacity << 24)), 16777619);
      }
    }
    return { signature, a, tinted, chroma, rgb: a ? [r, g, b].map(v => Math.round(v / a)) : [0, 0, 0],
      coverage: Number((a / (255 * size * size)).toFixed(5)) };
  }

  function sample(text, ink = testInk, probe = false) {
    pen.clearRect(0, 0, size, size);
    pen.fillStyle = ink;
    pen.fillText(text, size / 2, baseline);
    return analyzePixels(pen.getImageData(0, 0, size, size).data, size, 0, probe);
  }

  function available() {
    if (supported !== undefined) return supported;
    supported = false;
    try {
      const nav = globalThis.navigator;
      const platform = nav?.userAgentData?.platform || nav?.platform || nav?.userAgent || '';
      if (!/mac|iphone|ipad|ipod|ios|visionos/i.test(platform) || !initialize()) return false;
      const face = sample('🙂', testInk, true);
      if (!face.a || face.chroma < face.a * .15 || face.tinted > face.a * .1) return false;
      // A browser that silently substituted its default emoji font could still
      // draw a yellow face. These text-default characters test the named font.
      for (const character of ['©', '♥', '☺']) {
        pen.font = appleFont;
        const named = sample(character);
        pen.font = em + 'px monospace';
        const plain = sample(character);
        if (named.a && named.tinted < named.a * .05 && named.signature !== plain.signature) {
          supported = true;
          break;
        }
      }
    } catch {
      supported = false;
    } finally {
      if (pen) pen.font = appleFont;
    }
    return supported;
  }

  function glyph(id) {
    return String.fromCodePoint(...id.split('-').map(value => parseInt(value, 16)));
  }

  function singleCell(text) {
    const advance = pen.measureText(text).width;
    return advance > cell * .75 && advance < cell * 1.24;
  }

  function measure(id, captured) {
    if (metrics.has(id)) return metrics.get(id);
    const text = glyph(id);
    let result = null;
    // Unshaped ZWJ families, regional indicator pairs and multi-tone hands
    // commonly appear as several complete emoji next to one another.
    if (captured || (captured === undefined && singleCell(text))) {
      const data = captured || sample(text);
      // Monochrome system glyphs and tofu boxes adopt the caller's fill.
      const respondsToInk = data.tinted > data.a * .005 && sample(text, secondInk).signature !== data.signature;
      if (data.a > 0 && !respondsToInk) {
        const bases = [];
        if (id.includes('-200d-')) bases.push(id.split('-200d-')[0]);
        if (/-e00[0-7][0-9a-f]/.test(id)) bases.push(id.split('-')[0]);
        const withoutTone = id.replace(/-1f3f[b-f](?=-|$)/g, '');
        if (withoutTone !== id) bases.push(withoutTone);
        // Some systems silently ignore tag letters, joiners, or unsupported
        // skin-tone modifiers. Reject a collapsed sequence with identical ink.
        if (!bases.some(base => measure(base)?.signature === data.signature)) {
          result = { rgb: data.rgb, coverage: data.coverage, signature: data.signature };
        }
      }
    }
    metrics.set(id, result);
    return result;
  }

  function measureBatch(entries) {
    const pending = entries.filter(entry => !metrics.has(entry.id));
    if (!pending.length) return;
    if (!batch) batch = context(size * batchSize, size, em, true);
    const stride = size * pending.length;
    batch.clearRect(0, 0, stride, size);
    const widths = pending.map((entry, slot) => {
      const text = glyph(entry.id);
      if (!singleCell(text)) return false;
      batch.fillText(text, size * (slot + .5), baseline);
      return true;
    });
    const pixels = batch.getImageData(0, 0, stride, size).data;
    pending.forEach((entry, slot) => measure(entry.id, widths[slot] ? analyzePixels(pixels, stride, slot, false) : null));
  }

  async function collect(entries) {
    if (!available()) return entries.map(entry => ({ ...entry, apple: false }));
    const result = [];
    let start = performance.now();
    for (let i = 0; i < entries.length; i += batchSize) {
      const rows = entries.slice(i, i + batchSize);
      measureBatch(rows);
      for (const entry of rows) {
        const native = metrics.get(entry.id);
        result.push(native ? { ...entry, apple: true, rgb: native.rgb, coverage: native.coverage } : { ...entry, apple: false });
      }
      if (performance.now() - start > 10) {
        if (typeof globalThis.scheduler?.yield === 'function') await globalThis.scheduler.yield();
        else await new Promise(resolve => setTimeout(resolve, 0));
        start = performance.now();
      }
    }
    return result;
  }

  function prepare(entries) {
    if (!prepared.has(entries)) {
      const job = collect(entries).catch(error => { prepared.delete(entries); throw error; });
      prepared.set(entries, job);
    }
    return prepared.get(entries);
  }

  // A movie atlas copies this canvas synchronously before the next glyph is drawn.
  function raster(entry) {
    if (!entry.apple || !available() || !measure(entry.id)) return null;
    if (!output) output = context(outputSize, outputSize, 118, true);
    output.clearRect(0, 0, outputSize, outputSize);
    output.fillText(glyph(entry.id), outputSize / 2, baseline * outputSize / size);
    return output.canvas;
  }

  function artwork(entry) {
    if (!entry.apple || !available()) return null;
    if (images.has(entry.id)) {
      const cached = images.get(entry.id);
      images.delete(entry.id);
      images.set(entry.id, cached);
      return cached;
    }
    const canvas = raster(entry);
    if (!canvas) return null;
    const url = canvas.toDataURL('image/png');
    const image = '<image x="0" y="0" width="36" height="36" href="' + url + '"/>';
    images.set(entry.id, image);
    imageBytes += image.length;
    while (imageBytes > imageBudget && images.size > 1) {
      const oldest = images.keys().next().value;
      imageBytes -= images.get(oldest).length;
      images.delete(oldest);
    }
    return image;
  }

  globalThis.PlateAppleEmoji = Object.freeze({ available, prepare, artwork, raster });
})();
