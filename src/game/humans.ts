import * as THREE from 'three';
import { soundEngine } from './audio';
import type { EggEntity } from './ecosystem';
import { CreatureConfig, GrowthStage, WATER_LEVEL } from './types';
import { groundHeightAt } from './world';

interface SpeechBubbleHandle {
  sprite: THREE.Sprite;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
}

interface HumanMeshParts {
  id: number;
  name: string;
  voiceSeed: number;
  root: THREE.Group;
  headGroup: THREE.Group;
  mouthMesh: THREE.Mesh;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  flashMesh: THREE.Mesh | null;
  speech: SpeechBubbleHandle;
  talkTimer: number;
  screamTimer: number;
  personalTalkCooldown: number;
  wasSpottingPlayer: boolean;
  alive: boolean;
  grabbed: boolean;
  respawnTimer: number;
  restParent: THREE.Object3D;
  restLocalPos: THREE.Vector3;
  restYaw: number;
  holdingEggId: number | null;
  eggStudyTimer: number;
  eggStudyCooldown: number;
}

interface HumanEntry {
  id: number;
  parts: HumanMeshParts;
  groupLabel: string;
  boat?: BoatUnit;
  shoreGroup?: ShoreGroup;
  arrivalUnit?: BeachArrivalUnit;
}

export interface EatableHumanMatch {
  id: number;
  name: string;
  position: THREE.Vector3;
  dist: number;
}

interface BoatUnit {
  group: THREE.Group;
  leadPhotographer: HumanMeshParts;
  spotterPhotographer: HumanMeshParts;
  pathCenter: THREE.Vector3;
  orbitRadiusX: number;
  orbitRadiusZ: number;
  orbitSpeed: number;
  phase: number;
  flashTimer: number;
  photoCooldown: number;
  panicTimer: number;
}

interface ShorePhoneHuman {
  parts: HumanMeshParts;
  position: THREE.Vector3;
  baseYaw: number;
}

interface ShoreGroup {
  name: string;
  center: THREE.Vector3;
  humans: ShorePhoneHuman[];
  talkCooldown: number;
  nextSpeakerIdx: number;
  panicTimer: number;
  lastSeenPhotoCount: number;
}

interface ArrivalPassenger {
  parts: HumanMeshParts;
  deckOffset: THREE.Vector3;
  beachSpot: THREE.Vector3;
  beachYaw: number;
  onBeach: boolean;
}

interface BeachArrivalUnit {
  label: string;
  boatGroup: THREE.Group;
  offshorePos: THREE.Vector3;
  landingPos: THREE.Vector3;
  approachYaw: number;
  phase: 'approaching' | 'on_beach' | 'returning';
  progress: number;
  dwellTimer: number;
  panicTimer: number;
  passengers: ArrivalPassenger[];
}

function createPhoneScreenTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 224;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#07131f';
  ctx.fillRect(0, 0, 128, 224);

  // App header
  ctx.fillStyle = '#0f293d';
  ctx.fillRect(0, 0, 128, 28);
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 11px monospace';
  ctx.fillText('OCEAN FEED', 10, 18);

  // Uploaded boat photo card
  ctx.fillStyle = '#0b364d';
  ctx.fillRect(10, 38, 108, 92);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 38, 108, 92);

  // Creature silhouette in the photo
  ctx.fillStyle = '#7dd3fc';
  ctx.beginPath();
  ctx.ellipse(64, 88, 30, 13, -0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(92, 70, 7, 0, Math.PI * 2);
  ctx.fill();

  // Caption & comments bars
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(10, 142, 76, 8);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(10, 158, 104, 7);
  ctx.fillRect(10, 172, 90, 7);
  ctx.fillStyle = '#4ade80';
  ctx.fillRect(10, 190, 82, 8);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapSpeechLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= 2) break;
    }
  }
  if (current && lines.length < 3) {
    lines.push(current);
  }
  return lines.slice(0, 3);
}

function renderSpeechBubble(
  handle: SpeechBubbleHandle,
  speaker: string,
  text: string,
  accentColor: string,
) {
  const { ctx, canvas, texture } = handle;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Bubble box
  ctx.fillStyle = 'rgba(7, 17, 27, 0.94)';
  drawRoundedRect(ctx, 8, 6, w - 16, h - 26, 14);
  ctx.fill();

  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 3;
  ctx.stroke();

  // Pointer tail
  ctx.fillStyle = 'rgba(7, 17, 27, 0.94)';
  ctx.beginPath();
  ctx.moveTo(w / 2 - 11, h - 21);
  ctx.lineTo(w / 2, h - 4);
  ctx.lineTo(w / 2 + 11, h - 21);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 11, h - 20);
  ctx.lineTo(w / 2, h - 4);
  ctx.lineTo(w / 2 + 11, h - 20);
  ctx.stroke();

  // Speaker header
  ctx.fillStyle = accentColor;
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText(speaker, 22, 30);

  // Dialogue text
  ctx.fillStyle = '#f8fafc';
  ctx.font = '600 19px sans-serif';
  const lines = wrapSpeechLines(ctx, text, w - 44);
  lines.forEach((line, idx) => {
    ctx.fillText(line, 22, 56 + idx * 23);
  });

  texture.needsUpdate = true;
}

export class HumanFleetManager {
  private scene: THREE.Scene;
  private isSoftwareGl: boolean;
  private anisotropy: number;
  private disposables: { dispose: () => void }[] = [];
  private boats: BoatUnit[] = [];
  private shoreGroups: ShoreGroup[] = [];
  private arrivalUnits: BeachArrivalUnit[] = [];
  private allHumans: HumanEntry[] = [];
  private phoneScreenTex: THREE.CanvasTexture;
  private nextVoiceSeed = 1;
  private activeEggsRef: EggEntity[] = [];
  private _tmpWorld = new THREE.Vector3();
  private _tmpDir = new THREE.Vector3();

  constructor(scene: THREE.Scene, anisotropy: number, isSoftwareGl: boolean) {
    this.scene = scene;
    this.anisotropy = anisotropy;
    this.isSoftwareGl = isSoftwareGl;
    this.phoneScreenTex = createPhoneScreenTexture(anisotropy);
    this.disposables.push(this.phoneScreenTex);

    this.buildPhotographerBoats();
    this.buildShorePhoneGroups();
    this.buildBeachArrivals();
  }

  private createSpeechBubble(): SpeechBubbleHandle {
    const canvas = document.createElement('canvas');
    canvas.width = 420;
    canvas.height = 148;
    const ctx = canvas.getContext('2d')!;

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = this.anisotropy;

    const mat = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(2.85, 1.0, 1);
    sprite.visible = false;

    this.disposables.push(texture, mat);
    return { sprite, canvas, ctx, texture };
  }

  private speakAsHuman(
    human: HumanMeshParts,
    line: string,
    accentColor: string,
    distFromPlayer: number,
    isScream = false,
  ) {
    const isLoudAaaa = /a{3,}/i.test(line);
    const loudScream = isScream || isLoudAaaa;
    renderSpeechBubble(human.speech, human.name, line, loudScream ? '#ef4444' : accentColor);
    human.speech.sprite.scale.set(isLoudAaaa ? 3.28 : 2.85, isLoudAaaa ? 1.15 : 1.0, 1);
    human.speech.sprite.visible = true;
    human.talkTimer = 4.4;
    if (loudScream) {
      human.screamTimer = isLoudAaaa ? 3.2 : 2.6;
    }
    soundEngine.speakHumanLine(line, human.voiceSeed, distFromPlayer, loudScream);
  }

  private buildHuman(
    name: string,
    shirtColor: string,
    hatColor: string | null,
    propType: 'camera' | 'phone',
    initialDelay: number,
  ): HumanMeshParts {
    const root = new THREE.Group();
    const voiceSeed = this.nextVoiceSeed++;

    const skinMat = new THREE.MeshStandardMaterial({ color: '#dba985', roughness: 0.65 });
    const shirtMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.72 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.82 });
    const gearMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.35, metalness: 0.45 });
    const eyeMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.2 });
    const mouthMat = new THREE.MeshBasicMaterial({ color: '#020617' });
    const phoneScreenMat = new THREE.MeshStandardMaterial({
      map: this.phoneScreenTex,
      emissiveMap: this.phoneScreenTex,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.95,
      roughness: 0.18,
    });
    this.disposables.push(skinMat, shirtMat, pantsMat, gearMat, eyeMat, mouthMat, phoneScreenMat);

    const legGeo = new THREE.CylinderGeometry(0.08, 0.07, 0.75, 8);
    legGeo.translate(0, -0.375, 0);
    const torsoGeo = new THREE.BoxGeometry(0.42, 0.56, 0.24);
    const headGeo = new THREE.SphereGeometry(0.16, 12, 10);
    const eyeGeo = new THREE.SphereGeometry(0.022, 6, 5);
    const mouthGeo = new THREE.SphereGeometry(0.044, 14, 10);
    const armGeo = new THREE.CylinderGeometry(0.055, 0.05, 0.48, 7);
    armGeo.translate(0, -0.2, 0);
    this.disposables.push(legGeo, torsoGeo, headGeo, eyeGeo, mouthGeo, armGeo);

    const hipY = 0.75;

    const leftLeg = new THREE.Mesh(legGeo, pantsMat);
    leftLeg.position.set(-0.11, hipY, 0);
    leftLeg.castShadow = !this.isSoftwareGl;
    root.add(leftLeg);

    const rightLeg = new THREE.Mesh(legGeo, pantsMat);
    rightLeg.position.set(0.11, hipY, 0);
    rightLeg.castShadow = !this.isSoftwareGl;
    root.add(rightLeg);

    const torso = new THREE.Mesh(torsoGeo, shirtMat);
    torso.position.set(0, hipY + 0.28, 0);
    torso.castShadow = !this.isSoftwareGl;
    root.add(torso);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, hipY + 0.72, 0);
    const head = new THREE.Mesh(headGeo, skinMat);
    head.castShadow = !this.isSoftwareGl;
    headGroup.add(head);

    // Eyes + black line mouth (morphs to circle when talking)
    [-1, 1].forEach((side) => {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(side * 0.055, 0.03, 0.138);
      headGroup.add(eye);
    });

    const mouthMesh = new THREE.Mesh(mouthGeo, mouthMat);
    mouthMesh.position.set(0, -0.055, 0.146);
    mouthMesh.scale.set(1.0, 0.14, 0.42);
    headGroup.add(mouthMesh);

    if (hatColor) {
      const capGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.1, 10);
      const brimGeo = new THREE.BoxGeometry(0.24, 0.03, 0.18);
      const capMat = new THREE.MeshStandardMaterial({ color: hatColor, roughness: 0.7 });
      const cap = new THREE.Mesh(capGeo, capMat);
      cap.position.y = 0.09;
      const brim = new THREE.Mesh(brimGeo, capMat);
      brim.position.set(0, 0.05, 0.15);
      headGroup.add(cap, brim);
      this.disposables.push(capGeo, brimGeo, capMat);
    }
    root.add(headGroup);

    const speech = this.createSpeechBubble();
    speech.sprite.position.set(0, hipY + 1.48, 0);
    root.add(speech.sprite);

    const leftArm = new THREE.Group();
    leftArm.position.set(-0.26, hipY + 0.48, 0);
    leftArm.add(new THREE.Mesh(armGeo, shirtMat));

    const rightArm = new THREE.Group();
    rightArm.position.set(0.26, hipY + 0.48, 0);
    rightArm.add(new THREE.Mesh(armGeo, shirtMat));

    let flashMesh: THREE.Mesh | null = null;

    if (propType === 'camera') {
      leftArm.rotation.x = -1.25;
      leftArm.rotation.z = -0.22;
      rightArm.rotation.x = -1.25;
      rightArm.rotation.z = 0.22;

      const camGroup = new THREE.Group();
      camGroup.position.set(0, hipY + 0.64, 0.34);

      const camBodyGeo = new THREE.BoxGeometry(0.22, 0.14, 0.12);
      camGroup.add(new THREE.Mesh(camBodyGeo, gearMat));

      const lensGeo = new THREE.CylinderGeometry(0.055, 0.062, 0.26, 10);
      lensGeo.rotateX(Math.PI / 2);
      const lens = new THREE.Mesh(lensGeo, gearMat);
      lens.position.set(0, 0, 0.17);
      camGroup.add(lens);

      const flashGeo = new THREE.SphereGeometry(0.22, 8, 8);
      const flashMat = new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0,
      });
      flashMesh = new THREE.Mesh(flashGeo, flashMat);
      flashMesh.position.set(0, 0.1, 0.26);
      camGroup.add(flashMesh);

      root.add(camGroup);
      this.disposables.push(camBodyGeo, lensGeo, flashGeo, flashMat);
    } else {
      // Holding Smartphone in front of chest/eyes & checking it
      leftArm.rotation.x = -0.95;
      leftArm.rotation.z = -0.26;
      rightArm.rotation.x = -1.05;
      rightArm.rotation.z = 0.24;

      const phoneGroup = new THREE.Group();
      phoneGroup.position.set(0.06, hipY + 0.42, 0.34);
      phoneGroup.rotation.x = -0.42;

      const phoneBodyGeo = new THREE.BoxGeometry(0.11, 0.19, 0.018);
      const phoneBody = new THREE.Mesh(phoneBodyGeo, gearMat);
      phoneGroup.add(phoneBody);

      const screenGeo = new THREE.PlaneGeometry(0.095, 0.165);
      const screen = new THREE.Mesh(screenGeo, phoneScreenMat);
      screen.position.set(0, 0, -0.01);
      screen.rotation.y = Math.PI;
      phoneGroup.add(screen);

      root.add(phoneGroup);
      this.disposables.push(phoneBodyGeo, screenGeo);
    }

    root.add(leftArm, rightArm);

    return {
      id: voiceSeed,
      name,
      voiceSeed,
      root,
      headGroup,
      mouthMesh,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      flashMesh,
      speech,
      talkTimer: 0,
      screamTimer: 0,
      personalTalkCooldown: initialDelay,
      wasSpottingPlayer: false,
      alive: true,
      grabbed: false,
      respawnTimer: 0,
      restParent: this.scene,
      restLocalPos: new THREE.Vector3(),
      restYaw: 0,
      holdingEggId: null,
      eggStudyTimer: 0,
      eggStudyCooldown: 0,
    };
  }

  private buildPhotographerBoats() {
    const hullMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.35, metalness: 0.12 });
    const trimMat = new THREE.MeshStandardMaterial({ color: '#0284c7', roughness: 0.45 });
    const woodMat = new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.78 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#38bdf8',
      roughness: 0.1,
      transparent: true,
      opacity: 0.55,
    });
    const darkMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.5, metalness: 0.4 });
    this.disposables.push(hullMat, trimMat, woodMat, glassMat, darkMat);

    const hullGeo = new THREE.BoxGeometry(2.6, 0.9, 6.2);
    const hPos = hullGeo.attributes.position;
    for (let i = 0; i < hPos.count; i++) {
      const z = hPos.getZ(i);
      const y = hPos.getY(i);
      if (z > 1.0) {
        const t = (z - 1.0) / 2.1;
        hPos.setX(i, hPos.getX(i) * (1 - t * 0.72));
        if (y < 0) hPos.setY(i, y * (1 - t * 0.4));
      }
      if (y < 0) {
        hPos.setX(i, hPos.getX(i) * 0.78);
      }
    }
    hullGeo.computeVertexNormals();

    const deckGeo = new THREE.BoxGeometry(2.15, 0.1, 4.6);
    const cabinGeo = new THREE.BoxGeometry(1.7, 1.05, 1.5);
    const windshieldGeo = new THREE.BoxGeometry(1.68, 0.65, 0.14);
    const motorGeo = new THREE.BoxGeometry(0.45, 0.8, 0.5);
    const mastGeo = new THREE.CylinderGeometry(0.04, 0.05, 1.6, 6);
    this.disposables.push(hullGeo, deckGeo, cabinGeo, windshieldGeo, motorGeo, mastGeo);

    const boatRoutes = [
      { cx: -14, cz: 14, rx: 18, rz: 14, speed: 0.16, phase: 0.2, lead: 'Capt. Vance', spotter: 'Photog Sam' },
      { cx: 36, cz: 34, rx: 24, rz: 20, speed: 0.13, phase: 2.3, lead: 'Capt. Rina', spotter: 'Lens Leo' },
      { cx: -42, cz: -28, rx: 22, rz: 18, speed: 0.14, phase: 4.1, lead: 'Capt. Milo', spotter: 'Spotter Tess' },
    ];

    boatRoutes.forEach((route, idx) => {
      const boatGroup = new THREE.Group();

      const hull = new THREE.Mesh(hullGeo, hullMat);
      hull.position.y = 0.22;
      hull.castShadow = !this.isSoftwareGl;
      hull.receiveShadow = !this.isSoftwareGl;
      boatGroup.add(hull);

      const stripe = new THREE.Mesh(deckGeo, trimMat);
      stripe.position.set(0, 0.64, -0.35);
      boatGroup.add(stripe);

      const deck = new THREE.Mesh(deckGeo, woodMat);
      deck.position.set(0, 0.68, -0.35);
      boatGroup.add(deck);

      const cabin = new THREE.Mesh(cabinGeo, hullMat);
      cabin.position.set(0, 1.2, 0.35);
      cabin.castShadow = !this.isSoftwareGl;
      boatGroup.add(cabin);

      const windshield = new THREE.Mesh(windshieldGeo, glassMat);
      windshield.position.set(0, 1.35, 1.15);
      windshield.rotation.x = -0.32;
      boatGroup.add(windshield);

      const motor = new THREE.Mesh(motorGeo, darkMat);
      motor.position.set(0, 0.28, -3.15);
      boatGroup.add(motor);

      const mast = new THREE.Mesh(mastGeo, darkMat);
      mast.position.set(0, 2.35, 0.1);
      boatGroup.add(mast);

      const leadPhotographer = this.buildHuman(route.lead, '#f97316', '#f59e0b', 'camera', 2.5 + idx * 2.2);
      leadPhotographer.root.position.set(-0.42, 0.72, 1.75);
      leadPhotographer.restParent = boatGroup;
      leadPhotographer.restLocalPos.set(-0.42, 0.72, 1.75);
      leadPhotographer.restYaw = 0;
      boatGroup.add(leadPhotographer.root);

      const spotterPhotographer = this.buildHuman(route.spotter, '#0284c7', null, 'camera', 4.5 + idx * 2.2);
      spotterPhotographer.root.position.set(0.38, 0.72, -1.35);
      spotterPhotographer.restParent = boatGroup;
      spotterPhotographer.restLocalPos.set(0.38, 0.72, -1.35);
      spotterPhotographer.restYaw = 0;
      boatGroup.add(spotterPhotographer.root);

      this.scene.add(boatGroup);

      const boatUnit: BoatUnit = {
        group: boatGroup,
        leadPhotographer,
        spotterPhotographer,
        pathCenter: new THREE.Vector3(route.cx, WATER_LEVEL, route.cz),
        orbitRadiusX: route.rx,
        orbitRadiusZ: route.rz,
        orbitSpeed: route.speed,
        phase: route.phase,
        flashTimer: 0,
        photoCooldown: 5 + Math.random() * 4,
        panicTimer: 0,
      };
      this.boats.push(boatUnit);

      this.allHumans.push(
        { id: leadPhotographer.id, parts: leadPhotographer, groupLabel: `Boat #${idx + 1}`, boat: boatUnit },
        { id: spotterPhotographer.id, parts: spotterPhotographer, groupLabel: `Boat #${idx + 1}`, boat: boatUnit },
      );
    });
  }

  private findShoreSpot(seedX: number, seedZ: number): THREE.Vector3 {
    const bestX = seedX;
    const bestZ = seedZ;
    const bestY = groundHeightAt(seedX, seedZ);
    if (bestY >= 0.75 && bestY <= 2.6) {
      return new THREE.Vector3(bestX, bestY, bestZ);
    }

    for (let r = 2; r <= 24; r += 2) {
      for (let a = 0; a < 16; a++) {
        const ang = (a / 16) * Math.PI * 2;
        const tx = seedX + Math.cos(ang) * r;
        const tz = seedZ + Math.sin(ang) * r;
        const h = groundHeightAt(tx, tz);
        if (h >= 0.75 && h <= 2.6) {
          return new THREE.Vector3(tx, h, tz);
        }
      }
    }
    return new THREE.Vector3(bestX, Math.max(0.6, bestY), bestZ);
  }

  private buildShorePhoneGroups() {
    const groupSeeds = [
      { name: 'Atoll Beach Crowd', sx: 9, sz: -9, names: ['Maya', 'Liam', 'Zoe'] },
      { name: 'Jungle Cove Visitors', sx: -24, sz: -48, names: ['Kai', 'Elena', 'Noah'] },
      { name: 'Sandbar Watchers', sx: 58, sz: 22, names: ['Sora', 'Devon'] },
    ];

    const shirtPalette = ['#10b981', '#e11d48', '#6366f1', '#eab308', '#14b8a6', '#ec4899'];
    const hatPalette = ['#f8fafc', null, '#38bdf8', '#f59e0b', null, '#94a3b8'];

    groupSeeds.forEach((seed, gIdx) => {
      const center = this.findShoreSpot(seed.sx, seed.sz);
      const humans: ShorePhoneHuman[] = [];

      for (let i = 0; i < seed.names.length; i++) {
        const ang = (i / seed.names.length) * Math.PI * 2 + gIdx * 0.7;
        const ox = center.x + Math.cos(ang) * 1.45;
        const oz = center.z + Math.sin(ang) * 1.45;
        const oy = groundHeightAt(ox, oz);

        const parts = this.buildHuman(
          seed.names[i],
          shirtPalette[(gIdx * 3 + i) % shirtPalette.length],
          hatPalette[(gIdx * 3 + i) % hatPalette.length],
          'phone',
          1.2 + gIdx * 1.8 + i * 2.1,
        );
        const pos = new THREE.Vector3(ox, oy, oz);
        parts.root.position.copy(pos);

        const faceCenterYaw = Math.atan2(center.x - ox, center.z - oz);
        parts.root.rotation.y = faceCenterYaw;
        parts.restParent = this.scene;
        parts.restLocalPos.copy(pos);
        parts.restYaw = faceCenterYaw;
        this.scene.add(parts.root);

        humans.push({
          parts,
          position: pos,
          baseYaw: faceCenterYaw,
        });
      }

      const shoreGroup: ShoreGroup = {
        name: seed.name,
        center,
        humans,
        talkCooldown: 2 + gIdx * 3,
        nextSpeakerIdx: 0,
        panicTimer: 0,
        lastSeenPhotoCount: 0,
      };
      this.shoreGroups.push(shoreGroup);

      for (const h of humans) {
        this.allHumans.push({
          id: h.parts.id,
          parts: h.parts,
          groupLabel: seed.name,
          shoreGroup,
        });
      }
    });
  }

  private findOffshoreApproachRay(beachCenter: THREE.Vector3): {
    offshore: THREE.Vector3;
    landing: THREE.Vector3;
  } {
    let bestDirX = 0;
    let bestDirZ = 1;
    let bestScore = -Infinity;

    for (let a = 0; a < 24; a++) {
      const ang = (a / 24) * Math.PI * 2;
      const dx = Math.sin(ang);
      const dz = Math.cos(ang);
      const hNear = groundHeightAt(beachCenter.x + dx * 10, beachCenter.z + dz * 10);
      const hFar = groundHeightAt(beachCenter.x + dx * 28, beachCenter.z + dz * 28);
      const score = (hFar < -1.5 ? 2 : -10) - hNear - hFar * 0.5;
      if (score > bestScore) {
        bestScore = score;
        bestDirX = dx;
        bestDirZ = dz;
      }
    }

    // Walk outward from beachCenter until hitting shallow shoreline (~ -0.22m)
    let landingDist = 6;
    for (let d = 2; d <= 22; d += 0.75) {
      const h = groundHeightAt(beachCenter.x + bestDirX * d, beachCenter.z + bestDirZ * d);
      if (h <= -0.18) {
        landingDist = d + 1.2;
        break;
      }
    }

    const landing = new THREE.Vector3(
      beachCenter.x + bestDirX * landingDist,
      WATER_LEVEL,
      beachCenter.z + bestDirZ * landingDist,
    );
    const offshore = new THREE.Vector3(
      beachCenter.x + bestDirX * (landingDist + 24),
      WATER_LEVEL,
      beachCenter.z + bestDirZ * (landingDist + 24),
    );
    return { offshore, landing };
  }

  private buildBeachArrivals() {
    const skiffHullMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.42 });
    const skiffTrimMat = new THREE.MeshStandardMaterial({ color: '#0ea5e9', roughness: 0.48 });
    const skiffWoodMat = new THREE.MeshStandardMaterial({ color: '#92400e', roughness: 0.8 });
    const skiffHullGeo = new THREE.BoxGeometry(1.9, 0.55, 4.1);
    const skiffDeckGeo = new THREE.BoxGeometry(1.55, 0.08, 3.3);
    const skiffBandGeo = new THREE.BoxGeometry(1.96, 0.14, 3.9);
    this.disposables.push(
      skiffHullMat,
      skiffTrimMat,
      skiffWoodMat,
      skiffHullGeo,
      skiffDeckGeo,
      skiffBandGeo,
    );

    const arrivalConfigs = [
      { label: 'Atoll Beach Ferry', sx: 9, sz: -9, names: ['Ava', 'Lucas'], initialProgress: 0.35 },
      { label: 'Jungle Cove Shuttle', sx: -24, sz: -48, names: ['Nora', 'Eli'], initialProgress: 0.12 },
      { label: 'Sandbar Landing', sx: 58, sz: 22, names: ['Chloe', 'Owen'], initialProgress: 0.65 },
    ];
    const shirtColors = ['#f43f5e', '#38bdf8', '#22c55e', '#a855f7', '#fb923c', '#14b8a6'];
    const hatColors = ['#fde047', null, '#f8fafc', '#38bdf8', null, '#fb7185'];

    arrivalConfigs.forEach((cfg, idx) => {
      const beachCenter = this.findShoreSpot(cfg.sx, cfg.sz);
      const { offshore, landing } = this.findOffshoreApproachRay(beachCenter);
      const approachYaw = Math.atan2(landing.x - offshore.x, landing.z - offshore.z);

      const boatGroup = new THREE.Group();
      const hull = new THREE.Mesh(skiffHullGeo, skiffHullMat);
      hull.position.y = 0.18;
      hull.castShadow = !this.isSoftwareGl;
      hull.receiveShadow = !this.isSoftwareGl;
      boatGroup.add(hull);

      const band = new THREE.Mesh(skiffBandGeo, skiffTrimMat);
      band.position.y = 0.36;
      boatGroup.add(band);

      const deck = new THREE.Mesh(skiffDeckGeo, skiffWoodMat);
      deck.position.y = 0.45;
      boatGroup.add(deck);

      boatGroup.position.lerpVectors(offshore, landing, cfg.initialProgress);
      boatGroup.rotation.y = approachYaw;
      this.scene.add(boatGroup);

      const passengers: ArrivalPassenger[] = [];
      for (let p = 0; p < cfg.names.length; p++) {
        const parts = this.buildHuman(
          cfg.names[p],
          shirtColors[(idx * 2 + p) % shirtColors.length],
          hatColors[(idx * 2 + p) % hatColors.length],
          'phone',
          0.9 + idx * 1.4 + p * 1.6,
        );
        const deckOffset = new THREE.Vector3(p === 0 ? -0.34 : 0.34, 0.49, p === 0 ? 0.65 : -0.45);
        parts.root.position.copy(deckOffset);
        parts.restParent = boatGroup;
        parts.restLocalPos.copy(deckOffset);
        parts.restYaw = 0;
        boatGroup.add(parts.root);

        // Compute sandy beach destination right behind the shore group
        const sidePerpX = Math.cos(approachYaw) * (p === 0 ? -1.8 : 1.8);
        const sidePerpZ = -Math.sin(approachYaw) * (p === 0 ? -1.8 : 1.8);
        const bx = beachCenter.x + sidePerpX;
        const bz = beachCenter.z + sidePerpZ;
        const by = groundHeightAt(bx, bz);
        const beachSpot = new THREE.Vector3(bx, by, bz);
        const beachYaw = Math.atan2(beachCenter.x - bx, beachCenter.z - bz);

        passengers.push({
          parts,
          deckOffset,
          beachSpot,
          beachYaw,
          onBeach: false,
        });
      }

      const unit: BeachArrivalUnit = {
        label: cfg.label,
        boatGroup,
        offshorePos: offshore,
        landingPos: landing,
        approachYaw,
        phase: 'approaching',
        progress: cfg.initialProgress,
        dwellTimer: 0,
        panicTimer: 0,
        passengers,
      };
      this.arrivalUnits.push(unit);

      for (const pax of passengers) {
        this.allHumans.push({
          id: pax.parts.id,
          parts: pax.parts,
          groupLabel: cfg.label,
          arrivalUnit: unit,
        });
      }
    });
  }

  public findNearestEatableHuman(
    bodyPos: THREE.Vector3,
    handPos: THREE.Vector3,
    maxRange: number,
  ): EatableHumanMatch | null {
    const candidates: { id: number; name: string; pos: THREE.Vector3; dist: number }[] = [];

    for (let i = 0; i < this.allHumans.length; i++) {
      const entry = this.allHumans[i];
      if (!entry.parts.alive || entry.parts.grabbed) continue;
      entry.parts.root.getWorldPosition(this._tmpWorld);
      this._tmpWorld.y += 0.75; // torso/head center
      const d = Math.min(this._tmpWorld.distanceTo(bodyPos), this._tmpWorld.distanceTo(handPos));
      if (d < maxRange) {
        candidates.push({
          id: entry.id,
          name: `${entry.parts.name} (Human)`,
          pos: this._tmpWorld.clone(),
          dist: d,
        });
      }
    }

    let best: EatableHumanMatch | null = null;
    let bestDist = maxRange;

    for (let i = 0; i < candidates.length; i++) {
      const target = candidates[i];
      const tdx = target.pos.x - bodyPos.x;
      const tdz = target.pos.z - bodyPos.z;
      const tLen = Math.hypot(tdx, tdz);

      let blockedByFrontHuman = false;
      for (let j = 0; j < candidates.length; j++) {
        if (i === j) continue;
        const front = candidates[j];
        const fdx = front.pos.x - bodyPos.x;
        const fdz = front.pos.z - bodyPos.z;
        const fLen = Math.hypot(fdx, fdz);
        if (fLen <= 0.1 || fLen + 0.25 >= tLen) continue;

        const dirX = fdx / fLen;
        const dirZ = fdz / fLen;
        const proj = tdx * dirX + tdz * dirZ;
        const perp = Math.hypot(tdx - dirX * proj, tdz - dirZ * proj);

        // Front human blocks the human behind it unless the creature's head/hand moved behind the front human's ear plane
        const handPastFrontEar =
          (handPos.x - front.pos.x) * dirX + (handPos.z - front.pos.z) * dirZ > 0.22;
        if (proj > fLen && perp < 1.15 && !handPastFrontEar) {
          blockedByFrontHuman = true;
          break;
        }
      }

      if (!blockedByFrontHuman && target.dist < bestDist) {
        bestDist = target.dist;
        best = {
          id: target.id,
          name: target.name,
          position: target.pos,
          dist: target.dist,
        };
      }
    }

    return best;
  }

  public beginGrabHuman(
    id: number,
    playerPos: THREE.Vector3,
    onWitnessSighting: (author: string, tag: string, message: string, isPhoto: boolean) => void,
  ): THREE.Vector3 | null {
    const entry = this.allHumans.find((e) => e.id === id);
    if (!entry || !entry.parts.alive || entry.parts.grabbed) return null;

    entry.parts.grabbed = true;
    this.releaseHeldEgg(entry.parts, 4.0);
    const worldPos = new THREE.Vector3();
    entry.parts.root.getWorldPosition(worldPos);
    if (entry.parts.root.parent !== this.scene) {
      this.scene.attach(entry.parts.root);
    }

    const dist = worldPos.distanceTo(playerPos);
    this.speakAsHuman(
      entry.parts,
      'AAAAHHH!! IT GRABBED ME!! HELP!!',
      '#ef4444',
      dist,
      true,
    );
    onWitnessSighting(
      `${entry.parts.name} (${entry.groupLabel})`,
      'Grabbed!',
      'AAAAHHH!! THAT CREATURE SNATCHED ME WITH ITS HEAD-HAND!!',
      false,
    );

    return worldPos;
  }

  public updateGrabbedHuman(id: number, worldPos: THREE.Vector3, pullT: number) {
    const entry = this.allHumans.find((e) => e.id === id);
    if (!entry) return;
    entry.parts.root.position.copy(worldPos);
    entry.parts.root.rotation.z = Math.sin(pullT * Math.PI * 4) * 0.45;
  }

  public finishEatHuman(
    id: number,
    playerPos: THREE.Vector3,
    onWitnessSighting: (author: string, tag: string, message: string, isPhoto: boolean) => void,
  ): { name: string; xp: number; hunger: number; hp: number } | null {
    const entry = this.allHumans.find((e) => e.id === id);
    if (!entry) return null;

    this.releaseHeldEgg(entry.parts, 3.6);
    entry.parts.alive = false;
    entry.parts.grabbed = false;
    entry.parts.screamTimer = 0;
    entry.parts.talkTimer = 0;
    entry.parts.root.visible = false;
    entry.parts.root.rotation.set(0, 0, 0);
    entry.parts.speech.sprite.visible = false;
    entry.parts.respawnTimer = 26;

    // Alert surviving companions!
    if (entry.boat) {
      entry.boat.panicTimer = 6.0;
      const mate =
        entry.boat.leadPhotographer.id === id
          ? entry.boat.spotterPhotographer
          : entry.boat.leadPhotographer;
      if (mate.alive && !mate.grabbed) {
        const line = `NOOO!! IT JUST ATE ${entry.parts.name.toUpperCase()} RIGHT OFF THE BOAT!!`;
        this.speakAsHuman(mate, line, '#ef4444', entry.boat.group.position.distanceTo(playerPos), true);
        onWitnessSighting(`${mate.name} (${entry.groupLabel})`, 'Crew Eaten!', line, false);
      }
    } else if (entry.shoreGroup) {
      entry.shoreGroup.panicTimer = 6.0;
      const witness = entry.shoreGroup.humans.find((h) => h.parts.id !== id && h.parts.alive && !h.parts.grabbed);
      if (witness) {
        const line = `OH NO!! IT JUST SWALLOWED ${entry.parts.name.toUpperCase()}!! RUN!!`;
        this.speakAsHuman(witness.parts, line, '#ef4444', entry.shoreGroup.center.distanceTo(playerPos), true);
        onWitnessSighting(`${witness.parts.name} (${entry.groupLabel})`, 'Witness Panic', line, false);
      }
    } else if (entry.arrivalUnit) {
      entry.arrivalUnit.panicTimer = 6.0;
      const mate = entry.arrivalUnit.passengers.find(
        (p) => p.parts.id !== id && p.parts.alive && !p.parts.grabbed,
      );
      if (mate) {
        const line = `AAAAAHHH!! IT JUST ATE ${entry.parts.name.toUpperCase()} ON THE BEACH!!`;
        this.speakAsHuman(
          mate.parts,
          line,
          '#ef4444',
          entry.arrivalUnit.landingPos.distanceTo(playerPos),
          true,
        );
        onWitnessSighting(`${mate.parts.name} (${entry.groupLabel})`, 'Beach Panic', line, false);
      }
    }

    return {
      name: entry.parts.name,
      xp: 75,
      hunger: 58,
      hp: 18,
    };
  }

  public notifyRoar(playerPos: THREE.Vector3) {
    for (const b of this.boats) {
      const d = b.group.position.distanceTo(playerPos);
      if (d < 38) {
        b.panicTimer = 4.5;
        this.releaseHeldEgg(b.leadPhotographer, 4.2);
        this.releaseHeldEgg(b.spotterPhotographer, 4.2);
        this.speakAsHuman(
          b.leadPhotographer,
          'Whoa! That roar shook the whole hull!',
          '#f97316',
          d,
        );
        this.speakAsHuman(
          b.spotterPhotographer,
          'Keep rolling! Chat is freaking out!',
          '#38bdf8',
          d + 5,
        );
      }
    }
    for (const sg of this.shoreGroups) {
      const d = sg.center.distanceTo(playerPos);
      if (d < 36) {
        sg.panicTimer = 5.0;
        sg.humans.forEach((hum, idx) => {
          this.releaseHeldEgg(hum.parts, 4.5);
          const line =
            idx === 0
              ? 'Did you hear that roar?!'
              : idx === 1
                ? 'That beast from the boat photo is right there!'
                : 'Step back from the waterline!';
          this.speakAsHuman(hum.parts, line, '#fbbf24', d + idx * 4);
        });
      }
    }
    for (const au of this.arrivalUnits) {
      const d = au.boatGroup.position.distanceTo(playerPos);
      if (d < 36) {
        au.panicTimer = 5.0;
        au.passengers.forEach((pax, idx) => {
          if (!pax.parts.alive || pax.parts.grabbed) return;
          this.releaseHeldEgg(pax.parts, 4.5);
          const line =
            idx === 0
              ? 'AAAAAHHH!! WHAT WAS THAT ROAR AT THE BEACH?!'
              : 'Turn the ferry around—something huge is in the cove!!';
          this.speakAsHuman(pax.parts, line, '#ef4444', d + idx * 4, idx === 0);
        });
      }
    }
  }

  private buildBoatPhotoCaption(
    stage: GrowthStage,
    config: CreatureConfig,
    isOnLand: boolean,
    isUnderwater: boolean,
    fishEaten: number,
    panicking: boolean,
  ): string {
    const sexLabel = config.gender === 'female' ? 'Female' : 'Male';
    if (panicking) {
      return `Massive ${stage} roar shook the boat! Uploading live clip!`;
    }
    if (!isUnderwater && !isOnLand) {
      return `${stage} ${sexLabel} breaching beside the hull—photo uploaded!`;
    }
    if (isOnLand) {
      return `Zoom shot uploaded: it's crawling onto the sand on fin-arms!`;
    }
    return `Uploaded surface photo: ${stage} ${sexLabel} with ${fishEaten} catches!`;
  }

  private buildBoatChatter(
    isSpotter: boolean,
    stage: GrowthStage,
    config: CreatureConfig,
    isOnLand: boolean,
    nearBoat: boolean,
    photosTaken: number,
  ): string {
    const sexLabel = config.gender === 'female' ? 'female' : 'male';
    if (nearBoat && !isOnLand) {
      return isSpotter
        ? `It's right next to us! Look at that hand on its head!`
        : `Hold steady—got the ${stage.toLowerCase()} in full frame!`;
    }
    if (isOnLand) {
      return isSpotter
        ? `Look on shore, it's crawling onto the island!`
        : `Zooming in on the beach—everyone online sees this!`;
    }
    if (photosTaken > 0) {
      return isSpotter
        ? `Photo #${photosTaken} just went viral on the ocean feed!`
        : `Keep scanning the reef for that ${stage.toLowerCase()} ${sexLabel}!`;
    }
    return isSpotter
      ? `Eyes on the reef—watch for ripples or fins!`
      : `Camera ready—let's catch a clear surface shot!`;
  }

  private buildShorePhoneTalk(
    speakerIdx: number,
    stage: GrowthStage,
    config: CreatureConfig,
    isOnLand: boolean,
    nearPlayer: boolean,
    photosTaken: number,
    panicking: boolean,
  ): string {
    const sexLabel = config.gender === 'female' ? 'female' : 'male';
    if (panicking) {
      return speakerIdx % 2 === 0
        ? `Whoa! That roar came from the ${stage.toLowerCase()} monster in the photo!`
        : `My phone is blowing up—everyone heard it!`;
    }
    if (nearPlayer && isOnLand) {
      return speakerIdx % 2 === 0
        ? `Wait—that ${stage.toLowerCase()} ${sexLabel} from the boat photo is on our beach!`
        : `Look at the 5-fingered hand on its head—it's real!`;
    }
    if (nearPlayer) {
      return speakerIdx % 2 === 0
        ? `Look in the shallows! That's the creature from my phone!`
        : `Get a closer look—those pectoral fin-arms are huge!`;
    }
    if (photosTaken > 0) {
      const lines = [
        `Check my phone! Boat Crew uploaded photo #${photosTaken} of the ${stage.toLowerCase()} ${sexLabel}!`,
        `Look at that head-hand in the boat photo—have you ever seen anything like it?`,
        `Everyone online is talking about the amphibious beast cruising the reefs!`,
      ];
      return lines[(photosTaken + speakerIdx) % lines.length];
    }
    const idleLines = [
      `Checking Ocean Feed—waiting for the boats to upload a photo.`,
      `Someone on the reef boat said they spotted fins near the island!`,
      `Keep refreshing the feed—they're tracking a weird creature out there.`,
    ];
    return idleLines[speakerIdx % idleLines.length];
  }

  private buildRandomSightReaction(
    stage: GrowthStage,
    config: CreatureConfig,
    isOnLand: boolean,
    isBoat: boolean,
  ): { line: string; isScream: boolean; tag: string; accent: string } {
    const sexLabel = config.gender === 'female' ? 'female' : 'male';
    const roll = Math.random();

    if (roll < 0.34) {
      const screamPool = isOnLand
        ? [
            `AAAAAHHH!! IT'S CRAWLING RIGHT ONTO THE BEACH!!`,
            `AAAA!! RUN!! THAT ${stage.toUpperCase()} MONSTER IS ON LAND!!`,
            `AAAAAHHH!! IT HAS A FIVE-FINGERED HAND ON ITS HEAD!!`,
            `GET BACK!! AAAAAHHH!!`,
          ]
        : [
            `AAAAAHHH!! IT'S RIGHT THERE IN THE WATER!!`,
            `AAAA!! LOOK OUT!! THAT ${stage.toUpperCase()} BEAST IS HUGE!!`,
            `OH NO!! AAAAAHHH!! LOOK AT THE CLAWED HAND ON ITS HEAD!!`,
            isBoat
              ? `AAAAAHHH!! MAYDAY!! IT'S CIRCLING OUR BOAT!!`
              : `STEP BACK FROM THE SHORE!! AAAAAHHH!!`,
          ];
      return {
        line: screamPool[Math.floor(Math.random() * screamPool.length)],
        isScream: true,
        tag: 'Screaming',
        accent: '#ef4444',
      };
    }

    if (roll < 0.64) {
      const mythPool = [
        `No way... I literally thought that creature was just a myth!`,
        `Wait—I thought the fin-hand sea monster was an old island myth!!`,
        `TIL that reef beast isn't a myth—it's swimming right in front of us!`,
        `The old fishermen weren't lying?! I thought this thing was a myth!`,
        `My grandpa told stories about this ${sexLabel} beast—I thought it was a myth!`,
        `Hold on... everyone said the head-hand monster was a myth!!`,
      ];
      return {
        line: mythPool[Math.floor(Math.random() * mythPool.length)],
        isScream: false,
        tag: 'Thought It Was a Myth',
        accent: '#c084fc',
      };
    }

    const wildPool = [
      `Wait—did you see that 5-fingered crown hand twitching?!`,
      isOnLand
        ? `Bro it's actually walking up the sand on giant fin-arms!!`
        : `Look at those veined fin-arms slicing through the reef!!`,
      `I don't care what anyone says—that ${stage.toLowerCase()} ${sexLabel} is terrifying!`,
      `Is it staring straight at us right now?!`,
      `Someone record this—nobody is gonna believe what we're seeing!`,
      `Look at the jagged jaws on that thing!! Nobody's swimming today!`,
      `Wait, is that the creature from the boat feed?! It's right here!!`,
    ];
    return {
      line: wildPool[Math.floor(Math.random() * wildPool.length)],
      isScream: false,
      tag: 'Spotted Creature',
      accent: '#fbbf24',
    };
  }

  private animateHumanSpeechMouth(parts: HumanMeshParts, dt: number, elapsed: number) {
    if (parts.screamTimer > 0) {
      parts.screamTimer = Math.max(0, parts.screamTimer - dt);
    }
    if (parts.talkTimer > 0) {
      parts.talkTimer = Math.max(0, parts.talkTimer - dt);
      const isScreaming = parts.screamTimer > 0;
      const mouthFreq = isScreaming ? 20 : 15;
      const pulse = Math.abs(Math.sin(elapsed * mouthFreq + parts.voiceSeed));
      // Morph from horizontal black line (1.0, 0.14) into round black circle (0.72, 0.72) or wide scream circle (0.95, 0.98)
      const circleX = isScreaming ? 0.85 + pulse * 0.16 : 0.65 + pulse * 0.12;
      const circleY = isScreaming ? 0.78 + pulse * 0.25 : 0.24 + pulse * 0.56;
      parts.mouthMesh.scale.set(circleX, circleY, 0.44);
      if (parts.talkTimer <= 0) {
        parts.speech.sprite.visible = false;
        parts.mouthMesh.scale.set(1.0, 0.14, 0.42);
      }
    } else {
      parts.mouthMesh.scale.set(1.0, 0.14, 0.42);
    }
  }

  private releaseHeldEgg(parts: HumanMeshParts, impulseSpeed = 2.6) {
    if (parts.holdingEggId === null) return;
    const heldId = parts.holdingEggId;
    parts.holdingEggId = null;
    parts.eggStudyTimer = 0;
    parts.eggStudyCooldown = 6.0;

    const egg = this.activeEggsRef.find((e) => e.state.id === heldId);
    if (!egg) return;
    if (egg.grabbedByHumanId === parts.id) {
      egg.grabbedByHumanId = null;
    }
    if (!egg.state.hatched) {
      egg.progressRing.visible = true;
      parts.root.getWorldDirection(this._tmpDir);
      const horizLen = Math.hypot(this._tmpDir.x, this._tmpDir.z) || 1;
      const spread = (Math.random() - 0.5) * 1.4;
      egg.velocity.set(
        (this._tmpDir.x / horizLen) * impulseSpeed + spread,
        2.3,
        (this._tmpDir.z / horizLen) * impulseSpeed - spread,
      );
    }
  }

  private handleHumanEggStudy(
    parts: HumanMeshParts,
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    groupLabel: string,
    canWalkToEggs: boolean,
    onOnlineSighting: (author: string, tag: string, message: string, isPhoto: boolean) => void,
  ): { isWalking: boolean; isHolding: boolean } {
    if (parts.eggStudyCooldown > 0) {
      parts.eggStudyCooldown = Math.max(0, parts.eggStudyCooldown - dt);
    }

    if (parts.screamTimer > 0) {
      this.releaseHeldEgg(parts, 4.2);
      return { isWalking: false, isHolding: false };
    }

    parts.root.getWorldPosition(this._tmpWorld);
    const distToPlayer = this._tmpWorld.distanceTo(playerPos);

    // 1. Currently holding and studying an egg in hands!
    if (parts.holdingEggId !== null) {
      const egg = this.activeEggsRef.find((e) => e.state.id === parts.holdingEggId);
      if (!egg || egg.state.hatched) {
        if (egg?.state.hatched) {
          const hatchLine = 'AAAAAHHH!! THE EGG JUST HATCHED IN MY HANDS!!';
          this.speakAsHuman(parts, hatchLine, '#ef4444', distToPlayer, true);
          onOnlineSighting(`${parts.name} (${groupLabel})`, 'Egg Hatched!', hatchLine, false);
        }
        parts.holdingEggId = null;
        parts.eggStudyTimer = 0;
        parts.eggStudyCooldown = 6.0;
        return { isWalking: false, isHolding: false };
      }

      egg.grabbedByHumanId = parts.id;
      egg.progressRing.visible = false;

      parts.root.getWorldDirection(this._tmpDir);
      const horiz = Math.hypot(this._tmpDir.x, this._tmpDir.z) || 1;
      const fx = this._tmpDir.x / horiz;
      const fz = this._tmpDir.z / horiz;

      egg.group.position.set(
        this._tmpWorld.x + fx * 0.46,
        this._tmpWorld.y + 0.72,
        this._tmpWorld.z + fz * 0.46,
      );
      egg.eggMesh.scale.setScalar(1);
      egg.eggMesh.rotation.y += dt * 1.8;
      egg.eggMesh.rotation.x = Math.sin(elapsed * 2.6 + parts.voiceSeed) * 0.28;

      parts.headGroup.rotation.x = THREE.MathUtils.lerp(parts.headGroup.rotation.x, 0.34, 0.16);
      parts.leftArm.rotation.x = -1.24 + Math.sin(elapsed * 2.5 + parts.voiceSeed) * 0.06;
      parts.rightArm.rotation.x = -1.24 + Math.cos(elapsed * 2.5 + parts.voiceSeed) * 0.06;
      parts.leftArm.rotation.z = -0.18;
      parts.rightArm.rotation.z = 0.18;

      parts.eggStudyTimer -= dt;
      if (parts.talkTimer <= 0 && parts.personalTalkCooldown <= 0) {
        parts.personalTalkCooldown = 5.5 + Math.random() * 3.5;
        const studyLines = [
          'Something is pulsing inside this egg shell—incredible!',
          'Look at the bioluminescent membrane on this creature egg!',
          'Measuring egg temperature—the embryo heartbeat is super fast!',
          'Everyone look! I caught one of the monster eggs to study!',
        ];
        const line = studyLines[Math.floor(Math.random() * studyLines.length)];
        this.speakAsHuman(parts, line, '#38bdf8', distToPlayer);
      }

      if (parts.eggStudyTimer <= 0) {
        this.releaseHeldEgg(parts, 2.4);
        this.speakAsHuman(
          parts,
          'Setting this egg down—careful, it rolls super fast!',
          '#38bdf8',
          distToPlayer,
        );
        return { isWalking: false, isHolding: false };
      }

      return { isWalking: false, isHolding: true };
    }

    // 2. Bump loose eggs out of the way when close, or walk toward & grab a nearby egg to study
    if (this.activeEggsRef.length === 0 || parts.eggStudyCooldown > 0) {
      return { isWalking: false, isHolding: false };
    }

    const searchRadius = canWalkToEggs ? 14.0 : 2.3;
    let nearestEgg: EggEntity | null = null;
    let nearestDist = searchRadius;

    for (let eIdx = 0; eIdx < this.activeEggsRef.length; eIdx++) {
      const egg = this.activeEggsRef[eIdx];
      if (egg.state.hatched || egg.grabbedByHumanId !== null || egg.spawnAge < 0.42) continue;
      const dx = egg.group.position.x - this._tmpWorld.x;
      const dz = egg.group.position.z - this._tmpWorld.z;
      const dy = Math.abs(egg.group.position.y - this._tmpWorld.y);
      if (dy > 2.2) continue;
      const dist = Math.hypot(dx, dz);

      if (canWalkToEggs) {
        const eggGround = groundHeightAt(egg.group.position.x, egg.group.position.z);
        if (eggGround < WATER_LEVEL - 0.18) continue;
      }

      if (dist < 0.85 && (parts.holdingEggId !== null || parts.eggStudyCooldown > 0)) {
        const pushX = dx / Math.max(0.15, dist);
        const pushZ = dz / Math.max(0.15, dist);
        egg.velocity.x += pushX * 5.2;
        egg.velocity.z += pushZ * 5.2;
        egg.velocity.y = Math.max(egg.velocity.y, 1.8);
      }

      if (dist < nearestDist) {
        nearestDist = dist;
        nearestEgg = egg;
      }
    }

    if (!nearestEgg) {
      return { isWalking: false, isHolding: false };
    }

    if (nearestDist <= 1.25) {
      nearestEgg.grabbedByHumanId = parts.id;
      nearestEgg.velocity.set(0, 0, 0);
      nearestEgg.progressRing.visible = false;
      parts.holdingEggId = nearestEgg.state.id;
      parts.eggStudyTimer = 11.5 + Math.random() * 4;
      parts.personalTalkCooldown = 5.0;

      const grabLines = [
        'Grabbed a glowing egg—studying the shell up close!',
        'Wait, I caught an egg! Look at that glowing nucleus inside!',
        'Snagged a creature egg on the beach—running field scan!',
      ];
      const line = grabLines[Math.floor(Math.random() * grabLines.length)];
      this.speakAsHuman(parts, line, '#38bdf8', distToPlayer);
      onOnlineSighting(`${parts.name} (${groupLabel})`, 'Studying Egg', line, false);
      return { isWalking: false, isHolding: true };
    }

    if (canWalkToEggs) {
      const dx = nearestEgg.group.position.x - this._tmpWorld.x;
      const dz = nearestEgg.group.position.z - this._tmpWorld.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.01) {
        const step = Math.min(d - 0.95, dt * 2.45);
        if (step > 0) {
          parts.root.position.x += (dx / d) * step;
          parts.root.position.z += (dz / d) * step;
          parts.root.position.y = groundHeightAt(parts.root.position.x, parts.root.position.z);
        }
        parts.root.rotation.y = Math.atan2(dx, dz);
        return { isWalking: true, isHolding: false };
      }
    }

    return { isWalking: false, isHolding: false };
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    stage: GrowthStage,
    config: CreatureConfig,
    isOnLand: boolean,
    isUnderwater: boolean,
    fishEaten: number,
    photosTaken: number,
    onOnlineSighting: (author: string, tag: string, message: string, isPhoto: boolean) => void,
    eggs: EggEntity[] = [],
  ) {
      this.activeEggsRef = eggs;
      // 0. Handle respawn timers for eaten humans
      for (let k = 0; k < this.allHumans.length; k++) {
        const entry = this.allHumans[k];
        if (!entry.parts.alive) {
          entry.parts.respawnTimer -= dt;
          if (entry.parts.respawnTimer <= 0) {
            entry.parts.alive = true;
            entry.parts.grabbed = false;
            entry.parts.wasSpottingPlayer = false;
            entry.parts.screamTimer = 0;
            entry.parts.talkTimer = 0;
            entry.parts.holdingEggId = null;
            entry.parts.eggStudyTimer = 0;
            entry.parts.eggStudyCooldown = 0;
            if (entry.parts.root.parent !== entry.parts.restParent) {
              entry.parts.restParent.add(entry.parts.root);
            }
            entry.parts.root.position.copy(entry.parts.restLocalPos);
            entry.parts.root.rotation.set(0, entry.parts.restYaw, 0);
            entry.parts.root.visible = true;
          }
        }
      }

      // 1. Update Wildlife Photographer Boats & Talking Boat Crew Humans
      for (let i = 0; i < this.boats.length; i++) {
        const b = this.boats[i];
        if (b.panicTimer > 0) b.panicTimer = Math.max(0, b.panicTimer - dt);
        if (b.photoCooldown > 0) b.photoCooldown = Math.max(0, b.photoCooldown - dt);

        const speedMult = b.panicTimer > 0 ? 1.8 : 1.0;
        b.phase += b.orbitSpeed * speedMult * dt;

        const nx = b.pathCenter.x + Math.cos(b.phase) * b.orbitRadiusX;
        const nz = b.pathCenter.z + Math.sin(b.phase) * b.orbitRadiusZ;

        const ground = groundHeightAt(nx, nz);
        const bobY = WATER_LEVEL + Math.sin(elapsed * 1.9 + i * 2.1) * 0.12;
        if (ground < -1.1) {
          const dx = nx - b.group.position.x;
          const dz = nz - b.group.position.z;
          if (Math.hypot(dx, dz) > 0.001) {
            const targetYaw = Math.atan2(dx, dz);
            let diff = targetYaw - b.group.rotation.y;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            b.group.rotation.y += diff * Math.min(1, dt * 3);
          }
          b.group.position.set(nx, bobY, nz);
        } else {
          b.group.position.y = bobY;
        }

        b.group.rotation.z = Math.sin(elapsed * 1.6 + i) * 0.04;
        b.group.rotation.x = Math.cos(elapsed * 1.4 + i) * 0.03;

        const distToBoat = b.group.position.distanceTo(playerPos);
        const aimWorldYaw = Math.atan2(
          playerPos.x - b.group.position.x,
          playerPos.z - b.group.position.z,
        );
        let relAim = aimWorldYaw - b.group.rotation.y;
        while (relAim > Math.PI) relAim -= Math.PI * 2;
        while (relAim < -Math.PI) relAim += Math.PI * 2;
        const clampedAim = THREE.MathUtils.clamp(relAim, -1.5, 1.5);

        if (b.leadPhotographer.alive && !b.leadPhotographer.grabbed) {
          b.leadPhotographer.root.rotation.y = THREE.MathUtils.lerp(
            b.leadPhotographer.root.rotation.y,
            clampedAim,
            0.12,
          );
        }
        if (b.spotterPhotographer.alive && !b.spotterPhotographer.grabbed) {
          b.spotterPhotographer.root.rotation.y = THREE.MathUtils.lerp(
            b.spotterPhotographer.root.rotation.y,
            clampedAim,
            0.1,
          );
        }

        // Ambient talking & immediate random sight reactions for both humans aboard every boat
        const playerVisibleFromBoat = !isUnderwater || playerPos.y > -3.2;
        const nearBoat = distToBoat < 30 && playerVisibleFromBoat;
        const crew: [HumanMeshParts, boolean][] = [
          [b.leadPhotographer, false],
          [b.spotterPhotographer, true],
        ];
        for (const [member, isSpotter] of crew) {
          if (!member.alive || member.grabbed) continue;
          this.animateHumanSpeechMouth(member, dt, elapsed);

          const eggState = this.handleHumanEggStudy(
            member,
            dt,
            elapsed,
            playerPos,
            `Boat #${i + 1}`,
            false,
            onOnlineSighting,
          );

          if (!eggState.isHolding) {
            if (member.screamTimer > 0) {
              member.leftArm.rotation.x = -2.55 + Math.sin(elapsed * 16 + member.voiceSeed) * 0.35;
              member.rightArm.rotation.x = -2.55 + Math.cos(elapsed * 16 + member.voiceSeed) * 0.35;
            } else {
              member.leftArm.rotation.x = -1.25;
              member.rightArm.rotation.x = -1.25;
            }
          }

          const justSpotted = nearBoat && !member.wasSpottingPlayer;
          member.wasSpottingPlayer = nearBoat;

          member.personalTalkCooldown -= dt;
          if (justSpotted || (member.personalTalkCooldown <= 0 && member.talkTimer <= 0)) {
            member.personalTalkCooldown = nearBoat ? 6.0 + Math.random() * 4 : 9 + Math.random() * 6;
            if (nearBoat && (justSpotted || Math.random() < 0.72)) {
              const reaction = this.buildRandomSightReaction(stage, config, isOnLand, true);
              this.speakAsHuman(member, reaction.line, reaction.accent, distToBoat, reaction.isScream);
              if (justSpotted || reaction.isScream) {
                onOnlineSighting(`${member.name} (Boat #${i + 1})`, reaction.tag, reaction.line, false);
              }
            } else {
              const line = this.buildBoatChatter(isSpotter, stage, config, isOnLand, nearBoat, photosTaken);
              this.speakAsHuman(
                member,
                line,
                isSpotter ? '#38bdf8' : '#fb923c',
                distToBoat,
              );
            }
          }
        }

        if (b.flashTimer > 0) {
          b.flashTimer = Math.max(0, b.flashTimer - dt);
          const opacity = (b.flashTimer / 0.22) * 0.95;
          const scale = 1 + (1 - b.flashTimer / 0.22) * 2.2;
          if (b.leadPhotographer.flashMesh) {
            (b.leadPhotographer.flashMesh.material as THREE.MeshBasicMaterial).opacity = opacity;
            b.leadPhotographer.flashMesh.scale.setScalar(scale);
          }
          if (b.spotterPhotographer.flashMesh) {
            (b.spotterPhotographer.flashMesh.material as THREE.MeshBasicMaterial).opacity = opacity * 0.7;
            b.spotterPhotographer.flashMesh.scale.setScalar(scale);
          }
        } else {
          if (b.leadPhotographer.flashMesh) {
            (b.leadPhotographer.flashMesh.material as THREE.MeshBasicMaterial).opacity = 0;
          }
          if (b.spotterPhotographer.flashMesh) {
            (b.spotterPhotographer.flashMesh.material as THREE.MeshBasicMaterial).opacity = 0;
          }
        }

        const activeShooter =
          b.leadPhotographer.alive && !b.leadPhotographer.grabbed
            ? b.leadPhotographer
            : b.spotterPhotographer.alive && !b.spotterPhotographer.grabbed
              ? b.spotterPhotographer
              : null;

        if (activeShooter && b.photoCooldown <= 0 && distToBoat < 54 && playerVisibleFromBoat) {
          b.photoCooldown = 9 + Math.random() * 6;
          b.flashTimer = 0.22;
          soundEngine.playCameraShutter();
          soundEngine.playOnlinePost();
          const msg = this.buildBoatPhotoCaption(
            stage,
            config,
            isOnLand,
            isUnderwater,
            fishEaten,
            b.panicTimer > 0,
          );
          this.speakAsHuman(activeShooter, msg, '#fb923c', distToBoat);
          onOnlineSighting(`${activeShooter.name} (Boat #${i + 1})`, 'Photo Uploaded', msg, true);
        }
      }

      // 2. Update All Land Humans Checking Phones & Talking About the Creature
      for (let g = 0; g < this.shoreGroups.length; g++) {
        const sg = this.shoreGroups[g];
        if (sg.panicTimer > 0) sg.panicTimer = Math.max(0, sg.panicTimer - dt);
        if (sg.talkCooldown > 0) sg.talkCooldown = Math.max(0, sg.talkCooldown - dt);

        const distToCreature = sg.center.distanceTo(playerPos);
        const canSeePlayer = distToCreature < 26 && (!isUnderwater || playerPos.y > -2.5);

        for (let h = 0; h < sg.humans.length; h++) {
          const hum = sg.humans[h];
          if (!hum.parts.alive || hum.parts.grabbed) continue;
          this.animateHumanSpeechMouth(hum.parts, dt, elapsed);

          const eggState = this.handleHumanEggStudy(
            hum.parts,
            dt,
            elapsed,
            playerPos,
            sg.name,
            true,
            onOnlineSighting,
          );

          let walkingBack = false;
          if (!eggState.isHolding && !eggState.isWalking) {
            const backDx = hum.position.x - hum.parts.root.position.x;
            const backDz = hum.position.z - hum.parts.root.position.z;
            const backDist = Math.hypot(backDx, backDz);
            if (backDist > 0.25) {
              walkingBack = true;
              const step = Math.min(backDist, dt * 2.1);
              hum.parts.root.position.x += (backDx / backDist) * step;
              hum.parts.root.position.z += (backDz / backDist) * step;
              hum.parts.root.position.y = groundHeightAt(
                hum.parts.root.position.x,
                hum.parts.root.position.z,
              );
              hum.parts.root.rotation.y = Math.atan2(backDx, backDz);
            }
          }

          const isWalking = eggState.isWalking || walkingBack;

          if (!eggState.isHolding && !isWalking) {
            // Look down at phone, then look up at companion or nearby creature
            const checkCycle = Math.sin(elapsed * 1.4 + g * 2.1 + h * 1.7);
            const lookDown = canSeePlayer || sg.panicTimer > 0 ? 0.02 : checkCycle > -0.2 ? 0.38 : 0.05;
            hum.parts.headGroup.rotation.x = THREE.MathUtils.lerp(
              hum.parts.headGroup.rotation.x,
              lookDown,
              0.1,
            );

            if (canSeePlayer) {
              const targetYaw = Math.atan2(
                playerPos.x - hum.parts.root.position.x,
                playerPos.z - hum.parts.root.position.z,
              );
              let diff = targetYaw - hum.parts.root.rotation.y;
              while (diff > Math.PI) diff -= Math.PI * 2;
              while (diff < -Math.PI) diff += Math.PI * 2;
              hum.parts.root.rotation.y += diff * Math.min(1, dt * 4.5);
            } else {
              const talkSway = Math.sin(elapsed * 1.1 + h * 2.3) * 0.25;
              hum.parts.root.rotation.y = THREE.MathUtils.lerp(
                hum.parts.root.rotation.y,
                hum.baseYaw + talkSway,
                0.08,
              );
            }
          }

          // Leg stride vs stationary + Scream arms vs studying/phone gestures
          if (isWalking) {
            const stride = Math.sin(elapsed * 8.5 + h * 1.6) * 0.56;
            hum.parts.leftLeg.rotation.x = stride;
            hum.parts.rightLeg.rotation.x = -stride;
            hum.parts.leftArm.rotation.x = -0.85 - stride * 0.35;
            hum.parts.rightArm.rotation.x = -0.95 + stride * 0.35;
          } else {
            hum.parts.leftLeg.rotation.x = THREE.MathUtils.lerp(hum.parts.leftLeg.rotation.x, 0, 0.2);
            hum.parts.rightLeg.rotation.x = THREE.MathUtils.lerp(hum.parts.rightLeg.rotation.x, 0, 0.2);
            if (!eggState.isHolding) {
              if (hum.parts.screamTimer > 0) {
                hum.parts.rightArm.rotation.x = -2.6 + Math.sin(elapsed * 17 + h) * 0.35;
                hum.parts.leftArm.rotation.x = -2.6 + Math.cos(elapsed * 17 + h) * 0.35;
                hum.parts.rightArm.rotation.z = 0.42;
                hum.parts.leftArm.rotation.z = -0.42;
              } else {
                const talkingBoost = hum.parts.talkTimer > 0 ? 0.22 : 0.08;
                hum.parts.rightArm.rotation.x =
                  -1.05 + Math.sin(elapsed * (sg.panicTimer > 0 ? 12 : 6) + h) * talkingBoost;
                hum.parts.leftArm.rotation.x =
                  -0.95 + Math.cos(elapsed * 3.2 + h) * talkingBoost;
                hum.parts.rightArm.rotation.z = 0.24;
                hum.parts.leftArm.rotation.z = -0.26;
              }
            }
          }

          const justSpotted = canSeePlayer && !hum.parts.wasSpottingPlayer;
          hum.parts.wasSpottingPlayer = canSeePlayer;

          // Every single shore human talks & reacts randomly when seeing the player!
          hum.parts.personalTalkCooldown -= dt;
          if (justSpotted || (hum.parts.personalTalkCooldown <= 0 && hum.parts.talkTimer <= 0)) {
            hum.parts.personalTalkCooldown = canSeePlayer ? 5.2 + Math.random() * 3.5 : 8 + Math.random() * 5;
            if (canSeePlayer && (justSpotted || Math.random() < 0.78)) {
              const reaction = this.buildRandomSightReaction(stage, config, isOnLand, false);
              this.speakAsHuman(
                hum.parts,
                reaction.line,
                reaction.accent,
                distToCreature,
                reaction.isScream,
              );
              if (justSpotted || reaction.isScream) {
                onOnlineSighting(`${hum.parts.name} (${sg.name})`, reaction.tag, reaction.line, false);
              }
            } else {
              const line = this.buildShorePhoneTalk(
                h,
                stage,
                config,
                isOnLand,
                canSeePlayer,
                photosTaken,
                sg.panicTimer > 0,
              );
              this.speakAsHuman(hum.parts, line, '#fbbf24', distToCreature);
            }
          }
        }

        // Highlight group conversations in the HUD feed as well
        const livingHumans = sg.humans.filter((h) => h.parts.alive && !h.parts.grabbed);
        const newPhotoUploaded = photosTaken > sg.lastSeenPhotoCount;
        const shouldPostToFeed =
          livingHumans.length > 0 &&
          ((newPhotoUploaded && sg.talkCooldown <= 5) ||
            (sg.talkCooldown <= 0 && (canSeePlayer || photosTaken > 0 || distToCreature < 42)));

        if (shouldPostToFeed) {
          sg.lastSeenPhotoCount = photosTaken;
          sg.talkCooldown = canSeePlayer ? 7.5 : 13 + Math.random() * 5;
          const speakerIdx = sg.nextSpeakerIdx % livingHumans.length;
          sg.nextSpeakerIdx++;
          const speaker = livingHumans[speakerIdx];

          if (canSeePlayer && Math.random() < 0.68) {
            const reaction = this.buildRandomSightReaction(stage, config, isOnLand, false);
            this.speakAsHuman(
              speaker.parts,
              reaction.line,
              reaction.accent,
              distToCreature,
              reaction.isScream,
            );
            onOnlineSighting(`${speaker.parts.name} (${sg.name})`, reaction.tag, reaction.line, false);
          } else {
            const msg = this.buildShorePhoneTalk(
              speakerIdx,
              stage,
              config,
              isOnLand,
              canSeePlayer,
              photosTaken,
              sg.panicTimer > 0,
            );
            this.speakAsHuman(speaker.parts, msg, '#fbbf24', distToCreature);
            soundEngine.playOnlinePost();
            onOnlineSighting(`${speaker.parts.name} (${sg.name})`, 'Talking · Phone', msg, false);
          }
        }
      }
      // 3. Update Beach Arrival Ferries & Arriving Humans Walking onto the Beach
      for (let a = 0; a < this.arrivalUnits.length; a++) {
        const au = this.arrivalUnits[a];
        if (au.panicTimer > 0) au.panicTimer = Math.max(0, au.panicTimer - dt);

        if (au.phase === 'approaching') {
          au.progress = Math.min(1, au.progress + dt * 0.085);
          au.boatGroup.position.lerpVectors(au.offshorePos, au.landingPos, au.progress);
          au.boatGroup.position.y = WATER_LEVEL + Math.sin(elapsed * 2.1 + a) * 0.08;
          au.boatGroup.rotation.y = au.approachYaw;

          if (au.progress >= 1) {
            au.phase = 'on_beach';
            au.dwellTimer = 24;
            // Disembark living passengers onto the sandy shoreline
            for (const pax of au.passengers) {
              if (!pax.parts.alive || pax.parts.grabbed) continue;
              pax.onBeach = true;
              if (pax.parts.root.parent !== this.scene) {
                this.scene.attach(pax.parts.root);
              }
              pax.parts.restParent = this.scene;
              pax.parts.restLocalPos.copy(pax.beachSpot);
              pax.parts.restYaw = pax.beachYaw;
            }
          }
        } else if (au.phase === 'on_beach') {
          au.boatGroup.position.copy(au.landingPos);
          au.boatGroup.position.y = WATER_LEVEL + Math.sin(elapsed * 1.8 + a) * 0.06;
          au.dwellTimer -= dt;
          if (au.dwellTimer <= 0) {
            au.phase = 'returning';
            au.progress = 1;
            for (const pax of au.passengers) {
              this.releaseHeldEgg(pax.parts, 2.0);
              pax.onBeach = false;
              if (pax.parts.alive && !pax.parts.grabbed) {
                if (pax.parts.root.parent !== au.boatGroup) {
                  au.boatGroup.add(pax.parts.root);
                }
                pax.parts.root.position.copy(pax.deckOffset);
                pax.parts.root.rotation.set(0, 0, 0);
                pax.parts.leftLeg.rotation.x = 0;
                pax.parts.rightLeg.rotation.x = 0;
              }
              pax.parts.restParent = au.boatGroup;
              pax.parts.restLocalPos.copy(pax.deckOffset);
              pax.parts.restYaw = 0;
            }
          }
        } else {
          // Returning offshore to pick up the next beach arrival wave
          au.progress = Math.max(0, au.progress - dt * 0.11);
          au.boatGroup.position.lerpVectors(au.offshorePos, au.landingPos, au.progress);
          au.boatGroup.position.y = WATER_LEVEL + Math.sin(elapsed * 2.2 + a) * 0.08;
          au.boatGroup.rotation.y = au.approachYaw + Math.PI;
          if (au.progress <= 0) {
            au.phase = 'approaching';
          }
        }

        // Animate arriving passengers (walking onto sand, studying eggs, talking, reacting)
        for (let p = 0; p < au.passengers.length; p++) {
          const pax = au.passengers[p];
          if (!pax.parts.alive || pax.parts.grabbed) continue;
          this.animateHumanSpeechMouth(pax.parts, dt, elapsed);

          const eggState = this.handleHumanEggStudy(
            pax.parts,
            dt,
            elapsed,
            playerPos,
            au.label,
            pax.onBeach && au.phase === 'on_beach',
            onOnlineSighting,
          );

          let isWalking = eggState.isWalking;
          if (!eggState.isHolding && !eggState.isWalking && pax.onBeach && au.phase === 'on_beach') {
            const dx = pax.beachSpot.x - pax.parts.root.position.x;
            const dz = pax.beachSpot.z - pax.parts.root.position.z;
            const distToSpot = Math.hypot(dx, dz);
            if (distToSpot > 0.25) {
              isWalking = true;
              const step = Math.min(distToSpot, dt * 2.6);
              pax.parts.root.position.x += (dx / distToSpot) * step;
              pax.parts.root.position.z += (dz / distToSpot) * step;
              pax.parts.root.position.y = groundHeightAt(
                pax.parts.root.position.x,
                pax.parts.root.position.z,
              );
              const walkYaw = Math.atan2(dx, dz);
              pax.parts.root.rotation.y = walkYaw;
            } else {
              pax.parts.root.position.y = pax.beachSpot.y;
            }
          }

          pax.parts.root.getWorldPosition(this._tmpWorld);
          const distToPlayer = this._tmpWorld.distanceTo(playerPos);
          const canSeePlayer = distToPlayer < 26 && (!isUnderwater || playerPos.y > -2.6);

          if (!isWalking && !eggState.isHolding) {
            if (canSeePlayer) {
              const aimYaw = Math.atan2(
                playerPos.x - this._tmpWorld.x,
                playerPos.z - this._tmpWorld.z,
              );
              if (pax.onBeach) {
                pax.parts.root.rotation.y = aimYaw;
              } else {
                let relAim = aimYaw - au.boatGroup.rotation.y;
                while (relAim > Math.PI) relAim -= Math.PI * 2;
                while (relAim < -Math.PI) relAim += Math.PI * 2;
                pax.parts.root.rotation.y = THREE.MathUtils.clamp(relAim, -1.5, 1.5);
              }
            } else if (pax.onBeach) {
              pax.parts.root.rotation.y = THREE.MathUtils.lerp(
                pax.parts.root.rotation.y,
                pax.beachYaw + Math.sin(elapsed * 1.2 + p * 2) * 0.22,
                0.08,
              );
            }
          }

          // Leg walk cycle + arm gestures
          if (isWalking) {
            const stride = Math.sin(elapsed * 8.5 + p * 1.4) * 0.58;
            pax.parts.leftLeg.rotation.x = stride;
            pax.parts.rightLeg.rotation.x = -stride;
            pax.parts.leftArm.rotation.x = -0.85 - stride * 0.35;
            pax.parts.rightArm.rotation.x = -0.95 + stride * 0.35;
          } else {
            pax.parts.leftLeg.rotation.x = THREE.MathUtils.lerp(pax.parts.leftLeg.rotation.x, 0, 0.2);
            pax.parts.rightLeg.rotation.x = THREE.MathUtils.lerp(pax.parts.rightLeg.rotation.x, 0, 0.2);
            if (!eggState.isHolding) {
              if (pax.parts.screamTimer > 0) {
                pax.parts.leftArm.rotation.x = -2.6 + Math.cos(elapsed * 17 + p) * 0.35;
                pax.parts.rightArm.rotation.x = -2.6 + Math.sin(elapsed * 17 + p) * 0.35;
              } else {
                pax.parts.leftArm.rotation.x = -0.95 + Math.cos(elapsed * 3.2 + p) * 0.14;
                pax.parts.rightArm.rotation.x = -1.05 + Math.sin(elapsed * 5.2 + p) * 0.14;
              }
            }
          }

          const justSpotted = canSeePlayer && !pax.parts.wasSpottingPlayer;
          pax.parts.wasSpottingPlayer = canSeePlayer;

          pax.parts.personalTalkCooldown -= dt;
          if (justSpotted || (pax.parts.personalTalkCooldown <= 0 && pax.parts.talkTimer <= 0)) {
            pax.parts.personalTalkCooldown = canSeePlayer ? 5.5 + Math.random() * 3.5 : 8.5 + Math.random() * 5;
            if (canSeePlayer && (justSpotted || Math.random() < 0.74)) {
              const reaction = this.buildRandomSightReaction(stage, config, isOnLand, !pax.onBeach);
              this.speakAsHuman(
                pax.parts,
                reaction.line,
                reaction.accent,
                distToPlayer,
                reaction.isScream,
              );
              if (justSpotted || reaction.isScream) {
                onOnlineSighting(`${pax.parts.name} (${au.label})`, reaction.tag, reaction.line, false);
              }
            } else {
              const arrivalLines =
                au.phase === 'approaching'
                  ? [
                      `Just pulling up to the beach—look at the crowd on the sand!`,
                      `Did you see the boat crew's creature photo on Ocean Feed?!`,
                      `Almost docked—let's go check out the shoreline!`,
                    ]
                  : pax.onBeach
                    ? [
                        `Finally arrived at the beach! Wait—everyone's talking about a sea monster!`,
                        `Just stepped off the ferry and my phone is full of reef creature alerts!`,
                        `Look at the shore photos—people say it has a hand on its head!`,
                      ]
                    : [
                        `Heading back out from the beach—what a wild island!`,
                        `Still watching the cove for that weird amphibious creature!`,
                      ];
              const line = arrivalLines[(p + Math.floor(elapsed * 0.2)) % arrivalLines.length];
              this.speakAsHuman(pax.parts, line, '#2dd4bf', distToPlayer);
            }
          }
        }
      }
    }

  public dispose() {
    for (const b of this.boats) {
      this.scene.remove(b.group);
    }
    for (const au of this.arrivalUnits) {
      this.scene.remove(au.boatGroup);
    }
    for (const entry of this.allHumans) {
      this.scene.remove(entry.parts.root);
    }
    this.disposables.forEach((d) => d.dispose());
  }
}
