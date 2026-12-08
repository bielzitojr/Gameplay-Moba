import * as THREE from 'three';

// Module-scope scratch helpers (zero GC in per-frame update)
const _viewDir = new THREE.Vector3();
const _tangent = new THREE.Vector3();
const _side = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

interface TransientEffect {
  life: number;
  maxLife: number;
  mesh: THREE.Object3D;
  billboard?: boolean;
  update: (dt: number, progress: number) => void;
  dispose: () => void;
}

interface RibbonTrail {
  key: string;
  active: boolean;
  fadeLife: number;
  maxFadeLife: number;
  points: THREE.Vector3[];
  maxPoints: number;
  width: number;
  baseOpacity: number;
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  material: THREE.ShaderMaterial;
}

interface ActiveParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  drag: number;
  bounce: number;
  life: number;
  maxLife: number;
  size: number;
  colorCore: THREE.Color;
  colorTail: THREE.Color;
}

interface BurrowMoundRig {
  group: THREE.Group;
  moundMesh: THREE.Mesh;
  plowLeft: THREE.Mesh;
  plowRight: THREE.Mesh;
  ringMesh: THREE.Mesh;
  materials: THREE.Material[];
  particleTimer: number;
  lastSeenFrame: number;
}

function pseudoNoise(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * 4x4 (16-frame) Flipbook Atlas: Subterranean Earth Dust & Pulverized Stone Burst.
 */
function createEarthDustFlipbookTexture(): THREE.CanvasTexture {
  const cell = 128;
  const cols = 4;
  const canvas = document.createElement('canvas');
  canvas.width = cell * cols;
  canvas.height = cell * cols;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (let frame = 0; frame < 16; frame++) {
    const col = frame % cols;
    const row = Math.floor(frame / cols);
    const cx = col * cell + cell * 0.5;
    const cy = row * cell + cell * 0.5;
    const t = frame / 15;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(t * 0.7);

    const fade = Math.sin(Math.min(1, t * 3.0) * Math.PI * 0.5) * (1 - Math.pow(t, 1.45));
    const lobes = 9;
    for (let k = 0; k < lobes; k++) {
      const a = (k / lobes) * Math.PI * 2 + pseudoNoise(k * 13 + 3) * 0.65;
      const dist = (6 + t * 34) * (0.45 + pseudoNoise(k * 29 + 7) * 0.65);
      const px = Math.cos(a) * dist;
      const py = Math.sin(a) * dist;
      const r = (12 + t * 20) * (0.65 + pseudoNoise(k * 41) * 0.5);
      const alpha = Math.max(0, fade * (0.55 + pseudoNoise(k * 19) * 0.35));
      if (alpha <= 0.01) continue;

      const grad = ctx.createRadialGradient(px, py, r * 0.1, px, py, r);
      grad.addColorStop(0, `rgba(255, 240, 220, ${alpha})`);
      grad.addColorStop(0.55, `rgba(205, 165, 120, ${alpha * 0.72})`);
      grad.addColorStop(1, 'rgba(95, 65, 40, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Rock grit specks flying outward
    for (let g = 0; g < 10; g++) {
      const a = (g / 10) * Math.PI * 2 + pseudoNoise(g * 31) * 0.8;
      const dist = (14 + t * 44) * (0.6 + pseudoNoise(g * 17) * 0.45);
      const sz = (2.2 + pseudoNoise(g * 7) * 2.4) * (1 - t * 0.5);
      const gAlpha = Math.max(0, fade * 0.85);
      if (gAlpha <= 0.02) continue;
      ctx.fillStyle = `rgba(255, 225, 190, ${gAlpha})`;
      ctx.fillRect(Math.cos(a) * dist - sz * 0.5, Math.sin(a) * dist - sz * 0.5, sz, sz);
    }

    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 4x4 (16-frame) Flipbook Atlas: Fierce Triple-Claw Rake & Seismic Strike Flash.
 */
function createClawSlashFlipbookTexture(): THREE.CanvasTexture {
  const cell = 128;
  const cols = 4;
  const canvas = document.createElement('canvas');
  canvas.width = cell * cols;
  canvas.height = cell * cols;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (let frame = 0; frame < 16; frame++) {
    const col = frame % cols;
    const row = Math.floor(frame / cols);
    const cx = col * cell + cell * 0.5;
    const cy = row * cell + cell * 0.5;
    const t = frame / 15;

    ctx.save();
    ctx.translate(cx, cy);

    const alpha = Math.max(0, 1 - Math.pow(t, 1.45));
    if (alpha > 0.02) {
      // Three parallel sweeping claw marks
      for (let s = -1; s <= 1; s++) {
        const yOff = s * (14 + t * 4);
        const reach = 16 + Math.pow(t, 0.55) * 38;
        const tail = Math.max(-44, -44 + t * 54);
        const width = (6.5 - Math.abs(s) * 1.2) * (1 - t * 0.55);

        ctx.beginPath();
        ctx.moveTo(tail, yOff + 6);
        ctx.quadraticCurveTo(0, yOff - width * 1.1, reach, yOff - 5);
        ctx.quadraticCurveTo(0, yOff + width * 0.65, tail, yOff + 6);
        ctx.closePath();

        const grad = ctx.createLinearGradient(tail, yOff, reach, yOff);
        grad.addColorStop(0, 'rgba(255, 180, 90, 0)');
        grad.addColorStop(0.45, `rgba(255, 220, 160, ${alpha * 0.85})`);
        grad.addColorStop(1, `rgba(255, 255, 255, ${alpha})`);
        ctx.fillStyle = grad;
        ctx.fill();
      }
    }

    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an irregular earthen clod / predator spark sprite for the GPU Particle System.
 */
function createMoleParticleTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size * 0.46);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.35, 'rgba(255, 225, 190, 0.92)');
  grad.addColorStop(0.7, 'rgba(220, 140, 75, 0.35)');
  grad.addColorStop(1, 'rgba(120, 60, 20, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a curved triple-claw 3D crescent ribbon geometry for predatory slash Mesh VFX.
 */
function createClawCrescentGeometry(innerR: number, outerR: number, arcAngle: number): THREE.BufferGeometry {
  const segs = 24;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const theta = -arcAngle * 0.5 + u * arcAngle;
    const taper = Math.sin(u * Math.PI);
    const width = (outerR - innerR) * (0.12 + 0.88 * Math.pow(taper, 0.65));
    const mid = (innerR + outerR) * 0.5;
    const rIn = mid - width * 0.5;
    const rOut = mid + width * 0.5;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const y = Math.sin(u * Math.PI) * 0.14;

    positions.push(s * rIn, y, c * rIn);
    positions.push(s * rOut, y + 0.04, c * rOut);
    uvs.push(u, 0, u, 1);

    if (i < segs) {
      const b = i * 2;
      indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Generates an arcing energy/earth-wake ribbon connecting two points (Q dash / scent beam).
 */
function createDashRibbonGeometry(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  arcHeight: number,
  width: number,
  segs = 18
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const chord = new THREE.Vector3().subVectors(p1, p0);
  const perp = new THREE.Vector3(-chord.z, 0, chord.x);
  if (perp.lengthSq() < 1e-5) perp.set(1, 0, 0);
  perp.normalize();

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const pos = new THREE.Vector3().lerpVectors(p0, p1, u);
    pos.y += Math.sin(u * Math.PI) * arcHeight;
    const w = width * (0.28 + 0.72 * Math.sin(u * Math.PI));

    positions.push(pos.x - perp.x * w, pos.y, pos.z - perp.z * w);
    positions.push(pos.x + perp.x * w, pos.y, pos.z + perp.z * w);
    uvs.push(u, 0, u, 1);

    if (i < segs) {
      const b = i * 2;
      indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Custom GLSL ShaderMaterial that cross-fades frames in a 4x4 Flipbook atlas.
 */
function createFlipbookMaterial(
  atlas: THREE.Texture,
  coreHex: number,
  edgeHex: number,
  opacity = 0.92,
  additive = true
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uAtlas: { value: atlas },
      uProgress: { value: 0 },
      uOpacity: { value: opacity },
      uCoreColor: { value: new THREE.Color(coreHex) },
      uEdgeColor: { value: new THREE.Color(edgeHex) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uAtlas;
      uniform float uProgress;
      uniform float uOpacity;
      uniform vec3 uCoreColor;
      uniform vec3 uEdgeColor;
      varying vec2 vUv;

      vec4 sampleFrame(float idx, vec2 uv) {
        float col = mod(idx, 4.0);
        float row = floor(idx / 4.0);
        vec2 cellUv = vec2((col + uv.x) / 4.0, 1.0 - (row + 1.0 - uv.y) / 4.0);
        return texture2D(uAtlas, cellUv);
      }

      void main() {
        float f = clamp(uProgress, 0.0, 0.999) * 15.0;
        float f0 = floor(f);
        float f1 = min(15.0, f0 + 1.0);
        float blend = fract(f);

        vec4 tex = mix(sampleFrame(f0, vUv), sampleFrame(f1, vUv), blend);
        float lum = tex.r;
        float alpha = tex.a * (1.0 - smoothstep(0.75, 1.0, uProgress)) * uOpacity;
        if (alpha < 0.02) discard;

        vec3 col = mix(uEdgeColor, uCoreColor, smoothstep(0.32, 0.92, lum));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Custom GLSL ShaderMaterial for Passive & W Echolocation Acoustic Sonar Waves.
 */
function createSonarWaveMaterial(colorHex = 0x38bdf8): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uProgress: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uProgress;
      uniform vec3 uColor;
      varying vec2 vUv;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;

        float front = mix(0.08, 0.96, pow(uProgress, 0.72));
        float mainRing = 1.0 - smoothstep(0.0, 0.075, abs(r - front));
        float echoRing = 1.0 - smoothstep(0.0, 0.055, abs(r - max(0.0, front - 0.16)));
        float freq = 0.75 + 0.25 * sin(atan(p.y, p.x) * 12.0 + uProgress * 10.0);

        float fade = 1.0 - smoothstep(0.45, 1.0, uProgress);
        float alpha = (mainRing * 0.92 + echoRing * 0.45) * freq * fade;
        if (alpha < 0.02) discard;

        vec3 col = mix(uColor, vec3(0.92, 0.98, 1.0), mainRing * 0.55);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `,
  });
}

/**
 * Custom GLSL ShaderMaterial for Subterranean Seismic Ground Fractures (E1/E2/E3 & R).
 */
function createTremorFractureMaterial(coreHex: number, edgeHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uProgress: { value: 0 },
      uCoreColor: { value: new THREE.Color(coreHex) },
      uEdgeColor: { value: new THREE.Color(edgeHex) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uProgress;
      uniform vec3 uCoreColor;
      uniform vec3 uEdgeColor;
      varying vec2 vUv;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;

        float angle = atan(p.y, p.x);
        float fissureA = abs(sin(angle * 6.0 + sin(r * 10.0) * 1.4));
        float fissureB = abs(cos(angle * 11.0 - r * 8.0));
        float crack = smoothstep(0.84, 0.99, fissureA) + smoothstep(0.89, 0.995, fissureB) * 0.72;
        float radialMask = (1.0 - smoothstep(0.32, 0.98, r)) * smoothstep(0.06, 0.16, r);

        float waveR = mix(0.16, 0.95, pow(uProgress, 0.55));
        float shock = 1.0 - smoothstep(0.0, mix(0.15, 0.06, uProgress), abs(r - waveR));

        float fade = 1.0 - smoothstep(0.32, 1.0, uProgress);
        float alpha = (crack * radialMask * 1.15 + shock * 0.9) * fade;
        if (alpha < 0.02) discard;

        vec3 col = mix(uEdgeColor, uCoreColor, clamp(shock * 0.65 + crack * 0.5, 0.0, 1.0));
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `,
  });
}

/**
 * Custom GLSL ShaderMaterial for Triple-Claw Energy Slashes (Q / Basic Claw).
 */
function createClawSlashMaterial(coreHex: number, edgeHex: number, opacity = 0.92): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uProgress: { value: 0 },
      uOpacity: { value: opacity },
      uCoreColor: { value: new THREE.Color(coreHex) },
      uEdgeColor: { value: new THREE.Color(edgeHex) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uProgress;
      uniform float uOpacity;
      uniform vec3 uCoreColor;
      uniform vec3 uEdgeColor;
      varying vec2 vUv;

      void main() {
        float head = min(1.3, uProgress * 2.3 + 0.2);
        float tail = max(0.0, uProgress * 1.5 - 0.35);
        float sweep = smoothstep(tail, tail + 0.15, vUv.x) * (1.0 - smoothstep(head - 0.14, head, vUv.x));
        // 3 parallel claw bands across V
        float clawBands = smoothstep(0.25, 0.9, abs(sin(vUv.y * 9.42477)));
        float fade = 1.0 - smoothstep(0.5, 1.0, uProgress);
        float alpha = sweep * clawBands * fade * uOpacity;
        if (alpha < 0.02) discard;
        vec3 col = mix(uEdgeColor, uCoreColor, smoothstep(0.35, 0.95, clawBands));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Dedicated Real-Time VFX System for Toupeira (`mole`).
 * Implements all 5 requested techniques across Passive, Q, W, E (1/2/3), R (Burrow, Capture, Emerge),
 * and Basic Claw Strikes:
 *  1. Particle Systems (GPU Points pool for soil clods, rock shards, predator sparks, sonar & scent motes)
 *  2. Flipbook Animation (Procedural 4x4 Earth Dust & Triple-Claw Flash spritesheets)
 *  3. Shaders & Materials (Acoustic sonar waves, seismic fracture dissolve, triple-claw shader, burrow ring)
 *  4. Mesh VFX (3D burrowing mound + plow fins, erupting rock spikes, triple-claw crescents, uplift domes)
 *  5. Trails & Ribbons (Q dash tunnel ribbon, continuous subterranean earth-wake ribbon on R, emergence throw trail, scent wisps)
 */
export class MoleVfxSystem {
  private scene: THREE.Scene;

  private dustFlipbookTex: THREE.CanvasTexture;
  private clawFlipbookTex: THREE.CanvasTexture;
  private particleTex: THREE.CanvasTexture;

  private sharedPlaneGeo: THREE.PlaneGeometry;
  private sharedClawGeo: THREE.BufferGeometry;
  private sharedRockSpikeGeo: THREE.ConeGeometry;
  private sharedMoundGeo: THREE.SphereGeometry;
  private sharedUpliftDomeGeo: THREE.SphereGeometry;

  // Dynamic GPU Points Particle Pool
  private maxParticles = 640;
  private particles: ActiveParticle[] = [];
  private particlePositions: Float32Array;
  private particleColors: Float32Array;
  private particleSizes: Float32Array;
  private particleAlphas: Float32Array;
  private particleGeo: THREE.BufferGeometry;
  private particleMat: THREE.ShaderMaterial;
  private particlePoints: THREE.Points;

  private effects: TransientEffect[] = [];
  private trails = new Map<string, RibbonTrail>();
  private burrowRigs = new Map<string, BurrowMoundRig>();
  private frameCounter = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    this.dustFlipbookTex = createEarthDustFlipbookTexture();
    this.clawFlipbookTex = createClawSlashFlipbookTexture();
    this.particleTex = createMoleParticleTexture();

    this.sharedPlaneGeo = new THREE.PlaneGeometry(1, 1);
    this.sharedClawGeo = createClawCrescentGeometry(0.95, 2.1, Math.PI * 0.92);
    this.sharedRockSpikeGeo = new THREE.ConeGeometry(0.32, 1.35, 5);
    this.sharedMoundGeo = new THREE.SphereGeometry(1.15, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
    this.sharedUpliftDomeGeo = new THREE.SphereGeometry(1.0, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.5);

    this.particlePositions = new Float32Array(this.maxParticles * 3);
    this.particleColors = new Float32Array(this.maxParticles * 3);
    this.particleSizes = new Float32Array(this.maxParticles);
    this.particleAlphas = new Float32Array(this.maxParticles);

    this.particleGeo = new THREE.BufferGeometry();
    this.particleGeo.setAttribute('position', new THREE.BufferAttribute(this.particlePositions, 3));
    this.particleGeo.setAttribute('aColor', new THREE.BufferAttribute(this.particleColors, 3));
    this.particleGeo.setAttribute('aSize', new THREE.BufferAttribute(this.particleSizes, 1));
    this.particleGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.particleAlphas, 1));
    this.particleGeo.setDrawRange(0, 0);

    this.particleMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uMap: { value: this.particleTex },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * uPixelRatio * (260.0 / max(1.0, -mv.z)), 2.0, 62.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          float alpha = tex.a * vAlpha;
          if (alpha < 0.02) discard;
          gl_FragColor = vec4(vColor * tex.rgb, alpha);
        }
      `,
    });

    this.particlePoints = new THREE.Points(this.particleGeo, this.particleMat);
    this.particlePoints.frustumCulled = false;
    this.particlePoints.renderOrder = 34;
    this.scene.add(this.particlePoints);
  }

  // ==================== PARTICLE BURST SPAWNER ====================

  private spawnParticleBurst(opts: {
    x: number;
    y: number;
    z: number;
    count: number;
    speedMin: number;
    speedMax: number;
    upBias?: number;
    gravity?: number;
    drag?: number;
    bounce?: number;
    sizeMin?: number;
    sizeMax?: number;
    lifeMin?: number;
    lifeMax?: number;
    coreHex: number;
    tailHex: number;
    dirX?: number;
    dirZ?: number;
    coneSpread?: number;
  }): void {
    const coreColor = new THREE.Color(opts.coreHex);
    const tailColor = new THREE.Color(opts.tailHex);
    const baseAngle =
      opts.dirX !== undefined && opts.dirZ !== undefined ? Math.atan2(opts.dirX, opts.dirZ) : 0;
    const cone = opts.coneSpread ?? Math.PI * 2;

    for (let i = 0; i < opts.count; i++) {
      if (this.particles.length >= this.maxParticles) {
        this.particles.shift();
      }
      const angle =
        cone >= Math.PI * 1.99
          ? Math.random() * Math.PI * 2
          : baseAngle + (Math.random() - 0.5) * cone;
      const spd = opts.speedMin + Math.random() * (opts.speedMax - opts.speedMin);
      const horiz = 0.45 + Math.random() * 0.75;
      const maxLife =
        (opts.lifeMin ?? 0.35) + Math.random() * ((opts.lifeMax ?? 0.72) - (opts.lifeMin ?? 0.35));

      this.particles.push({
        x: opts.x + (Math.random() - 0.5) * 0.45,
        y: opts.y + Math.random() * 0.3,
        z: opts.z + (Math.random() - 0.5) * 0.45,
        vx: Math.sin(angle) * spd * horiz,
        vy: (opts.upBias ?? 3.2) + Math.random() * spd * 0.65,
        vz: Math.cos(angle) * spd * horiz,
        gravity: opts.gravity ?? 19,
        drag: opts.drag ?? 1.4,
        bounce: opts.bounce ?? 0.4,
        life: maxLife,
        maxLife,
        size: (opts.sizeMin ?? 0.34) + Math.random() * ((opts.sizeMax ?? 0.78) - (opts.sizeMin ?? 0.34)),
        colorCore: coreColor,
        colorTail: tailColor,
      });
    }
  }

  // ==================== PASSIVE & W — ECOLOCALIZAÇÃO E OLFATO ====================

  public emitSonarPulse(
    x: number,
    z: number,
    ecoRange: number,
    scentTargets: Array<{ x: number; z: number; isAlly: boolean }>
  ): void {
    // 1. Custom GLSL Acoustic Sonar Wave expanding across exact ecoRange
    const mat = createSonarWaveMaterial(0x38bdf8);
    const wave = new THREE.Mesh(this.sharedPlaneGeo, mat);
    wave.rotation.x = -Math.PI / 2;
    wave.position.set(x, 0.12, z);
    wave.scale.set(ecoRange * 2.0, ecoRange * 2.0, 1);
    wave.renderOrder = 24;
    this.scene.add(wave);

    this.effects.push({
      life: 0.65,
      maxLife: 0.65,
      mesh: wave,
      update: (_dt, p) => {
        mat.uniforms.uProgress.value = p;
      },
      dispose: () => {
        this.scene.remove(wave);
        mat.dispose();
      },
    });

    // 2. Subtle cyan echo motes around Mole
    this.spawnParticleBurst({
      x,
      y: 0.35,
      z,
      count: 10,
      speedMin: 2.0,
      speedMax: 4.5,
      upBias: 1.8,
      gravity: 4,
      sizeMin: 0.25,
      sizeMax: 0.52,
      lifeMin: 0.32,
      lifeMax: 0.58,
      coreHex: 0xbae6fd,
      tailHex: 0x0284c7,
    });

    // 3. Directional 3D Scent Ribbons & Wisps pointing toward sensed champions
    for (const tgt of scentTargets) {
      const dx = tgt.x - x;
      const dz = tgt.z - z;
      const dist = Math.hypot(dx, dz) || 1;
      const nx = dx / dist;
      const nz = dz / dist;
      const reach = Math.min(4.6, dist * 0.72);
      const headHex = tgt.isAlly ? 0x4ade80 : 0xfb923c;
      const tailHex = tgt.isAlly ? 0x15803d : 0x9a3412;

      this.spawnDashRibbon(
        x + nx * 0.6,
        0.55,
        z + nz * 0.6,
        x + nx * reach,
        0.75,
        z + nz * reach,
        0.35,
        0.22,
        headHex,
        tailHex,
        0.48
      );
    }
  }

  // ==================== Q — INVESTIDA PREDATÓRIA ====================

  public emitQDash(
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
    hitPos: { x: number; z: number } | null,
    hitChamp: boolean
  ): void {
    const dx = toX - fromX;
    const dz = toZ - fromZ;
    const len = Math.hypot(dx, dz) || 1;
    const dirX = dx / len;
    const dirZ = dz / len;
    const yaw = Math.atan2(dirX, dirZ);

    // 1. Tunnel-plow dust flipbook at takeoff
    this.spawnDustFlipbook(fromX, 0.85, fromZ, 2.4, 0xfdba74, 0x9a3412, 0.42);
    this.spawnTremorRing(fromX, 0.1, fromZ, 2.4, 0xfdba74, 0xd97706, 0.36);

    // 2. Wide roaring predator charge ribbon connecting origin -> destination
    this.spawnDashRibbon(fromX, 0.78, fromZ, toX, 0.85, toZ, 0.45, 0.92, 0xfef08a, 0xea580c, 0.42);
    this.spawnDashRibbon(fromX, 0.22, fromZ, toX, 0.22, toZ, 0.1, 1.35, 0xfb923c, 0x7c2d12, 0.48);

    // 3. Kicked-up dirt clods & sparks along tunnel path
    const trailSteps = Math.max(3, Math.min(8, Math.round(len / 1.1)));
    for (let i = 0; i <= trailSteps; i++) {
      const t = i / trailSteps;
      this.spawnParticleBurst({
        x: THREE.MathUtils.lerp(fromX, toX, t),
        y: 0.4,
        z: THREE.MathUtils.lerp(fromZ, toZ, t),
        count: 5,
        speedMin: 2.2,
        speedMax: 5.5,
        upBias: 3.2,
        sizeMin: 0.32,
        sizeMax: 0.68,
        lifeMin: 0.28,
        lifeMax: 0.56,
        coreHex: 0xfdba74,
        tailHex: 0x9a3412,
      });
    }

    // 4. Impact Explosion (Triple-Claw 3D Crescent Mesh + Flipbook + Sparks)
    const ix = hitPos ? hitPos.x : toX;
    const iz = hitPos ? hitPos.z : toZ;
    if (hitPos) {
      this.spawnClawCrescent(ix, 1.05, iz, yaw, hitChamp ? 1.35 : 1.0, 0xfef08a, hitChamp ? 0xef4444 : 0xf97316, 0.28);
      this.spawnClawFlipbook(ix, 1.15, iz, hitChamp ? 3.2 : 2.35, 0xfef9c3, hitChamp ? 0xef4444 : 0xf97316, 0.34);
      this.spawnDustFlipbook(ix, 0.95, iz, hitChamp ? 3.1 : 2.3, 0xfdba74, 0x9a3412, 0.44);
      this.spawnTremorRing(ix, 0.12, iz, hitChamp ? 3.8 : 2.8, 0xfef08a, hitChamp ? 0xef4444 : 0xf97316, 0.44);
      this.spawnParticleBurst({
        x: ix,
        y: 1.0,
        z: iz,
        count: hitChamp ? 42 : 24,
        speedMin: 4.5,
        speedMax: 11.5,
        upBias: 4.8,
        sizeMin: 0.36,
        sizeMax: 0.88,
        lifeMin: 0.35,
        lifeMax: 0.72,
        coreHex: 0xfef08a,
        tailHex: hitChamp ? 0xef4444 : 0xea580c,
        dirX,
        dirZ,
        coneSpread: 1.75,
      });
    } else {
      this.spawnDustFlipbook(toX, 0.85, toZ, 2.3, 0xfdba74, 0x9a3412, 0.4);
      this.spawnTremorRing(toX, 0.11, toZ, 2.6, 0xfdba74, 0xd97706, 0.35);
    }
  }

  public emitBasicClaw(moleX: number, moleZ: number, targetX: number, targetZ: number): void {
    const dx = targetX - moleX;
    const dz = targetZ - moleZ;
    const len = Math.hypot(dx, dz) || 1;
    const yaw = Math.atan2(dx / len, dz / len);

    this.spawnClawCrescent(moleX + (dx / len) * 0.35, 1.0, moleZ + (dz / len) * 0.35, yaw, 0.9, 0xfef08a, 0xea580c, 0.22);
    this.spawnClawFlipbook(targetX, 1.05, targetZ, 1.9, 0xfef08a, 0xf97316, 0.24);
    this.spawnParticleBurst({
      x: targetX,
      y: 0.95,
      z: targetZ,
      count: 12,
      speedMin: 3.0,
      speedMax: 7.0,
      upBias: 2.5,
      sizeMin: 0.26,
      sizeMax: 0.56,
      lifeMin: 0.22,
      lifeMax: 0.45,
      coreHex: 0xfef08a,
      tailHex: 0xea580c,
      dirX: dx / len,
      dirZ: dz / len,
      coneSpread: 1.6,
    });
  }

  // ==================== E — TREMOR SUBTERRÂNEO (E1 / E2 / E3) ====================

  public emitESmash(x: number, z: number, step: number, radius: number): void {
    const isFinal = step >= 2;
    const coreHex = isFinal ? 0xfef9c3 : 0xfde68a;
    const edgeHex = isFinal ? 0xef4444 : step === 1 ? 0xea580c : 0xd97706;
    const diameter = radius * 2.15;

    // 1. Custom GLSL Seismic Fracture Crater & Shockwave Ring
    this.spawnTremorRing(x, 0.12, z, diameter, coreHex, edgeHex, isFinal ? 0.72 : 0.48);

    // 2. Flipbook Earth Dust & Shock Explosion
    this.spawnDustFlipbook(x, 0.9 + step * 0.25, z, radius * 1.25, coreHex, edgeHex, isFinal ? 0.58 : 0.45);
    if (isFinal) {
      this.spawnClawFlipbook(x, 1.25, z, radius * 1.15, 0xfef9c3, 0xef4444, 0.4);
      this.spawnUpliftDome(x, z, radius * 0.95, coreHex, edgeHex, 0.42);
    }

    // 3. Mesh VFX: Ring of Jagged Erupting Stone Spikes rising out of the earth!
    const spikeCount = 6 + step * 3;
    const spikeRingR = radius * 0.68;
    for (let i = 0; i < spikeCount; i++) {
      const a = (i / spikeCount) * Math.PI * 2 + Math.random() * 0.35;
      const dist = spikeRingR * (0.7 + Math.random() * 0.4);
      const sx = x + Math.cos(a) * dist;
      const sz = z + Math.sin(a) * dist;
      this.spawnRockSpike(sx, sz, 0.7 + step * 0.28 + Math.random() * 0.35, edgeHex, isFinal ? 0.58 : 0.42);
    }

    // 4. Escalating Earth Clods & Magma Ember Particle Storm
    this.spawnParticleBurst({
      x,
      y: 0.35,
      z,
      count: 26 + step * 24,
      speedMin: 3.5 + step * 1.5,
      speedMax: 8.5 + step * 3.0,
      upBias: 4.5 + step * 2.4,
      gravity: 19,
      bounce: 0.42,
      sizeMin: 0.36,
      sizeMax: 0.75 + step * 0.18,
      lifeMin: 0.38,
      lifeMax: 0.72 + step * 0.14,
      coreHex,
      tailHex: edgeHex,
    });
  }

  // ==================== R — PREDADOR DAS PROFUNDEZAS ====================

  public emitRBurrowStart(x: number, z: number): void {
    this.spawnTremorRing(x, 0.12, z, 3.4, 0xfdba74, 0x9a3412, 0.52);
    this.spawnDustFlipbook(x, 0.85, z, 3.0, 0xfdba74, 0x7c2d12, 0.5);
    this.spawnParticleBurst({
      x,
      y: 0.45,
      z,
      count: 34,
      speedMin: 3.5,
      speedMax: 9.0,
      upBias: 5.0,
      sizeMin: 0.35,
      sizeMax: 0.82,
      lifeMin: 0.36,
      lifeMax: 0.72,
      coreHex: 0xfdba74,
      tailHex: 0x9a3412,
    });
  }

  public syncBurrow(
    champId: string,
    active: boolean,
    x: number,
    z: number,
    facing: number,
    hasGrabbed: boolean,
    dt: number
  ): void {
    let rig = this.burrowRigs.get(champId);
    if (!active) {
      if (rig) {
        this.destroyBurrow(rig);
        this.burrowRigs.delete(champId);
      }
      return;
    }

    const coreHex = hasGrabbed ? 0xfca5a5 : 0xfdba74;
    const edgeHex = hasGrabbed ? 0xef4444 : 0x9a3412;

    if (!rig) {
      const group = new THREE.Group();
      const moundMat = new THREE.MeshStandardMaterial({
        color: 0x5c3c28,
        emissive: hasGrabbed ? 0x991b1b : 0x7c2d12,
        emissiveIntensity: 0.45,
        roughness: 0.9,
      });
      const moundMesh = new THREE.Mesh(this.sharedMoundGeo, moundMat);
      moundMesh.scale.set(1.05, 0.62, 1.2);
      moundMesh.renderOrder = 22;

      const plowMat = new THREE.MeshBasicMaterial({
        color: edgeHex,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const plowLeft = new THREE.Mesh(this.sharedRockSpikeGeo, plowMat);
      plowLeft.position.set(-0.65, 0.42, 0.35);
      plowLeft.rotation.set(0.5, 0, 0.45);
      plowLeft.scale.set(0.75, 0.65, 0.75);

      const plowRight = new THREE.Mesh(this.sharedRockSpikeGeo, plowMat);
      plowRight.position.set(0.65, 0.42, 0.35);
      plowRight.rotation.set(0.5, 0, -0.45);
      plowRight.scale.set(0.75, 0.65, 0.75);

      const ringMat = createTremorFractureMaterial(coreHex, edgeHex);
      const ringMesh = new THREE.Mesh(this.sharedPlaneGeo, ringMat);
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.y = 0.09;
      ringMesh.scale.set(3.4, 3.4, 1);
      ringMesh.renderOrder = 21;

      group.add(moundMesh, plowLeft, plowRight, ringMesh);
      this.scene.add(group);

      rig = {
        group,
        moundMesh,
        plowLeft,
        plowRight,
        ringMesh,
        materials: [moundMat, plowMat, ringMat],
        particleTimer: 0,
        lastSeenFrame: this.frameCounter,
      };
      this.burrowRigs.set(champId, rig);
    }

    rig.lastSeenFrame = this.frameCounter;
    rig.group.position.set(x, 0, z);
    rig.group.rotation.y = facing;

    const ringMat = rig.materials[2] as THREE.ShaderMaterial;
    ringMat.uniforms.uProgress.value = ((this.frameCounter * 0.03) % 0.65);
    ringMat.uniforms.uCoreColor.value.setHex(coreHex);
    ringMat.uniforms.uEdgeColor.value.setHex(edgeHex);
    (rig.materials[1] as THREE.MeshBasicMaterial).color.setHex(edgeHex);

    // Subtle churning heave on the dirt mound
    const pulse = 1 + Math.sin(this.frameCounter * 0.45) * 0.08;
    rig.moundMesh.scale.set(1.05 * pulse, 0.62, 1.2 * pulse);

    // Continuous Subterranean Earth-Wake Ribbon Trail!
    this.pushTrailPoint(
      `mole_burrow_${champId}`,
      x,
      0.16,
      z,
      hasGrabbed ? 1.85 : 1.45,
      16,
      hasGrabbed ? 0xf87171 : 0xfb923c,
      hasGrabbed ? 0x991b1b : 0x7c2d12,
      0.72
    );

    rig.particleTimer -= dt;
    if (rig.particleTimer <= 0) {
      rig.particleTimer = 0.055;
      this.spawnParticleBurst({
        x,
        y: 0.35,
        z,
        count: hasGrabbed ? 5 : 3,
        speedMin: 2.2,
        speedMax: 5.5,
        upBias: 3.5,
        sizeMin: 0.32,
        sizeMax: 0.65,
        lifeMin: 0.25,
        lifeMax: 0.5,
        coreHex,
        tailHex: edgeHex,
      });
    }
  }

  public emitRCapture(x: number, z: number): void {
    this.spawnTremorRing(x, 0.14, z, 3.8, 0xfef08a, 0xef4444, 0.52);
    this.spawnClawFlipbook(x, 1.1, z, 2.9, 0xfef08a, 0xef4444, 0.36);
    this.spawnDustFlipbook(x, 0.85, z, 2.8, 0xfca5a5, 0x991b1b, 0.46);
    this.spawnParticleBurst({
      x,
      y: 0.8,
      z,
      count: 34,
      speedMin: 4.0,
      speedMax: 10.0,
      upBias: 5.5,
      sizeMin: 0.38,
      sizeMax: 0.84,
      lifeMin: 0.36,
      lifeMax: 0.72,
      coreHex: 0xfef08a,
      tailHex: 0xef4444,
    });
  }

  public emitREmerge(
    x: number,
    z: number,
    targetX: number,
    targetZ: number,
    hadTarget: boolean
  ): void {
    // 1. Massive Eruption Crater + Uplift Dome + Rock Spikes + Dual Flipbooks
    this.spawnTremorRing(x, 0.14, z, 6.8, 0xfef9c3, 0xef4444, 0.78);
    this.spawnUpliftDome(x, z, 3.5, 0xfef08a, 0xef4444, 0.48);
    this.spawnDustFlipbook(x, 1.15, z, 4.6, 0xfdba74, 0x9a3412, 0.58);
    this.spawnClawFlipbook(x, 1.45, z, 4.0, 0xfef9c3, 0xef4444, 0.42);

    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + Math.random() * 0.25;
      const dist = 1.8 + Math.random() * 1.1;
      this.spawnRockSpike(x + Math.cos(a) * dist, z + Math.sin(a) * dist, 1.25 + Math.random() * 0.5, 0xef4444, 0.62);
    }

    if (hadTarget) {
      // Ascending eruption arc ribbon following the flung victim
      this.spawnDashRibbon(x, 0.5, z, targetX, 4.8, targetZ, 0.8, 0.82, 0xfef08a, 0xef4444, 0.5);
    }

    this.spawnParticleBurst({
      x,
      y: 0.65,
      z,
      count: 75,
      speedMin: 5.5,
      speedMax: 14.5,
      upBias: 7.5,
      gravity: 19,
      bounce: 0.45,
      sizeMin: 0.42,
      sizeMax: 1.02,
      lifeMin: 0.45,
      lifeMax: 0.95,
      coreHex: 0xfef9c3,
      tailHex: 0xef4444,
    });
  }

  // ==================== SHARED PRIMITIVE SPAWNERS ====================

  private spawnTremorRing(
    x: number,
    y: number,
    z: number,
    scale: number,
    coreHex: number,
    edgeHex: number,
    duration: number
  ): void {
    const mat = createTremorFractureMaterial(coreHex, edgeHex);
    const mesh = new THREE.Mesh(this.sharedPlaneGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.random() * Math.PI * 2;
    mesh.position.set(x, y, z);
    mesh.scale.set(scale, scale, 1);
    mesh.renderOrder = 23;
    this.scene.add(mesh);

    this.effects.push({
      life: duration,
      maxLife: duration,
      mesh,
      update: (_dt, p) => {
        mat.uniforms.uProgress.value = p;
      },
      dispose: () => {
        this.scene.remove(mesh);
        mat.dispose();
      },
    });
  }

  private spawnRockSpike(x: number, z: number, heightScale: number, edgeHex: number, duration: number): void {
    const mat = new THREE.MeshStandardMaterial({
      color: 0x5c3c28,
      emissive: edgeHex,
      emissiveIntensity: 0.55,
      roughness: 0.85,
      transparent: true,
      opacity: 0.95,
    });
    const spike = new THREE.Mesh(this.sharedRockSpikeGeo, mat);
    spike.position.set(x, -0.45, z);
    spike.rotation.set((Math.random() - 0.5) * 0.45, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.45);
    spike.scale.set(heightScale * 0.85, heightScale, heightScale * 0.85);
    spike.renderOrder = 26;
    this.scene.add(spike);

    this.effects.push({
      life: duration,
      maxLife: duration,
      mesh: spike,
      update: (_dt, p) => {
        // Fast jut upward, then sink back into the earth
        const rise = p < 0.25 ? p / 0.25 : 1 - (p - 0.25) / 0.75;
        spike.position.y = -0.5 + Math.pow(Math.max(0, rise), 0.7) * (0.85 * heightScale);
        mat.opacity = 1 - Math.pow(p, 2.0);
      },
      dispose: () => {
        this.scene.remove(spike);
        mat.dispose();
      },
    });
  }

  private spawnUpliftDome(
    x: number,
    z: number,
    maxRadius: number,
    coreHex: number,
    edgeHex: number,
    duration: number
  ): void {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uProgress: { value: 0 },
        uCoreColor: { value: new THREE.Color(coreHex) },
        uEdgeColor: { value: new THREE.Color(edgeHex) },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mv.xyz;
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uProgress;
        uniform vec3 uCoreColor;
        uniform vec3 uEdgeColor;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vec3 n = normalize(vNormal);
          vec3 v = normalize(vViewPos);
          float fresnel = pow(1.0 - abs(dot(n, v)), 1.9);
          float fade = 1.0 - smoothstep(0.22, 1.0, uProgress);
          float alpha = (0.14 + fresnel * 0.84) * fade * 0.8;
          if (alpha < 0.02) discard;
          gl_FragColor = vec4(mix(uEdgeColor, uCoreColor, fresnel * (1.0 - uProgress)), alpha);
        }
      `,
    });
    const dome = new THREE.Mesh(this.sharedUpliftDomeGeo, mat);
    dome.position.set(x, 0.05, z);
    dome.renderOrder = 31;
    this.scene.add(dome);

    this.effects.push({
      life: duration,
      maxLife: duration,
      mesh: dome,
      update: (_dt, p) => {
        mat.uniforms.uProgress.value = p;
        const ease = 1 - Math.pow(1 - p, 2.3);
        const r = 0.45 + ease * maxRadius;
        dome.scale.set(r, Math.max(0.3, r * 0.55), r);
      },
      dispose: () => {
        this.scene.remove(dome);
        mat.dispose();
      },
    });
  }

  private spawnClawCrescent(
    x: number,
    y: number,
    z: number,
    yaw: number,
    scale: number,
    coreHex: number,
    edgeHex: number,
    duration: number
  ): void {
    const mat = createClawSlashMaterial(coreHex, edgeHex, 0.94);
    const mesh = new THREE.Mesh(this.sharedClawGeo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = yaw;
    mesh.rotation.z = (Math.random() - 0.5) * 0.65;
    mesh.scale.set(scale, scale, scale);
    mesh.renderOrder = 32;
    this.scene.add(mesh);

    this.effects.push({
      life: duration,
      maxLife: duration,
      mesh,
      update: (_dt, p) => {
        mat.uniforms.uProgress.value = p;
        const s = scale * (0.9 + p * 0.35);
        mesh.scale.set(s, s, s);
      },
      dispose: () => {
        this.scene.remove(mesh);
        mat.dispose();
      },
    });
  }

  private spawnDashRibbon(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    arcHeight: number,
    width: number,
    headHex: number,
    tailHex: number,
    duration: number
  ): void {
    const geo = createDashRibbonGeometry(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1), arcHeight, width);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uProgress: { value: 0 },
        uHeadColor: { value: new THREE.Color(headHex) },
        uTailColor: { value: new THREE.Color(tailHex) },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uProgress;
        uniform vec3 uHeadColor;
        uniform vec3 uTailColor;
        varying vec2 vUv;
        void main() {
          float edge = sin(vUv.y * 3.14159265);
          float sweep = smoothstep(uProgress * 0.85 - 0.15, uProgress * 0.85 + 0.15, vUv.x);
          float fade = 1.0 - smoothstep(0.32, 1.0, uProgress);
          float alpha = edge * sweep * fade * 0.88;
          if (alpha < 0.02) discard;
          gl_FragColor = vec4(mix(uTailColor, uHeadColor, vUv.x), alpha);
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 30;
    this.scene.add(mesh);

    this.effects.push({
      life: duration,
      maxLife: duration,
      mesh,
      update: (_dt, p) => {
        mat.uniforms.uProgress.value = p;
      },
      dispose: () => {
        this.scene.remove(mesh);
        geo.dispose();
        mat.dispose();
      },
    });
  }

  private spawnDustFlipbook(
    x: number,
    y: number,
    z: number,
    scale: number,
    coreHex: number,
    edgeHex: number,
    duration: number
  ): void {
    const mat = createFlipbookMaterial(this.dustFlipbookTex, coreHex, edgeHex, 0.72, false);
    const mesh = new THREE.Mesh(this.sharedPlaneGeo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(scale, scale, 1);
    mesh.renderOrder = 29;
    this.scene.add(mesh);

    this.effects.push({
      life: duration,
      maxLife: duration,
      mesh,
      billboard: true,
      update: (dt, p) => {
        mat.uniforms.uProgress.value = p;
        mesh.position.y += dt * 1.1;
        const s = scale * (0.82 + p * 0.75);
        mesh.scale.set(s, s, 1);
      },
      dispose: () => {
        this.scene.remove(mesh);
        mat.dispose();
      },
    });
  }

  private spawnClawFlipbook(
    x: number,
    y: number,
    z: number,
    scale: number,
    coreHex: number,
    edgeHex: number,
    duration: number
  ): void {
    const mat = createFlipbookMaterial(this.clawFlipbookTex, coreHex, edgeHex, 0.96, true);
    const mesh = new THREE.Mesh(this.sharedPlaneGeo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(scale, scale, 1);
    mesh.renderOrder = 33;
    this.scene.add(mesh);

    this.effects.push({
      life: duration,
      maxLife: duration,
      mesh,
      billboard: true,
      update: (_dt, p) => {
        mat.uniforms.uProgress.value = p;
        const s = scale * (0.82 + p * 0.35);
        mesh.scale.set(s, s, 1);
      },
      dispose: () => {
        this.scene.remove(mesh);
        mat.dispose();
      },
    });
  }

  private pushTrailPoint(
    key: string,
    x: number,
    y: number,
    z: number,
    width: number,
    maxPoints: number,
    headHex: number,
    tailHex: number,
    baseOpacity: number
  ): void {
    let trail = this.trails.get(key);
    if (!trail) {
      const positions = new Float32Array(maxPoints * 2 * 3);
      const uvs = new Float32Array(maxPoints * 2 * 2);
      const indices: number[] = [];

      for (let i = 0; i < maxPoints; i++) {
        const u = i / (maxPoints - 1);
        uvs[i * 4] = u;
        uvs[i * 4 + 1] = 0;
        uvs[i * 4 + 2] = u;
        uvs[i * 4 + 3] = 1;
        if (i < maxPoints - 1) {
          const b = i * 2;
          indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
      }

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geometry.setIndex(indices);

      const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uOpacity: { value: baseOpacity },
          uHeadColor: { value: new THREE.Color(headHex) },
          uTailColor: { value: new THREE.Color(tailHex) },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uOpacity;
          uniform vec3 uHeadColor;
          uniform vec3 uTailColor;
          varying vec2 vUv;
          void main() {
            float edge = sin(vUv.y * 3.14159265);
            float fade = pow(1.0 - vUv.x, 1.3);
            float alpha = edge * fade * uOpacity;
            if (alpha < 0.02) discard;
            gl_FragColor = vec4(mix(uHeadColor, uTailColor, vUv.x), alpha);
          }
        `,
      });

      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = 22;
      this.scene.add(mesh);

      trail = {
        key,
        active: true,
        fadeLife: 0.45,
        maxFadeLife: 0.45,
        points: [new THREE.Vector3(x, y, z)],
        maxPoints,
        width,
        baseOpacity,
        mesh,
        geometry,
        material,
      };
      this.trails.set(key, trail);
    }

    trail.active = true;
    trail.fadeLife = trail.maxFadeLife;
    trail.material.uniforms.uHeadColor.value.setHex(headHex);
    trail.material.uniforms.uTailColor.value.setHex(tailHex);
    trail.width = width;
    trail.points.unshift(new THREE.Vector3(x, y, z));
    if (trail.points.length > trail.maxPoints) {
      trail.points.length = trail.maxPoints;
    }
  }

  // ==================== FRAME UPDATE & CLEANUP ====================

  public update(dt: number, camera?: THREE.Camera): void {
    const safeDt = Math.min(0.05, Math.max(0.0001, dt));
    this.frameCounter++;

    // 1. Transient effects
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      fx.life -= safeDt;
      if (fx.life <= 0) {
        fx.dispose();
        this.effects.splice(i, 1);
        continue;
      }
      const p = 1 - fx.life / fx.maxLife;
      if (fx.billboard && camera) {
        fx.mesh.quaternion.copy(camera.quaternion);
      }
      fx.update(safeDt, p);
    }

    // 2. GPU Particle System buffer update
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= safeDt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      const damp = Math.exp(-pt.drag * safeDt);
      pt.vx *= damp;
      pt.vz *= damp;
      pt.vy -= pt.gravity * safeDt;
      pt.x += pt.vx * safeDt;
      pt.y += pt.vy * safeDt;
      pt.z += pt.vz * safeDt;
      if (pt.y < 0.06) {
        pt.y = 0.06;
        if (pt.vy < -0.5) {
          pt.vy = -pt.vy * pt.bounce;
          pt.vx *= 0.72;
          pt.vz *= 0.72;
        } else {
          pt.vy = 0;
        }
      }
    }

    const pCount = this.particles.length;
    for (let i = 0; i < pCount; i++) {
      const pt = this.particles[i];
      const p = 1 - pt.life / pt.maxLife;
      const i3 = i * 3;
      this.particlePositions[i3] = pt.x;
      this.particlePositions[i3 + 1] = pt.y;
      this.particlePositions[i3 + 2] = pt.z;

      this.particleColors[i3] = THREE.MathUtils.lerp(pt.colorCore.r, pt.colorTail.r, p);
      this.particleColors[i3 + 1] = THREE.MathUtils.lerp(pt.colorCore.g, pt.colorTail.g, p);
      this.particleColors[i3 + 2] = THREE.MathUtils.lerp(pt.colorCore.b, pt.colorTail.b, p);

      this.particleSizes[i] = pt.size * (1 - p * 0.45);
      this.particleAlphas[i] = Math.sin(Math.min(1, p * 4) * Math.PI * 0.5) * (1 - Math.pow(p, 1.65));
    }
    this.particleGeo.setDrawRange(0, pCount);
    if (pCount > 0) {
      (this.particleGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.particleGeo.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
      (this.particleGeo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
      (this.particleGeo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    }

    // 3. Continuous Ribbon Trails (zero allocation)
    for (const [key, trail] of this.trails.entries()) {
      if (!trail.active) {
        trail.fadeLife -= safeDt;
        if (trail.fadeLife <= 0) {
          this.destroyTrail(trail);
          this.trails.delete(key);
          continue;
        }
      }
      trail.active = false;

      const pts = trail.points;
      while (pts.length < trail.maxPoints) {
        pts.push(pts[pts.length - 1].clone());
      }

      const posAttr = trail.geometry.getAttribute('position') as THREE.BufferAttribute;
      if (camera) {
        _viewDir.subVectors(camera.position, pts[0]).normalize();
      } else {
        _viewDir.copy(_up);
      }

      for (let k = 0; k < trail.maxPoints; k++) {
        const curr = pts[k];
        const prev = pts[Math.max(0, k - 1)];
        const next = pts[Math.min(trail.maxPoints - 1, k + 1)];
        _tangent.subVectors(prev, next);
        if (_tangent.lengthSq() < 1e-5) _tangent.set(0, 0, 1);
        _tangent.normalize();
        _side.crossVectors(_tangent, _viewDir).normalize();
        const halfW = trail.width * 0.5 * (1 - k / (trail.maxPoints - 1));
        posAttr.setXYZ(k * 2, curr.x - _side.x * halfW, curr.y - _side.y * halfW, curr.z - _side.z * halfW);
        posAttr.setXYZ(k * 2 + 1, curr.x + _side.x * halfW, curr.y + _side.y * halfW, curr.z + _side.z * halfW);
      }
      posAttr.needsUpdate = true;

      const fadeRatio = trail.fadeLife / trail.maxFadeLife;
      trail.material.uniforms.uOpacity.value = trail.baseOpacity * fadeRatio;
    }

    // 4. Prune stale burrow rigs if Mole died or swapped mid-R
    for (const [id, rig] of this.burrowRigs.entries()) {
      if (this.frameCounter - rig.lastSeenFrame > 2) {
        this.destroyBurrow(rig);
        this.burrowRigs.delete(id);
      }
    }
  }

  private destroyTrail(trail: RibbonTrail): void {
    this.scene.remove(trail.mesh);
    trail.geometry.dispose();
    trail.material.dispose();
  }

  private destroyBurrow(rig: BurrowMoundRig): void {
    this.scene.remove(rig.group);
    for (const m of rig.materials) m.dispose();
  }

  public clear(): void {
    for (const fx of this.effects) fx.dispose();
    this.effects.length = 0;

    this.particles.length = 0;
    this.particleGeo.setDrawRange(0, 0);

    for (const trail of this.trails.values()) this.destroyTrail(trail);
    this.trails.clear();

    for (const rig of this.burrowRigs.values()) this.destroyBurrow(rig);
    this.burrowRigs.clear();
  }

  public dispose(): void {
    this.clear();
    this.scene.remove(this.particlePoints);
    this.particleGeo.dispose();
    this.particleMat.dispose();
    this.dustFlipbookTex.dispose();
    this.clawFlipbookTex.dispose();
    this.particleTex.dispose();
    this.sharedPlaneGeo.dispose();
    this.sharedClawGeo.dispose();
    this.sharedRockSpikeGeo.dispose();
    this.sharedMoundGeo.dispose();
    this.sharedUpliftDomeGeo.dispose();
  }
}
