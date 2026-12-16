'use strict';

/**
 * 程序化 Canvas 贴图、3D 基础/剑气/山影网格与动态刀光/粒子 VBO 缓冲
 */

// --- Procedural Canvas Textures ---
function uploadCanvasTex(canvas, mipmap = true) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  if (mipmap) {
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  } else {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  }
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

function makeArenaFloorTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const ctx = c.getContext('2d');
  const cx = 512, cy = 512;

  // Base slate stone gradient
  const bg = ctx.createRadialGradient(cx, cy, 40, cx, cy, 512);
  bg.addColorStop(0, '#2a3444');
  bg.addColorStop(0.55, '#1e2736');
  bg.addColorStop(0.88, '#151c29');
  bg.addColorStop(1, '#101622');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 1024);

  // Subtle stone noise mottling
  for (let i = 0; i < 2400; i++) {
    const x = Math.random() * 1024, y = Math.random() * 1024;
    const r = rand(4, 24);
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.045)';
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }

  // Concentric stone rings & radial flagstone seams
  ctx.strokeStyle = 'rgba(10, 14, 22, 0.65)';
  ctx.lineWidth = 3;
  const radii = [140, 240, 340, 435, 490];
  for (const r of radii) {
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
  }
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 140, cy + Math.sin(a) * 140);
    ctx.lineTo(cx + Math.cos(a) * 500, cy + Math.sin(a) * 500);
    ctx.stroke();
  }

  // Inlaid Golden Taiji & Bagua Circle
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = 'rgba(222, 184, 98, 0.52)';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(0, 0, 132, 0, TAU); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, 224, 0, TAU); ctx.stroke();
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, 0, 234, 0, TAU); ctx.stroke();

  // Taiji symbol
  ctx.fillStyle = 'rgba(224, 235, 246, 0.15)';
  ctx.beginPath(); ctx.arc(0, 0, 126, -PI/2, PI/2); ctx.arc(0, 63, 63, PI/2, -PI/2, true); ctx.arc(0, -63, 63, PI/2, -PI/2, false); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(6, 10, 18, 0.42)';
  ctx.beginPath(); ctx.arc(0, 0, 126, PI/2, -PI/2); ctx.arc(0, -63, 63, -PI/2, PI/2, false); ctx.arc(0, 63, 63, -PI/2, PI/2, true); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(232, 195, 106, 0.58)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, -63, 63, -PI/2, PI/2); ctx.arc(0, 63, 63, -PI/2, PI/2, true); ctx.stroke();
  ctx.fillStyle = 'rgba(232, 195, 106, 0.65)';
  ctx.beginPath(); ctx.arc(0, -63, 15, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(18, 26, 38, 0.85)';
  ctx.beginPath(); ctx.arc(0, 63, 15, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(232, 195, 106, 0.6)';
  ctx.beginPath(); ctx.arc(0, 63, 15, 0, TAU); ctx.stroke();

  // Eight Trigrams (八卦)
  const trigrams = [
    [1,1,1],[0,1,1],[1,0,1],[0,0,1],
    [1,1,0],[0,1,0],[1,0,0],[0,0,0]
  ];
  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.rotate((i / 8) * TAU);
    ctx.fillStyle = 'rgba(225, 188, 102, 0.48)';
    for (let b = 0; b < 3; b++) {
      const y = -162 - b * 16;
      if (trigrams[i][b]) {
        ctx.fillRect(-30, y, 60, 7);
      } else {
        ctx.fillRect(-30, y, 25, 7);
        ctx.fillRect(5, y, 25, 7);
      }
    }
    ctx.restore();
  }

  // Outer carved gold border
  ctx.strokeStyle = 'rgba(210, 172, 92, 0.35)';
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.arc(0, 0, 468, 0, TAU); ctx.stroke();
  ctx.restore();

  return uploadCanvasTex(c, true);
}

function makeTaijiShieldTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d');
  const cx = 256, cy = 256;
  ctx.clearRect(0, 0, 512, 512);

  // Outer luminous ring
  const g = ctx.createRadialGradient(cx, cy, 40, cx, cy, 245);
  g.addColorStop(0, 'rgba(180, 245, 255, 0.25)');
  g.addColorStop(0.7, 'rgba(120, 215, 255, 0.12)');
  g.addColorStop(0.9, 'rgba(235, 245, 255, 0.65)');
  g.addColorStop(1, 'rgba(235, 245, 255, 0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, 246, 0, TAU); ctx.fill();

  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = 'rgba(240, 252, 255, 0.95)';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(0, 0, 212, 0, TAU); ctx.stroke();
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, 0, 152, 0, TAU); ctx.stroke();

  // Inner S-curve Taiji
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(0, -76, 76, -PI/2, PI/2); ctx.arc(0, 76, 76, -PI/2, PI/2, true); ctx.stroke();
  ctx.fillStyle = 'rgba(255, 244, 210, 0.95)';
  ctx.beginPath(); ctx.arc(0, -76, 14, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(0, 76, 14, 0, TAU); ctx.stroke();

  // 8 rune bars around edge
  ctx.fillStyle = 'rgba(220, 245, 255, 0.9)';
  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.rotate((i / 8) * TAU);
    ctx.fillRect(-20, -192, 40, 5);
    ctx.fillRect(-16, -176, 13, 5);
    ctx.fillRect(3, -176, 13, 5);
    ctx.restore();
  }
  ctx.restore();
  return uploadCanvasTex(c, false);
}

function makeMoonTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d');
  const cx = 256, cy = 256;
  ctx.clearRect(0, 0, 512, 512);
  // Wide atmospheric halo
  const halo = ctx.createRadialGradient(cx, cy, 65, cx, cy, 255);
  halo.addColorStop(0, 'rgba(255, 248, 224, 1)');
  halo.addColorStop(0.36, 'rgba(246, 236, 206, 0.96)');
  halo.addColorStop(0.41, 'rgba(180, 212, 245, 0.42)');
  halo.addColorStop(0.7, 'rgba(110, 155, 210, 0.12)');
  halo.addColorStop(1, 'rgba(70, 110, 165, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle lunar ink craters
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, 98, 0, TAU); ctx.clip();
  for (let i = 0; i < 18; i++) {
    ctx.fillStyle = 'rgba(140, 156, 178, 0.12)';
    ctx.beginPath();
    ctx.arc(cx + rand(-70, 70), cy + rand(-70, 70), rand(10, 32), 0, TAU);
    ctx.fill();
  }
  ctx.restore();
  return uploadCanvasTex(c, false);
}

function makeShadowBlobTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
  g.addColorStop(0, 'rgba(3, 6, 12, 0.72)');
  g.addColorStop(0.52, 'rgba(4, 8, 16, 0.38)');
  g.addColorStop(1, 'rgba(4, 8, 16, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return uploadCanvasTex(c, false);
}

function makeHuashanFloorTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const ctx = c.getContext('2d');
  const cx = 512, cy = 512;

  // Frosted granite mountain peak base (cool alpine stone + crisp snow contrast)
  const bg = ctx.createRadialGradient(cx, cy, 80, cx, cy, 680);
  bg.addColorStop(0, '#324258');
  bg.addColorStop(0.55, '#2b3a50');
  bg.addColorStop(0.86, '#435874');
  bg.addColorStop(1, '#6f89a8');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 1024);

  // Square mountain granite flagstones (8x8 grid)
  ctx.strokeStyle = 'rgba(18, 28, 42, 0.58)';
  ctx.lineWidth = 4;
  const step = 128;
  for (let i = 0; i <= 8; i++) {
    const p = i * step;
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, 1024); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(1024, p); ctx.stroke();
  }

  // Snow patches & wind-swept frost drifts (heavier near edges & corners)
  for (let i = 0; i < 1600; i++) {
    const x = Math.random() * 1024, y = Math.random() * 1024;
    const edgeD = Math.max(Math.abs(x - cx), Math.abs(y - cy)) / 512;
    const snowChance = 0.25 + edgeD * 0.65;
    if (Math.random() > snowChance) continue;
    const r = rand(8, 34 + edgeD * 24);
    const a = rand(0.03, 0.08 + edgeD * 0.14);
    ctx.fillStyle = `rgba(232, 244, 255, ${a.toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.4, r * 0.72, 0.35, 0, TAU);
    ctx.fill();
  }

  // Thick snow blanket along square rim
  const rimSnow = ctx.createLinearGradient(0, 0, 1024, 0);
  rimSnow.addColorStop(0, 'rgba(232, 244, 255, 0.78)');
  rimSnow.addColorStop(0.08, 'rgba(220, 236, 252, 0.18)');
  rimSnow.addColorStop(0.92, 'rgba(220, 236, 252, 0.18)');
  rimSnow.addColorStop(1, 'rgba(232, 244, 255, 0.78)');
  ctx.fillStyle = rimSnow;
  ctx.fillRect(0, 0, 1024, 1024);
  const rimSnowV = ctx.createLinearGradient(0, 0, 0, 1024);
  rimSnowV.addColorStop(0, 'rgba(232, 244, 255, 0.78)');
  rimSnowV.addColorStop(0.08, 'rgba(220, 236, 252, 0.18)');
  rimSnowV.addColorStop(0.92, 'rgba(220, 236, 252, 0.18)');
  rimSnowV.addColorStop(1, 'rgba(232, 244, 255, 0.78)');
  ctx.fillStyle = rimSnowV;
  ctx.fillRect(0, 0, 1024, 1024);

  // Carved silver-ice square inner boundary & Sword-Peak Emblem (华山论剑印)
  ctx.strokeStyle = 'rgba(186, 224, 255, 0.52)';
  ctx.lineWidth = 6;
  ctx.strokeRect(54, 54, 916, 916);
  ctx.lineWidth = 2.5;
  ctx.strokeRect(72, 72, 880, 880);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = 'rgba(190, 232, 255, 0.56)';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(0, 0, 172, 0, TAU); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, 148, 0, TAU); ctx.stroke();
  // Crossed sword silhouette inlay
  for (const ang of [-PI * 0.25, PI * 0.25]) {
    ctx.save();
    ctx.rotate(ang);
    ctx.fillStyle = 'rgba(210, 238, 255, 0.28)';
    ctx.fillRect(-6, -124, 12, 210);
    ctx.fillRect(-34, 48, 68, 10);
    ctx.restore();
  }
  ctx.restore();
  return uploadCanvasTex(c, true);
}

function makeLotusWaterTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const ctx = c.getContext('2d');
  const cx = 512, cy = 512;
  ctx.clearRect(0, 0, 1024, 1024);

  // Translucent dark-jade mirror water (clearer in center so 3D reflections shine sharply!)
  const g = ctx.createRadialGradient(cx, cy, 40, cx, cy, 512);
  g.addColorStop(0.0, 'rgba(14, 48, 64, 0.42)');
  g.addColorStop(0.48, 'rgba(12, 42, 58, 0.48)');
  g.addColorStop(0.80, 'rgba(10, 34, 48, 0.68)');
  g.addColorStop(0.95, 'rgba(14, 30, 42, 0.86)');
  g.addColorStop(1.0, 'rgba(28, 44, 56, 0.95)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, 512, 0, TAU); ctx.fill();

  // Subtle silvery moonlit water shimmer arcs
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, 500, 0, TAU); ctx.clip();
  for (let i = 0; i < 95; i++) {
    const x = rand(60, 964), y = rand(60, 964);
    const w = rand(28, 110);
    ctx.fillStyle = `rgba(160, 236, 245, ${rand(0.015, 0.055).toFixed(3)})`;
    ctx.fillRect(x - w * 0.5, y, w, rand(1.5, 3.2));
  }
  // Delicate lotus-pond inner carved boundary shimmer
  ctx.strokeStyle = 'rgba(130, 224, 220, 0.24)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(cx, cy, 446, 0, TAU); ctx.stroke();
  ctx.strokeStyle = 'rgba(218, 245, 250, 0.16)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, 185, 0, TAU); ctx.stroke();
  ctx.restore();

  return uploadCanvasTex(c, true);
}

function makeImperialFloorTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const ctx = c.getContext('2d');
  const cx = 512, cy = 512;

  // Warm Imperial white-jade & sandstone marble base
  const bg = ctx.createRadialGradient(cx, cy, 60, cx, cy, 680);
  bg.addColorStop(0, '#786655');
  bg.addColorStop(0.55, '#624d3e');
  bg.addColorStop(0.86, '#4d312a');
  bg.addColorStop(1, '#3b1d1c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 1024);

  // Carved marble tiles
  ctx.strokeStyle = 'rgba(34, 16, 14, 0.52)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= 16; i++) {
    const p = i * 64;
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, 1024); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(1024, p); ctx.stroke();
  }

  // Subtle marble grain
  for (let i = 0; i < 1400; i++) {
    const x = Math.random() * 1024, y = Math.random() * 1024;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,240,210,0.025)' : 'rgba(25,8,6,0.035)';
    ctx.beginPath(); ctx.arc(x, y, rand(5, 22), 0, TAU); ctx.fill();
  }

  // Vermilion & Gold Imperial Square Frame (宫廷鎏金回纹擂台边)
  ctx.fillStyle = 'rgba(138, 24, 24, 0.72)';
  ctx.fillRect(28, 28, 968, 44);
  ctx.fillRect(28, 952, 968, 44);
  ctx.fillRect(28, 28, 44, 968);
  ctx.fillRect(952, 28, 44, 968);

  ctx.strokeStyle = 'rgba(242, 198, 92, 0.82)';
  ctx.lineWidth = 6;
  ctx.strokeRect(28, 28, 968, 968);
  ctx.strokeRect(72, 72, 880, 880);
  ctx.lineWidth = 2.5;
  ctx.strokeRect(86, 86, 852, 852);

  // Corner imperial medallions
  for (const [mx, my] of [[116,116],[908,116],[116,908],[908,908]]) {
    ctx.strokeStyle = 'rgba(242, 198, 92, 0.72)';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(mx, my, 24, 0, TAU); ctx.stroke();
    ctx.fillStyle = 'rgba(168, 30, 28, 0.65)';
    ctx.beginPath(); ctx.arc(mx, my, 18, 0, TAU); ctx.fill();
  }

  // Center Crimson-Gold Imperial Tournament Seal (金龙御印擂台圆阵)
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = 'rgba(128, 22, 24, 0.56)';
  ctx.beginPath(); ctx.arc(0, 0, 212, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(246, 206, 98, 0.85)';
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.arc(0, 0, 212, 0, TAU); ctx.stroke();
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, 0, 188, 0, TAU); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, 128, 0, TAU); ctx.stroke();

  // Golden auspicious rays
  for (let i = 0; i < 16; i++) {
    ctx.save();
    ctx.rotate((i / 16) * TAU);
    ctx.fillStyle = 'rgba(245, 202, 92, 0.58)';
    ctx.fillRect(-4, -184, 8, 48);
    ctx.restore();
  }
  // Center golden Taiji
  ctx.strokeStyle = 'rgba(255, 224, 130, 0.88)';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(0, -64, 64, -PI/2, PI/2); ctx.arc(0, 64, 64, -PI/2, PI/2, true); ctx.stroke();
  ctx.fillStyle = 'rgba(255, 224, 130, 0.85)';
  ctx.beginPath(); ctx.arc(0, -64, 14, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(0, 64, 14, 0, TAU); ctx.stroke();
  ctx.restore();

  return uploadCanvasTex(c, true);
}

function makeWaterRippleTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const cx = 128, cy = 128;
  ctx.clearRect(0, 0, 256, 256);

  // Outer crisp silver-aqua water wave crest
  const ring = (r, w, a) => {
    ctx.strokeStyle = `rgba(182, 246, 255, ${a})`;
    ctx.lineWidth = w;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
  };
  ring(108, 7, 0.88);
  ring(92, 4, 0.45);
  ring(72, 3, 0.25);
  return uploadCanvasTex(c, false);
}

const arenaFloorTex = makeArenaFloorTexture();
const huashanFloorTex = makeHuashanFloorTexture();
const lotusWaterTex = makeLotusWaterTexture();
const imperialFloorTex = makeImperialFloorTexture();
const waterRippleTex = makeWaterRippleTexture();
const taijiShieldTex = makeTaijiShieldTexture();
const moonTex = makeMoonTexture();
const shadowBlobTex = makeShadowBlobTexture();

// --- Procedural 3D Mesh Builders ---
function buildMesh(pos, norm, uv, idx, col = null) {
  const vboPos = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vboPos);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pos), gl.STATIC_DRAW);

  const vboNorm = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vboNorm);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(norm), gl.STATIC_DRAW);

  const vboUV = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vboUV);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uv), gl.STATIC_DRAW);

  let vboCol = null;
  if (col) {
    vboCol = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vboCol);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(col), gl.STATIC_DRAW);
  } else {
    const ones = new Float32Array((pos.length / 3) * 4);
    ones.fill(1);
    vboCol = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vboCol);
    gl.bufferData(gl.ARRAY_BUFFER, ones, gl.STATIC_DRAW);
  }

  const ibo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
  return { vboPos, vboNorm, vboUV, vboCol, ibo, count: idx.length };
}

function createBoxMesh() {
  const p = [], n = [], u = [], idx = [];
  const faces = [
    [[0,0,1], [[-0.5,-0.5,0.5],[0.5,-0.5,0.5],[0.5,0.5,0.5],[-0.5,0.5,0.5]]],
    [[0,0,-1], [[0.5,-0.5,-0.5],[-0.5,-0.5,-0.5],[-0.5,0.5,-0.5],[0.5,0.5,-0.5]]],
    [[0,1,0], [[-0.5,0.5,0.5],[0.5,0.5,0.5],[0.5,0.5,-0.5],[-0.5,0.5,-0.5]]],
    [[0,-1,0], [[-0.5,-0.5,-0.5],[0.5,-0.5,-0.5],[0.5,-0.5,0.5],[-0.5,-0.5,0.5]]],
    [[1,0,0], [[0.5,-0.5,0.5],[0.5,-0.5,-0.5],[0.5,0.5,-0.5],[0.5,0.5,0.5]]],
    [[-1,0,0], [[-0.5,-0.5,-0.5],[-0.5,-0.5,0.5],[-0.5,0.5,0.5],[-0.5,0.5,-0.5]]]
  ];
  let base = 0;
  for (const [norm, verts] of faces) {
    const uvs = [[0,0],[1,0],[1,1],[0,1]];
    for (let i = 0; i < 4; i++) {
      p.push(...verts[i]); n.push(...norm); u.push(...uvs[i]);
    }
    idx.push(base, base+1, base+2, base, base+2, base+3);
    base += 4;
  }
  return buildMesh(p, n, u, idx);
}

function createCylinderMesh(rTop = 0.5, rBot = 0.5, segs = 14, capped = true) {
  const p = [], n = [], u = [], idx = [];
  const slope = (rBot - rTop);
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, a = t * TAU;
    const ca = Math.cos(a), sa = Math.sin(a);
    const nl = Math.hypot(ca, slope, sa) || 1;
    const nx = ca / nl, ny = slope / nl, nz = sa / nl;
    p.push(ca * rTop, 0.5, sa * rTop); n.push(nx, ny, nz); u.push(t, 1);
    p.push(ca * rBot, -0.5, sa * rBot); n.push(nx, ny, nz); u.push(t, 0);
  }
  for (let i = 0; i < segs; i++) {
    const b = i * 2;
    idx.push(b, b+1, b+3, b, b+3, b+2);
  }
  if (capped) {
    // Top cap
    let cIdx = p.length / 3;
    p.push(0, 0.5, 0); n.push(0, 1, 0); u.push(0.5, 0.5);
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * TAU;
      p.push(Math.cos(a)*rTop, 0.5, Math.sin(a)*rTop);
      n.push(0, 1, 0);
      u.push(0.5 + Math.cos(a)*0.5, 0.5 + Math.sin(a)*0.5);
    }
    for (let i = 0; i < segs; i++) idx.push(cIdx, cIdx + 2 + i, cIdx + 1 + i);
    // Bottom cap
    cIdx = p.length / 3;
    p.push(0, -0.5, 0); n.push(0, -1, 0); u.push(0.5, 0.5);
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * TAU;
      p.push(Math.cos(a)*rBot, -0.5, Math.sin(a)*rBot);
      n.push(0, -1, 0);
      u.push(0.5 + Math.cos(a)*0.5, 0.5 + Math.sin(a)*0.5);
    }
    for (let i = 0; i < segs; i++) idx.push(cIdx, cIdx + 1 + i, cIdx + 2 + i);
  }
  return buildMesh(p, n, u, idx);
}

function createSphereMesh(lat = 10, lon = 14) {
  const p = [], n = [], u = [], idx = [];
  for (let y = 0; y <= lat; y++) {
    const v = y / lat, phi = v * PI;
    for (let x = 0; x <= lon; x++) {
      const uu = x / lon, theta = uu * TAU;
      const sx = Math.sin(phi) * Math.cos(theta);
      const sy = Math.cos(phi);
      const sz = Math.sin(phi) * Math.sin(theta);
      p.push(sx * 0.5, sy * 0.5, sz * 0.5);
      n.push(sx, sy, sz);
      u.push(uu, v);
    }
  }
  for (let y = 0; y < lat; y++) {
    for (let x = 0; x < lon; x++) {
      const a = y * (lon + 1) + x;
      const b = a + lon + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return buildMesh(p, n, u, idx);
}

function createTorusMesh(major = 1.0, minor = 0.08, segMaj = 32, segMin = 8) {
  const p = [], n = [], u = [], idx = [];
  for (let i = 0; i <= segMaj; i++) {
    const u0 = i / segMaj, a = u0 * TAU;
    const ca = Math.cos(a), sa = Math.sin(a);
    for (let j = 0; j <= segMin; j++) {
      const v0 = j / segMin, b = v0 * TAU;
      const cb = Math.cos(b), sb = Math.sin(b);
      const r = major + minor * cb;
      p.push(r * ca, minor * sb, r * sa);
      n.push(cb * ca, sb, cb * sa);
      u.push(u0, v0);
    }
  }
  for (let i = 0; i < segMaj; i++) {
    for (let j = 0; j < segMin; j++) {
      const a = i * (segMin + 1) + j;
      const b = a + segMin + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return buildMesh(p, n, u, idx);
}

function createQuadMesh() {
  const p = [-0.5,-0.5,0, 0.5,-0.5,0, 0.5,0.5,0, -0.5,0.5,0];
  const n = [0,0,1, 0,0,1, 0,0,1, 0,0,1];
  const u = [0,1, 1,1, 1,0, 0,0];
  const idx = [0,1,2, 0,2,3];
  return buildMesh(p, n, u, idx);
}

// Custom 3D Crescent Sword-Qi Wave Mesh (curved vertical/tilted blade arc!)
function createCrescentWaveMesh(segs = 22) {
  const p = [], n = [], u = [], c = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs; // 0..1 along arc
    const ang = (t - 0.5) * PI * 0.92;
    const taper = Math.sin(t * PI); // 0 at tips, 1 at center
    const outerR = 1.45;
    const innerR = outerR - (0.58 * Math.pow(taper, 0.65) + 0.04);
    const thick = 0.09 * taper;

    const ox = Math.sin(ang) * outerR;
    const oz = Math.cos(ang) * outerR - 0.65;
    const ix = Math.sin(ang) * innerR;
    const iz = Math.cos(ang) * innerR - 0.65;

    // 3 rings per slice: outer razor edge, mid ridge +y/-y, inner trailing tail
    // Top surface outer->inner
    p.push(ox, 0, oz); n.push(Math.sin(ang), 0.2, Math.cos(ang)); u.push(t, 0.5); c.push(1, 1, 1, taper);
    p.push((ox+ix)*0.55, thick, (oz+iz)*0.55); n.push(0, 1, 0); u.push(t, 0.25); c.push(1, 0.92, 0.72, taper);
    p.push(ix, 0, iz); n.push(-Math.sin(ang), 0, -Math.cos(ang)); u.push(t, 0.0); c.push(1, 0.6, 0.25, taper * 0.2);
    p.push((ox+ix)*0.55, -thick, (oz+iz)*0.55); n.push(0, -1, 0); u.push(t, 0.75); c.push(1, 0.92, 0.72, taper);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 4, b = (i + 1) * 4;
    idx.push(a, a+1, b+1, a, b+1, b);
    idx.push(a+1, a+2, b+2, a+1, b+2, b+1);
    idx.push(a, b, b+3, a, b+3, a+3);
    idx.push(a+3, b+3, b+2, a+3, b+2, a+2);
  }
  return buildMesh(p, n, u, idx, c);
}

// Helical Wind-Drill Cone for 突刺 (Thrust)
function createDrillConeMesh(segs = 20) {
  const p = [], n = [], u = [], c = [], idx = [];
  const rings = 8;
  for (let r = 0; r <= rings; r++) {
    const v = r / rings; // 0 = sharp tip (+Z), 1 = wide back (-Z)
    const z = 1.6 - v * 3.0;
    const rad = Math.pow(v, 0.75) * 0.68;
    const twist = v * PI * 2.5;
    for (let s = 0; s <= segs; s++) {
      const uu = s / segs, a = uu * TAU + twist;
      const ca = Math.cos(a), sa = Math.sin(a);
      p.push(ca * rad, sa * rad, z);
      n.push(ca, sa, 0.3);
      u.push(uu * 2, v);
      const alpha = (1.0 - v) * smoothstep(v * 5.0);
      c.push(1, 1, 1, alpha);
    }
  }
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const a = r * (segs + 1) + s;
      const b = a + segs + 1;
      idx.push(a, b, a+1, b, b+1, a+1);
    }
  }
  return buildMesh(p, n, u, idx, c);
}

// Mountain Ring Silhouette Mesh
function createMountainRingMesh() {
  const p = [], n = [], u = [], idx = [];
  const segs = 72;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, a = t * TAU;
    const dist = 54 + Math.sin(a * 3.0) * 6;
    const h = 7 + Math.abs(Math.sin(a * 5.0 + 0.6)) * 18 + Math.abs(Math.cos(a * 9.0 - 0.4)) * 9;
    const ca = Math.cos(a), sa = Math.sin(a);
    p.push(ca * dist, -12, sa * dist); n.push(-ca, 0.2, -sa); u.push(t, 0);
    p.push(ca * dist, h, sa * dist); n.push(-ca, 0.4, -sa); u.push(t, 1);
  }
  for (let i = 0; i < segs; i++) {
    const b = i * 2;
    idx.push(b, b+2, b+3, b, b+3, b+1);
  }
  return buildMesh(p, n, u, idx);
}

function createFlatDiscMesh(radius = 14.5, segs = 56) {
  const p = [0, 0, 0], n = [0, 1, 0], u = [0.5, 0.5], idx = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * TAU;
    const ca = Math.cos(a), sa = Math.sin(a);
    p.push(ca * radius, 0, sa * radius);
    n.push(0, 1, 0);
    u.push(0.5 + ca * 0.5, 0.5 + sa * 0.5);
  }
  for (let i = 0; i < segs; i++) idx.push(0, i + 2, i + 1);
  return buildMesh(p, n, u, idx);
}

const MESH = {
  box: createBoxMesh(),
  cyl: createCylinderMesh(0.5, 0.5, 14, true),
  taperCyl: createCylinderMesh(0.32, 0.52, 12, true),
  coneHat: createCylinderMesh(0.05, 0.65, 20, true),
  blade: createCylinderMesh(0.14, 0.02, 4, true),
  sphere: createSphereMesh(10, 14),
  torus: createTorusMesh(1.0, 0.06, 32, 8),
  thickTorus: createTorusMesh(1.0, 0.12, 28, 8),
  quad: createQuadMesh(),
  arenaDisc: createCylinderMesh(14.0, 14.3, 48, true),
  waterDisc: createFlatDiscMesh(14.6, 56),
  lotusLeaf: createFlatDiscMesh(0.5, 18),
  crescent: createCrescentWaveMesh(22),
  drill: createDrillConeMesh(18),
  mountains: createMountainRingMesh()
};

// Dynamic Ribbon Mesh Buffer (for 3D Sword Trails & Flowing Ribbons)
const MAX_RIBBON_VERTS = 400;
const ribbonPosArr = new Float32Array(MAX_RIBBON_VERTS * 3);
const ribbonNormArr = new Float32Array(MAX_RIBBON_VERTS * 3);
const ribbonUVArr = new Float32Array(MAX_RIBBON_VERTS * 2);
const ribbonColArr = new Float32Array(MAX_RIBBON_VERTS * 4);
const ribbonVBO = {
  pos: gl.createBuffer(),
  norm: gl.createBuffer(),
  uv: gl.createBuffer(),
  col: gl.createBuffer()
};

// Dynamic Particle Buffer (up to 1800 3D particles)
const MAX_PARTICLES = 1800;
const partPosArr = new Float32Array(MAX_PARTICLES * 3);
const partSizeArr = new Float32Array(MAX_PARTICLES);
const partColArr = new Float32Array(MAX_PARTICLES * 4);
const partTypeArr = new Float32Array(MAX_PARTICLES);
const partVBO = {
  pos: gl.createBuffer(),
  size: gl.createBuffer(),
  col: gl.createBuffer(),
  type: gl.createBuffer()
};

