import * as THREE from 'three';

export interface ProceduralTextures {
  groundMap: THREE.CanvasTexture;
  laneStoneMap: THREE.CanvasTexture;
  metalPlateMap: THREE.CanvasTexture;
  turtleShellMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  waterMap: THREE.CanvasTexture;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextures {
  // 1. Arena Grass & Earth Ground Texture
  const groundCanvas = document.createElement('canvas');
  groundCanvas.width = 512;
  groundCanvas.height = 512;
  const gctx = groundCanvas.getContext('2d')!;
  gctx.fillStyle = '#1b2b22';
  gctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 1 + Math.random() * 3.5;
    const shade = Math.random() > 0.5 ? '#23382b' : '#14211a';
    gctx.fillStyle = shade;
    gctx.globalAlpha = 0.35 + Math.random() * 0.35;
    gctx.beginPath();
    gctx.arc(x, y, r, 0, Math.PI * 2);
    gctx.fill();
  }
  gctx.globalAlpha = 1;
  const groundMap = new THREE.CanvasTexture(groundCanvas);
  groundMap.colorSpace = THREE.SRGBColorSpace;
  groundMap.wrapS = THREE.RepeatWrapping;
  groundMap.wrapT = THREE.RepeatWrapping;
  groundMap.repeat.set(18, 18);
  groundMap.anisotropy = maxAnisotropy;

  // 2. Lane Stone Tile Texture
  const stoneCanvas = document.createElement('canvas');
  stoneCanvas.width = 512;
  stoneCanvas.height = 512;
  const sctx = stoneCanvas.getContext('2d')!;
  sctx.fillStyle = '#2d333b';
  sctx.fillRect(0, 0, 512, 512);
  const tileSize = 64;
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const offset = (row % 2) * (tileSize / 2);
      const x = (col * tileSize + offset) % 512;
      const y = row * tileSize;
      const tone = 44 + Math.floor(Math.random() * 14);
      sctx.fillStyle = `rgb(${tone}, ${tone + 5}, ${tone + 12})`;
      sctx.fillRect(x + 2, y + 2, tileSize - 4, tileSize - 4);
      sctx.strokeStyle = '#1b1f24';
      sctx.lineWidth = 2;
      sctx.strokeRect(x + 1, y + 1, tileSize - 2, tileSize - 2);
    }
  }
  const laneStoneMap = new THREE.CanvasTexture(stoneCanvas);
  laneStoneMap.colorSpace = THREE.SRGBColorSpace;
  laneStoneMap.wrapS = THREE.RepeatWrapping;
  laneStoneMap.wrapT = THREE.RepeatWrapping;
  laneStoneMap.repeat.set(10, 3);
  laneStoneMap.anisotropy = maxAnisotropy;

  // 3. Riveted Iron Plate Texture (for Golem de Ferro)
  const metalCanvas = document.createElement('canvas');
  metalCanvas.width = 256;
  metalCanvas.height = 256;
  const mctx = metalCanvas.getContext('2d')!;
  const grad = mctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, '#64707d');
  grad.addColorStop(0.5, '#4b5563');
  grad.addColorStop(1, '#374151');
  mctx.fillStyle = grad;
  mctx.fillRect(0, 0, 256, 256);
  mctx.strokeStyle = '#1f2937';
  mctx.lineWidth = 4;
  mctx.strokeRect(6, 6, 244, 244);
  mctx.fillStyle = '#9ca3af';
  for (const [rx, ry] of [
    [18, 18],
    [238, 18],
    [18, 238],
    [238, 238],
    [128, 18],
    [128, 238],
  ]) {
    mctx.beginPath();
    mctx.arc(rx, ry, 5, 0, Math.PI * 2);
    mctx.fill();
  }
  const metalPlateMap = new THREE.CanvasTexture(metalCanvas);
  metalPlateMap.colorSpace = THREE.SRGBColorSpace;
  metalPlateMap.anisotropy = maxAnisotropy;

  // 4. Turtle Shell Hexagonal Texture (for Raku)
  const shellCanvas = document.createElement('canvas');
  shellCanvas.width = 256;
  shellCanvas.height = 256;
  const shctx = shellCanvas.getContext('2d')!;
  shctx.fillStyle = '#1b4332';
  shctx.fillRect(0, 0, 256, 256);
  shctx.strokeStyle = '#081c15';
  shctx.lineWidth = 5;
  for (let y = 0; y < 256; y += 48) {
    for (let x = 0; x < 256; x += 48) {
      const ox = (Math.floor(y / 48) % 2) * 24;
      shctx.fillStyle = '#2d6a4f';
      shctx.beginPath();
      shctx.arc(x + ox, y, 20, 0, Math.PI * 2);
      shctx.fill();
      shctx.stroke();
    }
  }
  const turtleShellMap = new THREE.CanvasTexture(shellCanvas);
  turtleShellMap.colorSpace = THREE.SRGBColorSpace;
  turtleShellMap.anisotropy = maxAnisotropy;

  // 5. Soft Radial Contact Shadow
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const cctx = shadowCanvas.getContext('2d')!;
  const sGrad = cctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  sGrad.addColorStop(0, 'rgba(0,0,0,0.68)');
  sGrad.addColorStop(0.6, 'rgba(0,0,0,0.28)');
  sGrad.addColorStop(1, 'rgba(0,0,0,0)');
  cctx.fillStyle = sGrad;
  cctx.fillRect(0, 0, 128, 128);
  const contactShadowMap = new THREE.CanvasTexture(shadowCanvas);
  contactShadowMap.colorSpace = THREE.SRGBColorSpace;

  // 6. River Water Texture
  const waterCanvas = document.createElement('canvas');
  waterCanvas.width = 256;
  waterCanvas.height = 256;
  const wctx = waterCanvas.getContext('2d')!;
  wctx.fillStyle = '#123d52';
  wctx.fillRect(0, 0, 256, 256);
  wctx.strokeStyle = '#246a88';
  wctx.lineWidth = 3;
  for (let i = 0; i < 24; i++) {
    const wy = i * 12;
    wctx.beginPath();
    wctx.moveTo(0, wy);
    wctx.bezierCurveTo(85, wy + 6, 170, wy - 6, 256, wy);
    wctx.stroke();
  }
  const waterMap = new THREE.CanvasTexture(waterCanvas);
  waterMap.colorSpace = THREE.SRGBColorSpace;
  waterMap.wrapS = THREE.RepeatWrapping;
  waterMap.wrapT = THREE.RepeatWrapping;
  waterMap.repeat.set(3, 12);
  waterMap.anisotropy = maxAnisotropy;

  return {
    groundMap,
    laneStoneMap,
    metalPlateMap,
    turtleShellMap,
    contactShadowMap,
    waterMap,
  };
}
