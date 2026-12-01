/* ==========================================================================
   interaction-manager.js
   Owns the camera gestures and every visible control: pointer orbit, pinch
   zoom, wheel, keyboard shortcuts, sliders, palette cycling, sound,
   fullscreen, quality and the reset/replay/scatter actions.
   ========================================================================== */

import { clamp } from '../engine/math-utils.js';

export class InteractionManager {
  constructor({ canvas, camera, audio, callbacks = {}, root = document }) {
    this.canvas = canvas;
    this.camera = camera;
    this.audio = audio;
    this.cb = callbacks;
    this.root = root;

    this.pointers = new Map();
    this.dragLastX = 0;
    this.dragLastY = 0;
    this.pinchDist = 0;
    this.dragging = false;
    this.paused = false;
    this.panelOpen = false;

    this._bindPointer();
    this._bindWheel();
    this._bindKeyboard();
    this._bindButtons();
    this._bindSliders();
    this._bindFullscreen();

    this.reducedMotion = window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /* ------------------------------------------------------------- pointer -- */

  _bindPointer() {
    const canvas = this.canvas;

    canvas.addEventListener('pointerdown', (e) => {
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignored */ }

      if (this.pointers.size === 1) {
        this.dragging = true;
        this.dragLastX = e.clientX;
        this.dragLastY = e.clientY;
        canvas.classList.add('is-dragging');
        if (this.cb.onFirstInteraction) this.cb.onFirstInteraction();
      } else if (this.pointers.size === 2) {
        this.pinchDist = this._pointerDistance();
      }
    });

    canvas.addEventListener('pointermove', (e) => {
      if (this.pointers.has(e.pointerId)) {
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      if (this.pointers.size >= 2) {
        const dist = this._pointerDistance();
        if (this.pinchDist > 0 && dist > 0) {
          this.camera.zoomBy(dist / this.pinchDist);
          if (this.cb.onZoom) this.cb.onZoom(this.camera.targetZoom);
        }
        this.pinchDist = dist;
        return;
      }

      if (this.dragging) {
        const dx = e.clientX - this.dragLastX;
        const dy = e.clientY - this.dragLastY;
        this.dragLastX = e.clientX;
        this.dragLastY = e.clientY;
        this.camera.orbitBy(dx, dy);
      }

      const rect = canvas.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
      const ny = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
      this.camera.setParallax(nx * 0.55, ny * 0.4);
    });

    const end = (e) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size === 0) {
        this.dragging = false;
        canvas.classList.remove('is-dragging');
      } else if (this.pointers.size === 1) {
        const remaining = this.pointers.values().next().value;
        this.dragLastX = remaining.x;
        this.dragLastY = remaining.y;
        this.pinchDist = 0;
      }
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);

    canvas.addEventListener('pointerleave', () => {
      if (!this.dragging) this.camera.setParallax(0, 0);
    });
  }

  _pointerDistance() {
    const pts = Array.from(this.pointers.values());
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  _bindWheel() {
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = Math.exp(-e.deltaY * 0.0012);
      this.camera.zoomBy(factor);
      if (this.cb.onZoom) this.cb.onZoom(this.camera.targetZoom);
    }, { passive: false });
  }

  /* ------------------------------------------------------------ keyboard -- */

  _bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      switch (e.key) {
        case ' ':
          e.preventDefault();
          this._clickAction('pause');
          break;
        case 'r':
        case 'R':
          this._clickAction('replay');
          break;
        case 's':
        case 'S':
          this._clickAction('scatter');
          break;
        case 'f':
        case 'F':
          this._clickAction('fullscreen');
          break;
        case 't':
        case 'T':
          this._clickAction('palette');
          break;
        case 'm':
        case 'M':
          this._clickAction('sound');
          break;
        case 'ArrowLeft':
          this.camera.orbitBy(-34, 0);
          break;
        case 'ArrowRight':
          this.camera.orbitBy(34, 0);
          break;
        case 'ArrowUp':
          this.camera.orbitBy(0, -22);
          break;
        case 'ArrowDown':
          this.camera.orbitBy(0, 22);
          break;
        case 'Escape':
          if (this.panelOpen) this.setPanelOpen(false);
          break;
        default:
          break;
      }
    });
  }

  _clickAction(action) {
    const el = this.root.querySelector(`[data-action="${action}"]`);
    if (el) el.click();
  }

  /* ------------------------------------------------------------- buttons -- */

  _bindButtons() {
    const buttons = this.root.querySelectorAll('[data-action]');
    buttons.forEach((button) => {
      button.addEventListener('click', (e) => {
        if (button.hasAttribute('disabled')) return;
        const action = button.dataset.action;
        this._runAction(action, button, e);
      });
    });

    const qualityButtons = this.root.querySelectorAll('[data-quality]');
    qualityButtons.forEach((button) => {
      button.addEventListener('click', () => {
        const id = button.dataset.quality;
        this.setQuality(id);
        if (this.cb.onQuality) this.cb.onQuality(id);
        if (this.audio) this.audio.uiTick();
      });
    });

    const panelToggle = this.root.querySelectorAll('[data-panel-toggle]');
    panelToggle.forEach((button) => {
      button.addEventListener('click', () => {
        this.setPanelOpen(!this.panelOpen);
      });
    });
  }

  _runAction(action, button) {
    switch (action) {
      case 'replay':
        if (this.cb.onReplay) this.cb.onReplay();
        if (this.audio) this.audio.chime(0);
        break;
      case 'pause':
        this.setPaused(!this.paused);
        if (this.cb.onPause) this.cb.onPause(this.paused);
        break;
      case 'scatter':
        var mode = this.cb.onScatter ? this.cb.onScatter() : 'scatter';
        if (this.audio) {
          if (mode === 'reform') this.audio.reform();
          else this.audio.scatter();
        }
        break;
      case 'rotate':
        if (this.cb.onRotate) {
          const on = this.cb.onRotate();
          this.setRotate(on !== false);
        }
        break;
      case 'zoom-in':
        this.camera.zoomBy(1.13);
        if (this.cb.onZoom) this.cb.onZoom(this.camera.targetZoom);
        break;
      case 'zoom-out':
        this.camera.zoomBy(0.885);
        if (this.cb.onZoom) this.cb.onZoom(this.camera.targetZoom);
        break;
      case 'palette':
        if (this.cb.onPalette) this.cb.onPalette();
        if (this.audio) this.audio.chime(2);
        break;
      case 'atmosphere':
        if (this.cb.onAtmosphere) {
          const on = this.cb.onAtmosphere();
          this.setAtmosphere(on !== false);
        }
        break;
      case 'sound':
        this._toggleSound();
        break;
      case 'fullscreen':
        this.toggleFullscreen();
        break;
      case 'reset':
        if (this.cb.onReset) this.cb.onReset();
        break;
      default:
        break;
    }
    if (this.audio && action !== 'sound' && action !== 'fullscreen') {
      this.audio.uiTick();
    }
  }

  async _toggleSound() {
    if (!this.audio) return;
    if (this.audio.enabled) {
      this.audio.disable();
      this.setSound(false);
      if (this.cb.onSound) this.cb.onSound(false);
    } else {
      const ok = await this.audio.enable();
      this.setSound(!!ok);
      if (this.cb.onSound) this.cb.onSound(!!ok);
      if (ok) this.audio.bloomCue(5);
    }
  }

  /* ------------------------------------------------------------- sliders -- */

  _bindSliders() {
    const sliders = this.root.querySelectorAll('[data-slider]');
    sliders.forEach((slider) => {
      const paint = () => {
        const min = parseFloat(slider.min || '0');
        const max = parseFloat(slider.max || '1');
        const val = parseFloat(slider.value);
        const pct = clamp((val - min) / (max - min || 1), 0, 1) * 100;
        slider.style.setProperty('--fill', pct + '%');
      };
      paint();

      slider.addEventListener('input', () => {
        paint();
        const value = parseFloat(slider.value);
        const name = slider.dataset.slider;
        if (name === 'wind' && this.cb.onWind) this.cb.onWind(value);
        if (name === 'speed' && this.cb.onSpeed) this.cb.onSpeed(value);
        this._updateReadout(name, value);
      });
    });
  }

  _updateReadout(name, value) {
    const el = this.root.querySelector(`[data-readout="${name}"]`);
    if (!el) return;
    if (name === 'speed') el.textContent = value.toFixed(2) + '\u00d7';
    else el.textContent = Math.round(value * 100) + '%';
  }

  /* ---------------------------------------------------------- fullscreen -- */

  _bindFullscreen() {
    document.addEventListener('fullscreenchange', () => {
      const on = !!document.fullscreenElement;
      const btn = this.root.querySelector('[data-action="fullscreen"]');
      if (btn) {
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        btn.classList.toggle('is-active', on);
      }
    });
  }

  async toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        const el = document.documentElement;
        if (el.requestFullscreen) await el.requestFullscreen();
        else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
      } else if (document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch (err) {
      console.warn('[InteractionManager] Fullscreen request failed.', err && err.message);
    }
  }

  /* ------------------------------------------------------------ ui state -- */

  setPaused(paused) {
    this.paused = !!paused;
    const btn = this.root.querySelector('[data-action="pause"]');
    if (btn) {
      btn.setAttribute('aria-pressed', paused ? 'true' : 'false');
      btn.classList.toggle('is-active', !!paused);
      const label = btn.querySelector('[data-label]');
      if (label) label.textContent = paused ? 'Resume' : 'Pause';
      const icon = btn.querySelector('[data-icon]');
      if (icon) icon.textContent = paused ? '\u25B6' : '\u275A\u275A';
    }
  }

  setRotate(on) {
    const btn = this.root.querySelector('[data-action="rotate"]');
    if (btn) {
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.classList.toggle('is-active', !!on);
    }
  }

  setAtmosphere(on) {
    const btn = this.root.querySelector('[data-action="atmosphere"]');
    if (btn) {
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.classList.toggle('is-active', !!on);
    }
  }

  setSound(on) {
    const btn = this.root.querySelector('[data-action="sound"]');
    if (btn) {
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.classList.toggle('is-active', !!on);
      const label = btn.querySelector('[data-label]');
      if (label) label.textContent = on ? 'Sound on' : 'Sound off';
      const icon = btn.querySelector('[data-icon]');
      if (icon) icon.textContent = on ? '\u266A' : '\u266B';
    }
  }

  setTheme(theme) {
    const nameEl = this.root.querySelector('[data-theme-name]');
    if (nameEl) nameEl.textContent = theme.name;
    const blurbEl = this.root.querySelector('[data-theme-blurb]');
    if (blurbEl) blurbEl.textContent = theme.blurb;
  }

  setQuality(id) {
    const buttons = this.root.querySelectorAll('[data-quality]');
    buttons.forEach((btn) => {
      const on = btn.dataset.quality === id;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  setWind(value) {
    const slider = this.root.querySelector('[data-slider="wind"]');
    if (slider) {
      slider.value = String(value);
      const min = parseFloat(slider.min || '0');
      const max = parseFloat(slider.max || '1');
      slider.style.setProperty('--fill', ((value - min) / (max - min || 1)) * 100 + '%');
    }
    this._updateReadout('wind', value);
  }

  setSpeed(value) {
    const slider = this.root.querySelector('[data-slider="speed"]');
    if (slider) {
      slider.value = String(value);
      const min = parseFloat(slider.min || '0.25');
      const max = parseFloat(slider.max || '2');
      slider.style.setProperty('--fill', ((value - min) / (max - min || 1)) * 100 + '%');
    }
    this._updateReadout('speed', value);
  }

  setZoom(value) {
    const els = this.root.querySelectorAll('[data-readout="zoom"]');
    els.forEach((el) => { el.textContent = Math.round(value * 100) + '%'; });
  }

  setPanelOpen(open) {
    this.panelOpen = !!open;
    document.body.classList.toggle('panel-open', this.panelOpen);
    const buttons = this.root.querySelectorAll('[data-panel-toggle]');
    buttons.forEach((b) => b.setAttribute('aria-expanded', open ? 'true' : 'false'));
  }

  setStats(text) {
    const el = this.root.querySelector('[data-readout="stats"]');
    if (el) el.textContent = text;
  }

  setPhase(text) {
    const el = this.root.querySelector('[data-readout="phase"]');
    if (el) el.textContent = text;
  }
}
