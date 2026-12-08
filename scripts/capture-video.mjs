/**
 * Capture showcase video frames from the actual app (deterministic timeline).
 *
 * Requirements:
 *   - npm install
 *   - npx playwright install chromium
 *   - ffmpeg installed
 *
 * Usage:
 *   npm run build && npm run preview   # in one terminal
 *   node scripts/capture-video.mjs      # in another
 *
 * Output:
 *   output/frames/*.png
 *   output/showcase.mp4 (if ffmpeg is available)
 *
 * Note: This script drives the app's ?capture=1 mode and steps frames deterministically.
 * Audio muxing uses a simple synthesized reference track; for fully synchronized in-app audio
 * capture, use a browser/media recorder pipeline in a real desktop environment.
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const OUT_DIR = path.resolve('output');
const FRAMES_DIR = path.join(OUT_DIR, 'frames');
const FPS = 30;
const WIDTH = 1920;
const HEIGHT = 1080;

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: 'inherit', ...opts });
    p.on('error', reject);
    p.on('close', (code) => code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}`)));
  });
}

async function main() {
  fs.mkdirSync(FRAMES_DIR, { recursive: true });
  // clean old frames
  for (const f of fs.readdirSync(FRAMES_DIR)) if (f.endsWith('.png')) fs.unlinkSync(path.join(FRAMES_DIR, f));

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
  const page = await context.newPage();

  const url = new URL(BASE_URL);
  url.searchParams.set('capture', '1');
  console.log('Opening', url.toString());
  await page.goto(url.toString(), { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  const hasCapture = await page.evaluate(() => !!window.__capture);
  if (!hasCapture) throw new Error('Capture API not found. Make sure you are running the app with ?capture=1 support.');

  let frame = 0;
  const saveFrame = async () => {
    const name = String(frame).padStart(5, '0') + '.png';
    await page.screenshot({ path: path.join(FRAMES_DIR, name) });
    frame++;
  };

  const stepMs = 1000 / FPS;
  const stepFrames = async (count) => {
    for (let i = 0; i < count; i++) {
      await page.evaluate((ms) => window.__capture.step(ms), stepMs);
      await saveFrame();
    }
  };

  // Scene 1: pure tone -> waveform (Wave Explorer) ~10s
  console.log('Scene 1: Wave Explorer (pure tone)');
  await page.evaluate(async () => { await window.__capture.startScene('tone-wave'); });
  await stepFrames(10 * FPS);
  // switch to richer tone mid-scene for visible spectrum change
  await page.evaluate(async () => {
    // trigger richer tone via UI logic
    const btn = document.getElementById('btn-tone-rich');
    btn?.click();
  });
  await stepFrames(5 * FPS);

  // Scene 2: richer sound transforms sculpture ~12s
  console.log('Scene 2: Sound Sculpture');
  await page.evaluate(async () => { await window.__capture.startScene('rich-sculpture'); });
  await stepFrames(12 * FPS);

  // Scene 3: resonance patterns sequence ~12s
  console.log('Scene 3: Resonance Patterns');
  await page.evaluate(async () => { await window.__capture.startScene('resonance'); });
  await stepFrames(4 * FPS);
  const modes = [[2,2],[3,3],[3,4],[4,5]];
  for (const [m,n] of modes) {
    await page.evaluate(({m,n}) => {
      window.__app.applyResonanceIndex(
        [[1,2],[2,3],[2,2],[3,3],[3,4],[4,5]].findIndex(([a,b]) => a===m && b===n)
      );
    }, {m,n});
    await stepFrames(2 * FPS);
  }

  await browser.close();
  console.log(`Captured ${frame} frames to ${FRAMES_DIR}`);

  // Try to mux with ffmpeg (silent audio track placeholder if no audio file)
  const mp4 = path.join(OUT_DIR, 'showcase.mp4');
  try {
    // Generate a simple silent audio track to satisfy container; replace with real audio as needed.
    await run('ffmpeg', [
      '-y',
      '-framerate', String(FPS),
      '-i', path.join(FRAMES_DIR, '%05d.png'),
      '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
      '-t', String(frame / FPS),
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20',
      '-c:a', 'aac', '-b:a', '192k',
      '-shortest',
      mp4
    ]);
    console.log('Video written to', mp4);
  } catch (err) {
    console.warn('ffmpeg not available or failed. Frames are ready in output/frames/.');
    console.warn(String(err));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
