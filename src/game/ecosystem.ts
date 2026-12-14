import * as THREE from 'three';
import { buildCreatureMesh, CreatureRig, updateCreatureAnimation } from './creatureMesh';
import { CreatureConfig, EGG_INCUBATION_SECONDS, NestState, PreyKind, WATER_LEVEL, WORLD_RADIUS } from './types';
import { groundHeightAt } from './world';

export interface PreyEntity {
  id: number;
  kind: PreyKind;
  name: string;
  xpValue: number;
  hungerValue: number;
  hpValue: number;
  baseSpeed: number;
  group: THREE.Group;
  tailPivot: THREE.Object3D;
  jawPivot: THREE.Object3D | null;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  targetYaw: number;
  yaw: number;
  wanderTimer: number;
  fleeTimer: number;
  grabbedByPlayer: boolean;
  alive: boolean;
  respawnTimer: number;
}

export interface PredatorEntity {
  id: number;
  group: THREE.Group;
  tailPivot: THREE.Object3D;
  jawPivot: THREE.Object3D;
  position: THREE.Vector3;
  yaw: number;
  speed: number;
  fleeTimer: number;
  attackCooldown: number;
  patrolCenter: THREE.Vector3;
}

export interface EggEntity {
  state: NestState;
  group: THREE.Group;
  nestMound: THREE.Mesh;
  eggMesh: THREE.Mesh;
  progressRing: THREE.Mesh;
  ringGeo: THREE.RingGeometry;
  spawnAge: number;
  spawnStart: THREE.Vector3;
  spawnEnd: THREE.Vector3;
  nestPos: THREE.Vector3;
  velocity: THREE.Vector3;
  grabbedByHumanId: number | null;
}

export interface OffspringEntity {
  id: number;
  rig: CreatureRig;
  position: THREE.Vector3;
  yaw: number;
  age: number;
}

interface BurstParticle {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
  maxLife: number;
}

const PREY_SPECS: Record<
  PreyKind,
  { name: string; xp: number; hunger: number; hp: number; speed: number; color: string; accent: string; scale: number }
> = {
  reef_fish: {
    name: 'Silver Reef Fish',
    xp: 18,
    hunger: 18,
    hp: 6,
    speed: 3.4,
    color: '#94a3b8',
    accent: '#38bdf8',
    scale: 0.72,
  },
  lanternfish: {
    name: 'Glowing Lanternfish',
    xp: 28,
    hunger: 25,
    hp: 10,
    speed: 3.0,
    color: '#1e293b',
    accent: '#22d3ee',
    scale: 0.78,
  },
  barracuda: {
    name: 'Darting Barracuda',
    xp: 45,
    hunger: 35,
    hp: 14,
    speed: 6.4,
    color: '#64748b',
    accent: '#84cc16',
    scale: 1.15,
  },
  crab: {
    name: 'Shoreline Crab',
    xp: 22,
    hunger: 22,
    hp: 8,
    speed: 2.1,
    color: '#c2410c',
    accent: '#fb923c',
    scale: 0.65,
  },
  shark: {
    name: 'Reef Shark',
    xp: 85,
    hunger: 55,
    hp: 20,
    speed: 3.9,
    color: '#475569',
    accent: '#1e293b',
    scale: 1.55,
  },
};

export class EcosystemManager {
  public prey: PreyEntity[] = [];
  public predators: PredatorEntity[] = [];
  public eggs: EggEntity[] = [];
  public offspring: OffspringEntity[] = [];

  private scene: THREE.Scene;
  private isSoftwareGl: boolean;
  private particles: BurstParticle[] = [];
  private roarRings: { mesh: THREE.Mesh; age: number; maxAge: number }[] = [];
  private nextId = 1;
  private disposables: { dispose: () => void }[] = [];

  // Shared prey geometries/materials for clean batching & disposal
  private fishBodyGeo: THREE.SphereGeometry;
  private fishTailGeo: THREE.ConeGeometry;
  private fishDorsalGeo: THREE.ConeGeometry;
  private crabBodyGeo: THREE.DodecahedronGeometry;
  private crabClawGeo: THREE.BoxGeometry;
  private particleGeo: THREE.SphereGeometry;
  private eyeScleraGeo: THREE.SphereGeometry;
  private eyePupilGeo: THREE.SphereGeometry;
  private eyeScleraWhiteMat: THREE.MeshStandardMaterial;
  private eyeScleraAmberMat: THREE.MeshStandardMaterial;
  private eyeLanternGlowMat: THREE.MeshStandardMaterial;
  private eyePupilMat: THREE.MeshStandardMaterial;
  private mouthOutlineDarkMat: THREE.MeshBasicMaterial;
  private mouthOutlineLightMat: THREE.MeshBasicMaterial;
  private mouthCavityMat: THREE.MeshBasicMaterial;
  private toothMat: THREE.MeshStandardMaterial;
  private mouthArcGeo: THREE.TorusGeometry;
  private mouthCavityGeo: THREE.CylinderGeometry;
  private toothGeo: THREE.ConeGeometry;
  private eggMoundGeo: THREE.TorusGeometry;
  private eggMoundMat: THREE.MeshStandardMaterial;
  private eggBodyGeo: THREE.SphereGeometry;
  private eggRingGeo: THREE.RingGeometry;
  private eggAccentMaterials: Map<
    string,
    { eggMat: THREE.MeshStandardMaterial; ringMat: THREE.MeshBasicMaterial }
  >;
  private preyMaterials: Map<PreyKind, { bodyMat: THREE.MeshStandardMaterial; accentMat: THREE.MeshStandardMaterial }>;

  constructor(scene: THREE.Scene, isSoftwareGl: boolean) {
    this.scene = scene;
    this.isSoftwareGl = isSoftwareGl;

    this.fishBodyGeo = new THREE.SphereGeometry(0.24, 10, 8);
    this.fishBodyGeo.scale(0.65, 0.9, 1.85);
    this.fishTailGeo = new THREE.ConeGeometry(0.18, 0.34, 4);
    this.fishTailGeo.rotateX(Math.PI / 2);
    this.fishTailGeo.translate(0, 0, -0.16);
    this.fishDorsalGeo = new THREE.ConeGeometry(0.06, 0.24, 4);
    this.crabBodyGeo = new THREE.DodecahedronGeometry(0.26, 0);
    this.crabBodyGeo.scale(1.25, 0.55, 1.0);
    this.crabClawGeo = new THREE.BoxGeometry(0.14, 0.1, 0.22);
    this.particleGeo = new THREE.SphereGeometry(0.09, 6, 6);
    this.eyeScleraGeo = new THREE.SphereGeometry(0.044, 8, 6);
    this.eyePupilGeo = new THREE.SphereGeometry(0.027, 7, 5);
    this.mouthArcGeo = new THREE.TorusGeometry(0.132, 0.016, 6, 14, Math.PI);
    this.mouthArcGeo.rotateX(Math.PI / 2);
    this.mouthCavityGeo = new THREE.CylinderGeometry(0.122, 0.122, 0.025, 10, 1, false, 0, Math.PI);
    this.toothGeo = new THREE.ConeGeometry(0.017, 0.048, 4);

    this.eyeScleraWhiteMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      roughness: 0.16,
      metalness: 0.05,
    });
    this.eyeScleraAmberMat = new THREE.MeshStandardMaterial({
      color: '#fde047',
      emissive: new THREE.Color('#ca8a04'),
      emissiveIntensity: 0.28,
      roughness: 0.18,
    });
    this.eyeLanternGlowMat = new THREE.MeshStandardMaterial({
      color: '#a5f3fc',
      emissive: new THREE.Color('#22d3ee'),
      emissiveIntensity: 1.35,
      roughness: 0.15,
    });
    this.eyePupilMat = new THREE.MeshStandardMaterial({
      color: '#020617',
      roughness: 0.08,
      metalness: 0.2,
    });
    this.mouthOutlineDarkMat = new THREE.MeshBasicMaterial({
      color: '#020617',
    });
    this.mouthOutlineLightMat = new THREE.MeshBasicMaterial({
      color: '#e2e8f0',
    });
    this.mouthCavityMat = new THREE.MeshBasicMaterial({
      color: '#1e060b',
    });
    this.toothMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      emissive: new THREE.Color('#e2e8f0'),
      emissiveIntensity: 0.12,
      roughness: 0.18,
    });

    this.preyMaterials = new Map();
    (['reef_fish', 'lanternfish', 'barracuda', 'crab', 'shark'] as PreyKind[]).forEach((kind) => {
      const spec = PREY_SPECS[kind];
      const bodyMat = new THREE.MeshStandardMaterial({
        color: spec.color,
        roughness: 0.32,
        metalness: kind === 'reef_fish' || kind === 'barracuda' ? 0.45 : 0.16,
      });
      const accentMat = new THREE.MeshStandardMaterial({
        color: spec.accent,
        emissive: kind === 'lanternfish' ? new THREE.Color(spec.accent) : new THREE.Color(0x000000),
        emissiveIntensity: kind === 'lanternfish' ? 1.15 : 0,
        roughness: 0.3,
      });
      this.preyMaterials.set(kind, { bodyMat, accentMat });
      this.disposables.push(bodyMat, accentMat);
    });

    this.eggMoundGeo = new THREE.TorusGeometry(0.92, 0.26, 8, 16);
    this.eggMoundGeo.rotateX(Math.PI / 2);
    this.eggMoundMat = new THREE.MeshStandardMaterial({ color: '#b7a272', roughness: 0.92 });
    this.eggBodyGeo = new THREE.SphereGeometry(0.38, 12, 10);
    this.eggBodyGeo.scale(0.82, 1.22, 0.82);
    this.eggRingGeo = new THREE.RingGeometry(1.15, 1.32, 24);
    this.eggRingGeo.rotateX(-Math.PI / 2);
    this.eggAccentMaterials = new Map();

    this.disposables.push(
      this.fishBodyGeo,
      this.fishTailGeo,
      this.fishDorsalGeo,
      this.crabBodyGeo,
      this.crabClawGeo,
      this.particleGeo,
      this.eyeScleraGeo,
      this.eyePupilGeo,
      this.mouthArcGeo,
      this.mouthCavityGeo,
      this.toothGeo,
      this.eggMoundGeo,
      this.eggMoundMat,
      this.eggBodyGeo,
      this.eggRingGeo,
      this.eyeScleraWhiteMat,
      this.eyeScleraAmberMat,
      this.eyeLanternGlowMat,
      this.eyePupilMat,
      this.mouthOutlineDarkMat,
      this.mouthOutlineLightMat,
      this.mouthCavityMat,
      this.toothMat,
    );

    this.populateInitialEcosystem();
  }

  private attachToothedMouth(
    parent: THREE.Group,
    bx: number,
    by: number,
    bz: number,
    isDarkBody: boolean,
    toothScale: number,
    mouthYOffset: number,
  ): THREE.Group {
    const rimMat = isDarkBody ? this.mouthOutlineLightMat : this.mouthOutlineDarkMat;
    const hingeZ = 0.25 * bz;
    const arcRadius = 0.132;
    const scaleX = bx * 0.94;
    const scaleZ = bz * 1.48;

    // Upper jaw fixed onto snout contour
    const upperGroup = new THREE.Group();
    upperGroup.position.set(0, mouthYOffset * by, hingeZ);

    const upperOutline = new THREE.Mesh(this.mouthArcGeo, rimMat);
    upperOutline.scale.set(scaleX, 1.05 * by, scaleZ);
    upperGroup.add(upperOutline);

    // Subtle dark inner border right behind upper lip outline for high contrast
    const upperSeam = new THREE.Mesh(this.mouthArcGeo, this.mouthOutlineDarkMat);
    upperSeam.scale.set(scaleX * 0.96, 0.85 * by, scaleZ * 0.98);
    upperSeam.position.y = -0.008 * by;
    upperGroup.add(upperSeam);

    const upperCavity = new THREE.Mesh(this.mouthCavityGeo, this.mouthCavityMat);
    upperCavity.scale.set(scaleX * 0.94, 0.9 * by, scaleZ * 0.95);
    upperCavity.rotation.y = Math.PI / 2;
    upperCavity.position.y = -0.004 * by;
    upperGroup.add(upperCavity);

    const toothAngles = [-1.05, -0.55, 0, 0.55, 1.05];
    for (const a of toothAngles) {
      const tx = Math.sin(a) * arcRadius * scaleX * 0.94;
      const tz = Math.cos(a) * arcRadius * scaleZ * 0.95;
      const tooth = new THREE.Mesh(this.toothGeo, this.toothMat);
      tooth.scale.setScalar(toothScale);
      tooth.position.set(tx, -0.022 * by * toothScale, tz);
      tooth.rotation.x = Math.PI;
      upperGroup.add(tooth);
    }
    parent.add(upperGroup);

    // Hinged lower jaw with crisp outline + dark mouth interior + lower teeth
    const jawPivot = new THREE.Group();
    jawPivot.position.set(0, (mouthYOffset - 0.012) * by, hingeZ);

    const lowerOutline = new THREE.Mesh(this.mouthArcGeo, rimMat);
    lowerOutline.scale.set(scaleX * 0.96, 1.05 * by, scaleZ * 0.98);
    jawPivot.add(lowerOutline);

    const lowerCavity = new THREE.Mesh(this.mouthCavityGeo, this.mouthCavityMat);
    lowerCavity.scale.set(scaleX * 0.9, 0.9 * by, scaleZ * 0.92);
    lowerCavity.rotation.y = Math.PI / 2;
    lowerCavity.position.y = 0.004 * by;
    jawPivot.add(lowerCavity);

    for (const a of [-0.82, -0.28, 0.28, 0.82]) {
      const tx = Math.sin(a) * arcRadius * scaleX * 0.9;
      const tz = Math.cos(a) * arcRadius * scaleZ * 0.92;
      const tooth = new THREE.Mesh(this.toothGeo, this.toothMat);
      tooth.scale.setScalar(toothScale * 0.92);
      tooth.position.set(tx, 0.02 * by * toothScale, tz);
      jawPivot.add(tooth);
    }
    parent.add(jawPivot);
    return jawPivot;
  }

  private createPreyMesh(kind: PreyKind): {
    group: THREE.Group;
    tailPivot: THREE.Object3D;
    jawPivot: THREE.Object3D | null;
  } {
    const spec = PREY_SPECS[kind];
    const group = new THREE.Group();
    group.scale.setScalar(spec.scale);

    const { bodyMat, accentMat } = this.preyMaterials.get(kind)!;

    const tailPivot = new THREE.Group();
    let jawPivot: THREE.Object3D | null = null;

    if (kind === 'crab') {
      const shell = new THREE.Mesh(this.crabBodyGeo, bodyMat);
      group.add(shell);

      [-1, 1].forEach((side) => {
        const claw = new THREE.Mesh(this.crabClawGeo, accentMat);
        claw.position.set(side * 0.28, 0.04, 0.22);
        claw.rotation.y = -side * 0.35;
        group.add(claw);

        // Raised crab eyes on front carapace edge
        const eye = new THREE.Mesh(this.eyeScleraGeo, this.eyePupilMat);
        eye.scale.setScalar(0.72);
        eye.position.set(side * 0.11, 0.13, 0.2);
        group.add(eye);

        for (let l = 0; l < 3; l++) {
          const leg = new THREE.Mesh(this.fishDorsalGeo, bodyMat);
          leg.position.set(side * 0.32, -0.05, 0.1 - l * 0.13);
          leg.rotation.z = side * 1.1;
          group.add(leg);
        }
      });
      group.add(tailPivot);
    } else if (kind === 'shark') {
      const body = new THREE.Mesh(this.fishBodyGeo, bodyMat);
      body.scale.set(1.35, 1.15, 2.25);
      group.add(body);

      const dorsal = new THREE.Mesh(this.fishDorsalGeo, accentMat);
      dorsal.scale.set(1.65, 2.1, 1.8);
      dorsal.position.set(0, 0.42, -0.05);
      dorsal.rotation.x = -0.35;
      group.add(dorsal);

      // Pectoral shark fins + sharp shark eyes
      [-1, 1].forEach((side) => {
        const pec = new THREE.Mesh(this.fishDorsalGeo, accentMat);
        pec.scale.set(1.1, 1.7, 1.2);
        pec.position.set(side * 0.36, -0.08, 0.12);
        pec.rotation.z = -side * 1.15;
        pec.rotation.x = 0.25;
        group.add(pec);

        const sclera = new THREE.Mesh(this.eyeScleraGeo, this.eyeScleraWhiteMat);
        sclera.scale.setScalar(1.35);
        sclera.position.set(side * 0.145, 0.055, 0.64);
        group.add(sclera);

        const pupil = new THREE.Mesh(this.eyePupilGeo, this.eyePupilMat);
        pupil.scale.set(1.15, 1.45, 1.25);
        pupil.position.set(side * 0.182, 0.058, 0.66);
        group.add(pupil);
      });

      jawPivot = this.attachToothedMouth(group, 1.35, 1.15, 2.25, true, 1.25, -0.055);

      tailPivot.position.set(0, 0, -0.95);
      const tail = new THREE.Mesh(this.fishTailGeo, accentMat);
      tail.scale.set(1.5, 1.85, 1.5);
      tailPivot.add(tail);
      group.add(tailPivot);
    } else {
      const body = new THREE.Mesh(this.fishBodyGeo, bodyMat);
      const bx = kind === 'barracuda' ? 0.85 : 1.0;
      const by = kind === 'barracuda' ? 0.85 : 1.0;
      const bz = kind === 'barracuda' ? 1.65 : 1.0;
      if (kind === 'barracuda') body.scale.set(bx, by, bz);
      group.add(body);

      const dorsal = new THREE.Mesh(this.fishDorsalGeo, accentMat);
      dorsal.position.set(0, 0.24, -0.05);
      dorsal.rotation.x = -0.35;
      group.add(dorsal);

      // Left & right fish eyes
      const scleraMat =
        kind === 'lanternfish'
          ? this.eyeLanternGlowMat
          : kind === 'barracuda'
            ? this.eyeScleraAmberMat
            : this.eyeScleraWhiteMat;
      const eyeX = kind === 'barracuda' ? 0.09 : 0.105;
      const pupilX = kind === 'barracuda' ? 0.116 : 0.132;
      const eyeY = kind === 'barracuda' ? 0.045 : 0.055;
      const eyeZ = kind === 'barracuda' ? 0.46 : 0.27;
      [-1, 1].forEach((side) => {
        const sclera = new THREE.Mesh(this.eyeScleraGeo, scleraMat);
        sclera.scale.setScalar(kind === 'barracuda' ? 0.96 : 1.05);
        sclera.position.set(side * eyeX, eyeY, eyeZ);
        group.add(sclera);

        const pupil = new THREE.Mesh(this.eyePupilGeo, this.eyePupilMat);
        pupil.scale.setScalar(kind === 'barracuda' ? 0.95 : 1.02);
        pupil.position.set(side * pupilX, eyeY + 0.003, eyeZ + 0.015);
        group.add(pupil);
      });

      jawPivot = this.attachToothedMouth(
        group,
        bx,
        by,
        bz,
        kind === 'lanternfish',
        kind === 'barracuda' ? 1.02 : 0.72,
        -0.025,
      );

      tailPivot.position.set(0, 0, -0.4);
      const tail = new THREE.Mesh(this.fishTailGeo, accentMat);
      tailPivot.add(tail);
      group.add(tailPivot);

      if (kind === 'lanternfish') {
        const lure = new THREE.Mesh(this.particleGeo, accentMat);
        lure.position.set(0, 0.18, 0.45);
        lure.scale.setScalar(0.85);
        group.add(lure);
      }
    }

    this.scene.add(group);
    return { group, tailPivot, jawPivot };
  }

  private findSpawnPoint(kind: PreyKind): THREE.Vector3 {
    for (let attempt = 0; attempt < 60; attempt++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 8 + Math.random() * (WORLD_RADIUS - 20);
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist;
      const ground = groundHeightAt(x, z);

      if (kind === 'crab') {
        if (ground > 0.05 && ground < 1.9) {
          return new THREE.Vector3(x, ground + 0.16, z);
        }
      } else if (kind === 'reef_fish') {
        if (ground < -0.9 && ground > -5.5) {
          return new THREE.Vector3(x, THREE.MathUtils.lerp(ground + 0.5, -0.4, Math.random()), z);
        }
      } else if (kind === 'lanternfish') {
        if (ground < -3.8) {
          return new THREE.Vector3(x, THREE.MathUtils.lerp(ground + 0.7, -1.5, Math.random()), z);
        }
      } else if (kind === 'barracuda') {
        if (ground < -2.6) {
          return new THREE.Vector3(x, THREE.MathUtils.lerp(ground + 1.0, -0.6, Math.random()), z);
        }
      } else if (kind === 'shark') {
        if (ground < -2.1) {
          return new THREE.Vector3(x, THREE.MathUtils.lerp(ground + 0.9, -0.65, Math.random()), z);
        }
      }
    }
    return new THREE.Vector3(0, -1.6, 0);
  }

  private populateInitialEcosystem() {
    const counts: [PreyKind, number][] = [
      ['reef_fish', 240],
      ['lanternfish', 110],
      ['barracuda', 65],
      ['crab', 40],
      ['shark', 110],
    ];

    for (const [kind, count] of counts) {
      let schoolCenter = this.findSpawnPoint(kind);
      let schoolYaw = Math.random() * Math.PI * 2;

      for (let i = 0; i < count; i++) {
        const spec = PREY_SPECS[kind];

        // Group swimming fish into massive schools (sharks cruise in packs of 4)
        const groupSize = kind === 'shark' ? 4 : 8;
        if (kind !== 'crab' && i % groupSize === 0) {
          schoolCenter = this.findSpawnPoint(kind);
          schoolYaw = Math.random() * Math.PI * 2;
        }

        let pos: THREE.Vector3;
        let yaw = schoolYaw + (Math.random() - 0.5) * 0.45;

        // Place huge lively starter schools right around the starting lagoon
        if (kind === 'reef_fish' && i < 54) {
          const ang = (i / 54) * Math.PI * 2 + (Math.random() - 0.5) * 0.2;
          const dist = 3.2 + (i % 7) * 3.6 + Math.random() * 1.6;
          const sx = Math.cos(ang) * dist;
          const sz = 5 + Math.sin(ang) * dist;
          const sg = groundHeightAt(sx, sz);
          if (sg < WATER_LEVEL - 0.65) {
            pos = new THREE.Vector3(
              sx,
              THREE.MathUtils.clamp(-0.6 - Math.random() * 2.1, sg + 0.45, -0.4),
              sz,
            );
          } else {
            pos = this.findSpawnPoint(kind);
          }
        } else if (kind === 'shark' && i < 20) {
          // Spawn 20 Sharks cruising around the starting lagoon & nearby reefs
          const ang = (i / 20) * Math.PI * 2 + 0.25;
          const dist = 6.5 + (i % 4) * 5.2;
          const sx = Math.cos(ang) * dist;
          const sz = 5 + Math.sin(ang) * dist;
          const sg = groundHeightAt(sx, sz);
          if (sg < WATER_LEVEL - 1.1) {
            pos = new THREE.Vector3(
              sx,
              THREE.MathUtils.clamp(-0.9 - (i % 3) * 0.6, sg + 0.75, -0.55),
              sz,
            );
          } else {
            pos = this.findSpawnPoint(kind);
          }
        } else if (kind === 'lanternfish' && i < 20) {
          const ang = (i / 20) * Math.PI * 2;
          const dist = 8 + (i % 4) * 5;
          const sx = Math.cos(ang) * dist;
          const sz = 5 + Math.sin(ang) * dist;
          const sg = groundHeightAt(sx, sz);
          if (sg < WATER_LEVEL - 1.2) {
            pos = new THREE.Vector3(sx, Math.max(sg + 0.6, -2.6), sz);
          } else {
            pos = this.findSpawnPoint(kind);
          }
        } else if (kind === 'crab') {
          pos = this.findSpawnPoint(kind);
          yaw = Math.random() * Math.PI * 2;
        } else {
          // Offset within school
          const ox = schoolCenter.x + (Math.random() - 0.5) * 4.5;
          const oz = schoolCenter.z + (Math.random() - 0.5) * 4.5;
          const og = groundHeightAt(ox, oz);
          if (og < WATER_LEVEL - 0.6) {
            pos = new THREE.Vector3(
              ox,
              THREE.MathUtils.clamp(schoolCenter.y + (Math.random() - 0.5) * 1.1, og + 0.45, -0.4),
              oz,
            );
          } else {
            pos = this.findSpawnPoint(kind);
          }
        }

        const { group, tailPivot, jawPivot } = this.createPreyMesh(kind);
        group.position.copy(pos);
        group.rotation.y = yaw;

        this.prey.push({
          id: this.nextId++,
          kind,
          name: spec.name,
          xpValue: spec.xp,
          hungerValue: spec.hunger,
          hpValue: spec.hp,
          baseSpeed: spec.speed,
          group,
          tailPivot,
          jawPivot,
          position: pos,
          velocity: new THREE.Vector3(),
          targetYaw: yaw,
          yaw,
          wanderTimer: Math.random() * 3,
          fleeTimer: 0,
          grabbedByPlayer: false,
          alive: true,
          respawnTimer: 0,
        });
      }
    }

    // Spawn 5 patrolling Deep Abyssal Reef Sharks in outer deeper waters
    const sharkMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.35,
      metalness: 0.18,
    });
    const sharkFinMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      roughness: 0.4,
    });
    this.disposables.push(sharkMat, sharkFinMat);

    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2 + 0.4;
      const dist = 68 + (i % 2) * 24;
      const cx = Math.cos(ang) * dist;
      const cz = Math.sin(ang) * dist;
      const ground = groundHeightAt(cx, cz);
      const py = Math.min(-2.5, Math.max(ground + 1.5, -4.5));

      const sGroup = new THREE.Group();
      const sBody = new THREE.Mesh(this.fishBodyGeo, sharkMat);
      sBody.scale.set(2.1, 1.8, 3.6);
      sGroup.add(sBody);

      const sDorsal = new THREE.Mesh(this.fishDorsalGeo, sharkFinMat);
      sDorsal.scale.set(2.5, 3.2, 2.8);
      sDorsal.position.set(0, 0.72, -0.1);
      sDorsal.rotation.x = -0.35;
      sGroup.add(sDorsal);

      [-1, 1].forEach((side) => {
        const sSclera = new THREE.Mesh(this.eyeScleraGeo, this.eyeScleraAmberMat);
        sSclera.scale.setScalar(2.05);
        sSclera.position.set(side * 0.225, 0.09, 1.02);
        sGroup.add(sSclera);

        const sPupil = new THREE.Mesh(this.eyePupilGeo, this.eyePupilMat);
        sPupil.scale.set(1.75, 2.25, 1.85);
        sPupil.position.set(side * 0.28, 0.095, 1.05);
        sGroup.add(sPupil);
      });

      const sJawPivot = this.attachToothedMouth(sGroup, 2.1, 1.8, 3.6, true, 1.95, -0.06);

      const sTailPivot = new THREE.Group();
      sTailPivot.position.set(0, 0, -1.6);
      const sTail = new THREE.Mesh(this.fishTailGeo, sharkFinMat);
      sTail.scale.set(2.2, 2.8, 2.2);
      sTailPivot.add(sTail);
      sGroup.add(sTailPivot);

      sGroup.position.set(cx, py, cz);
      this.scene.add(sGroup);

      this.predators.push({
        id: this.nextId++,
        group: sGroup,
        tailPivot: sTailPivot,
        jawPivot: sJawPivot,
        position: new THREE.Vector3(cx, py, cz),
        yaw: ang,
        speed: 4.6,
        fleeTimer: 0,
        attackCooldown: 0,
        patrolCenter: new THREE.Vector3(cx, py, cz),
      });
    }
  }

  public spawnBurst(pos: THREE.Vector3, colorHex: string, count = 12, speed = 4.5) {
    const remainingBudget = Math.max(0, 180 - this.particles.length);
    const spawnCount = Math.min(count, remainingBudget);
    if (spawnCount <= 0) return;

    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    this.disposables.push(mat);
    for (let i = 0; i < spawnCount; i++) {
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.position.copy(pos);
      mesh.scale.setScalar(0.6 + Math.random() * 0.9);
      this.scene.add(mesh);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        Math.random() * 1.4 + 0.3,
        (Math.random() - 0.5) * 2,
      )
        .normalize()
        .multiplyScalar(speed * (0.5 + Math.random() * 0.7));
      this.particles.push({ mesh, velocity: vel, life: 0, maxLife: 0.45 + Math.random() * 0.35 });
    }
  }

  public spawnRoarWave(pos: THREE.Vector3, colorHex: string) {
    const geo = new THREE.RingGeometry(0.6, 0.95, 32);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos.x, pos.y + 0.2, pos.z);
    this.scene.add(mesh);
    this.disposables.push(geo, mat);
    this.roarRings.push({ mesh, age: 0, maxAge: 0.95 });

    // Scare nearby prey & predators
    for (const p of this.prey) {
      if (p.alive && p.position.distanceTo(pos) < 22) {
        p.fleeTimer = 3.5;
        p.targetYaw = Math.atan2(p.position.x - pos.x, p.position.z - pos.z);
      }
    }
    for (const pred of this.predators) {
      if (pred.position.distanceTo(pos) < 26) {
        pred.fleeTimer = 5.0;
      }
    }
  }

  public layEgg(
    x: number,
    y: number,
    z: number,
    accentColor: string,
    startX = x,
    startY = y + 0.5,
    startZ = z,
  ): EggEntity {
    let cachedMats = this.eggAccentMaterials.get(accentColor);
    if (!cachedMats) {
      const eggMat = new THREE.MeshStandardMaterial({
        color: '#e2d9c5',
        emissive: new THREE.Color(accentColor),
        emissiveIntensity: 0.55,
        roughness: 0.28,
      });
      const ringMat = new THREE.MeshBasicMaterial({
        color: accentColor,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      cachedMats = { eggMat, ringMat };
      this.eggAccentMaterials.set(accentColor, cachedMats);
      this.disposables.push(eggMat, ringMat);
    }

    const nestMound = new THREE.Mesh(this.eggMoundGeo, this.eggMoundMat);
    nestMound.position.set(x, y + 0.06, z);
    this.scene.add(nestMound);

    const group = new THREE.Group();
    group.position.set(startX, startY, startZ);

    // Glowing organic egg
    const eggMesh = new THREE.Mesh(this.eggBodyGeo, cachedMats.eggMat);
    eggMesh.position.y = 0.34;
    eggMesh.scale.setScalar(0.35);
    eggMesh.castShadow = !this.isSoftwareGl && this.eggs.length < 30;
    group.add(eggMesh);

    // Incubation progress ring
    const progressRing = new THREE.Mesh(this.eggRingGeo, cachedMats.ringMat);
    progressRing.position.y = 0.08;
    group.add(progressRing);

    this.scene.add(group);

    const entity: EggEntity = {
      state: {
        id: this.nextId++,
        x,
        y,
        z,
        incubationProgress: 0,
        hatched: false,
      },
      group,
      nestMound,
      eggMesh,
      progressRing,
      ringGeo: this.eggRingGeo,
      spawnAge: 0,
      spawnStart: new THREE.Vector3(startX, startY, startZ),
      spawnEnd: new THREE.Vector3(x, y, z),
      nestPos: new THREE.Vector3(x, y, z),
      velocity: new THREE.Vector3(),
      grabbedByHumanId: null,
    };
    this.eggs.push(entity);
    return entity;
  }

  public spawnOffspring(
    x: number,
    y: number,
    z: number,
    config: CreatureConfig,
    anisotropy: number,
  ): OffspringEntity | null {
    // Cap visible 3D offspring rigs at 18 so hatching 500 eggs never overflows WebGL resources
    if (this.offspring.length >= 18) {
      return null;
    }

    const rig = buildCreatureMesh(config, anisotropy, this.isSoftwareGl);
    rig.root.position.set(x, y, z);
    rig.root.scale.setScalar(0.32);
    this.scene.add(rig.root);

    const off: OffspringEntity = {
      id: this.nextId++,
      rig,
      position: new THREE.Vector3(x, y, z),
      yaw: Math.random() * Math.PI * 2,
      age: 0,
    };
    this.offspring.push(off);
    return off;
  }

  public clearEggsAndOffspring() {
    for (const e of this.eggs) {
      this.scene.remove(e.group);
      this.scene.remove(e.nestMound);
    }
    this.eggs = [];
    for (const o of this.offspring) {
      this.scene.remove(o.rig.root);
      o.rig.dispose();
    }
    this.offspring = [];
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    playerVel: THREE.Vector3,
    playerIsAdult: boolean,
    playerDashing: boolean,
    parentConfig: CreatureConfig,
    anisotropy: number,
    onEggHatched: (egg: EggEntity) => void,
    onPredatorBite: (damage: number) => void,
  ) {
    // 1. Update Prey
    for (let i = 0; i < this.prey.length; i++) {
      const p = this.prey[i];
      if (!p.alive) {
        p.respawnTimer -= dt;
        if (p.respawnTimer <= 0) {
          p.position.copy(this.findSpawnPoint(p.kind));
          p.alive = true;
          p.grabbedByPlayer = false;
          p.fleeTimer = 0;
          p.group.visible = true;
          p.group.position.copy(p.position);
        }
        continue;
      }

      if (p.grabbedByPlayer) continue;

      const distToPlayer = p.position.distanceTo(playerPos);
      const fleeRadius =
        p.kind === 'barracuda'
          ? playerDashing
            ? 7.5
            : 4.6
          : playerDashing
            ? 3.2
            : 0;
      if (fleeRadius > 0 && distToPlayer < fleeRadius) {
        p.fleeTimer = 1.2;
        p.targetYaw = Math.atan2(p.position.x - playerPos.x, p.position.z - playerPos.z);
      }

      p.wanderTimer -= dt;
      if (p.fleeTimer > 0) {
        p.fleeTimer -= dt;
      } else if (p.wanderTimer <= 0) {
        p.wanderTimer = 1.8 + Math.random() * 2.8;
        p.targetYaw += (Math.random() - 0.5) * 2.2;
      }

      // Keep inside world radius
      if (Math.hypot(p.position.x, p.position.z) > WORLD_RADIUS - 12) {
        p.targetYaw = Math.atan2(-p.position.x, -p.position.z);
      }

      // Smooth yaw steering
      let diff = p.targetYaw - p.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      p.yaw += diff * Math.min(1, dt * 4.5);

      const speed = p.baseSpeed * (p.fleeTimer > 0 ? 1.75 : 1.0);
      const nx = p.position.x + Math.sin(p.yaw) * speed * dt;
      const nz = p.position.z + Math.cos(p.yaw) * speed * dt;
      const nextGround = groundHeightAt(nx, nz);

      if (p.kind === 'crab') {
        if (nextGround > -0.1 && nextGround < 2.2) {
          p.position.x = nx;
          p.position.z = nz;
          p.position.y = nextGround + 0.16;
        } else {
          p.targetYaw += Math.PI * 0.75;
        }
        p.group.position.copy(p.position);
        p.group.rotation.y = p.yaw;
        p.group.rotation.z = Math.sin(elapsed * 14 + p.id) * 0.08;
      } else {
        if (nextGround < WATER_LEVEL - 0.45) {
          p.position.x = nx;
          p.position.z = nz;
          // Gentle depth bobbing
          const desiredY = THREE.MathUtils.clamp(
            p.position.y + Math.sin(elapsed * 1.4 + p.id) * 0.25 * dt,
            nextGround + 0.45,
            WATER_LEVEL - 0.35,
          );
          p.position.y = desiredY;
        } else {
          p.targetYaw += Math.PI * 0.85;
        }
        p.group.position.copy(p.position);
        p.group.rotation.y = p.yaw;
        p.tailPivot.rotation.y = Math.sin(elapsed * (p.fleeTimer > 0 ? 18 : 9) + p.id) * 0.48;
        if (p.jawPivot) {
          // Clearly alternate between closed outlined seam and open toothed mouth
          const wave = Math.sin(elapsed * (p.fleeTimer > 0 ? 7.5 : 2.8) + p.id * 1.3);
          const openRatio = Math.max(0, wave);
          const maxAngle = p.kind === 'shark' || p.kind === 'barracuda' ? 0.56 : 0.44;
          p.jawPivot.rotation.x = 0.02 + openRatio * maxAngle;
        }
      }
    }

    // 2. Update Deep Abyssal Sharks
    for (let i = 0; i < this.predators.length; i++) {
      const pred = this.predators[i];
      if (pred.attackCooldown > 0) pred.attackCooldown -= dt;
      const distPlayer = pred.position.distanceTo(playerPos);
      const playerGround = groundHeightAt(playerPos.x, playerPos.z);

      let desiredYaw = pred.yaw;
      let curSpeed = pred.speed;

      if (pred.fleeTimer > 0) {
        pred.fleeTimer -= dt;
        desiredYaw = Math.atan2(pred.position.x - playerPos.x, pred.position.z - playerPos.z);
        curSpeed = pred.speed * 1.5;
      } else if (distPlayer < 24 && playerPos.y < WATER_LEVEL - 0.5 && playerGround < -4.5) {
        // Chase player only in deep water (safe in shallow reefs & on land!)
        desiredYaw = Math.atan2(playerPos.x - pred.position.x, playerPos.z - pred.position.z);
        curSpeed = pred.speed * (playerIsAdult ? 0.95 : 1.18);
        if (distPlayer < 2.2 && pred.attackCooldown <= 0) {
          pred.attackCooldown = 2.4;
          onPredatorBite(playerIsAdult ? 8 : 14);
        }
      } else {
        const toCenterX = pred.patrolCenter.x - pred.position.x;
        const toCenterZ = pred.patrolCenter.z - pred.position.z;
        if (Math.hypot(toCenterX, toCenterZ) > 28) {
          desiredYaw = Math.atan2(toCenterX, toCenterZ);
        } else {
          desiredYaw = pred.yaw + Math.sin(elapsed * 0.6 + pred.id) * 0.5 * dt;
        }
      }

      let diff = desiredYaw - pred.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      pred.yaw += diff * Math.min(1, dt * 3.0);

      const nx = pred.position.x + Math.sin(pred.yaw) * curSpeed * dt;
      const nz = pred.position.z + Math.cos(pred.yaw) * curSpeed * dt;
      const g = groundHeightAt(nx, nz);
      if (g < -2.6) {
        pred.position.x = nx;
        pred.position.z = nz;
        pred.position.y = THREE.MathUtils.clamp(
          THREE.MathUtils.lerp(pred.position.y, Math.min(-1.5, playerPos.y), dt * 0.4),
          g + 0.8,
          WATER_LEVEL - 0.8,
        );
      } else {
        pred.yaw += Math.PI * 0.7;
      }

      pred.group.position.copy(pred.position);
      pred.group.rotation.y = pred.yaw;
      pred.tailPivot.rotation.y = Math.sin(elapsed * 8 + pred.id) * 0.42;
      const chasing = distPlayer < 24 && playerPos.y < WATER_LEVEL - 0.5 && playerGround < -4.5;
      const predMouthWave = Math.max(0, Math.sin(elapsed * (chasing ? 6.5 : 2.2) + pred.id));
      pred.jawPivot.rotation.x = chasing ? 0.14 + predMouthWave * 0.58 : 0.02 + predMouthWave * 0.44;
    }

    // 3. Update Incubating Eggs (Arc-in, Dug Nest Cradle Lock vs Extreme Rolling Physics, Incubation)
    const rollAxis = new THREE.Vector3();
    const playerSpeed = Math.hypot(playerVel.x, playerVel.z);
    for (let i = 0; i < this.eggs.length; i++) {
      const egg = this.eggs[i];
      if (!egg.state.hatched) {
        if (egg.grabbedByHumanId !== null) {
          // Held and studied by a human — keep ring tucked while held
          egg.progressRing.visible = false;
        } else if (egg.spawnAge < 0.42) {
          egg.spawnAge = Math.min(0.42, egg.spawnAge + dt);
          const t = egg.spawnAge / 0.42;
          egg.group.position.lerpVectors(egg.spawnStart, egg.spawnEnd, t);
          egg.group.position.y += Math.sin(t * Math.PI) * 1.15;
          egg.eggMesh.scale.setScalar(0.35 + t * 0.65);

          // On landing from the brood sac, test if nest spot is on a steep slope or midwater
          if (egg.spawnAge >= 0.42) {
            const sx = egg.spawnEnd.x;
            const sz = egg.spawnEnd.z;
            const gx = (groundHeightAt(sx + 0.4, sz) - groundHeightAt(sx - 0.4, sz)) / 0.8;
            const gz = (groundHeightAt(sx, sz + 0.4) - groundHeightAt(sx, sz - 0.4)) / 0.8;
            const slopeMag = Math.hypot(gx, gz);
            if (slopeMag >= 0.38 || egg.spawnEnd.y > groundHeightAt(sx, sz) + 0.35) {
              egg.velocity.set(-gx * 9.5 + (Math.random() - 0.5) * 1.5, 2.2, -gz * 9.5 + (Math.random() - 0.5) * 1.5);
            }
          }
        } else {
          egg.eggMesh.scale.setScalar(1);
          const pos = egg.group.position;
          const prevY = pos.y;

          // Push by player creature!
          const pdx = pos.x - playerPos.x;
          const pdy = pos.y - playerPos.y;
          const pdz = pos.z - playerPos.z;
          const pDist = Math.hypot(pdx, pdy, pdz);
          const pushRadius = playerIsAdult ? 1.65 : 1.3;
          if (pDist < pushRadius && pDist > 0.001) {
            const pushDirX = pdx / Math.max(0.15, Math.hypot(pdx, pdz));
            const pushDirZ = pdz / Math.max(0.15, Math.hypot(pdx, pdz));
            const force = 5.5 + playerSpeed * 1.35 + (playerDashing ? 4.5 : 0);
            egg.velocity.x += pushDirX * force * Math.min(1, dt * 12);
            egg.velocity.z += pushDirZ * force * Math.min(1, dt * 12);
            egg.velocity.y = Math.max(egg.velocity.y, 2.4 + playerSpeed * 0.25);
          }

          // Push by swimming sharks & darting fish
          for (let pr = 0; pr < this.predators.length; pr++) {
            const pred = this.predators[pr];
            const ddx = pos.x - pred.position.x;
            const ddz = pos.z - pred.position.z;
            const d = Math.hypot(ddx, ddz);
            if (d < 1.6 && Math.abs(pos.y - pred.position.y) < 1.4 && d > 0.01) {
              egg.velocity.x += (ddx / d) * 6.5;
              egg.velocity.z += (ddz / d) * 6.5;
              egg.velocity.y = Math.max(egg.velocity.y, 2.6);
            }
          }

          // Push by other fast-rolling eggs (kinetic billiard collisions!)
          for (let j = i + 1; j < this.eggs.length; j++) {
            const other = this.eggs[j];
            if (other.state.hatched || other.grabbedByHumanId !== null || other.spawnAge < 0.42) continue;
            const edx = pos.x - other.group.position.x;
            const edz = pos.z - other.group.position.z;
            const eDist = Math.hypot(edx, edz);
            if (eDist < 0.68 && Math.abs(pos.y - other.group.position.y) < 0.7 && eDist > 0.001) {
              const relSpeed =
                Math.hypot(egg.velocity.x - other.velocity.x, egg.velocity.z - other.velocity.z);
              if (relSpeed > 0.7) {
                const nx = edx / eDist;
                const nz = edz / eDist;
                const bump = Math.min(8, relSpeed * 0.75 + 1.4);
                egg.velocity.x += nx * bump;
                egg.velocity.z += nz * bump;
                egg.velocity.y = Math.max(egg.velocity.y, 1.5);
                other.velocity.x -= nx * bump * 0.85;
                other.velocity.z -= nz * bump * 0.85;
                other.velocity.y = Math.max(other.velocity.y, 1.5);
              }
            }
          }

          // Terrain height & slope under current egg position
          const groundHere = groundHeightAt(pos.x, pos.z);
          const gx = (groundHeightAt(pos.x + 0.4, pos.z) - groundHeightAt(pos.x - 0.4, pos.z)) / 0.8;
          const gz = (groundHeightAt(pos.x, pos.z + 0.4) - groundHeightAt(pos.x, pos.z - 0.4)) / 0.8;
          const slopeMag = Math.hypot(gx, gz);
          const distToNest = Math.hypot(pos.x - egg.nestPos.x, pos.z - egg.nestPos.z);
          const horizSpeed = Math.hypot(egg.velocity.x, egg.velocity.z);

          const inCorrectPosition =
            distToNest < 0.76 &&
            pos.y <= egg.nestPos.y + 0.35 &&
            slopeMag < 0.42 &&
            horizSpeed < 0.85 &&
            Math.abs(egg.velocity.y) < 0.9;

          if (inCorrectPosition) {
            // Settled securely inside its dug nest — won't roll away!
            pos.x = THREE.MathUtils.lerp(pos.x, egg.nestPos.x, Math.min(1, dt * 6));
            pos.z = THREE.MathUtils.lerp(pos.z, egg.nestPos.z, Math.min(1, dt * 6));
            pos.y = groundHere;
            egg.velocity.set(0, 0, 0);
            egg.progressRing.visible = true;
            egg.eggMesh.rotation.set(0, 0, Math.sin(elapsed * 3) * 0.04);
          } else {
            // Extreme physical rolling & downhill bouncing!
            const inWater = pos.y < WATER_LEVEL;
            const grav = inWater ? 8.2 : 19.5;
            egg.velocity.y -= grav * dt;

            // Steep downhill slope acceleration
            if (pos.y <= groundHere + 0.35) {
              egg.velocity.x -= gx * 28.0 * dt;
              egg.velocity.z -= gz * 28.0 * dt;
            }

            // Gentle drag so momentum carries excitedly across beaches, hills & reefs
            const drag = Math.exp(-(inWater ? 0.85 : 0.45) * dt);
            egg.velocity.x *= drag;
            egg.velocity.z *= drag;

            pos.x += egg.velocity.x * dt;
            pos.y += egg.velocity.y * dt;
            pos.z += egg.velocity.z * dt;

            // Keep inside world perimeter
            const rDist = Math.hypot(pos.x, pos.z);
            if (rDist > WORLD_RADIUS - 2) {
              const nx = pos.x / rDist;
              const nz = pos.z / rDist;
              pos.x = nx * (WORLD_RADIUS - 2);
              pos.z = nz * (WORLD_RADIUS - 2);
              egg.velocity.x *= -0.75;
              egg.velocity.z *= -0.75;
            }

            const newGround = groundHeightAt(pos.x, pos.z);
            if (pos.y <= newGround) {
              pos.y = newGround;
              const speedNow = Math.hypot(egg.velocity.x, egg.velocity.z);
              if (egg.velocity.y < -1.2) {
                egg.velocity.y = Math.abs(egg.velocity.y) * 0.64 + speedNow * 0.14;
              } else if (speedNow > 3.6 && slopeMag > 0.22) {
                // Exciting kinetic hop over bumps!
                egg.velocity.y = Math.min(4.2, speedNow * 0.24);
              } else {
                egg.velocity.y = 0;
              }
            }

            // Splash on fast water entry!
            if (prevY >= WATER_LEVEL && pos.y < WATER_LEVEL && Math.hypot(egg.velocity.x, egg.velocity.y, egg.velocity.z) > 2.5) {
              this.spawnBurst(new THREE.Vector3(pos.x, WATER_LEVEL + 0.08, pos.z), '#bae6fd', 6, 3.6);
            }

            // Tumble / spin the egg visually along its rolling direction
            const rollSpeed = Math.hypot(egg.velocity.x, egg.velocity.z);
            if (rollSpeed > 0.08) {
              rollAxis.set(egg.velocity.z, 0, -egg.velocity.x).normalize();
              egg.eggMesh.rotateOnWorldAxis(rollAxis, (rollSpeed * dt) / 0.34);
            }
            egg.progressRing.visible = rollSpeed < 1.2;
          }
        }

        egg.state.x = egg.group.position.x;
        egg.state.y = egg.group.position.y;
        egg.state.z = egg.group.position.z;

        egg.state.incubationProgress += dt;
        const ratio = Math.min(1, egg.state.incubationProgress / EGG_INCUBATION_SECONDS);
        if (egg.grabbedByHumanId === null && Math.hypot(egg.velocity.x, egg.velocity.z) < 0.2) {
          egg.eggMesh.rotation.z = Math.sin(elapsed * (3 + ratio * 12)) * (0.04 + ratio * 0.12);
        }
        egg.progressRing.scale.setScalar(0.8 + ratio * 0.45);
        (egg.progressRing.material as THREE.MeshBasicMaterial).opacity = 0.45 + ratio * 0.5;

        if (egg.state.incubationProgress >= EGG_INCUBATION_SECONDS) {
          egg.state.hatched = true;
          egg.eggMesh.visible = false;
          egg.progressRing.visible = false;
          this.scene.remove(egg.group);
          this.scene.remove(egg.nestMound);
          this.spawnOffspring(
            egg.state.x,
            egg.state.y + 0.25,
            egg.state.z,
            parentConfig,
            anisotropy,
          );
          this.spawnBurst(new THREE.Vector3(egg.state.x, egg.state.y + 0.4, egg.state.z), '#fde68a', 10, 4.5);
          onEggHatched(egg);
        }
      }
    }

    // 4. Update Hatched Littling Offspring AI (follows parent smoothly into water & land!)
    for (let i = 0; i < this.offspring.length; i++) {
      const off = this.offspring[i];
      off.age += dt;
      const followOffsetAng = i * 1.8 + 2.4;
      const targetX = playerPos.x + Math.sin(followOffsetAng) * 3.4;
      const targetZ = playerPos.z + Math.cos(followOffsetAng) * 3.4;
      const dx = targetX - off.position.x;
      const dz = targetZ - off.position.z;
      const dist = Math.hypot(dx, dz);

      let speedRatio = 0;
      if (dist > 1.2) {
        const targetYaw = Math.atan2(dx, dz);
        let diff = targetYaw - off.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        off.yaw += diff * Math.min(1, dt * 5);

        const moveSpeed = Math.min(8.5, dist * 1.6);
        off.position.x += Math.sin(off.yaw) * moveSpeed * dt;
        off.position.z += Math.cos(off.yaw) * moveSpeed * dt;
        speedRatio = Math.min(1.2, moveSpeed / 6);
      }

      const ground = groundHeightAt(off.position.x, off.position.z);
      const isUnderwater = off.position.y < WATER_LEVEL - 0.1 && ground < WATER_LEVEL - 0.2;
      const isCrawling = ground >= WATER_LEVEL - 0.15;

      const targetY = isCrawling
        ? ground + 0.22
        : THREE.MathUtils.clamp(playerPos.y - 0.2, ground + 0.4, WATER_LEVEL - 0.25);
      off.position.y = THREE.MathUtils.lerp(off.position.y, targetY, Math.min(1, dt * 4));

      off.rig.root.position.copy(off.position);
      off.rig.root.rotation.y = off.yaw;

      updateCreatureAnimation(off.rig, {
        elapsed: elapsed + off.id,
        speedRatio,
        isUnderwater,
        isCrawling,
        jawOpen: 0.08,
        grabProgress: 0,
        roarIntensity: 0,
        pitchAngle: 0,
        turnRate: 0,
        stageScale: 0.34,
      });
    }

    // 5. Update Burst Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += dt;
      if (pt.life >= pt.maxLife) {
        this.scene.remove(pt.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      pt.velocity.y -= 6.5 * dt;
      pt.mesh.position.addScaledVector(pt.velocity, dt);
      pt.mesh.scale.setScalar(Math.max(0.01, (1 - pt.life / pt.maxLife) * 0.9));
    }

    // 6. Update Roar Shockwave Rings
    for (let i = this.roarRings.length - 1; i >= 0; i--) {
      const rr = this.roarRings[i];
      rr.age += dt;
      if (rr.age >= rr.maxAge) {
        this.scene.remove(rr.mesh);
        this.roarRings.splice(i, 1);
        continue;
      }
      const t = rr.age / rr.maxAge;
      rr.mesh.scale.setScalar(1 + t * 18);
      (rr.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.75;
    }
  }

  public dispose() {
    for (const p of this.prey) this.scene.remove(p.group);
    for (const pred of this.predators) this.scene.remove(pred.group);
    for (const pt of this.particles) this.scene.remove(pt.mesh);
    for (const rr of this.roarRings) this.scene.remove(rr.mesh);
    this.clearEggsAndOffspring();
    this.disposables.forEach((d) => d.dispose());
  }
}
