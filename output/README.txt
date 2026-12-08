The showcase MP4 (30-45s, 1920x1080, H.264) is not included in this environment because ffmpeg/browser capture binaries were not available.

To render it locally:
1. npm install
2. npx playwright install chromium
3. npm run build && npm run preview
4. node scripts/capture-video.mjs

The capture script drives the real app in deterministic ?capture=1 mode and writes output/showcase.mp4.
