'use strict';

/**
 * 服务端权威角色状态机（与前端共享 combat-config 平衡数值与状态枚举）
 */

const {
  PI, clamp, lerp, lerpAngle, rand,
  ARENA_RADIUS, MAPS, clampToArena, computeSafeBehindPos,
  WEAPON, WEAPON_META, SKILLS, COMBAT, ST
} = require('../public/js/shared/combat-config');

class ServerFighter {
  constructor(role, room) {
    this.role = role; // 'p1' (流云) or 'p2' (断岳)
    this.isP1 = (role === 'p1');
    this.room = room;
    this.reset();
  }

  reset() {
    this.x = this.isP1 ? -0.35 : 0.35;
    this.y = 0;
    this.z = this.isP1 ? -3.4 : 3.4;
    this.vx = 0; this.vz = 0;
    this.yaw = this.isP1 ? Math.atan2(0.7, 6.8) : Math.atan2(-0.7, -6.8);
    this.hp = COMBAT.MAX_HP;
    this.stance = COMBAT.MAX_STANCE;
    this.stanceBroken = false;
    this.brokenTimer = 0;
    this.state = ST.IDLE;
    this.stateT = 0;
    this.stateDur = 0;
    this.weapon = WEAPON.SWORD; // 初始武器：流云剑
    this.skillId = this.skillId || 'poison_dart';
    this.skillCd = 0;
    this.skillUsesLeft = (SKILLS[this.skillId] && SKILLS[this.skillId].maxUses) || 0;
    this.skillKind = '';
    this.qiBreakWindow = 0;
    this.voidPhaseTimer = 0;
    this.poisonLeft = 0;
    this.poisonDist = 0;
    this.poisonTimer = 0;
    this.poisonAttacker = null;
    this.switchTarget = null;
    this.switchSwapT = 0;
    this.switchSwapped = false;
    this.feintStep = 0;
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
    this.invuln = 0;
    this.parryBuffer = 0;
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
    this.pierceHitDone = false;
    this.execBeats = [false, false, false];
    this.execOrigin = null;
    this.execLethal = false;
    this.freeAimYaw = null;
    this.moveInput = { f: 0, r: 0 };
  }

  startupMult() { return this.stanceBroken ? COMBAT.BROKEN_STARTUP_MULT : 1.0; }
  qiThreshold() { return COMBAT.QI_CHARGE_THRESHOLD * this.startupMult(); }
  qiMax() { return COMBAT.QI_CHARGE_MAX * this.startupMult(); }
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
  canAct() { return this.state === ST.IDLE; }
  canDash() { return this.dashCharges > 0 && this.dashInterval <= 0; }
  isVoidPhased() { return this.voidPhaseTimer > 0; }
  setSkill(id) {
    this.skillId = SKILLS[id] ? id : 'poison_dart';
    this.skillCd = 0;
    this.skillUsesLeft = SKILLS[this.skillId].maxUses || 0;
    this.qiBreakWindow = 0;
  }
  useSkill(opp) {
    if (this.state === ST.DEAD || this.state === ST.EXEC_VICTIM || this.state === ST.EXEC_ATK) return false;
    const sid = this.skillId || 'poison_dart';
    const mapId = this.room.mapId || 'bamboo';

    if (sid === 'void_phase') {
      if (this.skillCd > 0) return false;
      this.holdingHeavy = false;
      this.chargeTime = 0;
      this.qiTierChimed = 0;
      this.room.emit({ k: 'sfx', fn: 'stopChargeHum', target: this.role });
      this.voidPhaseTimer = COMBAT.SKILL_VOID_DURATION;
      this.skillCd = COMBAT.SKILL_VOID_CD;
      if (this.state === ST.STAGGER || this.state === ST.HITSTUN || this.state === ST.BROKEN_KNEEL || this.state === ST.HEAVY_CHARGE) {
        this.setState(ST.IDLE);
      }
      this.room.emit({ k: 'sfx', fn: 'playSkillVoid', args: [] });
      this.room.emit({ k: 'shockwave', x: this.x, y: 1.15, z: this.z, color: [0.72, 0.45, 1.0], sR: 0.25, eR: 4.4, dur: 0.45, pitch: 0, yaw: 0, thick: true });
      this.room.emit({ k: 'dynLight', x: this.x, y: 1.35, z: this.z, color: [0.72, 0.42, 1.0], intensity: 9.0, dur: 0.48 });
      this.room.emit({ k: 'particles', x: this.x, y: 1.1, z: this.z, count: 34, color: [0.76, 0.48, 1.0], minSpd: 2.5, maxSpd: 9, type: 0 });
      this.room.emit({ k: 'calligraphy', main: '归墟影 · 虚化！', sub: '3秒无敌虚化 · 免疫一切伤害与僵直', color: '#c99bff', dramatic: false });
      return true;
    }

    if (sid === 'heal_potion') {
      if (this.skillUsesLeft <= 0 || this.skillCd > 0) return false;
      if (this.state === ST.BROKEN_KNEEL || this.state === ST.STAGGER) return false;
      if (this.hp >= COMBAT.MAX_HP) {
        this.room.emit({ k: 'floatText', wx: this.x, wy: 2.35, wz: this.z, text: '气血已满', color: '#ffe28a', scale: 0.95 });
        return false;
      }
      const healAmt = Math.max(1, Math.round(COMBAT.MAX_HP * COMBAT.SKILL_HEAL_RATIO));
      this.hp = Math.min(COMBAT.MAX_HP, this.hp + healAmt);
      this.skillUsesLeft--;
      this.skillCd = COMBAT.SKILL_HEAL_ICD;
      this.room.emit({ k: 'sfx', fn: 'playSkillHeal', args: [] });
      this.room.emit({ k: 'shockwave', x: this.x, y: 0.9, z: this.z, color: [0.45, 1.0, 0.72], sR: 0.25, eR: 3.6, dur: 0.42, pitch: 0, yaw: 0, thick: false });
      this.room.emit({ k: 'dynLight', x: this.x, y: 1.3, z: this.z, color: [0.55, 1.0, 0.72], intensity: 7.5, dur: 0.42 });
      this.room.emit({ k: 'particles', x: this.x, y: 0.7, z: this.z, count: 28, color: [0.55, 1.0, 0.72], vy: 4.0, minSpd: 1.2, maxSpd: 4.5, gravity: -2.0, type: 0 });
      this.room.emit({ k: 'floatText', wx: this.x, wy: 2.38, wz: this.z, text: `+${healAmt} 金创药 (剩${this.skillUsesLeft}次)`, color: '#7fffa8', scale: 1.15 });
      return true;
    }

    if (sid === 'qi_break') {
      if (this.skillCd > 0) return false;
      const canCast = (
        this.canAct() || this.state === ST.QI_CAST || this.state === ST.DASH ||
        this.state === ST.HEAVY_CHARGE || this.state === ST.FEINT || this.state === ST.PARRY_READY || this.state === ST.THRUST_READY
      );
      if (!canCast) return false;
      if (this.qiBreakWindow <= 0 || !opp || opp.state === ST.DEAD) {
        this.room.emit({ k: 'floatText', wx: this.x, wy: 2.32, wz: this.z, text: '需剑气命中后发动!', color: '#7ce8ff', scale: 0.92 });
        return false;
      }
      this.holdingHeavy = false;
      this.chargeTime = 0;
      this.room.emit({ k: 'sfx', fn: 'stopChargeHum', target: this.role });
      this.qiBreakWindow = 0;
      this.skillCd = COMBAT.SKILL_QIBREAK_CD;
      this.skillKind = 'qi_break';
      this.faceTarget(opp, 1.0, true);
      const dx = opp.x - this.x, dz = opp.z - this.z;
      const d = Math.hypot(dx, dz) || 1;
      const safeChase = clampToArena(opp.x - (dx / d) * 1.85, opp.z - (dz / d) * 1.85, mapId, 0.7);
      this.thrustStart = { x: this.x, z: this.z };
      this.thrustEnd = safeChase;
      this.setState(ST.SKILL_CAST, 0.44);
      this.moveHitT = 0.16;
      this.moveLungeT = 0.16;
      this.invuln = 0.28;
      this.room.emit({ k: 'sfx', fn: 'playSkillQiBreak', args: [] });
      this.room.emit({ k: 'calligraphy', main: '破气斩！', sub: '剑气追击 · 12伤击退并破 1 格定力', color: '#72efff', dramatic: false });
      for (let i = 0; i < 4; i++) {
        const f = i / 4;
        this.room.emit({ k: 'afterimage', role: this.role, x: lerp(this.thrustStart.x, this.thrustEnd.x, f), y: 0, z: lerp(this.thrustStart.z, this.thrustEnd.z, f), yaw: this.yaw, color: [0.42, 0.95, 1.0], dur: 0.36 });
      }
      return true;
    }

    if (sid === 'poison_dart') {
      if (this.skillCd > 0) return false;
      const canCast = (this.canAct() || this.state === ST.HEAVY_CHARGE || (this.state === ST.DASH && this.stateT >= 0.12));
      if (!canCast) return false;
      this.holdingHeavy = false;
      this.chargeTime = 0;
      this.room.emit({ k: 'sfx', fn: 'stopChargeHum', target: this.role });
      this.faceTarget(opp, 1.0);
      this.skillCd = COMBAT.SKILL_POISON_CD;
      this.skillKind = 'poison_dart';
      this.setState(ST.SKILL_CAST, 0.30);
      this.moveHitT = 0.09;
      this.room.emit({ k: 'sfx', fn: 'playSkillPoison', args: [] });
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
    if (this.state === ST.HEAVY_CHARGE && st !== ST.HEAVY_CHARGE) {
      this.room.emit({ k: 'sfx', fn: 'stopChargeHum', target: this.role });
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
    this.room.emit({ k: 'sfx', fn: 'playWhoosh', args: [target === WEAPON.SPEAR ? 760 : 1280, 0.14, 0.18] });
    return true;
  }

  faceTarget(opp, speed = 1.0, forceOpp = false) {
    const desired = (!forceOpp && this.freeAimYaw !== null)
      ? this.freeAimYaw
      : Math.atan2(opp.x - this.x, opp.z - this.z);
    this.yaw = speed >= 1.0 ? desired : lerpAngle(this.yaw, desired, speed);
  }

  startFeint(opp) {
    if (this.state === ST.PARRY_READY) { this.startCounter(opp); return true; }
    if (this.state === ST.THRUST_READY) { this.startThrust(opp); return true; }
    if (this.state === ST.FEINT_WRAP || this.state === ST.FEINT_C1 || this.state === ST.FEINT_C2) {
      if (this.weapon === WEAPON.SWORD) {
        this.queuedCombo = true;
        return true;
      }
      return false;
    }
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
    // 流云剑：滑步可衔接虚招「疾影虚刺」；惊魂枪：无滑步虚招衔接（滑步衔接蓄劲瞬发满蓄贯穿）
    const canDashCancel = (!isSpear && this.state === ST.DASH && this.stateT >= 0.18);
    if (!this.canAct() && !canDashCancel) return false;
    const isDashThrust = (!isSpear && this.dashFeintTimer > 0);
    this.dashFeintTimer = 0;
    const m = this.startupMult();
    const hitT = (isDashThrust ? 0.27 : (isSpear ? 0.24 : 0.25)) * m;
    this.faceTarget(opp, 1.0);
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
      this.room.emit({ k: 'sfx', fn: 'playWhoosh', args: [1320, 0.22, 0.28] });
      this.room.emit({ k: 'afterimage', role: this.role, x: this.x, y: 0, z: this.z, yaw: this.yaw, color: col, dur: 0.38 });
      this.room.emit({ k: 'afterimage', role: this.role, x: this.x + fx * 0.65, y: 0, z: this.z + fz * 0.65, yaw: this.yaw, color: col, dur: 0.30 });
      this.room.emit({ k: 'shockwave', x: this.x + fx * 0.5, y: 1.15, z: this.z + fz * 0.5, color: col, sR: 0.22, eR: 1.9, dur: 0.22, pitch: PI * 0.5, yaw: this.yaw, thick: false });
      this.room.emit({ k: 'particles', x: this.x, y: 0.9, z: this.z, count: 14, color: col, vx: -fx * 3.5, vz: -fz * 3.5, minSpd: 1.5, maxSpd: 5.5, type: 0 });
    } else {
      this.room.emit({ k: 'sfx', fn: 'playFeintSlash', args: [0] });
    }
    return true;
  }

  startSpearPierce(opp, ratio, isFull, isInstant = false) {
    const m = this.startupMult();
    this.holdingHeavy = false;
    this.chargeTime = 0;
    this.qiTierChimed = 0;
    this.dashFeintTimer = 0;
    this.room.emit({ k: 'sfx', fn: 'stopChargeHum', target: this.role });
    this.faceTarget(opp, 1.0);
    const dirX = Math.sin(this.yaw), dirZ = Math.cos(this.yaw);
    const travel = isFull
      ? COMBAT.SPEAR_PIERCE_DIST_MAX
      : lerp(COMBAT.SPEAR_PIERCE_DIST_MIN, COMBAT.SPEAR_PIERCE_DIST_MID_MAX, ratio);
    const safeEnd = clampToArena(this.x + dirX * travel, this.z + dirZ * travel, this.room.mapId, 0.55);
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
    this.pierceHitDone = false;
    this.setState(ST.SPEAR_PIERCE, startT + dashT + recT);
    this.moveHitT = startT;
    this.moveLungeT = startT + dashT;

    const col = isFull ? [1.0, 0.84, 0.34] : [1.0, 0.54, 0.26];
    this.room.emit({ k: 'sfx', fn: 'playThrustDash', args: [] });
    if (isInstant) {
      this.room.emit({ k: 'calligraphy', main: '瞬发 · 满蓄贯穿！', sub: '滑步变招 · 惊魂枪龙破长空', color: '#ffd96b', dramatic: false });
      this.room.emit({ k: 'shockwave', x: this.x, y: 1.15, z: this.z, color: [1.0, 0.86, 0.36], sR: 0.28, eR: 3.6, dur: 0.30, pitch: PI * 0.5, yaw: this.yaw, thick: true });
      this.room.emit({ k: 'dynLight', x: this.x, y: 1.35, z: this.z, color: [1.0, 0.82, 0.32], intensity: 9.0, dur: 0.34 });
    } else if (isFull) {
      this.room.emit({ k: 'shockwave', x: this.x, y: 1.15, z: this.z, color: col, sR: 0.25, eR: 3.2, dur: 0.28, pitch: PI * 0.5, yaw: this.yaw, thick: true });
      this.room.emit({ k: 'dynLight', x: this.x, y: 1.35, z: this.z, color: col, intensity: 8.2, dur: 0.30 });
    }
    this.room.emit({ k: 'particles', x: this.x, y: 1.1, z: this.z, count: isFull ? 28 : 16, color: col, vx: -dirX * 5, vz: -dirZ * 5, minSpd: 1.8, maxSpd: 7.5, type: 0 });
    return true;
  }

  startHeavyPress(opp) {
    if (this.state === ST.PARRY_READY) { this.startCounter(opp); return true; }
    if (this.state === ST.THRUST_READY) { this.startThrust(opp); return true; }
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
    this.room.emit({ k: 'sfx', fn: 'startChargeHum', target: this.role });
    this.room.emit({ k: 'sfx', fn: 'playHeavyTelegraph', args: [] });
    return true;
  }

  releaseHeavy(opp) {
    if (this.state !== ST.HEAVY_CHARGE) {
      this.holdingHeavy = false;
      return;
    }
    this.holdingHeavy = false;
    this.dashFeintTimer = 0;
    this.room.emit({ k: 'sfx', fn: 'stopChargeHum', target: this.role });
    this.faceTarget(opp, 1.0);
    const m = this.startupMult();
    if (this.chargeTime >= this.qiThreshold()) {
      if (this.weapon === WEAPON.SPEAR) {
        const { ratio, isFull } = this.getScaledQiDamage();
        this.startSpearPierce(opp, ratio, isFull, false);
      } else {
        const castHitT = 0.14 * m;
        this.setState(ST.QI_CAST, 0.42 + castHitT);
        this.moveHitT = castHitT;
      }
    } else {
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
    if (!this.canCancelIntoParry()) return false;
    this.parryBuffer = 0;
    this.holdingHeavy = false;
    this.dashFeintTimer = 0;
    this.faceTarget(opp, 1.0);
    this.parryStartT = this.stanceBroken ? 0.12 : 0.0;
    this.setState(ST.PARRY, this.parryStartT + COMBAT.PARRY_ACTIVE + COMBAT.PARRY_RECOVERY);
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    this.room.emit({ k: 'shockwave', x: this.x + fx * 0.85, y: 1.18, z: this.z + fz * 0.85, color: [0.82, 0.95, 1.0], sR: 0.25, eR: 1.45, dur: 0.16, pitch: PI * 0.5, yaw: this.yaw, thick: false });
    this.room.emit({ k: 'sfx', fn: 'playWhoosh', args: [1080, 0.11, 0.18] });
    return true;
  }

  startCounter(opp) {
    const m = this.startupMult();
    const hitT = 0.14 * m;
    this.faceTarget(opp, 1.0, true);
    this.setState(ST.COUNTER, 0.36 + hitT);
    this.moveHitT = hitT;
    this.moveLungeT = hitT + 0.02;
    this.invuln = 0.45;
    this.room.emit({ k: 'sfx', fn: 'playWhoosh', args: [1250, 0.22, 0.3] });
    this.room.emit({ k: 'calligraphy', main: '招架反击！', sub: '以静制动 · 高额反斩回气', color: '#e8f4ff', dramatic: false });
    this.room.stats[this.role].parries++;
  }

  startThrust(opp) {
    const m = this.startupMult();
    const isSpear = this.weapon === WEAPON.SPEAR;
    const hitT = (isSpear ? 0.42 : 0.22) * m;
    this.faceTarget(opp, 1.0, true);
    this.thrustStart = { x: this.x, z: this.z };
    const dx = opp.x - this.x, dz = opp.z - this.z;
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
    this.room.emit({ k: 'sfx', fn: 'playThrustDash', args: [] });
    if (isSpear) {
      this.room.emit({ k: 'calligraphy', main: '惊魂坠月砸！', sub: '格挡剑气 · 腾空跃起裂地重砸', color: '#ffba6b', dramatic: false });
    } else {
      this.room.emit({ k: 'calligraphy', main: '惊鸿突刺！', sub: '破气追身 · 贯虹回气', color: '#8bf7ff', dramatic: false });
    }
    this.room.stats[this.role].parries++;
    for (let i = 0; i < 5; i++) {
      const f = i / 5;
      this.room.emit({
        k: 'afterimage', role: this.role,
        x: lerp(this.thrustStart.x, this.thrustEnd.x, f),
        y: isSpear ? Math.sin(f * PI) * 4.2 : 0,
        z: lerp(this.thrustStart.z, this.thrustEnd.z, f),
        yaw: this.yaw, color: isSpear ? [1.0, 0.72, 0.34] : [0.55, 0.92, 1.0], dur: 0.48 - f * 0.06
      });
    }
  }

  startDash(opp, mf, mr) {
    const canCancelHeavy = (this.state === ST.HEAVY_CHARGE || this.state === ST.HEAVY_SLASH);
    if ((!this.canAct() && !canCancelHeavy) || !this.canDash()) return false;
    const cancelledHeavy = canCancelHeavy;
    this.holdingHeavy = false;
    if (cancelledHeavy) this.room.emit({ k: 'sfx', fn: 'stopChargeHum', target: this.role });
    let fx, fz;
    if (this.freeAimYaw !== null) {
      fx = Math.sin(this.freeAimYaw); fz = Math.cos(this.freeAimYaw);
    } else {
      const dx = opp.x - this.x, dz = opp.z - this.z;
      const dist = Math.hypot(dx, dz) || 1;
      fx = dx / dist; fz = dz / dist;
    }
    const rx = -fz, rz = fx;
    let vx = fx * mf + rx * mr;
    let vz = fz * mf + rz * mr;
    const vl = Math.hypot(vx, vz);
    if (vl < 0.05) { vx = this.freeAimYaw !== null ? fx : -fx; vz = this.freeAimYaw !== null ? fz : -fz; } else { vx /= vl; vz /= vl; }
    if (this.freeAimYaw !== null) this.yaw = Math.atan2(vx, vz);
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
    this.room.emit({ k: 'sfx', fn: 'playWhoosh', args: [cancelledHeavy ? 1020 : 780, 0.17, 0.22] });
    const ghostCol = cancelledHeavy ? [1.0, 0.84, 0.45] : (this.isP1 ? [0.45, 0.92, 0.92] : [0.95, 0.42, 0.35]);
    this.room.emit({ k: 'afterimage', role: this.role, x: this.x, y: 0, z: this.z, yaw: this.yaw, color: ghostCol, dur: 0.38 });
    this.room.emit({ k: 'afterimage', role: this.role, x: this.x + vx * 0.45, y: 0, z: this.z + vz * 0.45, yaw: this.yaw, color: ghostCol, dur: 0.30 });
    this.room.emit({ k: 'particles', x: this.x, y: 0.18, z: this.z, count: 10, color: ghostCol, vx: -vx * 2.5, vz: -vz * 2.5, minSpd: 0.8, maxSpd: 3.2, gravity: 0.2, minSize: 0.14, maxSize: 0.26, minLife: 0.22, maxLife: 0.38, type: 0 });
    return true;
  }

  tryExecution(opp) {
    if (!opp.stanceBroken) return false;
    if (opp.state === ST.EXEC_VICTIM || opp.state === ST.DEAD) return false;
    if (!this.canAct() && this.state !== ST.PARRY_READY && this.state !== ST.THRUST_READY) return false;
    const dist = Math.hypot(opp.x - this.x, opp.z - this.z);
    if (dist > COMBAT.EXEC_RANGE) return false;

    this.holdingHeavy = false;
    this.dashFeintTimer = 0;
    opp.holdingHeavy = false;
    this.faceTarget(opp, 1.0, true);
    opp.faceTarget(this, 1.0, true);

    const dx = opp.x - this.x, dz = opp.z - this.z;
    const d = Math.hypot(dx, dz) || 1;
    const nx = dx / d, nz = dz / d;
    if (d > 2.2) {
      this.room.emit({ k: 'afterimage', role: this.role, x: this.x, y: 0, z: this.z, yaw: this.yaw, color: [1.0, 0.45, 0.3], dur: 0.5 });
      const snap = clampToArena(opp.x - nx * 1.95, opp.z - nz * 1.95, this.room.mapId, 0.65);
      this.x = snap.x;
      this.z = snap.z;
    }
    this.execOrigin = { x: this.x, z: this.z, nx, nz };
    this.execBeats = [false, false, false];
    this.execLethal = (opp.hp <= 155);
    this.setState(ST.EXEC_ATK, 1.62);
    opp.setState(ST.EXEC_VICTIM, 1.68);
    this.invuln = 1.75;
    this.room.emit({ k: 'sfx', fn: 'playExecutionBeat', args: [0] });
    this.room.emit({ k: 'calligraphy', main: this.execLethal ? '绝 杀 · 破 击' : '破 击', sub: '定力已碎 · 一剑封喉', color: '#ff6b52', dramatic: true });
    this.room.emit({ k: 'dynLight', x: opp.x, y: 1.4, z: opp.z, color: [1.0, 0.3, 0.2], intensity: 8.0, dur: 0.5 });
    this.room.emit({ k: 'shockwave', x: opp.x, y: 0.9, z: opp.z, color: [1.0, 0.32, 0.24], sR: 0.4, eR: 5.2, dur: 0.45, pitch: PI * 0.5, yaw: 0, thick: true });
    this.room.camExecTimer = 1.65;
    this.room.execActorRole = this.role;
    this.room.execTargetRole = opp.role;
    this.room.timeScale = 0.42;
    this.room.timeScaleRestore = 0.24;
    this.room.stats[this.role].execs++;
    return true;
  }

  loseStance(amount) {
    if (this.stanceBroken || this.state === ST.DEAD || this.isVoidPhased()) return false;
    this.stance = Math.max(0, this.stance - amount);
    this.room.emit({ k: 'sfx', fn: 'playStanceCrack', args: [] });
    this.room.emit({ k: 'floatText', wx: this.x, wy: 2.35, wz: this.z, text: '-1 定力', color: '#ffd26a', scale: 1.05 });
    this.room.emit({ k: 'particles', x: this.x, y: 1.45, z: this.z, count: 16, color: this.isP1 ? [0.45, 0.95, 0.88] : [1.0, 0.78, 0.32], minSpd: 3, maxSpd: 8, minSize: 0.16, maxSize: 0.3, type: 1 });

    if (this.stance <= 0) {
      this.stanceBroken = true;
      this.brokenTimer = COMBAT.BROKEN_DURATION;
      this.holdingHeavy = false;
      this.setState(ST.BROKEN_KNEEL, COMBAT.KNEEL_DURATION);
      this.room.emit({ k: 'sfx', fn: 'playStanceBreak', args: [] });
      this.room.hitStop = Math.max(this.room.hitStop, 0.14);
      this.room.emit({ k: 'camShake', val: 0.55 });
      this.room.emit({ k: 'shockwave', x: this.x, y: 1.1, z: this.z, color: [1.0, 0.25, 0.22], sR: 0.3, eR: 6.2, dur: 0.55, pitch: 0, yaw: 0, thick: true });
      this.room.emit({ k: 'shockwave', x: this.x, y: 1.2, z: this.z, color: [1.0, 0.82, 0.38], sR: 0.2, eR: 4.4, dur: 0.45, pitch: PI * 0.5, yaw: this.yaw, thick: false });
      this.room.emit({ k: 'dynLight', x: this.x, y: 1.5, z: this.z, color: [1.0, 0.25, 0.2], intensity: 9.0, dur: 0.55 });
      this.room.emit({ k: 'particles', x: this.x, y: 1.3, z: this.z, count: 48, color: [1.0, 0.38, 0.25], minSpd: 4, maxSpd: 12, minSize: 0.18, maxSize: 0.42, type: 1 });
      // Perspective-aware calligraphy!
      this.room.emit({ k: 'brokenBanner', victim: this.role });
      return true;
    }
    return false;
  }

  takeDamage(dmg, attacker, label = '', color = '#ffe59c', scale = 1.0, opts = {}) {
    if (this.state === ST.DEAD) return;
    if (this.isVoidPhased()) {
      this.room.emit({ k: 'floatText', wx: this.x, wy: 2.32, wz: this.z, text: '虚化免疫!', color: '#cfa2ff', scale: 1.0 });
      this.room.emit({ k: 'particles', x: this.x, y: 1.2, z: this.z, count: 10, color: [0.76, 0.48, 1.0], minSpd: 1.5, maxSpd: 5, type: 0 });
      return;
    }
    const wasCharging = (this.state === ST.HEAVY_CHARGE) && !opts.noInterrupt;
    this.hp = Math.max(0, this.hp - dmg);
    this.flashTimer = 0.14;
    if (attacker) this.room.stats[attacker.role].totalDmg += dmg;
    const txt = label ? `-${dmg} ${label}` : `-${dmg}`;
    this.room.emit({ k: 'floatText', wx: this.x + rand(-0.3, 0.3), wy: 2.0 + rand(-0.1, 0.2), wz: this.z, text: txt, color, scale });
    if (this.hp <= 0) {
      this.hp = 0;
      this.setState(ST.DEAD, 99);
      this.room.endMatch(this.isP1 ? 'p2' : 'p1');
      return;
    }
    if (wasCharging) {
      this.holdingHeavy = false;
      this.chargeTime = 0;
      this.qiTierChimed = 0;
      this.setState(ST.HITSTUN, 0.44);
      this.room.emit({ k: 'floatText', wx: this.x, wy: 2.42, wz: this.z, text: '打断蓄力!', color: '#ff8a65', scale: 1.12 });
      this.room.emit({ k: 'shockwave', x: this.x, y: 1.2, z: this.z, color: [1.0, 0.48, 0.26], sR: 0.2, eR: 2.6, dur: 0.26, pitch: 0, yaw: 0, thick: false });
      this.room.emit({ k: 'particles', x: this.x, y: 1.25, z: this.z, count: 18, color: [1.0, 0.62, 0.3], minSpd: 2.5, maxSpd: 8, type: 1 });
    }
  }

  serialize() {
    return {
      x: +this.x.toFixed(3),
      y: +this.y.toFixed(3),
      z: +this.z.toFixed(3),
      vx: +this.vx.toFixed(2),
      vz: +this.vz.toFixed(2),
      yaw: +this.yaw.toFixed(3),
      hp: Math.ceil(this.hp),
      stance: this.stance,
      sb: this.stanceBroken ? 1 : 0,
      bt: +this.brokenTimer.toFixed(2),
      st: this.state,
      stT: +this.stateT.toFixed(3),
      stD: +this.stateDur.toFixed(3),
      ct: +this.chargeTime.toFixed(3),
      mht: +this.moveHitT.toFixed(3),
      mlt: +this.moveLungeT.toFixed(3),
      pst: +this.parryStartT.toFixed(3),
      inv: +this.invuln.toFixed(3),
      fl: +this.flashTimer.toFixed(3),
      dc: this.dashCharges,
      dr: +this.dashRecharge.toFixed(2),
      di: +this.dashInterval.toFixed(2),
      df: this.isDashFeint ? 1 : 0,
      dft: +this.dashFeintTimer.toFixed(2),
      hd: this.hitDone ? 1 : 0,
      wp: this.weapon,
      fs: this.feintStep,
      mh2: +this.moveHit2T.toFixed(3),
      mh3: +this.moveHit3T.toFixed(3),
      ws: this.wrapStyle,
      pr: +this.pierceRatio.toFixed(2),
      pf: this.pierceIsFull ? 1 : 0,
      pi: this.pierceInstant ? 1 : 0,
      pst2: +this.pierceStartT.toFixed(3),
      pde: +this.pierceDashEndT.toFixed(3),
      swt: +this.switchSwapT.toFixed(3),
      sk: this.skillId,
      scd: +this.skillCd.toFixed(2),
      su: this.skillUsesLeft,
      skk: this.skillKind,
      qbw: +this.qiBreakWindow.toFixed(2),
      vp: +this.voidPhaseTimer.toFixed(2),
      pl: this.poisonLeft
    };
  }
}

module.exports = { ServerFighter };
