import * as THREE from 'three';
import { WallObstacle } from './types';
import { ProceduralTextures } from './textures';

export interface ArenaMap {
  groundMesh: THREE.Mesh;
  waterMesh: THREE.Mesh;
  walls: WallObstacle[];
  blueSpawn: { x: number; z: number };
  redSpawn: { x: number; z: number };
  blueTurrets: Array<{ x: number; z: number; tier: 1 | 2 }>;
  redTurrets: Array<{ x: number; z: number; tier: 1 | 2 }>;
  blueNexusPos: { x: number; z: number };
  redNexusPos: { x: number; z: number };
  laneWaypointsBlueToRed: Array<{ x: number; z: number }>;
  laneWaypointsRedToBlue: Array<{ x: number; z: number }>;
  playableHalfSize: number;
}

export function buildMobaArena(scene: THREE.Scene, textures: ProceduralTextures): ArenaMap {
  const playableHalfSize = 46;

  // Extended terrain beyond playable bounds so no floating rectangle void exists
  const groundGeo = new THREE.PlaneGeometry(240, 240, 1, 1);
  const groundMat = new THREE.MeshStandardMaterial({
    map: textures.groundMap,
    roughness: 0.92,
    metalness: 0.04,
  });
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.receiveShadow = true;
  scene.add(groundMesh);

  // Diagonal Mid Lane Stone Road (Blue bottom-left [-38, 38] to Red top-right [38, -38])
  const laneLength = 110;
  const laneGeo = new THREE.PlaneGeometry(laneLength, 10.5);
  const laneMat = new THREE.MeshStandardMaterial({
    map: textures.laneStoneMap,
    roughness: 0.78,
    metalness: 0.08,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const laneMesh = new THREE.Mesh(laneGeo, laneMat);
  laneMesh.rotation.x = -Math.PI / 2;
  laneMesh.rotation.z = Math.PI / 4; // diagonal from (-X, +Z) to (+X, -Z)
  laneMesh.position.y = 0.025;
  laneMesh.receiveShadow = true;
  scene.add(laneMesh);

  // River running perpendicular across mid lane
  const waterGeo = new THREE.PlaneGeometry(11, 150);
  const waterMat = new THREE.MeshStandardMaterial({
    map: textures.waterMap,
    roughness: 0.18,
    metalness: 0.35,
    transparent: true,
    opacity: 0.88,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.rotation.z = Math.PI / 4; // perpendicular to lane! Wait: lane has rotZ = PI/4 -> along (1,-1). Perpendicular is -PI/4 -> along (1,1)
  waterMesh.rotation.z = -Math.PI / 4;
  waterMesh.position.y = 0.015;
  scene.add(waterMesh);

  // Flush stone bridge crossing over river in mid lane (never occludes ground indicators)
  const bridge = new THREE.Mesh(
    new THREE.PlaneGeometry(11.4, 10.5),
    new THREE.MeshStandardMaterial({
      map: textures.laneStoneMap,
      color: 0x94a3b8,
      roughness: 0.78,
      metalness: 0.14,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  bridge.rotation.x = -Math.PI / 2;
  bridge.rotation.z = Math.PI / 4;
  bridge.position.y = 0.032;
  bridge.receiveShadow = true;
  scene.add(bridge);

  // Base platforms (Blue & Red Fountains - flush with ground)
  const makeBasePlatform = (x: number, z: number, color: number) => {
    const plat = new THREE.Mesh(
      new THREE.CircleGeometry(11.8, 24),
      new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.75,
        metalness: 0.2,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    plat.rotation.x = -Math.PI / 2;
    plat.position.set(x, 0.02, z);
    plat.receiveShadow = true;
    scene.add(plat);

    const fountainRing = new THREE.Mesh(
      new THREE.RingGeometry(3.2, 3.8, 32),
      new THREE.MeshBasicMaterial({
        color,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      })
    );
    fountainRing.rotation.x = -Math.PI / 2;
    fountainRing.position.set(x + (x < 0 ? -4 : 4), 0.04, z + (z > 0 ? 4 : -4));
    scene.add(fountainRing);
  };

  makeBasePlatform(-35, 35, 0x38bdf8);
  makeBasePlatform(35, -35, 0xef4444);

  // Strategic Stone Jungle Walls / Pillars (Block movement AND catch Raku Q Shurikens for W wall-hops!)
  const walls: WallObstacle[] = [];
  const wallDefs: Array<{ id: string; x: number; z: number; radius: number; height: number }> = [
    // River side rock walls flanking mid lane (perfect for Q->W wall escapes & flanks)
    { id: 'wall_nw_1', x: -11, z: -3, radius: 2.3, height: 3.4 },
    { id: 'wall_se_1', x: 11, z: 3, radius: 2.3, height: 3.4 },
    { id: 'wall_nw_2', x: -3, z: -11, radius: 2.1, height: 3.0 },
    { id: 'wall_se_2', x: 3, z: 11, radius: 2.1, height: 3.0 },
    // Outer lane jungle walls
    { id: 'wall_blue_left', x: -23, z: 12, radius: 2.6, height: 3.6 },
    { id: 'wall_blue_right', x: -12, z: 23, radius: 2.6, height: 3.6 },
    { id: 'wall_red_left', x: 12, z: -23, radius: 2.6, height: 3.6 },
    { id: 'wall_red_right', x: 23, z: -12, radius: 2.6, height: 3.6 },
    // Deep river alcove rocks
    { id: 'wall_river_n', x: -19, z: -19, radius: 2.8, height: 3.8 },
    { id: 'wall_river_s', x: 19, z: 19, radius: 2.8, height: 3.8 },
  ];

  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x3b4252,
    roughness: 0.88,
    metalness: 0.08,
  });
  const mossCapMat = new THREE.MeshStandardMaterial({
    color: 0x2d4a3e,
    roughness: 0.9,
    metalness: 0.02,
  });

  for (const w of wallDefs) {
    const wallGroup = new THREE.Group();
    wallGroup.position.set(w.x, 0, w.z);

    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(w.radius * 0.85, w.radius * 1.05, w.height, 7),
      rockMat
    );
    pillar.position.y = w.height / 2;
    pillar.castShadow = true;
    pillar.receiveShadow = true;

    const topCap = new THREE.Mesh(
      new THREE.DodecahedronGeometry(w.radius * 0.82, 0),
      mossCapMat
    );
    topCap.scale.set(1.1, 0.45, 1.1);
    topCap.position.y = w.height;
    topCap.castShadow = true;

    const runeRing = new THREE.Mesh(
      new THREE.RingGeometry(w.radius * 1.02, w.radius * 1.12, 16),
      new THREE.MeshBasicMaterial({ color: 0x64748b, side: THREE.DoubleSide, transparent: true, opacity: 0.35 })
    );
    runeRing.rotation.x = -Math.PI / 2;
    runeRing.position.y = 0.03;

    wallGroup.add(pillar, topCap, runeRing);
    scene.add(wallGroup);

    walls.push({
      id: w.id,
      x: w.x,
      z: w.z,
      radius: w.radius,
      height: w.height,
      shape: 'cylinder',
    });
  }

  // Natural Perimeter Cliffs & Pine Tree Groves (InstancedMesh > 20 items)
  const treeCount = 72;
  const trunkGeo = new THREE.CylinderGeometry(0.28, 0.42, 2.2, 7);
  trunkGeo.translate(0, 1.1, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3b281c, roughness: 0.9 });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  trunks.castShadow = true;

  const crownGeo = new THREE.ConeGeometry(1.75, 4.4, 7);
  crownGeo.translate(0, 3.6, 0);
  const crownMat = new THREE.MeshStandardMaterial({ color: 0x1e4231, roughness: 0.85 });
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treeCount);
  crowns.castShadow = true;

  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  for (let i = 0; i < treeCount; i++) {
    const angle = (i / treeCount) * Math.PI * 2;
    const dist = 48 + (i % 5) * 4.5 + Math.sin(i * 3.1) * 2.5;
    const tx = Math.cos(angle) * dist;
    const tz = Math.sin(angle) * dist;
    const s = 0.85 + (i % 4) * 0.14;
    dummy.position.set(tx, 0, tz);
    dummy.rotation.set(0, angle + i, 0);
    dummy.scale.set(s, s * (0.9 + (i % 3) * 0.12), s);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    crowns.setMatrixAt(i, dummy.matrix);
    tint.setHSL(0.38 + ((i % 5) - 2) * 0.015, 0.36, 0.2 + (i % 3) * 0.04);
    crowns.setColorAt(i, tint);
  }
  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
  trunks.computeBoundingSphere();
  crowns.computeBoundingSphere();
  scene.add(trunks, crowns);

  // Outer perimeter rock cliff ring
  const cliffCount = 36;
  const cliffGeo = new THREE.DodecahedronGeometry(4.2, 0);
  const cliffMat = new THREE.MeshStandardMaterial({ color: 0x2a303c, roughness: 0.92 });
  const cliffs = new THREE.InstancedMesh(cliffGeo, cliffMat, cliffCount);
  for (let i = 0; i < cliffCount; i++) {
    const angle = (i / cliffCount) * Math.PI * 2;
    const dist = 54 + (i % 3) * 3;
    dummy.position.set(Math.cos(angle) * dist, 1.5, Math.sin(angle) * dist);
    dummy.rotation.set(i * 0.4, angle, i * 0.2);
    dummy.scale.set(1.4, 1.1 + (i % 3) * 0.35, 1.3);
    dummy.updateMatrix();
    cliffs.setMatrixAt(i, dummy.matrix);
  }
  cliffs.instanceMatrix.needsUpdate = true;
  cliffs.computeBoundingSphere();
  scene.add(cliffs);

  return {
    groundMesh,
    waterMesh,
    walls,
    blueSpawn: { x: -39, z: 39 },
    redSpawn: { x: 39, z: -39 },
    blueNexusPos: { x: -33, z: 33 },
    redNexusPos: { x: 33, z: -33 },
    blueTurrets: [
      { x: -13, z: 13, tier: 1 },
      { x: -24, z: 24, tier: 2 },
    ],
    redTurrets: [
      { x: 13, z: -13, tier: 1 },
      { x: 24, z: -24, tier: 2 },
    ],
    laneWaypointsBlueToRed: [
      { x: -21.5, z: 26.5 },
      { x: -10.5, z: 15.5 },
      { x: 0, z: 0 },
      { x: 15.5, z: -10.5 },
      { x: 26.5, z: -21.5 },
      { x: 33, z: -33 },
    ],
    laneWaypointsRedToBlue: [
      { x: 26.5, z: -21.5 },
      { x: 15.5, z: -10.5 },
      { x: 0, z: 0 },
      { x: -10.5, z: 15.5 },
      { x: -21.5, z: 26.5 },
      { x: -33, z: 33 },
    ],
    playableHalfSize,
  };
}
