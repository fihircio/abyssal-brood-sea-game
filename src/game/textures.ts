import * as THREE from 'three';
import { FinPattern } from './types';

function seededRand(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function createScaleTexture(
  baseHex: string,
  accentHex: string,
  anisotropy = 4,
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  const baseColor = new THREE.Color(baseHex);
  const darker = baseColor.clone().multiplyScalar(0.58).getStyle();
  const lighter = baseColor.clone().lerp(new THREE.Color(accentHex), 0.22).getStyle();

  const rows = 16;
  const cols = 16;
  const cellW = size / cols;
  const cellH = size / rows;

  for (let r = 0; r < rows + 1; r++) {
    for (let c = 0; c < cols + 1; c++) {
      const x = c * cellW + (r % 2 === 0 ? 0 : cellW * 0.5);
      const y = r * cellH;
      const grad = ctx.createRadialGradient(
        x,
        y - cellH * 0.15,
        1,
        x,
        y,
        cellW * 0.65,
      );
      grad.addColorStop(0, lighter);
      grad.addColorStop(0.65, baseHex);
      grad.addColorStop(1, darker);

      ctx.beginPath();
      ctx.arc(x, y, cellW * 0.58, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.28)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = anisotropy;
  return tex;
}

export function createFinMembraneTexture(
  baseHex: string,
  accentHex: string,
  pattern: FinPattern,
  anisotropy = 4,
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const base = new THREE.Color(baseHex);
  const accent = new THREE.Color(accentHex);
  const darkBase = base.clone().multiplyScalar(0.55).getStyle();

  const bg = ctx.createLinearGradient(0, 0, size, size);
  bg.addColorStop(0, baseHex);
  bg.addColorStop(1, darkBase);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  const rand = seededRand(42);

  if (pattern === 'veined' || pattern === 'bioluminescent') {
    const veinColor =
      pattern === 'bioluminescent'
        ? accent.clone().lerp(new THREE.Color('#ffffff'), 0.25).getStyle()
        : base.clone().lerp(accent, 0.45).getStyle();
    ctx.strokeStyle = veinColor;
    for (let i = 0; i < 11; i++) {
      ctx.lineWidth = pattern === 'bioluminescent' ? 3 : 2;
      ctx.beginPath();
      ctx.moveTo(0, (i / 10) * size);
      const cpX = size * (0.45 + rand() * 0.2);
      const cpY = (i / 10) * size + (rand() - 0.5) * 40;
      ctx.quadraticCurveTo(cpX, cpY, size, (i / 10) * size + (rand() - 0.5) * 30);
      ctx.stroke();

      // Secondary branching capillary
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(size * 0.45, cpY);
      ctx.lineTo(size * 0.88, cpY + (rand() - 0.5) * 35);
      ctx.stroke();
    }
  } else if (pattern === 'spotted') {
    for (let i = 0; i < 42; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const rad = 4 + rand() * 11;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fillStyle = i % 3 === 0 ? accentHex : darkBase;
      ctx.globalAlpha = 0.72;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else if (pattern === 'banded') {
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 === 0 ? accentHex : darkBase;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(i * (size / 8), 0, size / 14, size);
    }
    ctx.globalAlpha = 1;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

export function createTerrainDetailTexture(anisotropy = 4): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#d4d4d4';
  ctx.fillRect(0, 0, size, size);

  const rand = seededRand(99);
  for (let i = 0; i < 3500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = Math.floor(175 + rand() * 70);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(36, 36);
  tex.anisotropy = anisotropy;
  return tex;
}

export function createCausticsTexture(anisotropy = 4): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);

  const rand = seededRand(17);
  ctx.strokeStyle = 'rgba(130, 235, 255, 0.45)';
  ctx.lineWidth = 2.2;

  for (let i = 0; i < 38; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const r = 16 + rand() * 34;
    ctx.beginPath();
    ctx.ellipse(cx, cy, r, r * (0.55 + rand() * 0.4), rand() * Math.PI, 0, Math.PI * 2);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.anisotropy = anisotropy;
  return tex;
}
