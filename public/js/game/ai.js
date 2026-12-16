'use strict';

/**
 * 武侠博弈 AI 控制器（多难度配置、协同包抄、滑步闪避、疾影虚刺与蓄力反制）
 */

class WuxiaAI {
  constructor() {
    this.difficulty = 'normal'; // 'dummy', 'easy', 'normal', 'master'
    this.thinkTimer = 0.5;
    this.strafeDir = 1;
    this.strafeTimer = 1.6;
    this.desiredRange = 2.8;
    this.footworkMode = 'FOOTSIE'; // 'PRESSURE', 'FOOTSIE', 'BAIT'
    this.footworkTimer = 1.8;
    this.reactPending = null; // { timer, action }
    this.playerHabit = { feint: 0, heavy: 0, parry: 0 };
    this.aiQiTargetHold = 0.65;
    this.lastDodgedPlayerAttack = false;
  }
  cfg() {
    if (this.difficulty === 'easy') {
      return { reactDelay: 0.30, reactAcc: 0.48, dodgeLightChance: 0.28, footworkIQ: 0.55, cancelHeavyChance: 0.05, counterChance: 0.70, wrapComboChance: 0.72, aggression: 0.78, execChance: 0.78, interruptChargeChance: 0.32, fullQiBias: 0.20, dashFeintGapChance: 0.20 };
    }
    if (this.difficulty === 'master') {
      return { reactDelay: 0.14, reactAcc: 0.85, dodgeLightChance: 0.62, footworkIQ: 1.0, cancelHeavyChance: 0.34, counterChance: 0.96, wrapComboChance: 0.96, aggression: 1.24, execChance: 0.98, interruptChargeChance: 0.74, fullQiBias: 0.50, dashFeintGapChance: 0.52 };
    }
    if (this.difficulty === 'grandmaster') {
      return { reactDelay: 0.12, reactAcc: 0.90, dodgeLightChance: 0.68, footworkIQ: 1.0, cancelHeavyChance: 0.42, counterChance: 0.98, wrapComboChance: 0.98, aggression: 1.32, execChance: 1.0, interruptChargeChance: 0.84, fullQiBias: 0.62, dashFeintGapChance: 0.62 };
    }
    return { reactDelay: 0.21, reactAcc: 0.70, dodgeLightChance: 0.48, footworkIQ: 0.88, cancelHeavyChance: 0.18, counterChance: 0.88, wrapComboChance: 0.90, aggression: 1.05, execChance: 0.92, interruptChargeChance: 0.55, fullQiBias: 0.36, dashFeintGapChance: 0.36 };
  }
  reset() {
    this.thinkTimer = 0.75;
    this.footworkMode = 'FOOTSIE';
    this.footworkTimer = 1.5;
    this.reactPending = null;
    this.lastDodgedPlayerAttack = false;
    this.playerHabit = { feint: 0, heavy: 0, parry: 0 };
  }
  notePlayerAction(type) {
    this.playerHabit.feint *= 0.8;
    this.playerHabit.heavy *= 0.8;
    this.playerHabit.parry *= 0.8;
    if (this.playerHabit[type] !== undefined) this.playerHabit[type] += 1;
  }

  update(ai, pl, dt) {
    if (ai.state === ST.DEAD || pl.state === ST.DEAD) return;
    if (this.difficulty === 'dummy') {
      ai.moveInput.f = 0;
      ai.moveInput.r = 0;
      return;
    }
    const c = this.cfg();
    const dist = Math.hypot(pl.x - ai.x, pl.z - ai.z);

    // 1. Follow-up auto-chaining when AI earned Counter / Thrust / 3-hit Wrap Combo
    if (ai.state === ST.PARRY_READY && ai.stateT > 0.15 && Math.random() < c.counterChance) {
      ai.startCounter(pl);
      return;
    }
    if (ai.state === ST.THRUST_READY && ai.stateT > 0.16 && Math.random() < c.counterChance) {
      ai.startThrust(pl);
      return;
    }
    if ((ai.state === ST.FEINT_C1 || ai.state === ST.FEINT_C2) && !ai.queuedCombo && ai.stateT > 0.12) {
      if (Math.random() < c.wrapComboChance) ai.queuedCombo = true;
      return;
    }
    // Chain normal Feint combos (流云剑 撩->刺->X字斩, 惊魂枪 刺->三连突刺) when opponent is in reach!
    if (ai.state === ST.FEINT && ai.hitDone && !ai.queuedCombo && dist < (ai.weapon === WEAPON.SPEAR ? 4.1 : 3.5)) {
      const canChainSword = ai.weapon === WEAPON.SWORD && (ai.feintStep === 1 || ai.feintStep === 2);
      const canChainSpear = ai.weapon === WEAPON.SPEAR && ai.feintStep === 1;
      if ((canChainSword || canChainSpear) && Math.random() < c.wrapComboChance * 0.72) {
        ai.queuedCombo = true;
      }
      return;
    }

    // 2. Charging Sword-Qi release timing + occasional 蓄转闪 mind-game against Player Parry
    if (ai.state === ST.HEAVY_CHARGE) {
      if (pl.isParrying() && dist < 3.5 && ai.canDash() && ai.chargeTime > 0.14 && Math.random() < c.cancelHeavyChance * dt * 4.5) {
        ai.startDash(pl, -0.45, this.strafeDir);
        this.thinkTimer = 0.22;
        return;
      }
      if (ai.chargeTime >= this.aiQiTargetHold) {
        ai.releaseHeavy(pl);
      }
      return;
    }

    // 3. Opportunistic Execution (F 破击) if Player's Stance is Broken!
    if (pl.stanceBroken && ai.canAct() && pl.state !== ST.EXEC_VICTIM) {
      if (dist <= COMBAT.EXEC_RANGE - 0.5) {
        this.thinkTimer -= dt;
        if (this.thinkTimer <= 0) {
          if (Math.random() < c.execChance && ai.tryExecution(pl)) return;
          this.thinkTimer = 0.45;
        }
      } else {
        // Rush in toward broken player!
        ai.moveInput.f = 1.0;
        ai.moveInput.r = 0;
        return;
      }
    }

    // 4. React to incoming Sword-Qi projectile (supports multi-enemy targets array!)
    const incomingQi = swordQis.find(q => (q.target === ai || (q.targets && q.targets.includes(ai))) && !q.deflected && Math.hypot(q.x - ai.x, q.z - ai.z) < 6.8);
    if (incomingQi && ai.canAct() && !this.reactPending) {
      if (incomingQi.tier === 3 && ai.canDash() && Math.random() < 0.82) {
        // Full-charge Sword-Qi penetrates Parry for 75% (60 dmg) — smart AI prefers side-dashing it!
        this.reactPending = { timer: rand(0.04, 0.12), action: 'DASH_SIDE' };
      } else if (Math.random() < c.reactAcc + 0.1) {
        this.reactPending = { timer: rand(0.04, c.reactDelay * 0.58), action: 'PARRY' };
      } else if (ai.canDash()) {
        this.reactPending = { timer: rand(0.05, 0.12), action: 'DASH_SIDE' };
      }
    }

    // 5. React to Player's active moves (Interrupt Charge + Counter 疾影虚刺/惊魂贯穿 + Evasive Dash!)
    const isFlanker = (ai.squadRole === 'FLANK_L' || ai.squadRole === 'FLANK_R');
    const reactMaxDist = (pl.state === ST.SPEAR_PIERCE) ? 11.5 : ((pl.state === ST.FEINT && pl.isDashFeint) ? 7.6 : (pl.state === ST.HEAVY_CHARGE ? 6.6 : 4.8));
    if (ai.canAct() && !this.reactPending && dist < reactMaxDist) {
      if (pl.state === ST.SPEAR_PIERCE && pl.stateT < pl.pierceDashEndT - 0.04) {
        if (pl.pierceIsFull && ai.canDash() && Math.random() < 0.78) {
          this.reactPending = { timer: rand(0.04, 0.12), action: 'DASH_SIDE' };
        } else if (Math.random() < c.reactAcc) {
          this.reactPending = { timer: rand(0.04, c.reactDelay * 0.6), action: 'PARRY' };
        }
      } else if (pl.state === ST.HEAVY_CHARGE && pl.chargeTime > 0.22) {
        // Player is charging Sword-Qi (vulnerable to hit-interrupt!): interrupt with Feint or Dash->疾影虚刺!
        if (dist < 3.6 && Math.random() < c.interruptChargeChance) {
          this.reactPending = { timer: rand(0.06, c.reactDelay * 0.85), action: 'FEINT' };
        } else if (dist >= 3.6 && dist < 6.5 && ai.canDash() && !isFlanker && Math.random() < c.interruptChargeChance * 0.65) {
          this.reactPending = { timer: rand(0.06, c.reactDelay * 0.85), action: 'DASH_INTERRUPT' };
        } else if (dist < 4.5 && Math.random() < c.reactAcc * 0.72) {
          this.reactPending = { timer: rand(c.reactDelay * 0.6, c.reactDelay), action: 'PARRY' };
        }
      } else if (pl.state === ST.HEAVY_SLASH && pl.stateT < pl.moveHitT - 0.04 && dist < 4.6) {
        if (Math.random() < c.reactAcc) {
          const roll = Math.random();
          if (roll < 0.76) {
            this.reactPending = { timer: rand(c.reactDelay * 0.55, c.reactDelay * 0.95), action: 'PARRY' };
          } else if (roll < 0.90 && ai.canDash()) {
            this.reactPending = { timer: rand(0.06, c.reactDelay * 0.75), action: 'DASH_BACK' };
          } else {
            this.reactPending = { timer: rand(c.reactDelay * 0.55, c.reactDelay * 0.9), action: 'HEAVY' };
          }
        } else if (Math.random() < 0.24) {
          this.reactPending = { timer: rand(0.12, 0.22), action: 'FEINT' };
        }
      } else if (pl.isParrying() && dist < 3.8 && (!isFlanker || Math.random() < 0.4)) {
        if (Math.random() < c.reactAcc) {
          this.reactPending = { timer: rand(c.reactDelay * 0.6, c.reactDelay * 1.02), action: 'FEINT' };
        } else if (Math.random() < 0.20) {
          this.reactPending = { timer: 0.16, action: 'HEAVY' };
        }
      } else if (pl.state === ST.FEINT && (pl.stateT < pl.moveHitT - 0.03 || (pl.weapon === WEAPON.SPEAR && pl.feintStep === 2)) && dist < (pl.isDashFeint ? 7.6 : 4.2)) {
        // Player throws Light Attack (虚招 / 疾影虚刺 / 惊魂枪连突刺): Evasive Dash OR Heavy Super-Armor Counter!
        const r = Math.random();
        const habitBoost = this.playerHabit.feint > 1.2 ? 0.14 : 0;
        const isSpearBarrage = (pl.weapon === WEAPON.SPEAR && pl.feintStep === 2);
        if (ai.canDash() && r < (isSpearBarrage ? 0.55 : c.dodgeLightChance + habitBoost * 0.5)) {
          this.reactPending = { timer: rand(0.05, Math.min(0.17, c.reactDelay * 0.70)), action: 'DASH_EVADE' };
        } else if (r < c.dodgeLightChance + c.reactAcc * 0.85 || isSpearBarrage) {
          this.reactPending = { timer: rand(c.reactDelay * 0.45, c.reactDelay * 0.80), action: 'HEAVY' };
        }
      }
    }

    // Execute pending reaction
    if (this.reactPending) {
      this.reactPending.timer -= dt;
      if (this.reactPending.timer <= 0) {
        const act = this.reactPending.action;
        this.reactPending = null;
        if (ai.canAct()) {
          if (act === 'PARRY') { ai.startParry(pl); return; }
          if (act === 'FEINT') { ai.startFeint(pl); return; }
          if (act === 'HEAVY') {
            this.aiQiTargetHold = 0.10; // Crisp tap heavy slash with super-armor!
            ai.startHeavyPress(pl);
            return;
          }
          if (act === 'DASH_INTERRUPT') {
            if (ai.startDash(pl, 1.0, this.strafeDir * 0.2)) {
              this.reactPending = { timer: 0.20, action: (ai.weapon === WEAPON.SPEAR ? 'HEAVY' : 'FEINT') };
              return;
            }
          }
          if (act === 'DASH_EVADE') {
            this.strafeDir = Math.random() < 0.5 ? -this.strafeDir : this.strafeDir;
            if (ai.startDash(pl, -0.62, this.strafeDir * 0.92)) {
              this.lastDodgedPlayerAttack = true;
              this.thinkTimer = Math.min(this.thinkTimer, 0.30);
              return;
            }
          }
          if (act === 'DASH_SIDE') {
            if (ai.startDash(pl, 0.12, this.strafeDir)) return;
          }
          if (act === 'DASH_BACK') {
            if (ai.startDash(pl, -0.95, this.strafeDir * 0.35)) return;
          }
        } else if (act === 'FEINT' && ai.weapon === WEAPON.SWORD && ai.state === ST.DASH && ai.stateT >= 0.18) {
          ai.startFeint(pl);
          return;
        } else if (act === 'HEAVY' && ai.weapon === WEAPON.SPEAR && ai.state === ST.DASH && ai.stateT >= 0.16) {
          ai.startHeavyPress(pl);
          return;
        }
      }
    }

    // 6. Tactical Reactive Footwork & Spacing (走位应对!)
    this.strafeTimer -= dt;
    if (this.strafeTimer <= 0) {
      this.strafeTimer = rand(0.9, 1.9);
      this.strafeDir = Math.random() < 0.5 ? -1 : 1;
    }
    this.footworkTimer -= dt;
    if (this.footworkTimer <= 0) {
      this.footworkTimer = rand(1.4, 2.5);
      const roll = Math.random();
      if (ai.stanceBroken) {
        this.footworkMode = 'BAIT';
        this.desiredRange = 7.2;
      } else if (ai.squadRole === 'FLANK_L' || ai.squadRole === 'FLANK_R') {
        this.footworkMode = 'FOOTSIE';
        this.desiredRange = rand(4.3, 5.8);
        this.strafeDir = ai.squadRole === 'FLANK_L' ? -1 : 1;
      } else if (ai.stance <= 1 && roll < 0.65) {
        this.footworkMode = 'BAIT';
        this.desiredRange = rand(4.2, 5.4);
      } else if (roll < 0.48) {
        this.footworkMode = 'PRESSURE';
        this.desiredRange = rand(2.1, 2.75);
      } else if (roll < 0.80) {
        this.footworkMode = 'FOOTSIE';
        this.desiredRange = rand(3.15, 4.05);
      } else {
        this.footworkMode = 'BAIT';
        this.desiredRange = rand(4.7, 6.1);
      }
    }

    let mf = 0, mr = this.strafeDir * (this.footworkMode === 'FOOTSIE' ? 0.82 : 0.62);
    if (dist > this.desiredRange + 0.45) mf = 0.95;
    else if (dist < this.desiredRange - 0.55) mf = -0.82;

    // Reactive micro-footwork reading Player's live actions (scaled by footworkIQ)
    if (c.footworkIQ > 0.3) {
      const iq = c.footworkIQ;
      if ((pl.state === ST.FEINT && !pl.hitDone && dist < 4.1) || (pl.state === ST.HEAVY_SLASH && !pl.hitDone && dist < 4.3)) {
        // Pull back & sidestep to bait a whiff (拉身位骗空刀)
        mf = lerp(mf, -1.0, iq);
        mr = this.strafeDir * (0.75 + 0.25 * iq);
      } else if (pl.state === ST.HEAVY_CHARGE) {
        if (dist > 4.0) {
          // High-speed lateral strafe to sidestep incoming Sword-Qi!
          mf = 0.18;
          mr = this.strafeDir * 1.0;
        } else {
          mf = 0.35;
          mr = this.strafeDir * 0.85;
        }
      } else if (pl.isParrying() && dist < 4.8) {
        // Step in aggressively to pressure Player's Parry with Feint!
        mf = lerp(mf, 1.0, iq);
        mr = this.strafeDir * 0.35;
      } else if (pl.state === ST.STAGGER || pl.state === ST.HITSTUN || ((pl.state === ST.FEINT || pl.state === ST.HEAVY_SLASH) && pl.hitDone)) {
        // Whiff punish / capitalize on Player recovery!
        mf = 1.0;
        mr = this.strafeDir * 0.25;
        if (dist < 3.9 && iq > 0.6) this.thinkTimer = Math.min(this.thinkTimer, 0.16);
      } else if (ai.stanceBroken && dist < 7.4) {
        // Actively kite outside Player's [F] execution range (6.8m) while broken!
        mf = -1.0;
        mr = this.strafeDir * 0.72;
      }
    }

    // Arena edge anti-cornering: curve sideways toward center instead of backing into cliff edge!
    const aiRad = Math.hypot(ai.x, ai.z);
    if (aiRad > ARENA_RADIUS - 2.6) {
      const dx = pl.x - ai.x, dz = pl.z - ai.z;
      const toX = dx / (dist || 1), toZ = dz / (dist || 1);
      const rightX = -toZ, rightZ = toX;
      const toCenterX = -ai.x / aiRad, toCenterZ = -ai.z / aiRad;
      const centerSide = toCenterX * rightX + toCenterZ * rightZ;
      const centerFwd = toCenterX * toX + toCenterZ * toZ;
      mr = (centerSide >= 0 ? 1 : -1) * 0.95;
      if (mf < 0 && centerFwd > 0.25) mf = 0.2;
    }

    ai.moveInput.f = clamp(mf, -1, 1);
    ai.moveInput.r = clamp(mr, -1, 1);

    // 7. Proactive Wuxia Offence & Whiff-Punish Follow-ups
    if (!ai.canAct()) return;
    if (this.lastDodgedPlayerAttack && dist < 6.8) {
      // Swift whiff-punish right after successfully dodging Player's light attack (uses 疾影虚刺 at mid-range!)
      this.lastDodgedPlayerAttack = false;
      if (Math.random() < c.reactAcc) {
        if (pl.isParrying() && dist < 3.6) {
          ai.startFeint(pl);
        } else if (ai.dashFeintTimer > 0 && dist > 3.6) {
          // 流云剑滑步衔接虚招(疾影虚刺)，惊魂枪滑步衔接蓄劲(瞬发满蓄贯穿)
          if (ai.weapon === WEAPON.SPEAR) ai.startHeavyPress(pl);
          else ai.startFeint(pl);
        } else {
          this.aiQiTargetHold = 0.14;
          ai.startHeavyPress(pl);
        }
        return;
      }
    }

    this.thinkTimer -= dt * c.aggression * (isFlanker ? 0.48 : 1.0);
    if (this.thinkTimer <= 0) {
      this.thinkTimer = rand(0.65, 1.30);
      // If AI is Stance Broken, dash away if player closes in
      if (ai.stanceBroken && dist < 4.8 && ai.canDash() && Math.random() < 0.62) {
        ai.startDash(pl, -1, this.strafeDir * 0.55);
        return;
      }

      if (dist > 4.6 && dist < 11.8) {
        // Occasional mid-range tactical weapon switch in 1v1 normal/master/grandmaster!
        if (!isFlanker && enemies.length === 1 && this.difficulty !== 'easy' && dist > 5.8 && Math.random() < 0.14) {
          if (ai.startWeaponSwitch(pl)) return;
        }
        // Mid/Long range: Sword Dash -> Feint (疾影虚刺) / Spear Dash -> Heavy (瞬发满蓄贯穿)!
        if (!isFlanker && dist < 8.5 && ai.canDash() && ai.dashCharges >= 2 && Math.random() < c.dashFeintGapChance) {
          if (ai.startDash(pl, 1.0, this.strafeDir * 0.15)) {
            this.reactPending = { timer: 0.20, action: (ai.weapon === WEAPON.SPEAR ? 'HEAVY' : 'FEINT') };
            return;
          }
        }
        if (Math.random() < (isFlanker ? 0.48 : 0.68)) {
          const wantFull = (Math.random() < c.fullQiBias);
          this.aiQiTargetHold = (wantFull ? rand(1.28, 1.56) : rand(0.62, 1.05)) * ai.startupMult();
          ai.startHeavyPress(pl);
          return;
        }
      } else if (dist <= 3.8) {
        // Close-range duel mix-up (adapt to player habits)
        const r = Math.random();
        const antiParryBias = this.playerHabit.parry > 1.3 ? 0.20 : 0;
        const antiFeintBias = this.playerHabit.feint > 1.3 ? 0.20 : 0;
        const antiHeavyBias = this.playerHabit.heavy > 1.3 ? 0.20 : 0;

        const wHeavy = 0.34 + antiFeintBias;
        const wFeint = 0.30 + antiParryBias;
        const wParry = 0.24 + antiHeavyBias;
        const wQi = 0.12;
        const sum = wHeavy + wFeint + wParry + wQi;
        const pick = r * sum;

        if (pick < wHeavy) {
          this.aiQiTargetHold = 0.14; // Snappy melee heavy telegraph
          ai.startHeavyPress(pl);
        } else if (pick < wHeavy + wFeint) {
          ai.startFeint(pl);
        } else if (pick < wHeavy + wFeint + wParry) {
          ai.startParry(pl);
        } else {
          this.aiQiTargetHold = (Math.random() < c.fullQiBias * 0.6 ? rand(1.28, 1.45) : rand(0.56, 0.86)) * ai.startupMult();
          ai.startHeavyPress(pl);
        }
      }
    }
  }
}

