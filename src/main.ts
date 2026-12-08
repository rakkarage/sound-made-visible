import './styles.css';
import { createAudioEngine } from './audio';
import { VisualApp, type Mode } from './visual';

const audio = createAudioEngine();
const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement;
const fallbackCanvas = document.getElementById('fallback-canvas') as HTMLCanvasElement | null;
const visual = new VisualApp(canvas, fallbackCanvas);

// ---------- DOM ----------
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;
const hero = $<HTMLElement>('hero-panel');
const btnPlaySound = $<HTMLButtonElement>('btn-play-sound');
const btnUseMic = $<HTMLButtonElement>('btn-use-mic');
const btnUpload = $<HTMLButtonElement>('btn-upload');
const fileInput = $<HTMLInputElement>('file-input');
const btnStopMic = $<HTMLButtonElement>('btn-stop-mic');
const micIndicator = $<HTMLElement>('mic-indicator');
const micIndicatorText = $<HTMLElement>('mic-indicator-text');
const sourceStatus = $<HTMLElement>('source-status');
const previewNote = $<HTMLElement>('preview-note');
const previewNoteText = $<HTMLElement>('preview-note-text');
const btnPlayPause = $<HTMLButtonElement>('btn-play-pause');
const playPauseIcon = $<HTMLElement>('play-pause-icon');
const playPauseLabel = $<HTMLElement>('play-pause-label');
const btnReset = $<HTMLButtonElement>('btn-reset');
const btnAdvanced = $<HTMLButtonElement>('btn-advanced');
const advancedPanel = $<HTMLElement>('advanced-panel');
const sensitivity = $<HTMLInputElement>('sensitivity');
const sensValue = $<HTMLElement>('sens-value');
const motionSelect = $<HTMLSelectElement>('motion-intensity');
const qualitySelect = $<HTMLSelectElement>('quality');
const builtinSelect = $<HTMLSelectElement>('builtin-select');
const btnFullscreen = $<HTMLButtonElement>('btn-fullscreen');
const toastEl = $<HTMLElement>('toast');

// Mode tabs
const tabButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.tab[data-mode]'));
const tabPanels: Record<Mode, HTMLElement | null> = {
  sculpture: $<HTMLElement>('tab-sculpture'),
  wave: $<HTMLElement>('tab-wave'),
  resonance: $<HTMLElement>('tab-resonance'),
};

// Tone controls
const toneFreq = $<HTMLInputElement>('tone-freq');
const toneVol = $<HTMLInputElement>('tone-vol');
const toneFreqValue = $<HTMLElement>('tone-freq-value');
const toneVolValue = $<HTMLElement>('tone-vol-value');
const btnTonePure = $<HTMLButtonElement>('btn-tone-pure');
const btnToneRich = $<HTMLButtonElement>('btn-tone-rich');
const btnToneStop = $<HTMLButtonElement>('btn-tone-stop');
const toggleSpatial = $<HTMLInputElement>('toggle-spatial');

// Resonance
const modeSlider = $<HTMLInputElement>('mode-slider');
const modeLabel = $<HTMLElement>('mode-label');
const modePresets = Array.from(document.querySelectorAll<HTMLButtonElement>('.mode-preset'));

const RESONANCE_MODES: Array<[number, number]> = [
  [1, 2], [2, 3], [2, 2], [3, 3], [3, 4], [4, 5]
];

let currentMode: Mode = 'sculpture';
let hasStartedAudio = false;
let toastTimer: number | null = null;
let pendingPreview = true; // silent preview before playback

function showToast(msg: string, warn = false) {
  if (!toastEl) return;
  toastEl.textContent = msg;
  toastEl.classList.toggle('warn', warn);
  toastEl.classList.add('show');
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 4200);
}

function setMode(mode: Mode) {
  currentMode = mode;
  visual.setMode(mode);
  tabButtons.forEach(btn => {
    const active = btn.dataset.mode === mode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
    btn.tabIndex = active ? 0 : -1;
  });
  (Object.keys(tabPanels) as Mode[]).forEach(k => {
    tabPanels[k]?.classList.toggle('hidden', k !== mode);
  });
  // Keep source/playback state unchanged (per spec)
  syncUI();
}

function syncUI() {
  // Mic indicator
  const micActive = audio.isMicActive();
  micIndicator?.classList.toggle('active', micActive);
  if (micIndicatorText) micIndicatorText.textContent = micActive ? 'Microphone active (local only)' : 'Microphone off';
  btnStopMic?.classList.toggle('hidden', !micActive);

  // Source label
  if (sourceStatus) sourceStatus.textContent = audio.getSourceLabel();

  // Play/pause label
  const playing = audio.playback === 'playing';
  if (playPauseIcon) playPauseIcon.textContent = playing ? '❚❚' : '▶';
  if (playPauseLabel) playPauseLabel.textContent = playing ? 'Pause' : 'Play';
  btnPlayPause?.setAttribute('aria-pressed', String(!playing));

  // Preview note
  if (pendingPreview && !hasStartedAudio) {
    previewNote?.classList.remove('hidden');
    if (previewNoteText) previewNoteText.textContent = "You're watching a silent preview. Choose an option above to hear and shape the sound.";
  } else {
    if (previewNoteText) {
      if (audio.sourceKind === 'mic') previewNoteText.textContent = 'Microphone input is processed locally in your browser. It is never uploaded or stored.';
      else if (audio.sourceKind === 'upload') previewNoteText.textContent = 'Your uploaded audio is processed locally in your browser. It is never uploaded or stored.';
      else if (audio.sourceKind === 'tone') previewNoteText.textContent = 'Tone generator is active. Use the stop control or switch sources anytime.';
      else if (audio.sourceKind === 'builtin') previewNoteText.textContent = 'Playing a curated built-in example. You can switch sources or modes at any time.';
      else previewNoteText.textContent = "You're watching a silent preview. Choose an option above to hear and shape the sound.";
    }
    // Keep the note visible but update content; hide pill only after start? keep simple
    const pill = previewNote?.querySelector('.preview-pill') as HTMLElement | null;
    if (pill) pill.style.display = hasStartedAudio ? 'none' : 'inline-flex';
  }

  // Compact hero after first interaction
  if (hasStartedAudio) hero?.classList.add('compact');
}

async function ensureAudioReady() {
  await audio.ensureContext();
}

async function startBuiltin(id?: string) {
  try {
    await ensureAudioReady();
    const chosen = id || builtinSelect?.value || 'aurora-chords';
    await audio.playBuiltin(chosen, { loop: true, restart: false });
    hasStartedAudio = true;
    pendingPreview = false;
    syncUI();
  } catch (err) {
    showToast((err as Error).message || 'Could not play the built-in sound.', true);
  }
}

async function startMic() {
  try {
    await ensureAudioReady();
    await audio.startMicrophone();
    hasStartedAudio = true;
    pendingPreview = false;
    syncUI();
    showToast('Microphone is on. Your audio stays local and is never uploaded.');
  } catch (err) {
    showToast((err as Error).message || 'Microphone could not be started.', true);
    syncUI();
  }
}

async function handleUpload(file: File) {
  try {
    await ensureAudioReady();
    await audio.playUploadedFile(file);
    hasStartedAudio = true;
    pendingPreview = false;
    syncUI();
    showToast(`Playing "${file.name}" locally. Nothing was uploaded.`);
  } catch (err) {
    showToast((err as Error).message || 'Could not load that audio file.', true);
    syncUI();
  }
}

function stopMicOnly() {
  audio.stopMicrophone();
  // after stopping mic, return to silent preview state but keep app usable
  pendingPreview = true;
  syncUI();
  showToast('Microphone stopped and access released.');
}

// Entry points
btnPlaySound?.addEventListener('click', () => { void startBuiltin(); });
btnUseMic?.addEventListener('click', () => { void startMic(); });
btnUpload?.addEventListener('click', () => fileInput?.click());
fileInput?.addEventListener('change', () => {
  const f = fileInput.files?.[0];
  if (f) void handleUpload(f);
  // reset so same file can be selected again
  if (fileInput) fileInput.value = '';
});

btnStopMic?.addEventListener('click', stopMicOnly);

// Play/pause/reset
btnPlayPause?.addEventListener('click', async () => {
  try {
    await ensureAudioReady();
    if (audio.sourceKind === 'none') {
      // If nothing playing, start default built-in
      await startBuiltin();
      return;
    }
    await audio.togglePlayPause();
    syncUI();
  } catch (err) {
    showToast((err as Error).message || 'Playback control failed.', true);
  }
});

btnReset?.addEventListener('click', () => {
  visual.reset();
  showToast('View reset.');
});

// Advanced panel
btnAdvanced?.addEventListener('click', () => {
  const expanded = btnAdvanced.getAttribute('aria-expanded') === 'true';
  btnAdvanced.setAttribute('aria-expanded', String(!expanded));
  advancedPanel?.classList.toggle('hidden', expanded);
});

// Sensitivity
sensitivity?.addEventListener('input', () => {
  const v = Number(sensitivity.value) / 100;
  audio.sensitivity = v;
  visual.setSensitivity(v);
  if (sensValue) sensValue.textContent = String(Math.round(v * 100));
});

// Motion
motionSelect?.addEventListener('change', () => {
  const v = motionSelect.value as 'standard' | 'low' | 'off';
  visual.setMotionIntensity(v);
  document.body.classList.toggle('reduced-motion', v === 'off');
  visual.setReducedMotion(v === 'off');
});

// Quality
qualitySelect?.addEventListener('change', () => {
  visual.setQuality(qualitySelect.value as any);
  showToast(`Quality set to ${qualitySelect.value}.`);
});

// Built-in select
builtinSelect?.addEventListener('change', () => {
  if (audio.sourceKind === 'builtin') {
    void startBuiltin(builtinSelect.value);
  }
});

// Fullscreen
btnFullscreen?.addEventListener('click', async () => {
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
    } else {
      await document.exitFullscreen();
    }
  } catch {
    showToast('Full screen is not available in this context.', true);
  }
});

// Tabs
function activateTab(btn: HTMLButtonElement) {
  const mode = btn.dataset.mode as Mode;
  if (mode) setMode(mode);
}
tabButtons.forEach((btn) => {
  btn.addEventListener('click', () => activateTab(btn));
  btn.addEventListener('keydown', (e) => {
    const idx = tabButtons.indexOf(btn);
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      const next = tabButtons[(idx + dir + tabButtons.length) % tabButtons.length];
      next.focus();
      activateTab(next);
    }
  });
});

// ---------- Tone generator ----------
function readTone() {
  const freq = Number(toneFreq?.value || 220);
  const vol = Number(toneVol?.value || 20) / 100;
  if (toneFreqValue) toneFreqValue.textContent = String(Math.round(freq));
  if (toneVolValue) toneVolValue.textContent = String(Math.round(vol * 100));
  return { freq, vol };
}

async function startTone(type: 'pure' | 'rich') {
  try {
    await ensureAudioReady();
    const { freq, vol } = readTone();
    await audio.startTone(freq, vol, type);
    hasStartedAudio = true;
    pendingPreview = false;
    syncUI();
  } catch (err) {
    showToast((err as Error).message || 'Could not start the tone generator.', true);
  }
}

btnTonePure?.addEventListener('click', () => { void startTone('pure'); });
btnToneRich?.addEventListener('click', () => { void startTone('rich'); });
btnToneStop?.addEventListener('click', () => {
  audio.stopTone();
  pendingPreview = true;
  syncUI();
  showToast('Tone stopped.');
});

function onToneInput() {
  const { freq, vol } = readTone();
  if (audio.sourceKind === 'tone') {
    void audio.updateTone(freq, vol);
    syncUI();
  }
}
toneFreq?.addEventListener('input', onToneInput);
toneVol?.addEventListener('input', onToneInput);

toggleSpatial?.addEventListener('change', () => {
  visual.setSpatial(!!toggleSpatial.checked);
});

// ---------- Resonance ----------
function applyResonanceIndex(idx: number) {
  const clamped = Math.max(0, Math.min(RESONANCE_MODES.length - 1, idx));
  const [m, n] = RESONANCE_MODES[clamped];
  if (modeLabel) modeLabel.textContent = `${m}, ${n}`;
  if (modeSlider) modeSlider.value = String(clamped);
  visual.setResonanceMode(m, n);
}

modeSlider?.addEventListener('input', () => {
  applyResonanceIndex(Number(modeSlider.value));
});

modePresets.forEach(btn => {
  btn.addEventListener('click', () => {
    const m = Number(btn.dataset.m);
    const n = Number(btn.dataset.n);
    const idx = RESONANCE_MODES.findIndex(([mm, nn]) => mm === m && nn === n);
    if (idx >= 0) {
      applyResonanceIndex(idx);
    } else {
      if (modeLabel) modeLabel.textContent = `${m}, ${n}`;
      visual.setResonanceMode(m, n);
    }
  });
});

// ---------- Prompts ----------
async function promptAction(kind: string) {
  if (kind === 'hum') {
    if (builtinSelect) builtinSelect.value = 'steady-hum';
    await startBuiltin('steady-hum');
    showToast('Playing a steady hum example. Want to try your own? Use "Use My Microphone".');
  } else if (kind === 'clap') {
    if (builtinSelect) builtinSelect.value = 'soft-rhythm';
    await startBuiltin('soft-rhythm');
    showToast('This rhythm has clear transients. You can also use your microphone and clap once.');
  } else if (kind === 'compare' || kind === 'lowhigh') {
    setMode('wave');
    if (toneFreq) toneFreq.value = '160';
    readTone();
    await startTone('pure');
    showToast('Low tone playing. It will rise to a higher tone so you can compare.');
    window.setTimeout(async () => {
      if (audio.sourceKind !== 'tone') return;
      if (toneFreq) toneFreq.value = '640';
      readTone();
      await audio.updateTone(640, Number(toneVol?.value || 20) / 100);
      syncUI();
    }, 1600);
  } else if (kind === 'pure-rich') {
    setMode('wave');
    if (toneFreq) toneFreq.value = '220';
    readTone();
    await startTone('pure');
    showToast('Pure tone first. Switching to a richer tone in a moment...');
    window.setTimeout(async () => {
      if (audio.sourceKind !== 'tone' && audio.playback !== 'playing') {
        // still switch
      }
      await startTone('rich');
      syncUI();
    }, 1600);
  }
}

document.querySelectorAll<HTMLElement>('[data-prompt]').forEach(el => {
  el.addEventListener('click', () => {
    const kind = el.getAttribute('data-prompt') || '';
    void promptAction(kind);
  });
});

// ---------- Audio state sync ----------
audio.onStateChange = () => syncUI();

// ---------- Visibility / lifecycle ----------
let wasPlayingBeforeHide = false;
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) {
    wasPlayingBeforeHide = audio.playback === 'playing';
    visual.paused = true;
    // Suspend context to save resources; don't change logical playback state except pause effect
    await audio.suspendContext();
  } else {
    visual.paused = false;
    if (wasPlayingBeforeHide && audio.playback === 'playing') {
      await audio.resumeContext();
    } else {
      // keep suspended if not playing; resume on next user gesture handled by ensureAudioReady
    }
  }
});

window.addEventListener('pagehide', () => {
  // release mic on unload
  try { audio.stopMicrophone(); } catch { /* */ }
  try { audio.ctx?.close(); } catch { /* */ }
});

// ---------- Reduced motion preference ----------
const mediaReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
function applyReducedMotionPref() {
  if (mediaReduce.matches) {
    motionSelect!.value = 'off';
    visual.setMotionIntensity('off');
    visual.setReducedMotion(true);
    document.body.classList.add('reduced-motion');
  }
}
applyReducedMotionPref();
mediaReduce.addEventListener?.('change', applyReducedMotionPref);

// ---------- Render loop ----------
function tick() {
  requestAnimationFrame(tick);
  if (visual.paused) return;
  const snap = audio.getSnapshot();
  visual.frame(snap);
}

// ---------- Capture mode (deterministic) ----------
type CaptureScene = 'tone-wave' | 'rich-sculpture' | 'resonance';
interface CaptureAPI {
  ready: boolean;
  setMode: (mode: Mode) => void;
  setQuality: (q: 'auto' | 'high' | 'medium' | 'low') => void;
  startScene: (scene: CaptureScene) => Promise<void>;
  step: (ms: number) => void;
  getMode: () => Mode;
}

async function setupCapture() {
  const params = new URLSearchParams(window.location.search);
  const capture = params.get('capture') === '1';
  if (!capture) return false;

  // Deterministic fixed-step rendering
  visual.setMotionIntensity('low');
  document.body.classList.add('reduced-motion');
  const api: CaptureAPI = {
    ready: true,
    setMode: (mode: Mode) => { setMode(mode); },
    setQuality: (q) => { visual.setQuality(q); },
    getMode: () => currentMode,
    async startScene(scene: CaptureScene) {
      await ensureAudioReady();
      if (scene === 'tone-wave') {
        setMode('wave');
        if (toneFreq) toneFreq.value = '220';
        if (toneVol) toneVol.value = '28';
        readTone();
        await audio.startTone(220, 0.28, 'pure');
        hasStartedAudio = true; pendingPreview = false; syncUI();
      } else if (scene === 'rich-sculpture') {
        setMode('sculpture');
        await startBuiltin('aurora-chords');
        // also layer a tone for richness? no, keep simple
      } else if (scene === 'resonance') {
        setMode('resonance');
        applyResonanceIndex(1); // 2,3
        await startBuiltin('steady-hum');
      }
    },
    step(ms: number) {
      // advance visual by fixed dt
      const snap = audio.getSnapshot();
      visual.frame(snap, ms / 1000);
    }
  };
  (window as any).__capture = api;
  // Expose a convenience for scripted capture
  (window as any).__captureScene = async (scene: CaptureScene) => { await api.startScene(scene); };
  return true;
}

// ---------- Init ----------
function init() {
  // Default resonance selection
  applyResonanceIndex(1);
  // Default tone values
  readTone();
  // Initial UI
  syncUI();
  setMode('sculpture');

  // Start silent preview (no audio). Visual is already running.
  pendingPreview = true;
  syncUI();

  // Expose for debugging/capture
  (window as any).__app = { audio, visual, setMode, startBuiltin, startTone, applyResonanceIndex };

  // Capture mode?
  void setupCapture().then((isCapture) => {
    if (!isCapture) {
      requestAnimationFrame(tick);
    } else {
      // In capture mode, don't run RAF loop; Playwright will drive steps.
      console.log('Capture mode ready');
    }
  });
}

init();
