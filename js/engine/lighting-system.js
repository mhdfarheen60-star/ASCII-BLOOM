/* ==========================================================================
   lighting-system.js
   A slow, cinematic lighting rig: warm key, green fill, cool rim, and a
   breathing global exposure. Per-particle lighting is baked at build time;
   the live system supplies global tint, glow and atmospheric mood.
   ========================================================================== */

import { clamp } from './math-utils.js';

const KEY = { x: 0.46, y: 0.7, z: 0.55 };
const FILL = { x: -0.62, y: 0.18, z: 0.42 };
const RIM = { x: -0.18, y: 0.74, z: -0.66 };

function norm(v) {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  v.x /= l; v.y /= l; v.z /= l;
  return v;
}
norm(KEY); norm(FILL); norm(RIM);

export class LightingSystem {
  constructor(theme) {
    this.time = 0;
    this.key = 1;
    this.fill = 0.35;
    this.rim = 0.5;
    this.exposure = 1;
    this.tint = new Float32Array([1, 1, 1]);
    this.background = theme.background;
    this.mood = 1;
  }

  setTheme(theme) {
    this.background = theme.background;
  }

  update(dt, time) {
    this.time = time;
    const breathe = Math.sin(time * 0.21) * 0.5 + 0.5;
    const slow = Math.sin(time * 0.073 + 1.2) * 0.5 + 0.5;

    this.key = 0.96 + breathe * 0.1;
    this.fill = 0.26 + slow * 0.12;
    this.rim = 0.4 + (1 - slow) * 0.16;
    this.exposure = 0.93 + breathe * 0.09 + Math.sin(time * 0.31 + 0.8) * 0.015;

    const b = this.background || { warm: [1, 0.74, 0.46], fill: [0.28, 0.62, 0.42], intensity: 1 };
    this.tint[0] = (1.0 + (b.warm[0] - 1) * 0.035) * this.exposure;
    this.tint[1] = (1.0 + (b.warm[1] - 1) * 0.02) * this.exposure;
    this.tint[2] = (1.0 + (b.warm[2] - 1) * 0.012) * this.exposure;
  }

  /* Baked at construction time for every particle. */
  sample(shade, nx, ny, nz, depth, occlusion, edge, vein) {
    const diff = Math.max(0, nx * KEY.x + ny * KEY.y + nz * KEY.z);
    const fill = Math.max(0, nx * FILL.x + ny * FILL.y + nz * FILL.z);
    const rim = Math.pow(1 - Math.min(1, Math.abs(nz)), 2) *
      Math.max(0, nx * RIM.x + ny * RIM.y + nz * RIM.z);

    let s = shade;
    s += (diff - 0.42) * 1.85 * this.key;
    s += fill * 0.28 * this.fill;
    s += rim * 0.7 * this.rim;
    s -= clamp(-depth / 260, 0, 1) * 0.55;
    s -= occlusion * 0.65;
    if (edge) s += 0.22;
    if (vein) s += 0.08;
    return clamp(s, 0, 7);
  }

  /* Eyebrow light for free pollen and dust. */
  dustGlow(x, y) {
    return 0.55 + Math.sin(x * 0.012 + y * 0.009 + this.time * 0.5) * 0.18;
  }
}
