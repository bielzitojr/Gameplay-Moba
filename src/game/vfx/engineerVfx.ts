import * as THREE from 'three';

// Module-scope scratch helpers (zero GC in per-frame loop)
const _viewDir = new THREE.Vector3();
const _tangent = new THREE.Vector3();
const _side = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

export type EngineerProjectileTheme = 'eng_bolt' | 'eng_artillery' | 'eng_support' | 'eng_automaton';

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

interface CommandMarkRig {
  group: THREE.Group;
  ringMesh: THREE.Mesh;
  diamondMesh: THREE.Mesh;
  materials: THREE.Material[];
  pulseTimer: number;
  lastSeenFrame: number;
}

interface StructureAuraRig {
  group: THREE.Group;
  domeMesh: THREE.Mesh;
  gyroRing: THREE.Mesh;
  groundPad: THREE.Mesh;
  materials: THREE.ShaderMaterial[];
  sparkTimer: number;
  lastSeenFrame: number;
}

interface AutomatonAuraRig {
  group: THREE.Group;
  coreAura: THREE.Mesh;
  orbitRingA: THREE.Mesh;
  orbitRingB: THREE.Mesh;
  groundCircle: THREE.Mesh;
  materials: THREE.ShaderMaterial[];
  sparkTimer: number;
  lastSeenFrame: number;
}

function pseudoNoise(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * 4x4 (16-frame) Flipbook Atlas: Electric Arc-Weld & Plasma Discharge Explosion.
 */
function createArcFlashFlipbookTexture(): THREE.CanvasTexture {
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

    const alpha = Math.max(0, 1 - Math.pow(t, 1.5));
    const coreR = (10 + Math.pow(t, 0.65) * 42) * (1 - t * 0.12);

    if (alpha > 0.02) {
      // Glowing plasma discharge core
      const grad = ctx.createRadialGradient(0, 0, coreR * 0.05, 0, 0, coreR * 1.15);
      grad.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
      grad.addColorStop(0.35, `rgba(210, 245, 255, ${alpha * 0.9})`);
      grad.addColorStop(0.7, `rgba(110, 200, 255, ${alpha * 0.45})`);
      grad.addColorStop(1, 'rgba(30, 110, 200, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, coreR * 1.15, 0, Math.PI * 2);
      ctx.fill();

      // Jagged electric lightning arcs radiating outward
      const arcs = 10;
      ctx.lineCap = 'round';
      for (let k = 0; k < arcs; k++) {
        const baseA = (k / arcs) * Math.PI * 2 + pseudoNoise(k * 17 + frame * 3) * 0.45;
        const reach = (18 + t * 44) * (0.7 + pseudoNoise(k * 23 + frame) * 0.45);
        ctx.beginPath();
        ctx.moveTo(Math.cos(baseA) * (4 + t * 8), Math.sin(baseA) * (4 + t * 8));
        for (let seg = 1; seg <= 3; seg++) {
          const frac = seg / 3;
          const jitter = (pseudoNoise(k * 31 + seg * 13 + frame * 7) - 0.5) * 0.55;
          const a = baseA + jitter;
          const r = 6 + reach * frac;
          ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.strokeStyle = `rgba(255, 255, 255, ${alpha * (0.65 + pseudoNoise(k + frame) * 0.35)})`;
        ctx.lineWidth = Math.max(1.0, (3.2 - t * 2.1));
        ctx.stroke();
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
 * 4x4 (16-frame) Flipbook Atlas: Holographic Tech Circuit / Blueprint Deployment Pulse.
 */
function createBlueprintFlipbookTexture(): THREE.CanvasTexture {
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
    ctx.rotate(t * 0.85);

    const alpha = Math.sin(Math.min(1, t * 2.5) * Math.PI * 0.5) * (1 - Math.pow(t, 1.45));
    if (alpha > 0.02) {
      // Segmented hex ring expanding outward
      const hexR = 14 + t * 44;
      ctx.beginPath();
      for (let i = 0; i <= 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const px = Math.cos(a) * hexR;
        const py = Math.sin(a) * hexR;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = `rgba(255, 255, 255, ${alpha * 0.95})`;
      ctx.lineWidth = 3.5 * (1 - t * 0.4);
      ctx.stroke();

      // Inner dashed tech arc
      const arcR = 8 + t * 30;
      ctx.lineWidth = 2.5;
      for (let s = 0; s < 4; s++) {
        const a0 = s * (Math.PI * 0.5) + 0.15;
        const a1 = a0 + 0.95;
        ctx.beginPath();
        ctx.arc(0, 0, arcR, a0, a1);
        ctx.strokeStyle = `rgba(210, 245, 255, ${alpha * 0.85})`;
        ctx.stroke();
      }

      // Corner digital ticks
      for (let c = 0; c < 6; c++) {
        const a = (c / 6) * Math.PI * 2;
        const r0 = hexR * 0.82;
        const r1 = hexR * 1.14;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
        ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
        ctx.strokeStyle = `rgba(255, 255, 255, ${alpha * 0.8})`;
        ctx.lineWidth = 2.0;
        ctx.stroke();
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
 * Generates a crisp glowing spark/nanite particle sprite texture.
 */
function createTechParticleTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size * 0.46);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.32, 'rgba(220, 248, 255, 0.92)');
  grad.addColorStop(0.68, 'rgba(120, 210, 255, 0.35)');
  grad.addColorStop(1, 'rgba(40, 140, 240, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Curved arcing ribbon geometry connecting two world-space points (deploy/upgrade/fusion beam).
 */
function createArcBeamGeometry(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  arcHeight: number,
  width: number,
  segs = 20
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
 * Custom GLSL ShaderMaterial that samples and smoothly blends a 4x4 Flipbook atlas.
 */
function createFlipbookMaterial(
  atlas: THREE.Texture,
  coreHex: number,
  edgeHex: number,
  opacity = 0.95
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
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
 * Custom GLSL ShaderMaterial for Holographic Blueprint Grid Pads (Q/W Deploy, E Upgrade, R Fusion).
 */
function createBlueprintGridMaterial(coreHex: number, edgeHex: number): THREE.ShaderMaterial {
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

        // Digital blueprint grid lines
        vec2 grid = abs(fract(vUv * 10.0 - 0.5) - 0.5) / 0.06;
        float gridLine = 1.0 - min(1.0, min(grid.x, grid.y));

        // Expanding holographic scan ring
        float waveR = mix(0.15, 0.95, pow(uProgress, 0.6));
        float ring = 1.0 - smoothstep(0.0, 0.11, abs(r - waveR));
        float rim = 1.0 - smoothstep(0.0, 0.09, abs(r - 0.88));

        float fade = 1.0 - smoothstep(0.42, 1.0, uProgress);
        float radialFalloff = 1.0 - smoothstep(0.55, 0.98, r);
        float alpha = (gridLine * radialFalloff * 0.45 + ring * 0.9 + rim * 0.55) * fade;
        if (alpha < 0.02) discard;

        vec3 col = mix(uEdgeColor, uCoreColor, clamp(ring * 0.75 + rim * 0.45, 0.0, 1.0));
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `,
  });
}

/**
 * Custom GLSL ShaderMaterial for Holographic Structure / Upgrade Conduit Dome.
 */
function createConduitDomeMaterial(coreHex: number, rimHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(coreHex) },
      uRimColor: { value: new THREE.Color(rimHex) },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewPos;
      varying vec2 vUv;
      varying vec3 vLocalPos;
      void main() {
        vUv = uv;
        vLocalPos = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uCoreColor;
      uniform vec3 uRimColor;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      varying vec2 vUv;
      varying vec3 vLocalPos;

      void main() {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(vViewPos);
        float fresnel = pow(1.0 - abs(dot(n, v)), 2.1);
        float circuitBand = smoothstep(0.72, 0.98, sin(vLocalPos.y * 8.0 - uTime * 7.5));
        float vertCols = smoothstep(0.8, 0.98, abs(sin(vUv.x * 25.13 + uTime * 2.0)));
        float alpha = 0.08 + fresnel * 0.52 + circuitBand * 0.25 + vertCols * 0.16;
        vec3 col = mix(uRimColor, uCoreColor, clamp(fresnel * 0.65 + circuitBand * 0.5, 0.0, 1.0));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Custom GLSL ShaderMaterial for Passive "Rede de Comando" Target-Lock Reticle.
 */
function createCommandLockMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(0x38bdf8) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vUv;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;

        float a = atan(p.y, p.x);
        // 4 rotating target bracket arcs
        float bracket = smoothstep(0.4, 0.85, cos(a * 4.0 - uTime * 3.8));
        float outerRing = (1.0 - smoothstep(0.0, 0.075, abs(r - 0.82))) * bracket;
        float innerRing = 1.0 - smoothstep(0.0, 0.055, abs(r - 0.48));
        // Cardinal crosshair ticks
        float crossX = step(abs(p.y), 0.045) * step(0.58, abs(p.x)) * step(abs(p.x), 0.94);
        float crossY = step(abs(p.x), 0.045) * step(0.58, abs(p.y)) * step(abs(p.y), 0.94);

        float pulse = 0.72 + 0.28 * sin(uTime * 9.0);
        float alpha = (outerRing * 0.95 + innerRing * 0.55 + max(crossX, crossY) * 0.9) * pulse;
        if (alpha < 0.03) discard;

        vec3 col = mix(uColor, vec3(0.92, 0.98, 1.0), clamp(outerRing * 0.5 + max(crossX, crossY) * 0.6, 0.0, 1.0));
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `,
  });
}

/**
 * Dedicated Real-Time VFX System for Engenheiro (`engineer`).
 * Implements all 5 requested techniques across Passive, Q, W, E, R (Hijack & Automaton Fusion),
 * Support/Turret/Robot units, and Engineer plasma projectiles:
 *  1. Particle Systems (GPU Points pool for welding sparks, nanite motes, plasma embers & heal motes)
 *  2. Flipbook Animation (Procedural 4x4 Electric Arc-Flash & Holographic Blueprint Pulse spritesheets)
 *  3. Shaders & Materials (Blueprint grid pads, holographic conduit domes, target-lock shader, arc ribbons)
 *  4. Mesh VFX (Holographic drop-pod cages, rotating gyro rings, target-lock octahedrons, fusion pillars)
 *  5. Trails & Ribbons (Deploy/Upgrade/Fusion energy tether beams + continuous projectile plasma ribbons)
 */
export class EngineerVfxSystem {
  private scene: THREE.Scene;

  private arcFlipbookTex: THREE.CanvasTexture;
  private blueprintFlipbookTex: THREE.CanvasTexture;
  private particleTex: THREE.CanvasTexture;

  private sharedPlaneGeo: THREE.PlaneGeometry;
  private sharedScaffoldGeo: THREE.CylinderGeometry;
  private sharedConduitDomeGeo: THREE.SphereGeometry;
  private sharedGyroGeo: THREE.TorusGeometry;
  private sharedDiamondGeo: THREE.OctahedronGeometry;
  private sharedFusionPillarGeo: THREE.CylinderGeometry;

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
  private commandMarks = new Map<string, CommandMarkRig>();
  private structureAuras = new Map<string, StructureAuraRig>();
  private automatonAuras = new Map<string, AutomatonAuraRig>();
  private frameCounter = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    this.arcFlipbookTex = createArcFlashFlipbookTexture();
    this.blueprintFlipbookTex = createBlueprintFlipbookTexture();
    this.particleTex = createTechParticleTexture();

    this.sharedPlaneGeo = new THREE.PlaneGeometry(1, 1);
    this.sharedScaffoldGeo = new THREE.CylinderGeometry(1.45, 1.55, 2.5, 6, 1, true);
    this.sharedConduitDomeGeo = new THREE.SphereGeometry(1.55, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.55);
    this.sharedGyroGeo = new THREE.TorusGeometry(1.15, 0.06, 8, 28);
    this.sharedDiamondGeo = new THREE.OctahedronGeometry(0.32, 0);
    this.sharedFusionPillarGeo = new THREE.CylinderGeometry(1.45, 0.75, 5.2, 20, 1, true);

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
          gl_PointSize = clamp(aSize * uPixelRatio * (260.0 / max(1.0, -mv.z)), 2.0, 60.0);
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
  }): void {
    const coreColor = new THREE.Color(opts.coreHex);
    const tailColor = new THREE.Color(opts.tailHex);

    for (let i = 0; i < opts.count; i++) {
      if (this.particles.length >= this.maxParticles) {
        this.particles.shift();
      }
      const angle = Math.random() * Math.PI * 2;
      const spd = opts.speedMin + Math.random() * (opts.speedMax - opts.speedMin);
      const horiz = 0.45 + Math.random() * 0.75;
      const maxLife =
        (opts.lifeMin ?? 0.35) + Math.random() * ((opts.lifeMax ?? 0.68) - (opts.lifeMin ?? 0.35));

      this.particles.push({
        x: opts.x + (Math.random() - 0.5) * 0.4,
        y: opts.y + Math.random() * 0.35,
        z: opts.z + (Math.random() - 0.5) * 0.4,
        vx: Math.sin(angle) * spd * horiz,
        vy: (opts.upBias ?? 3.0) + Math.random() * spd * 0.55,
        vz: Math.cos(angle) * spd * horiz,
        gravity: opts.gravity ?? 16,
        drag: opts.drag ?? 1.5,
        bounce: opts.bounce ?? 0.4,
        life: maxLife,
        maxLife,
        size: (opts.sizeMin ?? 0.32) + Math.random() * ((opts.sizeMax ?? 0.7) - (opts.sizeMin ?? 0.32)),
        colorCore: coreColor,
        colorTail: tailColor,
      });
    }
  }

  // ==================== PASSIVE — REDE DE COMANDO ====================

  public syncCommandMark(
    ownerId: string,
    target: { x: number; y: number; z: number; radius: number } | null,
    dt: number
  ): void {
    let rig = this.commandMarks.get(ownerId);
    if (!target) {
      if (rig) {
        this.destroyCommandMark(rig);
        this.commandMarks.delete(ownerId);
      }
      return;
    }

    if (!rig) {
      const group = new THREE.Group();
      const ringMat = createCommandLockMaterial();
      const ringMesh = new THREE.Mesh(this.sharedPlaneGeo, ringMat);
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.y = 0.11;
      ringMesh.renderOrder = 25;

      const diamondMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const diamondMesh = new THREE.Mesh(this.sharedDiamondGeo, diamondMat);
      diamondMesh.position.y = 2.65;
      diamondMesh.renderOrder = 32;

      group.add(ringMesh, diamondMesh);
      this.scene.add(group);

      rig = {
        group,
        ringMesh,
        diamondMesh,
        materials: [ringMat, diamondMat],
        pulseTimer: 0,
        lastSeenFrame: this.frameCounter,
      };
      this.commandMarks.set(ownerId, rig);
    }

    rig.lastSeenFrame = this.frameCounter;
    rig.group.position.set(target.x, target.y, target.z);
    const ringSize = Math.max(2.6, target.radius * 2.8);
    rig.ringMesh.scale.set(ringSize, ringSize, 1);

    const ringMat = rig.materials[0] as THREE.ShaderMaterial;
    ringMat.uniforms.uTime.value += dt;

    rig.diamondMesh.rotation.y += dt * 3.8;
    rig.diamondMesh.position.y = 2.6 + Math.sin(ringMat.uniforms.uTime.value * 5.0) * 0.16;

    rig.pulseTimer -= dt;
    if (rig.pulseTimer <= 0) {
      rig.pulseTimer = 0.55;
      this.spawnBlueprintFlipbook(target.x, 0.14, target.z, ringSize * 0.9, 0xbae6fd, 0x0ea5e9, 0.45, true);
    }
  }

  // ==================== Q & W — DEPLOY DE ESTRUTURAS ====================

  public emitQDeploy(casterX: number, casterZ: number, posX: number, posZ: number): void {
    // 1. Arcing cyan blueprint transfer ribbon from Engineer to Factory site
    this.spawnArcBeam(casterX, 1.2, casterZ, posX, 0.95, posZ, 1.5, 0.44, 0x7dd3fc, 0x0284c7, 0.4);

    // 2. Holographic construction drop-pod scaffold cage Mesh VFX
    this.spawnHologramScaffold(posX, posZ, 0x38bdf8, 0.62);

    // 3. Blueprint grid shader pad + Flipbooks + Arc welding sparks
    this.spawnBlueprintPad(posX, posZ, 4.4, 0xbae6fd, 0x0ea5e9, 0.65);
    this.spawnBlueprintFlipbook(posX, 0.16, posZ, 4.0, 0xbae6fd, 0x0ea5e9, 0.52, true);
    this.spawnArcFlipbook(posX, 1.1, posZ, 2.7, 0xe0f2fe, 0x0284c7, 0.36);

    this.spawnParticleBurst({
      x: posX,
      y: 0.9,
      z: posZ,
      count: 34,
      speedMin: 3.5,
      speedMax: 9.0,
      upBias: 4.5,
      sizeMin: 0.34,
      sizeMax: 0.78,
      lifeMin: 0.35,
      lifeMax: 0.72,
      coreHex: 0xe0f2fe,
      tailHex: 0x0ea5e9,
    });
  }

  public emitWDeploy(casterX: number, casterZ: number, posX: number, posZ: number): void {
    // 1. Arcing amber-cyan artillery deployment ribbon
    this.spawnArcBeam(casterX, 1.2, casterZ, posX, 1.15, posZ, 1.65, 0.44, 0xfef08a, 0xf59e0b, 0.4);

    // 2. Holographic drop-pod scaffold cage Mesh VFX
    this.spawnHologramScaffold(posX, posZ, 0xf59e0b, 0.62);

    // 3. Blueprint grid shader pad + Flipbooks + Welding sparks
    this.spawnBlueprintPad(posX, posZ, 4.2, 0xfef08a, 0xf59e0b, 0.65);
    this.spawnBlueprintFlipbook(posX, 0.16, posZ, 3.8, 0xfef08a, 0xf59e0b, 0.52, true);
    this.spawnArcFlipbook(posX, 1.2, posZ, 2.8, 0xfef9c3, 0xea580c, 0.38);

    this.spawnParticleBurst({
      x: posX,
      y: 1.0,
      z: posZ,
      count: 34,
      speedMin: 3.8,
      speedMax: 9.2,
      upBias: 4.6,
      sizeMin: 0.35,
      sizeMax: 0.8,
      lifeMin: 0.35,
      lifeMax: 0.72,
      coreHex: 0xfef08a,
      tailHex: 0xf59e0b,
    });
  }

  // ==================== E — PROTOCOLO DE APRIMORAMENTO ====================

  public emitEUpgrade(
    casterX: number,
    casterZ: number,
    structX: number,
    structZ: number,
    isFactory: boolean
  ): void {
    const coreHex = isFactory ? 0x67e8f9 : 0xfef08a;
    const edgeHex = isFactory ? 0x0891b2 : 0xf59e0b;

    // 1. High-energy Upgrade Conduit Ribbon linking Engineer -> Structure
    this.spawnArcBeam(casterX, 1.25, casterZ, structX, 1.45, structZ, 1.1, 0.55, coreHex, edgeHex, 0.46);

    // 2. Expanding Blueprint Pad + Dual Flipbook Surge + Rising Gyro Halo Mesh
    this.spawnBlueprintPad(structX, structZ, 5.2, coreHex, edgeHex, 0.7);
    this.spawnBlueprintFlipbook(structX, 0.18, structZ, 4.8, coreHex, edgeHex, 0.55, true);
    this.spawnArcFlipbook(structX, 1.4, structZ, 3.5, 0xffffff, edgeHex, 0.42);

    // Rising upgrade halo ring Mesh VFX
    const haloMat = new THREE.MeshBasicMaterial({
      color: coreHex,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Mesh(this.sharedGyroGeo, haloMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.set(structX, 0.25, structZ);
    halo.scale.set(1.35, 1.35, 1.35);
    halo.renderOrder = 32;
    this.scene.add(halo);
    this.effects.push({
      life: 0.55,
      maxLife: 0.55,
      mesh: halo,
      update: (dt, p) => {
        halo.position.y = 0.25 + p * 2.5;
        halo.rotation.z += dt * 8;
        const s = 1.35 - p * 0.4;
        halo.scale.set(s, s, s);
        haloMat.opacity = (1 - p) * 0.9;
      },
      dispose: () => {
        this.scene.remove(halo);
        haloMat.dispose();
      },
    });

    // 3. Nanite upgrade spark fountain
    this.spawnParticleBurst({
      x: structX,
      y: 1.1,
      z: structZ,
      count: 42,
      speedMin: 3.0,
      speedMax: 8.0,
      upBias: 6.0,
      gravity: 10,
      sizeMin: 0.36,
      sizeMax: 0.85,
      lifeMin: 0.42,
      lifeMax: 0.82,
      coreHex,
      tailHex: edgeHex,
    });
  }

  // ==================== R — MONOPÓLIO (HIJACK & FUSÃO DE AUTÔMATO) ====================

  public emitRHijack(casterX: number, casterZ: number, targetX: number, targetZ: number): void {
    // 1. Override Ribbon Tether
    this.spawnArcBeam(casterX, 1.35, casterZ, targetX, 2.2, targetZ, 2.2, 0.65, 0xfef08a, 0xeab308, 0.56);

    // 2. Massive Gold-Electric Arc Discharge & Blueprint Grid Override
    this.spawnBlueprintPad(targetX, targetZ, 6.8, 0xfef08a, 0xeab308, 0.8);
    this.spawnBlueprintFlipbook(targetX, 0.2, targetZ, 6.4, 0xfef08a, 0xeab308, 0.6, true);
    this.spawnArcFlipbook(targetX, 2.1, targetZ, 4.4, 0xffffff, 0xeab308, 0.48);

    // 3. Expanding EMP Dome Mesh VFX
    this.spawnPulseDome(targetX, targetZ, 3.6, 0xfef08a, 0xeab308, 0.52);

    this.spawnParticleBurst({
      x: targetX,
      y: 1.8,
      z: targetZ,
      count: 55,
      speedMin: 4.5,
      speedMax: 11.5,
      upBias: 5.0,
      sizeMin: 0.4,
      sizeMax: 0.92,
      lifeMin: 0.45,
      lifeMax: 0.88,
      coreHex: 0xfef9c3,
      tailHex: 0xeab308,
    });
  }

  public emitRSelectFirst(casterX: number, casterZ: number, structX: number, structZ: number): void {
    this.spawnArcBeam(casterX, 1.25, casterZ, structX, 1.35, structZ, 1.2, 0.36, 0xfef08a, 0xeab308, 0.35);
    this.spawnBlueprintPad(structX, structZ, 4.2, 0xfef08a, 0xeab308, 0.55);
    this.spawnBlueprintFlipbook(structX, 0.18, structZ, 4.0, 0xfef08a, 0xeab308, 0.5, true);
    this.spawnParticleBurst({
      x: structX,
      y: 1.2,
      z: structZ,
      count: 20,
      speedMin: 2.5,
      speedMax: 5.5,
      upBias: 4.2,
      sizeMin: 0.32,
      sizeMax: 0.65,
      lifeMin: 0.3,
      lifeMax: 0.58,
      coreHex: 0xfef08a,
      tailHex: 0xeab308,
    });
  }

  public emitRFusion(
    s1X: number,
    s1Z: number,
    s2X: number,
    s2Z: number,
    outX: number,
    outZ: number
  ): void {
    // 1. Twin Plasma Fusion Convergence Ribbons pulling energy from both structures into the Automaton spawn!
    this.spawnArcBeam(s1X, 1.4, s1Z, outX, 1.65, outZ, 2.4, 0.72, 0xfef9c3, 0xeab308, 0.65);
    this.spawnArcBeam(s2X, 1.4, s2Z, outX, 1.65, outZ, 2.4, 0.72, 0x7dd3fc, 0xeab308, 0.65);
    this.spawnArcFlipbook(s1X, 1.2, s1Z, 2.8, 0xfef08a, 0xf59e0b, 0.38);
    this.spawnArcFlipbook(s2X, 1.2, s2Z, 2.8, 0xbae6fd, 0xeab308, 0.38);

    // 2. Mesh VFX: Vertical Golden Fusion Conduit Pillar at spawn site
    const pillarMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uProgress: { value: 0 },
        uCore: { value: new THREE.Color(0xfef9c3) },
        uEdge: { value: new THREE.Color(0xeab308) },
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
        uniform vec3 uCore;
        uniform vec3 uEdge;
        varying vec2 vUv;
        void main() {
          float bands = 0.6 + 0.4 * sin(vUv.x * 24.0 - uProgress * 18.0);
          float vFade = sin(vUv.y * 3.14159265);
          float alpha = bands * vFade * (1.0 - smoothstep(0.35, 1.0, uProgress)) * 0.88;
          if (alpha < 0.02) discard;
          gl_FragColor = vec4(mix(uEdge, uCore, vFade * bands), alpha);
        }
      `,
    });
    const pillar = new THREE.Mesh(this.sharedFusionPillarGeo, pillarMat);
    pillar.position.set(outX, 2.6, outZ);
    pillar.renderOrder = 32;
    this.scene.add(pillar);
    this.effects.push({
      life: 0.65,
      maxLife: 0.65,
      mesh: pillar,
      update: (dt, p) => {
        pillarMat.uniforms.uProgress.value = p;
        pillar.rotation.y += dt * 7.5;
        const sXZ = 1.25 - p * 0.45;
        pillar.scale.set(sXZ, 0.85 + p * 0.45, sXZ);
      },
      dispose: () => {
        this.scene.remove(pillar);
        pillarMat.dispose();
      },
    });

    // 3. Colossal Blueprint Grid + Pulse Dome + Dual Flipbook Explosion + Golden Storm
    this.spawnBlueprintPad(outX, outZ, 7.6, 0xfef9c3, 0xeab308, 0.88);
    this.spawnPulseDome(outX, outZ, 4.2, 0xfef9c3, 0xeab308, 0.62);
    this.spawnBlueprintFlipbook(outX, 0.2, outZ, 7.0, 0xfef9c3, 0xeab308, 0.66, true);
    this.spawnArcFlipbook(outX, 1.6, outZ, 4.8, 0xffffff, 0xf59e0b, 0.5);

    this.spawnParticleBurst({
      x: outX,
      y: 1.2,
      z: outZ,
      count: 85,
      speedMin: 5.5,
      speedMax: 14.5,
      upBias: 7.5,
      gravity: 16,
      sizeMin: 0.42,
      sizeMax: 1.02,
      lifeMin: 0.48,
      lifeMax: 0.96,
      coreHex: 0xfef9c3,
      tailHex: 0xeab308,
    });
  }

  // ==================== PERSISTENT STRUCTURE & AUTOMATON AURAS ====================

  public syncStructureAura(
    id: string,
    x: number,
    z: number,
    structureType: 'factory' | 'turret_nest',
    upgraded: boolean,
    hijacked: boolean,
    dt: number
  ): void {
    const showAura = upgraded || hijacked;
    let rig = this.structureAuras.get(id);
    if (!showAura) {
      if (rig) {
        this.destroyStructureAura(rig);
        this.structureAuras.delete(id);
      }
      return;
    }

    const coreHex = hijacked ? 0xfef08a : structureType === 'factory' ? 0x67e8f9 : 0xfde047;
    const rimHex = hijacked ? 0xeab308 : structureType === 'factory' ? 0x0284c7 : 0xea580c;

    if (!rig) {
      const group = new THREE.Group();
      const domeMat = createConduitDomeMaterial(coreHex, rimHex);
      const domeMesh = new THREE.Mesh(this.sharedConduitDomeGeo, domeMat);
      domeMesh.position.y = 0.05;
      domeMesh.renderOrder = 26;

      const gyroMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color(coreHex) },
        },
        vertexShader: `
          void main() {
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform vec3 uColor;
          void main() {
            gl_FragColor = vec4(uColor, 0.58 + 0.25 * sin(uTime * 6.0));
          }
        `,
      });
      const gyroRing = new THREE.Mesh(this.sharedGyroGeo, gyroMat);
      gyroRing.position.y = 2.25;
      gyroRing.rotation.x = Math.PI * 0.35;
      gyroRing.renderOrder = 27;

      const padMat = createBlueprintGridMaterial(coreHex, rimHex);
      const groundPad = new THREE.Mesh(this.sharedPlaneGeo, padMat);
      groundPad.rotation.x = -Math.PI / 2;
      groundPad.position.y = 0.08;
      groundPad.scale.set(3.4, 3.4, 1);
      groundPad.renderOrder = 20;

      group.add(domeMesh, gyroRing, groundPad);
      this.scene.add(group);

      rig = {
        group,
        domeMesh,
        gyroRing,
        groundPad,
        materials: [domeMat, gyroMat, padMat],
        sparkTimer: 0,
        lastSeenFrame: this.frameCounter,
      };
      this.structureAuras.set(id, rig);
    }

    rig.lastSeenFrame = this.frameCounter;
    rig.group.position.set(x, 0, z);
    rig.gyroRing.rotation.y += dt * 2.8;
    rig.gyroRing.rotation.z += dt * 1.9;
    rig.materials[0].uniforms.uTime.value += dt;
    rig.materials[0].uniforms.uCoreColor.value.setHex(coreHex);
    rig.materials[0].uniforms.uRimColor.value.setHex(rimHex);
    rig.materials[1].uniforms.uTime.value += dt;
    rig.materials[1].uniforms.uColor.value.setHex(coreHex);
    rig.materials[2].uniforms.uProgress.value = (rig.materials[0].uniforms.uTime.value * 0.45) % 0.72;

    rig.sparkTimer -= dt;
    if (rig.sparkTimer <= 0) {
      rig.sparkTimer = 0.24;
      this.spawnParticleBurst({
        x,
        y: 1.0,
        z,
        count: 3,
        speedMin: 1.0,
        speedMax: 2.4,
        upBias: 2.8,
        gravity: 4,
        sizeMin: 0.25,
        sizeMax: 0.48,
        lifeMin: 0.3,
        lifeMax: 0.55,
        coreHex,
        tailHex: rimHex,
      });
    }
  }

  public syncAutomatonAura(
    id: string,
    x: number,
    z: number,
    hasFactoryTrait: boolean,
    hasTurretTrait: boolean,
    dt: number
  ): void {
    let rig = this.automatonAuras.get(id);
    const coreHex = hasTurretTrait && hasFactoryTrait ? 0xfef9c3 : hasFactoryTrait ? 0x67e8f9 : 0xfde047;
    const rimHex = 0xeab308;

    if (!rig) {
      const group = new THREE.Group();
      const domeMat = createConduitDomeMaterial(coreHex, rimHex);
      const coreAura = new THREE.Mesh(this.sharedConduitDomeGeo, domeMat);
      coreAura.scale.set(1.18, 1.35, 1.18);
      coreAura.renderOrder = 27;

      const ringMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color(coreHex) },
        },
        vertexShader: `
          void main() {
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform vec3 uColor;
          void main() {
            gl_FragColor = vec4(uColor, 0.65 + 0.25 * sin(uTime * 7.0));
          }
        `,
      });

      const orbitRingA = new THREE.Mesh(this.sharedGyroGeo, ringMat);
      orbitRingA.position.y = 1.65;
      orbitRingA.scale.set(1.45, 1.45, 1.45);
      orbitRingA.rotation.x = 0.5;
      orbitRingA.renderOrder = 28;

      const orbitRingB = new THREE.Mesh(this.sharedGyroGeo, ringMat);
      orbitRingB.position.y = 1.65;
      orbitRingB.scale.set(1.32, 1.32, 1.32);
      orbitRingB.rotation.x = -0.65;
      orbitRingB.renderOrder = 28;

      const padMat = createBlueprintGridMaterial(coreHex, rimHex);
      const groundCircle = new THREE.Mesh(this.sharedPlaneGeo, padMat);
      groundCircle.rotation.x = -Math.PI / 2;
      groundCircle.position.y = 0.09;
      groundCircle.scale.set(4.2, 4.2, 1);
      groundCircle.renderOrder = 21;

      group.add(coreAura, orbitRingA, orbitRingB, groundCircle);
      this.scene.add(group);

      rig = {
        group,
        coreAura,
        orbitRingA,
        orbitRingB,
        groundCircle,
        materials: [domeMat, ringMat, padMat],
        sparkTimer: 0,
        lastSeenFrame: this.frameCounter,
      };
      this.automatonAuras.set(id, rig);
    }

    rig.lastSeenFrame = this.frameCounter;
    rig.group.position.set(x, 0, z);
    rig.orbitRingA.rotation.y += dt * 3.2;
    rig.orbitRingB.rotation.y -= dt * 2.7;
    rig.orbitRingB.rotation.z += dt * 1.6;
    rig.materials[0].uniforms.uTime.value += dt;
    rig.materials[1].uniforms.uTime.value += dt;
    rig.materials[2].uniforms.uProgress.value = (rig.materials[0].uniforms.uTime.value * 0.5) % 0.7;

    rig.sparkTimer -= dt;
    if (rig.sparkTimer <= 0) {
      rig.sparkTimer = 0.16;
      this.spawnParticleBurst({
        x,
        y: 1.5,
        z,
        count: 4,
        speedMin: 1.5,
        speedMax: 3.4,
        upBias: 3.2,
        gravity: 6,
        sizeMin: 0.28,
        sizeMax: 0.55,
        lifeMin: 0.28,
        lifeMax: 0.52,
        coreHex,
        tailHex: rimHex,
      });
    }
  }

  // ==================== SUPPORT HEAL & PLASMA PROJECTILES ====================

  public emitSupportHeal(
    rx: number,
    rz: number,
    healedTargets: Array<{ x: number; z: number }>
  ): void {
    this.spawnBlueprintFlipbook(rx, 0.16, rz, 3.6, 0x86efac, 0x16a34a, 0.45, true);
    this.spawnParticleBurst({
      x: rx,
      y: 0.7,
      z: rz,
      count: 14,
      speedMin: 1.2,
      speedMax: 3.2,
      upBias: 4.5,
      gravity: 4,
      sizeMin: 0.3,
      sizeMax: 0.58,
      lifeMin: 0.35,
      lifeMax: 0.65,
      coreHex: 0xbef264,
      tailHex: 0x22c55e,
    });

    for (const t of healedTargets) {
      this.spawnArcBeam(rx, 0.9, rz, t.x, 1.0, t.z, 0.85, 0.24, 0x86efac, 0x16a34a, 0.34);
      this.spawnParticleBurst({
        x: t.x,
        y: 0.9,
        z: t.z,
        count: 10,
        speedMin: 0.8,
        speedMax: 2.2,
        upBias: 4.0,
        gravity: 3,
        sizeMin: 0.26,
        sizeMax: 0.52,
        lifeMin: 0.32,
        lifeMax: 0.58,
        coreHex: 0xd9f99d,
        tailHex: 0x22c55e,
      });
    }
  }

  public emitMuzzleFlash(x: number, y: number, z: number, theme: EngineerProjectileTheme): void {
    const colors = this.getThemeColors(theme);
    this.spawnArcFlipbook(x, y, z, theme === 'eng_automaton' ? 1.45 : 1.05, colors.head, colors.tail, 0.18);
    this.spawnParticleBurst({
      x,
      y,
      z,
      count: 6,
      speedMin: 2.2,
      speedMax: 5.0,
      upBias: 1.5,
      gravity: 8,
      sizeMin: 0.22,
      sizeMax: 0.42,
      lifeMin: 0.16,
      lifeMax: 0.3,
      coreHex: colors.head,
      tailHex: colors.tail,
    });
  }

  public updateProjectileTrail(
    id: string,
    x: number,
    y: number,
    z: number,
    theme: EngineerProjectileTheme
  ): void {
    const colors = this.getThemeColors(theme);
    const width = theme === 'eng_automaton' ? 0.46 : theme === 'eng_artillery' ? 0.34 : 0.26;
    this.pushTrailPoint(`eng_proj_${id}`, x, y, z, width, 10, colors.head, colors.tail, 0.85);
  }

  public emitProjectileImpact(x: number, y: number, z: number, theme: EngineerProjectileTheme): void {
    const colors = this.getThemeColors(theme);
    this.spawnArcFlipbook(x, y, z, theme === 'eng_automaton' ? 1.85 : 1.3, colors.head, colors.tail, 0.24);
    this.spawnParticleBurst({
      x,
      y,
      z,
      count: theme === 'eng_automaton' ? 16 : 9,
      speedMin: 3.0,
      speedMax: 7.5,
      upBias: 2.4,
      sizeMin: 0.24,
      sizeMax: 0.52,
      lifeMin: 0.2,
      lifeMax: 0.42,
      coreHex: colors.head,
      tailHex: colors.tail,
    });
  }

  private getThemeColors(theme: EngineerProjectileTheme): { head: number; tail: number } {
    switch (theme) {
      case 'eng_artillery':
        return { head: 0xfef08a, tail: 0xea580c };
      case 'eng_support':
        return { head: 0x86efac, tail: 0x16a34a };
      case 'eng_automaton':
        return { head: 0xfef9c3, tail: 0xeab308 };
      case 'eng_bolt':
      default:
        return { head: 0xbae6fd, tail: 0x0284c7 };
    }
  }

  // ==================== SHARED VFX PRIMITIVES ====================

  private spawnBlueprintPad(
    x: number,
    z: number,
    scale: number,
    coreHex: number,
    edgeHex: number,
    duration: number
  ): void {
    const mat = createBlueprintGridMaterial(coreHex, edgeHex);
    const mesh = new THREE.Mesh(this.sharedPlaneGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.1, z);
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

  private spawnHologramScaffold(x: number, z: number, colorHex: number, duration: number): void {
    const mat = new THREE.ShaderMaterial({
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
          float scan = 1.0 - smoothstep(0.0, 0.14, abs(vUv.y - (1.0 - uProgress)));
          float bars = smoothstep(0.7, 0.96, abs(sin(vUv.x * 18.8495)));
          float fade = 1.0 - smoothstep(0.45, 1.0, uProgress);
          float alpha = (bars * 0.35 + scan * 0.88) * fade;
          if (alpha < 0.02) discard;
          gl_FragColor = vec4(mix(uColor, vec3(1.0), scan * 0.65), alpha);
        }
      `,
    });
    const cage = new THREE.Mesh(this.sharedScaffoldGeo, mat);
    cage.position.set(x, 1.25, z);
    cage.renderOrder = 30;
    this.scene.add(cage);

    this.effects.push({
      life: duration,
      maxLife: duration,
      mesh: cage,
      update: (dt, p) => {
        mat.uniforms.uProgress.value = p;
        cage.rotation.y += dt * 3.6;
        const s = 1.15 - p * 0.25;
        cage.scale.set(s, 1.0, s);
      },
      dispose: () => {
        this.scene.remove(cage);
        mat.dispose();
      },
    });
  }

  private spawnPulseDome(
    x: number,
    z: number,
    maxRadius: number,
    coreHex: number,
    edgeHex: number,
    duration: number
  ): void {
    const mat = createConduitDomeMaterial(coreHex, edgeHex);
    const dome = new THREE.Mesh(this.sharedConduitDomeGeo, mat);
    dome.position.set(x, 0.05, z);
    dome.renderOrder = 31;
    this.scene.add(dome);

    this.effects.push({
      life: duration,
      maxLife: duration,
      mesh: dome,
      update: (dt, p) => {
        mat.uniforms.uTime.value += dt * 3.0;
        const ease = 1 - Math.pow(1 - p, 2.2);
        const s = 0.4 + ease * (maxRadius / 1.55);
        dome.scale.set(s, s * 0.65, s);
        mat.uniforms.uCoreColor.value.setHex(coreHex).multiplyScalar(1 - p);
        mat.uniforms.uRimColor.value.setHex(edgeHex).multiplyScalar(1 - p);
      },
      dispose: () => {
        this.scene.remove(dome);
        mat.dispose();
      },
    });
  }

  private spawnArcBeam(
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
    const geo = createArcBeamGeometry(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1), arcHeight, width);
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
          float pulse = 0.65 + 0.35 * sin(vUv.x * 18.0 - uProgress * 22.0);
          float fade = 1.0 - smoothstep(0.32, 1.0, uProgress);
          float alpha = edge * pulse * fade * 0.92;
          if (alpha < 0.02) discard;
          gl_FragColor = vec4(mix(uTailColor, uHeadColor, vUv.x), alpha);
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 32;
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

  private spawnArcFlipbook(
    x: number,
    y: number,
    z: number,
    scale: number,
    coreHex: number,
    edgeHex: number,
    duration: number
  ): void {
    const mat = createFlipbookMaterial(this.arcFlipbookTex, coreHex, edgeHex, 0.95);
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
        const s = scale * (0.78 + p * 0.45);
        mesh.scale.set(s, s, 1);
      },
      dispose: () => {
        this.scene.remove(mesh);
        mat.dispose();
      },
    });
  }

  private spawnBlueprintFlipbook(
    x: number,
    y: number,
    z: number,
    scale: number,
    coreHex: number,
    edgeHex: number,
    duration: number,
    flatOnGround = false
  ): void {
    const mat = createFlipbookMaterial(this.blueprintFlipbookTex, coreHex, edgeHex, 0.9);
    const mesh = new THREE.Mesh(this.sharedPlaneGeo, mat);
    mesh.position.set(x, y, z);
    if (flatOnGround) mesh.rotation.x = -Math.PI / 2;
    mesh.scale.set(scale, scale, 1);
    mesh.renderOrder = 25;
    this.scene.add(mesh);

    this.effects.push({
      life: duration,
      maxLife: duration,
      mesh,
      billboard: !flatOnGround,
      update: (_dt, p) => {
        mat.uniforms.uProgress.value = p;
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
            float fade = pow(1.0 - vUv.x, 1.4);
            float alpha = edge * fade * uOpacity;
            if (alpha < 0.02) discard;
            gl_FragColor = vec4(mix(uHeadColor, uTailColor, vUv.x), alpha);
          }
        `,
      });

      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = 28;
      this.scene.add(mesh);

      trail = {
        key,
        active: true,
        fadeLife: 0.22,
        maxFadeLife: 0.22,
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

    // 3. Projectile Ribbon Trails (zero allocation)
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

    // 4. Prune stale persistent rigs
    for (const [id, rig] of this.commandMarks.entries()) {
      if (this.frameCounter - rig.lastSeenFrame > 2) {
        this.destroyCommandMark(rig);
        this.commandMarks.delete(id);
      }
    }
    for (const [id, rig] of this.structureAuras.entries()) {
      if (this.frameCounter - rig.lastSeenFrame > 2) {
        this.destroyStructureAura(rig);
        this.structureAuras.delete(id);
      }
    }
    for (const [id, rig] of this.automatonAuras.entries()) {
      if (this.frameCounter - rig.lastSeenFrame > 2) {
        this.destroyAutomatonAura(rig);
        this.automatonAuras.delete(id);
      }
    }
  }

  private destroyTrail(trail: RibbonTrail): void {
    this.scene.remove(trail.mesh);
    trail.geometry.dispose();
    trail.material.dispose();
  }

  private destroyCommandMark(rig: CommandMarkRig): void {
    this.scene.remove(rig.group);
    for (const m of rig.materials) m.dispose();
  }

  private destroyStructureAura(rig: StructureAuraRig): void {
    this.scene.remove(rig.group);
    for (const m of rig.materials) m.dispose();
  }

  private destroyAutomatonAura(rig: AutomatonAuraRig): void {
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

    for (const rig of this.commandMarks.values()) this.destroyCommandMark(rig);
    this.commandMarks.clear();

    for (const rig of this.structureAuras.values()) this.destroyStructureAura(rig);
    this.structureAuras.clear();

    for (const rig of this.automatonAuras.values()) this.destroyAutomatonAura(rig);
    this.automatonAuras.clear();
  }

  public dispose(): void {
    this.clear();
    this.scene.remove(this.particlePoints);
    this.particleGeo.dispose();
    this.particleMat.dispose();
    this.arcFlipbookTex.dispose();
    this.blueprintFlipbookTex.dispose();
    this.particleTex.dispose();
    this.sharedPlaneGeo.dispose();
    this.sharedScaffoldGeo.dispose();
    this.sharedConduitDomeGeo.dispose();
    this.sharedGyroGeo.dispose();
    this.sharedDiamondGeo.dispose();
    this.sharedFusionPillarGeo.dispose();
  }
}
