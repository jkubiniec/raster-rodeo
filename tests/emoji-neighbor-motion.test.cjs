const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../dist/emoji-flow.js');
require('../dist/emoji-motion.js');

// Smooth, irregular landmarks within a single pigment. Positions and colors
// are sampled from a continuous surface so fractional transforms have known truth.
const noise = new Float32Array(256 * 256);
let state = 17031;
for (let i = 0; i < noise.length; i++) {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  noise[i] = state / 4294967296 - .5;
}

function texture(x, y, wavelength, seed) {
  const u = x / wavelength + seed * 37, v = y / wavelength + seed * 61;
  const ix = Math.floor(u), iy = Math.floor(v);
  let a = u - ix, b = v - iy;
  a *= a * (3 - 2 * a);
  b *= b * (3 - 2 * b);
  const row = (iy & 255) * 256, next = ((iy + 1) & 255) * 256;
  const left = ix & 255, right = (ix + 1) & 255;
  return (1 - b) * ((1 - a) * noise[row + left] + a * noise[row + right])
    + b * ((1 - a) * noise[next + left] + a * noise[next + right]);
}

function makeScene(kind, width = 320, height = 208) {
  const cx = width / 2, cy = height / 2;
  const left = width * .25, right = width * .64, top = height * .24, bottom = height * .74;
  const inside = (x, y, margin = 0) => x > left + margin && x < right - margin && y > top + margin && y < bottom - margin;

  function position(x, y, t, foreground = false) {
    if (kind === 'sheet') return [x + t * 3.4 * Math.sin(2 * Math.PI * y / height), y + .65 * t];
    if (kind === 'layers') return foreground ? [x + 3.4 * t, y - 1.55 * t] : [x - 1.45 * t, y + 1.05 * t];
    const a = t * .020, z = 1 + t * .014, u = x - cx, v = y - cy;
    return [cx + 2.3 * t + z * (u * Math.cos(a) - v * Math.sin(a)),
      cy - 1.1 * t + z * (u * Math.sin(a) + v * Math.cos(a))];
  }

  function frame(t) {
    const rgba = new Uint8ClampedArray(width * height * 4);
    const a = t * .020, z = 1 + t * .014, cos = Math.cos(a) / z, sin = Math.sin(a) / z;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const u = x - cx - 2.3 * t, v = y - cy + 1.1 * t;
      let px = cx + u * cos + v * sin, py = cy - u * sin + v * cos, seed = 1;
      if (kind === 'sheet') {
        py = y - .65 * t;
        px = x - t * 3.4 * Math.sin(2 * Math.PI * py / height);
      } else if (kind === 'layers') {
        px = x - 3.4 * t; py = y + 1.55 * t;
        if (inside(px, py)) seed = 2;
        else { px = x + 1.45 * t; py = y - 1.05 * t; }
      }
      const tone = 65 * texture(px, py, 10, seed) + 33 * texture(px, py, 24, seed + 3)
        + 18 * texture(px, py, 4, seed + 9);
      const i = 4 * (y * width + x);
      rgba[i] = 142 + tone; rgba[i + 1] = 111 + .84 * tone;
      rgba[i + 2] = 92 + .72 * tone; rgba[i + 3] = 255;
    }
    return {width, height, rgba};
  }

  function landmarks(source, columns = 24, rows = 15) {
    const poses = [], foreground = [];
    for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) {
      const x = width * (.12 + .76 * (col + .37) / columns);
      const y = height * (.13 + .74 * (row + .61) / rows);
      const subject = inside(x, y);
      // Exclude landmarks which the moving boundary covers. Existing tests cover occlusion.
      if (kind === 'layers' && !inside(x, y, 12) && inside(x, y, -24)) continue;
      const off = 4 * (Math.floor(y) * width + Math.floor(x));
      foreground.push(subject);
      poses.push({index: poses.length % 17, x, y, size: 3, angle: 8, scale: 1, rgb: Array.from(source.rgba.subarray(off, off + 3))});
    }
    return {poses, foreground};
  }
  return {frame, position, landmarks};
}

function errors(scene, landmarks, output, t, group = () => true) {
  const distances = [];
  let requested = 0;
  landmarks.poses.forEach((pose, i) => {
    if (!group(landmarks.foreground[i])) return;
    requested++;
    let px, py;
    if (ArrayBuffer.isView(output)) {
      if (output[4 * i + 2] === 0) return;
      px = output[4 * i]; py = output[4 * i + 1];
    } else {
      const p = output[i];
      if (!p) return;
      assert.equal(p.index, pose.index);
      px = p.x; py = p.y;
    }
    const [x, y] = scene.position(pose.x, pose.y, t, landmarks.foreground[i]);
    distances.push(Math.hypot(px - x, py - y));
  });
  distances.sort((a, b) => a - b);
  return {coverage: distances.length / requested, median: distances[Math.floor(distances.length / 2)],
    p90: distances[Math.floor(distances.length * .90)]};
}

function follows(result, label) {
  assert.ok(result.coverage > .90, label + ' visibility ' + result.coverage);
  assert.ok(result.median < 1.8, label + ' median error ' + result.median);
  assert.ok(result.p90 < 4.0, label + ' 90th percentile error ' + result.p90);
}

test('individual textured landmarks follow camera zoom, rotation and pan, then hold and return', () => {
  const scene = makeScene('camera'), source = scene.frame(0), points = scene.landmarks(source);
  const tracker = PlateEmojiMotion.start(source, points.poses);
  for (const t of [1, 2, 3, 4, 5, 4, 3, 2, 1, 0]) {
    const frame = scene.frame(t), poses = tracker.advance(frame);
    follows(errors(scene, points, poses, t), 'camera step ' + t);
    if (t === 5) {
      const [ax, ay] = scene.position(0, 0, t), [bx, by] = scene.position(1, 0, t);
      const rotation = Math.atan2(by - ay, bx - ax) * 180 / Math.PI;
      const zoom = Math.hypot(bx - ax, by - ay);
      const angleErrors = [], sizeErrors = [];
      poses.forEach((p, i) => {
        if (!p) return;
        angleErrors.push(Math.abs(p.angle - points.poses[i].angle - rotation));
        sizeErrors.push(Math.abs(p.size / points.poses[i].size - zoom));
      });
      const median = a => a.sort((u, v) => u - v)[Math.floor(a.length / 2)];
      assert.ok(median(angleErrors) < 1.75, 'camera rotation reaches the printed marks');
      assert.ok(median(sizeErrors) < .03, 'camera zoom reaches the printed marks');
      const held = structuredClone(poses);
      assert.deepEqual(tracker.advance({...frame, rgba: frame.rgba.slice()}), held);
    }
  }
});

test('foreground and background agents follow opposite motion within the same color palette', () => {
  const scene = makeScene('layers'), source = scene.frame(0), points = scene.landmarks(source);
  const tracker = PlateEmojiMotion.start(source, points.poses);
  for (let t = 1; t <= 4; t++) {
    const poses = tracker.advance(scene.frame(t));
    for (const foreground of [true, false]) {
      follows(errors(scene, points, poses, t, group => group === foreground),
        (foreground ? 'foreground' : 'background') + ' step ' + t);
    }
  }
});

test('nearby agents carry landmarks whose own motion measurement is unavailable', () => {
  const scene = makeScene('camera'), source = scene.frame(0), points = scene.landmarks(source, 52, 36);
  const selected = points.poses.filter((_, i) => i % 4 === 0);
  const key = (x, y) => `${x},${y}`;
  const withheld = new Set(selected.map(p => key(p.x, p.y)));
  const original = globalThis.PlateEmojiFlow;
  let withheldReads = 0;
  try {
    globalThis.PlateEmojiFlow = {...original, solve(previous, current) {
      const flow = original.solve(previous, current);
      return {...flow, sample(x, y, out) {
        if (withheld.has(key(x, y))) {
          withheldReads++;
          return Object.assign(out, {dx: 0, dy: 0, scale: 1, angle: 0, confidence: 0});
        }
        return flow.sample(x, y, out);
      }};
    }};
    const tracked = PlateEmojiMotion.start(source, points.poses).advance(scene.frame(1));
    assert.equal(withheldReads, selected.length);
    const recovered = tracked.filter((_, i) => i % 4 === 0);
    const result = errors(scene, {poses: selected, foreground: []}, recovered, 1);
    assert.equal(result.coverage, 1);
    assert.ok(result.p90 < 1, 'landmarks without their own readings follow the local camera motion');
  } finally {
    globalThis.PlateEmojiFlow = original;
  }
});

test('10,000 raster agents follow a deforming textured sheet through a reversal', () => {
  const scene = makeScene('sheet'), source = scene.frame(0), points = scene.landmarks(source, 100, 100);
  const tracker = PlateEmojiMotion.start(source, points.poses);
  const buffer = tracker.initialGeometry();
  for (const t of [1, 2, 3, 4, 3, 2]) {
    assert.equal(tracker.updateGeometry(scene.frame(t), buffer), false);
    follows(errors(scene, points, buffer, t), 'deforming sheet step ' + t);
  }
});

test('a folding ribbon keeps printable marks across its changing footprint', () => {
  const width = 210, height = 130;
  const colors = [[211,53,78], [225,151,42], [45,164,115], [36,132,185], [126,76,176]];
  function ribbon(t) {
    const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
    for (let k = 0; k <= 190; k++) {
      const u = k / 190 * Math.PI * 2, phase = k / 190 * colors.length;
      const j = Math.floor(phase) % colors.length, a = colors[j], b = colors[(j+1) % colors.length], f = phase % 1;
      const x = width * (.5 + .31*Math.cos(u+t) + .08*Math.cos(2*u-t));
      const y = height * (.5 + .29*Math.sin(2*u+t) + .07*Math.sin(u-2*t));
      const radius = 6.8 + 1.5*Math.cos(3*u-t);
      for (let yy = Math.max(0, Math.round(y-radius)); yy <= Math.min(height-1,y+radius); yy++) {
        for (let xx = Math.max(0, Math.round(x-radius)); xx <= Math.min(width-1,x+radius); xx++) {
          const distance = Math.hypot(xx-x, yy-y) / radius;
          if (distance > 1) continue;
          const shade = distance > .6 ? .82 : 1, offset = 4*(yy*width+xx);
          for (let c = 0; c < 3; c++) rgba[offset+c] = (a[c]*(1-f)+b[c]*f)*shade;
        }
      }
    }
    return {width, height, rgba};
  }
  const first = ribbon(0), marks = [];
  for (let y = 1; y < height; y += 2) for (let x = 1; x < width; x += 2) {
    const i = 4*(y*width+x);
    if (first.rgba[i] < 249) marks.push({x:x+.15, y:y+.25, index:marks.length%4,
      angle:0, size:4.4, scale:1, rgb:Array.from(first.rgba.subarray(i,i+3))});
  }
  const tracker = PlateEmojiMotion.start(first, marks), geometry = tracker.initialGeometry();
  for (let frame = 1; frame <= 72; frame++) {
    const current = ribbon(frame*.03);
    tracker.updateGeometry(current, geometry);
    if (frame % 18) continue;
    const covered = new Uint8Array(width*height);
    for (let i = 0; i < geometry.length; i += 4) {
      const x = geometry[i], y = geometry[i+1], radius = Math.min(4, geometry[i+2]*.48);
      if (!radius) continue;
      for (let yy = Math.max(0, Math.ceil(y-radius)); yy <= Math.min(height-1,y+radius); yy++) {
        for (let xx = Math.max(0, Math.ceil(x-radius)); xx <= Math.min(width-1,x+radius); xx++) {
          if ((xx-x)**2+(yy-y)**2 <= radius*radius) covered[yy*width+xx] = 1;
        }
      }
    }
    let drawn = 0, pigment = 0;
    for (let i = 0; i < covered.length; i++) if (current.rgba[4*i] < 249) { pigment++; drawn += covered[i]; }
    assert.ok(drawn/pigment > .74, 'preserve source-pigment coverage at frame ' + frame);
  }
});

test('agents keep a folding band covered as its elbows cross and separate', () => {
  const width = 160, height = 100;
  function band(t) {
    const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
    // A continuous gradient gives neighboring points similar colors. The same
    // section of the band can be hidden at one crossing and exposed at another.
    for (let k = 0; k < 160; k++) {
      const u = 2 * Math.PI * k / 160;
      const cx = width * (.5 + .30 * Math.cos(u + t) + .10 * Math.cos(2 * u - t));
      const cy = height * (.5 + .25 * Math.sin(2 * u + t) + .08 * Math.sin(u - 2 * t));
      const color = [0, 2, 4].map(phase => Math.round(131 + 86 * Math.cos(u + phase)));
      for (let y = Math.ceil(cy - 6); y <= cy + 6; y++) for (let x = Math.ceil(cx - 6); x <= cx + 6; x++) {
        if ((x - cx) ** 2 + (y - cy) ** 2 <= 36) rgba.set(color, 4 * (y * width + x));
      }
    }
    return {width, height, rgba};
  }
  const first = band(0), roster = [];
  for (let y = 1; y < height; y += 2) for (let x = 1; x < width; x += 2) {
    const i = 4 * (y * width + x);
    if (first.rgba[i] < 255) roster.push({x, y, size: 3, scale: 1, angle: 0,
      index: roster.length % 17, rgb: Array.from(first.rgba.subarray(i, i + 3))});
  }
  const tracker = PlateEmojiMotion.start(first, roster), motion = tracker.initialGeometry();
  const nearby = [];
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    if (dx * dx + dy * dy <= 4) nearby.push(dy * width + dx);
  }
  for (let step = 1; step <= 30; step++) {
    const frame = band(step * .075);
    tracker.updateGeometry(frame, motion);
    if (step % 10) continue;
    const centers = new Uint8Array(width * height);
    for (let i = 0; i < motion.length; i += 4) if (motion[i + 2] > 0) {
      centers[Math.round(motion[i + 1]) * width + Math.round(motion[i])] = 1;
    }
    let reached = 0, foreground = 0;
    for (let i = 0; i < centers.length; i++) if (frame.rgba[i * 4] < 255) {
      foreground++;
      if (nearby.some(delta => centers[i + delta])) reached++;
    }
    assert.ok(reached / foreground > .60, 'band coverage at step ' + step + ': ' + reached / foreground);
  }
});

test('film box filtering preserves generic RGB and transparency at full analysis width',()=>{
  const width=768,height=12,rgba=new Uint8ClampedArray(width*height*4);
  for(let k=0;k<rgba.length;k+=4){
    const i=k/4;
    rgba[k]=i*13;rgba[k+1]=i%207;rgba[k+2]=i%256;rgba[k+3]=i%17?255:83;
  }
  const fast=PlateEmojiFlow.prepare({width,height,rgba});
  const generic=PlateEmojiFlow.prepare({width,height,rgba:[...rgba]});
  assert.deepEqual(fast.levels.map(layer=>layer.rgb),generic.levels.map(layer=>layer.rgb));
});
