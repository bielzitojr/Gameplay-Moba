import * as THREE from 'three';
import { ChampionId, Team } from './types';
import { ProceduralTextures } from './textures';

/**
 * Modular 3D Character & Prop Model Builders.
 * All champion rigs pivot at bottom-center (y = 0) and expose named sub-groups
 * in `group.userData.rig` so custom imported GLB models can replace them cleanly later.
 */

export interface BaseBipedRig {
  bodyGroup: THREE.Group;
  torso: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
}

export interface GolemRig extends BaseBipedRig {
  coreGlow: THREE.Mesh;
  shieldAura: THREE.Mesh;
  qGlowRings: THREE.Mesh[];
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

export function createIronGolemModel(team: Team, textures: ProceduralTextures): THREE.Group {
  const root = new THREE.Group();
  addGroundBase(root, team, 1.15, textures);

  const ironMat = new THREE.MeshStandardMaterial({
    map: textures.metalPlateMap,
    color: team === 'blue' ? 0x7a8b99 : 0x8b6f6a,
    metalness: 0.85,
    roughness: 0.32,
  });
  const darkIronMat = new THREE.MeshStandardMaterial({
    color: 0x262c34,
    metalness: 0.72,
    roughness: 0.62,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    metalness: 0.88,
    roughness: 0.25,
  });
  const furnaceMat = new THREE.MeshStandardMaterial({
    color: 0xff6b00,
    emissive: 0xff5500,
    emissiveIntensity: 1.4,
    roughness: 0.4,
  });

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const makeLeg = (xOffset: number) => {
    const leg = new THREE.Group();
    leg.position.set(xOffset, 0.9, 0);
    const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.55, 0.5), darkIronMat);
    thigh.position.y = -0.25;
    thigh.castShadow = true;
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.42, 0.68), ironMat);
    boot.position.set(0, -0.68, 0.06);
    boot.castShadow = true;
    leg.add(thigh, boot);
    return leg;
  };
  const leftLeg = makeLeg(-0.42);
  const rightLeg = makeLeg(0.42);
  bodyGroup.add(leftLeg, rightLeg);

  const torso = new THREE.Group();
  torso.position.y = 1.45;
  bodyGroup.add(torso);

  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.65, 1.15, 6), ironMat);
  chest.castShadow = true;
  chest.receiveShadow = true;
  torso.add(chest);

  const coreGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.16, 16), furnaceMat);
  coreGlow.rotation.x = Math.PI / 2;
  coreGlow.position.set(0, 0.08, 0.66);
  torso.add(coreGlow);

  const coreRim = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.06, 8, 20), brassMat);
  coreRim.position.set(0, 0.08, 0.72);
  torso.add(coreRim);

  for (const sx of [-0.36, 0.36]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.85, 10), darkIronMat);
    pipe.position.set(sx, 0.45, -0.58);
    pipe.rotation.x = -0.28;
    pipe.castShadow = true;
    const cap = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.03, 8, 12), brassMat);
    cap.rotation.x = Math.PI / 2;
    cap.position.y = 0.42;
    pipe.add(cap);
    torso.add(pipe);
  }

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.5, 0.56), ironMat);
  head.position.set(0, 0.82, 0.08);
  head.castShadow = true;
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.08), furnaceMat);
  visor.position.set(0, 0.84, 0.35);
  torso.add(head, visor);

  const qGlowRings: THREE.Mesh[] = [];
  const makeArm = (side: -1 | 1) => {
    const arm = new THREE.Group();
    arm.position.set(side * 1.05, 0.35, 0);
    const pauldron = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42, 0), brassMat);
    pauldron.castShadow = true;
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.6, 10), darkIronMat);
    upper.position.y = -0.38;
    upper.castShadow = true;
    const gauntlet = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.65, 0.58), ironMat);
    gauntlet.position.y = -0.92;
    gauntlet.castShadow = true;
    const qRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.38, 0.06, 8, 16),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.9 })
    );
    qRing.rotation.x = Math.PI / 2;
    qRing.position.y = -0.95;
    qRing.visible = false;
    arm.add(pauldron, upper, gauntlet, qRing);
    qGlowRings.push(qRing);
    return arm;
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  torso.add(leftArm, rightArm);

  const shieldAura = new THREE.Mesh(
    new THREE.SphereGeometry(1.45, 24, 18),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.2, wireframe: true })
  );
  shieldAura.position.y = 1.25;
  shieldAura.visible = false;
  root.add(shieldAura);

  const rig: GolemRig = {
    bodyGroup,
    torso,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    coreGlow,
    shieldAura,
    qGlowRings,
  };
  root.userData.rig = rig;
  return root;
}

export function createRakuTurtleModel(team: Team, textures: ProceduralTextures): THREE.Group {
  const root = new THREE.Group();
  addGroundBase(root, team, 1.05, textures);

  const skinMat = new THREE.MeshStandardMaterial({ color: 0x2d936c, roughness: 0.68, metalness: 0.05 });
  const clothMat = new THREE.MeshStandardMaterial({ color: 0x181f2a, roughness: 0.85, metalness: 0.05 });
  const bandMat = new THREE.MeshStandardMaterial({
    color: team === 'blue' ? 0x0ea5e9 : 0xe11d48,
    roughness: 0.6,
    metalness: 0.1,
  });
  const shellMat = new THREE.MeshStandardMaterial({
    map: textures.turtleShellMap,
    color: 0x346751,
    roughness: 0.42,
    metalness: 0.18,
  });
  const plastronMat = new THREE.MeshStandardMaterial({ color: 0xc2a86e, roughness: 0.65, metalness: 0.05 });

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const makeLeg = (xOffset: number) => {
    const leg = new THREE.Group();
    leg.position.set(xOffset, 0.72, 0);
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.36, 4, 8), skinMat);
    shin.position.y = -0.32;
    shin.castShadow = true;
    const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.19, 0.25, 10), clothMat);
    wrap.position.y = -0.45;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.16, 0.38), clothMat);
    foot.position.set(0, -0.63, 0.08);
    foot.castShadow = true;
    leg.add(shin, wrap, foot);
    return leg;
  };
  const leftLeg = makeLeg(-0.32);
  const rightLeg = makeLeg(0.32);
  bodyGroup.add(leftLeg, rightLeg);

  const torso = new THREE.Group();
  torso.position.y = 1.15;
  bodyGroup.add(torso);

  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.42, 0.9, 10), plastronMat);
  chest.scale.set(1, 1, 0.7);
  chest.castShadow = true;
  torso.add(chest);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.49, 0.49, 0.16, 12), clothMat);
  belt.scale.set(1, 1, 0.76);
  belt.position.y = -0.25;
  torso.add(belt);

  const shellDome = new THREE.Mesh(new THREE.SphereGeometry(0.68, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), shellMat);
  shellDome.rotation.x = -Math.PI / 2;
  shellDome.scale.set(0.95, 1.18, 0.8);
  shellDome.position.set(0, 0.04, -0.14);
  shellDome.castShadow = true;
  torso.add(shellDome);

  const backShuriken = createShurikenMesh(0.85, 0x2dd4bf);
  backShuriken.rotation.x = Math.PI / 2;
  backShuriken.rotation.z = 0.35;
  backShuriken.position.set(0, 0.1, -0.62);
  torso.add(backShuriken);

  const frontSpinShuriken = createShurikenMesh(1.35, 0x14b8a6);
  frontSpinShuriken.rotation.z = Math.PI / 2;
  frontSpinShuriken.position.set(0, 0.1, 1.15);
  frontSpinShuriken.visible = false;
  torso.add(frontSpinShuriken);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 14), skinMat);
  head.position.set(0, 0.68, 0.08);
  head.castShadow = true;
  const headband = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.13, 16), bandMat);
  headband.position.set(0, 0.74, 0.08);
  const eyeLeft = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.04, 0.05), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  eyeLeft.position.set(-0.11, 0.73, 0.38);
  const eyeRight = eyeLeft.clone();
  eyeRight.position.x = 0.11;
  const ribbon1 = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.04, 0.45), bandMat);
  ribbon1.position.set(-0.1, 0.68, -0.3);
  ribbon1.rotation.y = 0.35;
  ribbon1.rotation.x = -0.35;
  const ribbon2 = ribbon1.clone();
  ribbon2.position.x = 0.1;
  ribbon2.rotation.y = -0.35;
  torso.add(head, headband, eyeLeft, eyeRight, ribbon1, ribbon2);

  const makeArm = (side: -1 | 1) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.62, 0.25, 0);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.38, 4, 8), skinMat);
    upper.position.y = -0.24;
    upper.castShadow = true;
    const glove = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.25, 8), clothMat);
    glove.position.y = -0.52;
    const kunai = new THREE.Mesh(
      new THREE.ConeGeometry(0.06, 0.45, 4),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.9, roughness: 0.2 })
    );
    kunai.rotation.x = Math.PI / 2;
    kunai.position.set(0, -0.58, 0.26);
    arm.add(upper, glove, kunai);
    return arm;
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  torso.add(leftArm, rightArm);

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

  const rig: RakuRig = {
    bodyGroup,
    torso,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    backShuriken,
    frontSpinShuriken,
    retractedShell,
  };
  root.userData.rig = rig;
  return root;
}

function buildStandardBiped(
  team: Team,
  textures: ProceduralTextures,
  opts: {
    radius: number;
    scale?: number;
    torsoColor: number;
    limbColor: number;
    accentColor: number;
    headColor?: number;
    metalness?: number;
    roughness?: number;
  }
): { root: THREE.Group; rig: BaseBipedRig } {
  const root = new THREE.Group();
  addGroundBase(root, team, opts.radius, textures);
  const s = opts.scale ?? 1;

  const torsoMat = new THREE.MeshStandardMaterial({
    color: opts.torsoColor,
    metalness: opts.metalness ?? 0.35,
    roughness: opts.roughness ?? 0.5,
  });
  const limbMat = new THREE.MeshStandardMaterial({
    color: opts.limbColor,
    metalness: 0.15,
    roughness: 0.72,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: opts.accentColor,
    metalness: 0.7,
    roughness: 0.25,
    emissive: opts.accentColor,
    emissiveIntensity: 0.25,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: opts.headColor ?? opts.limbColor,
    roughness: 0.6,
    metalness: 0.15,
  });

  const bodyGroup = new THREE.Group();
  bodyGroup.scale.setScalar(s);
  root.add(bodyGroup);

  const makeLeg = (x: number) => {
    const leg = new THREE.Group();
    leg.position.set(x, 0.78, 0);
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.62, 8), limbMat);
    shin.position.y = -0.32;
    shin.castShadow = true;
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.34), accentMat);
    boot.position.set(0, -0.68, 0.06);
    boot.castShadow = true;
    leg.add(shin, boot);
    return leg;
  };
  const leftLeg = makeLeg(-0.26);
  const rightLeg = makeLeg(0.26);
  bodyGroup.add(leftLeg, rightLeg);

  const torso = new THREE.Group();
  torso.position.y = 1.25;
  bodyGroup.add(torso);

  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.34, 0.88, 8), torsoMat);
  chest.castShadow = true;
  torso.add(chest);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 14, 12), headMat);
  head.position.y = 0.7;
  head.castShadow = true;
  torso.add(head);

  const makeArm = (side: -1 | 1) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.56, 0.28, 0);
    const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), accentMat);
    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.11, 0.6, 8), limbMat);
    forearm.position.y = -0.32;
    forearm.castShadow = true;
    arm.add(pauldron, forearm);
    return arm;
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  torso.add(leftArm, rightArm);

  const rig: BaseBipedRig = { bodyGroup, torso, leftArm, rightArm, leftLeg, rightLeg };
  root.userData.rig = rig;
  return { root, rig };
}

export function createEngineerModel(team: Team, textures: ProceduralTextures): THREE.Group {
  const { root, rig } = buildStandardBiped(team, textures, {
    radius: 0.95,
    torsoColor: 0x1e3a5f,
    limbColor: 0x334155,
    accentColor: 0x38bdf8,
    headColor: 0xe2c799,
    metalness: 0.55,
    roughness: 0.4,
  });
  // Goggles, tech backpack & wrench
  const goggles = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.12, 0.16),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.9 })
  );
  goggles.position.set(0, 0.72, 0.22);
  const pack = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.62, 0.34),
    new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.8, roughness: 0.25 })
  );
  pack.position.set(0, 0.05, -0.4);
  pack.castShadow = true;
  const wrench = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.06, 0.85, 8),
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.9, roughness: 0.2 })
  );
  wrench.rotation.x = Math.PI / 2;
  wrench.position.set(0, -0.58, 0.32);
  rig.rightArm.add(wrench);
  rig.torso.add(goggles, pack);
  return root;
}

export function createMoleModel(team: Team, textures: ProceduralTextures): THREE.Group {
  const { root, rig } = buildStandardBiped(team, textures, {
    radius: 1.0,
    scale: 1.05,
    torsoColor: 0x452b1b,
    limbColor: 0x5c3c28,
    accentColor: 0xf97316,
    headColor: 0x3b2416,
    metalness: 0.1,
    roughness: 0.85,
  });
  // Snout + huge digging claws
  const snout = new THREE.Mesh(
    new THREE.ConeGeometry(0.16, 0.34, 8),
    new THREE.MeshStandardMaterial({ color: 0xfdba74, roughness: 0.7 })
  );
  snout.rotation.x = Math.PI / 2;
  snout.position.set(0, 0.66, 0.32);
  rig.torso.add(snout);

  const clawMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.85, roughness: 0.22 });
  for (const arm of [rig.leftArm, rig.rightArm]) {
    for (const ox of [-0.08, 0, 0.08]) {
      const claw = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.42, 4), clawMat);
      claw.rotation.x = Math.PI / 2;
      claw.position.set(ox, -0.62, 0.22);
      arm.add(claw);
    }
  }
  return root;
}

export function createMimicModel(team: Team, textures: ProceduralTextures): THREE.Group {
  const { root, rig } = buildStandardBiped(team, textures, {
    radius: 0.95,
    torsoColor: 0x4c1d95,
    limbColor: 0x1e1b4b,
    accentColor: 0xc084fc,
    headColor: 0xe2e8f0,
    metalness: 0.45,
    roughness: 0.35,
  });
  // Faceless glowing mask + floating mirror shards
  const mask = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.2, 0.36, 6),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, emissive: 0xa855f7, emissiveIntensity: 0.55, roughness: 0.15 })
  );
  mask.position.set(0, 0.7, 0.1);
  rig.torso.add(mask);

  for (const angle of [0, 2.1, 4.2]) {
    const shard = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.16, 0),
      new THREE.MeshStandardMaterial({ color: 0xe879f9, emissive: 0xc084fc, emissiveIntensity: 0.8, metalness: 0.8, roughness: 0.15 })
    );
    shard.position.set(Math.cos(angle) * 0.72, 0.2, Math.sin(angle) * 0.72);
    rig.torso.add(shard);
  }
  return root;
}

export function createTaigaModel(team: Team, textures: ProceduralTextures): THREE.Group {
  const { root, rig: baseRig } = buildStandardBiped(team, textures, {
    radius: 1.0,
    torsoColor: 0x9f1239,
    limbColor: 0xfde68a,
    accentColor: 0xfb7185,
    headColor: 0xfde68a,
    metalness: 0.4,
    roughness: 0.45,
  });

  // Human Paladin Scythe on right arm
  const humanGroup = baseRig.bodyGroup;
  const staff = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.04, 1.85, 8),
    new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.85, roughness: 0.25 })
  );
  staff.rotation.x = Math.PI / 2;
  staff.position.set(0, -0.52, 0.4);
  const scytheBlade = new THREE.Mesh(
    new THREE.BoxGeometry(0.85, 0.06, 0.22),
    new THREE.MeshStandardMaterial({ color: 0xf43f5e, emissive: 0xe11d48, emissiveIntensity: 0.75, metalness: 0.7, roughness: 0.2 })
  );
  scytheBlade.position.set(0.32, -0.52, 1.2);
  baseRig.rightArm.add(staff, scytheBlade);

  // Tiger Form Group (hidden until 100% Essence)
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

  const rig: TaigaRig = {
    ...baseRig,
    humanGroup,
    tigerGroup,
    tigerLegs,
    shieldOrb,
  };
  root.userData.rig = rig;
  return root;
}

export function createZombieKingModel(team: Team, textures: ProceduralTextures): THREE.Group {
  const { root, rig: baseRig } = buildStandardBiped(team, textures, {
    radius: 1.1,
    scale: 1.12,
    torsoColor: 0x1e293b,
    limbColor: 0x4d7c0f,
    accentColor: 0x84cc16,
    headColor: 0x3f6212,
    metalness: 0.6,
    roughness: 0.4,
  });

  // Bone Crown
  const crown = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.26, 0.22, 6),
    new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.85, roughness: 0.25 })
  );
  crown.position.set(0, 0.96, 0);
  baseRig.torso.add(crown);

  const steelMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.9, roughness: 0.22 });

  // 1. Sword
  const swordMesh = new THREE.Group();
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 1.35), steelMat);
  blade.position.set(0, -0.55, 0.72);
  swordMesh.add(blade);
  baseRig.rightArm.add(swordMesh);

  // 2. Trident
  const tridentMesh = new THREE.Group();
  const tShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.75, 6), steelMat);
  tShaft.rotation.x = Math.PI / 2;
  tShaft.position.set(0, -0.55, 0.65);
  const tCross = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.05, 0.06), steelMat);
  tCross.position.set(0, -0.55, 1.48);
  tridentMesh.add(tShaft, tCross);
  for (const px of [-0.2, 0, 0.2]) {
    const prong = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.35, 4), steelMat);
    prong.rotation.x = Math.PI / 2;
    prong.position.set(px, -0.55, 1.66);
    tridentMesh.add(prong);
  }
  tridentMesh.visible = false;
  baseRig.rightArm.add(tridentMesh);

  // 3. Lance
  const lanceMesh = new THREE.Group();
  const lCone = new THREE.Mesh(new THREE.ConeGeometry(0.15, 1.95, 8), steelMat);
  lCone.rotation.x = Math.PI / 2;
  lCone.position.set(0, -0.55, 0.95);
  lanceMesh.add(lCone);
  lanceMesh.visible = false;
  baseRig.rightArm.add(lanceMesh);

  // Spectral Mount (for Passive Última Investida)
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
    new THREE.SphereGeometry(0.35, 10, 10),
    new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.5 })
  );
  enchantGlow.position.set(0, -0.55, 0.95);
  enchantGlow.visible = false;
  baseRig.rightArm.add(enchantGlow);

  const rig: ZombieKingRig = {
    ...baseRig,
    swordMesh,
    tridentMesh,
    lanceMesh,
    mountGroup,
    enchantGlow,
  };
  root.userData.rig = rig;
  return root;
}

export function createDesertMonkModel(team: Team, textures: ProceduralTextures): THREE.Group {
  const { root, rig: baseRig } = buildStandardBiped(team, textures, {
    radius: 0.95,
    torsoColor: 0xb45309,
    limbColor: 0xd97706,
    accentColor: 0xfde047,
    headColor: 0x92400e,
    metalness: 0.2,
    roughness: 0.65,
  });
  // Hood & Scarf
  const hood = new THREE.Mesh(
    new THREE.ConeGeometry(0.38, 0.55, 8),
    new THREE.MeshStandardMaterial({ color: 0xfef08a, roughness: 0.85 })
  );
  hood.position.set(0, 0.82, -0.02);
  baseRig.torso.add(hood);

  // Orbiting Sand Shields (2 charges)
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

  const rig: DesertMonkRig = { ...baseRig, sandShieldOrbit };
  root.userData.rig = rig;
  return root;
}

export function createBerserkModel(team: Team, textures: ProceduralTextures): THREE.Group {
  const { root, rig } = buildStandardBiped(team, textures, {
    radius: 1.2,
    scale: 1.24,
    torsoColor: 0x7f1d1d,
    limbColor: 0x9a3412,
    accentColor: 0xef4444,
    headColor: 0x7c2d12,
    metalness: 0.4,
    roughness: 0.55,
  });
  // Horned Helmet
  const hornMat = new THREE.MeshStandardMaterial({ color: 0xfef2f2, roughness: 0.35, metalness: 0.2 });
  for (const side of [-1, 1]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.45, 6), hornMat);
    horn.position.set(side * 0.28, 0.92, 0);
    horn.rotation.z = -side * 0.65;
    rig.torso.add(horn);
  }
  return root;
}

export function createMartinsModel(team: Team, textures: ProceduralTextures): THREE.Group {
  const { root, rig: baseRig } = buildStandardBiped(team, textures, {
    radius: 0.95,
    torsoColor: 0xfef08a,
    limbColor: 0x78350f,
    accentColor: 0xeab308,
    headColor: 0x78350f,
    metalness: 0.25,
    roughness: 0.55,
  });
  const sash = new THREE.Mesh(
    new THREE.CylinderGeometry(0.44, 0.46, 0.22, 12),
    new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.65 })
  );
  sash.position.y = -0.26;
  baseRig.torso.add(sash);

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

  const rig: MartinsRig = { ...baseRig, guardAura, rodaRing };
  root.userData.rig = rig;
  return root;
}

export function createChampionModelById(
  championId: ChampionId,
  team: Team,
  textures: ProceduralTextures
): THREE.Group {
  switch (championId) {
    case 'iron_golem':
      return createIronGolemModel(team, textures);
    case 'raku_turtle':
      return createRakuTurtleModel(team, textures);
    case 'engineer':
      return createEngineerModel(team, textures);
    case 'mole':
      return createMoleModel(team, textures);
    case 'mimic':
      return createMimicModel(team, textures);
    case 'taiga':
      return createTaigaModel(team, textures);
    case 'zombie_king':
      return createZombieKingModel(team, textures);
    case 'desert_monk':
      return createDesertMonkModel(team, textures);
    case 'berserk':
      return createBerserkModel(team, textures);
    case 'martins':
      return createMartinsModel(team, textures);
  }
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

export function createSandZoneMesh(kind: 'thorn_patch' | 'sand_prison' | 'quicksand' | 'fire_trail', radius: number): THREE.Group {
  const g = new THREE.Group();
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
      new THREE.CircleGeometry(radius, 24),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.42, side: THREE.DoubleSide })
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.05;
    g.add(disc);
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

export function createDummyModel(textures: ProceduralTextures): THREE.Group {
  const group = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x855832, roughness: 0.8, metalness: 0.05 });
  const strawMat = new THREE.MeshStandardMaterial({ color: 0xd9b86c, roughness: 0.9, metalness: 0 });

  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 1.8, 8), woodMat);
  post.position.y = 0.9;
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.36, 0.95, 10), strawMat);
  torso.position.y = 1.25;
  torso.castShadow = true;
  const cross = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.16, 0.16), woodMat);
  cross.position.y = 1.45;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), strawMat);
  head.position.y = 1.98;
  head.castShadow = true;

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.8, 1.8),
    new THREE.MeshBasicMaterial({ map: textures.contactShadowMap, transparent: true, depthWrite: false, opacity: 0.45 })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;

  group.add(shadow, post, torso, cross, head);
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
