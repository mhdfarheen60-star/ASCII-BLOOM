/* ==========================================================================
   bloom-controller.js
   A five-act bloom. Owns the clock, exposes eased envelopes, and emits
   musical cues as it crosses act boundaries.
   ========================================================================== */

import { clamp, smoothstep, easeOutCubic, easeInOutCubic } from '../engine/math-utils.js';

export class BloomController {
  constructor(duration = 8.4) {
    this.duration = duration;
    this.time = 0;
    this.speed = 1;
    this.phase = 1;
    this.events = [];
    this.reduced = false;
  }

  reset() {
    this.time = 0;
    this.phase = 1;
    this.events.length = 0;
  }

  update(dt) {
    this.time += dt;
    const phase = this.getPhase();
    if (phase !== this.phase) {
      this.phase = phase;
      this.events.push({ type: 'phase', phase, time: this.time });
    }
  }

  getPhase() {
    const t = this.time;
    if (t < 0.9) return 1;
    if (t < 2.8) return 2;
    if (t < 5.5) return 3;
    if (t < 6.8) return 4;
    return 5;
  }

  get progress() {
    return clamp(this.time / this.duration, 0, 1);
  }

  get complete() {
    return this.time >= this.duration;
  }

  /* Normalised 0..1 envelope between two moments in seconds. */
  local(start, span, ease = true) {
    const raw = clamp((this.time - start) / span, 0, 1);
    return ease ? easeOutCubic(raw) : raw;
  }

  stemGrow() {
    return easeOutCubic(clamp((this.time - 0.5) / 2.2, 0, 1));
  }

  leafGrow(index) {
    const start = 1.15 + index * 0.055;
    return easeInOutCubic(clamp((this.time - start) / 1.15, 0, 1));
  }

  flowerOpen(delay, span) {
    return smoothstep(0, 1, clamp((this.time - delay) / span, 0, 1));
  }

  veinGlow() {
    return smoothstep(4.6, 6.4, this.time);
  }

  pollenRise() {
    return smoothstep(4.4, 6.6, this.time);
  }

  ribbon() {
    return easeOutCubic(clamp((this.time - 2.35) / 1.4, 0, 1));
  }

  dramatic() {
    return smoothstep(0.2, 1.4, this.time);
  }

  consumeEvents() {
    if (!this.events.length) return null;
    const out = this.events.slice();
    this.events.length = 0;
    return out;
  }
}
