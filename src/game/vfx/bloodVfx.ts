import * as THREE from 'three';

/**
 * Configuration defaults for the reusable BloodVfxSystem.
 * All values can be overridden globally or per-emission via {@link BloodEmitOptions}.
 */
export interface BloodVfxConfig {
  /** Global visual intensity multiplier (0.2 - 2.5). Scales counts, shader contrast, and splash size. */
  intensity: number;
  /** Base number of droplets emitted per burst. */
  count: number;
  /** Multiplier applied to initial particle velocities. */
  speed: number;
  /** Multiplier applied to droplet, flipbook, slash mesh, and decal scale. */
  scale: number;
  /** Multiplier applied to particle, trail, and decal lifetimes. */
  duration: number;
  /** Downward gravitational acceleration in world units/s^2. */
  gravity: number;
  /** Ground plane Y elevation used for surface collision splashes and decals. */
  groundY: number;
  /** Maximum simultaneous active droplets (prevents frame drops in heavy combat). */
  maxDroplets: number;
  /** Maximum simultaneous ground decals. */
  maxDecals: number;
}

/**
 * Per-emission parameters allowing any champion ability, melee hit, or DoT tick
 * to customize the blood/bleeding VFX dynamically.
 */
export interface BloodEmitOptions {
  /** World-space origin of the blood emission. */
  position: { x: number; y: number; z: number };
  /** Optional normalized impact/spray direction. Omit for an irregular 360-degree burst. */
  direction?: { x: number; y?: number; z: number };
  /** Cone half-angle (radians) around `direction` when directional. Default: 0.85. */
  spread?: number;
  /** Intensity multiplier for this emission (default: config.intensity). */
  intensity?: number;
  /** Droplet count override for this emission. */
  count?: number;
  /** Velocity multiplier for this emission. */
  speed?: number;
  /** Size multiplier for this emission. */
  scale?: number;
  /** Lifetime multiplier for this emission. */
  duration?: number;
  /** Whether droplets colliding with the ground leave temporary blood decals. Default: true. */
  emitDecals?: boolean;
  /** Whether to emit an animated flipbook splash burst at the origin. Default: true. */
  emitFlipbook?: boolean;
  /** Whether to emit a stylized curved blood slash arc mesh at the impact. Default: false. */
  emitSlashArc?: boolean;
  /** Optional tilt (radians) for the blood slash arc mesh (e.g. diagonal / vertical / horizontal). */
  slashRoll?: number;
}

interface DropletParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  drag: number;
  baseScale: number;
  stretchFactor: number;
  rotation: number;
  spin: number;
  life: number;
  maxLife: number;
  isHeavy: boolean;
  hasBounced: boolean;
  emitDecalOnHit: boolean;
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  trailHistory: THREE.Vector3[];
  trailMesh?: THREE.Mesh;
  trailGeometry?: THREE.BufferGeometry;
  trailMaterial?: THREE.ShaderMaterial;
}

interface FlipbookBurst {
  life: number;
  maxLife: number;
  baseScale: number;
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
}

interface BloodSlashArc {
  life: number;
  maxLife: number;
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
}

interface BloodDecal {
  life: number;
  maxLife: number;
  fadeIn: number;
  targetScale: number;
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
}

const DEFAULT_CONFIG: BloodVfxConfig = {
  intensity: 1.0,
  count: 16,
  speed: 1.0,
  scale: 1.0,
  duration: 1.0,
  gravity: 22.0,
  groundY: 0.04,
  maxDroplets: 180,
  maxDecals: 64,
};

// Deterministic hash helper for organic procedural canvas generation
function pseudoNoise(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Generates an organic, asymmetric 4x4 spritesheet (16 frames) of an expanding
 * liquid blood splash breaking into ligaments and micro-droplets.
 */
function createBloodFlipbookTexture(): THREE.CanvasTexture {
  const cellSize = 128;
  const cols = 4;
  const canvas = document.createElement('canvas');
  canvas.width = cellSize * cols;
  canvas.height = cellSize * cols;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (let frame = 0; frame < 16; frame++) {
    const col = frame % cols;
    const row = Math.floor(frame / cols);
    const cx = col * cellSize + cellSize * 0.5;
    const cy = row * cellSize + cellSize * 0.5;
    const t = frame / 15; // 0 -> 1 animation progress

    ctx.save();
    ctx.translate(cx, cy);

    // Core irregular splash that expands and breaks apart over time
    const coreOpacity = Math.max(0, 1 - Math.pow(t, 1.55));
    const coreRadius = (10 + t * 34) * (1 - t * 0.22);

    if (coreOpacity > 0.02) {
      const lobeCount = 11;
      ctx.beginPath();
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        const n1 = Math.sin(a * 3 + frame * 0.15) * 0.22;
        const n2 = Math.cos(a * lobeCount * 0.5 + pseudoNoise(i + 7) * 6.28) * (0.18 + t * 0.25);
        const r = coreRadius * Math.max(0.25, 0.72 + n1 + n2);
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();

      // Use luminance in R channel + edge thickness in G channel for the custom GLSL shader
      const grad = ctx.createRadialGradient(0, 0, coreRadius * 0.08, 0, 0, coreRadius * 1.15);
      grad.addColorStop(0, `rgba(255, 255, 255, ${coreOpacity})`);
      grad.addColorStop(0.55, `rgba(210, 175, 175, ${coreOpacity * 0.9})`);
      grad.addColorStop(1, `rgba(90, 40, 40, 0)`);
      ctx.fillStyle = grad;
      ctx.fill();
    }

    // Irregular radiating liquid tendrils & detached satellite droplets
    const tendrilCount = 14;
    for (let k = 0; k < tendrilCount; k++) {
      const baseAngle = (k / tendrilCount) * Math.PI * 2 + pseudoNoise(k * 13 + 3) * 0.48;
      const dist = (14 + t * 44) * (0.65 + pseudoNoise(k * 29 + 5) * 0.55);
      const len = (10 + pseudoNoise(k * 41) * 14) * (1 - t * 0.55);
      const width = (4.8 + pseudoNoise(k * 19) * 3.8) * (1 - t * 0.65);
      const alpha = Math.max(0, (1 - Math.pow(t, 1.35)) * (0.55 + pseudoNoise(k * 7) * 0.45));

      if (alpha <= 0.02 || width <= 0.35) continue;

      ctx.save();
      ctx.rotate(baseAngle);
      ctx.beginPath();
      ctx.moveTo(dist - len * 0.7, 0);
      ctx.quadraticCurveTo(dist, -width, dist + len * 0.55, 0);
      ctx.quadraticCurveTo(dist, width, dist - len * 0.7, 0);
      ctx.closePath();
      ctx.fillStyle = `rgba(235, 220, 220, ${alpha})`;
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an organic teardrop / liquid splash droplet mask (never a solid circle).
 */
function createDropletMaskTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  ctx.save();
  ctx.translate(size * 0.5, size * 0.54);

  // Asymmetric tapered teardrop silhouette
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.44); // pointed tail
  ctx.bezierCurveTo(size * 0.16, -size * 0.16, size * 0.28, size * 0.04, size * 0.22, size * 0.24);
  ctx.bezierCurveTo(size * 0.16, size * 0.38, -size * 0.14, size * 0.39, -size * 0.21, size * 0.24);
  ctx.bezierCurveTo(-size * 0.27, size * 0.04, -size * 0.14, -size * 0.17, 0, -size * 0.44);
  ctx.closePath();

  const grad = ctx.createRadialGradient(-size * 0.04, size * 0.1, size * 0.03, 0, size * 0.05, size * 0.42);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.65, 'rgba(220, 220, 220, 0.92)');
  grad.addColorStop(1, 'rgba(120, 120, 120, 0)');
  ctx.fillStyle = grad;
  ctx.fill();

  // Tiny satellite micro-drop behind tail for breakup realism
  ctx.beginPath();
  ctx.ellipse(size * 0.03, -size * 0.46, size * 0.035, size * 0.055, 0.2, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(230, 230, 230, 0.75)';
  ctx.fill();

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an irregular multi-lobe floor blood splatter texture with satellite drops.
 */
function createDecalSplatterTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;

  // Main irregular puddle shape
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  const steps = 64;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const harmonic =
      Math.sin(a * 3 + 0.7) * 0.18 +
      Math.cos(a * 5 - 1.2) * 0.14 +
      Math.sin(a * 8 + 2.1) * 0.09;
    const r = size * (0.24 + harmonic * 0.22);
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();

  const g = ctx.createRadialGradient(-8, -6, 6, 0, 0, size * 0.34);
  g.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
  g.addColorStop(0.68, 'rgba(210, 210, 210, 0.92)');
  g.addColorStop(1, 'rgba(130, 130, 130, 0)');
  ctx.fillStyle = g;
  ctx.fill();

  // Radiating splatter fingers and detached micro-drops
  for (let i = 0; i < 18; i++) {
    const a = pseudoNoise(i * 17 + 2) * Math.PI * 2;
    const dist = size * (0.22 + pseudoNoise(i * 31 + 9) * 0.21);
    const rx = size * (0.018 + pseudoNoise(i * 43) * 0.036);
    const ry = rx * (1.3 + pseudoNoise(i * 53) * 1.4);
    ctx.save();
    ctx.translate(Math.cos(a) * dist, Math.sin(a) * dist);
    ctx.rotate(a + Math.PI * 0.5);
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(235, 235, 235, ${0.58 + pseudoNoise(i * 11) * 0.35})`;
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Creates a curved 3D crescent ribbon geometry for directional blood slash arcs.
 */
function createBloodSlashArcGeometry(innerR = 1.0, outerR = 1.65, arcAngle = Math.PI * 0.88): THREE.BufferGeometry {
  const segs = 22;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const theta = -arcAngle * 0.5 + u * arcAngle;
    // Taper ribbon width sharply at start and tip
    const taper = Math.sin(u * Math.PI);
    const width = (outerR - innerR) * (0.15 + 0.85 * Math.pow(taper, 0.7));
    const midR = (innerR + outerR) * 0.5;
    const rIn = midR - width * 0.45;
    const rOut = midR + width * 0.55;

    const c = Math.cos(theta);
    const s = Math.sin(theta);

    // Slight vertical wave so the slash reads well from top-down camera angles
    const yLift = Math.sin(u * Math.PI) * 0.16;

    positions.push(s * rIn, yLift, c * rIn);
    positions.push(s * rOut, yLift + 0.04, c * rOut);

    uvs.push(u, 0);
    uvs.push(u, 1);

    if (i < segs) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Independent, reusable Real-Time Stylized-Realistic Blood & Bleeding VFX System.
 * Combines GPU shader particles, animated 4x4 flipbook splashes, velocity-aligned droplet
 * trails, curved 3D blood slash meshes, and surface-collision blood decals.
 */
export class BloodVfxSystem {
  private scene: THREE.Scene;
  private config: BloodVfxConfig;

  private flipbookTex: THREE.CanvasTexture;
  private dropletTex: THREE.CanvasTexture;
  private decalTex: THREE.CanvasTexture;

  private sharedQuadGeo: THREE.PlaneGeometry;
  private sharedDecalGeo: THREE.PlaneGeometry;
  private sharedSlashGeo: THREE.BufferGeometry;

  private droplets: DropletParticle[] = [];
  private flipbooks: FlipbookBurst[] = [];
  private slashArcs: BloodSlashArc[] = [];
  private decals: BloodDecal[] = [];

  constructor(scene: THREE.Scene, config: Partial<BloodVfxConfig> = {}) {
    this.scene = scene;
    this.config = { ...DEFAULT_CONFIG, ...config };

    this.flipbookTex = createBloodFlipbookTexture();
    this.dropletTex = createDropletMaskTexture();
    this.decalTex = createDecalSplatterTexture();

    this.sharedQuadGeo = new THREE.PlaneGeometry(1, 1);
    this.sharedDecalGeo = new THREE.PlaneGeometry(1, 1);
    this.sharedSlashGeo = createBloodSlashArcGeometry();
  }

  /** Updates runtime configuration parameters dynamically. */
  public setConfig(partial: Partial<BloodVfxConfig>): void {
    Object.assign(this.config, partial);
  }

  /** Returns active element counts for diagnostics/tuning. */
  public getStats(): { droplets: number; flipbooks: number; slashes: number; decals: number } {
    return {
      droplets: this.droplets.length,
      flipbooks: this.flipbooks.length,
      slashes: this.slashArcs.length,
      decals: this.decals.length,
    };
  }

  /**
   * Emits a layered stylized-realistic blood burst at `options.position`.
   */
  public emit(options: BloodEmitOptions): void {
    const intensity = Math.max(0.2, options.intensity ?? this.config.intensity);
    const scaleMult = Math.max(0.25, options.scale ?? this.config.scale);
    const speedMult = Math.max(0.2, options.speed ?? this.config.speed);
    const durMult = Math.max(0.25, options.duration ?? this.config.duration);
    const emitDecals = options.emitDecals ?? true;
    const emitFlipbook = options.emitFlipbook ?? true;
    const emitSlashArc = options.emitSlashArc ?? false;

    const totalCount = Math.max(
      3,
      Math.round((options.count ?? this.config.count) * Math.min(1.8, 0.55 + intensity * 0.55))
    );

    const dir = options.direction
      ? new THREE.Vector3(options.direction.x, options.direction.y ?? 0.25, options.direction.z).normalize()
      : null;
    const spread = options.spread ?? 0.9;

    // 1. Animated Flipbook Core Splash
    if (emitFlipbook) {
      this.spawnFlipbookBurst(options.position, scaleMult * (0.85 + intensity * 0.35), 0.34 * durMult);
    }

    // 2. Curved 3D Blood Slash Mesh (for cutting impacts)
    if (emitSlashArc) {
      this.spawnBloodSlashArc(
        options.position,
        dir ?? new THREE.Vector3(0, 0, 1),
        scaleMult * (0.95 + intensity * 0.25),
        0.28 * durMult,
        options.slashRoll ?? (Math.random() - 0.5) * 0.65
      );
    }

    // 3. Particle Systems: Heavy Trailed Droplets + Fine High-Speed Irregular Spray
    const heavyCount = Math.max(2, Math.round(totalCount * 0.38));
    for (let i = 0; i < totalCount; i++) {
      if (this.droplets.length >= this.config.maxDroplets) {
        const oldest = this.droplets.shift()!;
        this.destroyDroplet(oldest);
      }

      const isHeavy = i < heavyCount;
      const vel = this.computeAsymmetricVelocity(dir, spread, isHeavy, speedMult);
      const baseScale = isHeavy
        ? (0.22 + Math.random() * 0.16) * scaleMult
        : (0.1 + Math.random() * 0.11) * scaleMult;
      const maxLife = (isHeavy ? 0.52 + Math.random() * 0.32 : 0.28 + Math.random() * 0.22) * durMult;

      this.spawnDroplet({
        x: options.position.x + (Math.random() - 0.5) * 0.22,
        y: Math.max(this.config.groundY + 0.08, options.position.y + (Math.random() - 0.5) * 0.24),
        z: options.position.z + (Math.random() - 0.5) * 0.22,
        vx: vel.x,
        vy: vel.y,
        vz: vel.z,
        drag: isHeavy ? 1.45 + Math.random() * 0.6 : 4.2 + Math.random() * 2.4,
        baseScale,
        stretchFactor: isHeavy ? 1.9 + Math.random() * 0.6 : 1.35 + Math.random() * 0.6,
        rotation: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 8,
        life: maxLife,
        maxLife,
        isHeavy,
        hasBounced: false,
        emitDecalOnHit: isHeavy && emitDecals,
      });
    }
  }

  /**
   * Convenience emitter for continuous bleeding DoT ticks.
   */
  public emitBleedTick(
    position: { x: number; y: number; z: number },
    stacks = 1,
    intensity = 1.0
  ): void {
    const clampedStacks = Math.max(1, Math.min(3, stacks));
    const angle = Math.random() * Math.PI * 2;
    this.emit({
      position: {
        x: position.x + (Math.random() - 0.5) * 0.35,
        y: position.y + (Math.random() - 0.5) * 0.25,
        z: position.z + (Math.random() - 0.5) * 0.35,
      },
      direction: { x: Math.cos(angle), y: 0.35, z: Math.sin(angle) },
      spread: 1.15,
      intensity: intensity * (0.55 + clampedStacks * 0.22),
      count: 5 + clampedStacks * 3,
      speed: 0.65 + clampedStacks * 0.12,
      scale: 0.72 + clampedStacks * 0.1,
      duration: 0.85,
      emitDecals: true,
      emitFlipbook: clampedStacks >= 2,
      emitSlashArc: false,
    });
  }

  /**
   * Emits a curved 3D blood slash arc independently (useful for blade sweeps & extractions).
   */
  public emitSlashArc(
    position: { x: number; y: number; z: number },
    direction: { x: number; y?: number; z: number },
    scale = 1.0,
    duration = 0.28,
    roll = 0
  ): void {
    const dir = new THREE.Vector3(direction.x, direction.y ?? 0, direction.z);
    if (dir.lengthSq() < 0.0001) dir.set(0, 0, 1);
    dir.normalize();
    this.spawnBloodSlashArc(position, dir, scale * this.config.scale, duration * this.config.duration, roll);
  }

  private computeAsymmetricVelocity(
    dir: THREE.Vector3 | null,
    spread: number,
    isHeavy: boolean,
    speedMult: number
  ): THREE.Vector3 {
    const speedBase = isHeavy ? 4.2 + Math.random() * 4.4 : 6.0 + Math.random() * 6.5;
    const speed = speedBase * speedMult;

    if (dir) {
      // Perturb direction inside an irregular weighted cone
      const yaw = (Math.random() - 0.5) * 2 * spread;
      const pitch = (Math.random() - 0.25) * spread * 0.9;
      const baseYaw = Math.atan2(dir.x, dir.z) + yaw;
      const horiz = Math.cos(pitch);
      const vy = (dir.y + Math.sin(pitch) + (isHeavy ? 0.55 : 0.28)) * speed * 0.62;
      return new THREE.Vector3(
        Math.sin(baseYaw) * horiz * speed,
        Math.max(1.2, vy),
        Math.cos(baseYaw) * horiz * speed
      );
    }

    const theta = Math.random() * Math.PI * 2;
    const upBias = isHeavy ? 0.45 + Math.random() * 0.55 : 0.15 + Math.random() * 0.65;
    const horiz = Math.sqrt(Math.max(0.1, 1 - upBias * upBias * 0.4));
    return new THREE.Vector3(
      Math.cos(theta) * horiz * speed,
      upBias * speed * 0.95,
      Math.sin(theta) * horiz * speed
    );
  }

  private spawnFlipbookBurst(
    pos: { x: number; y: number; z: number },
    scale: number,
    maxLife: number
  ): void {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uMap: { value: this.flipbookTex },
        uFrame: { value: 0 },
        uOpacity: { value: 0.95 },
        uColorCore: { value: new THREE.Color(0xef4444) },
        uColorDark: { value: new THREE.Color(0x7f1d1d) },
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
        uniform float uOpacity;
        uniform vec3 uColorCore;
        uniform vec3 uColorDark;
        varying vec2 vUv;

        void main() {
          float idx = floor(clamp(uFrame, 0.0, 15.0));
          float col = mod(idx, 4.0);
          float row = floor(idx / 4.0);
          vec2 cellUv = vec2((col + vUv.x) / 4.0, 1.0 - (row + 1.0 - vUv.y) / 4.0);
          vec4 tex = texture2D(uMap, cellUv);
          float mask = tex.a * tex.r;
          if (mask < 0.03) discard;
          vec3 colOut = mix(uColorDark, uColorCore, smoothstep(0.22, 0.92, tex.r));
          // Subtle wet specular highlight near bright center
          colOut += vec3(0.32, 0.08, 0.08) * smoothstep(0.78, 1.0, tex.r);
          gl_FragColor = vec4(colOut, mask * uOpacity);
        }
      `,
    });

    const mesh = new THREE.Mesh(this.sharedQuadGeo, mat);
    mesh.position.set(pos.x, pos.y, pos.z);
    mesh.rotation.z = Math.random() * Math.PI * 2;
    mesh.scale.set(scale * 1.45, scale * 1.45, 1);
    mesh.renderOrder = 28;
    this.scene.add(mesh);

    this.flipbooks.push({
      life: maxLife,
      maxLife,
      baseScale: scale * 1.45,
      mesh,
      material: mat,
    });
  }

  private spawnBloodSlashArc(
    pos: { x: number; y: number; z: number },
    dir: THREE.Vector3,
    scale: number,
    maxLife: number,
    roll: number
  ): void {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uProgress: { value: 0 },
        uOpacity: { value: 0.95 },
        uBrightColor: { value: new THREE.Color(0xf87171) },
        uMidColor: { value: new THREE.Color(0xdc2626) },
        uDarkColor: { value: new THREE.Color(0x450a0a) },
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
        uniform vec3 uBrightColor;
        uniform vec3 uMidColor;
        uniform vec3 uDarkColor;
        varying vec2 vUv;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }

        void main() {
          // Sweep head forward and erode tail behind
          float head = min(1.25, uProgress * 2.1 + 0.15);
          float tail = max(0.0, uProgress * 1.45 - 0.35);
          float sweepMask = smoothstep(tail, tail + 0.18, vUv.x) * (1.0 - smoothstep(head - 0.14, head, vUv.x));

          // Liquid breakup along radial thickness (vUv.y)
          float noise = hash(floor(vUv * vec2(26.0, 10.0))) * 0.35 + sin(vUv.x * 24.0) * 0.12;
          float edgeMask = smoothstep(0.05, 0.28, vUv.y) * (1.0 - smoothstep(0.68 - uProgress * 0.25, 1.0, vUv.y + noise * 0.25));
          float alpha = sweepMask * edgeMask * (1.0 - smoothstep(0.58, 1.0, uProgress)) * uOpacity;
          if (alpha < 0.02) discard;

          vec3 baseCol = mix(uDarkColor, uMidColor, smoothstep(0.15, 0.72, vUv.y));
          float rim = smoothstep(0.62, 0.95, vUv.y) * (1.0 - uProgress * 0.6);
          vec3 finalCol = mix(baseCol, uBrightColor, rim);
          gl_FragColor = vec4(finalCol, alpha);
        }
      `,
    });

    const mesh = new THREE.Mesh(this.sharedSlashGeo, mat);
    mesh.position.set(pos.x, pos.y, pos.z);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = Math.atan2(dir.x, dir.z);
    mesh.rotation.z = roll;
    mesh.scale.set(scale, scale, scale);
    mesh.renderOrder = 30;
    this.scene.add(mesh);

    this.slashArcs.push({
      life: maxLife,
      maxLife,
      mesh,
      material: mat,
    });
  }

  private spawnDroplet(opts: Omit<DropletParticle, 'mesh' | 'material' | 'trailHistory' | 'trailMesh' | 'trailGeometry' | 'trailMaterial'>): void {
    const shadeRoll = Math.random();
    const coreColor = shadeRoll < 0.35 ? 0xef4444 : shadeRoll < 0.75 ? 0xdc2626 : 0xb91c1c;
    const edgeColor = shadeRoll < 0.5 ? 0x7f1d1d : 0x450a0a;

    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uMap: { value: this.dropletTex },
        uOpacity: { value: 0.94 },
        uDissolve: { value: 0.0 },
        uCoreColor: { value: new THREE.Color(coreColor) },
        uEdgeColor: { value: new THREE.Color(edgeColor) },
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
        uniform float uOpacity;
        uniform float uDissolve;
        uniform vec3 uCoreColor;
        uniform vec3 uEdgeColor;
        varying vec2 vUv;

        void main() {
          vec4 tex = texture2D(uMap, vUv);
          float alpha = smoothstep(uDissolve, uDissolve + 0.25, tex.a * tex.r);
          if (alpha < 0.02) discard;
          vec3 col = mix(uEdgeColor, uCoreColor, smoothstep(0.25, 0.9, tex.r));
          // Specular wet glint on droplet bulge
          float glint = smoothstep(0.84, 0.99, tex.r) * (1.0 - vUv.y * 0.4);
          col += vec3(0.35, 0.12, 0.12) * glint;
          gl_FragColor = vec4(col, alpha * uOpacity);
        }
      `,
    });

    const mesh = new THREE.Mesh(this.sharedQuadGeo, material);
    mesh.position.set(opts.x, opts.y, opts.z);
    mesh.scale.set(opts.baseScale, opts.baseScale * opts.stretchFactor, 1);
    mesh.renderOrder = 29;
    this.scene.add(mesh);

    const particle: DropletParticle = {
      ...opts,
      mesh,
      material,
      trailHistory: [new THREE.Vector3(opts.x, opts.y, opts.z)],
    };

    if (opts.isHeavy) {
      const trailSegs = 6;
      const positions = new Float32Array(trailSegs * 2 * 3);
      const uvs = new Float32Array(trailSegs * 2 * 2);
      const indices: number[] = [];
      for (let i = 0; i < trailSegs; i++) {
        const u = i / (trailSegs - 1);
        uvs[i * 4] = u;
        uvs[i * 4 + 1] = 0;
        uvs[i * 4 + 2] = u;
        uvs[i * 4 + 3] = 1;
        if (i < trailSegs - 1) {
          const b = i * 2;
          indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
      }
      const trailGeo = new THREE.BufferGeometry();
      trailGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      trailGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      trailGeo.setIndex(indices);

      const trailMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uOpacity: { value: 0.72 },
          uHeadColor: { value: new THREE.Color(0xdc2626) },
          uTailColor: { value: new THREE.Color(0x450a0a) },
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
            float fade = (1.0 - vUv.x) * (1.0 - vUv.x);
            float alpha = edge * fade * uOpacity;
            if (alpha < 0.02) discard;
            vec3 col = mix(uHeadColor, uTailColor, vUv.x);
            gl_FragColor = vec4(col, alpha);
          }
        `,
      });

      const trailMesh = new THREE.Mesh(trailGeo, trailMat);
      trailMesh.frustumCulled = false;
      trailMesh.renderOrder = 27;
      this.scene.add(trailMesh);

      particle.trailGeometry = trailGeo;
      particle.trailMaterial = trailMat;
      particle.trailMesh = trailMesh;
    }

    this.droplets.push(particle);
  }

  private spawnDecal(x: number, z: number, scale: number, duration: number): void {
    if (this.decals.length >= this.config.maxDecals) {
      const oldest = this.decals.shift()!;
      this.scene.remove(oldest.mesh);
      oldest.material.dispose();
    }

    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uMap: { value: this.decalTex },
        uOpacity: { value: 0.86 },
        uErosion: { value: 0.0 },
        uFreshColor: { value: new THREE.Color(0xb91c1c) },
        uDryColor: { value: new THREE.Color(0x450a0a) },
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
        uniform float uOpacity;
        uniform float uErosion;
        uniform vec3 uFreshColor;
        uniform vec3 uDryColor;
        varying vec2 vUv;

        void main() {
          vec4 tex = texture2D(uMap, vUv);
          float alpha = smoothstep(uErosion, uErosion + 0.22, tex.a * tex.r);
          if (alpha < 0.02) discard;
          // Dark coagulated core with glossy crimson rim
          vec3 col = mix(uFreshColor, uDryColor, smoothstep(0.3, 0.92, tex.r) * 0.65 + uErosion * 0.35);
          float wetRim = smoothstep(0.62, 0.88, tex.r) * (1.0 - uErosion);
          col += vec3(0.18, 0.03, 0.03) * wetRim;
          gl_FragColor = vec4(col, alpha * uOpacity);
        }
      `,
    });

    const mesh = new THREE.Mesh(this.sharedDecalGeo, material);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.random() * Math.PI * 2;
    const jitterScale = scale * (0.75 + Math.random() * 0.6);
    mesh.position.set(x, this.config.groundY + 0.008 + Math.random() * 0.004, z);
    mesh.scale.set(jitterScale * 0.3, jitterScale * 0.3, 1);
    mesh.renderOrder = 14;
    this.scene.add(mesh);

    this.decals.push({
      life: duration,
      maxLife: duration,
      fadeIn: 0.12,
      targetScale: jitterScale,
      mesh,
      material,
    });
  }

  /**
   * Advances all active particles, trails, flipbook bursts, slash arcs, and decals.
   * Must be called once per frame with `dt` in seconds (and the active camera for billboarding).
   */
  public update(dt: number, camera?: THREE.Camera): void {
    const safeDt = Math.min(0.05, Math.max(0.0001, dt));

    // 1. Update Droplets & Trails
    for (let i = this.droplets.length - 1; i >= 0; i--) {
      const p = this.droplets[i];
      p.life -= safeDt;

      // Gravity & nonlinear air drag
      p.vy -= this.config.gravity * safeDt;
      const dragFactor = Math.max(0, 1 - p.drag * safeDt);
      p.vx *= dragFactor;
      p.vz *= dragFactor;

      p.x += p.vx * safeDt;
      p.y += p.vy * safeDt;
      p.z += p.vz * safeDt;

      // Ground collision: secondary micro-splatter bounce + floor blood decal
      if (p.y <= this.config.groundY) {
        p.y = this.config.groundY + 0.01;
        if (!p.hasBounced) {
          p.hasBounced = true;
          if (p.emitDecalOnHit) {
            this.spawnDecal(p.x, p.z, p.baseScale * 3.1, 4.2 * this.config.duration);
            this.spawnSecondarySplash(p.x, p.z, p.baseScale);
          }
          // Dampen rebound for low secondary hop
          p.vy = Math.abs(p.vy) * 0.24 + 0.6;
          p.vx *= 0.42;
          p.vz *= 0.42;
          p.life = Math.min(p.life, 0.16);
        } else {
          p.life = 0;
        }
      }

      if (p.life <= 0) {
        this.destroyDroplet(p);
        this.droplets.splice(i, 1);
        continue;
      }

      const progress = 1 - p.life / p.maxLife;
      const speedMag = Math.hypot(p.vx, p.vy, p.vz);

      p.mesh.position.set(p.x, p.y, p.z);
      if (camera) {
        p.mesh.quaternion.copy(camera.quaternion);
      }

      // Align droplet elongation to flight angle in screen space / fallback spin
      p.rotation += p.spin * safeDt * (1 - progress * 0.5);
      if (camera) {
        const velScreen = new THREE.Vector3(p.vx, p.vy, p.vz).projectOnPlane(
          new THREE.Vector3(0, 0, 1).applyQuaternion(camera.quaternion)
        );
        const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
        const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
        const sx = velScreen.dot(camRight);
        const sy = velScreen.dot(camUp);
        if (Math.hypot(sx, sy) > 0.2) {
          p.mesh.rotateZ(Math.atan2(sy, sx) - Math.PI * 0.5);
        } else {
          p.mesh.rotateZ(p.rotation);
        }
      }

      const speedStretch = 1 + Math.min(1.4, speedMag * 0.1);
      const shrink = 1 - Math.pow(progress, 2.2) * 0.45;
      p.mesh.scale.set(p.baseScale * shrink, p.baseScale * p.stretchFactor * speedStretch * shrink, 1);

      // Smooth fade & organic edge erosion
      p.material.uniforms.uOpacity.value = 0.94 * (1 - Math.pow(progress, 1.8));
      p.material.uniforms.uDissolve.value = Math.max(0, (progress - 0.45) / 0.55) * 0.72;

      // Update tapered velocity ribbon trail for heavy droplets
      if (p.trailMesh && p.trailGeometry && p.trailMaterial) {
        p.trailHistory.unshift(new THREE.Vector3(p.x, p.y, p.z));
        const maxPts = 6;
        if (p.trailHistory.length > maxPts) p.trailHistory.length = maxPts;
        while (p.trailHistory.length < maxPts) {
          p.trailHistory.push(p.trailHistory[p.trailHistory.length - 1].clone());
        }

        const posAttr = p.trailGeometry.getAttribute('position') as THREE.BufferAttribute;
        const viewDir = camera
          ? new THREE.Vector3().subVectors(camera.position, p.trailHistory[0]).normalize()
          : new THREE.Vector3(0, 1, 0);

        for (let k = 0; k < maxPts; k++) {
          const curr = p.trailHistory[k];
          const next = p.trailHistory[Math.min(maxPts - 1, k + 1)];
          const prev = p.trailHistory[Math.max(0, k - 1)];
          const tangent = new THREE.Vector3().subVectors(prev, next);
          if (tangent.lengthSq() < 1e-5) tangent.set(p.vx, p.vy, p.vz);
          tangent.normalize();
          const side = new THREE.Vector3().crossVectors(tangent, viewDir).normalize();
          const halfW = p.baseScale * 0.32 * (1 - k / (maxPts - 1));

          posAttr.setXYZ(k * 2, curr.x - side.x * halfW, curr.y - side.y * halfW, curr.z - side.z * halfW);
          posAttr.setXYZ(k * 2 + 1, curr.x + side.x * halfW, curr.y + side.y * halfW, curr.z + side.z * halfW);
        }
        posAttr.needsUpdate = true;
        p.trailMaterial.uniforms.uOpacity.value = 0.72 * (1 - progress);
      }
    }

    // 2. Update Flipbook Animated Sprites
    for (let i = this.flipbooks.length - 1; i >= 0; i--) {
      const f = this.flipbooks[i];
      f.life -= safeDt;
      if (f.life <= 0) {
        this.scene.remove(f.mesh);
        f.material.dispose();
        this.flipbooks.splice(i, 1);
        continue;
      }
      const progress = 1 - f.life / f.maxLife;
      if (camera) f.mesh.quaternion.copy(camera.quaternion);
      const s = f.baseScale * (0.72 + progress * 0.55);
      f.mesh.scale.set(s, s, 1);
      f.material.uniforms.uFrame.value = Math.min(15, progress * 16);
      f.material.uniforms.uOpacity.value = 0.95 * (1 - Math.pow(progress, 2.0));
    }

    // 3. Update Curved 3D Blood Slash Arcs
    for (let i = this.slashArcs.length - 1; i >= 0; i--) {
      const a = this.slashArcs[i];
      a.life -= safeDt;
      if (a.life <= 0) {
        this.scene.remove(a.mesh);
        a.material.dispose();
        this.slashArcs.splice(i, 1);
        continue;
      }
      const progress = 1 - a.life / a.maxLife;
      a.material.uniforms.uProgress.value = progress;
    }

    // 4. Update Ground Blood Decals
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const d = this.decals[i];
      d.life -= safeDt;
      if (d.life <= 0) {
        this.scene.remove(d.mesh);
        d.material.dispose();
        this.decals.splice(i, 1);
        continue;
      }
      const elapsed = d.maxLife - d.life;
      const spreadT = Math.min(1, elapsed / d.fadeIn);
      const s = d.targetScale * (0.38 + 0.62 * (1 - Math.pow(1 - spreadT, 2)));
      d.mesh.scale.set(s, s, 1);

      const fadeProgress = Math.max(0, 1 - d.life / Math.min(1.4, d.maxLife * 0.45));
      d.material.uniforms.uOpacity.value = 0.84 * (1 - fadeProgress);
      d.material.uniforms.uErosion.value = fadeProgress * 0.78;
    }
  }

  private spawnSecondarySplash(x: number, z: number, parentScale: number): void {
    const subCount = 2;
    for (let i = 0; i < subCount; i++) {
      if (this.droplets.length >= this.config.maxDroplets) break;
      const a = Math.random() * Math.PI * 2;
      const spd = 1.6 + Math.random() * 2.1;
      const maxLife = 0.16 + Math.random() * 0.1;
      this.spawnDroplet({
        x,
        y: this.config.groundY + 0.04,
        z,
        vx: Math.cos(a) * spd,
        vy: 1.8 + Math.random() * 1.4,
        vz: Math.sin(a) * spd,
        drag: 4.5,
        baseScale: parentScale * (0.38 + Math.random() * 0.2),
        stretchFactor: 1.35,
        rotation: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 10,
        life: maxLife,
        maxLife,
        isHeavy: false,
        hasBounced: true,
        emitDecalOnHit: false,
      });
    }
  }

  private destroyDroplet(p: DropletParticle): void {
    this.scene.remove(p.mesh);
    p.material.dispose();
    if (p.trailMesh) this.scene.remove(p.trailMesh);
    if (p.trailGeometry) p.trailGeometry.dispose();
    if (p.trailMaterial) p.trailMaterial.dispose();
  }

  /** Clears all active effects without destroying shared GPU assets. */
  public clear(): void {
    for (const p of this.droplets) this.destroyDroplet(p);
    this.droplets.length = 0;

    for (const f of this.flipbooks) {
      this.scene.remove(f.mesh);
      f.material.dispose();
    }
    this.flipbooks.length = 0;

    for (const a of this.slashArcs) {
      this.scene.remove(a.mesh);
      a.material.dispose();
    }
    this.slashArcs.length = 0;

    for (const d of this.decals) {
      this.scene.remove(d.mesh);
      d.material.dispose();
    }
    this.decals.length = 0;
  }

  /** Disposes all GPU geometries, textures, and shader materials. */
  public dispose(): void {
    this.clear();
    this.sharedQuadGeo.dispose();
    this.sharedDecalGeo.dispose();
    this.sharedSlashGeo.dispose();
    this.flipbookTex.dispose();
    this.dropletTex.dispose();
    this.decalTex.dispose();
  }
}
