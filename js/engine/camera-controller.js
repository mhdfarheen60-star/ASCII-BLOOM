/* ==========================================================================
   camera-controller.js
   Perspective camera with fit-to-stage framing, damped orbit, dolly zoom,
   pointer parallax and a slow automatic drift.
   ========================================================================== */

import { clamp, mat4LookAt, mat4Perspective, fastSin } from '../engine/math-utils.js';

const BOUQUET_W = 1240;
const BOUQUET_H = 1160;
const WORLD_CY = 552;
const FOV = 50 * Math.PI / 180;

export class CameraController {
  constructor() {
    this.W = 1;
    this.H = 1;
    this.dpr = 1;
    this.cx = 0.5;
    this.cy = 0.5;
    this.topPad = 0;
    this.bottomPad = 0;
    this.fitScale = 0.5;

    this.manualYaw = 0;
    this.manualPitch = 0;
    this.yaw = 0;
    this.pitch = 0;
    this.zoom = 1;
    this.targetZoom = 1;
    this.autoOrbit = true;
    this.autoPhase = 0;

    this.parallaxX = 0;
    this.parallaxY = 0;
    this.parallaxXT = 0;
    this.parallaxYT = 0;

    this.viewMat = new Float32Array(16);
    this.projMat = new Float32Array(16);
    this.ndcOffset = new Float32Array(2);
    this.eye = { x: 0, y: 0, z: 0 };
    this.distance = 2000;
    this.time = 0;

    this._v = new Float32Array(4);
  }

  setViewport(W, H, dpr = 1, insets = null) {
    this.W = Math.max(1, W);
    this.H = Math.max(1, H);
    this.dpr = dpr || 1;
    const narrow = this.W < 760;
    const baseTop = clamp(this.H * 0.172, narrow ? 132 : 142, narrow ? 196 : 214);
    const baseBottom = clamp(this.H * 0.125, 88, 138);

    /* The interface reports where the headline ends and the dock begins, so the
       bouquet is framed inside the free stage rather than under the copy. */
    this.topPad = insets && insets.top > 0
      ? clamp(insets.top, 96, this.H * 0.42)
      : baseTop;
    this.bottomPad = insets && insets.bottom > 0
      ? clamp(insets.bottom, 64, this.H * 0.3)
      : baseBottom;

    const availH = Math.max(180, this.H - this.topPad - this.bottomPad);
    const availW = this.W * (narrow ? 0.985 : 0.93);
    this.fitScale = Math.min(availW / BOUQUET_W, availH / BOUQUET_H) * 0.96;
    this.cx = this.W * 0.5;
    this.cy = this.topPad + availH * 0.5;
    this.ndcOffset[0] = 0;
    this.ndcOffset[1] = 1 - (2 * this.cy) / this.H;
    this._updateDistance();
  }

  _updateDistance() {
    const tan = Math.tan(FOV / 2);
    this.distance = (this.H / (2 * tan * this.fitScale)) / this.zoom;
  }

  orbitBy(dx, dy) {
    this.manualYaw = clamp(this.manualYaw - dx * 0.0042, -0.95, 0.95);
    this.manualPitch = clamp(this.manualPitch + dy * 0.0032, -0.34, 0.34);
  }

  zoomBy(factor) {
    this.targetZoom = clamp(this.targetZoom * factor, 0.72, 1.32);
  }

  setZoom(z) {
    this.targetZoom = clamp(z, 0.72, 1.32);
  }

  setParallax(nx, ny) {
    this.parallaxXT = clamp(nx, -1, 1) * 0.06;
    this.parallaxYT = clamp(ny, -1, 1) * 0.045;
  }

  toggleAuto() {
    this.autoOrbit = !this.autoOrbit;
    return this.autoOrbit;
  }

  reset() {
    this.manualYaw = 0;
    this.manualPitch = 0;
    this.targetZoom = 1;
    this.autoOrbit = true;
    this.parallaxXT = 0;
    this.parallaxYT = 0;
  }

  update(dt, time) {
    this.time = time;
    this.autoPhase = time;

    const auto = this.autoOrbit ? fastSin(time * 0.115) * 0.17 : 0;
    const targetYaw = this.manualYaw + auto + this.parallaxXT + this.parallaxX;
    const targetPitch = this.manualPitch + this.parallaxYT + this.parallaxY;

    const k = clamp(dt * 4.2, 0, 1);
    this.yaw += (targetYaw - this.yaw) * k;
    this.pitch += (targetPitch - this.pitch) * k;
    this.parallaxX += (this.parallaxXT - this.parallaxX) * clamp(dt * 2.4, 0, 1);
    this.parallaxY += (this.parallaxYT - this.parallaxY) * clamp(dt * 2.4, 0, 1);
    this.zoom += (this.targetZoom - this.zoom) * clamp(dt * 5.2, 0, 1);
    this._updateDistance();

    const cosP = Math.cos(this.pitch);
    this.eye.x = Math.sin(this.yaw) * cosP * this.distance;
    this.eye.y = WORLD_CY + Math.sin(this.pitch) * this.distance;
    this.eye.z = Math.cos(this.yaw) * cosP * this.distance;

    mat4LookAt(
      this.viewMat,
      this.eye.x, this.eye.y, this.eye.z,
      0, WORLD_CY, 0,
      0, 1, 0
    );
    mat4Perspective(this.projMat, FOV, this.W / this.H, 20, 12000);
  }

  /* CPU projection for the 2D fallback renderer and depth sorting. Output is
     in drawing-buffer pixels; layout is computed in CSS pixels. */
  project(x, y, z, out) {
    const m = this.viewMat;
    const vx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const vy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const vz = m[2] * x + m[6] * y + m[10] * z + m[14];
    const p = this.projMat;
    const cw = p[3] * vx + p[7] * vy + p[11] * vz + p[15];
    const ndcX = (p[0] * vx + p[4] * vy + p[8] * vz + p[12]) / cw + this.ndcOffset[0];
    const ndcY = (p[1] * vx + p[5] * vy + p[9] * vz + p[13]) / cw + this.ndcOffset[1];
    out.x = (ndcX * 0.5 + 0.5) * this.W * this.dpr;
    out.y = (0.5 - ndcY * 0.5) * this.H * this.dpr;
    out.z = -vz;
    out.scale = (this.H / (2 * Math.tan(FOV / 2) * Math.max(1, -vz))) * this.dpr;
    return out;
  }

  get sortingYaw() {
    return this.yaw;
  }

  get sortingPitch() {
    return this.pitch;
  }
}
