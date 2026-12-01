/* ==========================================================================
   flower-presets.js
   Colour systems, bouquet blueprint, botanical composition and quality tiers.
   ========================================================================== */

export const CHAR_RAMP = ['.', ',', ':', ';', '!', '+', '*', '#', '%', '@'];

/* ---------------------------------------------------------------- colour -- */

function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360;
  s = Math.min(1, Math.max(0, s));
  l = Math.min(1, Math.max(0, l));
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue = (t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [
    Math.round(hue(h + 1 / 3) * 255),
    Math.round(hue(h) * 255),
    Math.round(hue(h - 1 / 3) * 255),
  ];
}

const SHADE_L = [0.06, 0.14, 0.24, 0.36, 0.49, 0.62, 0.76, 0.9];
const SHADE_S = [0.75, 0.9, 1.0, 1.0, 0.95, 0.82, 0.6, 0.32];
const SHADE_LIGHT_SHIFT = [-0.01, 0, 0, 0.01, 0.02, 0.03, 0.04, 0.02];

function buildRamp(hue, sat, satMul, lightAdd, hueShift = 0, gamut = 1) {
  const ramp = [];
  for (let i = 0; i < 8; i++) {
    const h = hue + hueShift + Math.sin(i * 0.8 + hue * 0.02) * 5;
    const s = Math.min(1, Math.max(0.02, sat * satMul * SHADE_S[i]));
    const l = Math.min(0.98, Math.max(0.015, SHADE_L[i] + lightAdd + SHADE_LIGHT_SHIFT[i]));
    const rgb = hslToRgb(h, s * gamut, l);
    ramp.push({
      rgb,
      css: `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`,
    });
  }
  return ramp;
}

export const PALETTE_SCHEMES = {
  classic: {
    name: 'Classic',
    blurb: 'Scarlet, rose, gold, ivory & amber',
    satMul: 1,
    lightAdd: 0,
    flowerHue: {},
    green: { hue: 124, sat: 0.44, lightAdd: -0.025 },
    gold: { hue: 43, sat: 0.78, lightAdd: 0 },
    background: { warm: [1.0, 0.74, 0.46], fill: [0.28, 0.62, 0.42], intensity: 1 },
  },
  ember: {
    name: 'Ember',
    blurb: 'Deep fire, copper & burnished gold',
    satMul: 1.08,
    lightAdd: -0.015,
    flowerHue: { scarlet: -6, rose: 10, gold: -7, ivory: 8, amber: -6, blush: 12, coral: -10 },
    green: { hue: 96, sat: 0.5, lightAdd: -0.02 },
    gold: { hue: 30, sat: 0.86, lightAdd: 0.01 },
    background: { warm: [1.0, 0.58, 0.3], fill: [0.42, 0.45, 0.2], intensity: 1.08 },
  },
  nocturne: {
    name: 'Nocturne',
    blurb: 'Moonlit rose, lavender & pale jade',
    satMul: 0.82,
    lightAdd: 0.02,
    flowerHue: { scarlet: -22, rose: -30, gold: -44, ivory: -26, amber: -36, blush: -18, coral: -26 },
    green: { hue: 165, sat: 0.4, lightAdd: 0.01 },
    gold: { hue: 50, sat: 0.55, lightAdd: 0.03 },
    background: { warm: [0.62, 0.76, 1.0], fill: [0.24, 0.62, 0.7], intensity: 0.88 },
  },
  porcelain: {
    name: 'Porcelain',
    blurb: 'Watercolour pastels, blush & cream',
    satMul: 0.62,
    lightAdd: 0.075,
    flowerHue: { scarlet: 8, rose: 4, gold: 2, ivory: 0, amber: 6, blush: 6, coral: 8 },
    green: { hue: 122, sat: 0.4, lightAdd: 0.05 },
    gold: { hue: 45, sat: 0.55, lightAdd: 0.06 },
    background: { warm: [1.0, 0.88, 0.72], fill: [0.4, 0.72, 0.55], intensity: 0.9 },
  },
};

/* Base hue / saturation per lily role. */
const FLOWER_BASE = {
  scarlet: { hue: 352, sat: 0.8, gamut: 1 },
  rose: { hue: 332, sat: 0.72, gamut: 1 },
  gold: { hue: 46, sat: 0.84, gamut: 1 },
  ivory: { hue: 43, sat: 0.2, gamut: 1 },
  amber: { hue: 24, sat: 0.82, gamut: 1 },
  blush: { hue: 342, sat: 0.64, gamut: 1 },
  coral: { hue: 8, sat: 0.76, gamut: 1 },
};

export function buildTheme(key) {
  const scheme = PALETTE_SCHEMES[key] || PALETTE_SCHEMES.classic;
  const flowers = {};
  for (const role of Object.keys(FLOWER_BASE)) {
    const base = FLOWER_BASE[role];
    const shift = scheme.flowerHue[role] || 0;
    flowers[role] = buildRamp(
      base.hue,
      base.sat,
      scheme.satMul,
      scheme.lightAdd,
      shift,
      base.gamut
    );
  }
  return {
    key,
    name: scheme.name,
    blurb: scheme.blurb,
    background: scheme.background,
    flower: flowers,
    green: buildRamp(scheme.green.hue, scheme.green.sat, 1, scheme.green.lightAdd, 0),
    stem: buildRamp(scheme.green.hue - 6, scheme.green.sat * 0.85, 1, scheme.green.lightAdd - 0.04, 0),
    gold: buildRamp(scheme.gold.hue, scheme.gold.sat, 1, scheme.gold.lightAdd, 0),
    pollen: buildRamp(scheme.gold.hue + 4, Math.min(1, scheme.gold.sat + 0.1), 1, 0.06, 0),
    pistil: buildRamp(74, 0.3, 1, -0.1, 0),
    filament: buildRamp(38, 0.68, 1, -0.06, 0),
    atmosphere: buildRamp(scheme.gold.hue, 0.4, 1, 0.05, 0),
  };
}

export const THEME_KEYS = Object.keys(PALETTE_SCHEMES);

/* --------------------------------------------------------------- bouquet -- */

/* Seven lilies. World space: x right, y up, z toward the viewer. */
export const FLOWER_PRESETS = [
  {
    key: 'scarlet', role: 'scarlet', x: 21, y: 792, z: 72, radius: 166,
    roll: -0.10, tiltX: 0.05, tiltY: -0.06, petalScale: 1.14, widthScale: 1.04,
    bloomDelay: 2.30, seed: 91, layerTwist: 0.34,
  },
  {
    key: 'rose', role: 'rose', x: -340, y: 686, z: 12, radius: 141,
    roll: 0.34, tiltX: 0.10, tiltY: 0.11, petalScale: 1.02, widthScale: 1.0,
    bloomDelay: 2.48, seed: 27, layerTwist: 0.26,
  },
  {
    key: 'gold', role: 'gold', x: 368, y: 668, z: 34, radius: 135,
    roll: -0.38, tiltX: 0.12, tiltY: -0.10, petalScale: 0.99, widthScale: 1.02,
    bloomDelay: 2.62, seed: 53, layerTwist: 0.3,
  },
  {
    key: 'ivory', role: 'ivory', x: 175, y: 962, z: -44, radius: 126,
    roll: 0.18, tiltX: -0.06, tiltY: 0.16, petalScale: 0.96, widthScale: 0.98,
    bloomDelay: 2.82, seed: 77, layerTwist: 0.22,
  },
  {
    key: 'amber', role: 'amber', x: -276, y: 938, z: -18, radius: 133,
    roll: -0.28, tiltX: -0.02, tiltY: -0.14, petalScale: 1.0, widthScale: 1.0,
    bloomDelay: 2.7, seed: 33, layerTwist: 0.28,
  },
  {
    key: 'blush', role: 'blush', x: 499, y: 846, z: -82, radius: 111,
    roll: 0.56, tiltX: 0.14, tiltY: 0.20, petalScale: 0.94, widthScale: 0.96,
    bloomDelay: 2.94, seed: 63, layerTwist: 0.24,
  },
  {
    key: 'coral', role: 'coral', x: -506, y: 816, z: -66, radius: 108,
    roll: -0.56, tiltX: 0.10, tiltY: -0.20, petalScale: 0.93, widthScale: 0.97,
    bloomDelay: 3.02, seed: 45, layerTwist: 0.25,
  },
];

export const LEAF_SPECS = [
  { f: 1, t: 0.40, angle: 202, length: 222, width: 32, curl: 0.18, seed: 4 },
  { f: 1, t: 0.63, angle: 168, length: 174, width: 25, curl: 0.22, seed: 9 },
  { f: 2, t: 0.38, angle: -22, length: 214, width: 31, curl: 0.16, seed: 12 },
  { f: 2, t: 0.60, angle: 14, length: 172, width: 24, curl: 0.24, seed: 18 },
  { f: 4, t: 0.45, angle: 192, length: 192, width: 28, curl: 0.2, seed: 21 },
  { f: 5, t: 0.48, angle: -6, length: 182, width: 26, curl: 0.2, seed: 25 },
  { f: 6, t: 0.34, angle: 216, length: 202, width: 28, curl: 0.17, seed: 31 },
  { f: 0, t: 0.27, angle: 128, length: 166, width: 24, curl: 0.19, seed: 38 },
  { f: 0, t: 0.33, angle: 54, length: 152, width: 22, curl: 0.21, seed: 42 },
  { f: 3, t: 0.52, angle: 34, length: 156, width: 23, curl: 0.18, seed: 47 },
  { f: 4, t: 0.66, angle: 224, length: 146, width: 21, curl: 0.24, seed: 51 },
];

/* Two small, closed buds add botanical credibility. */
export const BUD_SPECS = [
  { f: 3, t: 0.74, angle: -0.35, length: 76, rotate: 0.25, seed: 71 },
  { f: 1, t: 0.52, angle: 2.55, length: 66, rotate: -0.3, seed: 83 },
];

export const RIBBON = {
  y: 228,
  radius: 64,
  bandHeight: 36,
  knotZ: 72,
  loops: [
    { side: -1, x: -46, y: 278, z: 66, rx: 58, ry: 33, tilt: -0.36 },
    { side: 1, x: 46, y: 278, z: 66, rx: 58, ry: 33, tilt: 0.36 },
  ],
  tails: [
    { side: -1, startX: -8, startY: 226, startZ: 86, endX: -52, endY: 24, endZ: 58, curveX: -64, curveY: 140, curveZ: 70 },
    { side: 1, startX: 8, startY: 226, startZ: 86, endX: 54, endY: 24, endZ: 58, curveX: 72, curveY: 132, curveZ: 68 },
  ],
};

/* --------------------------------------------------------------- quality -- */

export const QUALITY_LEVELS = {
  low: {
    label: 'Low', density: 0.34, dpr: 1.0, glow: 0.55,
    ambient: 0.55, pollen: 0.45, rotation: false,
  },
  medium: {
    label: 'Medium', density: 0.56, dpr: 1.25, glow: 0.75,
    ambient: 0.75, pollen: 0.7, rotation: true,
  },
  high: {
    label: 'High', density: 0.79, dpr: 1.5, glow: 0.9,
    ambient: 0.9, pollen: 0.9, rotation: true,
  },
  ultra: {
    label: 'Ultra', density: 1.0, dpr: 2.0, glow: 1.0,
    ambient: 1.0, pollen: 1.0, rotation: true,
  },
};

export const QUALITY_ORDER = ['low', 'medium', 'high', 'ultra'];

export function detectQuality() {
  if (typeof navigator === 'undefined') return 'high';
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 8;
  const touch = matchMedia('(pointer: coarse)').matches;
  const area = window.innerWidth * window.innerHeight;
  if (touch || cores <= 4 || mem <= 4) return 'medium';
  if (coreCountHigh(cores) && !touch && area > 1400000) return 'ultra';
  return 'high';
}

function coreCountHigh(cores) {
  return cores >= 8;
}
