# ASCII Bloom

**Who needs flowers when you can code them?**
*An expression of creativity, written in light.*

An interactive botanical artwork: a bouquet of seven lilies grown entirely from
animated ASCII characters. Every petal, vein, stamen, leaf, stem and ribbon is
built from individually lit glyphs, rendered through WebGL2 (with a Canvas 2D
fallback) and moved by a shared wind simulation.

No frameworks, no build step, no backend — plain HTML, CSS and JavaScript ES
modules.

---

## Run it

ES modules need to be served over HTTP:

```bash
# from the project root
python -m http.server 8000
# or
npx serve .
```

Then open <http://localhost:8000>.

Opening `index.html` directly from disk will not work because the browser blocks
module imports from `file://`.

---

## Highlights

- **Seven hand-tuned lilies** — scarlet, rose, gold, ivory, amber, blush and
  coral — each with six individually modeled curved petals, wavy pointed edges,
  central veins, stamens, anthers, a pistil and a stigma.
- **Botanical composition** — draped stems, 10–11 leaves, buds and a gold ribbon,
  arranged with different sizes, tilts and depths.
- **True ASCII rendering** — a density ramp of `. , : ; ! + * # % @`, per-glyph
  colour, rotation, size and opacity, subpixel positioning and depth sorting.
- **Five-act bloom** — Darkness → Formation → Unfolding → Full Bloom → Living
  Artwork, with staggered petal reveals and seamless transitions.
- **Living motion** — spring-node wind shared by petals, leaves, stems and
  ribbon; petal springs, shimmer, drifting pollen and atmospheric dust.
- **Scatter & reform** — particles explode outward and spring back into their
  botanical seats.
- **Cinematic lighting** — warm key light, green fill, rim light and an
  ambient-occlusion approximation, over a pure black stage.
- **Perspective camera** — drag/touch orbit, wheel or pinch zoom, gentle
  auto-drift and pointer parallax. The framing measures the masthead and dock so
  the bouquet never hides behind the interface.
- **Optional soundscape** — a Web Audio ambient pad with bloom chimes, whoosh and
  reform cues. Silent until you explicitly enable it.
- **Four palettes** — Classic, Ember, Nocturne and Porcelain.
- **Four quality tiers** — auto-detected from the device, switchable in the
  Studio panel.

---

## Controls

| Control | What it does |
| --- | --- |
| **Replay** | Restart the five-act bloom from darkness |
| **Pause** | Freeze or resume the animation clock |
| **Scatter** | Blow the bouquet apart; press again to reform |
| **Rotate** | Toggle the slow automatic orbit |
| **Zoom − / +** | Pull back or push in (72%–132%) |
| **Wind** | Wind intensity slider |
| **Tempo** | Animation speed slider (0.25×–2×) |
| **Palette** | Cycle Classic → Ember → Nocturne → Porcelain |
| **Atmos** | Toggle atmospheric dust and drifting pollen |
| **Sound** | Toggle the Web Audio soundscape |
| **Full** | Enter or leave fullscreen |
| **Reset** | Restore palette, quality, camera, wind, tempo and playback |

### Keyboard

| Key | Action |
| --- | --- |
| `Space` | Pause / resume |
| `R` | Replay |
| `S` | Scatter / reform |
| `T` | Cycle palette |
| `M` | Toggle sound |
| `F` | Toggle fullscreen |
| `←` `→` `↑` `↓` | Orbit the camera |
| `Esc` | Close the Studio panel |

### Pointer

- **Drag** to orbit.
- **Scroll** or **pinch** to zoom.
- **Move** for a subtle pointer parallax.

---

## Quality tiers

Quality is chosen automatically from pointer type, CPU cores, device memory and
viewport area, and can be overridden in **Studio → Quality**.

| Tier | Density | Max DPR | Approx. glyphs* |
| --- | --- | --- | --- |
| Low | 0.34 | 1.0 | ~10,000 |
| Medium | 0.56 | 1.25 | ~14,000 |
| High | 0.79 | 1.5 | ~19,000 |
| Ultra | 1.0 | 2.0 | ~24,000 |

\*Glyph counts vary with viewport, aspect ratio and palette. Low disables
per-glyph rotation to stay smooth on weaker devices.

Touch devices and low-core/low-memory machines start at **Medium** (or **Low**
when the viewport is small). The app can also step quality down automatically if
the frame rate stays low.

---

## Project structure

```
index.html
css/
  style.css
js/
  main.js                     # clock, orchestration, RAF loop, UI wiring
  engine/
    ascii-engine.js           # WebGL2 instanced glyph renderer + Canvas 2D fallback
    particle-system.js        # particle model, bouquet builder, bloom/scatter physics
    camera-controller.js      # perspective camera, orbit, zoom, fit-to-stage
    lighting-system.js        # baked key/fill/rim lighting and palette tints
    math-utils.js             # small math helpers
  flowers/
    flower-geometry.js        # parametric petals, throat, stamens, leaves, buds
    flower-presets.js         # palettes, bouquet layout, quality tiers
  animation/
    bloom-controller.js       # five-act timing and events
    wind-simulation.js        # spring nodes and wind drift
  interaction/
    interaction-manager.js    # controls, gestures, keyboard, fullscreen
  audio/
    audio-controller.js       # Web Audio pad, chimes and cues
```

---

## Implementation notes

- **Rendering.** A white glyph atlas is uploaded once and drawn as instanced
  quads: one draw call per frame, with per-instance tint, alpha, rotation and
  scale. Glyphs are bucketed by depth and sorted per frame for correct
  occlusion. If WebGL2 is unavailable, the same particle data is drawn with
  Canvas 2D.
- **Colour.** Palettes are resolved per particle through ramp interpolation, so
  changing a palette recolours the existing bouquet without rebuilding it.
- **Wind.** Petals, leaves, stems and the ribbon hang from spring nodes driven by
  a shared wind field plus slow noise, so everything sways as one plant.
- **Scatter.** Each particle stores its home position, a scatter impulse and a
  spring; reform eases them home without losing the bloom state.
- **Performance.** Particles are pooled, density is adaptive per tier, and the
  render loop is driven by `requestAnimationFrame` with delta-time clamping.
- **Reduced motion.** `prefers-reduced-motion` lowers speed and wind and disables
  the decorative UI animations.
- **Sound.** The AudioContext is created only after a user gesture and remains
  suspended until the sound control is pressed.

---

## Browser support

- Chrome / Edge 90+
- Firefox 90+
- Safari 15+ (WebGL2 or Canvas 2D fallback)

WebGL2 gives the full instanced renderer; the Canvas 2D path keeps the artwork
functional on older hardware.

---

## Debug handle

In development, the running scene is exposed as `window.__ASCII_BLOOM__`:

```js
const app = window.__ASCII_BLOOM__;
app.state;               // palette, quality, paused, wind, speed
app.systems.bloom;       // phase, time, reset()
app.systems.camera;      // orbit and zoom
app.systems.particles;   // particle list, scatter()/reform()
app.theme();             // active colour theme
```
