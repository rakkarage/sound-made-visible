import * as THREE from 'three';
import type { AudioSnapshot } from './audio';

export type Mode = 'sculpture' | 'wave' | 'resonance';
export type Quality = 'auto' | 'high' | 'medium' | 'low';

interface QualitySettings {
  dpr: number;
  particles: number;
  ribbonPoints: number;
  ribbonCount: number;
  grainCount: number;
  bloom: boolean;
}

function clamp(v: number, a: number, b: number) { return Math.max(a, Math.min(b, v)); }
function lerp(a: number, b: number, t: number) { return a + (b - a) * t; }

function pickQuality(q: Quality): QualitySettings {
  const isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) || window.innerWidth < 720;
  const cores = navigator.hardwareConcurrency || 4;
  const mem = (navigator as any).deviceMemory || 4;
  let tier: 'high' | 'medium' | 'low' = 'high';
  if (q === 'auto') {
    if (isMobile || cores <= 4 || mem <= 4) tier = 'medium';
    if (isMobile && (cores <= 4 || mem <= 3)) tier = 'low';
  } else {
    tier = q;
  }
  if (tier === 'high') return { dpr: Math.min(window.devicePixelRatio || 1, 2), particles: 5200, ribbonPoints: 220, ribbonCount: 10, grainCount: 14000, bloom: true };
  if (tier === 'medium') return { dpr: Math.min(window.devicePixelRatio || 1, 1.5), particles: 3000, ribbonPoints: 160, ribbonCount: 7, grainCount: 9000, bloom: false };
  return { dpr: 1, particles: 1600, ribbonPoints: 110, ribbonCount: 5, grainCount: 5000, bloom: false };
}

export class VisualApp {
  canvas: HTMLCanvasElement;
  renderer: THREE.WebGLRenderer | null = null;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  clock = new THREE.Clock();
  mode: Mode = 'sculpture';
  quality: Quality = 'auto';
  settings: QualitySettings;
  width = 1;
  height = 1;
  time = 0;
  paused = false;
  hidden = false;
  motionIntensity: 'standard' | 'low' | 'off' = 'standard';
  sensitivity = 1;
  reducedMotion = false;

  // Groups
  sculptureGroup = new THREE.Group();
  waveGroup = new THREE.Group();
  resonanceGroup = new THREE.Group();

  // Sculpture
  particlesGeom: THREE.BufferGeometry | null = null;
  particlesMat: THREE.ShaderMaterial | null = null;
  particlePositions: Float32Array | null = null;
  particleBase: Float32Array | null = null;
  particleSeeds: Float32Array | null = null;
  particleColors: Float32Array | null = null;
  ribbons: THREE.Line[] = [];
  ribbonGeoms: THREE.BufferGeometry[] = [];
  ribbonBase: Float32Array[] = [];

  // Wave
  waveLine: THREE.Line | null = null;
  waveGeom: THREE.BufferGeometry | null = null;
  spectrumBars: THREE.InstancedMesh | null = null;
  spectrumDummy = new THREE.Object3D();
  spectrumCount = 128;
  waveGrid: THREE.GridHelper | null = null;
  waveLabelPlane: THREE.Mesh | null = null;
  spatialPoints: THREE.Points | null = null;
  spatialGeom: THREE.BufferGeometry | null = null;
  spatialEnabled = false;
  waterfallLines: THREE.Line[] = [];
  waterfallGeoms: THREE.BufferGeometry[] = [];
  waterfallHistory: number[][] = [];

  // Resonance
  plateMesh: THREE.Mesh | null = null;
  plateGeom: THREE.PlaneGeometry | null = null;
  plateMat: THREE.ShaderMaterial | null = null;
  grainPoints: THREE.Points | null = null;
  grainGeom: THREE.BufferGeometry | null = null;
  grainMat: THREE.ShaderMaterial | null = null;
  grainPos: Float32Array | null = null;
  grainVel: Float32Array | null = null;
  grainSeed: Float32Array | null = null;
  modeM = 2;
  modeN = 3;
  modeTransition = 1;
  targetM = 2;
  targetN = 3;
  plateSize = 5.2;

  // Shared
  ambient: THREE.AmbientLight | null = null;
  keyLight: THREE.DirectionalLight | null = null;
  fillLight: THREE.PointLight | null = null;
  bgStars: THREE.Points | null = null;

  // Fallback
  fallback2D: HTMLCanvasElement | null = null;
  fallbackCtx: CanvasRenderingContext2D | null = null;
  webglAvailable = true;

  // Frame callback
  onFps?: (fps: number) => void;
  frameCount = 0;
  fpsAccum = 0;

  constructor(canvas: HTMLCanvasElement, fallbackCanvas?: HTMLCanvasElement | null) {
    this.canvas = canvas;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x070a12, 0.035);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    this.camera.position.set(0, 1.2, 8.5);
    this.settings = pickQuality('auto');
    this.fallback2D = fallbackCanvas || null;
    this.fallbackCtx = this.fallback2D?.getContext('2d') || null;

    this.initRenderer();
    this.initLights();
    this.initBackgroundStars();
    this.initSculpture();
    this.initWave();
    this.initResonance();
    this.setMode('sculpture');
    this.handleResize();
    window.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', this.handleVisibility);
  }

  private initRenderer() {
    // Probe WebGL support without locking the canvas to a failed context type.
    const probe = document.createElement('canvas');
    const gl2 = probe.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) as WebGL2RenderingContext | null;
    const gl1 = gl2 ? null : (probe.getContext('webgl', { failIfMajorPerformanceCaveat: false }) || probe.getContext('experimental-webgl', { failIfMajorPerformanceCaveat: false })) as WebGLRenderingContext | null;
    const hasGl = !!(gl2 || gl1);
    // release probe
    try { (gl2 as any)?.getExtension?.('WEBGL_lose_context')?.loseContext?.(); } catch {}
    try { (gl1 as any)?.getExtension?.('WEBGL_lose_context')?.loseContext?.(); } catch {}

    if (!hasGl) {
      console.warn('WebGL unavailable, using 2D fallback');
      this.renderer = null;
      this.webglAvailable = false;
      this.canvas.classList.add('hidden');
      document.getElementById('webgl-fallback')?.classList.remove('hidden');
      return;
    }

    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
        failIfMajorPerformanceCaveat: false,
      } as any);
      this.renderer.setPixelRatio(this.settings.dpr);
      this.renderer.setClearColor(0x000000, 0); // transparent so aurora shows
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.webglAvailable = true;
    } catch (e) {
      console.warn('WebGL renderer creation failed, using 2D fallback', e);
      this.renderer = null;
      this.webglAvailable = false;
      this.canvas.classList.add('hidden');
      const fb = document.getElementById('webgl-fallback');
      fb?.classList.remove('hidden');
      const msg = fb?.querySelector('p:last-of-type');
      if (msg) msg.textContent = `WebGL could not be initialized (${(e as Error)?.message || 'unknown error'}). You can still explore sound with the waveform and spectrum views below. Try a browser with WebGL enabled, or check about:support / WebGL settings.`;
    }
  }

  private initLights() {
    this.ambient = new THREE.AmbientLight(0xcfd8ff, 0.35);
    this.scene.add(this.ambient);
    this.keyLight = new THREE.DirectionalLight(0xdff7ff, 0.7);
    this.keyLight.position.set(3, 5, 4);
    this.scene.add(this.keyLight);
    this.fillLight = new THREE.PointLight(0x8a7cff, 1.2, 30);
    this.fillLight.position.set(-4, 2, 4);
    this.scene.add(this.fillLight);
  }

  private initBackgroundStars() {
    const count = 500;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = 18 + Math.random() * 20;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.5;
      pos[i * 3 + 2] = -8 - Math.random() * 18;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({ color: 0xe8f4ff, size: 0.035, transparent: true, opacity: 0.35, depthWrite: false });
    this.bgStars = new THREE.Points(g, m);
    this.scene.add(this.bgStars);
  }

  // ---------- SCULPTURE ----------
  private initSculpture() {
    this.sculptureGroup.clear();
    this.ribbons = [];
    this.ribbonGeoms = [];
    this.ribbonBase = [];

    const count = this.settings.particles;
    const pos = new Float32Array(count * 3);
    const base = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 4);
    const colors = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      // Volume in a flattened sphere / cloud
      const u = Math.random();
      const v = Math.random();
      const theta = 2 * Math.PI * u;
      const phi = Math.acos(2 * v - 1);
      const r = Math.pow(Math.random(), 0.45) * 2.6;
      const x = r * Math.sin(phi) * Math.cos(theta) * 1.4;
      const y = r * Math.cos(phi) * 0.9;
      const z = r * Math.sin(phi) * Math.sin(theta) * 1.1;
      base[i * 3] = x;
      base[i * 3 + 1] = y;
      base[i * 3 + 2] = z;
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      seeds[i * 4] = Math.random() * Math.PI * 2;
      seeds[i * 4 + 1] = 0.3 + Math.random() * 1.2;
      seeds[i * 4 + 2] = Math.random();
      seeds[i * 4 + 3] = Math.random();

      // Teal-violet palette
      const mix = Math.random();
      const c = new THREE.Color().setHSL(0.46 + mix * 0.28, 0.65, 0.45 + Math.random() * 0.2);
      // bias toward teal and violet
      if (mix < 0.5) c.lerp(new THREE.Color('#4dd9c8'), 0.5);
      else c.lerp(new THREE.Color('#9b8cff'), 0.55);
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.particlesGeom = geom;
    this.particlePositions = pos;
    this.particleBase = base;
    this.particleSeeds = seeds;
    this.particleColors = colors;

    this.particlesMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uSize: { value: 26.0 },
        uEnergy: { value: 0.2 },
      },
      vertexShader: `
        attribute vec3 color;
        varying vec3 vColor;
        varying float vAlpha;
        uniform float uPixelRatio;
        uniform float uSize;
        uniform float uEnergy;
        void main() {
          vColor = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float dist = max(1.0, -mv.z);
          gl_PointSize = uSize * uPixelRatio * (0.55 + uEnergy * 0.8) / dist;
          gl_PointSize = clamp(gl_PointSize, 0.5, 7.0);
          vAlpha = smoothstep(12.0, 2.0, dist) * (0.45 + uEnergy * 0.35);
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 uv = gl_PointCoord.xy - 0.5;
          float d = length(uv);
          float alpha = smoothstep(0.5, 0.08, d);
          float core = smoothstep(0.18, 0.0, d);
          vec3 col = vColor + core * 0.25;
          gl_FragColor = vec4(col, alpha * vAlpha);
        }
      `
    });

    const points = new THREE.Points(geom, this.particlesMat);
    this.sculptureGroup.add(points);

    // Ribbons
    const ribbonCount = this.settings.ribbonCount;
    const pts = this.settings.ribbonPoints;
    for (let r = 0; r < ribbonCount; r++) {
      const arr = new Float32Array(pts * 3);
      const baseArr = new Float32Array(pts * 3);
      const phase = (r / ribbonCount) * Math.PI * 2;
      const radius = 1.4 + (r % 3) * 0.35;
      const yOff = (r - ribbonCount / 2) * 0.22;
      for (let i = 0; i < pts; i++) {
        const t = i / (pts - 1);
        const angle = t * Math.PI * 2 * 1.8 + phase;
        const x = Math.cos(angle) * radius;
        const y = yOff + Math.sin(angle * 1.3 + phase) * 0.6;
        const z = Math.sin(angle) * radius * 0.7;
        baseArr[i * 3] = x; baseArr[i * 3 + 1] = y; baseArr[i * 3 + 2] = z;
        arr[i * 3] = x; arr[i * 3 + 1] = y; arr[i * 3 + 2] = z;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const color = new THREE.Color().setHSL(0.48 + (r / ribbonCount) * 0.25, 0.7, 0.6);
      if (r % 2 === 0) color.lerp(new THREE.Color('#67e6d6'), 0.35);
      else color.lerp(new THREE.Color('#b09aff'), 0.45);
      const m = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false });
      const line = new THREE.Line(g, m);
      line.userData.phase = phase;
      line.userData.radius = radius;
      line.userData.yOff = yOff;
      this.sculptureGroup.add(line);
      this.ribbons.push(line);
      this.ribbonGeoms.push(g);
      this.ribbonBase.push(baseArr);
    }

    // subtle core glow
    const coreGeom = new THREE.SphereGeometry(0.55, 24, 24);
    const coreMat = new THREE.MeshBasicMaterial({ color: 0x7eeedc, transparent: true, opacity: 0.06, blending: THREE.AdditiveBlending, depthWrite: false });
    const core = new THREE.Mesh(coreGeom, coreMat);
    core.name = 'coreGlow';
    this.sculptureGroup.add(core);

    this.scene.add(this.sculptureGroup);
  }

  // ---------- WAVE EXPLORER ----------
  private initWave() {
    this.waveGroup.clear();
    this.waterfallLines = [];
    this.waterfallGeoms = [];
    this.waterfallHistory = [];

    // Waveform line
    const waveCount = 512;
    const wavePos = new Float32Array(waveCount * 3);
    for (let i = 0; i < waveCount; i++) {
      const x = (i / (waveCount - 1) - 0.5) * 8;
      wavePos[i * 3] = x;
      wavePos[i * 3 + 1] = 1.2;
      wavePos[i * 3 + 2] = 0;
    }
    this.waveGeom = new THREE.BufferGeometry();
    this.waveGeom.setAttribute('position', new THREE.BufferAttribute(wavePos, 3));
    const waveMat = new THREE.LineBasicMaterial({ color: 0x7ff3de, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending });
    this.waveLine = new THREE.Line(this.waveGeom, waveMat);
    this.waveGroup.add(this.waveLine);

    // baseline
    const baseGeom = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-4, 1.2, 0), new THREE.Vector3(4, 1.2, 0)]);
    const baseMat = new THREE.LineBasicMaterial({ color: 0x6ea89d, transparent: true, opacity: 0.25 });
    this.waveGroup.add(new THREE.Line(baseGeom, baseMat));

    // Spectrum bars
    this.spectrumCount = 128;
    const barGeom = new THREE.BoxGeometry(0.045, 1, 0.08);
    const barMat = new THREE.MeshStandardMaterial({ color: 0x7fe8d8, emissive: 0x2a6f78, emissiveIntensity: 0.55, roughness: 0.35, metalness: 0.1, transparent: true, opacity: 0.95 });
    this.spectrumBars = new THREE.InstancedMesh(barGeom, barMat, this.spectrumCount);
    this.spectrumBars.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < this.spectrumCount; i++) {
      this.spectrumDummy.position.set((i / (this.spectrumCount - 1) - 0.5) * 8, -1.2, 0);
      this.spectrumDummy.scale.set(1, 0.05, 1);
      this.spectrumDummy.updateMatrix();
      this.spectrumBars.setMatrixAt(i, this.spectrumDummy.matrix);
      const c = new THREE.Color().setHSL(0.45 + (i / this.spectrumCount) * 0.25, 0.7, 0.58);
      this.spectrumBars.setColorAt(i, c);
    }
    this.spectrumBars.instanceColor!.needsUpdate = true;
    this.waveGroup.add(this.spectrumBars);

    // floor grid
    this.waveGrid = new THREE.GridHelper(10, 20, 0x3e8f86, 0x1f3a42);
    this.waveGrid.position.y = -1.75;
    (this.waveGrid.material as THREE.Material).transparent = true;
    (this.waveGrid.material as THREE.Material).opacity = 0.18;
    this.waveGroup.add(this.waveGrid);

    // Axis labels as simple sprites via canvas textures
    this.waveGroup.add(this.makeLabel('Waveform (signal over time)', 0, 2.25, 0, 0.42));
    this.waveGroup.add(this.makeLabel('Spectrum (frequency content)', 0, -0.25, 0, 0.38));
    this.waveGroup.add(this.makeLabel('low', -3.9, -1.95, 0, 0.22));
    this.waveGroup.add(this.makeLabel('high', 3.9, -1.95, 0, 0.22));
    this.waveGroup.add(this.makeLabel('time →', 3.4, 0.95, 0, 0.2));

    // Spatial waterfall (optional)
    const spatialCount = 64;
    const histLen = 40;
    for (let h = 0; h < histLen; h++) {
      const arr = new Float32Array(spatialCount * 3);
      for (let i = 0; i < spatialCount; i++) {
        arr[i * 3] = (i / (spatialCount - 1) - 0.5) * 6;
        arr[i * 3 + 1] = -0.2;
        arr[i * 3 + 2] = -h * 0.16;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const m = new THREE.LineBasicMaterial({ color: new THREE.Color().setHSL(0.52 + h * 0.004, 0.6, 0.55), transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending });
      const line = new THREE.Line(g, m);
      line.visible = false;
      this.waveGroup.add(line);
      this.waterfallLines.push(line);
      this.waterfallGeoms.push(g);
      this.waterfallHistory.push(new Array(spatialCount).fill(0));
    }

    this.scene.add(this.waveGroup);
  }

  private makeLabel(text: string, x: number, y: number, z: number, scale = 0.4): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 96;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = '28px "DM Sans", sans-serif';
    ctx.fillStyle = '#dceae6';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.72, depthWrite: false });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(x, y, z);
    sprite.scale.set(scale * 6, scale * 1.1, 1);
    return sprite;
  }

  // ---------- RESONANCE ----------
  private initResonance() {
    this.resonanceGroup.clear();

    const size = this.plateSize;
    const seg = 120;
    this.plateGeom = new THREE.PlaneGeometry(size, size, seg, seg);
    this.plateGeom.rotateX(-Math.PI / 2);

    this.plateMat = new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uM: { value: this.modeM },
        uN: { value: this.modeN },
        uAmp: { value: 0.22 },
        uSize: { value: size },
      },
      vertexShader: `
        uniform float uTime;
        uniform float uM;
        uniform float uN;
        uniform float uAmp;
        uniform float uSize;
        varying vec2 vUv2;
        varying float vDisp;
        void main() {
          vUv2 = uv;
          vec3 p = position;
          float L = uSize;
          float x = (uv.x) * L;
          float y = (uv.y) * L;
          float w = sin(uM * 3.14159265 * x / L) * sin(uN * 3.14159265 * y / L);
          float disp = w * sin(uTime * 2.4) * uAmp;
          p.y += disp;
          vDisp = w;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv2;
        varying float vDisp;
        uniform float uM;
        uniform float uN;
        void main() {
          float d = abs(vDisp);
          vec3 base = vec3(0.05, 0.09, 0.12);
          vec3 cyan = vec3(0.20, 0.55, 0.56);
          vec3 violet = vec3(0.34, 0.28, 0.62);
          float edge = smoothstep(0.48, 0.5, abs(vUv2.x - 0.5)) + smoothstep(0.48, 0.5, abs(vUv2.y - 0.5));
          vec3 col = mix(base, cyan, d * 0.45);
          col = mix(col, violet, smoothstep(0.2, 0.9, vUv2.y) * 0.18);
          // node lines hint (subtle)
          float node = smoothstep(0.06, 0.0, d);
          col += vec3(0.10, 0.18, 0.22) * node * 0.25;
          col += edge * 0.04;
          float alpha = 0.78;
          gl_FragColor = vec4(col, alpha);
        }
      `
    });
    this.plateMesh = new THREE.Mesh(this.plateGeom, this.plateMat);
    this.plateMesh.position.y = -0.5;
    this.resonanceGroup.add(this.plateMesh);

    // Plate frame
    const frameGeom = new THREE.EdgesGeometry(new THREE.BoxGeometry(size + 0.12, 0.12, size + 0.12));
    const frameMat = new THREE.LineBasicMaterial({ color: 0x6f9aa0, transparent: true, opacity: 0.25 });
    const frame = new THREE.LineSegments(frameGeom, frameMat);
    frame.position.y = -0.56;
    this.resonanceGroup.add(frame);

    // Grains
    const count = this.settings.grainCount;
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count * 2);
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * size * 0.96;
      pos[i * 3 + 1] = -0.42;
      pos[i * 3 + 2] = (Math.random() - 0.5) * size * 0.96;
      vel[i * 2] = 0;
      vel[i * 2 + 1] = 0;
      seed[i] = Math.random();
    }
    this.grainPos = pos;
    this.grainVel = vel;
    this.grainSeed = seed;
    this.grainGeom = new THREE.BufferGeometry();
    this.grainGeom.setAttribute('position', new THREE.BufferAttribute(pos, 3));

    this.grainMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: `
        uniform float uPixelRatio;
        varying float vGlow;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = 2.2 * uPixelRatio * (1.0 / max(0.8, -mv.z * 0.35));
          gl_PointSize = clamp(gl_PointSize, 0.8, 3.5);
          vGlow = 1.0;
        }
      `,
      fragmentShader: `
        varying float vGlow;
        void main() {
          vec2 uv = gl_PointCoord.xy - 0.5;
          float d = length(uv);
          float a = smoothstep(0.5, 0.05, d);
          vec3 col = vec3(0.78, 0.95, 1.0); // faint cold glow
          gl_FragColor = vec4(col, a * 0.42);
        }
      `
    });
    this.grainPoints = new THREE.Points(this.grainGeom, this.grainMat);
    this.resonanceGroup.add(this.grainPoints);

    // Soft underglow
    const glowGeom = new THREE.PlaneGeometry(size * 1.1, size * 1.1);
    glowGeom.rotateX(-Math.PI / 2);
    const glowMat = new THREE.MeshBasicMaterial({ color: 0x3a7f8a, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false });
    const glow = new THREE.Mesh(glowGeom, glowMat);
    glow.position.y = -0.62;
    this.resonanceGroup.add(glow);

    this.scene.add(this.resonanceGroup);
  }

  // ---------- PUBLIC API ----------
  setMode(mode: Mode) {
    this.mode = mode;
    this.sculptureGroup.visible = mode === 'sculpture';
    this.waveGroup.visible = mode === 'wave';
    this.resonanceGroup.visible = mode === 'resonance';

    if (mode === 'sculpture') {
      this.camera.position.set(0, 1.1, 8.5);
      this.camera.lookAt(0, 0, 0);
    } else if (mode === 'wave') {
      this.camera.position.set(0, 1.4, 8.8);
      this.camera.lookAt(0, 0.1, 0);
    } else {
      this.camera.position.set(0, 5.2, 5.8);
      this.camera.lookAt(0, -0.6, 0);
    }
  }

  setQuality(q: Quality) {
    this.quality = q;
    const newSettings = pickQuality(q);
    const rebuild = newSettings.particles !== this.settings.particles || newSettings.ribbonCount !== this.settings.ribbonCount || newSettings.grainCount !== this.settings.grainCount;
    this.settings = newSettings;
    if (this.renderer) this.renderer.setPixelRatio(this.settings.dpr);
    if (rebuild) {
      // rebuild geometries
      this.scene.remove(this.sculptureGroup);
      this.scene.remove(this.waveGroup);
      this.scene.remove(this.resonanceGroup);
      this.disposeGroup(this.sculptureGroup);
      this.disposeGroup(this.waveGroup);
      this.disposeGroup(this.resonanceGroup);
      this.sculptureGroup = new THREE.Group();
      this.waveGroup = new THREE.Group();
      this.resonanceGroup = new THREE.Group();
      this.initSculpture();
      this.initWave();
      this.initResonance();
      this.setMode(this.mode);
    }
  }

  setMotionIntensity(v: 'standard' | 'low' | 'off') { this.motionIntensity = v; }
  setSensitivity(v: number) { this.sensitivity = clamp(v, 0.1, 3); }
  setReducedMotion(v: boolean) { this.reducedMotion = v; }
  setSpatial(enabled: boolean) {
    this.spatialEnabled = enabled;
    this.waterfallLines.forEach(l => { l.visible = enabled; (l.material as THREE.LineBasicMaterial).opacity = enabled ? 0.22 : 0; });
  }
  setResonanceMode(m: number, n: number) {
    this.targetM = m; this.targetN = n;
    // immediate for clarity
    this.modeM = m; this.modeN = n;
    if (this.plateMat) { this.plateMat.uniforms.uM.value = m; this.plateMat.uniforms.uN.value = n; }
    // scatter grains a bit so they reorganize
    this.scatterGrains();
  }

  private scatterGrains() {
    if (!this.grainPos) return;
    const size = this.plateSize;
    for (let i = 0; i < this.grainPos.length / 3; i++) {
      if (Math.random() < 0.35) {
        this.grainPos[i * 3] = (Math.random() - 0.5) * size * 0.96;
        this.grainPos[i * 3 + 2] = (Math.random() - 0.5) * size * 0.96;
      }
    }
    if (this.grainGeom) this.grainGeom.attributes.position.needsUpdate = true;
  }

  reset() {
    this.time = 0;
    if (this.mode === 'sculpture') {
      this.camera.position.set(0, 1.1, 8.5);
      this.camera.lookAt(0, 0, 0);
    } else if (this.mode === 'wave') {
      this.camera.position.set(0, 1.4, 8.8);
      this.camera.lookAt(0, 0.1, 0);
    } else {
      this.camera.position.set(0, 5.2, 5.8);
      this.camera.lookAt(0, -0.6, 0);
      this.scatterGrains();
    }
  }

  dispose() {
    window.removeEventListener('resize', this.handleResize);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    this.disposeGroup(this.sculptureGroup);
    this.disposeGroup(this.waveGroup);
    this.disposeGroup(this.resonanceGroup);
    if (this.bgStars) {
      this.bgStars.geometry.dispose();
      (this.bgStars.material as THREE.Material).dispose();
    }
    this.renderer?.dispose();
  }

  private disposeGroup(group: THREE.Group) {
    group.traverse((obj) => {
      const anyObj = obj as any;
      if (anyObj.geometry) anyObj.geometry.dispose();
      if (anyObj.material) {
        if (Array.isArray(anyObj.material)) anyObj.material.forEach((m: THREE.Material) => this.disposeMat(m));
        else this.disposeMat(anyObj.material);
      }
    });
  }
  private disposeMat(m: THREE.Material) {
    const anyM = m as any;
    if (anyM.map) anyM.map.dispose();
    m.dispose();
  }

  handleResize = () => {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.camera.aspect = this.width / Math.max(1, this.height);
    this.camera.updateProjectionMatrix();
    if (this.renderer) {
      this.renderer.setSize(this.width, this.height);
      this.renderer.setPixelRatio(this.settings.dpr);
    }
  };

  handleVisibility = () => {
    this.hidden = document.hidden;
    if (!this.hidden) {
      this.clock.getDelta(); // reset delta
    }
  };

  frame(snapshot: AudioSnapshot, dtOverride?: number) {
    if (this.hidden || this.paused) return;
    const dt = clamp(dtOverride ?? this.clock.getDelta(), 0.001, 0.05);
    this.time += dt;

    // FPS estimate
    this.frameCount++;
    this.fpsAccum += dt;
    if (this.fpsAccum >= 1) {
      this.onFps?.(this.frameCount / this.fpsAccum);
      this.frameCount = 0;
      this.fpsAccum = 0;
    }

    const motion = this.motionIntensity === 'off' || this.reducedMotion ? 0 : (this.motionIntensity === 'low' ? 0.35 : 1);
    const t = this.time;

    // Camera drift
    if (motion > 0) {
      if (this.mode === 'sculpture') {
        this.camera.position.x = Math.sin(t * 0.18) * 0.55 * motion;
        this.camera.position.y = 1.1 + Math.cos(t * 0.14) * 0.18 * motion;
        this.camera.lookAt(0, 0, 0);
      } else if (this.mode === 'wave') {
        this.camera.position.x = Math.sin(t * 0.12) * 0.25 * motion;
        this.camera.position.y = 1.4 + Math.cos(t * 0.1) * 0.08 * motion;
        this.camera.lookAt(0, 0.1, 0);
      } else {
        this.camera.position.x = Math.sin(t * 0.1) * 0.35 * motion;
        this.camera.position.z = 5.8 + Math.cos(t * 0.08) * 0.2 * motion;
        this.camera.lookAt(0, -0.6, 0);
      }
    }

    if (this.mode === 'sculpture') this.updateSculpture(snapshot, dt, t, motion);
    else if (this.mode === 'wave') this.updateWave(snapshot, dt, t, motion);
    else this.updateResonance(snapshot, dt, t, motion);

    if (this.bgStars) {
      this.bgStars.rotation.y = t * 0.003 * (motion || 0.1);
    }

    if (this.renderer) {
      this.renderer.render(this.scene, this.camera);
    } else {
      this.renderFallback(snapshot);
    }
  }

  private updateSculpture(s: AudioSnapshot, dt: number, t: number, motion: number) {
    const energy = clamp(s.rms * 1.1, 0, 1);
    const low = clamp(s.low, 0, 1);
    const mid = clamp(s.mid, 0, 1);
    const high = clamp(s.high, 0, 1);

    // Particles
    if (this.particlePositions && this.particleBase && this.particleSeeds && this.particlesGeom) {
      const pos = this.particlePositions;
      const base = this.particleBase;
      const seed = this.particleSeeds;
      const count = pos.length / 3;
      const breathe = 1 + low * 0.35 + energy * 0.25;
      const swirl = t * (0.12 + low * 0.25) * (motion > 0 ? 1 : 0.2);
      for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        const bx = base[i3];
        const by = base[i3 + 1];
        const bz = base[i3 + 2];
        const ph = seed[i4];
        const sp = seed[i4 + 1];
        const r = Math.sqrt(bx * bx + bz * bz) + 0.001;

        // broad movement (low): radial swell + vertical breathing
        const radial = breathe + Math.sin(t * 0.7 * sp + ph) * (0.04 + low * 0.12);
        // mid: structural twist/detail
        const angle = Math.atan2(bz, bx) + swirl + Math.sin(t * 0.6 + by * 1.2 + ph) * (0.05 + mid * 0.35);
        // high: fine shimmer
        const shimmer = (Math.sin(t * 6.0 * sp + ph * 3.0) * 0.008 + Math.cos(t * 7.5 + ph * 5.0) * 0.006) * (0.2 + high * 1.6);

        const nx = Math.cos(angle) * r * radial + shimmer;
        const nz = Math.sin(angle) * r * radial - shimmer;
        const ny = by * (0.95 + low * 0.25) + Math.sin(t * 0.9 * sp + ph + r * 0.8) * (0.06 + mid * 0.18) + Math.sin(t * 0.35) * 0.05 * low;

        // Smooth follow
        pos[i3] += (nx - pos[i3]) * 0.08;
        pos[i3 + 1] += (ny - pos[i3 + 1]) * 0.08;
        pos[i3 + 2] += (nz - pos[i3 + 2]) * 0.08;
      }
      this.particlesGeom.attributes.position.needsUpdate = true;
    }
    if (this.particlesMat) {
      this.particlesMat.uniforms.uTime.value = t;
      this.particlesMat.uniforms.uEnergy.value = 0.15 + energy * 0.9;
      this.particlesMat.uniforms.uSize.value = 22 + energy * 16 + high * 8;
    }

    // Ribbons
    for (let r = 0; r < this.ribbons.length; r++) {
      const line = this.ribbons[r];
      const geom = this.ribbonGeoms[r];
      const base = this.ribbonBase[r];
      const arr = (geom.attributes.position as THREE.BufferAttribute).array as Float32Array;
      const pts = arr.length / 3;
      const phase = line.userData.phase as number;
      const baseRadius = line.userData.radius as number;
      const yOff = line.userData.yOff as number;
      for (let i = 0; i < pts; i++) {
        const tt = i / (pts - 1);
        const angle = tt * Math.PI * 2 * 1.8 + phase + t * (0.18 + low * 0.35) * (motion > 0 ? 1 : 0.2) + r * 0.02;
        const radius = baseRadius * (1 + low * 0.28 + energy * 0.18) + Math.sin(tt * Math.PI * 4 + t * 1.2 + phase) * (0.08 + mid * 0.35);
        const x = Math.cos(angle) * radius;
        const y = yOff + Math.sin(angle * 1.3 + phase + t * 0.5) * (0.45 + mid * 0.55) + Math.sin(tt * Math.PI * 2 + t * 0.8) * (0.04 + low * 0.12);
        const z = Math.sin(angle) * radius * 0.72 + Math.cos(tt * Math.PI * 6 + t * 2.2) * (0.01 + high * 0.12);
        arr[i * 3] += (x - arr[i * 3]) * 0.12;
        arr[i * 3 + 1] += (y - arr[i * 3 + 1]) * 0.12;
        arr[i * 3 + 2] += (z - arr[i * 3 + 2]) * 0.12;
      }
      geom.attributes.position.needsUpdate = true;
      const mat = line.material as THREE.LineBasicMaterial;
      mat.opacity = 0.14 + energy * 0.22 + mid * 0.12;
    }

    // Core glow
    const core = this.sculptureGroup.getObjectByName('coreGlow') as THREE.Mesh | undefined;
    if (core) {
      const sScale = 0.8 + energy * 0.9 + low * 0.4;
      core.scale.setScalar(sScale);
      (core.material as THREE.MeshBasicMaterial).opacity = 0.04 + energy * 0.08;
    }

    // Light tint response
    if (this.fillLight) {
      this.fillLight.intensity = 0.8 + energy * 1.2;
      this.fillLight.color.setHSL(0.72 - high * 0.15, 0.55, 0.58);
    }
  }

  private updateWave(s: AudioSnapshot, dt: number, t: number, motion: number) {
    // Waveform
    if (this.waveGeom) {
      const arr = (this.waveGeom.attributes.position as THREE.BufferAttribute).array as Float32Array;
      const count = arr.length / 3;
      const wave = s.waveform;
      for (let i = 0; i < count; i++) {
        const x = (i / (count - 1) - 0.5) * 8;
        const wi = Math.floor((i / count) * wave.length);
        const sample = wave[wi] || 0;
        const y = 1.2 + sample * 1.6;
        arr[i * 3] = x;
        arr[i * 3 + 1] = y;
        arr[i * 3 + 2] = Math.sin(t * 0.4 + i * 0.02) * 0.02 * motion;
      }
      this.waveGeom.attributes.position.needsUpdate = true;
    }

    // Spectrum bars
    if (this.spectrumBars) {
      const freq = s.frequency;
      const n = this.spectrumCount;
      for (let i = 0; i < n; i++) {
        // log-ish sampling
        const tNorm = i / (n - 1);
        const idx = Math.floor(Math.pow(tNorm, 1.7) * (freq.length * 0.75));
        const v = (freq[Math.min(freq.length - 1, idx)] || 0) / 255;
        const h = 0.05 + v * 2.6;
        this.spectrumDummy.position.set((i / (n - 1) - 0.5) * 8, -1.75 + h / 2, 0);
        this.spectrumDummy.scale.set(1, h, 1);
        this.spectrumDummy.updateMatrix();
        this.spectrumBars.setMatrixAt(i, this.spectrumDummy.matrix);
      }
      this.spectrumBars.instanceMatrix.needsUpdate = true;
    }

    // Spatial waterfall
    if (this.spatialEnabled && this.waterfallGeoms.length > 0) {
      // push history
      const latest: number[] = [];
      const freq = s.frequency;
      const bins = this.waterfallHistory[0].length;
      for (let i = 0; i < bins; i++) {
        const tNorm = i / (bins - 1);
        const idx = Math.floor(Math.pow(tNorm, 1.6) * (freq.length * 0.75));
        latest.push((freq[Math.min(freq.length - 1, idx)] || 0) / 255);
      }
      this.waterfallHistory.pop();
      this.waterfallHistory.unshift(latest);

      for (let h = 0; h < this.waterfallGeoms.length; h++) {
        const geom = this.waterfallGeoms[h];
        const arr = (geom.attributes.position as THREE.BufferAttribute).array as Float32Array;
        const hist = this.waterfallHistory[h] || this.waterfallHistory[this.waterfallHistory.length - 1];
        const bins = hist.length;
        for (let i = 0; i < bins; i++) {
          arr[i * 3 + 1] = -0.2 + (hist[i] || 0) * 1.4;
          arr[i * 3 + 2] = -h * 0.16 + 0.8;
        }
        geom.attributes.position.needsUpdate = true;
        const mat = this.waterfallLines[h].material as THREE.LineBasicMaterial;
        mat.opacity = 0.22 * (1 - h / this.waterfallGeoms.length);
      }
    }
  }

  private updateResonance(s: AudioSnapshot, dt: number, t: number, motion: number) {
    if (this.plateMat) {
      this.plateMat.uniforms.uTime.value = t;
      this.plateMat.uniforms.uM.value = this.modeM;
      this.plateMat.uniforms.uN.value = this.modeN;
      // Subtle amplitude response to audio (optional but nice) - still educational
      const audioBoost = 0.12 + clamp(s.rms, 0, 1) * 0.18;
      this.plateMat.uniforms.uAmp.value = audioBoost;
    }

    if (!this.grainPos || !this.grainGeom) return;
    const pos = this.grainPos;
    const count = pos.length / 3;
    const size = this.plateSize;
    const half = size / 2;
    const m = this.modeM;
    const n = this.modeN;
    const L = size;

    // speed factor - grains move more when there's energy or always slowly drift
    const energy = clamp(s.rms, 0, 1);
    const drift = (0.35 + energy * 0.9) * (motion === 0 ? 0.4 : 1);
    const step = dt * 0.8 * drift;

    // helper: normalized W value at position (x,z) in world coords centered
    const W = (x: number, z: number) => {
      // map from [-half,half] to [0,L]
      const u = (x + half) / L;
      const v = (z + half) / L;
      return Math.sin(m * Math.PI * u) * Math.sin(n * Math.PI * v);
    };

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      let x = pos[i3];
      let z = pos[i3 + 2];

      // compute gradient of |W| approximately
      const eps = 0.03;
      const w0 = Math.abs(W(x, z));
      const wx = (Math.abs(W(x + eps, z)) - w0);
      const wz = (Math.abs(W(x, z + eps)) - w0);

      // move downhill (toward smaller |W|, i.e. nodal lines)
      let dx = -wx;
      let dz = -wz;
      const mag = Math.sqrt(dx * dx + dz * dz) + 0.00001;
      dx /= mag; dz /= mag;

      // add small jitter so grains don't get stuck
      const jitter = 0.015;
      const jx = (Math.random() - 0.5) * jitter;
      const jz = (Math.random() - 0.5) * jitter;

      // also add slight outward bounce from antinodes via vibration
      const shake = w0 * 0.02 * (0.3 + energy);

      x += (dx * step * 0.9 + jx + (Math.random() - 0.5) * shake);
      z += (dz * step * 0.9 + jz + (Math.random() - 0.5) * shake);

      // keep within plate
      const margin = 0.06;
      x = clamp(x, -half + margin, half - margin);
      z = clamp(z, -half + margin, half - margin);

      // slight lift near antinodes for visual life (small)
      const wv = W(x, z);
      const lift = Math.abs(wv) * 0.03 * Math.sin(t * 2.4);

      pos[i3] = x;
      pos[i3 + 1] = -0.42 + 0.012 + lift;
      pos[i3 + 2] = z;
    }
    this.grainGeom.attributes.position.needsUpdate = true;
    if (this.grainMat) this.grainMat.uniforms.uTime.value = t;
  }

  // 2D fallback rendering (waveform + spectrum)
  renderFallback(s: AudioSnapshot) {
    const ctx = this.fallbackCtx;
    const c = this.fallback2D;
    if (!ctx || !c) return;
    const w = c.width;
    const h = c.height;
    ctx.clearRect(0, 0, w, h);
    // background
    ctx.fillStyle = '#0a1018';
    ctx.fillRect(0, 0, w, h);

    // spectrum
    const freq = s.frequency;
    const bars = 96;
    const barW = w / bars;
    for (let i = 0; i < bars; i++) {
      const tNorm = i / (bars - 1);
      const idx = Math.floor(Math.pow(tNorm, 1.7) * (freq.length * 0.75));
      const v = (freq[Math.min(freq.length - 1, idx)] || 0) / 255;
      const bh = v * (h * 0.45);
      const hue = 160 + tNorm * 80;
      ctx.fillStyle = `hsla(${hue}, 65%, 58%, 0.75)`;
      ctx.fillRect(i * barW + 1, h - bh - 20, Math.max(1, barW - 2), bh);
    }

    // waveform
    ctx.beginPath();
    ctx.strokeStyle = '#aaf7e8';
    ctx.lineWidth = 2;
    const wave = s.waveform;
    for (let i = 0; i < w; i++) {
      const wi = Math.floor((i / w) * wave.length);
      const v = wave[wi] || 0;
      const y = h * 0.35 + v * h * 0.25;
      if (i === 0) ctx.moveTo(i, y); else ctx.lineTo(i, y);
    }
    ctx.stroke();

    // labels
    ctx.fillStyle = '#dceae6';
    ctx.font = '14px DM Sans, sans-serif';
    ctx.fillText('Waveform (signal over time)', 12, 22);
    ctx.fillText('Spectrum (frequency content)', 12, h - 6);
  }
}
