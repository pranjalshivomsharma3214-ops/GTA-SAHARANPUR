import * as THREE from 'three';

export interface ProceduralTexturePack {
  asphalt: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  asphaltNormal: THREE.CanvasTexture;
  sidewalk: THREE.CanvasTexture;
  sidewalkNormal: THREE.CanvasTexture;
  grass: THREE.CanvasTexture;
  sandstone: THREE.CanvasTexture;
  sandstoneBump: THREE.CanvasTexture;
  sandstoneRoughness: THREE.CanvasTexture;
  sandstoneNormal: THREE.CanvasTexture;
  plasterCream: THREE.CanvasTexture;
  brick: THREE.CanvasTexture;
  brickNormal: THREE.CanvasTexture;
  bark: THREE.CanvasTexture;
  barkNormal: THREE.CanvasTexture;
  cloudPuff: THREE.CanvasTexture;
  facadeWarm: THREE.CanvasTexture;
  facadeBlue: THREE.CanvasTexture;
  facadeOchre: THREE.CanvasTexture;
  facadeTerracotta: THREE.CanvasTexture;
  clockFace: THREE.CanvasTexture;
  plateUP11: THREE.CanvasTexture;
  platePolice: THREE.CanvasTexture;
  woodCarved: THREE.CanvasTexture;
  signBoards: THREE.CanvasTexture[];
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Convert a grayscale heightfield canvas into a true tangent-space RGB Normal Map
 * using a wrapping 3x3 Sobel kernel. Always exported in linear (NoColorSpace).
 */
function buildNormalMapFromHeight(
  heightCanvas: HTMLCanvasElement,
  strength: number,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const srcCtx = heightCanvas.getContext('2d')!;
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const [outC, outCtx] = makeCanvas(w, h);
  const dst = outCtx.createImageData(w, h);
  const out = dst.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);

      const idx = (y * w + x) * 4;
      out[idx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }
  outCtx.putImageData(dst, 0, 0);
  return finalizeTexture(outC, false, anisotropy, repeatX, repeatY);
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createFacadeTexture(
  baseHex: string,
  trimHex: string,
  shutterHex: string,
  windowLitHex: string,
  anisotropy: number,
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle plaster grain
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const alpha = Math.random() * 0.06;
    ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(20,14,10,${alpha})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Horizontal cornice bands
  const floors = 3;
  const floorH = 512 / floors;
  for (let f = 0; f < floors; f++) {
    const y = f * floorH;
    ctx.fillStyle = trimHex;
    ctx.fillRect(0, y, 512, 12);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(0, y + 12, 512, 6);

    // 4 Windows or ground shutters per floor
    for (let col = 0; col < 4; col++) {
      const wx = 26 + col * 122;
      if (f === floors - 1) {
        // Ground floor Indian shop rolling shutter
        ctx.fillStyle = shutterHex;
        ctx.fillRect(wx - 4, y + 36, 94, 126);
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        for (let s = 0; s < 14; s++) {
          ctx.fillRect(wx - 4, y + 40 + s * 9, 94, 2);
        }
        ctx.strokeStyle = trimHex;
        ctx.lineWidth = 5;
        ctx.strokeRect(wx - 4, y + 36, 94, 126);
      } else {
        // Upper floor arched/framed windows
        ctx.fillStyle = 'rgba(15,23,34,0.85)';
        ctx.fillRect(wx + 4, y + 38, 76, 86);
        // Subtle warm interior reflection
        const grad = ctx.createLinearGradient(wx, y + 38, wx + 76, y + 124);
        grad.addColorStop(0, windowLitHex);
        grad.addColorStop(0.55, 'rgba(30,41,59,0.72)');
        grad.addColorStop(1, 'rgba(15,23,42,0.92)');
        ctx.fillStyle = grad;
        ctx.fillRect(wx + 9, y + 43, 66, 76);

        // Mullions
        ctx.fillStyle = trimHex;
        ctx.fillRect(wx + 40, y + 42, 4, 78);
        ctx.fillRect(wx + 8, y + 78, 68, 4);
        ctx.strokeStyle = trimHex;
        ctx.lineWidth = 6;
        ctx.strokeRect(wx + 4, y + 38, 76, 86);
        // Sill
        ctx.fillStyle = trimHex;
        ctx.fillRect(wx - 4, y + 124, 92, 10);
      }
    }
  }

  return finalizeTexture(c, true, anisotropy, 1, 1);
}

function createSignBoard(
  bg: string,
  border: string,
  title: string,
  sub: string,
  textColor: string,
  anisotropy: number,
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 128);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);

  ctx.strokeStyle = border;
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 500, 116);

  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 42px sans-serif';
  ctx.fillText(title, 256, 50);

  ctx.fillStyle = border;
  ctx.font = '600 22px sans-serif';
  ctx.fillText(sub, 256, 94);

  const tex = finalizeTexture(c, true, anisotropy, 1, 1);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTexturePack {
  const aniso = Math.max(1, Math.min(8, maxAnisotropy));
  const created: THREE.CanvasTexture[] = [];

  // 1. Asphalt Road + Bump
  const [asphC, asphCtx] = makeCanvas(512, 512);
  asphCtx.fillStyle = '#2d3138';
  asphCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 18000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 30 + Math.floor(Math.random() * 34);
    asphCtx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    asphCtx.fillRect(x, y, 2, 2);
  }
  // Tire wear tracks
  asphCtx.fillStyle = 'rgba(15,17,20,0.22)';
  asphCtx.fillRect(90, 0, 48, 512);
  asphCtx.fillRect(374, 0, 48, 512);
  const asphalt = finalizeTexture(asphC, true, aniso, 1, 1);
  created.push(asphalt);

  const [asphBC, asphBCtx] = makeCanvas(256, 256);
  asphBCtx.fillStyle = '#808080';
  asphBCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    const v = 85 + Math.floor(Math.random() * 90);
    asphBCtx.fillStyle = `rgb(${v},${v},${v})`;
    asphBCtx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  const asphaltBump = finalizeTexture(asphBC, false, aniso, 2, 2);
  created.push(asphaltBump);

  // Asphalt roughness map (darker tire wear tracks = shinier specular, coarse aggregate = rougher)
  const [asphRC, asphRCtx] = makeCanvas(256, 256);
  asphRCtx.fillStyle = '#cfcfcf';
  asphRCtx.fillRect(0, 0, 256, 256);
  asphRCtx.fillStyle = '#929292';
  asphRCtx.fillRect(42, 0, 28, 256);
  asphRCtx.fillRect(186, 0, 28, 256);
  for (let i = 0; i < 6500; i++) {
    const v = 160 + Math.floor(Math.random() * 80);
    asphRCtx.fillStyle = `rgb(${v},${v},${v})`;
    asphRCtx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  const asphaltRoughness = finalizeTexture(asphRC, false, aniso, 2, 2);
  created.push(asphaltRoughness);

  // 2. Sidewalk interlocking tiles
  const [swC, swCtx] = makeCanvas(256, 256);
  swCtx.fillStyle = '#b4a595';
  swCtx.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 8; r++) {
    for (let col = 0; col < 8; col++) {
      const shade = (r + col) % 2 === 0 ? '#c3b29f' : '#a89685';
      swCtx.fillStyle = shade;
      swCtx.fillRect(col * 32 + 2, r * 32 + 2, 28, 28);
    }
  }
  const sidewalk = finalizeTexture(swC, true, aniso, 6, 6);
  created.push(sidewalk);

  // 3. Park Grass
  const [gC, gCtx] = makeCanvas(256, 256);
  gCtx.fillStyle = '#3f6a34';
  gCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 8000; i++) {
    const r = 45 + Math.floor(Math.random() * 38);
    const g = 88 + Math.floor(Math.random() * 52);
    const b = 34 + Math.floor(Math.random() * 24);
    gCtx.fillStyle = `rgb(${r},${g},${b})`;
    gCtx.fillRect(Math.random() * 256, Math.random() * 256, 2, 4);
  }
  const grass = finalizeTexture(gC, true, aniso, 8, 8);
  created.push(grass);

  // 4. Saharanpur Red Sandstone (Ghanta Ghar / Heritage)
  const [ssC, ssCtx] = makeCanvas(512, 512);
  ssCtx.fillStyle = '#9e4736';
  ssCtx.fillRect(0, 0, 512, 512);
  for (let row = 0; row < 16; row++) {
    const offset = row % 2 === 0 ? 0 : 32;
    for (let col = -1; col < 9; col++) {
      const hueShift = (Math.random() - 0.5) * 20;
      const r = Math.min(220, Math.max(110, Math.round(158 + hueShift)));
      const g = Math.min(120, Math.max(50, Math.round(72 + hueShift * 0.5)));
      const b = Math.min(90, Math.max(38, Math.round(54 + hueShift * 0.4)));
      ssCtx.fillStyle = `rgb(${r},${g},${b})`;
      ssCtx.fillRect(col * 64 + offset + 2, row * 32 + 2, 60, 28);
    }
  }
  const sandstone = finalizeTexture(ssC, true, aniso, 2, 2);
  created.push(sandstone);

  const [ssBC, ssBCtx] = makeCanvas(256, 256);
  ssBCtx.fillStyle = '#909090';
  ssBCtx.fillRect(0, 0, 256, 256);
  ssBCtx.strokeStyle = '#383838';
  ssBCtx.lineWidth = 3;
  for (let row = 0; row < 8; row++) {
    const y = row * 32;
    ssBCtx.beginPath();
    ssBCtx.moveTo(0, y);
    ssBCtx.lineTo(256, y);
    ssBCtx.stroke();
    const offset = row % 2 === 0 ? 0 : 16;
    for (let col = 0; col < 8; col++) {
      const x = (col * 32 + offset) % 256;
      ssBCtx.beginPath();
      ssBCtx.moveTo(x, y);
      ssBCtx.lineTo(x, y + 32);
      ssBCtx.stroke();
    }
  }
  const sandstoneBump = finalizeTexture(ssBC, false, aniso, 2, 2);
  created.push(sandstoneBump);

  const [ssRC, ssRCtx] = makeCanvas(256, 256);
  ssRCtx.fillStyle = '#c8c8c8';
  ssRCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4500; i++) {
    const v = 155 + Math.floor(Math.random() * 90);
    ssRCtx.fillStyle = `rgb(${v},${v},${v})`;
    ssRCtx.fillRect(Math.random() * 256, Math.random() * 256, 3, 2);
  }
  const sandstoneRoughness = finalizeTexture(ssRC, false, aniso, 2, 2);
  created.push(sandstoneRoughness);

  // 5. Cream Heritage Plaster
  const [pcC, pcCtx] = makeCanvas(256, 256);
  pcCtx.fillStyle = '#efe0c8';
  pcCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4000; i++) {
    const a = Math.random() * 0.06;
    pcCtx.fillStyle = Math.random() > 0.5 ? `rgba(255,250,240,${a})` : `rgba(120,90,65,${a})`;
    pcCtx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  const plasterCream = finalizeTexture(pcC, true, aniso, 1, 1);
  created.push(plasterCream);

  // 6. Brick
  const [brC, brCtx] = makeCanvas(256, 256);
  brCtx.fillStyle = '#5c4b42';
  brCtx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 12; row++) {
    const off = row % 2 === 0 ? 0 : 16;
    for (let col = -1; col < 9; col++) {
      const rr = 148 + Math.floor(Math.random() * 34);
      const gg = 66 + Math.floor(Math.random() * 20);
      const bb = 48 + Math.floor(Math.random() * 14);
      brCtx.fillStyle = `rgb(${rr},${gg},${bb})`;
      brCtx.fillRect(col * 32 + off + 1, row * 21.33 + 1, 30, 19);
    }
  }
  const brick = finalizeTexture(brC, true, aniso, 2, 2);
  created.push(brick);

  // 7. Indian Building Facades
  const facadeWarm = createFacadeTexture('#d9c2a3', '#f5ebd8', '#52606d', 'rgba(251,191,36,0.45)', aniso);
  const facadeBlue = createFacadeTexture('#8cb3c9', '#eef4f8', '#3e4c59', 'rgba(186,230,253,0.4)', aniso);
  const facadeOchre = createFacadeTexture('#d9a760', '#f5e1bf', '#604b38', 'rgba(253,224,71,0.45)', aniso);
  const facadeTerracotta = createFacadeTexture('#c27b60', '#f0dfd1', '#4a5568', 'rgba(251,146,60,0.42)', aniso);
  created.push(facadeWarm, facadeBlue, facadeOchre, facadeTerracotta);

  // 8. Ghanta Ghar Clock Face
  const [cfC, cfCtx] = makeCanvas(512, 512);
  cfCtx.fillStyle = '#fef6e4';
  cfCtx.beginPath();
  cfCtx.arc(256, 256, 248, 0, Math.PI * 2);
  cfCtx.fill();
  cfCtx.strokeStyle = '#3b2416';
  cfCtx.lineWidth = 18;
  cfCtx.stroke();
  cfCtx.strokeStyle = '#b45309';
  cfCtx.lineWidth = 6;
  cfCtx.beginPath();
  cfCtx.arc(256, 256, 214, 0, Math.PI * 2);
  cfCtx.stroke();

  const romans = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  cfCtx.fillStyle = '#1f140d';
  cfCtx.font = 'bold 42px Georgia, serif';
  cfCtx.textAlign = 'center';
  cfCtx.textBaseline = 'middle';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const x = 256 + Math.cos(a) * 168;
    const y = 256 + Math.sin(a) * 168;
    cfCtx.fillText(romans[i], x, y);
  }
  for (let m = 0; m < 60; m++) {
    const a = (m / 60) * Math.PI * 2 - Math.PI / 2;
    const r1 = m % 5 === 0 ? 198 : 206;
    const r2 = 214;
    cfCtx.strokeStyle = '#291a10';
    cfCtx.lineWidth = m % 5 === 0 ? 5 : 2;
    cfCtx.beginPath();
    cfCtx.moveTo(256 + Math.cos(a) * r1, 256 + Math.sin(a) * r1);
    cfCtx.lineTo(256 + Math.cos(a) * r2, 256 + Math.sin(a) * r2);
    cfCtx.stroke();
  }
  const clockFace = finalizeTexture(cfC, true, aniso, 1, 1);
  created.push(clockFace);

  // 9. UP-11 Saharanpur Number Plates
  const makePlate = (bg: string, stripe: string, code: string) => {
    const [c, ctx] = makeCanvas(256, 64);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = stripe;
    ctx.fillRect(0, 0, 28, 64);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('IND', 14, 42);
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 252, 60);
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 31px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(code, 142, 34);
    const t = finalizeTexture(c, true, aniso, 1, 1);
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    created.push(t);
    return t;
  };
  const plateUP11 = makePlate('#f8fafc', '#1d4ed8', 'UP 11 AK 0006');
  const platePolice = makePlate('#f8fafc', '#dc2626', 'UP 11 G 1120');

  // 10. Saharanpur Carved Wood texture
  const [wcC, wcCtx] = makeCanvas(256, 256);
  wcCtx.fillStyle = '#6f4024';
  wcCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 60; i++) {
    wcCtx.fillStyle = i % 2 === 0 ? 'rgba(42,20,8,0.28)' : 'rgba(166,104,58,0.22)';
    wcCtx.fillRect(0, i * 4.3, 256, 2);
  }
  wcCtx.strokeStyle = '#3b1f0e';
  wcCtx.lineWidth = 6;
  wcCtx.strokeRect(14, 14, 228, 228);
  wcCtx.beginPath();
  wcCtx.arc(128, 128, 62, 0, Math.PI * 2);
  wcCtx.stroke();
  const woodCarved = finalizeTexture(wcC, true, aniso, 2, 2);
  created.push(woodCarved);

  // 11. Authentic Saharanpur Signboards (Original + 6 New Requested Real Areas + Bus!)
  const signBoards = [
    createSignBoard('#7f1d1d', '#fbbf24', 'घंटा घर चौक', 'GHANTA GHAR · SAHARANPUR', '#fef3c7', aniso),
    createSignBoard('#451a03', '#f59e0b', 'WOOD CRAFT BAZAR', 'सहारनपुर लकड़ी बाज़ार', '#fde68a', aniso),
    createSignBoard('#0c4a6e', '#38bdf8', 'SAHARANPUR JN.', 'सहारनपुर जंक्शन · UP-11', '#e0f2fe', aniso),
    createSignBoard('#14532d', '#4ade80', 'COMPANY BAGH', 'कंपनी बाग · GANDHI PARK', '#dcfce7', aniso),
    createSignBoard('#7c2d12', '#fb923c', 'SHARMA CHAI JUNCTION', 'गरम चाय · समोसा · नाश्ता', '#ffedd5', aniso),
    createSignBoard('#1e1b4b', '#eab308', 'UP-11 AUTO GARAGE', 'CAR MODIFY · SERVICE', '#fef08a', aniso),
    createSignBoard('#1d4ed8', '#facc15', 'BHARAT FUEL', 'PETROL · DIESEL · AIR', '#ffffff', aniso),
    createSignBoard('#3f1d38', '#f472b6', 'BADA BAZAR', 'बड़ा बाज़ार · SAHARANPUR', '#fce7f3', aniso),
    // 8..14: New Real Saharanpur Districts & Landmarks!
    createSignBoard('#9a3412', '#fde047', 'श्री हरि मंदिर', 'SHRI HARI MANDIR · SAHARANPUR', '#fef9c3', aniso),
    createSignBoard('#1e3a8a', '#ef4444', 'पुलिस लाइन · UP-11', 'SAHARANPUR POLICE LINE HQ', '#ffffff', aniso),
    createSignBoard('#065f46', '#6ee7b7', 'AVAS VIKAS COLONY', 'आवास विकास · SECTOR 1–3', '#ecfdf5', aniso),
    createSignBoard('#701a75', '#f0abfc', 'SHARDA NAGAR', 'शारदा नगर · MAIN BAZAR', '#fdf4ff', aniso),
    createSignBoard('#0f766e', '#99f6e4', 'VINOD VIHAR', 'विनोद विहार · SAHARANPUR', '#f0fdfa', aniso),
    createSignBoard('#14532d', '#facc15', 'MALHIPUR ROAD →', 'मल्हीपुर रोड · HIGHWAY LINK', '#fefce8', aniso),
    createSignBoard('#991b1b', '#fef08a', 'UP ROADWAYS EXPRESS', 'सहारनपुर → दिल्ली / देहरादून', '#ffffff', aniso),
  ];
  created.push(...signBoards);

  // 12. Soft Contact Shadow Radial Texture
  const [csC, csCtx] = makeCanvas(128, 128);
  const grad = csCtx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0,0,0,0.68)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  csCtx.fillStyle = grad;
  csCtx.fillRect(0, 0, 128, 128);
  const contactShadow = finalizeTexture(csC, true, aniso, 1, 1);
  contactShadow.wrapS = THREE.ClampToEdgeWrapping;
  contactShadow.wrapT = THREE.ClampToEdgeWrapping;
  created.push(contactShadow);

  // 13. Soft Volumetric Cloud Puff Texture (multi-lobe organic cloud)
  const [clC, clCtx] = makeCanvas(256, 256);
  clCtx.clearRect(0, 0, 256, 256);
  const lobes: Array<[number, number, number, number]> = [
    [128, 128, 92, 0.42],
    [90, 140, 68, 0.34],
    [168, 138, 70, 0.34],
    [118, 96, 62, 0.32],
    [152, 102, 56, 0.28],
    [66, 152, 48, 0.2],
    [192, 150, 48, 0.2],
  ];
  for (const [lx, ly, lr, op] of lobes) {
    const cg = clCtx.createRadialGradient(lx, ly, lr * 0.12, lx, ly, lr);
    cg.addColorStop(0, `rgba(255,255,255,${op})`);
    cg.addColorStop(0.55, `rgba(248,250,252,${op * 0.55})`);
    cg.addColorStop(1, 'rgba(255,255,255,0)');
    clCtx.fillStyle = cg;
    clCtx.beginPath();
    clCtx.arc(lx, ly, lr, 0, Math.PI * 2);
    clCtx.fill();
  }
  const cloudPuff = finalizeTexture(clC, true, aniso, 1, 1);
  cloudPuff.wrapS = THREE.ClampToEdgeWrapping;
  cloudPuff.wrapT = THREE.ClampToEdgeWrapping;
  created.push(cloudPuff);

  // 14. Tree Bark Albedo + Height -> Sobel Tangent-Space Normal Map
  const [bkC, bkCtx] = makeCanvas(256, 256);
  const [bkH, bkHCtx] = makeCanvas(256, 256);
  bkCtx.fillStyle = '#4e3524';
  bkCtx.fillRect(0, 0, 256, 256);
  bkHCtx.fillStyle = '#707070';
  bkHCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 95; i++) {
    const bx = Math.random() * 256;
    const bw = 2 + Math.random() * 7;
    const dark = Math.random() > 0.35;
    bkCtx.fillStyle = dark ? 'rgba(32,19,11,0.52)' : 'rgba(116,82,56,0.34)';
    bkCtx.fillRect(bx, 0, bw, 256);
    bkHCtx.fillStyle = dark ? 'rgba(28,28,28,0.65)' : 'rgba(218,218,218,0.5)';
    bkHCtx.fillRect(bx, 0, bw, 256);
    // Horizontal knots/cracks
    const ky = Math.random() * 256;
    bkCtx.fillStyle = 'rgba(24,14,8,0.45)';
    bkCtx.fillRect(bx - 3, ky, bw + 6, 2);
    bkHCtx.fillStyle = 'rgba(15,15,15,0.6)';
    bkHCtx.fillRect(bx - 3, ky, bw + 6, 3);
  }
  const bark = finalizeTexture(bkC, true, aniso, 1, 2);
  const barkNormal = buildNormalMapFromHeight(bkH, 2.8, aniso, 1, 2);
  created.push(bark, barkNormal);

  // 15. True Tangent-Space Normal Maps derived from Asphalt, Sandstone, Sidewalk & Brick heightfields!
  const asphaltNormal = buildNormalMapFromHeight(asphaltBump.image as HTMLCanvasElement, 2.2, aniso, 1, 1);
  const sandstoneNormal = buildNormalMapFromHeight(sandstoneBump.image as HTMLCanvasElement, 2.6, aniso, 2, 2);
  const sidewalkNormal = buildNormalMapFromHeight(sidewalk.image as HTMLCanvasElement, 1.8, aniso, 28, 28);
  const brickNormal = buildNormalMapFromHeight(brick.image as HTMLCanvasElement, 2.1, aniso, 2, 2);
  created.push(asphaltNormal, sandstoneNormal, sidewalkNormal, brickNormal);

  return {
    asphalt,
    asphaltBump,
    asphaltRoughness,
    asphaltNormal,
    sidewalk,
    sidewalkNormal,
    grass,
    sandstone,
    sandstoneBump,
    sandstoneRoughness,
    sandstoneNormal,
    plasterCream,
    brick,
    brickNormal,
    bark,
    barkNormal,
    facadeWarm,
    facadeBlue,
    facadeOchre,
    facadeTerracotta,
    clockFace,
    plateUP11,
    platePolice,
    woodCarved,
    signBoards,
    contactShadow,
    cloudPuff,
    dispose: () => {
      for (const t of created) t.dispose();
    },
  };
}
