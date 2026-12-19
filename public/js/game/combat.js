'use strict';

/**
 * 核心三才克制（蓄劲 / 虚招 / 招架）双武器近战结算引擎、贯穿判定、残影与剑气生成
 */

function spawnAfterimage(fighter, x, y, z, yaw, color, dur = 0.38) {
  afterimages.push({
    isPlayer: fighter.isPlayer,
    weapon: fighter.weapon,
    x, y, z, yaw,
    pose: Object.assign({}, fighter.pose),
    color, dur, t: 0
  });
}

function triggerSpearParryPassThrough(def, atk) {
  // 惊魂枪招架变招：招架成功后借力穿行至敌人身后（防卡空气墙安全求解！）
  const safe = computeSafeBehindPos(atk, 1.9, game.mapId);
  def.parryPassStart = { x: def.x, z: def.z };
  def.parryPassEnd = { x: safe.x, z: safe.z };
  def.parryPassDur = 0.22;
  def.invuln = Math.max(def.invuln, 0.36);
  const atkFx = Math.sin(atk.yaw), atkFz = Math.cos(atk.yaw);
  const sideX = -atkFz, sideZ = atkFx;
  for (let i = 0; i < 4; i++) {
    const f = i / 4;
    const arc = Math.sin(f * PI) * 0.85;
    const pt = clampToArena(
      lerp(def.parryPassStart.x, def.parryPassEnd.x, f) + sideX * arc,
      lerp(def.parryPassStart.z, def.parryPassEnd.z, f) + sideZ * arc,
      game.mapId, 0.55
    );
    spawnAfterimage(def, pt.x, 0.08 * Math.sin(f * PI), pt.z, def.yaw, [1.0, 0.72, 0.38], 0.38);
  }
  sfx.playWrapDash();
  addCamImpact({ shake: 0.24, zoom: 0.42, fov: 2.8, roll: 0.022, freq: 54 });
}

function spawnPoisonDart(owner, opp) {
  const dirX = Math.sin(owner.yaw), dirZ = Math.cos(owner.yaw);
  const spd = 25.5;
  const dart = {
    owner, target: opp,
    targets: (owner.isPlayer && !net.active) ? enemies : [opp],
    x: owner.x + dirX * 0.9,
    y: 1.32,
    z: owner.z + dirZ * 0.9,
    vx: dirX * spd,
    vz: dirZ * spd,
    yaw: owner.yaw,
    life: 1.15
  };
  poisonDarts.push(dart);
  addShockwave(dart.x, dart.y, dart.z, [0.48, 1.0, 0.54], 0.15, 1.4, 0.22, PI * 0.5, owner.yaw, false);
  spawnParticles({ x: dart.x, y: dart.y, z: dart.z, count: 14, color: [0.45, 1.0, 0.52], vx: dirX * 4, vz: dirZ * 4, minSpd: 1, maxSpd: 5, type: 0 });
}

function resolveSkillQiBreak(atk, def) {
  if (!def || def.state === ST.DEAD || def.state === ST.EXEC_VICTIM) return;
  if (def.isVoidPhased()) {
    addFloatingText(def.x, 2.32, def.z, '归墟虚化!', '#cfa2ff', 1.05);
    spawnParticles({ x: def.x, y: 1.2, z: def.z, count: 14, color: [0.76, 0.48, 1.0], minSpd: 2, maxSpd: 6, type: 0 });
    return;
  }
  const dx = def.x - atk.x, dz = def.z - atk.z;
  const dist = Math.hypot(dx, dz) || 1;
  if (dist > 4.6) return;
  const toX = dx / dist, toZ = dz / dist;
  const mx = (atk.x + def.x) * 0.5, my = 1.28, mz = (atk.z + def.z) * 0.5;
  sfx.playImpact(true, true);
  game.hitStop = 0.095;
  addCamImpact({ shake: 0.50, zoom: -0.68, fov: -4.2, roll: 0.036, kickX: toX * 0.24, kickZ: toZ * 0.24, freq: 44 });
  addShockwave(mx, my, mz, [0.42, 0.96, 1.0], 0.25, 4.6, 0.38, PI * 0.5, atk.yaw, true);
  addSlashRift(mx, my, mz, atk.yaw, 0.35, [0.45, 0.98, 1.0], 4.8, 0.45);
  addDynLight(mx, my, mz, [0.45, 0.96, 1.0], 9.2, 0.38);
  spawnParticles({ x: mx, y: my, z: mz, count: 38, color: [0.55, 0.98, 1.0], minSpd: 4, maxSpd: 13, type: 1 });

  // Controlled velocity knockback (strictly clamped inside arena every tick so never clips walls!)
  def.vx = toX * COMBAT.SKILL_QIBREAK_KNOCKBACK;
  def.vz = toZ * COMBAT.SKILL_QIBREAK_KNOCKBACK;
  def.takeDamage(COMBAT.SKILL_QIBREAK_DMG, atk, '破气斩!', '#72f2ff', 1.28);
  const broke = def.loseStance(1, '破气斩破定');
  if (!broke && def.state !== ST.DEAD) def.setState(ST.HITSTUN, 0.44);
  if (atk.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) tutorial.onEvent('qibreak_hit');
}

function spawnSwordQi(owner, opp) {
  const dirX = Math.sin(owner.yaw), dirZ = Math.cos(owner.yaw);
  const { ratio: chargeRatio, dmg, isFull } = owner.getScaledQiDamage();
  const tier = isFull ? 3 : (chargeRatio >= 0.5 ? 2 : 1);
  const spd = 15.5 + chargeRatio * 5.2;
  const col = tier === 3
    ? [1.0, 0.90, 0.42]
    : (owner.isPlayer ? [0.45, 0.96, 1.0] : [1.0, 0.62, 0.22]);
  const hitRadius = isFull ? COMBAT.QI_HIT_RADIUS_MAX : lerp(COMBAT.QI_HIT_RADIUS_MIN, 2.25, chargeRatio);
  const qi = {
    owner, target: opp,
    targets: (owner.isPlayer && !net.active) ? enemies : [opp],
    x: owner.x + dirX * 1.15,
    y: 1.22,
    z: owner.z + dirZ * 1.15,
    vx: dirX * spd,
    vz: dirZ * spd,
    yaw: owner.yaw,
    roll: rand(-0.22, 0.22),
    scale: isFull ? 2.04 : (1.12 + chargeRatio * 0.76),
    hitRadius,
    dmg,
    chargeRatio,
    tier,
    color: col,
    life: 1.65,
    deflected: false
  };
  swordQis.push(qi);
  sfx.playSwordQiRelease();
  addCamImpact({
    shake: 0.16 + chargeRatio * 0.18,
    zoom: 0.28 + chargeRatio * 0.34,
    fov: 2.0 + chargeRatio * 2.4,
    roll: 0.012 + chargeRatio * 0.014,
    freq: 52
  });
  addShockwave(qi.x, qi.y, qi.z, col, 0.35, 2.8 + chargeRatio * 1.8, 0.34, PI * 0.5, owner.yaw, tier === 3);
  addDynLight(qi.x, qi.y, qi.z, col, 6.0 + chargeRatio * 4.5, 0.34);
  spawnParticles({
    x: qi.x, y: qi.y, z: qi.z, count: 22 + Math.round(chargeRatio * 20), color: col,
    vx: dirX * 5, vz: dirZ * 5, minSpd: 1.5, maxSpd: 6 + chargeRatio * 4, minSize: 0.16, maxSize: 0.34 + chargeRatio * 0.12, type: 0
  });
}

function grantCounterRewards(atk, alreadyRewarded, fallbackText) {
  if (alreadyRewarded) return;
  atk.grantDashCharge();
  const healed = Math.min(COMBAT.COUNTER_HEAL, atk.maxHp - atk.hp);
  atk.hp = Math.min(atk.maxHp, atk.hp + COMBAT.COUNTER_HEAL);
  let restoredStance = false;
  if (!atk.stanceBroken && atk.stance < COMBAT.MAX_STANCE) {
    atk.stance++;
    restoredStance = true;
  }
  const bonusTxt = restoredStance
    ? `+1 定力${healed > 0 ? ` · +${Math.round(healed)}气血` : ''}`
    : (healed > 0 ? `+${Math.round(healed)} 气血` : fallbackText);
  addFloatingText(atk.x, 2.35, atk.z, bonusTxt, '#7fffe8', 1.08);
  spawnParticles({ x: atk.x, y: 1.2, z: atk.z, count: 16, color: [0.48, 1.0, 0.88], minSpd: 1.5, maxSpd: 5, type: 0 });
}

// ============================================================================
// 9. CORE WUXIA RPS COMBAT RESOLUTION ENGINE (流云剑 & 惊魂枪)
// ============================================================================
function resolveMeleeStrike(atk, def, kind) {
  if (atk.isPlayer && !net.active && enemies.length > 1) {
    const pref = (atk.combatTarget && atk.combatTarget.state !== ST.DEAD) ? atk.combatTarget : def;
    const list = enemies.filter(e => e.state !== ST.DEAD).sort((a, b) => {
      if (a === pref) return -1;
      if (b === pref) return 1;
      return Math.hypot(a.x - atk.x, a.z - atk.z) - Math.hypot(b.x - atk.x, b.z - atk.z);
    });
    let rewarded = false;
    for (const target of list) {
      const res = resolveMeleeStrikeSingle(atk, target, kind, rewarded);
      if (res === 'WRAPPED') break;
      if (res === 'REWARDED') rewarded = true;
    }
    return;
  }
  resolveMeleeStrikeSingle(atk, def, kind, false);
}

function resolveMeleeStrikeSingle(atk, def, kind, alreadyRewarded) {
  const isSpear = atk.weapon === WEAPON.SPEAR;
  const dist = Math.hypot(def.x - atk.x, def.z - atk.z);
  const isFeintKind = (kind === 'FEINT' || kind === 'FEINT_X2' || kind === 'SPEAR_F2B' || kind === 'SPEAR_F2C');
  let reach;
  if (isFeintKind) {
    reach = isSpear
      ? COMBAT.SPEAR_FEINT_RANGE
      : (atk.isDashFeint ? COMBAT.FEINT_DASH_RANGE : COMBAT.FEINT_RANGE);
  } else if (kind === 'HEAVY') {
    reach = (isSpear ? COMBAT.SPEAR_MELEE_RANGE : COMBAT.MELEE_RANGE) + 0.35;
  } else if (kind === 'SPEAR_SLAM') {
    reach = 4.65; // AOE seismic slam radius!
  } else if (kind === 'SPEAR_VAULT_STAB') {
    reach = 4.25;
  } else {
    reach = isSpear ? 3.95 : 3.4;
  }
  if (dist > reach || def.state === ST.DEAD || def.state === ST.EXEC_VICTIM) return;
  if (def.isVoidPhased()) {
    addFloatingText(def.x, 2.32, def.z, '归墟虚化!', '#cfa2ff', 1.0);
    spawnParticles({ x: def.x, y: 1.2, z: def.z, count: 12, color: [0.76, 0.48, 1.0], minSpd: 2, maxSpd: 6, type: 0 });
    if (def.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) tutorial.onEvent('void_immune');
    return;
  }
  if (def.invuln > 0) {
    if (def.state === ST.DASH) {
      sfx.playWhoosh(1380, 0.16, 0.24);
      addFloatingText(def.x, 2.25, def.z, '滑步闪避!', '#9cf8ff', 1.05);
      spawnParticles({ x: def.x, y: 1.2, z: def.z, count: 14, color: [0.68, 0.98, 1.0], minSpd: 2, maxSpd: 6, type: 0 });
    }
    return;
  }

  // Direction check (Spear slam is radial AOE; Spear heavy horizontal cleave has wider cone)
  const fx = Math.sin(atk.yaw), fz = Math.cos(atk.yaw);
  const toX = (def.x - atk.x) / (dist || 1), toZ = (def.z - atk.z) / (dist || 1);
  if (kind !== 'SPEAR_SLAM') {
    const minDot = (kind === 'HEAVY' && isSpear) ? -0.15 : 0.15;
    if (fx * toX + fz * toZ < minDot) return;
  }

  const mx = (atk.x + def.x) * 0.5, my = 1.28, mz = (atk.z + def.z) * 0.5;

  // --- CASE 1: 虚招 (FEINT / SWORD 撩·刺·X字斩 / SPEAR 刺↔连突刺三段) ---
  if (isFeintKind) {
    // 1A: 虚招 克 招架 -> 剑: 鬼步绕背+3段连招; 枪: 头顶翻身越顶+背后重刺!
    if (def.isParryVulnerableToFeint()) {
      sfx.playWrapDash();
      sfx.playImpact(false, false);
      game.hitStop = 0.085;
      addCamImpact({
        shake: isSpear ? 0.42 : 0.38,
        zoom: isSpear ? 0.62 : 0.48,
        fov: isSpear ? 4.2 : 3.4,
        roll: 0.028,
        kickY: isSpear ? 0.28 : 0,
        freq: 50
      });
      const fxCol = isSpear ? [1.0, 0.62, 0.32] : [0.35, 1.0, 0.88];
      addShockwave(mx, my, mz, fxCol, 0.25, 3.6, 0.36, PI * 0.5, atk.yaw, false);
      addDynLight(mx, my, mz, fxCol, 7.2, 0.35);
      spawnParticles({ x: mx, y: my, z: mz, count: 30, color: fxCol, minSpd: 3, maxSpd: 9, type: 1 });
      if (isSpear) {
        addCalligraphy('破防 · 凌空翻身！', '惊魂枪越顶翻至身后 · 奋力重刺！', '#ffaa66', false);
      } else {
        addCalligraphy('破防 · 鬼步绕背！', '虚招克招架 · 连按左键打出撩/刺/X字斩！', '#6ef5dd', false);
      }
      if (atk.isPlayer) matchStats.wraps++;

      const broke = def.loseStance(1, '招架被破');
      if (!broke) def.setState(ST.HITSTUN, isSpear ? 1.25 : 1.15);

      const safeBehind = computeSafeBehindPos(def, isSpear ? 1.85 : 1.55, game.mapId);
      const bx = safeBehind.x, bz = safeBehind.z;

      atk.combatTarget = def;
      atk.wrapStyle = isSpear ? 'vault' : 'shadow';
      atk.wrapStart = { x: atk.x, z: atk.z };
      atk.wrapEnd = { x: bx, z: bz };
      atk.setState(ST.FEINT_WRAP, (isSpear ? 0.34 : 0.22) * atk.startupMult());
      atk.invuln = isSpear ? 0.56 : 0.42;

      if (isSpear) {
        // Overhead somersault afterimages arcing cleanly over defender's head!
        for (let i = 0; i < 5; i++) {
          const f = i / 5;
          const pt = clampToArena(lerp(atk.wrapStart.x, atk.wrapEnd.x, f), lerp(atk.wrapStart.z, atk.wrapEnd.z, f), game.mapId, 0.55);
          spawnAfterimage(atk, pt.x, Math.sin(f * PI) * 2.85, pt.z, atk.yaw, [1.0, 0.62, 0.32], 0.46);
        }
      } else {
        const defFx = Math.sin(def.yaw), defFz = Math.cos(def.yaw);
        const sideX = -defFz, sideZ = defFx;
        for (let i = 0; i < 4; i++) {
          const f = i / 4;
          const arc = Math.sin(f * PI) * 1.45;
          const pt = clampToArena(
            lerp(atk.wrapStart.x, atk.wrapEnd.x, f) + sideX * arc,
            lerp(atk.wrapStart.z, atk.wrapEnd.z, f) + sideZ * arc,
            game.mapId, 0.55
          );
          spawnAfterimage(atk, pt.x, 0.12 * Math.sin(f * PI), pt.z, atk.yaw, [0.35, 0.98, 0.9], 0.42);
        }
        if (atk.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) tutorial.onEvent('sword_wrap_start');
      }
      return 'WRAPPED';
    }

    // 1B: 虚招 vs 蓄劲霸体 -> 蓄劲不受打断!
    if (def.isHeavySuperArmor()) {
      sfx.playParryClang(false);
      addCamImpact({ shake: 0.14, zoom: -0.16, fov: -1.0, roll: 0.010, freq: 62 });
      spawnParticles({ x: mx, y: my, z: mz, count: 12, color: [1.0, 0.8, 0.3], minSpd: 2, maxSpd: 6, type: 1 });
      addFloatingText(def.x, 2.2, def.z, '蓄劲霸体!', '#ffd26b', 0.9);
      return;
    }

    // 1C: 虚招 vs 虚招 -> 轻兵器交锋! (Only on first beat so rapid multihits don't repeatedly clang)
    if (kind === 'FEINT' && def.isFeinting() && !def.hitDone) {
      sfx.playParryClang(false);
      game.hitStop = 0.06;
      addCamImpact({ shake: 0.28, zoom: 0.34, fov: 2.2, roll: 0.022, freq: 58 });
      addShockwave(mx, my, mz, [0.75, 0.95, 1.0], 0.15, 2.2, 0.25, PI * 0.5, atk.yaw, false);
      spawnParticles({ x: mx, y: my, z: mz, count: 18, color: [0.85, 0.95, 1.0], minSpd: 3, maxSpd: 8, type: 1 });
      addCalligraphy('轻兵交锋', '双虚相抵', '#c9ecff', false);
      atk.vx = -toX * 5; atk.vz = -toZ * 5;
      def.vx = toX * 5; def.vz = toZ * 5;
      def.hitDone = true;
      return;
    }

    // 1D: Neutral Feint hits (Weapon-specific combos; only Sword has post-dash 疾影虚刺!)
    const isDashThrust = !isSpear && atk.isDashFeint && kind === 'FEINT';
    let dmg, lbl, col, sc, stunDur, riftRoll = null;
    if (isSpear) {
      if (kind === 'SPEAR_F2B') {
        dmg = COMBAT.DMG_SPEAR_FEINT_2_HITS[1]; lbl = '连突刺·二'; col = '#ffbe7a'; sc = 0.92; stunDur = 0.24;
      } else if (kind === 'SPEAR_F2C') {
        dmg = COMBAT.DMG_SPEAR_FEINT_2_HITS[2]; lbl = '连突刺·破!'; col = '#ff925c'; sc = 1.08; stunDur = 0.34; riftRoll = 0;
      } else if (atk.feintStep === 2) {
        dmg = COMBAT.DMG_SPEAR_FEINT_2_HITS[0]; lbl = '连突刺·一'; col = '#ffbe7a'; sc = 0.92; stunDur = 0.24;
      } else {
        dmg = COMBAT.DMG_SPEAR_FEINT_1; lbl = '惊魂刺'; col = '#ffb878'; sc = 0.96; stunDur = 0.28;
      }
    } else {
      if (isDashThrust) {
        dmg = COMBAT.DMG_DASH_FEINT; lbl = '疾影虚刺'; col = '#7cf8ff'; sc = 1.08; stunDur = 0.32; riftRoll = 0;
      } else if (kind === 'FEINT_X2') {
        dmg = COMBAT.DMG_SWORD_FEINT_3_HIT; lbl = 'X字斩!'; col = '#7fffe8'; sc = 1.14; stunDur = 0.34; riftRoll = -0.78;
      } else if (atk.feintStep === 3) {
        dmg = COMBAT.DMG_SWORD_FEINT_3_HIT; lbl = 'X字斩'; col = '#6ef5dd'; sc = 1.04; stunDur = 0.28; riftRoll = 0.78;
      } else if (atk.feintStep === 2) {
        dmg = COMBAT.DMG_SWORD_FEINT_2; lbl = '刺剑'; col = '#8ef7ff'; sc = 0.96; stunDur = 0.26;
      } else {
        dmg = COMBAT.DMG_SWORD_FEINT_1; lbl = '撩剑'; col = '#9ef5e8'; sc = 0.94; stunDur = 0.26;
      }
    }

    const isSpearMultiThrust = isSpear && (atk.feintStep === 2 || kind === 'SPEAR_F2B' || kind === 'SPEAR_F2C');
    const heavyFeel = isDashThrust || kind === 'FEINT_X2' || kind === 'SPEAR_F2C';
    sfx.playImpact(heavyFeel, false);
    game.hitStop = isSpearMultiThrust ? 0.015 : (heavyFeel ? 0.055 : 0.032);
    if (heavyFeel) {
      const isX2 = kind === 'FEINT_X2';
      addCamImpact({
        shake: isX2 ? 0.36 : 0.28,
        zoom: isX2 ? -0.46 : -0.36,
        fov: isX2 ? -3.0 : -2.4,
        roll: isX2 ? 0.030 : 0.022,
        kickX: toX * 0.16,
        kickZ: toZ * 0.16,
        freq: 52
      });
      addShockwave(mx, my, mz, isSpear ? [1.0, 0.62, 0.32] : [0.42, 0.98, 0.96], 0.2, 3.0, 0.26, PI * 0.5, atk.yaw, false);
    } else if (isSpearMultiThrust) {
      addCamImpact({ shake: 0.11, zoom: -0.14, fov: -0.9, roll: 0.009, freq: 64 });
    } else {
      addCamImpact({ shake: 0.15, zoom: -0.20, fov: -1.3, roll: 0.012, freq: 60 });
    }
    if (riftRoll !== null) {
      addSlashRift(mx, my, mz, atk.yaw + (isSpear ? PI * 0.5 : 0), riftRoll, isSpear ? [1.0, 0.62, 0.32] : [0.45, 1.0, 0.92], heavyFeel ? 3.8 : 3.2, 0.36);
    }
    def.takeDamage(dmg, atk, lbl, col, sc);
    spawnParticles({
      x: mx, y: my, z: mz, count: heavyFeel ? 22 : 12,
      color: isSpear ? [1.0, 0.68, 0.34] : [0.45, 0.96, 0.88],
      minSpd: 2, maxSpd: heavyFeel ? 8.5 : 6, type: 1
    });
    // 惊魂枪「连突刺」命中绝不触发僵直，防止贴脸无限硬直压死对手！
    if (!isSpearMultiThrust && (def.state === ST.IDLE || def.state === ST.HITSTUN)) {
      def.setState(ST.HITSTUN, stunDur);
    }
    if (atk.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) {
      if (isDashThrust) tutorial.onEvent('sword_dash_feint_hit');
      else if (isSpear) tutorial.onEvent('spear_feint_hit', { step: isSpearMultiThrust ? 2 : 1 });
      else tutorial.onEvent('sword_feint_hit', { step: kind === 'FEINT_X2' ? 3 : atk.feintStep });
    }
    return;
  }

  // --- CASE 1.5: 惊魂枪破招架越顶翻身重刺 (SPEAR_VAULT_STAB) ---
  if (kind === 'SPEAR_VAULT_STAB') {
    sfx.playImpact(true, true);
    game.hitStop = 0.11;
    addCamImpact({
      shake: 0.58,
      zoom: -0.82,
      fov: -5.0,
      roll: 0.044,
      kickX: toX * 0.30,
      kickY: -0.26,
      kickZ: toZ * 0.30,
      freq: 40
    });
    addShockwave(mx, my, mz, [1.0, 0.55, 0.25], 0.25, 4.8, 0.40, PI * 0.5, atk.yaw, true);
    addSlashRift(mx, my, mz, atk.yaw + PI * 0.5, 0, [1.0, 0.62, 0.28], 4.8, 0.45);
    addDynLight(mx, my, mz, [1.0, 0.58, 0.26], 9.2, 0.36);
    spawnParticles({ x: mx, y: my, z: mz, count: 40, color: [1.0, 0.68, 0.32], minSpd: 4, maxSpd: 13, type: 1 });
    def.vx = toX * 8.4; def.vz = toZ * 8.4;
    def.takeDamage(COMBAT.DMG_SPEAR_VAULT_STAB, atk, '翻身重刺!', '#ff9d5c', 1.36);
    if (def.state !== ST.BROKEN_KNEEL && def.state !== ST.DEAD) {
      def.setState(ST.HITSTUN, 0.62);
    }
    if (atk.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) tutorial.onEvent('spear_vault_hit');
    return;
  }

  // --- CASE 2: 蓄劲 (MELEE HEAVY: 剑重斩 24 / 枪横斩 26, 破虚倍率 1.5x!) ---
  if (kind === 'HEAVY') {
    // 2A: 招架 克 蓄劲 -> 蓄劲方僵直 + 扣1定力 + 招架方触发反击 (枪招架直接穿行至敌人身后!)
    if (def.isParrying()) {
      sfx.playParryClang(true);
      game.hitStop = 0.13;
      addCamImpact({ shake: 0.50, zoom: -0.68, fov: -4.2, roll: 0.038, freq: 56 });
      addShockwave(mx, my, mz, [1.0, 0.92, 0.65], 0.25, 4.8, 0.42, PI * 0.5, def.yaw, true);
      addShockwave(mx, my, mz, [0.85, 0.95, 1.0], 0.2, 3.4, 0.32, 0, 0, false);
      addDynLight(mx, my, mz, [1.0, 0.92, 0.7], 9.0, 0.42);
      spawnParticles({ x: mx, y: my, z: mz, count: 42, color: [1.0, 0.88, 0.52], minSpd: 4, maxSpd: 13, type: 1 });

      const isSpearDef = (def.weapon === WEAPON.SPEAR);
      atk.vx = -toX * (isSpearDef ? 2.2 : 6.5); atk.vz = -toZ * (isSpearDef ? 2.2 : 6.5);
      const broke = atk.loseStance(1, '蓄劲被招架');
      if (!broke) atk.setState(ST.STAGGER, 1.15);
      def.combatTarget = atk;
      def.setState(ST.PARRY_READY, 0.96);
      if (isSpearDef) {
        triggerSpearParryPassThrough(def, atk);
        addCalligraphy('招架 · 穿身卸力！', '惊魂枪穿行至敌后 · 立即回身反击！', '#ffe29c', false);
      } else {
        addCalligraphy('招架成功！', '蓄劲震僵 · 触发反击窗口！', '#fff2c4', false);
      }
      if (def.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) {
        tutorial.onEvent('parry_melee', { weapon: def.weapon });
      }
      return;
    }

    // 2B: 蓄劲 vs 蓄劲 -> 兵刃相交!
    if (def.state === ST.HEAVY_SLASH && def.stateT >= def.moveHitT - 0.10 && def.stateT <= def.moveHitT + 0.18 && !def.hitDone) {
      sfx.playParryClang(true);
      game.hitStop = 0.12;
      addCamImpact({ shake: 0.56, zoom: 0.64, fov: 4.2, roll: 0.040, freq: 44 });
      addShockwave(mx, my, mz, [1.0, 0.72, 0.3], 0.3, 5.2, 0.45, PI * 0.5, atk.yaw, true);
      addDynLight(mx, my, mz, [1.0, 0.75, 0.35], 9.0, 0.4);
      spawnParticles({ x: mx, y: my, z: mz, count: 44, color: [1.0, 0.78, 0.35], minSpd: 5, maxSpd: 14, type: 1 });
      addCalligraphy('兵刃相交！', '双劲对撼 · 势均力敌', '#ffd778', false);
      atk.vx = -toX * 7.5; atk.vz = -toZ * 7.5;
      def.vx = toX * 7.5; def.vz = toZ * 7.5;
      def.hitDone = true;
      return;
    }

    const baseHeavy = isSpear ? COMBAT.DMG_SPEAR_HEAVY : COMBAT.DMG_HEAVY;

    // 2C: 蓄劲 克 虚招 -> 1.5倍破伤 + 扣除1格定力!
    const beatFeint = def.isFeinting() || def.state === ST.FEINT;
    if (beatFeint) {
      const dmg = Math.round(baseHeavy * COMBAT.HEAVY_VS_FEINT_MULT);
      sfx.playImpact(true, true);
      game.hitStop = 0.12;
      addCamImpact({
        shake: 0.60,
        zoom: -0.84,
        fov: -5.4,
        roll: 0.046,
        kickX: toX * 0.32,
        kickZ: toZ * 0.32,
        freq: 38
      });
      addShockwave(mx, my, mz, [1.0, 0.45, 0.18], 0.3, 5.0, 0.44, PI * 0.5, atk.yaw, true);
      addSlashRift(mx, my, mz, atk.yaw, isSpear ? 1.55 : 0.25, [1.0, 0.52, 0.18], isSpear ? 4.4 : 3.8, 0.42);
      addDynLight(mx, my, mz, [1.0, 0.48, 0.2], 9.2, 0.4);
      spawnParticles({ x: mx, y: my, z: mz, count: 40, color: [1.0, 0.58, 0.22], minSpd: 4, maxSpd: 12, type: 1 });
      spawnParticles({ x: mx, y: my, z: mz, count: 14, color: [0.1, 0.08, 0.12], minSpd: 1.5, maxSpd: 5, minSize: 0.45, maxSize: 0.85, type: 2, gravity: 0.5 });
      addCalligraphy('蓄劲破虚 · 1.5倍破伤！', isSpear ? '惊魂横斩 · 以力破巧' : '以力破巧 · 劲透重霄', '#ff9d47', false);
      if (atk.isPlayer) matchStats.doubles++;

      def.vx = toX * 7.2; def.vz = toZ * 7.2;
      def.takeDamage(dmg, atk, '破虚1.5×!', '#ff9d47', 1.32);
      const broke = def.loseStance(1, '虚招被蓄劲克制');
      if (!broke && def.state !== ST.DEAD) def.setState(ST.HITSTUN, 0.50);
      if (atk.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) tutorial.onEvent('heavy_beats_feint');
      return;
    }

    // 2D: Raw uncontested Heavy hit
    sfx.playImpact(true, false);
    game.hitStop = 0.07;
    addCamImpact({
      shake: 0.34,
      zoom: -0.44,
      fov: -2.8,
      roll: 0.026,
      kickX: toX * 0.18,
      kickZ: toZ * 0.18,
      freq: 42
    });
    addShockwave(mx, my, mz, [1.0, 0.65, 0.28], 0.2, 3.2, 0.3, PI * 0.5, atk.yaw, false);
    if (isSpear) addSlashRift(mx, my, mz, atk.yaw, 1.55, [1.0, 0.68, 0.28], 4.0, 0.34);
    spawnParticles({ x: mx, y: my, z: mz, count: 24, color: [1.0, 0.7, 0.32], minSpd: 3, maxSpd: 9, type: 1 });
    def.vx = toX * 5.2; def.vz = toZ * 5.2;
    def.takeDamage(baseHeavy, atk, isSpear ? '惊魂横斩' : '蓄劲', '#ffd07d', 1.1);
    if (def.state === ST.IDLE || def.state === ST.STAGGER) def.setState(ST.HITSTUN, 0.38);
    if (atk.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) {
      tutorial.onEvent(isSpear ? 'spear_heavy_hit' : 'sword_heavy_hit');
    }
    return;
  }

  // --- CASE 3: 招架反击 (COUNTER: 52 dmg + Recover 1 Stance + Heal 25 HP + +1 Dash!) ---
  if (kind === 'COUNTER') {
    sfx.playImpact(true, true);
    sfx.playParryClang(false);
    game.hitStop = 0.11;
    addCamImpact({
      shake: 0.56,
      zoom: -0.78,
      fov: -4.8,
      roll: 0.042,
      kickX: toX * 0.28,
      kickZ: toZ * 0.28,
      freq: 46
    });
    addShockwave(mx, my, mz, [0.95, 0.96, 1.0], 0.25, 4.8, 0.4, PI * 0.5, atk.yaw, true);
    addSlashRift(mx, my, mz, atk.yaw, 0.52, [0.92, 0.96, 1.0], 4.6, 0.48);
    addSlashRift(mx, my, mz, atk.yaw, -0.52, [1.0, 0.88, 0.55], 4.6, 0.48);
    addDynLight(mx, my, mz, [0.95, 0.96, 1.0], 9.2, 0.38);
    spawnParticles({ x: mx, y: my, z: mz, count: 42, color: [1.0, 0.95, 0.72], minSpd: 4, maxSpd: 13, type: 1 });
    def.vx = toX * 7.6; def.vz = toZ * 7.6;
    def.takeDamage(COMBAT.DMG_COUNTER, atk, isSpear ? '穿身回马刺!' : '反击重创!', '#fff5cf', 1.36);
    grantCounterRewards(atk, alreadyRewarded, '气势如虹!');
    if (def.state !== ST.BROKEN_KNEEL && def.state !== ST.DEAD) def.setState(ST.HITSTUN, 0.58);
    if (atk.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) tutorial.onEvent('counter_hit', { weapon: atk.weapon });
    return 'REWARDED';
  }

  // --- CASE 4A: 流云剑 格挡剑气后的突刺 (THRUST: 56 dmg + Rewards) ---
  if (kind === 'THRUST') {
    sfx.playImpact(true, true);
    game.hitStop = 0.12;
    addCamImpact({
      shake: 0.60,
      zoom: -0.84,
      fov: -5.2,
      roll: 0.044,
      kickX: toX * 0.34,
      kickZ: toZ * 0.34,
      freq: 48
    });
    addShockwave(mx, my, mz, [0.55, 0.96, 1.0], 0.25, 5.6, 0.44, PI * 0.5, atk.yaw, true);
    addSlashRift(mx, my, mz, atk.yaw + PI * 0.5, 0, [0.55, 0.96, 1.0], 5.2, 0.5);
    addDynLight(mx, my, mz, [0.55, 0.96, 1.0], 9.8, 0.42);
    spawnParticles({ x: mx, y: my, z: mz, count: 48, color: [0.62, 0.98, 1.0], minSpd: 5, maxSpd: 15, type: 1 });
    def.vx = toX * 8.6; def.vz = toZ * 8.6;
    def.takeDamage(COMBAT.DMG_THRUST, atk, '惊鸿突刺!', '#8ef7ff', 1.4);
    grantCounterRewards(atk, alreadyRewarded, '破气乘势!');
    if (def.state !== ST.BROKEN_KNEEL && def.state !== ST.DEAD) def.setState(ST.HITSTUN, 0.62);
    if (atk.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) tutorial.onEvent('thrust_hit');
    return 'REWARDED';
  }

  // --- CASE 4B: 惊魂枪 格挡剑气后的凌空跃砸 (SPEAR_SLAM: 58 dmg + Rewards) ---
  if (kind === 'SPEAR_SLAM') {
    sfx.playSpearSlam();
    game.hitStop = 0.13;
    addCamImpact({
      shake: 0.82,
      zoom: 0.96,
      fov: 6.0,
      roll: 0.056,
      kickY: -0.95,
      freq: 30
    });
    addShockwave(atk.x, 0.22, atk.z, [1.0, 0.68, 0.28], 0.35, 6.8, 0.48, 0, 0, true);
    addShockwave(mx, 0.45, mz, [1.0, 0.88, 0.52], 0.25, 5.0, 0.38, 0, 0, false);
    addDynLight(mx, 1.1, mz, [1.0, 0.68, 0.28], 11.5, 0.46);
    spawnParticles({ x: mx, y: 0.5, z: mz, count: 58, color: [1.0, 0.72, 0.32], minSpd: 5, maxSpd: 16, type: 1 });
    spawnParticles({ x: mx, y: 0.4, z: mz, count: 18, color: [0.12, 0.10, 0.14], minSpd: 2, maxSpd: 8, minSize: 0.45, maxSize: 0.95, type: 2, gravity: 0.3 });
    def.vx = toX * 9.0; def.vz = toZ * 9.0;
    def.takeDamage(COMBAT.DMG_SPEAR_SLAM, atk, '惊魂坠月砸!', '#ffbe6b', 1.44);
    grantCounterRewards(atk, alreadyRewarded, '震岳破气!');
    if (def.state !== ST.BROKEN_KNEEL && def.state !== ST.DEAD) def.setState(ST.HITSTUN, 0.68);
    if (atk.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) tutorial.onEvent('spear_slam_hit');
    return 'REWARDED';
  }

  // --- CASE 5: 流云剑 绕背3段连招 (C1撩10 -> C2刺10 -> C3 X字斩 8x2!) ---
  if (kind === 'C1' || kind === 'C2' || kind === 'C3' || kind === 'C3_X2') {
    const isX2 = kind === 'C3_X2';
    const idx = kind === 'C1' ? 0 : (kind === 'C2' ? 1 : 2);
    const dmg = COMBAT.DMG_WRAP_COMBO[idx];
    const lbl = kind === 'C1' ? '绕背·撩' : (kind === 'C2' ? '绕背·刺' : (isX2 ? 'X字斩!' : 'X字斩'));
    sfx.playImpact(isX2, isX2);
    game.hitStop = isX2 ? 0.10 : 0.048;
    addCamImpact({
      shake: isX2 ? 0.52 : 0.22,
      zoom: isX2 ? -0.74 : -0.28,
      fov: isX2 ? -4.6 : -1.8,
      roll: isX2 ? 0.042 : 0.018,
      kickX: isX2 ? toX * 0.28 : 0,
      kickZ: isX2 ? toZ * 0.28 : 0,
      freq: isX2 ? 42 : 56
    });
    addShockwave(mx, my, mz, [0.42, 1.0, 0.88], 0.2, isX2 ? 4.8 : 2.6, 0.34, isX2 ? 0 : PI * 0.5, atk.yaw, isX2);
    const roll = kind === 'C3' ? 0.78 : (isX2 ? -0.78 : (idx - 1) * 0.55);
    addSlashRift(mx, my, mz, atk.yaw, roll, [0.45, 1.0, 0.9], (idx === 2) ? 4.4 : 3.2, 0.40);
    addDynLight(mx, my, mz, [0.45, 1.0, 0.9], isX2 ? 8.5 : 5.0, 0.3);
    spawnParticles({ x: mx, y: my, z: mz, count: isX2 ? 36 : 18, color: [0.45, 1.0, 0.88], minSpd: 3, maxSpd: isX2 ? 12 : 8, type: 1 });
    if (isX2) {
      def.vx = toX * 8.2; def.vz = toZ * 8.2;
    }
    def.takeDamage(dmg, atk, lbl, '#7fffe8', isX2 ? 1.3 : 1.05);
    if (def.state !== ST.BROKEN_KNEEL && def.state !== ST.DEAD) {
      def.setState(ST.HITSTUN, isX2 ? 0.55 : 0.62);
    }
    if ((kind === 'C3' || isX2) && atk.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) {
      tutorial.onEvent('sword_wrap_c3');
    }
  }
}

// --- CASE 6: 惊魂枪 长按蓄力贯穿 / 滑步瞬发满蓄贯穿 命中结算 ---
function resolveSpearPierceHit(atk, def) {
  if (def.state === ST.DEAD || def.state === ST.EXEC_VICTIM) return false;
  if (def.isVoidPhased()) {
    addFloatingText(def.x, 2.32, def.z, '归墟虚化!', '#cfa2ff', 1.05);
    spawnParticles({ x: def.x, y: 1.2, z: def.z, count: 14, color: [0.76, 0.48, 1.0], minSpd: 2, maxSpd: 6, type: 0 });
    return false;
  }
  if (def.invuln > 0) {
    if (def.state === ST.DASH) {
      sfx.playWhoosh(1380, 0.18, 0.26);
      addFloatingText(def.x, 2.3, def.z, '滑步闪避!', '#9cf8ff', 1.1);
      spawnParticles({ x: def.x, y: 1.2, z: def.z, count: 16, color: [0.68, 0.98, 1.0], minSpd: 2.5, maxSpd: 6.5, type: 0 });
    }
    return false;
  }

  const mx = (atk.x + def.x) * 0.5, my = 1.25, mz = (atk.z + def.z) * 0.5;
  const dx = def.x - atk.x, dz = def.z - atk.z;
  const d = Math.hypot(dx, dz) || 1;
  const toX = dx / d, toZ = dz / d;
  const isFull = atk.pierceIsFull;
  const baseDmg = isFull
    ? COMBAT.DMG_SPEAR_PIERCE_MAX
    : Math.round(lerp(COMBAT.DMG_SPEAR_PIERCE_MIN, COMBAT.DMG_SPEAR_PIERCE_MID_MAX, atk.pierceRatio));

  // 6A: 招架 抵御 惊魂贯穿 (非满蓄 0 伤; 满蓄贯穿 75% 穿招 = 62 伤, 仍扣枪手 1 定力并触发招架反击!)
  if (def.isParrying()) {
    sfx.playParryClang(true);
    game.hitStop = 0.13;
    addCamImpact({
      shake: isFull ? 0.64 : 0.48,
      zoom: isFull ? -0.78 : -0.62,
      fov: isFull ? -4.8 : -3.8,
      roll: isFull ? 0.048 : 0.036,
      freq: 52
    });
    addShockwave(mx, my, mz, isFull ? [1.0, 0.84, 0.36] : [0.92, 0.96, 1.0], 0.25, 5.2, 0.42, PI * 0.5, def.yaw, true);
    addDynLight(mx, my, mz, [1.0, 0.88, 0.52], 9.5, 0.42);
    spawnParticles({ x: mx, y: my, z: mz, count: 44, color: [1.0, 0.86, 0.45], minSpd: 4, maxSpd: 14, type: 1 });

    if (isFull) {
      const penDmg = Math.round(baseDmg * COMBAT.QI_FULL_PARRY_PENETRATION);
      def.takeDamage(penDmg, atk, '满蓄贯穿穿招!', '#ffcf5c', 1.38);
      if (def.state === ST.DEAD) return true;
    }

    atk.vx = -toX * 7.2; atk.vz = -toZ * 7.2;
    const broke = atk.loseStance(1, '贯穿被招架');
    if (!broke) atk.setState(ST.STAGGER, 1.15);
    def.combatTarget = atk;
    def.setState(ST.PARRY_READY, 0.96);
    if (def.weapon === WEAPON.SPEAR) {
      triggerSpearParryPassThrough(def, atk);
      addCalligraphy(isFull ? '招架穿身 · 难卸余劲！' : '招架 · 穿身卸力！', isFull ? '满蓄贯穿穿透 75% · 穿行敌后立即反击！' : '穿行至敌后 · 立即反击！', '#ffe29c', false);
    } else {
      addCalligraphy(isFull ? '招架难御满蓄贯穿！' : '招架贯穿！', isFull ? '穿透 75% 伤害 · 仍可反手反击！' : '贯穿震僵 · 触发反击窗口！', '#ffe69b', false);
    }
    return true;
  }

  // 6B: 贯穿 击中 虚招 -> 破虚加成 + 扣1定力
  const beatFeint = def.isFeinting() || def.state === ST.FEINT;
  const dmg = beatFeint
    ? (isFull ? Math.round(baseDmg * 1.25) : Math.round(baseDmg * COMBAT.HEAVY_VS_FEINT_MULT))
    : baseDmg;
  const col = isFull ? [1.0, 0.84, 0.34] : [1.0, 0.54, 0.24];
  sfx.playImpact(true, isFull || beatFeint);
  game.hitStop = isFull ? 0.13 : 0.085;
  addCamImpact({
    shake: isFull ? 0.72 : (beatFeint ? 0.56 : 0.42),
    zoom: isFull ? -0.92 : (beatFeint ? -0.76 : -0.58),
    fov: isFull ? -5.8 : (beatFeint ? -4.8 : -3.6),
    roll: isFull ? 0.052 : 0.034,
    kickX: toX * (isFull ? 0.38 : 0.22),
    kickZ: toZ * (isFull ? 0.38 : 0.22),
    freq: isFull ? 36 : 44
  });
  addShockwave(mx, my, mz, col, 0.3, isFull ? 6.2 : 4.2, 0.42, PI * 0.5, atk.yaw, isFull);
  addSlashRift(mx, my, mz, atk.yaw + PI * 0.5, 0, col, isFull ? 5.6 : 4.0, 0.46);
  addDynLight(mx, my, mz, col, isFull ? 11.0 : 7.5, 0.40);
  spawnParticles({ x: mx, y: my, z: mz, count: isFull ? 50 : 30, color: col, minSpd: 4, maxSpd: isFull ? 15 : 11, type: 1 });
  def.vx = toX * (isFull ? 9.5 : 6.8);
  def.vz = toZ * (isFull ? 9.5 : 6.8);
  const lbl = isFull
    ? (atk.pierceInstant ? '瞬发满蓄贯穿!' : '满蓄贯穿!')
    : (beatFeint ? '贯穿破虚1.5×!' : '惊魂贯穿');
  def.takeDamage(dmg, atk, lbl, isFull ? '#ffe066' : '#ff9f54', isFull ? 1.46 : 1.22);
  if (atk.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) {
    tutorial.onEvent('spear_pierce_hit', { instant: !!atk.pierceInstant, full: !!isFull });
  }
  if (beatFeint) {
    if (atk.isPlayer) matchStats.doubles++;
    const broke = def.loseStance(1, '虚招被贯穿破防');
    if (!broke && def.state !== ST.DEAD) def.setState(ST.HITSTUN, 0.55);
  } else if (def.state !== ST.BROKEN_KNEEL && def.state !== ST.DEAD) {
    def.setState(ST.HITSTUN, isFull ? 0.58 : 0.42);
  }
  return false;
}
