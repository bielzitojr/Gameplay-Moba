import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  AbilitySlot,
  ArcaneEnchant,
  ChampionId,
  ChampionUnit,
  CombatEntity,
  DevAbilityTune,
  DevAnimPreviewState,
  DevAttachmentItem,
  DevHitLogEntry,
  DevModelViewerState,
  DevStudioState,
  DevTransformOffset,
  DreamDimensionZone,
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
  ProjectileKind,
  SandZone,
  ScentMarker,
  ScrapPiece,
  ShopItem,
  SonarBlip,
  StuckShuriken,
  Team,
  TrainingOptions,
  TurretUnit,
  UnitScreenBar,
} from './types';
import { CHAMPIONS, SHOP_ITEMS, XP_TABLE } from './champions';
import { createProceduralTextures, ProceduralTextures } from './textures';
import {
  collectChampionAttachments,
  computeBipedVfxAnchors,
  createChampionModelById,
  createDummyModel,
  createEmptyBipedVfxAnchors,
  createMinionModel,
  createNexusModel,
  createScrapMesh,
  createShurikenMesh,
  createTurretModel,
  DummyRig,
  resetDevObjectTransform,
  setChampionWireframe,
} from './models';
import {
  animateChampionRig,
  applyArianaDrowsy,
  applyChampionAutoAttackOnHit,
  applyPassiveAndKitOnDamageTaken,
  cancelGolemHitReaction,
  DevAnimOverride,
  DevForceForms,
  EngineKitContext,
  executeChampionAbility,
  getAimMetaForSlot,
  getEffectiveSlotSource,
  getPassiveRange,
  hasActiveArianaDream,
  hasPassive,
  isChampionHardCC,
  onChampionDamageDealt,
  onChampionTakedown,
  resolveActiveAbilitiesHUD,
  runChampionCombatAI,
  triggerBasicAttackAnim,
  triggerChampionAnim,
  triggerGolemHitReaction,
  updateChampionKitTick,
  updateEngineerUnitsAndZones,
} from './kits';
import { ArenaMap, buildMobaArena } from './map';
import { soundEngine } from './audio';
import { BloodVfxSystem } from './vfx/bloodVfx';
import { ZacVfxSystem } from './vfx/zacVfx';
import { GolemVfxSystem } from './vfx/golemVfx';
import { EngineerProjectileTheme, EngineerVfxSystem } from './vfx/engineerVfx';
import { MoleVfxSystem } from './vfx/moleVfx';
import { TaigaVfxSystem } from './vfx/taigaVfx';
import { ZombieKingVfxSystem } from './vfx/zombieKingVfx';
import { ArianaVfxSystem } from './vfx/arianaVfx';

interface VisualVFX {
  mesh: THREE.Object3D;
  life: number;
  maxLife: number;
  update: (dt: number, progress: number) => void;
}

interface ProjectilePathIndicator {
  group: THREE.Group;
  corridorGroup: THREE.Group;
  endGroup: THREE.Group;
  materials: THREE.MeshBasicMaterial[];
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
  private enemyChampions: ChampionUnit[] = [];
  private activeTrainingEnemyId: string | null = null;
  private minions: MinionUnit[] = [];
  private turrets: TurretUnit[] = [];
  private nexuses: NexusUnit[] = [];
  private dummies: DummyUnit[] = [];
  private engStructures: EngineerStructure[] = [];
  private engRobots: EngineerRobot[] = [];
  private engAutomatons: EngineerAutomaton[] = [];
  private sandZones: SandZone[] = [];
  private dreamDimensions: DreamDimensionZone[] = [];
  private scraps: ScrapPiece[] = [];
  private stuckShurikens: StuckShuriken[] = [];
  private projectiles: Projectile[] = [];
  private sonarBlips: SonarBlip[] = [];
  private scentMarkers: ScentMarker[] = [];
  private vfxList: VisualVFX[] = [];
  private floatingEvents: FloatingEvent[] = [];
  private bloodVfx!: BloodVfxSystem;
  private zacVfx!: ZacVfxSystem;
  private golemVfx!: GolemVfxSystem;
  private golemAnchors = createEmptyBipedVfxAnchors();
  private engineerVfx!: EngineerVfxSystem;
  private moleVfx!: MoleVfxSystem;
  private taigaVfx!: TaigaVfxSystem;
  private zombieKingVfx!: ZombieKingVfxSystem;
  private arianaVfx!: ArianaVfxSystem;

  // Ground Indicators (LoL Skillshot / Range / AoE Preview)
  private aimArrowGroup!: THREE.Group;
  private aimArrowShaftGroup!: THREE.Group;
  private aimArrowTip!: THREE.Mesh;
  private aimArrowEndBar!: THREE.Mesh;
  private aimCircleMesh!: THREE.Mesh;
  private aimCircleFillMesh!: THREE.Mesh;
  private aimTargetAoeGroup!: THREE.Group;
  private hoverTargetRing!: THREE.Mesh;
  private projectileIndicators = new Map<string, ProjectilePathIndicator>();

  // Match State
  private mode: GameMode;
  private trainingOptions: TrainingOptions = {
    combatChampionId: null,
    zeroCooldowns: false,
    spawnMinions: false,
    enemyLevel: 12,
  };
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
  private heldCastSlot: AbilitySlot | null = null;
  private hoveredHudSlot: AbilitySlot | 'P' | null = null;
  private cancelledHeldSlots = new Set<AbilitySlot>();
  private camTarget = new THREE.Vector3(-34, 0, 34);
  private camZoom = 1.0;
  private pointerScreen = { x: 0, y: 0, inside: false };
  private pointerWorld = { x: 0, z: 0 };
  private hoveredEnemyId: string | null = null;
  private keysDown = new Set<string>();
  private ctrlHeld = false;
  private middlePanning = false;
  private devStudioOrbitDragging = false;

  // Dev Calibration Studio State (Training Mode)
  private devPaused = false;
  private devTimeScale = 1.0;
  private devGodMode = false;
  private devProjectileSpeedMult = 1.0;
  private devProjectileKindSpeeds: Record<ProjectileKind, number> = {
    auto: 15,
    turret: 18,
    raku_q: 25,
    raku_r: 18.5,
    zombie_trident: 22,
    ariana_e: 11.5,
  };
  private devAbilityOverrides: Partial<Record<ChampionId, Partial<Record<AbilitySlot, Partial<DevAbilityTune>>>>> = {};
  private devModelViewer: DevModelViewerState = {
    studioCamera: false,
    targetUnit: 'player',
    inspectedEnemyChampId: undefined,
    turntable: false,
    orbitYaw: 0.45,
    orbitPitch: 0.3,
    orbitDistance: 5.4,
    wireframe: false,
    showBones: false,
    showHitboxes: false,
    showAxes: false,
    forcedTaigaForm: 'auto',
    forcedRakuShell: 'auto',
    forcedZombieWeapon: 'auto',
    forcedZombieMount: 'auto',
  };
  private devAnimPreview: DevAnimPreviewState = {
    active: false,
    action: 'idle',
    loop: true,
    speed: 1.0,
    paused: false,
    progress: 0,
    withVfx: true,
  };
  private devPerChampModel: Partial<
    Record<
      ChampionId,
      Pick<
        DevModelViewerState,
        | 'wireframe'
        | 'showBones'
        | 'showHitboxes'
        | 'showAxes'
        | 'forcedTaigaForm'
        | 'forcedRakuShell'
        | 'forcedZombieWeapon'
        | 'forcedZombieMount'
      >
    >
  > = {};
  private devPerChampAnim: Partial<Record<ChampionId, DevAnimPreviewState>> = {};
  private devSelectedAttachmentKey: string | null = 'rightHandSocket';
  private devShowSocketProbe = false;
  private devTelemetrySamples: Array<{ time: number; dmg: number }> = [];
  private devRecentHits: DevHitLogEntry[] = [];
  private devTotalDamage = 0;
  private devPeakHit = 0;
  private devHitCount = 0;
  private devSkeletonHelper: THREE.SkeletonHelper | null = null;
  private devSkeletonTargetMesh: THREE.Object3D | null = null;
  private devAxesHelper: THREE.AxesHelper | null = null;
  private devSocketProbeGroup: THREE.Group | null = null;
  private devHitboxGroup: THREE.Group | null = null;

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
      mode === 'training'
        ? 'Espaço de Dev ativo: calibre modelos, animações, VFX e atributos.'
        : 'Bem-vindo à Arena! Tropas avançam em breve.'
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

    // Aiming Indicator Meshes (depthTest=false & high renderOrder so map bridges/platforms/walls never obscure them)
    this.aimArrowGroup = new THREE.Group();
    this.aimArrowShaftGroup = new THREE.Group();
    const shaft = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 1),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
        depthTest: false,
      })
    );
    shaft.rotation.x = -Math.PI / 2;
    shaft.position.set(0, 0, 0.5);
    shaft.renderOrder = 40;

    const railGeom = new THREE.PlaneGeometry(0.08, 1);
    const leftRail = new THREE.Mesh(
      railGeom,
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        depthWrite: false,
        depthTest: false,
      })
    );
    leftRail.rotation.x = -Math.PI / 2;
    leftRail.position.set(-0.575, 0.005, 0.5);
    leftRail.renderOrder = 40;

    const rightRail = new THREE.Mesh(
      railGeom,
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        depthWrite: false,
        depthTest: false,
      })
    );
    rightRail.rotation.x = -Math.PI / 2;
    rightRail.position.set(0.575, 0.005, 0.5);
    rightRail.renderOrder = 40;

    this.aimArrowShaftGroup.add(shaft, leftRail, rightRail);

    const tipGeom = new THREE.BufferGeometry();
    tipGeom.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-0.92, 0.01, 0, 0.92, 0.01, 0, 0, 0.01, 1.15], 3)
    );
    tipGeom.computeVertexNormals();
    this.aimArrowTip = new THREE.Mesh(
      tipGeom,
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
        depthTest: false,
      })
    );
    this.aimArrowTip.renderOrder = 40;

    this.aimArrowEndBar = new THREE.Mesh(
      new THREE.PlaneGeometry(1.7, 0.11),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
        depthTest: false,
      })
    );
    this.aimArrowEndBar.rotation.x = -Math.PI / 2;
    this.aimArrowEndBar.renderOrder = 40;

    this.aimArrowGroup.add(this.aimArrowShaftGroup, this.aimArrowTip, this.aimArrowEndBar);
    this.aimArrowGroup.visible = false;
    this.scene.add(this.aimArrowGroup);

    this.aimCircleMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.972, 1.0, 64),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
        depthTest: false,
      })
    );
    this.aimCircleMesh.rotation.x = -Math.PI / 2;
    this.aimCircleMesh.position.y = 0.08;
    this.aimCircleMesh.renderOrder = 39;
    this.aimCircleMesh.visible = false;
    this.scene.add(this.aimCircleMesh);

    this.aimCircleFillMesh = new THREE.Mesh(
      new THREE.CircleGeometry(0.972, 64),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.075,
        depthWrite: false,
        depthTest: false,
      })
    );
    this.aimCircleFillMesh.rotation.x = -Math.PI / 2;
    this.aimCircleFillMesh.position.y = 0.075;
    this.aimCircleFillMesh.renderOrder = 38;
    this.aimCircleFillMesh.visible = false;
    this.scene.add(this.aimCircleFillMesh);

    this.aimTargetAoeGroup = new THREE.Group();
    const aoeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.93, 1.0, 44),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        depthTest: false,
      })
    );
    aoeRing.rotation.x = -Math.PI / 2;
    aoeRing.renderOrder = 39;
    const aoeFill = new THREE.Mesh(
      new THREE.CircleGeometry(0.93, 44),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
        depthTest: false,
      })
    );
    aoeFill.rotation.x = -Math.PI / 2;
    aoeFill.renderOrder = 38;
    this.aimTargetAoeGroup.add(aoeRing, aoeFill);
    this.aimTargetAoeGroup.position.y = 0.085;
    this.aimTargetAoeGroup.visible = false;
    this.scene.add(this.aimTargetAoeGroup);

    this.hoverTargetRing = new THREE.Mesh(
      new THREE.RingGeometry(1.1, 1.32, 28),
      new THREE.MeshBasicMaterial({
        color: 0xef4444,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        depthTest: false,
      })
    );
    this.hoverTargetRing.rotation.x = -Math.PI / 2;
    this.hoverTargetRing.position.y = 0.08;
    this.hoverTargetRing.renderOrder = 39;
    this.hoverTargetRing.visible = false;
    this.scene.add(this.hoverTargetRing);

    this.bloodVfx = new BloodVfxSystem(this.scene, { groundY: 0.04 });
    this.zacVfx = new ZacVfxSystem(this.scene, this.bloodVfx);
    this.golemVfx = new GolemVfxSystem(this.scene);
    this.engineerVfx = new EngineerVfxSystem(this.scene);
    this.moleVfx = new MoleVfxSystem(this.scene);
    this.taigaVfx = new TaigaVfxSystem(this.scene);
    this.zombieKingVfx = new ZombieKingVfxSystem(this.scene);
    this.arianaVfx = new ArianaVfxSystem(this.scene);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  private initEntities(playerChampionId: ChampionId) {
    const allIds = Object.keys(CHAMPIONS) as ChampionId[];
    const pSpawn = this.mode === 'training' ? { x: -12, z: 12 } : this.map.blueSpawn;
    this.player = this.createChampion(playerChampionId, 'blue', true, pSpawn.x, pSpawn.z);
    this.camTarget.set(this.player.x, 0, this.player.z);

    if (this.mode === 'training') {
      // Modo Treino: todas as habilidades do jogador habilitadas e no nível máximo!
      this.applyLevelAndMaxSkills(this.player, 12, true);
      this.player.gold = 3500;

      // Posicionar TODOS os campeões do jogo parados fora da lane (clareira noroeste)
      const invSqrt2 = Math.SQRT1_2;
      const uValues = [-23, -19, -15, -11, -7];
      const vValues = [16.5, 21.0, 25.5];
      allIds.forEach((cid, idx) => {
        const row = Math.floor(idx / uValues.length);
        const col = idx % uValues.length;
        const u = uValues[col];
        const v = vValues[row] ?? 16.5 + row * 4.5;
        const clampedPos = this.clampToWalkable(
          (u - v) * invSqrt2,
          (-u - v) * invSqrt2,
          1.0
        );
        const bot = this.createChampion(cid, 'red', false, clampedPos.x, clampedPos.z);
        bot.facing = Math.PI * 0.25;
        bot.trainingHomePos = { x: clampedPos.x, z: clampedPos.z };
        bot.trainingRegenDelay = 0;
        this.applyLevelAndMaxSkills(bot, this.trainingOptions.enemyLevel, true);
        this.enemyChampions.push(bot);
      });
      this.activeTrainingEnemyId = null;

      this.createTrainingDummy(-4, -3);
      this.createTrainingDummy(3, 4);
    } else {
      const rivalPool = allIds.filter((id) => id !== playerChampionId);
      const enemyChampionId: ChampionId = rivalPool[Math.floor(Math.random() * rivalPool.length)] ?? 'iron_golem';
      const eSpawn = this.map.redSpawn;
      const rival = this.createChampion(enemyChampionId, 'red', false, eSpawn.x, eSpawn.z);
      this.enemyChampions.push(rival);
      this.activeTrainingEnemyId = rival.id;
    }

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
  }

  private applyLevelAndMaxSkills(champ: ChampionUnit, level: number, maxAllTraining = false) {
    const lv = Math.max(1, Math.min(18, level));
    champ.level = lv;
    champ.xp = 0;
    champ.xpToNext = XP_TABLE[Math.min(11, lv - 1)] ?? 3500;
    if (maxAllTraining) {
      champ.abilityRanks = { Q: 5, W: 5, E: 5, R: 3 };
      champ.skillPoints = 0;
    } else {
      champ.abilityRanks = {
        Q: Math.min(5, Math.ceil(lv / 2)),
        W: Math.min(5, Math.ceil((lv - 1) / 2)),
        E: Math.min(5, Math.ceil((lv - 2) / 2)),
        R: lv >= 11 ? 3 : lv >= 6 ? 2 : 1,
      };
      champ.skillPoints = 0;
    }
    this.recalculateStats(champ);
    champ.hp = champ.maxHp;
    champ.resource = champ.maxResource;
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
      magicResist: 30,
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
      rootTimer: 0,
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
      drowsyTimer: 0,
      drowsySourceId: null,
      drowsyCastTag: null,
      sleepTimer: 0,
      sleepImmunityTimer: 0,
      mrShredTimer: 0,
      mrShredAmount: 0,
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
      golemQAnimTimer: 0,
      golemQPeakFired: false,
      golemWTimer: 0,
      golemWDir: { x: 0, z: 0 },
      golemWHitIds: new Set(),
      golemETimer: 0,
      golemEAnimTimer: 0,
      golemEPeakFired: false,
      golemEShieldPop: 0,
      golemESteamTimer: 0,
      golemArmorBuffTimer: 0,
      golemArmorStacks: 0,
      golemScrapDropCooldown: 0,
      golemRAnimTimer: 0,
      golemHitTimer: 0,
      golemHitDuration: 0.28,
      golemHitDirX: 0,
      golemHitDirZ: 1,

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
      rakuQCharges: 3,
      rakuQRechargeTimer: 0,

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

      arianaButterflyId: null,
      arianaRZoneId: null,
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
      magicResist: 35,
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
      rootTimer: 0,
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
      drowsyTimer: 0,
      drowsySourceId: null,
      drowsyCastTag: null,
      sleepTimer: 0,
      sleepImmunityTimer: 0,
      mrShredTimer: 0,
      mrShredAmount: 0,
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
      magicResist: 20,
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
      rootTimer: 0,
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
      drowsyTimer: 0,
      drowsySourceId: null,
      drowsyCastTag: null,
      sleepTimer: 0,
      sleepImmunityTimer: 0,
      mrShredTimer: 0,
      mrShredAmount: 0,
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
      magicResist: 25,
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
      rootTimer: 0,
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
      drowsyTimer: 0,
      drowsySourceId: null,
      drowsyCastTag: null,
      sleepTimer: 0,
      sleepImmunityTimer: 0,
      mrShredTimer: 0,
      mrShredAmount: 0,
      bleeds: [],
      huntMarkTimer: 0,
      mesh: group,
      hitFlashTimer: 0,
      regenDelayTimer: 0,
      hitAnimTimer: 0,
      critAnimTimer: 0,
      lastHitDirX: 0,
      lastHitDirZ: 1,
      deathAnimTimer: 0,
      deathDirX: 0,
      deathDirZ: 1,
      rebirthAnimTimer: 0,
      wasAirborne: false,
      landBounceTimer: 0,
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
          magicResist: mType === 'melee' ? 8 : 4,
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
          rootTimer: 0,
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
          drowsyTimer: 0,
          drowsySourceId: null,
          drowsyCastTag: null,
          sleepTimer: 0,
          sleepImmunityTimer: 0,
          mrShredTimer: 0,
          mrShredAmount: 0,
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
    champ.magicResist = Math.round(30 + lvl * 1.5);

    let msMult = 1;
    if (champ.golemETimer > 0) msMult += 0.35;
    if (champ.rakuETimer > 0) msMult -= 0.30;
    if (champ.moleRBurrowTimer > 0) msMult += 0.45;
    if (champ.taigaTigerForm) msMult += 0.12;
    if (champ.zombieMountTimer > 0) msMult += 0.48;
    if (champ.martinsWGuardTimer > 0) msMult -= 0.25;
    if (champ.slowTimer > 0) msMult -= champ.slowAmount;
    const inHostileDream = this.dreamDimensions.some(
      (d) => d.lifeRemaining > 0 && d.team !== champ.team && Math.hypot(champ.x - d.x, champ.z - d.z) <= d.radius
    );
    if (inHostileDream) msMult -= 0.25;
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
    this.heldCastSlot = null;
    this.cancelledHeldSlots.clear();
  }

  public setHoveredAbilitySlot(slot: AbilitySlot | 'P' | null) {
    this.hoveredHudSlot = slot;
  }

  public panCameraTo(x: number, z: number) {
    this.cameraLocked = false;
    this.camTarget.x = THREE.MathUtils.clamp(x, -45, 45);
    this.camTarget.z = THREE.MathUtils.clamp(z, -45, 45);
  }

  public triggerAbilityFromUI(slot: AbilitySlot) {
    soundEngine.unlock();
    this.handleAbilityKey(slot, true);
  }

  public triggerSummonerFromUI(key: 'D' | 'F') {
    soundEngine.unlock();
    this.castSummonerSpell(key);
  }

  public triggerRecallFromUI() {
    soundEngine.unlock();
    this.startRecall(this.player);
  }

  public setTrainingPlayerChampion(championId: ChampionId) {
    if (this.mode !== 'training') return;
    if (this.player.championId === championId) return;

    const old = this.player;
    const spawnPos = old.alive ? { x: old.x, z: old.z } : { x: -12, z: 12 };
    const prevFacing = old.facing;
    const prevGold = old.gold;
    const prevKills = old.kills;
    const prevDeaths = old.deaths;
    const prevCs = old.cs;
    const prevItems = [...old.items];
    const prevLevel = old.level;

    // Release any active grabs / suppressions held by old player
    for (const id of [old.berserkGrabbedTargetId, old.berserkRTargetId, old.moleRGrabbedId]) {
      if (id) {
        const tgt = this.findEntityById(id);
        if (tgt) {
          tgt.grabbedById = null;
          tgt.suppressTimer = 0;
          tgt.suppressedById = null;
        }
      }
    }

    // Remove old player meshes & owned summons/projectiles/zones
    this.scene.remove(old.mesh);
    for (const zm of old.zombieHordeMeshes) this.scene.remove(zm);
    this.clearStuckShurikensFor(old.id);
    for (let i = this.scraps.length - 1; i >= 0; i--) {
      if (this.scraps[i].ownerId === old.id) {
        this.scene.remove(this.scraps[i].mesh);
        this.scraps.splice(i, 1);
      }
    }
    for (let i = this.engStructures.length - 1; i >= 0; i--) {
      if (this.engStructures[i].ownerId === old.id) {
        this.scene.remove(this.engStructures[i].mesh);
        this.engStructures.splice(i, 1);
      }
    }
    for (let i = this.engRobots.length - 1; i >= 0; i--) {
      if (this.engRobots[i].ownerId === old.id) {
        this.scene.remove(this.engRobots[i].mesh);
        this.engRobots.splice(i, 1);
      }
    }
    for (let i = this.engAutomatons.length - 1; i >= 0; i--) {
      if (this.engAutomatons[i].ownerId === old.id) {
        this.scene.remove(this.engAutomatons[i].mesh);
        this.engAutomatons.splice(i, 1);
      }
    }
    for (let i = this.sandZones.length - 1; i >= 0; i--) {
      if (this.sandZones[i].ownerId === old.id) {
        this.scene.remove(this.sandZones[i].mesh);
        this.sandZones.splice(i, 1);
      }
    }
    for (let i = this.dreamDimensions.length - 1; i >= 0; i--) {
      if (this.dreamDimensions[i].ownerId === old.id) {
        this.dreamDimensions.splice(i, 1);
      }
    }
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      if (this.projectiles[i].ownerId === old.id) {
        this.scene.remove(this.projectiles[i].mesh);
        this.projectiles.splice(i, 1);
      }
    }
    for (const t of this.turrets) {
      if (t.hijackOwnerId === old.id) {
        t.team = t.originalTeam;
        t.hijackOwnerId = null;
        t.hijackTimer = 0;
      }
    }
    this.sonarBlips = [];
    this.scentMarkers = [];

    const nextPlayer = this.createChampion(championId, 'blue', true, spawnPos.x, spawnPos.z);
    nextPlayer.facing = prevFacing;
    nextPlayer.gold = prevGold;
    nextPlayer.kills = prevKills;
    nextPlayer.deaths = prevDeaths;
    nextPlayer.cs = prevCs;
    nextPlayer.items = prevItems;
    this.applyLevelAndMaxSkills(nextPlayer, prevLevel, true);

    this.player = nextPlayer;
    this.aimingSlot = null;
    this.heldCastSlot = null;
    this.cancelledHeldSlots.clear();
    this.hoveredEnemyId = null;
    this.devSkeletonTargetMesh = null;
    this.loadPerChampDevState(this.getInspectedChampion());
    this.zacVfx.clear();
    this.golemVfx.clear();
    this.engineerVfx.clear();
    this.moleVfx.clear();
    this.taigaVfx.clear();
    this.zombieKingVfx.clear();
    this.arianaVfx.clear();
    for (const ec of this.enemyChampions) {
      if (ec.alive) this.recalculateStats(ec);
    }

    this.syncDevVisualGizmos();
    this.spawnRingVFX(nextPlayer.x, nextPlayer.z, 2.8, 0x38bdf8, 0.55);
    soundEngine.playLevelUp();
    this.showAnnouncement(`Campeão alterado para ${nextPlayer.name}!`);
    this.emitHUD();
  }

  public setTrainingCombatChampion(championId: ChampionId | null) {
    if (this.mode !== 'training') return;

    // Return previous combat opponent to its idle off-lane position
    if (this.activeTrainingEnemyId) {
      const prev = this.enemyChampions.find((e) => e.id === this.activeTrainingEnemyId);
      if (prev) {
        this.resetTrainingChampToHome(prev);
      }
    }

    this.trainingOptions.combatChampionId = championId;

    if (!championId) {
      this.activeTrainingEnemyId = null;
      this.showAnnouncement('Combate pausado: todos os campeões parados fora da lane.');
      this.emitHUD();
      return;
    }

    const next = this.enemyChampions.find((e) => e.championId === championId);
    if (!next) return;

    this.activeTrainingEnemyId = next.id;
    next.alive = true;
    next.mesh.visible = true;
    next.attackTargetId = null;
    next.moveTarget = null;
    next.bleeds = [];
    next.stunTimer = 0;
    next.suppressTimer = 0;
    next.airborneTimer = 0;
    next.thrownTimer = 0;
    next.drowsyTimer = 0;
    next.drowsySourceId = null;
    next.drowsyCastTag = null;
    next.sleepTimer = 0;
    next.sleepImmunityTimer = 0;
    next.mrShredTimer = 0;
    next.mrShredAmount = 0;
    next.rakuInShell = false;
    next.golemHitTimer = 0;
    next.cooldowns = { Q: 0, W: 0, E: 0, R: 0 };
    this.applyLevelAndMaxSkills(next, this.trainingOptions.enemyLevel, true);

    // Move opponent into the center lane duel area if parked far away
    const distPlayer = Math.hypot(this.player.x - 6, this.player.z + 6);
    next.x = distPlayer < 2.5 ? 2 : 6;
    next.z = distPlayer < 2.5 ? -2 : -6;
    next.y = 0;
    next.facing = Math.atan2(this.player.x - next.x, this.player.z - next.z);
    this.spawnRingVFX(next.x, next.z, 2.8, 0xef4444, 0.55);
    soundEngine.playTeleportSlash();
    this.showAnnouncement(`${next.name} entrou em combate!`);
    this.emitHUD();
  }

  public setTrainingEnemyLevel(level: number) {
    if (this.mode !== 'training') return;
    const clamped = Math.max(1, Math.min(18, level));
    this.trainingOptions.enemyLevel = clamped;
    for (const enemy of this.enemyChampions) {
      this.applyLevelAndMaxSkills(enemy, clamped, true);
    }
    this.emitHUD();
  }

  public toggleTrainingZeroCooldowns() {
    if (this.mode !== 'training') return;
    this.trainingOptions.zeroCooldowns = !this.trainingOptions.zeroCooldowns;
    if (this.trainingOptions.zeroCooldowns) {
      this.player.cooldowns = { Q: 0, W: 0, E: 0, R: 0 };
      this.player.summonerCooldowns = { D: 0, F: 0 };
      this.player.passiveCooldown = 0;
      this.player.rakuQCharges = 3;
      this.player.rakuQRechargeTimer = 0;
      this.player.resource = this.player.maxResource;
    }
    this.emitHUD();
  }

  public toggleTrainingMinions() {
    if (this.mode !== 'training') return;
    this.trainingOptions.spawnMinions = !this.trainingOptions.spawnMinions;
    if (this.trainingOptions.spawnMinions) {
      this.waveTimer = 0.2;
    } else {
      for (const m of this.minions) {
        this.scene.remove(m.mesh);
      }
      this.minions = [];
    }
    this.emitHUD();
  }

  public trainingQuickAction(action: 'heal' | 'reset_cd' | 'add_gold' | 'reset_positions') {
    if (this.mode !== 'training') return;
    if (action === 'heal') {
      this.player.alive = true;
      this.player.mesh.visible = true;
      this.player.hp = this.player.maxHp;
      this.player.resource = this.player.maxResource;
      this.player.bleeds = [];
      this.spawnRingVFX(this.player.x, this.player.z, 2.2, 0x22c55e, 0.45);
      for (const ec of this.enemyChampions) {
        ec.alive = true;
        ec.mesh.visible = true;
        ec.hp = ec.maxHp;
        ec.resource = ec.maxResource;
        ec.bleeds = [];
      }
    } else if (action === 'reset_cd') {
      this.player.cooldowns = { Q: 0, W: 0, E: 0, R: 0 };
      this.player.summonerCooldowns = { D: 0, F: 0 };
      this.player.passiveCooldown = 0;
      this.player.rakuQCharges = 3;
      this.player.rakuQRechargeTimer = 0;
      this.player.resource = this.player.maxResource;
      this.spawnRingVFX(this.player.x, this.player.z, 2.0, 0x38bdf8, 0.4);
    } else if (action === 'add_gold') {
      this.player.gold += 3000;
      soundEngine.playGoldChime();
      this.spawnFloatingText(this.player.x, 2.6, this.player.z, '+3000 Ouro', '#fbbf24', 1.1);
    } else if (action === 'reset_positions') {
      this.player.alive = true;
      this.player.mesh.visible = true;
      this.player.x = -12;
      this.player.z = 12;
      this.player.y = 0;
      this.player.moveTarget = null;
      this.player.attackTargetId = null;
      this.player.hp = this.player.maxHp;
      this.player.resource = this.player.maxResource;
      for (const ec of this.enemyChampions) {
        if (ec.id === this.activeTrainingEnemyId) {
          ec.alive = true;
          ec.mesh.visible = true;
          ec.x = 6;
          ec.z = -6;
          ec.y = 0;
          ec.hp = ec.maxHp;
          ec.resource = ec.maxResource;
          ec.moveTarget = null;
          ec.attackTargetId = null;
          ec.bleeds = [];
          ec.stunTimer = 0;
          ec.suppressTimer = 0;
          ec.airborneTimer = 0;
        } else {
          this.resetTrainingChampToHome(ec);
        }
      }
      this.spawnRingVFX(this.player.x, this.player.z, 2.4, 0x38bdf8, 0.5);
    }
    this.emitHUD();
  }

  private resetTrainingChampToHome(champ: ChampionUnit) {
    const home = champ.trainingHomePos ?? { x: -20, z: -2 };
    champ.alive = true;
    champ.mesh.visible = true;
    champ.x = home.x;
    champ.z = home.z;
    champ.y = 0;
    champ.facing = Math.PI * 0.25;
    champ.hp = champ.maxHp;
    champ.resource = champ.maxResource;
    champ.shield = 0;
    champ.shieldTimer = 0;
    champ.moveTarget = null;
    champ.attackTargetId = null;
    champ.pendingAttackTargetId = null;
    champ.bleeds = [];
    champ.stunTimer = 0;
    champ.suppressTimer = 0;
    champ.airborneTimer = 0;
    champ.thrownTimer = 0;
    champ.drowsyTimer = 0;
    champ.drowsySourceId = null;
    champ.drowsyCastTag = null;
    champ.sleepTimer = 0;
    champ.sleepImmunityTimer = 0;
    champ.mrShredTimer = 0;
    champ.mrShredAmount = 0;
    champ.rakuInShell = false;
    champ.berserkQLeapTimer = 0;
    champ.berserkRChannelTimer = 0;
    champ.martinsRSpinTimer = 0;
    champ.golemQTimer = 0;
    champ.golemQAnimTimer = 0;
    champ.golemQPeakFired = false;
    champ.golemETimer = 0;
    champ.golemEAnimTimer = 0;
    champ.golemEPeakFired = false;
    champ.golemEShieldPop = 0;
    champ.golemHitTimer = 0;
    champ.golemHitDuration = 0.28;
    champ.golemHitDirX = 0;
    champ.golemHitDirZ = 1;
    champ.cooldowns = { Q: 0, W: 0, E: 0, R: 0 };
  }

  // ==================== DEV CALIBRATION STUDIO API ====================

  private getDefaultPerChampModel() {
    return {
      wireframe: false,
      showBones: false,
      showHitboxes: false,
      showAxes: false,
      forcedTaigaForm: 'auto' as const,
      forcedRakuShell: 'auto' as const,
      forcedZombieWeapon: 'auto' as const,
      forcedZombieMount: 'auto' as const,
    };
  }

  private getDefaultPerChampAnim(): DevAnimPreviewState {
    return {
      active: false,
      action: 'idle',
      loop: true,
      speed: 1.0,
      paused: false,
      progress: 0,
      withVfx: true,
    };
  }

  private getPerChampModel(champId: ChampionId) {
    return {
      ...this.getDefaultPerChampModel(),
      ...(this.devPerChampModel[champId] ?? {}),
    };
  }

  private getPerChampAnim(champId: ChampionId): DevAnimPreviewState {
    return {
      ...this.getDefaultPerChampAnim(),
      ...(this.devPerChampAnim[champId] ?? {}),
    };
  }

  private loadPerChampDevState(target: ChampionUnit) {
    const model = this.getPerChampModel(target.championId);
    const anim = this.getPerChampAnim(target.championId);
    this.devModelViewer = {
      ...this.devModelViewer,
      ...model,
    };
    this.devAnimPreview = { ...anim };
    for (const c of [this.player, ...this.enemyChampions]) {
      if (c.id !== target.id && c.mesh.userData.devAnimOverride) {
        delete c.mesh.userData.devAnimOverride;
      }
    }
    if (anim.active) {
      target.mesh.userData.devAnimOverride = {
        active: anim.active,
        action: anim.action,
        loop: anim.loop,
        speed: anim.speed,
        paused: anim.paused,
        progress: anim.progress,
        time: 0,
      } satisfies DevAnimOverride;
      animateChampionRig(target, 0, false, this.matchTime);
    } else if (target.mesh.userData.devAnimOverride) {
      delete target.mesh.userData.devAnimOverride;
      animateChampionRig(target, 0, false, this.matchTime);
    }
    if (target.championId === 'iron_golem') {
      this.syncGolemBoneVfx(target, 0, false);
      this.golemVfx.update(0, this.camera);
    }
  }

  private getInspectedChampion(): ChampionUnit {
    if (this.devModelViewer.targetUnit === 'enemy') {
      const byExplicit = this.devModelViewer.inspectedEnemyChampId
        ? this.enemyChampions.find((e) => e.championId === this.devModelViewer.inspectedEnemyChampId)
        : undefined;
      if (byExplicit) return byExplicit;
      const activeEnemy =
        this.enemyChampions.find((e) => e.id === this.activeTrainingEnemyId) ?? this.enemyChampions[0];
      if (activeEnemy) return activeEnemy;
    }
    return this.player;
  }

  public setDevPaused(paused: boolean) {
    if (this.mode !== 'training') return;
    this.devPaused = paused;
    this.emitHUD();
  }

  public setDevTimeScale(scale: number) {
    if (this.mode !== 'training') return;
    this.devTimeScale = THREE.MathUtils.clamp(scale, 0.1, 2.0);
    this.emitHUD();
  }

  public stepDevFrame() {
    if (this.mode !== 'training') return;
    this.devPaused = true;
    this.runSimulationStep(1 / 60);
    this.syncDevVisualGizmos();
    this.updateAimIndicators();
    this.emitHUD();
  }

  public setDevGodMode(enabled: boolean) {
    if (this.mode !== 'training') return;
    this.devGodMode = enabled;
    if (enabled) {
      this.player.alive = true;
      this.player.mesh.visible = true;
      this.player.hp = this.player.maxHp;
      this.player.resource = this.player.maxResource;
    }
    this.emitHUD();
  }

  public setDevPlayerLevel(level: number) {
    if (this.mode !== 'training') return;
    const clamped = Math.max(1, Math.min(18, Math.round(level)));
    this.applyLevelAndMaxSkills(this.player, clamped, true);
    this.emitHUD();
  }

  public setDevProjectileSpeedMult(mult: number) {
    if (this.mode !== 'training') return;
    this.devProjectileSpeedMult = THREE.MathUtils.clamp(mult, 0.2, 3.0);
    this.emitHUD();
  }

  public setDevProjectileKindSpeed(kind: ProjectileKind, speed: number) {
    if (this.mode !== 'training') return;
    this.devProjectileKindSpeeds[kind] = THREE.MathUtils.clamp(speed, 2, 60);
    for (const p of this.projectiles) {
      if (p.kind === kind) {
        p.speed = p.kind === 'raku_r' && p.boosted ? this.devProjectileKindSpeeds.raku_r * (29 / 18.5) : this.devProjectileKindSpeeds[kind];
      }
    }
    this.emitHUD();
  }

  public setDevModelViewer(patch: Partial<DevModelViewerState>) {
    if (this.mode !== 'training') return;
    const prevTarget = this.devModelViewer.targetUnit;
    const prevEnemyChamp = this.devModelViewer.inspectedEnemyChampId;
    const targetSwitched =
      (patch.targetUnit !== undefined && patch.targetUnit !== prevTarget) ||
      (patch.inspectedEnemyChampId !== undefined && patch.inspectedEnemyChampId !== prevEnemyChamp);

    // Apply camera/target fields globally
    if (patch.studioCamera !== undefined) this.devModelViewer.studioCamera = patch.studioCamera;
    if (patch.targetUnit !== undefined) this.devModelViewer.targetUnit = patch.targetUnit;
    if ('inspectedEnemyChampId' in patch) {
      this.devModelViewer.inspectedEnemyChampId = patch.inspectedEnemyChampId;
    }
    if (patch.turntable !== undefined) this.devModelViewer.turntable = patch.turntable;
    if (patch.orbitYaw !== undefined) this.devModelViewer.orbitYaw = patch.orbitYaw;
    if (patch.orbitPitch !== undefined) this.devModelViewer.orbitPitch = patch.orbitPitch;
    if (patch.orbitDistance !== undefined) this.devModelViewer.orbitDistance = patch.orbitDistance;

    const inspected = this.getInspectedChampion();
    if (targetSwitched) {
      this.devSkeletonTargetMesh = null;
      this.loadPerChampDevState(inspected);
    }

    // Apply per-champion viewer fields strictly to the inspected champion
    const curModel = this.getPerChampModel(inspected.championId);
    const nextModel = {
      ...curModel,
      ...(patch.wireframe !== undefined ? { wireframe: patch.wireframe } : {}),
      ...(patch.showBones !== undefined ? { showBones: patch.showBones } : {}),
      ...(patch.showHitboxes !== undefined ? { showHitboxes: patch.showHitboxes } : {}),
      ...(patch.showAxes !== undefined ? { showAxes: patch.showAxes } : {}),
      ...(patch.forcedTaigaForm !== undefined ? { forcedTaigaForm: patch.forcedTaigaForm } : {}),
      ...(patch.forcedRakuShell !== undefined ? { forcedRakuShell: patch.forcedRakuShell } : {}),
      ...(patch.forcedZombieWeapon !== undefined ? { forcedZombieWeapon: patch.forcedZombieWeapon } : {}),
      ...(patch.forcedZombieMount !== undefined ? { forcedZombieMount: patch.forcedZombieMount } : {}),
    };
    this.devPerChampModel[inspected.championId] = nextModel;
    this.devModelViewer = { ...this.devModelViewer, ...nextModel };

    this.syncDevVisualGizmos();
    animateChampionRig(inspected, 0, false, this.matchTime);
    this.emitHUD();
  }

  public setDevAnimPreview(patch: Partial<DevAnimPreviewState>) {
    if (this.mode !== 'training') return;
    const target = this.getInspectedChampion();
    const cur = this.getPerChampAnim(target.championId);
    const prevAction = cur.action;
    const nextAnim: DevAnimPreviewState = {
      ...cur,
      ...patch,
    };
    if (patch.action !== undefined && patch.action !== prevAction && patch.progress === undefined) {
      nextAnim.progress = 0;
    }
    if (nextAnim.progress === 0 || (patch.action !== undefined && patch.action !== prevAction)) {
      target.golemQPeakFired = false;
      target.golemEPeakFired = false;
      target.golemEShieldPop = 0;
      target.mesh.userData.devPrevAnimProgress = -1;
    }
    this.devPerChampAnim[target.championId] = nextAnim;
    this.devAnimPreview = { ...nextAnim };

    const prevTime = (target.mesh.userData.devAnimOverride as DevAnimOverride | undefined)?.time ?? 0;
    target.mesh.userData.devAnimOverride = {
      active: nextAnim.active,
      action: nextAnim.action,
      loop: nextAnim.loop,
      speed: nextAnim.speed,
      paused: nextAnim.paused,
      progress: nextAnim.progress,
      time: prevTime,
    } satisfies DevAnimOverride;
    // Clear anim override from the non-inspected champion if switched
    for (const c of [this.player, ...this.enemyChampions]) {
      if (c.id !== target.id && c.mesh.userData.devAnimOverride) {
        delete c.mesh.userData.devAnimOverride;
      }
    }
    animateChampionRig(target, 0, false, this.matchTime);
    if (target.championId === 'iron_golem') {
      this.syncGolemBoneVfx(target, 0, false);
      this.golemVfx.update(0, this.camera);
    }
    this.emitHUD();
  }

  public setDevAbilityOverride(champId: ChampionId, slot: AbilitySlot, patch: Partial<DevAbilityTune>) {
    if (this.mode !== 'training') return;
    if (!this.devAbilityOverrides[champId]) this.devAbilityOverrides[champId] = {};
    const cur = this.devAbilityOverrides[champId]![slot] ?? {};
    const merged: Partial<DevAbilityTune> = { ...cur, ...patch };
    for (const k of Object.keys(merged) as Array<keyof DevAbilityTune>) {
      if (merged[k] === undefined || Number.isNaN(merged[k] as number)) {
        delete merged[k];
      }
    }
    this.devAbilityOverrides[champId]![slot] = merged;
    this.emitHUD();
  }

  public resetDevAbilityOverrides(champId?: ChampionId) {
    if (this.mode !== 'training') return;
    if (champId) {
      delete this.devAbilityOverrides[champId];
    } else {
      this.devAbilityOverrides = {};
    }
    this.emitHUD();
  }

  public selectDevAttachment(key: string | null) {
    if (this.mode !== 'training') return;
    this.devSelectedAttachmentKey = key;
    this.syncDevVisualGizmos();
    this.emitHUD();
  }

  public setDevAttachmentTransform(
    key: string,
    patch: Partial<DevTransformOffset & { visible: boolean }>
  ) {
    if (this.mode !== 'training') return;
    const target = this.getInspectedChampion();
    const list = collectChampionAttachments(target.championId, target.mesh);
    const found = list.find((a) => a.key === key);
    if (!found) return;
    const obj = found.obj;
    obj.userData.devEdited = true;
    if (patch.x !== undefined) obj.position.x = patch.x;
    if (patch.y !== undefined) obj.position.y = patch.y;
    if (patch.z !== undefined) obj.position.z = patch.z;
    if (patch.rx !== undefined) obj.rotation.x = patch.rx;
    if (patch.ry !== undefined) obj.rotation.y = patch.ry;
    if (patch.rz !== undefined) obj.rotation.z = patch.rz;
    if (patch.scale !== undefined) obj.scale.setScalar(Math.max(0.05, patch.scale));
    if (patch.visible !== undefined) obj.visible = patch.visible;
    this.syncDevVisualGizmos();
    this.emitHUD();
  }

  public resetDevAttachment(key?: string) {
    if (this.mode !== 'training') return;
    const target = this.getInspectedChampion();
    const list = collectChampionAttachments(target.championId, target.mesh);
    for (const item of list) {
      if (!key || item.key === key) {
        resetDevObjectTransform(item.obj);
        delete item.obj.userData.devEdited;
      }
    }
    this.syncDevVisualGizmos();
    this.emitHUD();
  }

  public setDevSocketProbe(enabled: boolean) {
    if (this.mode !== 'training') return;
    this.devShowSocketProbe = enabled;
    this.syncDevVisualGizmos();
    this.emitHUD();
  }

  public exportDevCalibrationJson(): string {
    const inspected = this.getInspectedChampion();
    const attachments = collectChampionAttachments(inspected.championId, inspected.mesh).map((a) => ({
      key: a.key,
      label: a.label,
      position: {
        x: Number(a.obj.position.x.toFixed(3)),
        y: Number(a.obj.position.y.toFixed(3)),
        z: Number(a.obj.position.z.toFixed(3)),
      },
      rotationRad: {
        x: Number(a.obj.rotation.x.toFixed(3)),
        y: Number(a.obj.rotation.y.toFixed(3)),
        z: Number(a.obj.rotation.z.toFixed(3)),
      },
      scale: Number(a.obj.scale.x.toFixed(3)),
    }));
    return JSON.stringify(
      {
        projectileSpeedMult: this.devProjectileSpeedMult,
        projectileKindSpeeds: this.devProjectileKindSpeeds,
        abilityOverrides: this.devAbilityOverrides,
        inspectedChampion: inspected.championId,
        attachments,
      },
      null,
      2
    );
  }

  public triggerDevVfx(vfxKey: string) {
    if (this.mode !== 'training') return;
    const p = this.player;
    const fx = Math.sin(p.facing);
    const fz = Math.cos(p.facing);
    const enemies = this.getEnemiesOf(p.team).filter((e) => e.alive && e.kind !== 'turret' && e.kind !== 'nexus');
    enemies.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    const tgt = enemies[0];
    const tx = tgt && Math.hypot(tgt.x - p.x, tgt.z - p.z) <= 16 ? tgt.x : p.x + fx * 5.2;
    const tz = tgt && Math.hypot(tgt.x - p.x, tgt.z - p.z) <= 16 ? tgt.z : p.z + fz * 5.2;
    const dx = tx - p.x;
    const dz = tz - p.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = dx / len;
    const nz = dz / len;

    switch (vfxKey) {
      case 'blood_hit':
        this.bloodVfx.emit({
          position: { x: tx, y: 1.1, z: tz },
          direction: { x: nx, y: 0.25, z: nz },
          intensity: 1.35,
          emitSlashArc: true,
        });
        break;
      case 'blood_slash':
        this.bloodVfx.emitSlashArc(
          { x: p.x + fx * 1.4, y: 1.15, z: p.z + fz * 1.4 },
          { x: nx, y: 0, z: nz },
          1.5,
          0.35,
          0.25
        );
        break;
      case 'golem_q':
        computeBipedVfxAnchors(p.mesh, p.x, p.y, p.z, p.facing, this.golemAnchors);
        this.golemVfx.emitQActivate(p.x, p.z, p.facing, this.golemAnchors.leftHand, this.golemAnchors.rightHand);
        this.golemVfx.emitQHit(tx, tz, p.x, p.z);
        break;
      case 'golem_w':
        this.golemVfx.emitWStart(p.x, p.z, nx, nz);
        break;
      case 'golem_e':
        computeBipedVfxAnchors(p.mesh, p.x, p.y, p.z, p.facing, this.golemAnchors);
        this.golemVfx.emitEActivate(p.x, p.z, this.golemAnchors);
        break;
      case 'golem_r':
        this.golemVfx.emitRLaunch(p.x, p.z, tx, tz);
        this.golemVfx.emitRLandSlam(tx, tz, 3.6);
        break;
      case 'raku_q':
        this.zacVfx.emitQThrow(p.x, p.z, nx, nz);
        this.zacVfx.emitQEnemyImpact(tx, tz, nx, nz);
        break;
      case 'raku_w':
        this.zacVfx.emitWTeleport(p.x, p.z, tx, tz, true);
        break;
      case 'raku_e':
        this.zacVfx.emitEHit(tx, tz, p.x, p.z);
        this.zacVfx.emitBasicSlash(p.x, p.z, tx, tz);
        break;
      case 'raku_r':
        this.zacVfx.emitRLaunch(p.x, p.z, nx, nz);
        this.zacVfx.emitRHit(tx, tz, nx, nz);
        break;
      case 'eng_q':
        this.engineerVfx.emitQDeploy(p.x, p.z, tx, tz);
        break;
      case 'eng_w':
        this.engineerVfx.emitWDeploy(p.x, p.z, tx, tz);
        break;
      case 'eng_e':
        this.engineerVfx.emitEUpgrade(p.x, p.z, tx, tz, true);
        break;
      case 'eng_r':
        this.engineerVfx.emitRFusion(p.x - 2, p.z, p.x + 2, p.z, tx, tz);
        break;
      case 'mole_sonar':
        this.moleVfx.emitSonarPulse(p.x, p.z, 12.5, [{ x: tx, z: tz, isAlly: false }]);
        break;
      case 'mole_q':
        this.moleVfx.emitQDash(p.x, p.z, tx, tz, { x: tx, z: tz }, true);
        break;
      case 'mole_e':
        this.moleVfx.emitESmash(p.x + nx * 2, p.z + nz * 2, 2, 3.8);
        break;
      case 'mole_r':
        this.moleVfx.emitRBurrowStart(p.x, p.z);
        this.moleVfx.emitREmerge(p.x, p.z, tx, tz, true);
        break;
      case 'taiga_transform':
        this.taigaVfx.emitTransformToTiger(p.x, p.z);
        break;
      case 'taiga_q':
        this.taigaVfx.emitHumanQ(p.x, p.z, p.facing, false);
        this.taigaVfx.emitTigerQ(p.x, p.z, p.facing);
        break;
      case 'taiga_w':
        this.taigaVfx.emitHumanWDetonate(p.x, p.z, 4.0, 260);
        this.taigaVfx.emitTigerWRoar(p.x, p.z);
        break;
      case 'taiga_e':
        this.taigaVfx.emitTigerELeap(p.x, p.z, tx, tz, true);
        break;
      case 'taiga_r':
        this.taigaVfx.emitHumanRJudgment(p.x, p.z, nx, nz);
        this.taigaVfx.emitTigerRExecBite(tx, tz, p.x, p.z, true);
        break;
      case 'zombie_q':
        this.zombieKingVfx.emitQEnchant(p.x, p.z, 'flame');
        this.zombieKingVfx.emitEnchantProc(p.x, p.z, tx, tz, 'flame');
        break;
      case 'zombie_sword':
        this.zombieKingVfx.emitWeaponSwap(p.x, p.z, 'sword', 'sharpen');
        this.zombieKingVfx.emitWSwordCleave(p.x, p.z, nx, nz, 'flame');
        break;
      case 'zombie_trident':
        this.zombieKingVfx.emitWTridentCast(p.x, p.z, nx, nz, 'frost');
        this.zombieKingVfx.emitTridentHit(tx, tz, 'frost');
        break;
      case 'zombie_lance':
        this.zombieKingVfx.emitWLanceImpact(tx, tz, nx, nz, 'repel');
        break;
      case 'zombie_r':
        this.zombieKingVfx.emitPassiveMount(p.x, p.z);
        this.zombieKingVfx.emitRLegionSummon(p.x, p.z);
        break;
      case 'ariana_basic':
        this.arianaVfx.emitBasicCast(p.x, p.z, tx, tz);
        break;
      case 'ariana_q':
        this.arianaVfx.emitQCast(tx, tz, 3.6, true);
        break;
      case 'ariana_w':
        this.arianaVfx.emitWEchoWave(p.x, p.z, [{ x: tx, z: tz }], 'drowsy', true);
        break;
      case 'ariana_e':
        this.arianaVfx.emitButterflyRecast(tx, 1.3, tz, true);
        this.arianaVfx.emitButterflyHit(tx, tz, true);
        break;
      case 'ariana_sleep':
        this.arianaVfx.emitSleepTrigger(tx, tz);
        break;
      case 'ariana_r':
        this.arianaVfx.emitDreamDimensionCast(p.x, p.z, 13.5);
        break;
      default:
        this.spawnRingVFX(p.x, p.z, 3.0, 0xc89b3c, 0.55);
        break;
    }
  }

  public applyDevStatusToTarget(
    kind: 'stun' | 'root' | 'airborne' | 'slow' | 'drowsy' | 'sleep' | 'shred' | 'bleed' | 'shield' | 'clear'
  ) {
    if (this.mode !== 'training') return;
    const candidates: CombatEntity[] = [
      ...this.dummies.filter((d) => d.alive),
      ...this.enemyChampions.filter((e) => e.alive),
    ];
    candidates.sort(
      (a, b) =>
        Math.hypot(a.x - this.player.x, a.z - this.player.z) -
        Math.hypot(b.x - this.player.x, b.z - this.player.z)
    );
    const tgt = candidates[0];
    if (!tgt) return;

    switch (kind) {
      case 'stun':
        tgt.stunTimer = Math.max(tgt.stunTimer, 2.2);
        break;
      case 'root':
        tgt.rootTimer = Math.max(tgt.rootTimer, 2.2);
        break;
      case 'airborne':
        this.launchAirborne(tgt, 1.2, 5.2);
        break;
      case 'slow':
        tgt.slowTimer = Math.max(tgt.slowTimer, 3.0);
        tgt.slowAmount = 0.5;
        if (tgt.kind === 'champion') this.recalculateStats(tgt as ChampionUnit);
        break;
      case 'drowsy':
        tgt.drowsyTimer = 4.0;
        tgt.drowsySourceId = this.player.id;
        tgt.drowsyCastTag = this.uid('devd');
        break;
      case 'sleep':
        tgt.drowsyTimer = 0;
        tgt.sleepTimer = 2.4;
        this.arianaVfx.emitSleepTrigger(tgt.x, tgt.z);
        break;
      case 'shred':
        tgt.mrShredTimer = 4.5;
        tgt.mrShredAmount = 22;
        break;
      case 'bleed':
        this.applyBleed(tgt, this.player, 24, 'bleed');
        this.applyBleed(tgt, this.player, 24, 'bleed');
        this.applyBleed(tgt, this.player, 24, 'bleed');
        break;
      case 'shield':
        tgt.shield += 450;
        tgt.shieldTimer = Math.max(tgt.shieldTimer, 5.0);
        break;
      case 'clear':
        tgt.stunTimer = 0;
        tgt.rootTimer = 0;
        tgt.suppressTimer = 0;
        tgt.slowTimer = 0;
        tgt.slowAmount = 0;
        tgt.drowsyTimer = 0;
        tgt.sleepTimer = 0;
        tgt.mrShredTimer = 0;
        tgt.mrShredAmount = 0;
        tgt.bleeds = [];
        tgt.shield = 0;
        tgt.shieldTimer = 0;
        if (tgt.kind === 'champion') this.recalculateStats(tgt as ChampionUnit);
        break;
    }
    this.emitHUD();
  }

  public spawnDevDummy() {
    if (this.mode !== 'training') return;
    if (this.dummies.length >= 10) return;
    const fx = Math.sin(this.player.facing);
    const fz = Math.cos(this.player.facing);
    const pos = this.clampToWalkable(this.player.x + fx * 4.5, this.player.z + fz * 4.5, 0.9);
    this.createTrainingDummy(pos.x, pos.z);
    this.spawnRingVFX(pos.x, pos.z, 2.0, 0x22c55e, 0.45);
    this.emitHUD();
  }

  public clearExtraDevDummies() {
    if (this.mode !== 'training') return;
    while (this.dummies.length > 2) {
      const removed = this.dummies.pop()!;
      this.scene.remove(removed.mesh);
    }
    this.emitHUD();
  }

  public resetDevTelemetry() {
    this.devTelemetrySamples = [];
    this.devRecentHits = [];
    this.devTotalDamage = 0;
    this.devPeakHit = 0;
    this.devHitCount = 0;
    this.emitHUD();
  }

  private disposeObjectChildren(group: THREE.Object3D) {
    while (group.children.length > 0) {
      const ch = group.children[0];
      group.remove(ch);
      ch.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineSegments) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material?.dispose();
        }
      });
    }
  }

  private syncDevVisualGizmos() {
    if (this.mode !== 'training') return;
    const inspected = this.getInspectedChampion();
    const inspectedModel = this.getPerChampModel(inspected.championId);

    // 1. Wireframe & forced forms strictly scoped to the inspected champion
    for (const c of [this.player, ...this.enemyChampions]) {
      setChampionWireframe(c.mesh, c.id === inspected.id && inspectedModel.wireframe);
      if (c.id === inspected.id) {
        c.mesh.userData.devForceForms = {
          taigaForm: inspectedModel.forcedTaigaForm,
          rakuShell: inspectedModel.forcedRakuShell,
          zombieWeapon: inspectedModel.forcedZombieWeapon,
          zombieMount: inspectedModel.forcedZombieMount,
        } satisfies DevForceForms;
      } else if (c.mesh.userData.devForceForms) {
        delete c.mesh.userData.devForceForms;
      }
    }

    // 2. SkeletonHelper on inspected champion
    if (inspectedModel.showBones) {
      let hasSkinned = false;
      inspected.mesh.traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh) hasSkinned = true;
      });
      if (hasSkinned && (!this.devSkeletonHelper || this.devSkeletonTargetMesh !== inspected.mesh)) {
        if (this.devSkeletonHelper) {
          this.scene.remove(this.devSkeletonHelper);
          this.devSkeletonHelper.dispose();
        }
        this.devSkeletonHelper = new THREE.SkeletonHelper(inspected.mesh);
        const mat = this.devSkeletonHelper.material as THREE.LineBasicMaterial;
        mat.depthTest = false;
        mat.transparent = true;
        mat.opacity = 0.92;
        this.scene.add(this.devSkeletonHelper);
        this.devSkeletonTargetMesh = inspected.mesh;
      }
    } else if (this.devSkeletonHelper) {
      this.scene.remove(this.devSkeletonHelper);
      this.devSkeletonHelper.dispose();
      this.devSkeletonHelper = null;
      this.devSkeletonTargetMesh = null;
    }

    // 3. Origin AxesHelper on inspected champion
    if (inspectedModel.showAxes) {
      if (!this.devAxesHelper) {
        this.devAxesHelper = new THREE.AxesHelper(2.2);
        this.scene.add(this.devAxesHelper);
      }
      this.devAxesHelper.position.set(inspected.x, inspected.y + 0.04, inspected.z);
      this.devAxesHelper.rotation.y = inspected.facing;
      this.devAxesHelper.visible = true;
    } else if (this.devAxesHelper) {
      this.devAxesHelper.visible = false;
    }

    // 4. Socket Probe Cube & mini Axes on selected attachment
    if (this.devShowSocketProbe && this.devSelectedAttachmentKey) {
      const list = collectChampionAttachments(inspected.championId, inspected.mesh);
      const found = list.find((a) => a.key === this.devSelectedAttachmentKey);
      if (found) {
        if (!this.devSocketProbeGroup) {
          this.devSocketProbeGroup = new THREE.Group();
          const box = new THREE.Mesh(
            new THREE.BoxGeometry(0.24, 0.24, 0.24),
            new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true })
          );
          const axes = new THREE.AxesHelper(0.55);
          this.devSocketProbeGroup.add(box, axes);
        }
        if (this.devSocketProbeGroup.parent !== found.obj) {
          found.obj.add(this.devSocketProbeGroup);
        }
        this.devSocketProbeGroup.visible = true;
      }
    } else if (this.devSocketProbeGroup) {
      this.devSocketProbeGroup.removeFromParent();
      this.devSocketProbeGroup.visible = false;
    }

    // 5. Hitboxes & Attack Range Gizmos
    if (inspectedModel.showHitboxes) {
      if (!this.devHitboxGroup) {
        this.devHitboxGroup = new THREE.Group();
        this.scene.add(this.devHitboxGroup);
      }
      this.disposeObjectChildren(this.devHitboxGroup);
      this.devHitboxGroup.visible = true;

      const addRing = (x: number, y: number, z: number, r: number, color: number, opacity = 0.75) => {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(Math.max(0.05, r - 0.06), r, 32),
          new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity, depthWrite: false })
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(x, y + 0.06, z);
        this.devHitboxGroup!.add(ring);
      };

      addRing(inspected.x, inspected.y, inspected.z, inspected.radius, 0x38bdf8, 0.92);
      addRing(inspected.x, inspected.y, inspected.z, inspected.attackRange, 0xfbbf24, 0.45);
      for (const ec of this.enemyChampions) {
        if (ec.alive && ec.id !== inspected.id) addRing(ec.x, ec.y, ec.z, ec.radius, 0xef4444, 0.75);
      }
      for (const d of this.dummies) {
        if (d.alive) addRing(d.x, d.y, d.z, d.radius, 0x22c55e, 0.85);
      }
      for (const proj of this.projectiles) {
        addRing(proj.x, 0.08, proj.z, proj.radius, 0xe879f9, 0.9);
      }
    } else if (this.devHitboxGroup) {
      this.disposeObjectChildren(this.devHitboxGroup);
      this.devHitboxGroup.visible = false;
    }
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
    if (rect.width <= 0 || rect.height <= 0) return;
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
    if (this.devStudioOrbitDragging && this.devModelViewer.studioCamera) {
      this.devModelViewer.orbitYaw -= e.movementX * 0.01;
      this.devModelViewer.orbitPitch = THREE.MathUtils.clamp(
        this.devModelViewer.orbitPitch + e.movementY * 0.008,
        -0.12,
        1.25
      );
    } else if (this.middlePanning) {
      this.cameraLocked = false;
      this.camTarget.x = THREE.MathUtils.clamp(this.camTarget.x - e.movementX * 0.055, -45, 45);
      this.camTarget.z = THREE.MathUtils.clamp(this.camTarget.z - e.movementY * 0.055, -45, 45);
    }
    this.updatePointerCoords(e.clientX, e.clientY);
  }

  private onMouseDown(e: MouseEvent) {
    soundEngine.unlock();
    this.updatePointerCoords(e.clientX, e.clientY);

    if (this.devModelViewer.studioCamera && e.button === 0 && !this.aimingSlot) {
      this.devStudioOrbitDragging = true;
      return;
    }

    if (e.button === 1) {
      e.preventDefault();
      this.middlePanning = true;
      return;
    }

    if (this.gameOver) return;

    // Right Click: Cancel aiming / held indicator first, otherwise LoL Move or Auto-Attack Enemy
    if (e.button === 2) {
      if (this.heldCastSlot) {
        this.cancelledHeldSlots.add(this.heldCastSlot);
        this.heldCastSlot = null;
        return;
      }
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
        cancelGolemHitReaction(this.player);
        this.player.attackTargetId = enemy.id;
        this.player.moveTarget = null;
        this.player.attackMoveTarget = null;
        this.player.recallTimer = 0;
        this.spawnClickMarker(enemy.x, enemy.z, 0xef4444);
      } else {
        const clamped = this.clampToWalkable(this.pointerWorld.x, this.pointerWorld.z, this.player.radius);
        cancelGolemHitReaction(this.player);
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
          cancelGolemHitReaction(this.player);
          this.player.attackTargetId = enemy.id;
          this.player.moveTarget = null;
          this.player.attackMoveTarget = null;
          this.spawnClickMarker(enemy.x, enemy.z, 0xf97316);
        } else {
          const clamped = this.clampToWalkable(this.pointerWorld.x, this.pointerWorld.z, this.player.radius);
          cancelGolemHitReaction(this.player);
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
    if (e.button === 0) {
      this.devStudioOrbitDragging = false;
    }
    if (e.button === 1) {
      this.middlePanning = false;
    }
  }

  private onWheel(e: WheelEvent) {
    e.preventDefault();
    if (this.devModelViewer.studioCamera) {
      this.devModelViewer.orbitDistance = THREE.MathUtils.clamp(
        this.devModelViewer.orbitDistance + Math.sign(e.deltaY) * 0.45,
        2.4,
        14.0
      );
      return;
    }
    this.camZoom = THREE.MathUtils.clamp(this.camZoom + Math.sign(e.deltaY) * 0.08, 0.65, 1.45);
  }

  private onKeyDown(e: KeyboardEvent) {
    const activeEl = document.activeElement;
    if (
      activeEl &&
      (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT')
    ) {
      return;
    }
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
      } else if (!e.repeat) {
        this.cancelledHeldSlots.delete(slot);
        this.handleAbilityKey(slot, false);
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
      if (this.heldCastSlot) {
        this.cancelledHeldSlots.add(this.heldCastSlot);
        this.heldCastSlot = null;
      }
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
      if (this.heldCastSlot) {
        this.cancelledHeldSlots.add(this.heldCastSlot);
        this.heldCastSlot = null;
      }
    }
  }

  private onKeyUp(e: KeyboardEvent) {
    this.keysDown.delete(e.code);
    if (!e.ctrlKey) this.ctrlHeld = false;

    const slotMap: Record<string, AbilitySlot> = {
      KeyQ: 'Q',
      KeyW: 'W',
      KeyE: 'E',
      KeyR: 'R',
    };
    const slot = slotMap[e.code];
    if (!slot) return;

    if (this.cancelledHeldSlots.has(slot)) {
      this.cancelledHeldSlots.delete(slot);
      return;
    }

    if (this.heldCastSlot === slot) {
      this.heldCastSlot = null;
      if (!this.gameOver) {
        this.executeAbility(this.player, slot, this.pointerWorld.x, this.pointerWorld.z, this.hoveredEnemyId);
      }
    }
  }

  private getKitContext(): EngineKitContext {
    return {
      scene: this.scene,
      map: this.map,
      textures: this.textures,
      matchTime: this.matchTime,
      pointerWorld: this.pointerWorld,
      player: this.player,
      enemyChampions: this.enemyChampions,
      turrets: this.turrets,
      engStructures: this.engStructures,
      engRobots: this.engRobots,
      engAutomatons: this.engAutomatons,
      sandZones: this.sandZones,
      dreamDimensions: this.dreamDimensions,
      projectiles: this.projectiles,
      devAbilityOverrides: this.mode === 'training' ? this.devAbilityOverrides : undefined,
      getProjectileSpeed: (kind, base) =>
        this.mode === 'training' ? this.devProjectileKindSpeeds[kind] ?? base : base,
      sonarBlips: this.sonarBlips,
      scentMarkers: this.scentMarkers,
      uid: (p) => this.uid(p),
      getAbilityHaste: (c) => this.getAbilityHaste(c),
      recalculateStats: (c) => this.recalculateStats(c),
      applyDamage: (t, raw, a, pos, isAb, isCr, isMag) => this.applyDamage(t, raw, a, pos, isAb, isCr, isMag),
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
      getActiveShurikenFor: (id, tx, tz) => this.getActiveShurikenFor(id, tx, tz),
      removeStuckShuriken: (sid) => this.removeStuckShuriken(sid),
      clearStuckShurikensFor: (id) => this.clearStuckShurikensFor(id),
      recastRakuR: (c) => this.recastRakuR(c),
      worldToScreen: (x, y, z) => this.worldToScreen(x, y, z),
      onZacQThrow: (x, z, dx, dz) => this.zacVfx.emitQThrow(x, z, dx, dz),
      onZacWTeleport: (fx, fz, tx, tz, onEnemy) => this.zacVfx.emitWTeleport(fx, fz, tx, tz, onEnemy),
      onZacRLaunch: (x, z, dx, dz) => this.zacVfx.emitRLaunch(x, z, dx, dz),
      onZacBackDeflect: (x, z, facing) => this.zacVfx.emitBackDeflect(x, z, facing),
      onZacBasicSlash: (x, z, tx, tz) => this.zacVfx.emitBasicSlash(x, z, tx, tz),
      onGolemQActivate: (x, z, facing) => this.golemVfx.emitQActivate(x, z, facing),
      onGolemWStart: (x, z, dx, dz) => this.golemVfx.emitWStart(x, z, dx, dz),
      onGolemEActivate: (x, z) => this.golemVfx.emitEActivate(x, z),
      onGolemRLaunch: (gx, gz, tx, tz) => this.golemVfx.emitRLaunch(gx, gz, tx, tz),
      onEngQDeploy: (cx, cz, px, pz) => this.engineerVfx.emitQDeploy(cx, cz, px, pz),
      onEngWDeploy: (cx, cz, px, pz) => this.engineerVfx.emitWDeploy(cx, cz, px, pz),
      onEngEUpgrade: (cx, cz, sx, sz, isF) => this.engineerVfx.emitEUpgrade(cx, cz, sx, sz, isF),
      onEngRHijack: (cx, cz, tx, tz) => this.engineerVfx.emitRHijack(cx, cz, tx, tz),
      onEngRSelectFirst: (cx, cz, sx, sz) => this.engineerVfx.emitRSelectFirst(cx, cz, sx, sz),
      onEngRFusion: (s1x, s1z, s2x, s2z, ox, oz) => this.engineerVfx.emitRFusion(s1x, s1z, s2x, s2z, ox, oz),
      onEngSupportHeal: (rx, rz, healed) => this.engineerVfx.emitSupportHeal(rx, rz, healed),
      onEngSyncStructureAura: (id, x, z, st, upg, hij, dt) =>
        this.engineerVfx.syncStructureAura(id, x, z, st, upg, hij, dt),
      onEngSyncAutomatonAura: (id, x, z, hasF, hasT, dt) =>
        this.engineerVfx.syncAutomatonAura(id, x, z, hasF, hasT, dt),
      onMoleSonarPulse: (x, z, ecoRange, scentTargets) =>
        this.moleVfx.emitSonarPulse(x, z, ecoRange, scentTargets),
      onMoleQDash: (fx, fz, tx, tz, hitPos, hitChamp) =>
        this.moleVfx.emitQDash(fx, fz, tx, tz, hitPos, hitChamp),
      onMoleESmash: (x, z, step, radius) => this.moleVfx.emitESmash(x, z, step, radius),
      onMoleRBurrowStart: (x, z) => this.moleVfx.emitRBurrowStart(x, z),
      onMoleSyncBurrow: (id, active, x, z, facing, hasGrabbed, dt) =>
        this.moleVfx.syncBurrow(id, active, x, z, facing, hasGrabbed, dt),
      onMoleRCapture: (x, z) => this.moleVfx.emitRCapture(x, z),
      onMoleREmerge: (x, z, tx, tz, hadTarget) =>
        this.moleVfx.emitREmerge(x, z, tx, tz, hadTarget),
      onTaigaTransform: (x, z) => this.taigaVfx.emitTransformToTiger(x, z),
      onTaigaHumanQ: (x, z, facing, isSecond) => this.taigaVfx.emitHumanQ(x, z, facing, isSecond),
      onTaigaSyncWShield: (id, active, x, z, storedEnergy, dt) =>
        this.taigaVfx.syncHumanWShield(id, active, x, z, storedEnergy, dt),
      onTaigaHumanWDetonate: (x, z, radius, storedEnergy) =>
        this.taigaVfx.emitHumanWDetonate(x, z, radius, storedEnergy),
      onTaigaSyncEDash: (id, active, x, z, dx, dz, dt) =>
        this.taigaVfx.syncHumanEDash(id, active, x, z, dx, dz, dt),
      onTaigaSyncFireTrail: (id, x, z, radius, dt) =>
        this.taigaVfx.syncFireTrailZone(id, x, z, radius, dt),
      onTaigaHumanR: (x, z, dx, dz) => this.taigaVfx.emitHumanRJudgment(x, z, dx, dz),
      onTaigaTigerQ: (x, z, facing) => this.taigaVfx.emitTigerQ(x, z, facing),
      onTaigaTigerW: (x, z) => this.taigaVfx.emitTigerWRoar(x, z),
      onTaigaTigerE: (fx, fz, tx, tz, hitMarked) =>
        this.taigaVfx.emitTigerELeap(fx, fz, tx, tz, hitMarked),
      onTaigaSyncTigerR: (id, active, x, z, tx, tz) =>
        this.taigaVfx.syncTigerRExec(id, active, x, z, tx, tz),
      onTaigaTigerRSlash: (x, z, hitIndex) => this.taigaVfx.emitTigerRExecSlash(x, z, hitIndex),
      onTaigaTigerRBite: (tx, tz, cx, cz, executed) =>
        this.taigaVfx.emitTigerRExecBite(tx, tz, cx, cz, executed),
      onTaigaHuntMarkConsume: (tx, tz, cx, cz) => this.taigaVfx.emitHuntMarkConsume(tx, tz, cx, cz),
      onZombieQEnchant: (x, z, enchant) => this.zombieKingVfx.emitQEnchant(x, z, enchant),
      onZombieSyncEnchantAura: (id, active, x, y, z, enchant, dt) =>
        this.zombieKingVfx.syncEnchantAura(id, active, x, y, z, enchant, dt),
      onZombieEnchantProc: (cx, cz, tx, tz, enchant) =>
        this.zombieKingVfx.emitEnchantProc(cx, cz, tx, tz, enchant),
      onZombieWeaponSwap: (x, z, weapon, enchant) =>
        this.zombieKingVfx.emitWeaponSwap(x, z, weapon, enchant),
      onZombieWSwordCleave: (cx, cz, dx, dz, enchant) =>
        this.zombieKingVfx.emitWSwordCleave(cx, cz, dx, dz, enchant),
      onZombieWTridentCreate: (enchant) => this.zombieKingVfx.createTridentProjectileVisual(enchant),
      onZombieWTridentCast: (x, z, dx, dz, enchant) =>
        this.zombieKingVfx.emitWTridentCast(x, z, dx, dz, enchant),
      onZombieSyncWLanceDash: (id, active, x, z, dx, dz, enchant) =>
        this.zombieKingVfx.syncWLanceDash(id, active, x, z, dx, dz, enchant),
      onZombieWLanceImpact: (x, z, dx, dz, enchant) =>
        this.zombieKingVfx.emitWLanceImpact(x, z, dx, dz, enchant),
      onZombiePassiveMount: (x, z) => this.zombieKingVfx.emitPassiveMount(x, z),
      onZombieSyncPassiveMount: (id, active, x, y, z, isMoving, dt) =>
        this.zombieKingVfx.syncPassiveMount(id, active, x, y, z, isMoving, dt),
      onZombieRLegionSummon: (x, z) => this.zombieKingVfx.emitRLegionSummon(x, z),
      onZombieSyncRLegion: (id, active, x, y, z, hordePositions, dt) =>
        this.zombieKingVfx.syncRLegion(id, active, x, y, z, hordePositions, dt),
      onArianaQCast: (x, z, r, emp) => this.arianaVfx.emitQCast(x, z, r, emp),
      onArianaSyncQGarden: (id, x, z, r, emp, dt) => this.arianaVfx.syncQGarden(id, x, z, r, emp, dt),
      onArianaWEchoWave: (ox, oz, tgts, kind, sh) => this.arianaVfx.emitWEchoWave(ox, oz, tgts, kind, sh),
      onArianaECreate: () => this.arianaVfx.createButterflyProjectileVisual(),
      onArianaERecast: (x, y, z, emp) => this.arianaVfx.emitButterflyRecast(x, y, z, emp),
      onArianaSleepTrigger: (x, z) => this.arianaVfx.emitSleepTrigger(x, z),
      onArianaRCast: (x, z, r) => this.arianaVfx.emitDreamDimensionCast(x, z, r),
      onArianaSyncDreamDimension: (id, x, z, r, rem, dt) =>
        this.arianaVfx.syncDreamDimension(id, x, z, r, rem, dt),
    };
  }

  private handleAbilityKey(slot: AbilitySlot, fromUI = false) {
    const c = this.player;
    if (!c.alive || c.rakuInShell || isChampionHardCC(c)) return;

    const { sourceChampId, sourceSlot } = getEffectiveSlotSource(c, slot);
    if (sourceChampId === 'ariana' && sourceSlot === 'E' && c.arianaButterflyId) {
      const bf = this.projectiles.find((p) => p.id === c.arianaButterflyId);
      if (bf && (bf.recastsRemaining ?? 0) > 0) {
        this.executeAbility(c, slot, this.pointerWorld.x, this.pointerWorld.z, this.hoveredEnemyId);
        this.aimingSlot = null;
        this.heldCastSlot = null;
      }
      return;
    }

    // Allow rapid recasts immediately (except Berserk W2 throw, which benefits from aim indicator)
    if (
      (sourceChampId === 'raku_turtle' && sourceSlot === 'R' && c.rakuRidingR) ||
      (sourceChampId === 'taiga' && !c.taigaTigerForm && sourceSlot === 'Q' && c.taigaQ2Window > 0) ||
      (sourceChampId === 'taiga' && !c.taigaTigerForm && sourceSlot === 'W' && c.taigaWShieldActive) ||
      (sourceChampId === 'mole' && sourceSlot === 'E' && c.moleEWindowTimer > 0) ||
      (sourceChampId === 'martins' && sourceSlot === 'Q' && c.martinsQWindowTimer > 0) ||
      (sourceChampId === 'martins' && sourceSlot === 'W' && c.martinsWCounterWindow > 0)
    ) {
      this.executeAbility(c, slot, this.pointerWorld.x, this.pointerWorld.z, this.hoveredEnemyId);
      this.aimingSlot = null;
      this.heldCastSlot = null;
      return;
    }

    const isBerserkThrow = sourceChampId === 'berserk' && sourceSlot === 'W' && !!c.berserkGrabbedTargetId;
    const rank = c.abilityRanks[slot];
    if (!isBerserkThrow && (rank <= 0 || c.cooldowns[slot] > 0)) return;

    if (sourceChampId === 'mole' && sourceSlot === 'W') {
      this.spawnFloatingText(c.x, 2.3, c.z, 'Habilidade Passiva!', '#f59e0b', 0.9);
      return;
    }

    const aimMeta = getAimMetaForSlot(c, slot, this.getKitContext());
    const hasSpatialIndicator = aimMeta.range > 0 && aimMeta.castType !== 'passive';

    if (this.quickCast) {
      if (fromUI || !hasSpatialIndicator || aimMeta.castType === 'self') {
        this.executeAbility(c, slot, this.pointerWorld.x, this.pointerWorld.z, this.hoveredEnemyId);
        this.aimingSlot = null;
        this.heldCastSlot = null;
      } else {
        // Quick Cast with Indicator: show 3D direction & range while held, cast on key release
        this.heldCastSlot = slot;
        this.aimingSlot = null;
      }
    } else if (!hasSpatialIndicator || aimMeta.castType === 'self') {
      this.executeAbility(c, slot, this.pointerWorld.x, this.pointerWorld.z, this.hoveredEnemyId);
      this.aimingSlot = null;
      this.heldCastSlot = null;
    } else {
      this.aimingSlot = slot;
      this.heldCastSlot = null;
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
      cancelGolemHitReaction(c);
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
    cancelGolemHitReaction(c);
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
    const fromX = c.x;
    const fromZ = c.z;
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
    this.zacVfx.emitRBackflip(fromX, fromZ, c.x, c.z, proj ? proj.x : c.x, proj ? proj.z : c.z);

    if (proj) {
      proj.isRiderAttached = false;
      proj.boosted = true;
      proj.speed = 29;
      proj.maxDistance += 9.5;
      proj.damage *= 1.15;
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
      cancelGolemHitReaction(target as ChampionUnit);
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
    isAbility = false,
    isCrit = false,
    isMagic = false,
    isDot = false
  ) {
    if (!target.alive) return;

    let finalRaw = rawAmount;
    if (isAbility && attacker?.kind === 'champion' && this.mode === 'training') {
      const ac = attacker as ChampionUnit;
      const castSlot = ac.mesh.userData.lastCastSlot as AbilitySlot | undefined;
      const castChamp = (ac.mesh.userData.lastCastChampId as ChampionId | undefined) ?? ac.championId;
      const mult = castSlot ? this.devAbilityOverrides[castChamp]?.[castSlot]?.damageMult : undefined;
      if (mult !== undefined) {
        finalRaw *= mult;
      }
    }
    if (attacker) {
      const attackerInHostileDream = this.dreamDimensions.some(
        (d) =>
          d.lifeRemaining > 0 &&
          d.team !== attacker.team &&
          Math.hypot(attacker.x - d.x, attacker.z - d.z) <= d.radius
      );
      if (attackerInHostileDream) {
        finalRaw *= 0.72;
      }
    }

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

    let effectiveCrit = isCrit;
    if (target.kind === 'dummy' && !isAbility && attacker?.kind === 'champion') {
      const ac = attacker as ChampionUnit;
      const critChance = 0.25 + ac.items.filter((it) => it.id === 'phantom_edge').length * 0.25;
      if (!effectiveCrit && Math.random() < critChance) {
        effectiveCrit = true;
        finalRaw *= 1.5;
      }
    }

    let mitigation = 1;
    if (isMagic) {
      const shred = target.mrShredTimer > 0 ? target.mrShredAmount : 0;
      const effMR = target.magicResist - shred;
      mitigation = effMR >= 0 ? 100 / (100 + effMR) : 2 - 100 / (100 - effMR);
    } else {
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
      mitigation = 100 / (100 + effArmor);
    }
    const dmg = Math.max(1, Math.round(finalRaw * mitigation));

    if (this.mode === 'training' && attacker?.id === this.player.id) {
      this.devTotalDamage += dmg;
      this.devHitCount += 1;
      if (dmg > this.devPeakHit) this.devPeakHit = dmg;
      this.devTelemetrySamples.push({ time: this.matchTime, dmg });
      this.devRecentHits.unshift({
        id: this.uid('hit'),
        time: this.matchTime,
        targetName: target.name,
        raw: Math.round(finalRaw),
        final: dmg,
        damageType: isMagic ? 'Mágico' : 'Físico',
        isAbility,
        isCrit: effectiveCrit,
      });
      if (this.devRecentHits.length > 8) this.devRecentHits.length = 8;
    }

    if (this.mode === 'training' && this.devGodMode && target.id === this.player.id) {
      this.player.hp = this.player.maxHp;
      this.player.resource = this.player.maxResource;
      if (!isDot && target.kind === 'champion') {
        triggerGolemHitReaction(target as ChampionUnit, attackerPos);
      }
      this.spawnFloatingText(target.x, 2.0 + target.y, target.z, `GOD (${dmg})`, '#38bdf8', 0.85);
      return;
    }

    // If Raku is inside Passive Shell, damage hits Shell HP!
    if (target.kind === 'champion' && (target as ChampionUnit).rakuInShell) {
      const raku = target as ChampionUnit;
      raku.rakuShellHp -= dmg;
      raku.hitFlashTimer = 0.12;
      this.spawnFloatingText(target.x, 1.9, target.z, `-${dmg} (Casco)`, '#f87171', 0.9);
      if (raku.rakuShellHp <= 0) {
        raku.rakuInShell = false;
        raku.hp = 0;
        this.zacVfx.emitShellDestroyed(raku.x, raku.z);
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
    target.hitFlashTimer = effectiveCrit ? 0.2 : 0.12;

    if (target.kind === 'dummy') {
      const dummy = target as DummyUnit;
      dummy.regenDelayTimer = 3.5;
      const hx = attackerPos ? dummy.x - attackerPos.x : -Math.sin(dummy.facing);
      const hz = attackerPos ? dummy.z - attackerPos.z : -Math.cos(dummy.facing);
      const hLen = Math.hypot(hx, hz) || 1;
      dummy.lastHitDirX = hx / hLen;
      dummy.lastHitDirZ = hz / hLen;
      if (effectiveCrit) {
        dummy.critAnimTimer = 0.48;
        this.spawnRingVFX(dummy.x, dummy.z, 1.95, 0xfbbf24, 0.36);
      } else {
        dummy.hitAnimTimer = 0.28;
      }
    } else if (target.kind === 'champion') {
      const targetChamp = target as ChampionUnit;
      targetChamp.trainingRegenDelay = 4.0;
      if (!isDot && dmg > 0) {
        triggerGolemHitReaction(targetChamp, attackerPos);
      }
    }

    if (attacker?.kind === 'champion') {
      onChampionDamageDealt(this.getKitContext(), attacker as ChampionUnit, target, isAbility);
    }

    if (
      remainingDmg > 0 &&
      (target.kind === 'champion' || target.kind === 'dummy' || isAbility || attacker?.id === this.player.id)
    ) {
      const isDummyCrit = target.kind === 'dummy' && effectiveCrit;
      this.spawnFloatingText(
        target.x + (Math.random() - 0.5) * 0.6,
        (isDummyCrit ? 2.15 : 1.8) + target.y,
        target.z,
        isDummyCrit ? `CRÍTICO! -${remainingDmg}` : `-${remainingDmg}`,
        isDummyCrit ? '#fb923c' : isAbility ? '#fbbf24' : '#f87171',
        isDummyCrit ? 1.28 : isAbility ? 1.05 : 0.9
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
        this.golemVfx.emitScrapBreak(golem.x, golem.z);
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
      champ.respawnTimer = this.mode === 'training' ? 3.0 : 6 + champ.level * 1.4;
      champ.mesh.visible = false;
      champ.moveTarget = null;
      champ.attackTargetId = null;
      champ.rakuRidingR = false;
      champ.rakuETimer = 0;
      champ.golemWTimer = 0;
      champ.golemETimer = 0;
      champ.drowsyTimer = 0;
      champ.sleepTimer = 0;
      champ.arianaButterflyId = null;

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
        for (const c of [this.player, ...this.enemyChampions]) {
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
    } else if (target.kind === 'dummy') {
      const dummy = target as DummyUnit;
      dummy.respawnTimer = 2.45;
      dummy.deathAnimTimer = 2.45;
      dummy.stunTimer = 0;
      dummy.rootTimer = 0;
      dummy.suppressTimer = 0;
      dummy.slowTimer = 0;
      dummy.hitAnimTimer = 0;
      dummy.critAnimTimer = 0;
      dummy.y = 0;
      const dx = killer ? dummy.x - killer.x : dummy.lastHitDirX;
      const dz = killer ? dummy.z - killer.z : dummy.lastHitDirZ;
      const dLen = Math.hypot(dx, dz) || 1;
      dummy.deathDirX = dx / dLen;
      dummy.deathDirZ = dz / dLen;
      dummy.mesh.visible = true;
      this.spawnRingVFX(dummy.x, dummy.z, 2.35, 0xef4444, 0.5);
      this.spawnFloatingText(dummy.x, 2.35, dummy.z, 'BONECO ABATIDO!', '#ef4444', 1.15);
      soundEngine.playKnockup();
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

  private runSimulationStep(simDt: number) {
    if (!this.gameOver) {
      this.matchTime += simDt;

      // Animate river water flow
      this.textures.waterMap.offset.y -= simDt * 0.14;

      if (this.mode === 'lane_1v1' || (this.mode === 'training' && this.trainingOptions.spawnMinions)) {
        this.waveTimer -= simDt;
        if (this.waveTimer <= 0) {
          this.waveTimer = 26;
          this.spawnMinionWave();
        }
      }

      if (this.announcementTimer > 0) {
        this.announcementTimer -= simDt;
        if (this.announcementTimer <= 0) this.announcement = null;
      }

      this.updateChampion(this.player, simDt);
      for (const enemy of this.enemyChampions) {
        if (this.mode === 'lane_1v1' || enemy.id === this.activeTrainingEnemyId) {
          this.updateAI(enemy, simDt);
        }
        this.updateChampion(enemy, simDt);
      }
      updateEngineerUnitsAndZones(this.getKitContext(), simDt);
      this.updateMinions(simDt);
      this.updateTurrets(simDt);
      this.updateDummies(simDt);
      this.updateProjectiles(simDt);
      this.updateScraps(simDt);
      this.updateStuckShurikens(simDt);
    }

    this.updateVFX(simDt);
    this.zacVfx.update(simDt, this.camera);
    this.golemVfx.update(simDt, this.camera);
    this.engineerVfx.update(simDt, this.camera);
    this.moleVfx.update(simDt, this.camera);
    this.taigaVfx.update(simDt, this.camera);
    this.zombieKingVfx.update(simDt, this.camera);
    this.arianaVfx.update(simDt, this.camera);
    this.bloodVfx.update(simDt, this.camera);
    this.updateFloatingEvents(simDt);
  }

  private update(dt: number) {
    if (this.mode === 'training' && this.devPaused) {
      if (this.devAnimPreview.active) {
        const inspected = this.getInspectedChampion();
        animateChampionRig(inspected, dt, false, this.matchTime);
        if (inspected.championId === 'iron_golem') {
          const vfxDt = this.devAnimPreview.paused ? 0 : dt * Math.max(0.1, this.devAnimPreview.speed);
          this.syncGolemBoneVfx(inspected, vfxDt, false);
          this.golemVfx.update(vfxDt, this.camera);
        }
      }
    } else {
      const simDt = this.mode === 'training' ? dt * this.devTimeScale : dt;
      this.runSimulationStep(simDt);
    }

    if (this.mode === 'training') {
      if (this.devModelViewer.studioCamera && this.devModelViewer.turntable) {
        this.devModelViewer.orbitYaw += dt * 0.85;
      }
      this.syncDevVisualGizmos();
    }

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
        let sp = c.team === 'blue' ? this.map.blueSpawn : this.map.redSpawn;
        if (this.mode === 'training') {
          if (c.isPlayer) {
            sp = { x: -12, z: 12 };
          } else if (c.id === this.activeTrainingEnemyId) {
            sp = { x: 6, z: -6 };
          } else if (c.trainingHomePos) {
            sp = c.trainingHomePos;
          }
        }
        c.alive = true;
        c.hp = c.maxHp;
        c.resource = c.maxResource;
        c.x = sp.x;
        c.z = sp.z;
        c.y = 0;
        if (this.mode === 'training' && !c.isPlayer && c.id !== this.activeTrainingEnemyId) {
          c.facing = Math.PI * 0.25;
        }
        c.mesh.visible = true;
        this.spawnRingVFX(c.x, c.z, 2.5, 0x38bdf8, 0.5);
      }
      return;
    }

    // Cooldowns & Regens
    if (c.isPlayer && this.mode === 'training' && this.trainingOptions.zeroCooldowns) {
      c.cooldowns = { Q: 0, W: 0, E: 0, R: 0 };
      c.summonerCooldowns = { D: 0, F: 0 };
      c.passiveCooldown = 0;
      c.rakuQCharges = 3;
      c.rakuQRechargeTimer = 0;
      c.resource = c.maxResource;
    } else {
      for (const s of ['Q', 'W', 'E', 'R'] as AbilitySlot[]) {
        if (c.cooldowns[s] > 0) c.cooldowns[s] = Math.max(0, c.cooldowns[s] - dt);
      }
      if (c.passiveCooldown > 0) c.passiveCooldown = Math.max(0, c.passiveCooldown - dt);
      if (c.summonerCooldowns.D > 0) c.summonerCooldowns.D = Math.max(0, c.summonerCooldowns.D - dt);
      if (c.summonerCooldowns.F > 0) c.summonerCooldowns.F = Math.max(0, c.summonerCooldowns.F - dt);

      // Raku Q 3-shuriken charge recharge
      const rakuQSlot: AbilitySlot | undefined =
        c.championId === 'raku_turtle'
          ? 'Q'
          : c.championId === 'mimic'
          ? (['Q', 'W', 'E', 'R'] as AbilitySlot[]).find(
              (s) => c.mimicCopiedAbilities[s]?.sourceChampId === 'raku_turtle' && c.mimicCopiedAbilities[s]?.slot === 'Q'
            )
          : undefined;
      if (rakuQSlot && c.rakuQCharges < 3) {
        c.rakuQRechargeTimer -= dt;
        if (c.rakuQRechargeTimer <= 0) {
          c.rakuQCharges = Math.min(3, c.rakuQCharges + 1);
          c.cooldowns[rakuQSlot] = 0;
          if (c.rakuQCharges < 3) {
            const qRank = Math.max(1, c.abilityRanks[rakuQSlot]);
            const baseQCd = CHAMPIONS.raku_turtle.abilities.Q.cooldowns[Math.min(qRank - 1, 4)] ?? 7;
            const cdScale = 100 / (100 + this.getAbilityHaste(c));
            c.rakuQRechargeTimer = baseQCd * cdScale;
          } else {
            c.rakuQRechargeTimer = 0;
          }
        }
      }
    }
    if (c.golemScrapDropCooldown > 0) c.golemScrapDropCooldown = Math.max(0, c.golemScrapDropCooldown - dt);
    if (c.golemRAnimTimer > 0) c.golemRAnimTimer = Math.max(0, c.golemRAnimTimer - dt);
    if (c.rakuBackflipTimer > 0) c.rakuBackflipTimer = Math.max(0, c.rakuBackflipTimer - dt);
    if (c.rakuAnimSlashTimer > 0) c.rakuAnimSlashTimer = Math.max(0, c.rakuAnimSlashTimer - dt);

    if (this.mode === 'training' && this.devGodMode && c.isPlayer) {
      c.hp = c.maxHp;
      c.resource = c.maxResource;
    }

    const def = CHAMPIONS[c.championId];
    c.hp = Math.min(c.maxHp, c.hp + def.baseStats.hpRegen * dt);
    c.resource = Math.min(c.maxResource, c.resource + def.baseStats.resourceRegen * dt);

    // Idle training champions regenerate smoothly after 4s out of combat
    if (this.mode === 'training' && !c.isPlayer && c.id !== this.activeTrainingEnemyId) {
      c.attackTargetId = null;
      c.moveTarget = null;
      if ((c.trainingRegenDelay ?? 0) > 0) {
        c.trainingRegenDelay = Math.max(0, (c.trainingRegenDelay ?? 0) - dt);
      } else if (c.hp < c.maxHp) {
        c.hp = Math.min(c.maxHp, c.hp + c.maxHp * 0.35 * dt);
      }
    }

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

    // Buff Timers & Golem VFX state sync
    const isRoughlyMoving = !!c.moveTarget || !!c.attackTargetId || c.golemWTimer > 0;
    if (c.golemQTimer > 0) c.golemQTimer = Math.max(0, c.golemQTimer - dt);
    if (c.golemQAnimTimer > 0) c.golemQAnimTimer = Math.max(0, c.golemQAnimTimer - dt);
    if (c.golemHitTimer > 0) c.golemHitTimer = Math.max(0, c.golemHitTimer - dt);

    if (c.golemEAnimTimer > 0) c.golemEAnimTimer = Math.max(0, c.golemEAnimTimer - dt);
    if (c.golemETimer > 0) {
      c.golemETimer -= dt;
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
    this.golemVfx.syncArmorStacks(c.id, c.golemArmorStacks, c.x, c.y, c.z, dt);

    // Raku Shell State (Passive Último Refúgio)
    if (c.rakuInShell) {
      c.rakuShellTimer -= dt;
      c.rakuShellTickTimer -= dt;
      this.zacVfx.syncShellAura(c.id, true, c.x, c.z, c.rakuShellHp / Math.max(1, c.rakuShellMaxHp), dt);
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
        this.zacVfx.syncShellAura(c.id, false, c.x, c.z, 1, dt);
        this.zacVfx.emitShellRebirth(c.x, c.z);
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
      this.zacVfx.syncChampionESpin(c.id, true, c.x, c.y, c.z, c.facing, dt);
      if (c.rakuETickTimer <= 0) {
        c.rakuETickTimer = 0.4;
        const rank = c.abilityRanks.E;
        const spinDmg = 42 + rank * 22 + c.ad * 0.48;
        for (const e of this.getEnemiesOf(c.team)) {
          if (e.kind !== 'nexus' && Math.hypot(e.x - c.x, e.z - c.z) <= 3.15 + e.radius * 0.4) {
            this.applyDamage(e, spinDmg, c, { x: c.x, z: c.z }, true);
            this.applyBleed(e, c, 14 + rank * 7 + c.ad * 0.16);
            this.zacVfx.emitEHit(e.x, e.z, c.x, c.z);
          }
        }
        soundEngine.playShurikenThrow();
      }
      if (c.rakuETimer <= 0) {
        c.rakuETimer = 0;
        this.zacVfx.syncChampionESpin(c.id, false, c.x, c.y, c.z, c.facing, dt);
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
          this.golemVfx.emitWHit(e.x, e.z, c.x, c.z);
          soundEngine.playHit(true);
        }
      }
      this.golemVfx.syncWSpinDash(c.id, true, c.x, c.y, c.z, c.facing, dt);
      if (c.golemWTimer <= 0) {
        c.golemWTimer = 0;
        this.golemVfx.syncWSpinDash(c.id, false, c.x, c.y, c.z, c.facing, dt);
      }
      this.updateCommonEntityState(c, dt);
      this.animateChampionMesh(c, dt, true);
      return;
    } else {
      this.golemVfx.syncWSpinDash(c.id, false, c.x, c.y, c.z, c.facing, dt);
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

    if (this.dreamDimensions.length > 0) {
      this.recalculateStats(c);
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
          if (c.rootTimer <= 0) {
            isMoving = this.moveEntityToward(c, target.x, target.z, dt);
          }
        } else {
          c.facing = Math.atan2(target.x - c.x, target.z - c.z);
          if (c.attackCooldown <= 0 && c.attackWindup <= 0) {
            cancelGolemHitReaction(c);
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
      } else if (c.rootTimer <= 0) {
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
          triggerBasicAttackAnim(c);
          let aaDmg = c.ad;

          if (c.golemQTimer > 0) {
            const qRank = c.abilityRanks.Q;
            aaDmg += 24 + qRank * 16;
            triggerChampionAnim(c, 'overhead_slam', 0.45);
            this.golemVfx.emitQHit(tgt.x, tgt.z, c.x, c.z);
            if (tgt.qKnockupImmunityTimer <= 0 && tgt.kind !== 'turret' && tgt.kind !== 'nexus') {
              this.launchAirborne(tgt, 0.2, 1.05);
              tgt.qKnockupImmunityTimer = 0.9;
              this.spawnFloatingText(tgt.x, 2.3, tgt.z, 'Suspenso!', '#fbbf24', 0.9);
              soundEngine.playKnockup();
            } else {
              soundEngine.playHit(true);
            }
          } else {
            if (c.championId === 'iron_golem') {
              this.golemVfx.emitBasicSmash(c.x, c.z, tgt.x, tgt.z);
            } else if (c.championId === 'mole') {
              this.moleVfx.emitBasicClaw(c.x, c.z, tgt.x, tgt.z);
            } else if (c.championId === 'taiga') {
              this.taigaVfx.emitBasicAttack(c.x, c.z, tgt.x, tgt.z, c.taigaTigerForm);
            } else if (c.championId === 'zombie_king') {
              this.zombieKingVfx.emitBasicAttack(
                c.x,
                c.z,
                tgt.x,
                tgt.z,
                c.zombieWeapon,
                c.zombieEnchantTimer > 0 ? c.zombieEnchant : 'none'
              );
            }
            soundEngine.playHit(c.championId === 'iron_golem');
          }

          if (c.championId === 'raku_turtle') {
            c.rakuAnimSlashTimer = 0.22;
          }

          aaDmg = applyChampionAutoAttackOnHit(this.getKitContext(), c, tgt, aaDmg);
          if (c.attackRange > 3.6) {
            // Ranged champion auto-attack (Engenheiro, Monge do Deserto, Rei Zumbi Tridente, Ariana)
            if (c.championId === 'ariana') {
              this.arianaVfx.emitBasicCast(c.x, c.z, tgt.x, tgt.z);
            }
            const projColor =
              c.championId === 'ariana' ? 0xe879f9 : c.team === 'blue' ? 0x38bdf8 : 0xf43f5e;
            this.spawnAutoProjectile(c, tgt, projColor);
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

    const markedEntity =
      c.engMarkedTimer > 0 && c.engMarkedTargetId ? this.findEntityById(c.engMarkedTargetId) : null;
    this.engineerVfx.syncCommandMark(
      c.id,
      markedEntity && markedEntity.alive
        ? { x: markedEntity.x, y: markedEntity.y, z: markedEntity.z, radius: markedEntity.radius }
        : null,
      dt
    );

    updateChampionKitTick(this.getKitContext(), c, dt, isMoving);
    this.animateChampionMesh(c, dt, isMoving);
    if (c.championId === 'iron_golem') {
      const devAnim = c.mesh.userData.devAnimOverride as DevAnimOverride | undefined;
      const vfxDt =
        devAnim?.active && devAnim.paused
          ? 0
          : devAnim?.active
          ? dt * Math.max(0.1, devAnim.speed)
          : dt;
      this.syncGolemBoneVfx(c, vfxDt, isRoughlyMoving);
    }
  }

  private syncGolemBoneVfx(c: ChampionUnit, vfxDt: number, isMoving: boolean) {
    computeBipedVfxAnchors(c.mesh, c.x, c.y, c.z, c.facing, this.golemAnchors);

    const devAnim = c.mesh.userData.devAnimOverride as DevAnimOverride | undefined;
    const devWithVfx = this.devAnimPreview.withVfx ?? true;
    const isPreviewing = Boolean(devAnim?.active);

    if (isPreviewing && devAnim) {
      const prevAct = c.mesh.userData.devPrevAnimAction as string | undefined;
      const prevP = (c.mesh.userData.devPrevAnimProgress as number | undefined) ?? -1;
      if (prevAct !== devAnim.action || devAnim.progress < prevP - 0.35) {
        c.golemQPeakFired = false;
        c.golemEPeakFired = false;
        c.golemEShieldPop = 0;
      }
      c.mesh.userData.devPrevAnimAction = devAnim.action;
      c.mesh.userData.devPrevAnimProgress = devAnim.progress;
    }

    const previewQ = Boolean(isPreviewing && devAnim?.action === 'golem_q_flex' && devWithVfx);
    const previewE = Boolean(isPreviewing && devAnim?.action === 'golem_e_stomp' && devWithVfx);
    const previewW = Boolean(isPreviewing && devAnim?.action === 'golem_w_spin' && devWithVfx);

    // 1. Q Hand-Anchored Spheres
    let qActive = false;
    let qIntensity = 0;
    if (previewQ && devAnim) {
      qActive = true;
      const p = devAnim.progress;
      if (p >= 0.42 && !c.golemQPeakFired && vfxDt > 0) {
        c.golemQPeakFired = true;
        this.golemVfx.emitQActivate(
          c.x,
          c.z,
          c.facing,
          this.golemAnchors.leftHand,
          this.golemAnchors.rightHand
        );
      }
      if (p < 0.36) {
        qIntensity = 0;
      } else if (p < 0.48) {
        qIntensity = ((p - 0.36) / 0.12) * 1.45;
      } else {
        const settle = THREE.MathUtils.lerp(1.45, 0.95, THREE.MathUtils.clamp((p - 0.48) / 0.32, 0, 1));
        const endFade = 1 - THREE.MathUtils.smoothstep(p, 0.88, 1.0);
        qIntensity = settle * endFade;
      }
    } else if (!isPreviewing && c.golemQTimer > 0) {
      qActive = true;
      const p = c.golemQAnimTimer > 0 ? THREE.MathUtils.clamp(1 - c.golemQAnimTimer / 0.56, 0, 1) : 1;
      if (p >= 0.42 && !c.golemQPeakFired) {
        c.golemQPeakFired = true;
        this.golemVfx.emitQActivate(
          c.x,
          c.z,
          c.facing,
          this.golemAnchors.leftHand,
          this.golemAnchors.rightHand
        );
        soundEngine.playHit(true);
      }
      if (c.golemQAnimTimer > 0) {
        if (p < 0.36) qIntensity = 0;
        else if (p < 0.48) qIntensity = ((p - 0.36) / 0.12) * 1.45;
        else qIntensity = THREE.MathUtils.lerp(1.45, 1.0, (p - 0.48) / 0.52);
      } else {
        qIntensity = 1.0;
      }
    }
    this.golemVfx.syncQOverdrive(
      c.id,
      qActive,
      this.golemAnchors.leftHand,
      this.golemAnchors.rightHand,
      qIntensity,
      vfxDt
    );

    // 2. E Shield Dome + 7 Joint Dark Volumetric Smoke
    let eActive = false;
    let shieldVisible = false;
    let shieldPop = 0;
    let smokeMode: 'none' | 'prep' | 'active' = 'none';

    if (previewE && devAnim) {
      eActive = true;
      const p = devAnim.progress;
      if (p < 0.50) {
        shieldVisible = false;
        shieldPop = 0;
        smokeMode = vfxDt > 0 && p > 0.10 ? 'prep' : 'none';
      } else {
        if (!c.golemEPeakFired && vfxDt > 0) {
          c.golemEPeakFired = true;
          this.golemVfx.emitEStompBurst(this.golemAnchors);
        }
        shieldVisible = true;
        shieldPop = THREE.MathUtils.clamp((p - 0.50) / 0.24, 0, 1);
        smokeMode = vfxDt > 0 && p < 0.94 ? 'active' : 'none';
      }
    } else if (!isPreviewing && c.golemETimer > 0) {
      eActive = true;
      const p = c.golemEAnimTimer > 0 ? THREE.MathUtils.clamp(1 - c.golemEAnimTimer / 0.85, 0, 1) : 1;
      if (p < 0.50 && c.golemEAnimTimer > 0) {
        shieldVisible = false;
        shieldPop = 0;
        smokeMode = 'prep';
      } else {
        if (!c.golemEPeakFired) {
          c.golemEPeakFired = true;
          c.golemEShieldPop = 0.02;
          this.golemVfx.emitEStompBurst(this.golemAnchors);
          soundEngine.playSteamClang();
        }
        c.golemEShieldPop = Math.min(1, c.golemEShieldPop + Math.max(0, vfxDt) / 0.24);
        shieldVisible = true;
        shieldPop = c.golemEShieldPop;
        smokeMode = isMoving || c.golemETimer > 0.4 ? 'active' : 'prep';
      }
    }
    this.golemVfx.syncEOvercharge(
      c.id,
      eActive,
      shieldVisible,
      shieldPop,
      smokeMode,
      this.golemAnchors,
      vfxDt
    );

    if (previewW) {
      this.golemVfx.syncWSpinDash(c.id, true, c.x, c.y, c.z, c.facing, vfxDt);
    } else if (c.golemWTimer <= 0) {
      this.golemVfx.syncWSpinDash(c.id, false, c.x, c.y, c.z, c.facing, 0);
    }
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
    if (e.rootTimer > 0) e.rootTimer = Math.max(0, e.rootTimer - dt);
    if (e.suppressTimer > 0) e.suppressTimer = Math.max(0, e.suppressTimer - dt);
    if (e.huntMarkTimer > 0) e.huntMarkTimer = Math.max(0, e.huntMarkTimer - dt);
    this.taigaVfx.syncHuntMark(e.id, e.alive && e.huntMarkTimer > 0, e.x, e.y, e.z, e.radius, dt);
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
    if (e.drowsyTimer > 0) {
      e.drowsyTimer = Math.max(0, e.drowsyTimer - dt);
      if (e.drowsyTimer <= 0) {
        e.drowsySourceId = null;
        e.drowsyCastTag = null;
      }
    }
    if (e.sleepTimer > 0) {
      e.sleepTimer = Math.max(0, e.sleepTimer - dt);
    }
    if (e.sleepImmunityTimer > 0) {
      e.sleepImmunityTimer = Math.max(0, e.sleepImmunityTimer - dt);
    }
    if (e.mrShredTimer > 0) {
      e.mrShredTimer -= dt;
      if (e.mrShredTimer <= 0) {
        e.mrShredTimer = 0;
        e.mrShredAmount = 0;
      }
    }
    this.arianaVfx.syncTargetDrowsyAndSleep(
      e.id,
      e.x,
      e.y,
      e.z,
      e.radius,
      e.alive && e.drowsyTimer > 0,
      e.alive && e.sleepTimer > 0,
      dt
    );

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
      if (e.onLandShockwave && e.airborneTimer > 0) {
        this.golemVfx.updateRLaunchedTrail(e.id, e.x, e.y + 0.85, e.z);
      }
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
          this.golemVfx.emitRLandSlam(e.x, e.z, sw.radius);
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
        this.applyDamage(e, b.damagePerTick * b.stacks, src, src ? { x: src.x, z: src.z } : null, true, false, false, true);
        if ((b.kind ?? 'bleed') === 'bleed') {
          this.bloodVfx.emitBleedTick({ x: e.x, y: e.y + 1.0, z: e.z }, b.stacks, 1.05);
        }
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
        } else {
          this.engineerVfx.syncStructureAura(t.id, t.x, t.z, 'turret_nest', true, true, dt);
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
      const rig = d.mesh.userData.dummyRig as DummyRig | undefined;
      d.mesh.position.set(d.x, d.y, d.z);
      d.mesh.rotation.y = d.facing;

      // 1. DEATH & REBIRTH LIFECYCLE
      if (!d.alive) {
        d.respawnTimer -= dt;
        const elapsedDeath = Math.max(0, d.deathAnimTimer - d.respawnTimer);
        const collapseT = Math.min(1, elapsedDeath / 0.52);
        const easeFall = 1 - Math.pow(1 - collapseT, 2.4);
        const floorBounce =
          collapseT > 0.78 ? Math.sin(((collapseT - 0.78) / 0.22) * Math.PI) * 0.14 : 0;

        if (rig) {
          rig.stunGroup.visible = false;
          rig.rootGroup.visible = false;
          rig.rebirthGroup.visible = false;
          rig.critBurstGroup.visible = false;

          // Transform fall direction into dummy's local space
          const cosF = Math.cos(d.facing);
          const sinF = Math.sin(d.facing);
          const localDirX = d.deathDirX * cosF - d.deathDirZ * sinF;
          const localDirZ = d.deathDirX * sinF + d.deathDirZ * cosF;
          const fallAngle = easeFall * 1.46 - floorBounce;

          rig.pivotGroup.rotation.set(localDirZ * fallAngle, 0, -localDirX * fallAngle);
          rig.pivotGroup.position.set(0, Math.sin(collapseT * Math.PI) * 0.18 - easeFall * 0.06, 0);
          rig.pivotGroup.scale.set(1 + easeFall * 0.06, 1 - easeFall * 0.08, 1 + easeFall * 0.06);

          const fadeOut = d.respawnTimer < 0.45 ? Math.max(0.25, d.respawnTimer / 0.45) : 1.0;
          for (let i = 0; i < rig.materials.length; i++) {
            const mat = rig.materials[i];
            mat.emissive.copy(rig.baseEmissives[i]);
            mat.emissiveIntensity = 0;
            mat.transparent = fadeOut < 1;
            mat.opacity = fadeOut;
          }
        }

        if (d.respawnTimer <= 0) {
          d.alive = true;
          d.hp = d.maxHp;
          d.shield = 0;
          d.regenDelayTimer = 0;
          d.rebirthAnimTimer = 0.85;
          d.hitAnimTimer = 0;
          d.critAnimTimer = 0;
          d.wasAirborne = false;
          d.landBounceTimer = 0;
          this.spawnRingVFX(d.x, d.z, 2.8, 0x10b981, 0.55);
          this.spawnFloatingText(d.x, 2.5, d.z, 'RENASCIDO!', '#10b981', 1.15);
          soundEngine.playLevelUp();
        }
        continue;
      }

      this.updateCommonEntityState(d, dt);
      if (d.hitAnimTimer > 0) d.hitAnimTimer = Math.max(0, d.hitAnimTimer - dt);
      if (d.critAnimTimer > 0) d.critAnimTimer = Math.max(0, d.critAnimTimer - dt);
      if (d.rebirthAnimTimer > 0) d.rebirthAnimTimer = Math.max(0, d.rebirthAnimTimer - dt);
      if (d.landBounceTimer > 0) d.landBounceTimer = Math.max(0, d.landBounceTimer - dt);

      if (d.airborneTimer > 0) {
        d.wasAirborne = true;
      } else if (d.wasAirborne) {
        d.wasAirborne = false;
        d.landBounceTimer = 0.28;
      }

      if (d.regenDelayTimer > 0) {
        d.regenDelayTimer -= dt;
      } else if (d.hp < d.maxHp) {
        d.hp = Math.min(d.maxHp, d.hp + 400 * dt);
      }

      if (!rig) continue;

      let posY = 0;
      let rotX = 0;
      let rotY = 0;
      let rotZ = 0;
      let sx = 1;
      let sy = 1;
      let sz = 1;

      const cosF = Math.cos(d.facing);
      const sinF = Math.sin(d.facing);
      const localHitX = d.lastHitDirX * cosF - d.lastHitDirZ * sinF;
      const localHitZ = d.lastHitDirX * sinF + d.lastHitDirZ * cosF;

      // 2. REBIRTH ANIMATION (Renascimento)
      if (d.rebirthAnimTimer > 0) {
        const p = 1 - d.rebirthAnimTimer / 0.85;
        const c1 = 1.70158;
        const c3 = c1 + 1;
        const easeBack = 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
        const easeCubic = 1 - Math.pow(1 - p, 3);
        posY += -(1 - easeBack) * 0.95;
        rotY += (1 - easeCubic) * Math.PI * 2;
        sy *= Math.max(0.35, 0.35 + 0.65 * easeBack);
        const wide = 1 + Math.sin(p * Math.PI) * 0.18;
        sx *= wide;
        sz *= wide;

        rig.rebirthGroup.visible = true;
        rig.rebirthGroup.rotation.y += dt * 4.2;
        const auraScale = 0.65 + p * 0.75;
        rig.rebirthGroup.scale.set(auraScale, 0.7 + p * 0.6, auraScale);
      } else {
        rig.rebirthGroup.visible = false;
      }

      // 3. AIRBORNE / KNOCKUP & LANDING BOUNCE (Levantamento)
      if (d.airborneTimer > 0) {
        const tAir = this.matchTime;
        sy *= 1.15;
        sx *= 0.9;
        sz *= 0.9;
        rotX += Math.sin(tAir * 13) * 0.32;
        rotZ += Math.cos(tAir * 10.5) * 0.36;
        rotY += Math.sin(tAir * 8.5) * 0.55;
      } else if (d.landBounceTimer > 0) {
        const lp = 1 - d.landBounceTimer / 0.28;
        const squash = Math.sin(lp * Math.PI) * 0.24;
        sy *= 1 - squash;
        sx *= 1 + squash * 0.75;
        sz *= 1 + squash * 0.75;
      }

      // 4. ROOTED / SUPPRESSED (Enraizado)
      const isRooted = d.rootTimer > 0 || d.suppressTimer > 0;
      if (isRooted) {
        rig.rootGroup.visible = true;
        rig.rootGroup.rotation.y += dt * 1.6;
        const rootPulse = 0.95 + Math.sin(this.matchTime * 10) * 0.08;
        rig.rootGroup.scale.set(rootPulse, 1.0, rootPulse);
        rotZ += Math.sin(this.matchTime * 34) * 0.045;
        rotX += Math.cos(this.matchTime * 29) * 0.035;
        sy *= 0.95;
      } else {
        rig.rootGroup.visible = false;
      }

      // 5. STUNNED / SLEEPING
      if (d.stunTimer > 0) {
        rig.stunGroup.visible = true;
        rig.stunGroup.rotation.y += dt * 5.8;
        rotZ += Math.sin(this.matchTime * 7.5) * 0.22;
        rotX += 0.14 + Math.cos(this.matchTime * 5.2) * 0.12;
        sy *= 0.94;
      } else {
        rig.stunGroup.visible = false;
      }

      if (d.sleepTimer > 0) {
        rotX += 0.24 + Math.sin(this.matchTime * 2.2) * 0.05;
        sy *= 0.92;
      }

      // 6. CRITICAL DAMAGE RECOIL (Receber Dano Crítico)
      if (d.critAnimTimer > 0) {
        const u = d.critAnimTimer / 0.48; // 1 -> 0
        const p = 1 - u;
        const whip = Math.sin(p * Math.PI) * u;
        const tilt = whip * 0.62;
        rotX += localHitZ * tilt;
        rotZ += -localHitX * tilt;
        rotY += Math.sin(p * Math.PI * 2) * 0.55 * u;
        const squash = Math.sin(p * Math.PI * 2) * 0.18 * u;
        sy *= 1 - squash;
        sx *= 1 + squash * 0.75;
        sz *= 1 + squash * 0.75;

        rig.critBurstGroup.visible = true;
        rig.critBurstGroup.rotation.y = this.camera ? this.camera.rotation.y : 0;
        rig.critBurstGroup.rotation.z += dt * 9.0;
        const cScale = 0.75 + p * 0.95;
        rig.critBurstGroup.scale.setScalar(cScale);
      } else {
        rig.critBurstGroup.visible = false;
      }

      // 7. NORMAL DAMAGE RECOIL (Receber Dano)
      if (d.hitAnimTimer > 0) {
        const u = d.hitAnimTimer / 0.28;
        const p = 1 - u;
        const recoil = Math.sin(p * Math.PI) * u * 0.28;
        rotX += localHitZ * recoil;
        rotZ += -localHitX * recoil;
        const squash = Math.sin(p * Math.PI) * 0.11 * u;
        sy *= 1 - squash;
        sx *= 1 + squash * 0.6;
        sz *= 1 + squash * 0.6;
      }

      rig.pivotGroup.position.set(0, posY, 0);
      rig.pivotGroup.rotation.set(rotX, rotY, rotZ);
      rig.pivotGroup.scale.set(sx, sy, sz);

      // Material Emissive Feedback
      for (let i = 0; i < rig.materials.length; i++) {
        const mat = rig.materials[i];
        mat.transparent = false;
        mat.opacity = 1;
        if (d.critAnimTimer > 0.24) {
          mat.emissive.setHex(0xfbbf24);
          mat.emissiveIntensity = 0.85 * ((d.critAnimTimer - 0.24) / 0.24);
        } else if (d.hitFlashTimer > 0) {
          mat.emissive.setHex(0xf87171);
          mat.emissiveIntensity = 0.65 * (d.hitFlashTimer / 0.12);
        } else if (d.rebirthAnimTimer > 0) {
          mat.emissive.setHex(0x34d399);
          mat.emissiveIntensity = 0.7 * (d.rebirthAnimTimer / 0.85);
        } else if (d.sleepTimer > 0) {
          mat.emissive.setHex(0xc084fc);
          mat.emissiveIntensity = 0.28 + Math.sin(this.matchTime * 3.5) * 0.1;
        } else if (d.drowsyTimer > 0) {
          mat.emissive.setHex(0xa855f7);
          mat.emissiveIntensity = 0.15 + Math.sin(this.matchTime * 5) * 0.06;
        } else if (isRooted) {
          mat.emissive.setHex(0x10b981);
          mat.emissiveIntensity = 0.22 + Math.sin(this.matchTime * 8) * 0.1;
        } else if (d.stunTimer > 0) {
          mat.emissive.setHex(0xfbbf24);
          mat.emissiveIntensity = 0.18 + Math.sin(this.matchTime * 8) * 0.08;
        } else {
          mat.emissive.copy(rig.baseEmissives[i]);
          mat.emissiveIntensity = 0;
        }
      }
    }
  }

  private spawnAutoProjectile(source: CombatEntity, target: CombatEntity, color: number, isTurret = false) {
    let engVfxTheme: EngineerProjectileTheme | undefined;
    if (source.kind === 'champion' && (source as ChampionUnit).championId === 'engineer') {
      engVfxTheme = 'eng_bolt';
    } else if (source.kind === 'eng_structure') {
      engVfxTheme = 'eng_artillery';
    } else if (source.kind === 'eng_robot') {
      engVfxTheme = (source as EngineerRobot).robotRole === 'support' ? 'eng_support' : 'eng_bolt';
    } else if (source.kind === 'eng_automaton') {
      engVfxTheme = 'eng_automaton';
    }

    let zombieEnchant: ArcaneEnchant | undefined;
    let orbColor = color;
    if (source.kind === 'champion' && (source as ChampionUnit).championId === 'zombie_king') {
      const zk = source as ChampionUnit;
      zombieEnchant = zk.zombieEnchantTimer > 0 ? zk.zombieEnchant : 'none';
      orbColor =
        zombieEnchant === 'flame'
          ? 0xf97316
          : zombieEnchant === 'frost'
          ? 0x38bdf8
          : zombieEnchant === 'repel'
          ? 0xa855f7
          : zombieEnchant === 'sharpen'
          ? 0xe2e8f0
          : 0xa3e635;
    }

    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(isTurret ? 0.36 : 0.2, 8, 8),
      new THREE.MeshBasicMaterial({ color: orbColor })
    );
    const startY = isTurret ? (source.kind === 'eng_automaton' ? 1.85 : 4.4) : 1.1;
    orb.position.set(source.x, startY, source.z);
    this.scene.add(orb);

    if (engVfxTheme) {
      this.engineerVfx.emitMuzzleFlash(source.x, startY, source.z, engVfxTheme);
    }

    const baseSpd = isTurret ? this.devProjectileKindSpeeds.turret : this.devProjectileKindSpeeds.auto;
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
      speed: baseSpd,
      distanceTraveled: 0,
      maxDistance: 30,
      radius: 0.35,
      damage: source.ad,
      targetId: target.id,
      engVfxTheme,
      zombieEnchant,
      hitIds: new Set(),
      mesh: orb,
    });
  }

  private isPlayerInsideHostileDreamDimension(): DreamDimensionZone | null {
    if (!this.player || !this.player.alive) return null;
    for (const d of this.dreamDimensions) {
      if (
        d.lifeRemaining > 0 &&
        d.team !== this.player.team &&
        Math.hypot(this.player.x - d.x, this.player.z - d.z) <= d.radius
      ) {
        return d;
      }
    }
    return null;
  }

  private updateProjectiles(dt: number) {
    const hostileDim = this.isPlayerInsideHostileDreamDimension();
    const projMult = this.mode === 'training' ? this.devProjectileSpeedMult : 1.0;

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      const hiddenByDream = !!hostileDim && p.team === hostileDim.team;
      const effSpeed = p.speed * projMult;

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
          if (p.engVfxTheme) {
            this.engineerVfx.emitProjectileImpact(tgt.x, tgt.y + 1.0, tgt.z, p.engVfxTheme);
          } else if (p.zombieEnchant !== undefined) {
            this.zombieKingVfx.emitTridentHit(tgt.x, tgt.z, p.zombieEnchant);
          }
          this.scene.remove(p.mesh);
          this.projectiles.splice(i, 1);
          continue;
        }
        p.x += (dx / dist) * effSpeed * dt;
        p.y += (dy / dist) * effSpeed * dt;
        p.z += (dz / dist) * effSpeed * dt;
        p.mesh.position.set(p.x, p.y, p.z);
        p.mesh.visible = !hiddenByDream;
        if (!hiddenByDream) {
          if (p.engVfxTheme) {
            this.engineerVfx.updateProjectileTrail(p.id, p.x, p.y, p.z, p.engVfxTheme);
          } else if (p.zombieEnchant !== undefined) {
            this.zombieKingVfx.updateTridentTrail(p.id, p.x, p.y, p.z, p.zombieEnchant);
          }
        }
        continue;
      }

      // Smooth curved steering & optional Dream Dimension partial homing for Ariana's Butterfly
      if (p.kind === 'ariana_e') {
        const owner = this.findEntityById(p.ownerId) as ChampionUnit | null;
        const isEmpowered = !!(p.empowered || (owner && hasActiveArianaDream(this.getKitContext(), owner)));
        p.empowered = isEmpowered;

        let desiredX = p.targetDirX ?? p.dirX;
        let desiredZ = p.targetDirZ ?? p.dirZ;

        if (isEmpowered && (p.recastCount ?? 0) > 0) {
          const candidates = this.getEnemiesOf(p.team).filter(
            (e) =>
              !p.hitIds.has(e.id) &&
              e.kind !== 'nexus' &&
              e.kind !== 'turret' &&
              Math.hypot(e.x - p.x, e.z - p.z) <= 7.5
          );
          candidates.sort((a, b) => {
            const aPri = a.kind === 'champion' || a.kind === 'dummy' ? 0 : 1;
            const bPri = b.kind === 'champion' || b.kind === 'dummy' ? 0 : 1;
            if (aPri !== bPri) return aPri - bPri;
            return Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z);
          });
          const homingTgt = candidates[0];
          if (homingTgt) {
            const hx = homingTgt.x - p.x;
            const hz = homingTgt.z - p.z;
            const hLen = Math.hypot(hx, hz) || 1;
            desiredX = desiredX * 0.55 + (hx / hLen) * 0.45;
            desiredZ = desiredZ * 0.55 + (hz / hLen) * 0.45;
            const dLen = Math.hypot(desiredX, desiredZ) || 1;
            desiredX /= dLen;
            desiredZ /= dLen;
          }
        }

        const steerRate = Math.min(1, 9.0 * dt);
        p.dirX += (desiredX - p.dirX) * steerRate;
        p.dirZ += (desiredZ - p.dirZ) * steerRate;
        const dirLen = Math.hypot(p.dirX, p.dirZ) || 1;
        p.dirX /= dirLen;
        p.dirZ /= dirLen;
      }

      // Linear / Curved Skillshot Projectiles (Raku Q, Raku R, Rei Zumbi Tridente, Ariana E)
      const step = effSpeed * dt;
      p.x += p.dirX * step;
      p.z += p.dirZ * step;
      p.distanceTraveled += step;
      if (p.kind === 'ariana_e') {
        p.y = 1.15 + Math.sin(this.matchTime * 9 + p.distanceTraveled) * 0.14;
      }
      p.mesh.position.set(p.x, p.y, p.z);
      p.mesh.visible = !hiddenByDream;

      if (p.kind === 'raku_q' || p.kind === 'raku_r') {
        p.mesh.rotation.y += dt * 20;
      } else if (p.kind === 'zombie_trident') {
        p.mesh.rotation.z += dt * 10;
      }

      if (p.kind === 'raku_q') {
        if (!hiddenByDream) this.zacVfx.updateProjectileTrail(p.id, p.x, p.y, p.z, 'raku_q');
        // Check wall hit
        const hitWall = this.map.walls.find(
          (w) => Math.hypot(p.x - w.x, p.z - w.z) <= w.radius + 0.25
        );
        if (hitWall) {
          const nx = p.x - hitWall.x;
          const nz = p.z - hitWall.z;
          const nlen = Math.hypot(nx, nz) || 1;
          const stuckX = hitWall.x + (nx / nlen) * hitWall.radius;
          const stuckZ = hitWall.z + (nz / nlen) * hitWall.radius;
          this.createStuckShuriken(
            p.ownerId,
            p.team,
            null,
            stuckX,
            stuckZ,
            nx / nlen,
            nz / nlen
          );
          this.zacVfx.emitQWallImpact(stuckX, stuckZ, nx / nlen, nz / nlen);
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
          this.zacVfx.emitQEnemyImpact(hitEnemy.x, hitEnemy.z, p.dirX, p.dirZ);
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
        if (!hiddenByDream) this.zacVfx.updateProjectileTrail(p.id, p.x, p.y, p.z, 'raku_r', !!p.boosted);
        const owner = this.findEntityById(p.ownerId) as ChampionUnit | null;
        for (const e of this.getEnemiesOf(p.team)) {
          if (!p.hitIds.has(e.id) && e.kind !== 'nexus' && Math.hypot(e.x - p.x, e.z - p.z) <= e.radius + p.radius) {
            p.hitIds.add(e.id);
            this.applyDamage(e, p.damage, owner, { x: p.x, z: p.z }, true);
            if (owner) {
              const rank = owner.abilityRanks.R;
              this.applyBleed(e, owner, 32 + rank * 18 + owner.ad * 0.3);
            }
            this.zacVfx.emitRHit(e.x, e.z, p.dirX, p.dirZ);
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
        if (!hiddenByDream) this.zombieKingVfx.updateTridentTrail(p.id, p.x, p.y, p.z, p.zombieEnchant ?? 'none');
        const owner = this.findEntityById(p.ownerId) as ChampionUnit | null;
        for (const e of this.getEnemiesOf(p.team)) {
          if (!p.hitIds.has(e.id) && e.kind !== 'nexus' && Math.hypot(e.x - p.x, e.z - p.z) <= e.radius + p.radius) {
            p.hitIds.add(e.id);
            this.applyDamage(e, p.damage, owner, { x: p.x, z: p.z }, true);
            this.zombieKingVfx.emitTridentHit(e.x, e.z, p.zombieEnchant ?? 'none');
            soundEngine.playHit(true);
          }
        }
        if (p.distanceTraveled >= p.maxDistance) {
          this.scene.remove(p.mesh);
          this.projectiles.splice(i, 1);
        }
      } else if (p.kind === 'ariana_e') {
        const owner = this.findEntityById(p.ownerId) as ChampionUnit | null;
        this.arianaVfx.updateButterflyVisual(
          p.id,
          p.mesh,
          p.x,
          p.y,
          p.z,
          p.dirX,
          p.dirZ,
          !!p.empowered,
          !hiddenByDream,
          this.matchTime
        );

        for (const e of this.getEnemiesOf(p.team)) {
          if (!p.hitIds.has(e.id) && e.kind !== 'nexus' && Math.hypot(e.x - p.x, e.z - p.z) <= e.radius + p.radius) {
            p.hitIds.add(e.id);
            this.applyDamage(e, p.damage, owner, { x: p.x, z: p.z }, true, false, true);
            e.slowTimer = Math.max(e.slowTimer, 1.8);
            e.slowAmount = Math.max(e.slowAmount, 0.35);
            if (e.kind === 'champion') this.recalculateStats(e as ChampionUnit);
            if (owner) applyArianaDrowsy(this.getKitContext(), owner, e, p.id, true);

            const isFinalEmpoweredHit = !!p.empowered && (p.recastsRemaining ?? 0) === 0;
            if (isFinalEmpoweredHit && e.kind !== 'turret' && e.kind !== 'eng_structure') {
              e.rootTimer = Math.max(e.rootTimer, 1.15);
              this.spawnFloatingText(e.x, 2.35, e.z, 'Imobilizado!', '#fef08a', 1.0);
            }
            this.arianaVfx.emitButterflyHit(e.x, e.z, isFinalEmpoweredHit);
            soundEngine.playHit(true);
          }
        }

        const outOfBounds =
          Math.abs(p.x) > this.map.playableHalfSize || Math.abs(p.z) > this.map.playableHalfSize;
        if (p.distanceTraveled >= p.maxDistance || outOfBounds) {
          if (owner && owner.arianaButterflyId === p.id) {
            owner.arianaButterflyId = null;
            const eSlot = (['Q', 'W', 'E', 'R'] as AbilitySlot[]).find((s) => {
              const eff = getEffectiveSlotSource(owner, s);
              return eff.sourceChampId === 'ariana' && eff.sourceSlot === 'E';
            });
            if (eSlot) {
              const rank = Math.max(1, owner.abilityRanks[eSlot]);
              const baseCd = CHAMPIONS.ariana.abilities.E.cooldowns[Math.min(rank - 1, 4)] ?? 10;
              const cdScale = 100 / (100 + this.getAbilityHaste(owner));
              owner.cooldowns[eSlot] = baseCd * cdScale;
            }
          }
          this.scene.remove(p.mesh);
          this.projectiles.splice(i, 1);
        }
      }
    }

    this.updateProjectileIndicators();
  }

  private createProjectileIndicator(): ProjectilePathIndicator {
    const group = new THREE.Group();
    const corridorGroup = new THREE.Group();
    const endGroup = new THREE.Group();

    const corridorMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.15,
      side: THREE.DoubleSide,
      depthWrite: false,
      depthTest: false,
    });
    const railMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
      depthTest: false,
    });
    const endBarMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
      depthTest: false,
    });
    const endRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
      depthTest: false,
    });
    const endFillMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      depthWrite: false,
      depthTest: false,
    });

    const fill = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), corridorMat);
    fill.rotation.x = -Math.PI / 2;
    fill.position.set(0, 0, 0.5);
    fill.renderOrder = 41;

    const leftRail = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 1), railMat);
    leftRail.rotation.x = -Math.PI / 2;
    leftRail.position.set(-0.5, 0.002, 0.5);
    leftRail.renderOrder = 41;

    const rightRail = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 1), railMat);
    rightRail.rotation.x = -Math.PI / 2;
    rightRail.position.set(0.5, 0.002, 0.5);
    rightRail.renderOrder = 41;

    corridorGroup.add(fill, leftRail, rightRail);

    const endBar = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.14), endBarMat);
    endBar.rotation.x = -Math.PI / 2;
    endBar.position.set(0, 0.004, 0);
    endBar.renderOrder = 42;

    const endRing = new THREE.Mesh(new THREE.RingGeometry(0.76, 1.0, 28), endRingMat);
    endRing.rotation.x = -Math.PI / 2;
    endRing.position.set(0, 0.005, 0);
    endRing.renderOrder = 42;

    const endFill = new THREE.Mesh(new THREE.CircleGeometry(0.76, 28), endFillMat);
    endFill.rotation.x = -Math.PI / 2;
    endFill.position.set(0, 0.003, 0);
    endFill.renderOrder = 41;

    endGroup.add(endBar, endRing, endFill);
    group.add(corridorGroup, endGroup);
    this.scene.add(group);

    return {
      group,
      corridorGroup,
      endGroup,
      materials: [corridorMat, railMat, endBarMat, endRingMat, endFillMat],
    };
  }

  private disposeProjectileIndicator(ind: ProjectilePathIndicator) {
    this.scene.remove(ind.group);
    ind.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
      }
    });
    for (const m of ind.materials) m.dispose();
  }

  private updateProjectileIndicators() {
    const activeIds = new Set<string>();
    const hostileDim = this.isPlayerInsideHostileDreamDimension();

    for (const p of this.projectiles) {
      if (p.kind === 'auto' || p.kind === 'turret') continue;
      if (hostileDim && p.team === hostileDim.team) continue;
      activeIds.add(p.id);

      let ind = this.projectileIndicators.get(p.id);
      if (!ind) {
        ind = this.createProjectileIndicator();
        this.projectileIndicators.set(p.id, ind);
      }

      let remDist = Math.max(0, p.maxDistance - p.distanceTraveled);

      // Clamp Raku Q to first wall on its path so players/enemies see exact stick limit
      if (p.kind === 'raku_q') {
        for (const w of this.map.walls) {
          const fx = w.x - p.x;
          const fz = w.z - p.z;
          const proj = fx * p.dirX + fz * p.dirZ;
          if (proj < 0) continue;
          const r = w.radius + 0.25;
          const perpSq = fx * fx + fz * fz - proj * proj;
          if (perpSq <= r * r) {
            const hitDist = Math.max(0, proj - Math.sqrt(Math.max(0, r * r - perpSq)));
            if (hitDist < remDist) remDist = hitDist;
          }
        }
      } else if (p.kind === 'raku_r') {
        const half = this.map.playableHalfSize;
        if (Math.abs(p.dirX) > 1e-4) {
          const tx = (p.dirX > 0 ? half - p.x : -half - p.x) / p.dirX;
          if (tx >= 0 && tx < remDist) remDist = tx;
        }
        if (Math.abs(p.dirZ) > 1e-4) {
          const tz = (p.dirZ > 0 ? half - p.z : -half - p.z) / p.dirZ;
          if (tz >= 0 && tz < remDist) remDist = tz;
        }
      }

      const colorHex =
        p.team === 'red'
          ? 0xef4444
          : p.kind === 'raku_q'
          ? 0x2dd4bf
          : p.kind === 'raku_r'
          ? 0xf43f5e
          : p.kind === 'ariana_e'
          ? 0xe879f9
          : 0xa3e635;

      for (const m of ind.materials) {
        m.color.setHex(colorHex);
      }

      const width = Math.max(1.1, p.radius * 2);
      const stopRadius = Math.max(0.68, p.radius * 0.9);

      ind.group.position.set(p.x, 0.095, p.z);
      ind.group.rotation.y = Math.atan2(p.dirX, p.dirZ);

      ind.corridorGroup.visible = remDist > 0.12;
      ind.corridorGroup.scale.set(width, 1, Math.max(0.05, remDist));

      ind.endGroup.position.set(0, 0.005, remDist);
      ind.endGroup.scale.set(stopRadius, 1, stopRadius);
    }

    for (const [id, ind] of this.projectileIndicators.entries()) {
      if (!activeIds.has(id)) {
        this.disposeProjectileIndicator(ind);
        this.projectileIndicators.delete(id);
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
    // Máximo de 3 shurikens presas acumuladas por campeão
    const owned = this.stuckShurikens.filter((s) => s.ownerId === ownerId);
    while (owned.length >= 3) {
      const oldest = owned.shift()!;
      this.removeStuckShuriken(oldest.id);
    }

    const isAttachedEnemy = !!attachedTargetId;
    const beaconColor = isAttachedEnemy ? 0xf43f5e : 0x2dd4bf;
    const mesh = createShurikenMesh(0.84, isAttachedEnemy ? 0xfda4af : 0x2dd4bf);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.78, 0.96, 28),
      new THREE.MeshBasicMaterial({
        color: beaconColor,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.9;
    ring.renderOrder = 32;
    const innerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.32, 0.48, 24),
      new THREE.MeshBasicMaterial({
        color: isAttachedEnemy ? 0xef4444 : 0x99f6e4,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      })
    );
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = -0.89;
    innerRing.renderOrder = 32;
    mesh.userData.beaconRing = ring;
    mesh.userData.innerRing = innerRing;
    mesh.add(ring, innerRing);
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

  private getActiveShurikenFor(ownerId: string, targetX?: number, targetZ?: number): StuckShuriken | null {
    const list = this.stuckShurikens.filter((s) => s.ownerId === ownerId);
    if (list.length === 0) return null;
    if (targetX === undefined || targetZ === undefined) return list[list.length - 1];
    const owner = this.findEntityById(ownerId);
    const inRange = owner ? list.filter((s) => Math.hypot(s.x - owner.x, s.z - owner.z) <= 16.0) : list;
    const pool = inRange.length > 0 ? inRange : list;
    let best = pool[0];
    let bestDist = Math.hypot(best.x - targetX, best.z - targetZ);
    for (let i = 1; i < pool.length; i++) {
      const d = Math.hypot(pool[i].x - targetX, pool[i].z - targetZ);
      if (d < bestDist) {
        bestDist = d;
        best = pool[i];
      }
    }
    return best;
  }

  private removeStuckShuriken(shurikenId: string) {
    const idx = this.stuckShurikens.findIndex((s) => s.id === shurikenId);
    if (idx !== -1) {
      this.scene.remove(this.stuckShurikens[idx].mesh);
      this.stuckShurikens.splice(idx, 1);
    }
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
      s.mesh.rotation.y += dt * (s.attachedTargetId ? 7.5 : 4.0);
      const pulse = 0.88 + Math.sin(this.matchTime * 8 + i) * 0.16;
      const outer = s.mesh.userData.beaconRing as THREE.Mesh | undefined;
      const inner = s.mesh.userData.innerRing as THREE.Mesh | undefined;
      if (outer) {
        outer.scale.set(pulse, pulse, 1);
        outer.position.y = -(s.y - 0.1);
      }
      if (inner) {
        const invPulse = 1.15 - (pulse - 0.88) * 1.2;
        inner.scale.set(invPulse, invPulse, 1);
        inner.position.y = -(s.y - 0.11);
      }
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
        this.golemVfx.updateScrapTrail(s.id, s.x, s.y, s.z);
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
          this.golemVfx.emitScrapPickup(owner.x, owner.z);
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

    let moveSpeed = e.moveSpeed;
    if (e.kind !== 'champion' && this.dreamDimensions.length > 0) {
      const inHostileDream = this.dreamDimensions.some(
        (d) => d.lifeRemaining > 0 && d.team !== e.team && Math.hypot(e.x - d.x, e.z - d.z) <= d.radius
      );
      if (inHostileDream) moveSpeed *= 0.75;
    }

    const step = Math.min(dist, moveSpeed * dt);
    const rawX = e.x + nx * step;
    const rawZ = e.z + nz * step;
    let next = this.clampToWalkable(rawX, rawZ, e.radius);

    // Smooth tangential slide if blocked head-on by a turret or wall
    const movedDist = Math.hypot(next.x - e.x, next.z - e.z);
    if (movedDist < step * 0.45) {
      const pushX = next.x - rawX;
      const pushZ = next.z - rawZ;
      const pushLen = Math.hypot(pushX, pushZ);
      if (pushLen > 0.001) {
        const onx = pushX / pushLen;
        const onz = pushZ / pushLen;
        const t1x = -onz;
        const t1z = onx;
        const sign = t1x * nx + t1z * nz >= 0 ? 1 : -1;
        const slide = this.clampToWalkable(e.x + t1x * sign * step, e.z + t1z * sign * step, e.radius);
        if (Math.hypot(slide.x - e.x, slide.z - e.z) > movedDist) {
          next = slide;
        }
      }
    }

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

    for (const t of this.turrets) {
      if (!t.alive) continue;
      const dx = cx - t.x;
      const dz = cz - t.z;
      const dist = Math.hypot(dx, dz);
      const minDist = t.radius + radius;
      if (dist < minDist) {
        const nx = dist > 0.001 ? dx / dist : 1;
        const nz = dist > 0.001 ? dz / dist : 0;
        cx = t.x + nx * minDist;
        cz = t.z + nz * minDist;
      }
    }

    return {
      x: THREE.MathUtils.clamp(cx, -bound, bound),
      z: THREE.MathUtils.clamp(cz, -bound, bound),
    };
  }

  private getEnemiesOf(team: Team | 'neutral'): CombatEntity[] {
    const list: CombatEntity[] = [];
    const check = (e: CombatEntity) => {
      if (e.alive && e.team !== team) list.push(e);
    };
    check(this.player);
    for (const ec of this.enemyChampions) check(ec);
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
    for (const ec of this.enemyChampions) check(ec);
    for (const m of this.minions) check(m);
    for (const t of this.turrets) check(t);
    for (const es of this.engStructures) check(es);
    for (const er of this.engRobots) check(er);
    for (const ea of this.engAutomatons) check(ea);
    return list;
  }

  private findEntityById(id: string): CombatEntity | null {
    if (this.player.id === id) return this.player;
    for (const ec of this.enemyChampions) if (ec.id === id) return ec;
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

  private tintAimIndicators(colorInput: string | number) {
    const tintGroup = (g: THREE.Group) => {
      g.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshBasicMaterial) {
          obj.material.color.set(colorInput);
        }
      });
    };
    tintGroup(this.aimArrowGroup);
    tintGroup(this.aimTargetAoeGroup);
    (this.aimCircleMesh.material as THREE.MeshBasicMaterial).color.set(colorInput);
    (this.aimCircleFillMesh.material as THREE.MeshBasicMaterial).color.set(colorInput);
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

    const activeSlot = this.aimingSlot ?? this.heldCastSlot ?? this.hoveredHudSlot;
    if (!activeSlot || !this.player.alive) {
      this.aimArrowGroup.visible = false;
      this.aimCircleMesh.visible = false;
      this.aimCircleFillMesh.visible = false;
      this.aimTargetAoeGroup.visible = false;
      return;
    }

    if (activeSlot === 'ATTACK_MOVE') {
      this.aimArrowGroup.visible = false;
      this.aimTargetAoeGroup.visible = false;
      this.aimCircleMesh.visible = true;
      this.aimCircleFillMesh.visible = true;
      this.aimCircleMesh.position.set(this.player.x, 0.06, this.player.z);
      this.aimCircleFillMesh.position.set(this.player.x, 0.055, this.player.z);
      this.aimCircleMesh.scale.set(this.player.attackRange, this.player.attackRange, 1);
      this.aimCircleFillMesh.scale.set(this.player.attackRange, this.player.attackRange, 1);
      this.tintAimIndicators(0xf97316);
      return;
    }

    if (activeSlot === 'P') {
      const pRange = getPassiveRange(this.player);
      this.aimArrowGroup.visible = false;
      this.aimTargetAoeGroup.visible = false;
      if (pRange <= 0) {
        this.aimCircleMesh.visible = false;
        this.aimCircleFillMesh.visible = false;
        return;
      }
      this.aimCircleMesh.visible = true;
      this.aimCircleFillMesh.visible = true;
      this.aimCircleMesh.position.set(this.player.x, 0.06, this.player.z);
      this.aimCircleFillMesh.position.set(this.player.x, 0.055, this.player.z);
      this.aimCircleMesh.scale.set(pRange, pRange, 1);
      this.aimCircleFillMesh.scale.set(pRange, pRange, 1);
      this.tintAimIndicators(CHAMPIONS[this.player.championId].passive.color);
      return;
    }

    const aimMeta = getAimMetaForSlot(this.player, activeSlot, this.getKitContext());
    if (aimMeta.range <= 0) {
      this.aimArrowGroup.visible = false;
      this.aimCircleMesh.visible = false;
      this.aimCircleFillMesh.visible = false;
      this.aimTargetAoeGroup.visible = false;
      return;
    }

    this.tintAimIndicators(aimMeta.color);

    // Always render max range boundary + soft fill around the champion
    this.aimCircleMesh.visible = true;
    this.aimCircleFillMesh.visible = true;
    this.aimCircleMesh.position.set(this.player.x, 0.06, this.player.z);
    this.aimCircleFillMesh.position.set(this.player.x, 0.055, this.player.z);
    this.aimCircleMesh.scale.set(aimMeta.range, aimMeta.range, 1);
    this.aimCircleFillMesh.scale.set(aimMeta.range, aimMeta.range, 1);

    const isHudHoverOnly = !this.aimingSlot && !this.heldCastSlot && !!this.hoveredHudSlot;
    const dx = isHudHoverOnly ? Math.sin(this.player.facing) : this.pointerWorld.x - this.player.x;
    const dz = isHudHoverOnly ? Math.cos(this.player.facing) : this.pointerWorld.z - this.player.z;
    const cursorDist = Math.hypot(dx, dz);
    const dirX = cursorDist > 0.01 ? dx / cursorDist : Math.sin(this.player.facing);
    const dirZ = cursorDist > 0.01 ? dz / cursorDist : Math.cos(this.player.facing);

    if (aimMeta.castType === 'direction') {
      this.aimArrowGroup.visible = true;
      this.aimArrowGroup.position.set(this.player.x, 0.08, this.player.z);
      this.aimArrowGroup.rotation.y = Math.atan2(dirX, dirZ);

      const arrowLen = Math.max(1.8, aimMeta.range);
      const tipLen = 1.15;
      const shaftLen = Math.max(0.4, arrowLen - tipLen);
      this.aimArrowShaftGroup.scale.set(1, 1, shaftLen);
      this.aimArrowTip.position.set(0, 0.01, shaftLen);
      this.aimArrowEndBar.position.set(0, 0.012, arrowLen);

      if (aimMeta.aoeRadius && !isHudHoverOnly) {
        const clamped = Math.min(aimMeta.range, cursorDist);
        this.aimTargetAoeGroup.visible = true;
        this.aimTargetAoeGroup.position.set(
          this.player.x + dirX * clamped,
          0.075,
          this.player.z + dirZ * clamped
        );
        this.aimTargetAoeGroup.scale.set(aimMeta.aoeRadius, 1, aimMeta.aoeRadius);
      } else {
        this.aimTargetAoeGroup.visible = false;
      }
    } else if (aimMeta.castType === 'target') {
      this.aimArrowGroup.visible = false;
      if (!isHudHoverOnly) {
        const targetDist = Math.min(aimMeta.range, cursorDist);
        const tx = hovered && hovered.alive && Math.hypot(hovered.x - this.player.x, hovered.z - this.player.z) <= aimMeta.range + 1.2
          ? hovered.x
          : this.player.x + dirX * targetDist;
        const tz = hovered && hovered.alive && Math.hypot(hovered.x - this.player.x, hovered.z - this.player.z) <= aimMeta.range + 1.2
          ? hovered.z
          : this.player.z + dirZ * targetDist;
        const r = aimMeta.aoeRadius ?? 1.25;
        this.aimTargetAoeGroup.visible = true;
        this.aimTargetAoeGroup.position.set(tx, 0.075, tz);
        this.aimTargetAoeGroup.scale.set(r, 1, r);
      } else {
        this.aimTargetAoeGroup.visible = false;
      }
    } else {
      this.aimArrowGroup.visible = false;
      if (aimMeta.aoeRadius) {
        this.aimTargetAoeGroup.visible = true;
        this.aimTargetAoeGroup.position.set(this.player.x, 0.075, this.player.z);
        this.aimTargetAoeGroup.scale.set(aimMeta.aoeRadius, 1, aimMeta.aoeRadius);
      } else {
        this.aimTargetAoeGroup.visible = false;
      }
    }
  }

  private updateCamera(dt: number) {
    if (this.mode === 'training' && this.devModelViewer.studioCamera) {
      const target = this.getInspectedChampion();
      const focusY = target.y + 1.15;
      const dist = this.devModelViewer.orbitDistance;
      const yaw = this.devModelViewer.orbitYaw;
      const pitch = this.devModelViewer.orbitPitch;
      const horiz = Math.cos(pitch) * dist;
      const camX = target.x + Math.sin(yaw) * horiz;
      const camY = Math.max(0.45, focusY + Math.sin(pitch) * dist);
      const camZ = target.z + Math.cos(yaw) * horiz;
      this.camera.position.set(camX, camY, camZ);
      this.camera.lookAt(target.x, focusY, target.z);
      this.keyLight.position.set(target.x + 12, 24, target.z + 10);
      this.keyLight.target.position.set(target.x, 0, target.z);
      return;
    }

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
        drowsy: e.drowsyTimer > 0,
        sleeping: e.sleepTimer > 0,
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
    for (const ec of this.enemyChampions) pushBar(ec, 3.0);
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
      for (const ec of this.enemyChampions) {
        if (ec.alive) {
          minimapEntities.push({ id: ec.id, kind: 'champion', team: 'red', x: ec.x, z: ec.z });
        }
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
    const stuckList = this.stuckShurikens.filter((s) => s.ownerId === this.player.id);
    if (stuckList.length > 0) {
      const maxRem = Math.max(...stuckList.map((s) => s.lifeRemaining));
      buffs.push({
        label: stuckList.length > 1 ? `Shurikens x${stuckList.length} (W)` : 'Shuriken (W)',
        remaining: maxRem,
        color: '#2dd4bf',
      });
    }
    if (this.player.taigaWShieldActive) buffs.push({ label: 'W Guardiã', remaining: this.player.shieldTimer, color: '#fbbf24' });
    if (this.player.zombieMountTimer > 0) buffs.push({ label: 'Montaria Espectral', remaining: this.player.zombieMountTimer, color: '#38bdf8' });
    if (this.player.zombieUltTimer > 0) buffs.push({ label: 'Legião (R)', remaining: this.player.zombieUltTimer, color: '#84cc16' });
    if (this.player.zombieEnchantTimer > 0 && this.player.zombieEnchant !== 'none') {
      buffs.push({ label: `Encanto: ${this.player.zombieEnchant}`, remaining: this.player.zombieEnchantTimer, color: '#a855f7' });
    }
    if (this.player.martinsWGuardTimer > 0) buffs.push({ label: 'Guarda de Ferro', remaining: this.player.martinsWGuardTimer, color: '#38bdf8' });
    if (this.player.berserkFury > 0) buffs.push({ label: `Fúria x${this.player.berserkFury}`, remaining: this.player.berserkFuryTimer, color: '#ef4444' });

    const activeDreamDim = this.dreamDimensions.find((d) => d.ownerId === this.player.id && d.lifeRemaining > 0);
    if (activeDreamDim) {
      buffs.push({ label: 'Dimensão dos Sonhos', remaining: activeDreamDim.lifeRemaining, color: '#c084fc' });
    }
    const activeButterfly = this.player.arianaButterflyId
      ? this.projectiles.find((pr) => pr.id === this.player.arianaButterflyId)
      : undefined;
    if (activeButterfly && (activeButterfly.recastsRemaining ?? 0) > 0) {
      buffs.push({
        label: `Borboleta (${activeButterfly.recastsRemaining}x)`,
        remaining: Math.max(0.1, (activeButterfly.maxDistance - activeButterfly.distanceTraveled) / activeButterfly.speed),
        color: '#f472b6',
      });
    }
    const hostileDim = this.isPlayerInsideHostileDreamDimension();
    if (hostileDim) {
      buffs.push({ label: 'Percepção Distorcida', remaining: hostileDim.lifeRemaining, color: '#a855f7' });
    }

    const activeEnemy =
      this.enemyChampions.find((e) => e.id === this.activeTrainingEnemyId) ??
      (this.mode === 'lane_1v1' ? this.enemyChampions[0] : null);

    let devStudio: DevStudioState | undefined;
    if (this.mode === 'training') {
      const cutoff = this.matchTime - 5.0;
      while (this.devTelemetrySamples.length > 0 && this.devTelemetrySamples[0].time < cutoff) {
        this.devTelemetrySamples.shift();
      }
      const sum5s = this.devTelemetrySamples.reduce((acc, s) => acc + s.dmg, 0);
      const span =
        this.devTelemetrySamples.length >= 2
          ? Math.max(1, this.matchTime - this.devTelemetrySamples[0].time)
          : 1;
      const inspected = this.getInspectedChampion();
      const attachments: DevAttachmentItem[] = collectChampionAttachments(
        inspected.championId,
        inspected.mesh
      ).map((a) => ({
        key: a.key,
        label: a.label,
        visible: a.obj.visible,
        transform: {
          x: Number(a.obj.position.x.toFixed(3)),
          y: Number(a.obj.position.y.toFixed(3)),
          z: Number(a.obj.position.z.toFixed(3)),
          rx: Number(a.obj.rotation.x.toFixed(3)),
          ry: Number(a.obj.rotation.y.toFixed(3)),
          rz: Number(a.obj.rotation.z.toFixed(3)),
          scale: Number(a.obj.scale.x.toFixed(3)),
        },
      }));
      const liveAnim = inspected.mesh.userData.devAnimOverride as DevAnimOverride | undefined;
      const inspectedModel = this.getPerChampModel(inspected.championId);
      const inspectedAnim = this.getPerChampAnim(inspected.championId);

      devStudio = {
        paused: this.devPaused,
        timeScale: this.devTimeScale,
        godMode: this.devGodMode,
        projectileSpeedMult: this.devProjectileSpeedMult,
        projectileKindSpeeds: { ...this.devProjectileKindSpeeds },
        modelViewer: {
          ...this.devModelViewer,
          ...inspectedModel,
          inspectedEnemyChampId:
            this.devModelViewer.targetUnit === 'enemy'
              ? inspected.championId
              : this.devModelViewer.inspectedEnemyChampId,
        },
        animPreview: {
          ...inspectedAnim,
          progress: liveAnim?.active ? liveAnim.progress : inspectedAnim.progress,
          paused: liveAnim?.active ? liveAnim.paused : inspectedAnim.paused,
        },
        abilityOverrides: structuredClone(this.devAbilityOverrides),
        attachments,
        selectedAttachmentKey: this.devSelectedAttachmentKey,
        showSocketProbe: this.devShowSocketProbe,
        telemetry: {
          dps: Math.round(sum5s / Math.min(5, span)),
          peakHit: this.devPeakHit,
          totalDamage: this.devTotalDamage,
          hitCount: this.devHitCount,
          recentHits: [...this.devRecentHits],
        },
        dummyCount: this.dummies.length,
      };
    }

    this.onHUDUpdate({
      matchTime: this.matchTime,
      gameOver: this.gameOver,
      winner: this.winner,
      isTrainingMode: this.mode === 'training',
      trainingOptions: { ...this.trainingOptions },
      devStudio,
      blueKills: this.blueKills,
      redKills: this.redKills,
      cameraLocked: this.cameraLocked,
      quickCast: this.quickCast,
      aimingSlot: this.aimingSlot ?? this.heldCastSlot,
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
        passiveRange: getPassiveRange(this.player),
        passiveCooldown: this.player.passiveCooldown,
        assimilatedPassives: [...this.player.mimicAssimilatedPassives],
        summonerCooldowns: { ...this.player.summonerCooldowns },
        items: [...this.player.items],
        buffs,
        hasStuckShuriken: stuckList.length > 0,
        rakuQCharges: this.player.rakuQCharges,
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
        arianaButterflyRecasts: activeButterfly?.recastsRemaining ?? 0,
        arianaDreamActive: !!activeDreamDim,
      },
      enemy: activeEnemy
        ? {
            championId: activeEnemy.championId,
            name: activeEnemy.name,
            level: activeEnemy.level,
            hp: activeEnemy.hp,
            maxHp: activeEnemy.maxHp,
            kills: activeEnemy.kills,
            deaths: activeEnemy.deaths,
            cs: activeEnemy.cs,
            alive: activeEnemy.alive,
            respawnTimer: activeEnemy.respawnTimer,
            items: [...activeEnemy.items],
          }
        : null,
      screenBars,
      floatingTexts,
      moleBlindMode,
      arianaDreamDistorted: !!hostileDim,
      sonarBlips: this.sonarBlips.map((b) => ({ ...b })),
      scentMarkers: this.scentMarkers.map((m) => ({ ...m })),
      minimapEntities: minimapEntities.filter((e) => Number.isFinite(e.x) && Number.isFinite(e.z)),
      cameraTarget: {
        x: Number.isFinite(this.camTarget.x) ? this.camTarget.x : 0,
        z: Number.isFinite(this.camTarget.z) ? this.camTarget.z : 0,
      },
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

    for (const ind of this.projectileIndicators.values()) {
      this.disposeProjectileIndicator(ind);
    }
    this.projectileIndicators.clear();

    if (this.devSkeletonHelper) {
      this.scene.remove(this.devSkeletonHelper);
      this.devSkeletonHelper.dispose();
      this.devSkeletonHelper = null;
    }
    if (this.devAxesHelper) {
      this.scene.remove(this.devAxesHelper);
      this.devAxesHelper.dispose();
      this.devAxesHelper = null;
    }
    if (this.devSocketProbeGroup) {
      this.disposeObjectChildren(this.devSocketProbeGroup);
      this.devSocketProbeGroup.removeFromParent();
      this.devSocketProbeGroup = null;
    }
    if (this.devHitboxGroup) {
      this.disposeObjectChildren(this.devHitboxGroup);
      this.scene.remove(this.devHitboxGroup);
      this.devHitboxGroup = null;
    }

    this.zacVfx.dispose();
    this.golemVfx.dispose();
    this.engineerVfx.dispose();
    this.moleVfx.dispose();
    this.taigaVfx.dispose();
    this.zombieKingVfx.dispose();
    this.arianaVfx.dispose();
    this.bloodVfx.dispose();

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
