import * as THREE from 'three';
import { BipedVfxAnchors } from '../models';

// Module-scope scratch math helpers (zero GC in per-frame update)
const _viewDir = new THREE.Vector3();
const _tangent = new THREE.Vector3();
const _side = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _jointOut = new THREE.Vector3();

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

interface SmokeParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  buoyancy: number;
  drag: number;
  life: number;
  maxLife: number;
  sizeStart: number;
  sizeEnd: number;
  maxAlpha: number;
  rot: number;
  rotSpeed: number;
  tile: number;
  turbPhase: number;
  turbAmp: number;
  colorStart: THREE.Color;
  colorEnd: THREE.Color;
}

interface SpinDashRig {
  group: THREE.Group;
  bladeOuter: THREE.Mesh;
  bladeInner: THREE.Mesh;
  groundDisc: THREE.Mesh;
  materials: THREE.ShaderMaterial[];
  spinAngle: number;
  sparkTimer: number;
  lastSeenFrame: number;
}

interface OverchargeRig {
  group: THREE.Group;
  dome: THREE.Mesh;
  materials: THREE.ShaderMaterial[];
  jointTimer: number;
  jointCursor: number;
  lastSeenFrame: number;
}

interface QOverdriveRig {
  group: THREE.Group;
  leftFist: THREE.Mesh;
  rightFist: THREE.Mesh;
  leftCore: THREE.Mesh;
  rightCore: THREE.Mesh;
  materials: THREE.Material[];
  emberTimer: number;
  lastSeenFrame: number;
}

interface ArmorSigilRig {
  group: THREE.Group;
  plates: THREE.Mesh[];
  baseRing: THREE.Mesh;
  materials: THREE.Material[];
  lastSeenFrame: number;
}

function pseudoNoise(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Generates a 4x4 (16-frame) animated spritesheet of an incandescent forge fire / magma explosion.
 */
function createForgeFlipbookTexture(): THREE.CanvasTexture {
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

    // Expanding jagged blast core
    const radius = 12 + Math.pow(t, 0.7) * 44;
    const alpha = Math.max(0, 1 - Math.pow(t, 1.65));

    if (alpha > 0.02) {
      ctx.beginPath();
      const segs = 44;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const spike =
          Math.sin(a * 6 + frame * 0.35) * (0.22 - t * 0.08) +
          Math.cos(a * 11 - frame * 0.5) * 0.14 +
          (pseudoNoise(i * 13 + frame * 7) - 0.5) * 0.16;
        const r = radius * Math.max(0.3, 0.78 + spike);
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();

      const grad = ctx.createRadialGradient(0, 0, radius * 0.08, 0, 0, radius * 1.15);
      grad.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
      grad.addColorStop(0.38, `rgba(240, 215, 165, ${alpha * 0.95})`);
      grad.addColorStop(0.74, `rgba(200, 110, 45, ${alpha * 0.65})`);
      grad.addColorStop(1, 'rgba(60, 20, 5, 0)');
      ctx.fillStyle = grad;
      ctx.fill();
    }

    // Radiating slag & spark tongues
    const tongues = 12;
    for (let k = 0; k < tongues; k++) {
      const angle = (k / tongues) * Math.PI * 2 + pseudoNoise(k * 19 + 3) * 0.4;
      const dist = (10 + t * 48) * (0.65 + pseudoNoise(k * 29 + 1) * 0.45);
      const len = (10 + pseudoNoise(k * 41) * 14) * (1 - t * 0.6);
      const w = (4.2 + pseudoNoise(k * 17) * 3.5) * (1 - t * 0.7);
      const tAlpha = Math.max(0, (1 - Math.pow(t, 1.35)) * 0.85);
      if (tAlpha <= 0.02 || w <= 0.4) continue;

      ctx.save();
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(dist - len * 0.6, 0);
      ctx.quadraticCurveTo(dist, -w, dist + len * 0.65, 0);
      ctx.quadraticCurveTo(dist, w, dist - len * 0.6, 0);
      ctx.closePath();
      ctx.fillStyle = `rgba(255, 235, 195, ${tAlpha})`;
      ctx.fill();
      ctx.restore();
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
 * Generates a 4x4 (16-frame) animated spritesheet of pressurized billowing steam & arc mist.
 */
function createSteamFlipbookTexture(): THREE.CanvasTexture {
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
    ctx.rotate(t * 0.9);

    const fade = Math.sin(Math.min(1, t * 1.1) * Math.PI * 0.5) * (1 - Math.pow(t, 1.45));
    const puffs = 7;
    for (let p = 0; p < puffs; p++) {
      const a = (p / puffs) * Math.PI * 2 + pseudoNoise(p * 11 + 5) * 0.7;
      const spread = (4 + t * 28) * (0.45 + pseudoNoise(p * 23) * 0.65);
      const px = Math.cos(a) * spread;
      const py = Math.sin(a) * spread;
      const pr = (13 + t * 22) * (0.68 + pseudoNoise(p * 37) * 0.45);
      const pAlpha = Math.max(0, fade * (0.55 + pseudoNoise(p * 13) * 0.35));
      if (pAlpha <= 0.01) continue;

      const grad = ctx.createRadialGradient(px, py, pr * 0.1, px, py, pr);
      grad.addColorStop(0, `rgba(255, 255, 255, ${pAlpha})`);
      grad.addColorStop(0.55, `rgba(200, 235, 255, ${pAlpha * 0.65})`);
      grad.addColorStop(1, 'rgba(130, 195, 230, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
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
 * Generates an anisotropic spark/ember sprite texture for the GPU Particle System.
 */
function createSparkParticleTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size * 0.48);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.28, 'rgba(255, 240, 210, 0.92)');
  grad.addColorStop(0.62, 'rgba(255, 175, 90, 0.42)');
  grad.addColorStop(1, 'rgba(255, 120, 40, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a 2x2 organic multi-lobe volumetric dark smoke puff atlas.
 */
function createDarkSmokeAtlasTexture(): THREE.CanvasTexture {
  const cell = 128;
  const cols = 2;
  const canvas = document.createElement('canvas');
  canvas.width = cell * cols;
  canvas.height = cell * cols;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (let tile = 0; tile < 4; tile++) {
    const col = tile % cols;
    const row = Math.floor(tile / cols);
    const cx = col * cell + cell * 0.5;
    const cy = row * cell + cell * 0.5;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(tile * 0.85);

    // Build irregular organic silhouette from layered offset cloud lobes
    const lobes = 14;
    for (let i = 0; i < lobes; i++) {
      const seed = tile * 37 + i * 19;
      const angle = (i / lobes) * Math.PI * 2 + (pseudoNoise(seed) - 0.5) * 0.65;
      const dist = (4 + pseudoNoise(seed + 3) * 20) * (i < 4 ? 0.42 : 1.0);
      const px = Math.cos(angle) * dist;
      const py = Math.sin(angle) * dist;
      const r = 18 + pseudoNoise(seed + 7) * 22;

      // Subtle directional self-shadowing (lighter top-left, deeper soot core)
      const lightMix = Math.max(0, Math.min(1, 0.5 - py / 48 + (pseudoNoise(seed + 11) - 0.5) * 0.25));
      const baseV = Math.round(145 + lightMix * 85);
      const alpha = 0.26 + pseudoNoise(seed + 13) * 0.22;

      const grad = ctx.createRadialGradient(px - r * 0.14, py - r * 0.14, r * 0.08, px, py, r);
      grad.addColorStop(0, `rgba(${baseV}, ${baseV + 6}, ${baseV + 14}, ${alpha})`);
      grad.addColorStop(0.52, `rgba(${Math.round(baseV * 0.72)}, ${Math.round(baseV * 0.76)}, ${Math.round(baseV * 0.84)}, ${alpha * 0.62})`);
      grad.addColorStop(1, 'rgba(30, 36, 44, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a curved tapered 3D crescent ribbon geometry for slash/whirlwind Mesh VFX.
 */
function createCrescentBladeGeometry(
  innerR: number,
  outerR: number,
  arcAngle: number,
  lift = 0.14
): THREE.BufferGeometry {
  const segs = 28;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const theta = -arcAngle * 0.5 + u * arcAngle;
    const taper = Math.sin(u * Math.PI);
    const width = (outerR - innerR) * (0.14 + 0.86 * Math.pow(taper, 0.65));
    const mid = (innerR + outerR) * 0.5;
    const rIn = mid - width * 0.5;
    const rOut = mid + width * 0.5;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const y = Math.sin(u * Math.PI) * lift;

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
 * Generates a twisted helical cone/column Mesh VFX for Golem R's colossal uppercut launch.
 */
function createSpiralColumnGeometry(): THREE.BufferGeometry {
  const radialSegs = 24;
  const heightSegs = 14;
  const geo = new THREE.CylinderGeometry(1.55, 0.55, 5.2, radialSegs, heightSegs, true);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i); // -2.6 to +2.6
    const z = pos.getZ(i);
    const hNorm = (y + 2.6) / 5.2;
    const twist = hNorm * Math.PI * 1.65;
    const flare = 0.85 + Math.pow(hNorm, 1.3) * 0.35;
    const nx = (x * Math.cos(twist) - z * Math.sin(twist)) * flare;
    const nz = (x * Math.sin(twist) + z * Math.cos(twist)) * flare;
    pos.setXYZ(i, nx, y + 2.6, nz);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Custom GLSL ShaderMaterial that samples and smoothly cross-fades a 4x4 Flipbook atlas.
 */
function createFlipbookShaderMaterial(
  atlas: THREE.Texture,
  coreHex: number,
  edgeHex: number,
  opacity = 0.95,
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

        vec4 s0 = sampleFrame(f0, vUv);
        vec4 s1 = sampleFrame(f1, vUv);
        vec4 tex = mix(s0, s1, blend);

        float lum = tex.r;
        float alpha = tex.a * (1.0 - smoothstep(0.75, 1.0, uProgress)) * uOpacity;
        if (alpha < 0.02) discard;

        vec3 col = mix(uEdgeColor, uCoreColor, smoothstep(0.35, 0.95, lum));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Custom GLSL ShaderMaterial for Golem E's Hexagonal Energy Forcefield Dome.
 */
function createHexShieldShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
      uCoreColor: { value: new THREE.Color(0x7dd3fc) },
      uRimColor: { value: new THREE.Color(0x0284c7) },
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
      uniform float uIntensity;
      uniform vec3 uCoreColor;
      uniform vec3 uRimColor;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      varying vec2 vUv;
      varying vec3 vLocalPos;

      float hexDist(vec2 p) {
        p = abs(p);
        return max(dot(p, normalize(vec2(1.0, 1.73205))), p.x);
      }

      float hexGrid(vec2 uv) {
        vec2 r = vec2(1.0, 1.73205);
        vec2 h = r * 0.5;
        vec2 a = mod(uv, r) - h;
        vec2 b = mod(uv - h, r) - h;
        vec2 gv = dot(a, a) < dot(b, b) ? a : b;
        float d = 0.5 - hexDist(gv);
        return smoothstep(0.0, 0.08, d);
      }

      void main() {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(vViewPos);
        float fresnel = pow(1.0 - abs(dot(n, v)), 2.2);

        vec2 gridUv = vec2(vUv.x * 16.0, vUv.y * 8.0 + uTime * 0.45);
        float hexEdge = 1.0 - hexGrid(gridUv);
        float scan = smoothstep(0.65, 1.0, sin(vLocalPos.y * 6.5 - uTime * 8.0) * 0.5 + 0.5);
        float pulse = 0.78 + 0.22 * sin(uTime * 6.5);

        float alpha = (0.08 + fresnel * 0.65 + hexEdge * 0.34 + scan * 0.22) * pulse * uIntensity;
        if (alpha < 0.02) discard;

        vec3 col = mix(uRimColor, uCoreColor, clamp(fresnel * 0.7 + scan * 0.45 + hexEdge * 0.35, 0.0, 1.0));
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
      }
    `,
  });
}

/**
 * Custom GLSL ShaderMaterial for Golem Q's Molten Forge Gauntlet Overdrive.
 */
function createMoltenGauntletMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
      uHotColor: { value: new THREE.Color(0xfef08a) },
      uMagmaColor: { value: new THREE.Color(0xea580c) },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uIntensity;
      uniform vec3 uHotColor;
      uniform vec3 uMagmaColor;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      varying vec2 vUv;

      void main() {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(vViewPos);
        float fresnel = pow(1.0 - abs(dot(n, v)), 1.65);
        float veins = abs(sin(vUv.x * 16.0 + sin(vUv.y * 12.0 + uTime * 6.5)));
        float magma = smoothstep(0.58, 0.98, veins);
        float pulse = 0.8 + 0.2 * sin(uTime * 11.0);
        float alpha = (0.28 + fresnel * 0.56 + magma * 0.38) * pulse * clamp(uIntensity, 0.0, 1.5);
        vec3 col = mix(uMagmaColor, uHotColor, clamp(magma * 0.65 + fresnel * 0.55 + (uIntensity - 1.0) * 0.35, 0.0, 1.0));
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `,
  });
}

/**
 * Custom GLSL ShaderMaterial for Seismic Magma-Crack Dissolve Impact Rings (Golem R Land).
 */
function createSeismicCrackMaterial(colorCoreHex = 0xfef08a, colorMagmaHex = 0xea580c): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uProgress: { value: 0 },
      uCoreColor: { value: new THREE.Color(colorCoreHex) },
      uMagmaColor: { value: new THREE.Color(colorMagmaHex) },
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
      uniform vec3 uMagmaColor;
      varying vec2 vUv;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;

        float angle = atan(p.y, p.x);
        // Procedural radial jagged fracture fissures
        float spokeA = abs(sin(angle * 7.0 + sin(r * 11.0) * 1.35));
        float spokeB = abs(cos(angle * 13.0 - r * 7.5));
        float crack = smoothstep(0.84, 0.99, spokeA) + smoothstep(0.89, 0.995, spokeB) * 0.75;
        float radialMask = (1.0 - smoothstep(0.25, 0.98, r)) * smoothstep(0.05, 0.16, r);

        // Shockwave ring rim
        float waveR = mix(0.18, 0.94, pow(uProgress, 0.55));
        float shockRing = 1.0 - smoothstep(0.0, mix(0.18, 0.06, uProgress), abs(r - waveR));

        // Dissolve fade at end of lifetime
        float dissolve = 1.0 - smoothstep(0.32, 1.0, uProgress);
        float intensity = (crack * radialMask * 1.15 + shockRing * 0.95) * dissolve;
        if (intensity < 0.03) discard;

        vec3 col = mix(uMagmaColor, uCoreColor, clamp(shockRing * 0.7 + crack * 0.55 - uProgress * 0.35, 0.0, 1.0));
        gl_FragColor = vec4(col, clamp(intensity, 0.0, 1.0));
      }
    `,
  });
}

/**
 * Custom GLSL ShaderMaterial for sweeping blade/whirlwind crescents and spiral cones.
 */
function createForgeSlashMaterial(coreHex: number, edgeHex: number, opacity = 0.92): THREE.ShaderMaterial {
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
        float head = min(1.3, uProgress * 2.2 + 0.2);
        float tail = max(0.0, uProgress * 1.5 - 0.35);
        float sweep = smoothstep(tail, tail + 0.16, vUv.x) * (1.0 - smoothstep(head - 0.14, head, vUv.x));
        float blade = pow(sin(vUv.y * 3.14159265), 0.72);
        float fade = 1.0 - smoothstep(0.55, 1.0, uProgress);
        float alpha = sweep * blade * fade * uOpacity;
        if (alpha < 0.02) discard;
        vec3 col = mix(uEdgeColor, uCoreColor, smoothstep(0.32, 0.92, vUv.y));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Dedicated Real-Time VFX System for Golem de Ferro (`iron_golem`).
 * Implements all 5 requested techniques across Q, W, E, R, Basic Hits, and Passive Sucata Viva:
 *  1. Particle Systems (GPU Points pool with per-particle physics, bounce & color gradients)
 *  2. Flipbook Animation (Procedural 4x4 Forge Explosion & Pressurized Steam spritesheets)
 *  3. Shaders & Materials (Hex forcefield, molten overdrive veins, seismic magma cracks, dissolve shaders)
 *  4. Mesh VFX (Crescent whirlwind blades, twisted Mach uppercut vortex, seismic domes, hex armor sigils)
 *  5. Trails & Ribbons (Twin helical W fist ribbons, E speed streaks, R colossal launch trail, scrap arc trail)
 */
export class GolemVfxSystem {
  private scene: THREE.Scene;

  private forgeFlipbookTex: THREE.CanvasTexture;
  private steamFlipbookTex: THREE.CanvasTexture;
  private sparkTex: THREE.CanvasTexture;
  private darkSmokeTex: THREE.CanvasTexture;

  private sharedPlaneGeo: THREE.PlaneGeometry;
  private sharedCrescentGeo: THREE.BufferGeometry;
  private sharedWideSpinGeo: THREE.BufferGeometry;
  private sharedSpiralConeGeo: THREE.BufferGeometry;
  private sharedShieldDomeGeo: THREE.SphereGeometry;
  private sharedShockDomeGeo: THREE.SphereGeometry;
  private sharedFistGlowGeo: THREE.SphereGeometry;
  private sharedFistCoreGeo: THREE.SphereGeometry;
  private sharedHexPlateGeo: THREE.CylinderGeometry;

  // Dynamic GPU-rendered Particle System Pool (Sparks / Embers)
  private maxParticles = 640;
  private particles: ActiveParticle[] = [];
  private particlePositions: Float32Array;
  private particleColors: Float32Array;
  private particleSizes: Float32Array;
  private particleAlphas: Float32Array;
  private particleGeo: THREE.BufferGeometry;
  private particleMat: THREE.ShaderMaterial;
  private particlePoints: THREE.Points;

  // Dedicated Volumetric Dark Smoke GPU Particle Pool (NormalBlending)
  private maxSmokeParticles = 420;
  private smokeParticles: SmokeParticle[] = [];
  private smokePositions: Float32Array;
  private smokeColors: Float32Array;
  private smokeSizes: Float32Array;
  private smokeAlphas: Float32Array;
  private smokeRots: Float32Array;
  private smokeTiles: Float32Array;
  private smokeGeo: THREE.BufferGeometry;
  private smokeMat: THREE.ShaderMaterial;
  private smokePoints: THREE.Points;

  private effects: TransientEffect[] = [];
  private trails = new Map<string, RibbonTrail>();
  private spinDashRigs = new Map<string, SpinDashRig>();
  private overchargeRigs = new Map<string, OverchargeRig>();
  private qOverdriveRigs = new Map<string, QOverdriveRig>();
  private armorSigilRigs = new Map<string, ArmorSigilRig>();
  private frameCounter = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    this.forgeFlipbookTex = createForgeFlipbookTexture();
    this.steamFlipbookTex = createSteamFlipbookTexture();
    this.sparkTex = createSparkParticleTexture();
    this.darkSmokeTex = createDarkSmokeAtlasTexture();

    this.sharedPlaneGeo = new THREE.PlaneGeometry(1, 1);
    this.sharedCrescentGeo = createCrescentBladeGeometry(1.0, 2.05, Math.PI * 0.96, 0.14);
    this.sharedWideSpinGeo = createCrescentBladeGeometry(1.45, 2.85, Math.PI * 1.25, 0.22);
    this.sharedSpiralConeGeo = createSpiralColumnGeometry();
    this.sharedShieldDomeGeo = new THREE.SphereGeometry(1.52, 26, 20);
    this.sharedShockDomeGeo = new THREE.SphereGeometry(1.0, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5);
    this.sharedFistGlowGeo = new THREE.SphereGeometry(0.24, 18, 14);
    this.sharedFistCoreGeo = new THREE.SphereGeometry(0.14, 14, 10);
    this.sharedHexPlateGeo = new THREE.CylinderGeometry(0.32, 0.36, 0.12, 6);

    // Initialize high-capacity Points Particle System (Additive Sparks)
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
        uMap: { value: this.sparkTex },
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
          gl_PointSize = clamp(aSize * uPixelRatio * (260.0 / max(1.0, -mv.z)), 2.0, 64.0);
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

    // Initialize Volumetric Dark Smoke Particle System (NormalBlending)
    this.smokePositions = new Float32Array(this.maxSmokeParticles * 3);
    this.smokeColors = new Float32Array(this.maxSmokeParticles * 3);
    this.smokeSizes = new Float32Array(this.maxSmokeParticles);
    this.smokeAlphas = new Float32Array(this.maxSmokeParticles);
    this.smokeRots = new Float32Array(this.maxSmokeParticles);
    this.smokeTiles = new Float32Array(this.maxSmokeParticles);

    this.smokeGeo = new THREE.BufferGeometry();
    this.smokeGeo.setAttribute('position', new THREE.BufferAttribute(this.smokePositions, 3));
    this.smokeGeo.setAttribute('aColor', new THREE.BufferAttribute(this.smokeColors, 3));
    this.smokeGeo.setAttribute('aSize', new THREE.BufferAttribute(this.smokeSizes, 1));
    this.smokeGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.smokeAlphas, 1));
    this.smokeGeo.setAttribute('aRot', new THREE.BufferAttribute(this.smokeRots, 1));
    this.smokeGeo.setAttribute('aTile', new THREE.BufferAttribute(this.smokeTiles, 1));
    this.smokeGeo.setDrawRange(0, 0);

    this.smokeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uAtlas: { value: this.darkSmokeTex },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        attribute float aRot;
        attribute float aTile;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vRot;
        varying float vTile;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vRot = aRot;
          vTile = aTile;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * uPixelRatio * (310.0 / max(1.0, -mv.z)), 4.0, 110.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform sampler2D uAtlas;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vRot;
        varying float vTile;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float c = cos(vRot);
          float s = sin(vRot);
          vec2 rp = vec2(p.x * c - p.y * s, p.x * s + p.y * c) + 0.5;
          if (rp.x < 0.0 || rp.x > 1.0 || rp.y < 0.0 || rp.y > 1.0) discard;

          float tileIdx = floor(vTile + 0.5);
          float col = mod(tileIdx, 2.0);
          float row = floor(tileIdx * 0.5);
          vec2 atlasUv = vec2((col + rp.x) * 0.5, 1.0 - (row + 1.0 - rp.y) * 0.5);

          vec4 tex = texture2D(uAtlas, atlasUv);
          float edgeSoft = 1.0 - smoothstep(0.32, 0.5, length(p));
          float alpha = tex.a * edgeSoft * vAlpha;
          if (alpha < 0.015) discard;
          gl_FragColor = vec4(vColor * tex.rgb, alpha);
        }
      `,
    });

    this.smokePoints = new THREE.Points(this.smokeGeo, this.smokeMat);
    this.smokePoints.frustumCulled = false;
    this.smokePoints.renderOrder = 26;
    this.scene.add(this.smokePoints);
  }

  // ==================== PARTICLE SYSTEM SPAWNER ====================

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
        (opts.lifeMin ?? 0.35) + Math.random() * ((opts.lifeMax ?? 0.7) - (opts.lifeMin ?? 0.35));

      this.particles.push({
        x: opts.x + (Math.random() - 0.5) * 0.35,
        y: opts.y + Math.random() * 0.35,
        z: opts.z + (Math.random() - 0.5) * 0.35,
        vx: Math.sin(angle) * spd * horiz,
        vy: (opts.upBias ?? 2.8) + Math.random() * spd * 0.65,
        vz: Math.cos(angle) * spd * horiz,
        gravity: opts.gravity ?? 18,
        drag: opts.drag ?? 1.4,
        bounce: opts.bounce ?? 0.38,
        life: maxLife,
        maxLife,
        size: (opts.sizeMin ?? 0.35) + Math.random() * ((opts.sizeMax ?? 0.75) - (opts.sizeMin ?? 0.35)),
        colorCore: coreColor,
        colorTail: tailColor,
      });
    }
  }

  // ==================== PASSIVE — SUCATA VIVA ====================

  public emitScrapBreak(x: number, z: number): void {
    this.spawnParticleBurst({
      x,
      y: 1.05,
      z,
      count: 14,
      speedMin: 3.5,
      speedMax: 7.5,
      upBias: 3.2,
      sizeMin: 0.32,
      sizeMax: 0.68,
      lifeMin: 0.35,
      lifeMax: 0.62,
      coreHex: 0xfef08a,
      tailHex: 0xd97706,
    });
  }

  public updateScrapTrail(scrapId: string, x: number, y: number, z: number): void {
    this.pushTrailPoint(`scrap_${scrapId}`, x, y, z, 0.24, 8, 0xfbbf24, 0x92400e, 0.78);
  }

  public emitScrapPickup(x: number, z: number): void {
    this.spawnSeismicRing(x, 0.1, z, 1.85, 0xfbbf24, 0x16a34a, 0.38);
    this.spawnParticleBurst({
      x,
      y: 0.55,
      z,
      count: 22,
      speedMin: 1.8,
      speedMax: 4.5,
      upBias: 5.5,
      gravity: 6.0,
      sizeMin: 0.38,
      sizeMax: 0.85,
      lifeMin: 0.42,
      lifeMax: 0.78,
      coreHex: 0xbef264,
      tailHex: 0xf59e0b,
    });
  }

  public syncArmorStacks(
    champId: string,
    stacks: number,
    x: number,
    y: number,
    z: number,
    dt: number
  ): void {
    let rig = this.armorSigilRigs.get(champId);
    if (stacks <= 0) {
      if (rig) {
        this.destroyArmorSigil(rig);
        this.armorSigilRigs.delete(champId);
      }
      return;
    }

    if (!rig) {
      const group = new THREE.Group();
      const plateMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xd97706,
        emissiveIntensity: 0.65,
        metalness: 0.85,
        roughness: 0.25,
      });
      const plates: THREE.Mesh[] = [];
      for (let i = 0; i < 3; i++) {
        const plate = new THREE.Mesh(this.sharedHexPlateGeo, plateMat);
        plate.rotation.x = Math.PI * 0.5;
        plate.renderOrder = 25;
        group.add(plate);
        plates.push(plate);
      }

      const ringMat = createSeismicCrackMaterial(0xfef08a, 0xd97706);
      const baseRing = new THREE.Mesh(this.sharedPlaneGeo, ringMat);
      baseRing.rotation.x = -Math.PI / 2;
      baseRing.position.y = 0.09;
      baseRing.scale.set(2.9, 2.9, 1);
      baseRing.renderOrder = 20;
      group.add(baseRing);

      this.scene.add(group);
      rig = {
        group,
        plates,
        baseRing,
        materials: [plateMat, ringMat],
        lastSeenFrame: this.frameCounter,
      };
      this.armorSigilRigs.set(champId, rig);
    }

    rig.lastSeenFrame = this.frameCounter;
    rig.group.position.set(x, y, z);
    rig.group.rotation.y += dt * (1.8 + stacks * 0.65);

    const orbitR = 1.48;
    for (let i = 0; i < 3; i++) {
      const p = rig.plates[i];
      p.visible = i < stacks;
      if (p.visible) {
        const angle = (i / Math.max(1, stacks)) * Math.PI * 2;
        p.position.set(Math.sin(angle) * orbitR, 1.05 + Math.sin(rig.group.rotation.y * 2 + i) * 0.14, Math.cos(angle) * orbitR);
        p.rotation.y = angle;
      }
    }
    const ringMat = rig.materials[1] as THREE.ShaderMaterial;
    ringMat.uniforms.uProgress.value = (rig.group.rotation.y * 0.12) % 0.65;
  }

  // ==================== Q — IMPACTO SUSPENSOR ====================

  public emitQActivate(
    x: number,
    z: number,
    facing: number,
    leftHandPos?: THREE.Vector3,
    rightHandPos?: THREE.Vector3
  ): void {
    const cosF = Math.cos(facing);
    const sinF = Math.sin(facing);
    const lx = leftHandPos ? leftHandPos.x : x + cosF * 0.42 + sinF * 0.28;
    const ly = leftHandPos ? leftHandPos.y : 1.15;
    const lz = leftHandPos ? leftHandPos.z : z - sinF * 0.42 + cosF * 0.28;

    const rx = rightHandPos ? rightHandPos.x : x - cosF * 0.42 + sinF * 0.28;
    const ry = rightHandPos ? rightHandPos.y : 1.15;
    const rz = rightHandPos ? rightHandPos.z : z + sinF * 0.42 + cosF * 0.28;

    // Concentrated hand-centered forge flash + sparks (no ground ring, no effects under feet)
    this.spawnForgeFlipbook(lx, ly, lz, 1.05, 0xfef9c3, 0xea580c, 0.28);
    this.spawnForgeFlipbook(rx, ry, rz, 1.05, 0xfef9c3, 0xea580c, 0.28);

    for (const [hx, hy, hz] of [
      [lx, ly, lz],
      [rx, ry, rz],
    ]) {
      this.spawnParticleBurst({
        x: hx,
        y: hy,
        z: hz,
        count: 14,
        speedMin: 1.8,
        speedMax: 4.8,
        upBias: 2.2,
        gravity: 9,
        sizeMin: 0.26,
        sizeMax: 0.56,
        lifeMin: 0.24,
        lifeMax: 0.48,
        coreHex: 0xfef9c3,
        tailHex: 0xf59e0b,
        dirX: sinF,
        dirZ: cosF,
        coneSpread: Math.PI * 1.6,
      });
    }
  }

  public syncQOverdrive(
    champId: string,
    active: boolean,
    leftHandPos: THREE.Vector3,
    rightHandPos: THREE.Vector3,
    intensity: number,
    dt: number
  ): void {
    let rig = this.qOverdriveRigs.get(champId);
    if (!active || intensity <= 0.01) {
      if (rig) {
        this.destroyQOverdrive(rig);
        this.qOverdriveRigs.delete(champId);
      }
      return;
    }

    if (!rig) {
      const group = new THREE.Group();
      const fistMat = createMoltenGauntletMaterial();
      const coreMat = new THREE.MeshBasicMaterial({
        color: 0xfef9c3,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });

      const leftFist = new THREE.Mesh(this.sharedFistGlowGeo, fistMat);
      leftFist.renderOrder = 30;
      const rightFist = new THREE.Mesh(this.sharedFistGlowGeo, fistMat);
      rightFist.renderOrder = 30;

      const leftCore = new THREE.Mesh(this.sharedFistCoreGeo, coreMat);
      leftCore.renderOrder = 31;
      const rightCore = new THREE.Mesh(this.sharedFistCoreGeo, coreMat);
      rightCore.renderOrder = 31;

      group.add(leftFist, rightFist, leftCore, rightCore);
      this.scene.add(group);

      rig = {
        group,
        leftFist,
        rightFist,
        leftCore,
        rightCore,
        materials: [fistMat, coreMat],
        emberTimer: 0,
        lastSeenFrame: this.frameCounter,
      };
      this.qOverdriveRigs.set(champId, rig);
    }

    rig.lastSeenFrame = this.frameCounter;
    rig.group.position.set(0, 0, 0);
    rig.group.rotation.set(0, 0, 0);

    // Anchor spheres tightly to the exact world position of both hands
    rig.leftFist.position.copy(leftHandPos);
    rig.leftCore.position.copy(leftHandPos);
    rig.rightFist.position.copy(rightHandPos);
    rig.rightCore.position.copy(rightHandPos);

    const pulse = 1 + Math.sin((rig.materials[0] as THREE.ShaderMaterial).uniforms.uTime.value * 14) * 0.07;
    const outerScale = THREE.MathUtils.clamp(0.45 + intensity * 0.62, 0.25, 1.35) * pulse;
    const coreScale = THREE.MathUtils.clamp(0.4 + intensity * 0.64, 0.2, 1.32) * pulse;
    rig.leftFist.scale.setScalar(outerScale);
    rig.rightFist.scale.setScalar(outerScale);
    rig.leftCore.scale.setScalar(coreScale);
    rig.rightCore.scale.setScalar(coreScale);

    const fistMat = rig.materials[0] as THREE.ShaderMaterial;
    const coreMat = rig.materials[1] as THREE.MeshBasicMaterial;
    fistMat.uniforms.uTime.value += dt;
    fistMat.uniforms.uIntensity.value = intensity;
    coreMat.opacity = Math.min(0.95, 0.45 + intensity * 0.42);

    if (dt > 0) {
      rig.emberTimer -= dt;
      if (rig.emberTimer <= 0) {
        rig.emberTimer = intensity > 1.15 ? 0.045 : 0.095;
        for (const hand of [leftHandPos, rightHandPos]) {
          this.spawnParticleBurst({
            x: hand.x,
            y: hand.y,
            z: hand.z,
            count: intensity > 1.15 ? 3 : 1,
            speedMin: 0.7,
            speedMax: 2.2,
            upBias: 1.6,
            gravity: 4.5,
            sizeMin: 0.18,
            sizeMax: 0.36,
            lifeMin: 0.2,
            lifeMax: 0.38,
            coreHex: 0xfef08a,
            tailHex: 0xea580c,
          });
        }
      }
    }
  }

  public emitQHit(targetX: number, targetZ: number, golemX: number, golemZ: number): void {
    const dx = targetX - golemX;
    const dz = targetZ - golemZ;
    const len = Math.hypot(dx, dz) || 1;
    const dirX = dx / len;
    const dirZ = dz / len;
    const yaw = Math.atan2(dirX, dirZ);

    // 1. Flipbook anvil flash explosion at impact
    this.spawnForgeFlipbook(targetX, 1.15, targetZ, 2.75, 0xfef9c3, 0xf59e0b, 0.42);

    // 2. Vertical upward hydraulic crescent Mesh VFX
    const slashMat = createForgeSlashMaterial(0xfef08a, 0xf59e0b, 0.95);
    const slash = new THREE.Mesh(this.sharedCrescentGeo, slashMat);
    slash.position.set(targetX, 0.9, targetZ);
    slash.rotation.order = 'YXZ';
    slash.rotation.y = yaw;
    slash.rotation.z = Math.PI * 0.5;
    slash.scale.set(0.95, 0.95, 0.95);
    slash.renderOrder = 32;
    this.scene.add(slash);
    this.effects.push({
      life: 0.28,
      maxLife: 0.28,
      mesh: slash,
      update: (_dt, p) => {
        slashMat.uniforms.uProgress.value = p;
        slash.position.y = 0.9 + p * 0.95;
        const s = 0.95 + p * 0.45;
        slash.scale.set(s, s, s);
      },
      dispose: () => {
        this.scene.remove(slash);
        slashMat.dispose();
      },
    });

    // 3. Seismic crack ring + upward molten spark shower
    this.spawnSeismicRing(targetX, 0.1, targetZ, 2.3, 0xfef08a, 0xf59e0b, 0.38);
    this.spawnParticleBurst({
      x: targetX,
      y: 0.9,
      z: targetZ,
      count: 34,
      speedMin: 4.5,
      speedMax: 10.5,
      upBias: 6.2,
      gravity: 16,
      sizeMin: 0.36,
      sizeMax: 0.85,
      lifeMin: 0.38,
      lifeMax: 0.72,
      coreHex: 0xfef9c3,
      tailHex: 0xea580c,
      dirX,
      dirZ,
      coneSpread: 1.5,
    });
  }

  public emitBasicSmash(golemX: number, golemZ: number, targetX: number, targetZ: number): void {
    const dx = targetX - golemX;
    const dz = targetZ - golemZ;
    const len = Math.hypot(dx, dz) || 1;
    const dirX = dx / len;
    const dirZ = dz / len;

    const slashMat = createForgeSlashMaterial(0xfde68a, 0xd97706, 0.78);
    const arc = new THREE.Mesh(this.sharedCrescentGeo, slashMat);
    arc.position.set(golemX + dirX * 0.45, 1.05, golemZ + dirZ * 0.45);
    arc.rotation.order = 'YXZ';
    arc.rotation.y = Math.atan2(dirX, dirZ);
    arc.rotation.z = (Math.random() - 0.5) * 0.5;
    arc.scale.set(0.88, 0.88, 0.88);
    arc.renderOrder = 30;
    this.scene.add(arc);

    this.effects.push({
      life: 0.22,
      maxLife: 0.22,
      mesh: arc,
      update: (_dt, p) => {
        slashMat.uniforms.uProgress.value = p;
      },
      dispose: () => {
        this.scene.remove(arc);
        slashMat.dispose();
      },
    });

    this.spawnParticleBurst({
      x: targetX,
      y: 1.0,
      z: targetZ,
      count: 14,
      speedMin: 3.5,
      speedMax: 7.5,
      upBias: 2.5,
      sizeMin: 0.28,
      sizeMax: 0.58,
      lifeMin: 0.25,
      lifeMax: 0.48,
      coreHex: 0xfef08a,
      tailHex: 0xd97706,
      dirX,
      dirZ,
      coneSpread: 1.6,
    });
  }

  // ==================== W — GIRO DEMOLIDOR ====================

  public emitWStart(x: number, z: number, dirX: number, dirZ: number): void {
    this.spawnSeismicRing(x, 0.11, z, 2.7, 0xfdba74, 0xea580c, 0.36);
    this.spawnForgeFlipbook(x, 1.1, z, 2.35, 0xfef08a, 0xea580c, 0.32);
    this.spawnParticleBurst({
      x,
      y: 1.0,
      z,
      count: 26,
      speedMin: 4.5,
      speedMax: 9.5,
      upBias: 2.5,
      sizeMin: 0.34,
      sizeMax: 0.72,
      lifeMin: 0.28,
      lifeMax: 0.55,
      coreHex: 0xfef08a,
      tailHex: 0xea580c,
      dirX: -dirX,
      dirZ: -dirZ,
      coneSpread: 1.8,
    });
  }

  public syncWSpinDash(
    champId: string,
    active: boolean,
    x: number,
    y: number,
    z: number,
    facing: number,
    dt: number
  ): void {
    let rig = this.spinDashRigs.get(champId);
    if (!active) {
      if (rig) {
        this.destroySpinDash(rig);
        this.spinDashRigs.delete(champId);
      }
      return;
    }

    if (!rig) {
      const group = new THREE.Group();
      const bladeMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uCore: { value: new THREE.Color(0xfef08a) },
          uEdge: { value: new THREE.Color(0xea580c) },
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
          uniform vec3 uCore;
          uniform vec3 uEdge;
          varying vec2 vUv;
          void main() {
            float trail = sin(vUv.x * 3.14159265);
            float blade = pow(sin(vUv.y * 3.14159265), 0.7);
            float streak = 0.62 + 0.38 * sin(vUv.x * 16.0 - uTime * 24.0);
            float alpha = trail * blade * streak * 0.86;
            if (alpha < 0.02) discard;
            vec3 col = mix(uEdge, uCore, smoothstep(0.35, 0.94, vUv.y));
            gl_FragColor = vec4(col, alpha);
          }
        `,
      });

      const bladeOuter = new THREE.Mesh(this.sharedWideSpinGeo, bladeMat);
      bladeOuter.position.set(0, 1.25, 0);
      bladeOuter.rotation.x = 0.18;
      bladeOuter.renderOrder = 31;

      const bladeInner = new THREE.Mesh(this.sharedCrescentGeo, bladeMat);
      bladeInner.position.set(0, 1.05, 0);
      bladeInner.rotation.x = -0.22;
      bladeInner.scale.set(1.22, 1.22, 1.22);
      bladeInner.renderOrder = 31;

      const discMat = createSeismicCrackMaterial(0xfdba74, 0xea580c);
      const groundDisc = new THREE.Mesh(this.sharedPlaneGeo, discMat);
      groundDisc.rotation.x = -Math.PI / 2;
      groundDisc.position.set(0, 0.1, 0);
      groundDisc.scale.set(5.4, 5.4, 1);
      groundDisc.renderOrder = 22;

      group.add(bladeOuter, bladeInner, groundDisc);
      this.scene.add(group);

      rig = {
        group,
        bladeOuter,
        bladeInner,
        groundDisc,
        materials: [bladeMat, discMat],
        spinAngle: 0,
        sparkTimer: 0,
        lastSeenFrame: this.frameCounter,
      };
      this.spinDashRigs.set(champId, rig);
    }

    rig.lastSeenFrame = this.frameCounter;
    rig.spinAngle += dt * 24;
    rig.group.position.set(x, y, z);
    rig.bladeOuter.rotation.y = rig.spinAngle;
    rig.bladeInner.rotation.y = rig.spinAngle + Math.PI;
    rig.materials[0].uniforms.uTime.value += dt;
    rig.materials[1].uniforms.uProgress.value = (rig.spinAngle * 0.05) % 0.65;

    // Continuous twin helical fist Trails & Ribbons!
    const fistRadius = 1.85;
    const lx = x + Math.cos(rig.spinAngle) * fistRadius;
    const lz = z + Math.sin(rig.spinAngle) * fistRadius;
    const rx = x - Math.cos(rig.spinAngle) * fistRadius;
    const rz = z - Math.sin(rig.spinAngle) * fistRadius;

    this.pushTrailPoint(`golem_w_l_${champId}`, lx, y + 1.25, lz, 0.68, 12, 0xfef08a, 0xea580c, 0.88);
    this.pushTrailPoint(`golem_w_r_${champId}`, rx, y + 1.15, rz, 0.68, 12, 0xfdba74, 0xc2410c, 0.88);
    this.pushTrailPoint(
      `golem_w_core_${champId}`,
      x - Math.sin(facing) * 0.4,
      y + 0.35,
      z - Math.cos(facing) * 0.4,
      1.35,
      10,
      0xf97316,
      0x7c2d12,
      0.55
    );

    // Continuous tangential grinder sparks
    rig.sparkTimer -= dt;
    if (rig.sparkTimer <= 0) {
      rig.sparkTimer = 0.032;
      this.spawnParticleBurst({
        x: lx,
        y: y + 1.1,
        z: lz,
        count: 3,
        speedMin: 4.5,
        speedMax: 9.0,
        upBias: 2.2,
        sizeMin: 0.3,
        sizeMax: 0.62,
        lifeMin: 0.22,
        lifeMax: 0.42,
        coreHex: 0xfef08a,
        tailHex: 0xea580c,
      });
      this.spawnParticleBurst({
        x: rx,
        y: y + 1.1,
        z: rz,
        count: 3,
        speedMin: 4.5,
        speedMax: 9.0,
        upBias: 2.2,
        sizeMin: 0.3,
        sizeMax: 0.62,
        lifeMin: 0.22,
        lifeMax: 0.42,
        coreHex: 0xfdba74,
        tailHex: 0xdc2626,
      });
    }
  }

  public emitWHit(enemyX: number, enemyZ: number, golemX: number, golemZ: number): void {
    const dx = enemyX - golemX;
    const dz = enemyZ - golemZ;
    const len = Math.hypot(dx, dz) || 1;
    this.spawnForgeFlipbook(enemyX, 1.15, enemyZ, 2.55, 0xfef08a, 0xea580c, 0.36);
    this.spawnSeismicRing(enemyX, 0.12, enemyZ, 2.1, 0xfdba74, 0xea580c, 0.32);
    this.spawnParticleBurst({
      x: enemyX,
      y: 1.05,
      z: enemyZ,
      count: 24,
      speedMin: 5.0,
      speedMax: 11.5,
      upBias: 3.8,
      sizeMin: 0.35,
      sizeMax: 0.78,
      lifeMin: 0.3,
      lifeMax: 0.6,
      coreHex: 0xfef08a,
      tailHex: 0xef4444,
      dirX: dx / len,
      dirZ: dz / len,
      coneSpread: 1.5,
    });
  }

  // ==================== E — SOBRECARGA METÁLICA ====================

  private spawnDarkSmokePuff(
    px: number,
    py: number,
    pz: number,
    outX: number,
    outY: number,
    outZ: number,
    intensityScale = 1.0
  ): void {
    if (this.smokeParticles.length >= this.maxSmokeParticles) {
      this.smokeParticles.shift();
    }
    const maxLife = 0.72 + Math.random() * 0.68;
    const baseSpeed = (0.75 + Math.random() * 1.45) * intensityScale;
    const sizeStart = (0.28 + Math.random() * 0.22) * Math.max(0.75, intensityScale * 0.9);
    const sizeEnd = sizeStart * (2.3 + Math.random() * 1.15);
    const shade = 0.8 + Math.random() * 0.38;
    const cStart = new THREE.Color(0x2d3744).multiplyScalar(shade);
    const cEnd = new THREE.Color(0x13171e).multiplyScalar(0.85 + Math.random() * 0.25);

    this.smokeParticles.push({
      x: px + (Math.random() - 0.5) * 0.08,
      y: Math.max(0.09, py + (Math.random() - 0.5) * 0.08),
      z: pz + (Math.random() - 0.5) * 0.08,
      vx: outX * baseSpeed + (Math.random() - 0.5) * 0.42,
      vy: outY * baseSpeed + (Math.random() - 0.2) * 0.35,
      vz: outZ * baseSpeed + (Math.random() - 0.5) * 0.42,
      buoyancy: 0.55 + Math.random() * 0.95,
      drag: 2.2 + Math.random() * 1.4,
      life: maxLife,
      maxLife,
      sizeStart,
      sizeEnd,
      maxAlpha: Math.min(0.62, (0.28 + Math.random() * 0.26) * Math.min(1.25, intensityScale)),
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 2.2,
      tile: Math.floor(Math.random() * 4),
      turbPhase: Math.random() * Math.PI * 2,
      turbAmp: 0.45 + Math.random() * 0.65,
      colorStart: cStart,
      colorEnd: cEnd,
    });
  }

  private emitFromJoint(
    jointPos: THREE.Vector3,
    torsoCenter: THREE.Vector3,
    speedMult: number,
    intensityScale: number,
    upBias = 0.35,
    surfaceOffset = 0.14
  ): void {
    _jointOut.subVectors(jointPos, torsoCenter);
    if (_jointOut.lengthSq() < 1e-4) {
      _jointOut.set(0, 1, 0);
    } else {
      _jointOut.normalize();
    }
    const sx = jointPos.x + _jointOut.x * surfaceOffset;
    const sy = Math.max(0.12, jointPos.y + _jointOut.y * surfaceOffset * 0.5);
    const sz = jointPos.z + _jointOut.z * surfaceOffset;
    this.spawnDarkSmokePuff(
      sx,
      sy,
      sz,
      _jointOut.x * speedMult,
      upBias + Math.max(0, _jointOut.y) * 0.35,
      _jointOut.z * speedMult,
      intensityScale
    );
  }

  public emitEStompBurst(anchors: BipedVfxAnchors): void {
    const joints: THREE.Vector3[] = [
      anchors.neck,
      anchors.leftElbow,
      anchors.rightElbow,
      anchors.leftHip,
      anchors.rightHip,
      anchors.leftKnee,
      anchors.rightKnee,
    ];
    for (const j of joints) {
      for (let k = 0; k < 3; k++) {
        this.emitFromJoint(j, anchors.torsoCenter, 1.35, 1.32, 0.45, 0.16);
      }
    }

    // Radial ground-hugging dark smoke impact wave around the stomping foot
    const fx = anchors.rightFoot.x;
    const fz = anchors.rightFoot.z;
    const ringCount = 14;
    for (let i = 0; i < ringCount; i++) {
      const a = (i / ringCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const dx = Math.sin(a);
      const dz = Math.cos(a);
      this.spawnDarkSmokePuff(
        fx + dx * 0.22,
        0.14,
        fz + dz * 0.22,
        dx * 2.1,
        0.28 + Math.random() * 0.35,
        dz * 2.1,
        1.4
      );
    }
  }

  public emitEActivate(x: number, z: number, anchors?: BipedVfxAnchors): void {
    if (anchors) {
      this.emitEStompBurst(anchors);
      return;
    }
    // Fallback if invoked outside skeleton update
    const fallbackCenter = new THREE.Vector3(x, 1.15, z);
    const offsets: Array<[number, number, number]> = [
      [0, 1.65, 0],
      [0.42, 1.28, 0.05],
      [-0.42, 1.28, 0.05],
      [0.24, 1.0, 0],
      [-0.24, 1.0, 0],
      [0.24, 0.54, 0.08],
      [-0.24, 0.54, 0.08],
    ];
    for (const [ox, oy, oz] of offsets) {
      const jp = new THREE.Vector3(x + ox, oy, z + oz);
      for (let k = 0; k < 2; k++) {
        this.emitFromJoint(jp, fallbackCenter, 1.2, 1.25, 0.4, 0.14);
      }
    }
  }

  public syncEOvercharge(
    champId: string,
    active: boolean,
    shieldVisible: boolean,
    shieldPop: number,
    smokeMode: 'none' | 'prep' | 'active',
    anchors: BipedVfxAnchors,
    dt: number
  ): void {
    let rig = this.overchargeRigs.get(champId);
    if (!active) {
      if (rig) {
        this.destroyOvercharge(rig);
        this.overchargeRigs.delete(champId);
      }
      return;
    }

    if (!rig) {
      const group = new THREE.Group();
      const domeMat = createHexShieldShaderMaterial();
      const dome = new THREE.Mesh(this.sharedShieldDomeGeo, domeMat);
      dome.position.set(0, 0, 0);
      dome.renderOrder = 29;

      group.add(dome);
      this.scene.add(group);

      rig = {
        group,
        dome,
        materials: [domeMat],
        jointTimer: 0,
        jointCursor: 0,
        lastSeenFrame: this.frameCounter,
      };
      this.overchargeRigs.set(champId, rig);
    }

    rig.lastSeenFrame = this.frameCounter;
    rig.group.position.set(0, 0, 0);

    // Keep ONLY the hexagonal forcefield dome centered cleanly on the character
    rig.dome.visible = shieldVisible;
    if (shieldVisible) {
      rig.dome.position.set(anchors.torsoCenter.x, Math.max(1.12, anchors.torsoCenter.y), anchors.torsoCenter.z);
      const popClamped = THREE.MathUtils.clamp(shieldPop, 0, 1);
      const c1 = 1.70158;
      const c3 = c1 + 1;
      const easeOutBack = 1 + c3 * Math.pow(popClamped - 1, 3) + c1 * Math.pow(popClamped - 1, 2);
      const scaleVal = Math.max(0.25, easeOutBack);
      rig.dome.scale.setScalar(scaleVal);
      const surge = 1 + (1 - popClamped) * 0.65;
      rig.materials[0].uniforms.uTime.value += dt;
      rig.materials[0].uniforms.uIntensity.value = surge;
    }

    // Continuous organic dark smoke staggered across all 7 skeleton joint emitters
    if (dt > 0 && smokeMode !== 'none') {
      rig.jointTimer -= dt;
      if (rig.jointTimer <= 0) {
        rig.jointTimer = smokeMode === 'prep' ? 0.055 : 0.028;
        const joints: THREE.Vector3[] = [
          anchors.neck,
          anchors.leftElbow,
          anchors.rightElbow,
          anchors.leftHip,
          anchors.rightHip,
          anchors.leftKnee,
          anchors.rightKnee,
        ];
        const bursts = smokeMode === 'prep' ? 1 : 2;
        for (let b = 0; b < bursts; b++) {
          const j = joints[rig.jointCursor % joints.length];
          rig.jointCursor = (rig.jointCursor + 1) % joints.length;
          this.emitFromJoint(
            j,
            anchors.torsoCenter,
            smokeMode === 'prep' ? 0.65 : 0.95,
            smokeMode === 'prep' ? 0.85 : 1.08,
            smokeMode === 'prep' ? 0.25 : 0.42,
            0.14
          );
        }
      }
    }
  }

  public emitESteamJet(x: number, z: number, facing: number, anchors?: BipedVfxAnchors): void {
    if (anchors) {
      this.emitFromJoint(anchors.neck, anchors.torsoCenter, 1.0, 1.05, 0.55, 0.16);
      return;
    }
    const sinF = Math.sin(facing);
    const cosF = Math.cos(facing);
    this.spawnDarkSmokePuff(
      x - sinF * 0.25,
      1.68,
      z - cosF * 0.25,
      -sinF * 0.9,
      0.65,
      -cosF * 0.9,
      1.0
    );
  }

  // ==================== R — LANÇAMENTO COLOSSAL ====================

  public emitRLaunch(golemX: number, golemZ: number, targetX: number, targetZ: number): void {
    const dx = targetX - golemX;
    const dz = targetZ - golemZ;
    const len = Math.hypot(dx, dz) || 1;
    const dirX = dx / len;
    const dirZ = dz / len;
    const yaw = Math.atan2(dirX, dirZ);

    // 1. Massive Forge Flipbook explosion at uppercut point
    this.spawnForgeFlipbook(targetX, 1.35, targetZ, 3.8, 0xfef9c3, 0xef4444, 0.46);

    // 2. Mesh VFX: Rising Twisted Spiral Vortex Column
    const coneMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uProgress: { value: 0 },
        uCoreColor: { value: new THREE.Color(0xfef08a) },
        uEdgeColor: { value: new THREE.Color(0xef4444) },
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
          float spiral = 0.55 + 0.45 * sin(vUv.x * 24.0 + vUv.y * 14.0 - uProgress * 20.0);
          float heightFade = sin(vUv.y * 3.14159265);
          float alpha = spiral * heightFade * (1.0 - smoothstep(0.32, 1.0, uProgress)) * 0.85;
          if (alpha < 0.02) discard;
          vec3 col = mix(uEdgeColor, uCoreColor, (1.0 - vUv.y) * 0.7 + spiral * 0.3);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    const cone = new THREE.Mesh(this.sharedSpiralConeGeo, coneMat);
    cone.position.set(targetX, 0.1, targetZ);
    cone.scale.set(0.85, 0.85, 0.85);
    cone.renderOrder = 32;
    this.scene.add(cone);

    this.effects.push({
      life: 0.48,
      maxLife: 0.48,
      mesh: cone,
      update: (dt, p) => {
        coneMat.uniforms.uProgress.value = p;
        cone.rotation.y += dt * 11;
        const sXY = 0.8 + p * 0.65;
        const sY = 0.75 + p * 0.75;
        cone.scale.set(sXY, sY, sXY);
      },
      dispose: () => {
        this.scene.remove(cone);
        coneMat.dispose();
      },
    });

    // 3. Mesh VFX: Colossal Vertical Uppercut Slash Crescent
    const upperMat = createForgeSlashMaterial(0xfef08a, 0xef4444, 0.96);
    const upperSlash = new THREE.Mesh(this.sharedWideSpinGeo, upperMat);
    upperSlash.position.set(targetX, 1.35, targetZ);
    upperSlash.rotation.order = 'YXZ';
    upperSlash.rotation.y = yaw;
    upperSlash.rotation.z = Math.PI * 0.5;
    upperSlash.scale.set(1.15, 1.15, 1.15);
    upperSlash.renderOrder = 33;
    this.scene.add(upperSlash);
    this.effects.push({
      life: 0.34,
      maxLife: 0.34,
      mesh: upperSlash,
      update: (_dt, p) => {
        upperMat.uniforms.uProgress.value = p;
        upperSlash.position.y = 1.35 + p * 1.9;
      },
      dispose: () => {
        this.scene.remove(upperSlash);
        upperMat.dispose();
      },
    });

    // 4. Ground seismic ring + dense upward embers
    this.spawnSeismicRing(targetX, 0.12, targetZ, 3.4, 0xfef08a, 0xef4444, 0.5);
    this.spawnParticleBurst({
      x: targetX,
      y: 0.85,
      z: targetZ,
      count: 55,
      speedMin: 5.5,
      speedMax: 13.5,
      upBias: 8.5,
      gravity: 16,
      sizeMin: 0.4,
      sizeMax: 0.98,
      lifeMin: 0.45,
      lifeMax: 0.92,
      coreHex: 0xfef9c3,
      tailHex: 0xef4444,
    });
  }

  public updateRLaunchedTrail(targetId: string, x: number, y: number, z: number): void {
    this.pushTrailPoint(`golem_r_air_${targetId}`, x, y, z, 0.92, 16, 0xfef08a, 0xef4444, 0.9);
  }

  public emitRLandSlam(x: number, z: number, radius: number): void {
    const diameter = radius * 2.15;

    // 1. Massive Magma-Crack Dissolve Crater Shader (Mesh VFX + Custom Shader)
    this.spawnSeismicRing(x, 0.12, z, diameter, 0xfef08a, 0xea580c, 0.82);

    // 2. Expanding 3D Seismic Shock Dome Mesh
    const domeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uProgress: { value: 0 },
        uCoreColor: { value: new THREE.Color(0xfef08a) },
        uEdgeColor: { value: new THREE.Color(0xef4444) },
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
          float fade = 1.0 - smoothstep(0.2, 1.0, uProgress);
          float alpha = (0.15 + fresnel * 0.85) * fade * 0.82;
          if (alpha < 0.02) discard;
          vec3 col = mix(uEdgeColor, uCoreColor, fresnel * (1.0 - uProgress));
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    const dome = new THREE.Mesh(this.sharedShockDomeGeo, domeMat);
    dome.position.set(x, 0.06, z);
    dome.scale.set(0.6, 0.5, 0.6);
    dome.renderOrder = 32;
    this.scene.add(dome);
    this.effects.push({
      life: 0.48,
      maxLife: 0.48,
      mesh: dome,
      update: (_dt, p) => {
        domeMat.uniforms.uProgress.value = p;
        const ease = 1 - Math.pow(1 - p, 2.4);
        const r = 0.5 + ease * radius * 1.05;
        dome.scale.set(r, Math.max(0.35, r * 0.52), r);
      },
      dispose: () => {
        this.scene.remove(dome);
        domeMat.dispose();
      },
    });

    // 3. Dual layered Flipbook Explosions (Forge Fire + Pressure Dust/Steam)
    this.spawnForgeFlipbook(x, 1.3, z, radius * 1.35, 0xfef9c3, 0xef4444, 0.52);
    this.spawnSteamFlipbook(x, 0.9, z, radius * 1.55, 0xfdba74, 0x9a3412, 0.62);

    // 4. Colossal Radial Molten Slag & Cinder Particle Storm
    this.spawnParticleBurst({
      x,
      y: 0.45,
      z,
      count: 95,
      speedMin: 6.5,
      speedMax: 16.0,
      upBias: 6.5,
      gravity: 20,
      bounce: 0.45,
      sizeMin: 0.42,
      sizeMax: 1.08,
      lifeMin: 0.48,
      lifeMax: 1.02,
      coreHex: 0xfef9c3,
      tailHex: 0xef4444,
    });
  }

  // ==================== PRIMITIVE SPAWNERS ====================

  private spawnSeismicRing(
    x: number,
    y: number,
    z: number,
    scale: number,
    coreHex: number,
    magmaHex: number,
    duration: number
  ): void {
    const mat = createSeismicCrackMaterial(coreHex, magmaHex);
    const mesh = new THREE.Mesh(this.sharedPlaneGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.random() * Math.PI * 2;
    mesh.position.set(x, y, z);
    mesh.scale.set(scale, scale, 1);
    mesh.renderOrder = 24;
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

  private spawnForgeFlipbook(
    x: number,
    y: number,
    z: number,
    scale: number,
    coreHex: number,
    edgeHex: number,
    duration: number
  ): void {
    const mat = createFlipbookShaderMaterial(this.forgeFlipbookTex, coreHex, edgeHex, 0.95, true);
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
        const s = scale * (0.78 + p * 0.48);
        mesh.scale.set(s, s, 1);
      },
      dispose: () => {
        this.scene.remove(mesh);
        mat.dispose();
      },
    });
  }

  private spawnSteamFlipbook(
    x: number,
    y: number,
    z: number,
    scale: number,
    coreHex: number,
    edgeHex: number,
    duration: number
  ): void {
    const mat = createFlipbookShaderMaterial(this.steamFlipbookTex, coreHex, edgeHex, 0.72, false);
    const mesh = new THREE.Mesh(this.sharedPlaneGeo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(scale, scale, 1);
    mesh.renderOrder = 30;
    this.scene.add(mesh);

    const driftX = (Math.random() - 0.5) * 1.1;
    const driftZ = (Math.random() - 0.5) * 1.1;
    this.effects.push({
      life: duration,
      maxLife: duration,
      mesh,
      billboard: true,
      update: (dt, p) => {
        mat.uniforms.uProgress.value = p;
        mesh.position.x += driftX * dt;
        mesh.position.y += dt * 2.2;
        mesh.position.z += driftZ * dt;
        const s = scale * (0.85 + p * 0.95);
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
            float fade = pow(1.0 - vUv.x, 1.35);
            float alpha = edge * fade * uOpacity;
            if (alpha < 0.02) discard;
            gl_FragColor = vec4(mix(uHeadColor, uTailColor, vUv.x), alpha);
          }
        `,
      });

      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = 27;
      this.scene.add(mesh);

      trail = {
        key,
        active: true,
        fadeLife: 0.24,
        maxFadeLife: 0.24,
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
    const safeDt = dt <= 0 ? 0 : Math.min(0.05, dt);
    this.frameCounter++;

    if (safeDt > 0) {
      // 1. Update transient Flipbook, Shader, and Mesh VFX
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

      // 2. Update Additive Spark GPU Particle System buffer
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

      // 3. Update Volumetric Dark Smoke Particle System
      for (let i = this.smokeParticles.length - 1; i >= 0; i--) {
        const sp = this.smokeParticles[i];
        sp.life -= safeDt;
        if (sp.life <= 0) {
          this.smokeParticles.splice(i, 1);
          continue;
        }
        const age = sp.maxLife - sp.life;
        const damp = Math.exp(-sp.drag * safeDt);
        sp.vx *= damp;
        sp.vz *= damp;
        sp.vy = sp.vy * damp + sp.buoyancy * safeDt * 0.85;

        const curlX = Math.sin(age * 4.2 + sp.turbPhase) * sp.turbAmp * safeDt;
        const curlZ = Math.cos(age * 3.7 + sp.turbPhase * 1.3) * sp.turbAmp * safeDt;
        sp.x += sp.vx * safeDt + curlX;
        sp.y = Math.max(0.08, sp.y + sp.vy * safeDt);
        sp.z += sp.vz * safeDt + curlZ;
        sp.rot += sp.rotSpeed * safeDt;
      }

      // 4. Update & fade Ribbon Trails (zero allocation)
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
    } else if (camera) {
      for (const fx of this.effects) {
        if (fx.billboard) fx.mesh.quaternion.copy(camera.quaternion);
      }
    }

    // Upload Additive Spark GPU buffers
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
      this.particleAlphas[i] = Math.sin(Math.min(1, p * 4) * Math.PI * 0.5) * (1 - Math.pow(p, 1.7));
    }
    this.particleGeo.setDrawRange(0, pCount);
    if (pCount > 0) {
      (this.particleGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.particleGeo.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
      (this.particleGeo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
      (this.particleGeo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    }

    // Upload Dark Volumetric Smoke GPU buffers
    const sCount = this.smokeParticles.length;
    for (let i = 0; i < sCount; i++) {
      const sp = this.smokeParticles[i];
      const p = 1 - sp.life / sp.maxLife;
      const i3 = i * 3;
      this.smokePositions[i3] = sp.x;
      this.smokePositions[i3 + 1] = sp.y;
      this.smokePositions[i3 + 2] = sp.z;

      this.smokeColors[i3] = THREE.MathUtils.lerp(sp.colorStart.r, sp.colorEnd.r, p);
      this.smokeColors[i3 + 1] = THREE.MathUtils.lerp(sp.colorStart.g, sp.colorEnd.g, p);
      this.smokeColors[i3 + 2] = THREE.MathUtils.lerp(sp.colorStart.b, sp.colorEnd.b, p);

      const grow = 1 - Math.pow(1 - p, 1.8);
      this.smokeSizes[i] = THREE.MathUtils.lerp(sp.sizeStart, sp.sizeEnd, grow);
      const fadeIn = Math.sin(Math.min(1, p / 0.16) * Math.PI * 0.5);
      const fadeOut = 1 - THREE.MathUtils.smoothstep(p, 0.35, 1.0);
      this.smokeAlphas[i] = sp.maxAlpha * fadeIn * fadeOut;
      this.smokeRots[i] = sp.rot;
      this.smokeTiles[i] = sp.tile;
    }
    this.smokeGeo.setDrawRange(0, sCount);
    if (sCount > 0) {
      (this.smokeGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.smokeGeo.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
      (this.smokeGeo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
      (this.smokeGeo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
      (this.smokeGeo.attributes.aRot as THREE.BufferAttribute).needsUpdate = true;
      (this.smokeGeo.attributes.aTile as THREE.BufferAttribute).needsUpdate = true;
    }

    // 5. Prune stale persistent rigs if champion died or swapped mid-ability
    for (const [id, rig] of this.spinDashRigs.entries()) {
      if (this.frameCounter - rig.lastSeenFrame > 2) {
        this.destroySpinDash(rig);
        this.spinDashRigs.delete(id);
      }
    }
    for (const [id, rig] of this.overchargeRigs.entries()) {
      if (this.frameCounter - rig.lastSeenFrame > 2) {
        this.destroyOvercharge(rig);
        this.overchargeRigs.delete(id);
      }
    }
    for (const [id, rig] of this.qOverdriveRigs.entries()) {
      if (this.frameCounter - rig.lastSeenFrame > 2) {
        this.destroyQOverdrive(rig);
        this.qOverdriveRigs.delete(id);
      }
    }
    for (const [id, rig] of this.armorSigilRigs.entries()) {
      if (this.frameCounter - rig.lastSeenFrame > 2) {
        this.destroyArmorSigil(rig);
        this.armorSigilRigs.delete(id);
      }
    }
  }

  private destroyTrail(trail: RibbonTrail): void {
    this.scene.remove(trail.mesh);
    trail.geometry.dispose();
    trail.material.dispose();
  }

  private destroySpinDash(rig: SpinDashRig): void {
    this.scene.remove(rig.group);
    for (const m of rig.materials) m.dispose();
  }

  private destroyOvercharge(rig: OverchargeRig): void {
    this.scene.remove(rig.group);
    for (const m of rig.materials) m.dispose();
  }

  private destroyQOverdrive(rig: QOverdriveRig): void {
    this.scene.remove(rig.group);
    for (const m of rig.materials) m.dispose();
  }

  private destroyArmorSigil(rig: ArmorSigilRig): void {
    this.scene.remove(rig.group);
    for (const m of rig.materials) m.dispose();
  }

  public clear(): void {
    for (const fx of this.effects) fx.dispose();
    this.effects.length = 0;

    this.particles.length = 0;
    this.particleGeo.setDrawRange(0, 0);

    this.smokeParticles.length = 0;
    this.smokeGeo.setDrawRange(0, 0);

    for (const trail of this.trails.values()) this.destroyTrail(trail);
    this.trails.clear();

    for (const rig of this.spinDashRigs.values()) this.destroySpinDash(rig);
    this.spinDashRigs.clear();

    for (const rig of this.overchargeRigs.values()) this.destroyOvercharge(rig);
    this.overchargeRigs.clear();

    for (const rig of this.qOverdriveRigs.values()) this.destroyQOverdrive(rig);
    this.qOverdriveRigs.clear();

    for (const rig of this.armorSigilRigs.values()) this.destroyArmorSigil(rig);
    this.armorSigilRigs.clear();
  }

  public dispose(): void {
    this.clear();
    this.scene.remove(this.particlePoints);
    this.particleGeo.dispose();
    this.particleMat.dispose();
    this.scene.remove(this.smokePoints);
    this.smokeGeo.dispose();
    this.smokeMat.dispose();
    this.forgeFlipbookTex.dispose();
    this.steamFlipbookTex.dispose();
    this.sparkTex.dispose();
    this.darkSmokeTex.dispose();
    this.sharedPlaneGeo.dispose();
    this.sharedCrescentGeo.dispose();
    this.sharedWideSpinGeo.dispose();
    this.sharedSpiralConeGeo.dispose();
    this.sharedShieldDomeGeo.dispose();
    this.sharedShockDomeGeo.dispose();
    this.sharedFistGlowGeo.dispose();
    this.sharedFistCoreGeo.dispose();
    this.sharedHexPlateGeo.dispose();
  }
}
