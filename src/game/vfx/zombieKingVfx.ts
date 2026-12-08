import * as THREE from 'three';
import { ArcaneEnchant, ZombieWeapon } from '../types';

// Module-scope scratch math helpers (zero GC in per-frame update)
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

interface EnchantAuraRig {
  group: THREE.Group;
  ring: THREE.Mesh;
  ringMat: THREE.ShaderMaterial;
  orbitShards: THREE.Mesh[];
  shardMat: THREE.MeshBasicMaterial;
  moteTimer: number;
  enchant: ArcaneEnchant;
  lastSeenFrame: number;
}

interface MountTrailRig {
  group: THREE.Group;
  groundDisc: THREE.Mesh;
  groundMat: THREE.ShaderMaterial;
  hoofTimer: number;
  lastSeenFrame: number;
}

interface LegionRig {
  group: THREE.Group;
  auraDisc: THREE.Mesh;
  auraMat: THREE.ShaderMaterial;
  tethers: THREE.Mesh[];
  tetherMats: THREE.ShaderMaterial[];
  wispTimer: number;
  lastSeenFrame: number;
}

interface EnchantColors {
  core: number;
  edge: number;
  particleCore: number;
  particleTail: number;
}

function pseudoNoise(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function getEnchantPalette(enchant: ArcaneEnchant): EnchantColors {
  switch (enchant) {
    case 'sharpen':
      return { core: 0xf8fafc, edge: 0x38bdf8, particleCore: 0xe2e8f0, particleTail: 0x64748b };
    case 'flame':
      return { core: 0xfef08a, edge: 0xf97316, particleCore: 0xfdba74, particleTail: 0xdc2626 };
    case 'frost':
      return { core: 0xe0f2fe, edge: 0x0ea5e9, particleCore: 0xbae6fd, particleTail: 0x1d4ed8 };
    case 'repel':
      return { core: 0xf5d0fe, edge: 0xa855f7, particleCore: 0xe879f9, particleTail: 0x6d28d9 };
    default:
      return { core: 0xd9f99d, edge: 0x65a30d, particleCore: 0xa3e635, particleTail: 0x15803d };
  }
}

/**
 * 1. FLIPBOOK TEXTURE A: 4x4 (16-frame) Cursed Necromantic Soulfire & Miasma Atlas.
 */
function createNecroSoulFlipbookTexture(): THREE.CanvasTexture {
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

    const baseR = 14 + Math.pow(t, 0.62) * 45;
    const alpha = Math.max(0, 1 - Math.pow(t, 1.45));

    if (alpha > 0.02) {
      // Spectral outer miasma bloom
      const bloom = ctx.createRadialGradient(0, 0, baseR * 0.08, 0, 0, baseR * 1.15);
      bloom.addColorStop(0, `rgba(247, 254, 231, ${alpha * 0.95})`);
      bloom.addColorStop(0.32, `rgba(190, 242, 100, ${alpha * 0.78})`);
      bloom.addColorStop(0.7, `rgba(101, 163, 13, ${alpha * 0.42})`);
      bloom.addColorStop(1, 'rgba(20, 83, 45, 0)');
      ctx.fillStyle = bloom;
      ctx.beginPath();
      ctx.arc(0, 0, baseR * 1.15, 0, Math.PI * 2);
      ctx.fill();

      // Swirling cursed crown tendrils
      const tendrils = 10;
      ctx.beginPath();
      for (let i = 0; i <= tendrils * 2; i++) {
        const a = (i / (tendrils * 2)) * Math.PI * 2 + t * 1.25;
        const isTip = i % 2 === 0;
        const jitter = 0.72 + 0.48 * pseudoNoise(frame * 23 + i);
        const r = baseR * (isTip ? 1.08 * jitter : 0.44 + 0.16 * t);
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r - t * 6;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();

      const tendrilGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, baseR);
      tendrilGrad.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
      tendrilGrad.addColorStop(0.45, `rgba(163, 230, 53, ${alpha * 0.9})`);
      tendrilGrad.addColorStop(0.85, `rgba(22, 163, 74, ${alpha * 0.48})`);
      tendrilGrad.addColorStop(1, 'rgba(6, 78, 59, 0)');
      ctx.fillStyle = tendrilGrad;
      ctx.fill();

      // Rising spirit embers
      for (let w = 0; w < 8; w++) {
        const wa = (w / 8) * Math.PI * 2 - frame * 0.46;
        const wr = baseR * (0.48 + 0.6 * t) * (0.75 + 0.4 * pseudoNoise(w * 11 + frame));
        const wx = Math.cos(wa) * wr;
        const wy = Math.sin(wa) * wr - t * 8;
        const pr = Math.max(1.5, (5.2 - t * 3.4) * (0.65 + 0.45 * pseudoNoise(w + frame * 5)));
        ctx.fillStyle = `rgba(236, 252, 203, ${alpha * 0.88})`;
        ctx.beginPath();
        ctx.arc(wx, wy, pr, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 2. FLIPBOOK TEXTURE B: 4x4 (16-frame) Arcane Rune Burst & Blade Shock-Flare Atlas.
 */
function createArcaneBurstFlipbookTexture(): THREE.CanvasTexture {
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
    ctx.rotate(t * 0.65);

    const alpha = Math.max(0, Math.sin(Math.min(1, t * 1.15) * Math.PI) * 1.12);
    const reach = 16 + Math.pow(t, 0.55) * 44;

    if (alpha > 0.02) {
      // Arcane core flash
      const core = ctx.createRadialGradient(0, 0, 1, 0, 0, reach * 0.9);
      core.addColorStop(0, `rgba(255, 255, 255, ${alpha * 0.92})`);
      core.addColorStop(0.4, `rgba(216, 180, 254, ${alpha * 0.68})`);
      core.addColorStop(1, 'rgba(126, 34, 206, 0)');
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(0, 0, reach * 0.9, 0, Math.PI * 2);
      ctx.fill();

      // Concentric runic ring & cross flare
      ctx.strokeStyle = `rgba(255, 255, 255, ${alpha * 0.9})`;
      ctx.lineWidth = Math.max(1.2, 4.5 * (1 - t * 0.6));
      ctx.beginPath();
      ctx.arc(0, 0, reach * 0.72, 0, Math.PI * 2);
      ctx.stroke();

      // Sharp star-cross spikes
      for (let k = 0; k < 4; k++) {
        const ka = (k * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ka) * -reach * 1.05, Math.sin(ka) * -reach * 1.05);
        ctx.lineTo(Math.cos(ka + 0.14) * reach * 0.16, Math.sin(ka + 0.14) * reach * 0.16);
        ctx.lineTo(Math.cos(ka) * reach * 1.05, Math.sin(ka) * reach * 1.05);
        ctx.lineTo(Math.cos(ka - 0.14) * reach * 0.16, Math.sin(ka - 0.14) * reach * 0.16);
        ctx.closePath();
        ctx.fillStyle = `rgba(250, 245, 255, ${alpha * 0.88})`;
        ctx.fill();
      }
    }

    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// ==================== CUSTOM SHADER MATERIALS ====================

function createFlipbookShaderMaterial(
  atlas: THREE.CanvasTexture,
  tintHex: number,
  edgeHex: number,
  opacity = 1.0
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uAtlas: { value: atlas },
      uProgress: { value: 0 },
      uTint: { value: new THREE.Color(tintHex) },
      uEdgeTint: { value: new THREE.Color(edgeHex) },
      uOpacity: { value: opacity },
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
      uniform vec3 uTint;
      uniform vec3 uEdgeTint;
      uniform float uOpacity;
      varying vec2 vUv;

      vec4 sampleAtlasFrame(float frameIdx, vec2 uv) {
        float col = mod(frameIdx, 4.0);
        float row = floor(frameIdx / 4.0);
        vec2 cellUv = vec2((col + uv.x) * 0.25, 1.0 - (row + 1.0 - uv.y) * 0.25);
        return texture2D(uAtlas, cellUv);
      }

      void main() {
        float f = clamp(uProgress, 0.0, 0.999) * 15.0;
        float f0 = floor(f);
        float f1 = min(15.0, f0 + 1.0);
        float blend = fract(f);

        vec4 c0 = sampleAtlasFrame(f0, vUv);
        vec4 c1 = sampleAtlasFrame(f1, vUv);
        vec4 tex = mix(c0, c1, blend);

        float lum = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
        vec3 col = tex.rgb * mix(uEdgeTint, uTint, smoothstep(0.22, 0.85, lum)) * 1.45;
        float alpha = tex.a * uOpacity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Necromantic Summoning Sigil Shader (Q Arcane Roll, R Legião dos Condenados, Passive Última Investida).
 */
function createNecroSigilShaderMaterial(coreHex: number, edgeHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uFade: { value: 1.0 },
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
      uniform float uTime;
      uniform float uProgress;
      uniform float uFade;
      uniform vec3 uCoreColor;
      uniform vec3 uEdgeColor;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        float ang = atan(p.y, p.x);
        float spin1 = ang + uTime * 2.2;
        float spin2 = ang - uTime * 1.5;

        // Hexagonal / Crown runic rings
        float outerRing = exp(-pow((r - 0.88) * 16.0, 2.0));
        float midRing = exp(-pow((r - 0.62) * 18.0, 2.0)) * (0.55 + 0.45 * step(0.15, sin(spin1 * 6.0)));
        float innerRing = exp(-pow((r - 0.34) * 18.0, 2.0));

        // 6-pointed necromantic star spokes
        float star = pow(abs(cos(spin2 * 3.0)), 14.0) * smoothstep(0.15, 0.88, r) * (1.0 - smoothstep(0.85, 0.96, r));

        // Expanding pulse wave
        float pulseR = fract(uProgress * 1.6 + uTime * 0.55) * 0.95;
        float pulse = exp(-pow((r - pulseR) * 12.0, 2.0)) * (1.0 - pulseR) * 0.85;

        // Ground miasma fill
        float mist = (1.0 - smoothstep(0.15, 0.95, r)) * (0.18 + 0.14 * sin(r * 18.0 - uTime * 5.0 + sin(ang * 4.0)));

        float intensity = outerRing * 1.15 + midRing * 0.95 + innerRing * 0.85 + star * 0.85 + pulse + mist;
        float alpha = clamp(intensity * uFade, 0.0, 0.95);
        if (alpha < 0.01) discard;

        vec3 col = mix(uEdgeColor, uCoreColor, clamp(outerRing * 0.55 + innerRing * 0.7 + pulse * 0.8 + star * 0.6, 0.0, 1.0));
        gl_FragColor = vec4(col * 1.45, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Heavy Greatsword Cleave Shader (W Espada & Basic Sword): sweeping cursed steel arc with bright edge.
 */
function createGreatswordCleaveShaderMaterial(coreHex: number, edgeHex: number, spinSign: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uProgress: { value: 0 },
      uSpinSign: { value: spinSign },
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
      uniform float uSpinSign;
      uniform vec3 uCoreColor;
      uniform vec3 uEdgeColor;
      varying vec2 vUv;

      void main() {
        float dirU = uSpinSign > 0.0 ? vUv.x : (1.0 - vUv.x);
        float head = uProgress * 1.4;
        float sweep = smoothstep(head - 0.9, head - 0.04, dirU) * (1.0 - smoothstep(head, head + 0.08, dirU));
        float sustain = (1.0 - smoothstep(0.35, 1.0, uProgress)) * smoothstep(0.0, 0.14, dirU) * (1.0 - smoothstep(0.86, 1.0, dirU));
        float arcMask = max(sweep, sustain * 0.65);

        float razorEdge = smoothstep(0.62, 0.95, vUv.y) * (1.0 - smoothstep(0.96, 1.0, vUv.y));
        float innerMist = smoothstep(0.12, 0.55, vUv.y) * (1.0 - smoothstep(0.55, 0.8, vUv.y)) * 0.62;
        float wisps = 0.72 + 0.28 * sin(dirU * 24.0 - uProgress * 16.0 + vUv.y * 9.0);

        float intensity = arcMask * (razorEdge * 1.45 + innerMist) * wisps;
        float fade = 1.0 - smoothstep(0.5, 1.0, uProgress);
        float alpha = clamp(intensity * fade, 0.0, 1.0);
        if (alpha < 0.01) discard;

        vec3 col = mix(uEdgeColor, uCoreColor, smoothstep(0.55, 0.94, vUv.y) * 0.85 + 0.15);
        gl_FragColor = vec4(col * 1.55, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Fluted Lance Piercing Thrust Shader (W Lança Dash & Basic Lance Thrust).
 */
function createLanceShockConeShaderMaterial(coreHex: number, edgeHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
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
        // vUv.y = 0 (base) -> 1 (tip) along open cone
        float tip = smoothstep(0.15, 0.95, vUv.y);
        float bands = 0.55 + 0.45 * sin(vUv.y * 22.0 - uProgress * 22.0);
        float flutes = 0.65 + 0.35 * sin(vUv.x * 37.699 + uProgress * 10.0);
        float pulse = smoothstep(uProgress * 1.15 - 0.35, uProgress * 1.15, vUv.y);

        float fade = (1.0 - smoothstep(0.45, 1.0, uProgress)) * (1.0 - smoothstep(0.88, 1.0, vUv.y));
        float alpha = clamp((tip * 0.65 + pulse * 0.45) * bands * flutes * fade, 0.0, 0.95);
        if (alpha < 0.01) discard;

        vec3 col = mix(uEdgeColor, uCoreColor, tip * 0.75 + pulse * 0.35);
        gl_FragColor = vec4(col * 1.55, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Soul Tether Beam Shader (R Legião dos Condenados): boiling necromantic soul links between Rei Zumbi & horde.
 */
function createSoulTetherShaderMaterial(coreHex: number, edgeHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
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
      uniform float uTime;
      uniform vec3 uCoreColor;
      uniform vec3 uEdgeColor;
      varying vec2 vUv;

      void main() {
        // vUv.y: across beam width (0..1), vUv.x: along tether (0..1)
        float center = pow(sin(vUv.y * 3.14159265), 1.4);
        float wave = 0.6 + 0.4 * sin(vUv.x * 18.0 - uTime * 9.0 + sin(vUv.y * 8.0));
        float endFade = sin(vUv.x * 3.14159265);
        float alpha = clamp(center * wave * (0.45 + endFade * 0.55), 0.0, 0.9);
        if (alpha < 0.01) discard;

        vec3 col = mix(uEdgeColor, uCoreColor, center * 0.8 + wave * 0.2);
        gl_FragColor = vec4(col * 1.45, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Ribbon Trail Shader (Trident projectile flight, Lance dash, Spectral Mount wake, Swap/Cleave arcs).
 */
function createRibbonShaderMaterial(
  headHex: number,
  tailHex: number,
  opacity: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uHeadColor: { value: new THREE.Color(headHex) },
      uTailColor: { value: new THREE.Color(tailHex) },
      uOpacity: { value: opacity },
      uFade: { value: 1.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uHeadColor;
      uniform vec3 uTailColor;
      uniform float uOpacity;
      uniform float uFade;
      varying vec2 vUv;

      void main() {
        float edge = pow(sin(vUv.y * 3.14159265), 0.7);
        float lengthFade = smoothstep(0.0, 0.75, vUv.x);
        float headGlow = smoothstep(0.62, 1.0, vUv.x);
        float streak = 0.78 + 0.22 * sin(vUv.x * 24.0 + vUv.y * 10.0);

        vec3 col = mix(uTailColor, uHeadColor, clamp(vUv.x * 0.82 + headGlow * 0.45, 0.0, 1.0));
        float alpha = edge * lengthFade * uOpacity * uFade * streak;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col * (1.25 + headGlow * 0.55), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

// ==================== CUSTOM 3D MESH VFX GEOMETRIES ====================

function createSwordCleaveGeometry(
  innerR: number,
  outerR: number,
  arcSpan: number,
  segments = 28
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const angle = (u - 0.5) * arcSpan;
    const taper = Math.sin(u * Math.PI);
    const curInner = THREE.MathUtils.lerp(outerR * 0.9, innerR, taper);
    const curOuter = outerR * (0.86 + 0.14 * taper);
    const bevelY = 0.26 * taper;

    const sx = Math.sin(angle);
    const cz = Math.cos(angle);

    positions.push(sx * curInner, 0, cz * curInner);
    uvs.push(u, 0);

    positions.push(sx * curOuter, bevelY, cz * curOuter);
    uvs.push(u, 1);

    if (i < segments) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// ==================== MAIN REI ZUMBI VFX SYSTEM ====================

export class ZombieKingVfxSystem {
  private scene: THREE.Scene;
  private effects: TransientEffect[] = [];
  private ribbons = new Map<string, RibbonTrail>();
  private enchantAuras = new Map<string, EnchantAuraRig>();
  private mountRigs = new Map<string, MountTrailRig>();
  private legionRigs = new Map<string, LegionRig>();
  private frameCounter = 0;
  private elapsed = 0;

  // Shared Flipbooks & Geometries
  private necroFlipbookTex: THREE.CanvasTexture;
  private arcaneFlipbookTex: THREE.CanvasTexture;
  private sharedPlaneGeo: THREE.PlaneGeometry;
  private sharedSwordCleaveGeo: THREE.BufferGeometry;
  private sharedLanceConeGeo: THREE.CylinderGeometry;
  private sharedPillarGeo: THREE.CylinderGeometry;
  private sharedHaloRingGeo: THREE.RingGeometry;
  private sharedShardGeo: THREE.OctahedronGeometry;
  private sharedSpikeGeo: THREE.ConeGeometry;
  private sharedTetherGeo: THREE.PlaneGeometry;

  // GPU Particle Pool
  private readonly maxParticles = 720;
  private activeParticles: ActiveParticle[] = [];
  private particlePosAttr: THREE.BufferAttribute;
  private particleColorAttr: THREE.BufferAttribute;
  private particleSizeAttr: THREE.BufferAttribute;
  private particleAlphaAttr: THREE.BufferAttribute;
  private particleGeo: THREE.BufferGeometry;
  private particleMat: THREE.ShaderMaterial;
  private particlePoints: THREE.Points;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    this.necroFlipbookTex = createNecroSoulFlipbookTexture();
    this.arcaneFlipbookTex = createArcaneBurstFlipbookTexture();

    this.sharedPlaneGeo = new THREE.PlaneGeometry(1, 1);
    this.sharedSwordCleaveGeo = createSwordCleaveGeometry(1.45, 3.35, Math.PI * 1.15, 28);
    this.sharedLanceConeGeo = new THREE.CylinderGeometry(0.06, 0.95, 3.2, 16, 1, true);
    this.sharedLanceConeGeo.translate(0, 1.6, 0);
    this.sharedLanceConeGeo.rotateX(Math.PI / 2);

    this.sharedPillarGeo = new THREE.CylinderGeometry(0.24, 0.72, 4.8, 16, 1, true);
    this.sharedHaloRingGeo = new THREE.RingGeometry(0.78, 1.0, 32);
    this.sharedShardGeo = new THREE.OctahedronGeometry(0.14, 0);
    this.sharedSpikeGeo = new THREE.ConeGeometry(0.22, 1.15, 5);
    this.sharedTetherGeo = new THREE.PlaneGeometry(1, 0.24);

    // GPU Particle System Pool
    this.particleGeo = new THREE.BufferGeometry();
    this.particlePosAttr = new THREE.BufferAttribute(new Float32Array(this.maxParticles * 3), 3);
    this.particleColorAttr = new THREE.BufferAttribute(new Float32Array(this.maxParticles * 3), 3);
    this.particleSizeAttr = new THREE.BufferAttribute(new Float32Array(this.maxParticles), 1);
    this.particleAlphaAttr = new THREE.BufferAttribute(new Float32Array(this.maxParticles), 1);

    this.particlePosAttr.setUsage(THREE.DynamicDrawUsage);
    this.particleColorAttr.setUsage(THREE.DynamicDrawUsage);
    this.particleSizeAttr.setUsage(THREE.DynamicDrawUsage);
    this.particleAlphaAttr.setUsage(THREE.DynamicDrawUsage);

    this.particleGeo.setAttribute('position', this.particlePosAttr);
    this.particleGeo.setAttribute('aColor', this.particleColorAttr);
    this.particleGeo.setAttribute('aSize', this.particleSizeAttr);
    this.particleGeo.setAttribute('aAlpha', this.particleAlphaAttr);

    this.particleMat = new THREE.ShaderMaterial({
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSize * (250.0 / max(1.0, -mv.z)), 2.0, 72.0);
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 c = gl_PointCoord - vec2(0.5);
          float d = length(c) * 2.0;
          if (d > 1.0) discard;
          float core = exp(-d * d * 4.5);
          float halo = (1.0 - smoothstep(0.15, 1.0, d)) * 0.62;
          float a = clamp((core + halo) * vAlpha, 0.0, 1.0);
          gl_FragColor = vec4(vColor * (1.25 + core * 0.7), a);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.particlePoints = new THREE.Points(this.particleGeo, this.particleMat);
    this.particlePoints.frustumCulled = false;
    this.particlePoints.renderOrder = 32;
    this.scene.add(this.particlePoints);
  }

  // ==================== INTERNAL PRIMITIVE HELPERS ====================

  private spawnParticleBurst(cfg: {
    x: number;
    y: number;
    z: number;
    count: number;
    speedMin: number;
    speedMax: number;
    upBias: number;
    sizeMin: number;
    sizeMax: number;
    lifeMin: number;
    lifeMax: number;
    coreHex: number;
    tailHex: number;
    gravity?: number;
    drag?: number;
    bounce?: number;
    dirX?: number;
    dirZ?: number;
    coneSpread?: number;
  }): void {
    const baseAngle =
      cfg.dirX !== undefined && cfg.dirZ !== undefined ? Math.atan2(cfg.dirZ, cfg.dirX) : 0;
    const hasCone = cfg.dirX !== undefined && cfg.dirZ !== undefined;

    for (let i = 0; i < cfg.count; i++) {
      if (this.activeParticles.length >= this.maxParticles) break;
      const angle = hasCone
        ? baseAngle + (Math.random() - 0.5) * (cfg.coneSpread ?? 1.2)
        : Math.random() * Math.PI * 2;
      const speed = THREE.MathUtils.lerp(cfg.speedMin, cfg.speedMax, Math.random());
      const maxLife = THREE.MathUtils.lerp(cfg.lifeMin, cfg.lifeMax, Math.random());

      this.activeParticles.push({
        x: cfg.x + (Math.random() - 0.5) * 0.35,
        y: cfg.y + (Math.random() - 0.5) * 0.2,
        z: cfg.z + (Math.random() - 0.5) * 0.35,
        vx: Math.cos(angle) * speed,
        vy: cfg.upBias + (Math.random() - 0.2) * speed * 0.45,
        vz: Math.sin(angle) * speed,
        gravity: cfg.gravity ?? 8.5,
        drag: cfg.drag ?? 1.9,
        bounce: cfg.bounce ?? 0.3,
        life: maxLife,
        maxLife,
        size: THREE.MathUtils.lerp(cfg.sizeMin, cfg.sizeMax, Math.random()),
        colorCore: new THREE.Color(cfg.coreHex),
        colorTail: new THREE.Color(cfg.tailHex),
      });
    }
  }

  private spawnFlipbook(
    atlas: THREE.CanvasTexture,
    x: number,
    y: number,
    z: number,
    scale: number,
    tintHex: number,
    edgeHex: number,
    duration: number,
    flatGround = false
  ): void {
    const mat = createFlipbookShaderMaterial(atlas, tintHex, edgeHex, 0.95);
    const mesh = new THREE.Mesh(this.sharedPlaneGeo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(scale);
    mesh.renderOrder = flatGround ? 24 : 33;
    if (flatGround) {
      mesh.rotation.x = -Math.PI / 2;
      mesh.rotation.z = Math.random() * Math.PI * 2;
    }
    this.scene.add(mesh);

    this.effects.push({
      life: duration,
      maxLife: duration,
      mesh,
      billboard: !flatGround,
      update: (_dt, p) => {
        mat.uniforms.uProgress.value = p;
        const s = scale * (0.78 + p * 0.44);
        mesh.scale.setScalar(s);
      },
      dispose: () => {
        this.scene.remove(mesh);
        mat.dispose();
      },
    });
  }

  private spawnNecroSigil(
    x: number,
    z: number,
    maxRadius: number,
    coreHex: number,
    edgeHex: number,
    duration: number
  ): void {
    const mat = createNecroSigilShaderMaterial(coreHex, edgeHex);
    const mesh = new THREE.Mesh(this.sharedPlaneGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.08, z);
    mesh.renderOrder = 23;
    this.scene.add(mesh);

    this.effects.push({
      life: duration,
      maxLife: duration,
      mesh,
      update: (dt, p) => {
        mat.uniforms.uTime.value += dt;
        mat.uniforms.uProgress.value = p;
        mat.uniforms.uFade.value = 1 - Math.pow(p, 1.8);
        const s = maxRadius * 2 * (0.45 + 0.55 * Math.min(1, p * 3.0));
        mesh.scale.set(s, s, 1);
      },
      dispose: () => {
        this.scene.remove(mesh);
        mat.dispose();
      },
    });
  }

  private spawnInstantRibbon(
    fromX: number,
    fromY: number,
    fromZ: number,
    toX: number,
    toY: number,
    toZ: number,
    width: number,
    duration: number,
    headHex: number,
    tailHex: number,
    opacity = 0.92
  ): void {
    const segs = 12;
    const positions = new Float32Array((segs + 1) * 2 * 3);
    const uvs = new Float32Array((segs + 1) * 2 * 2);
    const indices: number[] = [];

    _tangent.set(toX - fromX, 0, toZ - fromZ);
    if (_tangent.lengthSq() < 0.0001) _tangent.set(0, 0, 1);
    _tangent.normalize();
    _side.crossVectors(_tangent, _up).normalize();

    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const px = THREE.MathUtils.lerp(fromX, toX, u);
      const py = THREE.MathUtils.lerp(fromY, toY, u) + Math.sin(u * Math.PI) * 0.2;
      const pz = THREE.MathUtils.lerp(fromZ, toZ, u);
      const hw = width * 0.5 * (0.3 + 0.7 * Math.sin(u * Math.PI));

      const v0 = i * 2;
      const v1 = v0 + 1;
      positions[v0 * 3] = px - _side.x * hw;
      positions[v0 * 3 + 1] = py;
      positions[v0 * 3 + 2] = pz - _side.z * hw;

      positions[v1 * 3] = px + _side.x * hw;
      positions[v1 * 3 + 1] = py;
      positions[v1 * 3 + 2] = pz + _side.z * hw;

      uvs[v0 * 2] = u;
      uvs[v0 * 2 + 1] = 0;
      uvs[v1 * 2] = u;
      uvs[v1 * 2 + 1] = 1;

      if (i < segs) {
        const a = v0;
        const b = v1;
        const c = v0 + 2;
        const d = v1 + 2;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);

    const mat = createRibbonShaderMaterial(headHex, tailHex, opacity);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 29;
    this.scene.add(mesh);

    this.effects.push({
      life: duration,
      maxLife: duration,
      mesh,
      update: (_dt, p) => {
        mat.uniforms.uFade.value = 1 - p * p;
      },
      dispose: () => {
        this.scene.remove(mesh);
        geo.dispose();
        mat.dispose();
      },
    });
  }

  private updateDynamicRibbon(
    key: string,
    x: number,
    y: number,
    z: number,
    width: number,
    headHex: number,
    tailHex: number,
    maxPoints = 18,
    opacity = 0.88
  ): void {
    let trail = this.ribbons.get(key);
    if (!trail) {
      const geo = new THREE.BufferGeometry();
      const maxVerts = maxPoints * 2;
      const posAttr = new THREE.BufferAttribute(new Float32Array(maxVerts * 3), 3);
      const uvAttr = new THREE.BufferAttribute(new Float32Array(maxVerts * 2), 2);
      posAttr.setUsage(THREE.DynamicDrawUsage);
      uvAttr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('position', posAttr);
      geo.setAttribute('uv', uvAttr);

      const indices: number[] = [];
      for (let i = 0; i < maxPoints - 1; i++) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
      geo.setIndex(indices);
      geo.setDrawRange(0, 0);

      const mat = createRibbonShaderMaterial(headHex, tailHex, opacity);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 28;
      this.scene.add(mesh);

      trail = {
        key,
        active: true,
        fadeLife: 0.34,
        maxFadeLife: 0.34,
        points: [],
        maxPoints,
        width,
        baseOpacity: opacity,
        mesh,
        geometry: geo,
        material: mat,
      };
      this.ribbons.set(key, trail);
    }

    trail.active = true;
    trail.fadeLife = trail.maxFadeLife;
    trail.material.uniforms.uFade.value = 1.0;

    const pts = trail.points;
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(x - last.x, z - last.z) > 0.14 || Math.abs(y - last.y) > 0.14) {
      pts.push(new THREE.Vector3(x, y, z));
      if (pts.length > trail.maxPoints) {
        pts.shift();
      }
    } else {
      last.set(x, y, z);
    }

    if (pts.length < 2) return;

    const posArr = (trail.geometry.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
    const uvArr = (trail.geometry.getAttribute('uv') as THREE.BufferAttribute).array as Float32Array;
    const count = pts.length;

    for (let i = 0; i < count; i++) {
      const pCurr = pts[i];
      const pPrev = pts[Math.max(0, i - 1)];
      const pNext = pts[Math.min(count - 1, i + 1)];
      _tangent.set(pNext.x - pPrev.x, pNext.y - pPrev.y, pNext.z - pPrev.z);
      if (_tangent.lengthSq() < 0.00001) _tangent.set(0, 0, 1);
      _tangent.normalize();
      _side.crossVectors(_tangent, _up).normalize();

      const u = i / Math.max(1, count - 1);
      const hw = trail.width * 0.5 * (0.18 + 0.82 * u);
      const v0 = i * 2;
      const v1 = v0 + 1;

      posArr[v0 * 3] = pCurr.x - _side.x * hw;
      posArr[v0 * 3 + 1] = pCurr.y;
      posArr[v0 * 3 + 2] = pCurr.z - _side.z * hw;

      posArr[v1 * 3] = pCurr.x + _side.x * hw;
      posArr[v1 * 3 + 1] = pCurr.y;
      posArr[v1 * 3 + 2] = pCurr.z + _side.z * hw;

      uvArr[v0 * 2] = u;
      uvArr[v0 * 2 + 1] = 0;
      uvArr[v1 * 2] = u;
      uvArr[v1 * 2 + 1] = 1;
    }

    (trail.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (trail.geometry.getAttribute('uv') as THREE.BufferAttribute).needsUpdate = true;
    trail.geometry.setDrawRange(0, (count - 1) * 6);
  }

  private spawnSwordCleaveArc(
    x: number,
    y: number,
    z: number,
    facing: number,
    radiusScale: number,
    coreHex: number,
    edgeHex: number,
    spinSign = 1,
    duration = 0.28
  ): void {
    const mat = createGreatswordCleaveShaderMaterial(coreHex, edgeHex, spinSign);
    const mesh = new THREE.Mesh(this.sharedSwordCleaveGeo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = facing;
    mesh.rotation.z = spinSign * 0.16;
    mesh.scale.setScalar(radiusScale);
    mesh.renderOrder = 30;
    this.scene.add(mesh);

    this.effects.push({
      life: duration,
      maxLife: duration,
      mesh,
      update: (_dt, p) => {
        mat.uniforms.uProgress.value = p;
        mesh.rotation.y = facing + spinSign * (-0.38 + p * 0.92);
        const s = radiusScale * (0.9 + p * 0.2);
        mesh.scale.set(s, 1, s);
      },
      dispose: () => {
        this.scene.remove(mesh);
        mat.dispose();
      },
    });
  }

  private spawnLanceThrustCone(
    x: number,
    y: number,
    z: number,
    facing: number,
    scaleLen: number,
    coreHex: number,
    edgeHex: number,
    duration = 0.24
  ): void {
    const mat = createLanceShockConeShaderMaterial(coreHex, edgeHex);
    const mesh = new THREE.Mesh(this.sharedLanceConeGeo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = facing;
    mesh.scale.set(scaleLen * 0.65, scaleLen * 0.65, scaleLen);
    mesh.renderOrder = 30;
    this.scene.add(mesh);

    this.effects.push({
      life: duration,
      maxLife: duration,
      mesh,
      update: (_dt, p) => {
        mat.uniforms.uProgress.value = p;
        const grow = 0.72 + p * 0.45;
        mesh.scale.set(scaleLen * 0.65 * (1 - p * 0.2), scaleLen * 0.65 * (1 - p * 0.2), scaleLen * grow);
      },
      dispose: () => {
        this.scene.remove(mesh);
        mat.dispose();
      },
    });
  }

  // ==================== PUBLIC REI ZUMBI SKILL VFX API ====================

  /**
   * Q: Arsenal Arcano — Runic fortune sigil + rising enchantment spiral + weapon infusion burst.
   */
  public emitQEnchant(x: number, z: number, enchant: ArcaneEnchant): void {
    const pal = getEnchantPalette(enchant);
    this.spawnNecroSigil(x, z, 2.35, pal.core, pal.edge, 0.7);
    this.spawnFlipbook(this.arcaneFlipbookTex, x, 1.35, z, 2.75, pal.core, pal.edge, 0.44);
    this.spawnFlipbook(this.necroFlipbookTex, x, 0.14, z, 3.0, pal.core, pal.edge, 0.48, true);

    // Ascending arcane crown pillar
    const pillarMat = new THREE.MeshBasicMaterial({
      color: pal.edge,
      transparent: true,
      opacity: 0.58,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const pillar = new THREE.Mesh(this.sharedPillarGeo, pillarMat);
    pillar.position.set(x, 2.1, z);
    pillar.scale.set(0.85, 0.9, 0.85);
    pillar.renderOrder = 27;
    this.scene.add(pillar);

    this.effects.push({
      life: 0.48,
      maxLife: 0.48,
      mesh: pillar,
      update: (dt, p) => {
        pillar.rotation.y += dt * 7.5;
        pillarMat.opacity = (1 - p) * 0.62;
        pillar.scale.set(0.85 * (1 + p * 0.5), 0.9 * (1 + p * 0.4), 0.85 * (1 + p * 0.5));
      },
      dispose: () => {
        this.scene.remove(pillar);
        pillarMat.dispose();
      },
    });

    // Twin swirling orbital ribbons around Rei Zumbi
    for (let s = 0; s < 2; s++) {
      const a0 = s * Math.PI;
      this.spawnInstantRibbon(
        x + Math.cos(a0) * 1.4,
        0.4,
        z + Math.sin(a0) * 1.4,
        x - Math.cos(a0) * 0.35,
        2.35,
        z - Math.sin(a0) * 0.35,
        0.55,
        0.42,
        pal.core,
        pal.edge,
        0.95
      );
    }

    this.spawnParticleBurst({
      x,
      y: 1.0,
      z,
      count: 34,
      speedMin: 2.2,
      speedMax: 7.4,
      upBias: 4.5,
      sizeMin: 0.32,
      sizeMax: 0.72,
      lifeMin: 0.34,
      lifeMax: 0.75,
      coreHex: pal.particleCore,
      tailHex: pal.particleTail,
    });
  }

  /**
   * Q Continuous Buff Aura: orbiting runic shards & sigil beneath Rei Zumbi while Arsenal Arcano is active.
   */
  public syncEnchantAura(
    champId: string,
    active: boolean,
    x: number,
    y: number,
    z: number,
    enchant: ArcaneEnchant,
    dt: number
  ): void {
    let rig = this.enchantAuras.get(champId);
    if (!active || enchant === 'none') {
      if (rig) {
        this.destroyEnchantAura(rig);
        this.enchantAuras.delete(champId);
      }
      return;
    }

    const pal = getEnchantPalette(enchant);
    if (!rig || rig.enchant !== enchant) {
      if (rig) this.destroyEnchantAura(rig);

      const group = new THREE.Group();
      const ringMat = createNecroSigilShaderMaterial(pal.core, pal.edge);
      const ring = new THREE.Mesh(this.sharedPlaneGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.07;
      ring.scale.set(2.7, 2.7, 1);
      ring.renderOrder = 21;
      group.add(ring);

      const shardMat = new THREE.MeshBasicMaterial({
        color: pal.core,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const orbitShards: THREE.Mesh[] = [];
      for (let i = 0; i < 3; i++) {
        const shard = new THREE.Mesh(this.sharedShardGeo, shardMat);
        shard.scale.set(0.85, 1.45, 0.85);
        shard.renderOrder = 30;
        group.add(shard);
        orbitShards.push(shard);
      }

      this.scene.add(group);
      rig = {
        group,
        ring,
        ringMat,
        orbitShards,
        shardMat,
        moteTimer: 0,
        enchant,
        lastSeenFrame: this.frameCounter,
      };
      this.enchantAuras.set(champId, rig);
    }

    rig.lastSeenFrame = this.frameCounter;
    rig.group.position.set(x, y, z);
    rig.ringMat.uniforms.uTime.value += dt;
    rig.ringMat.uniforms.uProgress.value = (this.elapsed * 0.8) % 1;
    rig.ringMat.uniforms.uFade.value = 0.58;

    const baseAng = this.elapsed * 3.4;
    rig.orbitShards.forEach((sh, idx) => {
      const a = baseAng + (idx * Math.PI * 2) / 3;
      sh.position.set(Math.cos(a) * 1.08, 1.15 + Math.sin(this.elapsed * 5 + idx) * 0.16, Math.sin(a) * 1.08);
      sh.rotation.y = -a;
      sh.rotation.x += dt * 4.2;
    });

    rig.moteTimer -= dt;
    if (rig.moteTimer <= 0) {
      rig.moteTimer = 0.08;
      this.spawnParticleBurst({
        x: x + (Math.random() - 0.5) * 1.1,
        y: y + 0.5 + Math.random() * 0.8,
        z: z + (Math.random() - 0.5) * 1.1,
        count: 2,
        speedMin: 0.4,
        speedMax: 1.4,
        upBias: 2.0,
        sizeMin: 0.22,
        sizeMax: 0.44,
        lifeMin: 0.25,
        lifeMax: 0.5,
        coreHex: pal.particleCore,
        tailHex: pal.particleTail,
        gravity: 1.0,
      });
    }
  }

  /**
   * Q On-Hit Proc Burst: visual distinction per active arcane enchant (`flame`, `frost`, `repel`, `sharpen`).
   */
  public emitEnchantProc(
    casterX: number,
    casterZ: number,
    targetX: number,
    targetZ: number,
    enchant: ArcaneEnchant
  ): void {
    if (enchant === 'none') return;
    const pal = getEnchantPalette(enchant);

    if (enchant === 'flame') {
      this.spawnFlipbook(this.necroFlipbookTex, targetX, 1.0, targetZ, 2.35, 0xfef08a, 0xf97316, 0.36);
      this.spawnParticleBurst({
        x: targetX,
        y: 0.95,
        z: targetZ,
        count: 18,
        speedMin: 2.8,
        speedMax: 7.2,
        upBias: 4.0,
        sizeMin: 0.3,
        sizeMax: 0.65,
        lifeMin: 0.25,
        lifeMax: 0.55,
        coreHex: 0xfef08a,
        tailHex: 0xef4444,
      });
    } else if (enchant === 'frost') {
      this.spawnFlipbook(this.arcaneFlipbookTex, targetX, 0.95, targetZ, 2.1, 0xe0f2fe, 0x0284c7, 0.32);
      // 3D Glacial crystal spikes erupting around target
      const spikeGroup = new THREE.Group();
      spikeGroup.position.set(targetX, 0.08, targetZ);
      const spikeMat = new THREE.MeshBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2 + 0.35;
        const sp = new THREE.Mesh(this.sharedSpikeGeo, spikeMat);
        sp.position.set(Math.cos(a) * 0.48, 0.35, Math.sin(a) * 0.48);
        sp.rotation.z = -Math.cos(a) * 0.42;
        sp.rotation.x = Math.sin(a) * 0.42;
        sp.scale.set(0.7, 0.85, 0.7);
        spikeGroup.add(sp);
      }
      spikeGroup.renderOrder = 30;
      this.scene.add(spikeGroup);
      this.effects.push({
        life: 0.42,
        maxLife: 0.42,
        mesh: spikeGroup,
        update: (_dt, p) => {
          spikeMat.opacity = (1 - p) * 0.9;
          const grow = Math.min(1, p * 4.5);
          spikeGroup.scale.setScalar(0.5 + grow * 0.6);
        },
        dispose: () => {
          this.scene.remove(spikeGroup);
          spikeMat.dispose();
        },
      });
      this.spawnParticleBurst({
        x: targetX,
        y: 0.8,
        z: targetZ,
        count: 16,
        speedMin: 2.2,
        speedMax: 6.0,
        upBias: 3.0,
        sizeMin: 0.25,
        sizeMax: 0.55,
        lifeMin: 0.25,
        lifeMax: 0.5,
        coreHex: 0xf0f9ff,
        tailHex: 0x0ea5e9,
      });
    } else if (enchant === 'repel') {
      const dx = targetX - casterX;
      const dz = targetZ - casterZ;
      const len = Math.hypot(dx, dz) || 1;
      const nx = dx / len;
      const nz = dz / len;
      this.spawnFlipbook(this.arcaneFlipbookTex, targetX, 1.0, targetZ, 2.3, 0xf5d0fe, 0xa855f7, 0.3);
      this.spawnInstantRibbon(
        casterX + nx * 0.5,
        1.0,
        casterZ + nz * 0.5,
        targetX + nx * 1.1,
        1.0,
        targetZ + nz * 1.1,
        0.9,
        0.28,
        0xf5d0fe,
        0x9333ea,
        0.95
      );
      this.spawnParticleBurst({
        x: targetX,
        y: 1.0,
        z: targetZ,
        count: 18,
        speedMin: 4.5,
        speedMax: 9.5,
        upBias: 2.4,
        sizeMin: 0.28,
        sizeMax: 0.56,
        lifeMin: 0.22,
        lifeMax: 0.46,
        coreHex: 0xf5d0fe,
        tailHex: 0x7e22ce,
        dirX: nx,
        dirZ: nz,
        coneSpread: 1.15,
      });
    } else if (enchant === 'sharpen') {
      this.spawnFlipbook(this.arcaneFlipbookTex, targetX, 1.05, targetZ, 1.9, pal.core, pal.edge, 0.24);
      this.spawnParticleBurst({
        x: targetX,
        y: 1.05,
        z: targetZ,
        count: 12,
        speedMin: 3.5,
        speedMax: 7.5,
        upBias: 2.6,
        sizeMin: 0.22,
        sizeMax: 0.46,
        lifeMin: 0.18,
        lifeMax: 0.36,
        coreHex: 0xffffff,
        tailHex: 0x38bdf8,
      });
    }
  }

  /**
   * E: Arsenal Mutável — Spectral forge swirl around Rei Zumbi when cycling Espada -> Tridente -> Lança.
   */
  public emitWeaponSwap(x: number, z: number, weapon: ZombieWeapon, enchant: ArcaneEnchant): void {
    const pal = getEnchantPalette(enchant);
    const wCore = weapon === 'sword' ? 0xd9f99d : weapon === 'trident' ? 0x67e8f9 : 0xfde047;
    const wEdge = enchant !== 'none' ? pal.edge : 0x65a30d;

    this.spawnFlipbook(this.arcaneFlipbookTex, x, 1.2, z, 2.1, wCore, wEdge, 0.32);

    const ringMat = new THREE.MeshBasicMaterial({
      color: wCore,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(this.sharedHaloRingGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.9, z);
    ring.renderOrder = 30;
    this.scene.add(ring);

    this.effects.push({
      life: 0.32,
      maxLife: 0.32,
      mesh: ring,
      update: (dt, p) => {
        ring.position.y = 0.6 + p * 1.1;
        ring.rotation.z += dt * 10;
        const s = 0.6 + p * 1.4;
        ring.scale.set(s, s, 1);
        ringMat.opacity = (1 - p) * 0.85;
      },
      dispose: () => {
        this.scene.remove(ring);
        ringMat.dispose();
      },
    });

    this.spawnParticleBurst({
      x,
      y: 1.1,
      z,
      count: 16,
      speedMin: 2.0,
      speedMax: 5.5,
      upBias: 3.4,
      sizeMin: 0.24,
      sizeMax: 0.5,
      lifeMin: 0.24,
      lifeMax: 0.45,
      coreHex: wCore,
      tailHex: wEdge,
    });
  }

  /**
   * W (Espada): Heavy Cursed Greatsword Cleave — 3D Crescent Mesh + Shock Ground Sigil + Necro Sparks.
   */
  public emitWSwordCleave(
    casterX: number,
    casterZ: number,
    dirX: number,
    dirZ: number,
    enchant: ArcaneEnchant
  ): void {
    const pal = getEnchantPalette(enchant);
    const facing = Math.atan2(dirX, dirZ);
    const cx = casterX + dirX * 1.35;
    const cz = casterZ + dirZ * 1.35;

    this.spawnSwordCleaveArc(casterX, 1.08, casterZ, facing, 1.05, pal.core, pal.edge, 1, 0.34);
    this.spawnSwordCleaveArc(casterX, 0.85, casterZ, facing, 0.82, 0xf7fee7, pal.edge, -1, 0.28);
    this.spawnNecroSigil(cx, cz, 3.05, pal.core, pal.edge, 0.46);
    this.spawnFlipbook(this.necroFlipbookTex, cx, 0.95, cz, 3.3, pal.core, pal.edge, 0.38);
    this.spawnFlipbook(this.arcaneFlipbookTex, cx, 0.16, cz, 3.6, pal.core, pal.edge, 0.34, true);

    this.spawnInstantRibbon(
      casterX - dirZ * 1.8,
      1.05,
      casterZ + dirX * 1.8,
      casterX + dirX * 2.6 + dirZ * 1.6,
      1.1,
      casterZ + dirZ * 2.6 - dirX * 1.6,
      0.85,
      0.28,
      pal.core,
      pal.edge,
      0.92
    );

    this.spawnParticleBurst({
      x: cx,
      y: 0.9,
      z: cz,
      count: 34,
      speedMin: 4.0,
      speedMax: 10.5,
      upBias: 3.4,
      sizeMin: 0.32,
      sizeMax: 0.72,
      lifeMin: 0.28,
      lifeMax: 0.62,
      coreHex: pal.particleCore,
      tailHex: pal.particleTail,
      dirX,
      dirZ,
      coneSpread: 1.85,
    });
  }

  /**
   * W (Tridente): Creates a glowing 3D Spectral Trident Projectile Mesh (replaces old green Cone).
   */
  public createTridentProjectileVisual(enchant: ArcaneEnchant): THREE.Group {
    const pal = getEnchantPalette(enchant);
    const group = new THREE.Group();

    const shaftMat = new THREE.MeshStandardMaterial({
      color: 0xd9f99d,
      emissive: pal.edge,
      emissiveIntensity: 1.15,
      metalness: 0.75,
      roughness: 0.2,
    });
    const tipMat = new THREE.MeshBasicMaterial({
      color: pal.core,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.55, 8), shaftMat);
    shaft.rotation.x = Math.PI / 2;
    group.add(shaft);

    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.07, 0.1), shaftMat);
    guard.position.set(0, 0, 0.62);
    group.add(guard);

    for (const px of [-0.24, 0, 0.24]) {
      const len = px === 0 ? 0.68 : 0.48;
      const prong = new THREE.Mesh(new THREE.ConeGeometry(0.065, len, 6), tipMat);
      prong.rotation.x = Math.PI / 2;
      prong.position.set(px, 0, 0.62 + len * 0.5);
      group.add(prong);
    }

    const auraRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.28, 0.03, 6, 16),
      new THREE.MeshBasicMaterial({
        color: pal.edge,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    auraRing.position.set(0, 0, 0.52);
    group.add(auraRing);

    return group;
  }

  public emitWTridentCast(
    x: number,
    z: number,
    dirX: number,
    dirZ: number,
    enchant: ArcaneEnchant
  ): void {
    const pal = getEnchantPalette(enchant);
    this.spawnFlipbook(this.arcaneFlipbookTex, x + dirX * 0.9, 1.05, z + dirZ * 0.9, 2.0, pal.core, pal.edge, 0.26);
    this.spawnParticleBurst({
      x: x + dirX * 0.9,
      y: 1.0,
      z: z + dirZ * 0.9,
      count: 16,
      speedMin: 3.0,
      speedMax: 8.0,
      upBias: 2.2,
      sizeMin: 0.26,
      sizeMax: 0.54,
      lifeMin: 0.2,
      lifeMax: 0.42,
      coreHex: pal.particleCore,
      tailHex: pal.particleTail,
      dirX,
      dirZ,
      coneSpread: 0.95,
    });
  }

  public updateTridentTrail(
    projId: string,
    x: number,
    y: number,
    z: number,
    enchant: ArcaneEnchant
  ): void {
    const pal = getEnchantPalette(enchant);
    this.updateDynamicRibbon(`zk_trident_${projId}`, x, y, z, 0.72, pal.core, pal.edge, 18, 0.9);
    if (this.frameCounter % 2 === 0) {
      this.spawnParticleBurst({
        x,
        y,
        z,
        count: 1,
        speedMin: 0.6,
        speedMax: 1.8,
        upBias: 1.2,
        sizeMin: 0.24,
        sizeMax: 0.48,
        lifeMin: 0.18,
        lifeMax: 0.34,
        coreHex: pal.particleCore,
        tailHex: pal.particleTail,
        gravity: 1.2,
      });
    }
  }

  public emitTridentHit(x: number, z: number, enchant: ArcaneEnchant): void {
    const pal = getEnchantPalette(enchant);
    this.spawnFlipbook(this.necroFlipbookTex, x, 1.05, z, 2.25, pal.core, pal.edge, 0.32);
    this.spawnFlipbook(this.arcaneFlipbookTex, x, 1.05, z, 2.0, 0xffffff, pal.edge, 0.26);
    this.spawnParticleBurst({
      x,
      y: 1.0,
      z,
      count: 20,
      speedMin: 3.2,
      speedMax: 8.6,
      upBias: 3.4,
      sizeMin: 0.26,
      sizeMax: 0.58,
      lifeMin: 0.24,
      lifeMax: 0.48,
      coreHex: pal.particleCore,
      tailHex: pal.particleTail,
    });
  }

  /**
   * W (Lança): Continuous Piercing Charge Slipstream Ribbon + Thrust Shockcone + Impact Burst.
   */
  public syncWLanceDash(
    champId: string,
    active: boolean,
    x: number,
    z: number,
    dirX: number,
    dirZ: number,
    enchant: ArcaneEnchant
  ): void {
    if (!active) return;
    const pal = getEnchantPalette(enchant);
    this.updateDynamicRibbon(`zk_lance_${champId}`, x, 1.05, z, 1.2, pal.core, pal.edge, 16, 0.92);

    if (this.frameCounter % 3 === 0) {
      const facing = Math.atan2(dirX, dirZ);
      this.spawnLanceThrustCone(x, 1.0, z, facing, 1.05, pal.core, pal.edge, 0.2);
      this.spawnParticleBurst({
        x: x + dirX * 1.1,
        y: 0.9,
        z: z + dirZ * 1.1,
        count: 4,
        speedMin: 2.5,
        speedMax: 6.5,
        upBias: 1.8,
        sizeMin: 0.26,
        sizeMax: 0.52,
        lifeMin: 0.18,
        lifeMax: 0.38,
        coreHex: pal.particleCore,
        tailHex: pal.particleTail,
        dirX: -dirX,
        dirZ: -dirZ,
        coneSpread: 1.2,
      });
    }
  }

  public emitWLanceImpact(x: number, z: number, dirX: number, dirZ: number, enchant: ArcaneEnchant): void {
    const pal = getEnchantPalette(enchant);
    const facing = Math.atan2(dirX, dirZ);
    this.spawnLanceThrustCone(x, 1.02, z, facing, 1.25, pal.core, pal.edge, 0.26);
    this.spawnFlipbook(this.arcaneFlipbookTex, x, 1.05, z, 2.4, pal.core, pal.edge, 0.3);
    this.spawnParticleBurst({
      x,
      y: 1.0,
      z,
      count: 22,
      speedMin: 3.6,
      speedMax: 9.2,
      upBias: 3.2,
      sizeMin: 0.28,
      sizeMax: 0.62,
      lifeMin: 0.24,
      lifeMax: 0.52,
      coreHex: pal.particleCore,
      tailHex: pal.particleTail,
      dirX,
      dirZ,
      coneSpread: 1.2,
    });
  }

  /**
   * Passiva (Última Investida <28% HP): Spectral Steed Awakening Burst & Continuous Gallop Wake.
   */
  public emitPassiveMount(x: number, z: number): void {
    this.spawnNecroSigil(x, z, 3.2, 0xe0f2fe, 0x0ea5e9, 0.78);
    this.spawnFlipbook(this.necroFlipbookTex, x, 1.1, z, 3.5, 0xbae6fd, 0x0284c7, 0.52);
    this.spawnFlipbook(this.arcaneFlipbookTex, x, 0.16, z, 3.8, 0xf0f9ff, 0x38bdf8, 0.45, true);

    this.spawnParticleBurst({
      x,
      y: 0.9,
      z,
      count: 42,
      speedMin: 3.0,
      speedMax: 9.2,
      upBias: 4.8,
      sizeMin: 0.34,
      sizeMax: 0.78,
      lifeMin: 0.38,
      lifeMax: 0.82,
      coreHex: 0xe0f2fe,
      tailHex: 0x0284c7,
    });
  }

  public syncPassiveMount(
    champId: string,
    active: boolean,
    x: number,
    y: number,
    z: number,
    isMoving: boolean,
    dt: number
  ): void {
    let rig = this.mountRigs.get(champId);
    if (!active) {
      if (rig) {
        this.destroyMountRig(rig);
        this.mountRigs.delete(champId);
      }
      return;
    }

    if (!rig) {
      const group = new THREE.Group();
      const groundMat = createNecroSigilShaderMaterial(0xe0f2fe, 0x0ea5e9);
      const groundDisc = new THREE.Mesh(this.sharedPlaneGeo, groundMat);
      groundDisc.rotation.x = -Math.PI / 2;
      groundDisc.position.y = 0.06;
      groundDisc.scale.set(3.1, 3.1, 1);
      groundDisc.renderOrder = 20;
      group.add(groundDisc);

      this.scene.add(group);
      rig = {
        group,
        groundDisc,
        groundMat,
        hoofTimer: 0,
        lastSeenFrame: this.frameCounter,
      };
      this.mountRigs.set(champId, rig);
    }

    rig.lastSeenFrame = this.frameCounter;
    rig.group.position.set(x, y, z);
    rig.groundMat.uniforms.uTime.value += dt * 1.6;
    rig.groundMat.uniforms.uProgress.value = (this.elapsed * 1.1) % 1;
    rig.groundMat.uniforms.uFade.value = 0.65;

    if (isMoving) {
      this.updateDynamicRibbon(`zk_mount_${champId}`, x, y + 0.45, z, 1.35, 0xbae6fd, 0x0284c7, 20, 0.78);
    }

    rig.hoofTimer -= dt;
    if (rig.hoofTimer <= 0) {
      rig.hoofTimer = isMoving ? 0.05 : 0.11;
      this.spawnParticleBurst({
        x: x + (Math.random() - 0.5) * 0.9,
        y: y + 0.2,
        z: z + (Math.random() - 0.5) * 0.9,
        count: isMoving ? 3 : 2,
        speedMin: 1.0,
        speedMax: 3.0,
        upBias: 2.2,
        sizeMin: 0.24,
        sizeMax: 0.52,
        lifeMin: 0.25,
        lifeMax: 0.52,
        coreHex: 0xe0f2fe,
        tailHex: 0x0284c7,
        gravity: 2.0,
      });
    }
  }

  /**
   * R: Legião dos Condenados — Necromantic Cathedral Sigil + 4 Grave Pillars + Live Soul Tethers.
   */
  public emitRLegionSummon(x: number, z: number): void {
    this.spawnNecroSigil(x, z, 4.4, 0xecfccb, 0x65a30d, 0.95);
    this.spawnFlipbook(this.necroFlipbookTex, x, 1.3, z, 4.4, 0xd9f99d, 0x4d7c0f, 0.58);
    this.spawnFlipbook(this.arcaneFlipbookTex, x, 0.18, z, 4.8, 0xf7fee7, 0x84cc16, 0.52, true);

    // 4 Spectral Grave Eruption Pillars around Rei Zumbi
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + 0.4;
      const px = x + Math.cos(a) * 1.9;
      const pz = z + Math.sin(a) * 1.9;

      const pMat = new THREE.MeshBasicMaterial({
        color: 0x84cc16,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const pillar = new THREE.Mesh(this.sharedPillarGeo, pMat);
      pillar.position.set(px, 2.0, pz);
      pillar.scale.set(0.75, 0.85, 0.75);
      pillar.renderOrder = 29;
      this.scene.add(pillar);

      this.effects.push({
        life: 0.6,
        maxLife: 0.6,
        mesh: pillar,
        update: (dt, p) => {
          pillar.rotation.y += dt * 5.0;
          pMat.opacity = (1 - p) * 0.8;
          pillar.scale.set(0.75 * (1 - p * 0.35), 0.85 * (0.6 + p * 0.7), 0.75 * (1 - p * 0.35));
        },
        dispose: () => {
          this.scene.remove(pillar);
          pMat.dispose();
        },
      });

      this.spawnInstantRibbon(x, 1.15, z, px, 1.0, pz, 0.7, 0.55, 0xecfccb, 0x65a30d, 0.95);
      this.spawnFlipbook(this.necroFlipbookTex, px, 0.85, pz, 2.1, 0xd9f99d, 0x65a30d, 0.4);
    }

    this.spawnParticleBurst({
      x,
      y: 0.8,
      z,
      count: 58,
      speedMin: 3.5,
      speedMax: 11.5,
      upBias: 5.8,
      sizeMin: 0.36,
      sizeMax: 0.85,
      lifeMin: 0.42,
      lifeMax: 0.92,
      coreHex: 0xecfccb,
      tailHex: 0x15803d,
    });
  }

  /**
   * R Continuous Aura & Soul Tethers connecting Rei Zumbi to each active Horde Minion.
   */
  public syncRLegion(
    champId: string,
    active: boolean,
    x: number,
    y: number,
    z: number,
    hordePositions: Array<{ x: number; z: number }>,
    dt: number
  ): void {
    let rig = this.legionRigs.get(champId);
    if (!active || hordePositions.length === 0) {
      if (rig) {
        this.destroyLegionRig(rig);
        this.legionRigs.delete(champId);
      }
      return;
    }

    if (!rig) {
      const group = new THREE.Group();
      const auraMat = createNecroSigilShaderMaterial(0xd9f99d, 0x4d7c0f);
      const auraDisc = new THREE.Mesh(this.sharedPlaneGeo, auraMat);
      auraDisc.rotation.x = -Math.PI / 2;
      auraDisc.position.y = 0.05;
      auraDisc.scale.set(4.5, 4.5, 1);
      auraDisc.renderOrder = 19;
      group.add(auraDisc);

      const tethers: THREE.Mesh[] = [];
      const tetherMats: THREE.ShaderMaterial[] = [];
      for (let i = 0; i < 4; i++) {
        const tm = createSoulTetherShaderMaterial(0xecfccb, 0x65a30d);
        const tMesh = new THREE.Mesh(this.sharedTetherGeo, tm);
        tMesh.rotation.x = -Math.PI / 2;
        tMesh.renderOrder = 25;
        group.add(tMesh);
        tethers.push(tMesh);
        tetherMats.push(tm);
      }

      this.scene.add(group);
      rig = {
        group,
        auraDisc,
        auraMat,
        tethers,
        tetherMats,
        wispTimer: 0,
        lastSeenFrame: this.frameCounter,
      };
      this.legionRigs.set(champId, rig);
    }

    rig.lastSeenFrame = this.frameCounter;
    rig.auraDisc.position.set(x, y + 0.05, z);
    rig.auraMat.uniforms.uTime.value += dt;
    rig.auraMat.uniforms.uProgress.value = (this.elapsed * 0.55) % 1;
    rig.auraMat.uniforms.uFade.value = 0.52;

    for (let i = 0; i < rig.tethers.length; i++) {
      const tMesh = rig.tethers[i];
      const tm = rig.tetherMats[i];
      if (i < hordePositions.length) {
        const hp = hordePositions[i];
        const dx = hp.x - x;
        const dz = hp.z - z;
        const dist = Math.hypot(dx, dz) || 0.1;
        tMesh.visible = true;
        tMesh.position.set((x + hp.x) * 0.5, y + 0.85, (z + hp.z) * 0.5);
        tMesh.rotation.set(-Math.PI / 2, 0, -Math.atan2(dz, dx));
        tMesh.scale.set(dist, 1.0, 1);
        tm.uniforms.uTime.value += dt;
      } else {
        tMesh.visible = false;
      }
    }

    rig.wispTimer -= dt;
    if (rig.wispTimer <= 0) {
      rig.wispTimer = 0.09;
      const pick = hordePositions[Math.floor(Math.random() * hordePositions.length)];
      this.spawnParticleBurst({
        x: pick.x,
        y: y + 0.5,
        z: pick.z,
        count: 2,
        speedMin: 0.6,
        speedMax: 1.8,
        upBias: 2.4,
        sizeMin: 0.24,
        sizeMax: 0.48,
        lifeMin: 0.28,
        lifeMax: 0.55,
        coreHex: 0xecfccb,
        tailHex: 0x65a30d,
        gravity: 0.8,
      });
    }
  }

  /**
   * Basic Attacks per Weapon (Sword cleave, Lance thrust, Trident bolt burst).
   */
  public emitBasicAttack(
    casterX: number,
    casterZ: number,
    targetX: number,
    targetZ: number,
    weapon: ZombieWeapon,
    enchant: ArcaneEnchant
  ): void {
    const dx = targetX - casterX;
    const dz = targetZ - casterZ;
    const len = Math.hypot(dx, dz) || 1;
    const nx = dx / len;
    const nz = dz / len;
    const facing = Math.atan2(nx, nz);
    const pal = getEnchantPalette(enchant);

    if (weapon === 'sword') {
      this.spawnSwordCleaveArc(casterX, 1.02, casterZ, facing, 0.72, pal.core, pal.edge, 1, 0.22);
      this.spawnParticleBurst({
        x: targetX,
        y: 1.0,
        z: targetZ,
        count: 10,
        speedMin: 2.5,
        speedMax: 6.5,
        upBias: 2.6,
        sizeMin: 0.24,
        sizeMax: 0.48,
        lifeMin: 0.18,
        lifeMax: 0.38,
        coreHex: pal.particleCore,
        tailHex: pal.particleTail,
        dirX: nx,
        dirZ: nz,
        coneSpread: 1.35,
      });
    } else if (weapon === 'lance') {
      this.spawnLanceThrustCone(casterX + nx * 0.45, 1.02, casterZ + nz * 0.45, facing, 0.85, pal.core, pal.edge, 0.2);
      this.spawnInstantRibbon(
        casterX + nx * 0.35,
        1.02,
        casterZ + nz * 0.35,
        targetX,
        1.02,
        targetZ,
        0.52,
        0.2,
        pal.core,
        pal.edge,
        0.88
      );
      this.spawnParticleBurst({
        x: targetX,
        y: 1.0,
        z: targetZ,
        count: 10,
        speedMin: 3.0,
        speedMax: 7.2,
        upBias: 2.2,
        sizeMin: 0.22,
        sizeMax: 0.46,
        lifeMin: 0.18,
        lifeMax: 0.36,
        coreHex: pal.particleCore,
        tailHex: pal.particleTail,
        dirX: nx,
        dirZ: nz,
        coneSpread: 0.9,
      });
    } else {
      // Trident ranged auto cast flash
      this.spawnFlipbook(this.arcaneFlipbookTex, casterX + nx * 0.7, 1.08, casterZ + nz * 0.7, 1.25, pal.core, pal.edge, 0.2);
    }
  }

  // ==================== FRAME UPDATE & CLEANUP ====================

  public update(dt: number, camera?: THREE.Camera): void {
    this.frameCounter++;
    this.elapsed += dt;

    // 1. Transient effects
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      fx.life -= dt;
      const p = THREE.MathUtils.clamp(1 - fx.life / fx.maxLife, 0, 1);
      fx.update(dt, p);
      if (fx.billboard && camera) {
        fx.mesh.quaternion.copy(camera.quaternion);
      }
      if (fx.life <= 0) {
        fx.dispose();
        this.effects.splice(i, 1);
      }
    }

    // 2. Stale aura / mount / legion cleanup
    for (const [id, rig] of this.enchantAuras.entries()) {
      if (this.frameCounter - rig.lastSeenFrame > 3) {
        this.destroyEnchantAura(rig);
        this.enchantAuras.delete(id);
      }
    }
    for (const [id, rig] of this.mountRigs.entries()) {
      if (this.frameCounter - rig.lastSeenFrame > 3) {
        this.destroyMountRig(rig);
        this.mountRigs.delete(id);
      }
    }
    for (const [id, rig] of this.legionRigs.entries()) {
      if (this.frameCounter - rig.lastSeenFrame > 3) {
        this.destroyLegionRig(rig);
        this.legionRigs.delete(id);
      }
    }

    // 3. Ribbons decay & disposal
    for (const [key, trail] of this.ribbons.entries()) {
      if (!trail.active) {
        trail.fadeLife -= dt;
        trail.material.uniforms.uFade.value = Math.max(0, trail.fadeLife / trail.maxFadeLife);
        if (trail.fadeLife <= 0) {
          this.scene.remove(trail.mesh);
          trail.geometry.dispose();
          trail.material.dispose();
          this.ribbons.delete(key);
          continue;
        }
      }
      trail.active = false;
    }

    // 4. GPU Particles update
    const posArr = this.particlePosAttr.array as Float32Array;
    const colArr = this.particleColorAttr.array as Float32Array;
    const sizeArr = this.particleSizeAttr.array as Float32Array;
    const alphaArr = this.particleAlphaAttr.array as Float32Array;

    for (let i = this.activeParticles.length - 1; i >= 0; i--) {
      const pt = this.activeParticles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        const last = this.activeParticles.pop()!;
        if (i < this.activeParticles.length) this.activeParticles[i] = last;
        continue;
      }

      const dragFactor = Math.exp(-pt.drag * dt);
      pt.vx *= dragFactor;
      pt.vz *= dragFactor;
      pt.vy -= pt.gravity * dt;

      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.z += pt.vz * dt;

      if (pt.y < 0.05) {
        pt.y = 0.05;
        pt.vy = Math.abs(pt.vy) * pt.bounce;
        pt.vx *= 0.8;
        pt.vz *= 0.8;
      }
    }

    const activeCount = this.activeParticles.length;
    for (let i = 0; i < activeCount; i++) {
      const pt = this.activeParticles[i];
      const age = 1 - pt.life / pt.maxLife;
      const i3 = i * 3;
      posArr[i3] = pt.x;
      posArr[i3 + 1] = pt.y;
      posArr[i3 + 2] = pt.z;

      colArr[i3] = THREE.MathUtils.lerp(pt.colorCore.r, pt.colorTail.r, age);
      colArr[i3 + 1] = THREE.MathUtils.lerp(pt.colorCore.g, pt.colorTail.g, age);
      colArr[i3 + 2] = THREE.MathUtils.lerp(pt.colorCore.b, pt.colorTail.b, age);

      sizeArr[i] = pt.size * (1.0 - age * 0.45);
      alphaArr[i] = Math.sin(Math.min(1, (1 - age) * 1.4) * (Math.PI * 0.5)) * (1 - age * age);
    }

    for (let i = activeCount; i < this.maxParticles; i++) {
      alphaArr[i] = 0;
      sizeArr[i] = 0;
    }

    this.particlePosAttr.needsUpdate = true;
    this.particleColorAttr.needsUpdate = true;
    this.particleSizeAttr.needsUpdate = true;
    this.particleAlphaAttr.needsUpdate = true;
    this.particleGeo.setDrawRange(0, activeCount);
  }

  private destroyEnchantAura(rig: EnchantAuraRig): void {
    this.scene.remove(rig.group);
    rig.ringMat.dispose();
    rig.shardMat.dispose();
  }

  private destroyMountRig(rig: MountTrailRig): void {
    this.scene.remove(rig.group);
    rig.groundMat.dispose();
  }

  private destroyLegionRig(rig: LegionRig): void {
    this.scene.remove(rig.group);
    rig.auraMat.dispose();
    rig.tetherMats.forEach((m) => m.dispose());
  }

  public clear(): void {
    for (const fx of this.effects) fx.dispose();
    this.effects.length = 0;
    this.activeParticles.length = 0;

    for (const trail of this.ribbons.values()) {
      this.scene.remove(trail.mesh);
      trail.geometry.dispose();
      trail.material.dispose();
    }
    this.ribbons.clear();

    for (const rig of this.enchantAuras.values()) this.destroyEnchantAura(rig);
    this.enchantAuras.clear();

    for (const rig of this.mountRigs.values()) this.destroyMountRig(rig);
    this.mountRigs.clear();

    for (const rig of this.legionRigs.values()) this.destroyLegionRig(rig);
    this.legionRigs.clear();
  }

  public dispose(): void {
    this.clear();
    this.scene.remove(this.particlePoints);
    this.particleGeo.dispose();
    this.particleMat.dispose();
    this.necroFlipbookTex.dispose();
    this.arcaneFlipbookTex.dispose();
    this.sharedPlaneGeo.dispose();
    this.sharedSwordCleaveGeo.dispose();
    this.sharedLanceConeGeo.dispose();
    this.sharedPillarGeo.dispose();
    this.sharedHaloRingGeo.dispose();
    this.sharedShardGeo.dispose();
    this.sharedSpikeGeo.dispose();
    this.sharedTetherGeo.dispose();
  }
}
