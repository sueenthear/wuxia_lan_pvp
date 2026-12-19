'use strict';

/**
 * 全局镜头状态、单人试炼模式配置（三英战吕布/海神九考/片叶不沾身）与对局生命周期
 */

const camState = {
  targetLocked: true,      // Middle-click toggles target lock / free action cam
  mouseLocked: false,      // Alt toggles Pointer Lock
  pointerLocked: false,    // Synced with document.pointerLockElement
  freeYaw: 0,              // Camera facing yaw in unlocked action-cam mode
  freePitch: 0.28,         // Camera pitch angle (-0.18 .. 0.96)
  freeYawVel: 0,           // Mobile touch-drag inertial yaw velocity (rad/s)
  freePitchVel: 0,         // Mobile touch-drag inertial pitch velocity (rad/s)
  manualYawBias: 0,        // Subtle mobile locked-on canvas-drag yaw offset (auto-recenters)
  manualYawBiasHold: 0,    // Hold timer before manualYawBias eases back to 0
  zoomDist: 6.2,           // Scroll-wheel target distance (3.4 .. 11.8)
  currentZoom: 6.2,        // Smoothly lerped camera distance
  lockedEnemyIdx: 0,       // Active locked enemy index (for 1v3 三英战吕布)
  sensitivity: 0.0026,
  deathAnchor: null,       // Frozen overhead camera anchor on death / match end
  // Orbital lock-on & pass-through delayed-follow rig
  lockYaw: 0,
  lockYawInit: false,
  anchorX: 0,
  anchorZ: 0,
  anchorInit: false,
  execBaseYaw: null,
  execStartTimer: 1.65,
  prevDuelYaw: null,
  swapCushionTimer: 0,
  swapOrbitDir: 1,
  showcase: {
    isActive: false,
    activeKey: null,
    style: '',
    holdYaw: 0,
    sideSign: 1,
    sideOffset: 0,
    extraDist: 0,
    extraHeight: 0,
    lookLiftY: 0,
    pivotWeight: 0,
    posRate: 7.5,
    yawRate: 0.25,
    fovBoost: 0,
    lingerTimer: 0,
    catchupTimer: 0,
    catchupDur: 0.68,
    orbitDir: 1
  },
  // Layered trauma shake + damped-spring distance/FOV/roll oscillation (打击感核心)
  juice: {
    trauma: 0,
    phase: 0,
    freq: 46,
    zoomOffset: 0,
    zoomVel: 0,
    fovOffset: 0,
    fovVel: 0,
    rollOffset: 0,
    rollVel: 0,
    kickX: 0, kickY: 0, kickZ: 0,
    kickVx: 0, kickVy: 0, kickVz: 0,
    lastLegacyShake: 0
  }
};

const MODE_DESCS = {
  dummy: '演武木桩：静止不动、无限血量的练功木桩，适合自由演练双武器（流云剑/惊魂枪）连招、贯穿与破击。',
  easy: '初入江湖：节奏温和的武侠切磋，熟悉三才克制与双武器切换。',
  normal: '江湖豪杰：全面攻防博弈，AI 会滑步闪避轻击、打断蓄力并拉扯走位。',
  master: '绝世宗师：高压反应与心理博弈，AI 精通满蓄穿招威慑、切兵变招与疾影虚刺突袭。',
  luBu3: '三英战吕布（1v3）：同时迎战三名协同围攻的武林高手（含惊魂枪手）！善用滚轮拉远视角与中键自由视角 / Tab 切锁。',
  seaGod9: '海神九考（9连战）：一条命依次击败九重强敌！每击败一位敌人触发「引血」恢复 10% 最大生命并重蓄定力。',
  oneHit: '片叶不沾身（一击必死）：己方仅有 1 点气血，挨任何一下即败！满蓄剑气与贯穿需用滑步无伤规避。'
};

const LUBU_SQUAD = [
  {
    name: '断岳', title: '霸刀剑豪 · 三英之一', maxHp: 700, diff: 'normal', weapon: WEAPON.SWORD, x: 0, z: 4.4,
    palette: { cMain: [0.16, 0.16, 0.21], cMantle: [0.58, 0.12, 0.16], cTrim: [0.86, 0.62, 0.24], rim: [0.88, 0.36, 0.32], clothA: [0.85, 0.22, 0.24], clothB: [0.65, 0.15, 0.18] }
  },
  {
    name: '惊澜', title: '游龙枪客 · 三英之二', maxHp: 660, diff: 'normal', weapon: WEAPON.SPEAR, x: -4.2, z: 3.1,
    palette: { cMain: [0.14, 0.19, 0.29], cMantle: [0.16, 0.34, 0.64], cTrim: [0.90, 0.78, 0.34], rim: [0.42, 0.74, 1.0], clothA: [0.32, 0.66, 0.96], clothB: [0.18, 0.42, 0.78] }
  },
  {
    name: '裂风', title: '镇山刀客 · 三英之三', maxHp: 680, diff: 'normal', weapon: WEAPON.SWORD, x: 4.2, z: 3.1,
    palette: { cMain: [0.18, 0.21, 0.18], cMantle: [0.22, 0.44, 0.30], cTrim: [0.86, 0.70, 0.32], rim: [0.45, 0.92, 0.62], clothA: [0.36, 0.80, 0.56], clothB: [0.22, 0.54, 0.38] }
  }
];

const SEA_TRIALS = [
  { trial: 1, name: '潮汐卫', title: '第一考 · 沧澜试剑', maxHp: 560, diff: 'easy', weapon: WEAPON.SWORD, palette: { cMain: [0.15, 0.22, 0.28], cMantle: [0.16, 0.46, 0.56], cTrim: [0.78, 0.72, 0.42], rim: [0.42, 0.84, 0.94], clothA: [0.36, 0.78, 0.90], clothB: [0.20, 0.52, 0.68] } },
  { trial: 2, name: '惊涛客', title: '第二考 · 怒涛枪影', maxHp: 610, diff: 'easy', weapon: WEAPON.SPEAR, palette: { cMain: [0.14, 0.20, 0.29], cMantle: [0.14, 0.36, 0.62], cTrim: [0.84, 0.72, 0.36], rim: [0.38, 0.72, 1.0], clothA: [0.34, 0.68, 0.98], clothB: [0.18, 0.44, 0.74] } },
  { trial: 3, name: '玄蛟使', title: '第三考 · 潜蛟出渊', maxHp: 660, diff: 'normal', weapon: WEAPON.SWORD, palette: { cMain: [0.16, 0.22, 0.24], cMantle: [0.14, 0.50, 0.46], cTrim: [0.88, 0.74, 0.34], rim: [0.35, 0.94, 0.84], clothA: [0.34, 0.90, 0.80], clothB: [0.18, 0.60, 0.54] } },
  { trial: 4, name: '断浪侯', title: '第四考 · 银枪破礁', maxHp: 710, diff: 'normal', weapon: WEAPON.SPEAR, palette: { cMain: [0.18, 0.16, 0.26], cMantle: [0.36, 0.20, 0.58], cTrim: [0.88, 0.70, 0.34], rim: [0.68, 0.48, 1.0], clothA: [0.62, 0.42, 0.94], clothB: [0.40, 0.24, 0.68] } },
  { trial: 5, name: '沧溟将', title: '第五考 · 沧溟镇海', maxHp: 760, diff: 'normal', weapon: WEAPON.SWORD, palette: { cMain: [0.17, 0.17, 0.22], cMantle: [0.56, 0.18, 0.20], cTrim: [0.92, 0.74, 0.30], rim: [0.96, 0.46, 0.34], clothA: [0.88, 0.30, 0.28], clothB: [0.64, 0.18, 0.20] } },
  { trial: 6, name: '瀚海尊', title: '第六考 · 惊魂穿海', maxHp: 810, diff: 'master', weapon: WEAPON.SPEAR, palette: { cMain: [0.13, 0.18, 0.28], cMantle: [0.12, 0.42, 0.74], cTrim: [0.96, 0.82, 0.36], rim: [0.46, 0.84, 1.0], clothA: [0.46, 0.86, 1.0], clothB: [0.22, 0.56, 0.88] } },
  { trial: 7, name: '镇海王', title: '第七考 · 黄金三叉', maxHp: 860, diff: 'master', weapon: WEAPON.SPEAR, palette: { cMain: [0.20, 0.17, 0.14], cMantle: [0.66, 0.44, 0.14], cTrim: [1.0, 0.86, 0.42], rim: [1.0, 0.82, 0.38], clothA: [0.96, 0.78, 0.34], clothB: [0.74, 0.52, 0.18] } },
  { trial: 8, name: '波塞影', title: '第八考 · 神威如狱', maxHp: 900, diff: 'grandmaster', weapon: WEAPON.SWORD, palette: { cMain: [0.14, 0.14, 0.24], cMantle: [0.44, 0.12, 0.46], cTrim: [1.0, 0.82, 0.40], rim: [0.92, 0.45, 0.96], clothA: [0.88, 0.38, 0.92], clothB: [0.58, 0.20, 0.66] } },
  { trial: 9, name: '海神像', title: '第九考 · 海神真意', maxHp: 960, diff: 'grandmaster', weapon: WEAPON.SPEAR, palette: { cMain: [0.86, 0.82, 0.68], cMantle: [0.14, 0.44, 0.78], cTrim: [1.0, 0.88, 0.38], rim: [0.65, 0.94, 1.0], clothA: [1.0, 0.86, 0.42], clothB: [0.42, 0.86, 1.0] } }
];

const player = new Fighter(true);
const enemy = new Fighter(false);
const enemy2 = new Fighter(false);
const enemy3 = new Fighter(false);
const aiBrain = new WuxiaAI();
let enemies = [enemy];
let aiBrains = [aiBrain];

function getLivingEnemies() {
  return enemies.filter(e => e.state !== ST.DEAD);
}
function getActiveTarget() {
  if (net.active) return enemy;
  const cur = enemies[camState.lockedEnemyIdx];
  if (cur && cur.state !== ST.DEAD) return cur;
  const alive = getLivingEnemies();
  if (alive.length) {
    alive.sort((a, b) => Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z));
    camState.lockedEnemyIdx = enemies.indexOf(alive[0]);
    return alive[0];
  }
  return enemies[0] || enemy;
}
function getAllFighters() {
  return net.active ? [player, enemy] : [player, ...enemies];
}
function noteAllAIs(action) {
  for (const b of aiBrains) b.notePlayerAction(action);
}

const matchStats = {
  time: 0, playerExecs: 0, aiExecs: 0,
  parries: 0, wraps: 0, doubles: 0, totalDmg: 0, kills: 0
};

const game = {
  mode: 'title', // 'title', 'playing', 'paused', 'ended'
  soloMode: 'normal', // 'dummy' | 'easy' | 'normal' | 'master' | 'luBu3' | 'seaGod9' | 'oneHit'
  mapId: 'bamboo', // 'bamboo' | 'huashan' | 'lotus' | 'imperial'
  selectedSkill: 'poison_dart', // 'poison_dart' | 'qi_break' | 'heal_potion' | 'void_phase'
  seaTrial: 1,
  seaTrialPending: 0,
  squadRoleTimer: 0,
  time: 0,
  hitStop: 0,
  timeScale: 1.0,
  timeScaleRestore: 0,
  camShake: 0,
  camExecTimer: 0,
  execActor: null,
  execTarget: null,
  letterbox: 0,
  camPos: [0, 4.2, -10.5],
  camTarget: [0, 1.3, 0],
  camFov: 50,
  viewMat: m4Create(),
  projMat: m4Create(),
  viewProjMat: m4Create(),

  applyEnemySpec(f, spec, brain) {
    f.reset();
    f.name = spec.name;
    f.title = spec.title;
    f.maxHp = spec.maxHp;
    f.hp = spec.maxHp;
    f.displayHp = spec.maxHp;
    f.palette = spec.palette || null;
    f.weapon = spec.weapon || WEAPON.SWORD;
    if (typeof spec.x === 'number') f.x = spec.x;
    if (typeof spec.z === 'number') f.z = spec.z;
    f.faceTarget(player, 1.0, true);
    f.clothA.reset(f.x, 1.4, f.z);
    f.clothB.reset(f.x, 1.4, f.z);
    brain.difficulty = spec.diff;
    brain.reset();
  },

  updateSquadRoles(dt) {
    if (enemies.length <= 1) return;
    this.squadRoleTimer -= dt;
    if (this.squadRoleTimer > 0) return;
    this.squadRoleTimer = 1.45;
    const alive = getLivingEnemies();
    if (!alive.length) return;
    // Closest enemy to player engages directly; others flank left/right!
    const sorted = [...alive].sort((a, b) => Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z));
    sorted[0].squadRole = 'ENGAGE';
    if (sorted[1]) sorted[1].squadRole = 'FLANK_L';
    if (sorted[2]) sorted[2].squadRole = 'FLANK_R';
  },

  startTutorial(stepIndex = 0) {
    net.active = false;
    const prevDiff = aiBrain.difficulty;
    aiBrain.difficulty = 'tutorial';
    this.startMatch();
    aiBrain.difficulty = prevDiff === 'tutorial' ? 'normal' : prevDiff;
    if (stepIndex > 0 && typeof tutorial !== 'undefined') tutorial.loadStep(stepIndex, true);
  },

  startMatch() {
    sfx.init();
    this.mode = 'playing';
    this.soloMode = aiBrain.difficulty;
    if (typeof tutorial !== 'undefined' && this.soloMode !== 'tutorial') tutorial.stop();
    this.seaTrial = 1;
    this.seaTrialPending = 0;
    this.squadRoleTimer = 0;
    this.hitStop = 0;
    this.timeScale = 1.0;
    this.camShake = 0;
    this.camExecTimer = 0;
    this.letterbox = 0;
    camState.targetLocked = true;
    camState.lockedEnemyIdx = 0;
    camState.deathAnchor = null;
    if (typeof resetCameraRig === 'function') resetCameraRig(false);
    setMouseLock(false);

    player.setSkill(this.selectedSkill);
    player.reset();
    player.name = '流云';
    player.title = '青衫剑客 · 玩家';

    swordQis.length = 0;
    poisonDarts.length = 0;
    waterRipples.length = 0;
    shockwaves.length = 0;
    afterimages.length = 0;
    slashRifts.length = 0;
    floatingTexts.length = 0;
    calligraphyBanners.length = 0;
    dynLights.length = 0;
    clashFlares.length = 0;
    initAmbientParticles(this.mapId);
    Object.assign(matchStats, { time: 0, playerExecs: 0, aiExecs: 0, parries: 0, wraps: 0, doubles: 0, totalDmg: 0, kills: 0 });

    if (this.soloMode === 'luBu3') {
      player.x = 0; player.z = -3.8;
      enemies = [enemy, enemy2, enemy3];
      aiBrains = [new WuxiaAI(), new WuxiaAI(), new WuxiaAI()];
      LUBU_SQUAD.forEach((spec, i) => {
        this.applyEnemySpec(enemies[i], spec, aiBrains[i]);
        enemies[i].squadIdx = i;
        enemies[i].squadRole = i === 0 ? 'ENGAGE' : (i === 1 ? 'FLANK_L' : 'FLANK_R');
      });
      player.faceTarget(enemies[0], 1.0, true);
      camState.zoomDist = 7.8;
      camState.currentZoom = 7.8;
    } else if (this.soloMode === 'seaGod9') {
      enemies = [enemy];
      aiBrains = [new WuxiaAI()];
      this.applyEnemySpec(enemy, { ...SEA_TRIALS[0], x: 0.35, z: 3.4 }, aiBrains[0]);
      camState.zoomDist = 6.2;
      camState.currentZoom = 6.2;
    } else if (this.soloMode === 'oneHit') {
      player.maxHp = 1;
      player.hp = 1;
      player.displayHp = 1;
      player.title = '片叶不沾身 · 一血无伤';
      enemies = [enemy];
      aiBrains = [new WuxiaAI()];
      this.applyEnemySpec(enemy, { name: '断岳', title: '无影绝剑 · 一击必杀', maxHp: 980, diff: 'master', x: 0.35, z: 3.4 }, aiBrains[0]);
      camState.zoomDist = 6.2;
      camState.currentZoom = 6.2;
    } else if (this.soloMode === 'tutorial') {
      enemies = [enemy];
      aiBrains = [aiBrain];
      camState.zoomDist = 6.0;
      camState.currentZoom = 6.0;
      if (typeof tutorial !== 'undefined') tutorial.start(0);
    } else {
      enemies = [enemy];
      aiBrains = [aiBrain];
      enemy.reset();
      enemy.name = '断岳';
      enemy.title = this.soloMode === 'dummy' ? '练功木桩 · 不动' : '玄衣剑豪 · AI';
      aiBrain.reset();
      camState.zoomDist = 6.2;
      camState.currentZoom = 6.2;
    }

    camState.freeYaw = player.yaw;
    if (typeof loadoutPicker !== 'undefined') loadoutPicker.close();
    document.getElementById('startOverlay').classList.add('hidden');
    document.getElementById('pauseOverlay').classList.add('hidden');
    document.getElementById('resultOverlay').classList.add('hidden');
    document.getElementById('hud').classList.add('visible');
    document.getElementById('utilBar').style.display = 'flex';
    net.applyHudRoleLabels();
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }

    if (this.soloMode === 'luBu3') {
      addCalligraphy('三英战吕布！', `${getMapCfg(this.mapId).name} · 滚轮拉远视角 · Tab 切换目标`, '#ff9d5c', true);
    } else if (this.soloMode === 'seaGod9') {
      addCalligraphy('海神九考 · 第一考', `${getMapCfg(this.mapId).name} · 斩敌触发「引血」回复10%生命`, '#78ecff', true);
    } else if (this.soloMode === 'oneHit') {
      addCalligraphy('片叶不沾身！', `${getMapCfg(this.mapId).name} · 一血无伤试炼`, '#ff7b7b', true);
    } else if (this.soloMode === 'dummy') {
      addCalligraphy('演武木桩！', `${getMapCfg(this.mapId).name} · 无限血量木桩 · 自由演练双武器与 E 秘技`, '#ffe498', false);
    } else if (this.soloMode === 'tutorial') {
      addCalligraphy('武学引导 · 演武开启！', '跟随左侧指引逐步演练全部 24 项招式与三才克制', '#ffe69b', false);
    } else {
      addCalligraphy('拔剑对弈！', `${getMapCfg(this.mapId).name} · 以招破招 · 破定绝杀`, '#ffe498', false);
    }
    sfx.playParryClang(false);
    updateCamModeHUD();
  },

  onEnemyDefeated(deadEnemy) {
    matchStats.kills++;
    if (this.soloMode === 'luBu3') {
      const alive = getLivingEnemies();
      if (alive.length > 0) {
        addShockwave(deadEnemy.x, 1.1, deadEnemy.z, [1.0, 0.72, 0.32], 0.3, 5.2, 0.45, 0, 0, true);
        addCalligraphy(`斩落${deadEnemy.name}！`, `三英尚余 ${alive.length} 人 · 乘胜追击！`, '#ffe08a', false);
        camState.lockedEnemyIdx = enemies.indexOf(alive[0]);
        return;
      }
      this.endMatch('win');
      return;
    }

    if (this.soloMode === 'seaGod9') {
      if (this.seaTrial < SEA_TRIALS.length) {
        // Trigger 「引血」: Restore 10% max HP + refill stance!
        const healAmt = Math.round(player.maxHp * 0.10);
        player.hp = Math.min(player.maxHp, player.hp + healAmt);
        player.stanceBroken = false;
        player.brokenTimer = 0;
        player.stance = COMBAT.MAX_STANCE;
        player.grantDashCharge();
        sfx.playQiReady();
        addShockwave(player.x, 1.1, player.z, [1.0, 0.28, 0.36], 0.25, 4.8, 0.45, 0, 0, true);
        addShockwave(player.x, 1.15, player.z, [0.42, 1.0, 0.88], 0.2, 3.6, 0.38, PI * 0.5, player.yaw, false);
        addDynLight(player.x, 1.35, player.z, [1.0, 0.35, 0.42], 9.0, 0.45);
        spawnParticles({
          x: deadEnemy.x, y: 1.2, z: deadEnemy.z, count: 38,
          color: [1.0, 0.30, 0.38], minSpd: 1.5, maxSpd: 5, gravity: 0, drag: 0.94,
          minSize: 0.16, maxSize: 0.32, minLife: 0.45, maxLife: 0.72, type: 0,
          attract: { x: player.x, y: 1.25, z: player.z, str: 22 }
        });
        addFloatingText(player.x, 2.45, player.z, `引血 +${healAmt} 生命!`, '#ff7d92', 1.32);
        addCalligraphy(
          `第 ${this.seaTrial} 考通过 · 引血！`,
          `汲血回魂恢复 10% 气血 (+${healAmt}) · 第 ${this.seaTrial + 1} 考即将降临`,
          '#ff8fa3', true
        );
        this.seaTrialPending = 1.65;
        return;
      }
      this.endMatch('win');
      return;
    }

    this.endMatch('win');
  },

  spawnNextSeaTrial() {
    this.seaTrial++;
    const spec = SEA_TRIALS[this.seaTrial - 1];
    if (!spec) { this.endMatch('win'); return; }
    // Spawn next challenger 6.2m in front of player (clamped safely inside arena)
    const fx = Math.sin(player.yaw), fz = Math.cos(player.yaw);
    let sx = player.x + fx * 6.0, sz = player.z + fz * 6.0;
    const sr = Math.hypot(sx, sz);
    if (sr > ARENA_RADIUS - 2.0) { sx = -player.x * 0.55; sz = -player.z * 0.55; }
    this.applyEnemySpec(enemy, { ...spec, x: sx, z: sz }, aiBrains[0]);
    swordQis.length = 0;
    addShockwave(enemy.x, 1.0, enemy.z, [0.45, 0.92, 1.0], 0.3, 5.4, 0.48, 0, 0, true);
    addDynLight(enemy.x, 1.4, enemy.z, [0.45, 0.92, 1.0], 9.0, 0.48);
    spawnParticles({ x: enemy.x, y: 1.2, z: enemy.z, count: 36, color: [0.55, 0.94, 1.0], minSpd: 3, maxSpd: 10, type: 0 });
    addCalligraphy(`海神九考 · 第 ${this.seaTrial} 考`, `${spec.name}（${spec.title}）`, '#82eeff', false);
    sfx.playParryClang(false);
  },

  returnToMainMenu() {
    if (typeof tutorial !== 'undefined') tutorial.stop();
    if (typeof mobileControls !== 'undefined') mobileControls.resetTouches();
    setMouseLock(false);
    sfx.stopChargeHum();
    this.seaTrialPending = 0;
    this.mode = 'title';
    this.hitStop = 0;
    this.timeScale = 1.0;
    this.camExecTimer = 0;
    camState.deathAnchor = null;
    if (typeof resetCameraRig === 'function') resetCameraRig(true);
    if (typeof loadoutPicker !== 'undefined') {
      loadoutPicker.close();
      loadoutPicker.syncSoloCards();
    }
    document.getElementById('pauseOverlay').classList.add('hidden');
    document.getElementById('resultOverlay').classList.add('hidden');
    document.getElementById('hud').classList.remove('visible');
    document.getElementById('utilBar').style.display = 'none';
    document.getElementById('startOverlay').classList.remove('hidden');
    // Show Solo tab directly so player can immediately pick another difficulty / challenge mode!
    document.getElementById('tabSolo').classList.add('active');
    document.getElementById('tabLan').classList.remove('active');
    document.getElementById('panelSolo').style.display = '';
    document.getElementById('panelLan').style.display = 'none';
    enemies = [enemy];
    aiBrains = [aiBrain];
    player.reset();
    enemy.reset();
    swordQis.length = 0;
  },

  togglePause() {
    if (this.mode === 'playing') {
      this.mode = 'paused';
      if (typeof mobileControls !== 'undefined') mobileControls.resetTouches();
      setMouseLock(false);
      sfx.stopChargeHum();
      document.getElementById('pauseOverlay').classList.remove('hidden');
    } else if (this.mode === 'paused') {
      this.mode = 'playing';
      document.getElementById('pauseOverlay').classList.add('hidden');
    }
  },

  endMatch(outcome) {
    if (this.mode === 'ended') return;
    this.mode = 'ended';
    this.seaTrialPending = 0;
    if (typeof mobileControls !== 'undefined') mobileControls.resetTouches();
    setMouseLock(false);
    sfx.stopChargeHum();
    this.timeScale = 0.35;
    this.timeScaleRestore = 1.4;

    const winTitle = this.soloMode === 'tutorial' ? '武 学 通 明' : (this.soloMode === 'luBu3' ? '三 英 伏 诛' : (this.soloMode === 'seaGod9' ? '海 神 登 顶' : (this.soloMode === 'oneHit' ? '片 叶 不 沾' : '胜 负 已 分')));
    const winSub = this.soloMode === 'tutorial' ? '24 项招式、双兵克制与四大秘技全数演练圆满！' : (this.soloMode === 'luBu3' ? '以一敌三 · 独步天下！' : (this.soloMode === 'seaGod9' ? '九考圆满 · 剑压沧溟！' : (this.soloMode === 'oneHit' ? '无伤破敌 · 绝代剑仙！' : '剑意通玄 · 斩破断岳')));
    const loseSub = this.soloMode === 'seaGod9' ? `止步于海神九考第 ${this.seaTrial} 考 · 重整旗鼓再战` : (this.soloMode === 'oneHit' ? '一剑失慎 · 片叶沾身' : '技差一筹 · 卷土重来');
    addCalligraphy(outcome === 'win' ? winTitle : '饮 恨 败 北', outcome === 'win' ? winSub : loseSub, outcome === 'win' ? '#ffe38d' : '#ff6b5c', true);

    setTimeout(() => {
      if (this.mode !== 'ended') return;
      const stamp = document.getElementById('resultStamp');
      stamp.textContent = outcome === 'win' ? '胜' : '败';
      stamp.className = 'result-stamp ' + outcome;
      document.getElementById('resultSub').textContent = outcome === 'win' ? winSub : loseSub;
      const mins = Math.floor(matchStats.time / 60);
      const secs = Math.floor(matchStats.time % 60);
      document.getElementById('stTime').textContent = `${String(mins).padStart(2,'0')}:${String(secs).padStart(2,'0')}`;
      document.getElementById('stExec').textContent = matchStats.playerExecs;
      document.getElementById('stParry').textContent = matchStats.parries;
      document.getElementById('stWrap').textContent = matchStats.wraps;
      document.getElementById('stDouble').textContent = matchStats.doubles;
      document.getElementById('stDmg').textContent = Math.round(matchStats.totalDmg);
      document.getElementById('btnRematch').textContent = '返回主界面 (重选难度)';
      document.getElementById('btnBackTitle').style.display = 'none';
      document.getElementById('resultOverlay').classList.remove('hidden');
    }, 1500);
  }
};

