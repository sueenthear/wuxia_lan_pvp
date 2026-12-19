'use strict';

/**
 * 客户端 Fighter 角色状态机与程序化武侠骨骼动画姿态
 */

class Fighter {
  constructor(isPlayer) {
    this.isPlayer = isPlayer;
    this.name = isPlayer ? '流云' : '断岳';
    this.trail = new SwordTrail(24);
    this.clothA = new RibbonCloth(7, 0.2);
    this.clothB = new RibbonCloth(7, 0.2);
    this.bladeBase = [0, 1, 0];
    this.bladeTip = [0, 2, 0];
    this.pose = this.defaultPose();
    this.reset();
  }
  defaultPose() {
    return {
      pelvisY: 0.94, torsoPitch: 0.08, torsoYaw: 0.15, torsoRoll: 0,
      headPitch: 0, headYaw: -0.1,
      rShX: -0.45, rShY: 0.2, rShZ: -0.25, rElbX: -0.55, swordX: 0.35, swordY: 0, swordZ: 0.12,
      lShX: -0.35, lShY: -0.2, lShZ: 0.35, lElbX: -0.65,
      rHipX: -0.15, rKneeX: 0.25, lHipX: 0.15, lKneeX: 0.22,
      bodySpin: 0, jumpY: 0
    };
  }
  reset() {
    this.x = this.isPlayer ? -0.35 : 0.35;
    this.y = 0;
    this.z = this.isPlayer ? -3.4 : 3.4;
    this.vx = 0; this.vz = 0;
    this.yaw = this.isPlayer ? Math.atan2(0.7, 6.8) : Math.atan2(-0.7, -6.8);
    this.hp = COMBAT.MAX_HP;
    this.maxHp = COMBAT.MAX_HP;
    this.displayHp = COMBAT.MAX_HP;
    this.title = '';
    this.palette = null;
    this.combatTarget = null;
    this.squadRole = 'SOLO';
    this.squadIdx = 0;
    this.stance = COMBAT.MAX_STANCE;
    this.stanceBroken = false;
    this.brokenTimer = 0;
    this.state = ST.IDLE;
    this.stateT = 0;
    this.stateDur = 0;
    this.weapon = WEAPON.SWORD; // 初始武器：流云剑 ('sword' | 'spear')
    this.skillId = this.skillId || 'poison_dart';
    this.skillCd = 0;
    this.skillUsesLeft = (SKILLS[this.skillId] && SKILLS[this.skillId].maxUses) || 0;
    this.skillKind = '';
    this.qiBreakWindow = 0;
    this.qiBreakTarget = null;
    this.voidPhaseTimer = 0;
    this.poisonLeft = 0;
    this.poisonDist = 0;
    this.poisonTimer = 0;
    this.poisonAttacker = null;
    this.rippleDistAccum = 0;
    this.prevJumpY = 0;
    this.switchTarget = null;
    this.switchSwapT = 0;
    this.switchSwapped = false;
    this.feintStep = 0;         // 剑: 1撩/2刺/3X字斩; 枪: 1刺/2连突刺(三段)
    this.hitDone = false;
    this.hit2Done = false;
    this.hit3Done = false;
    this.chargeTime = 0;
    this.qiTierChimed = 0;
    this.holdingHeavy = false;
    this.queuedCombo = false;
    this.moveHitT = 0;
    this.moveHit2T = 0;
    this.moveHit3T = 0;
    this.moveLungeT = 0;
    this.moveChainT = 0;
    this.parryStartT = 0;
    this.parryPassStart = null;
    this.parryPassEnd = null;
    this.parryPassDur = 0;
    this.dashCharges = COMBAT.DASH_MAX_CHARGES;
    this.dashRecharge = 0;
    this.dashInterval = 0;
    this.dashFeintTimer = 0;
    this.isDashFeint = false;
    this.flashTimer = 0;
    this.superArmorGlow = 0;
    this.bladeGlow = [0.6, 0.9, 1.0];
    this.bladeGlowInt = 0.15;
    this.shieldAlpha = 0;
    this.drillAlpha = 0;
    this.wrapStyle = 'shadow';
    this.wrapStart = null;
    this.wrapEnd = null;
    this.thrustStart = null;
    this.thrustEnd = null;
    this.pierceStart = null;
    this.pierceEnd = null;
    this.pierceRatio = 0;
    this.pierceIsFull = false;
    this.pierceInstant = false;
    this.pierceStartT = 0;
    this.pierceDashEndT = 0;
    this.pierceHitIds = new Set();
    this.dummyRegenDelay = 0;
    this.execBeats = [false, false, false];
    this.execOrigin = null;
    this.execLethal = false;
    this.lastCounterSource = '';
    this.trail.clear();
    this.clothA.reset(this.x, 1.4, this.z);
    this.clothB.reset(this.x, 1.4, this.z);
    this.moveInput = { f: 0, r: 0 };
    this.invuln = 0;
    this.parryBuffer = 0;
  }

  startupMult() {
    return this.stanceBroken ? COMBAT.BROKEN_STARTUP_MULT : 1.0;
  }
  qiThreshold() {
    return COMBAT.QI_CHARGE_THRESHOLD * this.startupMult();
  }
  qiMax() {
    return COMBAT.QI_CHARGE_MAX * this.startupMult();
  }
  getScaledQiDamage() {
    const th = this.qiThreshold(), mx = this.qiMax();
    const isFull = this.chargeTime >= mx - 0.001;
    const ratio = isFull ? 1.0 : clamp((this.chargeTime - th) / Math.max(0.01, mx - th), 0, 0.999);
    if (this.weapon === WEAPON.SPEAR) {
      const dmg = isFull
        ? COMBAT.DMG_SPEAR_PIERCE_MAX
        : Math.round(lerp(COMBAT.DMG_SPEAR_PIERCE_MIN, COMBAT.DMG_SPEAR_PIERCE_MID_MAX, ratio));
      const dist = isFull
        ? COMBAT.SPEAR_PIERCE_DIST_MAX
        : lerp(COMBAT.SPEAR_PIERCE_DIST_MIN, COMBAT.SPEAR_PIERCE_DIST_MID_MAX, ratio);
      return { ratio, dmg, isFull, dist };
    }
    const dmg = isFull
      ? COMBAT.DMG_SWORD_QI_MAX
      : Math.round(lerp(COMBAT.DMG_SWORD_QI, COMBAT.DMG_SWORD_QI_MID_MAX, ratio));
    return { ratio, dmg, isFull, dist: 0 };
  }
  canAct() {
    return this.state === ST.IDLE;
  }
  canDash() {
    return this.dashCharges > 0 && this.dashInterval <= 0;
  }
  isVoidPhased() {
    return this.voidPhaseTimer > 0;
  }
  setSkill(id) {
    this.skillId = SKILLS[id] ? id : 'poison_dart';
    this.skillCd = 0;
    this.skillUsesLeft = SKILLS[this.skillId].maxUses || 0;
    this.qiBreakWindow = 0;
    this.qiBreakTarget = null;
  }
  useSkill(opp) {
    if (this.state === ST.DEAD || this.state === ST.EXEC_VICTIM || this.state === ST.EXEC_ATK) return false;
    const sid = this.skillId || 'poison_dart';
    const def = SKILLS[sid] || SKILLS.poison_dart;

    // 4. 归墟影：CD 70s，虚化无敌 3s，僵直/受击/破定跪地状态下均可强行脱身！
    if (sid === 'void_phase') {
      if (this.skillCd > 0) return false;
      const fromStagger = (this.state === ST.STAGGER || this.state === ST.HITSTUN || this.state === ST.BROKEN_KNEEL);
      this.holdingHeavy = false;
      this.chargeTime = 0;
      this.qiTierChimed = 0;
      if (this.isPlayer) sfx.stopChargeHum();
      this.voidPhaseTimer = COMBAT.SKILL_VOID_DURATION;
      this.skillCd = COMBAT.SKILL_VOID_CD;
      if (fromStagger || this.state === ST.HEAVY_CHARGE) {
        this.setState(ST.IDLE);
      }
      sfx.playSkillVoid();
      addShockwave(this.x, 1.15, this.z, [0.72, 0.45, 1.0], 0.25, 4.4, 0.45, 0, 0, true);
      addDynLight(this.x, 1.35, this.z, [0.72, 0.42, 1.0], 9.0, 0.48);
      spawnParticles({ x: this.x, y: 1.1, z: this.z, count: 34, color: [0.76, 0.48, 1.0], minSpd: 2.5, maxSpd: 9, type: 0 });
      addCalligraphy('归墟影 · 虚化！', '3秒无敌虚化 · 免疫一切伤害与僵直', '#c99bff', false);
      if (this.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) {
        tutorial.onEvent('void_used', { fromStagger });
      }
      return true;
    }

    // 3. 金创药：恢复 10% 生命，全局限 3 次
    if (sid === 'heal_potion') {
      if (this.skillUsesLeft <= 0 || this.skillCd > 0) return false;
      if (this.state === ST.BROKEN_KNEEL || this.state === ST.STAGGER) return false;
      if (this.hp >= this.maxHp) {
        addFloatingText(this.x, 2.35, this.z, '气血已满', '#ffe28a', 0.95);
        return false;
      }
      const healAmt = Math.max(1, Math.round(this.maxHp * COMBAT.SKILL_HEAL_RATIO));
      this.hp = Math.min(this.maxHp, this.hp + healAmt);
      this.skillUsesLeft--;
      this.skillCd = COMBAT.SKILL_HEAL_ICD;
      sfx.playSkillHeal();
      addShockwave(this.x, 0.9, this.z, [0.45, 1.0, 0.72], 0.25, 3.6, 0.42, 0, 0, false);
      addDynLight(this.x, 1.3, this.z, [0.55, 1.0, 0.72], 7.5, 0.42);
      spawnParticles({ x: this.x, y: 0.7, z: this.z, count: 28, color: [0.55, 1.0, 0.72], vy: 4.0, minSpd: 1.2, maxSpd: 4.5, gravity: -2.0, type: 0 });
      addFloatingText(this.x, 2.38, this.z, `+${healAmt} 金创药 (剩${this.skillUsesLeft}次)`, '#7fffa8', 1.15);
      if (this.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) {
        tutorial.onEvent('heal_used');
      }
      return true;
    }

    // 2. 破气斩：CD 15s，剑气命中后点按 E 追击 12 伤 + 防卡墙击退 + 扣 1 格定力
    if (sid === 'qi_break') {
      if (this.skillCd > 0) return false;
      const canCast = (
        this.canAct() || this.state === ST.QI_CAST || this.state === ST.DASH ||
        this.state === ST.HEAVY_CHARGE || this.state === ST.FEINT || this.state === ST.PARRY_READY || this.state === ST.THRUST_READY
      );
      if (!canCast) return false;
      const target = (this.qiBreakTarget && this.qiBreakTarget.state !== ST.DEAD) ? this.qiBreakTarget : opp;
      if (this.qiBreakWindow <= 0 || !target || target.state === ST.DEAD) {
        addFloatingText(this.x, 2.32, this.z, '需剑气命中后发动!', '#7ce8ff', 0.92);
        return false;
      }
      this.holdingHeavy = false;
      this.chargeTime = 0;
      if (this.isPlayer) sfx.stopChargeHum();
      this.qiBreakWindow = 0;
      this.skillCd = COMBAT.SKILL_QIBREAK_CD;
      this.skillKind = 'qi_break';
      this.combatTarget = target;
      this.faceTarget(target, 1.0, true);
      const dx = target.x - this.x, dz = target.z - this.z;
      const d = Math.hypot(dx, dz) || 1;
      const rawEx = target.x - (dx / d) * 1.85;
      const rawEz = target.z - (dz / d) * 1.85;
      const safeChase = clampToArena(rawEx, rawEz, game.mapId, 0.7);
      this.thrustStart = { x: this.x, z: this.z };
      this.thrustEnd = safeChase;
      this.setState(ST.SKILL_CAST, 0.44);
      this.moveHitT = 0.16;
      this.moveLungeT = 0.16;
      this.invuln = 0.28;
      sfx.playSkillQiBreak();
      addCalligraphy('破气斩！', '剑气追击 · 12伤击退并破 1 格定力', '#72efff', false);
      for (let i = 0; i < 4; i++) {
        const f = i / 4;
        spawnAfterimage(this, lerp(this.thrustStart.x, this.thrustEnd.x, f), 0, lerp(this.thrustStart.z, this.thrustEnd.z, f), this.yaw, [0.42, 0.95, 1.0], 0.36);
      }
      return true;
    }

    // 1. 流毒标：CD 30s，投掷毒标，命中后敌每移动 2m 流血 10 点，上限 50
    if (sid === 'poison_dart') {
      if (this.skillCd > 0) return false;
      const canCast = (this.canAct() || this.state === ST.HEAVY_CHARGE || (this.state === ST.DASH && this.stateT >= 0.12));
      if (!canCast) return false;
      this.holdingHeavy = false;
      this.chargeTime = 0;
      if (this.isPlayer) sfx.stopChargeHum();
      this.faceTarget(opp, 1.0);
      this.skillCd = COMBAT.SKILL_POISON_CD;
      this.skillKind = 'poison_dart';
      this.combatTarget = opp;
      this.setState(ST.SKILL_CAST, 0.30);
      this.moveHitT = 0.09;
      sfx.playSkillPoison();
      return true;
    }
    return false;
  }
  grantDashCharge() {
    this.dashInterval = 0;
    if (this.dashCharges < COMBAT.DASH_MAX_CHARGES) {
      this.dashCharges++;
      if (this.dashCharges >= COMBAT.DASH_MAX_CHARGES) this.dashRecharge = 0;
    }
  }
  canCancelIntoParry() {
    if (this.state === ST.IDLE) return true;
    if (this.state === ST.HEAVY_CHARGE) return true;
    if (this.state === ST.DASH && this.stateT >= 0.12) return true;
    if (this.state === ST.FEINT && this.hitDone && this.stateT >= this.moveHitT + 0.12) return true;
    if (this.state === ST.HEAVY_SLASH && this.hitDone && this.stateT >= this.moveHitT + 0.14) return true;
    if (this.state === ST.QI_CAST && this.hitDone && this.stateT >= this.moveHitT + 0.20) return true;
    if (this.state === ST.SPEAR_PIERCE && this.stateT >= this.pierceDashEndT + 0.14) return true;
    return false;
  }
  canSwitchWeapon() {
    if (this.state === ST.IDLE || this.state === ST.HEAVY_CHARGE) return true;
    if (this.state === ST.DASH && this.stateT >= 0.14) return true;
    if (this.state === ST.FEINT && this.hitDone && this.stateT >= this.moveHitT + 0.14) return true;
    if (this.state === ST.HEAVY_SLASH && this.hitDone && this.stateT >= this.moveHitT + 0.16) return true;
    if (this.state === ST.QI_CAST && this.hitDone && this.stateT >= this.moveHitT + 0.18) return true;
    if (this.state === ST.SPEAR_PIERCE && this.stateT >= this.pierceDashEndT + 0.14) return true;
    return false;
  }
  isParrying() {
    return this.state === ST.PARRY && this.stateT >= this.parryStartT && this.stateT <= this.parryStartT + COMBAT.PARRY_ACTIVE;
  }
  isParryVulnerableToFeint() {
    // Active parry OR brief parry startup/end-lag can be cleanly broken by Feint
    return this.state === ST.PARRY && this.stateT <= this.parryStartT + COMBAT.PARRY_ACTIVE + 0.12;
  }
  isHeavySuperArmor() {
    if (this.state === ST.HEAVY_SLASH && this.stateT < this.moveHitT + 0.11) return true;
    if (this.state === ST.SPEAR_PIERCE && this.stateT >= this.pierceStartT && this.stateT <= this.pierceDashEndT) return true;
    return false;
  }
  isFeinting() {
    if (this.state !== ST.FEINT) return false;
    const endT = Math.max(this.moveHitT, this.moveHit2T, this.moveHit3T) + 0.16;
    return this.stateT < endT;
  }

  setState(st, dur = 0) {
    if (this.state === ST.HEAVY_CHARGE && st !== ST.HEAVY_CHARGE && this.isPlayer) {
      sfx.stopChargeHum();
    }
    if (st !== ST.FEINT) {
      this.isDashFeint = false;
      this.feintStep = 0;
    }
    if (st !== ST.PARRY_READY) {
      this.parryPassDur = 0;
    }
    if (st === ST.STAGGER || st === ST.HITSTUN || st === ST.BROKEN_KNEEL || st === ST.EXEC_VICTIM || st === ST.DEAD) {
      this.dashFeintTimer = 0;
    }
    this.state = st;
    this.stateT = 0;
    this.stateDur = dur;
    this.hitDone = false;
    this.hit2Done = false;
    this.hit3Done = false;
    this.moveHit2T = 0;
    this.moveHit3T = 0;
    this.queuedCombo = false;
  }

  startWeaponSwitch(opp) {
    if (!this.canSwitchWeapon()) return false;
    this.holdingHeavy = false;
    this.chargeTime = 0;
    this.qiTierChimed = 0;
    this.dashFeintTimer = 0;
    const target = this.weapon === WEAPON.SWORD ? WEAPON.SPEAR : WEAPON.SWORD;
    const m = this.startupMult();
    const swapT = COMBAT.WEAPON_SWITCH_STARTUP * m;
    const totalDur = swapT + COMBAT.WEAPON_SWITCH_RECOVERY;
    this.switchTarget = target;
    this.switchSwapT = swapT;
    this.switchSwapped = false;
    this.setState(ST.WEAPON_SWITCH, totalDur);
    if (opp) this.faceTarget(opp, 0.6);
    sfx.playWhoosh(target === WEAPON.SPEAR ? 760 : 1280, 0.14, 0.18);
    return true;
  }

  faceTarget(opp, speed = 1.0, forceOpp = false) {
    let desired;
    if (!forceOpp && !net.active && this.isPlayer && !camState.targetLocked) {
      desired = camState.freeYaw;
    } else if (opp) {
      desired = Math.atan2(opp.x - this.x, opp.z - this.z);
    } else {
      desired = this.yaw;
    }
    this.yaw = speed >= 1.0 ? desired : lerpAngle(this.yaw, desired, speed);
  }

  startFeint(opp) {
    if (this.state === ST.PARRY_READY) {
      this.startCounter(opp);
      return true;
    }
    if (this.state === ST.THRUST_READY) {
      this.startThrust(opp);
      return true;
    }
    if (this.state === ST.FEINT_WRAP || this.state === ST.FEINT_C1 || this.state === ST.FEINT_C2) {
      if (this.weapon === WEAPON.SWORD) {
        this.queuedCombo = true;
        return true;
      }
      return false;
    }
    // Queue next stage in weapon's normal Feint combo chain!
    // 流云剑: 1撩 -> 2刺 -> 3X字斩; 惊魂枪: 1刺 <-> 2连突刺(三段) 两段循环
    if (this.state === ST.FEINT) {
      if (this.weapon === WEAPON.SWORD && (this.feintStep === 1 || this.feintStep === 2)) {
        this.queuedCombo = true;
        return true;
      }
      if (this.weapon === WEAPON.SPEAR && (this.feintStep === 1 || this.feintStep === 2)) {
        this.queuedCombo = true;
        return true;
      }
      return false;
    }
    const isSpear = this.weapon === WEAPON.SPEAR;
    // 流云剑：滑步后可取消衔接虚招「疾影虚刺」；惊魂枪：无滑步虚招衔接（惊魂枪滑步衔接蓄劲贯穿）
    const canDashCancel = (!isSpear && this.state === ST.DASH && this.stateT >= 0.18);
    if (!this.canAct() && !canDashCancel) return false;
    const isDashThrust = (!isSpear && this.dashFeintTimer > 0);
    this.dashFeintTimer = 0;
    const m = this.startupMult();
    const hitT = (isDashThrust ? 0.27 : (isSpear ? 0.24 : 0.25)) * m;
    this.faceTarget(opp, 1.0);
    // 惊魂枪 1 段后大幅增加衔接 2 段间隔，防止贴脸无脑连突刺压死
    const recDur = isDashThrust ? 0.34 : (isSpear ? 0.44 : 0.30);
    this.setState(ST.FEINT, recDur + hitT);
    this.feintStep = 1;
    this.isDashFeint = isDashThrust;
    this.moveHitT = hitT;
    this.moveLungeT = hitT + (isDashThrust ? 0.05 : 0.04);
    this.moveChainT = hitT + (isDashThrust ? 0.14 : (isSpear ? COMBAT.SPEAR_F1_CHAIN_GAP : 0.10));
    if (isDashThrust) {
      const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
      const col = [0.35, 0.98, 0.92];
      sfx.playWhoosh(1320, 0.22, 0.28);
      spawnAfterimage(this, this.x, 0, this.z, this.yaw, col, 0.38);
      spawnAfterimage(this, this.x + fx * 0.65, 0, this.z + fz * 0.65, this.yaw, col, 0.30);
      addShockwave(this.x + fx * 0.5, 1.15, this.z + fz * 0.5, col, 0.22, 1.9, 0.22, PI * 0.5, this.yaw, false);
      spawnParticles({ x: this.x, y: 0.9, z: this.z, count: 14, color: col, vx: -fx * 3.5, vz: -fz * 3.5, minSpd: 1.5, maxSpd: 5.5, type: 0 });
    } else {
      sfx.playFeintSlash(0);
    }
    return true;
  }

  startSpearPierce(opp, ratio, isFull, isInstant = false) {
    const m = this.startupMult();
    this.holdingHeavy = false;
    this.chargeTime = 0;
    this.qiTierChimed = 0;
    this.dashFeintTimer = 0;
    if (this.isPlayer) sfx.stopChargeHum();
    this.faceTarget(opp, 1.0);
    const dirX = Math.sin(this.yaw), dirZ = Math.cos(this.yaw);
    const travel = isFull
      ? COMBAT.SPEAR_PIERCE_DIST_MAX
      : lerp(COMBAT.SPEAR_PIERCE_DIST_MIN, COMBAT.SPEAR_PIERCE_DIST_MID_MAX, ratio);
    const safeEnd = clampToArena(this.x + dirX * travel, this.z + dirZ * travel, game.mapId, 0.55);
    const ex = safeEnd.x, ez = safeEnd.z;
    const startT = (isInstant ? 0.22 : 0.12) * m;
    const dashT = clamp(travel / 30.0, 0.20, 0.36);
    const recT = isFull ? 0.34 : 0.26;
    this.pierceStart = { x: this.x, z: this.z };
    this.pierceEnd = { x: ex, z: ez };
    this.pierceRatio = isFull ? 1.0 : ratio;
    this.pierceIsFull = isFull;
    this.pierceInstant = isInstant;
    this.pierceStartT = startT;
    this.pierceDashEndT = startT + dashT;
    this.pierceHitIds = new Set();
    this.setState(ST.SPEAR_PIERCE, startT + dashT + recT);
    this.moveHitT = startT;
    this.moveLungeT = startT + dashT;

    const col = isFull ? [1.0, 0.84, 0.34] : [1.0, 0.54, 0.26];
    sfx.playThrustDash();
    addCamImpact({
      shake: isFull ? 0.28 : 0.18,
      zoom: isFull ? 0.62 : 0.38,
      fov: isFull ? 4.4 : 2.8,
      roll: isFull ? 0.024 : 0.014,
      freq: 54
    });
    if (isInstant) {
      addCalligraphy('瞬发 · 满蓄贯穿！', '滑步变招 · 惊魂枪龙破长空', '#ffd96b', false);
      addShockwave(this.x, 1.15, this.z, [1.0, 0.86, 0.36], 0.28, 3.6, 0.30, PI * 0.5, this.yaw, true);
      addDynLight(this.x, 1.35, this.z, [1.0, 0.82, 0.32], 9.0, 0.34);
    } else if (isFull) {
      addShockwave(this.x, 1.15, this.z, col, 0.25, 3.2, 0.28, PI * 0.5, this.yaw, true);
      addDynLight(this.x, 1.35, this.z, col, 8.2, 0.30);
    }
    spawnParticles({
      x: this.x, y: 1.1, z: this.z, count: isFull ? 28 : 16, color: col,
      vx: -dirX * 5, vz: -dirZ * 5, minSpd: 1.8, maxSpd: 7.5, type: 0
    });
    return true;
  }

  startHeavyPress(opp) {
    if (this.state === ST.PARRY_READY) {
      this.startCounter(opp);
      return true;
    }
    if (this.state === ST.THRUST_READY) {
      this.startThrust(opp);
      return true;
    }
    // 惊魂枪变招：滑步后点按蓄劲 -> 无需蓄力瞬发满蓄贯穿！
    const canDashCancelHeavy = (this.state === ST.DASH && this.stateT >= 0.16);
    if (this.weapon === WEAPON.SPEAR && this.dashFeintTimer > 0 && (this.canAct() || canDashCancelHeavy)) {
      return this.startSpearPierce(opp, 1.0, true, true);
    }
    if (!this.canAct()) return false;
    this.dashFeintTimer = 0;
    this.faceTarget(opp, 1.0);
    this.holdingHeavy = true;
    this.chargeTime = 0;
    this.qiTierChimed = 0;
    this.setState(ST.HEAVY_CHARGE, this.qiMax());
    if (this.isPlayer) sfx.startChargeHum();
    sfx.playHeavyTelegraph();
    return true;
  }

  releaseHeavy(opp) {
    if (this.state !== ST.HEAVY_CHARGE) {
      this.holdingHeavy = false;
      return;
    }
    this.holdingHeavy = false;
    this.dashFeintTimer = 0;
    if (this.isPlayer) sfx.stopChargeHum();
    this.faceTarget(opp, 1.0);
    const m = this.startupMult();
    if (this.chargeTime >= this.qiThreshold()) {
      if (this.weapon === WEAPON.SPEAR) {
        // 惊魂枪蓄力释放：向前贯穿突进（位移与伤害随蓄力递增）
        const { ratio, isFull } = this.getScaledQiDamage();
        this.startSpearPierce(opp, ratio, isFull, false);
      } else {
        // 流云剑蓄力释放：3D 弯月剑气
        const castHitT = 0.14 * m;
        this.setState(ST.QI_CAST, 0.42 + castHitT);
        this.moveHitT = castHitT;
      }
    } else {
      // Tap/Short Hold -> 剑: 蓄劲重斩 / 枪: 惊魂横斩 (startup +50% if stance-broken!)
      const isSpear = this.weapon === WEAPON.SPEAR;
      const hitT = (isSpear ? 0.28 : 0.27) * m;
      this.setState(ST.HEAVY_SLASH, (isSpear ? 0.34 : 0.32) + hitT);
      this.moveHitT = hitT;
      this.moveLungeT = 0.15 * m;
      this.stateT = Math.min(this.chargeTime * 0.48, 0.09 * m);
    }
  }

  startParry(opp) {
    if (this.state === ST.PARRY_READY && this.stateT >= 0.05) {
      this.parryBuffer = 0;
      this.startCounter(opp);
      return true;
    }
    if (this.state === ST.THRUST_READY && this.stateT >= 0.05) {
      this.parryBuffer = 0;
      this.startThrust(opp);
      return true;
    }
    // Crisp low-latency parry entry: cancel idle, heavy charge, mid-dash, or late post-hit recovery
    if (!this.canCancelIntoParry()) return false;
    this.parryBuffer = 0;
    this.holdingHeavy = false;
    this.dashFeintTimer = 0;
    this.faceTarget(opp, 1.0);
    // In broken stance, even Parry takes a sluggish +0.12s startup before guard activates!
    this.parryStartT = this.stanceBroken ? 0.12 : 0.0;
    this.setState(ST.PARRY, this.parryStartT + COMBAT.PARRY_ACTIVE + COMBAT.PARRY_RECOVERY);
    // Instant frame-0 visual ward engagement when healthy; ramps up during startup when broken
    this.shieldAlpha = this.stanceBroken ? 0.25 : 0.96;
    this.bladeGlow = [0.85, 0.96, 1.0];
    this.bladeGlowInt = this.stanceBroken ? 0.55 : 1.25;
    this.computePose(game.time);
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    addShockwave(this.x + fx * 0.85, 1.18, this.z + fz * 0.85, [0.82, 0.95, 1.0], 0.25, 1.45, 0.16, PI * 0.5, this.yaw, false);
    sfx.playWhoosh(1080, 0.11, 0.18);
    return true;
  }

  startCounter(opp) {
    const t = (!net.active && this.isPlayer && this.combatTarget && this.combatTarget.state !== ST.DEAD) ? this.combatTarget : opp;
    const m = this.startupMult();
    const hitT = 0.14 * m;
    this.faceTarget(t, 1.0, true);
    this.setState(ST.COUNTER, 0.36 + hitT);
    this.moveHitT = hitT;
    this.moveLungeT = hitT + 0.02;
    this.invuln = 0.45;
    sfx.playWhoosh(1250, 0.22, 0.3);
    addCalligraphy('招架反击！', '以静制动 · 高额反斩回气', '#e8f4ff', false);
    if (this.isPlayer) matchStats.parries++;
  }

  startThrust(opp) {
    const t = (!net.active && this.isPlayer && this.combatTarget && this.combatTarget.state !== ST.DEAD) ? this.combatTarget : opp;
    const m = this.startupMult();
    const isSpear = this.weapon === WEAPON.SPEAR;
    const hitT = (isSpear ? 0.42 : 0.22) * m;
    this.faceTarget(t, 1.0, true);
    this.thrustStart = { x: this.x, z: this.z };
    const dx = t.x - this.x, dz = t.z - this.z;
    const dist = Math.hypot(dx, dz) || 1;
    const targetDist = Math.max(0, dist - (isSpear ? 1.35 : 1.55));
    this.thrustEnd = {
      x: this.x + (dx / dist) * targetDist,
      z: this.z + (dz / dist) * targetDist
    };
    this.setState(ST.THRUST, (isSpear ? 0.38 : 0.40) + hitT);
    this.moveHitT = hitT;
    this.moveLungeT = isSpear ? hitT : 0.24 * m;
    this.invuln = (isSpear ? 0.58 : 0.52) + Math.max(0, hitT - 0.22);
    sfx.playThrustDash();
    addCamImpact({
      shake: isSpear ? 0.28 : 0.24,
      zoom: isSpear ? 0.52 : 0.44,
      fov: isSpear ? 3.8 : 3.4,
      roll: 0.020,
      kickY: isSpear ? 0.34 : 0,
      freq: 52
    });
    if (isSpear) {
      addCalligraphy('惊魂坠月砸！', '格挡剑气 · 腾空跃起裂地重砸', '#ffba6b', false);
    } else {
      addCalligraphy('惊鸿突刺！', '破气追身 · 贯虹回气', '#8bf7ff', false);
    }
    if (this.isPlayer) matchStats.parries++;
    // Spawn 5 phantom afterimages along path (aerial arc for Spear leap-slam!)
    for (let i = 0; i < 5; i++) {
      const f = i / 5;
      spawnAfterimage(
        this,
        lerp(this.thrustStart.x, this.thrustEnd.x, f),
        isSpear ? Math.sin(f * PI) * 4.2 : 0,
        lerp(this.thrustStart.z, this.thrustEnd.z, f),
        this.yaw,
        isSpear ? [1.0, 0.72, 0.34] : [0.55, 0.92, 1.0],
        0.48 - f * 0.06
      );
    }
  }

  startDash(opp, mf, mr) {
    const canCancelHeavy = (this.state === ST.HEAVY_CHARGE || this.state === ST.HEAVY_SLASH);
    if ((!this.canAct() && !canCancelHeavy) || !this.canDash()) return false;
    const cancelledHeavy = canCancelHeavy;
    this.holdingHeavy = false;
    if (cancelledHeavy && this.isPlayer) sfx.stopChargeHum();
    const freeMode = (!net.active && this.isPlayer && !camState.targetLocked);
    let fx, fz;
    if (freeMode) {
      fx = Math.sin(camState.freeYaw);
      fz = Math.cos(camState.freeYaw);
    } else {
      const dx = opp.x - this.x, dz = opp.z - this.z;
      const dist = Math.hypot(dx, dz) || 1;
      fx = dx / dist; fz = dz / dist;
    }
    const rx = -fz, rz = fx;
    let vx = fx * mf + rx * mr;
    let vz = fz * mf + rz * mr;
    const vl = Math.hypot(vx, vz);
    if (vl < 0.05) {
      // In free action-cam mode default dash forward along camera; in lock-on default evade back
      vx = freeMode ? fx : -fx;
      vz = freeMode ? fz : -fz;
    } else {
      vx /= vl; vz /= vl;
    }
    if (freeMode) this.yaw = Math.atan2(vx, vz);
    this.vx = vx * 13.5;
    this.vz = vz * 13.5;
    if (this.dashCharges === COMBAT.DASH_MAX_CHARGES) {
      this.dashRecharge = COMBAT.DASH_RECHARGE_TIME;
    }
    this.dashCharges--;
    this.dashInterval = COMBAT.DASH_CHAIN_INTERVAL;
    this.dashFeintTimer = COMBAT.DASH_FEINT_WINDOW;
    this.invuln = 0.34;
    this.setState(ST.DASH, 0.32);
    sfx.playWhoosh(cancelledHeavy ? 1020 : 780, 0.17, 0.22);
    const ghostCol = cancelledHeavy
      ? [1.0, 0.84, 0.45]
      : (this.isPlayer ? [0.45, 0.92, 0.92] : [0.95, 0.42, 0.35]);
    spawnAfterimage(this, this.x, 0, this.z, this.yaw, ghostCol, 0.38);
    spawnAfterimage(this, this.x + vx * 0.45, 0, this.z + vz * 0.45, this.yaw, ghostCol, 0.30);
    spawnParticles({
      x: this.x, y: 0.18, z: this.z, count: 10, color: ghostCol,
      vx: -vx * 2.5, vz: -vz * 2.5, minSpd: 0.8, maxSpd: 3.2, gravity: 0.2,
      minSize: 0.14, maxSize: 0.26, minLife: 0.22, maxLife: 0.38, type: 0
    });
    if (this.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) {
      tutorial.onEvent('dash', { cancelledCharge: !!cancelledHeavy });
    }
    return true;
  }

  tryExecution(opp) {
    // Allow launching Execution from IDLE, PARRY_READY, THRUST_READY
    if (!this.canAct() && this.state !== ST.PARRY_READY && this.state !== ST.THRUST_READY) return false;
    let target = opp;
    if (!net.active && this.isPlayer && enemies.length > 1) {
      const valid = (e) => e && e.stanceBroken && e.state !== ST.EXEC_VICTIM && e.state !== ST.DEAD && Math.hypot(e.x - this.x, e.z - this.z) <= COMBAT.EXEC_RANGE;
      if (!valid(target)) {
        target = enemies.filter(valid).sort((a, b) => Math.hypot(a.x - this.x, a.z - this.z) - Math.hypot(b.x - this.x, b.z - this.z))[0];
      }
    }
    if (!target || !target.stanceBroken) return false;
    if (target.state === ST.EXEC_VICTIM || target.state === ST.DEAD) return false;
    const dist = Math.hypot(target.x - this.x, target.z - this.z);
    if (dist > COMBAT.EXEC_RANGE) return false;
    opp = target;
    this.combatTarget = opp;

    this.holdingHeavy = false;
    this.dashFeintTimer = 0;
    if (this.isPlayer) sfx.stopChargeHum();
    this.faceTarget(opp, 1.0, true);
    opp.faceTarget(this, 1.0, true);
    opp.holdingHeavy = false;
    if (!this.isPlayer) sfx.stopChargeHum();

    // Snap attacker cleanly in front of broken target
    const dx = opp.x - this.x, dz = opp.z - this.z;
    const d = Math.hypot(dx, dz) || 1;
    const nx = dx / d, nz = dz / d;
    if (d > 2.2) {
      spawnAfterimage(this, this.x, 0, this.z, this.yaw, [1.0, 0.45, 0.3], 0.5);
      const snap = clampToArena(opp.x - nx * 1.95, opp.z - nz * 1.95, game.mapId, 0.65);
      this.x = snap.x;
      this.z = snap.z;
    }
    this.execOrigin = { x: this.x, z: this.z, nx, nz };
    this.execBeats = [false, false, false];
    this.execLethal = (opp.hp <= 155);
    this.setState(ST.EXEC_ATK, 1.62);
    opp.setState(ST.EXEC_VICTIM, 1.68);
    this.invuln = 1.75;
    sfx.playExecutionBeat(0);
    addCamImpact({ shake: 0.36, zoom: -0.58, fov: -4.2, roll: 0.026, freq: 42 });
    addCalligraphy(this.execLethal ? '绝 杀 · 破 击' : '破 击', '定力已碎 · 一剑封喉', '#ff6b52', true);
    addDynLight(opp.x, 1.4, opp.z, [1.0, 0.3, 0.2], 8.0, 0.5);
    addShockwave(opp.x, 0.9, opp.z, [1.0, 0.32, 0.24], 0.4, 5.2, 0.45, PI * 0.5, 0, true);
    game.camExecTimer = 1.65;
    game.execActor = this;
    game.execTarget = opp;
    game.timeScale = 0.42;
    game.timeScaleRestore = 0.24;
    if (this.isPlayer) matchStats.playerExecs++;
    else matchStats.aiExecs++;
    return true;
  }

  loseStance(amount, reasonText) {
    if (this.stanceBroken || this.state === ST.DEAD || this.isVoidPhased()) return false;
    this.stance = Math.max(0, this.stance - amount);
    sfx.playStanceCrack();
    addCamImpact({ shake: 0.18, zoom: -0.22, fov: -1.4, freq: 58 });
    addFloatingText(this.x, 2.35, this.z, '-1 定力', '#ffd26a', 1.05);
    spawnParticles({
      x: this.x, y: 1.45, z: this.z, count: 16,
      color: this.isPlayer ? [0.45, 0.95, 0.88] : [1.0, 0.78, 0.32],
      minSpd: 3, maxSpd: 8, minSize: 0.16, maxSize: 0.3, type: 1
    });

    if (this.stance <= 0) {
      this.stanceBroken = true;
      this.brokenTimer = COMBAT.BROKEN_DURATION;
      this.holdingHeavy = false;
      if (this.isPlayer) sfx.stopChargeHum();
      this.setState(ST.BROKEN_KNEEL, COMBAT.KNEEL_DURATION);
      sfx.playStanceBreak();
      game.hitStop = Math.max(game.hitStop, 0.14);
      addCamImpact({ shake: 0.68, zoom: 0.88, fov: 5.4, roll: 0.048, kickY: -0.28, freq: 34 });
      addShockwave(this.x, 1.1, this.z, [1.0, 0.25, 0.22], 0.3, 6.2, 0.55, 0, 0, true);
      addShockwave(this.x, 1.2, this.z, [1.0, 0.82, 0.38], 0.2, 4.4, 0.45, PI * 0.5, this.yaw, false);
      addDynLight(this.x, 1.5, this.z, [1.0, 0.25, 0.2], 9.0, 0.55);
      spawnParticles({
        x: this.x, y: 1.3, z: this.z, count: 48,
        color: [1.0, 0.38, 0.25], minSpd: 4, maxSpd: 12, minSize: 0.18, maxSize: 0.42, type: 1
      });
      if (!this.isPlayer) {
        addCalligraphy('敌方破定！', '十秒内按 [F] 发动破击处决！', '#ff7c63', true);
        if (typeof tutorial !== 'undefined' && tutorial.active) tutorial.onEvent('enemy_stance_broken');
      } else {
        addCalligraphy('定力崩溃！', '十秒后定力复原 · 谨防敌方破击！', '#ff6454', true);
      }
      return true;
    }
    return false;
  }

  takeDamage(dmg, attacker, label = '', color = '#ffe59c', scale = 1.0, opts = {}) {
    if (this.state === ST.DEAD) return;
    if (this.isVoidPhased()) {
      addFloatingText(this.x, 2.32, this.z, '虚化免疫!', '#cfa2ff', 1.0);
      spawnParticles({ x: this.x, y: 1.2, z: this.z, count: 10, color: [0.76, 0.48, 1.0], minSpd: 1.5, maxSpd: 5, type: 0 });
      if (this.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) tutorial.onEvent('void_immune');
      return;
    }
    const wasCharging = (this.state === ST.HEAVY_CHARGE) && !opts.noInterrupt;
    const isTutorialImmortal = (!net.active && game.soloMode === 'tutorial');
    const isInfiniteDummy = (!net.active && !this.isPlayer && game.soloMode === 'dummy');
    if (isInfiniteDummy || isTutorialImmortal) {
      // 演武木桩与武学引导均不死：实时显示掉血与数字反馈，保底留 1 血防卡关
      this.hp = Math.max(1, this.hp - dmg);
      if (isInfiniteDummy) this.dummyRegenDelay = 1.6;
    } else {
      this.hp = Math.max(0, this.hp - dmg);
    }
    this.flashTimer = 0.14;
    if (attacker && attacker.isPlayer) matchStats.totalDmg += dmg;
    const txt = label ? `-${dmg} ${label}` : `-${dmg}`;
    addFloatingText(this.x + rand(-0.3, 0.3), 2.0 + rand(-0.1, 0.2), this.z, txt, color, scale);
    if (!isInfiniteDummy && !isTutorialImmortal && this.hp <= 0) {
      this.hp = 0;
      this.setState(ST.DEAD, 99);
      if (this.isPlayer) game.endMatch('lose');
      else game.onEnemyDefeated(this);
      return;
    }
    if (wasCharging) {
      this.holdingHeavy = false;
      this.chargeTime = 0;
      this.qiTierChimed = 0;
      this.setState(ST.HITSTUN, 0.44);
      addCamImpact({ shake: 0.26, zoom: 0.34, fov: 2.2, roll: 0.022, freq: 56 });
      addFloatingText(this.x, 2.42, this.z, '打断蓄力!', '#ff8a65', 1.12);
      addShockwave(this.x, 1.2, this.z, [1.0, 0.48, 0.26], 0.2, 2.6, 0.26, 0, 0, false);
      spawnParticles({ x: this.x, y: 1.25, z: this.z, count: 18, color: [1.0, 0.62, 0.3], minSpd: 2.5, maxSpd: 8, type: 1 });
      if (!this.isPlayer && attacker && attacker.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) {
        tutorial.onEvent('interrupt_charge');
      }
    }
  }

  // Update pose angles based on current state & timer
  computePose(time) {
    const p = this.pose;
    const t = this.stateT;
    const dur = Math.max(0.01, this.stateDur);
    const u = clamp(t / dur, 0, 1);
    const breath = Math.sin(time * 2.7 + (this.isPlayer ? 0 : 1.5)) * 0.03;

    // Reset base idle martial stance (Sword vs Spear authentic grip)
    const isSpear = this.weapon === WEAPON.SPEAR;
    p.pelvisY = 0.94 + breath * 0.4;
    p.torsoPitch = isSpear ? 0.12 : 0.08;
    p.torsoYaw = isSpear ? (this.isPlayer ? 0.34 : -0.32) : (this.isPlayer ? 0.26 : -0.24);
    p.torsoRoll = 0;
    p.headPitch = -0.04;
    p.headYaw = -p.torsoYaw * 0.85;
    if (isSpear) {
      // Classic wuxia diagonal spear guard (青龙献爪): shaft & crimson tassel clearly visible from over-the-shoulder cam!
      p.rShX = -0.28 + breath; p.rShY = 0.34; p.rShZ = -0.48;
      p.rElbX = -0.78;
      p.swordX = -0.92; p.swordY = 0.14; p.swordZ = -0.52;
      p.lShX = -0.78 - breath; p.lShY = -0.32; p.lShZ = 0.24;
      p.lElbX = -0.62;
    } else {
      p.rShX = -0.46 + breath; p.rShY = 0.25; p.rShZ = -0.28;
      p.rElbX = -0.55;
      p.swordX = -0.45; p.swordY = 0.08; p.swordZ = 0.12;
      p.lShX = -0.45 - breath; p.lShY = -0.35; p.lShZ = 0.48;
      p.lElbX = -0.82;
    }
    p.rHipX = -0.18; p.rKneeX = 0.30;
    p.lHipX = 0.22; p.lKneeX = 0.26;
    p.bodySpin = 0;
    p.jumpY = 0;

    this.shieldAlpha = lerp(this.shieldAlpha, 0, 0.25);
    this.drillAlpha = lerp(this.drillAlpha, 0, 0.25);
    this.superArmorGlow = lerp(this.superArmorGlow, 0, 0.2);
    this.bladeGlowInt = lerp(this.bladeGlowInt, 0.16, 0.15);

    const speed = Math.hypot(this.vx, this.vz);
    if (this.state === ST.IDLE && speed > 0.35) {
      const cyc = Math.sin(time * 9.5);
      p.pelvisY = 0.90 + Math.abs(cyc) * 0.04;
      p.rHipX = cyc * 0.42; p.rKneeX = Math.max(0.15, -cyc * 0.45 + 0.25);
      p.lHipX = -cyc * 0.42; p.lKneeX = Math.max(0.15, cyc * 0.45 + 0.25);
      p.torsoPitch = 0.16;
    }

    switch (this.state) {
      case ST.DASH: {
        p.pelvisY = 0.80;
        p.torsoPitch = 0.38;
        p.rShX = 0.48; p.rShZ = -0.42; p.swordX = 0.25;
        p.lShX = -0.8; p.lShZ = 0.4;
        p.rHipX = -0.5; p.rKneeX = 0.7; p.lHipX = 0.45; p.lKneeX = 0.3;
        break;
      }
      case ST.SKILL_CAST: {
        if (this.skillKind === 'qi_break') {
          this.bladeGlow = [0.42, 0.96, 1.0];
          this.bladeGlowInt = 2.0;
          const k = easeOutCubic(clamp(u * 2.1, 0, 1));
          p.pelvisY = 0.76;
          p.torsoPitch = 0.34;
          p.torsoYaw = lerp(-1.1, 1.28, k);
          p.rShX = -1.45; p.rShY = lerp(-0.95, 1.15, k); p.rElbX = -0.06; p.swordX = -0.14;
        } else {
          // 流毒标甩手飞镖姿势
          this.bladeGlow = [0.46, 1.0, 0.56];
          this.bladeGlowInt = 0.85;
          const k = easeOutCubic(clamp(u * 2.6, 0, 1));
          p.pelvisY = 0.84;
          p.torsoPitch = 0.22;
          p.torsoYaw = lerp(-0.55, 0.68, k);
          p.lShX = lerp(-0.4, -1.65, k); p.lShY = lerp(0.4, -0.2, k); p.lElbX = lerp(-1.05, -0.05, k);
        }
        break;
      }
      case ST.WEAPON_SWITCH: {
        // 切武器前后摇：反手纳兵 -> 拔兵振锋 -> 落势稳架
        const swU = clamp((this.switchSwapT || 0.18) / dur, 0.25, 0.72);
        this.bladeGlow = this.weapon === WEAPON.SPEAR ? [1.0, 0.62, 0.34] : [0.42, 0.98, 0.92];
        this.bladeGlowInt = u >= swU ? (1.35 * (1 - (u - swU) / Math.max(0.01, 1 - swU)) + 0.25) : 0.45;
        if (u < swU) {
          const k = easeInOutQuad(u / swU);
          p.pelvisY = lerp(0.94, 0.85, k);
          p.torsoYaw = lerp(0.26, -0.85, k);
          p.rShX = lerp(-0.5, -2.35, k); p.rShY = lerp(0.2, -0.55, k); p.rShZ = -0.32;
          p.rElbX = lerp(-0.55, -1.25, k);
          p.lShX = lerp(-0.45, -1.1, k); p.lShZ = 0.25;
        } else {
          const k = easeOutCubic((u - swU) / Math.max(0.01, 1 - swU));
          p.pelvisY = lerp(0.85, 0.94, k);
          p.torsoYaw = lerp(-0.85, 0.34, k);
          p.rShX = lerp(-2.35, isSpear ? -0.58 : -0.46, k);
          p.rShY = lerp(-0.55, 0.22, k);
          p.rElbX = lerp(-1.25, -0.52, k);
          p.swordX = lerp(-0.75, isSpear ? -0.18 : -0.45, k);
          p.lShX = lerp(-1.1, isSpear ? -0.95 : -0.45, k);
        }
        break;
      }
      case ST.FEINT: {
        if (this.isDashFeint) {
          this.bladeGlow = isSpear ? [1.0, 0.62, 0.32] : [0.35, 0.98, 1.0];
          this.bladeGlowInt = 1.65;
          const wU = clamp((this.moveHitT - 0.01) / dur, 0.36, 0.68);
          const sU = Math.min(0.88, wU + 0.28);
          this.drillAlpha = (u >= wU * 0.45 && u < sU) ? (1.0 - Math.max(0, (u - wU) / Math.max(0.01, sU - wU)) * 0.7) * 0.85 : 0;
          if (u < wU) {
            const k = easeOutCubic(u / wU);
            p.pelvisY = lerp(0.88, 0.72, k);
            p.torsoPitch = lerp(0.18, 0.44, k);
            p.torsoYaw = lerp(0.25, 0.48, k);
            p.rShX = lerp(-0.55, -1.78, k); p.rShY = lerp(0.2, 0.04, k); p.rShZ = -0.10;
            p.rElbX = lerp(-0.55, -0.05, k);
            p.swordX = lerp(-0.3, 0.0, k);
            p.lShX = lerp(-0.4, 0.72, k); p.lShZ = 0.45;
            p.rHipX = -0.62; p.rKneeX = 0.74; p.lHipX = 0.65; p.lKneeX = 0.25;
          } else if (u < sU) {
            const k = easeOutCubic((u - wU) / (sU - wU));
            p.pelvisY = 0.74;
            p.torsoPitch = lerp(0.44, 0.36, k);
            p.torsoYaw = 0.56;
            p.rShX = -1.88; p.rShY = 0.02; p.rShZ = -0.05;
            p.rElbX = -0.02;
            p.swordX = 0.0;
            p.lShX = 0.78; p.lShZ = 0.48;
            p.rHipX = -0.68; p.rKneeX = 0.78; p.lHipX = 0.70; p.lKneeX = 0.24;
          } else {
            const k = (u - sU) / Math.max(0.01, 1 - sU);
            p.pelvisY = lerp(0.74, 0.94, k);
            p.torsoPitch = lerp(0.36, 0.08, k);
            p.torsoYaw = lerp(0.56, 0.25, k);
            p.rShX = lerp(-1.88, -0.46, k);
            p.swordX = lerp(0.0, -0.45, k);
          }
          break;
        }
        if (isSpear) {
          // 惊魂枪虚招两段循环：1段「刺」，2段「连突刺(三段)」
          this.bladeGlow = [1.0, 0.58, 0.32];
          this.bladeGlowInt = this.feintStep === 2 ? 1.48 : 1.08;
          if (this.feintStep === 2) {
            // 三段连突刺：高速三连前送枪尖！
            const h1 = this.moveHitT || 0.16;
            const h3 = this.moveHit3T || (h1 + 0.22);
            if (t < h1) {
              const k = easeOutCubic(clamp(t / Math.max(0.01, h1), 0, 1));
              p.pelvisY = lerp(0.90, 0.78, k);
              p.torsoPitch = lerp(0.14, 0.32, k);
              p.torsoYaw = lerp(0.25, -0.45, k);
              p.rShX = lerp(-0.6, -1.15, k); p.rElbX = -0.95; p.swordX = -0.04;
              p.lShX = -1.2; p.lShZ = 0.15;
            } else if (t <= h3 + 0.09) {
              const span = Math.max(0.01, (h3 + 0.09) - h1);
              const pU = clamp((t - h1) / span, 0, 1);
              const pulse = Math.pow(Math.abs(Math.sin(pU * PI * 3)), 0.65);
              this.drillAlpha = 0.42 + pulse * 0.48;
              p.pelvisY = 0.76 - pulse * 0.05;
              p.torsoPitch = 0.30 + pulse * 0.12;
              p.torsoYaw = lerp(-0.22, 0.52, pulse);
              p.rShX = lerp(-1.12, -1.96, pulse);
              p.rShY = lerp(-0.18, 0.06, pulse);
              p.rShZ = -0.08;
              p.rElbX = lerp(-0.88, -0.02, pulse);
              p.swordX = 0.0;
              p.lShX = lerp(-1.15, -1.55, pulse); p.lShZ = 0.08; p.lElbX = lerp(-0.72, -0.15, pulse);
              p.rHipX = -0.52; p.rKneeX = 0.64; p.lHipX = 0.54; p.lKneeX = 0.26;
            } else {
              const k = clamp((t - (h3 + 0.09)) / Math.max(0.01, dur - (h3 + 0.09)), 0, 1);
              p.pelvisY = lerp(0.76, 0.94, k);
              p.torsoPitch = lerp(0.32, 0.12, k);
              p.torsoYaw = lerp(0.45, 0.34, k);
              p.rShX = lerp(-1.8, -0.58, k); p.rElbX = lerp(-0.08, -0.52, k);
              p.swordX = lerp(0.0, -0.18, k);
            }
          } else {
            // 1段：惊魂刺（干脆利落的直线长枪突刺）
            const wU = clamp((this.moveHitT - 0.01) / dur, 0.32, 0.65);
            const sU = Math.min(0.86, wU + 0.26);
            this.drillAlpha = (u >= wU * 0.6 && u < sU) ? 0.58 : 0;
            if (u < wU) {
              const k = easeOutCubic(u / wU);
              p.pelvisY = lerp(0.92, 0.80, k);
              p.torsoPitch = lerp(0.12, 0.28, k);
              p.torsoYaw = lerp(0.34, -0.52, k);
              p.rShX = lerp(-0.58, -0.95, k); p.rElbX = lerp(-0.52, -1.05, k); p.swordX = -0.08;
              p.lShX = -1.15; p.lShZ = 0.18;
            } else if (u < sU) {
              const k = easeOutCubic((u - wU) / (sU - wU));
              p.pelvisY = 0.76;
              p.torsoPitch = 0.36;
              p.torsoYaw = lerp(-0.52, 0.54, k);
              p.rShX = lerp(-0.95, -1.92, k); p.rShY = 0.04; p.rShZ = -0.06;
              p.rElbX = lerp(-1.05, -0.02, k); p.swordX = 0.0;
              p.lShX = lerp(-1.15, -1.48, k); p.lShZ = 0.1; p.lElbX = -0.18;
              p.rHipX = -0.55; p.rKneeX = 0.65; p.lHipX = 0.58; p.lKneeX = 0.25;
            } else {
              const k = (u - sU) / Math.max(0.01, 1 - sU);
              p.pelvisY = lerp(0.76, 0.94, k);
              p.torsoPitch = lerp(0.36, 0.12, k);
              p.torsoYaw = lerp(0.54, 0.34, k);
              p.rShX = lerp(-1.92, -0.58, k); p.rElbX = lerp(-0.02, -0.52, k);
              p.swordX = lerp(0.0, -0.18, k);
            }
          }
          break;
        }
        // 流云剑虚招3段优化动作：1段「撩」、2段「刺」、3段「X字斩（两连斜斩+收刀后摇）」
        this.bladeGlow = this.feintStep === 3 ? [0.58, 1.0, 0.88] : [0.35, 0.98, 0.88];
        this.bladeGlowInt = this.feintStep === 3 ? 1.55 : (this.feintStep === 2 ? 1.25 : 1.05);
        if (this.feintStep === 2) {
          // 2段：刺剑（疾速直线刺出）
          const wU = clamp((this.moveHitT - 0.01) / dur, 0.26, 0.58);
          const sU = Math.min(0.84, wU + 0.28);
          if (u < wU) {
            const k = easeOutCubic(u / wU);
            p.pelvisY = lerp(0.90, 0.78, k);
            p.torsoPitch = lerp(0.14, 0.30, k);
            p.torsoYaw = lerp(0.3, -0.42, k);
            p.rShX = lerp(-0.55, -0.85, k); p.rElbX = -1.05; p.swordX = -0.05;
            p.lShX = -0.55; p.lShZ = 0.55;
          } else if (u < sU) {
            const k = easeOutCubic((u - wU) / (sU - wU));
            p.pelvisY = 0.76;
            p.torsoPitch = 0.36;
            p.torsoYaw = lerp(-0.42, 0.58, k);
            p.rShX = lerp(-0.85, -1.86, k); p.rShY = 0.06; p.rShZ = -0.08;
            p.rElbX = lerp(-1.05, -0.02, k); p.swordX = 0.0;
            p.lShX = 0.65; p.lShZ = 0.52;
            p.rHipX = -0.56; p.rKneeX = 0.68; p.lHipX = 0.58; p.lKneeX = 0.24;
          } else {
            const k = (u - sU) / Math.max(0.01, 1 - sU);
            p.pelvisY = lerp(0.76, 0.94, k);
            p.torsoYaw = lerp(0.58, 0.26, k);
            p.rShX = lerp(-1.86, -0.46, k); p.swordX = lerp(0.0, -0.45, k);
          }
        } else if (this.feintStep === 3) {
          // 3段：X字斩（先斜斩\，紧接反斜斩/，最后优雅收刀后摇）
          const h1 = this.moveHitT || 0.22;
          const h2 = this.moveHit2T || (h1 + 0.11);
          const sheathStart = h2 + 0.10;
          if (t < h1) {
            // 起势举剑蓄X斩第一刀
            const k = easeOutCubic(clamp(t / Math.max(0.01, h1), 0, 1));
            p.pelvisY = lerp(0.86, 0.80, k);
            p.torsoPitch = lerp(0.10, -0.08, k);
            p.torsoYaw = lerp(0.25, -0.95, k);
            p.rShX = lerp(-0.8, -2.55, k); p.rShY = -0.55; p.rShZ = -0.55;
            p.rElbX = -0.25; p.swordX = -0.22;
          } else if (t < h2) {
            // X斩第一刀（右上→左下斜斩 \）
            const k = easeOutCubic(clamp((t - h1) / Math.max(0.01, h2 - h1), 0, 1));
            p.pelvisY = 0.76;
            p.torsoPitch = lerp(-0.08, 0.34, k);
            p.torsoYaw = lerp(-0.95, 1.05, k);
            p.rShX = lerp(-2.55, -0.45, k); p.rShY = lerp(-0.55, 0.95, k); p.rShZ = lerp(-0.55, 0.38, k);
            p.rElbX = -0.08; p.swordX = -0.15;
          } else if (t < sheathStart) {
            // X斩第二刀（左下→右上反斜斩 /，与第一刀交汇成X！）
            const k = easeOutCubic(clamp((t - h2) / Math.max(0.01, sheathStart - h2), 0, 1));
            p.pelvisY = lerp(0.76, 0.88, k);
            p.torsoPitch = lerp(0.34, -0.06, k);
            p.torsoYaw = lerp(1.05, -0.88, k);
            p.rShX = lerp(-0.45, -2.28, k); p.rShY = lerp(0.95, -0.68, k); p.rShZ = lerp(0.38, -0.62, k);
            p.rElbX = -0.10; p.swordX = -0.18;
          } else {
            // 略微增加的收刀后摇：甩剑归鞘/回势稳架
            const k = easeInOutQuad(clamp((t - sheathStart) / Math.max(0.01, dur - sheathStart), 0, 1));
            this.bladeGlowInt = lerp(1.4, 0.2, k);
            p.pelvisY = lerp(0.88, 0.94, k);
            p.torsoPitch = lerp(-0.06, 0.08, k);
            p.torsoYaw = lerp(-0.88, 0.26, k);
            p.rShX = lerp(-2.28, -0.46, k); p.rShY = lerp(-0.68, 0.25, k); p.rShZ = lerp(-0.62, -0.28, k);
            p.rElbX = lerp(-0.10, -0.55, k);
            p.swordX = lerp(-0.18, -0.45, k); p.swordZ = lerp(0.55, 0.12, k);
          }
        } else {
          // 1段：撩剑（沉身自右下向左上方斜撩而起！）
          const wU = clamp((this.moveHitT - 0.01) / dur, 0.34, 0.66);
          const sU = Math.min(0.86, wU + 0.26);
          if (u < wU) {
            const k = easeOutCubic(u / wU);
            p.pelvisY = lerp(0.94, 0.74, k);
            p.torsoPitch = lerp(0.08, 0.36, k);
            p.torsoYaw = lerp(0.26, -0.68, k);
            p.rShX = lerp(-0.46, 0.42, k); p.rShY = -0.48; p.rShZ = -0.52;
            p.rElbX = -0.22; p.swordX = 0.18;
          } else if (u < sU) {
            const k = easeOutCubic((u - wU) / (sU - wU));
            p.pelvisY = lerp(0.74, 0.92, k);
            p.torsoPitch = lerp(0.36, -0.06, k);
            p.torsoYaw = lerp(-0.68, 0.92, k);
            p.rShX = lerp(0.42, -2.18, k); p.rShY = lerp(-0.48, 0.78, k); p.rShZ = lerp(-0.52, -0.18, k);
            p.rElbX = -0.10; p.swordX = lerp(0.18, -0.28, k);
          } else {
            const k = (u - sU) / Math.max(0.01, 1 - sU);
            p.pelvisY = lerp(0.92, 0.94, k);
            p.torsoPitch = lerp(-0.06, 0.08, k);
            p.torsoYaw = lerp(0.92, 0.26, k);
            p.rShX = lerp(-2.18, -0.46, k);
            p.swordX = lerp(-0.28, -0.45, k);
          }
        }
        break;
      }
      case ST.FEINT_WRAP: {
        if (this.wrapStyle === 'vault') {
          // 惊魂枪破招架：从对方头顶凌空翻身越顶至身后！
          this.bladeGlow = [1.0, 0.62, 0.32];
          this.bladeGlowInt = 1.6;
          p.pelvisY = 0.86;
          p.jumpY = Math.sin(u * PI) * 2.95;
          p.torsoPitch = u * TAU; // Mid-air front somersault over opponent's head!
          p.torsoYaw = 0.2;
          p.rShX = -2.25; p.rShZ = -0.28; p.rElbX = -0.35; p.swordX = -0.2;
          p.lShX = -1.95; p.lShZ = 0.25;
          p.rHipX = -0.85; p.rKneeX = 1.25; p.lHipX = -0.65; p.lKneeX = 1.15;
        } else {
          this.bladeGlow = [0.32, 1.0, 0.92];
          this.bladeGlowInt = 1.25;
          p.pelvisY = 0.74;
          p.torsoPitch = 0.48;
          p.torsoYaw = -0.6;
          p.rShX = 0.55; p.rShZ = -0.65; p.swordX = 0.2;
          p.jumpY = Math.sin(u * PI) * 0.35;
        }
        break;
      }
      case ST.SPEAR_VAULT_STAB: {
        // 惊魂枪越顶落地后的重击捅刺！
        this.bladeGlow = [1.0, 0.46, 0.22];
        this.bladeGlowInt = 2.05;
        const hT = this.moveHitT || 0.16;
        const wU = clamp(hT / dur, 0.2, 0.55);
        this.drillAlpha = (u >= wU * 0.5 && u < wU + 0.32) ? 0.92 : 0;
        if (u < wU) {
          const k = easeOutCubic(u / wU);
          p.pelvisY = lerp(0.95, 0.74, k);
          p.torsoPitch = lerp(-0.1, 0.32, k);
          p.torsoYaw = -0.58;
          p.rShX = -1.05; p.rElbX = -1.15; p.swordX = 0.0;
          p.lShX = -1.35; p.lShZ = 0.12;
        } else if (u < wU + 0.34) {
          const k = easeOutCubic((u - wU) / 0.34);
          p.pelvisY = 0.68;
          p.torsoPitch = 0.48;
          p.torsoYaw = lerp(-0.58, 0.65, k);
          p.rShX = lerp(-1.05, -2.02, k); p.rShY = 0.05; p.rShZ = -0.04;
          p.rElbX = -0.02; p.swordX = 0.0;
          p.lShX = -1.55; p.lElbX = -0.1; p.lShZ = 0.05;
          p.rHipX = -0.72; p.rKneeX = 0.82; p.lHipX = 0.68; p.lKneeX = 0.24;
        } else {
          const k = (u - (wU + 0.34)) / Math.max(0.01, 1 - (wU + 0.34));
          p.pelvisY = lerp(0.68, 0.94, k);
          p.torsoPitch = lerp(0.48, 0.12, k);
          p.torsoYaw = lerp(0.65, 0.34, k);
          p.rShX = lerp(-2.02, -0.58, k); p.rElbX = lerp(-0.02, -0.52, k);
          p.swordX = lerp(0.0, -0.18, k);
        }
        break;
      }
      case ST.FEINT_C1: {
        // 绕背第1段：撩剑（自下而上斜撩）
        this.bladeGlow = [0.35, 1.0, 0.9];
        this.bladeGlowInt = 1.35;
        const k = easeOutCubic(Math.min(1, u * 1.65));
        p.pelvisY = lerp(0.74, 0.92, k);
        p.torsoPitch = lerp(0.34, -0.05, k);
        p.torsoYaw = lerp(-0.78, 0.95, k);
        p.rShX = lerp(0.38, -2.22, k); p.rShY = lerp(-0.55, 0.85, k); p.rShZ = -0.25;
        p.rElbX = -0.10; p.swordX = lerp(0.15, -0.25, k);
        break;
      }
      case ST.FEINT_C2: {
        // 绕背第2段：疾刺（直线穿刺）
        this.bladeGlow = [0.42, 0.96, 1.0];
        this.bladeGlowInt = 1.5;
        const k = easeOutCubic(Math.min(1, u * 1.7));
        p.pelvisY = 0.76;
        p.torsoPitch = 0.36;
        p.torsoYaw = lerp(-0.48, 0.62, k);
        p.rShX = lerp(-0.85, -1.88, k); p.rShY = 0.05; p.rShZ = -0.08;
        p.rElbX = lerp(-0.95, -0.02, k); p.swordX = 0.0;
        p.lShX = 0.68; p.lShZ = 0.5;
        p.rHipX = -0.58; p.rKneeX = 0.7; p.lHipX = 0.60; p.lKneeX = 0.24;
        break;
      }
      case ST.FEINT_C3: {
        // 绕背第3段：X字斩（双斜斩 + 收刀后摇）
        this.bladeGlow = [0.68, 1.0, 0.84];
        this.bladeGlowInt = 1.85;
        const h1 = this.moveHitT || 0.22;
        const h2 = this.moveHit2T || (h1 + 0.11);
        const sheathStart = h2 + 0.11;
        if (t < h1) {
          const k = easeOutCubic(clamp(t / Math.max(0.01, h1), 0, 1));
          p.pelvisY = 0.80;
          p.torsoPitch = -0.10;
          p.torsoYaw = lerp(0.2, -1.0, k);
          p.rShX = lerp(-1.1, -2.6, k); p.rShY = -0.55; p.rShZ = -0.55;
          p.rElbX = -0.2; p.swordX = -0.22;
        } else if (t < h2) {
          const k = easeOutCubic(clamp((t - h1) / Math.max(0.01, h2 - h1), 0, 1));
          p.pelvisY = 0.76;
          p.torsoPitch = lerp(-0.10, 0.34, k);
          p.torsoYaw = lerp(-1.0, 1.08, k);
          p.rShX = lerp(-2.6, -0.42, k); p.rShY = lerp(-0.55, 0.98, k); p.rShZ = lerp(-0.55, 0.42, k);
          p.rElbX = -0.08; p.swordX = -0.15;
        } else if (t < sheathStart) {
          const k = easeOutCubic(clamp((t - h2) / Math.max(0.01, sheathStart - h2), 0, 1));
          p.pelvisY = lerp(0.76, 0.90, k);
          p.torsoPitch = lerp(0.34, -0.08, k);
          p.torsoYaw = lerp(1.08, -0.92, k);
          p.rShX = lerp(-0.42, -2.32, k); p.rShY = lerp(0.98, -0.72, k); p.rShZ = lerp(0.42, -0.62, k);
          p.rElbX = -0.1; p.swordX = -0.18;
        } else {
          const k = easeInOutQuad(clamp((t - sheathStart) / Math.max(0.01, dur - sheathStart), 0, 1));
          this.bladeGlowInt = lerp(1.5, 0.2, k);
          p.pelvisY = lerp(0.90, 0.94, k);
          p.torsoPitch = lerp(-0.08, 0.08, k);
          p.torsoYaw = lerp(-0.92, 0.26, k);
          p.rShX = lerp(-2.32, -0.46, k); p.rShY = lerp(-0.72, 0.25, k); p.rShZ = lerp(-0.62, -0.28, k);
          p.rElbX = lerp(-0.1, -0.55, k); p.swordX = lerp(-0.18, -0.45, k); p.swordZ = lerp(0.55, 0.12, k);
        }
        break;
      }
      case ST.HEAVY_CHARGE: {
        const ch = clamp(this.chargeTime / this.qiThreshold(), 0, 2.2);
        const { ratio: qiRatio, isFull } = this.getScaledQiDamage();
        this.bladeGlow = isFull ? [1.0, 0.92, 0.48] : (this.chargeTime >= this.qiThreshold() ? [0.55, 0.98, 1.0] : [1.0, 0.62, 0.18]);
        this.bladeGlowInt = 0.75 + ch * 0.95 + qiRatio * 0.85;
        this.superArmorGlow = 0;
        const vib = Math.sin(time * (42 + qiRatio * 24)) * (0.025 + qiRatio * 0.02) * Math.min(ch, 1);
        p.pelvisY = 0.82;
        p.torsoPitch = 0.16;
        p.torsoYaw = -0.82 + vib;
        p.rShX = -1.75 - Math.min(ch, 1) * 0.55;
        p.rShY = -0.45; p.rShZ = -0.45;
        p.rElbX = -0.65;
        p.lShX = -1.15; p.lShY = 0.5; p.lShZ = 0.25;
        p.swordX = -0.32;
        break;
      }
      case ST.HEAVY_SLASH: {
        this.bladeGlow = [1.0, 0.52, 0.16];
        this.bladeGlowInt = 1.68;
        const wU = clamp((this.moveHitT - 0.03) / dur, 0.30, 0.65);
        const sU = Math.min(0.86, wU + 0.26);
        this.superArmorGlow = u < sU ? 1.0 : 0.2;
        if (isSpear) {
          // 惊魂枪点按蓄劲：大开大合的霸体横斩！
          if (u < wU) {
            const k = easeInOutQuad(u / wU);
            p.pelvisY = 0.80;
            p.torsoYaw = lerp(0.25, -1.28, k);
            p.torsoPitch = 0.14;
            p.rShX = -1.35; p.rShY = lerp(-0.2, -1.1, k); p.rShZ = -0.62; p.rElbX = -0.25;
            p.lShX = -1.25; p.lShY = -0.5; p.swordX = -0.05;
          } else if (u < sU) {
            const k = easeOutCubic((u - wU) / (sU - wU));
            p.pelvisY = 0.76;
            p.torsoYaw = lerp(-1.28, 1.38, k);
            p.torsoPitch = 0.22;
            p.rShX = -1.42; p.rShY = lerp(-1.1, 1.28, k); p.rShZ = -0.42; p.rElbX = -0.08;
            p.lShX = -1.15; p.lShY = lerp(-0.5, 0.95, k); p.swordX = -0.05;
          } else {
            const k = (u - sU) / Math.max(0.01, 1 - sU);
            p.pelvisY = lerp(0.76, 0.94, k);
            p.torsoYaw = lerp(1.38, 0.34, k);
            p.rShX = lerp(-1.42, -0.58, k); p.rShY = lerp(1.28, 0.14, k);
            p.swordX = lerp(-0.05, -0.18, k);
          }
          break;
        }
        if (u < wU) {
          const k = easeInOutQuad(u / wU);
          p.pelvisY = 0.82;
          p.torsoYaw = lerp(-0.75, -1.12, k);
          p.torsoPitch = -0.14;
          p.rShX = lerp(-1.85, -2.75, k); p.rShZ = -0.42; p.rElbX = -0.45;
          p.lShX = -1.5; p.swordX = -0.35;
        } else if (u < sU) {
          const k = easeOutCubic((u - wU) / (sU - wU));
          p.pelvisY = lerp(0.82, 0.74, k);
          p.torsoYaw = lerp(-1.12, 1.08, k);
          p.torsoPitch = lerp(-0.14, 0.42, k);
          p.rShX = lerp(-2.75, -0.58, k); p.rShY = lerp(-0.3, 0.92, k); p.rShZ = -0.2;
          p.rElbX = -0.08; p.swordX = -0.22;
        } else {
          const k = (u - sU) / Math.max(0.01, 1 - sU);
          p.torsoYaw = lerp(1.08, 0.25, k);
          p.torsoPitch = lerp(0.42, 0.08, k);
          p.rShX = lerp(-0.58, -0.46, k);
          p.swordX = lerp(-0.22, -0.45, k);
        }
        break;
      }
      case ST.SPEAR_PIERCE: {
        // 惊魂枪长按蓄力贯穿 / 滑步瞬发满蓄贯穿！
        const isFull = this.pierceIsFull;
        this.bladeGlow = isFull ? [1.0, 0.88, 0.36] : [1.0, 0.56, 0.24];
        this.bladeGlowInt = isFull ? 2.35 : 1.85;
        const sT = this.pierceStartT || 0.14;
        const eT = this.pierceDashEndT || (sT + 0.28);
        if (t < sT) {
          const k = easeOutCubic(clamp(t / Math.max(0.01, sT), 0, 1));
          this.superArmorGlow = 0.55;
          p.pelvisY = lerp(0.86, 0.70, k);
          p.torsoPitch = lerp(0.18, 0.36, k);
          p.torsoYaw = lerp(0.2, -0.68, k);
          p.rShX = -1.05; p.rElbX = -1.18; p.swordX = 0.0;
          p.lShX = -1.35; p.lShZ = 0.14;
        } else if (t <= eT) {
          this.superArmorGlow = 1.0;
          this.drillAlpha = isFull ? 1.15 : (0.68 + this.pierceRatio * 0.35);
          p.pelvisY = 0.68;
          p.torsoPitch = 0.48;
          p.torsoYaw = 0.62;
          p.rShX = -1.96; p.rShY = 0.04; p.rShZ = -0.04;
          p.rElbX = -0.02; p.swordX = 0.0;
          p.lShX = -1.55; p.lElbX = -0.08; p.lShZ = 0.05;
          p.rHipX = -0.76; p.rKneeX = 0.84; p.lHipX = 0.76; p.lKneeX = 0.22;
        } else {
          const k = clamp((t - eT) / Math.max(0.01, dur - eT), 0, 1);
          this.drillAlpha = (1 - k) * 0.45;
          p.pelvisY = lerp(0.68, 0.94, k);
          p.torsoPitch = lerp(0.48, 0.12, k);
          p.torsoYaw = lerp(0.62, 0.34, k);
          p.rShX = lerp(-1.96, -0.58, k); p.rElbX = lerp(-0.02, -0.52, k);
          p.swordX = lerp(0.0, -0.18, k);
        }
        break;
      }
      case ST.QI_CAST: {
        this.bladeGlow = [1.0, 0.82, 0.32];
        this.bladeGlowInt = 1.9;
        const k = easeOutCubic(Math.min(1, u * 2.2));
        p.pelvisY = 0.84;
        p.torsoYaw = lerp(-1.15, 1.18, k);
        p.torsoPitch = 0.18;
        p.rShX = -1.38; p.rShY = lerp(-1.05, 1.2, k); p.rShZ = -0.42;
        p.rElbX = -0.08; p.swordX = -0.12;
        p.lShX = -0.7; p.lShZ = 0.85;
        break;
      }
      case ST.PARRY: {
        const active = this.isParrying();
        const windup = t < this.parryStartT;
        this.shieldAlpha = windup ? (0.25 + 0.5 * (t / Math.max(0.01, this.parryStartT))) : (active ? 0.92 : 0.25);
        this.bladeGlow = [0.85, 0.95, 1.0];
        this.bladeGlowInt = active ? 1.18 : 0.35;
        p.pelvisY = 0.85;
        p.torsoPitch = 0.04;
        p.torsoYaw = -0.28;
        p.rShX = -1.25; p.rShY = 0.52; p.rShZ = 0.28;
        p.rElbX = -1.05;
        p.swordX = 0.22; p.swordZ = -1.35; // Horizontal defensive Jian ward across chest!
        p.lShX = -1.15; p.lShY = -0.2; p.lShZ = -0.15; p.lElbX = -0.95;
        break;
      }
      case ST.PARRY_READY:
      case ST.THRUST_READY: {
        this.bladeGlow = this.state === ST.THRUST_READY ? [0.55, 0.96, 1.0] : [1.0, 0.95, 0.72];
        this.bladeGlowInt = 1.5;
        p.pelvisY = 0.78;
        p.torsoPitch = 0.24;
        p.torsoYaw = -0.58;
        p.rShX = -0.92; p.rShY = -0.45; p.rShZ = -0.45;
        p.swordX = -0.15;
        break;
      }
      case ST.COUNTER: {
        this.bladeGlow = [0.95, 0.96, 1.0];
        this.bladeGlowInt = 1.85;
        const k = easeOutCubic(Math.min(1, u * 1.9));
        p.pelvisY = 0.82;
        p.torsoPitch = 0.28;
        p.torsoYaw = lerp(-1.05, 1.25, k);
        p.rShX = lerp(-2.1, -0.65, k); p.rShY = lerp(-0.85, 1.15, k); p.rShZ = -0.25;
        p.rElbX = -0.06; p.swordX = -0.18;
        break;
      }
      case ST.THRUST: {
        if (isSpear) {
          // 惊魂枪格挡剑气变招：高高跃起（最高 4.4m），高举长枪砸向敌人！
          this.bladeGlow = [1.0, 0.72, 0.34];
          this.bladeGlowInt = 2.15;
          const hitT = this.moveHitT || 0.42;
          const airU = clamp(t / Math.max(0.01, hitT), 0, 1);
          p.jumpY = t < hitT ? Math.sin(airU * PI) * 4.4 : 0;
          if (airU < 0.72) {
            const k = easeOutCubic(airU / 0.72);
            p.pelvisY = 0.92;
            p.torsoPitch = lerp(-0.15, -0.42, k);
            p.rShX = lerp(-1.5, -3.05, k); p.rShZ = -0.18; p.rElbX = -0.18;
            p.lShX = lerp(-1.2, -2.75, k); p.lShZ = 0.18; p.lElbX = -0.22;
            p.swordX = -0.25;
            p.rHipX = -0.55; p.rKneeX = 0.95; p.lHipX = 0.45; p.lKneeX = 0.75;
          } else if (t < hitT + 0.16) {
            const k = easeOutCubic(clamp((t - hitT * 0.72) / Math.max(0.01, hitT * 0.28 + 0.06), 0, 1));
            p.pelvisY = lerp(0.92, 0.64, k);
            p.torsoPitch = lerp(-0.42, 0.64, k);
            p.rShX = lerp(-3.05, -0.52, k); p.rElbX = -0.06; p.swordX = -0.08;
            p.lShX = lerp(-2.75, -0.78, k); p.lElbX = -0.15;
            p.rHipX = -0.75; p.rKneeX = 0.92; p.lHipX = 0.65; p.lKneeX = 0.42;
          } else {
            const k = clamp((t - (hitT + 0.16)) / Math.max(0.01, dur - (hitT + 0.16)), 0, 1);
            p.pelvisY = lerp(0.64, 0.94, k);
            p.torsoPitch = lerp(0.64, 0.12, k);
            p.rShX = lerp(-0.52, -0.58, k); p.lShX = lerp(-0.78, -0.95, k);
            p.swordX = lerp(-0.08, -0.18, k);
          }
          break;
        }
        this.bladeGlow = [0.52, 0.98, 1.0];
        this.bladeGlowInt = 2.05;
        this.drillAlpha = u < 0.65 ? (1.0 - u * 1.1) : 0;
        p.pelvisY = 0.76;
        p.torsoPitch = 0.36;
        p.torsoYaw = 0.52;
        p.rShX = -1.88; p.rShY = 0.04; p.rShZ = -0.06;
        p.rElbX = -0.02;
        p.swordX = 0.0; // Blade perfectly aligned straight forward along arm into enemy!
        p.lShX = 0.75; p.lShZ = 0.45;
        p.rHipX = -0.65; p.rKneeX = 0.75; p.lHipX = 0.68; p.lKneeX = 0.25;
        break;
      }
      case ST.STAGGER: {
        const wobble = Math.sin(t * 16) * 0.14 * (1 - u);
        p.pelvisY = 0.86;
        p.torsoPitch = -0.34 + wobble;
        p.torsoYaw = -0.45;
        p.headPitch = -0.32;
        p.rShX = -1.4; p.rShZ = -1.15; p.rElbX = -0.3; p.swordX = -0.3;
        p.lShX = -1.2; p.lShZ = 1.1;
        break;
      }
      case ST.HITSTUN: {
        p.torsoPitch = -0.26 * (1 - u);
        p.headPitch = -0.25;
        p.rShZ = -0.7; p.lShZ = 0.7;
        break;
      }
      case ST.BROKEN_KNEEL: {
        // Dramatic kneel on one knee — head bowed, sword planted down into stone!
        p.pelvisY = 0.54;
        p.torsoPitch = 0.46;
        p.headPitch = 0.35;
        p.rShX = -0.45; p.rShZ = -0.22; p.rElbX = -0.12; p.swordX = 0.08;
        p.lShX = -0.75; p.lElbX = -0.8;
        p.rHipX = -1.15; p.rKneeX = 1.55;
        p.lHipX = 0.35; p.lKneeX = 1.45;
        break;
      }
      case ST.EXEC_ATK: {
        // 3-beat dramatic Wuxia Execution choreography
        this.bladeGlow = [1.0, 0.34, 0.24];
        this.bladeGlowInt = 2.4;
        if (t < 0.34) {
          // Beat 0: Low crouched Iaido draw stance
          p.pelvisY = 0.68; p.torsoPitch = 0.45; p.torsoYaw = -0.95;
          p.rShX = -0.35; p.rShY = -0.6; p.rElbX = -0.95; p.swordX = -0.2;
        } else if (t < 0.76) {
          // Beat 1: Lightning flash-through slash
          const k = easeOutCubic((t - 0.34) / 0.22);
          p.pelvisY = 0.76; p.torsoPitch = 0.35;
          p.torsoYaw = lerp(-1.1, 1.35, k);
          p.rShX = -1.4; p.rShY = lerp(-1.1, 1.3, k); p.rElbX = -0.05; p.swordX = -0.15;
        } else if (t < 1.18) {
          // Beat 2: Rising spin back-slash
          const k = easeOutCubic((t - 0.76) / 0.28);
          p.bodySpin = k * TAU;
          p.jumpY = Math.sin(k * PI) * 0.72;
          p.rShX = -1.65; p.rShZ = -0.6; p.swordX = -0.18;
        } else {
          // Beat 3: Crushing downward heavenly cleave + flourish
          const k = easeOutCubic((t - 1.18) / 0.24);
          p.jumpY = Math.max(0, (1 - k) * 0.65);
          p.torsoPitch = lerp(-0.35, 0.56, k);
          p.rShX = lerp(-2.95, -0.52, k); p.rElbX = -0.08; p.swordX = -0.25;
          p.pelvisY = lerp(0.95, 0.72, k);
        }
        break;
      }
      case ST.EXEC_VICTIM: {
        const hitShake = (Math.abs(t - 0.38) < 0.12 || Math.abs(t - 0.80) < 0.12 || Math.abs(t - 1.24) < 0.16)
          ? Math.sin(t * 75) * 0.2 : 0;
        p.pelvisY = t > 1.24 ? lerp(0.65, 0.52, clamp((t - 1.24) / 0.3, 0, 1)) : 0.68;
        p.torsoPitch = (t > 1.24 ? -0.45 : 0.28) + hitShake;
        p.headPitch = -0.25;
        p.rShZ = -1.1; p.lShZ = 1.1;
        p.rHipX = -0.9; p.rKneeX = 1.25;
        break;
      }
      case ST.DEAD: {
        const k = easeOutCubic(Math.min(1, t / 0.7));
        p.pelvisY = lerp(0.85, 0.32, k);
        p.torsoPitch = lerp(0.1, 1.18, k);
        p.headPitch = 0.4;
        p.rShX = -0.3; p.rShZ = -0.8; p.lShX = -0.3; p.lShZ = 0.8;
        p.rHipX = -1.2; p.rKneeX = 1.6; p.lHipX = -0.9; p.lKneeX = 1.5;
        break;
      }
    }
  }
}

