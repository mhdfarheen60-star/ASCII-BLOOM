/* ==========================================================================
   wind-simulation.js
   A bank of damped springs driven by layered wind signals. Petals, whole
   flowers, leaves and ribbon tails subscribe to individual nodes so nothing
   moves in lock-step.
   ========================================================================== */

import { fastSin, fastCos, TAU } from '../engine/math-utils.js';

export class WindSimulation {
  constructor() {
    this.nodes = [];
    this.time = 0;
    this.intensity = 0.55;
    this.gust = 0;
    this.gustSeed = 0;
  }

  addNode(seed = Math.random() * TAU, options = {}) {
    const node = {
      x: 0,
      v: 0,
      phase: seed,
      gain: options.gain !== undefined ? options.gain : 0.34,
      stiffness: options.stiffness !== undefined ? options.stiffness : 11,
      damping: options.damping !== undefined ? options.damping : 2.9,
      drift: options.drift !== undefined ? options.drift : 0.12,
    };
    this.nodes.push(node);
    return this.nodes.length - 1;
  }

  kick(strength = 1.2) {
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      n.v += (Math.random() - 0.5) * strength + strength * 0.3;
    }
  }

  settle() {
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      n.x = 0;
      n.v = 0;
    }
  }

  update(dt, time) {
    this.time = time;
    const gustSlow = fastSin(time * 0.17 + 0.4) * 0.5 + 0.5;
    const gustFast = fastSin(time * 0.63 + 2.1) * 0.5 + 0.5;
    this.gust = 0.55 + gustSlow * 0.6 + gustFast * 0.25;

    const strength = this.intensity * this.gust;
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      const s = fastSin(time * 0.74 + n.phase) * 0.62 +
        fastSin(time * 1.63 + n.phase * 2.07) * 0.26 +
        fastSin(time * 0.29 + n.phase * 0.61 + 1.1) * 0.42;
      const target = s * n.gain * strength;
      const accel = (target - n.x) * n.stiffness - n.v * n.damping;
      n.v += accel * dt;
      n.x += n.v * dt;
    }
  }

  get(index) {
    return this.nodes[index] ? this.nodes[index].x : 0;
  }

  /* 3D atmospheric drift for pollen and dust. */
  drift(time, seed, out) {
    out.x = fastSin(time * 0.43 + seed) * 0.62 + fastSin(time * 0.17 + seed * 1.7) * 0.38;
    out.y = fastCos(time * 0.31 + seed * 0.8) * 0.5 + 0.35;
    out.z = fastSin(time * 0.27 + seed * 1.3) * 0.55;
    return out;
  }
}
