import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { soundEngine } from './audio';
import { buildCreatureMesh, CreatureRig, updateCreatureAnimation } from './creatureMesh';
import { EcosystemManager, PreyEntity } from './ecosystem';
import { HumanFleetManager } from './humans';
import {
  CreatureConfig,
  getStageForAge,
  HudSnapshot,
  MAX_EGGS,
  MAX_LEVEL,
  MutationKey,
  MutationLevels,
  OnlineSighting,
  WATER_LEVEL,
  WORLD_RADIUS,
} from './types';
import { buildWorld, getHabitatAt, groundHeightAt, WorldHandles } from './world';

const STORAGE_KEY = 'abyssal_brood_records_v1';

interface SavedRecords {
  bestGeneration: number;
  bestAgeSeconds: number;
}

function loadRecords(): SavedRecords {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        bestGeneration: Number(parsed.bestGeneration) || 1,
        bestAgeSeconds: Number(parsed.bestAgeSeconds) || 0,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { bestGeneration: 1, bestAgeSeconds: 0 };
}

function saveRecords(rec: SavedRecords) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rec));
  } catch {
    // ignore storage errors
  }
}

// Pre-allocated math helpers (zero GC in render loop)
const _camDesired = new THREE.Vector3();
const _camLookTarget = new THREE.Vector3();
const _moveDir = new THREE.Vector3();
const _grabStart = new THREE.Vector3();
const _mouthWorld = new THREE.Vector3();
const _handWorld = new THREE.Vector3();
const _broodWorld = new THREE.Vector3();
const _humanPullPos = new THREE.Vector3();
const _aboveSkyColor = new THREE.Color('#13364b');
const _underSkyColor = new THREE.Color('#061c28');
const _currentSkyColor = new THREE.Color('#13364b');

export class GameEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private world: WorldHandles;
  private ecosystem: EcosystemManager;
  private humans: HumanFleetManager;
  private playerRig: CreatureRig;
  private contactShadow: THREE.Mesh;
  private targetRing: THREE.Mesh;

  private isSoftwareGl: boolean;
  private anisotropy: number;
  private frameId = 0;
  private disposed = false;
  private clock = new THREE.Clock();

  private mode: 'creator' | 'playing' = 'creator';
  private config: CreatureConfig;
  private onHudUpdate: (hud: HudSnapshot) => void;
  private onEventToast: (msg: string) => void;

  // Player Physics & Transform
  private playerPos = new THREE.Vector3(2, -1.5, 4);
  private playerVel = new THREE.Vector3();
  private playerYaw = Math.PI * 0.85;
  private playerPitch = 0;
  private prevYaw = Math.PI * 0.85;
  private currentScale = 0.35;
  private wasUnderwater = true;

  // Camera Orbit State
  private camYaw = Math.PI * 0.85;
  private camPitch = 0.28;
  private camDistance = 8.5;
  private isDraggingLook = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerDownX = 0;
  private pointerDownY = 0;

  // Input State
  private keys = new Set<string>();

  // Gameplay Progression State
  private ageSeconds = 0;
  private generation = 1;
  private health = 100;
  private maxHealth = 100;
  private hunger = 100;
  private maxHunger = 100;
  private stamina = 100;
  private maxStamina = 100;
  private xp = 0;
  private xpToNext = 45;
  private level = 1;
  private mutationPoints = 0;
  private mutations: MutationLevels = {
    swimSpeed: 0,
    crawlSpeed: 0,
    grabRange: 0,
    biteDamage: 0,
    finArmor: 0,
  };
  private fishEaten = 0;
  private eggsLaid = 0;
  private timeScale: 1 | 2 | 4 = 1;
  private isDead = false;
  private deathReason: string | null = null;
  private records: SavedRecords;

  // Action Animations
  private grabTimer = 0;
  private grabDuration = 0.36;
  private grabbedPrey: PreyEntity | null = null;
  private grabbedHuman: { id: number; name: string } | null = null;
  private jawOpenTimer = 0;
  private roarTimer = 0;
  private roarCooldown = 0;
  private eggLayTimer = 0;
  private eggBurstPending = 0;
  private eggBurstAccum = 0;
  private hudSyncAccum = 0;
  private damageFlash = 0;
  private lastHatchToastAt = 0;
  private photosTaken = 0;
  private onlineFeed: OnlineSighting[] = [];
  private nextSightingId = 1;

  // Lights
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private fog: THREE.FogExp2;

  constructor(
    container: HTMLElement,
    initialConfig: CreatureConfig,
    onHudUpdate: (hud: HudSnapshot) => void,
    onEventToast: (msg: string) => void,
  ) {
    this.container = container;
    this.config = { ...initialConfig };
    this.onHudUpdate = onHudUpdate;
    this.onEventToast = onEventToast;
    this.records = loadRecords();

    // 1. Software WebGL Detection (per threejs skill)
    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    // 2. Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2),
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    container.appendChild(this.renderer.domElement);

    this.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    // 3. Scene, Camera & Environment Map
    this.scene = new THREE.Scene();
    this.scene.background = _currentSkyColor.clone();
    this.fog = new THREE.FogExp2('#0c2838', 0.011);
    this.scene.fog = this.fog;

    const aspect =
      (container.clientWidth || window.innerWidth) /
      Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.15, 420);

    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmremGenerator.fromScene(
      new RoomEnvironment(),
      0.04,
    ).texture;
    pmremGenerator.dispose();

    // 4. Warm/Cool 3-Point Lighting Rig
    this.hemiLight = new THREE.HemisphereLight('#7dd3fc', '#0b222c', 0.92);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff1d6', 1.85);
    this.sunLight.position.set(45, 72, 32);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 160;
    const d = 48;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const rimLight = new THREE.DirectionalLight('#38bdf8', 0.65);
    rimLight.position.set(-40, 22, -45);
    this.scene.add(rimLight);

    // 5. Build World, Ecosystem, Boats & Creature
    this.world = buildWorld(this.scene, this.anisotropy, this.isSoftwareGl);
    this.ecosystem = new EcosystemManager(this.scene, this.isSoftwareGl);
    this.humans = new HumanFleetManager(this.scene, this.anisotropy, this.isSoftwareGl);
    this.playerRig = buildCreatureMesh(this.config, this.anisotropy, this.isSoftwareGl);
    this.scene.add(this.playerRig.root);

    // Soft radial contact shadow for grounded land posture
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 64;
    shadowCanvas.height = 64;
    const sCtx = shadowCanvas.getContext('2d')!;
    const grad = sCtx.createRadialGradient(32, 32, 4, 32, 32, 30);
    grad.addColorStop(0, 'rgba(0,0,0,0.55)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    sCtx.fillStyle = grad;
    sCtx.fillRect(0, 0, 64, 64);
    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    const shadowGeo = new THREE.PlaneGeometry(3.2, 3.2);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
    });
    this.contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.contactShadow.visible = false;
    this.scene.add(this.contactShadow);

    // Subtle prey target indicator ring
    const ringGeo = new THREE.RingGeometry(0.45, 0.58, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.targetRing = new THREE.Mesh(ringGeo, ringMat);
    this.targetRing.visible = false;
    this.scene.add(this.targetRing);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.attachEvents();
    this.emitHud();
    this.startLoop();
  }

  private attachEvents() {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);

    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    canvas.addEventListener('wheel', this.handleWheel, { passive: true });
    canvas.addEventListener('contextmenu', this.handleContextMenu);
    canvas.addEventListener('webglcontextlost', this.handleContextLost);
  }

  private handleContextMenu = (e: Event) => {
    e.preventDefault();
  };

  private handleContextLost = (e: Event) => {
    e.preventDefault();
  };

  private handleResize = () => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    const code = e.code;
    this.keys.add(code);

    if (this.mode !== 'playing' || this.isDead) return;

    if (code === 'KeyF') {
      this.triggerSnatchOrBite();
    } else if (code === 'KeyE') {
      this.triggerEatHumanAction();
    } else if (code === 'KeyR') {
      this.triggerLayEgg();
    } else if (code === 'KeyG') {
      this.triggerGenOrRoar();
    } else if (code === 'Space') {
      const ground = groundHeightAt(this.playerPos.x, this.playerPos.z);
      const onLand = ground >= WATER_LEVEL - 0.15 && this.playerPos.y <= ground + 0.7;
      if (onLand) {
        // Amphibious hop / lunge
        this.playerVel.y = 6.8;
        this.playerVel.x += Math.sin(this.playerYaw) * 3.8;
        this.playerVel.z += Math.cos(this.playerYaw) * 3.8;
        soundEngine.playSplash(0.35);
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private handlePointerDown = (e: PointerEvent) => {
    this.isDraggingLook = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.pointerDownX = e.clientX;
    this.pointerDownY = e.clientY;
  };

  private handlePointerMove = (e: PointerEvent) => {
    if (!this.isDraggingLook) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    this.camYaw -= dx * 0.0065;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.0055, -0.35, 1.15);
  };

  private handlePointerUp = (e: PointerEvent) => {
    if (!this.isDraggingLook) return;
    this.isDraggingLook = false;
    const movedDist = Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY);
    // Clean Left Click (without dragging) snatches fish with head-hand!
    if (e.button === 0 && movedDist < 6 && this.mode === 'playing' && !this.isDead) {
      this.triggerSnatchOrBite();
    }
  };

  private handleWheel = (e: WheelEvent) => {
    this.camDistance = THREE.MathUtils.clamp(this.camDistance + e.deltaY * 0.006, 4.2, 18);
  };

  public setCreatureConfig(nextConfig: CreatureConfig) {
    this.config = { ...nextConfig };
    this.scene.remove(this.playerRig.root);
    this.playerRig.dispose();
    this.playerRig = buildCreatureMesh(this.config, this.anisotropy, this.isSoftwareGl);
    this.scene.add(this.playerRig.root);
  }

  public startNewGame(config: CreatureConfig) {
    this.setCreatureConfig(config);
    this.ecosystem.clearEggsAndOffspring();
    this.mode = 'playing';
    this.isDead = false;
    this.deathReason = null;
    this.ageSeconds = 0;
    this.generation = 1;
    this.level = 1;
    this.xp = 0;
    this.xpToNext = 45;
    this.mutationPoints = 0;
    this.mutations = {
      swimSpeed: 0,
      crawlSpeed: 0,
      grabRange: 0,
      biteDamage: 0,
      finArmor: 0,
    };
    this.fishEaten = 0;
    this.eggsLaid = 0;
    this.eggLayTimer = 0;
    this.eggBurstPending = 0;
    this.eggBurstAccum = 0;
    this.photosTaken = 0;
    this.onlineFeed = [];
    this.recomputeMaxStats(true);
    this.playerPos.set(0, -1.6, 5);
    this.playerVel.set(0, 0, 0);
    this.playerYaw = Math.PI * 0.85;
    this.camYaw = this.playerYaw;
    this.camPitch = 0.25;
    this.camDistance = 7.2;
    this.roarCooldown = 0;
    this.emitHud();
    this.onEventToast('Born into the Shallow Reef. Surface near boats to get photographed!');
  }

  public returnToCreator() {
    this.mode = 'creator';
    this.isDead = false;
    this.keys.clear();
  }

  public setTimeScale(scale: 1 | 2 | 4) {
    this.timeScale = scale;
    this.emitHud();
  }

  public resetCamera() {
    this.camYaw = this.playerYaw;
    this.camPitch = 0.25;
    this.camDistance = 7.8;
  }

  public applyMutation(key: MutationKey) {
    if (this.mutationPoints <= 0 || this.mutations[key] >= 5) return;
    this.mutationPoints -= 1;
    this.mutations[key] += 1;
    this.recomputeMaxStats(false);
    if (key === 'finArmor') {
      this.health = Math.min(this.maxHealth, this.health + 20);
    }
    soundEngine.playMutation();
    this.emitHud();
  }

  private getGeneticMultiplier(): number {
    return 1 + (this.generation - 1) * 0.1;
  }

  private recomputeMaxStats(refill: boolean) {
    const stage = getStageForAge(this.ageSeconds, this.level);
    const stageMult =
      stage.stage === 'Hatchling'
        ? 0.8
        : stage.stage === 'Juvenile'
          ? 1.0
          : stage.stage === 'Sub-Adult'
            ? 1.3
            : 1.65;
    const genMult = this.getGeneticMultiplier();
    this.maxHealth = Math.round((100 * stageMult + this.mutations.finArmor * 25) * genMult);
    this.maxHunger = Math.round(100 * stageMult * genMult);
    this.maxStamina = Math.round((100 + this.mutations.swimSpeed * 12) * genMult);
    if (refill) {
      this.health = this.maxHealth;
      this.hunger = this.maxHunger;
      this.stamina = this.maxStamina;
    }
  }

  private getGrabRange(): number {
    const stage = getStageForAge(this.ageSeconds, this.level);
    const stageReach =
      stage.stage === 'Hatchling'
        ? 5.0
        : stage.stage === 'Juvenile'
          ? 6.2
          : stage.stage === 'Sub-Adult'
            ? 7.4
            : 8.8;
    return (stageReach + this.mutations.grabRange * 1.1) * this.getGeneticMultiplier();
  }

  private getAutoCatchRange(): number {
    return (2.85 + this.currentScale * 1.4 + this.mutations.grabRange * 0.45) * this.getGeneticMultiplier();
  }

  private pushOnlineSighting = (
    author: string,
    tag: string,
    message: string,
    isPhoto: boolean,
  ) => {
    if (isPhoto) this.photosTaken += 1;
    const m = Math.floor(this.ageSeconds / 60);
    const s = Math.floor(this.ageSeconds % 60);
    const ageFormatted = `${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
    this.onlineFeed = [
      {
        id: this.nextSightingId++,
        author,
        tag,
        message,
        ageFormatted,
      },
      ...this.onlineFeed,
    ].slice(0, 3);
    this.emitHud();
  };

  private findNearestTarget(maxRange: number):
    | { kind: 'prey'; prey: PreyEntity; position: THREE.Vector3; name: string; dist: number }
    | { kind: 'human'; id: number; position: THREE.Vector3; name: string; dist: number }
    | null {
    this.playerRig.headHandPalm.getWorldPosition(_handWorld);
    let bestPrey: PreyEntity | null = null;
    let bestDist = maxRange;
    for (let i = 0; i < this.ecosystem.prey.length; i++) {
      const p = this.ecosystem.prey[i];
      if (!p.alive || p.grabbedByPlayer) continue;
      const dBody = p.position.distanceTo(this.playerPos);
      const dHand = p.position.distanceTo(_handWorld);
      const d = Math.min(dBody, dHand);
      if (d < bestDist) {
        bestDist = d;
        bestPrey = p;
      }
    }

    const humanHit = this.humans.findNearestEatableHuman(this.playerPos, _handWorld, bestDist);
    if (humanHit) {
      return {
        kind: 'human',
        id: humanHit.id,
        position: humanHit.position,
        name: humanHit.name,
        dist: humanHit.dist,
      };
    }

    if (bestPrey) {
      return {
        kind: 'prey',
        prey: bestPrey,
        position: bestPrey.position,
        name: bestPrey.name,
        dist: bestDist,
      };
    }
    return null;
  }

  public triggerEatHuman(): boolean {
    if (this.mode !== 'playing' || this.isDead || this.grabTimer > 0) return false;
    this.playerRig.headHandPalm.getWorldPosition(_handWorld);
    const humanHit = this.humans.findNearestEatableHuman(
      this.playerPos,
      _handWorld,
      this.getGrabRange(),
    );
    if (!humanHit) return false;

    const startPos = this.humans.beginGrabHuman(humanHit.id, this.playerPos, this.pushOnlineSighting);
    if (!startPos) return false;

    this.grabTimer = this.grabDuration;
    this.jawOpenTimer = 0.35;
    soundEngine.playGrab();
    this.grabbedHuman = { id: humanHit.id, name: humanHit.name };
    _grabStart.copy(startPos);
    return true;
  }

  public triggerEatHumanAction() {
    if (this.mode !== 'playing' || this.isDead || this.grabTimer > 0) return;

    if (this.triggerEatHuman()) {
      return;
    }

    this.grabTimer = this.grabDuration;
    this.jawOpenTimer = 0.35;
    soundEngine.playGrab();

    this.playerRig.headHandPalm.getWorldPosition(_handWorld);
    const nearbyHuman = this.humans.findNearestEatableHuman(
      this.playerPos,
      _handWorld,
      this.getGrabRange() + 6.5,
    );
    if (nearbyHuman) {
      this.onEventToast(`Get closer to ${nearbyHuman.name} and press [E] to eat!`);
    } else {
      this.onEventToast('Move close to a human and press [E] to eat them!');
    }
  }

  public triggerSnatchOrBite() {
    if (this.mode !== 'playing' || this.isDead || this.grabTimer > 0) return;

    this.grabTimer = this.grabDuration;
    this.jawOpenTimer = 0.35;
    soundEngine.playGrab();

    const hit = this.findNearestTarget(this.getGrabRange());
    if (hit && hit.kind === 'human') {
      const startPos = this.humans.beginGrabHuman(hit.id, this.playerPos, this.pushOnlineSighting);
      if (startPos) {
        this.grabbedHuman = { id: hit.id, name: hit.name };
        _grabStart.copy(startPos);
      }
    } else if (hit && hit.kind === 'prey') {
      this.grabbedPrey = hit.prey;
      hit.prey.grabbedByPlayer = true;
      _grabStart.copy(hit.prey.position);
    } else {
      // Snap jaws forward and scare nearby predators if Adult Male
      const biteDmg =
        (this.config.gender === 'male' ? 28 : 18) + this.mutations.biteDamage * 8;
      for (const pred of this.ecosystem.predators) {
        if (pred.position.distanceTo(this.playerPos) < this.getGrabRange() + 1.2) {
          pred.fleeTimer = 3.0;
          this.ecosystem.spawnBurst(pred.position, '#f87171', 8, 4);
          if (biteDmg > 26) {
            this.awardXp(15);
          }
        }
      }
    }
  }

  private finishConsumeHuman(humanId: number) {
    const reward = this.humans.finishEatHuman(humanId, this.playerPos, this.pushOnlineSighting);
    if (!reward) return;

    this.fishEaten += 1;
    const genMult = this.getGeneticMultiplier();
    const hungerGain = reward.hunger * (1 + this.mutations.biteDamage * 0.08);
    this.hunger = Math.min(this.maxHunger, this.hunger + hungerGain);
    this.health = Math.min(this.maxHealth, this.health + reward.hp);
    this.stamina = Math.min(this.maxStamina, this.stamina + 20);
    this.awardXp(Math.round(reward.xp * genMult));

    this.playerRig.headGroup.getWorldPosition(_mouthWorld);
    this.ecosystem.spawnBurst(_mouthWorld, '#f87171', 14, 4.2);
    soundEngine.playCrunch();
    this.onEventToast(`Devoured ${reward.name}! (+${reward.xp} XP, +${reward.hunger} Hunger)`);
  }

  private finishConsumePrey(prey: PreyEntity) {
    prey.alive = false;
    prey.grabbedByPlayer = false;
    prey.group.visible = false;
    prey.respawnTimer = 2.5 + Math.random() * 2.0;

    this.fishEaten += 1;
    const genMult = this.getGeneticMultiplier();
    const hungerGain = prey.hungerValue * (1 + this.mutations.biteDamage * 0.08);
    this.hunger = Math.min(this.maxHunger, this.hunger + hungerGain);
    this.health = Math.min(this.maxHealth, this.health + prey.hpValue);
    this.stamina = Math.min(this.maxStamina, this.stamina + 14);
    this.awardXp(Math.round(prey.xpValue * genMult));

    this.playerRig.headGroup.getWorldPosition(_mouthWorld);
    this.ecosystem.spawnBurst(_mouthWorld, '#93c5fd', 10, 3.5);
    soundEngine.playCrunch();
  }

  private awardXp(amount: number) {
    if (this.level >= MAX_LEVEL) {
      this.xp = this.xpToNext;
      return;
    }
    const prevStage = getStageForAge(this.ageSeconds, this.level).stage;
    this.xp += amount;
    while (this.level < MAX_LEVEL && this.xp >= this.xpToNext) {
      this.xp -= this.xpToNext;
      this.level += 1;
      this.mutationPoints += 1;
      this.xpToNext = Math.round(this.xpToNext * 1.22);

      if (this.level >= MAX_LEVEL) {
        this.xp = this.xpToNext;
        this.recomputeMaxStats(false);
        this.health = Math.min(this.maxHealth, this.health + 35);
        soundEngine.playMutation();
        this.onEventToast(
          this.config.gender === 'female'
            ? 'Level 12 MAX reached! Adult Stage & Lay Egg [R] (anywhere) turned ON!'
            : 'Level 12 MAX reached! Apex Adult Stage & Abyssal Roar unlocked!',
        );
      } else {
        const nextStage = getStageForAge(this.ageSeconds, this.level).stage;
        if (nextStage !== prevStage) {
          this.recomputeMaxStats(false);
          this.health = Math.min(this.maxHealth, this.health + 25);
          soundEngine.playMutation();
          this.onEventToast(`Level ${this.level}! Advanced to ${nextStage} + 1 Mutation Point!`);
        } else {
          this.onEventToast(`Level ${this.level}! +1 Mutation Point earned.`);
        }
      }
    }
  }

  private spawnOneEggFromBroodSac() {
    if (this.eggsLaid >= MAX_EGGS) {
      this.eggBurstPending = 0;
      return;
    }

    if (this.playerRig.broodSac) {
      this.playerRig.broodSac.getWorldPosition(_broodWorld);
    } else {
      _broodWorld.set(
        this.playerPos.x - Math.sin(this.playerYaw) * 0.65,
        this.playerPos.y - 0.1,
        this.playerPos.z - Math.cos(this.playerYaw) * 0.65,
      );
    }

    const idx = this.eggsLaid;
    const fanAngle = this.playerYaw + Math.PI + ((idx % 11) - 5) * 0.24;
    const fanDist = 1.45 + (idx % 5) * 0.55 + Math.random() * 0.35;
    const eggX = this.playerPos.x + Math.sin(fanAngle) * fanDist;
    const eggZ = this.playerPos.z + Math.cos(fanAngle) * fanDist;
    const eggGround = groundHeightAt(eggX, eggZ);
    const eggY =
      this.playerPos.y - eggGround < 2.4
        ? eggGround
        : Math.max(eggGround, this.playerPos.y - 0.45);

    this.ecosystem.layEgg(
      eggX,
      eggY,
      eggZ,
      this.config.accentColor,
      _broodWorld.x,
      _broodWorld.y,
      _broodWorld.z,
    );
    this.eggsLaid += 1;
    if (idx % 3 === 0) {
      this.ecosystem.spawnBurst(_broodWorld, this.config.accentColor, 5, 3.2);
    }
  }

  public triggerLayEgg() {
    if (this.mode !== 'playing' || this.isDead) return;
    if (this.config.gender !== 'female') {
      this.onEventToast('Only Females at Level 12 can turn on Lay Egg [R].');
      return;
    }
    if (this.level < MAX_LEVEL) {
      this.onEventToast(`Reach Level 12 to turn on Lay Egg [R]! (Currently Lvl ${this.level}/${MAX_LEVEL})`);
      return;
    }
    const available = MAX_EGGS - this.eggsLaid - this.eggBurstPending;
    if (available <= 0) {
      this.onEventToast(`Maximum brood reached! All ${MAX_EGGS} eggs laid.`);
      return;
    }

    const clutchSize = Math.min(25, available);
    this.eggLayTimer = 1.15;
    this.eggBurstPending += clutchSize;
    if (!this.grabbedPrey && !this.grabbedHuman) {
      this.grabTimer = this.grabDuration;
    }

    // Spawn a sandy/sediment dig burst where the crown hand scoops out the nest
    const nestX = this.playerPos.x - Math.sin(this.playerYaw) * 1.45;
    const nestZ = this.playerPos.z - Math.cos(this.playerYaw) * 1.45;
    const nestY = groundHeightAt(nestX, nestZ);
    this.ecosystem.spawnBurst(
      new THREE.Vector3(nestX, Math.min(this.playerPos.y, nestY + 0.12), nestZ),
      '#eab308',
      16,
      4.8,
    );

    // Immediately pop first 3 eggs so pressing [R] feels instant, then stream the rest during the animation
    const immediate = Math.min(3, this.eggBurstPending);
    for (let i = 0; i < immediate; i++) {
      this.spawnOneEggFromBroodSac();
      this.eggBurstPending -= 1;
    }
    soundEngine.playLayEgg();
    this.onEventToast(
      `Dug a nest & laid clutch of ${clutchSize} eggs! (${this.eggsLaid + this.eggBurstPending}/${MAX_EGGS})`,
    );
    this.emitHud();
  }

  public triggerGenOrRoar() {
    if (this.mode !== 'playing' || this.isDead) return;

    // Newborn Littlings are autonomous (possessless) — [G] triggers Abyssal Roar!
    if (this.roarCooldown > 0) return;
    this.roarTimer = 1.05;
    this.roarCooldown = 5.5;
    soundEngine.playRoar();
    this.ecosystem.spawnRoarWave(this.playerPos, this.config.accentColor);
    this.humans.notifyRoar(this.playerPos);
    if (this.config.gender === 'male' && getStageForAge(this.ageSeconds, this.level).stage === 'Adult') {
      this.onEventToast('Abyssal Roar unleashed! Deep predators scattered.');
    }
  }

  private startLoop() {
    const tick = () => {
      if (this.disposed) return;
      const rawDt = Math.min(0.05, this.clock.getDelta());
      const elapsed = this.clock.getElapsedTime();

      this.update(rawDt, elapsed);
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
      if (this.disposed) return;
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

  private update(rawDt: number, elapsed: number) {
    if (this.mode === 'creator') {
      this.updateCreatorPreview(rawDt, elapsed);
      return;
    }

    const simDt = this.isDead ? 0 : rawDt * this.timeScale;
    const prevStage = getStageForAge(this.ageSeconds, this.level).stage;
    this.ageSeconds += simDt;
    const stageDef = getStageForAge(this.ageSeconds, this.level);
    if (stageDef.stage !== prevStage) {
      this.recomputeMaxStats(false);
      this.health = Math.min(this.maxHealth, this.health + 25);
      soundEngine.playMutation();
      this.onEventToast(`Growth Stage reached: ${stageDef.stage}! ${stageDef.description}`);
    }

    if (this.ageSeconds > this.records.bestAgeSeconds) {
      this.records.bestAgeSeconds = Math.floor(this.ageSeconds);
    }

    this.currentScale = THREE.MathUtils.damp(this.currentScale, stageDef.scale, 3.5, rawDt);

    // Hunger & Survival Drain
    if (!this.isDead) {
      const hungerDrain = 0.72 * simDt;
      this.hunger = Math.max(0, this.hunger - hungerDrain);
      if (this.hunger <= 0) {
        this.health -= 4.5 * simDt;
        if (this.health <= 0) {
          this.isDead = true;
          this.deathReason = 'Starvation in the deep';
          saveRecords(this.records);
        }
      } else if (this.hunger > this.maxHunger * 0.55 && this.health < this.maxHealth) {
        this.health = Math.min(this.maxHealth, this.health + 1.8 * simDt);
      }
    }

    // Update Cooldowns & Action Timers
    if (this.roarCooldown > 0) this.roarCooldown = Math.max(0, this.roarCooldown - rawDt);
    if (this.roarTimer > 0) this.roarTimer = Math.max(0, this.roarTimer - rawDt);
    if (this.jawOpenTimer > 0) this.jawOpenTimer = Math.max(0, this.jawOpenTimer - rawDt);
    if (this.damageFlash > 0) this.damageFlash = Math.max(0, this.damageFlash - rawDt);
    if (this.eggLayTimer > 0) this.eggLayTimer = Math.max(0, this.eggLayTimer - rawDt);

    // Stream queued multi-egg clutch out of the pulsing brood sac
    if (this.eggBurstPending > 0 && !this.isDead) {
      this.eggBurstAccum += rawDt;
      while (this.eggBurstPending > 0 && this.eggBurstAccum >= 0.028) {
        this.eggBurstAccum -= 0.028;
        this.spawnOneEggFromBroodSac();
        this.eggBurstPending -= 1;
      }
      if (this.eggBurstPending > 0 && Math.random() < 0.35) {
        soundEngine.playLayEgg();
      }
    }

    let grabProgress = 0;
    if (this.grabTimer > 0) {
      this.grabTimer = Math.max(0, this.grabTimer - rawDt);
      grabProgress = 1 - this.grabTimer / this.grabDuration;

      if (this.grabbedPrey) {
        this.playerRig.headGroup.getWorldPosition(_mouthWorld);
        if (grabProgress < 0.5) {
          // Head-hand lunges out to prey
          this.grabbedPrey.group.position.copy(_grabStart);
        } else {
          // Pull prey straight into splitting jaws
          const pullT = (grabProgress - 0.5) * 2;
          this.grabbedPrey.group.position.lerpVectors(_grabStart, _mouthWorld, pullT);
        }
        if (this.grabTimer <= 0) {
          this.finishConsumePrey(this.grabbedPrey);
          this.grabbedPrey = null;
        }
      } else if (this.grabbedHuman) {
        this.playerRig.headGroup.getWorldPosition(_mouthWorld);
        const pullT = grabProgress < 0.5 ? 0 : (grabProgress - 0.5) * 2;
        if (grabProgress < 0.5) {
          _humanPullPos.copy(_grabStart);
        } else {
          _humanPullPos.lerpVectors(_grabStart, _mouthWorld, pullT);
        }
        this.humans.updateGrabbedHuman(this.grabbedHuman.id, _humanPullPos, pullT);
        if (this.grabTimer <= 0) {
          this.finishConsumeHuman(this.grabbedHuman.id);
          this.grabbedHuman = null;
        }
      }
    }

    // Locomotion & Amphibious Physics
    const ground = groundHeightAt(this.playerPos.x, this.playerPos.z);
    const bodyRadius = 0.55 * this.currentScale;
    const isInWater = this.playerPos.y < WATER_LEVEL + 0.12 && ground < WATER_LEVEL - 0.1;
    const isCrawling = !isInWater && this.playerPos.y <= ground + bodyRadius + 0.35;

    // Input direction relative to camera yaw
    let fwdInput = 0;
    let strafeInput = 0;
    if (!this.isDead) {
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) fwdInput += 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) fwdInput -= 1;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) strafeInput -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) strafeInput += 1;
    }

    const wantDash =
      (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) &&
      (fwdInput !== 0 || strafeInput !== 0) &&
      this.stamina > 4;

    if (wantDash) {
      this.stamina = Math.max(0, this.stamina - 22 * rawDt);
    } else {
      this.stamina = Math.min(this.maxStamina, this.stamina + 14 * rawDt);
    }

    const genMult = this.getGeneticMultiplier();
    const maleSwimBonus = this.config.gender === 'male' ? 1.12 : 1.0;
    const swimSpeed =
      (7.2 + this.mutations.swimSpeed * 1.15) *
      maleSwimBonus *
      genMult *
      (stageDef.stage === 'Hatchling' ? 0.85 : stageDef.stage === 'Adult' ? 1.18 : 1.0);
    const crawlSpeed =
      (4.2 + this.mutations.crawlSpeed * 0.95) *
      genMult *
      (stageDef.stage === 'Hatchling' ? 0.72 : 1.05);

    const activeSpeed = (isInWater ? swimSpeed : crawlSpeed) * (wantDash ? 1.65 : 1.0);

    // Camera-relative horizontal vector (camera looks along -sin(camYaw), -cos(camYaw))
    const camFwdX = -Math.sin(this.camYaw);
    const camFwdZ = -Math.cos(this.camYaw);
    const camRightX = Math.cos(this.camYaw);
    const camRightZ = -Math.sin(this.camYaw);

    _moveDir.set(
      camFwdX * fwdInput + camRightX * strafeInput,
      0,
      camFwdZ * fwdInput + camRightZ * strafeInput,
    );

    if (_moveDir.lengthSq() > 0.001) {
      _moveDir.normalize();
      const targetYaw = Math.atan2(_moveDir.x, _moveDir.z);
      let diff = targetYaw - this.playerYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.playerYaw += diff * Math.min(1, rawDt * 8.5);

      this.playerVel.x = THREE.MathUtils.lerp(this.playerVel.x, _moveDir.x * activeSpeed, rawDt * 6);
      this.playerVel.z = THREE.MathUtils.lerp(this.playerVel.z, _moveDir.z * activeSpeed, rawDt * 6);
    } else {
      this.playerVel.x = THREE.MathUtils.damp(this.playerVel.x, 0, 5.5, rawDt);
      this.playerVel.z = THREE.MathUtils.damp(this.playerVel.z, 0, 5.5, rawDt);
    }

    // Vertical swimming & breach / gravity
    if (isInWater) {
      let vertTarget = 0;
      if (!this.isDead) {
        if (this.keys.has('Space')) {
          vertTarget = activeSpeed * 0.78;
          // Juvenile+ unlocks water-breach leap out of the water!
          if (
            stageDef.stage !== 'Hatchling' &&
            this.playerPos.y > WATER_LEVEL - 0.75 &&
            wantDash
          ) {
            this.playerVel.y = 8.8;
            soundEngine.playSplash(0.95);
            this.ecosystem.spawnBurst(this.playerPos, '#bae6fd', 14, 5.2);
          }
        }
        if (this.keys.has('KeyC') || this.keys.has('ControlLeft') || this.keys.has('ControlRight')) {
          vertTarget = -activeSpeed * 0.75;
        }
      }
      this.playerVel.y = THREE.MathUtils.lerp(this.playerVel.y, vertTarget, rawDt * 5.2);
      this.playerPitch = THREE.MathUtils.damp(
        this.playerPitch,
        THREE.MathUtils.clamp(-this.playerVel.y * 0.09, -0.55, 0.55),
        6,
        rawDt,
      );
    } else {
      // Airborne or Crawling on Land
      this.playerVel.y -= 17.5 * rawDt;
      this.playerPitch = THREE.MathUtils.damp(this.playerPitch, 0.04, 6, rawDt);
    }

    this.playerPos.addScaledVector(this.playerVel, rawDt);

    // Clamp inside world boundary
    const radialDist = Math.hypot(this.playerPos.x, this.playerPos.z);
    if (radialDist > WORLD_RADIUS) {
      const pullBack = WORLD_RADIUS / radialDist;
      this.playerPos.x *= pullBack;
      this.playerPos.z *= pullBack;
    }

    // Ground & Water Surface Collisions
    const newGround = groundHeightAt(this.playerPos.x, this.playerPos.z);
    const minFloor = newGround + bodyRadius;
    if (this.playerPos.y < minFloor) {
      this.playerPos.y = minFloor;
      if (this.playerVel.y < 0) this.playerVel.y = 0;
    }
    // Keep Hatchlings from accidentally launching high above water unless hopping on land
    if (isInWater && stageDef.stage === 'Hatchling' && this.playerPos.y > WATER_LEVEL - 0.1) {
      this.playerPos.y = WATER_LEVEL - 0.1;
    }

    const nowUnderwater = this.playerPos.y < WATER_LEVEL - 0.05;
    if (nowUnderwater !== this.wasUnderwater) {
      soundEngine.playSplash(0.55);
      this.ecosystem.spawnBurst(
        new THREE.Vector3(this.playerPos.x, WATER_LEVEL + 0.05, this.playerPos.z),
        '#bae6fd',
        10,
        4,
      );
      this.wasUnderwater = nowUnderwater;
    }

    // Update Player Rig Transform & Procedural Animation
    this.playerRig.root.position.copy(this.playerPos);
    this.playerRig.root.rotation.y = this.playerYaw;

    const turnRate = THREE.MathUtils.clamp((this.playerYaw - this.prevYaw) / Math.max(0.001, rawDt), -4, 4);
    this.prevYaw = this.playerYaw;
    const horizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);

    // Highlight nearest snatchable prey/human & auto-catch anything that comes near the head-hand
    const nearest = this.findNearestTarget(this.getGrabRange());
    let handAimYaw = 0;
    let handReachBias = 0;

    if (this.grabbedPrey || this.grabbedHuman) {
      const dx = _grabStart.x - this.playerPos.x;
      const dz = _grabStart.z - this.playerPos.z;
      let relYaw = Math.atan2(dx, dz) - this.playerYaw;
      while (relYaw > Math.PI) relYaw -= Math.PI * 2;
      while (relYaw < -Math.PI) relYaw += Math.PI * 2;
      handAimYaw = relYaw;
      handReachBias = 0.6;
    } else if (nearest && !this.isDead) {
      const dx = nearest.position.x - this.playerPos.x;
      const dz = nearest.position.z - this.playerPos.z;
      let relYaw = Math.atan2(dx, dz) - this.playerYaw;
      while (relYaw > Math.PI) relYaw -= Math.PI * 2;
      while (relYaw < -Math.PI) relYaw += Math.PI * 2;
      handAimYaw = relYaw;
      handReachBias = 0.45;

      // Auto-catch swimming/shore prey near the head-hand; humans are eaten manually with [E]
      if (nearest.kind === 'prey' && this.grabTimer <= 0 && nearest.dist <= this.getAutoCatchRange()) {
        this.triggerSnatchOrBite();
      }
    }

    updateCreatureAnimation(this.playerRig, {
      elapsed,
      speedRatio: Math.min(1.5, horizSpeed / 6.5),
      isUnderwater: nowUnderwater,
      isCrawling,
      jawOpen: this.jawOpenTimer > 0 ? this.jawOpenTimer / 0.35 : 0.06,
      grabProgress,
      roarIntensity: this.roarTimer > 0 ? Math.sin((this.roarTimer / 1.05) * Math.PI) : 0,
      eggLayIntensity: this.eggLayTimer > 0 ? Math.sin((this.eggLayTimer / 1.15) * Math.PI) : 0,
      pitchAngle: this.playerPitch,
      turnRate,
      stageScale: this.currentScale,
      handAimYaw,
      handReachBias,
    });

    // Ground contact shadow when on/near land
    if (isCrawling || (!nowUnderwater && this.playerPos.y - newGround < 4.5)) {
      this.contactShadow.visible = true;
      this.contactShadow.position.set(this.playerPos.x, newGround + 0.03, this.playerPos.z);
      this.contactShadow.scale.setScalar(this.currentScale * 1.15);
    } else {
      this.contactShadow.visible = false;
    }

    if (nearest && !this.isDead) {
      this.targetRing.visible = true;
      this.targetRing.position.set(
        nearest.position.x,
        nearest.kind === 'human' ? nearest.position.y - 0.65 : nearest.position.y,
        nearest.position.z,
      );
      this.targetRing.scale.setScalar(0.9 + Math.sin(elapsed * 6) * 0.12);
    } else {
      this.targetRing.visible = false;
    }

    // Update Ecosystem (Prey, Predators, Eggs, Offspring)
    this.ecosystem.update(
      simDt,
      elapsed,
      this.playerPos,
      this.playerVel,
      stageDef.stage === 'Adult',
      wantDash,
      this.config,
      this.anisotropy,
      () => {
        const nowMs = performance.now();
        if (nowMs - this.lastHatchToastAt > 2800) {
          this.lastHatchToastAt = nowMs;
          soundEngine.playHatch();
          this.onEventToast('Egg hatched! A newborn Littling joined your brood!');
        }
      },
      (dmg) => {
        if (this.isDead) return;
        const reduced = Math.max(3, dmg - this.mutations.finArmor * 1.8);
        this.health = Math.max(0, this.health - reduced);
        this.damageFlash = 0.35;
        soundEngine.playCrunch();
        this.ecosystem.spawnBurst(this.playerPos, '#ef4444', 10, 4);
        if (this.health <= 0) {
          this.isDead = true;
          this.deathReason = 'Devoured by an Abyssal Reef Shark';
          saveRecords(this.records);
        }
      },
    );

    // Update Wildlife Photographer Boats & Online Photo Sightings
    const isOnLandNow = newGround >= WATER_LEVEL + 0.08;
    this.humans.update(
      rawDt,
      elapsed,
      this.playerPos,
      stageDef.stage,
      this.config,
      isOnLandNow,
      nowUnderwater,
      this.fishEaten,
      this.photosTaken,
      this.pushOnlineSighting,
      this.ecosystem.eggs,
    );

    // Smooth Follow Camera + Dynamic FOV on Dash
    const targetFov = wantDash ? 70 : 62;
    if (Math.abs(this.camera.fov - targetFov) > 0.1) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6, rawDt);
      this.camera.updateProjectionMatrix();
    }

    const scaledCamDist = this.camDistance * (0.72 + this.currentScale * 0.42);
    _camDesired.set(
      this.playerPos.x + Math.sin(this.camYaw) * Math.cos(this.camPitch) * scaledCamDist,
      this.playerPos.y + Math.sin(this.camPitch) * scaledCamDist + 0.65,
      this.playerPos.z + Math.cos(this.camYaw) * Math.cos(this.camPitch) * scaledCamDist,
    );
    const camGround = groundHeightAt(_camDesired.x, _camDesired.z);
    if (_camDesired.y < camGround + 0.55) {
      _camDesired.y = camGround + 0.55;
    }

    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, 8, rawDt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, 8, rawDt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, 8, rawDt);

    _camLookTarget.set(
      this.playerPos.x,
      this.playerPos.y + 0.35 * this.currentScale,
      this.playerPos.z,
    );
    this.camera.lookAt(_camLookTarget);

    // Move shadow-casting directional light with player so crisp shadows stay centered
    this.sunLight.position.set(this.playerPos.x + 42, 70, this.playerPos.z + 30);
    this.sunLight.target.position.copy(this.playerPos);
    this.sunLight.target.updateMatrixWorld();

    // Dynamic Underwater vs Surface Atmosphere & Fog
    const camUnderwater = this.camera.position.y < WATER_LEVEL;
    _currentSkyColor.lerp(camUnderwater ? _underSkyColor : _aboveSkyColor, Math.min(1, rawDt * 6));
    (this.scene.background as THREE.Color).copy(_currentSkyColor);
    this.fog.color.copy(_currentSkyColor);
    this.fog.density = THREE.MathUtils.damp(this.fog.density, camUnderwater ? 0.022 : 0.0055, 6, rawDt);

    this.world.update(elapsed, camUnderwater);

    // Emit throttled HUD snapshot (~10 Hz)
    this.hudSyncAccum += rawDt;
    if (this.hudSyncAccum >= 0.1) {
      this.hudSyncAccum = 0;
      this.emitHud();
    }
  }

  private updateCreatorPreview(rawDt: number, elapsed: number) {
    // Showcase Amphibious Hell Monster slowly orbiting in a shallow reef lagoon
    this.playerPos.set(0, -1.25, 0);
    this.playerRig.root.position.copy(this.playerPos);
    this.playerRig.root.rotation.y = elapsed * 0.32;

    updateCreatureAnimation(this.playerRig, {
      elapsed,
      speedRatio: 0.42,
      isUnderwater: true,
      isCrawling: false,
      jawOpen: 0.14 + Math.max(0, Math.sin(elapsed * 1.1)) * 0.25,
      grabProgress: Math.max(0, Math.sin(elapsed * 0.85)) * 0.35,
      roarIntensity: 0,
      pitchAngle: 0,
      turnRate: 0,
      stageScale: 1.0,
    });

    this.contactShadow.visible = false;
    this.targetRing.visible = false;

    _camDesired.set(3.9, 0.2, 4.4);
    this.camera.position.lerp(_camDesired, Math.min(1, rawDt * 4));
    this.camera.lookAt(0, -1.05, 0);

    _currentSkyColor.copy(_underSkyColor);
    (this.scene.background as THREE.Color).copy(_currentSkyColor);
    this.fog.color.copy(_currentSkyColor);
    this.fog.density = 0.016;
    this.world.update(elapsed, true);
  }

  private emitHud() {
    const stageDef = getStageForAge(this.ageSeconds, this.level);
    const stageProgress =
      stageDef.maxAge === Infinity
        ? 1
        : THREE.MathUtils.clamp(
            (this.ageSeconds - stageDef.minAge) / (stageDef.maxAge - stageDef.minAge),
            0,
            1,
          );
    const ground = groundHeightAt(this.playerPos.x, this.playerPos.z);
    const isUnderwater = this.playerPos.y < WATER_LEVEL - 0.05;
    const isOnLand = ground >= WATER_LEVEL + 0.08;
    const nearest = this.findNearestTarget(this.getGrabRange());
    const activeEggs = this.ecosystem.eggs.filter((e) => !e.state.hatched);
    const activeEgg = activeEggs[0] ?? null;

    this.onHudUpdate({
      ageSeconds: this.ageSeconds,
      stage: stageDef.stage,
      stageProgress,
      habitat: getHabitatAt(this.playerPos.x, this.playerPos.z, this.playerPos.y),
      isUnderwater,
      isOnLand,
      generation: this.generation,
      geneticBonusPct: (this.generation - 1) * 10,
      health: Math.round(this.health),
      maxHealth: this.maxHealth,
      hunger: Math.round(this.hunger),
      maxHunger: this.maxHunger,
      stamina: Math.round(this.stamina),
      maxStamina: this.maxStamina,
      xp: this.xp,
      xpToNext: this.xpToNext,
      level: this.level,
      mutationPoints: this.mutationPoints,
      mutations: { ...this.mutations },
      fishEaten: this.fishEaten,
      nearestPreyName: nearest ? nearest.name : null,
      nearestPreyDist: nearest ? Number(nearest.dist.toFixed(1)) : null,
      nearestTargetKind: nearest ? nearest.kind : null,
      eggUnlocked: this.config.gender === 'female' && this.level >= MAX_LEVEL,
      canLayEgg:
        this.config.gender === 'female' &&
        this.level >= MAX_LEVEL &&
        this.eggsLaid < MAX_EGGS,
      eggsLaid: this.eggsLaid,
      activeEggCount: activeEggs.length,
      activeNest: activeEgg ? { ...activeEgg.state } : null,
      hatchedOffspringCount: this.ecosystem.offspring.length,
      canPossessOffspring: false,
      roarCooldown: this.roarCooldown,
      maxRoarCooldown: 5.5,
      isDead: this.isDead,
      deathReason: this.deathReason,
      timeScale: this.timeScale,
      depthMeters: Number(Math.max(0, WATER_LEVEL - this.playerPos.y).toFixed(1)),
      bestGeneration: this.records.bestGeneration,
      bestAgeSeconds: this.records.bestAgeSeconds,
      photosTaken: this.photosTaken,
      onlineFeed: this.onlineFeed,
    });
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.handlePointerDown);
    canvas.removeEventListener('wheel', this.handleWheel);
    canvas.removeEventListener('contextmenu', this.handleContextMenu);
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);

    this.playerRig.dispose();
    this.ecosystem.dispose();
    this.humans.dispose();
    this.world.dispose();
    this.contactShadow.geometry.dispose();
    (this.contactShadow.material as THREE.Material).dispose();
    this.targetRing.geometry.dispose();
    (this.targetRing.material as THREE.Material).dispose();
    this.renderer.dispose();
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
