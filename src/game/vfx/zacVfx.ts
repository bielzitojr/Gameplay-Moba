import * as THREE from 'three';
import { BloodVfxSystem } from './bloodVfx';

interface TransientEffect {
  life: number;
  maxLife: number;
  mesh: THREE.Object3D;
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
  headColor: THREE.Color;
  tailColor: THREE.Color;
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  material: THREE.ShaderMaterial;
}

interface SpinVortexInstance {
  group: THREE.Group;
  outerBlade: THREE.Mesh;
  innerArc: THREE.Mesh;
  groundRing: THREE.Mesh;
  materials: THREE.ShaderMaterial[];
  spinAngle: number;
  lastSeenFrame: number;
}

interface ShellAuraInstance {
  group: THREE.Group;
  dome: THREE.Mesh;
  ringA: THREE.Mesh;
  ringB: THREE.Mesh;
  materials: THREE.ShaderMaterial[];
  lastSeenFrame: number;
}

function createRadialSoftTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.45, 'rgba(235, 235, 235, 0.72)');
  grad.addColorStop(1, 'rgba(180, 180, 180, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createCrescentGeometry(innerR: number, outerR: number, arcAngle: number, lift = 0): THREE.BufferGeometry {
  const segs = 28;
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
    const y = Math.sin(u * Math.PI) * lift;

    positions.push(s * rIn, y, c * rIn);
    positions.push(s * rOut, y, c * rOut);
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

function createArcBeamGeometry(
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
    const w = width * (0.25 + 0.75 * Math.sin(u * Math.PI));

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
 * Custom ShaderMaterial for sweeping crescent energy slashes & wind blades.
 */
function createSlashShaderMaterial(
  coreHex: number,
  edgeHex: number,
  opacity = 0.92
): THREE.ShaderMaterial {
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
        float blade = sin(vUv.y * 3.14159265);
        float sharpness = pow(blade, 0.75);
        float fade = 1.0 - smoothstep(0.55, 1.0, uProgress);
        float alpha = sweep * sharpness * fade * uOpacity;
        if (alpha < 0.02) discard;
        vec3 col = mix(uEdgeColor, uCoreColor, smoothstep(0.35, 0.92, vUv.y));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Custom ShaderMaterial for pulsing ground shockwave rings.
 */
function createShockwaveRingMaterial(colorHex: number, opacity = 0.85): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uProgress: { value: 0 },
      uOpacity: { value: opacity },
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
      uniform float uOpacity;
      uniform vec3 uColor;
      varying vec2 vUv;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float ringCenter = 0.74;
        float thickness = mix(0.24, 0.08, uProgress);
        float band = 1.0 - smoothstep(0.0, thickness, abs(r - ringCenter));
        float angleNoise = 0.85 + 0.15 * sin(atan(p.y, p.x) * 9.0 + uProgress * 8.0);
        float alpha = band * angleNoise * (1.0 - smoothstep(0.45, 1.0, uProgress)) * uOpacity;
        if (alpha < 0.02) discard;
        vec3 col = mix(uColor, vec3(1.0), band * 0.45 * (1.0 - uProgress));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Dedicated Real-Time VFX System for Zac — Tartaruga Ninja (`raku_turtle`).
 * Enhances Q, W, E, R, R2, basic slashes, and Passive Último Refúgio with
 * shader slashes, velocity ribbon trails, shockwaves, and BloodVfxSystem impacts.
 */
export class ZacVfxSystem {
  private scene: THREE.Scene;
  private bloodVfx: BloodVfxSystem;

  private softTex: THREE.CanvasTexture;
  private sharedPlaneGeo: THREE.PlaneGeometry;
  private sharedCrescentGeo: THREE.BufferGeometry;
  private sharedVerticalSpinGeo: THREE.BufferGeometry;
  private sharedDeflectGeo: THREE.BufferGeometry;
  private sharedSphereGeo: THREE.SphereGeometry;
  private sharedRingGeo: THREE.RingGeometry;

  private effects: TransientEffect[] = [];
  private trails = new Map<string, RibbonTrail>();
  private spinVortices = new Map<string, SpinVortexInstance>();
  private shellAuras = new Map<string, ShellAuraInstance>();
  private frameCounter = 0;

  constructor(scene: THREE.Scene, bloodVfx: BloodVfxSystem) {
    this.scene = scene;
    this.bloodVfx = bloodVfx;

    this.softTex = createRadialSoftTexture();
    this.sharedPlaneGeo = new THREE.PlaneGeometry(1, 1);
    this.sharedCrescentGeo = createCrescentGeometry(0.95, 1.85, Math.PI * 0.95, 0.12);
    this.sharedVerticalSpinGeo = createCrescentGeometry(1.55, 2.85, Math.PI * 1.18, 0.2);
    this.sharedDeflectGeo = new THREE.SphereGeometry(1.35, 22, 16, -Math.PI * 0.48, Math.PI * 0.96, 0.3, Math.PI * 0.68);
    this.sharedSphereGeo = new THREE.SphereGeometry(1.65, 24, 18);
    this.sharedRingGeo = new THREE.RingGeometry(1.55, 2.05, 36);
  }

  // ==================== Q — SHURIKEN PERFURANTE ====================

  public emitQThrow(x: number, z: number, dirX: number, dirZ: number): void {
    const yaw = Math.atan2(dirX, dirZ);

    // Sharp cyan-teal ninja release crescent
    const mat = createSlashShaderMaterial(0x99f6e4, 0x14b8a6, 0.95);
    const mesh = new THREE.Mesh(this.sharedCrescentGeo, mat);
    mesh.position.set(x + dirX * 0.55, 1.05, z + dirZ * 0.55);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = yaw;
    mesh.rotation.z = (Math.random() - 0.5) * 0.35;
    mesh.scale.set(0.8, 0.8, 0.8);
    mesh.renderOrder = 31;
    this.scene.add(mesh);

    this.effects.push({
      life: 0.24,
      maxLife: 0.24,
      mesh,
      update: (_dt, p) => {
        mat.uniforms.uProgress.value = p;
        const s = 0.78 + p * 0.42;
        mesh.scale.set(s, s, s);
      },
      dispose: () => {
        this.scene.remove(mesh);
        mat.dispose();
      },
    });

    this.spawnShockwaveRing(x, 0.1, z, 1.65, 0x2dd4bf, 0.26);
  }

  public emitQWallImpact(x: number, z: number, normalX: number, normalZ: number): void {
    this.spawnShockwaveRing(x, 0.95, z, 1.5, 0x2dd4bf, 0.3, Math.atan2(normalX, normalZ));

    // Metallic spark needles flying off stone wall
    const count = 9;
    for (let i = 0; i < count; i++) {
      const spreadAngle = Math.atan2(normalX, normalZ) + (Math.random() - 0.5) * 1.9;
      const spd = 4.5 + Math.random() * 6.5;
      const vx = Math.sin(spreadAngle) * spd;
      const vy = 1.6 + Math.random() * 4.5;
      const vz = Math.cos(spreadAngle) * spd;

      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0x99f6e4 : 0x38bdf8,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const spark = new THREE.Mesh(this.sharedPlaneGeo, mat);
      spark.position.set(x, 1.0, z);
      spark.scale.set(0.08, 0.34, 1);
      spark.renderOrder = 32;
      this.scene.add(spark);

      let px = x;
      let py = 1.0;
      let pz = z;
      let curVy = vy;

      this.effects.push({
        life: 0.28 + Math.random() * 0.12,
        maxLife: 0.38,
        mesh: spark,
        update: (dt, p, ) => {
          curVy -= 18 * dt;
          px += vx * dt;
          py = Math.max(0.08, py + curVy * dt);
          pz += vz * dt;
          spark.position.set(px, py, pz);
          mat.opacity = (1 - p) * 0.95;
          const sc = 1 - p * 0.55;
          spark.scale.set(0.08 * sc, 0.34 * sc, 1);
        },
        dispose: () => {
          this.scene.remove(spark);
          mat.dispose();
        },
      });
    }
  }

  public emitQEnemyImpact(
    x: number,
    z: number,
    dirX: number,
    dirZ: number
  ): void {
    this.bloodVfx.emit({
      position: { x, y: 1.05, z },
      direction: { x: dirX, y: 0.22, z: dirZ },
      spread: 0.8,
      intensity: 1.15,
      count: 14,
      speed: 1.05,
      scale: 0.95,
      emitSlashArc: true,
      slashRoll: (Math.random() - 0.5) * 0.5,
    });
    this.spawnShockwaveRing(x, 0.1, z, 2.0, 0x2dd4bf, 0.28);
  }

  // ==================== W — RETORNO CORTANTE ====================

  public emitWTeleport(
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
    attachedToEnemy: boolean
  ): void {
    // 1. Vanish smoke/shadow burst at origin
    this.spawnShockwaveRing(fromX, 0.12, fromZ, 2.1, 0x2dd4bf, 0.34);
    this.spawnSmokeSwirl(fromX, 0.85, fromZ, 0x0f766e, 1.3);

    // 2. Shadow-step slash ribbon connecting origin -> destination
    const p0 = new THREE.Vector3(fromX, 0.95, fromZ);
    const p1 = new THREE.Vector3(toX, 0.95, toZ);
    const dashGeo = createArcBeamGeometry(p0, p1, 0.45, 0.55, 16);
    const dashMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uProgress: { value: 0 },
        uHeadColor: { value: new THREE.Color(attachedToEnemy ? 0xf43f5e : 0x5eead4) },
        uTailColor: { value: new THREE.Color(0x0f766e) },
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
          float sweep = smoothstep(uProgress * 0.9 - 0.15, uProgress * 0.9 + 0.15, vUv.x);
          float alpha = edge * sweep * (1.0 - smoothstep(0.35, 1.0, uProgress)) * 0.9;
          if (alpha < 0.02) discard;
          vec3 col = mix(uTailColor, uHeadColor, vUv.x);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    const dashMesh = new THREE.Mesh(dashGeo, dashMat);
    dashMesh.renderOrder = 30;
    this.scene.add(dashMesh);
    this.effects.push({
      life: 0.34,
      maxLife: 0.34,
      mesh: dashMesh,
      update: (_dt, p) => {
        dashMat.uniforms.uProgress.value = p;
      },
      dispose: () => {
        this.scene.remove(dashMesh);
        dashGeo.dispose();
        dashMat.dispose();
      },
    });

    // 3. Arrival Burst
    if (attachedToEnemy) {
      const dx = toX - fromX;
      const dz = toZ - fromZ;
      const len = Math.hypot(dx, dz) || 1;
      const dir = { x: dx / len, y: 0.2, z: dz / len };

      // Twin X-shaped shuriken extraction cuts + visceral blood burst
      this.bloodVfx.emitSlashArc({ x: toX, y: 1.08, z: toZ }, dir, 1.25, 0.3, 0.68);
      this.bloodVfx.emitSlashArc({ x: toX, y: 1.08, z: toZ }, dir, 1.25, 0.3, -0.68);
      this.bloodVfx.emit({
        position: { x: toX, y: 1.05, z: toZ },
        direction: dir,
        spread: 1.05,
        intensity: 1.45,
        count: 20,
        speed: 1.15,
        scale: 1.1,
        emitSlashArc: false,
      });
      this.spawnShockwaveRing(toX, 0.12, toZ, 2.75, 0x34d399, 0.42);
    } else {
      this.spawnShockwaveRing(toX, 0.12, toZ, 2.4, 0x2dd4bf, 0.4);
      this.spawnSmokeSwirl(toX, 0.9, toZ, 0x2dd4bf, 1.45);
    }
  }

  // ==================== E — DANÇA DAS LÂMINAS ====================

  public syncChampionESpin(
    champId: string,
    active: boolean,
    x: number,
    y: number,
    z: number,
    facing: number,
    dt: number
  ): void {
    let inst = this.spinVortices.get(champId);
    if (!active) {
      if (inst) {
        this.destroySpinVortex(inst);
        this.spinVortices.delete(champId);
      }
      return;
    }

    if (!inst) {
      const group = new THREE.Group();
      const matOuter = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uCore: { value: new THREE.Color(0x99f6e4) },
          uEdge: { value: new THREE.Color(0x0d9488) },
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
            float streak = 0.65 + 0.35 * sin(vUv.x * 16.0 - uTime * 22.0);
            float alpha = trail * blade * streak * 0.78;
            if (alpha < 0.02) discard;
            vec3 col = mix(uEdge, uCore, smoothstep(0.4, 0.95, vUv.y));
            gl_FragColor = vec4(col, alpha);
          }
        `,
      });

      const outerBlade = new THREE.Mesh(this.sharedVerticalSpinGeo, matOuter);
      outerBlade.rotation.z = Math.PI * 0.5;
      outerBlade.rotation.x = Math.PI * 0.5;
      outerBlade.position.set(0, 1.25, 0.35);
      outerBlade.renderOrder = 30;

      const innerArc = new THREE.Mesh(this.sharedCrescentGeo, matOuter);
      innerArc.rotation.z = Math.PI * 0.5;
      innerArc.position.set(0, 1.2, 0.45);
      innerArc.scale.set(1.25, 1.25, 1.25);
      innerArc.renderOrder = 30;

      const matRing = createShockwaveRingMaterial(0x14b8a6, 0.45);
      const groundRing = new THREE.Mesh(this.sharedPlaneGeo, matRing);
      groundRing.rotation.x = -Math.PI / 2;
      groundRing.position.set(0, 0.1, 0);
      groundRing.scale.set(6.4, 6.4, 1);
      groundRing.renderOrder = 22;

      group.add(outerBlade, innerArc, groundRing);
      this.scene.add(group);

      inst = {
        group,
        outerBlade,
        innerArc,
        groundRing,
        materials: [matOuter, matRing],
        spinAngle: 0,
        lastSeenFrame: this.frameCounter,
      };
      this.spinVortices.set(champId, inst);
    }

    inst.lastSeenFrame = this.frameCounter;
    inst.spinAngle += dt * 19;
    inst.group.position.set(x, y, z);
    inst.group.rotation.y = facing;
    inst.outerBlade.rotation.x = inst.spinAngle;
    inst.innerArc.rotation.x = -inst.spinAngle * 1.15;
    inst.materials[0].uniforms.uTime.value += dt;
    inst.materials[1].uniforms.uProgress.value = (inst.spinAngle * 0.18) % 1.0;
  }

  public emitEHit(enemyX: number, enemyZ: number, zacX: number, zacZ: number): void {
    const dx = enemyX - zacX;
    const dz = enemyZ - zacZ;
    const len = Math.hypot(dx, dz) || 1;
    // Tangential spray perpendicular to Zac->Enemy vector for circular blade slice feel
    const tangX = -dz / len;
    const tangZ = dx / len;
    this.bloodVfx.emit({
      position: { x: enemyX, y: 1.05, z: enemyZ },
      direction: { x: tangX * 0.75 + (dx / len) * 0.35, y: 0.25, z: tangZ * 0.75 + (dz / len) * 0.35 },
      spread: 0.75,
      intensity: 1.05,
      count: 10,
      speed: 1.1,
      scale: 0.9,
      emitSlashArc: true,
      slashRoll: Math.PI * 0.44 + (Math.random() - 0.5) * 0.2,
    });
  }

  // ==================== R / R2 — SHURIKEN GIGANTE ====================

  public emitRLaunch(x: number, z: number, dirX: number, dirZ: number): void {
    this.spawnShockwaveRing(x, 0.14, z, 3.6, 0xf43f5e, 0.45);
    this.spawnSmokeSwirl(x, 0.55, z, 0xf43f5e, 1.85);

    const mat = createSlashShaderMaterial(0xfda4af, 0xe11d48, 0.95);
    const arc = new THREE.Mesh(this.sharedCrescentGeo, mat);
    arc.position.set(x + dirX * 0.9, 0.75, z + dirZ * 0.9);
    arc.rotation.y = Math.atan2(dirX, dirZ);
    arc.scale.set(1.65, 1.65, 1.65);
    arc.renderOrder = 31;
    this.scene.add(arc);

    this.effects.push({
      life: 0.32,
      maxLife: 0.32,
      mesh: arc,
      update: (_dt, p) => {
        mat.uniforms.uProgress.value = p;
        const s = 1.45 + p * 0.55;
        arc.scale.set(s, s, s);
      },
      dispose: () => {
        this.scene.remove(arc);
        mat.dispose();
      },
    });
  }

  public emitRHit(enemyX: number, enemyZ: number, dirX: number, dirZ: number): void {
    this.bloodVfx.emit({
      position: { x: enemyX, y: 1.05, z: enemyZ },
      direction: { x: dirX, y: 0.28, z: dirZ },
      spread: 0.95,
      intensity: 1.55,
      count: 22,
      speed: 1.25,
      scale: 1.15,
      emitSlashArc: true,
      slashRoll: (Math.random() > 0.5 ? 1 : -1) * (0.35 + Math.random() * 0.4),
    });
    this.spawnShockwaveRing(enemyX, 0.14, enemyZ, 2.8, 0xf43f5e, 0.35);
  }

  public emitRBackflip(
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
    projX: number,
    projZ: number
  ): void {
    // 1. Parabolic acrobatics jump ribbon
    const p0 = new THREE.Vector3(fromX, 0.9, fromZ);
    const p1 = new THREE.Vector3(toX, 0.65, toZ);
    const arcGeo = createArcBeamGeometry(p0, p1, 1.85, 0.45, 20);
    const arcMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uProgress: { value: 0 },
        uHead: { value: new THREE.Color(0x5eead4) },
        uTail: { value: new THREE.Color(0x0d9488) },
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
        uniform vec3 uHead;
        uniform vec3 uTail;
        varying vec2 vUv;
        void main() {
          float edge = sin(vUv.y * 3.14159265);
          float alpha = edge * (1.0 - smoothstep(0.35, 1.0, uProgress)) * 0.88;
          if (alpha < 0.02) discard;
          gl_FragColor = vec4(mix(uTail, uHead, vUv.x), alpha);
        }
      `,
    });
    const arcMesh = new THREE.Mesh(arcGeo, arcMat);
    arcMesh.renderOrder = 30;
    this.scene.add(arcMesh);
    this.effects.push({
      life: 0.45,
      maxLife: 0.45,
      mesh: arcMesh,
      update: (_dt, p) => {
        arcMat.uniforms.uProgress.value = p;
      },
      dispose: () => {
        this.scene.remove(arcMesh);
        arcGeo.dispose();
        arcMat.dispose();
      },
    });

    // 2. Landing & Giant Shuriken Overdrive rings
    this.spawnShockwaveRing(toX, 0.12, toZ, 2.3, 0x2dd4bf, 0.42);
    this.spawnShockwaveRing(projX, 0.14, projZ, 3.8, 0xf43f5e, 0.48);
  }

  // ==================== BASIC SLASH ====================

  public emitBasicSlash(x: number, z: number, targetX: number, targetZ: number): void {
    const dx = targetX - x;
    const dz = targetZ - z;
    const len = Math.hypot(dx, dz) || 1;
    const dir = { x: dx / len, y: 0.15, z: dz / len };

    const mat = createSlashShaderMaterial(0x99f6e4, 0x0d9488, 0.78);
    const arc = new THREE.Mesh(this.sharedCrescentGeo, mat);
    arc.position.set(x + dir.x * 0.3, 1.05, z + dir.z * 0.3);
    arc.rotation.order = 'YXZ';
    arc.rotation.y = Math.atan2(dir.x, dir.z);
    arc.rotation.z = (Math.random() - 0.5) * 0.55;
    arc.scale.set(0.9, 0.9, 0.9);
    arc.renderOrder = 30;
    this.scene.add(arc);

    this.effects.push({
      life: 0.2,
      maxLife: 0.2,
      mesh: arc,
      update: (_dt, p) => {
        mat.uniforms.uProgress.value = p;
      },
      dispose: () => {
        this.scene.remove(arc);
        mat.dispose();
      },
    });

    this.bloodVfx.emit({
      position: { x: targetX, y: 1.0, z: targetZ },
      direction: dir,
      spread: 0.9,
      intensity: 0.75,
      count: 7,
      speed: 0.85,
      scale: 0.8,
      emitFlipbook: false,
      emitSlashArc: false,
    });
  }

  // ==================== PASSIVE — ÚLTIMO REFÚGIO ====================

  public emitBackDeflect(x: number, z: number, facing: number): void {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uProgress: { value: 0 },
        uColor: { value: new THREE.Color(0x34d399) },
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
          float hexRipple = 0.6 + 0.4 * sin(vUv.x * 26.0 + vUv.y * 18.0 - uProgress * 16.0);
          float rim = pow(abs(vUv.x - 0.5) * 2.0, 1.5);
          float alpha = (0.35 + rim * 0.65) * hexRipple * (1.0 - smoothstep(0.25, 1.0, uProgress)) * 0.85;
          if (alpha < 0.02) discard;
          gl_FragColor = vec4(mix(uColor, vec3(0.85, 1.0, 0.92), rim * 0.5), alpha);
        }
      `,
    });

    const shield = new THREE.Mesh(this.sharedDeflectGeo, mat);
    shield.position.set(x, 1.05, z);
    shield.rotation.y = facing + Math.PI;
    shield.renderOrder = 31;
    this.scene.add(shield);

    this.effects.push({
      life: 0.3,
      maxLife: 0.3,
      mesh: shield,
      update: (_dt, p) => {
        mat.uniforms.uProgress.value = p;
        const s = 0.92 + p * 0.25;
        shield.scale.set(s, s, s);
      },
      dispose: () => {
        this.scene.remove(shield);
        mat.dispose();
      },
    });
  }

  public syncShellAura(
    champId: string,
    active: boolean,
    x: number,
    z: number,
    hpRatio: number,
    dt: number
  ): void {
    let inst = this.shellAuras.get(champId);
    if (!active) {
      if (inst) {
        this.destroyShellAura(inst);
        this.shellAuras.delete(champId);
      }
      return;
    }

    if (!inst) {
      const group = new THREE.Group();
      const domeMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uHpRatio: { value: 1 },
          uSafeCol: { value: new THREE.Color(0x10b981) },
          uDangerCol: { value: new THREE.Color(0xf59e0b) },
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
          uniform float uHpRatio;
          uniform vec3 uSafeCol;
          uniform vec3 uDangerCol;
          varying vec3 vNormal;
          varying vec3 vViewPos;
          varying vec2 vUv;
          void main() {
            vec3 n = normalize(vNormal);
            vec3 v = normalize(vViewPos);
            float fresnel = pow(1.0 - abs(dot(n, v)), 2.1);
            float scan = 0.65 + 0.35 * sin(vUv.y * 28.0 - uTime * 9.0);
            vec3 col = mix(uDangerCol, uSafeCol, clamp(uHpRatio, 0.0, 1.0));
            float alpha = (0.12 + fresnel * 0.68) * scan;
            gl_FragColor = vec4(col, alpha);
          }
        `,
      });

      const dome = new THREE.Mesh(this.sharedSphereGeo, domeMat);
      dome.position.y = 0.78;
      dome.renderOrder = 29;

      const ringMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color(0x34d399) },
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
            float pulse = 0.55 + 0.45 * sin(uTime * 7.0);
            gl_FragColor = vec4(uColor, 0.7 * pulse);
          }
        `,
      });

      const ringA = new THREE.Mesh(this.sharedRingGeo, ringMat);
      ringA.rotation.x = -Math.PI / 2;
      ringA.position.y = 0.14;
      ringA.renderOrder = 28;

      const ringB = new THREE.Mesh(this.sharedRingGeo, ringMat);
      ringB.position.y = 0.92;
      ringB.rotation.x = 0.48;
      ringB.scale.set(0.85, 0.85, 0.85);
      ringB.renderOrder = 29;

      group.add(dome, ringA, ringB);
      this.scene.add(group);

      inst = {
        group,
        dome,
        ringA,
        ringB,
        materials: [domeMat, ringMat],
        lastSeenFrame: this.frameCounter,
      };
      this.shellAuras.set(champId, inst);
    }

    inst.lastSeenFrame = this.frameCounter;
    inst.group.position.set(x, 0, z);
    inst.ringB.rotation.y += dt * 5.2;
    inst.ringB.rotation.z += dt * 2.8;
    inst.materials[0].uniforms.uTime.value += dt;
    inst.materials[0].uniforms.uHpRatio.value = hpRatio;
    inst.materials[1].uniforms.uTime.value += dt;
  }

  public emitShellRebirth(x: number, z: number): void {
    this.spawnShockwaveRing(x, 0.14, z, 4.2, 0x10b981, 0.58);
    this.spawnShockwaveRing(x, 0.55, z, 2.9, 0x99f6e4, 0.46);
    this.spawnSmokeSwirl(x, 1.0, z, 0x34d399, 2.0);
  }

  public emitShellDestroyed(x: number, z: number): void {
    this.bloodVfx.emit({
      position: { x, y: 0.9, z },
      intensity: 1.5,
      count: 22,
      speed: 1.2,
      scale: 1.15,
      emitSlashArc: false,
    });
    this.spawnShockwaveRing(x, 0.14, z, 3.2, 0xef4444, 0.48);
  }

  // ==================== CONTINUOUS PROJECTILE RIBBON TRAILS ====================

  public updateProjectileTrail(
    key: string,
    x: number,
    y: number,
    z: number,
    kind: 'raku_q' | 'raku_r',
    boosted = false
  ): void {
    let trail = this.trails.get(key);
    if (!trail) {
      const maxPoints = kind === 'raku_r' ? 14 : 9;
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

      const headColor = new THREE.Color(kind === 'raku_r' ? (boosted ? 0xfda4af : 0xf43f5e) : 0x5eead4);
      const tailColor = new THREE.Color(kind === 'raku_r' ? 0x881337 : 0x0f766e);

      const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uOpacity: { value: kind === 'raku_r' ? 0.85 : 0.72 },
          uHeadColor: { value: headColor },
          uTailColor: { value: tailColor },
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
            float fade = pow(1.0 - vUv.x, 1.45);
            float alpha = edge * fade * uOpacity;
            if (alpha < 0.02) discard;
            gl_FragColor = vec4(mix(uHeadColor, uTailColor, vUv.x), alpha);
          }
        `,
      });

      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = 26;
      this.scene.add(mesh);

      trail = {
        key,
        active: true,
        fadeLife: 0.25,
        maxFadeLife: 0.25,
        points: [new THREE.Vector3(x, y, z)],
        maxPoints,
        width: kind === 'raku_r' ? (boosted ? 1.55 : 1.2) : 0.42,
        headColor,
        tailColor,
        mesh,
        geometry,
        material,
      };
      this.trails.set(key, trail);
    }

    trail.active = true;
    trail.fadeLife = trail.maxFadeLife;
    if (kind === 'raku_r') {
      trail.width = boosted ? 1.65 : 1.22;
      trail.material.uniforms.uHeadColor.value.setHex(boosted ? 0xfda4af : 0xf43f5e);
    }
    trail.points.unshift(new THREE.Vector3(x, y, z));
    if (trail.points.length > trail.maxPoints) {
      trail.points.length = trail.maxPoints;
    }
  }

  // ==================== SHARED PRIMITIVE HELPERS ====================

  private spawnShockwaveRing(
    x: number,
    y: number,
    z: number,
    maxScale: number,
    colorHex: number,
    duration: number,
    wallYaw?: number
  ): void {
    const mat = createShockwaveRingMaterial(colorHex, 0.88);
    const mesh = new THREE.Mesh(this.sharedPlaneGeo, mat);
    mesh.position.set(x, y, z);
    if (wallYaw !== undefined) {
      mesh.rotation.y = wallYaw;
    } else {
      mesh.rotation.x = -Math.PI / 2;
    }
    mesh.scale.set(0.4, 0.4, 1);
    mesh.renderOrder = 29;
    this.scene.add(mesh);

    this.effects.push({
      life: duration,
      maxLife: duration,
      mesh,
      update: (_dt, p) => {
        mat.uniforms.uProgress.value = p;
        const s = 0.55 + (1 - Math.pow(1 - p, 2)) * maxScale;
        mesh.scale.set(s, s, 1);
      },
      dispose: () => {
        this.scene.remove(mesh);
        mat.dispose();
      },
    });
  }

  private spawnSmokeSwirl(x: number, y: number, z: number, colorHex: number, scale: number): void {
    const count = 4;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.softTex,
        color: colorHex,
        transparent: true,
        opacity: 0.58,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const puff = new THREE.Mesh(this.sharedPlaneGeo, mat);
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.6;
      const dist = 0.25 + Math.random() * 0.35;
      puff.position.set(x + Math.cos(angle) * dist, y + Math.random() * 0.35, z + Math.sin(angle) * dist);
      puff.scale.set(scale, scale, 1);
      puff.renderOrder = 27;
      this.scene.add(puff);

      const vx = Math.cos(angle) * 1.4;
      const vz = Math.sin(angle) * 1.4;
      this.effects.push({
        life: 0.36,
        maxLife: 0.36,
        mesh: puff,
        update: (dt, p) => {
          puff.position.x += vx * dt;
          puff.position.y += dt * 1.1;
          puff.position.z += vz * dt;
          const s = scale * (0.85 + p * 0.95);
          puff.scale.set(s, s, 1);
          mat.opacity = 0.58 * (1 - p);
        },
        dispose: () => {
          this.scene.remove(puff);
          mat.dispose();
        },
      });
    }
  }

  // ==================== FRAME UPDATE & CLEANUP ====================

  public update(dt: number, camera?: THREE.Camera): void {
    const safeDt = Math.min(0.05, Math.max(0.0001, dt));
    this.frameCounter++;

    // 1. Update transient effects
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      fx.life -= safeDt;
      if (fx.life <= 0) {
        fx.dispose();
        this.effects.splice(i, 1);
        continue;
      }
      const p = 1 - fx.life / fx.maxLife;
      if (camera && fx.mesh instanceof THREE.Mesh && fx.mesh.material instanceof THREE.MeshBasicMaterial && fx.mesh.material.map === this.softTex) {
        fx.mesh.quaternion.copy(camera.quaternion);
      }
      fx.update(safeDt, p);
    }

    // 2. Update & fade continuous projectile ribbon trails
    for (const [key, trail] of this.trails.entries()) {
      if (!trail.active) {
        trail.fadeLife -= safeDt;
        if (trail.fadeLife <= 0) {
          this.destroyTrail(trail);
          this.trails.delete(key);
          continue;
        }
      }
      // Mark inactive until next frame's updateProjectileTrail re-asserts active=true
      trail.active = false;

      const pts = trail.points;
      while (pts.length < trail.maxPoints) {
        pts.push(pts[pts.length - 1].clone());
      }

      const posAttr = trail.geometry.getAttribute('position') as THREE.BufferAttribute;
      const viewDir = camera
        ? new THREE.Vector3().subVectors(camera.position, pts[0]).normalize()
        : new THREE.Vector3(0, 1, 0);

      for (let k = 0; k < trail.maxPoints; k++) {
        const curr = pts[k];
        const prev = pts[Math.max(0, k - 1)];
        const next = pts[Math.min(trail.maxPoints - 1, k + 1)];
        const tangent = new THREE.Vector3().subVectors(prev, next);
        if (tangent.lengthSq() < 1e-5) tangent.set(0, 0, 1);
        tangent.normalize();
        const side = new THREE.Vector3().crossVectors(tangent, viewDir).normalize();
        const halfW = trail.width * 0.5 * (1 - k / (trail.maxPoints - 1));
        posAttr.setXYZ(k * 2, curr.x - side.x * halfW, curr.y - side.y * halfW, curr.z - side.z * halfW);
        posAttr.setXYZ(k * 2 + 1, curr.x + side.x * halfW, curr.y + side.y * halfW, curr.z + side.z * halfW);
      }
      posAttr.needsUpdate = true;

      const fadeRatio = trail.fadeLife / trail.maxFadeLife;
      trail.material.uniforms.uOpacity.value = (trail.width > 0.8 ? 0.85 : 0.72) * fadeRatio;
    }

    // 3. Prune stale E-spin or Shell auras if champion died/swapped mid-state
    for (const [id, inst] of this.spinVortices.entries()) {
      if (this.frameCounter - inst.lastSeenFrame > 2) {
        this.destroySpinVortex(inst);
        this.spinVortices.delete(id);
      }
    }
    for (const [id, inst] of this.shellAuras.entries()) {
      if (this.frameCounter - inst.lastSeenFrame > 2) {
        this.destroyShellAura(inst);
        this.shellAuras.delete(id);
      }
    }
  }

  private destroyTrail(trail: RibbonTrail): void {
    this.scene.remove(trail.mesh);
    trail.geometry.dispose();
    trail.material.dispose();
  }

  private destroySpinVortex(inst: SpinVortexInstance): void {
    this.scene.remove(inst.group);
    for (const m of inst.materials) m.dispose();
  }

  private destroyShellAura(inst: ShellAuraInstance): void {
    this.scene.remove(inst.group);
    for (const m of inst.materials) m.dispose();
  }

  public clear(): void {
    for (const fx of this.effects) fx.dispose();
    this.effects.length = 0;

    for (const trail of this.trails.values()) this.destroyTrail(trail);
    this.trails.clear();

    for (const inst of this.spinVortices.values()) this.destroySpinVortex(inst);
    this.spinVortices.clear();

    for (const inst of this.shellAuras.values()) this.destroyShellAura(inst);
    this.shellAuras.clear();
  }

  public dispose(): void {
    this.clear();
    this.softTex.dispose();
    this.sharedPlaneGeo.dispose();
    this.sharedCrescentGeo.dispose();
    this.sharedVerticalSpinGeo.dispose();
    this.sharedDeflectGeo.dispose();
    this.sharedSphereGeo.dispose();
    this.sharedRingGeo.dispose();
  }
}
