// Read only container headers and timing tables. Media payloads can be gigabytes.
(() => {
  'use strict';
  const fallback = 24;
  const maxHeaders = 1024;
  const maxBytes = 256 * 1024;
  const maxTimingRows = 8192;
  const ntscRates = [24000 / 1001, 15000 / 1001, 12000 / 1001, 7500 / 1001];

  function nearCadence(rate, tolerance) {
    const quarterRate = Math.round(rate * 4) / 4;
    const nearest = ntscRates.reduce((a, b) => Math.abs(a - rate) <= Math.abs(b - rate) ? a : b, quarterRate || rate);
    return Math.abs(nearest - rate) <= tolerance ? nearest : rate;
  }

  function aborted(signal) {
    if (signal?.aborted) throw signal.reason ?? new DOMException('Canceled', 'AbortError');
  }

  function reader(blob, signal) {
    let remaining = maxBytes, headers = maxHeaders;
    return {
      header() { if (--headers < 0) throw Error('Metadata limit'); },
      async read(offset, length, end) {
        if (!Number.isSafeInteger(offset) || offset < 0 || length < 0 ||
            length > remaining || length > end - offset) throw Error('Invalid metadata range');
        aborted(signal);
        remaining -= length;
        const bytes = await blob.slice(offset, offset + length).arrayBuffer();
        aborted(signal);
        if (bytes.byteLength !== length) throw Error('Incomplete metadata');
        return new DataView(bytes);
      }
    };
  }

  const typeAt = (view, i) => String.fromCharCode(view.getUint8(i), view.getUint8(i + 1),
    view.getUint8(i + 2), view.getUint8(i + 3));

  async function* boxes(r, parent) {
    for (let pos = parent.start; parent.end - pos >= 8;) {
      r.header();
      const head = await r.read(pos, 8, parent.end);
      let length = head.getUint32(0), header = 8;
      if (length === 1) {
        const ext = await r.read(pos + 8, 8, parent.end);
        length = ext.getUint32(0) * 4294967296 + ext.getUint32(4);
        header = 16;
      } else if (length === 0) length = parent.end - pos;
      if (!Number.isSafeInteger(length) || length < header || length > parent.end - pos) throw Error('Invalid box size');
      yield {type: typeAt(head, 4), start: pos + header, end: pos + length};
      pos += length;
    }
  }

  async function child(r, parent, type) {
    if (parent) for await (const box of boxes(r, parent)) if (box.type === type) return box;
  }

  async function sampleRate(r, stts, scale) {
    const table = await r.read(stts.start, 8, stts.end);
    const rows = table.getUint32(4), start = stts.start + 8;
    if (table.getUint8(0) !== 0 || !rows || rows > (stts.end - start) / 8) return;
    // Long VFR tables are sampled at the beginning, middle and end. Each row
    // represents a run of samples, so its contribution is weighted by run length.
    const windows = rows <= maxTimingRows ? 1 : 3;
    const take = windows === 1 ? rows : Math.floor(maxTimingRows / windows);
    const counts = new Map();
    for (let i = 0; i < windows; i++) {
      const first = windows === 1 ? 0 : Math.round((rows - take) * i / (windows - 1));
      const block = await r.read(start + first * 8, take * 8, stts.end);
      for (let j = 0; j < take; j++) {
        const count = block.getUint32(j * 8), ticks = block.getUint32(j * 8 + 4);
        if (ticks && count) counts.set(ticks, (counts.get(ticks) || 0) + count);
      }
    }
    let mode = 0, most = 0;
    for (const [ticks, count] of counts) if (count > most) { mode = ticks; most = count; }
    if (!mode) return;
    // A short last sample or a held frame should not change the print cadence.
    // Some clocks alternate neighboring tick counts to represent fractional rates.
    let samples = 0, duration = 0, buckets = 0;
    for (const [ticks, count] of counts) {
      if (ticks !== mode && (mode < 12 || Math.abs(ticks - mode) !== 1)) continue;
      samples += count;
      duration += count * ticks;
      buckets++;
    }
    if (buckets === 1) return scale / mode;
    const rate = scale * (samples / duration);
    return nearCadence(rate, windows * rate / duration + 1e-9);
  }

  async function isoRate(r, root) {
    const movie = await child(r, root, 'moov');
    if (!movie) return;
    for await (const track of boxes(r, movie)) {
      if (track.type !== 'trak') continue;
      const media = await child(r, track, 'mdia');
      if (!media) continue;
      const fields = new Map();
      for await (const box of boxes(r, media)) fields.set(box.type, box);
      const handler = fields.get('hdlr'), timing = fields.get('mdhd');
      if (!handler || handler.end - handler.start < 12 || !timing || timing.end - timing.start < 16 ||
          typeAt(await r.read(handler.start + 8, 4, handler.end), 0) !== 'vide') continue;
      const version = (await r.read(timing.start, 1, timing.end)).getUint8(0);
      if (version > 1 || (version === 1 && timing.end - timing.start < 24)) continue;
      const scale = (await r.read(timing.start + (version === 1 ? 20 : 12), 4, timing.end)).getUint32(0);
      const samples = await child(r, fields.get('minf'), 'stbl'), stts = await child(r, samples, 'stts');
      if (scale && stts) {
        const rate = await sampleRate(r, stts, scale);
        if (rate) return rate;
      }
    }
  }

  // Matroska/WebM IDs keep their marker bit; element sizes strip it. Unknown
  // Segment sizes use the enclosing file's end, which is common in recordings.
  async function vint(r, pos, end, isId) {
    const first = (await r.read(pos, 1, end)).getUint8(0);
    let marker = 128, width = 1;
    while (marker && !(first & marker)) { marker >>= 1; width++; }
    if (!marker || (isId && width > 4)) throw Error('Invalid EBML integer');
    let value = isId ? first : first - marker, unknown = !isId && value === marker - 1;
    if (width > 1) {
      const tail = await r.read(pos + 1, width - 1, end);
      for (let i = 0; i < width - 1; i++) {
        const byte = tail.getUint8(i);
        value = value * 256 + byte;
        unknown = unknown && byte === 255;
      }
    }
    if (!unknown && !Number.isSafeInteger(value)) throw Error('EBML integer too large');
    return {value, width, unknown};
  }

  async function* elements(r, parent) {
    for (let pos = parent.start; pos < parent.end;) {
      r.header();
      const id = await vint(r, pos, parent.end, true);
      const size = await vint(r, pos + id.width, parent.end, false);
      const start = pos + id.width + size.width;
      if (!size.unknown && size.value > parent.end - start) throw Error('Invalid EBML size');
      const end = size.unknown ? parent.end : start + size.value;
      yield {id: id.value, start, end};
      pos = end;
    }
  }

  async function element(r, parent, id) {
    if (parent) for await (const item of elements(r, parent)) if (item.id === id) return item;
  }

  async function uint(r, item) {
    const n = item.end - item.start;
    if (!n || n > 8) return;
    const bytes = await r.read(item.start, n, item.end);
    let value = 0;
    for (let i = 0; i < n; i++) value = value * 256 + bytes.getUint8(i);
    if (Number.isSafeInteger(value)) return value;
  }

  async function webmRate(r, root) {
    const segment = await element(r, root, 0x18538067);
    const tracks = await element(r, segment, 0x1654ae6b);
    if (!tracks) return;
    for await (const entry of elements(r, tracks)) {
      if (entry.id !== 0xae) continue;
      let type, duration;
      for await (const item of elements(r, entry)) {
        if (item.id === 0x83) type = await uint(r, item);
        if (item.id === 0x23e383) duration = await uint(r, item);
      }
      if (type === 1 && duration) {
        const rate = 1e9 / duration;
        return nearCadence(rate, rate / duration); // Durations are rounded to integral nanoseconds.
      }
    }
  }

  async function detect(blob, signal) {
    aborted(signal);
    if (!Number.isSafeInteger(blob?.size) || blob.size < 8 || typeof blob.slice !== 'function') return fallback;
    const r = reader(blob, signal), root = {start: 0, end: blob.size};
    let onAbort;
    const canceled = signal && new Promise((_, reject) => {
      onAbort = () => reject(signal.reason ?? new DOMException('Canceled', 'AbortError'));
      signal.addEventListener('abort', onAbort, {once: true});
    });
    async function scan() {
      const head = await r.read(0, 4, root.end);
      return head.getUint32(0) === 0x1a45dfa3 ? webmRate(r, root) : isoRate(r, root);
    }
    try {
      const rate = await (canceled ? Promise.race([scan(), canceled]) : scan());
      return Number.isFinite(rate) && rate > 0 ? Math.min(24, rate) : fallback;
    } catch {
      aborted(signal);
      return fallback;
    } finally {
      if (onAbort) signal.removeEventListener('abort', onAbort);
    }
  }

  globalThis.RodeoVideoRate = Object.freeze({detect});
})();
