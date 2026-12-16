'use strict';

/**
 * 剑影无双 v6.1 · 前后端共享基础数学工具、四大地图几何、防卡墙边界求解、双武器与四大秘技配置
 * - 浏览器端通过 <script src="js/shared/combat-config.js"> 直接引入（兼容 file:// 与 http://）
 * - Node.js 服务端通过 require('../public/js/shared/combat-config.js') 直接复用
 */

// ============================================================================
// 1. BASE MATH HELPERS
// ============================================================================
const PI = Math.PI;
const TAU = PI * 2;
const clamp = (v, a, b) => (v < a ? a : (v > b ? b : v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const easeOutCubic = (t) => { t = clamp(t, 0, 1); return 1 - Math.pow(1 - t, 3); };
const easeInOutQuad = (t) => { t = clamp(t, 0, 1); return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; };
const normAngle = (a) => {
  while (a > PI) a -= TAU;
  while (a < -PI) a += TAU;
  return a;
};
const lerpAngle = (a, b, t) => a + normAngle(b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);

// ============================================================================
// 2. ARENA MAPS & WALL-SAFE BOUNDARY HELPERS (v6.1 四大地图 + 圆形/方形防卡墙)
// ============================================================================
const ARENA_RADIUS = 12.6;
const SQUARE_ARENA_HALF = 11.4;

const MAPS = {
  bamboo: {
    id: 'bamboo',
    name: '幽影竹林',
    shape: 'circle',
    radius: ARENA_RADIUS,
    halfSize: ARENA_RADIUS,
    tag: '圆形 · 月夜竹海',
    desc: '经典月下竹林石台，青竹摇影，古灯微明。'
  },
  huashan: {
    id: 'huashan',
    name: '华山之巅',
    shape: 'square',
    radius: SQUARE_ARENA_HALF,
    halfSize: SQUARE_ARENA_HALF,
    tag: '方形 · 绝顶飞雪',
    desc: '峻岭寒雪方形石台，凛冬飘雪，冰火玄灯镇守四隅。'
  },
  lotus: {
    id: 'lotus',
    name: '镜湖荷池',
    shape: 'circle',
    radius: ARENA_RADIUS,
    halfSize: ARENA_RADIUS,
    tag: '圆形 · 镜水倒影',
    desc: '如镜静湖，实时清晰倒映剑影明月，移步踏水激起层层涟漪。'
  },
  imperial: {
    id: 'imperial',
    name: '皇家擂台',
    shape: 'square',
    radius: SQUARE_ARENA_HALF,
    halfSize: SQUARE_ARENA_HALF,
    tag: '方形 · 紫禁金阙',
    desc: '朱栏白玉方形御前比武台，盘龙金柱与红灯战鼓威严耸立。'
  }
};

const MAP_LIST = ['bamboo', 'huashan', 'lotus', 'imperial'];

function getMapCfg(mapId) {
  return MAPS[mapId] || MAPS.bamboo;
}

function clampToArena(x, z, mapId = 'bamboo', margin = 0.45) {
  const cfg = getMapCfg(mapId);
  if (cfg.shape === 'square') {
    const lim = Math.max(2.0, cfg.halfSize - margin);
    return { x: clamp(x, -lim, lim), z: clamp(z, -lim, lim) };
  }
  const maxR = Math.max(2.0, cfg.radius - margin);
  const r = Math.hypot(x, z);
  if (r > maxR) {
    return { x: (x * maxR) / r, z: (z * maxR) / r };
  }
  return { x, z };
}

function isInsideArena(x, z, mapId = 'bamboo', margin = 0.72) {
  const cfg = getMapCfg(mapId);
  if (cfg.shape === 'square') {
    const lim = cfg.halfSize - margin;
    return Math.abs(x) <= lim && Math.abs(z) <= lim;
  }
  return Math.hypot(x, z) <= (cfg.radius - margin);
}

/**
 * 防卡空气墙背后落点求解器：
 * 用于流云剑鬼步绕背、惊魂枪头顶翻身、枪招架穿身等强制位移。
 * 若目标背靠空气墙导致正后方越界，会优先将目标向场心微调并绕壁选取安全内侧落点，绝不卡墙或叠模！
 */
function computeSafeBehindPos(def, desiredDist, mapId = 'bamboo') {
  const defFx = Math.sin(def.yaw), defFz = Math.cos(def.yaw);
  const rawX = def.x - defFx * desiredDist;
  const rawZ = def.z - defFz * desiredDist;
  if (isInsideArena(rawX, rawZ, mapId, 0.75)) {
    return { x: rawX, z: rawZ, nudgedDef: false };
  }
  // Gently nudge defender slightly inward away from the wall so behind-space opens naturally
  const dCenter = Math.hypot(def.x, def.z) || 1;
  const inX = -def.x / dCenter, inZ = -def.z / dCenter;
  const shiftedDef = clampToArena(def.x + inX * 1.15, def.z + inZ * 1.15, mapId, 0.9);
  const tryShiftedX = shiftedDef.x - defFx * desiredDist;
  const tryShiftedZ = shiftedDef.z - defFz * desiredDist;
  if (isInsideArena(tryShiftedX, tryShiftedZ, mapId, 0.72)) {
    def.x = shiftedDef.x;
    def.z = shiftedDef.z;
    return { x: tryShiftedX, z: tryShiftedZ, nudgedDef: true };
  }
  // Sweep candidate angles around defender's back/flanks, favoring spots strictly inside arena & farthest from wall
  const baseAng = Math.atan2(-defFx, -defFz);
  const offsets = [0.55, -0.55, 1.05, -1.05, 1.55, -1.55, 2.1, -2.1];
  let best = null;
  let bestScore = -1e9;
  for (const off of offsets) {
    const a = baseAng + off;
    const cx = shiftedDef.x + Math.sin(a) * desiredDist;
    const cz = shiftedDef.z + Math.cos(a) * desiredDist;
    if (!isInsideArena(cx, cz, mapId, 0.72)) continue;
    // Prefer closer to true back (smaller |off|) and closer to center
    const score = -Math.abs(off) * 3.0 - Math.hypot(cx, cz) * 0.15;
    if (score > bestScore) {
      bestScore = score;
      best = { x: cx, z: cz };
    }
  }
  def.x = shiftedDef.x;
  def.z = shiftedDef.z;
  if (best) return { x: best.x, z: best.z, nudgedDef: true };
  const fallback = clampToArena(shiftedDef.x + inX * desiredDist, shiftedDef.z + inZ * desiredDist, mapId, 0.8);
  return { x: fallback.x, z: fallback.z, nudgedDef: true };
}

// ============================================================================
// 3. WEAPONS & E-KEY SECRET SKILLS (v6.0 双武器 + 四大 E 键秘技)
// ============================================================================
const WEAPON = {
  SWORD: 'sword', // 流云剑
  SPEAR: 'spear'  // 惊魂枪
};

const WEAPON_META = {
  sword: { name: '流云剑', short: '剑', accent: '#6ef5dd', sub: '撩·刺·X字斩 / 蓄力剑气' },
  spear: { name: '惊魂枪', short: '枪', accent: '#ff9468', sub: '刺↔三连突刺 / 贯穿·滑步瞬贯' }
};

const SKILLS = {
  poison_dart: {
    id: 'poison_dart',
    name: '流毒标',
    short: '毒标',
    cd: 30,
    maxUses: 0, // unlimited, cooldown-based
    accent: '#7ef27a',
    tag: 'CD 30s',
    desc: '掷出追魂毒标，命中后敌每移动 2.0m 流失 10 气血，上限 50 伤。'
  },
  qi_break: {
    id: 'qi_break',
    name: '破气斩',
    short: '破气',
    cd: 15,
    maxUses: 0,
    accent: '#6ee8ff',
    tag: 'CD 15s',
    desc: '剑气命中后按 E 发动追击：12 伤 + 安全击退（防卡墙）+ 扣 1 格定力。'
  },
  heal_potion: {
    id: 'heal_potion',
    name: '金创药',
    short: '金创',
    cd: 2.0,
    maxUses: 3,
    accent: '#ffd86b',
    tag: '限 3 次',
    desc: '服用秘制金创药，立即恢复 10% 最大生命值（全局限用 3 次）。'
  },
  void_phase: {
    id: 'void_phase',
    name: '归墟影',
    short: '归墟',
    cd: 70,
    maxUses: 0,
    accent: '#c08cff',
    tag: 'CD 70s',
    desc: '虚化无敌 3 秒，免疫一切伤害与控制，僵直/受击状态下也可强行脱身！'
  }
};

const SKILL_LIST = ['poison_dart', 'qi_break', 'heal_potion', 'void_phase'];

// ============================================================================
// 4. COMBAT BALANCING CONSTANTS (v6.1)
// ============================================================================
const COMBAT = {
  MAX_HP: 1400,
  MAX_STANCE: 5,
  BROKEN_DURATION: 10.0,
  KNEEL_DURATION: 2.35,
  BROKEN_STARTUP_MULT: 1.5,

  HEAVY_VS_FEINT_MULT: 1.5,

  WEAPON_SWITCH_STARTUP: 0.18,
  WEAPON_SWITCH_RECOVERY: 0.22,

  // --- 流云剑 (Sword) ---
  DMG_FEINT: 10,
  DMG_SWORD_FEINT_1: 10,
  DMG_SWORD_FEINT_2: 10,
  DMG_SWORD_FEINT_3_HIT: 8,
  DMG_DASH_FEINT: 12,
  DMG_HEAVY: 24,
  DMG_SWORD_QI: 20,
  DMG_SWORD_QI_MID_MAX: 42,
  DMG_SWORD_QI_MAX: 80,
  QI_FULL_RATIO: 1.0,
  QI_FULL_PARRY_PENETRATION: 0.75,
  QI_HIT_RADIUS_MIN: 1.35,
  QI_HIT_RADIUS_MAX: 2.45,
  DMG_WRAP_COMBO: [10, 10, 8],

  // --- 惊魂枪 (Spear · v6.1 连突刺大幅削弱间隔/后摇且无僵直) ---
  DMG_SPEAR_FEINT_1: 11,
  DMG_SPEAR_FEINT_2_HITS: [6, 6, 9],
  SPEAR_F1_CHAIN_GAP: 0.24,      // 大幅增加一二段间衔接等待间隔
  SPEAR_F2_STARTUP: 0.28,        // 大幅增加连突刺起手前摇
  SPEAR_F2_RECOVERY: 0.64,       // 大幅增加连突刺收枪后摇
  SPEAR_F2_LOOP_GAP: 0.46,       // 连突刺回到一段的间隔大幅拉长
  DMG_SPEAR_DASH_FEINT: 13,
  DMG_SPEAR_VAULT_STAB: 38,
  DMG_SPEAR_HEAVY: 26,
  DMG_SPEAR_PIERCE_MIN: 24,
  DMG_SPEAR_PIERCE_MID_MAX: 46,
  DMG_SPEAR_PIERCE_MAX: 82,
  SPEAR_PIERCE_DIST_MIN: 5.2,
  SPEAR_PIERCE_DIST_MID_MAX: 9.4,
  SPEAR_PIERCE_DIST_MAX: 11.5,
  SPEAR_PIERCE_RADIUS_MIN: 1.25,
  SPEAR_PIERCE_RADIUS_MAX: 2.25,
  DMG_SPEAR_SLAM: 58,

  // --- E 键四大秘技参数 ---
  SKILL_POISON_CD: 30.0,
  SKILL_POISON_STEP_DIST: 2.0,   // 每移动 2.0m 流失 10 血
  SKILL_POISON_TICK_DMG: 10,
  SKILL_POISON_MAX_DMG: 50,
  SKILL_POISON_DURATION: 16.0,
  SKILL_QIBREAK_CD: 15.0,
  SKILL_QIBREAK_WINDOW: 2.6,     // 剑气命中后 2.6s 内可按 E 追击
  SKILL_QIBREAK_DMG: 12,
  SKILL_QIBREAK_KNOCKBACK: 9.5,  // 速度型安全击退（逐帧防卡墙限位）
  SKILL_HEAL_USES: 3,
  SKILL_HEAL_RATIO: 0.10,
  SKILL_HEAL_ICD: 2.0,
  SKILL_VOID_CD: 70.0,
  SKILL_VOID_DURATION: 3.0,

  // --- 通用招架 / 处决 / 滑步 ---
  DMG_COUNTER: 52,
  DMG_THRUST: 56,
  COUNTER_HEAL: 25,
  DMG_EXECUTION: [35, 40, 65],
  QI_CHARGE_THRESHOLD: 0.42,
  QI_CHARGE_MAX: 1.25,
  MELEE_RANGE: 3.15,
  SPEAR_MELEE_RANGE: 3.95,
  FEINT_RANGE: 3.35,
  SPEAR_FEINT_RANGE: 3.95,
  FEINT_DASH_RANGE: 4.45,
  SPEAR_FEINT_DASH_RANGE: 4.85,
  EXEC_RANGE: 6.8,
  PARRY_ACTIVE: 0.68,
  PARRY_RECOVERY: 0.18,
  DASH_MAX_CHARGES: 3,
  DASH_RECHARGE_TIME: 6.0,
  DASH_CHAIN_INTERVAL: 0.5,
  DASH_FEINT_WINDOW: 1.05
};

// ============================================================================
// 5. FIGHTER STATES
// ============================================================================
const ST = {
  IDLE: 'IDLE',
  DASH: 'DASH',
  WEAPON_SWITCH: 'WEAPON_SWITCH',
  SKILL_CAST: 'SKILL_CAST',      // 流毒标掷出 / 破气斩闪击追击
  FEINT: 'FEINT',
  FEINT_WRAP: 'FEINT_WRAP',
  FEINT_C1: 'FEINT_C1',
  FEINT_C2: 'FEINT_C2',
  FEINT_C3: 'FEINT_C3',
  SPEAR_VAULT_STAB: 'SPEAR_VAULT_STAB',
  HEAVY_CHARGE: 'HEAVY_CHARGE',
  HEAVY_SLASH: 'HEAVY_SLASH',
  QI_CAST: 'QI_CAST',
  SPEAR_PIERCE: 'SPEAR_PIERCE',
  PARRY: 'PARRY',
  PARRY_READY: 'PARRY_READY',
  THRUST_READY: 'THRUST_READY',
  COUNTER: 'COUNTER',
  THRUST: 'THRUST',
  STAGGER: 'STAGGER',
  HITSTUN: 'HITSTUN',
  BROKEN_KNEEL: 'BROKEN_KNEEL',
  EXEC_ATK: 'EXEC_ATK',
  EXEC_VICTIM: 'EXEC_VICTIM',
  DEAD: 'DEAD'
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    PI,
    TAU,
    clamp,
    lerp,
    smoothstep,
    easeOutCubic,
    easeInOutQuad,
    normAngle,
    lerpAngle,
    rand,
    ARENA_RADIUS,
    SQUARE_ARENA_HALF,
    MAPS,
    MAP_LIST,
    getMapCfg,
    clampToArena,
    isInsideArena,
    computeSafeBehindPos,
    WEAPON,
    WEAPON_META,
    SKILLS,
    SKILL_LIST,
    COMBAT,
    ST
  };
}
