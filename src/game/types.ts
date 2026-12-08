import * as THREE from 'three';

export type ChampionId =
  | 'iron_golem'
  | 'raku_turtle'
  | 'engineer'
  | 'mole'
  | 'mimic'
  | 'taiga'
  | 'zombie_king'
  | 'desert_monk'
  | 'berserk'
  | 'martins'
  | 'ariana';

export type Team = 'blue' | 'red';
export type GameMode = 'lane_1v1' | 'training';
export type AbilitySlot = 'Q' | 'W' | 'E' | 'R';

export type ZombieWeapon = 'sword' | 'trident' | 'lance';
export type ArcaneEnchant = 'none' | 'sharpen' | 'flame' | 'frost' | 'repel';

export interface AbilityDef {
  slot: AbilitySlot | 'P';
  name: string;
  shortDesc: string;
  fullDesc: string;
  cooldowns: number[];
  costs: number[];
  range: number;
  castType: 'self' | 'direction' | 'target' | 'recast' | 'passive';
  color: string;
}

export interface ChampionDef {
  id: ChampionId;
  name: string;
  title: string;
  role: string;
  resourceName: string;
  resourceColor: string;
  accentColor: string;
  baseStats: {
    hp: number;
    hpPerLevel: number;
    resource: number;
    resourcePerLevel: number;
    hpRegen: number;
    resourceRegen: number;
    ad: number;
    adPerLevel: number;
    armor: number;
    armorPerLevel: number;
    moveSpeed: number;
    attackSpeed: number;
    attackSpeedPerLevel: number;
    attackRange: number;
  };
  passive: AbilityDef;
  abilities: Record<AbilitySlot, AbilityDef>;
}

export interface ShopItem {
  id: string;
  name: string;
  cost: number;
  category: 'ataque' | 'defesa' | 'botas';
  description: string;
  stats: {
    ad?: number;
    hp?: number;
    armor?: number;
    attackSpeed?: number;
    moveSpeed?: number;
    abilityHaste?: number;
  };
  color: string;
}

export interface WallObstacle {
  id: string;
  x: number;
  z: number;
  radius: number;
  height: number;
  shape: 'cylinder' | 'box';
  isTemporary?: boolean;
  ownerId?: string;
}

export interface BleedEffect {
  sourceId: string;
  remaining: number;
  tickTimer: number;
  damagePerTick: number;
  stacks: number;
  kind?: 'bleed' | 'burn';
}

export interface CombatEntity {
  id: string;
  kind:
    | 'champion'
    | 'minion'
    | 'turret'
    | 'nexus'
    | 'dummy'
    | 'eng_structure'
    | 'eng_robot'
    | 'eng_automaton';
  name: string;
  team: Team | 'neutral';
  x: number;
  y: number;
  z: number;
  facing: number;
  radius: number;
  hp: number;
  maxHp: number;
  shield: number;
  shieldTimer: number;
  armor: number;
  magicResist: number;
  ad: number;
  moveSpeed: number;
  attackRange: number;
  attackSpeed: number;
  attackCooldown: number;
  attackWindup: number;
  pendingAttackTargetId: string | null;
  alive: boolean;
  respawnTimer: number;

  // Airborne / Knockup state
  airborneTimer: number;
  airborneDuration: number;
  airbornePeakHeight: number;
  airborneOriginY: number;
  onLandShockwave?: {
    sourceId: string;
    team: Team;
    damage: number;
    radius: number;
  };

  // Hard CC states
  qKnockupImmunityTimer: number;
  stunTimer: number;
  rootTimer: number;
  suppressTimer: number;
  suppressedById: string | null;

  // Push / Grabbed states
  grabbedById: string | null;
  thrownVelX: number;
  thrownVelZ: number;
  thrownTimer: number;
  thrownSourceId: string | null;
  thrownFriendly: boolean;

  // Slow & Bleed/Burn
  slowTimer: number;
  slowAmount: number;
  bleeds: BleedEffect[];

  // Taiga hunt mark
  huntMarkTimer: number;

  // Ariana Drowsy / Sleep / MR Shred
  drowsyTimer: number;
  drowsySourceId: string | null;
  drowsyCastTag: string | null;
  sleepTimer: number;
  sleepImmunityTimer: number;
  mrShredTimer: number;
  mrShredAmount: number;

  mesh: THREE.Group;
  hitFlashTimer: number;
}

export interface ChampionUnit extends CombatEntity {
  kind: 'champion';
  championId: ChampionId;
  isPlayer: boolean;
  level: number;
  xp: number;
  xpToNext: number;
  gold: number;
  kills: number;
  deaths: number;
  cs: number;
  resource: number;
  maxResource: number;
  items: ShopItem[];
  abilityRanks: Record<AbilitySlot, number>;
  skillPoints: number;
  cooldowns: Record<AbilitySlot, number>;
  passiveCooldown: number;

  summonerCooldowns: { D: number; F: number };
  recallTimer: number;

  moveTarget: { x: number; z: number } | null;
  attackTargetId: string | null;
  attackMoveTarget: { x: number; z: number } | null;
  aiThinkTimer: number;

  // Iron Golem
  golemQTimer: number;
  golemQAnimTimer: number;
  golemQPeakFired: boolean;
  golemWTimer: number;
  golemWDir: { x: number; z: number };
  golemWHitIds: Set<string>;
  golemETimer: number;
  golemEAnimTimer: number;
  golemEPeakFired: boolean;
  golemEShieldPop: number;
  golemESteamTimer: number;
  golemArmorBuffTimer: number;
  golemArmorStacks: number;
  golemScrapDropCooldown: number;
  golemRAnimTimer: number;
  golemHitTimer: number;
  golemHitDuration: number;
  golemHitDirX: number;
  golemHitDirZ: number;
  golemAnimPriorityState?: 'action' | 'damage' | 'idle';

  // Raku (Zac - Tartaruga Ninja)
  rakuInShell: boolean;
  rakuShellTimer: number;
  rakuShellHp: number;
  rakuShellMaxHp: number;
  rakuShellTickTimer: number;
  rakuETimer: number;
  rakuETickTimer: number;
  rakuRidingR: boolean;
  rakuRProjectileId: string | null;
  rakuBackflipTimer: number;
  rakuAnimSlashTimer: number;
  rakuQCharges: number;
  rakuQRechargeTimer: number;

  // Engenheiro
  engMarkedTargetId: string | null;
  engMarkedTimer: number;
  engUnderAttackTimer: number;
  engFusionFirstId: string | null;

  // Toupeira
  moleSonarTimer: number;
  moleEStep: number; // 0..2
  moleEWindowTimer: number;
  moleRBurrowTimer: number;
  moleRGrabbedId: string | null;
  moleRCaptureTimer: number;
  moleTrailTimer: number;

  // Mímico
  mimicAssimilatedPassives: ChampionId[];
  mimicProximityProgress: Record<string, number>;
  mimicCopiedAbilities: Partial<Record<AbilitySlot, { sourceChampId: ChampionId; slot: AbilitySlot }>>;

  // Taiga
  taigaEssence: number; // 0..100
  taigaTigerForm: boolean;
  taigaQ2Window: number;
  taigaWShieldActive: boolean;
  taigaWStoredEnergy: number;
  taigaEDashTimer: number;
  taigaEDir: { x: number; z: number };
  taigaEHitIds: Set<string>;
  taigaEFireTimer: number;
  taigaRExecTargetId: string | null;
  taigaRExecTimer: number;
  taigaRExecHits: number;
  taigaRecentHitChamps: Map<string, number>;

  // Rei Zumbi
  zombieWeapon: ZombieWeapon;
  zombieEnchant: ArcaneEnchant;
  zombieEnchantTimer: number;
  zombieMountTimer: number;
  zombieUltTimer: number;
  zombieHordeMeshes: THREE.Group[];
  zombieWDashTimer: number;
  zombieWDir: { x: number; z: number };
  zombieWHitIds: Set<string>;

  // Monge do Deserto
  monkSandCharges: number; // 0..2
  monkSandRechargeTimer: number;

  // Berserk (Varkun)
  berserkFury: number; // 0..8
  berserkFuryTimer: number;
  berserkFuryGainCd: number;
  berserkQLeapTimer: number;
  berserkQStart: { x: number; z: number };
  berserkQEnd: { x: number; z: number };
  berserkGrabbedTargetId: string | null;
  berserkGrabWindowTimer: number;
  berserkRTargetId: string | null;
  berserkRChannelTimer: number;
  berserkRSlamTick: number;

  // Martins
  martinsCadence: number; // 0..5
  martinsCadenceTimer: number;
  martinsLastFinisher: number; // 0..2
  martinsQStep: number;
  martinsQWindowTimer: number;
  martinsWGuardTimer: number;
  martinsWBlocked: boolean;
  martinsWCounterWindow: number;
  martinsEBuffRange: boolean;
  martinsRSpinTimer: number;
  martinsRTickTimer: number;
  martinsREmpowered: boolean;

  // Ariana
  arianaButterflyId: string | null;
  arianaRZoneId: string | null;

  trainingHomePos?: { x: number; z: number };
  trainingRegenDelay?: number;
}

export interface MinionUnit extends CombatEntity {
  kind: 'minion';
  minionType: 'melee' | 'caster';
  waypoints: Array<{ x: number; z: number }>;
  waypointIndex: number;
  targetId: string | null;
}

export interface TurretUnit extends CombatEntity {
  kind: 'turret';
  tier: 1 | 2;
  originalTeam: Team;
  hijackOwnerId: string | null;
  hijackTimer: number;
  targetId: string | null;
  aggroChampId: string | null;
  aggroTimer: number;
  turretHead?: THREE.Object3D;
}

export interface NexusUnit extends CombatEntity {
  kind: 'nexus';
}

export interface DummyUnit extends CombatEntity {
  kind: 'dummy';
  regenDelayTimer: number;
  hitAnimTimer: number;
  critAnimTimer: number;
  lastHitDirX: number;
  lastHitDirZ: number;
  deathAnimTimer: number;
  deathDirX: number;
  deathDirZ: number;
  rebirthAnimTimer: number;
  wasAirborne: boolean;
  landBounceTimer: number;
}

export interface EngineerStructure extends CombatEntity {
  kind: 'eng_structure';
  structureType: 'factory' | 'turret_nest';
  ownerId: string;
  originalTeam: Team;
  hijackTimer: number;
  upgraded: boolean;
  spawnTimer: number;
  lifeRemaining: number;
}

export interface EngineerRobot extends CombatEntity {
  kind: 'eng_robot';
  robotMode: 'advance' | 'guard';
  robotRole: 'standard' | 'offensive' | 'defender' | 'support';
  ownerId: string;
  homeX: number;
  homeZ: number;
  supportHealTimer: number;
  lifeRemaining: number;
}

export interface EngineerAutomaton extends CombatEntity {
  kind: 'eng_automaton';
  ownerId: string;
  hasFactoryTrait: boolean;
  hasTurretTrait: boolean;
  spawnTimer: number;
  lifeRemaining: number;
}

export interface ScrapPiece {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  z: number;
  startX: number;
  startZ: number;
  targetX: number;
  targetZ: number;
  arcProgress: number;
  lifeRemaining: number;
  mesh: THREE.Group;
}

export interface StuckShuriken {
  id: string;
  ownerId: string;
  team: Team;
  attachedTargetId: string | null;
  x: number;
  y: number;
  z: number;
  wallNormalX: number;
  wallNormalZ: number;
  lifeRemaining: number;
  mesh: THREE.Group;
}

export interface SandZone {
  id: string;
  kind: 'thorn_patch' | 'sand_prison' | 'quicksand' | 'fire_trail' | 'dream_garden';
  ownerId: string;
  team: Team;
  x: number;
  z: number;
  radius: number;
  delayTimer: number;
  lifeRemaining: number;
  tickTimer: number;
  qChargedTimer: number; // for E Sand Prison + Q combo
  suppressTargetId: string | null;
  empowered?: boolean;
  mesh: THREE.Group;
}

export interface DreamDimensionZone {
  id: string;
  ownerId: string;
  team: Team;
  x: number;
  z: number;
  radius: number;
  lifeRemaining: number;
}

export interface SonarBlip {
  id: string;
  kind: 'enemy' | 'ally' | 'obstacle';
  x: number;
  z: number;
  radius: number;
  life: number;
  screenX: number;
  screenY: number;
}

export interface ScentMarker {
  id: string;
  kind: 'enemy' | 'ally';
  angle: number; // direction from Mole
  distance: number;
  screenX: number;
  screenY: number;
}

export interface Projectile {
  id: string;
  kind: 'auto' | 'turret' | 'raku_q' | 'raku_r' | 'zombie_trident' | 'ariana_e';
  ownerId: string;
  team: Team;
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirZ: number;
  targetDirX?: number;
  targetDirZ?: number;
  speed: number;
  distanceTraveled: number;
  maxDistance: number;
  radius: number;
  damage: number;
  targetId?: string;
  isRiderAttached?: boolean;
  boosted?: boolean;
  empowered?: boolean;
  recastsRemaining?: number;
  recastCount?: number;
  engVfxTheme?: 'eng_bolt' | 'eng_artillery' | 'eng_support' | 'eng_automaton';
  zombieEnchant?: ArcaneEnchant;
  sourceSlot?: AbilitySlot;
  hitIds: Set<string>;
  mesh: THREE.Object3D;
}

export interface FloatingEvent {
  id: string;
  x: number;
  y: number;
  z: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale?: number;
}

export interface UnitScreenBar {
  id: string;
  kind: CombatEntity['kind'];
  team: CombatEntity['team'];
  name: string;
  screenX: number;
  screenY: number;
  hp: number;
  maxHp: number;
  shield: number;
  resource?: number;
  maxResource?: number;
  resourceColor?: string;
  level?: number;
  inShell?: boolean;
  shellHp?: number;
  shellMaxHp?: number;
  shellTimer?: number;
  airborne?: boolean;
  stunned?: boolean;
  suppressed?: boolean;
  bleedStacks?: number;
  ccImmune?: boolean;
  markedCommand?: boolean;
  huntMarked?: boolean;
  drowsy?: boolean;
  sleeping?: boolean;
}

export interface MinimapEntity {
  id: string;
  kind: 'champion' | 'minion' | 'turret' | 'nexus' | 'shuriken' | 'scrap' | 'dummy' | 'structure';
  team: Team | 'neutral';
  x: number;
  z: number;
  isPlayer?: boolean;
}

export interface ActiveAbilityDisplay {
  slot: AbilitySlot;
  name: string;
  desc: string;
  color: string;
  cost: number;
  maxCooldown: number;
  range: number;
  aoeRadius?: number;
  isPassiveOnly?: boolean;
  recastLabel?: string;
  charges?: number;
  maxCharges?: number;
}

export interface TrainingOptions {
  combatChampionId: ChampionId | null;
  zeroCooldowns: boolean;
  spawnMinions: boolean;
  enemyLevel: number;
}

export type ProjectileKind =
  | 'auto'
  | 'turret'
  | 'raku_q'
  | 'raku_r'
  | 'zombie_trident'
  | 'ariana_e';

export interface DevAbilityTune {
  damageMult: number;
  cost?: number;
  cooldown?: number;
  range?: number;
  aoeRadius?: number;
}

export interface DevTransformOffset {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  scale: number;
}

export interface DevAttachmentItem {
  key: string;
  label: string;
  visible: boolean;
  transform: DevTransformOffset;
}

export interface DevHitLogEntry {
  id: string;
  time: number;
  targetName: string;
  raw: number;
  final: number;
  damageType: 'Físico' | 'Mágico';
  isAbility: boolean;
  isCrit: boolean;
}

export interface DevTelemetryState {
  dps: number;
  peakHit: number;
  totalDamage: number;
  hitCount: number;
  recentHits: DevHitLogEntry[];
}

export interface DevModelViewerState {
  studioCamera: boolean;
  targetUnit: 'player' | 'enemy';
  inspectedEnemyChampId?: ChampionId;
  turntable: boolean;
  orbitYaw: number;
  orbitPitch: number;
  orbitDistance: number;
  wireframe: boolean;
  showBones: boolean;
  showHitboxes: boolean;
  showAxes: boolean;
  forcedTaigaForm: 'auto' | 'human' | 'tiger';
  forcedRakuShell: 'auto' | 'normal' | 'shell';
  forcedZombieWeapon: 'auto' | ZombieWeapon;
  forcedZombieMount: 'auto' | 'mounted' | 'foot';
}

export interface DevAnimPreviewState {
  active: boolean;
  action: string;
  loop: boolean;
  speed: number;
  paused: boolean;
  progress: number;
  withVfx?: boolean;
}

export interface DevStudioState {
  paused: boolean;
  timeScale: number;
  godMode: boolean;
  projectileSpeedMult: number;
  projectileKindSpeeds: Record<ProjectileKind, number>;
  modelViewer: DevModelViewerState;
  animPreview: DevAnimPreviewState;
  abilityOverrides: Partial<Record<ChampionId, Partial<Record<AbilitySlot, Partial<DevAbilityTune>>>>>;
  attachments: DevAttachmentItem[];
  selectedAttachmentKey: string | null;
  showSocketProbe: boolean;
  telemetry: DevTelemetryState;
  dummyCount: number;
}

export interface HUDState {
  matchTime: number;
  gameOver: boolean;
  winner: Team | null;
  isTrainingMode: boolean;
  trainingOptions: TrainingOptions;
  devStudio?: DevStudioState;
  blueKills: number;
  redKills: number;
  cameraLocked: boolean;
  quickCast: boolean;
  aimingSlot: AbilitySlot | 'ATTACK_MOVE' | null;
  player: {
    championId: ChampionId;
    name: string;
    title: string;
    level: number;
    xp: number;
    xpToNext: number;
    hp: number;
    maxHp: number;
    shield: number;
    resource: number;
    maxResource: number;
    resourceName: string;
    resourceColor: string;
    ad: number;
    armor: number;
    moveSpeed: number;
    attackSpeed: number;
    gold: number;
    kills: number;
    deaths: number;
    cs: number;
    alive: boolean;
    respawnTimer: number;
    recallTimer: number;
    skillPoints: number;
    abilityRanks: Record<AbilitySlot, number>;
    cooldowns: Record<AbilitySlot, number>;
    activeAbilities: Record<AbilitySlot, ActiveAbilityDisplay>;
    passiveRange: number;
    passiveCooldown: number;
    assimilatedPassives: ChampionId[];
    summonerCooldowns: { D: number; F: number };
    items: ShopItem[];
    buffs: Array<{ label: string; remaining: number; color: string }>;
    hasStuckShuriken: boolean;
    rakuQCharges: number;
    ridingR: boolean;
    inShell: boolean;
    shellTimer: number;
    taigaEssence: number;
    taigaTigerForm: boolean;
    zombieWeapon: ZombieWeapon;
    zombieEnchant: ArcaneEnchant;
    monkSandCharges: number;
    berserkFury: number;
    martinsCadence: number;
    arianaButterflyRecasts: number;
    arianaDreamActive: boolean;
  };
  enemy: {
    championId: ChampionId;
    name: string;
    level: number;
    hp: number;
    maxHp: number;
    kills: number;
    deaths: number;
    cs: number;
    alive: boolean;
    respawnTimer: number;
    items: ShopItem[];
  } | null;
  screenBars: UnitScreenBar[];
  floatingTexts: Array<{
    id: string;
    screenX: number;
    screenY: number;
    text: string;
    color: string;
    opacity: number;
    scale: number;
  }>;
  moleBlindMode: boolean;
  arianaDreamDistorted: boolean;
  sonarBlips: SonarBlip[];
  scentMarkers: ScentMarker[];
  minimapEntities: MinimapEntity[];
  cameraTarget: { x: number; z: number };
  announcement: string | null;
}
