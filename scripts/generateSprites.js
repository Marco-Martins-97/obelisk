/**
 * Deterministic Hybrid Sprite Sheet Generator for Obelisk:
 * - Buildings (`buildings.png`, 48x48 cells): Design B Option 3 (Crisp HD pixel-art Landmarks + Courtyard Props)
 *   covering all 121 (buildingId, tier) entries + 9 dynamic build/empty/growing/ready/withered plot states.
 * - Terrain & POIs (`terrain.png`, 48x48 cells): 9 biomes, 3 waters, 3 treeless woodland floors,
 *   3 forest canopies, fog, 4 City Wall tiers, and 9 Continent POIs (Obelisk, Ruin, Capital, Village,
 *   Colony, Abandoned, Neutral, Ally, Enemy).
 * - Items (`items.png`, 32x32 cells): Design C smooth anti-aliased (64x64 -> 2x box-downsampled)
 *   bespoke cel-shaded icons for ALL 105 RESOURCES + `water` (Water Jar) with zero duplicates.
 * - Units (`units.png`, 32x32 cells): Design B HD pixel art for all 15 UNITS.
 * - Overlays (`overlays.png`, 16x16 cells): 6 Territory actions, 5 statuses, 7 Continent missions,
 *   7 Climate events, and all 73 Technologies.
 *
 * Pure Node ES6+ (zero external packages, zero Math.random()).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import {
  BIOMES,
  BUILDINGS,
  CLIMATE_EVENTS_BALANCE,
  CROPS,
  RESOURCES,
  TECHNOLOGIES,
  UNITS,
} from '../shared/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const SPRITE_OUT_DIR = path.join(ROOT_DIR, 'client', 'public', 'sprites');
const MANIFEST_OUT_PATH = path.join(ROOT_DIR, 'client', 'src', 'utils', 'spriteManifest.js');

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBody = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcBody), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 0;
    const srcOff = y * stride;
    raw.set(rgba.subarray(srcOff, srcOff + stride), rowOff + 1);
  }
  const idatData = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', idatData),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function parseColor(color) {
  if (!color) return [0, 0, 0, 0];
  if (Array.isArray(color)) return color;
  if (color.startsWith('#')) {
    const clean = color.slice(1);
    if (clean.length === 6) {
      return [
        parseInt(clean.slice(0, 2), 16),
        parseInt(clean.slice(2, 4), 16),
        parseInt(clean.slice(4, 6), 16),
        255,
      ];
    }
    if (clean.length === 8) {
      return [
        parseInt(clean.slice(0, 2), 16),
        parseInt(clean.slice(2, 4), 16),
        parseInt(clean.slice(4, 6), 16),
        parseInt(clean.slice(6, 8), 16),
      ];
    }
  }
  const m = color.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (m) {
    return [
      Math.round(Number(m[1])),
      Math.round(Number(m[2])),
      Math.round(Number(m[3])),
      m[4] !== undefined ? Math.round(Number(m[4]) * 255) : 255,
    ];
  }
  return [255, 255, 255, 255];
}

function hash2(x, y, seed = 1337) {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** RGBA raster surface supporting rects, polygons, ellipses, thick lines & 2x box supersampling. */
class PixelSurface {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.data = new Uint8Array(width * height * 4);
  }

  px(x, y, color, w = 1, h = 1) {
    const [sr, sg, sb, sa] = parseColor(color);
    if (sa <= 0) return;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = Math.floor(x + w);
    const y1 = Math.floor(y + h);
    for (let py = y0; py < y1; py += 1) {
      if (py < 0 || py >= this.height) continue;
      for (let pxIdx = x0; pxIdx < x1; pxIdx += 1) {
        if (pxIdx < 0 || pxIdx >= this.width) continue;
        const off = (py * this.width + pxIdx) * 4;
        if (sa === 255) {
          this.data[off] = sr;
          this.data[off + 1] = sg;
          this.data[off + 2] = sb;
          this.data[off + 3] = 255;
        } else {
          const alpha = sa / 255;
          const inv = 1 - alpha;
          this.data[off] = Math.round(sr * alpha + this.data[off] * inv);
          this.data[off + 1] = Math.round(sg * alpha + this.data[off + 1] * inv);
          this.data[off + 2] = Math.round(sb * alpha + this.data[off + 2] * inv);
          this.data[off + 3] = Math.min(255, Math.round(sa + this.data[off + 3] * inv));
        }
      }
    }
  }

  outlineBox(x, y, w, h, fill, border = '#111827', hi = null, shade = null) {
    this.px(x, y, border, w, h);
    if (w > 2 && h > 2) this.px(x + 1, y + 1, fill, w - 2, h - 2);
    if (hi && w > 2) this.px(x + 1, y + 1, hi, w - 2, 1);
    if (shade && h > 3) this.px(x + 1, y + h - 2, shade, w - 2, 1);
  }

  disc(cx, cy, r, fill, border = '#111827') {
    const r2 = r * r;
    const b2 = (r + 1.0) * (r + 1.0);
    for (let dy = -Math.ceil(r + 1); dy <= Math.ceil(r + 1); dy += 1) {
      for (let dx = -Math.ceil(r + 1); dx <= Math.ceil(r + 1); dx += 1) {
        const d2 = dx * dx + dy * dy;
        if (d2 <= r2) this.px(cx + dx, cy + dy, fill);
        else if (border && d2 <= b2) this.px(cx + dx, cy + dy, border);
      }
    }
  }

  fillEllipse(cx, cy, rx, ry, fill, border = null, hi = null) {
    const pad = border ? 1.5 : 0;
    const minY = Math.floor(cy - ry - pad);
    const maxY = Math.ceil(cy + ry + pad);
    const minX = Math.floor(cx - rx - pad);
    const maxX = Math.ceil(cx + rx + pad);
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const nx = (x - cx) / Math.max(0.5, rx);
        const ny = (y - cy) / Math.max(0.5, ry);
        const d = nx * nx + ny * ny;
        if (d <= 1.0) {
          this.px(x, y, fill);
        } else if (border) {
          const bx = (x - cx) / Math.max(0.5, rx + pad);
          const by = (y - cy) / Math.max(0.5, ry + pad);
          if (bx * bx + by * by <= 1.0) this.px(x, y, border);
        }
      }
    }
    if (hi) {
      this.fillEllipse(cx - rx * 0.25, cy - ry * 0.28, rx * 0.42, ry * 0.36, hi, null, null);
    }
  }

  fillPolygon(pts, fill) {
    if (!pts || pts.length < 3) return;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [, py] of pts) {
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y += 1) {
      const scanY = y + 0.5;
      const xs = [];
      for (let i = 0; i < pts.length; i += 1) {
        const [x1, y1] = pts[i];
        const [x2, y2] = pts[(i + 1) % pts.length];
        if ((y1 <= scanY && y2 > scanY) || (y2 <= scanY && y1 > scanY)) {
          xs.push(x1 + ((scanY - y1) * (x2 - x1)) / (y2 - y1));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const xStart = Math.round(xs[k]);
        const xEnd = Math.round(xs[k + 1]);
        if (xEnd > xStart) this.px(xStart, y, fill, xEnd - xStart, 1);
      }
    }
  }

  drawThickLine(x0, y0, x1, y1, radius, color) {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      this.disc(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, radius, color, null);
    }
  }

  /** Box-downsamples a 2x supersampled surface for silky anti-aliased Design C sprites. */
  downsample2x() {
    const outW = Math.floor(this.width / 2);
    const outH = Math.floor(this.height / 2);
    const out = new PixelSurface(outW, outH);
    for (let y = 0; y < outH; y += 1) {
      for (let x = 0; x < outW; x += 1) {
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        for (let dy = 0; dy < 2; dy += 1) {
          for (let dx = 0; dx < 2; dx += 1) {
            const off = ((y * 2 + dy) * this.width + (x * 2 + dx)) * 4;
            const pa = this.data[off + 3];
            r += this.data[off] * pa;
            g += this.data[off + 1] * pa;
            b += this.data[off + 2] * pa;
            a += pa;
          }
        }
        const dstOff = (y * outW + x) * 4;
        if (a > 0) {
          out.data[dstOff] = Math.round(r / a);
          out.data[dstOff + 1] = Math.round(g / a);
          out.data[dstOff + 2] = Math.round(b / a);
          out.data[dstOff + 3] = Math.round(a / 4);
        }
      }
    }
    return out;
  }

  blit(child, dx, dy) {
    for (let y = 0; y < child.height; y += 1) {
      for (let x = 0; x < child.width; x += 1) {
        const srcOff = (y * child.width + x) * 4;
        const a = child.data[srcOff + 3];
        if (a === 0) continue;
        const dstX = dx + x;
        const dstY = dy + y;
        if (dstX < 0 || dstY < 0 || dstX >= this.width || dstY >= this.height) continue;
        const dstOff = (dstY * this.width + dstX) * 4;
        this.data[dstOff] = child.data[srcOff];
        this.data[dstOff + 1] = child.data[srcOff + 1];
        this.data[dstOff + 2] = child.data[srcOff + 2];
        this.data[dstOff + 3] = a;
      }
    }
  }
}

const TIER_PALETTE = {
  1: { roof: '#b58954', roofHi: '#d6ab74', roofSh: '#7a5730', wall: '#8f6c47', wallSh: '#61462b', trim: '#a8a29e', accent: '#f59e0b', out: '#141820' },
  2: { roof: '#c26d3a', roofHi: '#e28f58', roofSh: '#85401d', wall: '#b89469', wallSh: '#846542', trim: '#d97706', accent: '#f97316', out: '#141820' },
  3: { roof: '#7c4a26', roofHi: '#a36538', roofSh: '#4d2b13', wall: '#c7a474', wallSh: '#8c6e44', trim: '#ca8a04', accent: '#eab308', out: '#141820' },
  4: { roof: '#475569', roofHi: '#64748b', roofSh: '#2d3748', wall: '#94a3b8', wallSh: '#5c6b7e', trim: '#cbd5e1', accent: '#38bdf8', out: '#0f172a' },
  5: { roof: '#991b1b', roofHi: '#dc2626', roofSh: '#691212', wall: '#cbd5e1', wallSh: '#8b99ab', trim: '#fbbf24', accent: '#fef08a', out: '#0f172a' },
};

// =========================================================================
// 1. DESIGN B TERRAIN, WOODLAND FLOORS, WALLS & POIs (48x48)
// =========================================================================

function drawTerrain48(s, kind, seedVal = 7, night = false) {
  const dayBases = {
    ocean: ['#1e3a8a', '#1d4ed8', '#2563eb', '#60a5fa'],
    lake: ['#1d4ed8', '#2563eb', '#3b82f6', '#93c5fd'],
    river: ['#0369a1', '#0284c7', '#0ea5e9', '#bae6fd'],
    spring: ['#0284c7', '#38bdf8', '#7dd3fc', '#e0f2fe'],
    grassland: ['#4d7c0f', '#65a30d', '#84cc16', '#bef264'],
    temperate_forest: ['#3f6212', '#4d7c0f', '#15803d', '#4ade80'],
    ground_temperate_forest: ['#4d7c0f', '#5b8a1d', '#65a30d', '#a3e635'],
    taiga: ['#334155', '#475569', '#2f6b55', '#6ee7b7'],
    ground_taiga: ['#475569', '#576574', '#64748b', '#94a3b8'],
    tropical_forest: ['#14532d', '#166534', '#059669', '#34d399'],
    ground_tropical_forest: ['#15803d', '#166534', '#22c55e', '#4ade80'],
    savanna: ['#854d0e', '#a16207', '#ca8a04', '#fde047'],
    desert: ['#b45309', '#d97706', '#f59e0b', '#fcd34d'],
    tundra: ['#64748b', '#94a3b8', '#cbd5e1', '#f1f5f9'],
    mountain: ['#44403c', '#57534e', '#78716c', '#f8fafc'],
    fog: ['#090e1a', '#0f172a', '#1e293b', '#334155'],
  };
  const nightBases = {
    ocean: ['#09132e', '#0c1b40', '#132959', '#38bdf8'],
    lake: ['#0a1738', '#0f234c', '#18376b', '#7dd3fc'],
    river: ['#0b1c36', '#0f2340', '#183e63', '#bae6fd'],
    spring: ['#0e253f', '#143659', '#2a6f97', '#e0f2fe'],
    grassland: ['#101f24', '#16282e', '#1e363c', '#2d5154'],
    temperate_forest: ['#0e1c20', '#14262b', '#0f2e28', '#22594a'],
    ground_temperate_forest: ['#102024', '#162b30', '#1d383e', '#2c5252'],
    taiga: ['#121b26', '#192433', '#1c3336', '#3d636e'],
    ground_taiga: ['#151f2b', '#1d2938', '#273647', '#42556b'],
    tropical_forest: ['#081a18', '#0d2621', '#103b31', '#1e5c4d'],
    ground_tropical_forest: ['#0a1e1a', '#102c25', '#153d32', '#23594a'],
    savanna: ['#221d1a', '#2e261f', '#3d3324', '#5c4b32'],
    desert: ['#29201b', '#382a21', '#4a3728', '#6e563e'],
    tundra: ['#1e293b', '#2b384c', '#475569', '#94a3b8'],
    mountain: ['#171a26', '#212636', '#333c52', '#cbd5e1'],
    fog: ['#050811', '#090e1a', '#111827', '#1e293b'],
  };
  const bases = night ? nightBases : dayBases;
  const pal = bases[kind] || bases.grassland;
  s.px(0, 0, pal[1], 48, 48);

  const isWater = kind === 'ocean' || kind === 'lake' || kind === 'river' || kind === 'spring';
  for (let i = 0; i < 34; i += 1) {
    const rx = Math.floor(hash2(seedVal * 31 + i, i * 17, 1) * 44);
    const ry = Math.floor(hash2(seedVal * 19 + i, i * 29, 2) * 44);
    if (isWater) {
      s.px(rx, ry, i % 3 === 0 ? pal[3] : pal[2], night ? 4 : 6, 1);
      if (night && i % 6 === 0) s.px(rx + 2, ry - 1, '#e0f2fe', 1, 1);
      if (i % 4 === 0) s.px(rx + 1, ry + 1, pal[0], 4, 1);
    } else if (kind === 'desert' || kind === 'savanna') {
      s.px(rx, ry, i % 2 === 0 ? pal[2] : pal[0], 7, 1);
    } else if (kind === 'fog') {
      s.px(rx, ry, pal[2], 4, 2);
    } else {
      s.px(rx, ry, i % 2 === 0 ? pal[2] : pal[0], 3, 1);
      if (i % 5 === 0) s.px(rx, ry - 1, pal[3], 2, 1);
    }
  }

  if (kind === 'mountain') {
    s.px(4, 42, night ? '#0b0e17' : '#1c1917', 40, 4);
    for (let row = 0; row < 30; row += 1) {
      const half = Math.floor((row * 19) / 30) + 1;
      s.px(24 - half, 7 + row, night ? '#3f4963' : '#78716c', half, 1);
      s.px(24, 7 + row, night ? '#212738' : '#44403c', half, 1);
    }
    for (let row = 0; row < 10; row += 1) {
      const half = Math.floor((row * 7) / 10) + 1;
      s.px(24 - half, 7 + row, night ? '#cbd5e1' : '#f8fafc', half, 1);
      s.px(24, 7 + row, night ? '#64748b' : '#cbd5e1', half, 1);
    }
  } else if (kind === 'temperate_forest' || kind === 'tropical_forest' || kind === 'taiga') {
    drawForestOverlay48(
      s,
      kind === 'taiga' ? 'forest_taiga' : kind === 'tropical_forest' ? 'forest_tropical' : 'forest_temperate',
      'full',
      night,
    );
  } else if (kind === 'spring') {
    s.disc(24, 24, 10, night ? '#2a6f97' : '#38bdf8', night ? '#071c30' : '#0c4a6e');
    s.px(19, 19, night ? '#bae6fd' : '#e0f2fe', 6, 3);
  }
}

function drawTreeAt48(s, tx, ty, kind, night = false) {
  s.px(tx - 6, ty + 7, night ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.32)', 13, 3);
  s.px(tx - 1, ty + 2, night ? '#1e1612' : '#5c3a21', 3, 7);
  if (kind === 'forest_taiga') {
    for (let r = 0; r < 11; r += 1) {
      const half = Math.floor(r * 0.75) + 1;
      s.px(tx - half, ty - 8 + r, night ? '#133538' : '#166534', half, 1);
      s.px(tx, ty - 8 + r, night ? '#0b2226' : '#064e3b', half, 1);
    }
    s.px(tx - 1, ty - 8, night ? '#94a3b8' : '#e2e8f0', 2, 2);
  } else {
    const leaf = night
      ? (kind === 'forest_tropical' ? '#0e3633' : '#102e33')
      : (kind === 'forest_tropical' ? '#059669' : '#15803d');
    const hi = night
      ? (kind === 'forest_tropical' ? '#1f5e56' : '#265859')
      : (kind === 'forest_tropical' ? '#34d399' : '#4ade80');
    const sh = night ? '#07171a' : '#064e3b';
    const out = night ? '#050c0f' : '#052e16';
    s.outlineBox(tx - 7, ty - 7, 15, 11, leaf, out, hi, sh);
  }
}

function drawStumpAndRoots48(s, tx, ty, snow = false, night = false) {
  s.px(tx - 5, ty + 6, night ? 'rgba(0,0,0,0.42)' : 'rgba(0,0,0,0.28)', 11, 3);
  // Exposed gnarled roots around the cut base
  s.px(tx - 5, ty + 5, night ? '#1c1410' : '#451a03', 4, 2);
  s.px(tx + 2, ty + 5, night ? '#1c1410' : '#451a03', 4, 2);
  s.px(tx - 1, ty + 6, night ? '#16100d' : '#3b2412', 3, 2);
  s.outlineBox(
    tx - 3,
    ty + 1,
    7,
    5,
    night ? '#3b2618' : '#78350f',
    night ? '#0b0e14' : '#1c1917',
    night ? '#7a5c3a' : '#eab308',
    night ? '#1c1410' : '#451a03',
  );
  s.px(tx - 1, ty + 2, night ? (snow ? '#94a3b8' : '#8a7a5c') : (snow ? '#e2e8f0' : '#fef08a'), 3, 1);
  s.px(tx + 5, ty + 6, night ? '#5c3c22' : '#d97706', 2, 1);
}

function drawForestOverlay48(s, kind, stage = 'full', night = false) {
  const spots = [[12, 15], [34, 16], [22, 32]];
  const treeCounts = { full: 3, med: 2, low: 1, zero: 0 };
  const keep = treeCounts[stage] ?? 3;
  spots.forEach(([tx, ty], i) => {
    if (i < keep) drawTreeAt48(s, tx, ty, kind, night);
    else drawStumpAndRoots48(s, tx, ty, kind === 'forest_taiga', night);
  });
  if (stage === 'low') {
    s.outlineBox(
      28,
      35,
      11,
      4,
      night ? '#452815' : '#92400e',
      night ? '#0a0d14' : '#141820',
      night ? '#633c22' : '#b45309',
    );
    s.px(37, 36, night ? '#947e56' : '#fde68a', 2, 2);
  }
}

function drawQuarryTile48(s, stage) {
  if (stage === 'full') {
    s.px(8, 30, 'rgba(0,0,0,0.28)', 32, 6);
    s.outlineBox(9, 13, 29, 19, '#94a3b8', '#141820', '#e2e8f0', '#475569');
    s.outlineBox(14, 10, 18, 9, '#cbd5e1', '#141820', '#ffffff', '#64748b');
    s.px(19, 19, '#334155', 2, 9);
    s.outlineBox(31, 29, 8, 6, '#cbd5e1', '#141820', '#f8fafc');
  } else if (stage === 'med') {
    s.outlineBox(7, 13, 34, 24, '#64748b', '#141820', '#cbd5e1', '#334155');
    s.outlineBox(11, 18, 22, 14, '#334155', '#0f172a', '#475569', '#1e293b');
    s.outlineBox(31, 27, 9, 8, '#cbd5e1', '#141820', '#ffffff', '#94a3b8');
    s.px(25, 20, '#0f172a', 5, 8);
  } else if (stage === 'low') {
    s.outlineBox(6, 11, 36, 28, '#475569', '#0f172a', '#94a3b8', '#1e293b');
    s.outlineBox(10, 15, 28, 21, '#1e293b', '#020617', '#334155', '#090d16');
    s.outlineBox(9, 12, 11, 5, '#cbd5e1', '#141820', '#f8fafc');
    s.px(16, 25, '#64748b', 5, 4);
  } else {
    s.outlineBox(7, 12, 34, 26, '#334155', '#090d16', null, '#0f172a');
    s.px(11, 16, '#1e293b', 26, 18);
    s.px(13, 28, '#475569', 5, 3);
    s.px(24, 21, '#475569', 6, 3);
    s.px(30, 30, '#64748b', 3, 2);
  }
}

function drawMineTile48(s, stage) {
  if (stage === 'full') {
    s.outlineBox(9, 12, 30, 24, '#57534e', '#141820', '#a8a29e', '#292524');
    s.px(17, 22, '#090d16', 14, 14);
    s.px(17, 20, '#b45309', 14, 3);
    s.px(17, 23, '#b45309', 2, 13);
    s.px(29, 23, '#b45309', 2, 13);
    s.px(12, 15, '#fbbf24', 4, 3);
    s.px(31, 16, '#f97316', 4, 3);
    s.px(22, 14, '#38bdf8', 3, 3);
    s.outlineBox(28, 32, 11, 6, '#f97316', '#141820', '#fbbf24');
  } else if (stage === 'med') {
    s.outlineBox(8, 12, 32, 26, '#44403c', '#141820', '#78716c', '#1c1917');
    s.px(15, 20, '#090d16', 18, 17);
    s.px(15, 18, '#92400e', 18, 3);
    s.px(15, 21, '#92400e', 2, 16);
    s.px(31, 21, '#92400e', 2, 16);
    s.px(11, 15, '#fbbf24', 3, 2);
    s.outlineBox(28, 32, 8, 5, '#475569', '#141820', '#f97316');
  } else if (stage === 'low') {
    s.outlineBox(7, 11, 34, 28, '#292524', '#090d16', '#57534e', '#090d16');
    s.px(12, 16, '#090d16', 24, 19);
    s.px(11, 13, '#92400e', 26, 2);
    s.px(13, 18, '#f59e0b', 2, 2);
    s.px(32, 31, '#57534e', 6, 4);
  } else {
    s.outlineBox(8, 12, 32, 26, '#292524', '#090d16', '#44403c');
    s.px(13, 17, '#090d16', 22, 18);
    s.px(12, 21, '#78350f', 24, 3);
    s.px(12, 28, '#5c3a21', 24, 3);
    s.px(19, 17, '#451a03', 3, 18);
    s.px(27, 17, '#451a03', 3, 18);
  }
}

function drawClayTile48(s, stage) {
  if (stage === 'full') {
    s.outlineBox(8, 14, 32, 22, '#c2410c', '#451a03', '#fb923c', '#7c2d12');
    s.outlineBox(12, 18, 22, 12, '#ea580c', '#451a03', '#fdba74');
    s.px(15, 29, '#0284c7', 10, 4);
    s.outlineBox(30, 30, 8, 6, '#ea580c', '#451a03', '#fdba74');
  } else if (stage === 'med') {
    s.outlineBox(7, 13, 34, 24, '#9a3412', '#451a03', '#d97706', '#431407');
    s.outlineBox(11, 18, 25, 15, '#7c2d12', '#271206', '#9a3412');
    s.px(14, 23, '#0369a1', 15, 7);
    s.px(16, 24, '#38bdf8', 7, 2);
  } else if (stage === 'low') {
    s.outlineBox(6, 12, 36, 26, '#7c2d12', '#1c1917', '#b45309', '#292524');
    s.px(10, 16, '#431407', 28, 19);
    s.px(13, 19, '#0369a1', 21, 12);
    s.px(16, 21, '#0ea5e9', 9, 2);
  } else {
    s.outlineBox(7, 12, 34, 26, '#44403c', '#090d16', '#57534e');
    s.px(11, 16, '#1e293b', 26, 18);
    s.px(13, 18, '#0c4a6e', 22, 14);
    s.px(17, 22, '#0369a1', 10, 3);
  }
}

function drawWallEdge48(s, tier) {
  const wallCol = tier === 2 ? '#a16207' : tier === 3 ? '#94a3b8' : tier === 4 ? '#b91c1c' : '#cbd5e1';
  const capCol = tier === 2 ? '#ca8a04' : tier === 3 ? '#cbd5e1' : tier === 4 ? '#f59e0b' : '#fbbf24';
  s.outlineBox(0, 17, 48, 15, wallCol, '#111827', capCol, '#1e293b');
  for (let x = 2; x < 46; x += 8) {
    s.outlineBox(x, 12, 5, 6, capCol, '#111827');
  }
}

// =========================================================================
// 2. DESIGN B OPTION 3 BUILDINGS (48x48) — LANDMARK + COURTYARD PROPS
// =========================================================================

function drawBuilding48(s, id, tier = 1) {
  const p = TIER_PALETTE[Math.max(1, Math.min(5, tier))];
  s.px(6, 39, 'rgba(2, 6, 23, 0.38)', 36, 5);

  if (id === 'constructing') {
    s.outlineBox(7, 29, 34, 13, '#78553a', '#111827', '#a17c5b', '#4b3320');
    s.px(10, 10, '#a16207', 3, 29);
    s.px(35, 10, '#a16207', 3, 29);
    s.px(9, 15, '#ca8a04', 30, 3);
    s.px(9, 24, '#ca8a04', 30, 3);
    s.outlineBox(33, 33, 9, 8, '#d97706', '#111827', '#fde68a');
    return;
  }

  if (id.startsWith('crop_field')) {
    const suffix = id.slice('crop_field_'.length);
    if (suffix === 'rice') {
      // Flooded rice paddy frame (mud/stone dyke + shimmering water trenches)
      s.outlineBox(4, 7, 40, 34, '#574c3f', '#291a0d', '#7c6d5c', '#2b241c');
      s.px(6, 9, '#0284c7', 36, 30);
      s.px(6, 9, '#38bdf8', 36, 1);
      for (let r = 0; r < 5; r += 1) {
        const ry = 12 + r * 6;
        s.px(7, ry, '#7dd3fc', 34, 1);
        for (let c = 0; c < 8; c += 1) {
          const cx = 8 + c * 4;
          s.px(cx, ry - 2, '#16a34a', 2, 3);
          s.px(cx + 1, ry - 3, '#4ade80', 1, 2);
          s.px(cx, ry + 1, '#0369a1', 2, 1);
        }
      }
      return;
    }

    const cState = suffix;
    s.outlineBox(4, 7, 40, 34, '#6b4226', '#291a0d', tier >= 4 ? '#94a3b8' : '#8b5a36', '#422613');
    for (let r = 0; r < 5; r += 1) {
      const ry = 11 + r * 6;
      s.px(7, ry, '#472a16', 34, 2);
      if (cState === 'empty') continue;
      for (let c = 0; c < 8; c += 1) {
        const cx = 8 + c * 4;
        if (cState === 'grain' || cState === 'ready') {
          s.px(cx, ry - 3, tier >= 4 && cState === 'ready' ? '#f59e0b' : '#ca8a04', 2, 4);
          s.px(cx, ry - 4, '#fef08a', 2, 2);
        } else if (cState === 'rye') {
          const sway = (c + r) % 2;
          s.px(cx + sway, ry - 4, '#a18852', 1, 5);
          s.px(cx, ry - 5, '#e7d79c', 2, 2);
          s.px(cx + 1, ry - 6, '#fef9c3', 1, 1);
        } else if (cState === 'millet') {
          s.px(cx, ry - 2, '#65a30d', 2, 3);
          s.px(cx, ry - 4, '#d97706', 2, 2);
          s.px(cx + (c % 2), ry - 5, '#fcd34d', 1, 1);
        } else if (cState === 'cabbage') {
          if (c % 2 === 0) {
            const bx = cx + 1;
            s.px(bx - 1, ry - 2, '#14532d', 5, 4);
            s.px(bx, ry - 3, '#22c55e', 3, 4);
            s.px(bx, ry - 2, '#86efac', 2, 2);
            s.px(bx + 1, ry - 1, '#bbf7d0', 1, 1);
          }
        } else if (cState === 'vegetables') {
          s.px(cx, ry - 1, '#ea580c', 2, 2);
          s.px(cx, ry - 1, '#fdba74', 1, 1);
          s.px(cx - 1, ry - 3, '#15803d', 1, 2);
          s.px(cx + 1, ry - 3, '#22c55e', 2, 2);
          s.px(cx, ry - 4, '#4ade80', 1, 1);
        } else if (cState === 'turnip') {
          s.px(cx, ry - 1, '#9333ea', 3, 2);
          s.px(cx, ry, '#f1f5f9', 3, 1);
          s.px(cx + 1, ry - 3, '#16a34a', 2, 2);
          s.px(cx, ry - 4, '#4ade80', 1, 1);
        } else if (cState === 'flax') {
          s.px(cx, ry - 3, '#4d7c0f', 1, 4);
          s.px(cx + 2, ry - 2, '#65a30d', 1, 3);
          if ((c + r) % 2 === 0) {
            s.px(cx - 1, ry - 4, '#38bdf8', 2, 2);
            s.px(cx, ry - 4, '#e0f2fe', 1, 1);
          } else {
            s.px(cx + 1, ry - 3, '#60a5fa', 2, 1);
          }
        } else if (cState === 'chickpeas') {
          s.px(cx, ry - 2, '#4d7c0f', 3, 3);
          s.px(cx + 1, ry - 3, '#84cc16', 2, 2);
          if (c % 2 === 0) {
            s.px(cx, ry - 1, '#eab308', 1, 2);
            s.px(cx + 2, ry - 2, '#fde68a', 1, 1);
          }
        } else if (cState === 'melon') {
          s.px(cx, ry - 1, '#15803d', 4, 2);
          if (c % 2 === 1 && r % 2 === 0) {
            s.px(cx - 1, ry - 3, '#052e16', 5, 4);
            s.px(cx, ry - 3, '#22c55e', 3, 3);
            s.px(cx, ry - 2, '#14532d', 1, 2);
            s.px(cx + 2, ry - 2, '#14532d', 1, 2);
            s.px(cx + 1, ry - 3, '#86efac', 1, 1);
          } else if (c % 3 === 0 && r % 2 === 1) {
            s.px(cx, ry - 3, '#052e16', 4, 4);
            s.px(cx + 1, ry - 2, '#16a34a', 2, 2);
            s.px(cx + 1, ry - 2, '#4ade80', 1, 1);
          }
        } else if (cState === 'cotton') {
          s.px(cx, ry - 3, '#166534', 2, 4);
          s.px(cx - 1, ry - 2, '#15803d', 1, 2);
          if ((c + r) % 2 === 0) {
            s.px(cx, ry - 5, '#e2e8f0', 3, 3);
            s.px(cx, ry - 5, '#f8fafc', 2, 2);
          } else {
            s.px(cx + 1, ry - 4, '#f8fafc', 2, 2);
          }
        } else if (cState === 'withered') {
          s.px(cx, ry - 1, '#78716c', 2, 2);
        } else {
          s.px(cx, ry - 2, '#22c55e', 2, 3);
        }
      }
    }
    if (cState === 'empty') {
      // Corner wooden plot markers clearly indicating an empty unplanted field
      s.px(6, 9, '#c4955e', 2, 4);
      s.px(40, 9, '#c4955e', 2, 4);
      s.px(6, 35, '#c4955e', 2, 4);
      s.px(40, 35, '#c4955e', 2, 4);
    }
    return;
  }

  if (id.startsWith('orchard')) {
    const oState = id.endsWith('ready')
      ? 'ready'
      : id.endsWith('growing')
        ? 'growing'
        : id.endsWith('withered')
          ? 'withered'
          : 'empty';
    s.outlineBox(4, 7, 40, 34, '#4d7c0f', '#14532d', '#65a30d', '#365314');
    const holes = [[14, 17], [33, 17], [14, 32], [33, 32]];
    for (const [hx, hy] of holes) {
      s.outlineBox(hx - 4, hy, 8, 5, '#5c3a21', '#291a0d');
      if (oState === 'empty') continue;
      s.px(hx - 1, hy - 3, '#5c3a21', 3, 6);
      if (oState === 'growing') {
        s.outlineBox(hx - 3, hy - 8, 7, 6, '#22c55e', '#052e16', '#86efac');
      } else {
        const canopy = oState === 'withered' ? '#78716c' : '#16a34a';
        const hi = oState === 'withered' ? '#a8a29e' : '#4ade80';
        s.outlineBox(hx - 6, hy - 11, 13, 10, canopy, '#052e16', hi, '#14532d');
        if (oState === 'ready') {
          s.px(hx - 3, hy - 8, '#ef4444', 2, 2);
          s.px(hx + 2, hy - 6, '#fbbf24', 2, 2);
        }
      }
    }
    return;
  }

  if (id === 'main') {
    if (tier >= 3) {
      s.outlineBox(4, 11, 10, 30, p.wall, p.out, p.trim, p.wallSh);
      s.outlineBox(34, 11, 10, 30, p.wall, p.out, p.trim, p.wallSh);
      s.outlineBox(3, 7, 12, 6, p.roof, p.out, p.roofHi, p.roofSh);
      s.outlineBox(33, 7, 12, 6, p.roof, p.out, p.roofHi, p.roofSh);
    }
    s.outlineBox(9, 19, 30, 23, p.wall, p.out, p.trim, p.wallSh);
    for (let r = 0; r < 12; r += 1) {
      const ins = Math.max(0, 6 - Math.floor(r / 2));
      s.px(7 + ins, 7 + r, p.out, 34 - ins * 2, 1);
      s.px(8 + ins, 7 + r, r < 2 ? p.roofHi : r > 9 ? p.roofSh : p.roof, 32 - ins * 2, 1);
    }
    s.outlineBox(19, 29, 10, 13, '#451a03', p.out, '#78350f');
    s.px(23, 2, p.accent, 2, 6);
    s.px(25, 3, p.accent, 6, 3);
    s.px(13, 25, '#fef08a', 3, 4);
    s.px(32, 25, '#fef08a', 3, 4);
  } else if (id === 'house') {
    if (tier === 1) {
      for (let r = 0; r < 22; r += 1) {
        const half = Math.floor((r * 14) / 22) + 3;
        s.px(24 - half - 1, 13 + r, p.out, half * 2 + 2, 1);
        s.px(24 - half, 13 + r, p.roof, half, 1);
        s.px(24, 13 + r, p.roofSh, half, 1);
      }
      s.outlineBox(20, 27, 8, 12, '#1c1917', p.out);
    } else {
      s.outlineBox(8, 22, 32, 19, p.wall, p.out, null, p.wallSh);
      if (tier >= 4) {
        s.px(9, 27, p.wallSh, 30, 1);
        s.px(9, 33, p.wallSh, 30, 1);
      }
      s.outlineBox(5, 11, 38, 13, p.roof, p.out, p.roofHi, p.roofSh);
      if (tier >= 3) s.outlineBox(31, 5, 6, 9, p.wallSh, p.out, p.trim);
      s.outlineBox(20, 29, 8, 12, '#78350f', p.out, '#b45309');
      s.px(12, 26, '#fde047', 4, 4);
      s.px(32, 26, '#fde047', 4, 4);
      s.outlineBox(6, 35, 6, 5, '#22c55e', '#14532d');
    }
  } else if (id === 'warehouse') {
    s.outlineBox(5, 20, 38, 21, p.wall, p.out, p.trim, p.wallSh);
    s.outlineBox(4, 12, 40, 10, p.roof, p.out, p.roofHi, p.roofSh);
    s.outlineBox(15, 25, 18, 16, '#78350f', p.out, '#92400e');
    s.px(23, 26, p.out, 2, 14);
    s.outlineBox(5, 33, 8, 8, '#d97706', p.out, '#fde68a');
    s.outlineBox(35, 33, 8, 8, '#b45309', p.out, '#fbbf24');
    s.outlineBox(36, 26, 7, 7, '#d97706', p.out, '#fde68a');
  } else if (id === 'granary') {
    s.outlineBox(13, 12, 22, 29, p.wall, p.out, p.trim, p.wallSh);
    s.outlineBox(13, 20, 22, 3, '#eab308', p.out);
    s.outlineBox(13, 30, 22, 3, '#eab308', p.out);
    for (let r = 0; r < 9; r += 1) {
      const half = Math.floor((r * 12) / 9) + 2;
      s.px(24 - half - 1, 4 + r, p.out, half * 2 + 2, 1);
      s.px(24 - half, 4 + r, '#ca8a04', half, 1);
      s.px(24, 4 + r, '#a16207', half, 1);
    }
    s.outlineBox(5, 33, 7, 8, '#fef08a', p.out, '#ffffff');
    s.outlineBox(36, 33, 7, 8, '#fde047', p.out, '#fef9c3');
  } else if (id === 'cistern' || id === 'well') {
    if (id === 'cistern') {
      s.outlineBox(6, 17, 36, 23, p.wall, p.out, p.trim, p.wallSh);
      s.outlineBox(9, 11, 30, 12, '#0284c7', p.out, '#7dd3fc', '#0369a1');
      s.px(14, 15, '#e0f2fe', 10, 2);
      s.outlineBox(35, 32, 7, 8, '#92400e', p.out, '#38bdf8');
    } else {
      s.outlineBox(12, 24, 24, 16, p.wall, p.out, p.trim, p.wallSh);
      s.outlineBox(15, 26, 18, 6, '#0284c7', p.out, '#7dd3fc');
      s.px(13, 12, '#78350f', 3, 14);
      s.px(32, 12, '#78350f', 3, 14);
      s.outlineBox(10, 7, 28, 7, p.roof, p.out, p.roofHi);
      s.outlineBox(6, 33, 6, 7, '#b45309', p.out, '#38bdf8');
    }
  } else if (id === 'barracks') {
    s.outlineBox(5, 17, 38, 24, p.wall, p.out, p.trim, p.wallSh);
    s.outlineBox(4, 11, 40, 7, '#991b1b', p.out, '#ef4444');
    for (let x = 5; x < 41; x += 7) s.outlineBox(x, 8, 5, 4, p.wall, p.out);
    s.outlineBox(19, 27, 10, 14, '#450a0a', p.out);
    s.outlineBox(9, 21, 6, 9, '#fbbf24', p.out, '#fef08a');
    s.outlineBox(33, 21, 6, 9, '#fbbf24', p.out, '#fef08a');
    s.outlineBox(36, 32, 8, 9, '#cbd5e1', p.out, '#ffffff');
  } else if (id === 'firepit') {
    if (tier === 1) {
      s.outlineBox(10, 24, 28, 16, '#64748b', p.out, '#94a3b8');
      s.px(16, 29, '#78350f', 16, 6);
      s.px(19, 20, '#ef4444', 10, 12);
      s.px(21, 23, '#fde047', 6, 8);
      s.outlineBox(6, 33, 7, 6, '#92400e', p.out, '#fde68a');
    } else {
      s.outlineBox(7, 20, 34, 21, p.wall, p.out, p.trim, p.wallSh);
      s.outlineBox(5, 12, 38, 9, p.roof, p.out, p.roofHi);
      s.outlineBox(30, 4, 7, 12, p.wallSh, p.out, p.trim);
      s.outlineBox(18, 28, 12, 13, '#f97316', p.out, '#fde047');
      s.outlineBox(35, 34, 8, 7, '#ca8a04', p.out, '#fef08a');
    }
  } else if (id === 'kiln') {
    s.outlineBox(10, 20, 28, 21, tier >= 4 ? '#64748b' : '#b45309', p.out, p.roofHi, '#451a03');
    s.outlineBox(14, 12, 20, 9, tier >= 4 ? '#475569' : '#9a3412', p.out, p.trim);
    s.outlineBox(19, 5, 10, 8, '#334155', p.out, '#94a3b8');
    s.outlineBox(18, 28, 12, 13, '#ef4444', p.out, '#fde047');
    s.outlineBox(4, 34, 7, 7, '#dc2626', p.out, '#fca5a5');
    s.px(22, 1, '#cbd5e1', 6, 3);
  } else if (id === 'foundry') {
    s.outlineBox(7, 20, 34, 21, '#334155', p.out, '#64748b', '#1e293b');
    s.outlineBox(10, 4, 8, 17, '#475569', p.out, '#94a3b8');
    s.outlineBox(30, 4, 8, 17, '#475569', p.out, '#94a3b8');
    s.outlineBox(18, 27, 12, 14, '#f97316', p.out, '#fef08a');
    s.outlineBox(4, 33, 7, 7, '#ea580c', p.out, '#fdba74');
    s.px(11, 1, '#94a3b8', 6, 2);
    s.px(31, 1, '#94a3b8', 6, 2);
  } else if (id === 'smithy') {
    s.outlineBox(6, 18, 36, 22, p.wallSh, p.out, p.trim);
    s.outlineBox(4, 9, 40, 10, '#7f1d1d', p.out, '#dc2626', '#450a0a');
    s.outlineBox(9, 27, 13, 10, '#475569', p.out, '#e2e8f0');
    s.outlineBox(12, 37, 7, 4, '#334155', p.out);
    s.outlineBox(26, 24, 11, 15, '#ef4444', p.out, '#fde047');
    s.outlineBox(37, 32, 7, 9, '#94a3b8', p.out, '#f8fafc');
  } else if (id === 'timber_camp') {
    s.outlineBox(5, 20, 24, 19, '#78350f', p.out, '#b45309');
    s.outlineBox(4, 13, 26, 8, p.roof, p.out, p.roofHi);
    s.outlineBox(29, 30, 14, 9, '#92400e', p.out, '#fde68a');
    s.outlineBox(30, 24, 12, 7, '#78350f', p.out, '#fde68a');
    s.outlineBox(12, 6, 14, 7, '#15803d', '#052e16', '#4ade80');
  } else if (id === 'mine') {
    s.outlineBox(5, 11, 38, 30, '#57534e', p.out, '#a8a29e', '#292524');
    s.px(15, 22, '#090d16', 18, 19);
    s.px(15, 20, p.roof, 18, 3);
    s.px(15, 23, p.roof, 3, 18);
    s.px(30, 23, p.roof, 3, 18);
    s.outlineBox(29, 34, 11, 7, '#475569', p.out, '#fbbf24');
    s.px(14, 15, '#fbbf24', 3, 3);
    s.px(32, 16, '#38bdf8', 3, 3);
  } else if (id === 'quarry') {
    s.outlineBox(4, 15, 40, 25, '#94a3b8', p.out, '#cbd5e1', '#475569');
    s.outlineBox(9, 21, 20, 15, '#475569', p.out, '#64748b');
    s.outlineBox(30, 29, 12, 10, '#cbd5e1', p.out, '#ffffff');
    s.px(32, 9, '#78350f', 3, 18);
    s.px(21, 9, '#78350f', 14, 3);
  } else if (id === 'clay_pit') {
    s.outlineBox(4, 16, 40, 24, '#b45309', p.out, '#d97706', '#78350f');
    s.outlineBox(10, 22, 26, 14, '#9a3412', '#451a03', '#c2410c');
    s.px(14, 26, '#0284c7', 11, 6);
    s.outlineBox(31, 14, 11, 9, '#c2410c', p.out, '#fb923c');
  } else if (id === 'farm') {
    s.outlineBox(5, 20, 27, 20, '#9a3412', p.out, '#c2410c', '#7c2d12');
    s.outlineBox(4, 10, 29, 11, p.roof, p.out, p.roofHi, p.roofSh);
    s.outlineBox(13, 26, 11, 14, '#78350f', p.out);
    s.outlineBox(33, 16, 11, 24, p.wall, p.out, p.trim);
    s.outlineBox(33, 11, 11, 6, p.roof, p.out, p.roofHi);
    s.outlineBox(4, 34, 7, 7, '#eab308', p.out, '#fef08a');
  } else if (id === 'animal_pen' || id === 'stables') {
    s.outlineBox(4, 21, 40, 20, '#78350f', p.out, '#b45309');
    s.px(7, 24, '#854d0e', 34, 14);
    if (id === 'stables') {
      s.outlineBox(7, 10, 22, 16, '#92400e', p.out, '#d97706');
      s.outlineBox(6, 5, 24, 7, p.roof, p.out, p.roofHi);
    }
    for (let x = 5; x <= 39; x += 8) s.px(x, 36, '#d97706', 3, 6);
    s.outlineBox(30, 27, 8, 6, id === 'stables' ? '#78350f' : '#f8fafc', p.out);
    s.outlineBox(13, 29, 6, 5, '#e5e7eb', p.out);
    s.outlineBox(35, 34, 7, 6, '#0284c7', p.out, '#7dd3fc');
  } else if (id === 'apiary') {
    s.outlineBox(4, 21, 40, 19, '#3f6212', '#14532d', '#65a30d');
    const hives = [[10, 20], [21, 16], [32, 21]];
    for (const [hx, hy] of hives) {
      s.outlineBox(hx, hy, 8, 11, '#facc15', p.out, '#fef08a', '#ca8a04');
      s.px(hx + 3, hy + 7, '#111827', 2, 3);
    }
    s.outlineBox(6, 33, 7, 6, '#f59e0b', p.out, '#fef3c7');
  } else if (id === 'greenhouse') {
    const frame = tier >= 5 ? '#cbd5e1' : '#64748b';
    const roofHi = tier >= 5 ? '#7dd3fc' : '#38bdf8';
    s.outlineBox(6, 28, 36, 13, tier >= 5 ? '#475569' : '#78350f', p.out, '#94a3b8');
    s.outlineBox(7, 14, 34, 17, '#0284c7', p.out, '#bae6fd');
    s.px(9, 16, '#e0f2fe', 9, 12);
    s.px(20, 16, '#7dd3fc', 9, 12);
    s.px(31, 16, '#38bdf8', 8, 12);
    s.px(10, 24, '#16a34a', 7, 4);
    s.px(21, 23, '#22c55e', 7, 5);
    s.px(32, 24, '#4ade80', 6, 4);
    s.outlineBox(5, 10, 38, 5, frame, p.out, roofHi);
    s.px(18, 14, frame, 2, 17);
    s.px(29, 14, frame, 2, 17);
    if (tier >= 5) {
      s.outlineBox(18, 6, 12, 5, '#fbbf24', p.out, '#fef08a');
    }
    s.outlineBox(19, 31, 10, 10, '#1e293b', p.out, '#38bdf8');
  } else if (id === 'market') {
    s.outlineBox(7, 22, 34, 18, p.wall, p.out, p.trim);
    for (let x = 5; x < 42; x += 6) {
      s.outlineBox(x, 12, 7, 11, (x / 6) % 2 === 0 ? '#7c3aed' : '#fef3c7', p.out);
    }
    s.outlineBox(11, 31, 8, 9, '#fbbf24', p.out, '#fef08a');
    s.outlineBox(29, 31, 8, 9, '#0284c7', p.out, '#7dd3fc');
  } else if (id === 'expedition_outpost') {
    s.outlineBox(7, 19, 34, 21, p.wall, p.out, p.trim);
    s.outlineBox(5, 10, 38, 10, '#0e7490', p.out, '#22d3ee');
    s.px(23, 2, '#fbbf24', 2, 9);
    s.px(25, 3, '#06b6d4', 8, 4);
    s.outlineBox(19, 29, 10, 11, '#111827', p.out);
    s.outlineBox(34, 33, 8, 7, '#a16207', p.out, '#fde68a');
  } else if (id === 'workshop') {
    s.outlineBox(6, 20, 36, 20, p.wall, p.out, p.trim, p.wallSh);
    s.outlineBox(4, 10, 40, 11, p.roof, p.out, p.roofHi);
    s.outlineBox(10, 30, 14, 9, '#d97706', p.out, '#fde68a');
    s.disc(33, 30, 5, '#cbd5e1', p.out);
    s.outlineBox(36, 34, 7, 6, '#f59e0b', p.out, '#fef3c7');
  } else if (id === 'academy') {
    s.outlineBox(6, 18, 36, 23, '#e2e8f0', p.out, '#ffffff', '#94a3b8');
    s.outlineBox(11, 7, 26, 12, '#4f46e5', p.out, '#818cf8', '#312e81');
    s.px(23, 2, '#fbbf24', 2, 6);
    for (let x = 10; x <= 34; x += 6) s.px(x, 22, '#94a3b8', 3, 17);
    s.outlineBox(36, 33, 8, 7, '#1d4ed8', p.out, '#93c5fd');
  } else if (id === 'watchtower') {
    s.outlineBox(14, 11, 20, 30, p.wall, p.out, p.trim, p.wallSh);
    s.outlineBox(11, 6, 26, 7, p.roof, p.out, p.roofHi);
    s.px(20, 17, '#111827', 8, 4);
    s.px(23, 1, p.accent, 2, 6);
    s.outlineBox(7, 34, 7, 7, '#78350f', p.out, '#fbbf24');
  } else if (id === 'port') {
    s.px(3, 28, '#0284c7', 42, 15);
    s.outlineBox(5, 21, 38, 8, '#92400e', p.out, '#d97706');
    s.outlineBox(7, 10, 19, 14, p.roof, p.out, p.roofHi);
    s.px(34, 7, '#78350f', 3, 20);
    s.outlineBox(28, 7, 9, 8, '#f8fafc', p.out, '#ffffff');
    s.outlineBox(10, 32, 12, 6, '#b45309', p.out, '#fde68a');
  } else if (id === 'windmill') {
    s.outlineBox(15, 15, 18, 26, p.wall, p.out, p.trim, p.wallSh);
    s.outlineBox(14, 9, 20, 7, p.roof, p.out, p.roofHi);
    s.drawThickLine(10, 5, 38, 33, 2.2, p.out);
    s.drawThickLine(38, 5, 10, 33, 2.2, p.out);
    s.drawThickLine(10, 5, 38, 33, 1.2, '#fef3c7');
    s.drawThickLine(38, 5, 10, 33, 1.2, '#fef3c7');
    s.outlineBox(22, 17, 4, 4, '#78350f', p.out);
    s.outlineBox(5, 34, 7, 7, '#fde047', p.out, '#ffffff');
  } else if (id === 'watermill') {
    s.outlineBox(8, 17, 26, 23, p.wall, p.out, p.trim, p.wallSh);
    s.outlineBox(6, 10, 30, 8, p.roof, p.out, p.roofHi);
    s.disc(37, 29, 7, '#78350f', p.out);
    s.px(36, 21, '#fde68a', 2, 16);
    s.px(29, 28, '#fde68a', 16, 2);
    s.px(30, 37, '#38bdf8', 14, 4);
  } else if (id === 'siege_workshop') {
    s.outlineBox(6, 18, 36, 22, p.wall, p.out, p.trim, p.wallSh);
    s.outlineBox(4, 10, 40, 10, tier >= 5 ? '#7f1d1d' : '#78350f', p.out, tier >= 5 ? '#dc2626' : '#d97706');
    s.outlineBox(14, 24, 20, 16, '#1e293b', p.out);
    s.px(16, 30, '#b45309', 16, 4);
    s.px(30, 29, '#cbd5e1', 4, 6);
    s.px(8, 22, '#f97316', 3, 3);
    s.px(37, 22, '#f97316', 3, 3);
  } else if (id === 'wall') {
    drawWallEdge48(s, tier);
  }
}

function drawPoi48(s, kind) {
  if (kind === 'obelisk') {
    s.outlineBox(10, 36, 28, 7, '#1e293b', '#090d16', '#475569');
    for (let r = 0; r < 28; r += 1) {
      const half = r < 6 ? Math.max(2, r) : 6;
      s.px(24 - half - 1, 6 + r, '#0f172a', half * 2 + 2, 1);
      s.px(24 - half, 6 + r, '#1e293b', half, 1);
      s.px(24, 6 + r, '#334155', half, 1);
    }
    s.px(23, 15, '#fbbf24', 2, 16);
    s.px(21, 8, '#fef08a', 6, 3);
  } else if (kind === 'ruin') {
    s.outlineBox(9, 15, 9, 25, '#94a3b8', '#1e1b4b', '#cbd5e1', '#475569');
    s.outlineBox(27, 22, 10, 18, '#94a3b8', '#1e1b4b', '#cbd5e1', '#475569');
    s.px(20, 30, '#c084fc', 6, 6);
  } else if (kind === 'capital') {
    drawBuilding48(s, 'main', 5);
    s.outlineBox(31, 2, 15, 11, '#fbbf24', '#111827', '#fef08a');
    s.px(36, 6, '#dc2626', 4, 4);
  } else if (kind === 'village') {
    drawBuilding48(s, 'main', 3);
    s.outlineBox(32, 3, 13, 10, '#f59e0b', '#111827', '#fef08a');
  } else if (kind === 'colony') {
    drawBuilding48(s, 'house', 3);
    s.outlineBox(32, 3, 13, 10, '#10b981', '#111827', '#6ee7b7');
  } else if (kind === 'abandoned') {
    drawBuilding48(s, 'house', 2);
    s.px(7, 7, '#dc2626', 34, 3);
    s.outlineBox(30, 3, 15, 12, '#ef4444', '#111827', '#fca5a5');
    s.px(36, 5, '#ffffff', 3, 7);
  } else if (kind === 'neutral_village') {
    drawBuilding48(s, 'house', 2);
    s.outlineBox(32, 3, 13, 10, '#94a3b8', '#0f172a', '#e2e8f0');
  } else if (kind === 'ally_village') {
    drawBuilding48(s, 'house', 4);
    s.outlineBox(32, 3, 13, 10, '#0ea5e9', '#0f172a', '#bae6fd');
  } else if (kind === 'enemy_village') {
    drawBuilding48(s, 'house', 5);
    s.outlineBox(32, 3, 13, 10, '#dc2626', '#0f172a', '#fecaca');
  }
}

// =========================================================================
// 3. DESIGN C (64x64 -> 32x32) — 106 COMPLETELY UNIQUE ITEM ICONS
// =========================================================================

const METALS = {
  copper: ['#ea580c', '#fdba74', '#9a3412'],
  bronze: ['#ca8a04', '#fef08a', '#854d0e'],
  tin: ['#cbd5e1', '#ffffff', '#64748b'],
  iron: ['#94a3b8', '#e2e8f0', '#475569'],
  steel: ['#64748b', '#f8fafc', '#334155'],
  nickel: ['#14b8a6', '#99f6e4', '#0f766e'],
  silver: ['#e2e8f0', '#ffffff', '#94a3b8'],
  gold: ['#eab308', '#fef9c3', '#a16207'],
  gems: ['#a855f7', '#f3e8ff', '#6b21a8'],
  coal: ['#1e293b', '#475569', '#090d16'],
  flux: ['#f1f5f9', '#ffffff', '#cbd5e1'],
  black_steel: ['#312e81', '#818cf8', '#1e1b4b'],
  red_steel: ['#dc2626', '#fca5a5', '#7f1d1d'],
  blue_steel: ['#0284c7', '#7dd3fc', '#0c4a6e'],
};

/**
 * Draws a 64x64 supersampled Design C icon (4x unit grid of 16x16 logical coordinates)
 * and box-downsamples 2x into a 32x32 smooth anti-aliased sprite. Every single ID among
 * all 105 RESOURCES + `water` has its own bespoke silhouette & color signature.
 */
function drawDesignCItem32(id) {
  const hi = new PixelSurface(64, 64);
  const u = 4; // 64x64 space (16x16 logical grid * 4)
  const out = '#18181b';

  const rRect = (x, y, w, h, fill, hiCol = null) => {
    hi.px((x - 0.6) * u, (y - 0.6) * u, out, (w + 1.2) * u, (h + 1.2) * u);
    hi.px(x * u, y * u, fill, w * u, h * u);
    if (hiCol) hi.px(x * u, y * u, hiCol, w * u, 1.3 * u);
  };
  const circ = (cx, cy, r, fill, hiCol = null) => {
    hi.fillEllipse(cx * u, cy * u, r * u, r * u, fill, out, hiCol);
  };
  const mound = (fill, dots = []) => {
    hi.fillPolygon(
      [[1.5 * u, 13.5 * u], [8 * u, 4 * u], [14.5 * u, 13.5 * u]],
      out,
    );
    hi.fillPolygon(
      [[2.8 * u, 12.6 * u], [8 * u, 5.4 * u], [13.2 * u, 12.6 * u]],
      fill,
    );
    for (const [dx, dy, dc] of dots) {
      hi.px(dx * u, dy * u, dc, 1.5 * u, 1.4 * u);
    }
  };
  const grainSheaf = (col, hiCol, bandCol, extraFruit = null) => {
    rRect(4.5, 2.5, 7, 11, col, hiCol);
    hi.px(4 * u, 8 * u, bandCol, 8 * u, 2 * u);
    hi.px(5.5 * u, 2.5 * u, out, 0.8 * u, 4 * u);
    hi.px(9.5 * u, 2.5 * u, out, 0.8 * u, 4 * u);
    if (extraFruit) circ(8, 4.5, 1.4, extraFruit, '#ffffff');
  };
  const jarIcon = (liqCol, hiCol, rimCol, badgeCol = null) => {
    rRect(4, 4, 8, 10, liqCol, hiCol);
    rRect(5, 1.8, 6, 2.5, rimCol, '#ffffff');
    if (badgeCol) rRect(5.5, 7.5, 5, 3, badgeCol, '#ffffff');
  };

  // --- Materials (37) + Water (1) ---
  if (id === 'water') {
    rRect(4.5, 5, 7, 9, '#b45309', '#d97706');
    rRect(5.5, 2, 5, 3.5, '#38bdf8', '#bae6fd');
    circ(8, 9.5, 1.8, '#38bdf8', '#e0f2fe');
  } else if (id === 'water_barrel') {
    rRect(3, 2, 10, 12, '#92400e', '#b45309');
    hi.px(2.6 * u, 5 * u, '#94a3b8', 10.8 * u, 1.6 * u);
    hi.px(2.6 * u, 10 * u, '#94a3b8', 10.8 * u, 1.6 * u);
    circ(8, 8.2, 1.6, '#38bdf8', '#ffffff');
  } else if (id === 'sticks') {
    hi.drawThickLine(3 * u, 12 * u, 13 * u, 4 * u, 1.1 * u, out);
    hi.drawThickLine(3 * u, 12 * u, 13 * u, 4 * u, 0.7 * u, '#b45309');
    hi.drawThickLine(3 * u, 5 * u, 13 * u, 12 * u, 1.1 * u, out);
    hi.drawThickLine(3 * u, 5 * u, 13 * u, 12 * u, 0.7 * u, '#92400e');
  } else if (id === 'wood_logs') {
    rRect(2, 7.5, 12, 5.5, '#78350f', '#92400e');
    rRect(11.5, 7.5, 2.5, 5.5, '#fde68a');
    rRect(3.5, 3, 10, 5, '#92400e', '#b45309');
    rRect(11.5, 3, 2, 5, '#fde68a');
  } else if (id === 'planks') {
    rRect(2, 9, 12, 3.8, '#d97706', '#fde68a');
    rRect(2, 4, 12, 3.8, '#f59e0b', '#fef3c7');
  } else if (id === 'tree_bark') {
    rRect(3.5, 3, 9, 10, '#5c3a21', '#7c2d12');
    hi.px(5 * u, 5 * u, '#3b2412', 1.5 * u, 6 * u);
    hi.px(9 * u, 4 * u, '#3b2412', 1.5 * u, 7 * u);
  } else if (id === 'straw') {
    rRect(2.5, 5.5, 11, 7, '#eab308', '#fef08a');
    hi.px(5 * u, 5.3 * u, '#78350f', 1.3 * u, 7.4 * u);
    hi.px(9.7 * u, 5.3 * u, '#78350f', 1.3 * u, 7.4 * u);
    hi.px(3.2 * u, 8.2 * u, '#ca8a04', 9.6 * u, 1.2 * u);
  } else if (id === 'reeds') {
    rRect(4.5, 3, 7, 10.5, '#16a34a', '#86efac');
    hi.px(4 * u, 9 * u, '#78350f', 8 * u, 1.5 * u);
    rRect(6, 2, 1.5, 3, '#78350f');
    rRect(9, 2.5, 1.5, 3, '#78350f');
  } else if (id === 'flax') {
    grainSheaf('#65a30d', '#bef264', '#4d7c0f');
    circ(5.5, 3.5, 1.4, '#3b82f6', '#e0f2fe');
    circ(10.5, 4, 1.4, '#60a5fa', '#ffffff');
  } else if (id === 'small_stones') {
    circ(4.5, 10.5, 3, '#94a3b8', '#e2e8f0');
    circ(11.2, 10.8, 2.5, '#64748b', '#cbd5e1');
    circ(8, 6.2, 2.7, '#cbd5e1', '#f8fafc');
  } else if (id === 'gravel') {
    mound('#64748b', [[6, 9, '#cbd5e1'], [9.5, 10, '#e2e8f0'], [5, 11.5, '#94a3b8'], [8, 7.2, '#f8fafc'], [10.5, 11.5, '#334155']]);
  } else if (id === 'stone_blocks') {
    rRect(1.5, 8.5, 6.5, 5, '#cbd5e1', '#f8fafc');
    rRect(8, 8.5, 6.5, 5, '#94a3b8', '#e2e8f0');
    rRect(4.5, 3.2, 7.5, 5, '#e2e8f0', '#ffffff');
  } else if (id === 'bricks') {
    rRect(1.5, 9, 6.5, 4.5, '#b91c1c', '#f87171');
    rRect(8, 9, 6.5, 4.5, '#dc2626', '#fca5a5');
    rRect(4.5, 3.5, 7.5, 4.8, '#ef4444', '#fecaca');
  } else if (id === 'mortar') {
    rRect(3, 5, 10, 8, '#cbd5e1', '#ffffff');
    rRect(2.5, 4, 11, 2, '#64748b', '#94a3b8');
  } else if (id === 'clay') {
    circ(6, 9.5, 3.5, '#c2410c', '#fb923c');
    circ(10, 8.5, 3.2, '#ea580c', '#fdba74');
  } else if (id === 'sand') {
    mound('#f59e0b', [[6, 9, '#fef08a'], [9.5, 10.5, '#d97706'], [7.5, 11.5, '#fef9c3']]);
  } else if (id === 'salt') {
    mound('#f8fafc', [[6, 9, '#bae6fd'], [9, 10, '#ffffff'], [8, 7.2, '#e0f2fe']]);
  } else if (id === 'wood_ash') {
    mound('#64748b', [[6, 9.5, '#cbd5e1'], [9.5, 10.5, '#334155'], [8, 7.2, '#e2e8f0']]);
  } else if (id === 'bone_meal') {
    rRect(4, 4, 8, 9.5, '#fefce8', '#ffffff');
    hi.px(5.5 * u, 3 * u, '#a8a29e', 5 * u, 1.5 * u);
    circ(8, 9, 1.5, '#e7e5e4');
  } else if (id === 'charcoal') {
    rRect(2.5, 6, 6.5, 7, '#1e293b', '#475569');
    rRect(7.5, 4, 6, 8, '#0f172a', '#334155');
    hi.px(5 * u, 10 * u, '#ef4444', 2 * u, 1.5 * u);
  } else if (id === 'tar') {
    rRect(3.5, 4, 9, 9.5, '#1e293b', '#475569');
    hi.px(4 * u, 3 * u, '#090d16', 8 * u, 2.5 * u);
    hi.px(6 * u, 6 * u, '#090d16', 2 * u, 5 * u);
  } else if (id === 'glass') {
    rRect(3, 2.5, 10, 11, '#7dd3fc', '#e0f2fe');
    hi.px(4.5 * u, 4 * u, '#ffffff', 2 * u, 6 * u);
    hi.px(7 * u, 4 * u, '#ffffff', 1.2 * u, 3 * u);
  } else if (id === 'pelts') {
    rRect(2.5, 3, 11, 10, '#a16207', '#d97706');
    hi.px(5 * u, 5.5 * u, '#fef3c7', 6 * u, 5 * u);
    for (const [lx, ly] of [[1.2, 2], [12, 2], [1.2, 11], [12, 11]]) rRect(lx, ly, 2.8, 2.8, '#78350f');
  } else if (id === 'leather') {
    rRect(2, 5, 12, 7, '#9a3412', '#ea580c');
    rRect(11, 5, 3, 7, '#fdba74');
    hi.px(5 * u, 7.2 * u, '#fbbf24', 3 * u, 2.5 * u);
  } else if (id === 'bones') {
    hi.drawThickLine(4 * u, 12 * u, 12 * u, 4 * u, 1.6 * u, out);
    hi.drawThickLine(4 * u, 12 * u, 12 * u, 4 * u, 1.1 * u, '#f8fafc');
    circ(3.8, 12.2, 1.5, '#f8fafc');
    circ(12.2, 3.8, 1.5, '#f8fafc');
  } else if (id === 'manure') {
    mound('#5c3a21', [[6, 9.5, '#78502b'], [9, 10.5, '#3b2412']]);
    hi.px(5.5 * u, 1.6 * u, '#a3e635', 1.2 * u, 2.6 * u);
    hi.px(9.5 * u, 1.2 * u, '#a3e635', 1.2 * u, 2.8 * u);
  } else if (id === 'resin') {
    hi.fillPolygon([[8 * u, 1.5 * u], [12.5 * u, 9 * u], [3.5 * u, 9 * u]], out);
    circ(8, 9.5, 4.5, '#f59e0b', '#fef08a');
    hi.fillPolygon([[8 * u, 3 * u], [11.2 * u, 9 * u], [4.8 * u, 9 * u]], '#f59e0b');
    hi.px(6.5 * u, 7.5 * u, '#fef9c3', 1.5 * u, 3 * u);
  } else if (id === 'wool') {
    circ(6, 9, 3.2, '#f8fafc', '#ffffff');
    circ(10, 9, 3.2, '#e2e8f0', '#ffffff');
    circ(8, 6.2, 3.3, '#ffffff', '#ffffff');
  } else if (id === 'cotton') {
    hi.px(7.4 * u, 11.2 * u, '#78350f', 1.4 * u, 3.0 * u);
    hi.fillPolygon([[8 * u, 12.2 * u], [3.5 * u, 9.5 * u], [5.8 * u, 8.2 * u]], '#15803d');
    hi.fillPolygon([[8 * u, 12.2 * u], [12.5 * u, 9.5 * u], [10.2 * u, 8.2 * u]], '#166534');
    hi.fillPolygon([[8 * u, 12.4 * u], [6.5 * u, 9.0 * u], [9.5 * u, 9.0 * u]], '#4ade80');
    circ(5.8, 7.6, 2.7, '#f1f5f9', '#ffffff');
    circ(10.2, 7.6, 2.7, '#e2e8f0', '#ffffff');
    circ(8, 5.2, 3.0, '#ffffff', '#ffffff');
  } else if (id === 'cloth') {
    rRect(2.2, 5.0, 11.6, 7.2, '#f8fafc', '#ffffff');
    hi.px(2.4 * u, 8.6 * u, '#cbd5e1', 11.2 * u, 3.4 * u);
    hi.px(2.4 * u, 6.4 * u, '#38bdf8', 11.2 * u, 1.3 * u);
    hi.px(2.4 * u, 10.1 * u, '#d97706', 11.2 * u, 1.0 * u);
    rRect(2.2, 3.2, 4.2, 2.0, '#fef3c7', '#ffffff');
  } else if (id === 'rope') {
    circ(8, 8, 5, '#d97706', '#fde68a');
    circ(8, 8, 2.2, '#1e293b');
  } else if (id === 'beeswax') {
    rRect(3.5, 5, 9, 7, '#facc15', '#fef9c3');
    rRect(5, 3.5, 6, 2.5, '#fde047');
  } else if (id === 'honeycomb') {
    rRect(3, 3.5, 10, 9, '#f59e0b', '#fde047');
    for (const [hx, hy] of [[4.5, 5], [8.5, 5], [6.5, 8], [10.5, 8]]) {
      hi.px(hx * u, hy * u, '#92400e', 2 * u, 2 * u);
    }
  } else if (id === 'ancient_blueprint' || id === 'obelisk_blueprint') {
    const bg = id === 'obelisk_blueprint' ? '#6b21a8' : '#1d4ed8';
    const hiC = id === 'obelisk_blueprint' ? '#d8b4fe' : '#60a5fa';
    rRect(2, 3, 12, 10, bg, hiC);
    hi.px(4 * u, 5.5 * u, '#ffffff', 8 * u, 1.2 * u);
    hi.px(4 * u, 8.5 * u, '#ffffff', 5 * u, 1.2 * u);
    hi.px(10 * u, 8 * u, '#fbbf24', 2 * u, 2.5 * u);
  } else if (id.includes('sapling')) {
    hi.px(7 * u, 8.5 * u, '#78350f', 2 * u, 6 * u);
    if (id === 'date_sapling') {
      rRect(3, 4.5, 10, 2.2, '#15803d', '#4ade80');
      rRect(4.5, 2.5, 7, 2, '#16a34a', '#86efac');
      hi.px(6 * u, 7 * u, '#b45309', 4 * u, 2 * u);
    } else {
      const leaf = id === 'pear_sapling' ? '#84cc16' : id === 'olive_sapling' ? '#4d7c0f' : id === 'citrus_sapling' ? '#16a34a' : '#22c55e';
      const fruit = id === 'pear_sapling' ? '#bef264' : id === 'olive_sapling' ? '#a3e635' : id === 'citrus_sapling' ? '#f97316' : '#ef4444';
      circ(8, 6, 4.2, leaf, '#86efac');
      hi.px(5.2 * u, 4.5 * u, fruit, 2 * u, 2 * u);
      hi.px(9.2 * u, 6 * u, fruit, 2 * u, 2 * u);
    }
  } else if (id.endsWith('_ingot')) {
    const [fill, hiC] = METALS[id.replace(/_ingot$/, '')] || METALS.iron;
    rRect(2, 5.5, 12, 6, fill, hiC);
    hi.px(4 * u, 4.5 * u, hiC, 8 * u, 1.6 * u);
  } else if (id.endsWith('_nugget')) {
    const [fill, hiC] = METALS[id.replace(/_nugget$/, '')] || METALS.gold;
    circ(5.5, 9.5, 2.8, fill, hiC);
    circ(10.5, 6.5, 2.6, fill, hiC);
  } else if (id.endsWith('_ore') || id === 'coal' || id === 'flux' || id === 'gems') {
    if (id === 'gems') {
      hi.fillPolygon([[8 * u, 2 * u], [13.5 * u, 6.5 * u], [11 * u, 13.5 * u], [5 * u, 13.5 * u], [2.5 * u, 6.5 * u]], out);
      hi.fillPolygon([[8 * u, 3.2 * u], [12.2 * u, 6.8 * u], [10.2 * u, 12.5 * u], [5.8 * u, 12.5 * u], [3.8 * u, 6.8 * u]], '#a855f7');
      hi.px(6 * u, 5 * u, '#f3e8ff', 2.5 * u, 2.5 * u);
    } else {
      const [fill, hiC] = METALS[id.replace(/_ore$/, '')] || METALS.iron;
      const rock = id === 'coal' ? '#0f172a' : id === 'flux' ? '#e2e8f0' : '#475569';
      rRect(3, 4, 10, 9, rock, '#64748b');
      hi.px(4.5 * u, 5.5 * u, fill, 3 * u, 2.5 * u);
      hi.px(8.5 * u, 8.5 * u, fill, 3 * u, 2.5 * u);
      hi.px(5.2 * u, 5.8 * u, hiC, 1.5 * u, 1.2 * u);
    }
  } else if (id === 'horse' || id === 'donkey' || id === 'goat' || id === 'sheep' || id === 'chicken' || id === 'queen_bee') {
    if (id === 'queen_bee') {
      circ(5.5, 4.5, 2.2, '#e0f2fe');
      circ(10.5, 4.5, 2.2, '#e0f2fe');
      rRect(3, 6, 10, 6, '#facc15', '#fef08a');
      hi.px(6 * u, 6.5 * u, '#111827', 1.8 * u, 5 * u);
      hi.px(10 * u, 6.5 * u, '#111827', 1.8 * u, 5 * u);
    } else if (id === 'chicken') {
      circ(7.5, 9, 3.6, '#f8fafc', '#ffffff');
      circ(10.5, 6, 2, '#f8fafc');
      hi.px(10 * u, 3.5 * u, '#ef4444', 2 * u, 1.5 * u);
      hi.px(12 * u, 5.5 * u, '#f59e0b', 2 * u, 1.2 * u);
    } else {
      const coat = id === 'horse' ? '#78350f' : id === 'donkey' ? '#64748b' : id === 'sheep' ? '#f8fafc' : '#d6d3d1';
      rRect(2.5, 7, 9, 5, coat);
      rRect(10, 3.8, 3.8, 5, coat);
      hi.px(3.5 * u, 12 * u, '#451a03', 1.8 * u, 2.5 * u);
      hi.px(9.5 * u, 12 * u, '#451a03', 1.8 * u, 2.5 * u);
      if (id === 'goat') hi.px(10.5 * u, 2 * u, '#78716c', 2 * u, 2 * u);
      else if (id === 'donkey') hi.px(10.5 * u, 1.2 * u, '#94a3b8', 1.4 * u, 2.8 * u);
      else if (id === 'horse') hi.px(8.5 * u, 4 * u, '#451a03', 2 * u, 4 * u);
    }
  } else if (id.includes('meat') && id !== 'meat_pie') {
    const col = id === 'cooked_meat' ? '#9a3412' : id === 'dried_meat' ? '#78350f' : id === 'salted_meat' ? '#b45309' : id === 'smoked_meat' ? '#57534e' : '#ef4444';
    rRect(3, 5, 10, 7, col, '#fca5a5');
    circ(3.5, 6, 2, '#f8fafc');
    if (id === 'cooked_meat') {
      hi.px(6 * u, 7 * u, '#451a03', 5 * u, 1.4 * u);
      hi.px(6 * u, 9.5 * u, '#451a03', 5 * u, 1.4 * u);
    } else if (id === 'dried_meat') {
      rRect(4, 3, 8, 10, '#78350f', '#a16207');
    } else if (id === 'salted_meat') {
      hi.px(8 * u, 7.5 * u, '#ffffff', 2 * u, 2 * u);
      hi.px(5.5 * u, 9 * u, '#e0f2fe', 1.8 * u, 1.8 * u);
    } else if (id === 'smoked_meat') {
      hi.px(6 * u, 1.5 * u, '#cbd5e1', 1.4 * u, 2.8 * u);
      hi.px(10 * u, 1.5 * u, '#cbd5e1', 1.4 * u, 2.8 * u);
    }
  } else if (id.includes('fish')) {
    const col = id === 'cooked_fish' ? '#d97706' : id === 'dried_fish' ? '#a16207' : id === 'salted_fish' ? '#60a5fa' : id === 'smoked_fish' ? '#78350f' : '#38bdf8';
    circ(7, 8, 4.2, col, '#bae6fd');
    rRect(10.5, 5.5, 3.5, 5, col);
    hi.px(4.5 * u, 7 * u, '#111827', 1.2 * u, 1.2 * u);
    if (id === 'cooked_fish') hi.px(7 * u, 7 * u, '#451a03', 3 * u, 1.2 * u);
    else if (id === 'salted_fish') hi.px(7 * u, 7 * u, '#ffffff', 2 * u, 2 * u);
    else if (id === 'smoked_fish') hi.px(7 * u, 1.5 * u, '#cbd5e1', 1.4 * u, 2.5 * u);
  } else if (id === 'grain') {
    grainSheaf('#eab308', '#fef08a', '#78350f');
  } else if (id === 'rye') {
    grainSheaf('#ca8a04', '#fde68a', '#5c3a21');
  } else if (id === 'rice') {
    rRect(4, 7.5, 8, 5, '#0f172a', '#334155');
    circ(8, 7.5, 3.8, '#ffffff', '#f8fafc');
  } else if (id === 'millet') {
    grainSheaf('#fde047', '#ffffff', '#a16207', '#facc15');
  } else if (id === 'flour') {
    rRect(3.5, 4, 9, 9.5, '#f8fafc', '#ffffff');
    hi.px(5 * u, 7 * u, '#cbd5e1', 6 * u, 3 * u);
  } else if (id === 'bread') {
    rRect(2, 5, 12, 7, '#d97706', '#fde68a');
    hi.px(5 * u, 6.2 * u, '#fef3c7', 2 * u, 1.8 * u);
    hi.px(9.2 * u, 6.2 * u, '#fef3c7', 2 * u, 1.8 * u);
  } else if (id === 'honey_bread') {
    rRect(2, 5, 12, 7, '#d97706', '#facc15');
    hi.px(3.5 * u, 5.2 * u, '#fef08a', 9 * u, 2.2 * u);
    hi.px(6 * u, 7.2 * u, '#facc15', 2 * u, 2.5 * u);
  } else if (id === 'berries') {
    circ(5.5, 9.5, 2.5, '#9333ea', '#e9d5ff');
    circ(10.5, 9.5, 2.5, '#7e22ce', '#d8b4fe');
    circ(8, 6, 2.6, '#a855f7', '#f3e8ff');
  } else if (id === 'apples') {
    circ(8, 8.5, 4.5, '#dc2626', '#fca5a5');
    hi.px(8.5 * u, 2.5 * u, '#22c55e', 3 * u, 2 * u);
  } else if (id === 'oranges') {
    circ(8, 8.5, 4.5, '#f97316', '#fed7aa');
    hi.px(8.5 * u, 2.5 * u, '#16a34a', 3 * u, 2 * u);
  } else if (id === 'pears') {
    circ(8, 10, 4, '#84cc16', '#ecfccb');
    circ(8, 6.2, 2.6, '#84cc16', '#d9f99d');
    hi.px(7.5 * u, 2.2 * u, '#78350f', 1.5 * u, 2 * u);
  } else if (id === 'melon') {
    circ(8, 8.5, 5, '#15803d', '#4ade80');
    hi.px(6 * u, 4 * u, '#14532d', 1.4 * u, 9 * u);
    hi.px(9.5 * u, 4 * u, '#14532d', 1.4 * u, 9 * u);
  } else if (id === 'olives') {
    circ(5.5, 9.5, 2.4, '#65a30d', '#bef264');
    circ(10.5, 9, 2.4, '#4d7c0f', '#a3e635');
    circ(8, 5.5, 2.2, '#65a30d', '#bef264');
  } else if (id === 'dates') {
    rRect(3.5, 7, 4, 5, '#78350f', '#b45309');
    rRect(8.5, 6, 4, 5, '#5c3a21', '#92400e');
  } else if (id === 'chickpeas') {
    circ(5.5, 9.5, 2.3, '#fde047', '#fef9c3');
    circ(10.5, 9.2, 2.3, '#facc15', '#fef08a');
    circ(8, 5.8, 2.2, '#fde047', '#ffffff');
  } else if (id === 'roasted_chickpeas') {
    circ(5.5, 9.5, 2.3, '#b45309', '#fdba74');
    circ(10.5, 9.2, 2.3, '#9a3412', '#fb923c');
    circ(8, 5.8, 2.2, '#c2410c', '#fed7aa');
  } else if (id === 'cabbage') {
    circ(8, 8.5, 4.8, '#22c55e', '#86efac');
    hi.px(5 * u, 6.5 * u, '#15803d', 6 * u, 1.2 * u);
  } else if (id === 'turnip') {
    circ(8, 9.8, 3.8, '#f8fafc', '#ffffff');
    rRect(6, 3.5, 4, 2.5, '#a855f7', '#d8b4fe');
    hi.px(6.5 * u, 1.5 * u, '#22c55e', 3 * u, 2 * u);
  } else if (id === 'roots') {
    rRect(5.5, 4, 5, 9, '#d97706', '#fde68a');
    hi.px(5 * u, 2 * u, '#22c55e', 6 * u, 2.5 * u);
  } else if (id === 'vegetables') {
    circ(5.5, 9, 3.2, '#f97316', '#fed7aa');
    circ(10.5, 8.5, 3, '#22c55e', '#86efac');
  } else if (id === 'milk') {
    jarIcon('#f8fafc', '#ffffff', '#cbd5e1');
  } else if (id === 'olive_oil') {
    jarIcon('#84cc16', '#bef264', '#78350f');
  } else if (id === 'honey') {
    jarIcon('#f59e0b', '#fef08a', '#78350f');
  } else if (id === 'honey_preserves') {
    jarIcon('#f59e0b', '#fef08a', '#b45309', '#ef4444');
  } else if (id === 'oil_preserves') {
    jarIcon('#84cc16', '#bef264', '#b45309', '#38bdf8');
  } else if (id === 'cabbage_soup') {
    rRect(3, 6.5, 10, 6.5, '#475569', '#94a3b8');
    rRect(4, 5, 8, 3, '#f97316', '#fef08a');
  } else if (id === 'cheese') {
    rRect(3, 5, 10, 7, '#facc15', '#fef08a');
    circ(6.5, 8.5, 1.2, '#ca8a04');
  } else if (id === 'waxed_cheese') {
    rRect(3, 5, 10, 7, '#dc2626', '#fca5a5');
    rRect(5, 7, 6, 3, '#facc15');
  } else if (id === 'eggs') {
    circ(5.5, 8.5, 3, '#fef3c7', '#ffffff');
    circ(10.5, 9.2, 2.8, '#fde68a', '#ffffff');
  } else if (id === 'hunters_stew') {
    circ(8, 9.2, 4.8, '#78350f', '#fef08a');
    circ(8, 8.2, 3.8, '#c2410c');
    circ(6.4, 7.8, 1.2, '#fca5a5', '#7f1d1d');
    circ(9.6, 8.6, 1.0, '#4ade80', '#166534');
    hi.px(6 * u, 2.2 * u, '#e2e8f0', 0.8 * u, 2.2 * u);
    hi.px(9 * u, 1.8 * u, '#e2e8f0', 0.8 * u, 2.4 * u);
  } else if (id === 'meat_pie') {
    circ(8, 9, 5, '#d97706', '#fde68a');
    circ(8, 8.6, 3.9, '#fbbf24', '#92400e');
    hi.px(5 * u, 8.3 * u, '#92400e', 6 * u, 0.8 * u);
    hi.px(7.6 * u, 5.5 * u, '#92400e', 0.8 * u, 6 * u);
  } else if (id === 'seafood_platter') {
    hi.fillEllipse(8 * u, 9 * u, 6.2 * u, 4.2 * u, '#cbd5e1', out, '#f8fafc');
    hi.fillEllipse(7.4 * u, 8.5 * u, 3.6 * u, 1.6 * u, '#0ea5e9', '#0369a1', '#bae6fd');
    circ(10.6, 9.6, 1.3, '#fbbf24', '#a16207');
    circ(5.0, 10.0, 1.0, '#f97316', '#9a3412');
  } else if (id === 'royal_banquet') {
    hi.fillEllipse(8 * u, 9.5 * u, 6.4 * u, 4.0 * u, '#fbbf24', out, '#fef08a');
    circ(6.8, 8.2, 2.5, '#b45309', '#fde68a');
    circ(10.5, 8.0, 1.5, '#e11d48', '#fda4af');
    hi.px(4.2 * u, 3.4 * u, '#fef08a', 1.0 * u, 2.0 * u);
    hi.px(7.5 * u, 2.7 * u, '#fde047', 1.0 * u, 2.4 * u);
    hi.px(10.8 * u, 3.4 * u, '#fef08a', 1.0 * u, 2.0 * u);
  }

  return hi.downsample2x();
}

// =========================================================================
// 4. DESIGN B UNITS (32x32)
// =========================================================================

function drawUnit32(s, id) {
  s.px(7, 25, 'rgba(0,0,0,0.35)', 18, 4);
  if (id === 'ram') {
    s.outlineBox(5, 13, 20, 10, '#78350f', '#111827', '#b45309');
    s.px(2, 17, '#92400e', 26, 4);
    s.outlineBox(25, 15, 5, 8, '#cbd5e1', '#111827', '#f8fafc');
    s.disc(9, 25, 4, '#451a03', '#111827');
    s.disc(21, 25, 4, '#451a03', '#111827');
    return;
  }
  if (id === 'catapult') {
    s.outlineBox(5, 19, 22, 6, '#78350f', '#111827', '#b45309');
    s.drawThickLine(14, 19, 8, 6, 2.5, '#d97706');
    s.disc(7, 5, 3, '#cbd5e1', '#111827');
    s.disc(9, 26, 4, '#451a03', '#111827');
    s.disc(22, 26, 4, '#451a03', '#111827');
    return;
  }
  if (id === 'trebuchet') {
    s.drawThickLine(7, 27, 16, 8, 2.5, '#92400e');
    s.drawThickLine(25, 27, 16, 8, 2.5, '#92400e');
    s.drawThickLine(6, 15, 27, 4, 2.2, '#d97706');
    s.outlineBox(3, 15, 6, 7, '#64748b', '#111827', '#cbd5e1');
    s.disc(27, 4, 2.2, '#f8fafc', '#111827');
    s.px(5, 26, '#451a03', 22, 3);
    return;
  }
  if (id === 'fishing_boat' || id === 'transport_ship' || id === 'merchant_ship') {
    const sail = id === 'fishing_boat' ? '#cbd5e1' : id === 'transport_ship' ? '#fde68a' : '#f8fafc';
    s.outlineBox(4, 18, 24, 9, '#78350f', '#111827', '#b45309');
    s.px(15, 4, '#451a03', 3, 15);
    s.outlineBox(8, 6, 15, 11, sail, '#111827', '#ffffff', '#94a3b8');
    if (id === 'merchant_ship') s.px(12, 11, '#fbbf24', 6, 3);
    return;
  }
  if (id === 'wagon') {
    s.outlineBox(5, 15, 19, 9, '#92400e', '#111827', '#d97706');
    s.outlineBox(7, 8, 15, 8, '#f8fafc', '#111827', '#ffffff');
    s.disc(9, 25, 4, '#451a03', '#111827');
    s.disc(21, 25, 4, '#451a03', '#111827');
    return;
  }
  const styles = {
    gatherer: { tunic: '#0284c7', hat: '#fde68a', prop: 'basket' },
    hunter: { tunic: '#b91c1c', hat: '#78350f', prop: 'bow' },
    builder: { tunic: '#d97706', hat: '#fbbf24', prop: 'hammer' },
    prospector: { tunic: '#7c3aed', hat: '#cbd5e1', prop: 'pick' },
    scout: { tunic: '#0891b2', hat: '#38bdf8', prop: 'spyglass' },
    caravan: { tunic: '#a16207', hat: '#f59e0b', prop: 'pack' },
    spearman: { tunic: '#be123c', hat: '#94a3b8', prop: 'spear' },
    swordsman: { tunic: '#b91c1c', hat: '#cbd5e1', prop: 'sword' },
    archer: { tunic: '#15803d', hat: '#4ade80', prop: 'bow' },
    cavalry: { tunic: '#991b1b', hat: '#fbbf24', prop: 'spear' },
    knight: { tunic: '#cbd5e1', hat: '#fbbf24', prop: 'shield' },
    spy: { tunic: '#1e293b', hat: '#0f172a', prop: 'dagger' },
  };
  const st = styles[id] || styles.gatherer;
  s.outlineBox(10, 14, 12, 13, st.tunic, '#111827');
  s.outlineBox(11, 5, 10, 9, '#fed7aa', '#111827');
  s.px(11, 4, st.hat, 10, 4);
  s.px(13, 9, '#111827', 2, 2);
  s.px(17, 9, '#111827', 2, 2);
  if (st.prop === 'spear') {
    s.px(24, 3, '#78350f', 2, 24);
    s.px(24, 1, '#e2e8f0', 2, 4);
  } else if (st.prop === 'sword') {
    s.px(24, 6, '#e2e8f0', 2, 12);
    s.px(23, 17, '#fbbf24', 5, 2);
  } else if (st.prop === 'shield') {
    s.outlineBox(20, 12, 8, 11, '#fbbf24', '#111827', '#fef08a');
    s.px(6, 8, '#f8fafc', 2, 10);
  } else if (st.prop === 'dagger') {
    s.px(23, 14, '#cbd5e1', 2, 8);
    s.px(22, 21, '#38bdf8', 4, 2);
    s.px(11, 8, '#38bdf8', 10, 2);
  } else if (st.prop === 'hammer' || st.prop === 'pick') {
    s.px(23, 8, '#78350f', 2, 14);
    s.px(20, 6, '#cbd5e1', 8, 4);
  } else if (st.prop === 'bow') {
    s.px(5, 8, '#b45309', 2, 14);
    s.px(4, 10, '#e2e8f0', 1, 9);
  } else if (st.prop === 'pack') {
    s.outlineBox(4, 13, 7, 11, '#d97706', '#111827', '#fde68a');
  } else if (st.prop === 'basket') {
    s.outlineBox(5, 15, 6, 8, '#ca8a04', '#111827', '#fef08a');
  } else if (st.prop === 'spyglass') {
    s.px(22, 9, '#fbbf24', 5, 3);
  }
}

// =========================================================================
// 5. OVERLAYS (ACTIONS, STATUSES, MISSIONS, CLIMATE, TECHS) (16x16)
// =========================================================================

function drawOverlayBadgeSprite(s, id) {
  const badgeColors = {
    action_gather: ['#0284c7', '#e0f2fe'],
    action_hunt: ['#dc2626', '#fee2e2'],
    action_team: ['#ea580c', '#ffedd5'],
    action_water: ['#0891b2', '#cffafe'],
    action_prospect: ['#7c3aed', '#ede9fe'],
    action_build: ['#d97706', '#fef3c7'],
    status_ready: ['#ca8a04', '#fef08a'],
    status_withered: ['#57534e', '#d6d3d1'],
    status_paused: ['#1e293b', '#f59e0b'],
    status_damaged: ['#b91c1c', '#fecaca'],
    status_crafting: ['#0369a1', '#bae6fd'],
    status_depleted: ['#334155', '#94a3b8'],
    mission_explore: ['#4f46e5', '#e0e7ff'],
    mission_obelisk: ['#991b1b', '#fbbf24'],
    mission_colonize: ['#059669', '#d1fae5'],
    mission_conquer: ['#be123c', '#ffe4e6'],
    mission_convoy: ['#b45309', '#fef3c7'],
    mission_support: ['#1d4ed8', '#dbeafe'],
    mission_support_return: ['#0e7490', '#cffafe'],
    mission_attack: ['#be123c', '#fecdd3'],
    mission_spy: ['#0f172a', '#38bdf8'],
    climate_heatwave: ['#ea580c', '#fde047'],
    climate_cold_snap: ['#2563eb', '#e0f2fe'],
    climate_monsoon: ['#0e7490', '#a5f3fc'],
    climate_severe_storm: ['#4338ca', '#fef08a'],
    climate_river_flood: ['#0369a1', '#bae6fd'],
    climate_regional_drought: ['#a16207', '#fed7aa'],
    climate_wildfire_smoke: ['#7f1d1d', '#fdba74'],
  };

  if (id.startsWith('tech_')) {
    const tid = id.slice(5);
    const tierCol = tid.startsWith('black_')
      ? '#818cf8'
      : tid.startsWith('red_')
        ? '#f87171'
        : tid.startsWith('blue_')
          ? '#38bdf8'
          : tid.startsWith('steel_')
            ? '#e2e8f0'
            : tid.startsWith('iron_') || tid === 'crossbow' || tid === 'longbow'
              ? '#94a3b8'
              : tid.startsWith('bronze_') || tid === 'composite_bow'
                ? '#facc15'
                : tid.startsWith('copper_')
                  ? '#fb923c'
                  : tid.startsWith('bone_')
                    ? '#fef3c7'
                    : '#d6d3d1';
    s.outlineBox(1, 1, 14, 14, '#0f172a', '#020617', tierCol);
    if (tid.includes('sword') || tid.includes('spear')) {
      s.px(4, 10, '#78350f', 2, 2);
      s.px(6, 4, tierCol, 6, 2);
      s.px(7, 6, tierCol, 2, 5);
    } else if (tid.includes('shield')) {
      s.outlineBox(4, 4, 8, 8, tierCol, '#111827', '#ffffff');
    } else if (tid.includes('armor')) {
      s.outlineBox(4, 4, 8, 8, tierCol, '#111827');
      s.px(6, 4, '#0f172a', 4, 2);
    } else if (tid.includes('bow') || tid === 'crossbow') {
      s.px(5, 3, '#b45309', 2, 10);
      s.px(7, 4, '#f8fafc', 1, 8);
      s.px(8, 7, tierCol, 4, 2);
    } else if (tid === 'baskets') {
      s.px(5, 4, '#d97706', 6, 1);
      s.px(5, 4, '#b45309', 1, 3);
      s.px(10, 4, '#b45309', 1, 3);
      s.outlineBox(3, 7, 10, 6, '#b45309', '#451a03', '#fbbf24');
      s.px(4, 9, '#78350f', 8, 1);
      s.px(4, 11, '#78350f', 8, 1);
    } else if (tid.includes('_age')) {
      s.outlineBox(5, 4, 6, 8, tierCol, '#111827', '#ffffff');
      s.px(7, 2, '#fbbf24', 2, 2);
    } else {
      s.px(7, 5, '#78350f', 2, 8);
      s.px(4, 4, tierCol, 8, 3);
    }
    return;
  }

  if (id === 'status_paused') {
    s.px(2, 1, '#0f172a', 12, 14);
    s.px(1, 2, '#0f172a', 14, 12);
    s.px(2, 2, '#f59e0b', 12, 12);
    s.px(3, 3, '#1e293b', 10, 10);
    s.px(3, 3, '#334155', 10, 1);
    s.px(11, 3, '#38bdf8', 2, 2);
    s.px(5, 5, '#fef3c7', 2, 6);
    s.px(9, 5, '#fef3c7', 2, 6);
    s.px(5, 5, '#ffffff', 2, 1);
    s.px(9, 5, '#ffffff', 2, 1);
    return;
  }

  const [bg, hi] = badgeColors[id] || ['#334155', '#e2e8f0'];
  s.outlineBox(1, 1, 14, 14, bg, '#090d16', hi);

  if (id === 'status_rats') {
    s.px(2, 11, '#fda4af', 4, 1);
    s.px(1, 10, '#fda4af', 2, 1);
    s.px(4, 7, '#0f172a', 8, 6);
    s.px(5, 8, '#64748b', 6, 4);
    s.px(10, 8, '#0f172a', 5, 4);
    s.px(11, 9, '#94a3b8', 3, 2);
    s.px(10, 6, '#fda4af', 2, 2);
    s.px(13, 9, '#ef4444', 1, 1);
    s.px(14, 10, '#f43f5e', 1, 1);
    return;
  }

  if (id === 'action_gather' || id === 'status_ready') {
    s.px(5, 4, '#fef08a', 2, 7);
    s.px(8, 5, '#fef08a', 2, 6);
    s.px(6, 9, '#fde68a', 4, 2);
  } else if (id === 'action_hunt' || id === 'mission_conquer') {
    s.px(4, 4, '#ffffff', 2, 2);
    s.px(6, 6, '#ffffff', 2, 2);
    s.px(8, 8, '#ffffff', 2, 2);
    s.px(10, 4, '#ffffff', 2, 2);
    s.px(4, 10, '#ffffff', 2, 2);
  } else if (id === 'action_water' || id === 'climate_river_flood') {
    s.px(7, 3, '#e0f2fe', 2, 3);
    s.px(6, 6, '#e0f2fe', 4, 5);
  } else if (id === 'action_team') {
    s.px(4, 4, '#ffffff', 3, 3);
    s.px(9, 4, '#ffffff', 3, 3);
    s.px(4, 8, '#fef3c7', 8, 4);
  } else if (id === 'action_prospect' || id === 'mission_explore') {
    s.px(5, 4, '#e0e7ff', 6, 2);
    s.px(7, 6, '#a78bfa', 2, 6);
  } else if (id === 'action_build' || id === 'status_damaged' || id === 'status_crafting') {
    s.px(5, 4, '#ffffff', 6, 3);
    s.px(7, 7, '#fde68a', 2, 5);
  } else if (id === 'mission_obelisk') {
    s.px(7, 3, '#fbbf24', 2, 9);
    s.px(5, 10, '#fef08a', 6, 2);
  } else if (id === 'mission_colonize') {
    s.px(5, 4, '#ffffff', 2, 8);
    s.px(7, 4, '#fde047', 5, 4);
  } else if (id === 'mission_convoy') {
    s.px(4, 5, '#fef3c7', 8, 5);
    s.px(5, 10, '#111827', 2, 2);
    s.px(9, 10, '#111827', 2, 2);
  } else if (id === 'mission_support' || id === 'mission_support_return') {
    s.outlineBox(4, 4, 8, 8, '#fbbf24', '#111827', '#ffffff');
  } else if (id === 'mission_attack') {
    s.drawThickLine(4, 12, 12, 4, 2, '#fef2f2');
    s.drawThickLine(4, 4, 12, 12, 2, '#fef2f2');
  } else if (id === 'mission_spy') {
    s.outlineBox(3, 5, 10, 6, '#38bdf8', '#020617', '#e0f2fe');
    s.px(7, 7, '#020617', 2, 2);
  } else if (id === 'climate_heatwave' || id === 'climate_regional_drought') {
    s.px(6, 6, '#fef08a', 4, 4);
    s.px(7, 3, '#fde047', 2, 2);
    s.px(7, 11, '#fde047', 2, 2);
  } else if (id === 'climate_cold_snap') {
    s.px(7, 4, '#ffffff', 2, 8);
    s.px(4, 7, '#ffffff', 8, 2);
  } else if (id === 'climate_monsoon' || id === 'climate_severe_storm') {
    s.px(4, 4, '#e2e8f0', 8, 4);
    s.px(7, 8, '#fef08a', 2, 4);
  } else if (id === 'climate_wildfire_smoke') {
    s.px(6, 3, '#cbd5e1', 4, 3);
    s.px(5, 7, '#f97316', 6, 5);
  } else {
    s.px(5, 5, '#ffffff', 6, 6);
  }
}

// =========================================================================
// PACK & WRITE PNG SHEETS + MANIFEST
// =========================================================================

function packSheet({ name, src, cellW, cellH, cols, entries }) {
  const rows = Math.max(1, Math.ceil(entries.length / cols));
  const width = cols * cellW;
  const height = rows * cellH;
  const master = new PixelSurface(width, height);
  const frames = {};

  entries.forEach((entry, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const rendered = entry.render
      ? entry.render(idx)
      : (() => {
          const cell = new PixelSurface(cellW, cellH);
          entry.draw(cell, idx);
          return cell;
        })();
    master.blit(rendered, col * cellW, row * cellH);
    frames[entry.key] = [col, row];
  });

  const outPath = path.join(SPRITE_OUT_DIR, `${name}.png`);
  fs.writeFileSync(outPath, encodePng(width, height, master.data));
  return { src, cellW, cellH, cols, rows, width, height, frames };
}

function main() {
  fs.mkdirSync(SPRITE_OUT_DIR, { recursive: true });

  // 1. Buildings (Design B Option 3: 48x48)
  const buildingEntries = [];
  for (const b of Object.values(BUILDINGS)) {
    const tierKeys = Object.keys(b.tiers || {}).map(Number).sort((a, c) => a - c);
    for (const t of tierKeys) {
      buildingEntries.push({
        key: `${b.id}_t${t}`,
        draw: (cell) => drawBuilding48(cell, b.id, t),
      });
    }
  }
  const extraBuildingStates = [
    'constructing',
    'crop_field_empty',
    'crop_field_growing',
    'crop_field_ready',
    'crop_field_withered',
    ...Object.keys(CROPS).map((cropId) => `crop_field_${cropId}`),
    'orchard_empty',
    'orchard_growing',
    'orchard_ready',
    'orchard_withered',
  ];
  for (const stateKey of extraBuildingStates) {
    buildingEntries.push({
      key: stateKey,
      draw: (cell) => drawBuilding48(cell, stateKey, 3),
    });
  }

  // 2. Terrain, Woodland Floors, Forests, Walls & Continent POIs (Design B: 48x48)
  const terrainEntries = [];
  for (const biomeId of Object.keys(BIOMES)) {
    terrainEntries.push({
      key: biomeId,
      draw: (cell, i) => drawTerrain48(cell, biomeId, i + 1, false),
    });
    terrainEntries.push({
      key: `${biomeId}_night`,
      draw: (cell, i) => drawTerrain48(cell, biomeId, i + 1, true),
    });
  }
  for (const waterId of ['lake', 'river', 'spring']) {
    terrainEntries.push({
      key: waterId,
      draw: (cell, i) => drawTerrain48(cell, waterId, i + 11, false),
    });
    terrainEntries.push({
      key: `${waterId}_night`,
      draw: (cell, i) => drawTerrain48(cell, waterId, i + 11, true),
    });
  }
  for (const groundKey of ['ground_temperate_forest', 'ground_taiga', 'ground_tropical_forest']) {
    terrainEntries.push({
      key: groundKey,
      draw: (cell, i) => drawTerrain48(cell, groundKey, i + 41, false),
    });
    terrainEntries.push({
      key: `${groundKey}_night`,
      draw: (cell, i) => drawTerrain48(cell, groundKey, i + 41, true),
    });
  }
  for (const forestKey of ['forest_temperate', 'forest_taiga', 'forest_tropical']) {
    terrainEntries.push({
      key: forestKey,
      draw: (cell) => drawForestOverlay48(cell, forestKey, 'full', false),
    });
    terrainEntries.push({
      key: `${forestKey}_night`,
      draw: (cell) => drawForestOverlay48(cell, forestKey, 'full', true),
    });
    for (const stage of ['med', 'low', 'zero']) {
      terrainEntries.push({
        key: `${forestKey}_${stage}`,
        draw: (cell) => drawForestOverlay48(cell, forestKey, stage, false),
      });
      terrainEntries.push({
        key: `${forestKey}_${stage}_night`,
        draw: (cell) => drawForestOverlay48(cell, forestKey, stage, true),
      });
    }
  }
  for (const stage of ['full', 'med', 'low', 'zero']) {
    terrainEntries.push({
      key: `quarry_tile_${stage}`,
      draw: (cell) => drawQuarryTile48(cell, stage),
    });
    terrainEntries.push({
      key: `mine_tile_${stage}`,
      draw: (cell) => drawMineTile48(cell, stage),
    });
    terrainEntries.push({
      key: `clay_tile_${stage}`,
      draw: (cell) => drawClayTile48(cell, stage),
    });
  }
  terrainEntries.push({ key: 'fog', draw: (cell) => drawTerrain48(cell, 'fog', 99) });
  for (const poiKey of [
    'obelisk',
    'ruin',
    'capital',
    'village',
    'colony',
    'abandoned',
    'neutral_village',
    'ally_village',
    'enemy_village',
  ]) {
    terrainEntries.push({ key: poiKey, draw: (cell) => drawPoi48(cell, poiKey) });
  }
  for (const wTier of [2, 3, 4, 5]) {
    terrainEntries.push({
      key: `wall_edge_t${wTier}`,
      draw: (cell) => drawWallEdge48(cell, wTier),
    });
  }

  // 3. Items / Resources (Design C smooth 32x32 from 64x64 supersampling — 106 unique)
  const itemEntries = [
    ...Object.values(RESOURCES).map((r) => ({
      key: r.id,
      render: () => drawDesignCItem32(r.id),
    })),
    { key: 'water', render: () => drawDesignCItem32('water') },
  ];

  // 4. Units (Design B: 32x32)
  const unitEntries = Object.values(UNITS).map((u) => ({
    key: u.id,
    draw: (cell) => drawUnit32(cell, u.id),
  }));

  // 5. Overlays (16x16)
  const overlayIds = [
    'action_gather',
    'action_hunt',
    'action_team',
    'action_water',
    'action_prospect',
    'action_build',
    'status_ready',
    'status_withered',
    'status_paused',
    'status_damaged',
    'status_crafting',
    'status_depleted',
    'status_rats',
    'mission_explore',
    'mission_obelisk',
    'mission_colonize',
    'mission_conquer',
    'mission_convoy',
    'mission_support',
    'mission_support_return',
    'mission_attack',
    'mission_spy',
    ...[
      ...(CLIMATE_EVENTS_BALANCE?.continental || []),
      ...(CLIMATE_EVENTS_BALANCE?.regional || []),
    ].map((e) => `climate_${e.id}`),
    ...Object.keys(TECHNOLOGIES).map((t) => `tech_${t}`),
  ];
  const overlayEntries = overlayIds.map((id) => ({
    key: id,
    draw: (cell) => drawOverlayBadgeSprite(cell, id),
  }));

  const manifest = {
    buildings: packSheet({
      name: 'buildings',
      src: '/sprites/buildings.png',
      cellW: 48,
      cellH: 48,
      cols: 16,
      entries: buildingEntries,
    }),
    terrain: packSheet({
      name: 'terrain',
      src: '/sprites/terrain.png',
      cellW: 48,
      cellH: 48,
      cols: 8,
      entries: terrainEntries,
    }),
    items: packSheet({
      name: 'items',
      src: '/sprites/items.png',
      cellW: 32,
      cellH: 32,
      cols: 16,
      entries: itemEntries,
    }),
    units: packSheet({
      name: 'units',
      src: '/sprites/units.png',
      cellW: 32,
      cellH: 32,
      cols: 8,
      entries: unitEntries,
    }),
    overlays: packSheet({
      name: 'overlays',
      src: '/sprites/overlays.png',
      cellW: 16,
      cellH: 16,
      cols: 16,
      entries: overlayEntries,
    }),
  };

  const manifestSource = `/**
 * Auto-generated by scripts/generateSprites.js — do not edit manually.
 * Maps every game sprite key to its [col, row] cell coordinate inside the packed PNG atlases.
 */

export const SPRITE_SHEETS = Object.freeze(${JSON.stringify(manifest, null, 2)});
`;
  fs.writeFileSync(MANIFEST_OUT_PATH, manifestSource);

  const summary = Object.entries(manifest)
    .map(([k, v]) => `${k}: ${Object.keys(v.frames).length} sprites (${v.width}x${v.height})`)
    .join(', ');
  console.log(`Generated sprite sheets -> ${summary}`);
}

main();
