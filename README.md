# Sound Made Visible

A polished, local-first interactive science experience built with Three.js. It turns sound into responsive 3D forms through three modes: **Sound Sculpture**, **Wave Explorer**, and **Resonance Patterns**.

## Run locally

```bash
npm install
npm run dev
```

Then open the local URL shown by Vite (default `http://localhost:5173`).

Production preview:

```bash
npm run build
npm run preview
```

## What’s included

- **Play a Sound**: curated built-in examples (procedurally generated, CC0/original).
- **Use My Microphone**: local-only analysis (never uploaded). Includes a visible mic indicator and a “Stop microphone” control that releases the mic.
- **Upload Audio**: local file decoding/playback (never uploaded).
- **Wave Explorer**: waveform + spectrum + tone generator (pure/richer tone).
- **Resonance Patterns**: educational simulation of nodal patterns on a simply supported square plate.

## Privacy

- Microphone and uploaded audio are processed locally in the browser.
- No audio is uploaded, stored, or transmitted by the app.
- Microphone access is requested only after the user clicks “Use My Microphone”.
- Microphone input is not routed to speakers (prevents feedback).

## Docs

- `docs/scientific-models.md` — model/mapping/simplifications.
- `docs/visualization-mapping.md` — audio-to-visual mapping.
- `docs/deployment.md` — local run + static hosting instructions.
- `docs/verification-report.md` — what was tested and limitations.
- `asset-license-manifest.json` — asset/license manifest.

## Video capture (local)

See `scripts/capture-video.mjs` for a deterministic capture helper. Rendering the final MP4 requires a local browser (Playwright Chromium) and `ffmpeg`.

```bash
npm run build
npm run preview
# in another terminal (with playwright browser + ffmpeg installed):
node scripts/capture-video.mjs
```

## Notes

- No public HTTPS deployment was performed (no credentials available). The app is fully runnable locally.
- Built-in audio is generated procedurally at runtime (original, CC0 dedication documented in the manifest).
