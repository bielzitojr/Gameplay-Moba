import * as THREE from 'three';
import {
  AbilitySlot,
  ActiveAbilityDisplay,
  ArcaneEnchant,
  ChampionId,
  ChampionUnit,
  CombatEntity,
  EngineerAutomaton,
  EngineerRobot,
  EngineerStructure,
  SandZone,
  ScentMarker,
  SonarBlip,
  StuckShuriken,
  Team,
  TurretUnit,
  ZombieWeapon,
} from './types';
import { CHAMPIONS, TAIGA_TIGER_ABILITIES, ZOMBIE_KING_W_BY_WEAPON } from './champions';
import {
  createAutomatonModel,
  createEngineerRobotModel,
  createEngineerStructureModel,
  createSandZoneMesh,
  createShurikenMesh,
  createZombieMinionMesh,
  DesertMonkRig,
  GolemRig,
  MartinsRig,
  RakuRig,
  TaigaRig,
  ZombieKingRig,
} from './models';
import { ArenaMap } from './map';
import { ProceduralTextures } from './textures';
import { soundEngine } from './audio';

export interface EngineKitContext {
  scene: THREE.Scene;
  map: ArenaMap;
  textures: ProceduralTextures;
  matchTime: number;
  pointerWorld: { x: number; z: number };
  player: ChampionUnit;
  enemyChamp: ChampionUnit;
  turrets: TurretUnit[];
  engStructures: EngineerStructure[];
  engRobots: EngineerRobot[];
  engAutomatons: EngineerAutomaton[];
  sandZones: SandZone[];
  projectiles: Array<{
    id: string;
    kind: 'auto' | 'turret' | 'raku_q' | 'raku_r' | 'zombie_trident';
    ownerId: string;
    team: Team;
    x: number;
    y: number;
    z: number;
    dirX: number;
    dirZ: number;
    speed: number;
    distanceTraveled: number;
    maxDistance: number;
    radius: number;
    damage: number;
    targetId?: string;
    isRiderAttached?: boolean;
    boosted?: boolean;
    hitIds: Set<string>;
    mesh: THREE.Object3D;
  }>;
  sonarBlips: SonarBlip[];
  scentMarkers: ScentMarker[];
  uid: (prefix: string) => string;
  getAbilityHaste: (c: ChampionUnit) => number;
  recalculateStats: (c: ChampionUnit) => void;
  applyDamage: (
    target: CombatEntity,
    rawAmount: number,
    attacker: CombatEntity | null,
    attackerPos: { x: number; z: number } | null,
    isAbility?: boolean
  ) => void;
  applyBleed: (target: CombatEntity, source: ChampionUnit, basePerTick: number, kind?: 'bleed' | 'burn') => void;
  launchAirborne: (
    target: CombatEntity,
    duration: number,
    peakHeight: number,
    onLandShockwave?: CombatEntity['onLandShockwave']
  ) => void;
  spawnRingVFX: (x: number, z: number, maxRadius: number, color: number, duration: number) => void;
  spawnSteamPuff: (x: number, z: number, facing: number) => void;
  spawnFloatingText: (x: number, y: number, z: number, text: string, color: string, scale?: number) => void;
  spawnAutoProjectile: (source: CombatEntity, target: CombatEntity, color: number, isTurret?: boolean) => void;
  getEnemiesOf: (team: Team | 'neutral') => CombatEntity[];
  getAlliesOf: (team: Team | 'neutral') => CombatEntity[];
  findEntityById: (id: string) => CombatEntity | null;
  clampToWalkable: (x: number, z: number, radius: number) => { x: number; z: number };
  moveEntityToward: (e: CombatEntity, tx: number, tz: number, dt: number) => boolean;
  updateCommonEntityState: (e: CombatEntity, dt: number) => void;
  getActiveShurikenFor: (ownerId: string) => StuckShuriken | null;
  clearStuckShurikensFor: (ownerId: string) => void;
  recastRakuR: (c: ChampionUnit) => void;
  worldToScreen: (x: number, y: number, z: number) => { x: number; y: number; visible: boolean };
}

export function hasPassive(c: ChampionUnit, passiveId: ChampionId): boolean {
  return c.championId === passiveId || c.mimicAssimilatedPassives.includes(passiveId);
}

export function isChampionHardCC(c: CombatEntity): boolean {
  return c.airborneTimer > 0 || c.stunTimer > 0 || c.suppressTimer > 0 || !!c.grabbedById;
}

export function getEffectiveSlotSource(
  c: ChampionUnit,
  slot: AbilitySlot
): { sourceChampId: ChampionId; sourceSlot: AbilitySlot } {
  if (c.championId === 'mimic' && c.mimicCopiedAbilities[slot]) {
    const copied = c.mimicCopiedAbilities[slot]!;
    return { sourceChampId: copied.sourceChampId, sourceSlot: copied.slot };
  }
  return { sourceChampId: c.championId, sourceSlot: slot };
}

export function resolveActiveAbilitiesHUD(
  ctx: EngineKitContext,
  c: ChampionUnit
): Record<AbilitySlot, ActiveAbilityDisplay> {
  const cdScale = 100 / (100 + ctx.getAbilityHaste(c));
  const out = {} as Record<AbilitySlot, ActiveAbilityDisplay>;

  for (const slot of ['Q', 'W', 'E', 'R'] as AbilitySlot[]) {
    const rank = Math.max(1, c.abilityRanks[slot]);
    const { sourceChampId, sourceSlot } = getEffectiveSlotSource(c, slot);
    const def = CHAMPIONS[sourceChampId].abilities[sourceSlot];

    let name = def.name;
    let desc = def.fullDesc;
    let color = def.color;
    let cost = def.costs[Math.min(rank - 1, def.costs.length - 1)] ?? 0;
    let maxCd = (def.cooldowns[Math.min(rank - 1, def.cooldowns.length - 1)] ?? def.cooldowns[0]) * cdScale;
    let isPassiveOnly = def.castType === 'passive';
    let recastLabel: string | undefined;

    if (sourceChampId === 'taiga' && c.taigaTigerForm) {
      const tDef = TAIGA_TIGER_ABILITIES[sourceSlot];
      name = tDef.name;
      desc = tDef.desc;
      color = tDef.color;
      cost = tDef.costs[Math.min(rank - 1, tDef.costs.length - 1)] ?? 0;
      maxCd = (tDef.cooldowns[Math.min(rank - 1, tDef.cooldowns.length - 1)] ?? tDef.cooldowns[0]) * cdScale;
    }

    if (sourceChampId === 'zombie_king' && sourceSlot === 'W') {
      const wDef = ZOMBIE_KING_W_BY_WEAPON[c.zombieWeapon];
      name = wDef.name;
      desc = wDef.desc;
    }

    // Recast badges
    if (sourceChampId === 'raku_turtle' && sourceSlot === 'R' && c.rakuRidingR) recastLabel = 'R2';
    if (sourceChampId === 'mole' && sourceSlot === 'E' && c.moleEWindowTimer > 0) recastLabel = `E${c.moleEStep + 1}`;
    if (sourceChampId === 'taiga' && !c.taigaTigerForm && sourceSlot === 'Q' && c.taigaQ2Window > 0) recastLabel = 'Q2';
    if (sourceChampId === 'taiga' && !c.taigaTigerForm && sourceSlot === 'W' && c.taigaWShieldActive) recastLabel = 'W2';
    if (sourceChampId === 'berserk' && sourceSlot === 'W' && c.berserkGrabbedTargetId) recastLabel = 'W2';
    if (sourceChampId === 'martins' && sourceSlot === 'Q' && c.martinsQWindowTimer > 0) recastLabel = `Q${c.martinsQStep + 1}`;
    if (sourceChampId === 'martins' && sourceSlot === 'W' && c.martinsWCounterWindow > 0) recastLabel = 'W2';
    if (sourceChampId === 'engineer' && sourceSlot === 'R' && c.engFusionFirstId) recastLabel = 'FUNDIR';

    out[slot] = {
      slot,
      name,
      desc,
      color,
      cost,
      maxCooldown: maxCd,
      isPassiveOnly,
      recastLabel,
    };
  }
  return out;
}

export function getAimMetaForSlot(
  c: ChampionUnit,
  slot: AbilitySlot
): { range: number; castType: 'self' | 'direction' | 'target' | 'recast' | 'passive' } {
  const { sourceChampId, sourceSlot } = getEffectiveSlotSource(c, slot);
  if (sourceChampId === 'taiga' && c.taigaTigerForm) {
    const t = TAIGA_TIGER_ABILITIES[sourceSlot];
    return { range: t.range, castType: t.castType };
  }
  if (sourceChampId === 'zombie_king' && sourceSlot === 'W') {
    return { range: ZOMBIE_KING_W_BY_WEAPON[c.zombieWeapon].range, castType: 'direction' };
  }
  const def = CHAMPIONS[sourceChampId].abilities[sourceSlot];
  return { range: def.range, castType: def.castType };
}

export function executeChampionAbility(
  ctx: EngineKitContext,
  c: ChampionUnit,
  slot: AbilitySlot,
  targetX: number,
  targetZ: number,
  targetEntityId: string | null
): boolean {
  if (!c.alive || c.rakuInShell || isChampionHardCC(c)) return false;

  // Handle active recasts before cooldown/cost check!
  const { sourceChampId, sourceSlot } = getEffectiveSlotSource(c, slot);
  const rank = c.abilityRanks[slot];
  if (rank <= 0) return false;

  // Recast shortcuts
  if (sourceChampId === 'raku_turtle' && sourceSlot === 'R' && c.rakuRidingR) {
    ctx.recastRakuR(c);
    return true;
  }
  if (sourceChampId === 'taiga' && !c.taigaTigerForm && sourceSlot === 'Q' && c.taigaQ2Window > 0) {
    return castTaigaHumanQ2(ctx, c, slot, rank, targetX, targetZ);
  }
  if (sourceChampId === 'taiga' && !c.taigaTigerForm && sourceSlot === 'W' && c.taigaWShieldActive) {
    detonateTaigaW(ctx, c, slot, rank);
    return true;
  }
  if (sourceChampId === 'mole' && sourceSlot === 'E' && c.moleEWindowTimer > 0) {
    return castMoleEStep(ctx, c, slot, rank);
  }
  if (sourceChampId === 'berserk' && sourceSlot === 'W' && c.berserkGrabbedTargetId) {
    return throwBerserkGrabbed(ctx, c, slot, rank, targetX, targetZ);
  }
  if (sourceChampId === 'martins' && sourceSlot === 'Q' && c.martinsQWindowTimer > 0) {
    return castMartinsQStep(ctx, c, slot, rank, targetX, targetZ);
  }
  if (sourceChampId === 'martins' && sourceSlot === 'W' && c.martinsWCounterWindow > 0) {
    return castMartinsWCounter(ctx, c, slot, rank, targetX, targetZ);
  }

  // Standard CD & Cost checks
  if (c.cooldowns[slot] > 0) return false;

  // Passive-only ability (Toupeira W)
  if (sourceChampId === 'mole' && sourceSlot === 'W') {
    if (c.isPlayer) ctx.spawnFloatingText(c.x, 2.3, c.z, 'Habilidade Passiva!', '#f59e0b', 0.9);
    return false;
  }

  const cdScale = 100 / (100 + ctx.getAbilityHaste(c));
  const hudMeta = resolveActiveAbilitiesHUD(ctx, c)[slot];
  const cost = hudMeta.cost;
  const baseCd = hudMeta.maxCooldown / cdScale;

  if (c.resource < cost) {
    if (c.isPlayer) {
      ctx.spawnFloatingText(c.x, 2.3, c.z, `Sem ${CHAMPIONS[c.championId].resourceName}`, '#60a5fa', 0.9);
    }
    return false;
  }

  c.recallTimer = 0;

  // ==================== MÍMICO (Apropriação de Habilidade) ====================
  if (c.championId === 'mimic' && !c.mimicCopiedAbilities[slot]) {
    const targetChamp = findNearestTargetChampion(ctx, c, targetX, targetZ, targetEntityId, 11.5);
    if (!targetChamp) {
      if (c.isPlayer) ctx.spawnFloatingText(c.x, 2.4, c.z, 'Aproxime-se de um campeão!', '#c084fc', 0.95);
      return false;
    }
    c.resource -= cost;
    c.cooldowns[slot] = 1.5;
    c.mimicCopiedAbilities[slot] = { sourceChampId: targetChamp.championId, slot };
    const copiedName = CHAMPIONS[targetChamp.championId].abilities[slot].name;
    ctx.spawnRingVFX(c.x, c.z, 2.5, 0xc084fc, 0.55);
    ctx.spawnRingVFX(targetChamp.x, targetChamp.z, 2.2, 0xe879f9, 0.5);
    ctx.spawnFloatingText(c.x, 2.7, c.z, `Copiou: ${copiedName}!`, '#e879f9', 1.15);
    soundEngine.playLevelUp();
    return true;
  }

  // Dispatch by effective champion kit!
  switch (sourceChampId) {
    case 'iron_golem':
      return executeIronGolem(ctx, c, slot, sourceSlot, rank, cost, baseCd * cdScale, targetX, targetZ, targetEntityId);
    case 'raku_turtle':
      return executeRaku(ctx, c, slot, sourceSlot, rank, cost, baseCd * cdScale, targetX, targetZ);
    case 'engineer':
      return executeEngineer(ctx, c, slot, sourceSlot, rank, cost, baseCd * cdScale, targetX, targetZ, targetEntityId);
    case 'mole':
      return executeMole(ctx, c, slot, sourceSlot, rank, cost, baseCd * cdScale, targetX, targetZ);
    case 'taiga':
      return executeTaiga(ctx, c, slot, sourceSlot, rank, cost, baseCd * cdScale, targetX, targetZ, targetEntityId);
    case 'zombie_king':
      return executeZombieKing(ctx, c, slot, sourceSlot, rank, cost, baseCd * cdScale, targetX, targetZ);
    case 'desert_monk':
      return executeDesertMonk(ctx, c, slot, sourceSlot, rank, cost, baseCd * cdScale, targetX, targetZ);
    case 'berserk':
      return executeBerserk(ctx, c, slot, sourceSlot, rank, cost, baseCd * cdScale, targetX, targetZ, targetEntityId);
    case 'martins':
      return executeMartins(ctx, c, slot, sourceSlot, rank, cost, baseCd * cdScale, targetX, targetZ);
    case 'mimic':
      return false;
  }
}

function findNearestTargetChampion(
  ctx: EngineKitContext,
  caster: ChampionUnit,
  tx: number,
  tz: number,
  targetEntityId: string | null,
  maxRange: number
): ChampionUnit | null {
  const champs = [ctx.player, ctx.enemyChamp].filter((ch) => ch.alive && ch.id !== caster.id);
  if (targetEntityId) {
    const direct = champs.find((ch) => ch.id === targetEntityId);
    if (direct && Math.hypot(direct.x - caster.x, direct.z - caster.z) <= maxRange) return direct;
  }
  let best: ChampionUnit | null = null;
  let bestDist = Infinity;
  for (const ch of champs) {
    if (Math.hypot(ch.x - caster.x, ch.z - caster.z) <= maxRange) {
      const cursorD = Math.hypot(ch.x - tx, ch.z - tz);
      if (cursorD < bestDist) {
        bestDist = cursorD;
        best = ch;
      }
    }
  }
  return best;
}

// ==================== 1. IRON GOLEM ====================
function executeIronGolem(
  ctx: EngineKitContext,
  c: ChampionUnit,
  slot: AbilitySlot,
  effSlot: AbilitySlot,
  rank: number,
  cost: number,
  cd: number,
  targetX: number,
  targetZ: number,
  targetEntityId: string | null
): boolean {
  if (effSlot === 'Q') {
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    c.golemQTimer = 3.0;
    ctx.spawnRingVFX(c.x, c.z, 2.0, 0xfbbf24, 0.4);
    ctx.spawnFloatingText(c.x, 2.6, c.z, 'Impacto Suspensor!', '#fbbf24', 1.0);
    soundEngine.playHit(true);
    return true;
  }
  if (effSlot === 'W') {
    const dx = targetX - c.x;
    const dz = targetZ - c.z;
    const len = Math.hypot(dx, dz) || 1;
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    c.golemWTimer = 0.48;
    c.golemWDir = { x: dx / len, z: dz / len };
    c.facing = Math.atan2(c.golemWDir.x, c.golemWDir.z);
    c.golemWHitIds.clear();
    c.moveTarget = null;
    c.attackTargetId = null;
    soundEngine.playSteamClang();
    return true;
  }
  if (effSlot === 'E') {
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    c.golemETimer = 4.0;
    c.golemESteamTimer = 0;
    const shieldAmount = 110 + rank * 42 + c.maxHp * 0.12;
    c.shield = Math.max(c.shield, shieldAmount);
    c.shieldTimer = 4.0;
    ctx.recalculateStats(c);
    ctx.spawnRingVFX(c.x, c.z, 2.4, 0x38bdf8, 0.5);
    ctx.spawnFloatingText(c.x, 2.7, c.z, `Escudo +${Math.round(shieldAmount)}`, '#38bdf8', 1.05);
    soundEngine.playSteamClang();
    return true;
  }
  if (effSlot === 'R') {
    let target: CombatEntity | null = targetEntityId ? ctx.findEntityById(targetEntityId) : null;
    if (target && (target.team === c.team || !target.alive || Math.hypot(target.x - c.x, target.z - c.z) > 4.8)) {
      target = null;
    }
    if (!target) {
      const enemies = ctx
        .getEnemiesOf(c.team)
        .filter((e) => e.kind !== 'turret' && e.kind !== 'nexus' && Math.hypot(e.x - c.x, e.z - c.z) <= 4.8);
      enemies.sort((a, b) => (a.kind === 'champion' ? -1 : 1) - (b.kind === 'champion' ? -1 : 1));
      target = enemies[0] ?? null;
    }
    if (!target) {
      if (c.isPlayer) ctx.spawnFloatingText(c.x, 2.4, c.z, 'Nenhum alvo no alcance!', '#ef4444', 0.9);
      return false;
    }
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    c.facing = Math.atan2(target.x - c.x, target.z - c.z);
    c.golemRAnimTimer = 0.5;
    c.moveTarget = null;
    const initialDmg = 145 + rank * 85 + c.ad * 1.05;
    const landDmg = 115 + rank * 65 + c.ad * 0.75;
    ctx.applyDamage(target, initialDmg, c, { x: c.x, z: c.z }, true);
    ctx.launchAirborne(target, 1.35, 7.8, {
      sourceId: c.id,
      team: c.team as Team,
      damage: landDmg,
      radius: 3.8,
    });
    ctx.spawnRingVFX(target.x, target.z, 2.8, 0xef4444, 0.55);
    ctx.spawnFloatingText(target.x, 3.2, target.z, 'LANÇAMENTO COLOSSAL!', '#ef4444', 1.2);
    soundEngine.playKnockup();
    return true;
  }
  return false;
}

// ==================== 2. RAKU (ZAC - TARTARUGA NINJA) ====================
function executeRaku(
  ctx: EngineKitContext,
  c: ChampionUnit,
  slot: AbilitySlot,
  effSlot: AbilitySlot,
  rank: number,
  cost: number,
  cd: number,
  targetX: number,
  targetZ: number
): boolean {
  if (effSlot === 'Q') {
    const dx = targetX - c.x;
    const dz = targetZ - c.z;
    const len = Math.hypot(dx, dz) || 1;
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    c.facing = Math.atan2(dx / len, dz / len);
    ctx.clearStuckShurikensFor(c.id);
    const sMesh = createShurikenMesh(0.72, 0x2dd4bf);
    sMesh.position.set(c.x, 1.0, c.z);
    ctx.scene.add(sMesh);
    ctx.projectiles.push({
      id: ctx.uid('proj'),
      kind: 'raku_q',
      ownerId: c.id,
      team: c.team as Team,
      x: c.x + (dx / len) * 0.9,
      y: 1.0,
      z: c.z + (dz / len) * 0.9,
      dirX: dx / len,
      dirZ: dz / len,
      speed: 25,
      distanceTraveled: 0,
      maxDistance: 11.5,
      radius: 0.65,
      damage: 70 + rank * 36 + c.ad * 0.85,
      hitIds: new Set(),
      mesh: sMesh,
    });
    soundEngine.playShurikenThrow();
    return true;
  }
  if (effSlot === 'W') {
    const stuck = ctx.getActiveShurikenFor(c.id);
    if (!stuck) {
      if (c.isPlayer) ctx.spawnFloatingText(c.x, 2.3, c.z, 'Nenhuma shuriken presa!', '#2dd4bf', 0.9);
      return false;
    }
    if (Math.hypot(stuck.x - c.x, stuck.z - c.z) > 16.0) {
      if (c.isPlayer) ctx.spawnFloatingText(c.x, 2.3, c.z, 'Shuriken fora de alcance!', '#2dd4bf', 0.9);
      return false;
    }
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    c.moveTarget = null;
    ctx.spawnRingVFX(c.x, c.z, 1.6, 0x94a3b8, 0.4);
    if (stuck.attachedTargetId) {
      const enemy = ctx.findEntityById(stuck.attachedTargetId);
      if (enemy && enemy.alive) {
        const tx = c.x - enemy.x;
        const tz = c.z - enemy.z;
        const d = Math.hypot(tx, tz) || 1;
        const dest = ctx.clampToWalkable(
          enemy.x + (tx / d) * (enemy.radius + c.radius + 0.3),
          enemy.z + (tz / d) * (enemy.radius + c.radius + 0.3),
          c.radius
        );
        c.x = dest.x;
        c.z = dest.z;
        c.facing = Math.atan2(enemy.x - c.x, enemy.z - c.z);
        ctx.applyDamage(enemy, 72 + rank * 38 + c.ad * 0.8, c, { x: c.x, z: c.z }, true);
        ctx.applyBleed(enemy, c, 24 + rank * 12 + c.ad * 0.28);
        ctx.spawnFloatingText(enemy.x, 2.6, enemy.z, 'Retorno Cortante!', '#34d399', 1.1);
        ctx.spawnRingVFX(enemy.x, enemy.z, 2.2, 0x34d399, 0.45);
      }
    } else {
      const dest = ctx.clampToWalkable(
        stuck.x + stuck.wallNormalX * (c.radius + 0.45),
        stuck.z + stuck.wallNormalZ * (c.radius + 0.45),
        c.radius
      );
      c.x = dest.x;
      c.z = dest.z;
      c.cooldowns.Q = Math.max(0, c.cooldowns.Q * 0.7);
      ctx.spawnRingVFX(c.x, c.z, 1.9, 0x2dd4bf, 0.45);
      ctx.spawnFloatingText(c.x, 2.4, c.z, 'Shuriken Recuperada', '#2dd4bf', 0.95);
    }
    ctx.clearStuckShurikensFor(c.id);
    soundEngine.playTeleportSlash();
    return true;
  }
  if (effSlot === 'E') {
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    c.rakuETimer = 2.5;
    c.rakuETickTimer = 0;
    ctx.recalculateStats(c);
    ctx.spawnRingVFX(c.x, c.z, 2.9, 0x14b8a6, 0.4);
    soundEngine.playShurikenThrow();
    return true;
  }
  if (effSlot === 'R') {
    const dx = targetX - c.x;
    const dz = targetZ - c.z;
    const len = Math.hypot(dx, dz) || 1;
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    c.facing = Math.atan2(dx / len, dz / len);
    c.moveTarget = null;
    c.attackTargetId = null;
    const rMesh = createShurikenMesh(1.45, 0xf43f5e);
    rMesh.position.set(c.x, 0.45, c.z);
    ctx.scene.add(rMesh);
    const projId = ctx.uid('proj');
    ctx.projectiles.push({
      id: projId,
      kind: 'raku_r',
      ownerId: c.id,
      team: c.team as Team,
      x: c.x,
      y: 0.45,
      z: c.z,
      dirX: dx / len,
      dirZ: dz / len,
      speed: 18.5,
      distanceTraveled: 0,
      maxDistance: 14.0,
      radius: 2.0,
      damage: 135 + rank * 75 + c.ad * 0.95,
      isRiderAttached: true,
      boosted: false,
      hitIds: new Set(),
      mesh: rMesh,
    });
    c.rakuRidingR = true;
    c.rakuRProjectileId = projId;
    ctx.spawnRingVFX(c.x, c.z, 2.6, 0xf43f5e, 0.5);
    soundEngine.playTeleportSlash();
    return true;
  }
  return false;
}

// ==================== 3. ENGENHEIRO ====================
function clampTargetPoint(
  ctx: EngineKitContext,
  c: ChampionUnit,
  tx: number,
  tz: number,
  maxRange: number,
  radius = 0.8
): { x: number; z: number } {
  const dx = tx - c.x;
  const dz = tz - c.z;
  const dist = Math.hypot(dx, dz);
  const clampedDist = Math.min(maxRange, dist);
  const nx = dist > 0.01 ? dx / dist : Math.sin(c.facing);
  const nz = dist > 0.01 ? dz / dist : Math.cos(c.facing);
  return ctx.clampToWalkable(c.x + nx * clampedDist, c.z + nz * clampedDist, radius);
}

function spawnFactoryRobots(ctx: EngineKitContext, s: EngineerStructure, owner: ChampionUnit | null) {
  const team = s.team as Team;
  const roles: Array<EngineerRobot['robotRole']> = s.upgraded
    ? ['offensive', 'defender', 'support']
    : ['standard', 'standard'];

  roles.forEach((role, idx) => {
    const angle = (idx - 1) * 0.9;
    const rx = s.x + Math.cos(angle) * 1.3;
    const rz = s.z + Math.sin(angle) * 1.3;
    const mesh = createEngineerRobotModel(role, team, ctx.textures);
    mesh.position.set(rx, 0, rz);
    ctx.scene.add(mesh);

    const isDef = role === 'defender';
    const isOff = role === 'offensive';
    const isSup = role === 'support';
    const adScale = owner ? owner.ad * 0.35 : 15;

    ctx.engRobots.push({
      id: ctx.uid('erob'),
      kind: 'eng_robot',
      robotMode: 'advance',
      robotRole: role,
      ownerId: s.ownerId,
      homeX: s.x,
      homeZ: s.z,
      supportHealTimer: 1.5,
      lifeRemaining: 24,
      name: isOff ? 'Robô Ofensivo' : isDef ? 'Robô Defensor' : isSup ? 'Robô Suporte' : 'Robô de Linha',
      team,
      x: rx,
      y: 0,
      z: rz,
      facing: 0,
      radius: 0.58,
      hp: isDef ? 420 : s.upgraded ? 280 : 210,
      maxHp: isDef ? 420 : s.upgraded ? 280 : 210,
      shield: 0,
      shieldTimer: 0,
      armor: isDef ? 40 : 14,
      ad: (isOff ? 38 : isSup ? 16 : 24) + adScale * 0.55,
      moveSpeed: 5.1,
      attackRange: isSup ? 4.4 : 1.9,
      attackSpeed: isOff ? 1.15 : 0.9,
      attackCooldown: 0,
      attackWindup: 0,
      pendingAttackTargetId: null,
      alive: true,
      respawnTimer: 0,
      airborneTimer: 0,
      airborneDuration: 0,
      airbornePeakHeight: 0,
      airborneOriginY: 0,
      qKnockupImmunityTimer: 0,
      stunTimer: 0,
      suppressTimer: 0,
      suppressedById: null,
      grabbedById: null,
      thrownVelX: 0,
      thrownVelZ: 0,
      thrownTimer: 0,
      thrownSourceId: null,
      thrownFriendly: false,
      slowTimer: 0,
      slowAmount: 0,
      bleeds: [],
      huntMarkTimer: 0,
      mesh,
      hitFlashTimer: 0,
    });
  });
}

function executeEngineer(
  ctx: EngineKitContext,
  c: ChampionUnit,
  slot: AbilitySlot,
  effSlot: AbilitySlot,
  rank: number,
  cost: number,
  cd: number,
  targetX: number,
  targetZ: number,
  targetEntityId: string | null
): boolean {
  if (effSlot === 'Q') {
    const pos = clampTargetPoint(ctx, c, targetX, targetZ, 7.5, 1.3);
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    const mesh = createEngineerStructureModel('factory', c.team as Team, ctx.textures);
    mesh.position.set(pos.x, 0, pos.z);
    ctx.scene.add(mesh);

    const st: EngineerStructure = {
      id: ctx.uid('engs'),
      kind: 'eng_structure',
      structureType: 'factory',
      ownerId: c.id,
      originalTeam: c.team as Team,
      hijackTimer: 0,
      upgraded: false,
      spawnTimer: 5.5,
      lifeRemaining: 30,
      name: 'Base Mecânica',
      team: c.team as Team,
      x: pos.x,
      y: 0,
      z: pos.z,
      facing: c.facing,
      radius: 1.3,
      hp: 460 + rank * 75,
      maxHp: 460 + rank * 75,
      shield: 0,
      shieldTimer: 0,
      armor: 25,
      ad: 0,
      moveSpeed: 0,
      attackRange: 0,
      attackSpeed: 0,
      attackCooldown: 0,
      attackWindup: 0,
      pendingAttackTargetId: null,
      alive: true,
      respawnTimer: 0,
      airborneTimer: 0,
      airborneDuration: 0,
      airbornePeakHeight: 0,
      airborneOriginY: 0,
      qKnockupImmunityTimer: 0,
      stunTimer: 0,
      suppressTimer: 0,
      suppressedById: null,
      grabbedById: null,
      thrownVelX: 0,
      thrownVelZ: 0,
      thrownTimer: 0,
      thrownSourceId: null,
      thrownFriendly: false,
      slowTimer: 0,
      slowAmount: 0,
      bleeds: [],
      huntMarkTimer: 0,
      mesh,
      hitFlashTimer: 0,
    };
    ctx.engStructures.push(st);
    spawnFactoryRobots(ctx, st, c);
    ctx.spawnRingVFX(pos.x, pos.z, 2.2, 0x0ea5e9, 0.45);
    soundEngine.playSteamClang();
    return true;
  }

  if (effSlot === 'W') {
    const pos = clampTargetPoint(ctx, c, targetX, targetZ, 7.5, 1.2);
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    const mesh = createEngineerStructureModel('turret_nest', c.team as Team, ctx.textures);
    mesh.position.set(pos.x, 0, pos.z);
    ctx.scene.add(mesh);

    const st: EngineerStructure = {
      id: ctx.uid('engs'),
      kind: 'eng_structure',
      structureType: 'turret_nest',
      ownerId: c.id,
      originalTeam: c.team as Team,
      hijackTimer: 0,
      upgraded: false,
      spawnTimer: 0,
      lifeRemaining: 28,
      name: 'Torreta de Artilharia',
      team: c.team as Team,
      x: pos.x,
      y: 0,
      z: pos.z,
      facing: c.facing,
      radius: 1.2,
      hp: 390 + rank * 65,
      maxHp: 390 + rank * 65,
      shield: 0,
      shieldTimer: 0,
      armor: 22,
      ad: 34 + rank * 12 + c.ad * 0.42,
      moveSpeed: 0,
      attackRange: 6.8,
      attackSpeed: 1.15,
      attackCooldown: 0.2,
      attackWindup: 0,
      pendingAttackTargetId: null,
      alive: true,
      respawnTimer: 0,
      airborneTimer: 0,
      airborneDuration: 0,
      airbornePeakHeight: 0,
      airborneOriginY: 0,
      qKnockupImmunityTimer: 0,
      stunTimer: 0,
      suppressTimer: 0,
      suppressedById: null,
      grabbedById: null,
      thrownVelX: 0,
      thrownVelZ: 0,
      thrownTimer: 0,
      thrownSourceId: null,
      thrownFriendly: false,
      slowTimer: 0,
      slowAmount: 0,
      bleeds: [],
      huntMarkTimer: 0,
      mesh,
      hitFlashTimer: 0,
    };
    ctx.engStructures.push(st);

    // Spawn 2 stationary shooter robots guarding the nest
    for (const side of [-1, 1]) {
      const rx = pos.x + side * 1.15;
      const rz = pos.z + 0.6;
      const rMesh = createEngineerRobotModel('standard', c.team as Team, ctx.textures);
      rMesh.position.set(rx, 0, rz);
      ctx.scene.add(rMesh);
      ctx.engRobots.push({
        id: ctx.uid('erob'),
        kind: 'eng_robot',
        robotMode: 'guard',
        robotRole: 'standard',
        ownerId: c.id,
        homeX: pos.x,
        homeZ: pos.z,
        supportHealTimer: 0,
        lifeRemaining: 28,
        name: 'Robô Atirador',
        team: c.team as Team,
        x: rx,
        y: 0,
        z: rz,
        facing: 0,
        radius: 0.55,
        hp: 190 + rank * 35,
        maxHp: 190 + rank * 35,
        shield: 0,
        shieldTimer: 0,
        armor: 12,
        ad: 22 + rank * 8 + c.ad * 0.28,
        moveSpeed: 3.5,
        attackRange: 6.2,
        attackSpeed: 1.0,
        attackCooldown: 0.2,
        attackWindup: 0,
        pendingAttackTargetId: null,
        alive: true,
        respawnTimer: 0,
        airborneTimer: 0,
        airborneDuration: 0,
        airbornePeakHeight: 0,
        airborneOriginY: 0,
        qKnockupImmunityTimer: 0,
        stunTimer: 0,
        suppressTimer: 0,
        suppressedById: null,
        grabbedById: null,
        thrownVelX: 0,
        thrownVelZ: 0,
        thrownTimer: 0,
        thrownSourceId: null,
        thrownFriendly: false,
        slowTimer: 0,
        slowAmount: 0,
        bleeds: [],
        huntMarkTimer: 0,
        mesh: rMesh,
        hitFlashTimer: 0,
      });
    }
    ctx.spawnRingVFX(pos.x, pos.z, 2.2, 0xf59e0b, 0.45);
    soundEngine.playSteamClang();
    return true;
  }

  if (effSlot === 'E') {
    const allied = ctx.engStructures
      .filter((s) => s.alive && s.team === c.team && !s.upgraded && Math.hypot(s.x - c.x, s.z - c.z) <= 10)
      .sort((a, b) => Math.hypot(a.x - targetX, a.z - targetZ) - Math.hypot(b.x - targetX, b.z - targetZ))[0];

    if (!allied) {
      if (c.isPlayer) ctx.spawnFloatingText(c.x, 2.4, c.z, 'Nenhuma estrutura aliada próxima!', '#22d3ee', 0.95);
      return false;
    }

    c.resource -= cost;
    c.cooldowns[slot] = cd;
    allied.upgraded = true;
    allied.mesh.scale.set(1.18, 1.18, 1.18);

    if (allied.structureType === 'factory') {
      spawnFactoryRobots(ctx, allied, c);
      ctx.spawnFloatingText(allied.x, 2.8, allied.z, 'Tropas Especializadas!', '#22d3ee', 1.1);
    } else {
      allied.attackRange += 2.8;
      allied.attackSpeed *= 1.55;
      allied.ad = Math.round(allied.ad * 1.35);
      for (const r of ctx.engRobots) {
        if (r.alive && r.robotMode === 'guard' && Math.hypot(r.homeX - allied.x, r.homeZ - allied.z) < 1.5) {
          r.attackRange += 2.6;
          r.attackSpeed *= 1.45;
          r.ad = Math.round(r.ad * 1.3);
        }
      }
      ctx.spawnFloatingText(allied.x, 2.8, allied.z, 'Artilharia Aprimorada!', '#fbbf24', 1.1);
    }
    ctx.spawnRingVFX(allied.x, allied.z, 2.8, 0x22d3ee, 0.55);
    soundEngine.playLevelUp();
    return true;
  }

  if (effSlot === 'R') {
    // Find structure near cursor (enemy or allied)
    const candidates: Array<TurretUnit | EngineerStructure> = [
      ...ctx.turrets.filter((t) => t.alive),
      ...ctx.engStructures.filter((s) => s.alive),
    ].filter((st) => Math.hypot(st.x - c.x, st.z - c.z) <= 11.5);

    let chosen: TurretUnit | EngineerStructure | null = null;
    if (targetEntityId) {
      chosen = candidates.find((st) => st.id === targetEntityId) ?? null;
    }
    if (!chosen) {
      candidates.sort((a, b) => Math.hypot(a.x - targetX, a.z - targetZ) - Math.hypot(b.x - targetX, b.z - targetZ));
      chosen = candidates[0] ?? null;
    }

    if (!chosen) {
      if (c.isPlayer) ctx.spawnFloatingText(c.x, 2.4, c.z, 'Selecione uma estrutura!', '#eab308', 0.95);
      return false;
    }

    // Enemy structure -> Hijack for 15s!
    if (chosen.team !== c.team) {
      c.resource -= cost;
      c.cooldowns[slot] = cd;
      c.engFusionFirstId = null;
      if (chosen.kind === 'turret') {
        chosen.team = c.team as Team;
        chosen.hijackOwnerId = c.id;
        chosen.hijackTimer = 15.0;
      } else {
        chosen.team = c.team as Team;
        chosen.hijackTimer = 15.0;
      }
      ctx.spawnRingVFX(chosen.x, chosen.z, 3.6, 0xeab308, 0.65);
      ctx.spawnFloatingText(chosen.x, 3.5, chosen.z, 'MONOPÓLIO! (15s)', '#eab308', 1.25);
      soundEngine.playLevelUp();
      return true;
    }

    // Allied structure -> 2-step Fusion into Automaton!
    if (!c.engFusionFirstId) {
      const otherAllied = candidates.filter((st) => st.team === c.team && st.id !== chosen!.id);
      if (otherAllied.length === 0) {
        if (c.isPlayer) ctx.spawnFloatingText(c.x, 2.5, c.z, 'Precisa de 2 estruturas aliadas!', '#eab308', 0.95);
        return false;
      }
      if (!c.isPlayer) {
        // AI auto-fuses with second closest
        return fuseAlliedStructures(ctx, c, slot, cost, cd, chosen, otherAllied[0]);
      }
      c.engFusionFirstId = chosen.id;
      ctx.spawnRingVFX(chosen.x, chosen.z, 2.4, 0xfacc15, 0.5);
      ctx.spawnFloatingText(chosen.x, 2.8, chosen.z, '1ª Estrutura! Clique na 2ª com R', '#facc15', 1.0);
      soundEngine.playGoldChime();
      return true;
    } else {
      const first = ctx.findEntityById(c.engFusionFirstId) as TurretUnit | EngineerStructure | null;
      c.engFusionFirstId = null;
      if (!first || !first.alive || first.team !== c.team || first.id === chosen.id) {
        if (c.isPlayer) ctx.spawnFloatingText(c.x, 2.4, c.z, 'Selecione outra estrutura aliada!', '#eab308', 0.95);
        return false;
      }
      return fuseAlliedStructures(ctx, c, slot, cost, cd, first, chosen);
    }
  }
  return false;
}

function fuseAlliedStructures(
  ctx: EngineKitContext,
  c: ChampionUnit,
  slot: AbilitySlot,
  cost: number,
  cd: number,
  s1: TurretUnit | EngineerStructure,
  s2: TurretUnit | EngineerStructure
): boolean {
  c.resource -= cost;
  c.cooldowns[slot] = cd;

  const hasFactoryTrait =
    (s1.kind === 'eng_structure' && s1.structureType === 'factory') ||
    (s2.kind === 'eng_structure' && s2.structureType === 'factory');
  const hasTurretTrait =
    s1.kind === 'turret' ||
    s2.kind === 'turret' ||
    (s1.kind === 'eng_structure' && s1.structureType === 'turret_nest') ||
    (s2.kind === 'eng_structure' && s2.structureType === 'turret_nest');

  const spawnX = (s1.x + s2.x) * 0.5;
  const spawnZ = (s1.z + s2.z) * 0.5;
  const pos = ctx.clampToWalkable(spawnX, spawnZ, 1.4);

  // Destroy engineer structures used in fusion; keep map turrets intact!
  for (const s of [s1, s2]) {
    if (s.kind === 'eng_structure') {
      s.alive = false;
      ctx.scene.remove(s.mesh);
    }
  }

  const mesh = createAutomatonModel(c.team as Team, ctx.textures);
  mesh.position.set(pos.x, 0, pos.z);
  ctx.scene.add(mesh);

  const rank = c.abilityRanks[slot];
  const auto: EngineerAutomaton = {
    id: ctx.uid('auto'),
    kind: 'eng_automaton',
    ownerId: c.id,
    hasFactoryTrait,
    hasTurretTrait,
    spawnTimer: 4.5,
    lifeRemaining: 30,
    name: 'Autômato Fundido',
    team: c.team as Team,
    x: pos.x,
    y: 0,
    z: pos.z,
    facing: c.facing,
    radius: 1.4,
    hp: 950 + rank * 250 + c.maxHp * 0.25,
    maxHp: 950 + rank * 250 + c.maxHp * 0.25,
    shield: 0,
    shieldTimer: 0,
    armor: 45,
    ad: 68 + rank * 24 + c.ad * 0.6,
    moveSpeed: 5.2,
    attackRange: hasTurretTrait ? 7.8 : 2.8,
    attackSpeed: hasTurretTrait ? 1.2 : 0.95,
    attackCooldown: 0,
    attackWindup: 0,
    pendingAttackTargetId: null,
    alive: true,
    respawnTimer: 0,
    airborneTimer: 0,
    airborneDuration: 0,
    airbornePeakHeight: 0,
    airborneOriginY: 0,
    qKnockupImmunityTimer: 0,
    stunTimer: 0,
    suppressTimer: 0,
    suppressedById: null,
    grabbedById: null,
    thrownVelX: 0,
    thrownVelZ: 0,
    thrownTimer: 0,
    thrownSourceId: null,
    thrownFriendly: false,
    slowTimer: 0,
    slowAmount: 0,
    bleeds: [],
    huntMarkTimer: 0,
    mesh,
    hitFlashTimer: 0,
  };
  ctx.engAutomatons.push(auto);
  ctx.spawnRingVFX(pos.x, pos.z, 3.8, 0xeab308, 0.65);
  ctx.spawnFloatingText(pos.x, 3.2, pos.z, 'AUTÔMATO FUNDIDO!', '#eab308', 1.25);
  soundEngine.playLevelUp();
  return true;
}

// ==================== 4. TOUPEIRA ====================
function executeMole(
  ctx: EngineKitContext,
  c: ChampionUnit,
  slot: AbilitySlot,
  effSlot: AbilitySlot,
  rank: number,
  cost: number,
  cd: number,
  targetX: number,
  targetZ: number
): boolean {
  if (effSlot === 'Q') {
    const dx = targetX - c.x;
    const dz = targetZ - c.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = dx / len;
    const nz = dz / len;
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    c.facing = Math.atan2(nx, nz);

    const maxDist = 7.8;
    let stopPos = { x: c.x, z: c.z };
    let hitEnemy: CombatEntity | null = null;
    const steps = 16;
    for (let i = 1; i <= steps; i++) {
      const px = c.x + nx * (maxDist * (i / steps));
      const pz = c.z + nz * (maxDist * (i / steps));
      const cl = ctx.clampToWalkable(px, pz, c.radius);
      stopPos = cl;
      // Pass through small units (minions/robots); stop on champion/dummy/large enemy
      for (const e of ctx.getEnemiesOf(c.team)) {
        if (e.kind !== 'minion' && e.kind !== 'eng_robot' && e.kind !== 'turret' && e.kind !== 'nexus') {
          if (Math.hypot(e.x - cl.x, e.z - cl.z) <= e.radius + c.radius + 0.3) {
            hitEnemy = e;
            break;
          }
        }
      }
      if (hitEnemy) break;
    }

    ctx.spawnRingVFX(c.x, c.z, 1.5, 0xf97316, 0.35);
    c.x = stopPos.x;
    c.z = stopPos.z;
    c.moveTarget = null;
    if (!hitEnemy) {
      // Check minions along path if no champion hit
      const m = ctx.getEnemiesOf(c.team).find((e) => Math.hypot(e.x - c.x, e.z - c.z) <= 2.2);
      if (m) hitEnemy = m;
    }
    if (hitEnemy) {
      const baseDmg = 85 + rank * 35 + c.ad * 0.9;
      const dmg = hitEnemy.kind === 'champion' ? baseDmg * 1.4 : baseDmg;
      ctx.applyDamage(hitEnemy, dmg, c, { x: c.x, z: c.z }, true);
      ctx.spawnRingVFX(hitEnemy.x, hitEnemy.z, 2.2, 0xfb923c, 0.45);
      soundEngine.playHit(true);
    } else {
      ctx.spawnRingVFX(c.x, c.z, 1.6, 0xfb923c, 0.35);
      soundEngine.playTeleportSlash();
    }
    return true;
  }

  if (effSlot === 'E') {
    c.resource -= cost;
    c.moleEStep = 0;
    c.moleEWindowTimer = 3.2;
    return castMoleEStep(ctx, c, slot, rank);
  }

  if (effSlot === 'R') {
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    c.moleRBurrowTimer = 3.4;
    c.moleRGrabbedId = null;
    c.moleRCaptureTimer = 0;
    c.moleTrailTimer = 0;
    ctx.recalculateStats(c);
    ctx.spawnRingVFX(c.x, c.z, 2.4, 0xd97706, 0.5);
    ctx.spawnFloatingText(c.x, 2.5, c.z, 'Subterrâneo!', '#f97316', 1.1);
    soundEngine.playKnockup();
    return true;
  }
  return false;
}

function castMoleEStep(ctx: EngineKitContext, c: ChampionUnit, slot: AbilitySlot, rank: number): boolean {
  const step = c.moleEStep;
  const cdScale = 100 / (100 + ctx.getAbilityHaste(c));
  const baseCd = (CHAMPIONS.mole.abilities.E.cooldowns[rank - 1] ?? 9) * cdScale;

  const radii = [3.1, 4.1, 5.1];
  const dmgMults = [0.7, 1.0, 1.4];
  const radius = radii[step] ?? 3.1;
  const dmg = (60 + rank * 28 + c.ad * 0.72) * (dmgMults[step] ?? 1);

  for (const e of ctx.getEnemiesOf(c.team)) {
    if (e.kind !== 'nexus' && Math.hypot(e.x - c.x, e.z - c.z) <= radius + e.radius * 0.4) {
      ctx.applyDamage(e, dmg, c, { x: c.x, z: c.z }, true);
      if (step === 2) {
        ctx.launchAirborne(e, 0.75, 3.8);
      }
    }
  }
  ctx.spawnRingVFX(c.x, c.z, radius, step === 2 ? 0xef4444 : 0xd97706, 0.45);
  soundEngine.playKnockup();

  if (step >= 2) {
    c.moleEStep = 0;
    c.moleEWindowTimer = 0;
    c.cooldowns[slot] = baseCd;
  } else {
    c.moleEStep = step + 1;
    c.moleEWindowTimer = 2.6;
    c.cooldowns[slot] = 0.32;
  }
  return true;
}

// ==================== 5. TAIGA (PALADINA & TIGRESA) ====================
function grantTaigaEssence(ctx: EngineKitContext, c: ChampionUnit, amount: number) {
  if (!hasPassive(c, 'taiga') || c.taigaTigerForm) return;
  c.taigaEssence = Math.min(100, c.taigaEssence + amount);
  if (c.taigaEssence >= 100) {
    c.taigaTigerForm = true;
    c.taigaQ2Window = 0;
    c.taigaWShieldActive = false;
    ctx.recalculateStats(c);
    ctx.spawnRingVFX(c.x, c.z, 3.6, 0xfb7185, 0.75);
    ctx.spawnFloatingText(c.x, 3.0, c.z, 'FORMA DE TIGRESA!', '#fb7185', 1.35);
    soundEngine.playLevelUp();
  }
}

function executeTaiga(
  ctx: EngineKitContext,
  c: ChampionUnit,
  slot: AbilitySlot,
  effSlot: AbilitySlot,
  rank: number,
  cost: number,
  cd: number,
  targetX: number,
  targetZ: number,
  targetEntityId: string | null
): boolean {
  const dx = targetX - c.x;
  const dz = targetZ - c.z;
  const len = Math.hypot(dx, dz) || 1;
  const nx = dx / len;
  const nz = dz / len;

  if (!c.taigaTigerForm) {
    // PALADINA (HUMAN)
    if (effSlot === 'Q') {
      c.resource -= cost;
      c.facing = Math.atan2(nx, nz);
      c.taigaQ2Window = 3.0;
      c.cooldowns[slot] = 0.25;
      performTaigaScytheArc(ctx, c, rank, false);
      return true;
    }
    if (effSlot === 'W') {
      c.resource -= cost;
      c.taigaWShieldActive = true;
      c.taigaWStoredEnergy = 0;
      const sh = 100 + rank * 35 + c.maxHp * 0.1;
      c.shield = Math.max(c.shield, sh);
      c.shieldTimer = 3.2;
      c.cooldowns[slot] = 0.35;
      ctx.spawnRingVFX(c.x, c.z, 2.4, 0xfbbf24, 0.5);
      ctx.spawnFloatingText(c.x, 2.5, c.z, 'Bênção da Guardiã', '#fbbf24', 1.0);
      soundEngine.playScrapPickup();
      return true;
    }
    if (effSlot === 'E') {
      c.resource -= cost;
      c.cooldowns[slot] = cd;
      c.facing = Math.atan2(nx, nz);
      c.taigaEDashTimer = 0.42;
      c.taigaEDir = { x: nx, z: nz };
      c.taigaEHitIds.clear();
      c.taigaEFireTimer = 0;
      c.moveTarget = null;
      soundEngine.playTeleportSlash();
      return true;
    }
    if (effSlot === 'R') {
      c.resource -= cost;
      c.cooldowns[slot] = cd;
      c.facing = Math.atan2(nx, nz);
      for (const e of ctx.getEnemiesOf(c.team)) {
        const dist = Math.hypot(e.x - c.x, e.z - c.z);
        if (e.kind !== 'nexus' && dist <= 6.2) {
          const ex = (e.x - c.x) / (dist || 1);
          const ez = (e.z - c.z) / (dist || 1);
          const dot = ex * nx + ez * nz;
          if (dot > 0.35 || dist < 1.8) {
            const missingPct = 1 - e.hp / Math.max(1, e.maxHp);
            const centerBonus = dot > 0.85 ? 1.3 : 1.0;
            const dmg = (150 + rank * 80 + c.ad * 1.1) * (1 + missingPct * 0.65) * centerBonus;
            ctx.applyDamage(e, dmg, c, { x: c.x, z: c.z }, true);
            e.slowTimer = 1.4;
            e.slowAmount = 0.32;
          }
        }
      }
      ctx.spawnRingVFX(c.x + nx * 2.5, c.z + nz * 2.5, 4.2, 0xe11d48, 0.6);
      ctx.spawnFloatingText(c.x, 2.9, c.z, 'JULGAMENTO CELESTIAL!', '#fb7185', 1.2);
      soundEngine.playKnockup();
      return true;
    }
  } else {
    // TIGRESA (TIGER)
    if (effSlot === 'Q') {
      c.resource -= cost;
      c.cooldowns[slot] = cd;
      c.facing = Math.atan2(nx, nz);
      const dmgPerHit = 55 + rank * 26 + c.ad * 0.65;
      for (const e of ctx.getEnemiesOf(c.team)) {
        if (e.kind !== 'nexus' && Math.hypot(e.x - c.x, e.z - c.z) <= 3.5) {
          ctx.applyDamage(e, dmgPerHit, c, { x: c.x, z: c.z }, true);
          ctx.applyDamage(e, dmgPerHit, c, { x: c.x, z: c.z }, true);
          e.huntMarkTimer = 5.0;
        }
      }
      ctx.spawnRingVFX(c.x + nx * 1.1, c.z + nz * 1.1, 2.6, 0xfb7185, 0.35);
      soundEngine.playShurikenThrow();
      return true;
    }
    if (effSlot === 'W') {
      c.resource -= cost;
      c.cooldowns[slot] = cd;
      const dmg = 85 + rank * 38 + c.ad * 0.7;
      for (const e of ctx.getEnemiesOf(c.team)) {
        if (e.kind !== 'nexus' && Math.hypot(e.x - c.x, e.z - c.z) <= 4.3) {
          ctx.applyDamage(e, dmg, c, { x: c.x, z: c.z }, true);
          if (e.kind !== 'turret') e.stunTimer = Math.max(e.stunTimer, 0.75);
          e.huntMarkTimer = 5.0;
        }
      }
      ctx.spawnRingVFX(c.x, c.z, 4.2, 0xf43f5e, 0.5);
      ctx.spawnFloatingText(c.x, 2.7, c.z, 'RUGIDO!', '#f43f5e', 1.15);
      soundEngine.playKnockup();
      return true;
    }
    if (effSlot === 'E') {
      c.resource -= cost;
      c.cooldowns[slot] = cd;
      const dest = clampTargetPoint(ctx, c, targetX, targetZ, 7.5, c.radius);
      ctx.spawnRingVFX(c.x, c.z, 1.5, 0xfb923c, 0.35);
      c.x = dest.x;
      c.z = dest.z;
      c.facing = Math.atan2(nx, nz);
      c.moveTarget = null;
      const baseDmg = 80 + rank * 35 + c.ad * 0.85;
      for (const e of ctx.getEnemiesOf(c.team)) {
        if (e.kind !== 'nexus' && Math.hypot(e.x - c.x, e.z - c.z) <= 3.1) {
          const mult = e.huntMarkTimer > 0 ? 1.35 : 1.0;
          ctx.applyDamage(e, baseDmg * mult, c, { x: c.x, z: c.z }, true);
        }
      }
      ctx.spawnRingVFX(c.x, c.z, 3.0, 0xfb923c, 0.45);
      soundEngine.playHit(true);
      return true;
    }
    if (effSlot === 'R') {
      const target = findNearestEnemyChamp(ctx, c, targetX, targetZ, targetEntityId, 7.2);
      if (!target) {
        if (c.isPlayer) ctx.spawnFloatingText(c.x, 2.4, c.z, 'Nenhum campeão no alcance!', '#be123c', 0.95);
        return false;
      }
      c.resource -= cost;
      c.cooldowns[slot] = cd;
      c.taigaRExecTargetId = target.id;
      c.taigaRExecTimer = 1.1;
      c.taigaRExecHits = 0;
      c.moveTarget = null;
      soundEngine.playTeleportSlash();
      return true;
    }
  }
  return false;
}

function findNearestEnemyChamp(
  ctx: EngineKitContext,
  c: ChampionUnit,
  tx: number,
  tz: number,
  targetEntityId: string | null,
  maxRange: number
): CombatEntity | null {
  const enemies = ctx
    .getEnemiesOf(c.team)
    .filter((e) => (e.kind === 'champion' || e.kind === 'dummy') && Math.hypot(e.x - c.x, e.z - c.z) <= maxRange);
  if (targetEntityId) {
    const direct = enemies.find((e) => e.id === targetEntityId);
    if (direct) return direct;
  }
  enemies.sort((a, b) => Math.hypot(a.x - tx, a.z - tz) - Math.hypot(b.x - tx, b.z - tz));
  return enemies[0] ?? null;
}

function performTaigaScytheArc(ctx: EngineKitContext, c: ChampionUnit, rank: number, isSecond: boolean) {
  const dmg = (65 + rank * 30 + c.ad * 0.72) * (isSecond ? 1.15 : 1.0);
  for (const e of ctx.getEnemiesOf(c.team)) {
    const dist = Math.hypot(e.x - c.x, e.z - c.z);
    if (e.kind !== 'nexus' && dist <= 3.7) {
      const sweetSpot = dist >= 2.1 ? 1.25 : 1.0;
      ctx.applyDamage(e, dmg * sweetSpot, c, { x: c.x, z: c.z }, true);
      ctx.applyBleed(e, c, 12 + rank * 6 + c.ad * 0.14, 'burn');
    }
  }
  ctx.spawnRingVFX(c.x, c.z, 3.6, isSecond ? 0xfbbf24 : 0xf43f5e, 0.35);
  soundEngine.playShurikenThrow();
}

function castTaigaHumanQ2(
  ctx: EngineKitContext,
  c: ChampionUnit,
  slot: AbilitySlot,
  rank: number,
  tx: number,
  tz: number
): boolean {
  const cdScale = 100 / (100 + ctx.getAbilityHaste(c));
  c.taigaQ2Window = 0;
  c.cooldowns[slot] = (CHAMPIONS.taiga.abilities.Q.cooldowns[rank - 1] ?? 6) * cdScale;
  c.facing = Math.atan2(tx - c.x, tz - c.z);
  performTaigaScytheArc(ctx, c, rank, true);
  return true;
}

function detonateTaigaW(ctx: EngineKitContext, c: ChampionUnit, slot: AbilitySlot, rank: number) {
  const cdScale = 100 / (100 + ctx.getAbilityHaste(c));
  c.taigaWShieldActive = false;
  c.shield = 0;
  c.shieldTimer = 0;
  c.cooldowns[slot] = (CHAMPIONS.taiga.abilities.W.cooldowns[rank - 1] ?? 9) * cdScale;
  const dmg = 75 + rank * 32 + c.taigaWStoredEnergy * 0.85;
  c.taigaWStoredEnergy = 0;
  for (const e of ctx.getEnemiesOf(c.team)) {
    if (e.kind !== 'nexus' && Math.hypot(e.x - c.x, e.z - c.z) <= 3.8) {
      ctx.applyDamage(e, dmg, c, { x: c.x, z: c.z }, true);
    }
  }
  ctx.spawnRingVFX(c.x, c.z, 3.8, 0xfbbf24, 0.5);
  soundEngine.playKnockup();
}

// ==================== 6. REI ZUMBI ====================
function executeZombieKing(
  ctx: EngineKitContext,
  c: ChampionUnit,
  slot: AbilitySlot,
  effSlot: AbilitySlot,
  rank: number,
  cost: number,
  cd: number,
  targetX: number,
  targetZ: number
): boolean {
  if (effSlot === 'Q') {
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    const pool: ArcaneEnchant[] = ['sharpen', 'flame', 'frost', 'repel'];
    const pick = pool[Math.floor(Math.random() * pool.length)];
    c.zombieEnchant = pick;
    c.zombieEnchantTimer = 7.0;
    ctx.recalculateStats(c);
    const labelMap: Record<ArcaneEnchant, string> = {
      none: '',
      sharpen: 'Encanto: Afiação!',
      flame: 'Encanto: Flamejante!',
      frost: 'Encanto: Congelante!',
      repel: 'Encanto: Repulsão!',
    };
    const colMap: Record<ArcaneEnchant, string> = {
      none: '#fff',
      sharpen: '#cbd5e1',
      flame: '#f97316',
      frost: '#38bdf8',
      repel: '#a855f7',
    };
    ctx.spawnRingVFX(c.x, c.z, 2.2, 0xa855f7, 0.45);
    ctx.spawnFloatingText(c.x, 2.7, c.z, labelMap[pick], colMap[pick], 1.1);
    soundEngine.playGoldChime();
    return true;
  }

  if (effSlot === 'W') {
    const dx = targetX - c.x;
    const dz = targetZ - c.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = dx / len;
    const nz = dz / len;
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    c.facing = Math.atan2(nx, nz);

    if (c.zombieWeapon === 'sword') {
      const dmg = 85 + rank * 38 + c.ad * 0.95;
      for (const e of ctx.getEnemiesOf(c.team)) {
        if (e.kind !== 'nexus' && Math.hypot(e.x - (c.x + nx * 1.4), e.z - (c.z + nz * 1.4)) <= 3.1) {
          ctx.applyDamage(e, dmg, c, { x: c.x, z: c.z }, true);
        }
      }
      ctx.spawnRingVFX(c.x + nx * 1.5, c.z + nz * 1.5, 3.0, 0x84cc16, 0.4);
      soundEngine.playHit(true);
    } else if (c.zombieWeapon === 'trident') {
      const tMesh = new THREE.Mesh(
        new THREE.ConeGeometry(0.22, 1.4, 6),
        new THREE.MeshBasicMaterial({ color: 0xa3e635 })
      );
      tMesh.rotation.x = Math.PI / 2;
      tMesh.position.set(c.x, 1.0, c.z);
      ctx.scene.add(tMesh);
      ctx.projectiles.push({
        id: ctx.uid('proj'),
        kind: 'zombie_trident',
        ownerId: c.id,
        team: c.team as Team,
        x: c.x + nx * 0.8,
        y: 1.0,
        z: c.z + nz * 0.8,
        dirX: nx,
        dirZ: nz,
        speed: 22,
        distanceTraveled: 0,
        maxDistance: 9.5,
        radius: 0.75,
        damage: 90 + rank * 40 + c.ad * 0.9,
        hitIds: new Set(),
        mesh: tMesh,
      });
      soundEngine.playShurikenThrow();
    } else {
      // Lance piercing dash
      c.zombieWDashTimer = 0.36;
      c.zombieWDir = { x: nx, z: nz };
      c.zombieWHitIds.clear();
      c.moveTarget = null;
      soundEngine.playTeleportSlash();
    }
    return true;
  }

  if (effSlot === 'E') {
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    const order: ZombieWeapon[] = ['sword', 'trident', 'lance'];
    c.zombieWeapon = order[(order.indexOf(c.zombieWeapon) + 1) % order.length];
    ctx.recalculateStats(c);
    const label = c.zombieWeapon === 'sword' ? 'Espada' : c.zombieWeapon === 'trident' ? 'Tridente' : 'Lança';
    ctx.spawnFloatingText(c.x, 2.5, c.z, `Arma: ${label}`, '#84cc16', 1.0);
    soundEngine.playGoldChime();
    return true;
  }

  if (effSlot === 'R') {
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    c.zombieUltTimer = 10.0;
    ctx.recalculateStats(c);
    c.hp = Math.min(c.maxHp, c.hp * 2);

    // Clear old horde meshes & spawn 4 zombie horde units around king
    for (const m of c.zombieHordeMeshes) ctx.scene.remove(m);
    c.zombieHordeMeshes = [];
    for (let i = 0; i < 4; i++) {
      const zm = createZombieMinionMesh(c.team as Team);
      ctx.scene.add(zm);
      c.zombieHordeMeshes.push(zm);
    }
    ctx.spawnRingVFX(c.x, c.z, 4.0, 0x84cc16, 0.7);
    ctx.spawnFloatingText(c.x, 3.0, c.z, 'LEGIÃO DOS CONDENADOS!', '#a3e635', 1.25);
    soundEngine.playLevelUp();
    return true;
  }
  return false;
}

// ==================== 7. MONGE DO DESERTO ====================
function executeDesertMonk(
  ctx: EngineKitContext,
  c: ChampionUnit,
  slot: AbilitySlot,
  effSlot: AbilitySlot,
  rank: number,
  cost: number,
  cd: number,
  targetX: number,
  targetZ: number
): boolean {
  if (effSlot === 'Q') {
    const pos = clampTargetPoint(ctx, c, targetX, targetZ, 8.5, 0.4);
    c.resource -= cost;
    c.cooldowns[slot] = cd;

    // Check if cast inside an existing sand_prison!
    const prison = ctx.sandZones.find(
      (z) => z.kind === 'sand_prison' && z.ownerId === c.id && Math.hypot(z.x - pos.x, z.z - pos.z) <= z.radius
    );
    if (prison) {
      prison.qChargedTimer = 2.0;
      ctx.spawnFloatingText(prison.x, 2.6, prison.z, 'Muralha Carregada!', '#fde047', 1.05);
    }

    const mesh = createSandZoneMesh('thorn_patch', 2.4);
    mesh.position.set(pos.x, 0, pos.z);
    ctx.scene.add(mesh);
    ctx.sandZones.push({
      id: ctx.uid('sz'),
      kind: 'thorn_patch',
      ownerId: c.id,
      team: c.team as Team,
      x: pos.x,
      z: pos.z,
      radius: 2.4,
      delayTimer: 0.55,
      lifeRemaining: 0.7,
      tickTimer: 0,
      qChargedTimer: 0,
      suppressTargetId: null,
      mesh,
    });
    soundEngine.playHit(false);
    return true;
  }

  if (effSlot === 'W') {
    const dx = targetX - c.x;
    const dz = targetZ - c.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = dx / len;
    const nz = dz / len;
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    c.facing = Math.atan2(nx, nz);

    const dmg = 85 + rank * 35 + c.ad * 0.7;
    let hitAny = false;
    for (const e of ctx.getEnemiesOf(c.team)) {
      if (e.kind !== 'turret' && e.kind !== 'nexus' && Math.hypot(e.x - (c.x + nx * 2.0), e.z - (c.z + nz * 2.0)) <= 2.9) {
        hitAny = true;
        ctx.applyDamage(e, dmg, c, { x: c.x, z: c.z }, true);
        e.thrownVelX = nx * 17.5;
        e.thrownVelZ = nz * 17.5;
        e.thrownTimer = 0.36;
        e.thrownSourceId = c.id;
        e.thrownFriendly = false;
      }
    }
    ctx.spawnRingVFX(c.x + nx * 2.4, c.z + nz * 2.4, hitAny ? 3.2 : 2.2, 0xf59e0b, 0.4);
    soundEngine.playKnockup();
    return true;
  }

  if (effSlot === 'E') {
    const pos = clampTargetPoint(ctx, c, targetX, targetZ, 7.5, 0.5);
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    const radius = 4.4;
    const mesh = createSandZoneMesh('sand_prison', radius);
    mesh.position.set(pos.x, 0, pos.z);
    ctx.scene.add(mesh);
    ctx.sandZones.push({
      id: ctx.uid('sz'),
      kind: 'sand_prison',
      ownerId: c.id,
      team: c.team as Team,
      x: pos.x,
      z: pos.z,
      radius,
      delayTimer: 0,
      lifeRemaining: 4.5,
      tickTimer: 0.9,
      qChargedTimer: 0,
      suppressTargetId: null,
      mesh,
    });
    ctx.spawnRingVFX(pos.x, pos.z, radius, 0xd97706, 0.55);
    soundEngine.playSteamClang();
    return true;
  }

  if (effSlot === 'R') {
    const pos = clampTargetPoint(ctx, c, targetX, targetZ, 8.0, 0.5);
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    const radius = 4.6;
    const mesh = createSandZoneMesh('quicksand', radius);
    mesh.position.set(pos.x, 0, pos.z);
    ctx.scene.add(mesh);

    // Find enemy closest to center for 1.25s suppression
    let centerTarget: CombatEntity | null = null;
    let bestD = 2.6;
    for (const e of ctx.getEnemiesOf(c.team)) {
      if (e.kind !== 'turret' && e.kind !== 'nexus') {
        const d = Math.hypot(e.x - pos.x, e.z - pos.z);
        if (d < bestD) {
          bestD = d;
          centerTarget = e;
        }
      }
    }
    if (centerTarget) {
      centerTarget.suppressTimer = 1.25;
      centerTarget.suppressedById = c.id;
      ctx.spawnFloatingText(centerTarget.x, 2.7, centerTarget.z, 'SUPRIMIDO!', '#b45309', 1.15);
    }

    ctx.sandZones.push({
      id: ctx.uid('sz'),
      kind: 'quicksand',
      ownerId: c.id,
      team: c.team as Team,
      x: pos.x,
      z: pos.z,
      radius,
      delayTimer: 0,
      lifeRemaining: 2.5,
      tickTimer: 0.35,
      qChargedTimer: 0,
      suppressTargetId: centerTarget?.id ?? null,
      mesh,
    });
    ctx.spawnRingVFX(pos.x, pos.z, radius, 0xb45309, 0.65);
    soundEngine.playKnockup();
    return true;
  }
  return false;
}

// ==================== 8. BERSERK (VARKUN) ====================
function executeBerserk(
  ctx: EngineKitContext,
  c: ChampionUnit,
  slot: AbilitySlot,
  effSlot: AbilitySlot,
  rank: number,
  cost: number,
  cd: number,
  targetX: number,
  targetZ: number,
  targetEntityId: string | null
): boolean {
  if (effSlot === 'Q') {
    const dest = clampTargetPoint(ctx, c, targetX, targetZ, 8.0, c.radius);
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    c.berserkQLeapTimer = 0.42;
    c.berserkQStart = { x: c.x, z: c.z };
    c.berserkQEnd = dest;
    c.facing = Math.atan2(dest.x - c.x, dest.z - c.z);
    c.moveTarget = null;
    soundEngine.playKnockup();
    return true;
  }

  if (effSlot === 'W') {
    // Grab nearest eligible unit (enemy champ, ally champ, minion, robot — never turrets/nexus)
    const candidates: CombatEntity[] = [
      ...ctx.getEnemiesOf(c.team),
      ...ctx.getAlliesOf(c.team),
    ].filter(
      (e) =>
        e.id !== c.id &&
        e.alive &&
        e.kind !== 'turret' &&
        e.kind !== 'nexus' &&
        e.kind !== 'eng_structure' &&
        Math.hypot(e.x - c.x, e.z - c.z) <= 3.6
    );
    let picked = targetEntityId ? candidates.find((e) => e.id === targetEntityId) ?? null : null;
    if (!picked) {
      candidates.sort((a, b) => Math.hypot(a.x - targetX, a.z - targetZ) - Math.hypot(b.x - targetX, b.z - targetZ));
      picked = candidates[0] ?? null;
    }
    if (!picked) {
      if (c.isPlayer) ctx.spawnFloatingText(c.x, 2.4, c.z, 'Nenhuma unidade perto para agarrar!', '#ea580c', 0.95);
      return false;
    }
    c.berserkGrabbedTargetId = picked.id;
    c.berserkGrabWindowTimer = 2.6;
    picked.grabbedById = c.id;
    c.cooldowns[slot] = 0.25;
    ctx.spawnFloatingText(c.x, 2.8, c.z, `Agarrado: ${picked.name}!`, '#ea580c', 1.05);
    soundEngine.playHit(true);

    // If AI Berserk, immediately throw after grab
    if (!c.isPlayer) {
      const aimX = picked.team === c.team ? ctx.player.x : ctx.map.redSpawn.x;
      const aimZ = picked.team === c.team ? ctx.player.z : ctx.map.redSpawn.z;
      throwBerserkGrabbed(ctx, c, slot, rank, aimX, aimZ);
    }
    return true;
  }

  if (effSlot === 'E') {
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    const dmg = 88 + rank * 40 + c.ad * 0.95;
    for (const e of ctx.getEnemiesOf(c.team)) {
      const dist = Math.hypot(e.x - c.x, e.z - c.z);
      if (e.kind !== 'nexus' && dist <= 5.2) {
        ctx.applyDamage(e, dmg, c, { x: c.x, z: c.z }, true);
        if (dist <= 2.6) {
          ctx.launchAirborne(e, 0.75, 3.8);
        } else {
          e.slowTimer = 1.6;
          e.slowAmount = 0.45;
        }
      }
    }
    ctx.spawnRingVFX(c.x, c.z, 2.6, 0xef4444, 0.45);
    ctx.spawnRingVFX(c.x, c.z, 5.2, 0xb91c1c, 0.6);
    soundEngine.playKnockup();
    return true;
  }

  if (effSlot === 'R') {
    const target = findNearestEnemyChamp(ctx, c, targetX, targetZ, targetEntityId, 4.4);
    if (!target) {
      if (c.isPlayer) ctx.spawnFloatingText(c.x, 2.4, c.z, 'Aproxime-se do alvo!', '#991b1b', 0.95);
      return false;
    }
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    c.berserkRTargetId = target.id;
    c.berserkRChannelTimer = 2.0;
    c.berserkRSlamTick = 0;
    c.moveTarget = null;
    target.suppressTimer = 2.05;
    target.suppressedById = c.id;
    ctx.spawnFloatingText(target.x, 3.1, target.z, 'ESMAGAMENTO ABSOLUTO!', '#ef4444', 1.25);
    soundEngine.playKnockup();
    return true;
  }
  return false;
}

function throwBerserkGrabbed(
  ctx: EngineKitContext,
  c: ChampionUnit,
  slot: AbilitySlot,
  rank: number,
  tx: number,
  tz: number
): boolean {
  const grabbed = c.berserkGrabbedTargetId ? ctx.findEntityById(c.berserkGrabbedTargetId) : null;
  c.berserkGrabbedTargetId = null;
  c.berserkGrabWindowTimer = 0;
  const cdScale = 100 / (100 + ctx.getAbilityHaste(c));
  c.cooldowns[slot] = (CHAMPIONS.berserk.abilities.W.cooldowns[rank - 1] ?? 9) * cdScale;

  if (!grabbed || !grabbed.alive) return true;

  const dx = tx - c.x;
  const dz = tz - c.z;
  const len = Math.hypot(dx, dz) || 1;
  const nx = dx / len;
  const nz = dz / len;

  grabbed.grabbedById = null;
  grabbed.y = 0.6;
  grabbed.thrownVelX = nx * 19;
  grabbed.thrownVelZ = nz * 19;
  grabbed.thrownTimer = 0.44;
  grabbed.thrownSourceId = c.id;
  grabbed.thrownFriendly = grabbed.team === c.team;

  if (grabbed.team !== c.team) {
    ctx.applyDamage(grabbed, 70 + rank * 35 + c.ad * 0.85, c, { x: c.x, z: c.z }, true);
  }
  ctx.spawnRingVFX(c.x, c.z, 2.2, 0xea580c, 0.35);
  soundEngine.playKnockup();
  return true;
}

// ==================== 9. MARTINS ====================
function addMartinsCadence(ctx: EngineKitContext, c: ChampionUnit, amount: number) {
  if (!hasPassive(c, 'martins')) return;
  const prev = c.martinsCadence;
  c.martinsCadence = Math.min(5, c.martinsCadence + amount);
  c.martinsCadenceTimer = 5.5;
  if (c.martinsCadence !== prev) {
    ctx.recalculateStats(c);
    if (c.martinsCadence === 5) {
      ctx.spawnFloatingText(c.x, 2.6, c.z, 'CADÊNCIA MÁXIMA!', '#facc15', 1.1);
    }
  }
}

function executeMartins(
  ctx: EngineKitContext,
  c: ChampionUnit,
  slot: AbilitySlot,
  effSlot: AbilitySlot,
  rank: number,
  cost: number,
  cd: number,
  targetX: number,
  targetZ: number
): boolean {
  if (effSlot === 'Q') {
    c.resource -= cost;
    c.martinsQStep = 0;
    c.martinsQWindowTimer = 2.2;
    return castMartinsQStep(ctx, c, slot, rank, targetX, targetZ);
  }

  if (effSlot === 'W') {
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    c.martinsWGuardTimer = 1.6;
    c.martinsWBlocked = false;
    c.martinsWCounterWindow = 0;
    ctx.spawnRingVFX(c.x, c.z, 2.1, 0x38bdf8, 0.45);
    ctx.spawnFloatingText(c.x, 2.5, c.z, 'Guarda de Ferro!', '#38bdf8', 1.0);
    soundEngine.playSteamClang();
    return true;
  }

  if (effSlot === 'E') {
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    const dest = clampTargetPoint(ctx, c, targetX, targetZ, 6.5, c.radius);
    ctx.spawnRingVFX(c.x, c.z, 1.8, 0xfef08a, 0.4);
    c.x = dest.x;
    c.z = dest.z;
    c.facing = Math.atan2(targetX - c.x, targetZ - c.z);
    c.moveTarget = null;
    // Preserves 5 Cadence stacks!
    if (c.martinsCadence === 5) c.martinsCadenceTimer = 5.5;

    let nearChamp = false;
    const waveDmg = 48 + rank * 22 + c.ad * 0.45;
    for (const e of ctx.getEnemiesOf(c.team)) {
      if (e.kind !== 'nexus' && Math.hypot(e.x - c.x, e.z - c.z) <= 2.9) {
        ctx.applyDamage(e, waveDmg, c, { x: c.x, z: c.z }, true);
        if (e.kind === 'champion' || e.kind === 'dummy') nearChamp = true;
      }
    }
    if (nearChamp) {
      c.martinsEBuffRange = true;
      ctx.recalculateStats(c);
    }
    ctx.spawnRingVFX(c.x, c.z, 2.8, 0xfacc15, 0.45);
    soundEngine.playTeleportSlash();
    return true;
  }

  if (effSlot === 'R') {
    c.resource -= cost;
    c.cooldowns[slot] = cd;
    c.martinsREmpowered = c.martinsCadence >= 5;
    c.martinsRSpinTimer = 2.2;
    c.martinsRTickTimer = 0;
    c.moveTarget = null;
    ctx.spawnRingVFX(c.x, c.z, c.martinsREmpowered ? 4.4 : 3.6, 0xfacc15, 0.65);
    ctx.spawnFloatingText(
      c.x,
      2.9,
      c.z,
      c.martinsREmpowered ? 'RODA ANCESTRAL!' : 'RODA DE COMBATE!',
      '#facc15',
      1.2
    );
    soundEngine.playLevelUp();
    return true;
  }
  return false;
}

function castMartinsQStep(
  ctx: EngineKitContext,
  c: ChampionUnit,
  slot: AbilitySlot,
  rank: number,
  tx: number,
  tz: number
): boolean {
  const step = c.martinsQStep;
  const cdScale = 100 / (100 + ctx.getAbilityHaste(c));
  const baseCd = (CHAMPIONS.martins.abilities.Q.cooldowns[rank - 1] ?? 6) * cdScale;

  const dx = tx - c.x;
  const dz = tz - c.z;
  const len = Math.hypot(dx, dz) || 1;
  const nx = dx / len;
  const nz = dz / len;
  c.facing = Math.atan2(nx, nz);

  // Small forward lunge
  const stepPos = ctx.clampToWalkable(c.x + nx * 0.65, c.z + nz * 0.65, c.radius);
  c.x = stepPos.x;
  c.z = stepPos.z;

  const mult = step === 0 ? 0.85 : step === 1 ? 1.15 : 1.3;
  const dmg = (48 + rank * 22 + c.ad * 0.65) * mult;
  const radius = step === 2 ? 3.2 : 2.6;

  let hitChamp = false;
  for (const e of ctx.getEnemiesOf(c.team)) {
    if (e.kind !== 'nexus' && Math.hypot(e.x - (c.x + nx * 1.1), e.z - (c.z + nz * 1.1)) <= radius) {
      ctx.applyDamage(e, dmg, c, { x: c.x, z: c.z }, true);
      if (e.kind === 'champion' || e.kind === 'dummy') hitChamp = true;
      if (step === 2 && e.kind !== 'turret') {
        const push = ctx.clampToWalkable(e.x + nx * 1.5, e.z + nz * 1.5, e.radius);
        e.x = push.x;
        e.z = push.z;
      }
    }
  }
  ctx.spawnRingVFX(c.x + nx * 1.0, c.z + nz * 1.0, radius, 0xfacc15, 0.3);
  soundEngine.playHit(step > 0);

  if (step >= 2) {
    c.martinsQStep = 0;
    c.martinsQWindowTimer = 0;
    c.cooldowns[slot] = baseCd;
    if (hitChamp) addMartinsCadence(ctx, c, 1);
  } else {
    c.martinsQStep = step + 1;
    c.martinsQWindowTimer = 1.8;
    c.cooldowns[slot] = 0.18;
  }
  return true;
}

function castMartinsWCounter(
  ctx: EngineKitContext,
  c: ChampionUnit,
  slot: AbilitySlot,
  rank: number,
  tx: number,
  tz: number
): boolean {
  c.martinsWCounterWindow = 0;
  c.martinsWBlocked = false;
  const cdScale = 100 / (100 + ctx.getAbilityHaste(c));
  c.cooldowns[slot] = (CHAMPIONS.martins.abilities.W.cooldowns[rank - 1] ?? 8) * cdScale;

  const dx = tx - c.x;
  const dz = tz - c.z;
  const len = Math.hypot(dx, dz) || 1;
  c.facing = Math.atan2(dx / len, dz / len);

  const dmg = 95 + rank * 38 + c.ad * 0.9;
  for (const e of ctx.getEnemiesOf(c.team)) {
    if (e.kind !== 'nexus' && Math.hypot(e.x - c.x, e.z - c.z) <= 3.3) {
      ctx.applyDamage(e, dmg, c, { x: c.x, z: c.z }, true);
      if (e.kind !== 'turret') e.stunTimer = Math.max(e.stunTimer, 0.45);
    }
  }
  addMartinsCadence(ctx, c, 2);
  ctx.spawnRingVFX(c.x, c.z, 3.1, 0x38bdf8, 0.45);
  ctx.spawnFloatingText(c.x, 2.8, c.z, 'CONTRA-ATAQUE! +2 Cadência', '#facc15', 1.15);
  soundEngine.playKnockup();
  return true;
}

// ==================== PASSIVES & ON-HIT / ON-DAMAGE HOOKS ====================

export function applyPassiveAndKitOnDamageTaken(
  ctx: EngineKitContext,
  target: ChampionUnit,
  rawAmount: number,
  attacker: CombatEntity | null,
  attackerPos: { x: number; z: number } | null
): { blocked: boolean; modifiedRaw: number } {
  let modifiedRaw = rawAmount;

  // Monge do Deserto Passive — Defesa Absoluta (blocks next 2 hits; clears DoTs as 1 hit)
  if (hasPassive(target, 'desert_monk') && target.monkSandCharges > 0) {
    target.monkSandCharges--;
    target.bleeds = [];
    if (target.monkSandCharges === 0) {
      target.monkSandRechargeTimer = 20;
    }
    ctx.spawnRingVFX(target.x, target.z, 1.8, 0xfde047, 0.35);
    ctx.spawnFloatingText(target.x, 2.4, target.z, 'Defesa Absoluta!', '#fde047', 0.95);
    soundEngine.playSteamClang();
    return { blocked: true, modifiedRaw: 0 };
  }

  // Raku Passive — Reduced damage from behind
  if (hasPassive(target, 'raku_turtle') && attackerPos) {
    const fx = Math.sin(target.facing);
    const fz = Math.cos(target.facing);
    const dx = attackerPos.x - target.x;
    const dz = attackerPos.z - target.z;
    const len = Math.hypot(dx, dz) || 1;
    if (fx * (dx / len) + fz * (dz / len) < -0.22) {
      modifiedRaw *= 0.7;
      ctx.spawnFloatingText(target.x, 2.3, target.z, 'Casco -30%', '#10b981', 0.85);
    }
  }

  // Taiga W — Damage Reduction & Energy Storage
  if (target.taigaWShieldActive) {
    modifiedRaw *= 0.68;
    if (attacker?.kind === 'champion' || attacker?.kind === 'dummy') {
      target.taigaWStoredEnergy = Math.min(180, target.taigaWStoredEnergy + modifiedRaw * 0.55);
    }
  }

  // Rei Zumbi Passive — Mounted Damage Reduction
  if (target.zombieMountTimer > 0) {
    modifiedRaw *= 0.72;
  }

  // Rei Zumbi R — Shared Horde Damage Reduction
  if (target.zombieUltTimer > 0 && target.zombieHordeMeshes.length > 0) {
    modifiedRaw *= 1 / (1 + target.zombieHordeMeshes.length * 0.4);
  }

  // Martins W — Frontal Block & Counter Window
  if (target.martinsWGuardTimer > 0 && attackerPos) {
    const fx = Math.sin(target.facing);
    const fz = Math.cos(target.facing);
    const dx = attackerPos.x - target.x;
    const dz = attackerPos.z - target.z;
    const len = Math.hypot(dx, dz) || 1;
    const dot = fx * (dx / len) + fz * (dz / len);
    if (dot > -0.15) {
      modifiedRaw *= 0.45;
      if (attacker?.kind === 'champion' || attacker?.kind === 'dummy') {
        target.martinsWBlocked = true;
        target.martinsWCounterWindow = 2.0;
        ctx.spawnFloatingText(target.x, 2.5, target.z, 'Bloqueado! Reative W', '#38bdf8', 0.95);
      }
    }
  }

  // Engenheiro Q robots defend Engenheiro when attacked by enemy champion
  if (target.championId === 'engineer' && attacker?.kind === 'champion') {
    target.engUnderAttackTimer = 4.5;
  }

  // Berserk Passive — Gain Fury on taking champion damage
  if (hasPassive(target, 'berserk') && attacker?.kind === 'champion' && target.berserkFuryGainCd <= 0) {
    target.berserkFury = Math.min(8, target.berserkFury + 1);
    target.berserkFuryTimer = 6.0;
    target.berserkFuryGainCd = 0.75;
    ctx.recalculateStats(target);
  }

  return { blocked: false, modifiedRaw };
}

export function applyChampionAutoAttackOnHit(
  ctx: EngineKitContext,
  c: ChampionUnit,
  tgt: CombatEntity,
  baseAaDmg: number
): number {
  let aaDmg = baseAaDmg;

  // Engenheiro Passive — Rede de Comando
  if (hasPassive(c, 'engineer')) {
    c.engMarkedTargetId = tgt.id;
    c.engMarkedTimer = 5.0;
  }

  // Taiga Tiger Hunt Mark consumption
  if (tgt.huntMarkTimer > 0 && c.taigaTigerForm) {
    tgt.huntMarkTimer = 0;
    aaDmg += 32 + c.level * 6;
    const heal = 24 + c.level * 4;
    c.hp = Math.min(c.maxHp, c.hp + heal);
    ctx.spawnFloatingText(c.x, 2.4, c.z, `+${heal}`, '#4ade80', 0.9);
  }

  // Rei Zumbi Q Arcane Enchant on-hit
  if (c.zombieEnchantTimer > 0 && c.zombieEnchant !== 'none') {
    if (c.zombieEnchant === 'flame') {
      ctx.applyDamage(tgt, 22 + c.level * 4, c, { x: c.x, z: c.z }, true);
      ctx.applyBleed(tgt, c, 10 + c.level * 2, 'burn');
    } else if (c.zombieEnchant === 'frost') {
      tgt.slowTimer = 1.5;
      tgt.slowAmount = 0.35;
    } else if (c.zombieEnchant === 'repel' && tgt.kind !== 'turret' && tgt.kind !== 'nexus') {
      const dx = tgt.x - c.x;
      const dz = tgt.z - c.z;
      const len = Math.hypot(dx, dz) || 1;
      const p = ctx.clampToWalkable(tgt.x + (dx / len) * 1.2, tgt.z + (dz / len) * 1.2, tgt.radius);
      tgt.x = p.x;
      tgt.z = p.z;
    }
  }

  // Martins Passive — Cadência Ancestral
  if (hasPassive(c, 'martins') && (tgt.kind === 'champion' || tgt.kind === 'dummy')) {
    if (c.martinsCadence >= 5) {
      c.martinsCadence = 0;
      c.martinsLastFinisher = (c.martinsLastFinisher + 1) % 3;
      const bonus = 40 + c.ad * 0.45;
      const heal = 28 + c.level * 5;
      aaDmg += bonus;
      c.hp = Math.min(c.maxHp, c.hp + heal);
      ctx.recalculateStats(c);
      ctx.spawnFloatingText(c.x, 2.7, c.z, `+${heal} Cadência!`, '#facc15', 1.05);
      ctx.spawnRingVFX(tgt.x, tgt.z, 2.0, 0xfacc15, 0.35);
    } else {
      addMartinsCadence(ctx, c, 1);
    }
  }
  if (c.martinsEBuffRange) {
    c.martinsEBuffRange = false;
    ctx.recalculateStats(c);
  }

  return aaDmg;
}

export function onChampionDamageDealt(ctx: EngineKitContext, attacker: ChampionUnit, target: CombatEntity, isAbility: boolean) {
  if (target.kind !== 'champion' && target.kind !== 'dummy') return;

  if (hasPassive(attacker, 'taiga') && !attacker.taigaTigerForm) {
    grantTaigaEssence(ctx, attacker, isAbility ? 6 : 9);
  }
  if (hasPassive(attacker, 'berserk') && attacker.berserkFuryGainCd <= 0) {
    attacker.berserkFury = Math.min(8, attacker.berserkFury + 1);
    attacker.berserkFuryTimer = 6.0;
    attacker.berserkFuryGainCd = 0.75;
    ctx.recalculateStats(attacker);
  }
}

export function onChampionTakedown(ctx: EngineKitContext, killer: ChampionUnit) {
  if (hasPassive(killer, 'taiga')) {
    if (!killer.taigaTigerForm) {
      grantTaigaEssence(ctx, killer, 35);
    } else {
      killer.cooldowns.E = Math.max(0, killer.cooldowns.E * 0.3);
    }
  }
}

// ==================== PER-FRAME KIT UPDATES & ANIMATIONS ====================

export function updateChampionKitTick(ctx: EngineKitContext, c: ChampionUnit, dt: number, isMoving: boolean) {
  // Engenheiro timers
  if (c.engMarkedTimer > 0) {
    c.engMarkedTimer -= dt;
    if (c.engMarkedTimer <= 0) c.engMarkedTargetId = null;
  }
  if (c.engUnderAttackTimer > 0) c.engUnderAttackTimer = Math.max(0, c.engUnderAttackTimer - dt);

  // Mímico Passive — Assimilação (3s proximity to another champion)
  if (c.championId === 'mimic') {
    const other = c.isPlayer ? ctx.enemyChamp : ctx.player;
    if (
      other.alive &&
      c.passiveCooldown <= 0 &&
      !c.mimicAssimilatedPassives.includes(other.championId) &&
      Math.hypot(other.x - c.x, other.z - c.z) <= 6.5
    ) {
      const prev = c.mimicProximityProgress[other.id] ?? 0;
      const next = prev + dt;
      c.mimicProximityProgress[other.id] = next;
      if (next >= 3.0) {
        c.mimicAssimilatedPassives.push(other.championId);
        c.passiveCooldown = 10;
        ctx.spawnRingVFX(c.x, c.z, 2.8, 0xc084fc, 0.55);
        ctx.spawnFloatingText(
          c.x,
          2.8,
          c.z,
          `Assimilou: ${CHAMPIONS[other.championId].passive.name}!`,
          '#e879f9',
          1.15
        );
        soundEngine.playLevelUp();
      }
    }
  }

  // Toupeira Passive — Ecolocalização & Olfato (when player is Toupeira)
  if (c.isPlayer && c.championId === 'mole') {
    c.moleSonarTimer -= dt;
    const pulseRate = isMoving ? 0.55 : 1.45;
    if (c.moleSonarTimer <= 0) {
      c.moleSonarTimer = pulseRate;
      const wRank = c.abilityRanks.W;
      const ecoRange = 11.5 + wRank * 2.2;
      const scentRange = 7.5 + wRank * 1.6;
      ctx.spawnRingVFX(c.x, c.z, ecoRange, 0x38bdf8, 0.55);

      ctx.sonarBlips.length = 0;
      for (const e of [...ctx.getEnemiesOf(c.team), ...ctx.getAlliesOf(c.team)]) {
        if (e.id === c.id || !e.alive) continue;
        if (Math.hypot(e.x - c.x, e.z - c.z) <= ecoRange) {
          const p = ctx.worldToScreen(e.x, e.y + 1.1, e.z);
          if (p.visible) {
            ctx.sonarBlips.push({
              id: e.id,
              kind: e.team === c.team ? 'ally' : 'enemy',
              x: e.x,
              z: e.z,
              radius: e.radius,
              life: 1.5,
              screenX: p.x,
              screenY: p.y,
            });
          }
        }
      }
      for (const w of ctx.map.walls) {
        if (Math.hypot(w.x - c.x, w.z - c.z) <= ecoRange) {
          const p = ctx.worldToScreen(w.x, 1.0, w.z);
          if (p.visible) {
            ctx.sonarBlips.push({
              id: w.id,
              kind: 'obstacle',
              x: w.x,
              z: w.z,
              radius: w.radius,
              life: 1.5,
              screenX: p.x,
              screenY: p.y,
            });
          }
        }
      }

      ctx.scentMarkers.length = 0;
      for (const ch of [ctx.player, ctx.enemyChamp, ...ctx.engRobots]) {
        if (ch.id === c.id || !ch.alive) continue;
        const dist = Math.hypot(ch.x - c.x, ch.z - c.z);
        if (dist <= scentRange) {
          const angle = Math.atan2(ch.z - c.z, ch.x - c.x);
          const p = ctx.worldToScreen(
            c.x + Math.cos(angle) * Math.min(3.5, dist * 0.55),
            0.9,
            c.z + Math.sin(angle) * Math.min(3.5, dist * 0.55)
          );
          if (p.visible) {
            ctx.scentMarkers.push({
              id: ch.id,
              kind: ch.team === c.team ? 'ally' : 'enemy',
              angle,
              distance: dist,
              screenX: p.x,
              screenY: p.y,
            });
          }
        }
      }
    }
    for (let i = ctx.sonarBlips.length - 1; i >= 0; i--) {
      ctx.sonarBlips[i].life -= dt;
      if (ctx.sonarBlips[i].life <= 0) ctx.sonarBlips.splice(i, 1);
    }
  }

  // Toupeira E window timeout -> start full CD
  if (c.moleEWindowTimer > 0) {
    c.moleEWindowTimer -= dt;
    if (c.moleEWindowTimer <= 0) {
      c.moleEWindowTimer = 0;
      c.moleEStep = 0;
      const cdScale = 100 / (100 + ctx.getAbilityHaste(c));
      const rank = Math.max(1, c.abilityRanks.E);
      c.cooldowns.E = (CHAMPIONS.mole.abilities.E.cooldowns[rank - 1] ?? 9) * cdScale;
    }
  }

  // Toupeira R Burrow & Capture
  if (c.moleRBurrowTimer > 0) {
    c.moleRBurrowTimer -= dt;
    c.y = -0.65;
    c.moleTrailTimer -= dt;
    if (c.moleTrailTimer <= 0) {
      c.moleTrailTimer = 0.22;
      ctx.spawnRingVFX(c.x, c.z, 1.5, 0x92400e, 0.45);
    }
    if (!c.moleRGrabbedId) {
      const target = ctx
        .getEnemiesOf(c.team)
        .find((e) => (e.kind === 'champion' || e.kind === 'dummy') && Math.hypot(e.x - c.x, e.z - c.z) <= 2.0);
      if (target) {
        c.moleRGrabbedId = target.id;
        c.moleRCaptureTimer = 2.0;
        target.suppressTimer = 2.0;
        target.suppressedById = c.id;
        target.grabbedById = c.id;
        ctx.spawnFloatingText(target.x, 2.5, target.z, 'CAPTURADO!', '#ef4444', 1.15);
      }
    } else {
      c.moleRCaptureTimer -= dt;
      const grabbed = ctx.findEntityById(c.moleRGrabbedId);
      if (grabbed && grabbed.alive) {
        grabbed.x = c.x;
        grabbed.z = c.z;
        grabbed.y = -0.35;
      }
      if (c.moleRCaptureTimer <= 0 || c.moleRBurrowTimer <= 0) {
        c.moleRBurrowTimer = 0;
        c.y = 0;
        if (grabbed && grabbed.alive) {
          grabbed.grabbedById = null;
          grabbed.suppressTimer = 0;
          grabbed.y = 0;
          const rank = Math.max(1, c.abilityRanks.R);
          ctx.applyDamage(grabbed, 160 + rank * 85 + c.ad * 1.1, c, { x: c.x, z: c.z }, true);
          ctx.launchAirborne(grabbed, 0.9, 4.8);
          ctx.spawnRingVFX(c.x, c.z, 3.4, 0xef4444, 0.55);
          soundEngine.playKnockup();
        }
        c.moleRGrabbedId = null;
        ctx.recalculateStats(c);
      }
    }
    if (c.moleRBurrowTimer <= 0) {
      c.y = 0;
      ctx.recalculateStats(c);
    }
  }

  // Taiga Human Q2 & W Shield expiry
  if (c.taigaQ2Window > 0) {
    c.taigaQ2Window -= dt;
    if (c.taigaQ2Window <= 0) {
      c.taigaQ2Window = 0;
      const cdScale = 100 / (100 + ctx.getAbilityHaste(c));
      const rank = Math.max(1, c.abilityRanks.Q);
      c.cooldowns.Q = (CHAMPIONS.taiga.abilities.Q.cooldowns[rank - 1] ?? 6) * cdScale;
    }
  }
  if (c.taigaWShieldActive && c.shield <= 0) {
    detonateTaigaW(ctx, c, 'W', Math.max(1, c.abilityRanks.W));
  }

  // Taiga Human E Fire Dash
  if (c.taigaEDashTimer > 0) {
    c.taigaEDashTimer -= dt;
    const p = ctx.clampToWalkable(c.x + c.taigaEDir.x * 16 * dt, c.z + c.taigaEDir.z * 16 * dt, c.radius);
    c.x = p.x;
    c.z = p.z;
    c.taigaEFireTimer -= dt;
    if (c.taigaEFireTimer <= 0) {
      c.taigaEFireTimer = 0.12;
      const mesh = createSandZoneMesh('fire_trail', 1.4);
      mesh.position.set(c.x, 0, c.z);
      ctx.scene.add(mesh);
      ctx.sandZones.push({
        id: ctx.uid('fire'),
        kind: 'fire_trail',
        ownerId: c.id,
        team: c.team as Team,
        x: c.x,
        z: c.z,
        radius: 1.4,
        delayTimer: 0,
        lifeRemaining: 2.2,
        tickTimer: 0.35,
        qChargedTimer: 0,
        suppressTargetId: null,
        mesh,
      });
    }
    for (const e of ctx.getEnemiesOf(c.team)) {
      if (!c.taigaEHitIds.has(e.id) && Math.hypot(e.x - c.x, e.z - c.z) <= 2.2) {
        c.taigaEHitIds.add(e.id);
        const rank = Math.max(1, c.abilityRanks.E);
        ctx.applyDamage(e, 72 + rank * 32 + c.ad * 0.7, c, { x: c.x, z: c.z }, true);
        if (e.kind === 'champion') {
          c.cooldowns.E = Math.max(0, c.cooldowns.E * 0.6);
        }
      }
    }
  }

  // Taiga Tiger R Execution Pursuit
  if (c.taigaRExecTimer > 0 && c.taigaRExecTargetId) {
    c.taigaRExecTimer -= dt;
    const tgt = ctx.findEntityById(c.taigaRExecTargetId);
    if (!tgt || !tgt.alive) {
      c.taigaRExecTimer = 0;
      c.taigaRExecTargetId = null;
    } else {
      const dx = tgt.x - c.x;
      const dz = tgt.z - c.z;
      const d = Math.hypot(dx, dz) || 1;
      c.facing = Math.atan2(dx / d, dz / d);
      if (d > 1.5) {
        const p = ctx.clampToWalkable(c.x + (dx / d) * 14 * dt, c.z + (dz / d) * 14 * dt, c.radius);
        c.x = p.x;
        c.z = p.z;
      }
      const rank = Math.max(1, c.abilityRanks.R);
      if (c.taigaRExecHits < 3 && c.taigaRExecTimer <= 1.0 - c.taigaRExecHits * 0.28) {
        c.taigaRExecHits++;
        ctx.applyDamage(tgt, 55 + rank * 25 + c.ad * 0.55, c, { x: c.x, z: c.z }, true);
        ctx.spawnRingVFX(tgt.x, tgt.z, 2.0, 0xbe123c, 0.25);
        soundEngine.playShurikenThrow();
      }
      if (c.taigaRExecTimer <= 0) {
        const missingPct = 1 - tgt.hp / Math.max(1, tgt.maxHp);
        const biteDmg = (110 + rank * 65 + c.ad * 0.9) * (1 + missingPct * 0.85);
        ctx.applyDamage(tgt, biteDmg, c, { x: c.x, z: c.z }, true);
        if (!tgt.alive) {
          c.hp = Math.min(c.maxHp, c.hp + c.maxHp * 0.18);
          ctx.spawnFloatingText(c.x, 2.8, c.z, 'EXECUÇÃO!', '#4ade80', 1.2);
        }
        c.taigaRExecTargetId = null;
      }
    }
  }

  // Rei Zumbi Passive — Auto-Mount at <28% HP
  if (hasPassive(c, 'zombie_king') && c.passiveCooldown <= 0 && c.hp > 0 && c.hp / c.maxHp < 0.28) {
    c.passiveCooldown = 75;
    c.zombieMountTimer = 6.0;
    ctx.recalculateStats(c);
    ctx.spawnRingVFX(c.x, c.z, 3.0, 0x38bdf8, 0.55);
    ctx.spawnFloatingText(c.x, 2.7, c.z, 'ÚLTIMA INVESTIDA!', '#38bdf8', 1.2);
    soundEngine.playLevelUp();
  }
  if (c.zombieMountTimer > 0) {
    c.zombieMountTimer -= dt;
    if (c.zombieMountTimer <= 0) {
      c.zombieMountTimer = 0;
      ctx.recalculateStats(c);
    }
  }
  if (c.zombieEnchantTimer > 0) {
    c.zombieEnchantTimer -= dt;
    if (c.zombieEnchantTimer <= 0) {
      c.zombieEnchant = 'none';
      ctx.recalculateStats(c);
    }
  }
  if (c.zombieWDashTimer > 0) {
    c.zombieWDashTimer -= dt;
    const p = ctx.clampToWalkable(c.x + c.zombieWDir.x * 16 * dt, c.z + c.zombieWDir.z * 16 * dt, c.radius);
    c.x = p.x;
    c.z = p.z;
    const rank = Math.max(1, c.abilityRanks.W);
    for (const e of ctx.getEnemiesOf(c.team)) {
      if (!c.zombieWHitIds.has(e.id) && e.kind !== 'nexus' && Math.hypot(e.x - c.x, e.z - c.z) <= 2.3) {
        c.zombieWHitIds.add(e.id);
        ctx.applyDamage(e, 95 + rank * 42 + c.ad * 0.9, c, { x: c.x, z: c.z }, true);
      }
    }
  }
  if (c.zombieUltTimer > 0) {
    c.zombieUltTimer -= dt;
    const desiredCount = Math.max(0, Math.ceil((c.hp / Math.max(1, c.maxHp)) * 4));
    while (c.zombieHordeMeshes.length > desiredCount) {
      const m = c.zombieHordeMeshes.pop();
      if (m) ctx.scene.remove(m);
    }
    c.zombieHordeMeshes.forEach((zm, idx) => {
      const a = ctx.matchTime * 2.2 + (idx * Math.PI * 2) / Math.max(1, c.zombieHordeMeshes.length);
      zm.position.set(c.x + Math.cos(a) * 1.9, 0, c.z + Math.sin(a) * 1.9);
      zm.rotation.y = a + Math.PI / 2;
    });
    if (c.zombieUltTimer <= 0 || c.zombieHordeMeshes.length <= 0) {
      c.zombieUltTimer = 0;
      for (const m of c.zombieHordeMeshes) ctx.scene.remove(m);
      c.zombieHordeMeshes = [];
      ctx.recalculateStats(c);
      c.hp = Math.min(c.maxHp, c.hp);
    }
  }

  // Monge do Deserto Passive recharge
  if (hasPassive(c, 'desert_monk') && c.monkSandCharges === 0) {
    c.monkSandRechargeTimer -= dt;
    if (c.monkSandRechargeTimer <= 0) {
      c.monkSandCharges = 2;
      ctx.spawnRingVFX(c.x, c.z, 1.9, 0xfde047, 0.45);
      ctx.spawnFloatingText(c.x, 2.5, c.z, 'Areia Restaurada (2x)', '#fde047', 0.95);
    }
  }

  // Berserk Fury decay & Q Leap & R Ankle Slam
  if (c.berserkFuryGainCd > 0) c.berserkFuryGainCd = Math.max(0, c.berserkFuryGainCd - dt);
  if (c.berserkFuryTimer > 0) {
    c.berserkFuryTimer -= dt;
    if (c.berserkFuryTimer <= 0 && c.berserkFury > 0) {
      c.berserkFury = 0;
      ctx.recalculateStats(c);
    }
  }
  if (c.berserkQLeapTimer > 0) {
    c.berserkQLeapTimer -= dt;
    const prog = 1 - Math.max(0, c.berserkQLeapTimer) / 0.42;
    c.x = THREE.MathUtils.lerp(c.berserkQStart.x, c.berserkQEnd.x, prog);
    c.z = THREE.MathUtils.lerp(c.berserkQStart.z, c.berserkQEnd.z, prog);
    c.y = 4 * prog * (1 - prog) * 3.0;
    if (c.berserkQLeapTimer <= 0) {
      c.y = 0;
      const safe = ctx.clampToWalkable(c.x, c.z, c.radius);
      c.x = safe.x;
      c.z = safe.z;
      const rank = Math.max(1, c.abilityRanks.Q);
      const dmg = 85 + rank * 36 + c.ad * 0.85;
      for (const e of ctx.getEnemiesOf(c.team)) {
        if (e.kind !== 'nexus' && Math.hypot(e.x - c.x, e.z - c.z) <= 3.3) {
          ctx.applyDamage(e, dmg, c, { x: c.x, z: c.z }, true);
          e.slowTimer = 1.2;
          e.slowAmount = 0.35;
        }
      }
      ctx.spawnRingVFX(c.x, c.z, 3.3, 0xf87171, 0.45);
      soundEngine.playKnockup();
    }
  }
  if (c.berserkGrabbedTargetId) {
    const gr = ctx.findEntityById(c.berserkGrabbedTargetId);
    c.berserkGrabWindowTimer -= dt;
    if (!gr || !gr.alive || c.berserkGrabWindowTimer <= 0) {
      if (gr) {
        gr.grabbedById = null;
        gr.y = 0;
      }
      c.berserkGrabbedTargetId = null;
      const rank = Math.max(1, c.abilityRanks.W);
      const cdScale = 100 / (100 + ctx.getAbilityHaste(c));
      c.cooldowns.W = (CHAMPIONS.berserk.abilities.W.cooldowns[rank - 1] ?? 9) * cdScale;
    } else {
      gr.x = c.x + Math.sin(c.facing) * 1.1;
      gr.z = c.z + Math.cos(c.facing) * 1.1;
      gr.y = 1.35;
    }
  }
  if (c.berserkRChannelTimer > 0 && c.berserkRTargetId) {
    const tgt = ctx.findEntityById(c.berserkRTargetId);
    if (!tgt || !tgt.alive || isChampionHardCC(c)) {
      if (tgt) {
        tgt.suppressTimer = 0;
        tgt.y = 0;
      }
      c.berserkRChannelTimer = 0;
      c.berserkRTargetId = null;
    } else {
      c.berserkRChannelTimer -= dt;
      c.berserkRSlamTick -= dt;
      const side = Math.floor(c.berserkRChannelTimer * 5) % 2 === 0 ? 1 : -1;
      tgt.x = c.x + Math.cos(c.facing) * side * 1.4;
      tgt.z = c.z - Math.sin(c.facing) * side * 1.4;
      tgt.y = Math.abs(Math.sin(c.berserkRChannelTimer * 12)) * 1.6;
      if (c.berserkRSlamTick <= 0) {
        c.berserkRSlamTick = 0.42;
        const rank = Math.max(1, c.abilityRanks.R);
        ctx.applyDamage(tgt, 55 + rank * 28 + c.ad * 0.48, c, { x: c.x, z: c.z }, true);
        ctx.spawnRingVFX(tgt.x, tgt.z, 2.2, 0xef4444, 0.3);
        soundEngine.playKnockup();
      }
      if (c.berserkRChannelTimer <= 0) {
        tgt.suppressTimer = 0;
        tgt.y = 0;
        const rank = Math.max(1, c.abilityRanks.R);
        for (const e of ctx.getEnemiesOf(c.team)) {
          if (e.kind !== 'nexus' && Math.hypot(e.x - tgt.x, e.z - tgt.z) <= 3.8) {
            ctx.applyDamage(e, 110 + rank * 55 + c.ad * 0.85, c, { x: c.x, z: c.z }, true);
          }
        }
        ctx.spawnRingVFX(tgt.x, tgt.z, 3.8, 0x991b1b, 0.55);
        c.berserkRTargetId = null;
      }
    }
  }

  // Martins Cadence decay & Q/W windows & R cursor-steered Roda
  if (c.martinsCadenceTimer > 0) {
    c.martinsCadenceTimer -= dt;
    if (c.martinsCadenceTimer <= 0 && c.martinsCadence > 0) {
      c.martinsCadence = 0;
      ctx.recalculateStats(c);
    }
  }
  if (c.martinsQWindowTimer > 0) {
    c.martinsQWindowTimer -= dt;
    if (c.martinsQWindowTimer <= 0) {
      c.martinsQStep = 0;
      const rank = Math.max(1, c.abilityRanks.Q);
      const cdScale = 100 / (100 + ctx.getAbilityHaste(c));
      c.cooldowns.Q = (CHAMPIONS.martins.abilities.Q.cooldowns[rank - 1] ?? 6) * cdScale;
    }
  }
  if (c.martinsWGuardTimer > 0) c.martinsWGuardTimer = Math.max(0, c.martinsWGuardTimer - dt);
  if (c.martinsWCounterWindow > 0) c.martinsWCounterWindow = Math.max(0, c.martinsWCounterWindow - dt);
  if (c.martinsRSpinTimer > 0) {
    if (isChampionHardCC(c)) {
      c.martinsRSpinTimer = 0;
    } else {
      c.martinsRSpinTimer -= dt;
      // Steer toward cursor (or enemy for AI)
      const aimX = c.isPlayer ? ctx.pointerWorld.x : ctx.player.x;
      const aimZ = c.isPlayer ? ctx.pointerWorld.z : ctx.player.z;
      const dx = aimX - c.x;
      const dz = aimZ - c.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.3) {
        const p = ctx.clampToWalkable(c.x + (dx / d) * 6.8 * dt, c.z + (dz / d) * 6.8 * dt, c.radius);
        c.x = p.x;
        c.z = p.z;
        c.facing = Math.atan2(dx / d, dz / d);
      }
      c.martinsRTickTimer -= dt;
      const radius = c.martinsREmpowered ? 4.2 : 3.4;
      if (c.martinsRTickTimer <= 0) {
        c.martinsRTickTimer = 0.28;
        const rank = Math.max(1, c.abilityRanks.R);
        const tickDmg = (34 + rank * 16 + c.ad * 0.36) * (c.martinsREmpowered ? 1.28 : 1);
        for (const e of ctx.getEnemiesOf(c.team)) {
          if (e.kind !== 'nexus' && Math.hypot(e.x - c.x, e.z - c.z) <= radius) {
            ctx.applyDamage(e, tickDmg, c, { x: c.x, z: c.z }, true);
          }
        }
        soundEngine.playHit(false);
      }
      if (c.martinsRSpinTimer <= 0) {
        const rank = Math.max(1, c.abilityRanks.R);
        const finDmg = (110 + rank * 55 + c.ad * 0.9) * (c.martinsREmpowered ? 1.35 : 1);
        for (const e of ctx.getEnemiesOf(c.team)) {
          if (e.kind !== 'nexus' && Math.hypot(e.x - c.x, e.z - c.z) <= radius + 0.6) {
            ctx.applyDamage(e, finDmg, c, { x: c.x, z: c.z }, true);
            ctx.launchAirborne(e, 0.55, 2.8);
          }
        }
        ctx.spawnRingVFX(c.x, c.z, radius + 0.6, 0xfacc15, 0.55);
        soundEngine.playKnockup();
      }
    }
  }
}

export function updateEngineerUnitsAndZones(ctx: EngineKitContext, dt: number) {
  // Engineer Structures
  for (let i = ctx.engStructures.length - 1; i >= 0; i--) {
    const s = ctx.engStructures[i];
    if (!s.alive) {
      ctx.scene.remove(s.mesh);
      ctx.engStructures.splice(i, 1);
      continue;
    }
    ctx.updateCommonEntityState(s, dt);
    s.lifeRemaining -= dt;
    if (s.hijackTimer > 0) {
      s.hijackTimer -= dt;
      if (s.hijackTimer <= 0) {
        s.team = s.originalTeam;
      }
    }
    if (s.lifeRemaining <= 0) {
      s.alive = false;
      ctx.scene.remove(s.mesh);
      ctx.engStructures.splice(i, 1);
      continue;
    }

    const owner = ctx.findEntityById(s.ownerId) as ChampionUnit | null;
    if (s.structureType === 'factory') {
      s.spawnTimer -= dt;
      if (s.spawnTimer <= 0) {
        s.spawnTimer = 8.0;
        const ownedCount = ctx.engRobots.filter((r) => r.alive && r.ownerId === s.ownerId).length;
        if (ownedCount < 6) {
          spawnFactoryRobots(ctx, s, owner);
        }
      }
    } else if (s.attackCooldown <= 0) {
      // Turret nest fires automatically, prioritizing marked target
      let target: CombatEntity | null = null;
      if (owner?.engMarkedTargetId) {
        const m = ctx.findEntityById(owner.engMarkedTargetId);
        if (m && m.alive && m.team !== s.team && Math.hypot(m.x - s.x, m.z - s.z) <= s.attackRange) {
          target = m;
        }
      }
      if (!target) {
        const enemies = ctx
          .getEnemiesOf(s.team)
          .filter((e) => Math.hypot(e.x - s.x, e.z - s.z) <= s.attackRange);
        enemies.sort((a, b) => Math.hypot(a.x - s.x, a.z - s.z) - Math.hypot(b.x - s.x, b.z - s.z));
        target = enemies[0] ?? null;
      }
      if (target) {
        s.attackCooldown = 1 / s.attackSpeed;
        ctx.spawnAutoProjectile(s, target, s.team === 'blue' ? 0xf59e0b : 0xf43f5e);
      }
    }
  }

  // Engineer Robots
  for (let i = ctx.engRobots.length - 1; i >= 0; i--) {
    const r = ctx.engRobots[i];
    if (!r.alive) {
      ctx.scene.remove(r.mesh);
      ctx.engRobots.splice(i, 1);
      continue;
    }
    ctx.updateCommonEntityState(r, dt);
    r.lifeRemaining -= dt;
    if (r.lifeRemaining <= 0) {
      r.alive = false;
      ctx.scene.remove(r.mesh);
      ctx.engRobots.splice(i, 1);
      continue;
    }
    r.mesh.position.set(r.x, r.y, r.z);
    r.mesh.rotation.y = r.facing;
    if (isChampionHardCC(r)) continue;

    const owner = ctx.findEntityById(r.ownerId) as ChampionUnit | null;

    // Support role heals nearby allied robots or Engenheiro
    if (r.robotRole === 'support') {
      r.supportHealTimer -= dt;
      if (r.supportHealTimer <= 0) {
        r.supportHealTimer = 2.0;
        const allies = ctx.getAlliesOf(r.team).filter((a) => a.id !== r.id && Math.hypot(a.x - r.x, a.z - r.z) <= 5.5);
        for (const a of allies.slice(0, 2)) {
          a.hp = Math.min(a.maxHp, a.hp + 26);
        }
        ctx.spawnRingVFX(r.x, r.z, 2.2, 0x22c55e, 0.35);
      }
    }

    // Determine target priority
    let target: CombatEntity | null = null;
    if (owner?.engMarkedTargetId) {
      const m = ctx.findEntityById(owner.engMarkedTargetId);
      if (m && m.alive && m.team !== r.team) {
        const rangeLimit = r.robotMode === 'guard' ? r.attackRange : 12;
        const originX = r.robotMode === 'guard' ? r.homeX : r.x;
        const originZ = r.robotMode === 'guard' ? r.homeZ : r.z;
        if (Math.hypot(m.x - originX, m.z - originZ) <= rangeLimit) {
          target = m;
        }
      }
    }

    if (r.robotMode === 'guard') {
      // Stay near turret nest
      if (!target) {
        const near = ctx
          .getEnemiesOf(r.team)
          .filter((e) => Math.hypot(e.x - r.homeX, e.z - r.homeZ) <= r.attackRange + 1.5);
        near.sort((a, b) => Math.hypot(a.x - r.x, a.z - r.z) - Math.hypot(b.x - r.x, b.z - r.z));
        target = near[0] ?? null;
      }
      if (target) {
        const d = Math.hypot(target.x - r.x, target.z - r.z);
        r.facing = Math.atan2(target.x - r.x, target.z - r.z);
        if (d <= r.attackRange + target.radius * 0.4) {
          if (r.attackCooldown <= 0) {
            r.attackCooldown = 1 / r.attackSpeed;
            ctx.spawnAutoProjectile(r, target, r.team === 'blue' ? 0x38bdf8 : 0xfb7185);
          }
        } else if (Math.hypot(r.x - r.homeX, r.z - r.homeZ) < 2.2) {
          ctx.moveEntityToward(r, target.x, target.z, dt);
        }
      }
    } else {
      // Factory Advance mode — defend Engenheiro if under attack!
      if (owner && owner.alive && owner.engUnderAttackTimer > 0) {
        const threat = ctx
          .getEnemiesOf(r.team)
          .find((e) => e.kind === 'champion' && Math.hypot(e.x - owner.x, e.z - owner.z) <= 10);
        if (threat) target = threat;
        else if (Math.hypot(owner.x - r.x, owner.z - r.z) > 2.5) {
          ctx.moveEntityToward(r, owner.x, owner.z, dt);
          continue;
        }
      }
      if (!target) {
        const near = ctx
          .getEnemiesOf(r.team)
          .filter((e) => Math.hypot(e.x - r.x, e.z - r.z) <= 8.5);
        near.sort((a, b) => Math.hypot(a.x - r.x, a.z - r.z) - Math.hypot(b.x - r.x, b.z - r.z));
        target = near[0] ?? null;
      }
      if (target) {
        const d = Math.hypot(target.x - r.x, target.z - r.z);
        if (d <= r.attackRange + target.radius * 0.5) {
          r.facing = Math.atan2(target.x - r.x, target.z - r.z);
          if (r.attackCooldown <= 0) {
            r.attackCooldown = 1 / r.attackSpeed;
            if (r.robotRole === 'support') {
              ctx.spawnAutoProjectile(r, target, 0x22c55e);
            } else {
              ctx.applyDamage(target, r.ad, r, { x: r.x, z: r.z }, false);
            }
          }
        } else {
          ctx.moveEntityToward(r, target.x, target.z, dt);
        }
      } else {
        const goal = r.team === 'blue' ? ctx.map.redNexusPos : ctx.map.blueNexusPos;
        ctx.moveEntityToward(r, goal.x, goal.z, dt);
      }
    }
  }

  // Engineer Automatons (R Fusion)
  for (let i = ctx.engAutomatons.length - 1; i >= 0; i--) {
    const a = ctx.engAutomatons[i];
    if (!a.alive) {
      ctx.scene.remove(a.mesh);
      ctx.engAutomatons.splice(i, 1);
      continue;
    }
    ctx.updateCommonEntityState(a, dt);
    a.lifeRemaining -= dt;
    if (a.lifeRemaining <= 0) {
      a.alive = false;
      ctx.scene.remove(a.mesh);
      ctx.engAutomatons.splice(i, 1);
      continue;
    }
    a.mesh.position.set(a.x, a.y, a.z);
    a.mesh.rotation.y = a.facing;

    if (a.hasFactoryTrait) {
      a.spawnTimer -= dt;
      if (a.spawnTimer <= 0) {
        a.spawnTimer = 6.5;
        const rMesh = createEngineerRobotModel('offensive', a.team as Team, ctx.textures);
        rMesh.position.set(a.x, 0, a.z);
        ctx.scene.add(rMesh);
        ctx.engRobots.push({
          id: ctx.uid('erob'),
          kind: 'eng_robot',
          robotMode: 'advance',
          robotRole: 'offensive',
          ownerId: a.ownerId,
          homeX: a.x,
          homeZ: a.z,
          supportHealTimer: 0,
          lifeRemaining: 16,
          name: 'Mini-Autômato',
          team: a.team as Team,
          x: a.x,
          y: 0,
          z: a.z,
          facing: a.facing,
          radius: 0.58,
          hp: 260,
          maxHp: 260,
          shield: 0,
          shieldTimer: 0,
          armor: 16,
          ad: 34,
          moveSpeed: 5.2,
          attackRange: 1.9,
          attackSpeed: 1.0,
          attackCooldown: 0,
          attackWindup: 0,
          pendingAttackTargetId: null,
          alive: true,
          respawnTimer: 0,
          airborneTimer: 0,
          airborneDuration: 0,
          airbornePeakHeight: 0,
          airborneOriginY: 0,
          qKnockupImmunityTimer: 0,
          stunTimer: 0,
          suppressTimer: 0,
          suppressedById: null,
          grabbedById: null,
          thrownVelX: 0,
          thrownVelZ: 0,
          thrownTimer: 0,
          thrownSourceId: null,
          thrownFriendly: false,
          slowTimer: 0,
          slowAmount: 0,
          bleeds: [],
          huntMarkTimer: 0,
          mesh: rMesh,
          hitFlashTimer: 0,
        });
      }
    }

    const owner = ctx.findEntityById(a.ownerId) as ChampionUnit | null;
    let target: CombatEntity | null = null;
    if (owner?.engMarkedTargetId) {
      const m = ctx.findEntityById(owner.engMarkedTargetId);
      if (m && m.alive && m.team !== a.team && Math.hypot(m.x - a.x, m.z - a.z) <= 12) target = m;
    }
    if (!target) {
      const near = ctx
        .getEnemiesOf(a.team)
        .filter((e) => Math.hypot(e.x - a.x, e.z - a.z) <= 10.5);
      near.sort((x, y) => Math.hypot(x.x - a.x, x.z - a.z) - Math.hypot(y.x - a.x, y.z - a.z));
      target = near[0] ?? null;
    }

    if (target) {
      const d = Math.hypot(target.x - a.x, target.z - a.z);
      a.facing = Math.atan2(target.x - a.x, target.z - a.z);
      if (d <= a.attackRange + target.radius * 0.5) {
        if (a.attackCooldown <= 0) {
          a.attackCooldown = 1 / a.attackSpeed;
          if (a.hasTurretTrait) {
            ctx.spawnAutoProjectile(a, target, 0xeab308, true);
          } else {
            ctx.applyDamage(target, a.ad, a, { x: a.x, z: a.z }, false);
          }
        }
      } else {
        ctx.moveEntityToward(a, target.x, target.z, dt);
      }
    } else if (owner && owner.alive) {
      const goal = a.team === 'blue' ? ctx.map.redNexusPos : ctx.map.blueNexusPos;
      ctx.moveEntityToward(a, goal.x, goal.z, dt);
    }
  }

  // SandZones (Monge Q/E/R + Taiga Fire Trail)
  for (let i = ctx.sandZones.length - 1; i >= 0; i--) {
    const z = ctx.sandZones[i];
    z.lifeRemaining -= dt;
    const owner = ctx.findEntityById(z.ownerId) as ChampionUnit | null;

    if (z.kind === 'thorn_patch') {
      if (z.delayTimer > 0) {
        z.delayTimer -= dt;
        if (z.delayTimer <= 0) {
          const rank = owner ? Math.max(1, owner.abilityRanks.Q) : 1;
          const dmg = 82 + rank * 34 + (owner?.ad ?? 60) * 0.6;
          for (const e of ctx.getEnemiesOf(z.team)) {
            if (e.kind !== 'nexus' && Math.hypot(e.x - z.x, e.z - z.z) <= z.radius) {
              ctx.applyDamage(e, dmg, owner, { x: z.x, z: z.z }, true);
              e.slowTimer = 1.4;
              e.slowAmount = 0.35;
            }
          }
          ctx.spawnRingVFX(z.x, z.z, z.radius, 0xfde047, 0.35);
          soundEngine.playHit(true);
        }
      }
    } else if (z.kind === 'sand_prison') {
      // Hinder enemies near boundary
      for (const e of ctx.getEnemiesOf(z.team)) {
        if (e.kind !== 'turret' && e.kind !== 'nexus') {
          const d = Math.hypot(e.x - z.x, e.z - z.z);
          if (d >= z.radius - 0.8 && d <= z.radius + 0.6) {
            const nx = (e.x - z.x) / (d || 1);
            const nz = (e.z - z.z) / (d || 1);
            e.x = z.x + nx * (d < z.radius ? z.radius - 0.85 : z.radius + 0.65);
            e.z = z.z + nz * (d < z.radius ? z.radius - 0.85 : z.radius + 0.65);
          }
        }
      }
      z.tickTimer -= dt;
      if (z.tickTimer <= 0) {
        z.tickTimer = 1.0;
        const rank = owner ? Math.max(1, owner.abilityRanks.E) : 1;
        for (const e of ctx.getEnemiesOf(z.team)) {
          if (e.kind !== 'nexus' && Math.hypot(e.x - z.x, e.z - z.z) <= z.radius + 0.4) {
            ctx.applyDamage(e, 30 + rank * 12, owner, { x: z.x, z: z.z }, true);
          }
        }
      }
      if (z.qChargedTimer > 0) {
        z.qChargedTimer -= dt;
        if (z.qChargedTimer <= 0) {
          const rank = owner ? Math.max(1, owner.abilityRanks.Q) : 1;
          for (const e of ctx.getEnemiesOf(z.team)) {
            if (e.kind !== 'nexus' && Math.hypot(e.x - z.x, e.z - z.z) <= z.radius + 2.2) {
              ctx.applyDamage(e, 115 + rank * 45 + (owner?.ad ?? 60) * 0.75, owner, { x: z.x, z: z.z }, true);
            }
          }
          ctx.spawnRingVFX(z.x, z.z, z.radius + 2.2, 0xfde047, 0.5);
          soundEngine.playKnockup();
        }
      }
    } else if (z.kind === 'quicksand') {
      z.tickTimer -= dt;
      for (const e of ctx.getEnemiesOf(z.team)) {
        if (e.kind !== 'turret' && e.kind !== 'nexus' && Math.hypot(e.x - z.x, e.z - z.z) <= z.radius) {
          e.slowTimer = 0.4;
          e.slowAmount = 0.55;
        }
      }
      if (z.tickTimer <= 0) {
        z.tickTimer = 0.35;
        const rank = owner ? Math.max(1, owner.abilityRanks.R) : 1;
        for (const e of ctx.getEnemiesOf(z.team)) {
          if (e.kind !== 'nexus' && Math.hypot(e.x - z.x, e.z - z.z) <= z.radius) {
            const mult = e.id === z.suppressTargetId ? 1.5 : 0.75;
            ctx.applyDamage(e, (32 + rank * 18) * mult, owner, { x: z.x, z: z.z }, true);
          }
        }
      }
    } else if (z.kind === 'fire_trail') {
      z.tickTimer -= dt;
      if (z.tickTimer <= 0) {
        z.tickTimer = 0.4;
        const rank = owner ? Math.max(1, owner.abilityRanks.E) : 1;
        for (const e of ctx.getEnemiesOf(z.team)) {
          if (e.kind !== 'nexus' && Math.hypot(e.x - z.x, e.z - z.z) <= z.radius + 0.3) {
            ctx.applyDamage(e, 18 + rank * 8 + (owner?.ad ?? 60) * 0.2, owner, { x: z.x, z: z.z }, true);
          }
        }
      }
    }

    if (z.lifeRemaining <= 0) {
      ctx.scene.remove(z.mesh);
      ctx.sandZones.splice(i, 1);
    }
  }
}

// ==================== MESH ANIMATION FOR ALL 10 CHAMPIONS ====================

export function animateChampionRig(
  c: ChampionUnit,
  dt: number,
  isMoving: boolean,
  t: number
) {
  c.mesh.position.set(c.x, c.y, c.z);
  c.mesh.rotation.y = c.facing;

  if (c.championId === 'iron_golem') {
    const rig = c.mesh.userData.rig as GolemRig;
    rig.shieldAura.visible = c.shield > 0;
    if (rig.shieldAura.visible) rig.shieldAura.rotation.y += dt * 1.4;
    rig.qGlowRings.forEach((r) => (r.visible = c.golemQTimer > 0));
    if (c.golemWTimer > 0) {
      rig.torso.rotation.y += dt * 24;
      rig.leftArm.rotation.z = -1.2;
      rig.rightArm.rotation.z = 1.2;
    } else {
      rig.torso.rotation.y = THREE.MathUtils.damp(rig.torso.rotation.y, 0, 12, dt);
      if (c.golemRAnimTimer > 0) {
        rig.leftArm.rotation.x = -2.4;
        rig.rightArm.rotation.x = -2.4;
      } else {
        animateStandardWalk(rig, c, dt, isMoving, t, 10);
      }
    }
    return;
  }

  if (c.championId === 'raku_turtle') {
    const rig = c.mesh.userData.rig as RakuRig;
    if (c.rakuInShell) {
      rig.bodyGroup.visible = false;
      rig.retractedShell.visible = true;
      rig.retractedShell.rotation.y += dt * 18;
      return;
    }
    rig.bodyGroup.visible = true;
    rig.retractedShell.visible = false;
    rig.backShuriken.visible = c.rakuETimer <= 0 && !c.rakuRidingR;
    rig.frontSpinShuriken.visible = c.rakuETimer > 0;
    if (rig.frontSpinShuriken.visible) rig.frontSpinShuriken.rotation.x += dt * 18;
    rig.bodyGroup.rotation.x = c.rakuBackflipTimer > 0
      ? -c.rakuBackflipTimer * 14
      : THREE.MathUtils.damp(rig.bodyGroup.rotation.x, 0, 14, dt);
    if (c.rakuAnimSlashTimer > 0) {
      rig.rightArm.rotation.x = -1.6;
      rig.leftArm.rotation.x = -0.8;
    } else {
      animateStandardWalk(rig, c, dt, isMoving && !c.rakuRidingR, t, 13);
    }
    return;
  }

  if (c.championId === 'taiga') {
    const rig = c.mesh.userData.rig as TaigaRig;
    rig.humanGroup.visible = !c.taigaTigerForm;
    rig.tigerGroup.visible = c.taigaTigerForm;
    rig.shieldOrb.visible = c.taigaWShieldActive || c.shield > 0;
    if (!c.taigaTigerForm) {
      animateStandardWalk(rig, c, dt, isMoving, t, 12);
    } else {
      rig.tigerLegs.forEach((leg, i) => {
        leg.rotation.x = isMoving ? Math.sin(t * 14 + (i % 2 === 0 ? 0 : Math.PI)) * 0.65 : 0;
      });
    }
    return;
  }

  if (c.championId === 'zombie_king') {
    const rig = c.mesh.userData.rig as ZombieKingRig;
    rig.swordMesh.visible = c.zombieWeapon === 'sword';
    rig.tridentMesh.visible = c.zombieWeapon === 'trident';
    rig.lanceMesh.visible = c.zombieWeapon === 'lance';
    rig.mountGroup.visible = c.zombieMountTimer > 0;
    rig.enchantGlow.visible = c.zombieEnchantTimer > 0 && c.zombieEnchant !== 'none';
    const scale = c.zombieMountTimer > 0 ? 0.84 : c.zombieUltTimer > 0 ? 1.15 : 1.0;
    c.mesh.scale.set(scale, scale, scale);
    animateStandardWalk(rig, c, dt, isMoving, t, 11);
    return;
  }

  if (c.championId === 'desert_monk') {
    const rig = c.mesh.userData.rig as DesertMonkRig;
    rig.sandShieldOrbit.visible = c.monkSandCharges > 0;
    rig.sandShieldOrbit.rotation.y += dt * 2.2;
    rig.sandShieldOrbit.children.forEach((ch, idx) => {
      ch.visible = idx < c.monkSandCharges;
    });
    animateStandardWalk(rig, c, dt, isMoving, t, 11);
    return;
  }

  if (c.championId === 'martins') {
    const rig = c.mesh.userData.rig as MartinsRig;
    rig.guardAura.visible = c.martinsWGuardTimer > 0;
    rig.rodaRing.visible = c.martinsRSpinTimer > 0;
    if (c.martinsRSpinTimer > 0) {
      rig.torso.rotation.y += dt * 18;
      rig.rodaRing.rotation.z += dt * 3;
    } else {
      rig.torso.rotation.y = THREE.MathUtils.damp(rig.torso.rotation.y, 0, 12, dt);
      animateStandardWalk(rig, c, dt, isMoving, t, 13);
    }
    return;
  }

  // Standard bipeds: engineer, mole, mimic, berserk
  const rig = c.mesh.userData.rig as GolemRig | undefined;
  if (rig) {
    animateStandardWalk(rig, c, dt, isMoving, t, 11.5);
  }
}

function animateStandardWalk(
  rig: {
    leftLeg: THREE.Group;
    rightLeg: THREE.Group;
    leftArm: THREE.Group;
    rightArm: THREE.Group;
  },
  c: ChampionUnit,
  dt: number,
  isMoving: boolean,
  t: number,
  freq: number
) {
  if (c.attackCooldown > (1 / Math.max(0.4, c.attackSpeed)) * 0.65) {
    rig.rightArm.rotation.x = -1.4;
    rig.leftArm.rotation.x = 0.25;
  } else if (isMoving) {
    const swing = Math.sin(t * freq);
    rig.leftLeg.rotation.x = swing * 0.55;
    rig.rightLeg.rotation.x = -swing * 0.55;
    rig.leftArm.rotation.x = -swing * 0.45;
    rig.rightArm.rotation.x = swing * 0.45;
    rig.leftArm.rotation.z = 0;
    rig.rightArm.rotation.z = 0;
  } else {
    rig.leftLeg.rotation.x = THREE.MathUtils.damp(rig.leftLeg.rotation.x, 0, 10, dt);
    rig.rightLeg.rotation.x = THREE.MathUtils.damp(rig.rightLeg.rotation.x, 0, 10, dt);
    rig.leftArm.rotation.x = Math.sin(t * 2) * 0.08;
    rig.rightArm.rotation.x = -Math.sin(t * 2) * 0.08;
    rig.leftArm.rotation.z = 0;
    rig.rightArm.rotation.z = 0;
  }
}

// ==================== AI DISPATCH FOR ALL 10 CHAMPIONS ====================

export function runChampionCombatAI(ctx: EngineKitContext, ai: ChampionUnit, target: CombatEntity, dist: number) {
  const tryCast = (slot: AbilitySlot, tx: number, tz: number, tid: string | null) => {
    if (ai.abilityRanks[slot] > 0 && ai.cooldowns[slot] <= 0) {
      executeChampionAbility(ctx, ai, slot, tx, tz, tid);
    }
  };

  if (ai.championId === 'iron_golem') {
    if (dist < 3.5) tryCast('Q', target.x, target.z, target.id);
    if (dist < 6.4 && dist > 2.4) tryCast('W', target.x, target.z, null);
    if (dist < 4.0) tryCast('E', ai.x, ai.z, null);
    if (dist < 4.1) tryCast('R', target.x, target.z, target.id);
  } else if (ai.championId === 'raku_turtle') {
    if (dist < 10.5) tryCast('Q', target.x, target.z, null);
    const stuck = ctx.getActiveShurikenFor(ai.id);
    if (stuck && stuck.attachedTargetId === target.id) tryCast('W', stuck.x, stuck.z, null);
    if (dist < 3.1) tryCast('E', ai.x, ai.z, null);
    if (dist < 10) tryCast('R', target.x, target.z, null);
  } else if (ai.championId === 'engineer') {
    if (dist < 8) tryCast('Q', (ai.x + target.x) * 0.5, (ai.z + target.z) * 0.5, null);
    if (dist < 8.5) tryCast('W', ai.x + (target.x - ai.x) * 0.4, ai.z + (target.z - ai.z) * 0.4, null);
    tryCast('E', ai.x, ai.z, null);
    if (dist < 10) tryCast('R', target.x, target.z, null);
  } else if (ai.championId === 'mole') {
    if (dist < 7.5 && dist > 2.3) tryCast('Q', target.x, target.z, null);
    if (dist < 3.6) tryCast('E', ai.x, ai.z, null);
    if (dist < 5.5) tryCast('R', target.x, target.z, null);
  } else if (ai.championId === 'mimic') {
    if (dist < 9) {
      tryCast('Q', target.x, target.z, target.id);
      tryCast('W', target.x, target.z, target.id);
      tryCast('E', target.x, target.z, target.id);
      tryCast('R', target.x, target.z, target.id);
    }
  } else {
    // Taiga, Rei Zumbi, Monge, Berserk, Martins
    if (dist < 6.8) tryCast('Q', target.x, target.z, target.id);
    if (dist < 6.0) tryCast('W', target.x, target.z, target.id);
    if (dist < 7.0) tryCast('E', target.x, target.z, target.id);
    if (dist < 5.5) tryCast('R', target.x, target.z, target.id);
  }
}
