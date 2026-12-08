# Verification Report

Date: 2026-12-07  
Project: Sound Made Visible (`/mnt/data/code/sound-made-visible`)

## Environment (actual)

- OS: Linux (workspace environment)
- Node: available (used via `npm`/`npx`)
- Package manager: npm
- Browser binaries: not available in this environment (no Chrome/Chromium/Playwright browser installed)
- ffmpeg: not available in this environment

## Checks performed

| Check | Result | Notes |
|---|---|---|
| `npm install` | PASS | Dependencies installed successfully. |
| `npx tsc --noEmit` | PASS | TypeScript strict check passed. |
| `npm run build` | PASS | Vite production build completed (`dist/` generated). |
| Local preview serve (`vite preview`) | PASS | `http://127.0.0.1:4173/` returned HTTP 200. |
| Public HTTPS deployment | NOT RUN | No credentials/hosting access available. |
| Real browser runtime test (desktop) | NOT RUN | No browser binary available in environment. |
| Real browser runtime test (mobile) | NOT RUN | No mobile device/emulator available. |
| Microphone permission flow (real device) | NOT RUN (code implemented) | Code requests mic only on button click; stops/releases tracks; no speaker routing. Needs real-browser validation. |
| Audio playback / mode switching (real browser) | NOT RUN (code implemented) | Built-in generated audio, tone generator, upload decode, mode state preservation implemented. Needs real-browser validation. |
| WebGL fallback (real browser) | NOT RUN (code implemented) | Fallback canvas/2D waveform+spectra path implemented; WebGL absence path handled. |
| MP4 capture | NOT RUN | `ffmpeg` and browser binaries not available; capture script provided (`scripts/capture-video.mjs`). |

## Implementation checklist (code-level)

- [x] Headline “See what sound can do.” and three entry points (Play a Sound / Use My Microphone / Upload Audio).
- [x] Silent preview state on load (no audio autoplay).
- [x] Built-in audio examples (procedurally generated, local).
- [x] Web Audio API analyser, smoothing, normalization.
- [x] Microphone requested only on user action; local-only processing; stop control releases tracks; no mic-to-speaker routing.
- [x] Upload decoded locally (no upload/transmit).
- [x] Mode 1 Sound Sculpture: particle + ribbon field, band mapping, artistic label.
- [x] Mode 2 Wave Explorer: waveform + spectrum + optional spatial view, tone generator (pure/richer), stop control, labels.
- [x] Mode 3 Resonance Patterns: simply supported square plate model `sin(mπx/L)sin(nπy/L)`, nodal grain drift, educational label + simplifications.
- [x] Aurora restyle: green-violet aurora gradient, teal/violet sculpture palette, faint cold glow grains, ivory text, lower brightness/night-sky mood.
- [x] Controls: pause/reset/fullscreen/sensitivity/motion intensity/quality.
- [x] Reduced-motion support and visibility pause.
- [x] Accessibility: keyboard-focusable controls, visible focus, aria labels/live regions, tab roles.
- [x] Asset/license manifest and scientific/mapping docs included.

## Known limitations

- No public HTTPS URL deployed (no credentials). Local run is supported.
- No real-browser/manual device QA was executed in this environment; microphone behavior, audio autoplay policies, and mobile GPU performance should be validated in a real browser.
- The MP4 showcase was not rendered here (missing ffmpeg/browser). A capture script is included.
- Built-in “voice-like” example is synthesized (not a recorded human voice) to keep licensing unambiguous and fully local.
- Resonance is an educational simulation (idealized model, simplified grain motion), not a calibrated physical solver.
- Google/system fonts are not bundled; the UI uses local fallback fonts.

## Recommended manual QA (run locally)

1. `npm run dev` and open in Chrome/Edge/Firefox.
2. Confirm silent preview shows before any audio.
3. Click **Play a Sound** — confirm audio starts and sculpture reacts.
4. Switch modes during playback — confirm state is preserved.
5. Click **Use My Microphone** — confirm permission prompt appears only then; confirm indicator + Stop microphone releases device.
6. Upload a small MP3/WAV — confirm local playback and no network upload.
7. Wave Explorer: play pure/richer tones, compare, stop tone.
8. Resonance: switch presets and observe nodal patterns.
9. Test keyboard tabbing/focus and reduced-motion setting.
10. Test mobile layout (responsive devtools / real phone).
