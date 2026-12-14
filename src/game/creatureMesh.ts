import * as THREE from 'three';
import { createFinMembraneTexture, createScaleTexture } from './textures';
import { CLAW_STYLES, CreatureConfig } from './types';

export interface FingerJoints {
  base: THREE.Group;
  tip: THREE.Group;
}

export interface CreatureRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  neckGroup: THREE.Group;
  headGroup: THREE.Group;
  upperJaw: THREE.Group;
  lowerJaw: THREE.Group;
  headHandBase: THREE.Group;
  headHandForearm: THREE.Group;
  headHandPalm: THREE.Group;
  fingers: FingerJoints[];
  leftFinArm: THREE.Group;
  rightFinArm: THREE.Group;
  tailBase: THREE.Group;
  tailMid: THREE.Group;
  tailTip: THREE.Group;
  broodSac: THREE.Mesh | null;
  pupilPivots: { pivot: THREE.Group; mesh: THREE.Mesh; side: -1 | 1 }[];
  dispose: () => void;
}

export interface CreatureAnimState {
  elapsed: number;
  speedRatio: number; // 0..1.5
  isUnderwater: boolean;
  isCrawling: boolean;
  jawOpen: number; // 0..1
  grabProgress: number; // 0..1 (reaches forward and snaps back)
  roarIntensity: number; // 0..1
  eggLayIntensity?: number; // 0..1
  pitchAngle: number;
  turnRate: number;
  stageScale: number;
  handAimYaw?: number;
  handReachBias?: number;
}

function createExtrudedFinGeometry(width: number, length: number, thickness: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.quadraticCurveTo(width * 0.45, length * 0.18, width * 0.92, length * 0.42);
  shape.quadraticCurveTo(width, length * 0.78, width * 0.38, length);
  shape.quadraticCurveTo(width * 0.1, length * 0.65, 0, length * 0.25);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.35,
    bevelSize: thickness * 0.3,
    bevelSegments: 2,
    steps: 1,
  });
  geo.center();
  return geo;
}

export function buildCreatureMesh(
  config: CreatureConfig,
  anisotropy = 4,
  isSoftwareGl = false,
): CreatureRig {
  const disposables: { dispose: () => void }[] = [];
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const scaleTex = createScaleTexture(config.skinColor, config.accentColor, anisotropy);
  const finTex = createFinMembraneTexture(
    config.skinColor,
    config.accentColor,
    config.finPattern,
    anisotropy,
  );
  disposables.push(scaleTex, finTex);

  const clawSpec = CLAW_STYLES.find((c) => c.id === config.clawStyle) ?? CLAW_STYLES[0];

  const skinMat = new THREE.MeshStandardMaterial({
    map: scaleTex,
    roughness: 0.42,
    metalness: 0.12,
  });
  const bellyMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(config.skinColor).lerp(new THREE.Color('#cbd5e1'), 0.32),
    roughness: 0.56,
    metalness: 0.04,
  });
  const finMat = new THREE.MeshPhysicalMaterial({
    map: finTex,
    roughness: 0.34,
    metalness: 0.08,
    clearcoat: 0.45,
    clearcoatRoughness: 0.25,
    emissive:
      config.finPattern === 'bioluminescent'
        ? new THREE.Color(config.accentColor)
        : new THREE.Color('#000000'),
    emissiveIntensity: config.finPattern === 'bioluminescent' ? 0.35 : 0,
  });
  const boneMat = new THREE.MeshStandardMaterial({
    color: clawSpec.color,
    roughness: 0.28,
    metalness: 0.18,
  });
  const toothMat = new THREE.MeshStandardMaterial({
    color: '#ece6d4',
    roughness: 0.22,
    metalness: 0.08,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: '#fbbf24',
    emissive: new THREE.Color(config.accentColor),
    emissiveIntensity: 0.72,
    roughness: 0.14,
  });
  const pupilMat = new THREE.MeshStandardMaterial({
    color: '#020617',
    roughness: 0.06,
    metalness: 0.18,
  });
  const catchlightMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
  });
  const gumMat = new THREE.MeshStandardMaterial({
    color: '#571923',
    roughness: 0.38,
    metalness: 0.05,
  });
  disposables.push(
    skinMat,
    bellyMat,
    finMat,
    boneMat,
    toothMat,
    eyeMat,
    pupilMat,
    catchlightMat,
    gumMat,
  );

  // 1. Primary Silhouette: Sculpted Muscular Amphibian Torso (LatheGeometry)
  // Creature faces +Z forward!
  const torsoProfile = [
    new THREE.Vector2(0.01, -1.35),
    new THREE.Vector2(0.32, -1.1),
    new THREE.Vector2(0.54, -0.5),
    new THREE.Vector2(0.62, 0.15),
    new THREE.Vector2(0.56, 0.72),
    new THREE.Vector2(0.38, 1.15),
    new THREE.Vector2(0.01, 1.32),
  ];
  const torsoGeo = new THREE.LatheGeometry(torsoProfile, 16);
  torsoGeo.rotateX(Math.PI / 2);
  torsoGeo.scale(1.06, 0.82, 1.0);
  const torsoMesh = new THREE.Mesh(torsoGeo, skinMat);
  torsoMesh.castShadow = !isSoftwareGl;
  torsoMesh.receiveShadow = !isSoftwareGl;
  bodyGroup.add(torsoMesh);
  disposables.push(torsoGeo);

  // Armored Ribbed Ventral Belly Plate
  const bellyGeo = new THREE.CapsuleGeometry(0.42, 1.1, 6, 12);
  bellyGeo.rotateX(Math.PI / 2);
  bellyGeo.scale(1.02, 0.56, 1.0);
  const bellyMesh = new THREE.Mesh(bellyGeo, bellyMat);
  bellyMesh.position.set(0, -0.18, 0.05);
  bodyGroup.add(bellyMesh);
  disposables.push(bellyGeo);

  // Dorsal Spines (Male has larger jagged dorsal fin-spines)
  const spineCount = config.gender === 'male' ? 6 : 5;
  const spineHeightScale = config.gender === 'male' ? 1.45 : 0.82;
  const spineGeo = new THREE.ConeGeometry(0.085, 0.45, 5);
  disposables.push(spineGeo);
  for (let i = 0; i < spineCount; i++) {
    const t = i / (spineCount - 1);
    const spine = new THREE.Mesh(spineGeo, boneMat);
    spine.position.set(0, 0.48 + (1 - Math.abs(t - 0.45)) * 0.08, 0.75 - t * 1.55);
    spine.rotation.x = -0.38;
    spine.scale.set(
      config.gender === 'male' ? 1.15 : 0.85,
      spineHeightScale * (0.75 + (1 - t) * 0.45),
      1.3,
    );
    spine.castShadow = !isSoftwareGl;
    bodyGroup.add(spine);
  }

  // Female Variant: Distinct Spiky Brood-Sac Abdomen
  let broodSac: THREE.Mesh | null = null;
  if (config.gender === 'female') {
    const sacGeo = new THREE.SphereGeometry(0.46, 14, 12);
    sacGeo.scale(1.05, 0.82, 1.25);
    const sacMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(config.skinColor).lerp(new THREE.Color(config.accentColor), 0.35),
      emissive: new THREE.Color(config.accentColor),
      emissiveIntensity: 0.16,
      roughness: 0.45,
      metalness: 0.08,
    });
    broodSac = new THREE.Mesh(sacGeo, sacMat);
    broodSac.position.set(0, -0.26, -0.62);
    bodyGroup.add(broodSac);
    disposables.push(sacGeo, sacMat);

    // Protective spikes ringing the brood sac
    const broodSpikeGeo = new THREE.ConeGeometry(0.055, 0.24, 5);
    disposables.push(broodSpikeGeo);
    for (let s = 0; s < 6; s++) {
      const ang = (s / 5) * Math.PI - Math.PI * 0.5;
      const bSpike = new THREE.Mesh(broodSpikeGeo, boneMat);
      bSpike.position.set(Math.sin(ang) * 0.44, -0.28, -0.62 - Math.cos(ang) * 0.15);
      bSpike.rotation.z = -ang * 0.85;
      bSpike.rotation.x = -0.4;
      bodyGroup.add(bSpike);
    }
  }

  // 2. Elongated Neck + Predatory Skull + Splitting Jagged-Toothed Jaw
  const neckGroup = new THREE.Group();
  neckGroup.position.set(0, 0.12, 1.05);
  bodyGroup.add(neckGroup);

  const neckGeo = new THREE.CylinderGeometry(0.28, 0.4, 0.78, 12);
  neckGeo.rotateX(Math.PI / 2);
  const neckMesh = new THREE.Mesh(neckGeo, skinMat);
  neckMesh.position.set(0, 0.04, 0.3);
  neckMesh.castShadow = !isSoftwareGl;
  neckGroup.add(neckMesh);
  disposables.push(neckGeo);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.08, 0.68);
  neckGroup.add(headGroup);

  // Upper Jaw / Cranium
  const upperJaw = new THREE.Group();
  headGroup.add(upperJaw);

  const skullGeo = new THREE.BoxGeometry(0.58, 0.3, 0.75);
  // Taper snout toward front (+Z)
  const skPos = skullGeo.attributes.position;
  for (let i = 0; i < skPos.count; i++) {
    if (skPos.getZ(i) > 0) {
      skPos.setX(i, skPos.getX(i) * 0.62);
      skPos.setY(i, skPos.getY(i) * 0.75);
    }
  }
  skullGeo.computeVertexNormals();
  const skullMesh = new THREE.Mesh(skullGeo, skinMat);
  skullMesh.position.set(0, 0.08, 0.34);
  skullMesh.castShadow = !isSoftwareGl;
  upperJaw.add(skullMesh);
  disposables.push(skullGeo);

  // Upper gums & jagged fangs
  const upperGumGeo = new THREE.BoxGeometry(0.36, 0.06, 0.56);
  const upperGum = new THREE.Mesh(upperGumGeo, gumMat);
  upperGum.position.set(0, -0.05, 0.35);
  upperJaw.add(upperGum);
  disposables.push(upperGumGeo);

  const fangGeo = new THREE.ConeGeometry(0.032, 0.15, 4);
  disposables.push(fangGeo);
  for (let t = 0; t < 5; t++) {
    const zPos = 0.14 + t * 0.11;
    const xSpread = 0.17 - t * 0.015;
    [-1, 1].forEach((side) => {
      const fang = new THREE.Mesh(fangGeo, toothMat);
      fang.position.set(side * xSpread, -0.1, zPos);
      fang.rotation.x = Math.PI + 0.15;
      upperJaw.add(fang);
    });
  }

  // Predatory Eyes with Distinct Pupils & Male Brow Horns
  const eyeGeo = new THREE.SphereGeometry(0.068, 14, 12);
  const pupilGeo = new THREE.SphereGeometry(0.038, 12, 10);
  const catchlightGeo = new THREE.SphereGeometry(0.011, 6, 6);
  disposables.push(eyeGeo, pupilGeo, catchlightGeo);

  const pupilPivots: { pivot: THREE.Group; mesh: THREE.Mesh; side: -1 | 1 }[] = [];
  ([-1, 1] as const).forEach((side) => {
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(side * 0.24, 0.14, 0.25);

    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.scale.set(0.75, 0.9, 1.2);
    eyeGroup.add(eye);

    const pupilPivot = new THREE.Group();
    pupilPivot.rotation.y = side * 0.98;

    const pupilMesh = new THREE.Mesh(pupilGeo, pupilMat);
    pupilMesh.position.set(0, 0.002, 0.044);
    pupilMesh.scale.set(0.64, 1.26, 0.54);
    pupilPivot.add(pupilMesh);

    const catchlight = new THREE.Mesh(catchlightGeo, catchlightMat);
    catchlight.position.set(-side * 0.01, 0.022, 0.062);
    pupilPivot.add(catchlight);

    eyeGroup.add(pupilPivot);
    upperJaw.add(eyeGroup);
    pupilPivots.push({ pivot: pupilPivot, mesh: pupilMesh, side });

    if (config.gender === 'male') {
      const horn = new THREE.Mesh(fangGeo, boneMat);
      horn.position.set(side * 0.23, 0.24, 0.14);
      horn.scale.set(1.4, 1.7, 1.4);
      horn.rotation.x = -0.65;
      horn.rotation.z = -side * 0.25;
      upperJaw.add(horn);
    }
  });

  // Lower Hinged Splitting Jaw
  const lowerJaw = new THREE.Group();
  lowerJaw.position.set(0, -0.04, 0.08);
  headGroup.add(lowerJaw);

  const jawGeo = new THREE.BoxGeometry(0.46, 0.14, 0.68);
  const jPos = jawGeo.attributes.position;
  for (let i = 0; i < jPos.count; i++) {
    if (jPos.getZ(i) > 0) {
      jPos.setX(i, jPos.getX(i) * 0.56);
    }
  }
  jawGeo.computeVertexNormals();
  const jawMesh = new THREE.Mesh(jawGeo, bellyMat);
  jawMesh.position.set(0, -0.04, 0.28);
  lowerJaw.add(jawMesh);
  disposables.push(jawGeo);

  for (let t = 0; t < 4; t++) {
    const zPos = 0.12 + t * 0.12;
    const xSpread = 0.14 - t * 0.015;
    [-1, 1].forEach((side) => {
      const fang = new THREE.Mesh(fangGeo, toothMat);
      fang.position.set(side * xSpread, 0.06, zPos);
      fang.rotation.x = -0.15;
      lowerJaw.add(fang);
    });
  }

  // 3. SIGNATURE CROWN HEAD-HAND (Articulated 5-Fingered Clawed Hand growing out of head crown!)
  const headHandBase = new THREE.Group();
  headHandBase.position.set(0, 0.24, 0.14);
  headGroup.add(headHandBase);

  const stalkGeo = new THREE.CylinderGeometry(0.075, 0.105, 0.42, 8);
  stalkGeo.translate(0, 0.21, 0);
  const stalkMesh = new THREE.Mesh(stalkGeo, skinMat);
  stalkMesh.castShadow = !isSoftwareGl;
  headHandBase.add(stalkMesh);
  disposables.push(stalkGeo);

  const headHandForearm = new THREE.Group();
  headHandForearm.position.set(0, 0.42, 0);
  headHandBase.add(headHandForearm);

  const forearmGeo = new THREE.CylinderGeometry(0.065, 0.08, 0.36, 8);
  forearmGeo.translate(0, 0.18, 0);
  const forearmMesh = new THREE.Mesh(forearmGeo, skinMat);
  headHandForearm.add(forearmMesh);
  disposables.push(forearmGeo);

  const headHandPalm = new THREE.Group();
  headHandPalm.position.set(0, 0.36, 0);
  headHandForearm.add(headHandPalm);

  const palmGeo = new THREE.BoxGeometry(0.24, 0.16, 0.11);
  palmGeo.translate(0, 0.07, 0);
  const palmMesh = new THREE.Mesh(palmGeo, skinMat);
  headHandPalm.add(palmMesh);
  disposables.push(palmGeo);

  // 5 Articulated Fingers + Sharp Claws
  const phalanxGeo = new THREE.CylinderGeometry(0.022, 0.028, 0.15, 6);
  phalanxGeo.translate(0, 0.075, 0);
  const clawGeo = new THREE.ConeGeometry(0.024, 0.15, 5);
  clawGeo.translate(0, 0.075, 0);
  disposables.push(phalanxGeo, clawGeo);

  const fingers: FingerJoints[] = [];
  const fingerOffsets = [
    { x: -0.13, y: 0.04, z: 0.03, rotZ: 0.55, scale: 0.85 }, // thumb
    { x: -0.085, y: 0.14, z: 0.01, rotZ: 0.18, scale: 1.0 },
    { x: -0.025, y: 0.15, z: 0.0, rotZ: 0.04, scale: 1.12 },
    { x: 0.035, y: 0.15, z: 0.0, rotZ: -0.08, scale: 1.05 },
    { x: 0.095, y: 0.13, z: 0.01, rotZ: -0.24, scale: 0.92 },
  ];

  fingerOffsets.forEach((fo) => {
    const fBase = new THREE.Group();
    fBase.position.set(fo.x, fo.y, fo.z);
    fBase.rotation.z = fo.rotZ;
    fBase.scale.setScalar(fo.scale);

    const prox = new THREE.Mesh(phalanxGeo, skinMat);
    fBase.add(prox);

    const fTip = new THREE.Group();
    fTip.position.set(0, 0.145, 0);
    const distMesh = new THREE.Mesh(phalanxGeo, skinMat);
    distMesh.scale.set(0.82, 0.8, 0.82);
    fTip.add(distMesh);

    const claw = new THREE.Mesh(clawGeo, boneMat);
    claw.position.set(0, 0.115, 0.02);
    claw.rotation.x = 0.42;
    if (config.clawStyle === 'serrated') claw.scale.set(1.25, 1.15, 0.85);
    fTip.add(claw);

    fBase.add(fTip);
    headHandPalm.add(fBase);
    fingers.push({ base: fBase, tip: fTip });
  });

  // 4. Veined Pectoral Fin-Arms (Left & Right - NO normal legs!)
  const finScale = config.gender === 'male' ? 1.18 : 1.0;
  const finBladeGeo = createExtrudedFinGeometry(0.95 * finScale, 1.35 * finScale, 0.045);
  const leadingBoneGeo = new THREE.CylinderGeometry(0.04, 0.08, 1.25 * finScale, 7);
  leadingBoneGeo.rotateZ(Math.PI / 2);
  disposables.push(finBladeGeo, leadingBoneGeo);

  function createFinArm(side: -1 | 1): THREE.Group {
    const arm = new THREE.Group();
    arm.position.set(side * 0.54, -0.06, 0.56);

    const shoulderGeo = new THREE.SphereGeometry(0.18, 10, 8);
    const shoulder = new THREE.Mesh(shoulderGeo, skinMat);
    arm.add(shoulder);
    disposables.push(shoulderGeo);

    // Bony leading edge spine
    const spine = new THREE.Mesh(leadingBoneGeo, boneMat);
    spine.position.set(side * 0.62 * finScale, 0, 0.14);
    spine.rotation.y = -side * 0.38;
    arm.add(spine);

    // Veined fin membrane
    const blade = new THREE.Mesh(finBladeGeo, finMat);
    blade.rotation.x = Math.PI / 2;
    blade.rotation.z = side === 1 ? -Math.PI * 0.45 : Math.PI * 0.45;
    blade.scale.x = side;
    blade.position.set(side * 0.68 * finScale, -0.02, -0.18);
    blade.castShadow = !isSoftwareGl;
    arm.add(blade);

    return arm;
  }

  const leftFinArm = createFinArm(-1);
  const rightFinArm = createFinArm(1);
  bodyGroup.add(leftFinArm, rightFinArm);

  // 5. Oar-Like Spiked Tail (3-Segment Articulated Chain)
  const tailBase = new THREE.Group();
  tailBase.position.set(0, 0.02, -1.15);
  bodyGroup.add(tailBase);

  const tailSeg1Geo = new THREE.ConeGeometry(0.36, 1.05, 10);
  tailSeg1Geo.rotateX(-Math.PI / 2);
  tailSeg1Geo.translate(0, 0, -0.48);
  const tailSeg1 = new THREE.Mesh(tailSeg1Geo, skinMat);
  tailBase.add(tailSeg1);
  disposables.push(tailSeg1Geo);

  const tailMid = new THREE.Group();
  tailMid.position.set(0, 0, -0.92);
  tailBase.add(tailMid);

  const tailSeg2Geo = new THREE.ConeGeometry(0.22, 1.0, 9);
  tailSeg2Geo.rotateX(-Math.PI / 2);
  tailSeg2Geo.translate(0, 0, -0.48);
  const tailSeg2 = new THREE.Mesh(tailSeg2Geo, skinMat);
  tailMid.add(tailSeg2);
  disposables.push(tailSeg2Geo);

  // Tail spikes
  for (let i = 0; i < 3; i++) {
    const ts = new THREE.Mesh(spineGeo, boneMat);
    ts.position.set(0, 0.24 - i * 0.04, -0.2 - i * 0.3);
    ts.rotation.x = -0.55;
    ts.scale.set(0.7, 0.75, 1.0);
    tailMid.add(ts);
  }

  const tailTip = new THREE.Group();
  tailTip.position.set(0, 0, -0.92);
  tailMid.add(tailTip);

  // Broad Oar-Like Caudal Fin Blade (Vertical swimming paddle!)
  const oarGeo = createExtrudedFinGeometry(0.72, 1.15, 0.04);
  oarGeo.rotateY(Math.PI / 2);
  oarGeo.rotateX(Math.PI / 2);
  const oarMesh = new THREE.Mesh(oarGeo, finMat);
  oarMesh.position.set(0, 0, -0.45);
  oarMesh.castShadow = !isSoftwareGl;
  tailTip.add(oarMesh);
  disposables.push(oarGeo);

  return {
    root,
    bodyGroup,
    neckGroup,
    headGroup,
    upperJaw,
    lowerJaw,
    headHandBase,
    headHandForearm,
    headHandPalm,
    fingers,
    leftFinArm,
    rightFinArm,
    tailBase,
    tailMid,
    tailTip,
    broodSac,
    pupilPivots,
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}

export function updateCreatureAnimation(rig: CreatureRig, state: CreatureAnimState) {
  const {
    elapsed,
    speedRatio,
    isUnderwater,
    isCrawling,
    jawOpen,
    grabProgress,
    roarIntensity,
    pitchAngle,
    turnRate,
    stageScale,
  } = state;

  rig.root.scale.setScalar(stageScale);

  const eggLay = state.eggLayIntensity ?? 0;

  // Amphibious posture transition: lower belly near sand when crawling, level glide underwater
  if (isCrawling) {
    rig.bodyGroup.position.y = THREE.MathUtils.lerp(
      rig.bodyGroup.position.y,
      -0.14 +
        Math.abs(Math.sin(elapsed * (3.5 + speedRatio * 5))) * 0.05 * speedRatio +
        Math.sin(elapsed * 18) * 0.06 * eggLay,
      0.16,
    );
    rig.bodyGroup.rotation.x = THREE.MathUtils.lerp(
      rig.bodyGroup.rotation.x,
      0.05 - eggLay * 0.24,
      0.18,
    );
    rig.bodyGroup.rotation.z = THREE.MathUtils.lerp(
      rig.bodyGroup.rotation.z,
      Math.sin(elapsed * (3.5 + speedRatio * 5)) * 0.08 * speedRatio,
      0.18,
    );
  } else {
    rig.bodyGroup.position.y = THREE.MathUtils.lerp(
      rig.bodyGroup.position.y,
      Math.sin(elapsed * 2.2) * 0.04 + Math.sin(elapsed * 18) * 0.06 * eggLay,
      0.15,
    );
    rig.bodyGroup.rotation.x = THREE.MathUtils.lerp(
      rig.bodyGroup.rotation.x,
      pitchAngle - eggLay * 0.22,
      0.16,
    );
    rig.bodyGroup.rotation.z = THREE.MathUtils.lerp(
      rig.bodyGroup.rotation.z,
      -turnRate * 0.25,
      0.12,
    );
  }

  // Tail sinusoidal traveling wave + lift clear during egg-laying
  const tailFreq = isCrawling ? 2.8 + speedRatio * 3.5 : 3.2 + speedRatio * 6.5;
  const tailAmp =
    (isCrawling ? 0.16 + speedRatio * 0.18 : 0.18 + speedRatio * 0.34) + eggLay * 0.22;
  rig.tailBase.rotation.x = THREE.MathUtils.lerp(
    rig.tailBase.rotation.x,
    eggLay * 0.44,
    0.2,
  );
  rig.tailBase.rotation.y = Math.sin(elapsed * tailFreq) * tailAmp * 0.65 - turnRate * 0.18;
  rig.tailMid.rotation.y = Math.sin(elapsed * tailFreq - 0.85) * tailAmp * 0.9 - turnRate * 0.15;
  rig.tailTip.rotation.y = Math.sin(elapsed * tailFreq - 1.7) * tailAmp * 1.15;

  // Pulsing glowing female brood sac while spawning clutches of eggs
  if (rig.broodSac) {
    const sacPulse = eggLay > 0 ? 1 + eggLay * (0.3 + Math.sin(elapsed * 22) * 0.14) : 1;
    rig.broodSac.scale.setScalar(sacPulse);
    (rig.broodSac.material as THREE.MeshStandardMaterial).emissiveIntensity =
      0.16 + eggLay * 1.25;
  }

  // Fin-arm propulsion: wide hydrofoil strokes in water vs ground paddle-crawl on land
  if (isCrawling) {
    const crawlPhase = elapsed * (3.5 + speedRatio * 5.8);
    rig.leftFinArm.rotation.z = 0.38 + Math.sin(crawlPhase) * 0.16 * speedRatio;
    rig.leftFinArm.rotation.y = 0.25 + Math.cos(crawlPhase) * 0.42 * speedRatio;
    rig.leftFinArm.rotation.x = 0.18;

    rig.rightFinArm.rotation.z = -0.38 - Math.sin(crawlPhase + Math.PI) * 0.16 * speedRatio;
    rig.rightFinArm.rotation.y = -0.25 - Math.cos(crawlPhase + Math.PI) * 0.42 * speedRatio;
    rig.rightFinArm.rotation.x = 0.18;
  } else {
    const swimPhase = elapsed * (2.6 + speedRatio * 5.5);
    const flap = Math.sin(swimPhase) * (0.14 + speedRatio * 0.28);
    const sweep = Math.cos(swimPhase) * (0.1 + speedRatio * 0.24);
    rig.leftFinArm.rotation.z = flap;
    rig.leftFinArm.rotation.y = sweep;
    rig.leftFinArm.rotation.x = isUnderwater ? 0 : 0.1;

    rig.rightFinArm.rotation.z = -flap;
    rig.rightFinArm.rotation.y = -sweep;
    rig.rightFinArm.rotation.x = isUnderwater ? 0 : 0.1;
  }

  // Neck & Head subtle predator sway + roar tilt
  rig.neckGroup.rotation.y = Math.sin(elapsed * 2.1) * 0.05 - turnRate * 0.15;
  rig.neckGroup.rotation.x = -roarIntensity * 0.35 - eggLay * 0.18;

  // Splitting Jaw animation
  const effectiveJawOpen = Math.max(
    jawOpen,
    roarIntensity * 0.92,
    grabProgress * 0.85,
    eggLay * 0.55,
  );
  rig.upperJaw.rotation.x = -effectiveJawOpen * 0.26;
  rig.lowerJaw.rotation.x = effectiveJawOpen * 0.68;

  // Signature Crown Head-Hand animation (organic idle twitch + aim + forward snatch lunge + brood wave)
  const reachCurve = Math.sin(grabProgress * Math.PI); // peaks at 0.5
  const reachBias = state.handReachBias ?? 0;
  const aimYaw = THREE.MathUtils.clamp(state.handAimYaw ?? 0, -1.15, 1.15);
  rig.headHandBase.rotation.x =
    0.22 +
    reachBias * 0.36 +
    reachCurve * 1.18 -
    roarIntensity * 0.45 -
    eggLay * (0.55 + Math.sin(elapsed * 14) * 0.25);
  rig.headHandBase.rotation.y = THREE.MathUtils.lerp(
    rig.headHandBase.rotation.y,
    aimYaw * (0.45 + reachCurve * 0.55),
    0.25,
  );
  rig.headHandBase.rotation.z = Math.sin(elapsed * 2.7) * 0.08 - aimYaw * 0.18;
  rig.headHandForearm.rotation.x = 0.28 + reachBias * 0.22 + reachCurve * 0.48;
  rig.headHandPalm.rotation.x = 0.25 + reachBias * 0.15 + reachCurve * 0.4;

  // 5-Fingered Twitch & Snatch Curl
  const grabGrip = grabProgress > 0.45 ? (grabProgress - 0.45) * 2.2 : 0;
  rig.fingers.forEach((f, idx) => {
    const twitch =
      Math.sin(elapsed * (3.6 + idx * 0.9) + idx * 1.4) * 0.16 +
      Math.sin(elapsed * 7.2 + idx * 2.1) * 0.05;
    const curl = Math.min(1.25, 0.32 + twitch + grabGrip * 0.95 - reachCurve * 0.25);
    f.base.rotation.x = curl;
    f.tip.rotation.x = curl * 0.85;
  });

  // Subtle predatory pupil tracking & slit focus during roar/snatch
  const slitScaleX = 0.64 - Math.max(roarIntensity, reachCurve) * 0.18;
  for (let i = 0; i < rig.pupilPivots.length; i++) {
    const p = rig.pupilPivots[i];
    p.pivot.rotation.y = p.side * 0.98 + THREE.MathUtils.clamp(aimYaw * 0.24, -0.22, 0.22);
    p.mesh.scale.x = slitScaleX;
  }
}
