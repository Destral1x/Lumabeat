const SVG_NS = 'http://www.w3.org/2000/svg';

let defs: SVGDefsElement | null = null;
let counter = 0;

export interface LiquidOptions {
  bezel: number; // width of the refracting rim in px
  strength: number; // how far the backdrop is bent at the edge in px
  blur?: number;
}

function getDefs(): SVGDefsElement {
  if (defs) return defs;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.position = 'absolute';
  defs = document.createElementNS(SVG_NS, 'defs');
  svg.append(defs);
  document.body.append(svg);
  return defs;
}

function radiusOf(el: HTMLElement, w: number, h: number): number {
  const raw = getComputedStyle(el).borderTopLeftRadius;
  const v = parseFloat(raw) || 0;
  const r = raw.endsWith('%') ? (Math.min(w, h) * v) / 100 : v;
  return Math.min(r, Math.min(w, h) / 2);
}

// Displacement map: neutral grey in the middle, the red and green channels push
// the backdrop along the edge normal inside the rim.
function buildMap(w: number, h: number, r: number, bezel: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(w, h);
  const d = img.data;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - w / 2;
      const py = y + 0.5 - h / 2;
      const qx = Math.abs(px) - (w / 2 - r);
      const qy = Math.abs(py) - (h / 2 - r);
      const ox = Math.max(qx, 0);
      const oy = Math.max(qy, 0);
      const depth = r - (Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0));

      let nx = 0;
      let ny = 0;
      let m = 0;
      if (depth >= 0 && depth < bezel) {
        if (ox > 0 || oy > 0) {
          const len = Math.hypot(ox, oy) || 1;
          nx = (ox / len) * Math.sign(px);
          ny = (oy / len) * Math.sign(py);
        } else if (qx > qy) {
          nx = Math.sign(px);
        } else {
          ny = Math.sign(py);
        }
        const t = 1 - depth / bezel;
        m = t * t;
      }

      const i = (y * w + x) * 4;
      d[i] = 128 + nx * m * 127;
      d[i + 1] = 128 + ny * m * 127;
      d[i + 2] = 128;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

// Chromium (WebView2) can feed an SVG filter into backdrop-filter, which gives
// real refraction. The CSS blur in the stylesheet stays as the fallback.
export function liquid(el: HTMLElement, opt: LiquidOptions) {
  const id = `lg-${counter++}`;

  const filter = document.createElementNS(SVG_NS, 'filter');
  filter.setAttribute('id', id);
  filter.setAttribute('color-interpolation-filters', 'sRGB');
  filter.setAttribute('filterUnits', 'userSpaceOnUse');
  filter.setAttribute('primitiveUnits', 'userSpaceOnUse');

  const image = document.createElementNS(SVG_NS, 'feImage');
  image.setAttribute('result', 'map');
  image.setAttribute('preserveAspectRatio', 'none');

  const disp = document.createElementNS(SVG_NS, 'feDisplacementMap');
  disp.setAttribute('in', 'SourceGraphic');
  disp.setAttribute('in2', 'map');
  disp.setAttribute('xChannelSelector', 'R');
  disp.setAttribute('yChannelSelector', 'G');
  disp.setAttribute('scale', String(-opt.strength));

  filter.append(image, disp);
  getDefs().append(filter);

  let lastKey = '';
  const apply = () => {
    const w = Math.round(el.offsetWidth);
    const h = Math.round(el.offsetHeight);
    if (w < 8 || h < 8) return;
    const r = radiusOf(el, w, h);
    const key = `${w}x${h}x${r}`;
    if (key === lastKey) return;
    lastKey = key;

    const href = buildMap(w, h, r, Math.min(opt.bezel, Math.min(w, h) / 2));
    if (!href) return;
    for (const node of [filter, image]) {
      node.setAttribute('x', '0');
      node.setAttribute('y', '0');
      node.setAttribute('width', String(w));
      node.setAttribute('height', String(h));
    }
    image.setAttribute('href', href);

    const css = `url(#${id}) blur(${opt.blur ?? 2}px) saturate(1.8) brightness(1.1)`;
    el.style.setProperty('backdrop-filter', css);
    el.style.setProperty('-webkit-backdrop-filter', css);
  };

  new ResizeObserver(apply).observe(el);
  apply();
}
