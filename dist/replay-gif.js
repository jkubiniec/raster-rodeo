'use strict';
(() => {
  const longEdge = 600;
  const maxStages = 24;
  const svgNS = 'http://www.w3.org/2000/svg';

  function surface(width, height, opaque = false) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', {alpha: !opaque});
    if (!ctx) throw new Error('The replay canvas is unavailable.');
    return ctx;
  }

  // Isolate each ink as the SVG does. Composite a team's accumulated ink once,
  // so two impressions from that team never screen-blend with each other.
  function incremental(sheet, layers, width, height, paper) {
    const output = surface(width, height, true);
    const canvases = new Map();
    const definitions = new Map(Array.from(sheet.querySelectorAll('defs > [id]'), n => [n.id, n]));
    return {
      async frame(marks, signal) {
        const batches = new Map();
        for (const mark of marks) {
          const layer = mark.parentNode;
          if (!batches.has(layer)) batches.set(layer, []);
          batches.get(layer).push(mark);
        }
        for (const [layer, batch] of batches) {
          signal.throwIfAborted();
          const delta = sheet.cloneNode(false);
          const defs = document.createElementNS(svgNS, 'defs');
          const group = layer.cloneNode(false);
          group.style.removeProperty('mix-blend-mode');
          const used = new Set();
          for (const mark of batch) {
            for (const use of mark.querySelectorAll('use')) {
              const id = use.getAttribute('href')?.slice(1);
              if (definitions.has(id) && !used.has(id)) {
                used.add(id);
                defs.append(definitions.get(id).cloneNode(true));
              }
            }
            for (const art of mark.children) group.append(art.cloneNode(true));
          }
          delta.append(defs, group);
          const raster = await RodeoGif.rasterize(delta, width, height, null, signal);
          try {
            if (!canvases.has(layer)) canvases.set(layer, surface(width, height));
            canvases.get(layer).drawImage(raster, 0, 0);
          } finally {
            raster.width = raster.height = 0;
          }
        }
        output.globalCompositeOperation = 'source-over';
        output.fillStyle = paper;
        output.fillRect(0, 0, width, height);
        for (const layer of layers) {
          const ctx = canvases.get(layer);
          if (!ctx) continue;
          output.globalCompositeOperation = layer.style.mixBlendMode === 'screen' ? 'screen' : 'source-over';
          output.drawImage(ctx.canvas, 0, 0);
        }
        return output.canvas;
      },
      close() {
        for (const ctx of [output, ...canvases.values()]) ctx.canvas.width = ctx.canvas.height = 0;
        canvases.clear();
      }
    };
  }

  async function render({sheet, order}, signal, progress) {
    const box = sheet.viewBox.baseVal;
    const scale = longEdge / Math.max(box.width, box.height);
    const width = Math.max(1, Math.round(box.width * scale));
    const height = Math.max(1, Math.round(box.height * scale));
    const paper = sheet.querySelector('[data-paper]').getAttribute('fill');
    const layers = Array.from(sheet.querySelectorAll('[data-ink-layer], [data-emoji-print]'));
    const byRegion = new Map(Array.from(sheet.querySelectorAll('[data-vector]'), mark => [Number(mark.dataset.vector), mark]));
    const stages = Math.min(maxStages, order.length);
    const encoder = RodeoGif.create({width, height, signal});
    // Large imported rosters use the SVG's own compositing without allocating
    // a 600px canvas for each family. All alterations are on the private clone.
    const renderer = layers.length <= 8 ? incremental(sheet, layers, width, height, paper) : null;
    try {
      if (!renderer) for (const mark of byRegion.values()) mark.setAttribute('display', 'none');
      let previous = 0;
      for (let stage = 0; stage <= stages; stage++) {
        signal.throwIfAborted();
        const final = stage === stages;
        const turn = stages ? Math.round(order.length * stage / stages) : 0;
        const marks = order.slice(previous, turn).map(id => byRegion.get(id));
        let frame;
        if (renderer && !final) {
          frame = await renderer.frame(marks, signal);
        } else {
          if (!renderer) for (const mark of marks) mark.removeAttribute('display');
          // The last frame is the full standalone proof, including its exact
          // ink-blend and artwork definitions, at the GIF's raster dimensions.
          frame = await RodeoGif.rasterize(sheet, width, height, paper, signal);
        }
        try {
          await encoder.addFrame(frame, final ? 1000 : stage === 0 ? 240 : 110);
        } finally {
          if (!renderer || final) frame.width = frame.height = 0;
        }
        progress(stage + 1, stages + 1);
        previous = turn;
      }
      signal.throwIfAborted();
      return await encoder.finish();
    } finally {
      renderer?.close();
      encoder.cancel();
    }
  }

  function mount({save, snapshot}) {
    const button = document.getElementById('export-replay-gif');
    const cancelButton = document.getElementById('cancel-replay-gif');
    const status = document.getElementById('replay-gif-status');
    let job = null;
    let available = false;
    function update() {
      button.disabled = !available || Boolean(job);
      button.hidden = Boolean(job);
      cancelButton.hidden = !job;
    }
    function cancel() {
      if (!job) return;
      job.abort();
      job = null;
      status.textContent = 'Replay GIF canceled.';
      update();
    }
    cancelButton.addEventListener('click', cancel);
    button.addEventListener('click', async () => {
      if (!available || job) return;
      const current = new AbortController();
      job = current;
      update();
      cancelButton.focus({preventScroll: true});
      status.textContent = 'Preparing the replay GIF…';
      try {
        // Paint immediate feedback before copying a large proof.
        await new Promise(resolve => setTimeout(resolve, 0));
        current.signal.throwIfAborted();
        const {sheet, order, basename} = snapshot();
        const blob = await render({sheet, order}, current.signal, (done, total) => {
          if (job === current) status.textContent = 'Encoding replay frame ' + done + ' of ' + total + '…';
        });
        current.signal.throwIfAborted();
        save(blob, basename + '-replay.gif');
        status.textContent = 'Replay GIF exported.';
      } catch {
        if (!current.signal.aborted) status.textContent = 'The replay GIF could not be exported. Try again.';
      } finally {
        if (job === current) {
          const restoreFocus = document.activeElement === cancelButton;
          job = null;
          update();
          if (restoreFocus) button.focus({preventScroll: true});
        }
      }
    });
    return {cancel, setAvailable(value) { available = value; update(); }};
  }
  globalThis.RodeoReplayGif = Object.freeze({mount});
})();
