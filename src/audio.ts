export type AudioSourceKind = 'none' | 'builtin' | 'mic' | 'upload' | 'tone';
export type PlaybackState = 'idle' | 'previewing' | 'playing' | 'paused' | 'stopped' | 'error';

export interface AudioSnapshot {
  waveform: Float32Array;
  frequency: Uint8Array;
  rms: number;
  peak: number;
  low: number;
  mid: number;
  high: number;
  bands: { low: number; mid: number; high: number };
}

export interface BuiltinDef {
  id: string;
  name: string;
  description: string;
  duration: number;
  render: (ctx: OfflineAudioContext) => Promise<void> | void;
}

function clamp(v: number, a: number, b: number) { return Math.max(a, Math.min(b, v)); }

export class AudioEngine {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  analyser: AnalyserNode | null = null;
  analyserTime: AnalyserNode | null = null;

  // Source nodes
  bufferSource: AudioBufferSourceNode | null = null;
  bufferGain: GainNode | null = null;
  currentBuffer: AudioBuffer | null = null;
  bufferStartTime = 0;
  bufferPauseOffset = 0;
  bufferDuration = 0;
  bufferLoop = true;

  micStream: MediaStream | null = null;
  micSource: MediaStreamAudioSourceNode | null = null;
  micGain: GainNode | null = null;

  toneOsc: OscillatorNode | null = null;
  toneOsc2: OscillatorNode | null = null;
  toneOsc3: OscillatorNode | null = null;
  toneGain: GainNode | null = null;
  toneFilter: BiquadFilterNode | null = null;
  toneType: 'pure' | 'rich' = 'pure';
  toneFreq = 220;
  toneVol = 0.2;

  // Analysis buffers
  freqData: Uint8Array = new Uint8Array(1024);
  timeData: Float32Array = new Float32Array(1024);
  smoothRms = 0;
  smoothPeak = 0;
  smoothLow = 0;
  smoothMid = 0;
  smoothHigh = 0;

  sourceKind: AudioSourceKind = 'none';
  playback: PlaybackState = 'idle';
  currentBuiltinId: string = 'aurora-chords';
  sensitivity = 1;

  builtins: BuiltinDef[] = [];
  builtinBuffers: Map<string, AudioBuffer> = new Map();

  onStateChange: (() => void) | null = null;

  constructor() {
    this.builtins = this.createBuiltinDefs();
  }

  protected emit() { this.onStateChange?.(); }

  async ensureContext(): Promise<AudioContext> {
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(this.ctx.destination);

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.82;
      this.analyser.minDecibels = -90;
      this.analyser.maxDecibels = -10;

      this.analyserTime = this.ctx.createAnalyser();
      this.analyserTime.fftSize = 2048;
      this.analyserTime.smoothingTimeConstant = 0.2;

      // analyser is fed by sources; analyser connects to nothing (it taps) except we also connect analyser to analyserTime? no.
      // We'll connect sources -> analyser -> (master for audible sources) and also analyser -> analyserTime is wrong.
      // Instead: source -> analyser -> master (audible) OR source -> analyser (mic, no master).
      // analyserTime will be same node as analyser for time domain reads (AnalyserNode provides both).
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
      this.timeData = new Float32Array(this.analyser.fftSize);
    }
    if (this.ctx.state === 'suspended') {
      try { await this.ctx.resume(); } catch { /* handled by caller */ }
    }
    return this.ctx;
  }

  protected createBuiltinDefs(): BuiltinDef[] {
    return [
      {
        id: 'aurora-chords',
        name: 'Aurora Chords (music)',
        description: 'A gentle, layered synth pad with evolving harmonies. Generated locally.',
        duration: 16,
        render: async (off) => {
          const dur = 16;
          const master = off.createGain();
          master.gain.value = 0.55;
          const filter = off.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.value = 2200;
          filter.Q.value = 0.5;
          filter.connect(master);
          master.connect(off.destination);

          const chords: number[][] = [
            [130.81, 196.00, 261.63, 329.63], // C
            [110.00, 164.81, 220.00, 277.18], // A
            [146.83, 220.00, 293.66, 349.23], // D
            [98.00, 146.83, 196.00, 246.94],  // G
          ];
          const step = dur / chords.length;
          chords.forEach((chord, ci) => {
            const t0 = ci * step;
            chord.forEach((freq, i) => {
              const osc = off.createOscillator();
              const g = off.createGain();
              osc.type = i === 0 ? 'sine' : (i === 3 ? 'triangle' : 'sine');
              osc.frequency.value = freq;
              // slight detune for warmth
              osc.detune.value = (i - 1.5) * 4;
              const attack = 0.8;
              const release = 1.2;
              g.gain.setValueAtTime(0.0001, t0);
              g.gain.linearRampToValueAtTime(0.12 / (1 + i * 0.15), t0 + attack);
              g.gain.setValueAtTime(0.12 / (1 + i * 0.15), t0 + step - release);
              g.gain.linearRampToValueAtTime(0.0001, Math.min(dur, t0 + step + 0.1));
              osc.connect(g);
              g.connect(filter);
              osc.start(t0);
              osc.stop(Math.min(dur, t0 + step + 0.2));
            });
          });
          // gentle high shimmer
          const shimmer = off.createOscillator();
          const sg = off.createGain();
          shimmer.type = 'sine';
          shimmer.frequency.value = 1046.5;
          sg.gain.value = 0.0001;
          for (let i = 0; i < dur; i += 2) {
            sg.gain.setValueAtTime(0.0001, i);
            sg.gain.linearRampToValueAtTime(0.015, i + 0.3);
            sg.gain.linearRampToValueAtTime(0.0001, i + 1.6);
          }
          shimmer.connect(sg); sg.connect(filter);
          shimmer.start(0); shimmer.stop(dur);
        }
      },
      {
        id: 'steady-hum',
        name: 'Steady Hum (voice-like)',
        description: 'A steady humming tone with natural harmonics. Generated locally.',
        duration: 10,
        render: async (off) => {
          const dur = 10;
          const master = off.createGain();
          master.gain.value = 0.5;
          const lp = off.createBiquadFilter();
          lp.type = 'lowpass'; lp.frequency.value = 1800; lp.Q.value = 0.7;
          lp.connect(master); master.connect(off.destination);

          // Fundamental + harmonics like a hum
          const fundamental = 180; // ~F#3
          const harmonics = [
            { mult: 1, gain: 0.22, type: 'sine' as OscillatorType },
            { mult: 2, gain: 0.11, type: 'sine' as OscillatorType },
            { mult: 3, gain: 0.06, type: 'sine' as OscillatorType },
            { mult: 4, gain: 0.03, type: 'sine' as OscillatorType },
            { mult: 5, gain: 0.015, type: 'sine' as OscillatorType },
          ];
          harmonics.forEach(h => {
            const osc = off.createOscillator();
            const g = off.createGain();
            osc.type = h.type;
            osc.frequency.value = fundamental * h.mult;
            // gentle vibrato
            const vib = off.createOscillator();
            const vibGain = off.createGain();
            vib.frequency.value = 4.5;
            vibGain.gain.value = h.mult * 1.5;
            vib.connect(vibGain); vibGain.connect(osc.frequency);
            vib.start(0); vib.stop(dur);

            g.gain.setValueAtTime(0.0001, 0);
            g.gain.linearRampToValueAtTime(h.gain, 0.6);
            // slight swell
            g.gain.linearRampToValueAtTime(h.gain * 1.1, 4);
            g.gain.linearRampToValueAtTime(h.gain * 0.95, 7);
            g.gain.linearRampToValueAtTime(0.0001, dur);
            osc.connect(g); g.connect(lp);
            osc.start(0); osc.stop(dur);
          });
          // soft breath noise
          const noiseBuf = off.createBuffer(1, off.sampleRate * dur, off.sampleRate);
          const data = noiseBuf.getChannelData(0);
          for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 0.3;
          const noise = off.createBufferSource();
          noise.buffer = noiseBuf;
          const bp = off.createBiquadFilter();
          bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.8;
          const ng = off.createGain();
          ng.gain.setValueAtTime(0.0001, 0);
          ng.gain.linearRampToValueAtTime(0.015, 0.8);
          ng.gain.setValueAtTime(0.015, dur - 0.8);
          ng.gain.linearRampToValueAtTime(0.0001, dur);
          noise.connect(bp); bp.connect(ng); ng.connect(lp);
          noise.start(0); noise.stop(dur);
        }
      },
      {
        id: 'soft-rhythm',
        name: 'Soft Rhythm (percussive)',
        description: 'Gentle percussive clicks and tones with clear transients. Generated locally.',
        duration: 12,
        render: async (off) => {
          const dur = 12;
          const master = off.createGain();
          master.gain.value = 0.6;
          master.connect(off.destination);
          const bpm = 96;
          const step = 60 / bpm;
          // kick-like soft thumps
          for (let t = 0; t < dur; t += step * 2) {
            const osc = off.createOscillator();
            const g = off.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(120, t);
            osc.frequency.exponentialRampToValueAtTime(45, t + 0.18);
            g.gain.setValueAtTime(0.0001, t);
            g.gain.linearRampToValueAtTime(0.35, t + 0.008);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
            osc.connect(g); g.connect(master);
            osc.start(t); osc.stop(t + 0.4);
          }
          // soft clicks
          for (let t = step; t < dur; t += step * 2) {
            const noiseBuf = off.createBuffer(1, Math.floor(off.sampleRate * 0.05), off.sampleRate);
            const data = noiseBuf.getChannelData(0);
            for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
            const src = off.createBufferSource();
            src.buffer = noiseBuf;
            const hp = off.createBiquadFilter();
            hp.type = 'highpass'; hp.frequency.value = 1800;
            const g = off.createGain();
            g.gain.value = 0.18;
            src.connect(hp); hp.connect(g); g.connect(master);
            src.start(t);
          }
          // melodic pings
          const notes = [523.25, 659.25, 783.99, 659.25, 587.33, 659.25, 523.25, 392.0];
          notes.forEach((freq, i) => {
            const t = i * step * 1.5;
            if (t > dur - 0.5) return;
            const osc = off.createOscillator();
            const g = off.createGain();
            osc.type = 'sine';
            osc.frequency.value = freq;
            g.gain.setValueAtTime(0.0001, t);
            g.gain.linearRampToValueAtTime(0.12, t + 0.01);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
            osc.connect(g); g.connect(master);
            osc.start(t); osc.stop(t + 0.9);
          });
        }
      }
    ];
  }

  async getBuiltinBuffer(id: string): Promise<AudioBuffer> {
    const cached = this.builtinBuffers.get(id);
    if (cached) return cached;
    const def = this.builtins.find(b => b.id === id);
    if (!def) throw new Error(`Unknown built-in sound: ${id}`);
    const sampleRate = 44100;
    const off = new OfflineAudioContext(2, Math.ceil(def.duration * sampleRate), sampleRate);
    await def.render(off);
    const buffer = await off.startRendering();
    this.builtinBuffers.set(id, buffer);
    return buffer;
  }

  getBuiltinList() { return this.builtins.map(b => ({ id: b.id, name: b.name, description: b.description })); }

  protected connectAudible(node: AudioNode) {
    if (!this.analyser || !this.master) return;
    node.connect(this.analyser);
    this.analyser.connect(this.master);
  }
  protected connectSilentTap(node: AudioNode) {
    // For mic: tap to analyser only, NEVER to destination/master.
    if (!this.analyser) return;
    node.connect(this.analyser);
    // ensure analyser is disconnected from master when in mic-only mode
    try { this.analyser.disconnect(this.master!); } catch { /* ok */ }
  }
  protected disconnectAnalyserFromMaster() {
    if (!this.analyser || !this.master) return;
    try { this.analyser.disconnect(this.master); } catch { /* not connected */ }
  }

  protected stopBufferSource() {
    if (this.bufferSource) {
      try { this.bufferSource.onended = null; this.bufferSource.stop(); } catch { /* */ }
      try { this.bufferSource.disconnect(); } catch { /* */ }
      this.bufferSource = null;
    }
    if (this.bufferGain) {
      try { this.bufferGain.disconnect(); } catch { /* */ }
      this.bufferGain = null;
    }
  }

  async playBuiltin(id: string, opts: { loop?: boolean; restart?: boolean } = {}) {
    await this.ensureContext();
    this.stopTone();
    this.stopMicrophone();
    this.stopBufferSource();
    this.disconnectAnalyserFromMaster();
    const buffer = await this.getBuiltinBuffer(id);
    this.currentBuffer = buffer;
    this.currentBuiltinId = id;
    this.bufferDuration = buffer.duration;
    this.bufferLoop = opts.loop ?? true;
    this.bufferPauseOffset = opts.restart ? 0 : this.bufferPauseOffset;
    await this.startBufferPlayback(this.bufferPauseOffset);
    this.sourceKind = 'builtin';
    this.playback = 'playing';
    this.emit();
  }

  protected async startBufferPlayback(offset: number) {
    if (!this.ctx || !this.analyser || !this.master || !this.currentBuffer) return;
    this.stopBufferSource();
    const src = this.ctx.createBufferSource();
    src.buffer = this.currentBuffer;
    src.loop = this.bufferLoop;
    const gain = this.ctx.createGain();
    gain.gain.value = 1;
    src.connect(gain);
    gain.connect(this.analyser);
    // make sure analyser feeds master for audible playback
    try { this.analyser.disconnect(this.master); } catch { /* */ }
    this.analyser.connect(this.master);
    this.bufferSource = src;
    this.bufferGain = gain;
    this.bufferStartTime = this.ctx.currentTime - offset;
    src.onended = () => {
      // If we stopped manually or paused, ignore. If natural end (non-loop), update state.
      if (this.playback === 'playing' && !this.bufferLoop && this.sourceKind === 'builtin' || this.sourceKind === 'upload') {
        // natural end
        if (this.bufferSource === src) {
          this.playback = 'stopped';
          this.bufferPauseOffset = 0;
          this.emit();
        }
      }
    };
    src.start(0, Math.max(0, offset));
  }

  async pause() {
    if (!this.ctx) return;
    if ((this.sourceKind === 'builtin' || this.sourceKind === 'upload') && this.playback === 'playing') {
      this.bufferPauseOffset = (this.ctx.currentTime - this.bufferStartTime) % (this.bufferDuration || 1);
      if (this.bufferPauseOffset < 0) this.bufferPauseOffset = 0;
      this.stopBufferSource();
      this.playback = 'paused';
      this.emit();
    } else if (this.sourceKind === 'tone' && this.playback === 'playing') {
      // suspend tone by ramping gain
      if (this.toneGain && this.ctx) {
        this.toneGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
      }
      this.playback = 'paused';
      this.emit();
    } else if (this.sourceKind === 'mic' && this.playback === 'playing') {
      // pause mic visualization by disconnecting tap (keep stream? easier to just mark paused and stop processing)
      // We'll keep the stream alive but stop analysis feed.
      if (this.micSource && this.analyser) {
        try { this.micSource.disconnect(this.analyser); } catch { /* */ }
      }
      this.playback = 'paused';
      this.emit();
    }
  }

  async resume() {
    if (!this.ctx) await this.ensureContext();
    if ((this.sourceKind === 'builtin' || this.sourceKind === 'upload') && this.playback === 'paused') {
      await this.startBufferPlayback(this.bufferPauseOffset);
      this.playback = 'playing';
      this.emit();
    } else if (this.sourceKind === 'tone' && this.playback === 'paused') {
      if (this.toneGain && this.ctx) {
        this.toneGain.gain.setTargetAtTime(this.toneVol, this.ctx.currentTime, 0.03);
      }
      this.playback = 'playing';
      this.emit();
    } else if (this.sourceKind === 'mic' && this.playback === 'paused') {
      if (this.micSource && this.analyser) {
        try { this.micSource.connect(this.analyser); } catch { /* */ }
      }
      this.playback = 'playing';
      this.emit();
    } else if (this.sourceKind === 'none') {
      // keep preview
      this.emit();
    }
  }

  async togglePlayPause() {
    if (this.playback === 'playing') await this.pause();
    else await this.resume();
  }

  async stopPlayback() {
    this.stopBufferSource();
    this.stopTone();
    this.bufferPauseOffset = 0;
    if (this.playback !== 'idle') this.playback = 'stopped';
    this.emit();
  }

  // ---- Microphone ----
  async startMicrophone(): Promise<void> {
    await this.ensureContext();
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone access is not supported in this browser.');
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false
        }
      });
    } catch (err) {
      const e = err as DOMException;
      if (e?.name === 'NotAllowedError' || e?.name === 'PermissionDeniedError') {
        throw new Error('Microphone permission was denied. You can still use a built-in sound or upload an audio file.');
      }
      if (e?.name === 'NotFoundError' || e?.name === 'DevicesNotFoundError') {
        throw new Error('No microphone was found. You can still use a built-in sound or upload an audio file.');
      }
      throw new Error('Could not access the microphone. You can still use a built-in sound or upload an audio file.');
    }

    // Stop any playing audible source to avoid confusion; keep things clear.
    this.stopBufferSource();
    this.stopTone();
    this.disconnectAnalyserFromMaster();
    // stop previous mic if any
    this.stopMicrophoneTracks();

    this.micStream = stream;
    this.micSource = this.ctx!.createMediaStreamSource(stream);
    this.micGain = this.ctx!.createGain();
    this.micGain.gain.value = 0; // NEVER route to speakers
    this.micSource.connect(this.analyser!);
    // DO NOT connect analyser to master. DO NOT connect micGain to destination.
    // micGain is unused except as a safety dead-end if needed.
    this.sourceKind = 'mic';
    this.playback = 'playing';

    // If the track ends (user/device), update state.
    stream.getAudioTracks().forEach(track => {
      track.onended = () => {
        if (this.sourceKind === 'mic') {
          this.stopMicrophone();
          this.playback = 'stopped';
          this.sourceKind = 'none';
          this.emit();
        }
      };
    });
    this.emit();
  }

  protected stopMicrophoneTracks() {
    if (this.micStream) {
      this.micStream.getTracks().forEach(t => { try { t.stop(); } catch { /* */ } });
      this.micStream = null;
    }
    if (this.micSource) {
      try { this.micSource.disconnect(); } catch { /* */ }
      this.micSource = null;
    }
    if (this.micGain) {
      try { this.micGain.disconnect(); } catch { /* */ }
      this.micGain = null;
    }
  }

  stopMicrophone() {
    const wasMic = this.sourceKind === 'mic' || !!this.micStream;
    this.stopMicrophoneTracks();
    if (wasMic) {
      this.disconnectAnalyserFromMaster();
      if (this.sourceKind === 'mic') {
        this.sourceKind = 'none';
        this.playback = 'idle';
      }
      this.emit();
    }
  }

  isMicActive(): boolean {
    return !!this.micStream && this.micStream.getAudioTracks().some(t => t.readyState === 'live');
  }

  // ---- Upload ----
  async playUploadedFile(file: File) {
    await this.ensureContext();
    const maxBytes = 50 * 1024 * 1024; // 50MB
    if (file.size > maxBytes) {
      throw new Error('That file is a bit large (over 50 MB). Please choose a smaller audio file.');
    }
    // Basic type check
    const nameOk = /\.(mp3|wav|ogg|m4a|aac|flac|opus|webm)$/i.test(file.name);
    const typeOk = !file.type || file.type.startsWith('audio/') || file.type === 'video/webm' || file.type === 'application/ogg';
    if (!nameOk && !typeOk) {
      throw new Error('That file type is not supported. Please choose an audio file (MP3, WAV, OGG, M4A, etc.).');
    }
    const arrayBuffer = await file.arrayBuffer();
    let buffer: AudioBuffer;
    try {
      // decodeAudioData may detach the buffer in some browsers; slice for safety
      buffer = await this.ctx!.decodeAudioData(arrayBuffer.slice(0));
    } catch {
      throw new Error('This audio file could not be decoded by your browser. Try a common format like MP3 or WAV.');
    }
    this.stopTone();
    this.stopMicrophone(); // release mic if switching to file
    this.stopBufferSource();
    this.disconnectAnalyserFromMaster();
    this.currentBuffer = buffer;
    this.bufferDuration = buffer.duration;
    this.bufferLoop = true;
    this.bufferPauseOffset = 0;
    this.sourceKind = 'upload';
    await this.startBufferPlayback(0);
    this.playback = 'playing';
    this.emit();
  }

  // ---- Tone generator ----
  async startTone(freq: number, volume01: number, type: 'pure' | 'rich') {
    await this.ensureContext();
    this.stopBufferSource();
    this.stopMicrophone();
    this.disconnectAnalyserFromMaster();

    this.toneFreq = freq;
    this.toneVol = clamp(volume01, 0, 0.8);
    this.toneType = type;
    this.sourceKind = 'tone';

    // Rebuild tone graph
    this.stopToneNodes();
    const ctx = this.ctx!;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(this.toneVol, ctx.currentTime + 0.08);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 6000;
    filter.Q.value = 0.2;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    osc.connect(filter);

    let osc2: OscillatorNode | null = null;
    let osc3: OscillatorNode | null = null;
    if (type === 'rich') {
      // Add harmonics for a richer tone
      osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(freq * 2, ctx.currentTime);
      const g2 = ctx.createGain();
      g2.gain.value = 0.33;
      osc2.connect(g2); g2.connect(filter);

      osc3 = ctx.createOscillator();
      osc3.type = 'sine';
      osc3.frequency.setValueAtTime(freq * 3, ctx.currentTime);
      const g3 = ctx.createGain();
      g3.gain.value = 0.16;
      osc3.connect(g3); g3.connect(filter);

      // slight fifth for color
      const osc4 = ctx.createOscillator();
      osc4.type = 'triangle';
      osc4.frequency.setValueAtTime(freq * 1.5, ctx.currentTime);
      const g4 = ctx.createGain();
      g4.gain.value = 0.06;
      osc4.connect(g4); g4.connect(filter);
      osc4.start();
      // store on osc3? we'll just track main 3; extras will be stopped by disconnect/gc when gain node goes
      // Better track them: attach to (this as any)
      (this as any)._toneOsc4 = osc4;
      (this as any)._toneG4 = g4;
    }

    filter.connect(gain);
    gain.connect(this.analyser!);
    try { this.analyser!.disconnect(this.master!); } catch { /* */ }
    this.analyser!.connect(this.master!);

    osc.start();
    osc2?.start();
    osc3?.start();

    this.toneOsc = osc;
    this.toneOsc2 = osc2;
    this.toneOsc3 = osc3;
    this.toneGain = gain;
    this.toneFilter = filter;
    this.playback = 'playing';
    this.emit();
  }

  async updateTone(freq: number, volume01: number) {
    this.toneFreq = freq;
    this.toneVol = clamp(volume01, 0, 0.8);
    if (!this.ctx || !this.toneGain) return;
    const t = this.ctx.currentTime;
    this.toneGain.gain.setTargetAtTime(this.playback === 'paused' ? 0 : this.toneVol, t, 0.04);
    if (this.toneOsc) this.toneOsc.frequency.setTargetAtTime(freq, t, 0.03);
    if (this.toneOsc2) this.toneOsc2.frequency.setTargetAtTime(freq * 2, t, 0.03);
    if (this.toneOsc3) this.toneOsc3.frequency.setTargetAtTime(freq * 3, t, 0.03);
    const osc4 = (this as any)._toneOsc4 as OscillatorNode | undefined;
    if (osc4) osc4.frequency.setTargetAtTime(freq * 1.5, t, 0.03);
  }

  protected stopToneNodes() {
    const stopOsc = (o: OscillatorNode | null) => {
      if (!o) return;
      try { o.stop(); } catch { /* */ }
      try { o.disconnect(); } catch { /* */ }
    };
    stopOsc(this.toneOsc); this.toneOsc = null;
    stopOsc(this.toneOsc2); this.toneOsc2 = null;
    stopOsc(this.toneOsc3); this.toneOsc3 = null;
    const osc4 = (this as any)._toneOsc4 as OscillatorNode | undefined;
    if (osc4) { try { osc4.stop(); } catch {} try { osc4.disconnect(); } catch {} (this as any)._toneOsc4 = null; }
    if (this.toneGain) { try { this.toneGain.disconnect(); } catch {} this.toneGain = null; }
    if (this.toneFilter) { try { this.toneFilter.disconnect(); } catch {} this.toneFilter = null; }
  }

  stopTone() {
    const wasTone = this.sourceKind === 'tone' || !!this.toneOsc;
    this.stopToneNodes();
    if (wasTone) {
      if (this.sourceKind === 'tone') {
        this.playback = 'stopped';
        this.sourceKind = 'none';
      }
      this.emit();
    }
  }

  async suspendContext() {
    if (this.ctx && this.ctx.state === 'running') {
      try { await this.ctx.suspend(); } catch { /* */ }
    }
  }
  async resumeContext() {
    if (this.ctx && this.ctx.state === 'suspended') {
      try { await this.ctx.resume(); } catch { /* */ }
    }
  }

  // ---- Analysis snapshot ----
  getSnapshot(): AudioSnapshot {
    if (!this.analyser) {
      return { waveform: this.timeData, frequency: this.freqData, rms: 0, peak: 0, low: 0, mid: 0, high: 0, bands: { low: 0, mid: 0, high: 0 } };
    }
    // Ensure buffers match
    const binCount = this.analyser.frequencyBinCount;
    if (this.freqData.length !== binCount) this.freqData = new Uint8Array(binCount);
    if (this.timeData.length !== this.analyser.fftSize) this.timeData = new Float32Array(this.analyser.fftSize);

    this.analyser.getByteFrequencyData(this.freqData as any);
    this.analyser.getFloatTimeDomainData(this.timeData as any);

    // RMS / peak from time domain
    let sumSq = 0;
    let peak = 0;
    for (let i = 0; i < this.timeData.length; i++) {
      const v = this.timeData[i];
      sumSq += v * v;
      const av = Math.abs(v);
      if (av > peak) peak = av;
    }
    const rms = Math.sqrt(sumSq / this.timeData.length);

    // Frequency bands (approximate Hz mapping)
    const nyquist = (this.ctx?.sampleRate || 44100) / 2;
    const binHz = nyquist / binCount;
    const lowEnd = Math.max(1, Math.floor(250 / binHz));
    const midEnd = Math.max(lowEnd + 1, Math.floor(2000 / binHz));
    const highEnd = Math.max(midEnd + 1, Math.floor(12000 / binHz));
    const avg = (from: number, to: number) => {
      let s = 0; const n = Math.max(1, to - from);
      for (let i = from; i < to && i < this.freqData.length; i++) s += this.freqData[i] / 255;
      return s / n;
    };
    const low = avg(1, lowEnd);
    const mid = avg(lowEnd, midEnd);
    const high = avg(midEnd, Math.min(highEnd, this.freqData.length));

    // Smooth
    const k = 0.18;
    const kFast = 0.28;
    this.smoothRms += (rms - this.smoothRms) * kFast;
    this.smoothPeak += (peak - this.smoothPeak) * kFast;
    this.smoothLow += (low - this.smoothLow) * k;
    this.smoothMid += (mid - this.smoothMid) * k;
    this.smoothHigh += (high - this.smoothHigh) * k;

    const sens = this.sensitivity;
    return {
      waveform: this.timeData,
      frequency: this.freqData,
      rms: clamp(this.smoothRms * sens * 2.2, 0, 1),
      peak: clamp(this.smoothPeak * sens * 1.8, 0, 1),
      low: clamp(this.smoothLow * sens, 0, 1),
      mid: clamp(this.smoothMid * sens, 0, 1),
      high: clamp(this.smoothHigh * sens, 0, 1),
      bands: { low: clamp(this.smoothLow * sens, 0, 1), mid: clamp(this.smoothMid * sens, 0, 1), high: clamp(this.smoothHigh * sens, 0, 1) }
    };
  }

  getSourceLabel(): string {
    switch (this.sourceKind) {
      case 'builtin': {
        const b = this.builtins.find(x => x.id === this.currentBuiltinId);
        return b ? b.name : 'Built-in sound';
      }
      case 'mic': return 'Microphone (local only)';
      case 'upload': return 'Uploaded audio (local only)';
      case 'tone': return this.toneType === 'pure' ? `Pure tone (${Math.round(this.toneFreq)} Hz)` : `Richer tone (${Math.round(this.toneFreq)} Hz)`;
      default: return 'Silent preview';
    }
  }
}

export type AudioEngineApp = AudioEngine;
export function createAudioEngine(): AudioEngine { return new AudioEngine(); }
