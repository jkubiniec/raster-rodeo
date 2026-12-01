const test = require('node:test');
const assert = require('node:assert/strict');
require('../dist/ink.js');

function node(localName, attrs = {}, children = []) {
  return {
    nodeType: 1, localName, children, attrs: { ...attrs },
    getAttribute(key) { return this.attrs[key] ?? null; },
    setAttribute(key, value) { this.attrs[key] = value; },
    removeAttribute(key) { delete this.attrs[key]; }
  };
}

test('studio shapes and classic screens retain distinct inks across rosters', () => {
  const keys = ['shape/Swallow','shape/Oak leaf','shape/Hare','shape/House key','shape/Scallop',
    'shape/Daisy','shape/Folded lozenge','screen/Dot','screen/Hatch','screen/Stair','screen/Object Raster'];
  const colors = keys.map(key => PlateInk.defaultColor(key));
  assert.equal(new Set(colors).size, keys.length);
  assert.deepEqual(colors.slice(0, 3), ['#00d9ff', '#ffbd13', '#ff38a8']);
  assert.deepEqual(keys.map(key => PlateInk.defaultColor(key, colors)), colors);
});

test('different geometry with the same imported name receives distinct repeatable inks', () => {
  const keys = Array.from({ length: 40 }, (_, i) => 'import/Flower/<path d="M0 0L' + i + ' 5Z"/>');
  const allocate = () => {
    const booked = new Set();
    for (const key of keys) booked.add(PlateInk.defaultColor(key, booked));
    return [...booked];
  };
  const colors = allocate();
  assert.equal(colors.length, keys.length);
  assert.deepEqual(allocate(), colors);
  assert.ok(colors.every(hex => /^#[\da-f]{6}$/.test(hex)));
  assert.equal(PlateInk.defaultColor(keys[0], colors), PlateInk.defaultColor(keys[0], colors.toReversed()));
});

test('SVG preparation preserves holes, no-fill strokes, transforms, and partial paint alpha', () => {
  const frame = node('path', {d:'M0 0H10V10H0Z M1 1V9H9V1Z', 'fill-rule':'evenodd'});
  const line = node('path', {d:'M1 1L7 1', fill:'none', stroke:'rgba(0,0,0,0.5)', 'stroke-opacity':'40%', 'stroke-width':'2'});
  const nested = node('rect', {width:'3', height:'4', 'fill-opacity':'0.25'});
  const translucent = node('g', {fill:'rgba(0,0,0,0.4)', opacity:'0.75'}, [nested]);
  const root = node('defs', {}, [node('g', {id:'art', transform:'scale(0.5)'}, [frame, line, translucent])]);
  PlateInk.prepare(root);
  assert.equal(frame.attrs.fill, 'currentColor');
  assert.equal(frame.attrs['fill-rule'], 'evenodd');
  assert.equal(line.attrs.fill, 'none');
  assert.equal(line.attrs.stroke, 'currentColor');
  assert.equal(line.attrs['stroke-width'], '2');
  assert.equal(line.attrs['stroke-opacity'], '0.2');
  assert.equal(nested.attrs.fill, 'currentColor');
  assert.equal(nested.attrs['fill-opacity'], '0.1');
  assert.equal(translucent.attrs.opacity, '0.75');
  assert.equal(root.children[0].attrs.transform, 'scale(0.5)');
  const before = JSON.stringify(root);
  PlateInk.prepare(root);
  assert.equal(JSON.stringify(root), before);
});

test('a child without a local fill respects inherited none', () => {
  const child = node('circle', {stroke:'#000'});
  PlateInk.prepare(node('g', {fill:'none'}, [child]));
  assert.deepEqual(child.attrs, {stroke:'currentColor', fill:'none'});
});
