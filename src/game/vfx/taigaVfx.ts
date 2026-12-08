import * as THREE from 'three';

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

interface GuardianShieldRig {
  group: THREE.Group;
  dome: THREE.Mesh;
  ringOuter: THREE.Mesh;
  plates: THREE.Mesh[];
  materials: THREE.Material[];
  moteTimer: number;
  lastSeenFrame: number;
}

interface FireTrailRig {
  group: THREE.Group;
  disc: THREE.Mesh;
  material: THREE.ShaderMaterial;
  emberTimer: number;
  lastSeenFrame: number;
}

interface HuntMarkRig {
  group: THREE.Group;
  ring: THREE.Mesh;
  clawA: THREE.Mesh;
  clawB: THREE.Mesh;
  materials: THREE.Material[];
  lastSeenFrame: number;
}

function pseudoNoise(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * 1. FLIPBOOK TEXTURE A: 4x4 (16-frame) Divine Solar Fire & Sacred Burst Atlas.
 */
function createDivineFlameFlipbookTexture(): THREE.CanvasTexture {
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

    const baseR = 12 + Math.pow(t, 0.65) * 46;
    const alpha = Math.max(0, 1 - Math.pow(t, 1.5));

    if (alpha > 0.02) {
      // Soft radiant solar halo
      const halo = ctx.createRadialGradient(0, 0, baseR * 0.1, 0, 0, baseR * 1.15);
      halo.addColorStop(0, `rgba(255, 255, 240, ${alpha * 0.9})`);
      halo.addColorStop(0.35, `rgba(254, 240, 138, ${alpha * 0.72})`);
      halo.addColorStop(0.7, `rgba(244, 63, 94, ${alpha * 0.42})`);
      halo.addColorStop(1, 'rgba(225, 29, 72, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, baseR * 1.15, 0, Math.PI * 2);
      ctx.fill();

      // Jagged sacred flame tongues / solar crown rays
      const petals = 12;
      ctx.beginPath();
      for (let i = 0; i <= petals * 2; i++) {
        const a = (i / (petals * 2)) * Math.PI * 2 + t * 0.85;
        const isTip = i % 2 === 0;
        const jitter = 0.78 + 0.4 * pseudoNoise(frame * 19 + i);
        const r = baseR * (isTip ? 1.05 * jitter : 0.46 + 0.18 * t);
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();

      const flameGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, baseR);
      flameGrad.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
      flameGrad.addColorStop(0.45, `rgba(251, 191, 36, ${alpha * 0.88})`);
      flameGrad.addColorStop(0.85, `rgba(249, 115, 22, ${alpha * 0.5})`);
      flameGrad.addColorStop(1, 'rgba(225, 29, 72, 0)');
      ctx.fillStyle = flameGrad;
      ctx.fill();

      // Expanding cinder wisps
      for (let w = 0; w < 9; w++) {
        const wa = (w / 9) * Math.PI * 2 + frame * 0.42;
        const wr = baseR * (0.55 + 0.55 * t) * (0.8 + 0.35 * pseudoNoise(w * 7 + frame));
        const wx = Math.cos(wa) * wr;
        const wy = Math.sin(wa) * wr;
        const pr = Math.max(1.5, (5.5 - t * 3.5) * (0.7 + 0.4 * pseudoNoise(w + frame * 3)));
        ctx.fillStyle = `rgba(254, 240, 138, ${alpha * 0.8})`;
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
 * 2. FLIPBOOK TEXTURE B: 4x4 (16-frame) Feral Tigress Slash & Crimson Laceration Atlas.
 */
function createFeralSlashFlipbookTexture(): THREE.CanvasTexture {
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
    ctx.rotate(-0.42 + t * 0.3);

    const alpha = Math.max(0, Math.sin(Math.min(1, t * 1.1) * Math.PI) * 1.15);
    const reach = 18 + Math.pow(t, 0.55) * 42;

    if (alpha > 0.02) {
      // Glowing crimson impact core
      const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, reach * 0.85);
      glow.addColorStop(0, `rgba(255, 245, 245, ${alpha * 0.72})`);
      glow.addColorStop(0.45, `rgba(251, 113, 133, ${alpha * 0.48})`);
      glow.addColorStop(1, 'rgba(190, 18, 60, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, reach * 0.85, 0, Math.PI * 2);
      ctx.fill();

      // 3 curved razor claw arcs
      for (let c = -1; c <= 1; c++) {
        const offY = c * (12 + t * 4);
        const arcLen = reach * (c === 0 ? 1.08 : 0.86);
        const thickness = Math.max(1.5, (1 - Math.abs(c) * 0.22) * (9.5 - t * 6.5));

        ctx.beginPath();
        ctx.moveTo(-arcLen, offY + 12);
        ctx.quadraticCurveTo(0, offY - 14, arcLen, offY + 6);
        ctx.quadraticCurveTo(0, offY - 14 + thickness, -arcLen, offY + 12);
        ctx.closePath();

        const grad = ctx.createLinearGradient(-arcLen, 0, arcLen, 0);
        grad.addColorStop(0, 'rgba(225, 29, 72, 0)');
        grad.addColorStop(0.28, `rgba(251, 113, 133, ${alpha * 0.92})`);
        grad.addColorStop(0.55, `rgba(255, 250, 240, ${alpha})`);
        grad.addColorStop(0.82, `rgba(251, 191, 36, ${alpha * 0.88})`);
        grad.addColorStop(1, 'rgba(225, 29, 72, 0)');
        ctx.fillStyle = grad;
        ctx.fill();
      }

      // Cross-slash flare streaks
      for (let s = 0; s < 5; s++) {
        const sa = (s / 5) * Math.PI * 2 + t * 0.9;
        const sr = reach * (0.45 + 0.5 * pseudoNoise(frame * 13 + s));
        ctx.strokeStyle = `rgba(254, 240, 138, ${alpha * 0.8})`;
        ctx.lineWidth = 2.0 * (1 - t * 0.6);
        ctx.beginPath();
        ctx.moveTo(Math.cos(sa) * sr * 0.35, Math.sin(sa) * sr * 0.35);
        ctx.lineTo(Math.cos(sa) * sr, Math.sin(sa) * sr);
        ctx.stroke();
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
        vec3 col = tex.rgb * mix(uEdgeTint, uTint, smoothstep(0.25, 0.85, lum)) * 1.4;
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
 * Sweeping Scythe Arc Shader: renders blazing crescent blade sweep with outer sweet-spot highlight!
 */
function createScytheArcShaderMaterial(
  coreHex: number,
  edgeHex: number,
  spinSign: number
): THREE.ShaderMaterial {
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
        // vUv.x = 0..1 around arc, vUv.y = 0 (inner) .. 1 (outer razor edge)
        float dirU = uSpinSign > 0.0 ? vUv.x : (1.0 - vUv.x);

        // Moving sweep head from 0 -> 1.15
        float head = uProgress * 1.35;
        float trailMask = smoothstep(head - 0.85, head - 0.05, dirU) * (1.0 - smoothstep(head, head + 0.08, dirU));
        float sustainMask = (1.0 - smoothstep(0.45, 1.0, uProgress)) * smoothstep(0.0, 0.12, dirU) * (1.0 - smoothstep(0.88, 1.0, dirU));
        float arcMask = max(trailMask, sustainMask * 0.72);

        // Sweet-spot outer edge rim + secondary inner flame ribbon
        float outerEdge = smoothstep(0.58, 0.94, vUv.y) * (1.0 - smoothstep(0.95, 1.0, vUv.y));
        float innerRibbon = smoothstep(0.15, 0.45, vUv.y) * (1.0 - smoothstep(0.55, 0.75, vUv.y)) * 0.55;
        float streaks = 0.75 + 0.25 * sin(dirU * 26.0 - uProgress * 18.0 + vUv.y * 8.0);

        float intensity = arcMask * (outerEdge * 1.35 + innerRibbon) * streaks;
        float fade = 1.0 - smoothstep(0.55, 1.0, uProgress);
        float alpha = clamp(intensity * fade, 0.0, 1.0);
        if (alpha < 0.01) discard;

        vec3 col = mix(uEdgeColor, uCoreColor, smoothstep(0.55, 0.92, vUv.y) * 0.85 + 0.15);
        gl_FragColor = vec4(col * 1.6, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Celestial Judgment Cone Rune Shader (Paladina R): wide directional solar arc + blazing center critical beam!
 */
function createCelestialJudgmentShaderMaterial(coreHex: number, edgeHex: number): THREE.ShaderMaterial {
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
        // Center at bottom-center (0.5, 0.0) fanning upward (+vUv.y)
        vec2 p = vec2(vUv.x - 0.5, vUv.y);
        float r = length(p);
        if (r > 0.96 || vUv.y < 0.02) discard;

        // Forward dot product (y / r) matches kits.ts dot > 0.35 (cone) and dot > 0.85 (center crit)
        float dotFwd = p.y / max(0.001, r);
        float coneMask = smoothstep(0.32, 0.42, dotFwd);
        float centerLane = smoothstep(0.83, 0.93, dotFwd);

        float waveFront = smoothstep(uProgress * 0.95 - 0.22, uProgress * 0.95, r) * (1.0 - smoothstep(uProgress * 0.95, uProgress * 0.95 + 0.1, r));
        float rimArc = smoothstep(0.86, 0.93, r) * (1.0 - smoothstep(0.93, 0.97, r));
        float innerArc = smoothstep(0.45, 0.5, r) * (1.0 - smoothstep(0.5, 0.55, r)) * 0.65;
        float rays = 0.65 + 0.35 * sin(atan(p.x, p.y) * 22.0 - uProgress * 10.0);

        float fill = coneMask * (0.25 + centerLane * 0.85) * (1.0 - smoothstep(0.6, 0.96, r)) * rays;
        float intensity = fill + coneMask * (waveFront * 1.4 + rimArc * 1.1 + innerArc);
        float fade = (1.0 - smoothstep(0.52, 1.0, uProgress)) * smoothstep(0.0, 0.08, uProgress);

        float alpha = clamp(intensity * fade, 0.0, 1.0);
        if (alpha < 0.01) discard;

        vec3 col = mix(uEdgeColor, uCoreColor, clamp(centerLane * 0.65 + waveFront * 0.7, 0.0, 1.0));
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
 * Guardian Aegis Fresnel Dome Shader (Paladina W): divine golden runes + intensity scaling with stored damage!
 */
function createGuardianAegisShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCharge: { value: 0 },
      uCoreColor: { value: new THREE.Color(0xfef08a) },
      uEdgeColor: { value: new THREE.Color(0xf59e0b) },
      uHotColor: { value: new THREE.Color(0xf43f5e) },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uCharge;
      uniform vec3 uCoreColor;
      uniform vec3 uEdgeColor;
      uniform vec3 uHotColor;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      varying vec2 vUv;

      void main() {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(vViewPos);
        float fresnel = pow(1.0 - abs(dot(n, v)), 2.2);

        // Sacred diamond grid & ascending energy bands
        float band = 0.5 + 0.5 * sin(vUv.y * 26.0 - uTime * (4.5 + uCharge * 6.0));
        float lattice = abs(sin((vUv.x * 16.0 + vUv.y * 8.0) * 3.14159)) * abs(sin((vUv.x * 16.0 - vUv.y * 8.0) * 3.14159));
        float gridLine = smoothstep(0.65, 0.95, 1.0 - lattice) * 0.45;

        vec3 baseTint = mix(uEdgeColor, uHotColor, uCharge * 0.85);
        vec3 col = mix(baseTint, uCoreColor, fresnel * 0.7 + band * 0.25);

        float alpha = clamp(fresnel * (0.62 + uCharge * 0.35) + gridLine * 0.4 + band * 0.12, 0.08, 0.88);
        gl_FragColor = vec4(col * (1.15 + uCharge * 0.55), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Tigresa Roar / Pounce Sonic Shockwave Shader: radial jagged pressure wave + crimson ember ring.
 */
function createRoarShockwaveShaderMaterial(coreHex: number, edgeHex: number): THREE.ShaderMaterial {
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
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;
        float ang = atan(p.y, p.x);

        // Jagged sonic spikes around circumference
        float spikes = 0.045 * sin(ang * 14.0 + uProgress * 8.0) + 0.025 * cos(ang * 23.0 - uProgress * 12.0);
        float waveR = 0.22 + uProgress * 0.72 + spikes;
        float mainRing = exp(-pow((r - waveR) * 14.0, 2.0));
        float innerRing = exp(-pow((r - waveR * 0.62) * 16.0, 2.0)) * 0.65;

        // Pressure radial streaks
        float rays = pow(max(0.0, sin(ang * 18.0)), 6.0) * smoothstep(0.15, waveR, r) * (1.0 - smoothstep(waveR, waveR + 0.08, r));

        float fade = 1.0 - smoothstep(0.45, 1.0, uProgress);
        float alpha = clamp((mainRing * 1.15 + innerRing + rays * 0.65) * fade, 0.0, 1.0);
        if (alpha < 0.01) discard;

        vec3 col = mix(uEdgeColor, uCoreColor, clamp(mainRing * 0.8 + innerRing * 0.4, 0.0, 1.0));
        gl_FragColor = vec4(col * 1.5, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Procedural Boiling Sacred Fire Pool Shader (Paladina E `fire_trail` zones).
 */
function createFireTrailPoolShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(0xfef08a) },
      uMidColor: { value: new THREE.Color(0xf97316) },
      uEdgeColor: { value: new THREE.Color(0xe11d48) },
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
      uniform vec3 uMidColor;
      uniform vec3 uEdgeColor;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        float ang = atan(p.y, p.x);
        float swirl = vnoise(vec2(r * 4.0 - uTime * 2.4, ang * 2.2 + uTime * 1.6));
        float fire = vnoise(p * 3.8 + vec2(uTime * 1.3, -uTime * 1.9));
        float pattern = swirl * 0.55 + fire * 0.45;

        float rim = smoothstep(0.7, 0.92, r) * (1.0 - smoothstep(0.92, 1.0, r));
        float body = (1.0 - smoothstep(0.3, 0.98, r)) * (0.45 + pattern * 0.75);
        float alpha = clamp(body + rim * (0.6 + pattern * 0.5), 0.0, 0.92);

        vec3 col = mix(uEdgeColor, uMidColor, smoothstep(0.25, 0.65, pattern));
        col = mix(col, uCoreColor, smoothstep(0.65, 0.95, pattern) * (1.0 - r * 0.55));
        gl_FragColor = vec4(col * 1.35, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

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
        float edge = sin(vUv.y * 3.14159265);
        edge = pow(edge, 0.65);
        float lengthFade = smoothstep(0.0, 0.78, vUv.x);
        float headGlow = smoothstep(0.65, 1.0, vUv.x);
        float streak = 0.8 + 0.2 * sin(vUv.x * 24.0 + vUv.y * 10.0);

        vec3 col = mix(uTailColor, uHeadColor, clamp(vUv.x * 0.8 + headGlow * 0.5, 0.0, 1.0));
        float alpha = edge * lengthFade * uOpacity * uFade * streak;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col * (1.2 + headGlow * 0.55), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

// ==================== CUSTOM 3D MESH VFX GEOMETRIES ====================

/**
 * 3D Sweeping Scythe Crescent Mesh: lies horizontally with curved bevel blade flare.
 */
function createScytheCrescentGeometry(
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
    const curInner = THREE.MathUtils.lerp(outerR * 0.92, innerR, taper);
    const curOuter = outerR * (0.85 + 0.15 * taper);
    const bevelY = 0.24 * taper;

    const sx = Math.sin(angle);
    const cz = Math.cos(angle);

    // Inner edge (lower)
    positions.push(sx * curInner, 0, cz * curInner);
    uvs.push(u, 0);

    // Outer razor edge (elevated slightly for 3D scythe cant)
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

/**
 * 3D Triple-Claw Laceration Mesh: three parallel curved razor claw arcs in 3D space.
 */
function createClawArcGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const arcSpan = Math.PI * 0.74;
  const segments = 20;
  const clawOffsets = [-0.28, 0, 0.28];
  const clawRadii = [1.45, 1.72, 1.45];

  clawOffsets.forEach((yOff, clawIdx) => {
    const baseVert = (segments + 1) * 2 * clawIdx;
    const baseR = clawRadii[clawIdx];
    const width = clawIdx === 1 ? 0.34 : 0.24;

    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      const a = (u - 0.5) * arcSpan;
      const taper = Math.sin(u * Math.PI);
      const rIn = baseR - width * 0.5 * taper;
      const rOut = baseR + width * 0.5 * taper;

      const xIn = Math.sin(a) * rIn;
      const zIn = Math.cos(a) * rIn;
      const xOut = Math.sin(a) * rOut;
      const zOut = Math.cos(a) * rOut;

      positions.push(xIn, yOff, zIn);
      uvs.push(u, 0);
      positions.push(xOut, yOff + 0.08 * taper, zOut);
      uvs.push(u, 1);

      if (i < segments) {
        const idx0 = baseVert + i * 2;
        const idx1 = idx0 + 1;
        const idx2 = idx0 + 2;
        const idx3 = idx0 + 3;
        indices.push(idx0, idx1, idx2, idx1, idx3, idx2);
      }
    }
  });

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Curved Sanctuary Shield Plate Mesh (Paladina W orbiting plates).
 */
function createShieldPlateGeometry(): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(1.45, 1.32, 0.72, 10, 1, true, -0.35, 0.7);
}

// ==================== MAIN TAIGA VFX SYSTEM ====================

export class TaigaVfxSystem {
  private scene: THREE.Scene;
  private effects: TransientEffect[] = [];
  private ribbons = new Map<string, RibbonTrail>();
  private shieldRigs = new Map<string, GuardianShieldRig>();
  private fireTrailRigs = new Map<string, FireTrailRig>();
  private huntMarkRigs = new Map<string, HuntMarkRig>();
  private frameCounter = 0;

  // Shared Flipbook & Geometries
  private flameFlipbookTex: THREE.CanvasTexture;
  private clawFlipbookTex: THREE.CanvasTexture;
  private sharedPlaneGeo: THREE.PlaneGeometry;
  private sharedScytheGeo: THREE.BufferGeometry;
  private sharedClawGeo: THREE.BufferGeometry;
  private sharedDomeGeo: THREE.SphereGeometry;
  private sharedShieldPlateGeo: THREE.BufferGeometry;
  private sharedPillarGeo: THREE.CylinderGeometry;
  private sharedHaloRingGeo: THREE.RingGeometry;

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

    this.flameFlipbookTex = createDivineFlameFlipbookTexture();
    this.clawFlipbookTex = createFeralSlashFlipbookTexture();

    this.sharedPlaneGeo = new THREE.PlaneGeometry(1, 1);
    this.sharedScytheGeo = createScytheCrescentGeometry(1.75, 3.65, Math.PI * 1.48, 30);
    this.sharedClawGeo = createClawArcGeometry();
    this.sharedDomeGeo = new THREE.SphereGeometry(1, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55);
    this.sharedShieldPlateGeo = createShieldPlateGeometry();
    this.sharedPillarGeo = new THREE.CylinderGeometry(0.28, 0.85, 5.5, 16, 1, true);
    this.sharedHaloRingGeo = new THREE.RingGeometry(0.78, 1.0, 32);

    // Initialize GPU Particle System Pool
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
          float halo = (1.0 - smoothstep(0.15, 1.0, d)) * 0.6;
          float a = clamp((core + halo) * vAlpha, 0.0, 1.0);
          gl_FragColor = vec4(vColor * (1.2 + core * 0.7), a);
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

  // ==================== LOW-LEVEL SPAWNERS ====================

  private spawnParticleBurst(opts: {
    x: number;
    y: number;
    z: number;
    count: number;
    speedMin: number;
    speedMax: number;
    upBias: number;
    gravity?: number;
    drag?: number;
    bounce?: number;
    sizeMin: number;
    sizeMax: number;
    lifeMin: number;
    lifeMax: number;
    coreHex: number;
    tailHex: number;
    dirX?: number;
    dirZ?: number;
    coneSpread?: number;
  }): void {
    const baseAngle =
      opts.dirX !== undefined && opts.dirZ !== undefined ? Math.atan2(opts.dirZ, opts.dirX) : 0;
    const spread = opts.coneSpread ?? Math.PI * 2;

    for (let i = 0; i < opts.count; i++) {
      if (this.activeParticles.length >= this.maxParticles) break;
      const angle =
        opts.dirX !== undefined
          ? baseAngle + (Math.random() - 0.5) * spread
          : Math.random() * Math.PI * 2;
      const spd = opts.speedMin + Math.random() * (opts.speedMax - opts.speedMin);
      const maxLife = opts.lifeMin + Math.random() * (opts.lifeMax - opts.lifeMin);

      this.activeParticles.push({
        x: opts.x + (Math.random() - 0.5) * 0.35,
        y: opts.y + Math.random() * 0.25,
        z: opts.z + (Math.random() - 0.5) * 0.35,
        vx: Math.cos(angle) * spd,
        vy: opts.upBias + Math.random() * spd * 0.55,
        vz: Math.sin(angle) * spd,
        gravity: opts.gravity ?? 14,
        drag: opts.drag ?? 2.2,
        bounce: opts.bounce ?? 0.32,
        life: maxLife,
        maxLife,
        size: opts.sizeMin + Math.random() * (opts.sizeMax - opts.sizeMin),
        colorCore: new THREE.Color(opts.coreHex),
        colorTail: new THREE.Color(opts.tailHex),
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
    opacity = 0.95
  ): void {
    const mat = createFlipbookShaderMaterial(atlas, tintHex, edgeHex, opacity);
    const mesh = new THREE.Mesh(this.sharedPlaneGeo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(scale, scale, 1);
    mesh.renderOrder = 30;
    this.scene.add(mesh);

    this.effects.push({
      life: duration,
      maxLife: duration,
      mesh,
      billboard: true,
      update: (_dt, p) => {
        mat.uniforms.uProgress.value = p;
        const s = scale * (0.82 + p * 0.38);
        mesh.scale.set(s, s, 1);
      },
      dispose: () => {
        this.scene.remove(mesh);
        mat.dispose();
      },
    });
  }

  private spawnRoarShockwave(
    x: number,
    y: number,
    z: number,
    diameter: number,
    coreHex: number,
    edgeHex: number,
    duration: number
  ): void {
    const mat = createRoarShockwaveShaderMaterial(coreHex, edgeHex);
    const mesh = new THREE.Mesh(this.sharedPlaneGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.scale.set(diameter, diameter, 1);
    mesh.renderOrder = 25;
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

  private spawnScytheArcMesh(
    x: number,
    y: number,
    z: number,
    facing: number,
    spinSign: number,
    scale: number,
    coreHex: number,
    edgeHex: number,
    duration: number
  ): void {
    const mat = createScytheArcShaderMaterial(coreHex, edgeHex, spinSign);
    const mesh = new THREE.Mesh(this.sharedScytheGeo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = facing;
    mesh.scale.set(scale, scale, scale);
    mesh.renderOrder = 28;
    this.scene.add(mesh);

    this.effects.push({
      life: duration,
      maxLife: duration,
      mesh,
      update: (dt, p) => {
        mat.uniforms.uProgress.value = p;
        mesh.rotation.y += spinSign * dt * 4.2;
      },
      dispose: () => {
        this.scene.remove(mesh);
        mat.dispose();
      },
    });
  }

  private spawnClawCrescent(
    x: number,
    y: number,
    z: number,
    yaw: number,
    rollTilt: number,
    scale: number,
    coreHex: number,
    edgeHex: number,
    duration: number
  ): void {
    const mat = createScytheArcShaderMaterial(coreHex, edgeHex, rollTilt >= 0 ? 1 : -1);
    const mesh = new THREE.Mesh(this.sharedClawGeo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(0.14, yaw, rollTilt);
    mesh.scale.set(scale, scale, scale);
    mesh.renderOrder = 29;
    this.scene.add(mesh);

    this.effects.push({
      life: duration,
      maxLife: duration,
      mesh,
      update: (_dt, p) => {
        mat.uniforms.uProgress.value = p;
        const s = scale * (0.88 + p * 0.34);
        mesh.scale.set(s, s, s);
      },
      dispose: () => {
        this.scene.remove(mesh);
        mat.dispose();
      },
    });
  }

  private spawnShockDome(
    x: number,
    z: number,
    maxRadius: number,
    coreHex: number,
    edgeHex: number,
    duration: number
  ): void {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uProgress: { value: 0 },
        uCoreColor: { value: new THREE.Color(coreHex) },
        uEdgeColor: { value: new THREE.Color(edgeHex) },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vNormal = normalize(normalMatrix * normal);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mv.xyz;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uProgress;
        uniform vec3 uCoreColor;
        uniform vec3 uEdgeColor;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        varying vec2 vUv;
        void main() {
          float fresnel = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPos))), 2.1);
          float band = smoothstep(0.1, 0.5, sin(vUv.y * 18.0 - uProgress * 12.0));
          float fade = 1.0 - smoothstep(0.35, 1.0, uProgress);
          float alpha = clamp((fresnel * 0.9 + band * 0.25) * fade, 0.0, 1.0);
          if (alpha < 0.01) discard;
          vec3 col = mix(uEdgeColor, uCoreColor, fresnel * 0.7 + (1.0 - uProgress) * 0.3);
          gl_FragColor = vec4(col * 1.45, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    const dome = new THREE.Mesh(this.sharedDomeGeo, mat);
    dome.position.set(x, 0.04, z);
    dome.scale.set(0.4, 0.3, 0.4);
    dome.renderOrder = 27;
    this.scene.add(dome);

    this.effects.push({
      life: duration,
      maxLife: duration,
      mesh: dome,
      update: (_dt, p) => {
        mat.uniforms.uProgress.value = p;
        const r = maxRadius * Math.pow(p, 0.45);
        dome.scale.set(r, r * 0.68, r);
      },
      dispose: () => {
        this.scene.remove(dome);
        mat.dispose();
      },
    });
  }

  private spawnInstantRibbon(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    arcLift: number,
    width: number,
    headHex: number,
    tailHex: number,
    duration: number
  ): void {
    const segs = 14;
    const positions = new Float32Array((segs + 1) * 2 * 3);
    const uvs = new Float32Array((segs + 1) * 2 * 2);
    const indices: number[] = [];

    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz) || 1;
    const sx = (-dz / len) * (width * 0.5);
    const sz = (dx / len) * (width * 0.5);

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const px = THREE.MathUtils.lerp(x0, x1, t);
      const pz = THREE.MathUtils.lerp(z0, z1, t);
      const py = THREE.MathUtils.lerp(y0, y1, t) + Math.sin(t * Math.PI) * arcLift;
      const wScale = 0.25 + 0.75 * Math.sin(t * Math.PI);

      const vi = i * 6;
      positions[vi] = px - sx * wScale;
      positions[vi + 1] = py;
      positions[vi + 2] = pz - sz * wScale;
      positions[vi + 3] = px + sx * wScale;
      positions[vi + 4] = py;
      positions[vi + 5] = pz + sz * wScale;

      const ui = i * 4;
      uvs[ui] = t;
      uvs[ui + 1] = 0;
      uvs[ui + 2] = t;
      uvs[ui + 3] = 1;

      if (i < segs) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);

    const mat = createRibbonShaderMaterial(headHex, tailHex, 0.92);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 28;
    this.scene.add(mesh);

    this.effects.push({
      life: duration,
      maxLife: duration,
      mesh,
      update: (_dt, p) => {
        mat.uniforms.uFade.value = 1 - Math.pow(p, 1.35);
      },
      dispose: () => {
        this.scene.remove(mesh);
        geo.dispose();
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
    opacity = 0.85
  ): void {
    let trail = this.ribbons.get(key);
    if (!trail) {
      const geo = new THREE.BufferGeometry();
      const maxVerts = maxPoints * 2;
      const posArr = new Float32Array(maxVerts * 3);
      const uvArr = new Float32Array(maxVerts * 2);
      const indices: number[] = [];
      for (let i = 0; i < maxPoints - 1; i++) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
      geo.setIndex(indices);
      geo.setDrawRange(0, 0);

      const mat = createRibbonShaderMaterial(headHex, tailHex, opacity);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 26;
      this.scene.add(mesh);

      trail = {
        key,
        active: true,
        fadeLife: 0.32,
        maxFadeLife: 0.32,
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
    trail.material.uniforms.uHeadColor.value.setHex(headHex);
    trail.material.uniforms.uTailColor.value.setHex(tailHex);
    trail.material.uniforms.uFade.value = 1.0;

    const pts = trail.points;
    let shouldPush = pts.length === 0;
    if (!shouldPush) {
      const last = pts[pts.length - 1];
      const dx = x - last.x;
      const dy = y - last.y;
      const dz = z - last.z;
      shouldPush = dx * dx + dy * dy + dz * dz > 0.04;
    }
    if (shouldPush) {
      pts.push(new THREE.Vector3(x, y, z));
      if (pts.length > trail.maxPoints) pts.shift();
      this.rebuildRibbonGeometry(trail);
    }
  }

  private rebuildRibbonGeometry(trail: RibbonTrail): void {
    const pts = trail.points;
    if (pts.length < 2) {
      trail.geometry.setDrawRange(0, 0);
      return;
    }

    const posAttr = trail.geometry.getAttribute('position') as THREE.BufferAttribute;
    const uvAttr = trail.geometry.getAttribute('uv') as THREE.BufferAttribute;
    const posArr = posAttr.array as Float32Array;
    const uvArr = uvAttr.array as Float32Array;

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      const prev = pts[Math.max(0, i - 1)];
      _tangent.subVectors(next, prev);
      if (_tangent.lengthSq() < 0.0001) _tangent.set(0, 0, 1);
      _tangent.normalize();
      _side.crossVectors(_tangent, _up).normalize();

      const t = i / (pts.length - 1);
      const halfW = trail.width * 0.5 * (0.2 + 0.8 * t);

      const vi = i * 6;
      posArr[vi] = p.x - _side.x * halfW;
      posArr[vi + 1] = p.y;
      posArr[vi + 2] = p.z - _side.z * halfW;
      posArr[vi + 3] = p.x + _side.x * halfW;
      posArr[vi + 4] = p.y;
      posArr[vi + 5] = p.z + _side.z * halfW;

      const ui = i * 4;
      uvArr[ui] = t;
      uvArr[ui + 1] = 0;
      uvArr[ui + 2] = t;
      uvArr[ui + 3] = 1;
    }

    posAttr.needsUpdate = true;
    uvAttr.needsUpdate = true;
    trail.geometry.setDrawRange(0, (pts.length - 1) * 6);
  }

  // ==================== PALADINA (FORMA HUMANA) VFX ====================

  /**
   * Q1 / Q2 — Corte Incandescente (Sweeping Scythe Crescent + Sweet-Spot Rim + Flame Flipbook + Sparks).
   */
  public emitHumanQ(x: number, z: number, facing: number, isSecond: boolean): void {
    const coreHex = isSecond ? 0xfef9c3 : 0xfef08a;
    const edgeHex = isSecond ? 0xf59e0b : 0xf43f5e;
    const spinSign = isSecond ? -1 : 1;

    // 1. 3D Curved Sweeping Scythe Mesh + Sweet-Spot Ring Shader
    this.spawnScytheArcMesh(x, 0.92, z, facing, spinSign, 1.04, coreHex, edgeHex, 0.34);
    this.spawnRoarShockwave(x, 0.11, z, 7.5, coreHex, edgeHex, 0.36);

    // 2. Flipbook Fire Burst in front of Taiga
    const fx = x + Math.sin(facing) * 2.2;
    const fz = z + Math.cos(facing) * 2.2;
    this.spawnFlipbook(
      this.flameFlipbookTex,
      fx,
      1.1,
      fz,
      isSecond ? 3.4 : 2.8,
      coreHex,
      edgeHex,
      0.38
    );

    // 3. Swirling Incandescent Ember Ring Particles
    this.spawnParticleBurst({
      x,
      y: 0.95,
      z,
      count: isSecond ? 34 : 24,
      speedMin: 4.5,
      speedMax: 10.5,
      upBias: 3.2,
      sizeMin: 0.34,
      sizeMax: 0.78,
      lifeMin: 0.32,
      lifeMax: 0.64,
      coreHex,
      tailHex: edgeHex,
      dirX: Math.sin(facing),
      dirZ: Math.cos(facing),
      coneSpread: Math.PI * 1.45,
    });
  }

  /**
   * W — Bênção da Guardiã (Persistent Fresnel Barrier Dome + Orbiting Sanctuary Plates).
   */
  public syncHumanWShield(
    champId: string,
    active: boolean,
    x: number,
    z: number,
    storedEnergy: number,
    dt: number
  ): void {
    let rig = this.shieldRigs.get(champId);
    if (!active) {
      if (rig) {
        this.destroyShieldRig(rig);
        this.shieldRigs.delete(champId);
      }
      return;
    }

    const charge = THREE.MathUtils.clamp(storedEnergy / 180, 0, 1);

    if (!rig) {
      const group = new THREE.Group();
      const domeMat = createGuardianAegisShaderMaterial();
      const dome = new THREE.Mesh(this.sharedDomeGeo, domeMat);
      dome.scale.set(1.55, 1.95, 1.55);
      dome.position.y = 0.08;
      dome.renderOrder = 26;

      const ringMat = createRoarShockwaveShaderMaterial(0xfef08a, 0xf59e0b);
      ringMat.uniforms.uProgress.value = 0.35;
      const ringOuter = new THREE.Mesh(this.sharedPlaneGeo, ringMat);
      ringOuter.rotation.x = -Math.PI / 2;
      ringOuter.position.y = 0.1;
      ringOuter.scale.set(3.4, 3.4, 1);
      ringOuter.renderOrder = 22;

      const plateMat = new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.58,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });

      const plates: THREE.Mesh[] = [];
      for (let i = 0; i < 3; i++) {
        const plate = new THREE.Mesh(this.sharedShieldPlateGeo, plateMat);
        plate.position.y = 1.05;
        plate.rotation.y = (i / 3) * Math.PI * 2;
        plate.renderOrder = 27;
        plates.push(plate);
        group.add(plate);
      }

      group.add(dome, ringOuter);
      this.scene.add(group);

      rig = {
        group,
        dome,
        ringOuter,
        plates,
        materials: [domeMat, ringMat, plateMat],
        moteTimer: 0,
        lastSeenFrame: this.frameCounter,
      };
      this.shieldRigs.set(champId, rig);
    }

    rig.lastSeenFrame = this.frameCounter;
    rig.group.position.set(x, 0, z);

    const domeMat = rig.materials[0] as THREE.ShaderMaterial;
    domeMat.uniforms.uTime.value += dt;
    domeMat.uniforms.uCharge.value = charge;

    const ringMat = rig.materials[1] as THREE.ShaderMaterial;
    ringMat.uniforms.uProgress.value = (this.frameCounter * 0.022) % 0.72;

    const plateMat = rig.materials[2] as THREE.MeshBasicMaterial;
    plateMat.color.setHex(charge > 0.5 ? 0xfb7185 : 0xfbbf24);
    plateMat.opacity = 0.48 + charge * 0.36;

    const spinSpeed = 2.1 + charge * 3.8;
    for (let i = 0; i < rig.plates.length; i++) {
      rig.plates[i].rotation.y += dt * spinSpeed;
    }

    rig.moteTimer -= dt;
    if (rig.moteTimer <= 0) {
      rig.moteTimer = 0.14 - charge * 0.06;
      this.spawnParticleBurst({
        x,
        y: 0.35,
        z,
        count: 2 + Math.round(charge * 3),
        speedMin: 1.0,
        speedMax: 2.5,
        upBias: 3.2 + charge * 2.2,
        gravity: 2,
        sizeMin: 0.25,
        sizeMax: 0.52,
        lifeMin: 0.32,
        lifeMax: 0.58,
        coreHex: 0xfef08a,
        tailHex: charge > 0.4 ? 0xf43f5e : 0xf59e0b,
      });
    }
  }

  /**
   * W2 — Detonação da Guardiã (Shattering Golden-Crimson Solar Nova).
   */
  public emitHumanWDetonate(x: number, z: number, radius: number, storedEnergy: number): void {
    const charge = THREE.MathUtils.clamp(storedEnergy / 180, 0, 1);
    const edgeHex = charge > 0.45 ? 0xe11d48 : 0xf59e0b;

    this.spawnRoarShockwave(x, 0.12, z, radius * 2.2, 0xfef9c3, edgeHex, 0.52);
    this.spawnShockDome(x, z, radius * (0.95 + charge * 0.25), 0xfef08a, edgeHex, 0.44);
    this.spawnFlipbook(
      this.flameFlipbookTex,
      x,
      1.2,
      z,
      radius * (1.2 + charge * 0.3),
      0xfef9c3,
      edgeHex,
      0.48
    );

    this.spawnParticleBurst({
      x,
      y: 0.85,
      z,
      count: 34 + Math.round(charge * 28),
      speedMin: 5.0,
      speedMax: 12.0 + charge * 4.0,
      upBias: 4.5,
      sizeMin: 0.36,
      sizeMax: 0.85,
      lifeMin: 0.34,
      lifeMax: 0.72,
      coreHex: 0xfef9c3,
      tailHex: edgeHex,
    });
  }

  /**
   * E — Investida Flamejante (Continuous Dual Scythe Trail Ribbons + Sparks during Dash).
   */
  public syncHumanEDash(
    champId: string,
    active: boolean,
    x: number,
    z: number,
    dirX: number,
    dirZ: number,
    dt: number
  ): void {
    if (!active) return;

    const sideX = -dirZ;
    const sideZ = dirX;
    // Upper scythe-blade glowing ribbon + lower fiery ground wake ribbon
    this.pushTrailPoint(
      `taiga_e_blade_${champId}`,
      x + sideX * 0.45,
      1.05,
      z + sideZ * 0.45,
      0.85,
      16,
      0xfef08a,
      0xf43f5e,
      0.92
    );
    this.pushTrailPoint(
      `taiga_e_ground_${champId}`,
      x,
      0.16,
      z,
      1.55,
      18,
      0xfb923c,
      0xe11d48,
      0.78
    );

    if (Math.random() < dt * 32) {
      this.spawnParticleBurst({
        x,
        y: 0.45,
        z,
        count: 4,
        speedMin: 2.5,
        speedMax: 6.5,
        upBias: 3.0,
        sizeMin: 0.3,
        sizeMax: 0.65,
        lifeMin: 0.28,
        lifeMax: 0.56,
        coreHex: 0xfef08a,
        tailHex: 0xf97316,
      });
    }
  }

  /**
   * Syncs boiling procedural GLSL fire-pool shaders & embers over Taiga E `fire_trail` zones.
   */
  public syncFireTrailZone(id: string, x: number, z: number, radius: number, dt: number): void {
    let rig = this.fireTrailRigs.get(id);
    if (!rig) {
      const group = new THREE.Group();
      const mat = createFireTrailPoolShaderMaterial();
      const disc = new THREE.Mesh(this.sharedPlaneGeo, mat);
      disc.rotation.x = -Math.PI / 2;
      disc.position.y = 0.08;
      disc.scale.set(radius * 2.25, radius * 2.25, 1);
      disc.renderOrder = 19;
      group.add(disc);
      group.position.set(x, 0, z);
      this.scene.add(group);

      rig = {
        group,
        disc,
        material: mat,
        emberTimer: Math.random() * 0.14,
        lastSeenFrame: this.frameCounter,
      };
      this.fireTrailRigs.set(id, rig);
    }

    rig.lastSeenFrame = this.frameCounter;
    rig.group.position.set(x, 0, z);
    rig.material.uniforms.uTime.value += dt;

    rig.emberTimer -= dt;
    if (rig.emberTimer <= 0) {
      rig.emberTimer = 0.18;
      this.spawnParticleBurst({
        x,
        y: 0.2,
        z,
        count: 2,
        speedMin: 0.6,
        speedMax: 1.8,
        upBias: 3.4,
        gravity: -1.5,
        sizeMin: 0.28,
        sizeMax: 0.56,
        lifeMin: 0.35,
        lifeMax: 0.62,
        coreHex: 0xfef08a,
        tailHex: 0xf97316,
      });
    }
  }

  /**
   * R — Julgamento Celestial (Directional Cone Rune + Descending Solar Pillar + Center Beam).
   */
  public emitHumanRJudgment(x: number, z: number, dirX: number, dirZ: number): void {
    const facing = Math.atan2(dirX, dirZ);
    const impactX = x + dirX * 3.1;
    const impactZ = z + dirZ * 3.1;

    // 1. Custom GLSL Directional Cone Ground Rune (highlights wide cleave + critical center beam!)
    const runeMat = createCelestialJudgmentShaderMaterial(0xfef9c3, 0xe11d48);
    const rune = new THREE.Mesh(this.sharedPlaneGeo, runeMat);
    rune.rotation.order = 'YXZ';
    rune.rotation.y = facing + Math.PI;
    rune.rotation.x = -Math.PI / 2;
    rune.position.set(x + dirX * 3.2, 0.12, z + dirZ * 3.2);
    rune.scale.set(9.2, 6.6, 1);
    rune.renderOrder = 25;
    this.scene.add(rune);

    this.effects.push({
      life: 0.72,
      maxLife: 0.72,
      mesh: rune,
      update: (_dt, p) => {
        runeMat.uniforms.uProgress.value = p;
      },
      dispose: () => {
        this.scene.remove(rune);
        runeMat.dispose();
      },
    });

    // 2. Descending 3D Celestial Beam Pillar slamming down on the center target zone
    const pillarMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const pillar = new THREE.Mesh(this.sharedPillarGeo, pillarMat);
    pillar.position.set(impactX, 3.0, impactZ);
    pillar.scale.set(1.5, 1.35, 1.5);
    pillar.renderOrder = 29;
    this.scene.add(pillar);

    this.effects.push({
      life: 0.56,
      maxLife: 0.56,
      mesh: pillar,
      update: (_dt, p) => {
        const s = 1.65 - p * 0.8;
        pillar.scale.set(s, 1.4, s);
        pillar.position.y = 3.0 - Math.min(1, p * 2.5) * 0.65;
        pillarMat.opacity = (1 - Math.pow(p, 1.5)) * 0.92;
      },
      dispose: () => {
        this.scene.remove(pillar);
        pillarMat.dispose();
      },
    });

    // 3. Sweeping Scythe Cleave + Shock Dome + Twin Flipbooks + Center Execution Ribbon
    this.spawnScytheArcMesh(x, 1.05, z, facing, 1, 1.48, 0xfef9c3, 0xe11d48, 0.44);
    this.spawnShockDome(impactX, impactZ, 4.2, 0xfef08a, 0xe11d48, 0.52);
    this.spawnInstantRibbon(x, 1.15, z, x + dirX * 6.3, 0.95, z + dirZ * 6.3, 0.4, 1.15, 0xfef9c3, 0xe11d48, 0.48);
    this.spawnFlipbook(this.flameFlipbookTex, impactX, 1.4, impactZ, 5.2, 0xfef9c3, 0xe11d48, 0.54);

    // 4. Massive Radiant Ember & Crimson Shock Particle Storm
    this.spawnParticleBurst({
      x: impactX,
      y: 0.95,
      z: impactZ,
      count: 64,
      speedMin: 5.5,
      speedMax: 15.0,
      upBias: 6.2,
      sizeMin: 0.4,
      sizeMax: 0.95,
      lifeMin: 0.42,
      lifeMax: 0.85,
      coreHex: 0xfef9c3,
      tailHex: 0xe11d48,
      dirX,
      dirZ,
      coneSpread: Math.PI * 0.95,
    });
  }

  // ==================== PASSIVA — TRANSFORMAÇÃO EM TIGRESA DIVINA ====================

  public emitTransformToTiger(x: number, z: number): void {
    this.spawnRoarShockwave(x, 0.14, z, 8.6, 0xfef9c3, 0xfb7185, 0.82);
    this.spawnShockDome(x, z, 4.4, 0xfef08a, 0xe11d48, 0.68);
    this.spawnFlipbook(this.flameFlipbookTex, x, 1.5, z, 5.4, 0xfef9c3, 0xfb7185, 0.65);
    this.spawnFlipbook(this.clawFlipbookTex, x, 1.4, z, 4.2, 0xfef08a, 0xe11d48, 0.55);

    // Ascending Divine Tiger Pillar
    const pillarMat = new THREE.MeshBasicMaterial({
      color: 0xfb7185,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const pillar = new THREE.Mesh(this.sharedPillarGeo, pillarMat);
    pillar.position.set(x, 2.7, z);
    pillar.scale.set(1.85, 1.35, 1.85);
    pillar.renderOrder = 30;
    this.scene.add(pillar);

    this.effects.push({
      life: 0.72,
      maxLife: 0.72,
      mesh: pillar,
      update: (_dt, p) => {
        const w = 1.85 * (1 - p * 0.65);
        pillar.scale.set(w, 1.35 + p * 0.6, w);
        pillarMat.opacity = (1 - Math.pow(p, 1.4)) * 0.88;
      },
      dispose: () => {
        this.scene.remove(pillar);
        pillarMat.dispose();
      },
    });

    this.spawnParticleBurst({
      x,
      y: 0.7,
      z,
      count: 72,
      speedMin: 4.5,
      speedMax: 13.0,
      upBias: 7.5,
      gravity: 10,
      sizeMin: 0.38,
      sizeMax: 0.92,
      lifeMin: 0.45,
      lifeMax: 0.92,
      coreHex: 0xfef9c3,
      tailHex: 0xe11d48,
    });
  }

  // ==================== TIGRESA DIVINA (FORMA DE TIGRE) VFX ====================

  /**
   * Tigresa Q — Garras da Predadora (Rapid Cross-Claw Double Swipe).
   */
  public emitTigerQ(x: number, z: number, facing: number): void {
    const dirX = Math.sin(facing);
    const dirZ = Math.cos(facing);
    const fx = x + dirX * 1.4;
    const fz = z + dirZ * 1.4;

    // Twin opposing 3D triple-claw slashes forming an X
    this.spawnClawCrescent(fx, 1.05, fz, facing, 0.48, 1.38, 0xfef08a, 0xfb7185, 0.3);
    this.spawnClawCrescent(fx, 1.15, fz, facing, -0.48, 1.38, 0xfef9c3, 0xe11d48, 0.32);

    this.spawnFlipbook(this.clawFlipbookTex, fx, 1.15, fz, 3.8, 0xfef9c3, 0xfb7185, 0.36);
    this.spawnRoarShockwave(fx, 0.11, fz, 5.6, 0xfef08a, 0xf43f5e, 0.35);

    this.spawnParticleBurst({
      x: fx,
      y: 1.0,
      z: fz,
      count: 34,
      speedMin: 4.5,
      speedMax: 11.0,
      upBias: 3.5,
      sizeMin: 0.34,
      sizeMax: 0.78,
      lifeMin: 0.28,
      lifeMax: 0.58,
      coreHex: 0xfef9c3,
      tailHex: 0xf43f5e,
      dirX,
      dirZ,
      coneSpread: Math.PI * 1.15,
    });
  }

  /**
   * Tigresa W — Rugido da Divindade (Crimson-Gold Sonic Roar Shockwave + Dome + Pressure Ribbons).
   */
  public emitTigerWRoar(x: number, z: number): void {
    this.spawnRoarShockwave(x, 0.13, z, 8.8, 0xfef9c3, 0xf43f5e, 0.54);
    this.spawnShockDome(x, z, 4.35, 0xfef08a, 0xe11d48, 0.45);
    this.spawnFlipbook(this.flameFlipbookTex, x, 1.25, z, 4.2, 0xfef08a, 0xf43f5e, 0.45);

    // 6 radial sonic fang ribbons bursting outward
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.2;
      this.spawnInstantRibbon(
        x + Math.cos(a) * 0.6,
        0.9,
        z + Math.sin(a) * 0.6,
        x + Math.cos(a) * 4.3,
        0.7,
        z + Math.sin(a) * 4.3,
        0.35,
        0.48,
        0xfef08a,
        0xe11d48,
        0.36
      );
    }

    this.spawnParticleBurst({
      x,
      y: 0.9,
      z,
      count: 46,
      speedMin: 6.0,
      speedMax: 13.5,
      upBias: 3.8,
      sizeMin: 0.35,
      sizeMax: 0.82,
      lifeMin: 0.32,
      lifeMax: 0.66,
      coreHex: 0xfef08a,
      tailHex: 0xf43f5e,
    });
  }

  /**
   * Tigresa E — Salto do Caçador (Parabolic Leap Ribbon + Pounce Impact Slam).
   */
  public emitTigerELeap(fromX: number, fromZ: number, toX: number, toZ: number, hitMarked: boolean): void {
    const dx = toX - fromX;
    const dz = toZ - fromZ;
    const len = Math.hypot(dx, dz) || 1;
    const yaw = Math.atan2(dx / len, dz / len);

    // Takeoff dust & roar ring
    this.spawnRoarShockwave(fromX, 0.1, fromZ, 3.0, 0xfdba74, 0xf97316, 0.35);

    // High-arching golden-crimson pounce ribbon
    this.spawnInstantRibbon(
      fromX,
      0.85,
      fromZ,
      toX,
      0.85,
      toZ,
      Math.min(2.2, len * 0.32),
      1.15,
      0xfef08a,
      hitMarked ? 0xe11d48 : 0xf97316,
      0.46
    );

    // Pounce Landing Shockwave + Dual Claw + Flipbook
    const impactCore = hitMarked ? 0xfef9c3 : 0xfef08a;
    const impactEdge = hitMarked ? 0xe11d48 : 0xf97316;
    this.spawnRoarShockwave(toX, 0.12, toZ, 6.4, impactCore, impactEdge, 0.48);
    this.spawnClawCrescent(toX, 0.95, toZ, yaw, 0.35, 1.35, impactCore, impactEdge, 0.32);
    this.spawnFlipbook(this.clawFlipbookTex, toX, 1.15, toZ, hitMarked ? 4.2 : 3.3, impactCore, impactEdge, 0.4);

    this.spawnParticleBurst({
      x: toX,
      y: 0.75,
      z: toZ,
      count: hitMarked ? 44 : 28,
      speedMin: 4.5,
      speedMax: 11.5,
      upBias: 4.2,
      sizeMin: 0.34,
      sizeMax: 0.82,
      lifeMin: 0.32,
      lifeMax: 0.65,
      coreHex: impactCore,
      tailHex: impactEdge,
    });
  }

  /**
   * Tigresa R — Execução do Predador: continuous pursuit ribbon + each rapid slash + final lethal bite!
   */
  public syncTigerRExec(
    champId: string,
    active: boolean,
    x: number,
    z: number,
    targetX: number,
    targetZ: number
  ): void {
    if (!active) return;

    this.pushTrailPoint(`taiga_r_exec_${champId}`, x, 1.0, z, 0.95, 18, 0xfef08a, 0xbe123c, 0.9);
    // Subtle target tether spark
    if (Math.random() < 0.45) {
      this.spawnParticleBurst({
        x: targetX,
        y: 0.9,
        z: targetZ,
        count: 2,
        speedMin: 2.0,
        speedMax: 5.5,
        upBias: 2.8,
        sizeMin: 0.28,
        sizeMax: 0.58,
        lifeMin: 0.22,
        lifeMax: 0.42,
        coreHex: 0xfef08a,
        tailHex: 0xbe123c,
      });
    }
  }

  public emitTigerRExecSlash(x: number, z: number, hitIndex: number): void {
    const yaw = hitIndex * 2.1 + Math.random() * 0.4;
    const tilt = hitIndex % 2 === 0 ? 0.62 : -0.62;
    this.spawnClawCrescent(x, 1.15, z, yaw, tilt, 1.32, 0xfef9c3, 0xbe123c, 0.26);
    this.spawnFlipbook(this.clawFlipbookTex, x, 1.15, z, 2.9, 0xfef08a, 0xe11d48, 0.28);
    this.spawnRoarShockwave(x, 0.12, z, 4.0, 0xfb7185, 0xbe123c, 0.28);

    this.spawnParticleBurst({
      x,
      y: 1.0,
      z,
      count: 20,
      speedMin: 4.5,
      speedMax: 9.5,
      upBias: 3.5,
      sizeMin: 0.3,
      sizeMax: 0.68,
      lifeMin: 0.24,
      lifeMax: 0.48,
      coreHex: 0xfef08a,
      tailHex: 0xbe123c,
    });
  }

  public emitTigerRExecBite(
    targetX: number,
    targetZ: number,
    casterX: number,
    casterZ: number,
    executed: boolean
  ): void {
    // Devastating Crimson Fang Snap (opposing upper & lower 3D claw arcs) + Explosion
    const yaw = Math.atan2(targetX - casterX, targetZ - casterZ);
    this.spawnClawCrescent(targetX, 1.35, targetZ, yaw, 0.72, 1.65, 0xfef9c3, 0xbe123c, 0.42);
    this.spawnClawCrescent(targetX, 0.85, targetZ, yaw + Math.PI, -0.72, 1.65, 0xfef9c3, 0xe11d48, 0.42);
    this.spawnRoarShockwave(targetX, 0.14, targetZ, executed ? 7.8 : 5.8, 0xfef9c3, 0xbe123c, 0.56);
    this.spawnShockDome(targetX, targetZ, executed ? 3.8 : 2.8, 0xfef08a, 0xbe123c, 0.44);
    this.spawnFlipbook(this.clawFlipbookTex, targetX, 1.25, targetZ, executed ? 4.8 : 3.8, 0xfef9c3, 0xbe123c, 0.46);
    this.spawnFlipbook(this.flameFlipbookTex, targetX, 1.25, targetZ, executed ? 4.4 : 3.4, 0xfef08a, 0xe11d48, 0.48);

    this.spawnParticleBurst({
      x: targetX,
      y: 1.0,
      z: targetZ,
      count: executed ? 58 : 38,
      speedMin: 5.5,
      speedMax: 14.0,
      upBias: 5.2,
      sizeMin: 0.38,
      sizeMax: 0.9,
      lifeMin: 0.36,
      lifeMax: 0.76,
      coreHex: 0xfef9c3,
      tailHex: 0xbe123c,
    });

    // If executed: emerald-gold vitality siphon ribbon flowing back into Taiga
    if (executed) {
      this.spawnInstantRibbon(targetX, 1.0, targetZ, casterX, 1.1, casterZ, 1.35, 0.72, 0x86efac, 0x16a34a, 0.55);
      this.spawnParticleBurst({
        x: casterX,
        y: 1.1,
        z: casterZ,
        count: 24,
        speedMin: 1.5,
        speedMax: 4.5,
        upBias: 5.5,
        gravity: 2,
        sizeMin: 0.32,
        sizeMax: 0.66,
        lifeMin: 0.38,
        lifeMax: 0.7,
        coreHex: 0xbbf7d0,
        tailHex: 0x22c55e,
      });
    }
  }

  // ==================== ATAQUES BÁSICOS & MARCA DA CAÇADA ====================

  public emitBasicAttack(
    taigaX: number,
    taigaZ: number,
    targetX: number,
    targetZ: number,
    isTigerForm: boolean
  ): void {
    const dx = targetX - taigaX;
    const dz = targetZ - taigaZ;
    const len = Math.hypot(dx, dz) || 1;
    const yaw = Math.atan2(dx / len, dz / len);

    if (isTigerForm) {
      this.spawnClawCrescent(
        taigaX + (dx / len) * 0.6,
        1.0,
        taigaZ + (dz / len) * 0.6,
        yaw,
        Math.random() > 0.5 ? 0.42 : -0.42,
        0.96,
        0xfef08a,
        0xfb7185,
        0.22
      );
      this.spawnFlipbook(this.clawFlipbookTex, targetX, 1.05, targetZ, 2.0, 0xfef08a, 0xf43f5e, 0.24);
    } else {
      this.spawnScytheArcMesh(taigaX, 0.98, taigaZ, yaw, 1, 0.68, 0xfef08a, 0xf43f5e, 0.22);
      this.spawnFlipbook(this.flameFlipbookTex, targetX, 1.05, targetZ, 1.9, 0xfef08a, 0xf97316, 0.24);
    }

    this.spawnParticleBurst({
      x: targetX,
      y: 0.95,
      z: targetZ,
      count: 12,
      speedMin: 3.0,
      speedMax: 7.2,
      upBias: 2.6,
      sizeMin: 0.26,
      sizeMax: 0.54,
      lifeMin: 0.2,
      lifeMax: 0.44,
      coreHex: 0xfef08a,
      tailHex: isTigerForm ? 0xfb7185 : 0xf97316,
      dirX: dx / len,
      dirZ: dz / len,
      coneSpread: 1.55,
    });
  }

  public syncHuntMark(
    entityId: string,
    active: boolean,
    x: number,
    y: number,
    z: number,
    radius: number,
    dt: number
  ): void {
    let rig = this.huntMarkRigs.get(entityId);
    if (!active) {
      if (rig) {
        this.destroyHuntMarkRig(rig);
        this.huntMarkRigs.delete(entityId);
      }
      return;
    }

    if (!rig) {
      const group = new THREE.Group();
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xf43f5e,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(this.sharedHaloRingGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.11;
      const rScale = Math.max(1.1, radius * 1.45);
      ring.scale.set(rScale, rScale, 1);
      ring.renderOrder = 22;

      const clawMat = new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const fangGeo = this.sharedPlaneGeo;
      const clawA = new THREE.Mesh(fangGeo, clawMat);
      clawA.position.set(0, 2.55, 0);
      clawA.scale.set(0.22, 0.85, 1);
      clawA.rotation.z = 0.58;
      clawA.renderOrder = 31;

      const clawB = new THREE.Mesh(fangGeo, clawMat);
      clawB.position.set(0, 2.55, 0);
      clawB.scale.set(0.22, 0.85, 1);
      clawB.rotation.z = -0.58;
      clawB.renderOrder = 31;

      group.add(ring, clawA, clawB);
      this.scene.add(group);

      rig = {
        group,
        ring,
        clawA,
        clawB,
        materials: [ringMat, clawMat],
        lastSeenFrame: this.frameCounter,
      };
      this.huntMarkRigs.set(entityId, rig);
    }

    rig.lastSeenFrame = this.frameCounter;
    rig.group.position.set(x, y, z);
    rig.ring.rotation.z += dt * 2.6;
    const bob = Math.sin(this.frameCounter * 0.16) * 0.12;
    rig.clawA.position.y = 2.5 + bob;
    rig.clawB.position.y = 2.5 + bob;
    rig.clawA.rotation.y += dt * 3.0;
    rig.clawB.rotation.y += dt * 3.0;
  }

  public emitHuntMarkConsume(targetX: number, targetZ: number, taigaX: number, taigaZ: number): void {
    this.spawnFlipbook(this.clawFlipbookTex, targetX, 1.15, targetZ, 2.8, 0xfef9c3, 0xf43f5e, 0.34);
    this.spawnInstantRibbon(targetX, 1.0, targetZ, taigaX, 1.1, taigaZ, 0.85, 0.5, 0x86efac, 0xf43f5e, 0.4);
    this.spawnParticleBurst({
      x: targetX,
      y: 1.0,
      z: targetZ,
      count: 22,
      speedMin: 3.5,
      speedMax: 9.0,
      upBias: 3.8,
      sizeMin: 0.32,
      sizeMax: 0.7,
      lifeMin: 0.28,
      lifeMax: 0.56,
      coreHex: 0xfef9c3,
      tailHex: 0xf43f5e,
    });
  }

  // ==================== FRAME UPDATE & CLEANUP ====================

  public update(dt: number, camera?: THREE.Camera): void {
    this.frameCounter++;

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

    // 2. Stale shield / fire trail / hunt mark cleanup
    for (const [id, rig] of this.shieldRigs.entries()) {
      if (this.frameCounter - rig.lastSeenFrame > 3) {
        this.destroyShieldRig(rig);
        this.shieldRigs.delete(id);
      }
    }
    for (const [id, rig] of this.fireTrailRigs.entries()) {
      if (this.frameCounter - rig.lastSeenFrame > 3) {
        this.destroyFireTrailRig(rig);
        this.fireTrailRigs.delete(id);
      }
    }
    for (const [id, rig] of this.huntMarkRigs.entries()) {
      if (this.frameCounter - rig.lastSeenFrame > 3) {
        this.destroyHuntMarkRig(rig);
        this.huntMarkRigs.delete(id);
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

  private destroyShieldRig(rig: GuardianShieldRig): void {
    this.scene.remove(rig.group);
    rig.materials.forEach((m) => m.dispose());
  }

  private destroyFireTrailRig(rig: FireTrailRig): void {
    this.scene.remove(rig.group);
    rig.material.dispose();
  }

  private destroyHuntMarkRig(rig: HuntMarkRig): void {
    this.scene.remove(rig.group);
    rig.materials.forEach((m) => m.dispose());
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

    for (const rig of this.shieldRigs.values()) this.destroyShieldRig(rig);
    this.shieldRigs.clear();

    for (const rig of this.fireTrailRigs.values()) this.destroyFireTrailRig(rig);
    this.fireTrailRigs.clear();

    for (const rig of this.huntMarkRigs.values()) this.destroyHuntMarkRig(rig);
    this.huntMarkRigs.clear();
  }

  public dispose(): void {
    this.clear();
    this.scene.remove(this.particlePoints);
    this.particleGeo.dispose();
    this.particleMat.dispose();
    this.flameFlipbookTex.dispose();
    this.clawFlipbookTex.dispose();
    this.sharedPlaneGeo.dispose();
    this.sharedScytheGeo.dispose();
    this.sharedClawGeo.dispose();
    this.sharedDomeGeo.dispose();
    this.sharedShieldPlateGeo.dispose();
    this.sharedPillarGeo.dispose();
    this.sharedHaloRingGeo.dispose();
  }
}
