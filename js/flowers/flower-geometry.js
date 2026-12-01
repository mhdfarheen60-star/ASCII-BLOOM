/* ==========================================================================
   flower-geometry.js
   Anatomically inspired, parametric lily geometry. Every sample is a point
   on a real surface (or curve), complete with a normal, a lighting shade,
   a text weight and bloom timing metadata.
   ========================================================================== */

import { clamp, TAU, smoothstep } from '../engine/math-utils.js';

const KEY = { x: 0.46, y: 0.66, z: 0.6 };
const PETAL_BASE_WIDTH = 0.186;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function lightSample(nx, ny, nz, u, localZ, rng, edge, vein) {
  const diff = Math.max(0, nx * KEY.x + ny * KEY.y + nz * KEY.z);
  const rim = Math.pow(1 - Math.min(1, Math.abs(nz)), 2);
  const ao = 0.35 + 0.65 * smoothstep(0.02, 0.32, u);
  let light = 0.52 + diff * 0.68 + rim * 0.42;
  light *= ao;
  light += localZ * 0.16;
  light += (rng() - 0.5) * 0.05;
  if (edge) light += 0.13;
  if (vein) light += 0.05;
  return light;
}

/* ------------------------------------------------------------------ petal -- */

function createPetal(petalIndex, angle, length, halfWidth, phase, layer, twist, tilt, rng, density, out) {
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const edgeBias = 0.035 + rng() * 0.035;
  const wavePhase = rng() * TAU;
  const tipBend = 0.9 + rng() * 0.25;

  const p = { x: 0, y: 0, z: 0 };
  const pu = { x: 0, y: 0, z: 0 };
  const pv = { x: 0, y: 0, z: 0 };

  function surface(u, v, res) {
    u = clamp01(u);
    v = clamp(v, -1, 1);
    const asym = v >= 0 ? 1 + edgeBias : 1 - edgeBias * 0.6;
    const vv = v * asym;
    const wave = 1 + 0.038 * Math.sin(u * 13.7 + wavePhase) * (0.25 + 0.75 * u);
    const taper = 1 - Math.pow(u, 7) * 0.22;
    const hw = halfWidth * Math.sin(Math.PI * (0.16 + 0.84 * Math.pow(u, 0.78))) * wave * taper;

    const r = length * (0.05 + 0.95 * u);
    const arch = 0.4 * Math.sin(Math.PI * Math.min(1, u * 0.95)) * (1 - u * 0.34);
    const recurve = 0.52 * Math.pow(smoothstep(0.52, 1, u), 1.4) * tipBend;
    const zc = length * (-0.055 + arch - recurve);

    const cup = -0.33 * vv * vv * hw;
    const riffle = length * 0.011 * Math.sin(u * 21 + wavePhase * 2.1) *
      Math.pow(Math.abs(vv), 4) * smoothstep(0.2, 0.9, u);
    const ridge = length * 0.016 * (1 - vv * vv) * Math.sin(Math.PI * u);
    const twistZ = vv * hw * twist * smoothstep(0.22, 1, u);

    /* A gentle lift around the petal's radial axis. */
    const liftedR = r * Math.cos(tilt) - zc * Math.sin(tilt);
    const liftedZ = r * Math.sin(tilt) + zc * Math.cos(tilt);
    const cross = vv * hw;

    res.x = cosA * liftedR - sinA * cross;
    res.y = sinA * liftedR + cosA * cross;
    res.z = liftedZ + cup + riffle + ridge + twistZ;
    return res;
  }

  function normal(u, v, res) {
    const e = 0.0025;
    surface(clamp(u + e, 0, 1), v, pu);
    surface(clamp(u - e, 0, 1), v, p);
    const dx = pu.x - p.x;
    const dy = pu.y - p.y;
    const dz = pu.z - p.z;

    surface(clamp(u, 0, 1), clamp(v + e, -1, 1), pv);
    surface(clamp(u, 0, 1), clamp(v - e, -1, 1), p);
    const ex = pv.x - p.x;
    const ey = pv.y - p.y;
    const ez = pv.z - p.z;

    let nx = dy * ez - dz * ey;
    let ny = dz * ex - dx * ez;
    let nz = dx * ey - dy * ex;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
    res.x = nx; res.y = ny; res.z = nz;
    return res;
  }

  const nrm = { x: 0, y: 0, z: 0 };
  const startIndex = out.length;
  const sqrtD = Math.sqrt(Math.max(0.2, density));
  const nu = Math.max(16, Math.round((length / 5.9) * sqrtD));
  let nv = Math.max(7, Math.round(((halfWidth * 2) / 5.1) * sqrtD));
  if (nv % 2 === 0) nv += 1;
  const centerCol = (nv - 1) / 2;
  const jitterU = 0.3 / Math.max(1, nu);
  const jitterV = 0.55 / Math.max(1, nv);

  const pushPoint = (u, v, zone) => {
    surface(u, v, p);
    normal(u, v, nrm);

    let nx = nrm.x;
    let ny = nrm.y;
    let nz = nrm.z;
    let underside = false;

    if (zone === 1 && rng() < 0.16) {
      underside = true;
      const off = length * 0.012;
      p.x -= nx * off;
      p.y -= ny * off;
      p.z -= nz * off;
    }

    const light = lightSample(nx, ny, nz, u, p.z / length, rng, zone === 1, zone === 2);

    let shade;
    if (zone === 1) {
      shade = 4.35 + smoothstep(0.62, 1, u) * 0.75 + (rng() - 0.5) * 0.28;
    } else if (zone === 2) {
      shade = 3.85 + u * 0.95 + (rng() - 0.5) * 0.25;
    } else if (zone === 3) {
      shade = 0.9 + rng() * 1.5;
    } else {
      shade = 2.7 + u * 1.5 + Math.pow(Math.abs(v), 1.5) * 0.6 + (rng() - 0.5) * 0.3;
    }

    if (underside) shade -= 1.25;
    shade += (light - 0.78) * 1.85;
    shade += p.z / length * 0.4;
    shade += Math.pow(smoothstep(0.62, 1, u), 1.5) * 0.3;
    shade = clamp(shade, 0, 6.6);

    let charIdx = Math.round((shade / 7) * 9.4 + (zone === 0 ? 0.4 : 0) + (rng() - 0.5) * 0.25);
    charIdx = clamp(charIdx, 0, 9);

    let size;
    if (zone === 1) size = rng() < 0.06 ? 2 : 1;
    else if (zone === 2) size = rng() < 0.16 ? 1 : 0;
    else if (rng() < 0.02) size = 2;
    else if (rng() < 0.18) size = 1;
    else size = 0;

    const alpha = clamp(0.58 + shade * 0.05 + rng() * 0.025 + (zone === 1 ? 0.07 : 0), 0.4, 0.98);

    out.push({
      lx: p.x, ly: p.y, lz: p.z,
      nx, ny, nz,
      type: 'petal',
      petal: petalIndex,
      u, v, zone,
      shade, charIdx, size, alpha,
      vein: zone === 2 ? 1 : 0,
      shimmer: 0.38 + rng() * 0.42,
      delay: u * 0.62 + layer * 0.07 + petalIndex * 0.035 + rng() * 0.09,
      span: 0.54 + rng() * 0.2,
      sway: 0.25 + Math.pow(u, 1.25) * 0.95,
      rot: zone === 1 ? (rng() - 0.5) * 0.18 : rng() < 0.08 ? (rng() - 0.5) * 0.3 : (rng() - 0.5) * 0.06,
      rotAmount: zone === 1 || zone === 2 ? 0.4 : 0.16,
      length,
    });
  };

  /* A jittered lattice across the petal surface keeps the glyphs legible. */
  for (let iu = 0; iu < nu; iu++) {
    const uBase = 0.035 + (iu / (nu - 1)) * 0.95;
    for (let iv = 0; iv < nv; iv++) {
      if (iu > 0 && iu < nu - 1 && rng() < 0.035) continue;
      const u = clamp(uBase + (rng() - 0.5) * jitterU, 0.02, 0.996);
      const vBase = -1 + (iv / (nv - 1)) * 2;
      let v;
      let zone = 0;
      if (iv === 0 || iv === nv - 1) {
        zone = 1;
        v = iv === 0 ? -1 : 1;
      } else {
        v = clamp(vBase + (rng() - 0.5) * jitterV, -0.93, 0.93);
        if (iv === centerCol) zone = 2;
        else if (rng() < 0.02) zone = 3;
      }
      pushPoint(u, v, zone);
    }
  }

  /* Fine branching veins that fork away from the centre line. */
  const branchCount = Math.max(3, Math.round(nu * 0.28));
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < branchCount; i++) {
      const t = (i + 0.5) / branchCount;
      const u = 0.16 + t * 0.72;
      const v = clamp(side * (0.18 + u * 0.5), -0.86, 0.86);
      pushPoint(u + (rng() - 0.5) * 0.02, v, 2);
    }
  }

  /* A small cluster keeps the pointed tip from thinning out. */
  for (let i = 0; i < 4; i++) {
    pushPoint(0.972 + rng() * 0.022, (rng() - 0.5) * 0.1, 1);
  }

  return {
    index: petalIndex,
    angle,
    length,
    halfWidth,
    layer,
    phase,
    samples: out.length - startIndex,
  };
}

/* ----------------------------------------------------------------- flower -- */

export function createFlowerGeometry(preset, theme, density, rng) {
  const samples = [];
  const petals = [];
  const R = preset.radius;
  const petalDensity = density * preset.petalScale;

  for (let k = 0; k < 6; k++) {
    const inner = k % 2 === 1;
    const angle = k * (Math.PI / 3) + (rng() - 0.5) * 0.05;
    const length = R * (inner ? 0.955 : 1.0) * (0.985 + rng() * 0.03) * (0.9 + preset.layerTwist * 0.42);
    const halfWidth = length * PETAL_BASE_WIDTH * preset.widthScale * (inner ? 0.96 : 1) * (0.985 + rng() * 0.03);
    const twist = (rng() - 0.5) * 0.18;
    const tilt = (inner ? 0.075 : -0.015) + (rng() - 0.5) * 0.1;
    const phase = rng() * TAU;
    petals.push(createPetal(k, angle, length, halfWidth, phase, inner, twist, tilt, rng, petalDensity, samples));
  }

  /* Concave throat — a dense dark bowl that occludes the stem behind it. */
  const throatCount = Math.max(70, Math.round(300 * density));
  for (let i = 0; i < throatCount; i++) {
    const a = rng() * TAU;
    const rr = Math.pow(rng(), 0.62) * R * 0.235;
    const t = rr / (R * 0.235);
    const lx = Math.cos(a) * rr;
    const ly = Math.sin(a) * rr;
    const lz = -R * 0.075 + t * t * R * 0.02 + (rng() - 0.5) * R * 0.012;
    const gold = rng() < 0.02;
    const shade = gold ? 2.2 + rng() * 1.8 : 0.05 + rng() * 0.7 + t * 0.2;
    const charIdx = clamp(Math.round((shade / 7) * 8 + (rng() - 0.5)), 0, 9);

    samples.push({
      lx, ly, lz,
      nx: 0, ny: 0, nz: 1,
      type: 'throat', petal: -1, u: 0.1, v: 0, zone: 0,
      shade, charIdx, size: rng() < 0.2 ? 1 : 0,
      alpha: 0.6 + rng() * 0.3,
      vein: 0, shimmer: 0.3 + rng() * 0.3,
      delay: 0.08 + t * 0.18 + rng() * 0.08,
      span: 0.42 + rng() * 0.12,
      sway: 0.06 + t * 0.08,
      rot: (rng() - 0.5) * 0.2, rotAmount: 0.2, length: R,
    });
  }

  /* Six stamens, each with a filament and a pollen-laden anther. */
  const filCount = Math.max(12, Math.round(38 * density));
  const antCount = Math.max(6, Math.round(20 * density));
  for (let k = 0; k < 6; k++) {
    const a = k * (Math.PI / 3) + 0.29 + (rng() - 0.5) * 0.17;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const reach = R * (0.235 + rng() * 0.05);
    const rise = R * (0.03 + rng() * 0.035);
    let tipX = 0;
    let tipY = 0;
    let tipZ = 0;

    for (let i = 0; i < filCount; i++) {
      const t = (i + 0.35) / filCount;
      const rr = reach * Math.pow(t, 0.9);
      const lx = ca * rr + Math.sin(t * 9 + k) * R * 0.008;
      const ly = sa * rr + Math.sin(Math.PI * t) * rise;
      const lz = R * (0.03 + 0.26 * Math.pow(t, 1.22));
      tipX = lx; tipY = ly; tipZ = lz;

      const shade = clamp(2.6 + t * 1.3 + (rng() - 0.5) * 0.8, 0, 7);
      samples.push({
        lx, ly, lz,
        nx: 0, ny: 0, nz: 1,
        type: 'filament', petal: -1, u: t, v: 0, zone: 0,
        shade, charIdx: clamp(Math.round((shade / 7) * 8 + 0.6), 0, 9),
        size: rng() < 0.3 ? 1 : 0,
        alpha: 0.65 + rng() * 0.28,
        vein: 0, shimmer: 0.5 + rng() * 0.4,
        delay: 0.56 + t * 0.18 + rng() * 0.05,
        span: 0.44 + rng() * 0.1,
        sway: 0.08 + t * 0.18,
        rot: (rng() - 0.5) * 0.4, rotAmount: 0.5, length: R,
      });
    }

    const tca = -sa;
    const tsa = ca;
    for (let i = 0; i < antCount; i++) {
      const s = (rng() - 0.5) * R * 0.055;
      const lx = tipX + tca * s + (rng() - 0.5) * R * 0.01;
      const ly = tipY + tsa * s + (rng() - 0.5) * R * 0.01;
      const lz = tipZ + (rng() - 0.5) * R * 0.016;
      const shade = clamp(2.1 + rng() * 2.0, 0, 7);
      samples.push({
        lx, ly, lz,
        nx: 0, ny: 0, nz: 1,
        type: 'anther', petal: -1, u: 1, v: 0, zone: 0,
        shade, charIdx: clamp(Math.round((shade / 7) * 8 + 0.9), 0, 9),
        size: rng() < 0.12 ? 1 : 0,
        alpha: 0.6 + rng() * 0.22,
        vein: 0, shimmer: 0.55 + rng() * 0.25,
        delay: 0.78 + rng() * 0.13,
        span: 0.36 + rng() * 0.1,
        sway: 0.1 + rng() * 0.1,
        rot: (rng() - 0.5) * 0.4, rotAmount: 0.5, length: R,
      });
    }
  }

  /* Pistil and three-lobed stigma. */
  const pistilCount = Math.max(12, Math.round(30 * density));
  let stX = 0;
  let stY = 0;
  let stZ = 0;
  for (let i = 0; i < pistilCount; i++) {
    const t = (i + 0.4) / pistilCount;
    stX = R * 0.012 * Math.sin(t * 2.4);
    stY = R * (0.115 * t - 0.012 * Math.sin(Math.PI * t));
    stZ = R * (0.04 + 0.45 * t);
    const shade = clamp(2.2 + t * 1.3 + (rng() - 0.5) * 0.7, 0, 7);
    samples.push({
      lx: stX, ly: stY, lz: stZ,
      nx: 0, ny: 0, nz: 1,
      type: 'pistil', petal: -1, u: t, v: 0, zone: 0,
      shade, charIdx: clamp(Math.round((shade / 7) * 8 + 0.4), 0, 9),
      size: rng() < 0.15 ? 1 : 0,
      alpha: 0.45 + rng() * 0.22,
      vein: 0, shimmer: 0.5 + rng() * 0.4,
      delay: 0.7 + t * 0.16, span: 0.4,
      sway: 0.1 + t * 0.08,
      rot: (rng() - 0.5) * 0.3, rotAmount: 0.4, length: R,
    });
  }

  const stigmaCount = Math.max(10, Math.round(34 * density));
  for (let i = 0; i < stigmaCount; i++) {
    const lobe = i % 3;
    const a = (lobe / 3) * TAU + rng() * 0.5;
    const rr = R * (0.01 + rng() * 0.022);
    const shade = clamp(3.0 + rng() * 1.4, 0, 7);
    samples.push({
      lx: stX + Math.cos(a) * rr,
      ly: stY + Math.sin(a) * rr,
      lz: stZ + (rng() - 0.5) * R * 0.02,
      nx: 0, ny: 0, nz: 1,
      type: 'stigma', petal: -1, u: 1, v: 0, zone: 0,
      shade, charIdx: clamp(Math.round((shade / 7) * 8 + 0.5), 0, 9),
      size: rng() < 0.2 ? 1 : 0,
      alpha: 0.55 + rng() * 0.2,
      vein: 0, shimmer: 0.8 + rng() * 0.2,
      delay: 0.82 + rng() * 0.06, span: 0.3,
      sway: 0.12,
      rot: (rng() - 0.5) * 0.5, rotAmount: 0.5, length: R,
    });
  }

  return { samples, petals, radius: R };
}

/* -------------------------------------------------------------------- bud -- */

export function createBudGeometry(theme, density, rng) {
  const samples = [];
  const length = 78;
  const maxR = 20;
  const count = Math.max(70, Math.round(260 * density));

  for (let i = 0; i < count; i++) {
    const t = Math.pow(rng(), 0.85) * 0.97 + 0.02;
    const a = rng() * TAU;
    const lobe = 1 + 0.15 * Math.cos(6 * a + t * 2);
    const radius = maxR * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.68)), 0.82) * lobe;
    const lx = Math.cos(a) * radius;
    const lz = Math.sin(a) * radius;
    const ly = t * length;
    const sepal = rng() < 0.3;
    const tip = smoothstep(0.68, 1, t);

    let shade;
    if (sepal) shade = 2.0 + rng() * 1.8;
    else shade = 2.5 + rng() * 1.3 + tip * 2.3;

    samples.push({
      lx, ly, lz,
      nx: Math.cos(a), ny: 0.18, nz: Math.sin(a),
      type: 'bud', petal: -1, u: t, v: 0, zone: 0,
      shade: clamp(shade, 0, 7),
      charIdx: clamp(Math.round((shade / 7) * 8 + (sepal ? 0 : 0.6) + (rng() - 0.5)), 0, 9),
      size: rng() < 0.2 ? 1 : 0,
      alpha: 0.5 + rng() * 0.28,
      vein: 0, shimmer: 0.4 + rng() * 0.4,
      delay: 0, span: 0.5,
      sway: 0.1 + t * 0.25,
      rot: (rng() - 0.5) * 0.4, rotAmount: 0.3, length,
      ramp: sepal || tip < 0.3 ? 'green' : 'flower',
    });
  }
  return samples;
}

/* ------------------------------------------------------------------- leaf -- */

export function createLeafGeometry(theme, density, rng, opts) {
  const samples = [];
  const length = opts.length;
  const maxHalf = opts.width * 0.5;
  const curl = opts.curl;
  const phase = rng() * TAU;

  function surface(u, x, res) {
    const hw = maxHalf * Math.pow(Math.sin(Math.PI * Math.pow(clamp01(u), 0.62)), 0.82);
    const blade = x * hw;
    const bend = length * (0.055 * Math.sin(Math.PI * u) - 0.11 * Math.pow(Math.max(0, u - 0.6) / 0.4, 1.7) * curl * 4);
    res.x = blade + Math.sin(u * 26 + phase) * 2.1 * (x * x) * u;
    res.y = u * length;
    res.z = bend + Math.pow(Math.abs(x), 1.6) * hw * 0.32;
    return res;
  }

  const p = { x: 0, y: 0, z: 0 };
  const pu = { x: 0, y: 0, z: 0 };
  const pv = { x: 0, y: 0, z: 0 };
  const sqrtD = Math.sqrt(Math.max(0.2, density));
  const nu = Math.max(10, Math.round((length / 6.4) * sqrtD));
  let nv = Math.max(3, Math.round((maxHalf * 2 / 3.9) * sqrtD));
  if (nv % 2 === 0) nv += 1;
  const centerRow = (nv - 1) / 2;
  const jitterU = 0.32 / nu;
  const jitterX = 0.55 / nv;

  const pushLeaf = (u, x, zone) => {
    surface(u, x, p);
    const e = 0.002;
    surface(clamp(u + e, 0, 1), x, pu);
    surface(clamp(u, 0, 1), clamp(x + e, -1, 1), pv);
    const dx = pu.x - p.x;
    const dy = pu.y - p.y;
    const dz = pu.z - p.z;
    const ex = pv.x - p.x;
    const ey = pv.y - p.y;
    const ez = pv.z - p.z;
    let nx = dy * ez - dz * ey;
    let ny = dz * ex - dx * ez;
    let nz = dx * ey - dy * ex;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }

    const light = lightSample(nx, ny, nz, u, p.z / length, rng, zone === 1, zone === 2);
    let shade;
    if (zone === 1) shade = 3.7 + u * 0.5 + (rng() - 0.5) * 0.35;
    else if (zone === 2) shade = 3.4 + u * 0.5 + (rng() - 0.5) * 0.3;
    else shade = 1.9 + u * 0.55 + Math.abs(x) * 0.4 + (rng() - 0.5) * 0.35;
    shade += (light - 0.7) * 1.5;
    shade = clamp(shade, 0, 6.6);

    samples.push({
      lx: p.x, ly: p.y, lz: p.z,
      nx, ny, nz,
      type: 'leaf', petal: -1, u, v: x, zone,
      shade,
      charIdx: clamp(Math.round((shade / 7) * 8.6 + (zone === 2 ? 0.5 : 0) + (rng() - 0.5) * 0.25), 0, 9),
      size: zone === 1 ? (rng() < 0.1 ? 2 : 1) : rng() < 0.2 ? 1 : 0,
      alpha: 0.42 + shade * 0.052 + rng() * 0.04,
      vein: zone === 2 ? 1 : 0, shimmer: 0.28 + rng() * 0.35,
      delay: 0, span: 0.5,
      sway: 0.16 + Math.pow(u, 1.2) * 1.15,
      rot: (rng() - 0.5) * 0.26, rotAmount: 0.3,
      length,
      ramp: 'green',
    });
  };

  for (let iu = 0; iu < nu; iu++) {
    const uBase = 0.03 + (iu / Math.max(1, nu - 1)) * 0.94;
    for (let ix = 0; ix < nv; ix++) {
      if (iu > 1 && rng() < 0.04) continue;
      const u = clamp(uBase + (rng() - 0.5) * jitterU, 0.02, 0.985);
      const xBase = -1 + (ix / (nv - 1)) * 2;
      let x;
      let zone = 0;
      if (ix === 0 || ix === nv - 1) {
        zone = 1;
        x = ix === 0 ? -1 : 1;
      } else {
        x = clamp(xBase + (rng() - 0.5) * jitterX, -0.95, 0.95);
        if (ix === centerRow) zone = 2;
      }
      pushLeaf(u, x, zone);
    }
  }

  /* A few side veins branching from the midrib. */
  const veinCount = Math.max(2, Math.round(nu * 0.22));
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < veinCount; i++) {
      const u = 0.14 + (i / veinCount) * 0.68;
      pushLeaf(u, side * (0.22 + u * 0.45), 2);
    }
  }
  return samples;
}

export const petalBaseWidth = PETAL_BASE_WIDTH;
