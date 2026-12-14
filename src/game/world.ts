import * as THREE from 'three';
import { createCausticsTexture, createTerrainDetailTexture } from './textures';
import { HabitatType, WATER_LEVEL, WORLD_RADIUS } from './types';

interface IslandSpec {
  cx: number;
  cz: number;
  radius: number;
  peak: number;
  tidePool?: { ox: number; oz: number; r: number };
  volcanic: boolean;
}

const ISLANDS: IslandSpec[] = [
  // Central Volcanic Atoll with warm sandy cove & tide pool (easy reach for Hatchling!)
  { cx: 18, cz: -16, radius: 34, peak: 8.5, tidePool: { ox: -9, oz: 7, r: 7.5 }, volcanic: true },
  // Northern Tropical Jungle Island
  { cx: -32, cz: -64, radius: 38, peak: 9.2, tidePool: { ox: 8, oz: 12, r: 6.5 }, volcanic: false },
  // Eastern Coral Sandbar & Tide Pools
  { cx: 68, cz: 26, radius: 31, peak: 5.2, tidePool: { ox: -6, oz: -5, r: 8.5 }, volcanic: false },
  // Western Basalt Caldera
  { cx: -72, cz: 22, radius: 36, peak: 11.5, tidePool: { ox: 5, oz: -6, r: 6 }, volcanic: true },
  // Southern Reef Archipelago
  { cx: 10, cz: 76, radius: 29, peak: 6.4, volcanic: false },
  // Outer smaller rocky islets for natural perimeter
  { cx: -105, cz: -85, radius: 22, peak: 7.5, volcanic: true },
  { cx: 112, cz: -75, radius: 24, peak: 6.8, volcanic: true },
  { cx: 95, cz: 105, radius: 21, peak: 5.5, volcanic: false },
  { cx: -95, cz: 102, radius: 25, peak: 8.0, volcanic: true },
];

function hash2(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm(x: number, z: number): number {
  let v = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < 4; i++) {
    v += amp * (valueNoise(x * freq, z * freq) * 2 - 1);
    freq *= 2.04;
    amp *= 0.48;
  }
  return v;
}

export function groundHeightAt(x: number, z: number): number {
  // Base ocean seabed undulations (-9 to -2.5 in shallow/mid, deeper further out)
  const distFromCenter = Math.hypot(x, z);
  const basinDepth = -4.2 - Math.min(8.5, Math.pow(distFromCenter / WORLD_RADIUS, 1.8) * 7.5);
  const seabedNoise = fbm(x * 0.025, z * 0.025) * 2.4 + fbm(x * 0.075, z * 0.075) * 0.75;
  let height = basinDepth + seabedNoise;

  // Add sculpted islands
  for (let i = 0; i < ISLANDS.length; i++) {
    const isl = ISLANDS[i];
    const dx = x - isl.cx;
    const dz = z - isl.cz;
    const dist = Math.hypot(dx, dz);
    if (dist < isl.radius * 1.45) {
      const n = fbm(x * 0.045 + i * 7.1, z * 0.045 - i * 3.4);
      const warpedDist = dist / (isl.radius * (1 + n * 0.22));
      if (warpedDist < 1.25) {
        const falloff = Math.max(0, 1 - warpedDist);
        // Smooth dome + gentle beach shelf
        const dome = Math.pow(falloff, 1.35) * (isl.peak + 5.2);
        const shelf = Math.max(0, 1 - Math.abs(warpedDist - 0.78) * 3.8) * 1.4;
        height = Math.max(height, -4.5 + dome + shelf + n * 1.1);

        // Volcanic crater depression near center on volcanic islands
        if (isl.volcanic && dist < isl.radius * 0.28) {
          const craterFactor = 1 - dist / (isl.radius * 0.28);
          height -= craterFactor * craterFactor * 3.2;
        }

        // Carve tide pool basin on beach shelf
        if (isl.tidePool) {
          const tdx = x - (isl.cx + isl.tidePool.ox);
          const tdz = z - (isl.cz + isl.tidePool.oz);
          const tDist = Math.hypot(tdx, tdz);
          if (tDist < isl.tidePool.r) {
            const poolFactor = 1 - tDist / isl.tidePool.r;
            height = Math.min(height, 0.35 - poolFactor * 1.45);
          }
        }
      }
    }
  }

  return height;
}

export function getHabitatAt(x: number, z: number, y: number): HabitatType {
  const ground = groundHeightAt(x, z);
  if (y > ground + 0.35 && ground > -0.8 && ground < 0.25 && y <= 0.3) {
    return 'Tide Pool';
  }
  if (y > WATER_LEVEL + 0.05 || ground > WATER_LEVEL + 0.05) {
    if (ground > 2.2) return 'Volcanic Island';
    if (ground >= -0.05) return 'Sandy Beach';
  }
  if (ground < -7.2) return 'Deep Abyss';
  if (ground < -4.4) return 'Kelp Forest';
  return 'Shallow Reef';
}

export interface WorldHandles {
  group: THREE.Group;
  waterMesh: THREE.Mesh;
  waterMaterial: THREE.MeshStandardMaterial;
  causticsMesh: THREE.Mesh;
  kelpMaterial: THREE.MeshStandardMaterial;
  update: (elapsed: number, isUnderwaterCam: boolean) => void;
  dispose: () => void;
}

export function buildWorld(
  scene: THREE.Scene,
  anisotropy: number,
  isSoftwareGl: boolean,
): WorldHandles {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];

  // 1. Sculpted Terrain Mesh (380 x 380)
  const terrainSize = 380;
  const segs = 180;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);

  const cAbyss = new THREE.Color('#091821');
  const cSeabed = new THREE.Color('#19333a');
  const cReefSand = new THREE.Color('#8e8562');
  const cWetSand = new THREE.Color('#776b4c');
  const cBeachSand = new THREE.Color('#cbb786');
  const cJungle = new THREE.Color('#2c4d30');
  const cBasalt = new THREE.Color('#2b2c32');
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    const h = groundHeightAt(vx, vz);
    posAttr.setY(i, h);

    const n = hash2(Math.round(vx * 0.5), Math.round(vz * 0.5)) * 0.08 - 0.04;
    if (h < -7.0) {
      tmpColor.copy(cAbyss);
    } else if (h < -4.2) {
      tmpColor.copy(cAbyss).lerp(cSeabed, (h + 7.0) / 2.8);
    } else if (h < -0.6) {
      tmpColor.copy(cSeabed).lerp(cReefSand, (h + 4.2) / 3.6);
    } else if (h < 0.25) {
      tmpColor.copy(cWetSand).lerp(cBeachSand, (h + 0.6) / 0.85);
    } else if (h < 1.8) {
      tmpColor.copy(cBeachSand);
    } else if (h < 4.5) {
      tmpColor.copy(cBeachSand).lerp(cJungle, Math.min(1, (h - 1.8) / 1.8));
    } else {
      tmpColor.copy(cJungle).lerp(cBasalt, Math.min(1, (h - 4.5) / 3.5));
    }
    tmpColor.offsetHSL(0, 0, n);
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();
  disposables.push(terrainGeo);

  const terrainDetailTex = createTerrainDetailTexture(anisotropy);
  disposables.push(terrainDetailTex);

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: terrainDetailTex,
    roughness: 0.88,
    metalness: 0.04,
  });
  disposables.push(terrainMat);

  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = !isSoftwareGl;
  group.add(terrainMesh);

  // Outer deep abyssal apron extending far to the horizon so no cut-off edge exists
  const apronGeo = new THREE.RingGeometry(188, 520, 64);
  apronGeo.rotateX(-Math.PI / 2);
  const apronMat = new THREE.MeshStandardMaterial({
    color: 0x06121a,
    roughness: 0.95,
    metalness: 0.0,
  });
  const apronMesh = new THREE.Mesh(apronGeo, apronMat);
  apronMesh.position.y = -11.8;
  group.add(apronMesh);
  disposables.push(apronGeo, apronMat);

  // 2. Underwater Caustics Layer (projects shimmering light patterns on shallow seabed)
  const causticsTex = createCausticsTexture(anisotropy);
  disposables.push(causticsTex);
  const causticsGeo = terrainGeo.clone();
  // Slightly offset above seabed and only visible underwater
  const causticsMat = new THREE.MeshBasicMaterial({
    map: causticsTex,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const causticsMesh = new THREE.Mesh(causticsGeo, causticsMat);
  causticsMesh.position.y = 0.03;
  group.add(causticsMesh);
  disposables.push(causticsGeo, causticsMat);

  // 3. Animated Translucent Ocean Water Surface
  const waterGeo = new THREE.PlaneGeometry(820, 820, 140, 140);
  waterGeo.rotateX(-Math.PI / 2);
  disposables.push(waterGeo);

  const waterMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#0c4f66'),
    roughness: 0.14,
    metalness: 0.28,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  waterMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    waterMaterial.userData.shader = shader;

    shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      float w1 = sin(position.x * 0.085 + uTime * 1.45) * cos(position.z * 0.075 + uTime * 1.1) * 0.22;
      float w2 = sin((position.x + position.z) * 0.19 - uTime * 2.1) * 0.09;
      transformed.y += w1 + w2;
      `,
    );
  };
  disposables.push(waterMaterial);

  const waterMesh = new THREE.Mesh(waterGeo, waterMaterial);
  waterMesh.position.y = WATER_LEVEL;
  waterMesh.renderOrder = 2;
  group.add(waterMesh);

  // 4. Instanced Coastal & Underwater Ecology (Coral, Kelp, Rocks, Palms)
  const dummy = new THREE.Object3D();
  const instColor = new THREE.Color();

  // 4A. Coral Reefs (multi-branch staghorn + mound clusters)
  const coralCount = 130;
  const coralGeo = new THREE.DodecahedronGeometry(0.65, 1);
  // Sculpt slightly upward branched profile
  const cPos = coralGeo.attributes.position;
  for (let i = 0; i < cPos.count; i++) {
    const py = cPos.getY(i);
    if (py > 0) {
      cPos.setY(i, py * 1.45);
      cPos.setX(i, cPos.getX(i) * 0.85);
    } else {
      cPos.setY(i, py * 0.55);
    }
  }
  coralGeo.computeVertexNormals();
  const coralMat = new THREE.MeshStandardMaterial({
    roughness: 0.65,
    metalness: 0.05,
  });
  const coralInst = new THREE.InstancedMesh(coralGeo, coralMat, coralCount);
  const coralPalette = ['#ea580c', '#ec4899', '#14b8a6', '#a855f7', '#f59e0b'];
  let placedCoral = 0;
  for (let attempt = 0; attempt < 900 && placedCoral < coralCount; attempt++) {
    const rx = (hash2(attempt, 11) - 0.5) * 280;
    const rz = (hash2(attempt, 23) - 0.5) * 280;
    const h = groundHeightAt(rx, rz);
    if (h < -0.55 && h > -5.2) {
      const s = 0.75 + hash2(attempt, 37) * 1.35;
      dummy.position.set(rx, h + s * 0.22, rz);
      dummy.rotation.set(
        (hash2(attempt, 41) - 0.5) * 0.25,
        hash2(attempt, 47) * Math.PI * 2,
        (hash2(attempt, 53) - 0.5) * 0.25,
      );
      dummy.scale.set(s, s * (0.85 + hash2(attempt, 59) * 0.6), s);
      dummy.updateMatrix();
      coralInst.setMatrixAt(placedCoral, dummy.matrix);
      instColor.set(coralPalette[placedCoral % coralPalette.length]);
      coralInst.setColorAt(placedCoral, instColor);
      placedCoral++;
    }
  }
  coralInst.count = placedCoral;
  coralInst.instanceMatrix.needsUpdate = true;
  if (coralInst.instanceColor) coralInst.instanceColor.needsUpdate = true;
  coralInst.computeBoundingSphere();
  coralInst.castShadow = !isSoftwareGl;
  coralInst.receiveShadow = !isSoftwareGl;
  group.add(coralInst);
  disposables.push(coralGeo, coralMat);

  // 4B. Swaying Kelp Forest Stalks
  const kelpCount = 190;
  const kelpGeo = new THREE.CylinderGeometry(0.06, 0.14, 4.6, 6, 6);
  kelpGeo.translate(0, 2.3, 0); // bottom-center pivot!
  const kelpMaterial = new THREE.MeshStandardMaterial({
    color: 0x26633d,
    roughness: 0.58,
    metalness: 0.04,
  });
  kelpMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    kelpMaterial.userData.shader = shader;
    shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      float sway = sin(uTime * 1.6 + position.y * 0.9) * (position.y * 0.13);
      transformed.x += sway;
      transformed.z += cos(uTime * 1.2 + position.y * 0.7) * (position.y * 0.08);
      `,
    );
  };
  const kelpInst = new THREE.InstancedMesh(kelpGeo, kelpMaterial, kelpCount);
  let placedKelp = 0;
  for (let attempt = 0; attempt < 1100 && placedKelp < kelpCount; attempt++) {
    const rx = (hash2(attempt + 500, 17) - 0.5) * 300;
    const rz = (hash2(attempt + 500, 29) - 0.5) * 300;
    const h = groundHeightAt(rx, rz);
    if (h < -3.8 && h > -8.6) {
      const s = 0.7 + hash2(attempt, 71) * 0.9;
      dummy.position.set(rx, h - 0.05, rz);
      dummy.rotation.set(0, hash2(attempt, 73) * Math.PI * 2, 0);
      dummy.scale.set(s, Math.min(1.4, (-h - 0.5) / 4.2), s);
      dummy.updateMatrix();
      kelpInst.setMatrixAt(placedKelp, dummy.matrix);
      instColor.set('#225c3a').offsetHSL((hash2(attempt, 79) - 0.5) * 0.05, 0, (hash2(attempt, 83) - 0.5) * 0.08);
      kelpInst.setColorAt(placedKelp, instColor);
      placedKelp++;
    }
  }
  kelpInst.count = placedKelp;
  kelpInst.instanceMatrix.needsUpdate = true;
  if (kelpInst.instanceColor) kelpInst.instanceColor.needsUpdate = true;
  kelpInst.computeBoundingSphere();
  group.add(kelpInst);
  disposables.push(kelpGeo, kelpMaterial);

  // 4C. Volcanic & Seabed Boulders
  const rockCount = 110;
  const rockGeo = new THREE.DodecahedronGeometry(1.1, 0);
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x3b4046,
    roughness: 0.9,
    metalness: 0.06,
  });
  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  let placedRocks = 0;
  for (let attempt = 0; attempt < 900 && placedRocks < rockCount; attempt++) {
    const rx = (hash2(attempt + 1100, 13) - 0.5) * 310;
    const rz = (hash2(attempt + 1100, 31) - 0.5) * 310;
    const h = groundHeightAt(rx, rz);
    if (h > -8.5 && h < 8.5) {
      const s = 0.65 + hash2(attempt, 97) * 1.85;
      dummy.position.set(rx, h + s * 0.2, rz);
      dummy.rotation.set(
        hash2(attempt, 101) * Math.PI,
        hash2(attempt, 103) * Math.PI,
        hash2(attempt, 107) * Math.PI,
      );
      dummy.scale.set(s * 1.2, s * 0.72, s);
      dummy.updateMatrix();
      rockInst.setMatrixAt(placedRocks, dummy.matrix);
      instColor.set(h > 1.2 ? '#34363c' : '#24343b').offsetHSL(0, 0, (hash2(attempt, 109) - 0.5) * 0.08);
      rockInst.setColorAt(placedRocks, instColor);
      placedRocks++;
    }
  }
  rockInst.count = placedRocks;
  rockInst.instanceMatrix.needsUpdate = true;
  if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
  rockInst.computeBoundingSphere();
  rockInst.castShadow = !isSoftwareGl;
  rockInst.receiveShadow = !isSoftwareGl;
  group.add(rockInst);
  disposables.push(rockGeo, rockMat);

  // 4D. Island Tropical Palm Trees (Multi-part: curved trunk + frond crown)
  const palmPositions: { x: number; y: number; z: number; scale: number; rot: number }[] = [];
  for (let attempt = 0; attempt < 900 && palmPositions.length < 48; attempt++) {
    const rx = (hash2(attempt + 2100, 19) - 0.5) * 280;
    const rz = (hash2(attempt + 2100, 43) - 0.5) * 280;
    const h = groundHeightAt(rx, rz);
    if (h > 1.4 && h < 6.4) {
      palmPositions.push({
        x: rx,
        y: h - 0.15,
        z: rz,
        scale: 0.85 + hash2(attempt, 113) * 0.45,
        rot: hash2(attempt, 127) * Math.PI * 2,
      });
    }
  }

  if (palmPositions.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.34, 4.8, 7);
    trunkGeo.translate(0, 2.4, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4f35, roughness: 0.88 });
    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, palmPositions.length);

    const crownGeo = new THREE.ConeGeometry(2.1, 1.35, 7);
    crownGeo.translate(0, 4.9, 0);
    const crownMat = new THREE.MeshStandardMaterial({ color: 0x2f6b36, roughness: 0.65 });
    const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, palmPositions.length);

    palmPositions.forEach((p, idx) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0.08, p.rot, 0.05);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(idx, dummy.matrix);
      crownInst.setMatrixAt(idx, dummy.matrix);

      instColor.set('#2c6b34').offsetHSL((idx % 5) * 0.015 - 0.03, 0, (idx % 3) * 0.03 - 0.03);
      crownInst.setColorAt(idx, instColor);
    });

    trunkInst.instanceMatrix.needsUpdate = true;
    crownInst.instanceMatrix.needsUpdate = true;
    if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
    trunkInst.computeBoundingSphere();
    crownInst.computeBoundingSphere();
    trunkInst.castShadow = !isSoftwareGl;
    crownInst.castShadow = !isSoftwareGl;
    group.add(trunkInst, crownInst);
    disposables.push(trunkGeo, trunkMat, crownGeo, crownMat);
  }

  scene.add(group);

  return {
    group,
    waterMesh,
    waterMaterial,
    causticsMesh,
    kelpMaterial,
    update(elapsed: number, isUnderwaterCam: boolean) {
      if (waterMaterial.userData.shader) {
        waterMaterial.userData.shader.uniforms.uTime.value = elapsed;
      }
      if (kelpMaterial.userData.shader) {
        kelpMaterial.userData.shader.uniforms.uTime.value = elapsed;
      }
      causticsTex.offset.set(elapsed * 0.025, elapsed * 0.018);
      causticsMat.opacity = isUnderwaterCam ? 0.34 : 0.16;
      waterMaterial.opacity = isUnderwaterCam ? 0.62 : 0.78;
    },
    dispose() {
      scene.remove(group);
      disposables.forEach((d) => d.dispose());
    },
  };
}
