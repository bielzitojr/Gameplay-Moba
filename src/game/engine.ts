import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  AbilitySlot,
  ChampionId,
  ChampionUnit,
  CombatEntity,
  DummyUnit,
  EngineerAutomaton,
  EngineerRobot,
  EngineerStructure,
  FloatingEvent,
  GameMode,
  HUDState,
  MinionUnit,
  NexusUnit,
  Projectile,
  SandZone,
  ScentMarker,
  ScrapPiece,
  ShopItem,
  SonarBlip,
  StuckShuriken,
  Team,
  TurretUnit,
  UnitScreenBar,
} from './types';
import { CHAMPIONS, SHOP_ITEMS, XP_TABLE } from './champions';
import { createProceduralTextures, ProceduralTextures } from './textures';
import {
  createChampionModelById,
  createDummyModel,
  createMinionModel,
  createNexusModel,
  createScrapMesh,
  createShurikenMesh,
  createTurretModel,
} from './models';
import {
  animateChampionRig,
  applyChampionAutoAttackOnHit,
  applyPassiveAndKitOnDamageTaken,
  EngineKitContext,
  executeChampionAbility,
  getAimMetaForSlot,
  getEffectiveSlotSource,
  hasPassive,
  isChampionHardCC,
  onChampionDamageDealt,
  onChampionTakedown,
  resolveActiveAbilitiesHUD,
  runChampionCombatAI,
  updateChampionKitTick,
  updateEngineerUnitsAndZones,
} from './kits';
import { ArenaMap, buildMobaArena } from './map';
import { soundEngine } from './audio';

interface VisualVFX {
  mesh: THREE.Object3D;
  life: number;
  maxLife: number;
  update: (dt: number, progress: number) => void;
}

// Pre-allocated math helpers (zero GC inside render loop)
const _projVec = new THREE.Vector3();
const _rayOrigin = new THREE.Vector2();
const _groundHit = new THREE.Vector3();
const _groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

export class MobaGameEngine {
  private container: HTMLElement;
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private isSoftwareGl = false;
  private textures!: ProceduralTextures;
  private map!: ArenaMap;
  private keyLight!: THREE.DirectionalLight;

  private raycaster = new THREE.Raycaster();
  private frameId = 0;
  private disposed = false;
  private lastTime = performance.now();
  private accumulatorHUD = 0;

  // Game Entities
  private player!: ChampionUnit;
  private enemyChamp!: ChampionUnit;
  private minions: MinionUnit[] = [];
  private turrets: TurretUnit[] = [];
  private nexuses: NexusUnit[] = [];
  private dummies: DummyUnit[] = [];
  private engStructures: EngineerStructure[] = [];
  private engRobots: EngineerRobot[] = [];
  private engAutomatons: EngineerAutomaton[] = [];
  private sandZones: SandZone[] = [];
  private scraps: ScrapPiece[] = [];
  private stuckShurikens: StuckShuriken[] = [];
  private projectiles: Projectile[] = [];
  private sonarBlips: SonarBlip[] = [];
  private scentMarkers: ScentMarker[] = [];
  private vfxList: VisualVFX[] = [];
  private floatingEvents: FloatingEvent[] = [];

  // Ground Indicators (LoL Skillshot / Range Preview)
  private aimArrowGroup!: THREE.Group;
  private aimCircleMesh!: THREE.Mesh;
  private hoverTargetRing!: THREE.Mesh;

  // Match State
  private mode: GameMode;
  private matchTime = 0;
  private waveTimer = 4; // first minion wave spawns quickly
  private gameOver = false;
  private winner: Team | null = null;
  private blueKills = 0;
  private redKills = 0;
  private announcement: string | null = null;
  private announcementTimer = 0;
  private nextId = 1;

  // Camera & Input State
  private cameraLocked = true;
  private quickCast = true;
  private aimingSlot: AbilitySlot | 'ATTACK_MOVE' | null = null;
  private camTarget = new THREE.Vector3(-34, 0, 34);
  private camZoom = 1.0;
  private pointerScreen = { x: 0, y: 0, inside: false };
  private pointerWorld = { x: 0, z: 0 };
  private hoveredEnemyId: string | null = null;
  private keysDown = new Set<string>();
  private ctrlHeld = false;
  private middlePanning = false;

  private onHUDUpdate: (hud: HUDState) => void;

  // Bound event listeners
  private handleResizeBound: () => void;
  private handleMouseMoveBound: (e: MouseEvent) => void;
  private handleMouseDownBound: (e: MouseEvent) => void;
  private handleMouseUpBound: (e: MouseEvent) => void;
  private handleContextMenuBound: (e: MouseEvent) => void;
  private handleWheelBound: (e: WheelEvent) => void;
  private handleKeyDownBound: (e: KeyboardEvent) => void;
  private handleKeyUpBound: (e: KeyboardEvent) => void;
  private handleContextLostBound: (e: Event) => void;

  constructor(
    container: HTMLElement,
    playerChampionId: ChampionId,
    mode: GameMode,
    onHUDUpdate: (hud: HUDState) => void
  ) {
    this.container = container;
    this.mode = mode;
    this.onHUDUpdate = onHUDUpdate;

    this.handleResizeBound = this.onResize.bind(this);
    this.handleMouseMoveBound = this.onMouseMove.bind(this);
    this.handleMouseDownBound = this.onMouseDown.bind(this);
    this.handleMouseUpBound = this.onMouseUp.bind(this);
    this.handleContextMenuBound = (e: MouseEvent) => e.preventDefault();
    this.handleWheelBound = this.onWheel.bind(this);
    this.handleKeyDownBound = this.onKeyDown.bind(this);
    this.handleKeyUpBound = this.onKeyUp.bind(this);
    this.handleContextLostBound = (e: Event) => e.preventDefault();

    this.initThree();
    this.initEntities(playerChampionId);
    this.bindEvents();

    this.showAnnouncement(
      mode === 'training' ? 'Arena de Treino Iniciada!' : 'Bem-vindo à Arena! Tropas avançam em breve.'
    );
    this.startLoop();
  }

  private uid(prefix: string): string {
    return `${prefix}_${this.nextId++}`;
  }

  private initThree() {
    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b1219);
    this.scene.fog = new THREE.FogExp2(0x0b1219, 0.0082);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const aspect = Math.max(1, this.container.clientWidth) / Math.max(1, this.container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(44, aspect, 0.5, 220);

    // 3-Point Studio / Outdoor Lighting Rig
    const hemi = new THREE.HemisphereLight(0x8ecae6, 0x1e2b22, 0.72);
    this.scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight(0xfff1d6, 1.55);
    this.keyLight.position.set(22, 34, 18);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.width = 2048;
    this.keyLight.shadow.mapSize.height = 2048;
    this.keyLight.shadow.camera.near = 5;
    this.keyLight.shadow.camera.far = 95;
    const d = 28;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.45);
    rimLight.position.set(-25, 16, -25);
    this.scene.add(rimLight);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.map = buildMobaArena(this.scene, this.textures);

    // Aiming Indicator Meshes
    this.aimArrowGroup = new THREE.Group();
    const shaft = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 1),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.42, side: THREE.DoubleSide })
    );
    shaft.rotation.x = -Math.PI / 2;
    shaft.position.set(0, 0.07, 0.5);
    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(0.95, 1.4, 3),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.65 })
    );
    tip.rotation.x = Math.PI / 2;
    tip.scale.set(1, 1, 0.1);
    tip.position.set(0, 0.07, 1.0);
    this.aimArrowGroup.add(shaft, tip);
    this.aimArrowGroup.visible = false;
    this.scene.add(this.aimArrowGroup);

    this.aimCircleMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.0, 48),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.55 })
    );
    this.aimCircleMesh.rotation.x = -Math.PI / 2;
    this.aimCircleMesh.position.y = 0.06;
    this.aimCircleMesh.visible = false;
    this.scene.add(this.aimCircleMesh);

    this.hoverTargetRing = new THREE.Mesh(
      new THREE.RingGeometry(1.1, 1.32, 28),
      new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    this.hoverTargetRing.rotation.x = -Math.PI / 2;
    this.hoverTargetRing.position.y = 0.06;
    this.hoverTargetRing.visible = false;
    this.scene.add(this.hoverTargetRing);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  private initEntities(playerChampionId: ChampionId) {
    const rivalPool: ChampionId[] = (
      Object.keys(CHAMPIONS) as ChampionId[]
    ).filter((id) => id !== playerChampionId);
    const enemyChampionId: ChampionId = rivalPool[Math.floor(Math.random() * rivalPool.length)] ?? 'iron_golem';

    // Spawn Player (Blue) & Rival AI (Red)
    const pSpawn = this.mode === 'training' ? { x: -12, z: 12 } : this.map.blueSpawn;
    const eSpawn = this.mode === 'training' ? { x: 6, z: -6 } : this.map.redSpawn;

    this.player = this.createChampion(playerChampionId, 'blue', true, pSpawn.x, pSpawn.z);
    this.enemyChamp = this.createChampion(enemyChampionId, 'red', false, eSpawn.x, eSpawn.z);
    this.camTarget.set(this.player.x, 0, this.player.z);

    // Turrets & Nexuses
    for (const t of this.map.blueTurrets) {
      this.turrets.push(this.createTurret('blue', t.x, t.z, t.tier));
    }
    for (const t of this.map.redTurrets) {
      this.turrets.push(this.createTurret('red', t.x, t.z, t.tier));
    }
    this.nexuses.push(
      this.createNexus('blue', this.map.blueNexusPos.x, this.map.blueNexusPos.z),
      this.createNexus('red', this.map.redNexusPos.x, this.map.redNexusPos.z)
    );

    if (this.mode === 'training') {
      // Modo Treino: todas as habilidades habilitadas e no nível máximo!
      for (const champ of [this.player, this.enemyChamp]) {
        champ.level = 12;
        champ.xp = 0;
        champ.xpToNext = XP_TABLE[11];
        champ.abilityRanks = { Q: 5, W: 5, E: 5, R: 3 };
        champ.skillPoints = 0;
        this.recalculateStats(champ);
        champ.hp = champ.maxHp;
        champ.resource = champ.maxResource;
      }
      this.player.gold = 3500;
      this.createTrainingDummy(-4, -3);
      this.createTrainingDummy(3, 4);
    }
  }

  private createChampion(
    championId: ChampionId,
    team: Team,
    isPlayer: boolean,
    x: number,
    z: number
  ): ChampionUnit {
    const def = CHAMPIONS[championId];
    const mesh = createChampionModelById(championId, team, this.textures);
    mesh.position.set(x, 0, z);
    this.scene.add(mesh);

    const champ: ChampionUnit = {
      id: this.uid('champ'),
      kind: 'champion',
      championId,
      isPlayer,
      name: def.name,
      team,
      x,
      y: 0,
      z,
      facing: team === 'blue' ? Math.PI * 0.75 : -Math.PI * 0.25,
      radius: championId === 'iron_golem' || championId === 'berserk' ? 1.18 : 0.95,
      hp: def.baseStats.hp,
      maxHp: def.baseStats.hp,
      shield: 0,
      shieldTimer: 0,
      armor: def.baseStats.armor,
      ad: def.baseStats.ad,
      moveSpeed: def.baseStats.moveSpeed,
      attackRange: def.baseStats.attackRange,
      attackSpeed: def.baseStats.attackSpeed,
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

      level: 1,
      xp: 0,
      xpToNext: XP_TABLE[1],
      gold: 500,
      kills: 0,
      deaths: 0,
      cs: 0,
      resource: def.baseStats.resource,
      maxResource: def.baseStats.resource,
      items: [],
      abilityRanks: { Q: 1, W: 0, E: 0, R: 0 },
      skillPoints: 0,
      cooldowns: { Q: 0, W: 0, E: 0, R: 0 },
      passiveCooldown: 0,
      summonerCooldowns: { D: 0, F: 0 },
      recallTimer: 0,
      moveTarget: null,
      attackTargetId: null,
      attackMoveTarget: null,
      aiThinkTimer: 0.4,

      golemQTimer: 0,
      golemWTimer: 0,
      golemWDir: { x: 0, z: 0 },
      golemWHitIds: new Set(),
      golemETimer: 0,
      golemESteamTimer: 0,
      golemArmorBuffTimer: 0,
      golemArmorStacks: 0,
      golemScrapDropCooldown: 0,
      golemRAnimTimer: 0,

      rakuInShell: false,
      rakuShellTimer: 0,
      rakuShellHp: 0,
      rakuShellMaxHp: 0,
      rakuShellTickTimer: 0,
      rakuETimer: 0,
      rakuETickTimer: 0,
      rakuRidingR: false,
      rakuRProjectileId: null,
      rakuBackflipTimer: 0,
      rakuAnimSlashTimer: 0,

      engMarkedTargetId: null,
      engMarkedTimer: 0,
      engUnderAttackTimer: 0,
      engFusionFirstId: null,

      moleSonarTimer: 0,
      moleEStep: 0,
      moleEWindowTimer: 0,
      moleRBurrowTimer: 0,
      moleRGrabbedId: null,
      moleRCaptureTimer: 0,
      moleTrailTimer: 0,

      mimicAssimilatedPassives: [],
      mimicProximityProgress: {},
      mimicCopiedAbilities: {},

      taigaEssence: 0,
      taigaTigerForm: false,
      taigaQ2Window: 0,
      taigaWShieldActive: false,
      taigaWStoredEnergy: 0,
      taigaEDashTimer: 0,
      taigaEDir: { x: 0, z: 0 },
      taigaEHitIds: new Set(),
      taigaEFireTimer: 0,
      taigaRExecTargetId: null,
      taigaRExecTimer: 0,
      taigaRExecHits: 0,
      taigaRecentHitChamps: new Map(),

      zombieWeapon: 'sword',
      zombieEnchant: 'none',
      zombieEnchantTimer: 0,
      zombieMountTimer: 0,
      zombieUltTimer: 0,
      zombieHordeMeshes: [],
      zombieWDashTimer: 0,
      zombieWDir: { x: 0, z: 0 },
      zombieWHitIds: new Set(),

      monkSandCharges: 2,
      monkSandRechargeTimer: 0,

      berserkFury: 0,
      berserkFuryTimer: 0,
      berserkFuryGainCd: 0,
      berserkQLeapTimer: 0,
      berserkQStart: { x: 0, z: 0 },
      berserkQEnd: { x: 0, z: 0 },
      berserkGrabbedTargetId: null,
      berserkGrabWindowTimer: 0,
      berserkRTargetId: null,
      berserkRChannelTimer: 0,
      berserkRSlamTick: 0,

      martinsCadence: 0,
      martinsCadenceTimer: 0,
      martinsLastFinisher: 0,
      martinsQStep: 0,
      martinsQWindowTimer: 0,
      martinsWGuardTimer: 0,
      martinsWBlocked: false,
      martinsWCounterWindow: 0,
      martinsEBuffRange: false,
      martinsRSpinTimer: 0,
      martinsRTickTimer: 0,
      martinsREmpowered: false,
    };
    this.recalculateStats(champ);
    champ.hp = champ.maxHp;
    champ.resource = champ.maxResource;
    return champ;
  }

  private createTurret(team: Team, x: number, z: number, tier: 1 | 2): TurretUnit {
    const { group, head } = createTurretModel(team, this.textures);
    group.position.set(x, 0, z);
    this.scene.add(group);
    return {
      id: this.uid('turret'),
      kind: 'turret',
      name: `Torre ${team === 'blue' ? 'Aliada' : 'Inimiga'} T${tier}`,
      team,
      originalTeam: team,
      hijackOwnerId: null,
      hijackTimer: 0,
      tier,
      x,
      y: 0,
      z,
      facing: 0,
      radius: 1.85,
      hp: tier === 1 ? 1850 : 2250,
      maxHp: tier === 1 ? 1850 : 2250,
      shield: 0,
      shieldTimer: 0,
      armor: 35,
      ad: 135,
      moveSpeed: 0,
      attackRange: 9.0,
      attackSpeed: 0.85,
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
      mesh: group,
      turretHead: head,
      hitFlashTimer: 0,
      targetId: null,
      aggroChampId: null,
      aggroTimer: 0,
    };
  }

  private createNexus(team: Team, x: number, z: number): NexusUnit {
    const group = createNexusModel(team, this.textures);
    group.position.set(x, 0, z);
    this.scene.add(group);
    return {
      id: this.uid('nexus'),
      kind: 'nexus',
      name: team === 'blue' ? 'Nexus Aliado' : 'Nexus Inimigo',
      team,
      x,
      y: 0,
      z,
      facing: 0,
      radius: 2.7,
      hp: 3000,
      maxHp: 3000,
      shield: 0,
      shieldTimer: 0,
      armor: 20,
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
      mesh: group,
      hitFlashTimer: 0,
    };
  }

  private createTrainingDummy(x: number, z: number) {
    const group = createDummyModel(this.textures);
    group.position.set(x, 0, z);
    this.scene.add(group);
    const dummy: DummyUnit = {
      id: this.uid('dummy'),
      kind: 'dummy',
      name: 'Boneco de Treino',
      team: 'red',
      x,
      y: 0,
      z,
      facing: 0,
      radius: 0.85,
      hp: 2500,
      maxHp: 2500,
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
      mesh: group,
      hitFlashTimer: 0,
      regenDelayTimer: 0,
    };
    this.dummies.push(dummy);
  }

  private spawnMinionWave() {
    const spawnTeamWave = (team: Team) => {
      const wps = team === 'blue' ? this.map.laneWaypointsBlueToRed : this.map.laneWaypointsRedToBlue;
      const start = team === 'blue' ? { x: -30, z: 30 } : { x: 30, z: -30 };
      const types: Array<'melee' | 'caster'> = ['melee', 'melee', 'caster', 'caster'];
      types.forEach((mType, idx) => {
        const angle = (idx - 1.5) * 0.45;
        const ox = start.x + Math.cos(angle) * 1.4;
        const oz = start.z + Math.sin(angle) * 1.4;
        const mesh = createMinionModel(team, mType, this.textures);
        mesh.position.set(ox, 0, oz);
        this.scene.add(mesh);

        this.minions.push({
          id: this.uid('minion'),
          kind: 'minion',
          minionType: mType,
          name: mType === 'melee' ? 'Tropa Guerreira' : 'Tropa Maga',
          team,
          x: ox,
          y: 0,
          z: oz,
          facing: team === 'blue' ? Math.PI * 0.75 : -Math.PI * 0.25,
          radius: 0.65,
          hp: mType === 'melee' ? 310 : 210,
          maxHp: mType === 'melee' ? 310 : 210,
          shield: 0,
          shieldTimer: 0,
          armor: mType === 'melee' ? 8 : 2,
          ad: mType === 'melee' ? 18 : 26,
          moveSpeed: 4.3,
          attackRange: mType === 'melee' ? 1.8 : 5.4,
          attackSpeed: 0.9,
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
          waypoints: wps,
          waypointIndex: 0,
          targetId: null,
        });
      });
    };

    spawnTeamWave('blue');
    spawnTeamWave('red');
  }

  private recalculateStats(champ: ChampionUnit) {
    const def = CHAMPIONS[champ.championId];
    const lvl = champ.level - 1;
    let bonusHp = 0;
    let bonusAd = 0;
    let bonusArmor = 0;
    let bonusMs = 0;
    let bonusAs = 0;

    for (const item of champ.items) {
      bonusHp += item.stats.hp ?? 0;
      bonusAd += item.stats.ad ?? 0;
      bonusArmor += item.stats.armor ?? 0;
      bonusMs += item.stats.moveSpeed ?? 0;
      bonusAs += item.stats.attackSpeed ?? 0;
    }

    // Iron Golem passive scrap armor stacks (+15 per stack)
    if (hasPassive(champ, 'iron_golem') && champ.golemArmorBuffTimer > 0) {
      bonusArmor += champ.golemArmorStacks * 15;
    }

    const oldMaxHp = champ.maxHp;
    let maxHpVal = def.baseStats.hp + def.baseStats.hpPerLevel * lvl + bonusHp;
    if (champ.zombieUltTimer > 0) maxHpVal *= 2;
    champ.maxHp = Math.round(maxHpVal);
    if (champ.maxHp > oldMaxHp) {
      champ.hp = Math.min(champ.maxHp, champ.hp + (champ.maxHp - oldMaxHp));
    }
    champ.maxResource = Math.round(def.baseStats.resource + def.baseStats.resourcePerLevel * lvl);

    let baseAd = def.baseStats.ad + def.baseStats.adPerLevel * lvl + bonusAd;
    if (champ.zombieEnchantTimer > 0 && champ.zombieEnchant === 'sharpen') baseAd *= 1.25;
    if (champ.zombieUltTimer > 0) baseAd *= 2;
    if (hasPassive(champ, 'berserk') && champ.berserkFury > 0) {
      baseAd *= 1 + champ.berserkFury * 0.02;
    }
    champ.ad = Math.round(baseAd);
    champ.armor = Math.round(def.baseStats.armor + def.baseStats.armorPerLevel * lvl + bonusArmor);

    let msMult = 1;
    if (champ.golemETimer > 0) msMult += 0.35;
    if (champ.rakuETimer > 0) msMult -= 0.30;
    if (champ.moleRBurrowTimer > 0) msMult += 0.45;
    if (champ.taigaTigerForm) msMult += 0.12;
    if (champ.zombieMountTimer > 0) msMult += 0.48;
    if (champ.martinsWGuardTimer > 0) msMult -= 0.25;
    if (champ.slowTimer > 0) msMult -= champ.slowAmount;
    champ.moveSpeed = Math.max(2.2, (def.baseStats.moveSpeed + bonusMs) * msMult);

    let asBonus = bonusAs + def.baseStats.attackSpeedPerLevel * lvl;
    if (champ.golemETimer > 0) asBonus += 0.55;
    if (champ.zombieMountTimer > 0) asBonus += 0.6;
    if (hasPassive(champ, 'martins')) asBonus += champ.martinsCadence * 0.06;
    champ.attackSpeed = def.baseStats.attackSpeed * (1 + asBonus);

    // Dynamic attack range (Rei Zumbi weapons & Martins E buff)
    let range = def.baseStats.attackRange;
    if (champ.championId === 'zombie_king') {
      range = champ.zombieWeapon === 'trident' ? 5.8 : champ.zombieWeapon === 'lance' ? 3.35 : 2.35;
    }
    if (champ.martinsEBuffRange) range += 1.8;
    champ.attackRange = range;
  }

  private getAbilityHaste(champ: ChampionUnit): number {
    return champ.items.reduce((acc, it) => acc + (it.stats.abilityHaste ?? 0), 0);
  }

  private grantXP(champ: ChampionUnit, amount: number) {
    if (champ.level >= 12) return;
    champ.xp += amount;
    while (champ.level < 12 && champ.xp >= champ.xpToNext) {
      champ.xp -= champ.xpToNext;
      champ.level++;
      champ.skillPoints++;
      champ.xpToNext = XP_TABLE[champ.level] ?? 3500;
      this.recalculateStats(champ);
      champ.hp = Math.min(champ.maxHp, champ.hp + 95);
      if (champ.isPlayer) {
        soundEngine.playLevelUp();
        this.spawnFloatingText(champ.x, 2.8, champ.z, `NÍVEL ${champ.level}!`, '#fbbf24', 1.25);
      }
      this.spawnRingVFX(champ.x, champ.z, 2.6, 0xfbbf24, 0.55);
      // AI auto-spends skill points
      if (!champ.isPlayer) {
        this.aiSpendSkillPoints(champ);
      }
    }
  }

  private aiSpendSkillPoints(champ: ChampionUnit) {
    while (champ.skillPoints > 0) {
      if (champ.level >= 6 && champ.abilityRanks.R < 3 && (champ.level === 6 || champ.level === 11)) {
        champ.abilityRanks.R++;
      } else {
        const order: AbilitySlot[] = ['Q', 'W', 'E'];
        const pick = order.find((s) => champ.abilityRanks[s] < 5);
        if (pick) champ.abilityRanks[pick]++;
        else break;
      }
      champ.skillPoints--;
    }
  }

  // ==================== PUBLIC CONTROLS FOR REACT HUD ====================

  public levelUpAbility(slot: AbilitySlot) {
    const c = this.player;
    if (c.skillPoints <= 0) return;
    const maxRank = slot === 'R' ? 3 : 5;
    if (c.abilityRanks[slot] >= maxRank) return;
    if (slot === 'R' && c.level < 6) return;
    c.abilityRanks[slot]++;
    c.skillPoints--;
    soundEngine.playGoldChime();
  }

  public buyShopItem(item: ShopItem): boolean {
    const c = this.player;
    if (c.items.length >= 6) return false;
    if (c.gold < item.cost) return false;
    c.gold -= item.cost;
    c.items.push(item);
    this.recalculateStats(c);
    soundEngine.playGoldChime();
    this.spawnFloatingText(c.x, 2.5, c.z, item.name, '#fbbf24', 1.0);
    return true;
  }

  public toggleCameraLock() {
    this.cameraLocked = !this.cameraLocked;
  }

  public toggleQuickCast() {
    this.quickCast = !this.quickCast;
    this.aimingSlot = null;
  }

  public panCameraTo(x: number, z: number) {
    this.cameraLocked = false;
    this.camTarget.x = THREE.MathUtils.clamp(x, -45, 45);
    this.camTarget.z = THREE.MathUtils.clamp(z, -45, 45);
  }

  public triggerAbilityFromUI(slot: AbilitySlot) {
    soundEngine.unlock();
    this.handleAbilityKey(slot);
  }

  public triggerSummonerFromUI(key: 'D' | 'F') {
    soundEngine.unlock();
    this.castSummonerSpell(key);
  }

  public triggerRecallFromUI() {
    soundEngine.unlock();
    this.startRecall(this.player);
  }

  // ==================== INPUT HANDLERS ====================

  private bindEvents() {
    const dom = this.renderer.domElement;
    window.addEventListener('resize', this.handleResizeBound);
    dom.addEventListener('mousemove', this.handleMouseMoveBound);
    dom.addEventListener('mousedown', this.handleMouseDownBound);
    window.addEventListener('mouseup', this.handleMouseUpBound);
    dom.addEventListener('contextmenu', this.handleContextMenuBound);
    dom.addEventListener('wheel', this.handleWheelBound, { passive: false });
    window.addEventListener('keydown', this.handleKeyDownBound);
    window.addEventListener('keyup', this.handleKeyUpBound);
    dom.addEventListener('webglcontextlost', this.handleContextLostBound);
  }

  private onResize() {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private updatePointerCoords(clientX: number, clientY: number) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerScreen.x = clientX - rect.left;
    this.pointerScreen.y = clientY - rect.top;
    this.pointerScreen.inside =
      this.pointerScreen.x >= 0 &&
      this.pointerScreen.y >= 0 &&
      this.pointerScreen.x <= rect.width &&
      this.pointerScreen.y <= rect.height;

    _rayOrigin.x = (this.pointerScreen.x / rect.width) * 2 - 1;
    _rayOrigin.y = -(this.pointerScreen.y / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(_rayOrigin, this.camera);
    if (this.raycaster.ray.intersectPlane(_groundPlane, _groundHit)) {
      this.pointerWorld.x = _groundHit.x;
      this.pointerWorld.z = _groundHit.z;
    }

    // Find hovered enemy unit under cursor by proximity to ray/ground point
    const enemy = this.findEnemyUnderCursor(this.pointerWorld.x, this.pointerWorld.z);
    this.hoveredEnemyId = enemy ? enemy.id : null;
  }

  private findEnemyUnderCursor(wx: number, wz: number): CombatEntity | null {
    let best: CombatEntity | null = null;
    let bestDist = Infinity;
    for (const e of this.getEnemiesOf('blue')) {
      const hitRadius = e.radius + 0.75;
      const dist = Math.hypot(e.x - wx, e.z - wz);
      if (dist <= hitRadius && dist < bestDist) {
        best = e;
        bestDist = dist;
      }
    }
    return best;
  }

  private onMouseMove(e: MouseEvent) {
    if (this.middlePanning) {
      this.cameraLocked = false;
      this.camTarget.x = THREE.MathUtils.clamp(this.camTarget.x - e.movementX * 0.055, -45, 45);
      this.camTarget.z = THREE.MathUtils.clamp(this.camTarget.z - e.movementY * 0.055, -45, 45);
    }
    this.updatePointerCoords(e.clientX, e.clientY);
  }

  private onMouseDown(e: MouseEvent) {
    soundEngine.unlock();
    this.updatePointerCoords(e.clientX, e.clientY);

    if (e.button === 1) {
      e.preventDefault();
      this.middlePanning = true;
      return;
    }

    if (this.gameOver) return;

    // Right Click: Classic LoL Move or Auto-Attack Enemy!
    if (e.button === 2) {
      if (this.aimingSlot) {
        this.aimingSlot = null;
        return;
      }
      if (
        !this.player.alive ||
        this.player.rakuInShell ||
        this.player.rakuRidingR ||
        isChampionHardCC(this.player) ||
        this.player.berserkRChannelTimer > 0
      ) {
        return;
      }

      const enemy = this.findEnemyUnderCursor(this.pointerWorld.x, this.pointerWorld.z);
      if (enemy) {
        this.player.attackTargetId = enemy.id;
        this.player.moveTarget = null;
        this.player.attackMoveTarget = null;
        this.player.recallTimer = 0;
        this.spawnClickMarker(enemy.x, enemy.z, 0xef4444);
      } else {
        const clamped = this.clampToWalkable(this.pointerWorld.x, this.pointerWorld.z, this.player.radius);
        this.player.moveTarget = clamped;
        this.player.attackTargetId = null;
        this.player.attackMoveTarget = null;
        this.player.recallTimer = 0;
        this.spawnClickMarker(clamped.x, clamped.z, 0x2dd4bf);
      }
      return;
    }

    // Left Click: Confirm Normal-Cast Ability or Attack-Move
    if (e.button === 0 && this.aimingSlot) {
      if (this.aimingSlot === 'ATTACK_MOVE') {
        const enemy = this.findEnemyUnderCursor(this.pointerWorld.x, this.pointerWorld.z);
        if (enemy) {
          this.player.attackTargetId = enemy.id;
          this.player.moveTarget = null;
          this.player.attackMoveTarget = null;
          this.spawnClickMarker(enemy.x, enemy.z, 0xf97316);
        } else {
          const clamped = this.clampToWalkable(this.pointerWorld.x, this.pointerWorld.z, this.player.radius);
          this.player.attackMoveTarget = clamped;
          this.player.moveTarget = clamped;
          this.player.attackTargetId = null;
          this.spawnClickMarker(clamped.x, clamped.z, 0xf97316);
        }
      } else {
        this.executeAbility(this.player, this.aimingSlot, this.pointerWorld.x, this.pointerWorld.z, this.hoveredEnemyId);
      }
      this.aimingSlot = null;
    }
  }

  private onMouseUp(e: MouseEvent) {
    if (e.button === 1) {
      this.middlePanning = false;
    }
  }

  private onWheel(e: WheelEvent) {
    e.preventDefault();
    this.camZoom = THREE.MathUtils.clamp(this.camZoom + Math.sign(e.deltaY) * 0.08, 0.65, 1.45);
  }

  private onKeyDown(e: KeyboardEvent) {
    soundEngine.unlock();
    const code = e.code;
    this.keysDown.add(code);
    if (e.ctrlKey || code === 'ControlLeft' || code === 'ControlRight') {
      this.ctrlHeld = true;
    }

    if (this.gameOver) return;

    const slotMap: Record<string, AbilitySlot> = {
      KeyQ: 'Q',
      KeyW: 'W',
      KeyE: 'E',
      KeyR: 'R',
    };

    if (slotMap[code]) {
      const slot = slotMap[code];
      if (e.ctrlKey) {
        e.preventDefault();
        this.levelUpAbility(slot);
      } else {
        this.handleAbilityKey(slot);
      }
      return;
    }

    if (code === 'KeyA') {
      this.aimingSlot = 'ATTACK_MOVE';
    } else if (code === 'KeyS') {
      this.player.moveTarget = null;
      this.player.attackTargetId = null;
      this.player.attackMoveTarget = null;
      this.player.pendingAttackTargetId = null;
      this.player.recallTimer = 0;
      this.aimingSlot = null;
    } else if (code === 'KeyD') {
      this.castSummonerSpell('D');
    } else if (code === 'KeyF') {
      this.castSummonerSpell('F');
    } else if (code === 'KeyB') {
      this.startRecall(this.player);
    } else if (code === 'KeyY') {
      this.toggleCameraLock();
    } else if (code === 'Escape') {
      this.aimingSlot = null;
    }
  }

  private onKeyUp(e: KeyboardEvent) {
    this.keysDown.delete(e.code);
    if (!e.ctrlKey) this.ctrlHeld = false;
  }

  private getKitContext(): EngineKitContext {
    return {
      scene: this.scene,
      map: this.map,
      textures: this.textures,
      matchTime: this.matchTime,
      pointerWorld: this.pointerWorld,
      player: this.player,
      enemyChamp: this.enemyChamp,
      turrets: this.turrets,
      engStructures: this.engStructures,
      engRobots: this.engRobots,
      engAutomatons: this.engAutomatons,
      sandZones: this.sandZones,
      projectiles: this.projectiles,
      sonarBlips: this.sonarBlips,
      scentMarkers: this.scentMarkers,
      uid: (p) => this.uid(p),
      getAbilityHaste: (c) => this.getAbilityHaste(c),
      recalculateStats: (c) => this.recalculateStats(c),
      applyDamage: (t, raw, a, pos, isAb) => this.applyDamage(t, raw, a, pos, isAb),
      applyBleed: (t, s, dmg, kind) => this.applyBleed(t, s, dmg, kind),
      launchAirborne: (t, d, h, sw) => this.launchAirborne(t, d, h, sw),
      spawnRingVFX: (x, z, r, col, dur) => this.spawnRingVFX(x, z, r, col, dur),
      spawnSteamPuff: (x, z, f) => this.spawnSteamPuff(x, z, f),
      spawnFloatingText: (x, y, z, txt, col, sc) => this.spawnFloatingText(x, y, z, txt, col, sc),
      spawnAutoProjectile: (s, t, col, isT) => this.spawnAutoProjectile(s, t, col, isT),
      getEnemiesOf: (team) => this.getEnemiesOf(team),
      getAlliesOf: (team) => this.getAlliesOf(team),
      findEntityById: (id) => this.findEntityById(id),
      clampToWalkable: (x, z, r) => this.clampToWalkable(x, z, r),
      moveEntityToward: (e, tx, tz, dt) => this.moveEntityToward(e, tx, tz, dt),
      updateCommonEntityState: (e, dt) => this.updateCommonEntityState(e, dt),
      getActiveShurikenFor: (id) => this.getActiveShurikenFor(id),
      clearStuckShurikensFor: (id) => this.clearStuckShurikensFor(id),
      recastRakuR: (c) => this.recastRakuR(c),
      worldToScreen: (x, y, z) => this.worldToScreen(x, y, z),
    };
  }

  private handleAbilityKey(slot: AbilitySlot) {
    const c = this.player;
    if (!c.alive || c.rakuInShell || isChampionHardCC(c)) return;

    const { sourceChampId, sourceSlot } = getEffectiveSlotSource(c, slot);
    // Allow active recasts immediately!
    if (
      (sourceChampId === 'raku_turtle' && sourceSlot === 'R' && c.rakuRidingR) ||
      (sourceChampId === 'taiga' && !c.taigaTigerForm && sourceSlot === 'Q' && c.taigaQ2Window > 0) ||
      (sourceChampId === 'taiga' && !c.taigaTigerForm && sourceSlot === 'W' && c.taigaWShieldActive) ||
      (sourceChampId === 'mole' && sourceSlot === 'E' && c.moleEWindowTimer > 0) ||
      (sourceChampId === 'berserk' && sourceSlot === 'W' && c.berserkGrabbedTargetId) ||
      (sourceChampId === 'martins' && sourceSlot === 'Q' && c.martinsQWindowTimer > 0) ||
      (sourceChampId === 'martins' && sourceSlot === 'W' && c.martinsWCounterWindow > 0)
    ) {
      this.executeAbility(c, slot, this.pointerWorld.x, this.pointerWorld.z, this.hoveredEnemyId);
      this.aimingSlot = null;
      return;
    }

    const rank = c.abilityRanks[slot];
    if (rank <= 0 || c.cooldowns[slot] > 0) return;

    if (sourceChampId === 'mole' && sourceSlot === 'W') {
      this.spawnFloatingText(c.x, 2.3, c.z, 'Habilidade Passiva!', '#f59e0b', 0.9);
      return;
    }

    const aimMeta = getAimMetaForSlot(c, slot);
    if (this.quickCast || aimMeta.castType === 'self') {
      this.executeAbility(c, slot, this.pointerWorld.x, this.pointerWorld.z, this.hoveredEnemyId);
      this.aimingSlot = null;
    } else {
      this.aimingSlot = slot;
    }
  }

  private castSummonerSpell(key: 'D' | 'F') {
    const c = this.player;
    if (!c.alive || c.rakuInShell) return;
    if (c.summonerCooldowns[key] > 0) return;

    if (key === 'D') {
      c.summonerCooldowns.D = 55;
      const healAmt = 140 + c.level * 18;
      c.hp = Math.min(c.maxHp, c.hp + healAmt);
      this.spawnRingVFX(c.x, c.z, 2.5, 0x22c55e, 0.5);
      this.spawnFloatingText(c.x, 2.5, c.z, `+${Math.round(healAmt)}`, '#22c55e', 1.15);
      soundEngine.playScrapPickup();
    } else {
      const dx = this.pointerWorld.x - c.x;
      const dz = this.pointerWorld.z - c.z;
      const dist = Math.hypot(dx, dz);
      const maxFlash = 5.6;
      const nx = dist > 0.05 ? dx / dist : Math.sin(c.facing);
      const nz = dist > 0.05 ? dz / dist : Math.cos(c.facing);
      const step = Math.min(maxFlash, Math.max(2.5, dist));
      this.spawnRingVFX(c.x, c.z, 1.4, 0xfbbf24, 0.35);
      const dest = this.clampToWalkable(c.x + nx * step, c.z + nz * step, c.radius);
      c.x = dest.x;
      c.z = dest.z;
      c.facing = Math.atan2(nx, nz);
      c.moveTarget = null;
      c.summonerCooldowns.F = 85;
      this.spawnRingVFX(c.x, c.z, 1.8, 0xfbbf24, 0.45);
      soundEngine.playTeleportSlash();
    }
  }

  private startRecall(c: ChampionUnit) {
    if (!c.alive || c.rakuInShell || c.rakuRidingR) return;
    c.moveTarget = null;
    c.attackTargetId = null;
    c.recallTimer = 4.5;
    this.spawnRingVFX(c.x, c.z, 1.8, 0x38bdf8, 0.7);
  }

  // ==================== ABILITY EXECUTION ====================

  private executeAbility(
    c: ChampionUnit,
    slot: AbilitySlot,
    targetX: number,
    targetZ: number,
    targetEntityId: string | null
  ) {
    executeChampionAbility(this.getKitContext(), c, slot, targetX, targetZ, targetEntityId);
  }

  private recastRakuR(c: ChampionUnit) {
    const proj = this.projectiles.find((p) => p.id === c.rakuRProjectileId);
    c.rakuRidingR = false;
    c.rakuRProjectileId = null;
    c.rakuBackflipTimer = 0.45;
    c.y = 0;

    // Raku backflips backwards off the shuriken!
    const dirX = proj ? proj.dirX : Math.sin(c.facing);
    const dirZ = proj ? proj.dirZ : Math.cos(c.facing);
    const backPos = this.clampToWalkable(c.x - dirX * 3.8, c.z - dirZ * 3.8, c.radius);
    c.x = backPos.x;
    c.z = backPos.z;
    this.spawnRingVFX(c.x, c.z, 1.8, 0x2dd4bf, 0.4);

    if (proj) {
      proj.isRiderAttached = false;
      proj.boosted = true;
      proj.speed = 29;
      proj.maxDistance += 9.5;
      proj.damage *= 1.15;
      this.spawnRingVFX(proj.x, proj.z, 2.5, 0xf43f5e, 0.45);
      this.spawnFloatingText(proj.x, 2.2, proj.z, 'Impulso Mortal!', '#f43f5e', 1.1);
    }
    soundEngine.playShurikenThrow();
  }

  // ==================== COMBAT & PASSIVES ====================

  private applyBleed(
    target: CombatEntity,
    source: ChampionUnit,
    basePerTick: number,
    kind: 'bleed' | 'burn' = 'bleed'
  ) {
    const rRank = source.abilityRanks.R;
    const bonusMult = kind === 'bleed' && rRank === 1 ? 1.35 : kind === 'bleed' && rRank === 2 ? 1.55 : kind === 'bleed' && rRank === 3 ? 1.75 : 1.0;
    const dmg = basePerTick * bonusMult;

    const existing = target.bleeds.find((b) => b.sourceId === source.id && (b.kind ?? 'bleed') === kind);
    if (existing) {
      existing.remaining = 3.0;
      existing.stacks = Math.min(3, existing.stacks + 1);
      existing.damagePerTick = Math.max(existing.damagePerTick, dmg);
    } else {
      target.bleeds.push({
        sourceId: source.id,
        remaining: 3.0,
        tickTimer: 0.75,
        damagePerTick: dmg,
        stacks: 1,
        kind,
      });
    }
  }

  private launchAirborne(
    target: CombatEntity,
    duration: number,
    peakHeight: number,
    onLandShockwave?: CombatEntity['onLandShockwave']
  ) {
    if (target.kind === 'turret' || target.kind === 'nexus' || target.kind === 'eng_structure') return;
    target.airborneDuration = duration;
    target.airborneTimer = duration;
    target.airbornePeakHeight = peakHeight;
    target.airborneOriginY = target.y;
    target.pendingAttackTargetId = null;
    if (target.kind === 'champion') {
      (target as ChampionUnit).moveTarget = null;
      (target as ChampionUnit).recallTimer = 0;
    }
    if (onLandShockwave) {
      target.onLandShockwave = onLandShockwave;
    }
  }

  private applyDamage(
    target: CombatEntity,
    rawAmount: number,
    attacker: CombatEntity | null,
    attackerPos: { x: number; z: number } | null,
    isAbility = false
  ) {
    if (!target.alive) return;

    let finalRaw = rawAmount;
    if (target.kind === 'champion') {
      const kitRes = applyPassiveAndKitOnDamageTaken(
        this.getKitContext(),
        target as ChampionUnit,
        finalRaw,
        attacker,
        attackerPos
      );
      if (kitRes.blocked) return;
      finalRaw = kitRes.modifiedRaw;
    }

    // Armor mitigation (+ Berserk Fury Lethality & Rei Zumbi Sharpen Pen)
    let effArmor = Math.max(0, target.armor);
    if (attacker?.kind === 'champion') {
      const ac = attacker as ChampionUnit;
      if (hasPassive(ac, 'berserk')) {
        effArmor = Math.max(0, effArmor - ac.berserkFury * 1.5);
      }
      if (ac.zombieEnchantTimer > 0 && ac.zombieEnchant === 'sharpen') {
        effArmor *= 0.75;
      }
    }
    const mitigation = 100 / (100 + effArmor);
    const dmg = Math.max(1, Math.round(finalRaw * mitigation));

    // If Raku is inside Passive Shell, damage hits Shell HP!
    if (target.kind === 'champion' && (target as ChampionUnit).rakuInShell) {
      const raku = target as ChampionUnit;
      raku.rakuShellHp -= dmg;
      raku.hitFlashTimer = 0.12;
      this.spawnFloatingText(target.x, 1.9, target.z, `-${dmg} (Casco)`, '#f87171', 0.9);
      if (raku.rakuShellHp <= 0) {
        raku.rakuInShell = false;
        raku.hp = 0;
        this.handleEntityDeath(raku, attacker);
      }
      return;
    }

    // Recall interruption
    if (target.kind === 'champion') {
      (target as ChampionUnit).recallTimer = 0;
    }

    // Turret Aggro Rule
    if (
      attacker &&
      attacker.kind === 'champion' &&
      target.kind === 'champion' &&
      attacker.team !== target.team
    ) {
      for (const turret of this.turrets) {
        if (turret.alive && turret.team === target.team) {
          if (Math.hypot(attacker.x - turret.x, attacker.z - turret.z) <= turret.attackRange) {
            turret.aggroChampId = attacker.id;
            turret.aggroTimer = 3.0;
          }
        }
      }
    }

    // Shield absorption
    let remainingDmg = dmg;
    if (target.shield > 0) {
      const absorbed = Math.min(target.shield, remainingDmg);
      target.shield -= absorbed;
      remainingDmg -= absorbed;
    }

    target.hp -= remainingDmg;
    target.hitFlashTimer = 0.12;

    if (target.kind === 'dummy') {
      (target as DummyUnit).regenDelayTimer = 3.5;
      if (target.hp < 100) target.hp = target.maxHp;
    }

    if (attacker?.kind === 'champion') {
      onChampionDamageDealt(this.getKitContext(), attacker as ChampionUnit, target, isAbility);
    }

    if (
      remainingDmg > 0 &&
      (target.kind === 'champion' || target.kind === 'dummy' || isAbility || attacker?.id === this.player.id)
    ) {
      this.spawnFloatingText(
        target.x + (Math.random() - 0.5) * 0.6,
        1.8 + target.y,
        target.z,
        `-${remainingDmg}`,
        isAbility ? '#fbbf24' : '#f87171',
        isAbility ? 1.05 : 0.9
      );
    }

    // Iron Golem Passive — Sucata Viva
    if (
      target.kind === 'champion' &&
      hasPassive(target as ChampionUnit, 'iron_golem') &&
      remainingDmg > 8
    ) {
      const golem = target as ChampionUnit;
      if (golem.golemScrapDropCooldown <= 0) {
        golem.golemScrapDropCooldown = 0.65;
        this.spawnScrapPiece(golem);
      }
    }

    if (target.hp <= 0) {
      // Raku Passive (Part 2): Último Refúgio shell revive!
      if (
        target.kind === 'champion' &&
        hasPassive(target as ChampionUnit, 'raku_turtle') &&
        (target as ChampionUnit).passiveCooldown <= 0
      ) {
        const raku = target as ChampionUnit;
        raku.hp = 1;
        raku.rakuInShell = true;
        raku.rakuShellTimer = 5.0;
        raku.rakuShellMaxHp = Math.round(raku.maxHp * 0.42);
        raku.rakuShellHp = raku.rakuShellMaxHp;
        raku.rakuShellTickTimer = 0.25;
        raku.passiveCooldown = 90;
        raku.moveTarget = null;
        raku.attackTargetId = null;
        raku.rakuRidingR = false;
        raku.rakuETimer = 0;
        this.spawnRingVFX(raku.x, raku.z, 3.0, 0x10b981, 0.6);
        this.spawnFloatingText(raku.x, 2.6, raku.z, 'ÚLTIMO REFÚGIO!', '#10b981', 1.25);
        soundEngine.playKnockup();
        return;
      }

      target.hp = 0;
      this.handleEntityDeath(target, attacker);
    }
  }

  private spawnScrapPiece(golem: ChampionUnit) {
    const angle = Math.random() * Math.PI * 2;
    const dist = 3.0 + Math.random() * 2.2;
    const dest = this.clampToWalkable(
      golem.x + Math.cos(angle) * dist,
      golem.z + Math.sin(angle) * dist,
      0.5
    );
    const mesh = createScrapMesh();
    mesh.position.set(golem.x, 1.0, golem.z);
    this.scene.add(mesh);
    this.scraps.push({
      id: this.uid('scrap'),
      ownerId: golem.id,
      x: golem.x,
      y: 1.0,
      z: golem.z,
      startX: golem.x,
      startZ: golem.z,
      targetX: dest.x,
      targetZ: dest.z,
      arcProgress: 0,
      lifeRemaining: 7.5,
      mesh,
    });
  }

  private handleEntityDeath(target: CombatEntity, killer: CombatEntity | null) {
    target.alive = false;
    target.bleeds = [];
    target.airborneTimer = 0;

    if (target.kind === 'champion') {
      const champ = target as ChampionUnit;
      champ.deaths++;
      champ.respawnTimer = 6 + champ.level * 1.4;
      champ.mesh.visible = false;
      champ.moveTarget = null;
      champ.attackTargetId = null;
      champ.rakuRidingR = false;
      champ.rakuETimer = 0;
      champ.golemWTimer = 0;
      champ.golemETimer = 0;

      if (champ.team === 'red') this.blueKills++;
      else this.redKills++;

      const killerChamp = killer?.kind === 'champion' ? (killer as ChampionUnit) : null;
      if (killerChamp) {
        killerChamp.kills++;
        killerChamp.gold += 300;
        this.grantXP(killerChamp, 240);
        onChampionTakedown(this.getKitContext(), killerChamp);
        if (killerChamp.isPlayer) {
          soundEngine.playGoldChime();
          this.spawnFloatingText(target.x, 2.8, target.z, '+300 Ouro', '#fbbf24', 1.2);
        }
      }
      this.showAnnouncement(`${champ.name} foi eliminado!`);
    } else if (target.kind === 'minion') {
      this.scene.remove(target.mesh);
      if (killer?.kind === 'champion') {
        const kc = killer as ChampionUnit;
        const goldAmt = (target as MinionUnit).minionType === 'melee' ? 24 : 18;
        kc.gold += goldAmt;
        kc.cs++;
        this.grantXP(kc, 52);
        if (kc.isPlayer) {
          soundEngine.playGoldChime();
          this.spawnFloatingText(target.x, 1.8, target.z, `+${goldAmt}g`, '#fbbf24', 0.95);
        }
      } else {
        // Proximity XP even if minion/turret got last hit
        for (const c of [this.player, this.enemyChamp]) {
          if (c.alive && c.team !== target.team && Math.hypot(c.x - target.x, c.z - target.z) <= 11) {
            this.grantXP(c, 32);
          }
        }
      }
    } else if (target.kind === 'turret') {
      target.mesh.visible = false;
      this.spawnRingVFX(target.x, target.z, 5.0, 0xf59e0b, 0.8);
      if (killer?.kind === 'champion') {
        (killer as ChampionUnit).gold += 250;
      }
      this.showAnnouncement(`${target.name} destruída!`);
      soundEngine.playKnockup();
    } else if (target.kind === 'nexus') {
      target.mesh.visible = false;
      this.gameOver = true;
      this.winner = target.team === 'red' ? 'blue' : 'red';
      this.showAnnouncement(this.winner === 'blue' ? 'VITÓRIA!' : 'DERROTA!');
      soundEngine.playLevelUp();
    }
  }

  // ==================== UPDATE LOOP ====================

  private startLoop() {
    const tick = () => {
      if (this.disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;

      this.update(dt);
      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.afterDraw(tick);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private update(dt: number) {
    if (!this.gameOver) {
      this.matchTime += dt;

      // Animate river water flow
      this.textures.waterMap.offset.y -= dt * 0.14;

      if (this.mode === 'lane_1v1') {
        this.waveTimer -= dt;
        if (this.waveTimer <= 0) {
          this.waveTimer = 26;
          this.spawnMinionWave();
        }
      }

      if (this.announcementTimer > 0) {
        this.announcementTimer -= dt;
        if (this.announcementTimer <= 0) this.announcement = null;
      }

      this.updateChampion(this.player, dt);
      this.updateAI(this.enemyChamp, dt);
      this.updateChampion(this.enemyChamp, dt);
      updateEngineerUnitsAndZones(this.getKitContext(), dt);
      this.updateMinions(dt);
      this.updateTurrets(dt);
      this.updateDummies(dt);
      this.updateProjectiles(dt);
      this.updateScraps(dt);
      this.updateStuckShurikens(dt);
    }

    this.updateVFX(dt);
    this.updateFloatingEvents(dt);
    this.updateAimIndicators();
    this.updateCamera(dt);

    // Emit HUD state at ~20Hz to keep React crisp and super fast
    this.accumulatorHUD += dt;
    if (this.accumulatorHUD >= 0.048) {
      this.accumulatorHUD = 0;
      this.emitHUD();
    }
  }

  private updateChampion(c: ChampionUnit, dt: number) {
    if (!c.alive) {
      c.respawnTimer -= dt;
      if (c.respawnTimer <= 0) {
        const sp = c.team === 'blue' ? this.map.blueSpawn : this.map.redSpawn;
        c.alive = true;
        c.hp = c.maxHp;
        c.resource = c.maxResource;
        c.x = sp.x;
        c.z = sp.z;
        c.y = 0;
        c.mesh.visible = true;
        this.spawnRingVFX(c.x, c.z, 2.5, 0x38bdf8, 0.5);
      }
      return;
    }

    // Cooldowns & Regens
    for (const s of ['Q', 'W', 'E', 'R'] as AbilitySlot[]) {
      if (c.cooldowns[s] > 0) c.cooldowns[s] = Math.max(0, c.cooldowns[s] - dt);
    }
    if (c.passiveCooldown > 0) c.passiveCooldown = Math.max(0, c.passiveCooldown - dt);
    if (c.summonerCooldowns.D > 0) c.summonerCooldowns.D = Math.max(0, c.summonerCooldowns.D - dt);
    if (c.summonerCooldowns.F > 0) c.summonerCooldowns.F = Math.max(0, c.summonerCooldowns.F - dt);
    if (c.golemScrapDropCooldown > 0) c.golemScrapDropCooldown = Math.max(0, c.golemScrapDropCooldown - dt);
    if (c.golemRAnimTimer > 0) c.golemRAnimTimer = Math.max(0, c.golemRAnimTimer - dt);
    if (c.rakuBackflipTimer > 0) c.rakuBackflipTimer = Math.max(0, c.rakuBackflipTimer - dt);
    if (c.rakuAnimSlashTimer > 0) c.rakuAnimSlashTimer = Math.max(0, c.rakuAnimSlashTimer - dt);

    const def = CHAMPIONS[c.championId];
    c.hp = Math.min(c.maxHp, c.hp + def.baseStats.hpRegen * dt);
    c.resource = Math.min(c.maxResource, c.resource + def.baseStats.resourceRegen * dt);

    // Fountain fast healing
    const fountain = c.team === 'blue' ? this.map.blueSpawn : this.map.redSpawn;
    if (Math.hypot(c.x - fountain.x, c.z - fountain.z) < 5.5) {
      c.hp = Math.min(c.maxHp, c.hp + 130 * dt);
      c.resource = Math.min(c.maxResource, c.resource + 90 * dt);
    }

    // Recall Channel
    if (c.recallTimer > 0) {
      c.recallTimer -= dt;
      if (c.recallTimer <= 0) {
        c.recallTimer = 0;
        c.x = fountain.x;
        c.z = fountain.z;
        this.spawnRingVFX(c.x, c.z, 2.4, 0x38bdf8, 0.5);
        soundEngine.playTeleportSlash();
      }
    }

    // Buff Timers
    if (c.golemQTimer > 0) c.golemQTimer = Math.max(0, c.golemQTimer - dt);
    if (c.golemETimer > 0) {
      c.golemETimer -= dt;
      c.golemESteamTimer -= dt;
      if (c.golemESteamTimer <= 0) {
        c.golemESteamTimer = 0.22;
        this.spawnSteamPuff(c.x, c.z, c.facing);
      }
      if (Math.floor((c.golemETimer + dt) / 1.1) !== Math.floor(c.golemETimer / 1.1) && c.isPlayer) {
        soundEngine.playSteamClang();
      }
      if (c.golemETimer <= 0) {
        c.golemETimer = 0;
        this.recalculateStats(c);
      }
    }
    if (c.golemArmorBuffTimer > 0) {
      c.golemArmorBuffTimer -= dt;
      if (c.golemArmorBuffTimer <= 0) {
        c.golemArmorBuffTimer = 0;
        c.golemArmorStacks = 0;
        this.recalculateStats(c);
      }
    }

    // Raku Shell State (Passive Último Refúgio)
    if (c.rakuInShell) {
      c.rakuShellTimer -= dt;
      c.rakuShellTickTimer -= dt;
      if (c.rakuShellTickTimer <= 0) {
        c.rakuShellTickTimer = 0.5;
        const shellDmg = 36 + c.level * 10;
        for (const e of this.getEnemiesOf(c.team)) {
          if (e.kind !== 'turret' && e.kind !== 'nexus' && Math.hypot(e.x - c.x, e.z - c.z) <= 3.1) {
            this.applyDamage(e, shellDmg, c, { x: c.x, z: c.z }, true);
          }
        }
        this.spawnRingVFX(c.x, c.z, 3.0, 0x10b981, 0.35);
      }
      if (c.rakuShellTimer <= 0) {
        c.rakuInShell = false;
        c.hp = Math.round(c.maxHp * 0.45);
        this.spawnRingVFX(c.x, c.z, 3.2, 0x10b981, 0.6);
        this.spawnFloatingText(c.x, 2.7, c.z, 'RENASCIDO!', '#10b981', 1.25);
        soundEngine.playLevelUp();
      }
      this.updateCommonEntityState(c, dt);
      this.animateChampionMesh(c, dt, false);
      return;
    }

    // Raku E (Dança das Lâminas)
    if (c.rakuETimer > 0) {
      c.rakuETimer -= dt;
      c.rakuETickTimer -= dt;
      if (c.rakuETickTimer <= 0) {
        c.rakuETickTimer = 0.4;
        const rank = c.abilityRanks.E;
        const spinDmg = 42 + rank * 22 + c.ad * 0.48;
        for (const e of this.getEnemiesOf(c.team)) {
          if (e.kind !== 'nexus' && Math.hypot(e.x - c.x, e.z - c.z) <= 3.15 + e.radius * 0.4) {
            this.applyDamage(e, spinDmg, c, { x: c.x, z: c.z }, true);
            this.applyBleed(e, c, 14 + rank * 7 + c.ad * 0.16);
          }
        }
        soundEngine.playShurikenThrow();
      }
      if (c.rakuETimer <= 0) {
        c.rakuETimer = 0;
        this.recalculateStats(c);
      }
    }

    // Golem W Spin-Dash
    if (c.golemWTimer > 0) {
      c.golemWTimer -= dt;
      const dashSpeed = 14.5;
      const nextPos = this.clampToWalkable(
        c.x + c.golemWDir.x * dashSpeed * dt,
        c.z + c.golemWDir.z * dashSpeed * dt,
        c.radius
      );
      c.x = nextPos.x;
      c.z = nextPos.z;

      const rank = c.abilityRanks.W;
      const wDmg = 78 + rank * 44 + c.ad * 0.85;
      for (const e of this.getEnemiesOf(c.team)) {
        if (!c.golemWHitIds.has(e.id) && Math.hypot(e.x - c.x, e.z - c.z) <= 2.75 + e.radius * 0.5) {
          c.golemWHitIds.add(e.id);
          this.applyDamage(e, wDmg, c, { x: c.x, z: c.z }, true);
          soundEngine.playHit(true);
        }
      }
      if (Math.random() < 0.35) {
        this.spawnRingVFX(c.x, c.z, 2.6, 0xea580c, 0.25);
      }
      this.updateCommonEntityState(c, dt);
      this.animateChampionMesh(c, dt, true);
      return;
    }

    // Raku Riding R Shuriken
    if (c.rakuRidingR) {
      const proj = this.projectiles.find((p) => p.id === c.rakuRProjectileId);
      if (proj) {
        c.x = proj.x;
        c.z = proj.z;
        c.y = 0.85;
      } else {
        c.rakuRidingR = false;
        c.rakuRProjectileId = null;
        c.y = 0;
      }
      this.updateCommonEntityState(c, dt);
      this.animateChampionMesh(c, dt, false);
      return;
    }

    this.updateCommonEntityState(c, dt);

    // If airborne, stunned, suppressed, grabbed, or channeling Berserk R / Martins R
    if (
      isChampionHardCC(c) ||
      c.berserkQLeapTimer > 0 ||
      c.berserkRChannelTimer > 0 ||
      c.martinsRSpinTimer > 0 ||
      c.taigaEDashTimer > 0 ||
      c.taigaRExecTimer > 0 ||
      c.zombieWDashTimer > 0
    ) {
      updateChampionKitTick(this.getKitContext(), c, dt, false);
      this.animateChampionMesh(c, dt, false);
      return;
    }

    // Attack-Move auto acquisition
    if (c.attackMoveTarget && !c.attackTargetId) {
      const nearest = this.findNearestEnemy(c.x, c.z, c.team, c.attackRange + 3.5);
      if (nearest) {
        c.attackTargetId = nearest.id;
      }
    }

    // Movement & Auto-Attack Logic
    let isMoving = false;
    if (c.attackTargetId) {
      const target = this.findEntityById(c.attackTargetId);
      if (!target || !target.alive) {
        c.attackTargetId = null;
      } else {
        const dist = Math.hypot(target.x - c.x, target.z - c.z);
        const effRange = c.attackRange + target.radius * 0.6;
        if (dist > effRange) {
          isMoving = this.moveEntityToward(c, target.x, target.z, dt);
        } else {
          c.facing = Math.atan2(target.x - c.x, target.z - c.z);
          if (c.attackCooldown <= 0 && c.attackWindup <= 0) {
            c.attackWindup = 0.16;
            c.pendingAttackTargetId = target.id;
          }
        }
      }
    } else if (c.moveTarget) {
      const dist = Math.hypot(c.moveTarget.x - c.x, c.moveTarget.z - c.z);
      if (dist <= 0.25) {
        c.moveTarget = null;
        c.attackMoveTarget = null;
      } else {
        isMoving = this.moveEntityToward(c, c.moveTarget.x, c.moveTarget.z, dt);
      }
    }

    // Resolve Auto-Attack Windup
    if (c.attackWindup > 0) {
      c.attackWindup -= dt;
      if (c.attackWindup <= 0) {
        const tgt = c.pendingAttackTargetId ? this.findEntityById(c.pendingAttackTargetId) : null;
        c.pendingAttackTargetId = null;
        if (tgt && tgt.alive && Math.hypot(tgt.x - c.x, tgt.z - c.z) <= c.attackRange + tgt.radius + 0.8) {
          c.attackCooldown = 1 / Math.max(0.3, c.attackSpeed);
          let aaDmg = c.ad;

          if (c.championId === 'iron_golem' && c.golemQTimer > 0) {
            const qRank = c.abilityRanks.Q;
            aaDmg += 24 + qRank * 16;
            if (tgt.qKnockupImmunityTimer <= 0 && tgt.kind !== 'turret' && tgt.kind !== 'nexus') {
              this.launchAirborne(tgt, 0.2, 1.05);
              tgt.qKnockupImmunityTimer = 0.9;
              this.spawnRingVFX(tgt.x, tgt.z, 1.6, 0xfbbf24, 0.3);
              this.spawnFloatingText(tgt.x, 2.3, tgt.z, 'Suspenso!', '#fbbf24', 0.9);
              soundEngine.playKnockup();
            } else {
              soundEngine.playHit(true);
            }
          } else {
            soundEngine.playHit(c.championId === 'iron_golem');
          }

          if (c.championId === 'raku_turtle') {
            c.rakuAnimSlashTimer = 0.22;
          }

          aaDmg = applyChampionAutoAttackOnHit(this.getKitContext(), c, tgt, aaDmg);
          if (c.attackRange > 3.6) {
            // Ranged champion auto-attack (Engenheiro, Monge do Deserto, Rei Zumbi Tridente)
            this.spawnAutoProjectile(c, tgt, c.team === 'blue' ? 0x38bdf8 : 0xf43f5e);
            if (c.championId === 'engineer') {
              c.engMarkedTargetId = tgt.id;
              c.engMarkedTimer = 5.0;
            }
          } else {
            this.applyDamage(tgt, aaDmg, c, { x: c.x, z: c.z }, false);
          }
        }
      }
    }

    updateChampionKitTick(this.getKitContext(), c, dt, isMoving);
    this.animateChampionMesh(c, dt, isMoving);
  }

  private animateChampionMesh(c: ChampionUnit, dt: number, isMoving: boolean) {
    animateChampionRig(c, dt, isMoving, this.matchTime);
  }

  // ==================== AI CHAMPION ====================

  private updateAI(ai: ChampionUnit, dt: number) {
    if (!ai.alive || ai.rakuInShell || isChampionHardCC(ai) || ai.rakuRidingR) return;

    if (ai.gold >= 450 && ai.items.length < 6) {
      const affordable = [
        'phantom_edge',
        'black_cleaver',
        'sunfire_plate',
        'berserker_greaves',
        'doran_blade',
        'boots',
        'long_sword',
      ];
      for (const id of affordable) {
        if (ai.gold >= 1350 || Math.hypot(ai.x - this.map.redSpawn.x, ai.z - this.map.redSpawn.z) < 9) {
          const it = SHOP_ITEMS.find((s) => s.id === id);
          if (it && ai.gold >= it.cost && ai.items.length < 6) {
            ai.gold -= it.cost;
            ai.items.push(it);
            this.recalculateStats(ai);
          }
          break;
        }
      }
    }

    ai.aiThinkTimer -= dt;
    if (ai.aiThinkTimer > 0) return;
    ai.aiThinkTimer = 0.28;

    const hpPct = ai.hp / ai.maxHp;
    const enemyTurrets = this.turrets.filter((t) => t.alive && t.team === 'blue');
    const underBlueTurret = enemyTurrets.some((t) => Math.hypot(ai.x - t.x, ai.z - t.z) < t.attackRange + 0.5);

    const allyMinionsNearTurret = this.minions.some(
      (m) => m.alive && m.team === 'red' && enemyTurrets.some((t) => Math.hypot(m.x - t.x, m.z - t.z) < t.attackRange)
    );

    if (hpPct < 0.26 || (underBlueTurret && !allyMinionsNearTurret)) {
      ai.attackTargetId = null;
      ai.moveTarget = { x: this.map.redSpawn.x - 4, z: this.map.redSpawn.z + 4 };
      return;
    }

    if (hasPassive(ai, 'iron_golem')) {
      const nearScrap = this.scraps.find(
        (s) => s.ownerId === ai.id && s.arcProgress >= 1 && Math.hypot(s.x - ai.x, s.z - ai.z) < 5.5
      );
      if (nearScrap && hpPct < 0.85) {
        ai.moveTarget = { x: nearScrap.x, z: nearScrap.z };
      }
    }

    const pDist = this.player.alive ? Math.hypot(this.player.x - ai.x, this.player.z - ai.z) : 999;

    if (this.player.alive && pDist < 12.5) {
      ai.attackTargetId = this.player.id;
      runChampionCombatAI(this.getKitContext(), ai, this.player, pDist);
      return;
    }

    const nearestMinion = this.findNearestEnemy(ai.x, ai.z, 'red', 10);
    if (nearestMinion) {
      ai.attackTargetId = nearestMinion.id;
    } else {
      ai.attackTargetId = null;
      ai.moveTarget = this.mode === 'training' ? { x: 4, z: -4 } : { x: 2, z: -2 };
    }
  }

  // ==================== COMMON ENTITY, MINIONS, TURRETS, PROJECTILES ====================

  private updateCommonEntityState(e: CombatEntity, dt: number) {
    if (e.attackCooldown > 0) e.attackCooldown = Math.max(0, e.attackCooldown - dt);
    if (e.qKnockupImmunityTimer > 0) e.qKnockupImmunityTimer = Math.max(0, e.qKnockupImmunityTimer - dt);
    if (e.stunTimer > 0) e.stunTimer = Math.max(0, e.stunTimer - dt);
    if (e.suppressTimer > 0) e.suppressTimer = Math.max(0, e.suppressTimer - dt);
    if (e.huntMarkTimer > 0) e.huntMarkTimer = Math.max(0, e.huntMarkTimer - dt);
    if (e.hitFlashTimer > 0) e.hitFlashTimer = Math.max(0, e.hitFlashTimer - dt);
    if (e.shieldTimer > 0) {
      e.shieldTimer -= dt;
      if (e.shieldTimer <= 0) {
        e.shieldTimer = 0;
        e.shield = 0;
      }
    }
    if (e.slowTimer > 0) {
      e.slowTimer -= dt;
      if (e.slowTimer <= 0 && e.kind === 'champion') {
        this.recalculateStats(e as ChampionUnit);
      }
    }

    // Thrown / Pushed Physics (Monge W & Berserk W2 wall/unit collision!)
    if (e.thrownTimer > 0) {
      e.thrownTimer -= dt;
      const nextX = e.x + e.thrownVelX * dt;
      const nextZ = e.z + e.thrownVelZ * dt;
      const clamped = this.clampToWalkable(nextX, nextZ, e.radius);
      const hitWall = Math.hypot(clamped.x - nextX, clamped.z - nextZ) > 0.12;
      const hitSandWall = this.sandZones.some(
        (z) => z.kind === 'sand_prison' && Math.abs(Math.hypot(nextX - z.x, nextZ - z.z) - z.radius) < 0.55
      );
      e.x = clamped.x;
      e.z = clamped.z;

      const src = e.thrownSourceId ? this.findEntityById(e.thrownSourceId) : null;
      if (!e.thrownFriendly && (hitWall || hitSandWall)) {
        e.thrownTimer = 0;
        e.y = 0;
        e.stunTimer = Math.max(e.stunTimer, 1.25);
        this.applyDamage(e, 75 + (src?.ad ?? 60) * 0.55, src, { x: e.x, z: e.z }, true);
        this.spawnRingVFX(e.x, e.z, 2.4, 0xf59e0b, 0.4);
        this.spawnFloatingText(e.x, 2.5, e.z, 'IMPACTO NA PAREDE!', '#fbbf24', 1.05);
        soundEngine.playKnockup();
      } else {
        // Check unit collision along throw
        const enemies = src ? this.getEnemiesOf(src.team as Team) : [];
        for (const other of enemies) {
          if (other.id !== e.id && other.kind !== 'nexus' && Math.hypot(other.x - e.x, other.z - e.z) <= other.radius + e.radius + 0.2) {
            e.thrownTimer = 0;
            e.y = 0;
            if (!e.thrownFriendly) e.stunTimer = Math.max(e.stunTimer, 0.9);
            other.stunTimer = Math.max(other.stunTimer, 0.9);
            this.applyDamage(other, 85 + (src?.ad ?? 60) * 0.6, src, { x: e.x, z: e.z }, true);
            this.spawnRingVFX(e.x, e.z, 2.6, 0xef4444, 0.45);
            soundEngine.playKnockup();
            break;
          }
        }
      }

      if (e.thrownTimer <= 0) {
        e.y = 0;
        if (e.thrownFriendly) {
          e.shield = Math.max(e.shield, 160);
          e.shieldTimer = 3.0;
          this.spawnRingVFX(e.x, e.z, 2.0, 0x38bdf8, 0.4);
        }
      }
    }

    // Airborne Arc Physics
    if (e.airborneTimer > 0) {
      e.airborneTimer -= dt;
      const progress = 1 - Math.max(0, e.airborneTimer) / Math.max(0.01, e.airborneDuration);
      e.y = e.airborneOriginY + 4 * progress * (1 - progress) * e.airbornePeakHeight;
      if (e.airborneTimer <= 0) {
        e.airborneTimer = 0;
        e.y = 0;
        if (e.onLandShockwave) {
          const sw = e.onLandShockwave;
          e.onLandShockwave = undefined;
          const src = this.findEntityById(sw.sourceId);
          for (const enemy of this.getEnemiesOf(sw.team)) {
            if (enemy.kind !== 'nexus' && Math.hypot(enemy.x - e.x, enemy.z - e.z) <= sw.radius) {
              this.applyDamage(enemy, sw.damage, src, { x: e.x, z: e.z }, true);
              enemy.slowTimer = 1.2;
              enemy.slowAmount = 0.35;
            }
          }
          this.spawnRingVFX(e.x, e.z, sw.radius, 0xf97316, 0.55);
          soundEngine.playKnockup();
        }
      }
    }

    // Bleed / Burn DoTs
    for (let i = e.bleeds.length - 1; i >= 0; i--) {
      const b = e.bleeds[i];
      b.remaining -= dt;
      b.tickTimer -= dt;
      if (b.tickTimer <= 0) {
        b.tickTimer = 0.75;
        const src = this.findEntityById(b.sourceId);
        this.applyDamage(e, b.damagePerTick * b.stacks, src, src ? { x: src.x, z: src.z } : null, true);
      }
      if (b.remaining <= 0) {
        e.bleeds.splice(i, 1);
      }
    }
  }

  private updateMinions(dt: number) {
    for (let i = this.minions.length - 1; i >= 0; i--) {
      const m = this.minions[i];
      if (!m.alive) {
        this.minions.splice(i, 1);
        continue;
      }
      this.updateCommonEntityState(m, dt);
      m.mesh.position.set(m.x, m.y, m.z);
      m.mesh.rotation.y = m.facing;

      if (isChampionHardCC(m)) continue;

      const enemy = this.findNearestEnemy(m.x, m.z, m.team, 6.5);
      if (enemy) {
        const dist = Math.hypot(enemy.x - m.x, enemy.z - m.z);
        if (dist <= m.attackRange + enemy.radius * 0.5) {
          m.facing = Math.atan2(enemy.x - m.x, enemy.z - m.z);
          if (m.attackCooldown <= 0) {
            m.attackCooldown = 1 / m.attackSpeed;
            if (m.minionType === 'melee') {
              this.applyDamage(enemy, m.ad, m, { x: m.x, z: m.z }, false);
            } else {
              this.spawnAutoProjectile(m, enemy, m.team === 'blue' ? 0x38bdf8 : 0xfb7185);
            }
          }
        } else {
          this.moveEntityToward(m, enemy.x, enemy.z, dt);
        }
      } else {
        const wp = m.waypoints[m.waypointIndex];
        if (wp) {
          if (Math.hypot(wp.x - m.x, wp.z - m.z) < 2.0 && m.waypointIndex < m.waypoints.length - 1) {
            m.waypointIndex++;
          } else {
            this.moveEntityToward(m, wp.x, wp.z, dt);
          }
        }
      }
    }
  }

  private updateTurrets(dt: number) {
    for (const t of this.turrets) {
      if (!t.alive) continue;
      this.updateCommonEntityState(t, dt);
      if (t.hijackTimer > 0) {
        t.hijackTimer -= dt;
        if (t.hijackTimer <= 0) {
          t.team = t.originalTeam;
          t.hijackOwnerId = null;
          this.spawnFloatingText(t.x, 4.8, t.z, 'Monopólio Encerrado', '#94a3b8', 0.95);
        }
      }
      if (t.turretHead) {
        t.turretHead.rotation.y += dt * 1.4;
      }
      if (t.aggroTimer > 0) {
        t.aggroTimer -= dt;
        if (t.aggroTimer <= 0) t.aggroChampId = null;
      }

      if (t.attackCooldown > 0) continue;

      let chosen: CombatEntity | null = null;
      if (t.aggroChampId) {
        const ac = this.findEntityById(t.aggroChampId);
        if (ac && ac.alive && Math.hypot(ac.x - t.x, ac.z - t.z) <= t.attackRange) {
          chosen = ac;
        } else {
          t.aggroChampId = null;
        }
      }

      if (!chosen) {
        const enemies = this.getEnemiesOf(t.team).filter(
          (e) => e.kind !== 'turret' && e.kind !== 'nexus' && Math.hypot(e.x - t.x, e.z - t.z) <= t.attackRange
        );
        enemies.sort((a, b) => {
          if ((a.kind === 'minion' || a.kind === 'eng_robot') && b.kind !== 'minion' && b.kind !== 'eng_robot') return -1;
          if ((b.kind === 'minion' || b.kind === 'eng_robot') && a.kind !== 'minion' && a.kind !== 'eng_robot') return 1;
          return Math.hypot(a.x - t.x, a.z - t.z) - Math.hypot(b.x - t.x, b.z - t.z);
        });
        chosen = enemies[0] ?? null;
      }

      if (chosen) {
        t.attackCooldown = 1 / t.attackSpeed;
        this.spawnAutoProjectile(t, chosen, t.team === 'blue' ? 0x38bdf8 : 0xf43f5e, true);
      }
    }
  }

  private updateDummies(dt: number) {
    for (const d of this.dummies) {
      this.updateCommonEntityState(d, dt);
      d.mesh.position.set(d.x, d.y, d.z);
      if (d.regenDelayTimer > 0) {
        d.regenDelayTimer -= dt;
      } else if (d.hp < d.maxHp) {
        d.hp = Math.min(d.maxHp, d.hp + 400 * dt);
      }
    }
  }

  private spawnAutoProjectile(source: CombatEntity, target: CombatEntity, color: number, isTurret = false) {
    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(isTurret ? 0.36 : 0.2, 8, 8),
      new THREE.MeshBasicMaterial({ color })
    );
    const startY = isTurret ? 4.4 : 1.1;
    orb.position.set(source.x, startY, source.z);
    this.scene.add(orb);

    this.projectiles.push({
      id: this.uid('proj'),
      kind: isTurret ? 'turret' : 'auto',
      ownerId: source.id,
      team: source.team as Team,
      x: source.x,
      y: startY,
      z: source.z,
      dirX: 0,
      dirZ: 0,
      speed: isTurret ? 18 : 15,
      distanceTraveled: 0,
      maxDistance: 30,
      radius: 0.35,
      damage: source.ad,
      targetId: target.id,
      hitIds: new Set(),
      mesh: orb,
    });
  }

  private updateProjectiles(dt: number) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];

      if (p.kind === 'auto' || p.kind === 'turret') {
        const tgt = p.targetId ? this.findEntityById(p.targetId) : null;
        if (!tgt || !tgt.alive) {
          this.scene.remove(p.mesh);
          this.projectiles.splice(i, 1);
          continue;
        }
        const dx = tgt.x - p.x;
        const dy = tgt.y + 1.0 - p.y;
        const dz = tgt.z - p.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist <= tgt.radius * 0.65 + 0.3) {
          const src = this.findEntityById(p.ownerId);
          this.applyDamage(tgt, p.damage, src, src ? { x: src.x, z: src.z } : null, false);
          this.scene.remove(p.mesh);
          this.projectiles.splice(i, 1);
          continue;
        }
        p.x += (dx / dist) * p.speed * dt;
        p.y += (dy / dist) * p.speed * dt;
        p.z += (dz / dist) * p.speed * dt;
        p.mesh.position.set(p.x, p.y, p.z);
        continue;
      }

      // Linear Skillshot Projectiles (Raku Q & Raku R)
      const step = p.speed * dt;
      p.x += p.dirX * step;
      p.z += p.dirZ * step;
      p.distanceTraveled += step;
      p.mesh.position.set(p.x, p.y, p.z);
      p.mesh.rotation.y += dt * 20;

      if (p.kind === 'raku_q') {
        // Check wall hit
        const hitWall = this.map.walls.find(
          (w) => Math.hypot(p.x - w.x, p.z - w.z) <= w.radius + 0.25
        );
        if (hitWall) {
          const nx = p.x - hitWall.x;
          const nz = p.z - hitWall.z;
          const nlen = Math.hypot(nx, nz) || 1;
          this.createStuckShuriken(
            p.ownerId,
            p.team,
            null,
            hitWall.x + (nx / nlen) * hitWall.radius,
            hitWall.z + (nz / nlen) * hitWall.radius,
            nx / nlen,
            nz / nlen
          );
          this.scene.remove(p.mesh);
          this.projectiles.splice(i, 1);
          soundEngine.playHit(false);
          continue;
        }

        // Check first enemy hit
        let hitEnemy: CombatEntity | null = null;
        for (const e of this.getEnemiesOf(p.team)) {
          if (e.kind !== 'nexus' && Math.hypot(e.x - p.x, e.z - p.z) <= e.radius + p.radius) {
            hitEnemy = e;
            break;
          }
        }
        if (hitEnemy) {
          const owner = this.findEntityById(p.ownerId) as ChampionUnit | null;
          this.applyDamage(hitEnemy, p.damage, owner, owner ? { x: owner.x, z: owner.z } : null, true);
          if (owner) {
            const rank = owner.abilityRanks.Q;
            this.applyBleed(hitEnemy, owner, 20 + rank * 10 + owner.ad * 0.22);
          }
          this.createStuckShuriken(p.ownerId, p.team, hitEnemy.id, hitEnemy.x, hitEnemy.z, -p.dirX, -p.dirZ);
          this.scene.remove(p.mesh);
          this.projectiles.splice(i, 1);
          soundEngine.playHit(true);
          continue;
        }

        if (p.distanceTraveled >= p.maxDistance) {
          this.scene.remove(p.mesh);
          this.projectiles.splice(i, 1);
        }
      } else if (p.kind === 'raku_r') {
        const owner = this.findEntityById(p.ownerId) as ChampionUnit | null;
        for (const e of this.getEnemiesOf(p.team)) {
          if (!p.hitIds.has(e.id) && e.kind !== 'nexus' && Math.hypot(e.x - p.x, e.z - p.z) <= e.radius + p.radius) {
            p.hitIds.add(e.id);
            this.applyDamage(e, p.damage, owner, { x: p.x, z: p.z }, true);
            if (owner) {
              const rank = owner.abilityRanks.R;
              this.applyBleed(e, owner, 32 + rank * 18 + owner.ad * 0.3);
            }
            this.spawnRingVFX(e.x, e.z, 2.0, 0xf43f5e, 0.35);
            soundEngine.playHit(true);
          }
        }

        // Stop if outside arena bounds or maxDistance reached
        const outOfBounds =
          Math.abs(p.x) > this.map.playableHalfSize || Math.abs(p.z) > this.map.playableHalfSize;
        if (p.distanceTraveled >= p.maxDistance || outOfBounds) {
          if (owner && owner.rakuRidingR) {
            owner.rakuRidingR = false;
            owner.rakuRProjectileId = null;
            owner.y = 0;
            const safe = this.clampToWalkable(p.x, p.z, owner.radius);
            owner.x = safe.x;
            owner.z = safe.z;
          }
          this.scene.remove(p.mesh);
          this.projectiles.splice(i, 1);
        }
      } else if (p.kind === 'zombie_trident') {
        const owner = this.findEntityById(p.ownerId) as ChampionUnit | null;
        for (const e of this.getEnemiesOf(p.team)) {
          if (!p.hitIds.has(e.id) && e.kind !== 'nexus' && Math.hypot(e.x - p.x, e.z - p.z) <= e.radius + p.radius) {
            p.hitIds.add(e.id);
            this.applyDamage(e, p.damage, owner, { x: p.x, z: p.z }, true);
            this.spawnRingVFX(e.x, e.z, 1.8, 0x84cc16, 0.3);
            soundEngine.playHit(true);
          }
        }
        if (p.distanceTraveled >= p.maxDistance) {
          this.scene.remove(p.mesh);
          this.projectiles.splice(i, 1);
        }
      }
    }
  }

  private createStuckShuriken(
    ownerId: string,
    team: Team,
    attachedTargetId: string | null,
    x: number,
    z: number,
    wallNormalX: number,
    wallNormalZ: number
  ) {
    const mesh = createShurikenMesh(0.8, 0x2dd4bf);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 0.92, 24),
      new THREE.MeshBasicMaterial({ color: 0x2dd4bf, side: THREE.DoubleSide, transparent: true, opacity: 0.75 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.9;
    mesh.add(ring);
    mesh.position.set(x, 1.0, z);
    this.scene.add(mesh);

    this.stuckShurikens.push({
      id: this.uid('stuck'),
      ownerId,
      team,
      attachedTargetId,
      x,
      y: 1.0,
      z,
      wallNormalX,
      wallNormalZ,
      lifeRemaining: 5.0,
      mesh,
    });
  }

  private getActiveShurikenFor(ownerId: string): StuckShuriken | null {
    return this.stuckShurikens.find((s) => s.ownerId === ownerId) ?? null;
  }

  private clearStuckShurikensFor(ownerId: string) {
    for (let i = this.stuckShurikens.length - 1; i >= 0; i--) {
      if (this.stuckShurikens[i].ownerId === ownerId) {
        this.scene.remove(this.stuckShurikens[i].mesh);
        this.stuckShurikens.splice(i, 1);
      }
    }
  }

  private updateStuckShurikens(dt: number) {
    for (let i = this.stuckShurikens.length - 1; i >= 0; i--) {
      const s = this.stuckShurikens[i];
      s.lifeRemaining -= dt;
      if (s.attachedTargetId) {
        const tgt = this.findEntityById(s.attachedTargetId);
        if (!tgt || !tgt.alive) {
          this.scene.remove(s.mesh);
          this.stuckShurikens.splice(i, 1);
          continue;
        }
        s.x = tgt.x;
        s.z = tgt.z;
        s.y = tgt.y + 1.35;
      }
      s.mesh.position.set(s.x, s.y, s.z);
      s.mesh.rotation.y += dt * 4;
      if (s.lifeRemaining <= 0) {
        this.scene.remove(s.mesh);
        this.stuckShurikens.splice(i, 1);
      }
    }
  }

  private updateScraps(dt: number) {
    for (let i = this.scraps.length - 1; i >= 0; i--) {
      const s = this.scraps[i];
      if (s.arcProgress < 1) {
        s.arcProgress = Math.min(1, s.arcProgress + dt * 2.1);
        const p = s.arcProgress;
        s.x = THREE.MathUtils.lerp(s.startX, s.targetX, p);
        s.z = THREE.MathUtils.lerp(s.startZ, s.targetZ, p);
        s.y = (1 - p) * 1.0 + 4 * p * (1 - p) * 2.2;
      } else {
        s.y = 0.08 + Math.sin(this.matchTime * 4 + i) * 0.06;
        s.lifeRemaining -= dt;

        // Pickup check by owner Golem
        const owner = this.findEntityById(s.ownerId) as ChampionUnit | null;
        if (owner && owner.alive && Math.hypot(owner.x - s.x, owner.z - s.z) <= owner.radius + 0.85) {
          const healAmt = Math.round(owner.maxHp * 0.05 + 18);
          owner.hp = Math.min(owner.maxHp, owner.hp + healAmt);
          owner.golemArmorStacks = Math.min(3, owner.golemArmorStacks + 1);
          owner.golemArmorBuffTimer = 4.5;
          this.recalculateStats(owner);
          this.spawnFloatingText(owner.x, 2.4, owner.z, `+${healAmt} Sucata`, '#4ade80', 0.95);
          this.spawnRingVFX(s.x, s.z, 1.3, 0xf59e0b, 0.3);
          soundEngine.playScrapPickup();
          this.scene.remove(s.mesh);
          this.scraps.splice(i, 1);
          continue;
        }
      }

      s.mesh.position.set(s.x, s.y, s.z);
      s.mesh.rotation.y += dt * 1.8;

      if (s.lifeRemaining <= 0) {
        this.scene.remove(s.mesh);
        this.scraps.splice(i, 1);
      }
    }
  }

  // ==================== MOVEMENT & COLLISION HELPERS ====================

  private moveEntityToward(e: CombatEntity, tx: number, tz: number, dt: number): boolean {
    const dx = tx - e.x;
    const dz = tz - e.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.05) return false;

    const nx = dx / dist;
    const nz = dz / dist;
    e.facing = Math.atan2(nx, nz);

    const step = Math.min(dist, e.moveSpeed * dt);
    const next = this.clampToWalkable(e.x + nx * step, e.z + nz * step, e.radius);
    e.x = next.x;
    e.z = next.z;
    return true;
  }

  private clampToWalkable(x: number, z: number, radius: number): { x: number; z: number } {
    const bound = this.map.playableHalfSize - radius;
    let cx = THREE.MathUtils.clamp(x, -bound, bound);
    let cz = THREE.MathUtils.clamp(z, -bound, bound);

    for (const w of this.map.walls) {
      const dx = cx - w.x;
      const dz = cz - w.z;
      const dist = Math.hypot(dx, dz);
      const minDist = w.radius + radius;
      if (dist < minDist) {
        const nx = dist > 0.001 ? dx / dist : 1;
        const nz = dist > 0.001 ? dz / dist : 0;
        cx = w.x + nx * minDist;
        cz = w.z + nz * minDist;
      }
    }
    return { x: cx, z: cz };
  }

  private getEnemiesOf(team: Team | 'neutral'): CombatEntity[] {
    const list: CombatEntity[] = [];
    const check = (e: CombatEntity) => {
      if (e.alive && e.team !== team) list.push(e);
    };
    check(this.player);
    check(this.enemyChamp);
    for (const m of this.minions) check(m);
    for (const t of this.turrets) check(t);
    for (const n of this.nexuses) check(n);
    for (const d of this.dummies) check(d);
    for (const es of this.engStructures) check(es);
    for (const er of this.engRobots) check(er);
    for (const ea of this.engAutomatons) check(ea);
    return list;
  }

  private getAlliesOf(team: Team | 'neutral'): CombatEntity[] {
    const list: CombatEntity[] = [];
    const check = (e: CombatEntity) => {
      if (e.alive && e.team === team) list.push(e);
    };
    check(this.player);
    check(this.enemyChamp);
    for (const m of this.minions) check(m);
    for (const t of this.turrets) check(t);
    for (const es of this.engStructures) check(es);
    for (const er of this.engRobots) check(er);
    for (const ea of this.engAutomatons) check(ea);
    return list;
  }

  private findEntityById(id: string): CombatEntity | null {
    if (this.player.id === id) return this.player;
    if (this.enemyChamp.id === id) return this.enemyChamp;
    for (const m of this.minions) if (m.id === id) return m;
    for (const t of this.turrets) if (t.id === id) return t;
    for (const n of this.nexuses) if (n.id === id) return n;
    for (const d of this.dummies) if (d.id === id) return d;
    for (const es of this.engStructures) if (es.id === id) return es;
    for (const er of this.engRobots) if (er.id === id) return er;
    for (const ea of this.engAutomatons) if (ea.id === id) return ea;
    return null;
  }

  private findNearestEnemy(x: number, z: number, myTeam: Team | 'neutral', maxRange: number): CombatEntity | null {
    let best: CombatEntity | null = null;
    let bestDist = maxRange;
    for (const e of this.getEnemiesOf(myTeam)) {
      const dist = Math.hypot(e.x - x, e.z - z);
      if (dist < bestDist) {
        bestDist = dist;
        best = e;
      }
    }
    return best;
  }

  // ==================== VFX & CAMERA ====================

  private spawnClickMarker(x: number, z: number, color: number) {
    this.spawnRingVFX(x, z, 0.9, color, 0.32);
  }

  private spawnRingVFX(x: number, z: number, maxRadius: number, color: number, duration: number) {
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.72, 28),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.08, z);
    this.scene.add(mesh);

    this.vfxList.push({
      mesh,
      life: duration,
      maxLife: duration,
      update: (_dt, p) => {
        const s = 0.4 + p * maxRadius;
        mesh.scale.set(s, s, 1);
        (mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.85;
      },
    });
  }

  private spawnSteamPuff(x: number, z: number, facing: number) {
    const puff = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.65 })
    );
    const backX = x - Math.sin(facing) * 0.65 + (Math.random() - 0.5) * 0.5;
    const backZ = z - Math.cos(facing) * 0.65 + (Math.random() - 0.5) * 0.5;
    puff.position.set(backX, 2.1, backZ);
    this.scene.add(puff);

    this.vfxList.push({
      mesh: puff,
      life: 0.65,
      maxLife: 0.65,
      update: (dt, p) => {
        puff.position.y += dt * 2.6;
        const s = 1 + p * 2.2;
        puff.scale.set(s, s, s);
        (puff.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.6;
      },
    });
  }

  private updateVFX(dt: number) {
    for (let i = this.vfxList.length - 1; i >= 0; i--) {
      const v = this.vfxList[i];
      v.life -= dt;
      const p = 1 - Math.max(0, v.life) / v.maxLife;
      v.update(dt, p);
      if (v.life <= 0) {
        this.scene.remove(v.mesh);
        if (v.mesh instanceof THREE.Mesh) {
          v.mesh.geometry.dispose();
          if (Array.isArray(v.mesh.material)) v.mesh.material.forEach((m) => m.dispose());
          else v.mesh.material.dispose();
        }
        this.vfxList.splice(i, 1);
      }
    }
  }

  private spawnFloatingText(x: number, y: number, z: number, text: string, color: string, scale = 1.0) {
    this.floatingEvents.push({
      id: this.uid('txt'),
      x,
      y,
      z,
      text,
      color,
      life: 0.95,
      maxLife: 0.95,
      scale,
    });
  }

  private updateFloatingEvents(dt: number) {
    for (let i = this.floatingEvents.length - 1; i >= 0; i--) {
      const f = this.floatingEvents[i];
      f.life -= dt;
      f.y += dt * 1.4;
      if (f.life <= 0) this.floatingEvents.splice(i, 1);
    }
  }

  private showAnnouncement(msg: string) {
    this.announcement = msg;
    this.announcementTimer = 3.6;
  }

  private updateAimIndicators() {
    // Hover enemy ring
    const hovered = this.hoveredEnemyId ? this.findEntityById(this.hoveredEnemyId) : null;
    if (hovered && hovered.alive) {
      this.hoverTargetRing.visible = true;
      this.hoverTargetRing.position.set(hovered.x, 0.06, hovered.z);
      const s = hovered.radius * 1.1;
      this.hoverTargetRing.scale.set(s, s, 1);
    } else {
      this.hoverTargetRing.visible = false;
    }

    if (!this.aimingSlot || !this.player.alive) {
      this.aimArrowGroup.visible = false;
      this.aimCircleMesh.visible = false;
      return;
    }

    if (this.aimingSlot === 'ATTACK_MOVE') {
      this.aimArrowGroup.visible = false;
      this.aimCircleMesh.visible = true;
      this.aimCircleMesh.position.set(this.player.x, 0.06, this.player.z);
      this.aimCircleMesh.scale.set(this.player.attackRange, this.player.attackRange, 1);
      (this.aimCircleMesh.material as THREE.MeshBasicMaterial).color.setHex(0xf97316);
      return;
    }

    const aimMeta = getAimMetaForSlot(this.player, this.aimingSlot);
    if (aimMeta.castType === 'direction') {
      this.aimCircleMesh.visible = false;
      this.aimArrowGroup.visible = true;
      this.aimArrowGroup.position.set(this.player.x, 0.06, this.player.z);
      const angle = Math.atan2(this.pointerWorld.x - this.player.x, this.pointerWorld.z - this.player.z);
      this.aimArrowGroup.rotation.y = angle;
      this.aimArrowGroup.scale.set(1, 1, Math.max(2.5, aimMeta.range));
    } else {
      this.aimArrowGroup.visible = false;
      this.aimCircleMesh.visible = true;
      this.aimCircleMesh.position.set(this.player.x, 0.06, this.player.z);
      this.aimCircleMesh.scale.set(Math.max(2.5, aimMeta.range), Math.max(2.5, aimMeta.range), 1);
      (this.aimCircleMesh.material as THREE.MeshBasicMaterial).color.setHex(0x38bdf8);
    }
  }

  private updateCamera(dt: number) {
    const spaceHeld = this.keysDown.has('Space');

    if (this.cameraLocked || spaceHeld) {
      this.camTarget.x = THREE.MathUtils.damp(this.camTarget.x, this.player.x, 12, dt);
      this.camTarget.z = THREE.MathUtils.damp(this.camTarget.z, this.player.z, 12, dt);
    } else {
      // Edge-panning & arrow-key panning
      const panSpeed = 24 * dt;
      const w = this.container.clientWidth;
      const h = this.container.clientHeight;
      const margin = 16;

      if (this.keysDown.has('ArrowLeft') || (this.pointerScreen.inside && this.pointerScreen.x < margin)) {
        this.camTarget.x -= panSpeed;
      }
      if (this.keysDown.has('ArrowRight') || (this.pointerScreen.inside && this.pointerScreen.x > w - margin)) {
        this.camTarget.x += panSpeed;
      }
      if (this.keysDown.has('ArrowUp') || (this.pointerScreen.inside && this.pointerScreen.y < margin)) {
        this.camTarget.z -= panSpeed;
      }
      if (this.keysDown.has('ArrowDown') || (this.pointerScreen.inside && this.pointerScreen.y > h - margin)) {
        this.camTarget.z += panSpeed;
      }
      this.camTarget.x = THREE.MathUtils.clamp(this.camTarget.x, -45, 45);
      this.camTarget.z = THREE.MathUtils.clamp(this.camTarget.z, -45, 45);
    }

    const offsetY = 19.5 * this.camZoom;
    const offsetZ = 15.8 * this.camZoom;
    this.camera.position.set(this.camTarget.x, offsetY, this.camTarget.z + offsetZ);
    this.camera.lookAt(this.camTarget.x, 0, this.camTarget.z);

    // Keep shadow camera tightly centered on active viewport
    this.keyLight.position.set(this.camTarget.x + 22, 34, this.camTarget.z + 18);
    this.keyLight.target.position.set(this.camTarget.x, 0, this.camTarget.z);
  }

  // ==================== HUD PROJECTION & SNAPSHOT ====================

  private worldToScreen(x: number, y: number, z: number): { x: number; y: number; visible: boolean } {
    _projVec.set(x, y, z).project(this.camera);
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    return {
      x: ((_projVec.x + 1) / 2) * w,
      y: ((-_projVec.y + 1) / 2) * h,
      visible: _projVec.z >= -1 && _projVec.z <= 1,
    };
  }

  private emitHUD() {
    const moleBlindMode = this.player.championId === 'mole';
    const screenBars: UnitScreenBar[] = [];
    const pushBar = (e: CombatEntity, heightOffset: number) => {
      if (!e.alive) return;
      if (moleBlindMode && e.id !== this.player.id) return;
      const p = this.worldToScreen(e.x, e.y + heightOffset, e.z);
      if (!p.visible) return;
      const bar: UnitScreenBar = {
        id: e.id,
        kind: e.kind,
        team: e.team,
        name: e.name,
        screenX: p.x,
        screenY: p.y,
        hp: e.hp,
        maxHp: e.maxHp,
        shield: e.shield,
        airborne: e.airborneTimer > 0,
        stunned: e.stunTimer > 0,
        suppressed: e.suppressTimer > 0,
        bleedStacks: e.bleeds.reduce((s, b) => s + b.stacks, 0),
        ccImmune: e.qKnockupImmunityTimer > 0,
        markedCommand: this.player.engMarkedTargetId === e.id,
        huntMarked: e.huntMarkTimer > 0,
      };
      if (e.kind === 'champion') {
        const c = e as ChampionUnit;
        bar.level = c.level;
        bar.resource = c.resource;
        bar.maxResource = c.maxResource;
        bar.resourceColor = CHAMPIONS[c.championId].resourceColor;
        bar.inShell = c.rakuInShell;
        bar.shellHp = c.rakuShellHp;
        bar.shellMaxHp = c.rakuShellMaxHp;
        bar.shellTimer = c.rakuShellTimer;
      }
      screenBars.push(bar);
    };

    pushBar(this.player, 3.0);
    pushBar(this.enemyChamp, 3.0);
    for (const m of this.minions) pushBar(m, 1.8);
    for (const t of this.turrets) pushBar(t, 5.6);
    for (const n of this.nexuses) pushBar(n, 4.3);
    for (const d of this.dummies) pushBar(d, 2.7);
    for (const es of this.engStructures) pushBar(es, 2.5);
    for (const er of this.engRobots) pushBar(er, 1.8);
    for (const ea of this.engAutomatons) pushBar(ea, 3.2);

    const floatingTexts = this.floatingEvents
      .map((f) => {
        const p = this.worldToScreen(f.x, f.y, f.z);
        return {
          id: f.id,
          screenX: p.x,
          screenY: p.y,
          text: f.text,
          color: f.color,
          opacity: Math.min(1, f.life / 0.35),
          scale: f.scale ?? 1,
        };
      })
      .filter((f) => f.screenX >= -50 && f.screenX <= this.container.clientWidth + 50);

    const minimapEntities: HUDState['minimapEntities'] = [];
    if (this.player.alive) {
      minimapEntities.push({ id: this.player.id, kind: 'champion', team: 'blue', x: this.player.x, z: this.player.z, isPlayer: true });
    }
    if (!moleBlindMode) {
      if (this.enemyChamp.alive) {
        minimapEntities.push({ id: this.enemyChamp.id, kind: 'champion', team: 'red', x: this.enemyChamp.x, z: this.enemyChamp.z });
      }
      for (const m of this.minions) if (m.alive) minimapEntities.push({ id: m.id, kind: 'minion', team: m.team, x: m.x, z: m.z });
      for (const es of this.engStructures) if (es.alive) minimapEntities.push({ id: es.id, kind: 'structure', team: es.team, x: es.x, z: es.z });
    }
    for (const t of this.turrets) if (t.alive) minimapEntities.push({ id: t.id, kind: 'turret', team: t.team, x: t.x, z: t.z });
    for (const n of this.nexuses) if (n.alive) minimapEntities.push({ id: n.id, kind: 'nexus', team: n.team, x: n.x, z: n.z });
    for (const s of this.stuckShurikens) minimapEntities.push({ id: s.id, kind: 'shuriken', team: s.team, x: s.x, z: s.z });

    const pDef = CHAMPIONS[this.player.championId];
    const activeAbilities = resolveActiveAbilitiesHUD(this.getKitContext(), this.player);

    const buffs: Array<{ label: string; remaining: number; color: string }> = [];
    if (this.player.golemQTimer > 0) buffs.push({ label: 'Q Suspensor', remaining: this.player.golemQTimer, color: '#fbbf24' });
    if (this.player.golemETimer > 0) buffs.push({ label: 'E Sobrecarga', remaining: this.player.golemETimer, color: '#38bdf8' });
    if (this.player.golemArmorBuffTimer > 0) {
      buffs.push({ label: `Sucata x${this.player.golemArmorStacks}`, remaining: this.player.golemArmorBuffTimer, color: '#f59e0b' });
    }
    if (this.player.rakuETimer > 0) buffs.push({ label: 'E Lâminas', remaining: this.player.rakuETimer, color: '#14b8a6' });
    const stuck = this.getActiveShurikenFor(this.player.id);
    if (stuck) buffs.push({ label: 'Shuriken (W)', remaining: stuck.lifeRemaining, color: '#2dd4bf' });
    if (this.player.taigaWShieldActive) buffs.push({ label: 'W Guardiã', remaining: this.player.shieldTimer, color: '#fbbf24' });
    if (this.player.zombieMountTimer > 0) buffs.push({ label: 'Montaria Espectral', remaining: this.player.zombieMountTimer, color: '#38bdf8' });
    if (this.player.zombieUltTimer > 0) buffs.push({ label: 'Legião (R)', remaining: this.player.zombieUltTimer, color: '#84cc16' });
    if (this.player.zombieEnchantTimer > 0 && this.player.zombieEnchant !== 'none') {
      buffs.push({ label: `Encanto: ${this.player.zombieEnchant}`, remaining: this.player.zombieEnchantTimer, color: '#a855f7' });
    }
    if (this.player.martinsWGuardTimer > 0) buffs.push({ label: 'Guarda de Ferro', remaining: this.player.martinsWGuardTimer, color: '#38bdf8' });
    if (this.player.berserkFury > 0) buffs.push({ label: `Fúria x${this.player.berserkFury}`, remaining: this.player.berserkFuryTimer, color: '#ef4444' });

    this.onHUDUpdate({
      matchTime: this.matchTime,
      gameOver: this.gameOver,
      winner: this.winner,
      blueKills: this.blueKills,
      redKills: this.redKills,
      cameraLocked: this.cameraLocked,
      quickCast: this.quickCast,
      aimingSlot: this.aimingSlot,
      player: {
        championId: this.player.championId,
        name: this.player.name,
        title: pDef.title,
        level: this.player.level,
        xp: this.player.xp,
        xpToNext: this.player.xpToNext,
        hp: this.player.hp,
        maxHp: this.player.maxHp,
        shield: this.player.shield,
        resource: this.player.resource,
        maxResource: this.player.maxResource,
        resourceName: pDef.resourceName,
        resourceColor: pDef.resourceColor,
        ad: this.player.ad,
        armor: this.player.armor,
        moveSpeed: this.player.moveSpeed,
        attackSpeed: this.player.attackSpeed,
        gold: this.player.gold,
        kills: this.player.kills,
        deaths: this.player.deaths,
        cs: this.player.cs,
        alive: this.player.alive,
        respawnTimer: this.player.respawnTimer,
        recallTimer: this.player.recallTimer,
        skillPoints: this.player.skillPoints,
        abilityRanks: { ...this.player.abilityRanks },
        cooldowns: { ...this.player.cooldowns },
        activeAbilities,
        passiveCooldown: this.player.passiveCooldown,
        assimilatedPassives: [...this.player.mimicAssimilatedPassives],
        summonerCooldowns: { ...this.player.summonerCooldowns },
        items: [...this.player.items],
        buffs,
        hasStuckShuriken: !!stuck,
        ridingR: this.player.rakuRidingR,
        inShell: this.player.rakuInShell,
        shellTimer: this.player.rakuShellTimer,
        taigaEssence: this.player.taigaEssence,
        taigaTigerForm: this.player.taigaTigerForm,
        zombieWeapon: this.player.zombieWeapon,
        zombieEnchant: this.player.zombieEnchant,
        monkSandCharges: this.player.monkSandCharges,
        berserkFury: this.player.berserkFury,
        martinsCadence: this.player.martinsCadence,
      },
      enemy: {
        championId: this.enemyChamp.championId,
        name: this.enemyChamp.name,
        level: this.enemyChamp.level,
        hp: this.enemyChamp.hp,
        maxHp: this.enemyChamp.maxHp,
        kills: this.enemyChamp.kills,
        deaths: this.enemyChamp.deaths,
        cs: this.enemyChamp.cs,
        alive: this.enemyChamp.alive,
        respawnTimer: this.enemyChamp.respawnTimer,
        items: [...this.enemyChamp.items],
      },
      screenBars,
      floatingTexts,
      moleBlindMode,
      sonarBlips: this.sonarBlips.map((b) => ({ ...b })),
      scentMarkers: this.scentMarkers.map((m) => ({ ...m })),
      minimapEntities,
      cameraTarget: { x: this.camTarget.x, z: this.camTarget.z },
      announcement: this.announcement,
    });
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    const dom = this.renderer.domElement;
    window.removeEventListener('resize', this.handleResizeBound);
    dom.removeEventListener('mousemove', this.handleMouseMoveBound);
    dom.removeEventListener('mousedown', this.handleMouseDownBound);
    window.removeEventListener('mouseup', this.handleMouseUpBound);
    dom.removeEventListener('contextmenu', this.handleContextMenuBound);
    dom.removeEventListener('wheel', this.handleWheelBound);
    window.removeEventListener('keydown', this.handleKeyDownBound);
    window.removeEventListener('keyup', this.handleKeyUpBound);
    dom.removeEventListener('webglcontextlost', this.handleContextLostBound);

    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
    this.renderer.dispose();
    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }
}
