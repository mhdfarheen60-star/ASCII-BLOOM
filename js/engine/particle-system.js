/* ==========================================================================
   particle-system.js
   The living bouquet. Samples flower surfaces, stems, leaves, buds, ribbon,
   pollen and dust into individual glyph particles, then animates bloom,
   wind, shimmer and scatter physics.
   ========================================================================== */

import {
  FLOWER_PRESETS, LEAF_SPECS, BUD_SPECS, RIBBON, QUALITY_LEVELS,
} from '../flowers/flower-presets.js';
import {
  createFlowerGeometry, createBudGeometry, createLeafGeometry,
} from '../flowers/flower-geometry.js';
import {
  clamp, smoothstep, easeOutCubic, fastSin, TAU, mulberry32, DEG,
} from '../engine/math-utils.js';

const WORLD_CY = 552;
const WIND_DIR = { x: 0.94, y: 0.14, z: 0.31 };
{
  const l = Math.hypot(WIND_DIR.x, WIND_DIR.y, WIND_DIR.z);
  WIND_DIR.x /= l; WIND_DIR.y /= l; WIND_DIR.z /= l;
}

export class ParticleSystem {
  constructor({ theme, qualityId = 'high', wind, bloom, lighting }) {
    this.theme = theme;
    this.qualityId = qualityId;
    this.quality = QUALITY_LEVELS[qualityId] || QUALITY_LEVELS.high;
    this.wind = wind;
    this.bloom = bloom;
    this.lighting = lighting;

    this.particles = [];
    this.flowers = [];
    this.pollenCount = 0;
    this.ambientCount = 0;
    this.atmosphere = true;
    this.time = 0;
    this.scatterActive = false;
    this.scatterEnergy = 0;
    this.reduced = false;
    this.ready = false;

    this.rebuild();
  }

  setQuality(id) {
    if (!QUALITY_LEVELS[id] || id === this.qualityId) return;
    this.qualityId = id;
    this.quality = QUALITY_LEVELS[id];
    this.rebuild();
  }

  setTheme(theme) {
    this.theme = theme;
    this.lighting.setTheme(theme);
    for (let i = 0; i < this.particles.length; i++) {
      this.applyColor(this.particles[i]);
    }
  }

  setAtmosphere(on) {
    this.atmosphere = !!on;
  }

  setReducedMotion(on) {
    this.reduced = !!on;
  }

  /* -------------------------------------------------------------- build -- */

  rebuild() {
    this.particles = [];
    this.flowers = [];
    this.pollenCount = 0;
    this.ambientCount = 0;
    this.scatterActive = false;
    this.wind.nodes.length = 0;

    const rng = mulberry32(0x51a7c3d1);
    const density = this.quality.density;

    for (let i = 0; i < FLOWER_PRESETS.length; i++) {
      const preset = FLOWER_PRESETS[i];
      const flower = {
        preset,
        index: i,
        cosR: Math.cos(preset.roll),
        sinR: Math.sin(preset.roll),
        cosX: Math.cos(preset.tiltX),
        sinX: Math.sin(preset.tiltX),
        cosY: Math.cos(preset.tiltY),
        sinY: Math.sin(preset.tiltY),
        swayNode: this.wind.addNode(preset.seed * 0.73, {
          gain: 0.42, stiffness: 7.5, damping: 2.35,
        }),
        petalNodes: [],
      };
      for (let k = 0; k < 6; k++) {
        flower.petalNodes.push(this.wind.addNode(preset.seed + k * 1.37, {
          gain: 0.55 + (k % 2) * 0.08, stiffness: 12.5, damping: 2.9,
        }));
      }
      flower.stem = this.makeStemCurve(preset, rng);
      this.flowers.push(flower);
    }

    this.buildFlowers(rng, density);
    this.buildStems(rng, density);
    this.buildLeaves(rng, density);
    this.buildBuds(rng, density);
    this.buildRibbon(rng, density);
    this.buildPollen(rng, density);
    this.buildAmbient(rng, density);

    this.ready = true;
  }

  makeStemCurve(preset, rng) {
    const endX = preset.x + (rng() - 0.5) * 16;
    const endY = preset.y - preset.radius * 0.31;
    const endZ = preset.z - preset.radius * 0.24;
    const startX = preset.x * 0.055 + (rng() - 0.5) * 26;
    const startY = 52 + rng() * 26;
    const startZ = (rng() - 0.5) * 26;
    const dx = endX - startX;
    const dy = endY - startY;
    const lean = Math.sign(preset.x || 1) * (28 + rng() * 30);

    return {
      p0: { x: startX, y: startY, z: startZ },
      p1: {
        x: startX + dx * 0.09 + lean,
        y: startY + dy * 0.36,
        z: startZ + (endZ - startZ) * 0.24,
      },
      p2: {
        x: endX - dx * 0.2 + lean * 0.38,
        y: endY - dy * 0.28,
        z: endZ - preset.radius * 0.05,
      },
      p3: { x: endX, y: endY, z: endZ },
    };
  }

  /* ---------------------------------------------------------- transform -- */

  localToWorld(flower, lx, ly, lz, out) {
    const x1 = lx * flower.cosR - ly * flower.sinR;
    const y1 = lx * flower.sinR + ly * flower.cosR;
    const y2 = y1 * flower.cosX - lz * flower.sinX;
    const z2 = y1 * flower.sinX + lz * flower.cosX;
    out.x = flower.preset.x + x1 * flower.cosY + z2 * flower.sinY;
    out.y = flower.preset.y + y2;
    out.z = flower.preset.z - x1 * flower.sinY + z2 * flower.cosY;
    return out;
  }

  normalToWorld(flower, nx, ny, nz, out) {
    const x1 = nx * flower.cosR - ny * flower.sinR;
    const y1 = nx * flower.sinR + ny * flower.cosR;
    const y2 = y1 * flower.cosX - nz * flower.sinX;
    const z2 = y1 * flower.sinX + nz * flower.cosX;
    out.x = x1 * flower.cosY + z2 * flower.sinY;
    out.y = y2;
    out.z = -x1 * flower.sinY + z2 * flower.cosY;
    return out;
  }

  /* -------------------------------------------------------------- colour -- */

  getRamp(p) {
    const t = this.theme;
    switch (p.ramp) {
      case 'green': return t.green;
      case 'stem': return t.stem;
      case 'gold': return t.gold;
      case 'pollen': return t.pollen;
      case 'pistil': return t.pistil;
      case 'filament': return t.filament;
      case 'atmosphere': return t.atmosphere;
      default: return t.flower[p.role] || t.flower.scarlet;
    }
  }

  applyColor(p) {
    const ramp = this.getRamp(p);
    const s = clamp(p.shade, 0, 7);
    const i0 = s | 0;
    const i1 = i0 >= 7 ? 7 : i0 + 1;
    const f = s - i0;
    const a = ramp[i0].rgb;
    const b = ramp[i1].rgb;
    p.r = a[0] + (b[0] - a[0]) * f;
    p.g = a[1] + (b[1] - a[1]) * f;
    p.b = a[2] + (b[2] - a[2]) * f;
  }

  /* ----------------------------------------------------------- particles -- */

  add(p) {
    this.applyColor(p);
    this.particles.push(p);
    return p;
  }

  buildFlowers(rng, density) {
    const nrm = { x: 0, y: 0, z: 0 };
    const open = { x: 0, y: 0, z: 0 };
    const bud = { x: 0, y: 0, z: 0 };
    const arc = { x: 0, y: 0, z: 0 };

    for (let fi = 0; fi < this.flowers.length; fi++) {
      const flower = this.flowers[fi];
      const preset = flower.preset;
      const geo = createFlowerGeometry(preset, this.theme, density, rng);
      const R = preset.radius;

      for (let s = 0; s < geo.samples.length; s++) {
        const sample = geo.samples[s];
        const type = sample.type;

        this.localToWorld(flower, sample.lx, sample.ly, sample.lz, open);
        this.normalToWorld(flower, sample.nx, sample.ny, sample.nz, nrm);

        const isPetal = type === 'petal';
        const budScale = isPetal ? 0.135 : 0.21;
        const budLift = isPetal ? sample.length * 0.1 : R * 0.04;
        this.localToWorld(
          flower,
          sample.lx * budScale + (rng() - 0.5) * R * 0.018,
          sample.ly * budScale + budLift + (rng() - 0.5) * R * 0.018,
          sample.lz * budScale + (rng() - 0.5) * R * 0.018,
          bud
        );

        const typeRamp = type === 'anther' ? 'gold'
          : type === 'filament' ? 'filament'
            : (type === 'pistil' || type === 'stigma') ? 'pistil'
              : (sample.ramp === 'green' ? 'green' : 'flower');

        const rampKey = sample.ramp === 'flower' || typeRamp === 'flower'
          ? 'flower' : typeRamp;

        const occlusion = (isPetal ? (1 - sample.u) * 0.18 : 0.26) +
          (type === 'throat' ? 0.16 : 0);
        let shade = this.lighting.sample(
          sample.shade - 0.85,
          nrm.x, nrm.y, nrm.z,
          open.y - WORLD_CY,
          occlusion,
          sample.zone === 1,
          sample.zone === 2
        );
        shade = clamp(shade, 0, 7);

        const delay = preset.bloomDelay + sample.delay;
        const span = Math.max(0.28, sample.span);

        const p = {
          kind: 0,
          hx: open.x, hy: open.y, hz: open.z,
          bx: bud.x, by: bud.y, bz: bud.z,
          ax: (rng() - 0.5) * R * 0.13,
          ay: (rng() - 0.5) * R * 0.13,
          az: (rng() - 0.5) * R * 0.09,
          x: open.x, y: open.y, z: open.z,
          delay, span,
          gs: 0, ge: 1, reveal: 0,
          ramp: rampKey,
          role: preset.role,
          shade,
          charIdx: sample.charIdx,
          sizeIdx: sample.size,
          baseAlpha: sample.alpha,
          alpha: 0,
          a: 0,
          rot: sample.rot,
          rotAmt: sample.rotAmount,
          phase: rng() * TAU,
          shim: sample.shimmer,
          vein: sample.vein,
          n1: isPetal ? flower.petalNodes[sample.petal] : -1,
          n2: flower.swayNode,
          fx: nrm.x, fy: nrm.y, fz: nrm.z,
          famp: isPetal ? 5.5 + Math.pow(sample.u, 1.2) * 15 : 0,
          sx: WIND_DIR.x, sy: WIND_DIR.y, sz: WIND_DIR.z,
          samp: 4 + Math.min(8, open.y / 160),
          ox: 0, oy: 0, oz: 0,
          vx: 0, vy: 0, vz: 0,
          sc: 1,
          r: 0, g: 0, b: 0,
          pollenBoost: 0,
        };
        this.add(p);
      }

      /* Free pollen caught in the anthers of this flower. */
      const pollenPerFlower = Math.round(10 * density * this.quality.pollen);
      for (let i = 0; i < pollenPerFlower; i++) {
        const a = rng() * TAU;
        const rr = R * (0.52 + Math.pow(rng(), 0.7) * 0.62);
        const ox = Math.cos(a) * rr;
        const oy = Math.sin(a) * rr * 0.7 + R * 0.24;
        const oz = R * (-0.18 + rng() * 0.36);
        this.localToWorld(flower, ox, oy, oz, open);
        const pp = this.addPollenParticle(open.x, open.y, open.z, rng);
        pp.baseAlpha *= 0.55;
        pp.sizeIdx = 0;
      }
    }
  }

  /* -------------------------------------------------------------- stems -- */

  bezierPoint(curve, t, out) {
    const mt = 1 - t;
    const a = mt * mt * mt;
    const b = 3 * mt * mt * t;
    const c = 3 * mt * t * t;
    const d = t * t * t;
    out.x = a * curve.p0.x + b * curve.p1.x + c * curve.p2.x + d * curve.p3.x;
    out.y = a * curve.p0.y + b * curve.p1.y + c * curve.p2.y + d * curve.p3.y;
    out.z = a * curve.p0.z + b * curve.p1.z + c * curve.p2.z + d * curve.p3.z;
    return out;
  }

  bezierTangent(curve, t, out) {
    const mt = 1 - t;
    const a = 3 * mt * mt;
    const b = 6 * mt * t;
    const c = 3 * t * t;
    out.x = a * (curve.p1.x - curve.p0.x) + b * (curve.p2.x - curve.p1.x) + c * (curve.p3.x - curve.p2.x);
    out.y = a * (curve.p1.y - curve.p0.y) + b * (curve.p2.y - curve.p1.y) + c * (curve.p3.y - curve.p2.y);
    out.z = a * (curve.p1.z - curve.p0.z) + b * (curve.p2.z - curve.p1.z) + c * (curve.p3.z - curve.p2.z);
    return out;
  }

  buildStems(rng, density) {
    const P = { x: 0, y: 0, z: 0 };
    const T = { x: 0, y: 0, z: 0 };
    const nrm = { x: 0, y: 0, z: 0 };

    for (let fi = 0; fi < this.flowers.length; fi++) {
      const flower = this.flowers[fi];
      const preset = flower.preset;
      const curve = flower.stem;
      const count = Math.max(80, Math.round(440 * density));
      const start = this.bezierPoint(curve, 0.02, { x: 0, y: 0, z: 0 });

      for (let i = 0; i < count; i++) {
        const t = 0.015 + (i + rng() * 0.92) / count;
        this.bezierPoint(curve, t, P);
        this.bezierTangent(curve, t, T);

        const len = Math.hypot(T.x, T.y, T.z) || 1;
        const ux = T.x / len;
        const uy = T.y / len;
        const uz = T.z / len;
        /* Two perpendicular vectors around the stem. */
        let ax = -uy;
        let ay = ux;
        let az = 0;
        let al = Math.hypot(ax, ay, az) || 1;
        ax /= al; ay /= al; az /= al;
        let bx = uy * az - uz * ay;
        let by = uz * ax - ux * az;
        let bz = ux * ay - uy * ax;
        const bl = Math.hypot(bx, by, bz) || 1;
        bx /= bl; by /= bl; bz /= bl;

        const a = rng() * TAU;
        const thick = (4.2 + rng() * 4.8) * (0.78 + (1 - t) * 0.5);
        const ox = Math.cos(a) * thick;
        const oy = Math.sin(a) * thick;
        const x = P.x + ax * ox + bx * oy;
        const y = P.y + ay * ox + by * oy;
        const z = P.z + az * ox + bz * oy + (rng() - 0.5) * 2.5;

        const nx = ax * Math.cos(a) + bx * Math.sin(a);
        const ny = ay * Math.cos(a) + by * Math.sin(a);
        const nz = az * Math.cos(a) + bz * Math.sin(a);
        const facing = nx * 0.44 + ny * 0.66 + nz * 0.6;

        let shade = this.lighting.sample(
          1.8 + t * 1.25 - smoothstep(0.68, 0.95, t) * 1.5 + facing * 0.55,
          nx, ny, nz, y - WORLD_CY, 0.22 + (1 - t) * 0.15, false, false
        );
        shade = clamp(shade, 0, 7);

        const topFade = 1 - smoothstep(0.8, 0.97, t) * 0.7;

        const p = {
          kind: 1,
          hx: x, hy: y, hz: z,
          bx: start.x, by: start.y, bz: start.z,
          ax: 0, ay: 0, az: 0,
          x, y, z,
          delay: 0, span: 1,
          gs: 0.4, ge: 2.9, reveal: t,
          ramp: 'stem', role: preset.role,
          shade,
          charIdx: clamp(Math.round((shade / 7) * 7 + 0.7 + (rng() - 0.5)), 0, 9),
          sizeIdx: rng() < 0.5 ? 0 : 1,
          baseAlpha: (0.42 + rng() * 0.26) * topFade,
          alpha: 0, a: 0,
          rot: (rng() - 0.5) * 0.3,
          rotAmt: 0.25,
          phase: rng() * TAU,
          shim: 0.25 + rng() * 0.35,
          vein: 0,
          n1: -1,
          n2: flower.swayNode,
          fx: 0, fy: 0, fz: 0, famp: 0,
          sx: WIND_DIR.x, sy: WIND_DIR.y, sz: WIND_DIR.z,
          samp: 3 + t * 10,
          ox: 0, oy: 0, oz: 0,
          vx: 0, vy: 0, vz: 0,
          sc: 1,
          r: 0, g: 0, b: 0,
          pollenBoost: 0,
        };
        this.add(p);
      }
    }
  }

  /* -------------------------------------------------------------- leaves -- */

  buildLeaves(rng, density) {
    const P = { x: 0, y: 0, z: 0 };
    const P2 = { x: 0, y: 0, z: 0 };

    for (let li = 0; li < LEAF_SPECS.length; li++) {
      const spec = LEAF_SPECS[li];
      const flower = this.flowers[spec.f];
      this.bezierPoint(flower.stem, spec.t, P);

      const angle = spec.angle * DEG;
      const dirX = Math.cos(angle);
      const dirY = Math.sin(angle);
      const dirZ = 0.12;
      const dl = Math.hypot(dirX, dirY, dirZ);
      const dx = dirX / dl, dy = dirY / dl, dz = dirZ / dl;
      const sx = -Math.sin(angle);
      const sy = Math.cos(angle);
      const sz = 0.0;

      let nx = dy * sz - dz * sy;
      let ny = dz * sx - dx * sz;
      let nz = dx * sy - dy * sx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;

      const baseX = P.x + dx * 10;
      const baseY = P.y + dy * 10;
      const baseZ = P.z + dz * 10 + 8;
      const node = this.wind.addNode(spec.seed * 1.7, {
        gain: 0.62, stiffness: 8.5, damping: 2.55, drift: 0.15,
      });

      const samples = createLeafGeometry(this.theme, density, rng, {
        length: spec.length,
        width: spec.width,
        curl: spec.curl,
      });
      const gs = 1.15 + li * 0.055;
      const ge = gs + 1.15;

      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        const wx = baseX + dx * s.ly + sx * s.lx + nx * s.lz;
        const wy = baseY + dy * s.ly + sy * s.lx + ny * s.lz;
        const wz = baseZ + dz * s.ly + sz * s.lx + nz * s.lz;

        const wnx = dx * s.ny + sx * s.nx + nx * s.nz;
        const wny = dy * s.ny + sy * s.nx + ny * s.nz;
        const wnz = dz * s.ny + sz * s.nx + nz * s.nz;

        let shade = this.lighting.sample(
          s.shade - 0.75,
          wnx, wny, wnz,
          wy - WORLD_CY,
          0.18 + (1 - s.u) * 0.1,
          s.zone === 1, s.zone === 2
        );
        shade = clamp(shade, 0, 7);

        const p = {
          kind: 1,
          hx: wx, hy: wy, hz: wz,
          bx: P.x, by: P.y, bz: P.z,
          ax: 0, ay: 0, az: 0,
          x: wx, y: wy, z: wz,
          delay: 0, span: 0.5,
          gs, ge, reveal: s.u,
          ramp: 'green', role: flower.preset.role,
          shade,
          charIdx: s.charIdx,
          sizeIdx: s.size,
          baseAlpha: s.alpha,
          alpha: 0, a: 0,
          rot: s.rot,
          rotAmt: s.rotAmount,
          phase: rng() * TAU,
          shim: s.shimmer,
          vein: s.vein,
          n1: node,
          n2: flower.swayNode,
          fx: wnx, fy: wny, fz: wnz,
          famp: 3 + Math.pow(s.u, 1.2) * 12,
          sx: dx, sy: dy, sz: dz,
          samp: 2 + s.u * 5,
          ox: 0, oy: 0, oz: 0,
          vx: 0, vy: 0, vz: 0,
          sc: 1,
          r: 0, g: 0, b: 0,
          pollenBoost: 0,
        };
        this.add(p);
      }
    }
  }

  /* ---------------------------------------------------------------- buds -- */

  buildBuds(rng, density) {
    const P = { x: 0, y: 0, z: 0 };
    const T = { x: 0, y: 0, z: 0 };
    const P2 = { x: 0, y: 0, z: 0 };

    for (let bi = 0; bi < BUD_SPECS.length; bi++) {
      const spec = BUD_SPECS[bi];
      const flower = this.flowers[spec.f];
      this.bezierPoint(flower.stem, spec.t, P);

      const axisY = { x: 0, y: 0, z: 0 };
      this.bezierTangent(flower.stem, spec.t, T);
      const tl = Math.hypot(T.x, T.y, T.z) || 1;
      axisY.x = T.x / tl + Math.sin(spec.angle) * 0.4;
      axisY.y = T.y / tl;
      axisY.z = T.z / tl + Math.cos(spec.angle) * 0.25;
      const yl = Math.hypot(axisY.x, axisY.y, axisY.z) || 1;
      axisY.x /= yl; axisY.y /= yl; axisY.z /= yl;

      let axisX = { x: -axisY.y, y: axisY.x, z: 0 };
      const xl = Math.hypot(axisX.x, axisX.y, axisX.z) || 1;
      axisX.x /= xl; axisX.y /= xl; axisX.z /= xl;
      const axisZ = {
        x: axisY.y * axisX.z - axisY.z * axisX.y,
        y: axisY.z * axisX.x - axisY.x * axisX.z,
        z: axisY.x * axisX.y - axisY.y * axisX.x,
      };

      const node = this.wind.addNode(spec.seed, {
        gain: 0.5, stiffness: 9, damping: 2.6,
      });
      const samples = createBudGeometry(this.theme, density, rng);
      const gs = 1.55 + bi * 0.22;
      const ge = gs + 1.45;

      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        const wx = P.x + axisX.x * s.lx + axisY.x * s.ly + axisZ.x * s.lz;
        const wy = P.y + axisX.y * s.lx + axisY.y * s.ly + axisZ.y * s.lz;
        const wz = P.z + axisX.z * s.lx + axisY.z * s.ly + axisZ.z * s.lz;

        const wnx = axisX.x * s.nx + axisY.x * s.ny + axisZ.x * s.nz;
        const wny = axisX.y * s.nx + axisY.y * s.ny + axisZ.y * s.nz;
        const wnz = axisX.z * s.nx + axisY.z * s.ny + axisZ.z * s.nz;

        let shade = this.lighting.sample(
          s.shade - 0.8, wnx, wny, wnz, wy - WORLD_CY, 0.16, false, false
        );
        shade = clamp(shade, 0, 7);

        const p = {
          kind: 1,
          hx: wx, hy: wy, hz: wz,
          bx: P.x, by: P.y, bz: P.z,
          ax: 0, ay: 0, az: 0,
          x: wx, y: wy, z: wz,
          delay: 0, span: 0.5,
          gs, ge, reveal: s.u,
          ramp: s.ramp === 'flower' ? 'flower' : 'green',
          role: flower.preset.role,
          shade,
          charIdx: s.charIdx,
          sizeIdx: s.size,
          baseAlpha: s.alpha,
          alpha: 0, a: 0,
          rot: s.rot,
          rotAmt: s.rotAmount,
          phase: rng() * TAU,
          shim: s.shimmer,
          vein: 0,
          n1: node,
          n2: flower.swayNode,
          fx: wnx, fy: wny, fz: wnz,
          famp: 1.5 + s.u * 4,
          sx: axisX.x, sy: axisX.y, sz: axisX.z,
          samp: 1.5 + s.u * 3,
          ox: 0, oy: 0, oz: 0,
          vx: 0, vy: 0, vz: 0,
          sc: 1,
          r: 0, g: 0, b: 0,
          pollenBoost: 0,
        };
        this.add(p);
      }
    }
  }

  /* -------------------------------------------------------------- ribbon -- */

  buildRibbon(rng, density) {
    const node = this.wind.addNode(8.31, {
      gain: 0.5, stiffness: 8.6, damping: 2.6,
    });
    const bandNode = this.wind.addNode(11.7, {
      gain: 0.24, stiffness: 12, damping: 2.9,
    });
    const gold = 'gold';

    const make = (x, y, z, nx, ny, nz, base, edge, reveal, gs, ge, nodeId) => {
      let shade = this.lighting.sample(base, nx, ny, nz, y - WORLD_CY, 0.1, edge, false);
      shade = clamp(shade, 0, 7);
      const p = {
        kind: 1,
        hx: x, hy: y, hz: z,
        bx: 0, by: RIBBON.y - 60, bz: 0,
        ax: 0, ay: 0, az: 0,
        x, y, z,
        delay: 0, span: 1,
        gs, ge, reveal,
        ramp: gold, role: 'gold',
        shade,
        charIdx: clamp(Math.round((shade / 7) * 8 + 0.7 + (rng() - 0.5) * 1.1), 0, 9),
        sizeIdx: rng() < 0.22 ? 2 : rng() < 0.5 ? 1 : 0,
        baseAlpha: 0.5 + rng() * 0.42,
        alpha: 0, a: 0,
        rot: (rng() - 0.5) * 0.45,
        rotAmt: 0.4,
        phase: rng() * TAU,
        shim: 0.4 + rng() * 0.55,
        vein: 0,
        n1: -1,
        n2: nodeId,
        fx: 0, fy: 0, fz: 0,
        famp: 3.5 + rng() * 5,
        sx: WIND_DIR.x, sy: WIND_DIR.y, sz: WIND_DIR.z,
        samp: 2 + rng() * 5,
        ox: 0, oy: 0, oz: 0,
        vx: 0, vy: 0, vz: 0,
        sc: 1,
        r: 0, g: 0, b: 0,
        pollenBoost: 0,
      };
      this.add(p);
    };

    /* The wrap that binds the stems. */
    const bandCount = Math.max(140, Math.round(420 * density));
    for (let i = 0; i < bandCount; i++) {
      const a = rng() * TAU;
      const radius = RIBBON.radius * (0.97 + rng() * 0.06);
      const x = Math.cos(a) * radius;
      const y = RIBBON.y + (rng() - 0.5) * RIBBON.bandHeight;
      const z = Math.sin(a) * radius * 0.46 + 12;
      const nx = Math.cos(a);
      const nz = Math.sin(a) * 0.6;
      const nl = Math.hypot(nx, 0, nz) || 1;
      const edge = Math.abs(y - RIBBON.y) > RIBBON.bandHeight * 0.36;
      const facing = 0.5 + 0.5 * Math.max(0, nz / (nl || 1));
      make(x, y, z, nx / nl, 0, nz / nl,
        2.6 + facing * 2.0 + (rng() - 0.5) * 0.9, edge,
        rng(), 2.3, 3.6, bandNode);
    }

    /* The knot at the centre of the bow. */
    const knotCount = Math.max(90, Math.round(240 * density));
    for (let i = 0; i < knotCount; i++) {
      const a = rng() * TAU;
      const rr = Math.pow(rng(), 0.55);
      const x = Math.cos(a) * rr * 24;
      const y = RIBBON.y + 18 + Math.sin(a) * rr * 19;
      const z = RIBBON.knotZ + (rng() - 0.5) * 20;
      const nx = Math.cos(a) * 0.7;
      const ny = Math.sin(a) * 0.7;
      const nz = 0.7;
      make(x, y, z, nx, ny, nz,
        3.6 + rng() * 2.4, rng() < 0.3, rng(), 2.35, 3.5, node);
    }

    /* Two loops, each a tilted ribbon ring. */
    const loopCount = Math.max(110, Math.round(330 * density));
    for (let l = 0; l < RIBBON.loops.length; l++) {
      const loop = RIBBON.loops[l];
      const ct = Math.cos(loop.tilt);
      const st = Math.sin(loop.tilt);
      for (let i = 0; i < loopCount; i++) {
        const a = rng() * TAU;
        const w = (rng() - 0.5) * 20;
        let ex = Math.cos(a) * loop.rx;
        let ey = Math.sin(a) * loop.ry;
        const ex2 = ex * ct - ey * st;
        const ey2 = ex * st + ey * ct;
        const x = loop.x + ex2 + w * 0.18 * Math.cos(a);
        const y = loop.y + ey2;
        const z = loop.z + w + Math.sin(a * 2 + loop.side) * 4;
        const nx = 0;
        const ny = 0;
        const nz = 1;
        const edge = Math.abs(w) > 8;
        make(x, y, z, nx, ny, nz,
          3.0 + (0.5 + 0.5 * Math.sin(a + loop.side)) * 2.2 + (rng() - 0.5) * 0.7,
          edge, rng(), 2.4, 3.7, node);
      }
    }

    /* Two tails falling from the knot. */
    const tailCount = Math.max(120, Math.round(360 * density));
    for (let ti = 0; ti < RIBBON.tails.length; ti++) {
      const tail = RIBBON.tails[ti];
      for (let i = 0; i < tailCount; i++) {
        const t = Math.pow(rng(), 0.85) * 0.98;
        const mt = 1 - t;
        const x = mt * mt * tail.startX + 2 * mt * t * tail.curveX + t * t * tail.endX;
        const y = mt * mt * tail.startY + 2 * mt * t * tail.curveY + t * t * tail.endY;
        const z = mt * mt * tail.startZ + 2 * mt * t * tail.curveZ + t * t * tail.endZ;
        const tx = 2 * mt * (tail.curveX - tail.startX) + 2 * t * (tail.endX - tail.curveX);
        const ty = 2 * mt * (tail.curveY - tail.startY) + 2 * t * (tail.endY - tail.curveY);
        const tl = Math.hypot(tx, ty) || 1;
        const px = -ty / tl;
        const py = tx / tl;
        const w = (rng() - 0.5) * 15 * (1 - t * 0.18);
        const wx = x + px * w;
        const wy = y + py * w;
        const wz = z + Math.sin(t * 7 + ti * 2) * 5 + w * 0.25;
        const edge = Math.abs(w) > 5.4;
        make(wx, wy, wz, 0, 0, 1,
          2.9 + (1 - t) * 1.6 + (0.5 + 0.5 * Math.sin(t * 12 + ti)) * 0.9 + (rng() - 0.5) * 0.6,
          edge, t, 2.5, 3.9, node);
      }
    }
  }

  /* -------------------------------------------------------------- pollen -- */

  addPollenParticle(x, y, z, rng) {
    const shade = 3.0 + rng() * 2.4;
    const p = {
      kind: 3,
      hx: x, hy: y, hz: z,
      bx: x, by: y, bz: z,
      ax: 0, ay: 0, az: 0,
      x, y, z,
      delay: 4.0 + rng() * 1.9,
      span: 1,
      gs: 0, ge: 1, reveal: 0,
      ramp: 'pollen', role: 'gold',
      shade,
      charIdx: clamp(Math.round((shade / 7) * 8 + 0.9), 0, 9),
      sizeIdx: rng() < 0.25 ? 2 : 1,
      baseAlpha: 0.3 + rng() * 0.38,
      alpha: 0, a: 0,
      rot: (rng() - 0.5) * 0.8,
      rotAmt: 0.15,
      phase: rng() * TAU,
      shim: 0.65 + rng() * 0.35,
      vein: 0,
      n1: -1, n2: -1,
      fx: 0, fy: 1, fz: 0,
      famp: 0,
      sx: 0, sy: 1, sz: 0,
      samp: 0,
      ox: 0, oy: 0, oz: 0,
      vx: 0, vy: 0, vz: 0,
      sc: 1,
      r: 0, g: 0, b: 0,
      pollenBoost: 1,
      driftSeed: rng() * TAU,
      driftAmp: 7 + rng() * 26,
      rise: 6 + rng() * 20,
    };
    this.applyColor(p);
    this.particles.push(p);
    this.pollenCount++;
    return p;
  }

  buildPollen(rng, density) {
    /* A little loose pollen already suspended near the bouquet. */
    const extra = Math.round(200 * density * this.quality.pollen);
    for (let i = 0; i < extra; i++) {
      const x = (rng() - 0.5) * 1040;
      const y = 360 + rng() * 600;
      const z = (rng() - 0.5) * 330;
      this.addPollenParticle(x, y, z, rng);
    }
  }

  /* ----------------------------------------------------------- atmosphere -- */

  buildAmbient(rng, density) {
    const count = Math.max(120, Math.round(620 * density * this.quality.ambient));
    for (let i = 0; i < count; i++) {
      const x = (rng() - 0.5) * 2100;
      const y = 60 + rng() * 1080;
      const z = (rng() - 0.5) * 900;
      const shade = 1.4 + rng() * 3.4;
      const p = {
        kind: 2,
        hx: x, hy: y, hz: z,
        bx: x, by: y, bz: z,
        ax: 0, ay: 0, az: 0,
        x, y, z,
        delay: 0, span: 1,
        gs: 0, ge: 1, reveal: 0,
        ramp: 'atmosphere', role: 'gold',
        shade,
        charIdx: clamp(Math.round((shade / 7) * 8 + 0.4), 0, 9),
        sizeIdx: rng() < 0.16 ? 1 : 0,
        baseAlpha: 0.12 + rng() * 0.34,
        alpha: 0, a: 0,
        rot: (rng() - 0.5) * 1.2,
        rotAmt: 0.2,
        phase: rng() * TAU,
        shim: 0.3 + rng() * 0.6,
        vein: 0,
        n1: -1, n2: -1,
        fx: 0, fy: 0, fz: 0,
        famp: 0, sx: 0, sy: 0, sz: 0, samp: 0,
        ox: 0, oy: 0, oz: 0,
        vx: 0, vy: 0, vz: 0,
        sc: 1,
        r: 0, g: 0, b: 0,
        pollenBoost: 0,
        driftSeed: rng() * TAU,
        driftAmp: 18 + rng() * 60,
        rise: 0.5 + rng() * 2.2,
      };
      this.applyColor(p);
      this.particles.push(p);
      this.ambientCount++;
    }
  }

  /* -------------------------------------------------------------- physics -- */

  scatter(strength = 1) {
    this.scatterActive = true;
    this.scatterEnergy = 1;
    const cx = 0;
    const cy = WORLD_CY;
    const cz = 0;
    const impulse = 320 + 780 * clamp(strength, 0.25, 1.6);

    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (p.kind === 2) continue;
      const dx = p.hx - cx;
      const dy = p.hy - cy;
      const dz = p.hz - cz;
      const d = Math.hypot(dx, dy, dz) || 1;
      const f = impulse * (0.42 + Math.random() * 0.75) * (p.kind === 3 ? 0.25 : 1);
      p.vx += (dx / d) * f + (Math.random() - 0.5) * f * 0.85;
      p.vy += (dy / d) * f + (Math.random() - 0.5) * f * 0.85;
      p.vz += (dz / d) * f * 0.8 + (Math.random() - 0.5) * f * 0.8;
      p.sc = 0.65 + Math.random() * 0.7;
    }
    if (this.wind) this.wind.kick(2.4);
  }

  reform() {
    this.scatterActive = false;
    this.scatterEnergy = 0;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      p.vx *= 0.25;
      p.vy *= 0.25;
      p.vz *= 0.25;
    }
  }

  get activeParticles() {
    return this.particles.length;
  }

  /* --------------------------------------------------------------- update -- */

  update(dt, time) {
    this.time = time;
    const bt = this.bloom.time;
    const nodes = this.wind.nodes;
    const atm = this.atmosphere ? 1 : 0;
    const reduce = this.reduced ? 0.45 : 1;
    const veinGlow = this.bloom.veinGlow();
    const pollenRise = this.bloom.pollenRise();
    const energy = this.scatterEnergy;
    const spring = 5.2;
    const drag = 1.65;

    if (this.scatterActive) {
      this.scatterEnergy = Math.max(0, energy - dt * 0.32);
      if (this.scatterEnergy <= 0.001) this.scatterActive = false;
    }

    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];

      /* Scatter spring — always settling, so reform is continuous. */
      if (p.ox !== 0 || p.oy !== 0 || p.oz !== 0 ||
          p.vx !== 0 || p.vy !== 0 || p.vz !== 0) {
        p.vx += (-p.ox * spring - p.vx * drag) * dt;
        p.vy += (-p.oy * spring - p.vy * drag) * dt;
        p.vz += (-p.oz * spring - p.vz * drag) * dt;
        p.ox += p.vx * dt;
        p.oy += p.vy * dt;
        p.oz += p.vz * dt;
      }

      /* Wind: flex along the surface normal plus a directional sway. */
      let wx = 0;
      let wy = 0;
      let wz = 0;
      if (p.n1 >= 0) {
        const n = nodes[p.n1];
        if (n) {
          const f = n.x * reduce;
          const a = 1.2 + p.famp * 0.06;
          wx += p.fx * f * a;
          wy += p.fy * f * a;
          wz += p.fz * f * a;
        }
      }
      if (p.n2 >= 0) {
        const n = nodes[p.n2];
        if (n) {
          const s = n.x * reduce;
          const a = p.samp * 0.4;
          wx += p.sx * s * a;
          wy += p.sy * s * a;
          wz += p.sz * s * a;
        }
      }

      const shimmer = 1 + Math.sin(time * 1.7 + p.phase) * 0.1 * p.shim * (1 - energy * 0.5);
      let alpha = 0;

      if (p.kind === 0) {
        /* Bloom particle: compressed bud → open flower. */
        let raw = (bt - p.delay) / p.span;
        raw = raw < 0 ? 0 : raw > 1 ? 1 : raw;
        const open = raw * raw * (3 - 2 * raw);
        p.a = open;
        const appear = clamp((bt - 1.35) / 1.5, 0, 1);
        const e = open * open * (3 - 2 * open);
        const jitter = 0.35 + 0.65 * open;
        p.x = p.bx + (p.hx - p.bx) * e + p.ax * jitter + wx * open + p.ox;
        p.y = p.by + (p.hy - p.by) * e + p.ay * jitter + wy * open + p.oy;
        p.z = p.bz + (p.hz - p.bz) * e + p.az * jitter + wz * open + p.oz;
        alpha = p.baseAlpha * appear * (0.15 + 0.85 * open) * shimmer;
        if (p.vein) alpha += veinGlow * 0.24 * open;
        if (open > 0.55) alpha += Math.sin(time * 2.1 + p.phase) * 0.02;
      } else if (p.kind === 1) {
        /* Growth particle: stems, leaves, buds, ribbon. */
        const g = clamp((bt - p.gs) / (p.ge - p.gs), 0, 1);
        const grow = clamp((g - p.reveal * 0.94) / 0.16, 0, 1);
        p.x = p.hx + wx + p.ox;
        p.y = p.hy + wy + p.oy;
        p.z = p.hz + wz + p.oz;
        alpha = p.baseAlpha * grow * grow * shimmer;
      } else if (p.kind === 2) {
        /* Ambient dust. */
        const vis = smoothstep(0.4, 3.6, bt) * atm;
        const ds = p.driftSeed;
        p.x = p.hx + Math.sin(time * 0.11 + ds) * p.driftAmp + p.ox;
        p.y = p.hy + Math.sin(time * 0.083 + ds * 1.7) * p.driftAmp * 0.55 + p.oy;
        p.z = p.hz + Math.cos(time * 0.097 + ds * 0.8) * p.driftAmp * 0.6 + p.oz;
        const twinkle = 0.5 + 0.5 * Math.sin(time * 0.9 + p.phase * 2.3);
        alpha = p.baseAlpha * vis * (0.35 + 0.65 * twinkle) * shimmer;
      } else {
        /* Pollen: floats upward, drifts, then recycles. */
        p.oy += dt * p.rise;
        if (p.oy > 280) {
          p.oy -= 420;
          p.ox = (Math.random() - 0.5) * 120;
          p.oz = (Math.random() - 0.5) * 120;
        }
        const ds = p.driftSeed;
        p.x = p.hx + Math.sin(time * 0.36 + ds) * p.driftAmp + p.ox + wx;
        p.y = p.hy + p.oy + Math.sin(time * 0.51 + ds * 1.4) * 5 + wy;
        p.z = p.hz + Math.cos(time * 0.29 + ds * 1.2) * p.driftAmp * 0.7 + p.oz + wz;
        const vis = smoothstep(p.delay, p.delay + 1.3, bt) * pollenRise;
        const twinkle = 0.6 + 0.4 * Math.sin(time * 2.4 + p.phase);
        alpha = p.baseAlpha * vis * twinkle * shimmer;
        if (alpha < 0.004) alpha = 0;
      }

      if (alpha < 0) alpha = 0;
      else if (alpha > 1) alpha = 1;
      p.alpha = alpha;

      /* While scattering, glyphs shrink and brighten a touch. */
      if (energy > 0.01) {
        p.a = p.a || 0;
      }
    }
  }
}

