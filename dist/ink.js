// Plate inks and paint preparation for the studio's sanitized SVG artwork.
(() => {
  'use strict';

  const fixed = new Map([
    ['shape/Swallow', '#00d9ff'], ['shape/Oak leaf', '#ffbd13'],
    ['shape/Hare', '#ff38a8'], ['shape/House key', '#a88aff'],
    ['shape/Scallop', '#ff6348'], ['shape/Daisy', '#99ec45'],
    ['shape/Folded lozenge', '#457cff'],
    ['screen/Dot', '#30edab'], ['screen/Hatch', '#de61ff'],
    ['screen/Stair', '#ff883b'], ['screen/Object Raster', '#fff07c']
  ]);

  function hashKey(key) {
    let hash = 2166136261;
    for (const letter of String(key)) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619);
    return (hash ^ hash >>> 16) >>> 0;
  }

  function hslHex(h, s, l) {
    const amplitude = s * Math.min(l, 1 - l);
    const channel = offset => {
      const k = (offset + h / 30) % 12;
      const value = l - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return Math.round(255 * value).toString(16).padStart(2, '0');
    };
    return '#' + channel(0) + channel(8) + channel(4);
  }

  // OKLab distances keep the difference legible across blue, green and gold.
  function lab(hex) {
    if (!/^#[\da-f]{6}$/i.test(hex)) return null;
    const number = parseInt(hex.slice(1), 16);
    const linear = byte => {
      const v = byte / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    const r = linear(number >> 16), g = linear((number >> 8) & 255), b = linear(number & 255);
    const l = Math.cbrt(0.41222147 * r + 0.53633254 * g + 0.05144599 * b);
    const m = Math.cbrt(0.2119035 * r + 0.68069955 * g + 0.10739696 * b);
    const s = Math.cbrt(0.08830246 * r + 0.28171884 * g + 0.6299787 * b);
    return [
      0.21045426 * l + 0.79361779 * m - 0.00407205 * s,
      1.9779985 * l - 2.42859221 * m + 0.45059371 * s,
      0.02590404 * l + 0.78277177 * m - 0.80867577 * s
    ];
  }

  function defaultColor(key, reservedColors = []) {
    if (fixed.has(key)) return fixed.get(key);
    const seed = hashKey(key);
    const hue = (seed % 36000) / 100;
    const occupied = [...new Set([...fixed.values(), ...reservedColors])].map(lab).filter(Boolean);
    let best = '', bestDistance = -1;
    for (let i = 0; i < 64; ++i) {
      const saturation = 0.8 + ((seed % 193 + i * 47) % 193) / 1000;
      const lightness = 0.48 + (((seed >>> 8) % 213 + i * 29) % 213) / 1000;
      const hex = hslHex((hue + i * 137.5078) % 360, saturation, lightness);
      const [l, a, b] = lab(hex);
      const distance = Math.min(...occupied.map(c => (l - c[0]) ** 2 + (a - c[1]) ** 2 + (b - c[2]) ** 2));
      if (distance >= 0.012) return hex;
      if (distance > bestDistance) { best = hex; bestDistance = distance; }
    }
    return best;
  }

  function read(node, property) {
    return node.style?.getPropertyValue(property).trim() || node.getAttribute(property)?.trim() || '';
  }

  function write(node, property, value) {
    // The importer resolves styles into attributes. Also normalize inline
    // declarations on artwork supplied directly by the studio.
    node.style?.removeProperty(property);
    node.setAttribute(property, value);
  }

  function fraction(value) {
    const number = parseFloat(value) / (value.endsWith('%') ? 100 : 1);
    return Number.isFinite(number) ? Math.max(0, Math.min(1, number)) : 1;
  }

  function paintAlpha(paint) {
    // PlateMark reconstructs solid ink as #000, none, or rgba(0,0,0,a).
    if (paint === 'transparent') return 0;
    const match = /^rgba?\(.*(?:,|\/)\s*([.\d]+%?)\s*\)$/i.exec(paint);
    return match && (/^rgba\(/i.test(paint) || paint.includes('/')) ? fraction(match[1]) : 1;
  }

  const containers = new Set(['g', 'svg', 'defs', 'symbol']);
  const defaultPaint = { fill: { painted: true, alpha: 1, opacity: 1 }, stroke: { painted: false, alpha: 1, opacity: 1 } };

  // Normalize a mark definition, screen path, or region fragment in place. A
  // printable layer sets color on its own ancestor. Substrate and UI stay out
  // of this traversal. No computed styles or attached document are required.
  function prepare(root) {
    function visit(node, inherited, top) {
      if (node.nodeType !== 1) {
        for (const child of node.children || []) visit(child, inherited, top);
        return;
      }
      node.removeAttribute('color');
      node.style?.removeProperty('color');
      const state = {};
      for (const property of ['fill', 'stroke']) {
        const raw = read(node, property).toLowerCase();
        const explicit = raw !== '' && raw !== 'inherit';
        const opacityKey = property + '-opacity';
        const opacityText = read(node, opacityKey);
        const opacity = opacityText && opacityText !== 'inherit' ? fraction(opacityText) : inherited[property].opacity;
        const alpha = explicit ? paintAlpha(raw) : inherited[property].alpha;
        const painted = explicit ? raw !== 'none' : inherited[property].painted;
        state[property] = { painted, alpha, opacity };
        if (explicit && painted) write(node, property, 'currentColor');
        // A use shadow tree begins at its referenced element. Spell out implicit
        // paint on geometry too, since a surrounding defs or g may not be cloned.
        else if (!explicit && (top || !containers.has(node.localName)) && (painted || property === 'fill'))
          write(node, property, painted ? 'currentColor' : 'none');
        // Fill/stroke opacity inherit independently of paint. Combining alpha
        // on the leaf preserves a child's opacity override on a translucent group.
        if (!containers.has(node.localName) && alpha < 1 && raw !== 'none')
          write(node, opacityKey, String(Number((opacity * alpha).toPrecision(9))));
      }
      for (const child of node.children) visit(child, state, false);
    }
    visit(root, defaultPaint, true);
    return root;
  }

  globalThis.PlateInk = Object.freeze({ defaultColor, prepare });
})();
