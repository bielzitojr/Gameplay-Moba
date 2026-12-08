import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { ChampionId, Team } from './types';
import { ProceduralTextures } from './textures';
import espantalhoUrl from '../../espantalho.glb?url';
import bonecoPadraoUrl from '../../boneco padrão de testes.glb?url';

/**
 * Modular 3D Character & Prop Model Builders.
 * All 10 champions use the imported `boneco padrão de testes.glb` SkinnedMesh rig
 * (pivoted at bottom-center y = 0, facing +Z), preserving only champion transformations
 * (Taiga Tigresa, Raku Casco Retraído, Rei Zumbi Montaria Espectral).
 */

export interface BonePoseBinding {
  bone: THREE.Object3D;
  restQuat: THREE.Quaternion;
  localX: THREE.Vector3;
  localY: THREE.Vector3;
  localZ: THREE.Vector3;
}

export interface BaseBipedRig {
  bodyGroup: THREE.Group;
  hips: BonePoseBinding | null;
  spine: BonePoseBinding | null;
  spine1: BonePoseBinding | null;
  spine2: BonePoseBinding | null;
  head: BonePoseBinding | null;
  leftShoulder: BonePoseBinding | null;
  leftArm: BonePoseBinding | null;
  leftForeArm: BonePoseBinding | null;
  rightShoulder: BonePoseBinding | null;
  rightArm: BonePoseBinding | null;
  rightForeArm: BonePoseBinding | null;
  leftUpLeg: BonePoseBinding | null;
  leftLeg: BonePoseBinding | null;
  rightUpLeg: BonePoseBinding | null;
  rightLeg: BonePoseBinding | null;
  leftFoot: BonePoseBinding | null;
  rightFoot: BonePoseBinding | null;
  rightHandSocket: THREE.Group;
  backSocket: THREE.Group;
  rightHandBoneSocket?: THREE.Group;
  backBoneSocket?: THREE.Group;
  neckBone?: THREE.Object3D;
  leftHandBone?: THREE.Object3D;
  leftPalmBone?: THREE.Object3D;
  rightHandBone?: THREE.Object3D;
  rightPalmBone?: THREE.Object3D;
  leftFootBone?: THREE.Object3D;
  rightFootBone?: THREE.Object3D;
  materials: THREE.MeshStandardMaterial[];
  baseEmissives: THREE.Color[];
}

export interface GolemRig extends BaseBipedRig {
  shieldAura: THREE.Mesh;
}

export interface RakuRig extends BaseBipedRig {
  backShuriken: THREE.Group;
  frontSpinShuriken: THREE.Group;
  retractedShell: THREE.Group;
}

export interface TaigaRig extends BaseBipedRig {
  humanGroup: THREE.Group;
  tigerGroup: THREE.Group;
  tigerLegs: THREE.Group[];
  shieldOrb: THREE.Mesh;
}

export interface ZombieKingRig extends BaseBipedRig {
  swordMesh: THREE.Group;
  tridentMesh: THREE.Group;
  lanceMesh: THREE.Group;
  mountGroup: THREE.Group;
  enchantGlow: THREE.Mesh;
}

export interface DesertMonkRig extends BaseBipedRig {
  sandShieldOrbit: THREE.Group;
}

export interface MartinsRig extends BaseBipedRig {
  guardAura: THREE.Mesh;
  rodaRing: THREE.Mesh;
}

export interface ArianaRig extends BaseBipedRig {
  dreamOrb: THREE.Mesh;
  dreamHalo: THREE.Mesh;
}

// Pre-allocated math helpers for zero-GC bone pose application
const _qRotZ = new THREE.Quaternion();
const _qRotX = new THREE.Quaternion();
const _qRotY = new THREE.Quaternion();
const _tmpQuat = new THREE.Quaternion();
const _tmpScale = new THREE.Vector3();

/**
 * Applies model-space Euler rotations (Z first, then X, then Y) to a Mixamo BonePoseBinding.
 */
export function setBonePose(
  binding: BonePoseBinding | null,
  rotX: number,
  rotY: number,
  rotZ: number
): void {
  if (!binding) return;
  _qRotZ.setFromAxisAngle(binding.localZ, rotZ);
  _qRotX.setFromAxisAngle(binding.localX, rotX);
  _qRotY.setFromAxisAngle(binding.localY, rotY);
  binding.bone.quaternion
    .copy(binding.restQuat)
    .multiply(_qRotY)
    .multiply(_qRotX)
    .multiply(_qRotZ);
}

function addGroundBase(root: THREE.Group, team: Team, radius: number, textures: ProceduralTextures) {
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2.4, radius * 2.4),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.48,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  root.add(shadow);

  const teamRing = new THREE.Mesh(
    new THREE.RingGeometry(radius * 0.92, radius * 1.08, 32),
    new THREE.MeshBasicMaterial({
      color: team === 'blue' ? 0x38bdf8 : 0xef4444,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.6,
    })
  );
  teamRing.rotation.x = -Math.PI / 2;
  teamRing.position.y = 0.03;
  root.add(teamRing);
}

export function createShurikenMesh(scale = 1, glowColor = 0x2dd4bf): THREE.Group {
  const group = new THREE.Group();

  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0xd1d5db,
    metalness: 0.9,
    roughness: 0.22,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    metalness: 0.5,
    roughness: 0.55,
    emissive: glowColor,
    emissiveIntensity: 0.65,
  });

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.22 * scale, 0.22 * scale, 0.08 * scale, 16), coreMat);
  group.add(hub);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.24 * scale, 0.04 * scale, 8, 20), bladeMat);
  rim.rotation.x = Math.PI / 2;
  group.add(rim);

  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(0.18 * scale, -0.08 * scale);
  bladeShape.lineTo(0.75 * scale, -0.02 * scale);
  bladeShape.lineTo(0.95 * scale, 0.12 * scale);
  bladeShape.lineTo(0.32 * scale, 0.2 * scale);
  bladeShape.closePath();

  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.04 * scale,
    bevelEnabled: true,
    bevelThickness: 0.015 * scale,
    bevelSize: 0.015 * scale,
    bevelSegments: 2,
  });
  bladeGeo.rotateX(Math.PI / 2);
  bladeGeo.translate(0, 0.02 * scale, 0);

  for (let i = 0; i < 4; i++) {
    const blade = new THREE.Mesh(bladeGeo, bladeMat);
    blade.rotation.y = (i * Math.PI) / 2;
    blade.castShadow = true;
    group.add(blade);
  }

  return group;
}

// ==================== STANDARD GLB CHARACTER LOADER ====================

let bonecoBufferPromise: Promise<ArrayBuffer> | null = null;
const bonecoProtoByTextures = new WeakMap<ProceduralTextures, Promise<THREE.Group>>();

function loadNormalizedBonecoPadrao(textures: ProceduralTextures): Promise<THREE.Group> {
  const existing = bonecoProtoByTextures.get(textures);
  if (existing) return existing;

  const promise = (async () => {
    if (!bonecoBufferPromise) {
      bonecoBufferPromise = fetch(bonecoPadraoUrl).then((res) => {
        if (!res.ok) throw new Error(`Failed to fetch boneco padrão de testes.glb: ${res.status}`);
        return res.arrayBuffer();
      });
    }
    const buffer = await bonecoBufferPromise;
    const loader = new GLTFLoader();
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      loader.parse(buffer.slice(0), '', (parsed) => resolve(parsed), reject);
    });

    const raw = gltf.scene;
    raw.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.frustumCulled = false;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m instanceof THREE.MeshStandardMaterial) {
            m.envMapIntensity = 0.72;
          }
        }
      }
    });

    raw.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(raw);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const targetHeight = 2.18;
    const scale = targetHeight / Math.max(0.01, size.y);
    raw.scale.setScalar(scale);
    raw.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);

    const container = new THREE.Group();
    container.add(raw);
    return container;
  })();

  bonecoProtoByTextures.set(textures, promise);
  return promise;
}

function findBoneNode(root: THREE.Group, boneName: string): THREE.Object3D | undefined {
  return root.getObjectByName(boneName) ?? root.getObjectByName(boneName.replace(/:/g, ''));
}

function bindBone(refSpace: THREE.Object3D, root: THREE.Group, boneName: string): BonePoseBinding | null {
  const bone = findBoneNode(root, boneName);
  if (!bone) return null;
  const refQuat = new THREE.Quaternion();
  const boneQuat = new THREE.Quaternion();
  refSpace.getWorldQuaternion(refQuat);
  bone.getWorldQuaternion(boneQuat);
  const relQuat = refQuat.invert().multiply(boneQuat);
  const invRelQ = relQuat.invert();
  return {
    bone,
    restQuat: bone.quaternion.clone(),
    localX: new THREE.Vector3(1, 0, 0).applyQuaternion(invRelQ).normalize(),
    localY: new THREE.Vector3(0, 1, 0).applyQuaternion(invRelQ).normalize(),
    localZ: new THREE.Vector3(0, 0, 1).applyQuaternion(invRelQ).normalize(),
  };
}

function reparentSocketToBone(
  refSpace: THREE.Object3D,
  inst: THREE.Group,
  boneName: string,
  socket: THREE.Group,
  offsetLocal: THREE.Vector3
): THREE.Group | undefined {
  const bone = findBoneNode(inst, boneName);
  if (!bone) return undefined;
  const children = [...socket.children];
  const refQuat = new THREE.Quaternion();
  const refScale = new THREE.Vector3();
  refSpace.getWorldQuaternion(refQuat);
  refSpace.getWorldScale(refScale);
  bone.getWorldQuaternion(_tmpQuat);
  bone.getWorldScale(_tmpScale);

  const relQuat = refQuat.invert().multiply(_tmpQuat);
  const relScaleX = _tmpScale.x / Math.max(0.001, refScale.x);
  const relScaleY = _tmpScale.y / Math.max(0.001, refScale.y);
  const relScaleZ = _tmpScale.z / Math.max(0.001, refScale.z);

  const boneSocket = new THREE.Group();
  boneSocket.quaternion.copy(relQuat).invert();
  boneSocket.scale.set(
    1 / Math.max(0.001, relScaleX),
    1 / Math.max(0.001, relScaleY),
    1 / Math.max(0.001, relScaleZ)
  );
  boneSocket.position.copy(offsetLocal);
  bone.add(boneSocket);

  for (const ch of children) {
    boneSocket.add(ch);
  }
  return boneSocket;
}

function buildStandardGLBBiped(
  team: Team,
  textures: ProceduralTextures,
  radius: number,
  scale = 1.0
): { root: THREE.Group; rig: BaseBipedRig } {
  const root = new THREE.Group();
  addGroundBase(root, team, radius, textures);

  const bodyGroup = new THREE.Group();
  bodyGroup.scale.setScalar(scale);
  root.add(bodyGroup);

  const rightHandSocket = new THREE.Group();
  rightHandSocket.position.set(-0.46, 0.95, 0.12);
  bodyGroup.add(rightHandSocket);

  const backSocket = new THREE.Group();
  backSocket.position.set(0, 1.32, -0.28);
  bodyGroup.add(backSocket);

  const rig: BaseBipedRig = {
    bodyGroup,
    hips: null,
    spine: null,
    spine1: null,
    spine2: null,
    head: null,
    leftShoulder: null,
    leftArm: null,
    leftForeArm: null,
    rightShoulder: null,
    rightArm: null,
    rightForeArm: null,
    leftUpLeg: null,
    leftLeg: null,
    rightUpLeg: null,
    rightLeg: null,
    leftFoot: null,
    rightFoot: null,
    rightHandSocket,
    backSocket,
    materials: [],
    baseEmissives: [],
  };

  loadNormalizedBonecoPadrao(textures)
    .then((proto) => {
      const inst = SkeletonUtils.clone(proto) as THREE.Group;
      inst.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.frustumCulled = false;
          if (Array.isArray(obj.material)) {
            obj.material = obj.material.map((m) => {
              const cloned = m.clone();
              if (cloned instanceof THREE.MeshStandardMaterial) {
                rig.materials.push(cloned);
                rig.baseEmissives.push(cloned.emissive.clone());
              }
              return cloned;
            });
          } else if (obj.material) {
            const cloned = obj.material.clone();
            obj.material = cloned;
            if (cloned instanceof THREE.MeshStandardMaterial) {
              rig.materials.push(cloned);
              rig.baseEmissives.push(cloned.emissive.clone());
            }
          }
        }
      });

      bodyGroup.add(inst);
      bodyGroup.updateMatrixWorld(true);

      const targetRig = (root.userData.rig as BaseBipedRig) ?? rig;
      targetRig.hips = bindBone(bodyGroup, inst, 'mixamorigHips');
      targetRig.spine = bindBone(bodyGroup, inst, 'mixamorigSpine');
      targetRig.spine1 = bindBone(bodyGroup, inst, 'mixamorigSpine1');
      targetRig.spine2 = bindBone(bodyGroup, inst, 'mixamorigSpine2');
      targetRig.head = bindBone(bodyGroup, inst, 'mixamorigHead');
      targetRig.leftShoulder = bindBone(bodyGroup, inst, 'mixamorigLeftShoulder');
      targetRig.leftArm = bindBone(bodyGroup, inst, 'mixamorigLeftArm');
      targetRig.leftForeArm = bindBone(bodyGroup, inst, 'mixamorigLeftForeArm');
      targetRig.rightShoulder = bindBone(bodyGroup, inst, 'mixamorigRightShoulder');
      targetRig.rightArm = bindBone(bodyGroup, inst, 'mixamorigRightArm');
      targetRig.rightForeArm = bindBone(bodyGroup, inst, 'mixamorigRightForeArm');
      targetRig.leftUpLeg = bindBone(bodyGroup, inst, 'mixamorigLeftUpLeg');
      targetRig.leftLeg = bindBone(bodyGroup, inst, 'mixamorigLeftLeg');
      targetRig.rightUpLeg = bindBone(bodyGroup, inst, 'mixamorigRightUpLeg');
      targetRig.rightLeg = bindBone(bodyGroup, inst, 'mixamorigRightLeg');
      targetRig.leftFoot = bindBone(bodyGroup, inst, 'mixamorigLeftFoot');
      targetRig.rightFoot = bindBone(bodyGroup, inst, 'mixamorigRightFoot');

      targetRig.neckBone = findBoneNode(inst, 'mixamorigNeck') ?? findBoneNode(inst, 'mixamorigSpine2');
      targetRig.leftHandBone = findBoneNode(inst, 'mixamorigLeftHand');
      targetRig.leftPalmBone = findBoneNode(inst, 'mixamorigLeftHandMiddle1');
      targetRig.rightHandBone = findBoneNode(inst, 'mixamorigRightHand');
      targetRig.rightPalmBone = findBoneNode(inst, 'mixamorigRightHandMiddle1');
      targetRig.leftFootBone = findBoneNode(inst, 'mixamorigLeftFoot');
      targetRig.rightFootBone = findBoneNode(inst, 'mixamorigRightFoot');

      // Attach right-hand & back sockets directly to Mixamo bones so weapons/shuriken/probes follow animations
      targetRig.rightHandBoneSocket = reparentSocketToBone(
        bodyGroup,
        inst,
        'mixamorigRightHand',
        rightHandSocket,
        new THREE.Vector3(0, 0, 0)
      );
      targetRig.backBoneSocket = reparentSocketToBone(
        bodyGroup,
        inst,
        'mixamorigSpine2',
        backSocket,
        new THREE.Vector3(0, 0.05, -0.08)
      );

      // Relax from T-pose immediately
      setBonePose(targetRig.leftArm, 0, 0, -1.18);
      setBonePose(targetRig.rightArm, 0, 0, 1.18);
      setBonePose(targetRig.leftForeArm, 0, -0.28, 0);
      setBonePose(targetRig.rightForeArm, 0, 0.28, 0);
    })
    .catch((err) => {
      console.error('Erro ao carregar boneco padrão de testes.glb:', err);
    });

  root.userData.rig = rig;
  return { root, rig };
}

export interface BipedVfxAnchors {
  torsoCenter: THREE.Vector3;
  neck: THREE.Vector3;
  leftElbow: THREE.Vector3;
  rightElbow: THREE.Vector3;
  leftHand: THREE.Vector3;
  rightHand: THREE.Vector3;
  leftHip: THREE.Vector3;
  rightHip: THREE.Vector3;
  leftKnee: THREE.Vector3;
  rightKnee: THREE.Vector3;
  rightFoot: THREE.Vector3;
}

export function createEmptyBipedVfxAnchors(): BipedVfxAnchors {
  return {
    torsoCenter: new THREE.Vector3(),
    neck: new THREE.Vector3(),
    leftElbow: new THREE.Vector3(),
    rightElbow: new THREE.Vector3(),
    leftHand: new THREE.Vector3(),
    rightHand: new THREE.Vector3(),
    leftHip: new THREE.Vector3(),
    rightHip: new THREE.Vector3(),
    leftKnee: new THREE.Vector3(),
    rightKnee: new THREE.Vector3(),
    rightFoot: new THREE.Vector3(),
  };
}

const _tmpVfxVecA = new THREE.Vector3();
const _tmpVfxVecB = new THREE.Vector3();

export function computeBipedVfxAnchors(
  root: THREE.Group,
  x: number,
  y: number,
  z: number,
  facing: number,
  out: BipedVfxAnchors
): void {
  root.updateMatrixWorld(true);
  const rig = root.userData.rig as BaseBipedRig | undefined;
  const sinF = Math.sin(facing);
  const cosF = Math.cos(facing);
  // Character local +X = (cosF, 0, -sinF), +Z = (sinF, 0, cosF)
  const setFallback = (target: THREE.Vector3, lx: number, ly: number, lz: number) => {
    target.set(x + cosF * lx + sinF * lz, y + ly, z - sinF * lx + cosF * lz);
  };

  if (rig?.spine1?.bone) {
    rig.spine1.bone.getWorldPosition(out.torsoCenter);
  } else {
    setFallback(out.torsoCenter, 0, 1.15, 0);
  }

  if (rig?.neckBone) {
    rig.neckBone.getWorldPosition(out.neck);
  } else {
    setFallback(out.neck, 0, 1.65, 0);
  }

  if (rig?.leftForeArm?.bone) {
    rig.leftForeArm.bone.getWorldPosition(out.leftElbow);
  } else {
    setFallback(out.leftElbow, 0.42, 1.28, -0.05);
  }
  if (rig?.rightForeArm?.bone) {
    rig.rightForeArm.bone.getWorldPosition(out.rightElbow);
  } else {
    setFallback(out.rightElbow, -0.42, 1.28, -0.05);
  }

  if (rig?.leftHandBone) {
    rig.leftHandBone.getWorldPosition(out.leftHand);
    if (rig.leftPalmBone) {
      rig.leftPalmBone.getWorldPosition(_tmpVfxVecA);
      out.leftHand.lerp(_tmpVfxVecA, 0.5);
    }
  } else {
    setFallback(out.leftHand, 0.48, 0.96, 0.14);
  }

  if (rig?.rightHandBone) {
    rig.rightHandBone.getWorldPosition(out.rightHand);
    if (rig.rightPalmBone) {
      rig.rightPalmBone.getWorldPosition(_tmpVfxVecA);
      out.rightHand.lerp(_tmpVfxVecA, 0.5);
    }
  } else {
    setFallback(out.rightHand, -0.48, 0.96, 0.14);
  }

  if (rig?.hips?.bone && rig.leftUpLeg?.bone) {
    rig.hips.bone.getWorldPosition(_tmpVfxVecA);
    rig.leftUpLeg.bone.getWorldPosition(_tmpVfxVecB);
    out.leftHip.copy(_tmpVfxVecA).lerp(_tmpVfxVecB, 0.8);
  } else {
    setFallback(out.leftHip, 0.24, 1.0, 0);
  }

  if (rig?.hips?.bone && rig.rightUpLeg?.bone) {
    rig.hips.bone.getWorldPosition(_tmpVfxVecA);
    rig.rightUpLeg.bone.getWorldPosition(_tmpVfxVecB);
    out.rightHip.copy(_tmpVfxVecA).lerp(_tmpVfxVecB, 0.8);
  } else {
    setFallback(out.rightHip, -0.24, 1.0, 0);
  }

  if (rig?.leftLeg?.bone) {
    rig.leftLeg.bone.getWorldPosition(out.leftKnee);
  } else {
    setFallback(out.leftKnee, 0.18, 0.54, 0.05);
  }

  if (rig?.rightLeg?.bone) {
    rig.rightLeg.bone.getWorldPosition(out.rightKnee);
  } else {
    setFallback(out.rightKnee, -0.18, 0.54, 0.05);
  }

  if (rig?.rightFootBone) {
    rig.rightFootBone.getWorldPosition(out.rightFoot);
  } else {
    setFallback(out.rightFoot, -0.2, 0.12, 0.12);
  }
}

function attachGolemOverlays(root: THREE.Group, baseRig: BaseBipedRig): GolemRig {
  const shieldAura = new THREE.Mesh(
    new THREE.SphereGeometry(1.45, 24, 18),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.2, wireframe: true })
  );
  shieldAura.position.y = 1.2;
  shieldAura.visible = false;
  root.add(shieldAura);

  const rig = Object.assign(baseRig, { shieldAura }) as GolemRig;
  root.userData.rig = rig;
  return rig;
}

function attachRakuOverlays(root: THREE.Group, baseRig: BaseBipedRig, textures: ProceduralTextures): RakuRig {
  const shellMat = new THREE.MeshStandardMaterial({
    map: textures.turtleShellMap,
    color: 0x346751,
    roughness: 0.42,
    metalness: 0.18,
  });
  const plastronMat = new THREE.MeshStandardMaterial({ color: 0xc2a86e, roughness: 0.65, metalness: 0.05 });

  const backShuriken = createShurikenMesh(0.75, 0x2dd4bf);
  backShuriken.rotation.x = Math.PI / 2;
  backShuriken.rotation.z = 0.35;
  backShuriken.position.set(0, 0.04, -0.18);
  baseRig.backSocket.add(backShuriken);

  const frontSpinShuriken = createShurikenMesh(1.35, 0x14b8a6);
  frontSpinShuriken.rotation.z = Math.PI / 2;
  frontSpinShuriken.position.set(0, 1.15, 1.15);
  frontSpinShuriken.visible = false;
  root.add(frontSpinShuriken);

  // Casco Retraído (Transformação de Raku no Casco)
  const retractedShell = new THREE.Group();
  retractedShell.position.y = 0.55;
  retractedShell.visible = false;
  const domeTop = new THREE.Mesh(new THREE.SphereGeometry(0.92, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.6), shellMat);
  domeTop.castShadow = true;
  const shellRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.9, 0.1, 8, 24),
    new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x10b981, emissiveIntensity: 0.8 })
  );
  shellRim.rotation.x = Math.PI / 2;
  const shellBase = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.88, 0.24, 18), plastronMat);
  shellBase.position.y = -0.05;
  retractedShell.add(domeTop, shellRim, shellBase);
  root.add(retractedShell);

  const rig = Object.assign(baseRig, {
    backShuriken,
    frontSpinShuriken,
    retractedShell,
  }) as RakuRig;
  root.userData.rig = rig;
  return rig;
}

function attachTaigaOverlays(root: THREE.Group, baseRig: BaseBipedRig): TaigaRig {
  const humanGroup = baseRig.bodyGroup;

  // Forma de Tigresa Divina (Transformação da Passiva ao atingir 100% Essência)
  const tigerGroup = new THREE.Group();
  tigerGroup.visible = false;
  root.add(tigerGroup);

  const furMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.7, metalness: 0.08 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.8 });
  const divineMat = new THREE.MeshStandardMaterial({
    color: 0xfb7185,
    emissive: 0xf43f5e,
    emissiveIntensity: 1.0,
    roughness: 0.2,
  });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.68, 1.65), furMat);
  body.position.y = 0.82;
  body.castShadow = true;
  tigerGroup.add(body);

  for (const sz of [-0.4, 0, 0.4]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.7, 0.14), stripeMat);
    stripe.position.set(0, 0.82, sz);
    tigerGroup.add(stripe);
  }

  const tHead = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.52, 0.58), furMat);
  tHead.position.set(0, 1.05, 0.96);
  tHead.castShadow = true;
  const crest = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), divineMat);
  crest.position.set(0, 1.36, 0.98);
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.06, 0.95, 6), furMat);
  tail.rotation.x = -0.9;
  tail.position.set(0, 1.0, -1.05);
  tigerGroup.add(tHead, crest, tail);

  const tigerLegs: THREE.Group[] = [];
  for (const [lx, lz] of [
    [-0.32, 0.56],
    [0.32, 0.56],
    [-0.32, -0.56],
    [0.32, -0.56],
  ]) {
    const leg = new THREE.Group();
    leg.position.set(lx, 0.55, lz);
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.55, 8), furMat);
    p.position.y = -0.27;
    p.castShadow = true;
    leg.add(p);
    tigerGroup.add(leg);
    tigerLegs.push(leg);
  }

  const shieldOrb = new THREE.Mesh(
    new THREE.SphereGeometry(1.3, 20, 16),
    new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.25, wireframe: true })
  );
  shieldOrb.position.y = 1.1;
  shieldOrb.visible = false;
  root.add(shieldOrb);

  const rig = Object.assign(baseRig, {
    humanGroup,
    tigerGroup,
    tigerLegs,
    shieldOrb,
  }) as TaigaRig;
  root.userData.rig = rig;
  return rig;
}

function attachZombieKingOverlays(root: THREE.Group, baseRig: BaseBipedRig): ZombieKingRig {
  const steelMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.9, roughness: 0.22 });
  const necroMat = new THREE.MeshStandardMaterial({
    color: 0x84cc16,
    emissive: 0x65a30d,
    emissiveIntensity: 0.75,
    metalness: 0.5,
    roughness: 0.25,
  });

  // 1. Espada
  const swordMesh = new THREE.Group();
  const sBlade = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.05, 1.35), steelMat);
  sBlade.position.set(0, 0, 0.72);
  const sGuard = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, 0.08), necroMat);
  sGuard.position.set(0, 0, 0.14);
  swordMesh.add(sBlade, sGuard);
  baseRig.rightHandSocket.add(swordMesh);

  // 2. Tridente
  const tridentMesh = new THREE.Group();
  const tShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.75, 6), steelMat);
  tShaft.rotation.x = Math.PI / 2;
  tShaft.position.set(0, 0, 0.65);
  const tCross = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.05, 0.06), necroMat);
  tCross.position.set(0, 0, 1.48);
  tridentMesh.add(tShaft, tCross);
  for (const px of [-0.18, 0, 0.18]) {
    const prong = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.35, 4), necroMat);
    prong.rotation.x = Math.PI / 2;
    prong.position.set(px, 0, 1.66);
    tridentMesh.add(prong);
  }
  tridentMesh.visible = false;
  baseRig.rightHandSocket.add(tridentMesh);

  // 3. Lança
  const lanceMesh = new THREE.Group();
  const lCone = new THREE.Mesh(new THREE.ConeGeometry(0.14, 1.95, 8), steelMat);
  lCone.rotation.x = Math.PI / 2;
  lCone.position.set(0, 0, 0.95);
  lanceMesh.add(lCone);
  lanceMesh.visible = false;
  baseRig.rightHandSocket.add(lanceMesh);

  // Montaria Espectral (Transformação Passiva <28% HP)
  const mountGroup = new THREE.Group();
  mountGroup.visible = false;
  const specMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.9,
    transparent: true,
    opacity: 0.72,
  });
  const horseBody = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.65, 1.65), specMat);
  horseBody.position.y = 0.72;
  const horseNeck = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.65, 0.45), specMat);
  horseNeck.position.set(0, 1.12, 0.72);
  horseNeck.rotation.x = 0.35;
  mountGroup.add(horseBody, horseNeck);
  root.add(mountGroup);

  const enchantGlow = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 10, 10),
    new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.45 })
  );
  enchantGlow.position.set(0, 0, 0.95);
  enchantGlow.visible = false;
  baseRig.rightHandSocket.add(enchantGlow);

  const rig = Object.assign(baseRig, {
    swordMesh,
    tridentMesh,
    lanceMesh,
    mountGroup,
    enchantGlow,
  }) as ZombieKingRig;
  root.userData.rig = rig;
  return rig;
}

function attachDesertMonkOverlays(root: THREE.Group, baseRig: BaseBipedRig): DesertMonkRig {
  const sandShieldOrbit = new THREE.Group();
  sandShieldOrbit.position.y = 1.25;
  const orbMat = new THREE.MeshStandardMaterial({ color: 0xfde047, emissive: 0xeab308, emissiveIntensity: 0.8 });
  for (const idx of [0, 1]) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.65, 0.1), orbMat);
    plate.position.set(Math.cos(idx * Math.PI) * 1.15, 0, Math.sin(idx * Math.PI) * 1.15);
    plate.rotation.y = idx * Math.PI + Math.PI / 2;
    sandShieldOrbit.add(plate);
  }
  root.add(sandShieldOrbit);

  const rig = Object.assign(baseRig, { sandShieldOrbit }) as DesertMonkRig;
  root.userData.rig = rig;
  return rig;
}

function attachMartinsOverlays(root: THREE.Group, baseRig: BaseBipedRig): MartinsRig {
  const guardAura = new THREE.Mesh(
    new THREE.CylinderGeometry(0.95, 0.95, 1.7, 16, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.32, side: THREE.DoubleSide })
  );
  guardAura.position.y = 1.1;
  guardAura.visible = false;
  root.add(guardAura);

  const rodaRing = new THREE.Mesh(
    new THREE.RingGeometry(3.2, 3.65, 32),
    new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide, transparent: true, opacity: 0.78 })
  );
  rodaRing.rotation.x = -Math.PI / 2;
  rodaRing.position.y = 0.06;
  rodaRing.visible = false;
  root.add(rodaRing);

  const rig = Object.assign(baseRig, { guardAura, rodaRing }) as MartinsRig;
  root.userData.rig = rig;
  return rig;
}

function attachArianaOverlays(root: THREE.Group, baseRig: BaseBipedRig): ArianaRig {
  const dreamOrb = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.18, 1),
    new THREE.MeshStandardMaterial({
      color: 0xf5d0fe,
      emissive: 0xc084fc,
      emissiveIntensity: 1.1,
      roughness: 0.15,
      metalness: 0.25,
      transparent: true,
      opacity: 0.9,
    })
  );
  dreamOrb.position.set(-0.55, 1.58, 0.25);
  root.add(dreamOrb);

  const dreamHalo = new THREE.Mesh(
    new THREE.TorusGeometry(0.46, 0.025, 8, 28),
    new THREE.MeshBasicMaterial({
      color: 0xe879f9,
      transparent: true,
      opacity: 0.72,
    })
  );
  dreamHalo.position.set(0, 1.35, -0.22);
  root.add(dreamHalo);

  const rig = Object.assign(baseRig, { dreamOrb, dreamHalo }) as ArianaRig;
  root.userData.rig = rig;
  return rig;
}

export function createChampionModelById(
  championId: ChampionId,
  team: Team,
  textures: ProceduralTextures
): THREE.Group {
  const radiusMap: Record<ChampionId, number> = {
    iron_golem: 1.15,
    raku_turtle: 1.05,
    engineer: 0.95,
    mole: 1.0,
    mimic: 0.95,
    taiga: 1.0,
    zombie_king: 1.1,
    desert_monk: 0.95,
    berserk: 1.2,
    martins: 0.95,
    ariana: 0.95,
  };
  const scaleMap: Record<ChampionId, number> = {
    iron_golem: 1.08,
    raku_turtle: 1.0,
    engineer: 0.98,
    mole: 1.02,
    mimic: 0.98,
    taiga: 1.0,
    zombie_king: 1.08,
    desert_monk: 0.98,
    berserk: 1.15,
    martins: 0.98,
    ariana: 0.96,
  };

  const { root, rig } = buildStandardGLBBiped(team, textures, radiusMap[championId], scaleMap[championId]);

  switch (championId) {
    case 'iron_golem':
      attachGolemOverlays(root, rig);
      break;
    case 'raku_turtle':
      attachRakuOverlays(root, rig, textures);
      break;
    case 'taiga':
      attachTaigaOverlays(root, rig);
      break;
    case 'zombie_king':
      attachZombieKingOverlays(root, rig);
      break;
    case 'desert_monk':
      attachDesertMonkOverlays(root, rig);
      break;
    case 'martins':
      attachMartinsOverlays(root, rig);
      break;
    case 'ariana':
      attachArianaOverlays(root, rig);
      break;
    default:
      break;
  }

  return root;
}

export interface DevObjectEntry {
  key: string;
  label: string;
  obj: THREE.Object3D;
}

function recordDevBaseTransform(obj: THREE.Object3D): void {
  if (!obj.userData.devBaseTransform) {
    obj.userData.devBaseTransform = {
      x: obj.position.x,
      y: obj.position.y,
      z: obj.position.z,
      rx: obj.rotation.x,
      ry: obj.rotation.y,
      rz: obj.rotation.z,
      scale: obj.scale.x,
    };
  }
}

export function collectChampionAttachments(championId: ChampionId, root: THREE.Group): DevObjectEntry[] {
  const rig = root.userData.rig as BaseBipedRig | undefined;
  if (!rig) return [];

  const entries: DevObjectEntry[] = [];
  const push = (key: string, label: string, obj: THREE.Object3D | undefined | null) => {
    if (!obj) return;
    recordDevBaseTransform(obj);
    entries.push({ key, label, obj });
  };

  push('bodyGroup', 'Corpo Principal (GLB)', rig.bodyGroup);
  push('rightHandSocket', 'Socket Mão Direita', rig.rightHandBoneSocket ?? rig.rightHandSocket);
  push('backSocket', 'Socket Costas', rig.backBoneSocket ?? rig.backSocket);

  if (championId === 'iron_golem') {
    const gRig = rig as GolemRig;
    push('shieldAura', 'Aura Escudo (E)', gRig.shieldAura);
  } else if (championId === 'raku_turtle') {
    const rRig = rig as RakuRig;
    push('backShuriken', 'Shuriken das Costas', rRig.backShuriken);
    push('frontSpinShuriken', 'Shuriken Frontal (E)', rRig.frontSpinShuriken);
    push('retractedShell', 'Casco Retraído (Passiva)', rRig.retractedShell);
  } else if (championId === 'taiga') {
    const tRig = rig as TaigaRig;
    push('tigerGroup', 'Forma Tigresa (Passiva)', tRig.tigerGroup);
    push('shieldOrb', 'Orbe Escudo (W)', tRig.shieldOrb);
  } else if (championId === 'zombie_king') {
    const zRig = rig as ZombieKingRig;
    push('swordMesh', 'Espada', zRig.swordMesh);
    push('tridentMesh', 'Tridente', zRig.tridentMesh);
    push('lanceMesh', 'Lança', zRig.lanceMesh);
    push('enchantGlow', 'Brilho Encantamento (Q)', zRig.enchantGlow);
    push('mountGroup', 'Montaria Espectral', zRig.mountGroup);
  } else if (championId === 'desert_monk') {
    const dRig = rig as DesertMonkRig;
    push('sandShieldOrbit', 'Órbita Escudos de Areia', dRig.sandShieldOrbit);
  } else if (championId === 'martins') {
    const mRig = rig as MartinsRig;
    push('guardAura', 'Aura Guarda de Ferro (W)', mRig.guardAura);
    push('rodaRing', 'Anel Roda Mortal (R)', mRig.rodaRing);
  } else if (championId === 'ariana') {
    const aRig = rig as ArianaRig;
    push('dreamOrb', 'Orbe Onírico', aRig.dreamOrb);
    push('dreamHalo', 'Halo Onírico', aRig.dreamHalo);
  }

  return entries;
}

export function resetDevObjectTransform(obj: THREE.Object3D): void {
  const base = obj.userData.devBaseTransform as
    | { x: number; y: number; z: number; rx: number; ry: number; rz: number; scale: number }
    | undefined;
  if (!base) return;
  obj.position.set(base.x, base.y, base.z);
  obj.rotation.set(base.rx, base.ry, base.rz);
  obj.scale.setScalar(base.scale);
}

export function setChampionWireframe(root: THREE.Group, enabled: boolean): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if ('wireframe' in m && (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshBasicMaterial)) {
          m.wireframe = enabled;
        }
      }
    }
  });
}

export function createEngineerStructureModel(
  type: 'factory' | 'turret_nest',
  team: Team,
  textures: ProceduralTextures
): THREE.Group {
  const g = new THREE.Group();
  addGroundBase(g, team, 1.35, textures);
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.35 });
  const accent = new THREE.MeshStandardMaterial({
    color: team === 'blue' ? 0x38bdf8 : 0xef4444,
    emissive: team === 'blue' ? 0x0284c7 : 0xdc2626,
    emissiveIntensity: 0.8,
  });

  if (type === 'factory') {
    const hall = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.3, 1.8), baseMat);
    hall.position.y = 0.65;
    hall.castShadow = true;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1.4, 0.8, 4), accent);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 1.65;
    g.add(hall, roof);
  } else {
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 0.6, 8), baseMat);
    pad.position.y = 0.3;
    const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.32, 1.35, 8), accent);
    gun.position.y = 1.25;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1.2, 6), baseMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 1.5, 0.65);
    g.add(pad, gun, barrel);
  }
  return g;
}

export function createEngineerRobotModel(
  role: 'standard' | 'offensive' | 'defender' | 'support',
  team: Team,
  textures: ProceduralTextures
): THREE.Group {
  const g = new THREE.Group();
  addGroundBase(g, team, 0.6, textures);
  const roleColor =
    role === 'offensive' ? 0xf97316 : role === 'defender' ? 0x3b82f6 : role === 'support' ? 0x22c55e : 0x94a3b8;
  const mat = new THREE.MeshStandardMaterial({ color: roleColor, metalness: 0.75, roughness: 0.3 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.72, 0.56), mat);
  body.position.y = 0.52;
  body.castShadow = true;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 10), mat);
  head.position.y = 1.05;
  g.add(body, head);
  return g;
}

export function createAutomatonModel(team: Team, textures: ProceduralTextures): THREE.Group {
  const g = new THREE.Group();
  addGroundBase(g, team, 1.45, textures);
  const mat = new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.85, roughness: 0.25 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.45 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.75, 1.85, 8), dark);
  body.position.y = 1.15;
  body.castShadow = true;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.65, 12, 10), mat);
  dome.position.y = 2.25;
  const cannonL = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.2, 8), mat);
  cannonL.rotation.x = Math.PI / 2;
  cannonL.position.set(-0.9, 1.5, 0.45);
  const cannonR = cannonL.clone();
  cannonR.position.x = 0.9;
  g.add(body, dome, cannonL, cannonR);
  return g;
}

export function createZombieMinionMesh(team: Team): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: team === 'blue' ? 0x65a30d : 0x991b1b,
    roughness: 0.85,
  });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.55, 4, 8), mat);
  body.position.y = 0.58;
  body.castShadow = true;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), mat);
  head.position.y = 1.15;
  g.add(body, head);
  return g;
}

export function createSandZoneMesh(
  kind: 'thorn_patch' | 'sand_prison' | 'quicksand' | 'fire_trail' | 'dream_garden',
  radius: number
): THREE.Group {
  const g = new THREE.Group();
  if (kind === 'dream_garden') {
    return g;
  }
  if (kind === 'sand_prison') {
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius + 0.35, 1.9, 24, 1, true),
      new THREE.MeshStandardMaterial({
        color: 0xd97706,
        roughness: 0.9,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.82,
      })
    );
    wall.position.y = 0.95;
    g.add(wall);
  } else {
    const color = kind === 'fire_trail' ? 0xf97316 : kind === 'quicksand' ? 0xb45309 : 0xeab308;
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(radius, 28),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.34,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.055;
    disc.renderOrder = 15;

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(0.1, radius - 0.12), radius, 32),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    ring.renderOrder = 16;

    g.add(disc, ring);
  }
  return g;
}

export function createMinionModel(team: Team, type: 'melee' | 'caster', textures: ProceduralTextures): THREE.Group {
  const root = new THREE.Group();
  addGroundBase(root, team, 0.52, textures);

  const armorColor = team === 'blue' ? 0x2563eb : 0xdc2626;
  const trimColor = team === 'blue' ? 0x93c5fd : 0xfca5a5;
  const bodyMat = new THREE.MeshStandardMaterial({ color: armorColor, roughness: 0.5, metalness: 0.35 });
  const trimMat = new THREE.MeshStandardMaterial({ color: trimColor, roughness: 0.3, metalness: 0.6 });

  const cloak = new THREE.Mesh(new THREE.ConeGeometry(type === 'melee' ? 0.42 : 0.38, 1.0, 8), bodyMat);
  cloak.position.y = 0.5;
  cloak.castShadow = true;
  root.add(cloak);

  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 10), bodyMat);
  hood.position.y = 1.05;
  hood.castShadow = true;
  root.add(hood);

  if (type === 'melee') {
    const shield = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.48, 0.36), trimMat);
    shield.position.set(-0.42, 0.58, 0.12);
    const sword = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.55, 0.08), trimMat);
    sword.position.set(0.4, 0.65, 0.25);
    sword.rotation.x = 0.7;
    root.add(shield, sword);
  } else {
    const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.2, 6), trimMat);
    staff.position.set(0.38, 0.65, 0.15);
    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(0.12, 8, 8),
      new THREE.MeshBasicMaterial({ color: team === 'blue' ? 0x38bdf8 : 0xfb7185 })
    );
    orb.position.set(0.38, 1.28, 0.15);
    root.add(staff, orb);
  }
  return root;
}

export function createTurretModel(team: Team, textures: ProceduralTextures): { group: THREE.Group; head: THREE.Object3D } {
  const group = new THREE.Group();
  const baseColor = team === 'blue' ? 0x1e3a8a : 0x7f1d1d;
  const glowColor = team === 'blue' ? 0x38bdf8 : 0xf43f5e;

  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.75, metalness: 0.15 });
  const accentMat = new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.4, metalness: 0.5 });

  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 2.0, 0.7, 8), stoneMat);
  plinth.position.y = 0.35;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);

  const column = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.35, 3.2, 8), stoneMat);
  column.position.y = 2.2;
  column.castShadow = true;
  group.add(column);

  const ring = new THREE.Mesh(new THREE.CylinderGeometry(1.22, 1.22, 0.35, 8), accentMat);
  ring.position.y = 3.2;
  group.add(ring);

  const head = new THREE.Group();
  head.position.y = 4.55;
  const crystal = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.72, 0),
    new THREE.MeshStandardMaterial({
      color: glowColor,
      emissive: glowColor,
      emissiveIntensity: 1.2,
      roughness: 0.15,
      metalness: 0.2,
    })
  );
  crystal.scale.set(0.85, 1.4, 0.85);
  crystal.castShadow = true;
  head.add(crystal);
  group.add(head);

  const rangeRing = new THREE.Mesh(
    new THREE.RingGeometry(8.85, 9.0, 48),
    new THREE.MeshBasicMaterial({ color: glowColor, side: THREE.DoubleSide, transparent: true, opacity: 0.22 })
  );
  rangeRing.rotation.x = -Math.PI / 2;
  rangeRing.position.y = 0.04;
  group.add(rangeRing);

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(4.6, 4.6),
    new THREE.MeshBasicMaterial({ map: textures.contactShadowMap, transparent: true, depthWrite: false, opacity: 0.55 })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  group.add(shadow);

  return { group, head };
}

export function createNexusModel(team: Team, textures: ProceduralTextures): THREE.Group {
  const group = new THREE.Group();
  const glowColor = team === 'blue' ? 0x0ea5e9 : 0xef4444;

  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(2.6, 3.1, 0.8, 8),
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65, metalness: 0.35 })
  );
  base.position.y = 0.4;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  const core = new THREE.Mesh(
    new THREE.OctahedronGeometry(1.35, 0),
    new THREE.MeshStandardMaterial({ color: glowColor, emissive: glowColor, emissiveIntensity: 1.35, roughness: 0.12, metalness: 0.2 })
  );
  core.position.y = 2.4;
  core.scale.set(1, 1.35, 1);
  core.castShadow = true;
  group.add(core);

  const orbitRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.9, 0.1, 8, 32),
    new THREE.MeshStandardMaterial({ color: 0xc89b3c, metalness: 0.88, roughness: 0.22 })
  );
  orbitRing.position.y = 2.3;
  orbitRing.rotation.x = Math.PI / 3;
  group.add(orbitRing);

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(6.5, 6.5),
    new THREE.MeshBasicMaterial({ map: textures.contactShadowMap, transparent: true, depthWrite: false, opacity: 0.55 })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  group.add(shadow);

  return group;
}

let espantalhoBufferPromise: Promise<ArrayBuffer> | null = null;
const espantalhoProtoByTextures = new WeakMap<ProceduralTextures, Promise<THREE.Group>>();

function loadNormalizedEspantalho(textures: ProceduralTextures): Promise<THREE.Group> {
  const existing = espantalhoProtoByTextures.get(textures);
  if (existing) return existing;

  const promise = (async () => {
    if (!espantalhoBufferPromise) {
      espantalhoBufferPromise = fetch(espantalhoUrl).then((res) => {
        if (!res.ok) throw new Error(`Failed to fetch espantalho.glb: ${res.status}`);
        return res.arrayBuffer();
      });
    }
    const buffer = await espantalhoBufferPromise;
    const loader = new GLTFLoader();
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      loader.parse(buffer.slice(0), '', (parsed) => resolve(parsed), reject);
    });

    const raw = gltf.scene;
    raw.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m instanceof THREE.MeshStandardMaterial) {
            m.envMapIntensity = 0.65;
          }
        }
      }
    });

    raw.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(raw);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const targetHeight = 2.25;
    const scale = targetHeight / Math.max(0.01, size.y);
    raw.scale.setScalar(scale);
    raw.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);

    const container = new THREE.Group();
    container.add(raw);
    return container;
  })();

  espantalhoProtoByTextures.set(textures, promise);
  return promise;
}

export interface DummyRig {
  pivotGroup: THREE.Group;
  materials: THREE.MeshStandardMaterial[];
  baseEmissives: THREE.Color[];
  stunGroup: THREE.Group;
  rootGroup: THREE.Group;
  rebirthGroup: THREE.Group;
  critBurstGroup: THREE.Group;
}

export function createDummyModel(textures: ProceduralTextures): THREE.Group {
  const group = new THREE.Group();

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.9, 1.9),
    new THREE.MeshBasicMaterial({ map: textures.contactShadowMap, transparent: true, depthWrite: false, opacity: 0.45 })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  group.add(shadow);

  const pivotGroup = new THREE.Group();
  group.add(pivotGroup);

  // Stun Halo + Orbiting Stars
  const stunGroup = new THREE.Group();
  stunGroup.position.y = 2.48;
  stunGroup.visible = false;
  const stunHalo = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.035, 8, 24),
    new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.9 })
  );
  stunHalo.rotation.x = Math.PI / 2;
  stunGroup.add(stunHalo);
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    const star = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.11, 0),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    star.position.set(Math.cos(a) * 0.45, 0.05, Math.sin(a) * 0.45);
    stunGroup.add(star);
  }
  group.add(stunGroup);

  // Root / Bind Vines & Ground Rune
  const rootGroup = new THREE.Group();
  rootGroup.position.y = 0.04;
  rootGroup.visible = false;
  const rootRing = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.78, 24),
    new THREE.MeshBasicMaterial({ color: 0x10b981, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false })
  );
  rootRing.rotation.x = -Math.PI / 2;
  rootGroup.add(rootRing);
  const vineMat = new THREE.MeshStandardMaterial({
    color: 0x3f6212,
    emissive: 0x10b981,
    emissiveIntensity: 0.45,
    roughness: 0.65,
  });
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI * 2) / 6;
    const vine = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.95, 6), vineMat);
    vine.position.set(Math.cos(a) * 0.54, 0.36, Math.sin(a) * 0.54);
    vine.rotation.z = Math.cos(a) * 0.46;
    vine.rotation.x = -Math.sin(a) * 0.46;
    rootGroup.add(vine);
  }
  group.add(rootGroup);

  // Rebirth Ascending Glow Column & Ring
  const rebirthGroup = new THREE.Group();
  rebirthGroup.position.y = 0.05;
  rebirthGroup.visible = false;
  const rebirthCol = new THREE.Mesh(
    new THREE.CylinderGeometry(0.65, 0.85, 2.5, 20, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0x34d399,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  rebirthCol.position.y = 1.25;
  const rebirthRing = new THREE.Mesh(
    new THREE.RingGeometry(0.75, 1.05, 28),
    new THREE.MeshBasicMaterial({
      color: 0xfde047,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  rebirthRing.rotation.x = -Math.PI / 2;
  rebirthGroup.add(rebirthCol, rebirthRing);
  group.add(rebirthGroup);

  // Critical Hit Crossed Impact Star
  const critBurstGroup = new THREE.Group();
  critBurstGroup.position.y = 1.25;
  critBurstGroup.visible = false;
  const critMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const slashA = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.22), critMat);
  slashA.rotation.z = 0.72;
  const slashB = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.22), critMat);
  slashB.rotation.z = -0.72;
  const slashC = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.68, 20), critMat);
  critBurstGroup.add(slashA, slashB, slashC);
  group.add(critBurstGroup);

  const rig: DummyRig = {
    pivotGroup,
    materials: [],
    baseEmissives: [],
    stunGroup,
    rootGroup,
    rebirthGroup,
    critBurstGroup,
  };
  group.userData.dummyRig = rig;

  loadNormalizedEspantalho(textures)
    .then((proto) => {
      const inst = proto.clone(true);
      inst.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          if (Array.isArray(obj.material)) {
            obj.material = obj.material.map((m) => {
              const cloned = m.clone();
              if (cloned instanceof THREE.MeshStandardMaterial) {
                rig.materials.push(cloned);
                rig.baseEmissives.push(cloned.emissive.clone());
              }
              return cloned;
            });
          } else if (obj.material) {
            const cloned = obj.material.clone();
            obj.material = cloned;
            if (cloned instanceof THREE.MeshStandardMaterial) {
              rig.materials.push(cloned);
              rig.baseEmissives.push(cloned.emissive.clone());
            }
          }
        }
      });
      pivotGroup.add(inst);
    })
    .catch((err) => {
      console.error('Erro ao carregar espantalho.glb:', err);
    });

  return group;
}

export function createScrapMesh(): THREE.Group {
  const g = new THREE.Group();
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    metalness: 0.9,
    roughness: 0.25,
    emissive: 0xd97706,
    emissiveIntensity: 0.35,
  });
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.36), ironMat);
  plate.rotation.y = 0.4;
  plate.castShadow = true;
  const gear = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.05, 6, 10), ironMat);
  gear.rotation.x = Math.PI / 2;
  gear.position.set(0.1, 0.09, -0.05);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.5, 20),
    new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide, transparent: true, opacity: 0.7 })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.02;
  g.add(plate, gear, ring);
  return g;
}
