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

interface QGardenRig {
  group: THREE.Group;
  disc: THREE.Mesh;
  discMat: THREE.ShaderMaterial;
  rim: THREE.Mesh;
  rimMat: THREE.ShaderMaterial;
  petals: THREE.Mesh[];
  moteTimer: number;
  lastSeenFrame: number;
}

interface DreamDimensionRig {
  group: THREE.Group;
  floorDisc: THREE.Mesh;
  floorMat: THREE.ShaderMaterial;
  dome: THREE.Mesh;
  domeMat: THREE.ShaderMaterial;
  borderRing: THREE.Mesh;
  borderMat: THREE.ShaderMaterial;
  stars: THREE.Mesh[];
  moteTimer: number;
  lastSeenFrame: number;
}

interface StatusRig {
  group: THREE.Group;
  drowsyRing: THREE.Mesh;
  drowsyMat: THREE.ShaderMaterial;
  sleepOrb: THREE.Mesh;
  sleepSprites: THREE.Sprite[];
  moteTimer: number;
  lastSeenFrame: number;
}

function pseudoNoise(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * 1. FLIPBOOK TEXTURE A: 4x4 (16-frame) Dream Mist & Stardust Blossom Atlas.
 */
function createDreamMistFlipbookTexture(): THREE.CanvasTexture {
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

    const baseR = 14 + Math.pow(t, 0.58) * 44;
    const alpha = Math.max(0, 1 - Math.pow(t, 1.4));

    if (alpha > 0.02) {
      const bloom = ctx.createRadialGradient(0, 0, baseR * 0.06, 0, 0, baseR * 1.15);
      bloom.addColorStop(0, `rgba(253, 244, 255, ${alpha * 0.95})`);
      bloom.addColorStop(0.32, `rgba(232, 121, 249, ${alpha * 0.78})`);
      bloom.addColorStop(0.68, `rgba(139, 92, 246, ${alpha * 0.44})`);
      bloom.addColorStop(1, 'rgba(76, 29, 149, 0)');
      ctx.fillStyle = bloom;
      ctx.beginPath();
      ctx.arc(0, 0, baseR * 1.15, 0, Math.PI * 2);
      ctx.fill();

      // Dream petals / swirl lobes
      const lobes = 7;
      ctx.beginPath();
      for (let i = 0; i <= lobes * 2; i++) {
        const a = (i / (lobes * 2)) * Math.PI * 2 + t * 1.35;
        const isTip = i % 2 === 0;
        const jitter = 0.78 + 0.36 * pseudoNoise(frame * 19 + i);
        const r = baseR * (isTip ? 1.05 * jitter : 0.42 + 0.16 * t);
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();

      const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, baseR);
      grad.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
      grad.addColorStop(0.45, `rgba(244, 114, 182, ${alpha * 0.85})`);
      grad.addColorStop(0.85, `rgba(168, 85, 247, ${alpha * 0.45})`);
      grad.addColorStop(1, 'rgba(88, 28, 135, 0)');
      ctx.fillStyle = grad;
      ctx.fill();

      // Floating stardust motes
      for (let w = 0; w < 8; w++) {
        const wa = (w / 8) * Math.PI * 2 - frame * 0.42;
        const wr = baseR * (0.45 + 0.58 * t) * (0.75 + 0.35 * pseudoNoise(w * 9 + frame));
        const wx = Math.cos(wa) * wr;
        const wy = Math.sin(wa) * wr - t * 6;
        const pr = Math.max(1.4, (4.8 - t * 3.0) * (0.65 + 0.45 * pseudoNoise(w + frame * 7)));
        ctx.fillStyle = `rgba(250, 232, 255, ${alpha * 0.9})`;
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
 * 2. FLIPBOOK TEXTURE B: 4x4 (16-frame) Iridescent Dream Echo & Sleep Pulse Atlas.
 */
function createDreamEchoFlipbookTexture(): THREE.CanvasTexture {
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

    const alpha = Math.max(0, Math.sin(Math.min(1, t * 1.15) * Math.PI) * 1.12);
    const reach = 15 + Math.pow(t, 0.55) * 44;

    if (alpha > 0.02) {
      const core = ctx.createRadialGradient(0, 0, 1, 0, 0, reach * 0.92);
      core.addColorStop(0, `rgba(255, 255, 255, ${alpha * 0.92})`);
      core.addColorStop(0.38, `rgba(192, 132, 252, ${alpha * 0.72})`);
      core.addColorStop(0.75, `rgba(56, 189, 248, ${alpha * 0.35})`);
      core.addColorStop(1, 'rgba(79, 70, 229, 0)');
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(0, 0, reach * 0.92, 0, Math.PI * 2);
      ctx.fill();

      // Concentric dream ring
      ctx.strokeStyle = `rgba(250, 245, 255, ${alpha * 0.9})`;
      ctx.lineWidth = Math.max(1.2, 4.2 * (1 - t * 0.6));
      ctx.beginPath();
      ctx.arc(0, 0, reach * 0.72, 0, Math.PI * 2);
      ctx.stroke();

      // 4-point star sparkle
      for (let k = 0; k < 4; k++) {
        const ka = (k * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ka) * -reach * 1.0, Math.sin(ka) * -reach * 1.0);
        ctx.lineTo(Math.cos(ka + 0.16) * reach * 0.16, Math.sin(ka + 0.16) * reach * 0.16);
        ctx.lineTo(Math.cos(ka) * reach * 1.0, Math.sin(ka) * reach * 1.0);
        ctx.lineTo(Math.cos(ka - 0.16) * reach * 0.16, Math.sin(ka - 0.16) * reach * 0.16);
        ctx.closePath();
        ctx.fillStyle = `rgba(245, 208, 254, ${alpha * 0.88})`;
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
 * 3. Soft glowing particle sprite texture.
 */
function createStardustParticleTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.32, 'rgba(255, 255, 255, 0.88)');
  grad.addColorStop(0.7, 'rgba(255, 255, 255, 0.25)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 4. "Zzz" sprite texture for sleeping targets.
 */
function createSleepZzzTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const glow = ctx.createRadialGradient(32, 32, 2, 32, 32, 28);
  glow.addColorStop(0, 'rgba(232, 121, 249, 0.65)');
  glow.addColorStop(1, 'rgba(139, 92, 246, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);

  ctx.font = 'bold 38px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeStyle = '#3b0764';
  ctx.lineWidth = 5;
  ctx.strokeText('Z', 32, 34);
  ctx.fillStyle = '#fae8ff';
  ctx.fillText('Z', 32, 34);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class ArianaVfxSystem {
  private scene: THREE.Scene;
  private dreamMistTex: THREE.CanvasTexture;
  private dreamEchoTex: THREE.CanvasTexture;
  private particleTex: THREE.CanvasTexture;
  private sleepZzzTex: THREE.CanvasTexture;

  private effects: TransientEffect[] = [];
  private ribbons = new Map<string, RibbonTrail>();
  private qGardens = new Map<string, QGardenRig>();
  private dreamDimensions = new Map<string, DreamDimensionRig>();
  private statusRigs = new Map<string, StatusRig>();
  private frameCounter = 0;

  // Pooled GPU particle system
  private readonly maxParticles = 950;
  private particles: ActiveParticle[] = [];
  private particleGeo: THREE.BufferGeometry;
  private particlePosArr: Float32Array;
  private particleColorArr: Float32Array;
  private particleSizeArr: Float32Array;
  private particlePoints: THREE.Points;

  private sharedPlaneGeo: THREE.PlaneGeometry;
  private sharedDiscGeo: THREE.CircleGeometry;
  private sharedRingGeo: THREE.RingGeometry;
  private sharedDomeGeo: THREE.SphereGeometry;
  private sharedPetalGeo: THREE.PlaneGeometry;
  private sharedStarGeo: THREE.OctahedronGeometry;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.dreamMistTex = createDreamMistFlipbookTexture();
    this.dreamEchoTex = createDreamEchoFlipbookTexture();
    this.particleTex = createStardustParticleTexture();
    this.sleepZzzTex = createSleepZzzTexture();

    this.sharedPlaneGeo = new THREE.PlaneGeometry(1, 1);
    this.sharedDiscGeo = new THREE.CircleGeometry(1, 48);
    this.sharedRingGeo = new THREE.RingGeometry(0.86, 1.0, 56);
    this.sharedDomeGeo = new THREE.SphereGeometry(1, 40, 24, 0, Math.PI * 2, 0, Math.PI * 0.5);
    this.sharedPetalGeo = new THREE.PlaneGeometry(0.28, 0.16);
    this.sharedStarGeo = new THREE.OctahedronGeometry(0.22, 0);

    this.particlePosArr = new Float32Array(this.maxParticles * 3);
    this.particleColorArr = new Float32Array(this.maxParticles * 3);
    this.particleSizeArr = new Float32Array(this.maxParticles);
    this.particleGeo = new THREE.BufferGeometry();
    this.particleGeo.setAttribute('position', new THREE.BufferAttribute(this.particlePosArr, 3));
    this.particleGeo.setAttribute('aColor', new THREE.BufferAttribute(this.particleColorArr, 3));
    this.particleGeo.setAttribute('aSize', new THREE.BufferAttribute(this.particleSizeArr, 1));
    this.particleGeo.setDrawRange(0, 0);

    const pMat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: this.particleTex } },
      vertexShader: `
        attribute float aSize;
        attribute vec3 aColor;
        varying vec3 vColor;
        void main() {
          vColor = aColor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * (340.0 / max(1.0, -mv.z));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        varying vec3 vColor;
        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          if (tex.a < 0.04) discard;
          gl_FragColor = vec4(vColor * tex.rgb, tex.a * 0.94);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.particlePoints = new THREE.Points(this.particleGeo, pMat);
    this.particlePoints.frustumCulled = false;
    this.particlePoints.renderOrder = 32;
    this.scene.add(this.particlePoints);
  }

  private spawnParticle(opts: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    gravity?: number;
    drag?: number;
    bounce?: number;
    life: number;
    size: number;
    colorCore: number;
    colorTail: number;
  }) {
    if (this.particles.length >= this.maxParticles) {
      this.particles.shift();
    }
    this.particles.push({
      x: opts.x,
      y: opts.y,
      z: opts.z,
      vx: opts.vx,
      vy: opts.vy,
      vz: opts.vz,
      gravity: opts.gravity ?? 2.5,
      drag: opts.drag ?? 2.2,
      bounce: opts.bounce ?? 0,
      life: opts.life,
      maxLife: opts.life,
      size: opts.size,
      colorCore: new THREE.Color(opts.colorCore),
      colorTail: new THREE.Color(opts.colorTail),
    });
  }

  private spawnFlipbookBurst(opts: {
    x: number;
    y: number;
    z: number;
    startScale: number;
    endScale: number;
    duration: number;
    color: number;
    tex: THREE.CanvasTexture;
    opacity?: number;
    billboard?: boolean;
    flatGround?: boolean;
  }) {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: opts.tex },
        uFrame: { value: 0 },
        uColor: { value: new THREE.Color(opts.color) },
        uOpacity: { value: opts.opacity ?? 0.95 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform float uFrame;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float idx = floor(clamp(uFrame, 0.0, 15.0));
          float col = mod(idx, 4.0);
          float row = floor(idx / 4.0);
          vec2 cellUv = vec2((col + vUv.x) / 4.0, 1.0 - (row + 1.0 - vUv.y) / 4.0);
          vec4 tex = texture2D(uMap, cellUv);
          if (tex.a < 0.02) discard;
          gl_FragColor = vec4(tex.rgb * uColor, tex.a * uOpacity);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });

    const mesh = new THREE.Mesh(this.sharedPlaneGeo, mat);
    mesh.position.set(opts.x, opts.y, opts.z);
    if (opts.flatGround) {
      mesh.rotation.x = -Math.PI / 2;
      mesh.rotation.z = Math.random() * Math.PI * 2;
    } else {
      mesh.rotation.z = Math.random() * Math.PI * 2;
    }
    mesh.scale.setScalar(opts.startScale);
    mesh.renderOrder = 29;
    this.scene.add(mesh);

    const startOpacity = opts.opacity ?? 0.95;
    this.effects.push({
      life: opts.duration,
      maxLife: opts.duration,
      mesh,
      billboard: opts.billboard ?? !opts.flatGround,
      update: (_dt, p) => {
        mat.uniforms.uFrame.value = Math.min(15, p * 15.99);
        mat.uniforms.uOpacity.value = startOpacity * (1 - Math.pow(p, 1.55));
        const sc = THREE.MathUtils.lerp(opts.startScale, opts.endScale, Math.pow(p, 0.65));
        mesh.scale.setScalar(sc);
      },
      dispose: () => {
        mat.dispose();
      },
    });
  }

  private spawnDreamRingShader(
    x: number,
    z: number,
    startR: number,
    endR: number,
    colorCore: number,
    colorEdge: number,
    duration: number
  ) {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uProgress: { value: 0 },
        uCore: { value: new THREE.Color(colorCore) },
        uEdge: { value: new THREE.Color(colorEdge) },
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
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          float angle = atan(p.y, p.x);
          float ripple = sin(angle * 7.0 + uProgress * 9.0) * 0.03;
          float band = smoothstep(0.56 + ripple, 0.78 + ripple, r) * (1.0 - smoothstep(0.86 + ripple, 1.0, r));
          float alpha = band * (1.0 - uProgress);
          if (alpha < 0.01) discard;
          vec3 col = mix(uEdge, uCore, band);
          gl_FragColor = vec4(col, alpha * 0.9);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });

    const mesh = new THREE.Mesh(this.sharedDiscGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.09, z);
    mesh.scale.setScalar(startR);
    mesh.renderOrder = 27;
    this.scene.add(mesh);

    this.effects.push({
      life: duration,
      maxLife: duration,
      mesh,
      update: (_dt, p) => {
        mat.uniforms.uProgress.value = p;
        const sc = THREE.MathUtils.lerp(startR, endR, 1 - Math.pow(1 - p, 2));
        mesh.scale.setScalar(sc);
      },
      dispose: () => {
        mat.dispose();
      },
    });
  }

  private updateRibbonGeometry(trail: RibbonTrail) {
    const pts = trail.points;
    if (pts.length < 2) {
      trail.geometry.setDrawRange(0, 0);
      return;
    }

    const posAttr = trail.geometry.getAttribute('position') as THREE.BufferAttribute;
    const uvAttr = trail.geometry.getAttribute('uv') as THREE.BufferAttribute;
    const pos = posAttr.array as Float32Array;
    const uvs = uvAttr.array as Float32Array;

    for (let i = 0; i < pts.length; i++) {
      const t = i / (pts.length - 1);
      const curr = pts[i];
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];

      _tangent.subVectors(next, prev);
      if (_tangent.lengthSq() < 1e-6) _tangent.set(0, 0, 1);
      _tangent.normalize();
      _side.crossVectors(_tangent, _up);
      if (_side.lengthSq() < 1e-6) _side.set(1, 0, 0);
      _side.normalize();

      const w = trail.width * (0.2 + 0.8 * Math.sin(t * Math.PI));
      const vIdx = i * 2;
      pos[vIdx * 3] = curr.x - _side.x * w;
      pos[vIdx * 3 + 1] = curr.y;
      pos[vIdx * 3 + 2] = curr.z - _side.z * w;
      pos[(vIdx + 1) * 3] = curr.x + _side.x * w;
      pos[(vIdx + 1) * 3 + 1] = curr.y;
      pos[(vIdx + 1) * 3 + 2] = curr.z + _side.z * w;

      uvs[vIdx * 2] = t;
      uvs[vIdx * 2 + 1] = 0;
      uvs[(vIdx + 1) * 2] = t;
      uvs[(vIdx + 1) * 2 + 1] = 1;
    }

    posAttr.needsUpdate = true;
    uvAttr.needsUpdate = true;
    trail.geometry.setDrawRange(0, (pts.length - 1) * 6);
  }

  private pushRibbonPoint(
    key: string,
    x: number,
    y: number,
    z: number,
    width: number,
    colorCore: number,
    colorEdge: number,
    maxPoints = 18
  ) {
    let trail = this.ribbons.get(key);
    if (!trail) {
      const maxVerts = maxPoints * 2;
      const positions = new Float32Array(maxVerts * 3);
      const uvs = new Float32Array(maxVerts * 2);
      const indices: number[] = [];
      for (let i = 0; i < maxPoints - 1; i++) {
        const a = i * 2;
        const b = i * 2 + 1;
        const c = (i + 1) * 2;
        const d = (i + 1) * 2 + 1;
        indices.push(a, b, c, b, d, c);
      }

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geometry.setIndex(indices);
      geometry.setDrawRange(0, 0);

      const material = new THREE.ShaderMaterial({
        uniforms: {
          uCore: { value: new THREE.Color(colorCore) },
          uEdge: { value: new THREE.Color(colorEdge) },
          uOpacity: { value: 0.88 },
          uTime: { value: 0 },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uCore;
          uniform vec3 uEdge;
          uniform float uOpacity;
          uniform float uTime;
          varying vec2 vUv;
          void main() {
            float edge = sin(vUv.y * 3.14159265);
            float headFade = smoothstep(0.0, 0.22, vUv.x);
            float shimmer = 0.85 + 0.15 * sin(vUv.x * 16.0 - uTime * 10.0);
            float alpha = pow(edge, 1.35) * headFade * uOpacity * shimmer;
            if (alpha < 0.02) discard;
            vec3 col = mix(uEdge, uCore, pow(edge, 1.7));
            gl_FragColor = vec4(col, alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });

      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = 28;
      this.scene.add(mesh);

      trail = {
        key,
        active: true,
        fadeLife: 0.36,
        maxFadeLife: 0.36,
        points: [],
        maxPoints,
        width,
        baseOpacity: 0.88,
        mesh,
        geometry,
        material,
      };
      this.ribbons.set(key, trail);
    }

    trail.active = true;
    trail.fadeLife = trail.maxFadeLife;
    trail.material.uniforms.uOpacity.value = trail.baseOpacity;

    const last = trail.points[trail.points.length - 1];
    if (!last || Math.hypot(last.x - x, last.z - z) >= 0.14) {
      trail.points.push(new THREE.Vector3(x, y, z));
      if (trail.points.length > trail.maxPoints) {
        trail.points.shift();
      }
      this.updateRibbonGeometry(trail);
    }
  }

  // ==================== PUBLIC ARIANA VFX HOOKS ====================

  /**
   * Basic Attack stardust bolt release
   */
  public emitBasicCast(x: number, z: number, tx: number, tz: number) {
    this.spawnFlipbookBurst({
      x,
      y: 1.15,
      z,
      startScale: 0.45,
      endScale: 1.0,
      duration: 0.24,
      color: 0xe879f9,
      tex: this.dreamEchoTex,
      opacity: 0.85,
    });
    for (let i = 0; i < 6; i++) {
      const a = Math.atan2(tz - z, tx - x) + (Math.random() - 0.5) * 0.7;
      const spd = 2.5 + Math.random() * 2.5;
      this.spawnParticle({
        x,
        y: 1.15,
        z,
        vx: Math.cos(a) * spd,
        vy: 0.6 + Math.random() * 0.8,
        vz: Math.sin(a) * spd,
        gravity: 1.2,
        life: 0.35,
        size: 0.18,
        colorCore: 0xfdf4ff,
        colorTail: 0xc084fc,
      });
    }
  }

  /**
   * Q — Jardim do Entressono: Cast burst + Sync persistent 6s Dream Garden ground shader & petals
   */
  public emitQCast(x: number, z: number, radius: number, empowered: boolean) {
    this.spawnDreamRingShader(x, z, 0.5, radius * 1.12, empowered ? 0xfef08a : 0xf5d0fe, empowered ? 0xe879f9 : 0xa855f7, 0.55);
    this.spawnFlipbookBurst({
      x,
      y: 0.15,
      z,
      startScale: radius * 0.5,
      endScale: radius * 1.9,
      duration: 0.52,
      color: empowered ? 0xf0abfc : 0xc084fc,
      tex: this.dreamMistTex,
      opacity: 0.9,
      flatGround: true,
    });

    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * radius * 0.9;
      this.spawnParticle({
        x: x + Math.cos(a) * r,
        y: 0.2 + Math.random() * 0.3,
        z: z + Math.sin(a) * r,
        vx: Math.cos(a) * (0.4 + Math.random() * 1.1),
        vy: 1.6 + Math.random() * 2.2,
        vz: Math.sin(a) * (0.4 + Math.random() * 1.1),
        gravity: -0.4,
        drag: 1.5,
        life: 0.75 + Math.random() * 0.45,
        size: 0.24,
        colorCore: empowered ? 0xfef08a : 0xf5d0fe,
        colorTail: 0x9333ea,
      });
    }
  }

  public syncQGarden(id: string, x: number, z: number, radius: number, empowered: boolean, dt: number) {
    let rig = this.qGardens.get(id);
    if (!rig) {
      const group = new THREE.Group();
      const discMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uEmpowered: { value: empowered ? 1.0 : 0.0 },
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
          uniform float uEmpowered;
          varying vec2 vUv;
          void main() {
            vec2 p = vUv * 2.0 - 1.0;
            float r = length(p);
            if (r > 1.0) discard;
            float a = atan(p.y, p.x);
            float swirl = sin(a * 5.0 - uTime * 2.1 + r * 8.0) * 0.5 + 0.5;
            float petals = sin(a * 8.0 + uTime * 1.4 - r * 5.0) * 0.5 + 0.5;
            float pulse = 0.78 + 0.22 * sin(uTime * 3.2 - r * 6.0);
            float edge = smoothstep(0.65, 0.96, r) * (1.0 - smoothstep(0.96, 1.0, r));
            float fill = (1.0 - r * 0.45) * (0.35 + 0.35 * swirl + 0.22 * petals);

            vec3 baseCol = mix(vec3(0.45, 0.16, 0.78), vec3(0.92, 0.45, 0.95), swirl);
            baseCol = mix(baseCol, vec3(0.32, 0.78, 0.98), petals * 0.35);
            if (uEmpowered > 0.5) {
              baseCol = mix(baseCol, vec3(0.98, 0.84, 0.45), petals * 0.48 + edge * 0.5);
            }
            float alpha = clamp((fill * 0.42 + edge * 0.75) * pulse, 0.0, 0.82);
            gl_FragColor = vec4(baseCol, alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const disc = new THREE.Mesh(this.sharedDiscGeo, discMat);
      disc.rotation.x = -Math.PI / 2;
      disc.position.y = 0.055;
      disc.scale.setScalar(radius);
      disc.renderOrder = 18;

      const rimMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color(empowered ? 0xfbbf24 : 0xe879f9) },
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
            float pulse = 0.7 + 0.3 * sin(uTime * 4.0 + vUv.x * 12.0);
            gl_FragColor = vec4(uColor, 0.85 * pulse);
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const rim = new THREE.Mesh(this.sharedRingGeo, rimMat);
      rim.rotation.x = -Math.PI / 2;
      rim.position.y = 0.065;
      rim.scale.setScalar(radius);
      rim.renderOrder = 19;

      const petals: THREE.Mesh[] = [];
      const petalMat = new THREE.MeshBasicMaterial({
        color: 0xf5d0fe,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      for (let i = 0; i < 8; i++) {
        const pm = new THREE.Mesh(this.sharedPetalGeo, petalMat);
        group.add(pm);
        petals.push(pm);
      }

      group.add(disc, rim);
      group.position.set(x, 0, z);
      this.scene.add(group);
      rig = { group, disc, discMat, rim, rimMat, petals, moteTimer: 0, lastSeenFrame: this.frameCounter };
      this.qGardens.set(id, rig);
    }

    rig.lastSeenFrame = this.frameCounter;
    rig.group.position.set(x, 0, z);
    rig.discMat.uniforms.uTime.value += dt;
    rig.discMat.uniforms.uEmpowered.value = empowered ? 1.0 : 0.0;
    rig.rimMat.uniforms.uTime.value += dt;
    rig.rimMat.uniforms.uColor.value.setHex(empowered ? 0xfbbf24 : 0xe879f9);

    const t = rig.discMat.uniforms.uTime.value;
    rig.petals.forEach((pm, idx) => {
      const a = t * 0.9 + (idx * Math.PI * 2) / rig!.petals.length;
      const rr = radius * (0.38 + 0.45 * ((idx % 3) / 2));
      pm.position.set(Math.cos(a) * rr, 0.25 + Math.sin(t * 2.5 + idx) * 0.14, Math.sin(a) * rr);
      pm.rotation.set(t * 1.4 + idx, a, t * 0.9);
    });

    rig.moteTimer -= dt;
    if (rig.moteTimer <= 0) {
      rig.moteTimer = 0.14;
      const a = Math.random() * Math.PI * 2;
      const rr = Math.random() * radius * 0.88;
      this.spawnParticle({
        x: x + Math.cos(a) * rr,
        y: 0.15,
        z: z + Math.sin(a) * rr,
        vx: (Math.random() - 0.5) * 0.6,
        vy: 1.1 + Math.random() * 1.3,
        vz: (Math.random() - 0.5) * 0.6,
        gravity: -0.3,
        drag: 1.2,
        life: 0.75,
        size: 0.22,
        colorCore: empowered ? 0xfef08a : 0xf5d0fe,
        colorTail: 0xa855f7,
      });
    }
  }

  /**
   * W — Eco Onírico: Echo wave burst + chain ribbons spreading status to nearby enemies
   */
  public emitWEchoWave(
    originX: number,
    originZ: number,
    spreadTargets: Array<{ x: number; z: number }>,
    spreadKind: 'drowsy' | 'slow' | 'none',
    grantedShield: boolean
  ) {
    const coreCol = spreadKind === 'slow' ? 0x38bdf8 : 0xf0abfc;
    const edgeCol = spreadKind === 'slow' ? 0x818cf8 : 0x9333ea;

    this.spawnDreamRingShader(originX, originZ, 0.4, 5.2, coreCol, edgeCol, 0.46);
    this.spawnFlipbookBurst({
      x: originX,
      y: 1.15,
      z: originZ,
      startScale: 1.1,
      endScale: 3.4,
      duration: 0.44,
      color: coreCol,
      tex: this.dreamEchoTex,
      opacity: 0.95,
    });

    // Spawn echo ribbons from primary target to each spread enemy
    spreadTargets.forEach((st, idx) => {
      const steps = 7;
      const key = `w_echo_${this.frameCounter}_${idx}_${Math.random()}`;
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const arcY = 1.0 + Math.sin(u * Math.PI) * 1.15;
        const px = THREE.MathUtils.lerp(originX, st.x, u);
        const pz = THREE.MathUtils.lerp(originZ, st.z, u);
        this.pushRibbonPoint(key, px, arcY, pz, 0.22, 0xfdf4ff, coreCol, 12);
      }
      this.spawnFlipbookBurst({
        x: st.x,
        y: 1.15,
        z: st.z,
        startScale: 0.65,
        endScale: 1.8,
        duration: 0.36,
        color: coreCol,
        tex: this.dreamEchoTex,
        opacity: 0.9,
      });
    });

    if (grantedShield) {
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        this.spawnParticle({
          x: originX + Math.cos(a) * 0.9,
          y: 1.2,
          z: originZ + Math.sin(a) * 0.9,
          vx: Math.cos(a) * 1.4,
          vy: 1.8,
          vz: Math.sin(a) * 1.4,
          gravity: 0.5,
          life: 0.5,
          size: 0.24,
          colorCore: 0xfef08a,
          colorTail: 0xe879f9,
        });
      }
    }
  }

  /**
   * E — Borboleta Errante: 3D articulated Butterfly Mesh + Ribbon Trail + Recast/Hit bursts
   */
  public createButterflyProjectileVisual(): THREE.Group {
    const group = new THREE.Group();

    const coreMat = new THREE.MeshBasicMaterial({ color: 0xfdf4ff });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.42, 4, 8), coreMat);
    body.rotation.x = Math.PI / 2;
    group.add(body);

    const wingMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uCore: { value: new THREE.Color(0xf5d0fe) },
        uEdge: { value: new THREE.Color(0xa855f7) },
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
          vec2 p = vUv - vec2(0.5);
          float d = length(p);
          float vein = sin(vUv.x * 14.0 + vUv.y * 8.0) * 0.5 + 0.5;
          float rim = smoothstep(0.15, 0.48, d);
          vec3 col = mix(uCore, uEdge, rim * 0.8 + vein * 0.25);
          float alpha = (1.0 - smoothstep(0.36, 0.52, d)) * 0.94;
          if (alpha < 0.04) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });

    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0.16);
    wingShape.quadraticCurveTo(0.68, 0.54, 0.86, 0.12);
    wingShape.quadraticCurveTo(0.88, -0.26, 0.36, -0.34);
    wingShape.quadraticCurveTo(0.14, -0.5, 0, -0.18);
    wingShape.closePath();
    const wingGeo = new THREE.ShapeGeometry(wingShape);
    wingGeo.rotateX(-Math.PI / 2);

    const rightWing = new THREE.Mesh(wingGeo, wingMat);
    rightWing.position.set(0.05, 0, 0);
    const leftWing = new THREE.Mesh(wingGeo, wingMat);
    leftWing.scale.x = -1;
    leftWing.position.set(-0.05, 0, 0);

    group.userData.leftWing = leftWing;
    group.userData.rightWing = rightWing;
    group.userData.wingMat = wingMat;
    group.add(rightWing, leftWing);

    return group;
  }

  public updateButterflyVisual(
    projId: string,
    mesh: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
    empowered: boolean,
    visibleToPlayer: boolean,
    time: number
  ) {
    mesh.visible = visibleToPlayer;
    mesh.rotation.y = Math.atan2(dirX, dirZ);

    const flap = Math.sin(time * 22) * 0.65 + 0.2;
    const lw = mesh.userData.leftWing as THREE.Object3D | undefined;
    const rw = mesh.userData.rightWing as THREE.Object3D | undefined;
    const wm = mesh.userData.wingMat as THREE.ShaderMaterial | undefined;
    if (lw) lw.rotation.z = -flap;
    if (rw) rw.rotation.z = flap;
    if (wm) {
      wm.uniforms.uTime.value = time;
      wm.uniforms.uCore.value.setHex(empowered ? 0xfef08a : 0xf5d0fe);
      wm.uniforms.uEdge.value.setHex(empowered ? 0xe879f9 : 0x9333ea);
    }

    if (!visibleToPlayer) {
      const existing = this.ribbons.get(`ariana_e_${projId}`);
      if (existing) existing.mesh.visible = false;
      return;
    }

    const trailKey = `ariana_e_${projId}`;
    this.pushRibbonPoint(
      trailKey,
      x,
      y,
      z,
      0.34,
      empowered ? 0xfef08a : 0xfdf4ff,
      empowered ? 0xe879f9 : 0xa855f7,
      20
    );
    const trail = this.ribbons.get(trailKey);
    if (trail) trail.mesh.visible = true;

    if (Math.random() < 0.45) {
      this.spawnParticle({
        x: x + (Math.random() - 0.5) * 0.35,
        y: y + (Math.random() - 0.5) * 0.2,
        z: z + (Math.random() - 0.5) * 0.35,
        vx: -dirX * 1.4 + (Math.random() - 0.5) * 0.8,
        vy: 0.4 + Math.random() * 0.8,
        vz: -dirZ * 1.4 + (Math.random() - 0.5) * 0.8,
        gravity: 0.4,
        life: 0.38,
        size: 0.2,
        colorCore: empowered ? 0xfef08a : 0xfdf4ff,
        colorTail: 0xc084fc,
      });
    }
  }

  public emitButterflyRecast(x: number, y: number, z: number, empowered: boolean) {
    this.spawnFlipbookBurst({
      x,
      y,
      z,
      startScale: 0.65,
      endScale: 1.9,
      duration: 0.32,
      color: empowered ? 0xfef08a : 0xe879f9,
      tex: this.dreamEchoTex,
      opacity: 0.92,
    });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      this.spawnParticle({
        x,
        y,
        z,
        vx: Math.cos(a) * 2.4,
        vy: 0.5 + Math.random(),
        vz: Math.sin(a) * 2.4,
        gravity: 0.8,
        life: 0.35,
        size: 0.22,
        colorCore: 0xfdf4ff,
        colorTail: empowered ? 0xfbbf24 : 0xa855f7,
      });
    }
  }

  public emitButterflyHit(x: number, z: number, rooted: boolean) {
    this.spawnFlipbookBurst({
      x,
      y: 1.05,
      z,
      startScale: 0.7,
      endScale: rooted ? 2.4 : 1.75,
      duration: 0.38,
      color: rooted ? 0xfbbf24 : 0xd946ef,
      tex: this.dreamEchoTex,
      opacity: 0.95,
    });
    if (rooted) {
      this.spawnDreamRingShader(x, z, 0.4, 2.0, 0xfef08a, 0xe879f9, 0.45);
    }
  }

  /**
   * Passive — Sonolência / Adormecido VFX on hit & per-frame sync
   */
  public emitSleepTrigger(x: number, z: number) {
    this.spawnDreamRingShader(x, z, 0.4, 2.4, 0xfdf4ff, 0xa855f7, 0.48);
    this.spawnFlipbookBurst({
      x,
      y: 1.6,
      z,
      startScale: 0.8,
      endScale: 2.3,
      duration: 0.48,
      color: 0xe879f9,
      tex: this.dreamMistTex,
      opacity: 0.95,
    });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      this.spawnParticle({
        x: x + Math.cos(a) * 0.5,
        y: 1.4,
        z: z + Math.sin(a) * 0.5,
        vx: Math.cos(a) * 2.0,
        vy: 1.5 + Math.random() * 1.4,
        vz: Math.sin(a) * 2.0,
        gravity: 0.2,
        life: 0.65,
        size: 0.24,
        colorCore: 0xfdf4ff,
        colorTail: 0x8b5cf6,
      });
    }
  }

  public syncTargetDrowsyAndSleep(
    entityId: string,
    x: number,
    y: number,
    z: number,
    radius: number,
    isDrowsy: boolean,
    isSleeping: boolean,
    dt: number
  ) {
    if (!isDrowsy && !isSleeping) return;

    let rig = this.statusRigs.get(entityId);
    if (!rig) {
      const group = new THREE.Group();
      const drowsyMat = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 } },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          varying vec2 vUv;
          void main() {
            vec2 p = vUv * 2.0 - 1.0;
            float r = length(p);
            float a = atan(p.y, p.x);
            float arc = smoothstep(0.68, 0.86, r) * (1.0 - smoothstep(0.88, 1.0, r));
            float wave = 0.5 + 0.5 * sin(a * 3.0 - uTime * 4.5);
            float alpha = arc * (0.35 + 0.65 * wave);
            if (alpha < 0.02) discard;
            gl_FragColor = vec4(mix(vec3(0.65, 0.32, 0.96), vec3(0.96, 0.72, 1.0), wave), alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const drowsyRing = new THREE.Mesh(this.sharedDiscGeo, drowsyMat);
      drowsyRing.rotation.x = -Math.PI / 2;
      drowsyRing.position.y = 0.08;
      drowsyRing.renderOrder = 24;

      const sleepOrb = new THREE.Mesh(
        new THREE.SphereGeometry(1.1, 18, 14),
        new THREE.MeshBasicMaterial({
          color: 0xc084fc,
          transparent: true,
          opacity: 0.22,
          wireframe: true,
          depthWrite: false,
        })
      );
      sleepOrb.position.y = 1.2;

      const sleepSprites: THREE.Sprite[] = [];
      for (let i = 0; i < 3; i++) {
        const sp = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: this.sleepZzzTex,
            transparent: true,
            depthWrite: false,
          })
        );
        sp.scale.setScalar(0.38 - i * 0.06);
        group.add(sp);
        sleepSprites.push(sp);
      }

      group.add(drowsyRing, sleepOrb);
      this.scene.add(group);
      rig = {
        group,
        drowsyRing,
        drowsyMat,
        sleepOrb,
        sleepSprites,
        moteTimer: 0,
        lastSeenFrame: this.frameCounter,
      };
      this.statusRigs.set(entityId, rig);
    }

    rig.lastSeenFrame = this.frameCounter;
    rig.group.position.set(x, y, z);
    rig.drowsyMat.uniforms.uTime.value += dt;
    const t = rig.drowsyMat.uniforms.uTime.value;

    rig.drowsyRing.visible = isDrowsy && !isSleeping;
    rig.drowsyRing.scale.setScalar(radius * 1.35);

    rig.sleepOrb.visible = isSleeping;
    rig.sleepOrb.rotation.y += dt * 1.4;
    rig.sleepSprites.forEach((sp, idx) => {
      sp.visible = isSleeping;
      if (isSleeping) {
        const phase = (t * 0.85 + idx * 0.33) % 1;
        sp.position.set(Math.sin(t * 2.5 + idx) * 0.28, 2.15 + phase * 1.05, Math.cos(t * 2.5 + idx) * 0.18);
        (sp.material as THREE.SpriteMaterial).opacity = Math.sin(phase * Math.PI);
      }
    });

    rig.moteTimer -= dt;
    if (rig.moteTimer <= 0) {
      rig.moteTimer = isSleeping ? 0.16 : 0.26;
      const a = Math.random() * Math.PI * 2;
      this.spawnParticle({
        x: x + Math.cos(a) * radius * 0.75,
        y: 1.0 + Math.random() * 0.8,
        z: z + Math.sin(a) * radius * 0.75,
        vx: 0,
        vy: 0.9,
        vz: 0,
        gravity: -0.2,
        life: 0.55,
        size: 0.18,
        colorCore: isSleeping ? 0xfdf4ff : 0xe879f9,
        colorTail: 0x7c3aed,
      });
    }
  }

  /**
   * R — Dimensão dos Sonhos: Domínio Absoluto (10s Battlefield Transformation)
   */
  public emitDreamDimensionCast(x: number, z: number, radius: number) {
    this.spawnDreamRingShader(x, z, 1.0, radius * 1.08, 0xfdf4ff, 0x9333ea, 0.75);
    this.spawnFlipbookBurst({
      x,
      y: 0.25,
      z,
      startScale: 2.0,
      endScale: radius * 1.65,
      duration: 0.72,
      color: 0xe879f9,
      tex: this.dreamMistTex,
      opacity: 0.92,
      flatGround: true,
    });
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const r = radius * (0.25 + Math.random() * 0.75);
      this.spawnParticle({
        x: x + Math.cos(a) * r,
        y: 0.3,
        z: z + Math.sin(a) * r,
        vx: Math.cos(a) * 1.8,
        vy: 2.6 + Math.random() * 2.8,
        vz: Math.sin(a) * 1.8,
        gravity: -0.4,
        drag: 1.4,
        life: 1.05,
        size: 0.32,
        colorCore: 0xfef08a,
        colorTail: 0xc084fc,
      });
    }
  }

  public syncDreamDimension(id: string, x: number, z: number, radius: number, remaining: number, dt: number) {
    let rig = this.dreamDimensions.get(id);
    if (!rig) {
      const group = new THREE.Group();

      const floorMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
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
          uniform float uTime;
          uniform float uFade;
          varying vec2 vUv;
          void main() {
            vec2 p = vUv * 2.0 - 1.0;
            float r = length(p);
            if (r > 1.0) discard;
            float a = atan(p.y, p.x);
            float aurora1 = sin(a * 4.0 + uTime * 0.8 + r * 6.0) * 0.5 + 0.5;
            float aurora2 = sin(a * 7.0 - uTime * 1.15 + r * 9.0) * 0.5 + 0.5;
            float nebula = sin(p.x * 5.0 + uTime * 0.9) * cos(p.y * 5.0 - uTime * 0.7) * 0.5 + 0.5;
            float rim = smoothstep(0.84, 0.985, r) * (1.0 - smoothstep(0.985, 1.0, r));

            vec3 cIndigo = vec3(0.18, 0.08, 0.45);
            vec3 cMagenta = vec3(0.76, 0.26, 0.88);
            vec3 cCyan = vec3(0.24, 0.72, 0.96);
            vec3 cGold = vec3(0.98, 0.84, 0.52);

            vec3 col = mix(cIndigo, cMagenta, aurora1 * 0.65 + nebula * 0.25);
            col = mix(col, cCyan, aurora2 * 0.38);
            col = mix(col, cGold, rim * 0.65);

            float alpha = (0.28 + 0.14 * aurora1 + rim * 0.72) * uFade;
            gl_FragColor = vec4(col, alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const floorDisc = new THREE.Mesh(this.sharedDiscGeo, floorMat);
      floorDisc.rotation.x = -Math.PI / 2;
      floorDisc.position.y = 0.04;
      floorDisc.scale.setScalar(radius);
      floorDisc.renderOrder = 14;

      const domeMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uFade: { value: 1.0 },
        },
        vertexShader: `
          varying vec2 vUv;
          varying vec3 vNormal;
          void main() {
            vUv = uv;
            vNormal = normalize(normalMatrix * normal);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uFade;
          varying vec2 vUv;
          varying vec3 vNormal;
          void main() {
            float rim = pow(1.0 - abs(vNormal.z), 2.1);
            float wave = sin(vUv.x * 18.0 + uTime * 1.6) * cos(vUv.y * 12.0 - uTime * 1.1) * 0.5 + 0.5;
            float horizonBand = 1.0 - smoothstep(0.0, 0.35, vUv.y);
            vec3 col = mix(vec3(0.45, 0.22, 0.88), vec3(0.92, 0.52, 0.98), wave);
            col = mix(col, vec3(0.35, 0.82, 0.98), rim * 0.5);
            float alpha = (rim * 0.32 + horizonBand * 0.22 + wave * 0.06) * uFade;
            if (alpha < 0.01) discard;
            gl_FragColor = vec4(col, alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const dome = new THREE.Mesh(this.sharedDomeGeo, domeMat);
      dome.scale.set(radius, radius * 0.58, radius);
      dome.renderOrder = 16;

      const borderMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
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
          uniform float uTime;
          uniform float uFade;
          varying vec2 vUv;
          void main() {
            float shimmer = 0.65 + 0.35 * sin(uTime * 4.0 + vUv.x * 24.0);
            gl_FragColor = vec4(0.95, 0.68, 1.0, 0.85 * shimmer * uFade);
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const borderRing = new THREE.Mesh(this.sharedRingGeo, borderMat);
      borderRing.rotation.x = -Math.PI / 2;
      borderRing.position.y = 0.08;
      borderRing.scale.setScalar(radius);
      borderRing.renderOrder = 17;

      const stars: THREE.Mesh[] = [];
      const starMat = new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      for (let i = 0; i < 12; i++) {
        const s = new THREE.Mesh(this.sharedStarGeo, starMat);
        group.add(s);
        stars.push(s);
      }

      group.add(floorDisc, dome, borderRing);
      group.position.set(x, 0, z);
      this.scene.add(group);
      rig = {
        group,
        floorDisc,
        floorMat,
        dome,
        domeMat,
        borderRing,
        borderMat,
        stars,
        moteTimer: 0,
        lastSeenFrame: this.frameCounter,
      };
      this.dreamDimensions.set(id, rig);
    }

    rig.lastSeenFrame = this.frameCounter;
    rig.group.position.set(x, 0, z);
    const fade = Math.min(1, remaining / 0.9);
    rig.floorMat.uniforms.uTime.value += dt;
    rig.floorMat.uniforms.uFade.value = fade;
    rig.domeMat.uniforms.uTime.value += dt;
    rig.domeMat.uniforms.uFade.value = fade;
    rig.borderMat.uniforms.uTime.value += dt;
    rig.borderMat.uniforms.uFade.value = fade;

    const t = rig.floorMat.uniforms.uTime.value;
    rig.stars.forEach((st, idx) => {
      const a = t * 0.35 + (idx * Math.PI * 2) / rig!.stars.length;
      const rr = radius * (0.45 + 0.45 * ((idx % 3) / 2));
      st.position.set(Math.cos(a) * rr, 2.2 + Math.sin(t * 1.8 + idx) * 1.2, Math.sin(a) * rr);
      st.rotation.y += dt * 1.5;
      st.rotation.x += dt * 0.9;
    });

    rig.moteTimer -= dt;
    if (rig.moteTimer <= 0) {
      rig.moteTimer = 0.08;
      const a = Math.random() * Math.PI * 2;
      const rr = Math.random() * radius * 0.94;
      this.spawnParticle({
        x: x + Math.cos(a) * rr,
        y: 0.2 + Math.random() * 2.5,
        z: z + Math.sin(a) * rr,
        vx: (Math.random() - 0.5) * 0.7,
        vy: 0.8 + Math.random() * 1.1,
        vz: (Math.random() - 0.5) * 0.7,
        gravity: -0.25,
        drag: 1.0,
        life: 1.1,
        size: 0.25,
        colorCore: Math.random() < 0.35 ? 0xfef08a : 0xf5d0fe,
        colorTail: 0x8b5cf6,
      });
    }
  }

  // ==================== FRAME UPDATE & CLEANUP ====================

  public update(dt: number, camera?: THREE.Camera) {
    this.frameCounter++;

    // Cleanup stale Q gardens
    for (const [id, rig] of this.qGardens.entries()) {
      if (rig.lastSeenFrame < this.frameCounter - 1) {
        this.scene.remove(rig.group);
        rig.discMat.dispose();
        rig.rimMat.dispose();
        rig.petals.forEach((p) => {
          if (p.material instanceof THREE.Material) p.material.dispose();
        });
        this.qGardens.delete(id);
      }
    }

    // Cleanup stale Dream Dimensions
    for (const [id, rig] of this.dreamDimensions.entries()) {
      if (rig.lastSeenFrame < this.frameCounter - 1) {
        this.scene.remove(rig.group);
        rig.floorMat.dispose();
        rig.domeMat.dispose();
        rig.borderMat.dispose();
        rig.stars.forEach((s) => {
          if (s.material instanceof THREE.Material) s.material.dispose();
        });
        this.dreamDimensions.delete(id);
      }
    }

    // Cleanup stale Drowsy/Sleep rigs
    for (const [id, rig] of this.statusRigs.entries()) {
      if (rig.lastSeenFrame < this.frameCounter - 1) {
        this.scene.remove(rig.group);
        rig.drowsyMat.dispose();
        if (rig.sleepOrb.material instanceof THREE.Material) rig.sleepOrb.material.dispose();
        rig.sleepOrb.geometry.dispose();
        rig.sleepSprites.forEach((s) => {
          if (s.material instanceof THREE.Material) s.material.dispose();
        });
        this.statusRigs.delete(id);
      }
    }

    // Transient effects
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      fx.life -= dt;
      const p = 1 - Math.max(0, fx.life) / fx.maxLife;
      if (fx.billboard && camera) {
        fx.mesh.quaternion.copy(camera.quaternion);
      }
      fx.update(dt, p);
      if (fx.life <= 0) {
        this.scene.remove(fx.mesh);
        fx.dispose();
        this.effects.splice(i, 1);
      }
    }

    // Ribbons
    for (const [key, trail] of this.ribbons.entries()) {
      trail.material.uniforms.uTime.value += dt;
      if (trail.active) {
        trail.active = false;
      } else {
        trail.fadeLife -= dt;
        trail.material.uniforms.uOpacity.value = trail.baseOpacity * Math.max(0, trail.fadeLife / trail.maxFadeLife);
        if (trail.fadeLife <= 0) {
          this.scene.remove(trail.mesh);
          trail.geometry.dispose();
          trail.material.dispose();
          this.ribbons.delete(key);
        }
      }
    }

    // Pooled GPU particles
    let writeIdx = 0;
    for (let i = 0; i < this.particles.length; i++) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) continue;

      pt.vy -= pt.gravity * dt;
      const damp = Math.exp(-pt.drag * dt);
      pt.vx *= damp;
      pt.vy *= damp;
      pt.vz *= damp;

      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.z += pt.vz * dt;
      if (pt.y < 0.04) {
        pt.y = 0.04;
        pt.vy = Math.abs(pt.vy) * pt.bounce;
      }

      const t = 1 - pt.life / pt.maxLife;
      const fade = Math.sin(Math.min(1, t * 1.1) * Math.PI);
      this.particlePosArr[writeIdx * 3] = pt.x;
      this.particlePosArr[writeIdx * 3 + 1] = pt.y;
      this.particlePosArr[writeIdx * 3 + 2] = pt.z;

      this.particleColorArr[writeIdx * 3] = THREE.MathUtils.lerp(pt.colorCore.r, pt.colorTail.r, t);
      this.particleColorArr[writeIdx * 3 + 1] = THREE.MathUtils.lerp(pt.colorCore.g, pt.colorTail.g, t);
      this.particleColorArr[writeIdx * 3 + 2] = THREE.MathUtils.lerp(pt.colorCore.b, pt.colorTail.b, t);
      this.particleSizeArr[writeIdx] = pt.size * (0.65 + 0.55 * fade);

      this.particles[writeIdx] = pt;
      writeIdx++;
    }
    this.particles.length = writeIdx;

    if (writeIdx > 0) {
      (this.particleGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (this.particleGeo.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
      (this.particleGeo.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
    }
    this.particleGeo.setDrawRange(0, writeIdx);
  }

  public clear() {
    for (const fx of this.effects) {
      this.scene.remove(fx.mesh);
      fx.dispose();
    }
    this.effects.length = 0;

    for (const trail of this.ribbons.values()) {
      this.scene.remove(trail.mesh);
      trail.geometry.dispose();
      trail.material.dispose();
    }
    this.ribbons.clear();

    for (const rig of this.qGardens.values()) {
      this.scene.remove(rig.group);
      rig.discMat.dispose();
      rig.rimMat.dispose();
    }
    this.qGardens.clear();

    for (const rig of this.dreamDimensions.values()) {
      this.scene.remove(rig.group);
      rig.floorMat.dispose();
      rig.domeMat.dispose();
      rig.borderMat.dispose();
    }
    this.dreamDimensions.clear();

    for (const rig of this.statusRigs.values()) {
      this.scene.remove(rig.group);
      rig.drowsyMat.dispose();
      if (rig.sleepOrb.material instanceof THREE.Material) rig.sleepOrb.material.dispose();
      rig.sleepOrb.geometry.dispose();
    }
    this.statusRigs.clear();

    this.particles.length = 0;
    this.particleGeo.setDrawRange(0, 0);
  }

  public dispose() {
    this.clear();
    this.scene.remove(this.particlePoints);
    this.particleGeo.dispose();
    (this.particlePoints.material as THREE.Material).dispose();

    this.sharedPlaneGeo.dispose();
    this.sharedDiscGeo.dispose();
    this.sharedRingGeo.dispose();
    this.sharedDomeGeo.dispose();
    this.sharedPetalGeo.dispose();
    this.sharedStarGeo.dispose();

    this.dreamMistTex.dispose();
    this.dreamEchoTex.dispose();
    this.particleTex.dispose();
    this.sleepZzzTex.dispose();
  }
}
