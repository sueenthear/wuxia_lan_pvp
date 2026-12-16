'use strict';

/**
 * 静态擂台竹林灯笼布景与 3D 特效池（粒子、震荡波、残影、刀光、飘带、动态点光源）
 */

const bambooStalks = [];
for (let i = 0; i < 52; i++) {
  const a = (i / 52) * TAU + rand(-0.04, 0.04);
  // Leave a slight opening toward the moon (+Z)
  if (Math.abs(normAngle(a - 0)) < 0.22 && i % 2 === 0) continue;
  const dist = rand(14.6, 22.5);
  const h = rand(9.5, 18.5);
  const r = rand(0.11, 0.19);
  const leanX = rand(-0.08, 0.08), leanZ = rand(-0.08, 0.08);
  const leaves = [];
  for (let k = 0; k < 4; k++) {
    leaves.push({
      y: h * rand(0.45, 0.94),
      ang: rand(0, TAU),
      scale: rand(0.8, 1.5)
    });
  }
  bambooStalks.push({ x: Math.sin(a) * dist, z: Math.cos(a) * dist, h, r, leanX, leanZ, leaves });
}

const lanterns = [];
for (let i = 0; i < 6; i++) {
  const a = (i / 6) * TAU + PI / 6;
  const dist = 13.15;
  lanterns.push({
    x: Math.sin(a) * dist,
    y: 2.35,
    z: Math.cos(a) * dist,
    phase: i * 1.37
  });
}

// 华山之巅：四周雪松与四角雪石火盆
const huashanPines = [];
for (let i = 0; i < 28; i++) {
  const a = (i / 28) * TAU + ((i % 3) - 1) * 0.05;
  // Keep sightline toward the moon & summit gate open
  if (Math.abs(normAngle(a)) < 0.24) continue;
  const dist = 16.8 + (i % 4) * 2.2;
  const x = Math.sin(a) * dist;
  const z = Math.cos(a) * dist;
  if (Math.abs(x) < 13.5 && Math.abs(z) < 13.5) continue;
  huashanPines.push({
    x, z,
    h: 5.5 + (i % 5) * 1.25,
    r: 1.55 + (i % 3) * 0.38,
    lean: ((i % 2) ? 1 : -1) * (0.04 + (i % 3) * 0.025)
  });
}
const huashanBraziers = [
  { x: -12.15, y: 1.95, z: -12.15, phase: 0.4 },
  { x:  12.15, y: 1.95, z: -12.15, phase: 1.9 },
  { x: -12.15, y: 1.95, z:  12.15, phase: 3.1 },
  { x:  12.15, y: 1.95, z:  12.15, phase: 4.7 },
  { x: -12.25, y: 1.55, z:   0.00, phase: 2.3 },
  { x:  12.25, y: 1.55, z:   0.00, phase: 5.2 }
];

// 镜湖荷池：浮水碧荷、粉白荷花与飘浮河灯（环绕镜面战圈外沿，视野清晰可见）
const lotusPads = [];
for (let i = 0; i < 46; i++) {
  const a = (i / 46) * TAU + ((i % 5) - 2) * 0.03;
  // Place lush lotus ring cleanly around outer pond edge (r = 11.4..14.4, right along mirror water perimeter!)
  const dist = 11.4 + (i % 4) * 0.85 + ((i * 7) % 4) * 0.16;
  lotusPads.push({
    x: Math.sin(a) * dist,
    z: Math.cos(a) * dist,
    r: 0.78 + (i % 4) * 0.26,
    rot: (i * 1.7) % TAU,
    hasFlower: i % 3 === 0,
    pink: i % 6 !== 3
  });
}
const lotusLanterns = [];
for (let i = 0; i < 8; i++) {
  const a = (i / 8) * TAU + PI / 8;
  const dist = 12.45 + (i % 2) * 0.85;
  lotusLanterns.push({
    x: Math.sin(a) * dist,
    y: 0.24,
    z: Math.cos(a) * dist,
    phase: i * 1.15
  });
}

// 皇家擂台：四角鎏金龙柱、仪仗战鼓与宫廷红灯笼
const imperialLanterns = [
  { x: -12.15, y: 4.4, z: -12.15, phase: 0.2 },
  { x:  12.15, y: 4.4, z: -12.15, phase: 1.5 },
  { x: -12.15, y: 4.4, z:  12.15, phase: 2.8 },
  { x:  12.15, y: 4.4, z:  12.15, phase: 4.1 },
  { x: -13.6,  y: 3.1, z:   0.00, phase: 0.9 },
  { x:  13.6,  y: 3.1, z:   0.00, phase: 3.6 }
];
const imperialDrums = [
  { x: -14.2, z: -5.4, yaw:  PI * 0.5 },
  { x: -14.2, z:  5.4, yaw:  PI * 0.5 },
  { x:  14.2, z: -5.4, yaw: -PI * 0.5 },
  { x:  14.2, z:  5.4, yaw: -PI * 0.5 }
];

// ============================================================================
// 5. 3D VFX SYSTEM (Particles, Shockwaves, Afterimages, Sword Trails, Dynamic Lights)
// ============================================================================
const particles = [];
const shockwaves = [];
const afterimages = [];
const slashRifts = []; // 3D lingering slash planes during Execution / Counter
const swordQis = [];
const poisonDarts = [];
const waterRipples = [];
const floatingTexts = [];
const calligraphyBanners = [];
const dynLights = []; // transient combat point lights

function spawnParticles(opts) {
  const count = opts.count || 12;
  for (let i = 0; i < count; i++) {
    if (particles.length >= MAX_PARTICLES) particles.shift();
    const ang = rand(0, TAU);
    const elev = rand(opts.minElev ?? -0.4, opts.maxElev ?? 0.9);
    const spd = rand(opts.minSpd ?? 2, opts.maxSpd ?? 7);
    const vx = (opts.vx || 0) + Math.cos(ang) * Math.cos(elev) * spd;
    const vy = (opts.vy || 0) + Math.sin(elev) * spd;
    const vz = (opts.vz || 0) + Math.sin(ang) * Math.cos(elev) * spd;
    const life = rand(opts.minLife ?? 0.25, opts.maxLife ?? 0.7);
    particles.push({
      x: opts.x + rand(-(opts.spread || 0.2), opts.spread || 0.2),
      y: opts.y + rand(-(opts.spreadY || opts.spread || 0.2), opts.spreadY || opts.spread || 0.2),
      z: opts.z + rand(-(opts.spread || 0.2), opts.spread || 0.2),
      vx, vy, vz,
      gravity: opts.gravity ?? -9.5,
      drag: opts.drag ?? 0.96,
      size: rand(opts.minSize ?? 0.14, opts.maxSize ?? 0.34),
      color: opts.color || [1, 0.85, 0.4],
      alpha: opts.alpha ?? 1.0,
      type: opts.type ?? 1, // 0=orb, 1=spark, 2=ink, 3=leaf
      life, maxLife: life,
      attract: opts.attract || null
    });
  }
}

// Seed drifting ambient particles adapted per map (bamboo leaves / huashan snow / lotus fireflies / imperial embers!)
function initAmbientParticles(mapId = 'bamboo') {
  for (let i = particles.length - 1; i >= 0; i--) {
    if (particles[i].ambient) particles.splice(i, 1);
  }
  const count = mapId === 'huashan' ? 140 : 68;
  for (let i = 0; i < count; i++) {
    let col, vy, size, alpha, type;
    if (mapId === 'huashan') {
      // Drifting alpine snow!
      col = i % 3 === 0 ? [0.85, 0.94, 1.0] : [0.96, 0.98, 1.0];
      vy = rand(-1.35, -0.55);
      size = rand(0.14, 0.28);
      alpha = rand(0.55, 0.92);
      type = 0;
    } else if (mapId === 'lotus') {
      // Soft glowing teal/petal fireflies over the mirror pond
      col = i % 3 === 0 ? [1.0, 0.72, 0.82] : [0.55, 0.96, 0.92];
      vy = rand(-0.22, 0.25);
      size = rand(0.14, 0.26);
      alpha = rand(0.45, 0.85);
      type = 0;
    } else if (mapId === 'imperial') {
      // Rising warm golden palace lantern embers!
      col = i % 3 === 0 ? [1.0, 0.56, 0.26] : [1.0, 0.84, 0.42];
      vy = rand(0.32, 0.85);
      size = rand(0.12, 0.24);
      alpha = rand(0.45, 0.82);
      type = 0;
    } else {
      col = i % 4 === 0 ? [0.75, 0.92, 0.85] : [0.32, 0.68, 0.56];
      vy = rand(-0.55, -0.22);
      size = rand(0.18, 0.32);
      alpha = rand(0.35, 0.72);
      type = 3;
    }
    particles.push({
      x: rand(-16, 16), y: rand(0.5, 11.5), z: rand(-16, 16),
      vx: rand(-0.6, 0.6), vy, vz: rand(-0.6, 0.6),
      gravity: 0, drag: 1.0,
      size, color: col, alpha, type,
      life: rand(4, 10), maxLife: 10,
      ambient: true
    });
  }
}

function addShockwave(x, y, z, color, startR, endR, dur, pitch = 0, yaw = 0, thick = false) {
  shockwaves.push({ x, y, z, color, startR, endR, dur, t: 0, pitch, yaw, thick });
}

function addWaterRipple(x, z, startR = 0.22, endR = 2.15, dur = 0.85, alpha = 0.72) {
  if (waterRipples.length > 64) waterRipples.shift();
  waterRipples.push({ x, z, startR, endR, dur, alpha, t: 0 });
}

const clashFlares = [];
function addDynLight(x, y, z, color, intensity, dur) {
  dynLights.push({ x, y, z, color, intensity, dur, t: 0 });
  if (intensity >= 7.0) {
    clashFlares.push({ x, y, z, color, size: intensity * 14, t: 0, dur: Math.min(0.28, dur * 0.7) });
  }
}

function addSlashRift(x, y, z, yaw, roll, color, len = 3.8, dur = 0.55) {
  slashRifts.push({ x, y, z, yaw, roll, color, len, dur, t: 0 });
}

function addFloatingText(wx, wy, wz, text, color = '#ffe59c', scale = 1.0) {
  floatingTexts.push({ wx, wy, wz, text, color, scale, t: 0, dur: 1.05 });
}

function addCalligraphy(main, sub, color = '#ffe394', dramatic = false) {
  calligraphyBanners.length = 0; // Keep crisp & readable
  calligraphyBanners.push({ main, sub, color, dramatic, t: 0, dur: dramatic ? 1.55 : 1.15 });
}

class SwordTrail {
  constructor(maxPts = 22) {
    this.pts = [];
    this.maxPts = maxPts;
  }
  push(bx, by, bz, tx, ty, tz, color, alpha = 0.9) {
    this.pts.unshift({ bx, by, bz, tx, ty, tz, color, alpha, age: 0, maxAge: 0.24 });
    if (this.pts.length > this.maxPts) this.pts.pop();
  }
  update(dt) {
    for (let i = this.pts.length - 1; i >= 0; i--) {
      this.pts[i].age += dt;
      if (this.pts[i].age >= this.pts[i].maxAge) this.pts.splice(i, 1);
    }
  }
  clear() { this.pts.length = 0; }
}

class RibbonCloth {
  constructor(count = 7, segLen = 0.21) {
    this.count = count;
    this.segLen = segLen;
    this.nodes = [];
    for (let i = 0; i < count; i++) this.nodes.push({ x: 0, y: 1.4 - i * segLen, z: 0 });
  }
  reset(x, y, z) {
    for (let i = 0; i < this.count; i++) {
      this.nodes[i].x = x; this.nodes[i].y = y - i * this.segLen; this.nodes[i].z = z;
    }
  }
  update(ax, ay, az, backX, backZ, dt, time) {
    this.nodes[0].x = ax; this.nodes[0].y = ay; this.nodes[0].z = az;
    const windX = Math.sin(time * 2.4 + ax * 0.5) * 1.4 + backX * 2.2;
    const windZ = Math.cos(time * 2.0 + az * 0.5) * 1.4 + backZ * 2.2;
    for (let i = 1; i < this.count; i++) {
      const p = this.nodes[i - 1], n = this.nodes[i];
      n.x += windX * dt;
      n.y -= 2.2 * dt;
      n.z += windZ * dt;
      let dx = n.x - p.x, dy = n.y - p.y, dz = n.z - p.z;
      const d = Math.hypot(dx, dy, dz) || 0.001;
      n.x = p.x + (dx / d) * this.segLen;
      n.y = Math.max(0.08, p.y + (dy / d) * this.segLen);
      n.z = p.z + (dz / d) * this.segLen;
    }
  }
}

