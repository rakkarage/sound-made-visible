# Visualization Mapping

## Global
- **Audio engine:** Web Audio API (`AudioContext`, `AnalyserNode`, `GainNode`, `OscillatorNode`, `MediaStreamSource`, `BufferSource`).
- **Analysis:** FFT size 2048, smoothing 0.82, time-domain RMS/peak + frequency bands (low/mid/high).
- **Normalization:** rolling smoothed values with sensitivity control; clamped to [0,1] for stable visuals.
- **Privacy:** microphone stream is connected to analyser only (never to destination). Uploaded files decoded locally. No network transmission.

## Sound Sculpture (artistic)
| Audio feature | Visual response |
|---|---|
| Low band (20–250 Hz) | Broad radial swell, breathing, slower orbit/scale |
| Mid band (250–2000 Hz) | Ribbon twist/deformation, structural detail |
| High band (2–12 kHz) | Fine shimmer/sparkle jitter |
| RMS / overall level | Global energy, size, brightness/intensity (smoothed) |

## Wave Explorer
| Signal | Visual |
|---|---|
| Time-domain samples | Waveform line (amplitude over time) |
| FFT bins | Spectrum bars (frequency content, low->high) |
| Pure sine tone | Single dominant spectral peak |
| Richer tone (harmonics) | Multiple spectral peaks |

## Resonance Patterns (educational simulation)
| Model element | Visual |
|---|---|
| `W(m,n)=sin(mπx/L)sin(nπy/L)` | Plate displacement field (subtle animated surface) |
| `|W| ≈ 0` (nodal lines) | Grain accumulation regions |
| Mode (m,n) selection | Pattern changes to corresponding nodal structure |
| Grain glow | Decorative faint cold glow (visually distinct from model field) |
