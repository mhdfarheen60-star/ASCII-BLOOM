/* ==========================================================================
   main.js
   Wires the bouquet together: clock, bloom, wind, camera, renderer, UI and
   audio. Owns quality selection, palette changes and the requestAnimationFrame
   loop.
   ========================================================================== */

import {
  buildTheme, THEME_KEYS, detectQuality, QUALITY_LEVELS, QUALITY_ORDER,
} from './flowers/flower-presets.js';
import { WindSimulation } from './animation/wind-simulation.js';
import { BloomController } from './animation/bloom-controller.js';
import { LightingSystem } from './engine/lighting-system.js';
import { CameraController } from './engine/camera-controller.js';
import { ParticleSystem } from './engine/particle-system.js';
import { ASCIIEngine } from './engine/ascii-engine.js';
import { InteractionManager } from './interaction/interaction-manager.js';
import { AudioController } from './audio/audio-controller.js';


const ACT_NAMES = ['DARKNESS', 'FORMATION', 'UNFOLDING', 'FULL BLOOM', 'LIVING ARTWORK'];
const ACT_ROMAN = ['I', 'II', 'III', 'IV', 'V'];

const DEFAULT_WIND = 0.5;
const DEFAULT_SPEED = 1;

function start() {
  const canvas = document.getElementById('scene');
  const stage = document.querySelector('.stage');
  const loader = document.querySelector('[data-loader]');
  if (!canvas) return;

  let themeKey = 'classic';
  let theme = buildTheme(themeKey);
  let qualityId = detectQuality();
  let quality = QUALITY_LEVELS[qualityId];
  let qualityUserSet = false;

  const wind = new WindSimulation();
  const bloom = new BloomController();
  const lighting = new LightingSystem(theme);
  const particles = new ParticleSystem({ theme, qualityId, wind, bloom, lighting });
  const camera = new CameraController();
  const engine = new ASCIIEngine(canvas, { theme, quality });
  const audio = new AudioController();

  /* Without WebGL2, keep the 2D fallback comfortable. */
  if (engine.mode !== 'webgl2' && qualityId !== 'low') {
    qualityId = 'low';
    quality = QUALITY_LEVELS.low;
    particles.setQuality('low');
    engine.setQuality(quality);
  }

  const state = {
    paused: false,
    speed: DEFAULT_SPEED,
    windValue: DEFAULT_WIND,
    themeKey,
    qualityId,
    reduced: false,
    started: false,
  };

  const reduceQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

  const interactions = new InteractionManager({
    canvas,
    camera,
    audio,
    root: document,
    callbacks: {
      onFirstInteraction: () => {
        state.started = true;
        document.body.classList.add('has-interacted');
      },
      onReplay,
      onPause: (paused) => {
        state.paused = paused;
        document.body.classList.toggle('is-paused', paused);
      },
      onScatter,
      onRotate: () => camera.toggleAuto(),
      onZoom: (z) => interactions.setZoom(z),
      onPalette: cycleTheme,
      onWind: setWind,
      onSpeed: setSpeed,
      onAtmosphere: toggleAtmosphere,
      onSound: (on) => {
        document.body.classList.toggle('sound-on', !!on);
      },
      onQuality: (id) => applyQuality(id, true),
      onReset: resetAll,
    },
  });

  /* ------------------------------------------------------------- layout -- */

  function currentDpr() {
    const device = window.devicePixelRatio || 1;
    return Math.min(device, quality.dpr || 1.5);
  }

  function uiInsets(h) {
    const masthead = document.querySelector('.masthead');
    const dock = document.querySelector('.dock-wrap');
    /* offsetTop/offsetHeight ignore the reveal transforms, so the framing is
       stable even while the interface animates in. */
    const top = masthead
      ? masthead.offsetTop + masthead.offsetHeight + Math.min(30, Math.max(14, h * 0.022))
      : 0;
    const bottom = dock
      ? h - dock.offsetTop + Math.min(22, Math.max(10, h * 0.016))
      : 0;
    return { top, bottom };
  }

  function resize() {
    const w = Math.max(320, window.innerWidth);
    const h = Math.max(320, window.innerHeight);
    const dpr = currentDpr();
    engine.resize(w, h, dpr);
    camera.setViewport(w, h, dpr, uiInsets(h));
    interactions.setZoom(camera.targetZoom);
  }

  window.addEventListener('resize', resize, { passive: true });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', resize, { passive: true });
  }

  /* -------------------------------------------------------------- theme -- */

  function applyTheme(key) {
    themeKey = key;
    state.themeKey = key;
    theme = buildTheme(key);
    particles.setTheme(theme);
    engine.setTheme(theme);
    lighting.setTheme(theme);
    interactions.setTheme(theme);
    document.body.dataset.palette = key;
    const warm = theme.background.warm;
    const accent = theme.flower.scarlet ? theme.flower.scarlet[6].css : '#f6d6a8';
    document.documentElement.style.setProperty(
      '--accent-warm',
      `rgb(${Math.round(warm[0] * 255)},${Math.round(warm[1] * 255)},${Math.round(warm[2] * 255)})`
    );
    document.documentElement.style.setProperty('--accent-petal', accent);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', '#000000');
  }

  function cycleTheme() {
    const index = THEME_KEYS.indexOf(themeKey);
    const next = THEME_KEYS[(index + 1) % THEME_KEYS.length];
    applyTheme(next);
  }

  /* ------------------------------------------------------------- actions -- */

  function onReplay() {
    bloom.reset();
    particles.reform();
    wind.settle();
    simTime = 0;
    state.paused = false;
    if (interactions) interactions.setPaused(false);
    document.body.classList.remove('is-paused');
    setPhase(1);
    if (audio) audio.bloomCue(1);
  }

  function onScatter() {
    if (state.paused) {
      state.paused = false;
      interactions.setPaused(false);
      document.body.classList.remove('is-paused');
    }
    if (particles.scatterActive) {
      particles.reform();
      if (audio) audio.reform();
      return 'reform';
    }
    particles.scatter(1);
    return 'scatter';
  }

  function setWind(value) {
    state.windValue = value;
    wind.intensity = 0.1 + value * 1.45;
    interactions.setWind(value);
  }

  function setSpeed(value) {
    state.speed = value;
    interactions.setSpeed(value);
  }

  function toggleAtmosphere() {
    const on = !particles.atmosphere;
    particles.setAtmosphere(on);
    document.body.classList.toggle('no-atmosphere', !on);
    return on;
  }

  function applyQuality(id, user) {
    if (!QUALITY_LEVELS[id]) return;
    if (user) qualityUserSet = true;
    qualityId = id;
    state.qualityId = id;
    quality = QUALITY_LEVELS[id];
    particles.setQuality(id);
    engine.setQuality(quality);
    resize();
    interactions.setQuality(id);
  }

  function resetAll() {
    qualityUserSet = false;
    applyTheme('classic');
    applyQuality(detectQuality(), false);
    bloom.reset();
    particles.reform();
    wind.settle();
    camera.reset();
    state.paused = false;
    state.speed = DEFAULT_SPEED;
    document.body.classList.remove('is-paused', 'sound-on', 'no-atmosphere');
    interactions.setPaused(false);
    interactions.setRotate(true);
    interactions.setAtmosphere(true);
    interactions.setSound(false);
    interactions.setWind(DEFAULT_WIND);
    interactions.setSpeed(DEFAULT_SPEED);
    interactions.setZoom(1);
    setWind(DEFAULT_WIND);
    setSpeed(DEFAULT_SPEED);
    if (audio && audio.enabled) audio.disable();
    simTime = 0;
    setPhase(1);
  }

  function setPhase(phase) {
    const name = ACT_NAMES[phase - 1] || ACT_NAMES[4];
    const roman = ACT_ROMAN[phase - 1] || 'V';
    interactions.setPhase(`ACT ${roman} \u00b7 ${name}`);
    document.body.dataset.phase = String(phase);
    document.documentElement.style.setProperty('--bloom-phase', String(phase));
  }

  /* ------------------------------------------------------------ reduced -- */

  function applyReducedMotion(reduced) {
    state.reduced = !!reduced;
    particles.setReducedMotion(!!reduced);
    if (reduced) {
      state.speed = Math.min(state.speed, 0.6);
      wind.intensity = 0.16;
      camera.autoOrbit = false;
      interactions.setSpeed(state.speed);
      interactions.setRotate(false);
      document.body.classList.add('reduced-motion');
    } else {
      document.body.classList.remove('reduced-motion');
    }
  }

  if (reduceQuery) {
    applyReducedMotion(reduceQuery.matches);
    const onChange = (e) => applyReducedMotion(e.matches);
    if (reduceQuery.addEventListener) reduceQuery.addEventListener('change', onChange);
    else if (reduceQuery.addListener) reduceQuery.addListener(onChange);
  }

  /* --------------------------------------------------------------- loop -- */

  let simTime = 0;
  let realTime = 0;
  let last = performance.now();
  let raf = 0;
  let fpsFrames = 0;
  let fpsTime = 0;
  let fps = 60;
  let lowFpsTime = 0;
  let statsTime = 0;
  let autoChecked = false;

  function frame(now) {
    raf = requestAnimationFrame(frame);
    let realDt = (now - last) / 1000;
    last = now;
    if (realDt > 0.12) realDt = 0.12;
    if (realDt < 0) realDt = 0;
    realTime += realDt;

    const simDt = state.paused ? 0 : realDt * state.speed;
    simTime += simDt;

    if (!state.paused) {
      bloom.update(simDt);
      wind.update(simDt, simTime);
      particles.update(simDt, simTime);
      lighting.update(simDt, simTime);

      const events = bloom.consumeEvents();
      if (events) {
        for (let i = 0; i < events.length; i++) {
          const phase = events[i].phase;
          setPhase(phase);
          if (audio && audio.enabled) audio.bloomCue(phase);
          if (phase === 4) wind.kick(1.1);
        }
      }
    }

    camera.update(realDt, realTime);
    engine.render(particles.particles, camera, lighting);

    /* frame accounting */
    fpsFrames++;
    fpsTime += realDt;
    if (fpsTime >= 0.5) {
      fps = Math.round(fpsFrames / fpsTime);
      fpsFrames = 0;
      fpsTime = 0;
    }

    /* gentle automatic quality step-down on struggling devices */
    if (!qualityUserSet && state.started && simTime > 5) {
      if (fps < 38) lowFpsTime += realDt;
      else lowFpsTime = Math.max(0, lowFpsTime - realDt * 0.5);
      if (lowFpsTime > 4) {
        lowFpsTime = 0;
        const idx = QUALITY_ORDER.indexOf(qualityId);
        if (idx > 0) applyQuality(QUALITY_ORDER[idx - 1], false);
      }
    }

    statsTime += realDt;
    if (statsTime > 0.75) {
      statsTime = 0;
      const mode = engine.mode === 'webgl2' ? 'WEBGL' : 'CANVAS';
      const count = engine.lastCount || particles.particles.length;
      interactions.setStats(`${mode} \u00b7 ${formatCount(count)} glyphs \u00b7 ${fps} fps`);
    }

    if (!autoChecked) {
      autoChecked = true;
      document.documentElement.style.setProperty('--quality', qualityId);
    }
  }

  function formatCount(n) {
    if (n >= 1000) return (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k';
    return String(n);
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) last = performance.now();
  });

  /* --------------------------------------------------------------- boot -- */

  resize();
  applyTheme(themeKey);
  applyQuality(qualityId, false);
  setWind(DEFAULT_WIND);
  setSpeed(DEFAULT_SPEED);
  interactions.setPaused(false);
  interactions.setRotate(camera.autoOrbit);
  interactions.setAtmosphere(true);
  interactions.setSound(false);
  interactions.setZoom(1);
  interactions.setQuality(qualityId);
  interactions.setTheme(theme);
  setPhase(1);

  if (loader) {
    setTimeout(() => {
      loader.classList.add('is-hidden');
      document.body.classList.add('is-ready');
      state.started = true;
      document.documentElement.style.setProperty('--quality', qualityId);
    }, 420);
  } else {
    state.started = true;
  }

  window.__ASCII_BLOOM__ = {
    theme: () => theme,
    systems: { wind, bloom, lighting, particles, camera, engine, audio, interactions },
    state,
    get fps() { return fps; },
  };

  raf = requestAnimationFrame(frame);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', start, { once: true });
} else {
  start();
}
