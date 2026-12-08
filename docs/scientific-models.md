# Scientific Models & Simplifications

This document describes the scientific basis for the visualizations in **Sound Made Visible**, and states where the app is an artistic interpretation or an educational simplification.

## 1. Sound Sculpture (Artistic Interpretation)

**Label in app:** “Artistic interpretation of sound.”

**What is real:**
- Audio is analyzed locally using the Web Audio API `AnalyserNode` (FFT frequency data and time-domain waveform data).
- The signal is split into approximate bands: low (~20–250 Hz), mid (~250–2000 Hz), high (~2–12 kHz) using FFT bin averages.
- Loudness is estimated from RMS of the time-domain signal (a signal-level measure), smoothed over time.

**Mapping (artistic, not a physical model of sound in air):**
- Low-frequency energy -> broad swelling movement and larger-scale motion.
- Mid-frequency energy -> structural deformation/twist of ribbons.
- High-frequency energy -> fine shimmer/sparkle.
- RMS (signal level) -> overall energy/scale, with smoothing to avoid abrupt jumps.

**Not claimed:** This is not a physically accurate simulation of acoustic pressure fields, particle motion in air, or fluid dynamics. It is an audio-reactive visual metaphor.

## 2. Wave Explorer (Signal Visualization)

**What is real:**
- **Waveform:** the time-domain samples from the analyser, showing how the signal amplitude changes over time.
- **Spectrum:** FFT magnitude bins (frequency content) from the analyser, displayed as bars.
- **Pure tone:** a sine oscillator (single frequency) produces one dominant spectral peak.
- **Richer tone:** a fundamental plus added harmonics/partials produces multiple spectral peaks.

**Labels/notes in app:**
- “The waveform shows how the signal changes over time.”
- “The spectrum shows its frequency content.”
- “Visual amplitude represents the input signal level, not calibrated physical loudness.”

**Not claimed:** No calibrated dB SPL/loudness measurement. The display is normalized for visibility.

## 3. Resonance Patterns (Educational Simulation)

**Label in app:** “Educational simulation.”

### Plate model (documented)

We use an idealized **square thin plate with simply supported edges** (a standard Chladni-plate idealization).

- Plate side length: `L` (normalized units in the visualization).
- Coordinates: `x, y ∈ [0, L]` (mapped to the plate surface).
- Boundary condition (simply supported): displacement is zero at the edges (`x=0, x=L, y=0, y=L`), consistent with the chosen mode shapes.

**Mode shapes (eigenfunctions):**

```
W_{m,n}(x,y) = sin(m * π * x / L) * sin(n * π * y / L)
```

where `m, n` are positive integers (mode numbers).

**Nodal lines:** locations where `W_{m,n}(x,y) = 0` (regions of minimal vibration). For this model, nodal lines occur at `x = kL/m` and `y = kL/n` (integer k within bounds), forming a grid pattern depending on (m,n).

**Natural frequencies (idealized thin plate):** proportional to `(m^2 + n^2)` (a common normalized relationship for this simply supported square-plate model). The app uses mode selection rather than a physically calibrated frequency scale; the frequency slider/select is presented as choosing the excitation pattern/mode.

### Particle (sand) behavior

- Grains are represented as small particles on the plate surface.
- Each step, a grain samples the local magnitude `|W|` and moves downhill (toward smaller `|W|`) with small jitter. This causes grains to collect near nodal lines (minimal vibration), mimicking the classic Chladni pattern effect.
- A small visual lift proportional to `|W|` is used for animation.

### Simplifications (explicit)

- Idealized simply supported square plate (real plates may be clamped/free and have material imperfections).
- Normalized units (not calibrated to a specific physical plate material, thickness, or driving force).
- Simplified grain motion (heuristic drift toward nodes), **not** a full granular physics simulation, not a contact/rigid-body solver, and not coupled fluid/air simulation.
- No damping model, nonlinear effects, or forcing-response amplitude calibration.
- The plate displacement is visually exaggerated for clarity.

**Not claimed:** This is not a precision engineering simulation; it is an educational visualization of nodal patterns.
