/* ==========================================================================
   ascii-engine.js
   A dedicated ASCII renderer. On capable devices it draws every glyph as an
   instanced quad in a single WebGL2 call, with per-instance tint, size,
   rotation and alpha. Depth is resolved with a linear bucket sort so the
   bouquet composites back-to-front. Canvas 2D is the fallback.
   ========================================================================== */

import { clamp } from './math-utils.js';

export const GLYPH_RAMP = ['.', ',', ':', ';', '!', '+', '*', '#', '%', '@'];

const CELL_W = 96;
const CELL_H = 128;
const CELL_COUNT = 10;
const BASE_GLYPH_WORLD = 18;
const SIZE_FACTOR = [0.87, 1.14, 1.48];

const DEPTH_NEAR = 80;
const DEPTH_FAR = 6400;
const BUCKETS = 512;
const BUCKET_INV = BUCKETS / (DEPTH_FAR - DEPTH_NEAR);

const VERT_SRC = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec2 iPos;
layout(location = 2) in float iSize;
layout(location = 3) in float iRot;
layout(location = 4) in vec4 iColor;
layout(location = 5) in float iGlyph;
layout(location = 6) in float iGlow;

uniform vec2 uResolution;

out vec2 vUv;
out vec4 vColor;
out float vGlyph;
out float vGlow;

void main() {
  float c = cos(iRot);
  float s = sin(iRot);
  vec2 local = vec2(aCorner.x * 0.78 * iSize, aCorner.y * iSize);
  vec2 rotated = vec2(local.x * c - local.y * s, local.x * s + local.y * c);
  vec2 px = iPos + rotated;
  vec2 clip = px / uResolution * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);

  vUv = aCorner + 0.5;
  vColor = iColor;
  vGlyph = iGlyph;
  vGlow = iGlow;
}`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
in vec4 vColor;
in float vGlyph;
in float vGlow;

uniform sampler2D uAtlas;

out vec4 outColor;

void main() {
  float cell = clamp(floor(vGlyph + 0.5), 0.0, 9.0);
  vec2 uv = vec2((cell + vUv.x) / 10.0, vUv.y);
  float a = texture(uAtlas, uv).a * vColor.a;
  if (a < 0.004) discard;
  vec3 rgb = vColor.rgb * (0.84 + vGlow * 0.34);
  outColor = vec4(min(rgb, vec3(1.0)) * a, a);
}`;

const BG_VERT = `#version 300 es
precision highp float;

out vec2 vUv;

void main() {
  vec2 p = vec2(
    gl_VertexID == 1 ? 3.0 : -1.0,
    gl_VertexID == 2 ? 3.0 : -1.0
  );
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const BG_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
uniform vec2 uRes;
uniform vec3 uWarm;
uniform vec3 uFill;
uniform float uIntensity;
out vec4 outColor;

void main() {
  vec2 p = vUv - vec2(0.5, 0.47);
  p.x *= uRes.x / max(uRes.y, 1.0);
  float d2 = dot(p, p);
  float core = exp(-d2 * 4.6);
  float halo = exp(-d2 * 1.35);
  vec3 col = uWarm * core * 0.052 * uIntensity;
  col += uFill * halo * 0.011 * uIntensity;
  float dist = sqrt(d2);
  float vign = smoothstep(1.35, 0.08, dist);
  col *= 0.34 + 0.66 * vign;
  col += vec3(0.0014, 0.0015, 0.0021);
  float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  col += (n - 0.5) * 0.0032;
  outColor = vec4(max(col, 0.0), 1.0);
}`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error('Shader compile failed: ' + log);
  }
  return shader;
}

function link(gl, vertSrc, fragSrc) {
  const vert = compile(gl, gl.VERTEX_SHADER, vertSrc);
  const frag = compile(gl, gl.FRAGMENT_SHADER, fragSrc);
  const program = gl.createProgram();
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  gl.deleteShader(vert);
  gl.deleteShader(frag);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error('Program link failed: ' + log);
  }
  return program;
}

export class ASCIIEngine {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.theme = options.theme || null;
    this.quality = options.quality || { glow: 0.9 };
    this.width = 1;
    this.height = 1;
    this.dpr = 1;
    this.mode = 'canvas';
    this.ready = false;
    this.lastCount = 0;
    this.glowValue = 0.9;

    this.gl = null;
    this.ctx2d = null;
    this.program = null;
    this.bgProgram = null;
    this.vao = null;
    this.bgVao = null;
    this.instanceBuffer = null;
    this.instance = null;
    this.capacity = 0;

    this.sx = new Float32Array(0);
    this.sy = new Float32Array(0);
    this.scaleArr = new Float32Array(0);
    this.depth = new Float32Array(0);
    this.bucketOf = new Uint16Array(0);
    this.bucketCount = new Uint32Array(BUCKETS);
    this.bucketStart = new Uint32Array(BUCKETS);
    this.order = new Uint32Array(0);
    this.sorted = new Uint32Array(0);

    this._tmp = { x: 0, y: 0, z: 0, scale: 1 };
    this._tint = [1, 1, 1];

    try {
      const gl = canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: false,
      });
      if (!gl) throw new Error('WebGL2 unavailable');
      this._initGL(gl);
      this.mode = 'webgl2';
      this.ready = true;
    } catch (err) {
      console.warn('[ASCIIEngine] WebGL2 unavailable, using Canvas 2D fallback.', err && err.message);
      this.mode = 'canvas';
      this._initCanvas();
    }
  }

  /* ------------------------------------------------------------------- gl -- */

  _initGL(gl) {
    this.gl = gl;
    this.program = link(gl, VERT_SRC, FRAG_SRC);
    this.bgProgram = link(gl, BG_VERT, BG_FRAG);
    this.atlasTex = this._buildAtlasTexture(gl);

    this.uniforms = {
      uResolution: gl.getUniformLocation(this.program, 'uResolution'),
      uAtlas: gl.getUniformLocation(this.program, 'uAtlas'),
    };
    this.bgUniforms = {
      uRes: gl.getUniformLocation(this.bgProgram, 'uRes'),
      uWarm: gl.getUniformLocation(this.bgProgram, 'uWarm'),
      uFill: gl.getUniformLocation(this.bgProgram, 'uFill'),
      uIntensity: gl.getUniformLocation(this.bgProgram, 'uIntensity'),
    };

    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);

    const corners = new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]);
    const cornerBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
    gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(0, 0);

    this.instanceBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuffer);

    const stride = 10 * 4;
    const setup = (loc, size, offset) => {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset);
      gl.vertexAttribDivisor(loc, 1);
    };
    setup(1, 2, 0);
    setup(2, 1, 8);
    setup(3, 1, 12);
    setup(4, 4, 16);
    setup(5, 1, 32);
    setup(6, 1, 36);

    this.bgVao = gl.createVertexArray();

    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  _buildAtlasTexture(gl) {
    const atlas = document.createElement('canvas');
    atlas.width = CELL_W * CELL_COUNT;
    atlas.height = CELL_H;
    const ctx = atlas.getContext('2d');
    ctx.clearRect(0, 0, atlas.width, atlas.height);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';

    for (let i = 0; i < CELL_COUNT; i++) {
      const cx = i * CELL_W + CELL_W * 0.5;
      const cy = CELL_H * 0.5;
      const char = GLYPH_RAMP[i];
      ctx.font = '700 88px "Courier New", "Consolas", ui-monospace, monospace';
      ctx.shadowColor = 'rgba(255,255,255,0.85)';
      ctx.shadowBlur = 10;
      ctx.globalAlpha = 0.5;
      ctx.fillText(char, cx, cy);
      ctx.shadowBlur = 4;
      ctx.globalAlpha = 0.8;
      ctx.fillText(char, cx, cy);
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
      ctx.fillText(char, cx, cy);
    }
    ctx.globalAlpha = 1;

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  /* --------------------------------------------------------------- canvas -- */

  _initCanvas() {
    this.ctx2d = this.canvas.getContext('2d');
    this.ready = !!this.ctx2d;
    if (!this.ctx2d) {
      console.warn('[ASCIIEngine] Canvas 2D unavailable too; nothing will render.');
    }
  }

  /* --------------------------------------------------------------- config -- */

  setQuality(quality) {
    this.quality = quality;
    this.glowValue = quality.glow !== undefined ? quality.glow : 0.9;
  }

  setTheme(theme) {
    this.theme = theme;
  }

  resize(cssWidth, cssHeight, dpr) {
    const w = Math.max(1, Math.round(cssWidth * dpr));
    const h = Math.max(1, Math.round(cssHeight * dpr));
    this.dpr = dpr;
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    this.canvas.style.width = cssWidth + 'px';
    this.canvas.style.height = cssHeight + 'px';
    this.width = w;
    this.height = h;
    if (this.gl) {
      this.gl.viewport(0, 0, w, h);
    }
  }

  ensureCapacity(n) {
    if (n <= this.capacity) return;
    const cap = Math.max(n, Math.ceil(n * 1.35), 2048);
    this.capacity = cap;
    this.sx = new Float32Array(cap);
    this.sy = new Float32Array(cap);
    this.scaleArr = new Float32Array(cap);
    this.depth = new Float32Array(cap);
    this.bucketOf = new Uint16Array(cap);
    this.order = new Uint32Array(cap);
    this.sorted = new Uint32Array(cap);
    this.instance = new Float32Array(cap * 10);
    if (this.gl) {
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.instanceBuffer);
      this.gl.bufferData(this.gl.ARRAY_BUFFER, this.instance.byteLength, this.gl.DYNAMIC_DRAW);
    }
  }

  /* -------------------------------------------------------------- project -- */

  _project(particles, camera) {
    const n = particles.length;
    this.ensureCapacity(n);
    const tmp = this._tmp;
    const sx = this.sx;
    const sy = this.sy;
    const sc = this.scaleArr;
    const depth = this.depth;
    const bucketOf = this.bucketOf;
    const order = this.order;
    const sorted = this.sorted;
    const bucketCount = this.bucketCount;
    const bucketStart = this.bucketStart;
    bucketCount.fill(0);

    const W = this.width;
    const H = this.height;
    const margin = 140;
    let visible = 0;

    for (let i = 0; i < n; i++) {
      const p = particles[i];
      if (p.alpha < 0.004) continue;
      camera.project(p.x, p.y, p.z, tmp);
      if (tmp.z < DEPTH_NEAR) continue;
      if (tmp.x < -margin || tmp.x > W + margin || tmp.y < -margin || tmp.y > H + margin) continue;

      sx[i] = tmp.x;
      sy[i] = tmp.y;
      sc[i] = tmp.scale;
      depth[i] = tmp.z;

      let b = ((tmp.z - DEPTH_NEAR) * BUCKET_INV) | 0;
      if (b < 0) b = 0;
      else if (b >= BUCKETS) b = BUCKETS - 1;
      bucketOf[i] = b;
      bucketCount[b]++;
      order[visible++] = i;
    }

    let acc = 0;
    for (let b = 0; b < BUCKETS; b++) {
      bucketStart[b] = acc;
      acc += bucketCount[b];
    }
    for (let v = 0; v < visible; v++) {
      const i = order[v];
      sorted[bucketStart[bucketOf[i]]++] = i;
    }

    this.lastCount = visible;
    return visible;
  }

  /* ---------------------------------------------------------------- render -- */

  render(particles, camera, lighting) {
    if (!this.ready) return 0;
    if (this.mode === 'webgl2') {
      return this._renderGL(particles, camera, lighting);
    }
    return this._render2D(particles, camera, lighting);
  }

  _renderGL(particles, camera, lighting) {
    const gl = this.gl;
    const W = this.width;
    const H = this.height;

    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    /* Background wash. */
    const bg = (this.theme && this.theme.background) || {
      warm: [1, 0.74, 0.46], fill: [0.28, 0.62, 0.42], intensity: 1,
    };
    gl.disable(gl.BLEND);
    gl.useProgram(this.bgProgram);
    gl.bindVertexArray(this.bgVao);
    gl.uniform2f(this.bgUniforms.uRes, W, H);
    gl.uniform3f(this.bgUniforms.uWarm, bg.warm[0], bg.warm[1], bg.warm[2]);
    gl.uniform3f(this.bgUniforms.uFill, bg.fill[0], bg.fill[1], bg.fill[2]);
    gl.uniform1f(this.bgUniforms.uIntensity, bg.intensity || 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const visible = this._project(particles, camera);
    if (visible === 0) return 0;

    const tint = (lighting && lighting.tint) || this._tint;
    const out = this.instance;
    const sx = this.sx;
    const sy = this.sy;
    const sc = this.scaleArr;
    const sorted = this.sorted;
    const glow = this.glowValue;

    let o = 0;
    for (let k = visible - 1; k >= 0; k--) {
      const i = sorted[k];
      const p = particles[i];
      const size = BASE_GLYPH_WORLD * SIZE_FACTOR[p.sizeIdx] * sc[i];
      out[o] = sx[i];
      out[o + 1] = sy[i];
      out[o + 2] = size;
      out[o + 3] = p.rot;
      out[o + 4] = clamp((p.r / 255) * tint[0], 0, 1);
      out[o + 5] = clamp((p.g / 255) * tint[1], 0, 1);
      out[o + 6] = clamp((p.b / 255) * tint[2], 0, 1);
      out[o + 7] = p.alpha;
      out[o + 8] = p.charIdx;
      out[o + 9] = glow * (0.55 + p.shim * 0.7);
      o += 10;
    }

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.uniform2f(this.uniforms.uResolution, W, H);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.uniform1i(this.uniforms.uAtlas, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, out, 0, visible * 10);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, visible);

    return visible;
  }

  _render2D(particles, camera, lighting) {
    const ctx = this.ctx2d;
    const W = this.width;
    const H = this.height;
    if (!ctx) return 0;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, W, H);

    const grad = ctx.createRadialGradient(W * 0.5, H * 0.44, 0, W * 0.5, H * 0.48, Math.max(W, H) * 0.75);
    const bg = (this.theme && this.theme.background) || { warm: [1, 0.74, 0.46], intensity: 1 };
    const wr = Math.round(bg.warm[0] * 12);
    const wg = Math.round(bg.warm[1] * 12);
    const wb = Math.round(bg.warm[2] * 12);
    grad.addColorStop(0, `rgba(${wr},${wg},${wb},0.5)`);
    grad.addColorStop(0.55, 'rgba(4,5,7,0.35)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    const visible = this._project(particles, camera);
    if (visible === 0) return 0;

    const tint = (lighting && lighting.tint) || this._tint;
    const sorted = this.sorted;
    const sx = this.sx;
    const sy = this.sy;
    const sc = this.scaleArr;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let k = visible - 1; k >= 0; k--) {
      const i = sorted[k];
      const p = particles[i];
      const size = BASE_GLYPH_WORLD * SIZE_FACTOR[p.sizeIdx] * sc[i];
      if (size < 1.5) continue;
      const r = Math.round(clamp(p.r * tint[0], 0, 255));
      const g = Math.round(clamp(p.g * tint[1], 0, 255));
      const b = Math.round(clamp(p.b * tint[2], 0, 255));
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      if (p.rot !== 0) {
        ctx.save();
        ctx.translate(sx[i], sy[i]);
        ctx.rotate(p.rot);
        ctx.font = `${Math.round(size)}px "Courier New", ui-monospace, monospace`;
        ctx.fillText(GLYPH_RAMP[p.charIdx], 0, 0);
        ctx.restore();
      } else {
        ctx.font = `${Math.round(size)}px "Courier New", ui-monospace, monospace`;
        ctx.fillText(GLYPH_RAMP[p.charIdx], sx[i], sy[i]);
      }
    }
    ctx.globalAlpha = 1;
    return visible;
  }

  get info() {
    return {
      mode: this.mode,
      width: this.width,
      height: this.height,
      dpr: this.dpr,
      drawn: this.lastCount,
    };
  }
}
