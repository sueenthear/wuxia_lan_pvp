'use strict';

/**
 * 单人/试炼实时战斗物理更新（角色状态推进、碰撞分离、剑气飞行判定、特效更新）
 */

function updateFighter(f, opp, dt) {
  const prevX = f.x, prevZ = f.z;
  f.stateT += dt;
  if (f.skillCd > 0) f.skillCd = Math.max(0, f.skillCd - dt);
  if (f.qiBreakWindow > 0) f.qiBreakWindow = Math.max(0, f.qiBreakWindow - dt);
  if (f.voidPhaseTimer > 0) {
    f.voidPhaseTimer = Math.max(0, f.voidPhaseTimer - dt);
    if (Math.random() < 0.65) {
      spawnParticles({
        x: f.x, y: rand(0.3, 1.75), z: f.z, count: 1, color: [0.76, 0.48, 1.0],
        minSpd: 0.4, maxSpd: 1.8, gravity: 0.6, minSize: 0.14, maxSize: 0.28, minLife: 0.22, maxLife: 0.4, type: 0
      });
    }
  }
  if (f.poisonTimer > 0) {
    f.poisonTimer = Math.max(0, f.poisonTimer - dt);
    if (f.poisonTimer <= 0) { f.poisonLeft = 0; f.poisonDist = 0; }
    else if (f.poisonLeft > 0 && Math.random() < 0.35) {
      spawnParticles({
        x: f.x, y: rand(0.4, 1.5), z: f.z, count: 1, color: [0.46, 0.98, 0.50],
        minSpd: 0.3, maxSpd: 1.5, gravity: -1.5, minSize: 0.10, maxSize: 0.20, minLife: 0.22, maxLife: 0.38, type: 0
      });
    }
  }
  if (f.dashInterval > 0) f.dashInterval = Math.max(0, f.dashInterval - dt);
  if (f.dashCharges < COMBAT.DASH_MAX_CHARGES) {
    if (f.dashRecharge <= 0) f.dashRecharge = COMBAT.DASH_RECHARGE_TIME;
    f.dashRecharge -= dt;
    while (f.dashRecharge <= 0 && f.dashCharges < COMBAT.DASH_MAX_CHARGES) {
      f.dashCharges++;
      f.dashRecharge = f.dashCharges < COMBAT.DASH_MAX_CHARGES ? f.dashRecharge + COMBAT.DASH_RECHARGE_TIME : 0;
    }
  } else {
    f.dashRecharge = 0;
  }
  if (f.dashFeintTimer > 0) f.dashFeintTimer = Math.max(0, f.dashFeintTimer - dt);
  if (f.invuln > 0) f.invuln = Math.max(0, f.invuln - dt);
  if (f.flashTimer > 0) f.flashTimer = Math.max(0, f.flashTimer - dt);
  if (f.parryBuffer > 0) {
    f.parryBuffer = Math.max(0, f.parryBuffer - dt);
    if (f.startParry(opp)) {
      if (f.isPlayer) noteAllAIs('parry');
    }
  }
  f.displayHp = lerp(f.displayHp, f.hp, Math.min(1, dt * 5.5));

  // 演武木桩无限血量：受创停手 1.6s 后自动回满
  if (!net.active && !f.isPlayer && game.soloMode === 'dummy' && f.state !== ST.EXEC_VICTIM) {
    if (f.dummyRegenDelay > 0) {
      f.dummyRegenDelay = Math.max(0, f.dummyRegenDelay - dt);
    } else if (f.hp < f.maxHp) {
      f.hp = Math.min(f.maxHp, f.hp + 950 * dt);
    }
  }

  // Stance Broken 10s recovery timer (pauses only while actively being Executed)
  if (f.stanceBroken && f.state !== ST.EXEC_VICTIM && f.state !== ST.DEAD) {
    f.brokenTimer -= dt;
    if (f.brokenTimer <= 0) {
      f.stanceBroken = false;
      f.brokenTimer = 0;
      f.stance = COMBAT.MAX_STANCE;
      sfx.playQiReady();
      addShockwave(f.x, 0.9, f.z, f.isPlayer ? [0.45, 1.0, 0.9] : [1.0, 0.8, 0.35], 0.3, 4.2, 0.42, 0, 0, false);
      addFloatingText(f.x, 2.35, f.z, '定力复满!', '#8efae5', 1.15);
      spawnParticles({ x: f.x, y: 1.1, z: f.z, count: 28, color: [1.0, 0.9, 0.55], minSpd: 2, maxSpd: 7, type: 0 });
    }
  }

  // Movement & State Behaviors
  const isFreePlayer = (!net.active && f.isPlayer && !camState.targetLocked);
  const dx = opp.x - f.x, dz = opp.z - f.z;
  const dist = Math.hypot(dx, dz) || 0.001;
  const toX = dx / dist, toZ = dz / dist;
  const rightX = -toZ, rightZ = toX;

  switch (f.state) {
    case ST.IDLE: {
      const spd = f.stanceBroken ? 4.3 : 5.3;
      let tvx, tvz;
      if (isFreePlayer) {
        const cfx = Math.sin(camState.freeYaw), cfz = Math.cos(camState.freeYaw);
        const crx = -cfz, crz = cfx;
        tvx = (cfx * f.moveInput.f + crx * f.moveInput.r) * spd;
        tvz = (cfz * f.moveInput.f + crz * f.moveInput.r) * spd;
        if (Math.hypot(tvx, tvz) > 0.35) {
          f.yaw = lerpAngle(f.yaw, Math.atan2(tvx, tvz), Math.min(1, dt * 13));
        }
      } else {
        if (f.isPlayer || game.soloMode !== 'dummy') {
          f.faceTarget(opp, Math.min(1, dt * 12));
        }
        tvx = (toX * f.moveInput.f + rightX * f.moveInput.r) * spd;
        tvz = (toZ * f.moveInput.f + rightZ * f.moveInput.r) * spd;
      }
      f.vx = lerp(f.vx, tvx, Math.min(1, dt * 12));
      f.vz = lerp(f.vz, tvz, Math.min(1, dt * 12));
      break;
    }
    case ST.DASH: {
      if (!isFreePlayer) f.faceTarget(opp, Math.min(1, dt * 10));
      f.vx *= Math.pow(0.08, dt);
      f.vz *= Math.pow(0.08, dt);
      if (f.stateT >= f.stateDur) f.setState(ST.IDLE);
      break;
    }
    case ST.SKILL_CAST: {
      if (f.skillKind === 'qi_break') {
        const target = (f.combatTarget && f.combatTarget.state !== ST.DEAD) ? f.combatTarget : opp;
        const dashDur = Math.max(0.12, f.moveLungeT || 0.16);
        if (f.stateT <= dashDur && f.thrustStart && f.thrustEnd) {
          const k = easeOutCubic(clamp(f.stateT / dashDur, 0, 1));
          const pt = clampToArena(lerp(f.thrustStart.x, f.thrustEnd.x, k), lerp(f.thrustStart.z, f.thrustEnd.z, k), game.mapId, 0.55);
          f.x = pt.x; f.z = pt.z; f.vx = f.vz = 0;
          f.faceTarget(target, 1.0, true);
        } else {
          f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt);
        }
        if (!f.hitDone && f.stateT >= f.moveHitT) {
          f.hitDone = true;
          resolveSkillQiBreak(f, target);
        }
      } else {
        f.faceTarget(opp, Math.min(1, dt * 14));
        f.vx *= Math.pow(0.04, dt); f.vz *= Math.pow(0.04, dt);
        if (!f.hitDone && f.stateT >= f.moveHitT) {
          f.hitDone = true;
          spawnPoisonDart(f, opp);
        }
      }
      if (f.stateT >= f.stateDur) f.setState(ST.IDLE);
      break;
    }
    case ST.WEAPON_SWITCH: {
      if (!isFreePlayer) f.faceTarget(opp, Math.min(1, dt * 8));
      f.vx *= Math.pow(0.04, dt);
      f.vz *= Math.pow(0.04, dt);
      if (!f.switchSwapped && f.stateT >= f.switchSwapT) {
        f.switchSwapped = true;
        f.weapon = f.switchTarget || (f.weapon === WEAPON.SWORD ? WEAPON.SPEAR : WEAPON.SWORD);
        const toSpear = f.weapon === WEAPON.SPEAR;
        const col = toSpear ? [1.0, 0.62, 0.32] : [0.42, 0.98, 0.92];
        sfx.playWeaponSwitch(toSpear);
        addShockwave(f.x, 1.15, f.z, col, 0.25, 2.5, 0.28, 0, 0, false);
        addDynLight(f.x, 1.35, f.z, col, 5.5, 0.24);
        spawnParticles({ x: f.x, y: 1.2, z: f.z, count: 16, color: col, minSpd: 2, maxSpd: 6.5, type: 1 });
        addFloatingText(f.x, 2.32, f.z, `换兵 · ${WEAPON_META[f.weapon].name}`, toSpear ? '#ffaa66' : '#7fffe8', 1.04);
        if (f.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) {
          tutorial.onEvent('weapon_switched', { weapon: f.weapon });
        }
      }
      if (f.stateT >= f.stateDur) f.setState(ST.IDLE);
      break;
    }
    case ST.FEINT: {
      const isSpear = f.weapon === WEAPON.SPEAR;
      f.faceTarget(opp, Math.min(1, dt * (f.isDashFeint ? 14 : 10)));
      const stopDist = f.isDashFeint ? 1.55 : (isSpear ? 2.05 : 1.75);
      const shouldLunge = f.stateT < f.moveLungeT && (isFreePlayer || dist > stopDist);
      if (shouldLunge) {
        const lunge = isFreePlayer
          ? (f.isDashFeint ? 21.0 : 8.2)
          : (f.isDashFeint ? Math.min(24.0, (dist - 1.48) * 11.0) : Math.min(9.5, (dist - 1.65) * 6.0));
        f.vx = Math.sin(f.yaw) * lunge;
        f.vz = Math.cos(f.yaw) * lunge;
        if (f.isDashFeint && Math.random() < 0.55) {
          spawnParticles({
            x: f.x, y: 0.95, z: f.z, count: 2, color: isSpear ? [1.0, 0.62, 0.32] : [0.42, 0.98, 0.96],
            vx: -f.vx * 0.25, vz: -f.vz * 0.25, minSpd: 0.5, maxSpd: 2.2,
            minSize: 0.12, maxSize: 0.22, minLife: 0.14, maxLife: 0.24, type: 0
          });
        }
      } else {
        f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt);
      }

      // Beat 1 hit
      if (!f.hitDone && f.stateT >= f.moveHitT) {
        f.hitDone = true;
        resolveMeleeStrike(f, opp, 'FEINT');
      }
      // 流云剑第3段 X字斩：第2刀反斜斩 (8x2!)
      if (f.state === ST.FEINT && !isSpear && f.feintStep === 3 && !f.hit2Done && f.moveHit2T > 0 && f.stateT >= f.moveHit2T) {
        f.hit2Done = true;
        sfx.playFeintSlash(3);
        resolveMeleeStrike(f, opp, 'FEINT_X2');
      }
      // 惊魂枪第2段 连突刺（三段）：第2、3次突刺
      if (f.state === ST.FEINT && isSpear && f.feintStep === 2) {
        if (!f.hit2Done && f.moveHit2T > 0 && f.stateT >= f.moveHit2T) {
          f.hit2Done = true;
          sfx.playFeintSlash(2);
          resolveMeleeStrike(f, opp, 'SPEAR_F2B');
        }
        if (f.state === ST.FEINT && !f.hit3Done && f.moveHit3T > 0 && f.stateT >= f.moveHit3T) {
          f.hit3Done = true;
          sfx.playFeintSlash(3);
          resolveMeleeStrike(f, opp, 'SPEAR_F2C');
        }
      }

      // 连招衔接：流云剑 (1撩->2刺->3X字斩)；惊魂枪 (1刺<->2连突刺三段 循环!)
      if (f.state === ST.FEINT && f.queuedCombo && f.moveChainT > 0 && f.stateT >= f.moveChainT) {
        const m = f.startupMult();
        f.faceTarget(opp, 1.0);
        if (!isSpear && f.feintStep === 1) {
          const hitT = 0.17 * m;
          f.setState(ST.FEINT, hitT + 0.30);
          f.feintStep = 2;
          f.moveHitT = hitT;
          f.moveLungeT = hitT + 0.03;
          f.moveChainT = hitT + 0.10;
          sfx.playFeintSlash(2);
        } else if (!isSpear && f.feintStep === 2) {
          // 流云剑第3段 X字斩 (8x2) + 略微增加收刀后摇 (0.44s)!
          const hitT = 0.22 * m;
          const hit2T = hitT + 0.11;
          f.setState(ST.FEINT, hit2T + 0.44);
          f.feintStep = 3;
          f.moveHitT = hitT;
          f.moveHit2T = hit2T;
          f.moveLungeT = hitT + 0.04;
          f.moveChainT = 0;
          sfx.playFeintSlash(3);
        } else if (isSpear && f.feintStep === 1) {
          // 惊魂枪第2段：连突刺（三段）—— 大幅拉长前摇与收枪后摇，且命中无僵直！
          const hitT = COMBAT.SPEAR_F2_STARTUP * m;
          const hit2T = hitT + 0.12;
          const hit3T = hitT + 0.24;
          f.setState(ST.FEINT, hit3T + COMBAT.SPEAR_F2_RECOVERY);
          f.feintStep = 2;
          f.moveHitT = hitT;
          f.moveHit2T = hit2T;
          f.moveHit3T = hit3T;
          f.moveLungeT = hit2T;
          f.moveChainT = hit3T + COMBAT.SPEAR_F2_LOOP_GAP;
          sfx.playFeintSlash(1);
        } else if (isSpear && f.feintStep === 2) {
          // 惊魂枪两段连招循环：回到第1段「刺」（保留大幅一二段间隔）
          const hitT = 0.24 * m;
          f.setState(ST.FEINT, hitT + 0.44);
          f.feintStep = 1;
          f.moveHitT = hitT;
          f.moveLungeT = hitT + 0.04;
          f.moveChainT = hitT + COMBAT.SPEAR_F1_CHAIN_GAP;
          sfx.playFeintSlash(0);
        }
      } else if (f.state === ST.FEINT && f.stateT >= f.stateDur) {
        f.setState(ST.IDLE);
      }
      break;
    }
    case ST.FEINT_WRAP: {
      const k = easeOutCubic(clamp(f.stateT / f.stateDur, 0, 1));
      if (f.wrapStyle === 'vault') {
        // 惊魂枪破招架：直线越过对方头顶翻身落地至身后，立刻发动用力捅刺！
        f.x = lerp(f.wrapStart.x, f.wrapEnd.x, k);
        f.z = lerp(f.wrapStart.z, f.wrapEnd.z, k);
        f.vx = f.vz = 0;
        f.faceTarget(f.combatTarget || opp, 1.0, true);
        if (f.stateT >= f.stateDur) {
          const m = f.startupMult();
          const hitT = 0.15 * m;
          f.setState(ST.SPEAR_VAULT_STAB, 0.44 + hitT);
          f.moveHitT = hitT;
          f.moveLungeT = hitT + 0.04;
          f.invuln = 0.28;
          sfx.playWhoosh(1200, 0.22, 0.30);
        }
      } else {
        const sideX = -(f.wrapEnd.z - f.wrapStart.z), sideZ = (f.wrapEnd.x - f.wrapStart.x);
        const sl = Math.hypot(sideX, sideZ) || 1;
        const arc = Math.sin(k * PI) * 1.45;
        const pt = clampToArena(
          lerp(f.wrapStart.x, f.wrapEnd.x, k) + (sideX / sl) * arc,
          lerp(f.wrapStart.z, f.wrapEnd.z, k) + (sideZ / sl) * arc,
          game.mapId, 0.55
        );
        f.x = pt.x;
        f.z = pt.z;
        f.vx = f.vz = 0;
        f.faceTarget(f.combatTarget || opp, 1.0, true);
        if (f.stateT >= f.stateDur) {
          const preQueued = f.queuedCombo;
          const m = f.startupMult();
          const hitT = 0.11 * m;
          f.setState(ST.FEINT_C1, 0.51 + hitT);
          f.moveHitT = hitT;
          f.moveChainT = hitT + 0.12;
          f.queuedCombo = preQueued;
          sfx.playFeintSlash(1);
        }
      }
      break;
    }
    case ST.SPEAR_VAULT_STAB: {
      const target = (f.combatTarget && f.combatTarget.state !== ST.DEAD) ? f.combatTarget : opp;
      f.faceTarget(target, Math.min(1, dt * 16), true);
      if (f.stateT < f.moveLungeT && dist > 1.65) {
        f.vx = Math.sin(f.yaw) * 8.5; f.vz = Math.cos(f.yaw) * 8.5;
      } else {
        f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt);
      }
      if (!f.hitDone && f.stateT >= f.moveHitT) {
        f.hitDone = true;
        resolveMeleeStrike(f, target, 'SPEAR_VAULT_STAB');
      }
      if (f.stateT >= f.stateDur) f.setState(ST.IDLE);
      break;
    }
    case ST.FEINT_C1: {
      f.faceTarget(opp, Math.min(1, dt * 14));
      f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt);
      if (!f.hitDone && f.stateT >= f.moveHitT) {
        f.hitDone = true;
        resolveMeleeStrike(f, opp, 'C1');
      }
      if (f.queuedCombo && f.stateT >= f.moveChainT) {
        const m = f.startupMult();
        const hitT = 0.15 * m;
        f.setState(ST.FEINT_C2, 0.47 + hitT);
        f.moveHitT = hitT;
        f.moveLungeT = hitT + 0.01;
        f.moveChainT = hitT + 0.11;
        sfx.playFeintSlash(2);
      } else if (f.stateT >= f.stateDur) {
        f.setState(ST.IDLE);
      }
      break;
    }
    case ST.FEINT_C2: {
      f.faceTarget(opp, Math.min(1, dt * 14));
      if (f.stateT < f.moveLungeT && dist > 1.65) {
        f.vx = Math.sin(f.yaw) * 4.5; f.vz = Math.cos(f.yaw) * 4.5;
      } else { f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt); }
      if (!f.hitDone && f.stateT >= f.moveHitT) {
        f.hitDone = true;
        resolveMeleeStrike(f, opp, 'C2');
      }
      if (f.queuedCombo && f.stateT >= f.moveChainT) {
        const m = f.startupMult();
        const hitT = 0.22 * m;
        const hit2T = hitT + 0.11;
        // 绕背第3段：X字斩 (8x2) + 略微增加收刀后摇 (0.44s)!
        f.setState(ST.FEINT_C3, hit2T + 0.44);
        f.moveHitT = hitT;
        f.moveHit2T = hit2T;
        f.moveLungeT = hitT - 0.02;
        sfx.playFeintSlash(3);
      } else if (f.stateT >= f.stateDur) {
        f.setState(ST.IDLE);
      }
      break;
    }
    case ST.FEINT_C3: {
      f.faceTarget(opp, Math.min(1, dt * 12));
      if (f.stateT < f.moveLungeT && dist > 1.7) {
        f.vx = Math.sin(f.yaw) * 5.2; f.vz = Math.cos(f.yaw) * 5.2;
      } else { f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt); }
      if (!f.hitDone && f.stateT >= f.moveHitT) {
        f.hitDone = true;
        resolveMeleeStrike(f, opp, 'C3');
      }
      if (!f.hit2Done && f.moveHit2T > 0 && f.stateT >= f.moveHit2T) {
        f.hit2Done = true;
        sfx.playFeintSlash(3);
        resolveMeleeStrike(f, opp, 'C3_X2');
      }
      if (f.stateT >= f.stateDur) f.setState(ST.IDLE);
      break;
    }
    case ST.HEAVY_CHARGE: {
      f.faceTarget(opp, Math.min(1, dt * 8));
      f.vx *= Math.pow(0.04, dt); f.vz *= Math.pow(0.04, dt);
      f.chargeTime += dt;
      const th = f.qiThreshold();
      const { ratio: qiRatio, isFull } = f.getScaledQiDamage();
      // Swirling Qi particles sucked inward (intensifying up to full-charge node, then holding steady!)
      if (Math.random() < 0.72 + qiRatio * 0.25) {
        const a = rand(0, TAU), r = rand(1.3, 2.3 + qiRatio * 0.6);
        const col = isFull
          ? [1.0, 0.90, 0.42]
          : (f.chargeTime >= th ? (f.isPlayer ? [0.55, 0.98, 1.0] : [1.0, 0.72, 0.28]) : [1.0, 0.65, 0.25]);
        spawnParticles({
          x: f.x + Math.cos(a) * r, y: rand(0.3, 2.1), z: f.z + Math.sin(a) * r,
          count: 1, color: col, minSpd: 0.2, maxSpd: 0.6,
          gravity: 0, drag: 0.94, minSize: 0.14 + qiRatio * 0.08, maxSize: 0.24 + qiRatio * 0.1, minLife: 0.28, maxLife: 0.42,
          type: 0, attract: { x: f.x, y: 1.25, z: f.z, str: 16 + qiRatio * 6 }
        });
      }
      if (f.qiTierChimed < 1 && f.chargeTime >= th) {
        f.qiTierChimed = 1;
        sfx.playQiReady();
        addShockwave(f.x, 1.1, f.z, [0.55, 0.98, 1.0], 2.1, 0.3, 0.26, 0, 0, false);
        addDynLight(f.x, 1.3, f.z, [0.55, 0.96, 1.0], 6.0, 0.24);
      } else if (f.qiTierChimed < 2 && qiRatio >= 0.50) {
        f.qiTierChimed = 2;
        sfx.playQiReady();
        addShockwave(f.x, 1.15, f.z, [1.0, 0.84, 0.42], 2.5, 0.3, 0.28, 0, 0, false);
        addDynLight(f.x, 1.35, f.z, [1.0, 0.82, 0.35], 7.2, 0.26);
      } else if (f.qiTierChimed < 3 && isFull) {
        f.qiTierChimed = 3;
        sfx.playQiReady();
        if (f.isPlayer) addCamImpact({ shake: 0.16, zoom: 0.24, fov: 1.8, freq: 58 });
        addShockwave(f.x, 1.2, f.z, [1.0, 0.92, 0.48], 0.3, 3.4, 0.32, 0, 0, true);
        addDynLight(f.x, 1.4, f.z, [1.0, 0.88, 0.42], 9.0, 0.32);
      }
      // Infinite hold: stays in HEAVY_CHARGE indefinitely after reaching full-charge cap!
      break;
    }
    case ST.HEAVY_SLASH: {
      f.faceTarget(opp, f.stateT < f.moveHitT - 0.02 ? Math.min(1, dt * 10) : 0);
      if (f.stateT >= f.moveLungeT && f.stateT < f.moveHitT + 0.06 && dist > 1.75) {
        const lunge = Math.min(10.8, (dist - 1.65) * 6.8);
        f.vx = Math.sin(f.yaw) * lunge; f.vz = Math.cos(f.yaw) * lunge;
      } else {
        f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt);
      }
      if (!f.hitDone && f.stateT >= f.moveHitT) {
        f.hitDone = true;
        sfx.playWhoosh(360, 0.24, 0.32);
        resolveMeleeStrike(f, opp, 'HEAVY');
      }
      if (f.state === ST.HEAVY_SLASH && f.stateT >= f.stateDur) f.setState(ST.IDLE);
      break;
    }
    case ST.QI_CAST: {
      f.faceTarget(opp, f.stateT < f.moveHitT ? 1.0 : 0);
      f.vx *= Math.pow(0.03, dt); f.vz *= Math.pow(0.03, dt);
      if (!f.hitDone && f.stateT >= f.moveHitT) {
        f.hitDone = true;
        spawnSwordQi(f, opp);
      }
      if (f.stateT >= f.stateDur) f.setState(ST.IDLE);
      break;
    }
    case ST.SPEAR_PIERCE: {
      const sT = f.pierceStartT || 0.14;
      const eT = f.pierceDashEndT || (sT + 0.28);
      if (f.stateT < sT) {
        f.faceTarget(opp, Math.min(1, dt * 12));
        f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt);
        // Recompute pierce endpoint during windup so aim stays responsive
        const dirX = Math.sin(f.yaw), dirZ = Math.cos(f.yaw);
        const travel = f.pierceIsFull
          ? COMBAT.SPEAR_PIERCE_DIST_MAX
          : lerp(COMBAT.SPEAR_PIERCE_DIST_MIN, COMBAT.SPEAR_PIERCE_DIST_MID_MAX, f.pierceRatio);
        const safeEnd = clampToArena(f.x + dirX * travel, f.z + dirZ * travel, game.mapId, 0.55);
        f.pierceStart = { x: f.x, z: f.z };
        f.pierceEnd = { x: safeEnd.x, z: safeEnd.z };
      } else if (f.stateT <= eT) {
        const k = easeOutCubic(clamp((f.stateT - sT) / Math.max(0.01, eT - sT), 0, 1));
        f.x = lerp(f.pierceStart.x, f.pierceEnd.x, k);
        f.z = lerp(f.pierceStart.z, f.pierceEnd.z, k);
        f.vx = f.vz = 0;
        const col = f.pierceIsFull ? [1.0, 0.84, 0.34] : [1.0, 0.56, 0.24];
        if (Math.random() < 0.85) {
          spawnParticles({
            x: f.x, y: 1.1, z: f.z, count: 3, color: col,
            minSpd: 1, maxSpd: 4.5, gravity: 0, minSize: 0.14, maxSize: 0.28, type: 0
          });
        }
        if (Math.random() < 0.42) {
          spawnAfterimage(f, f.x, 0, f.z, f.yaw, col, 0.32);
        }
        const hitRad = f.pierceIsFull
          ? COMBAT.SPEAR_PIERCE_RADIUS_MAX
          : lerp(COMBAT.SPEAR_PIERCE_RADIUS_MIN, 2.05, f.pierceRatio);
        const candList = (f.isPlayer && !net.active) ? enemies : [opp];
        for (const cand of candList) {
          if (!cand || cand.state === ST.DEAD || cand.state === ST.EXEC_VICTIM) continue;
          if (f.pierceHitIds.has(cand)) continue;
          const d = Math.hypot(cand.x - f.x, cand.z - f.z);
          if (d <= hitRad) {
            f.pierceHitIds.add(cand);
            const wasParried = resolveSpearPierceHit(f, cand);
            if (wasParried) break;
          }
        }
      } else {
        f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt);
      }
      if (f.state === ST.SPEAR_PIERCE && f.stateT >= f.stateDur) f.setState(ST.IDLE);
      break;
    }
    case ST.PARRY: {
      f.faceTarget(opp, Math.min(1, dt * 10));
      f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt);
      if (f.stateT >= f.stateDur) f.setState(ST.IDLE);
      break;
    }
    case ST.PARRY_READY: {
      const target = (f.combatTarget && f.combatTarget.state !== ST.DEAD) ? f.combatTarget : opp;
      if (f.parryPassDur > 0 && f.parryPassStart && target && f.stateT <= f.parryPassDur) {
        // 惊魂枪招架成功：动态锁定敌方背后位置（防卡空气墙安全限位）
        const tfx = Math.sin(target.yaw), tfz = Math.cos(target.yaw);
        const safeB = clampToArena(target.x - tfx * 1.95, target.z - tfz * 1.95, game.mapId, 0.72);
        const bx = safeB.x, bz = safeB.z;
        f.parryPassEnd = { x: bx, z: bz };
        const k = easeOutCubic(clamp(f.stateT / f.parryPassDur, 0, 1));
        const sideX = -(bz - f.parryPassStart.z), sideZ = (bx - f.parryPassStart.x);
        const sl = Math.hypot(sideX, sideZ) || 1;
        const arc = Math.sin(k * PI) * 0.85;
        const pt = clampToArena(
          lerp(f.parryPassStart.x, bx, k) + (sideX / sl) * arc,
          lerp(f.parryPassStart.z, bz, k) + (sideZ / sl) * arc,
          game.mapId, 0.55
        );
        f.x = pt.x;
        f.z = pt.z;
        f.vx = f.vz = 0;
        f.faceTarget(target, 1.0, true);
      } else {
        f.faceTarget(target, Math.min(1, dt * 14), true);
        f.vx *= Math.pow(0.03, dt); f.vz *= Math.pow(0.03, dt);
      }
      if (f.stateT >= f.stateDur) f.setState(ST.IDLE);
      break;
    }
    case ST.THRUST_READY: {
      f.faceTarget(opp, Math.min(1, dt * 14));
      f.vx *= Math.pow(0.03, dt); f.vz *= Math.pow(0.03, dt);
      if (f.stateT >= f.stateDur) f.setState(ST.IDLE);
      break;
    }
    case ST.COUNTER: {
      f.faceTarget(opp, Math.min(1, dt * 14));
      if (f.stateT < f.moveLungeT && dist > 1.6) {
        f.vx = Math.sin(f.yaw) * Math.min(14, (dist - 1.4) * 8);
        f.vz = Math.cos(f.yaw) * Math.min(14, (dist - 1.4) * 8);
      } else {
        f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt);
      }
      if (!f.hitDone && f.stateT >= f.moveHitT) {
        f.hitDone = true;
        resolveMeleeStrike(f, opp, 'COUNTER');
      }
      if (f.stateT >= f.stateDur) f.setState(ST.IDLE);
      break;
    }
    case ST.THRUST: {
      const isSpear = f.weapon === WEAPON.SPEAR;
      const dashDur = Math.max(0.18, f.moveLungeT || (isSpear ? 0.42 : 0.24));
      if (f.stateT <= dashDur) {
        const k = easeOutCubic(f.stateT / dashDur);
        f.x = lerp(f.thrustStart.x, f.thrustEnd.x, k);
        f.z = lerp(f.thrustStart.z, f.thrustEnd.z, k);
        f.vx = f.vz = 0;
        f.faceTarget(f.combatTarget || opp, 1.0, true);
        spawnParticles({
          x: f.x, y: isSpear ? (1.1 + Math.sin(k * PI) * 4.2) : 1.15, z: f.z, count: 3,
          color: isSpear ? [1.0, 0.72, 0.32] : [0.65, 0.98, 1.0],
          minSpd: 1, maxSpd: 4, gravity: 0, minSize: 0.14, maxSize: 0.26, type: 0
        });
      } else {
        f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt);
      }
      if (!f.hitDone && f.stateT >= f.moveHitT) {
        f.hitDone = true;
        resolveMeleeStrike(f, f.combatTarget || opp, isSpear ? 'SPEAR_SLAM' : 'THRUST');
      }
      if (f.stateT >= f.stateDur) f.setState(ST.IDLE);
      break;
    }
    case ST.STAGGER:
    case ST.HITSTUN:
    case ST.BROKEN_KNEEL: {
      f.vx *= Math.pow(0.04, dt); f.vz *= Math.pow(0.04, dt);
      if (f.stateT >= f.stateDur) f.setState(ST.IDLE);
      break;
    }
    case ST.EXEC_ATK: {
      f.vx = f.vz = 0;
      const o = f.execOrigin;
      const vic = f.combatTarget || opp;
      if (f.stateT >= 0.36 && !f.execBeats[0]) {
        f.execBeats[0] = true;
        spawnAfterimage(f, f.x, 0, f.z, f.yaw, [1.0, 0.35, 0.22], 0.55);
        f.x = vic.x + o.nx * 1.95;
        f.z = vic.z + o.nz * 1.95;
        f.faceTarget(vic, 1.0, true);
        sfx.playExecutionBeat(1);
        game.hitStop = 0.08;
        addCamImpact({ shake: 0.54, zoom: -0.70, fov: -4.6, roll: 0.040, rollSign: 1, freq: 48 });
        addSlashRift(vic.x, 1.25, vic.z, f.yaw, 0.15, [1.0, 0.35, 0.22], 5.6, 0.65);
        addShockwave(vic.x, 1.2, vic.z, [1.0, 0.42, 0.22], 0.2, 4.5, 0.38, PI * 0.5, f.yaw, true);
        addDynLight(vic.x, 1.4, vic.z, [1.0, 0.3, 0.2], 10.0, 0.35);
        spawnParticles({ x: vic.x, y: 1.25, z: vic.z, count: 42, color: [1.0, 0.45, 0.24], minSpd: 4, maxSpd: 14, type: 1 });
        vic.takeDamage(COMBAT.DMG_EXECUTION[0], f, '破击·一闪', '#ff926b', 1.25);
      }
      if (f.stateT >= 0.80 && !f.execBeats[1]) {
        f.execBeats[1] = true;
        sfx.playExecutionBeat(2);
        game.hitStop = 0.08;
        addCamImpact({ shake: 0.62, zoom: -0.78, fov: -5.2, roll: 0.046, rollSign: -1, freq: 44 });
        addSlashRift(vic.x, 1.35, vic.z, f.yaw, -0.68, [1.0, 0.82, 0.42], 5.4, 0.62);
        addShockwave(vic.x, 1.2, vic.z, [1.0, 0.85, 0.4], 0.2, 4.8, 0.4, 0, 0, true);
        addDynLight(vic.x, 1.4, vic.z, [1.0, 0.78, 0.35], 10.0, 0.35);
        spawnParticles({ x: vic.x, y: 1.3, z: vic.z, count: 44, color: [1.0, 0.84, 0.42], minSpd: 5, maxSpd: 14, type: 1 });
        vic.takeDamage(COMBAT.DMG_EXECUTION[1], f, '破击·裂空', '#ffd26b', 1.32);
      }
      if (f.stateT >= 1.24 && !f.execBeats[2]) {
        f.execBeats[2] = true;
        sfx.playExecutionBeat(3);
        game.hitStop = 0.14;
        addCamImpact({ shake: 0.92, zoom: 1.05, fov: 6.4, roll: 0.062, kickY: -0.75, freq: 30 });
        game.timeScale = 0.38; game.timeScaleRestore = 0.32;
        addSlashRift(vic.x, 1.15, vic.z, f.yaw, 1.57, [1.0, 0.24, 0.18], 6.4, 0.75);
        addShockwave(vic.x, 0.25, vic.z, [1.0, 0.32, 0.2], 0.3, 7.6, 0.58, 0, 0, true);
        addShockwave(vic.x, 1.2, vic.z, [1.0, 0.92, 0.6], 0.25, 5.8, 0.46, PI * 0.5, f.yaw, true);
        addDynLight(vic.x, 1.5, vic.z, [1.0, 0.38, 0.2], 13.0, 0.55);
        spawnParticles({ x: vic.x, y: 1.2, z: vic.z, count: 72, color: [1.0, 0.42, 0.22], minSpd: 5, maxSpd: 17, type: 1 });
        spawnParticles({ x: vic.x, y: 0.9, z: vic.z, count: 26, color: [0.08, 0.06, 0.1], minSpd: 2, maxSpd: 7, minSize: 0.5, maxSize: 1.0, type: 2, gravity: 0.4 });
        const finalDmg = f.execLethal ? Math.max(COMBAT.DMG_EXECUTION[2], vic.hp) : COMBAT.DMG_EXECUTION[2];
        vic.takeDamage(finalDmg, f, f.execLethal ? '绝杀破击!!' : '破击终结!', '#ff624c', 1.55);
        if (f.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) tutorial.onEvent('exec_done');
      }
      if (f.stateT >= f.stateDur) {
        f.setState(ST.IDLE);
        if (vic.state !== ST.DEAD) {
          vic.stanceBroken = false;
          vic.brokenTimer = 0;
          vic.stance = COMBAT.MAX_STANCE;
          vic.vx = -Math.sin(f.yaw) * 7.5;
          vic.vz = -Math.cos(f.yaw) * 7.5;
          vic.setState(ST.HITSTUN, 0.42);
          addFloatingText(vic.x, 2.4, vic.z, '调息复定 · 5/5', '#ffe59c', 1.05);
        }
      }
      break;
    }
    case ST.EXEC_VICTIM: {
      f.vx = f.vz = 0;
      if (f.stateT >= f.stateDur) f.setState(ST.IDLE);
      break;
    }
    case ST.DEAD: {
      f.vx *= Math.pow(0.05, dt); f.vz *= Math.pow(0.05, dt);
      break;
    }
  }

  // Integrate velocity & strictly clamp inside active arena (Circle OR Square, never clips outside!)
  f.x += f.vx * dt;
  f.z += f.vz * dt;
  const clamped = clampToArena(f.x, f.z, game.mapId, 0.45);
  f.x = clamped.x;
  f.z = clamped.z;

  // Movement-based 流毒标 bleed (每移动 2.0m 流失 10 点气血，上限 50 伤，无僵直)
  const movedDist = Math.hypot(f.x - prevX, f.z - prevZ);
  if (f.poisonLeft > 0 && f.poisonTimer > 0 && f.state !== ST.DEAD && !f.isVoidPhased() && movedDist > 0.0001) {
    f.poisonDist += movedDist;
    while (f.poisonDist >= COMBAT.SKILL_POISON_STEP_DIST && f.poisonLeft > 0 && f.state !== ST.DEAD) {
      f.poisonDist -= COMBAT.SKILL_POISON_STEP_DIST;
      const tickDmg = Math.min(COMBAT.SKILL_POISON_TICK_DMG, f.poisonLeft);
      f.poisonLeft -= tickDmg;
      f.takeDamage(tickDmg, f.poisonAttacker, '流毒!', '#7df872', 0.98, { noInterrupt: true });
      if (!f.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) tutorial.onEvent('poison_tick');
      spawnParticles({ x: f.x, y: 1.05, z: f.z, count: 12, color: [0.46, 0.98, 0.50], minSpd: 1.5, maxSpd: 5, type: 0 });
      if (f.poisonLeft <= 0) { f.poisonTimer = 0; f.poisonDist = 0; }
    }
  }

  f.computePose(game.time);
  f.trail.update(dt);

  // 镜湖荷池：水面踩纹（移动踏水涟漪 + 跳跃落地水花波纹！）
  if (game.mapId === 'lotus') {
    const curJump = f.pose.jumpY || 0;
    if (curJump < 0.12 && movedDist > 0.005) {
      f.rippleDistAccum += movedDist;
      const stepNeed = (f.state === ST.DASH || f.state === ST.SPEAR_PIERCE) ? 0.55 : 0.82;
      if (f.rippleDistAccum >= stepNeed) {
        f.rippleDistAccum = 0;
        const big = (f.state === ST.DASH || f.state === ST.SPEAR_PIERCE);
        addWaterRipple(f.x, f.z, big ? 0.30 : 0.18, big ? 2.85 : 1.95, big ? 0.95 : 0.78, big ? 0.85 : 0.65);
      }
    }
    if (f.prevJumpY > 0.35 && curJump <= 0.10) {
      addWaterRipple(f.x, f.z, 0.35, 4.2, 1.15, 0.95);
      addWaterRipple(f.x, f.z, 0.18, 2.6, 0.85, 0.82);
    }
    f.prevJumpY = curJump;
  }

  // Update flowing cloth ribbons
  const backX = -Math.sin(f.yaw), backZ = -Math.cos(f.yaw);
  const sideX = Math.cos(f.yaw), sideZ = -Math.sin(f.yaw);
  f.clothA.update(f.x + backX * 0.18 + sideX * 0.14, f.pose.pelvisY + 0.56 + f.pose.jumpY, f.z + backZ * 0.18 + sideZ * 0.14, backX, backZ, dt, game.time);
  f.clothB.update(f.x + backX * 0.18 - sideX * 0.14, f.pose.pelvisY + 0.56 + f.pose.jumpY, f.z + backZ * 0.18 - sideZ * 0.14, backX, backZ, dt, game.time + 1.2);
}

function separateFighters(a, b) {
  const skip = (u) => (
    u.state === ST.FEINT_WRAP || u.state === ST.EXEC_ATK || u.state === ST.SPEAR_PIERCE ||
    (u.state === ST.PARRY_READY && u.parryPassDur > 0 && u.stateT <= u.parryPassDur)
  );
  if (skip(a) || skip(b)) return;
  const dx = b.x - a.x, dz = b.z - a.z;
  const d = Math.hypot(dx, dz) || 0.001;
  const minD = 1.28;
  if (d < minD) {
    const push = (minD - d) * 0.5;
    const nx = dx / d, nz = dz / d;
    const pa = clampToArena(a.x - nx * push, a.z - nz * push, game.mapId, 0.45);
    const pb = clampToArena(b.x + nx * push, b.z + nz * push, game.mapId, 0.45);
    a.x = pa.x; a.z = pa.z;
    b.x = pb.x; b.z = pb.z;
  }
}

function updateSwordQis(dt) {
  // Check Sword-Qi vs Sword-Qi mid-air clash!
  for (let i = 0; i < swordQis.length; i++) {
    for (let j = i + 1; j < swordQis.length; j++) {
      const a = swordQis[i], b = swordQis[j];
      if (a.owner === b.owner || a.deflected || b.deflected) continue;
      if (Math.hypot(a.x - b.x, a.z - b.z) < (a.hitRadius + b.hitRadius) * 0.68) {
        const mx = (a.x + b.x) * 0.5, mz = (a.z + b.z) * 0.5;
        sfx.playQiDeflect();
        addCamImpact({ shake: 0.52, zoom: 0.62, fov: 4.0, roll: 0.036, freq: 48 });
        addShockwave(mx, 1.2, mz, [1.0, 0.88, 0.55], 0.3, 5.2, 0.45, 0, 0, true);
        addDynLight(mx, 1.3, mz, [1.0, 0.85, 0.5], 9.0, 0.4);
        spawnParticles({ x: mx, y: 1.2, z: mz, count: 44, color: [1.0, 0.86, 0.48], minSpd: 4, maxSpd: 14, type: 1 });
        addCalligraphy('剑气相抵！', '双气爆裂', '#ffe08a', false);
        a.life = 0; b.life = 0;
      }
    }
  }

  for (let i = swordQis.length - 1; i >= 0; i--) {
    const q = swordQis[i];
    q.life -= dt;
    q.x += q.vx * dt;
    q.z += q.vz * dt;

    // Ground-skimming spark trail
    if (Math.random() < 0.85) {
      spawnParticles({
        x: q.x, y: 0.14, z: q.z, count: 2, color: q.color,
        vy: rand(1.5, 4.2), minSpd: 0.5, maxSpd: 3, minSize: 0.12, maxSize: 0.24, minLife: 0.2, maxLife: 0.4, type: 1
      });
    }

    if (!q.deflected) {
      const tList = q.targets || [q.target];
      for (const cand of tList) {
        if (!cand || cand.state === ST.DEAD || cand.state === ST.EXEC_VICTIM) continue;
        const dist = Math.hypot(cand.x - q.x, cand.z - q.z);
        if (dist >= q.hitRadius) continue;

        if (cand.isVoidPhased()) {
          if (!q.voidFlag) {
            q.voidFlag = true;
            addFloatingText(cand.x, 2.32, cand.z, '归墟虚化!', '#cfa2ff', 1.05);
            spawnParticles({ x: cand.x, y: 1.2, z: cand.z, count: 14, color: [0.76, 0.48, 1.0], minSpd: 2, maxSpd: 6, type: 0 });
            if (cand.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) tutorial.onEvent('void_immune');
          }
          continue;
        }
        if (cand.invuln > 0) {
          if (cand.state === ST.DASH && !q.dodgedFlag) {
            q.dodgedFlag = true;
            sfx.playWhoosh(1420, 0.16, 0.24);
            addFloatingText(cand.x, 2.25, cand.z, '滑步闪避!', '#9cf8ff', 1.05);
            spawnParticles({ x: cand.x, y: 1.2, z: cand.z, count: 14, color: [0.68, 0.98, 1.0], minSpd: 2, maxSpd: 6, type: 0 });
            if (cand.isPlayer && q.tier === 3 && typeof tutorial !== 'undefined' && tutorial.active) {
              tutorial.onEvent('dodge_full_qi');
            }
          }
          continue;
        }
        const def = cand, atk = q.owner;
        // 1. 剑气被招架格挡 -> 满蓄剑气穿透75%伤害(60 > 反击52/突刺56)，格挡者仍触发突刺! 发射者 -1 定力!
        if (def.isParrying()) {
          q.deflected = true;
          q.life = 0.22;
          const spd = Math.hypot(q.vx, q.vz);
          const ang = Math.atan2(q.vx, q.vz) + (Math.random() < 0.5 ? 1.15 : -1.15);
          q.vx = Math.sin(ang) * spd * 1.1;
          q.vz = Math.cos(ang) * spd * 1.1;
          q.yaw = ang;

          sfx.playQiDeflect();
          const isFullPen = (q.tier === 3);
          if (isFullPen) {
            const penDmg = Math.round(q.dmg * COMBAT.QI_FULL_PARRY_PENETRATION);
            sfx.playImpact(true, false);
            game.hitStop = 0.13;
            addCamImpact({ shake: 0.60, zoom: -0.72, fov: -4.6, roll: 0.044, freq: 48 });
            addShockwave(def.x, 1.2, def.z, [1.0, 0.78, 0.34], 0.28, 5.4, 0.44, PI * 0.5, def.yaw, true);
            addShockwave(def.x, 1.2, def.z, [0.58, 0.96, 1.0], 0.22, 4.0, 0.34, 0, 0, false);
            addDynLight(def.x, 1.3, def.z, [1.0, 0.76, 0.36], 10.0, 0.44);
            spawnParticles({ x: def.x, y: 1.25, z: def.z, count: 52, color: [1.0, 0.80, 0.38], minSpd: 4, maxSpd: 15, type: 1 });
            const followTxt = def.weapon === WEAPON.SPEAR ? '仍可腾空跃起砸向敌人！' : '仍可反手惊鸿突刺！';
            addCalligraphy('满蓄穿招！', `穿透75%伤害 · ${followTxt}`, '#ffcf6e', false);
            def.takeDamage(penDmg, atk, '满蓄穿招!', '#ffbe5c', 1.32);
            if (atk.skillId === 'qi_break' && def.state !== ST.DEAD) {
              atk.qiBreakWindow = COMBAT.SKILL_QIBREAK_WINDOW;
              atk.qiBreakTarget = def;
            }
          } else {
            game.hitStop = 0.11;
            addCamImpact({ shake: 0.48, zoom: -0.56, fov: -3.6, roll: 0.034, freq: 56 });
            addShockwave(def.x, 1.2, def.z, [0.58, 0.96, 1.0], 0.25, 4.8, 0.4, PI * 0.5, def.yaw, true);
            addDynLight(def.x, 1.3, def.z, [0.58, 0.96, 1.0], 9.0, 0.4);
            spawnParticles({ x: def.x, y: 1.25, z: def.z, count: 44, color: [0.65, 0.98, 1.0], minSpd: 4, maxSpd: 14, type: 1 });
            addCalligraphy('格挡剑气！', def.weapon === WEAPON.SPEAR ? '破气腾空 · 按键触发凌空跃砸！' : '破气借势 · 触发千里突刺！', '#8ef7ff', false);
          }

          const broke = atk.loseStance(1, '剑气被格挡');
          if (!broke && atk.state !== ST.DEAD) atk.setState(ST.STAGGER, 0.92);
          def.combatTarget = atk;
          if (def.state !== ST.DEAD) def.setState(ST.THRUST_READY, 1.15);
          if (def.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) {
            tutorial.onEvent('parry_qi', { weapon: def.weapon, full: isFullPen });
          }
          break;
        }

        // 2. 剑气命中虚招 -> 1.5倍破伤 + -1 定力!
        const hitFeint = def.isFeinting() || def.state === ST.FEINT;
        if (hitFeint) {
          const dmg = Math.round(q.dmg * COMBAT.HEAVY_VS_FEINT_MULT);
          sfx.playImpact(true, true);
          game.hitStop = 0.11;
          addCamImpact({
            shake: 0.58 + q.chargeRatio * 0.18,
            zoom: -(0.72 + q.chargeRatio * 0.24),
            fov: -(4.6 + q.chargeRatio * 1.5),
            roll: 0.042 + q.chargeRatio * 0.012,
            freq: 38
          });
          addShockwave(def.x, 1.2, def.z, [1.0, 0.48, 0.2], 0.3, 5.0 + q.chargeRatio * 1.4, 0.42, PI * 0.5, q.yaw, true);
          addDynLight(def.x, 1.3, def.z, [1.0, 0.5, 0.2], 9.0 + q.chargeRatio * 3.0, 0.4);
          spawnParticles({ x: def.x, y: 1.25, z: def.z, count: 40 + Math.round(q.chargeRatio * 18), color: [1.0, 0.58, 0.24], minSpd: 4, maxSpd: 13, type: 1 });
          addCalligraphy(q.tier === 3 ? '满蓄剑气破虚 · 1.5倍重创！' : '剑气破虚 · 1.5倍破伤！', '蓄劲克虚招', '#ff9d47', false);
          if (atk.isPlayer) matchStats.doubles++;
          def.takeDamage(dmg, atk, q.tier === 3 ? '满蓄破虚!' : '剑气破虚1.5×!', '#ff9d47', 1.32 + q.chargeRatio * 0.15);
          const broke = def.loseStance(1, '虚招被剑气击破');
          if (!broke && def.state !== ST.DEAD) def.setState(ST.HITSTUN, 0.48);
        } else {
          // 3. Raw scaled Sword-Qi hit
          sfx.playImpact(true, q.tier === 3);
          game.hitStop = 0.065 + q.chargeRatio * 0.04;
          addCamImpact({
            shake: 0.34 + q.chargeRatio * 0.22,
            zoom: -(0.42 + q.chargeRatio * 0.34),
            fov: -(2.6 + q.chargeRatio * 2.2),
            roll: 0.024 + q.chargeRatio * 0.018,
            freq: 44
          });
          addShockwave(def.x, 1.2, def.z, q.color, 0.2, 3.4 + q.chargeRatio * 1.6, 0.34, PI * 0.5, q.yaw, q.tier === 3);
          spawnParticles({ x: def.x, y: 1.25, z: def.z, count: 28 + Math.round(q.chargeRatio * 16), color: q.color, minSpd: 3, maxSpd: 10 + q.chargeRatio * 3, type: 1 });
          const qiLabel = q.tier === 3 ? '满蓄剑气!' : (q.tier === 2 ? '蓄力剑气' : '剑气');
          def.takeDamage(q.dmg, atk, qiLabel, q.tier === 3 ? '#ffdf6b' : '#ffd47d', 1.12 + q.chargeRatio * 0.22);
          if (def.state === ST.IDLE) def.setState(ST.HITSTUN, 0.36 + q.chargeRatio * 0.12);
        }
        if (atk.skillId === 'qi_break' && def.state !== ST.DEAD) {
          atk.qiBreakWindow = COMBAT.SKILL_QIBREAK_WINDOW;
          atk.qiBreakTarget = def;
        }
        if (atk.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) {
          tutorial.onEvent('sword_qi_hit', { full: q.tier === 3 });
        }
        q.life = 0;
        break;
      }
    }

    if (q.life <= 0 || Math.hypot(q.x, q.z) > 22) {
      swordQis.splice(i, 1);
    }
  }
}

function updatePoisonDarts(dt) {
  for (let i = poisonDarts.length - 1; i >= 0; i--) {
    const d = poisonDarts[i];
    d.life -= dt;
    d.x += d.vx * dt;
    d.z += d.vz * dt;
    if (Math.random() < 0.85) {
      spawnParticles({
        x: d.x, y: d.y, z: d.z, count: 1, color: [0.46, 0.98, 0.50],
        minSpd: 0.4, maxSpd: 2.0, gravity: -1.5, minSize: 0.09, maxSize: 0.18, minLife: 0.16, maxLife: 0.3, type: 0
      });
    }
    const tList = d.targets || [d.target];
    let hit = false;
    for (const cand of tList) {
      if (!cand || cand.state === ST.DEAD || cand.state === ST.EXEC_VICTIM) continue;
      if (Math.hypot(cand.x - d.x, cand.z - d.z) >= 1.15) continue;
      if (cand.isVoidPhased() || cand.invuln > 0) {
        addFloatingText(cand.x, 2.25, cand.z, cand.isVoidPhased() ? '归墟虚化!' : '闪避毒标!', '#b8f7d4', 0.96);
        continue;
      }
      if (cand.isParrying()) {
        sfx.playParryClang(false);
        addFloatingText(cand.x, 2.28, cand.z, '格挡毒标!', '#c9f8ff', 1.0);
        spawnParticles({ x: cand.x, y: 1.25, z: cand.z, count: 18, color: [0.7, 0.98, 0.88], minSpd: 3, maxSpd: 8, type: 1 });
        hit = true;
        break;
      }
      // Hit! Inflict movement-bleed poison (every 2.0m moved -> -10 HP, max 50!)
      sfx.playImpact(false, false);
      addCamImpact({ shake: 0.16, zoom: -0.20, fov: -1.4, roll: 0.014, freq: 62 });
      cand.poisonLeft = COMBAT.SKILL_POISON_MAX_DMG;
      cand.poisonDist = 0;
      cand.poisonTimer = COMBAT.SKILL_POISON_DURATION;
      cand.poisonAttacker = d.owner;
      addShockwave(cand.x, 1.25, cand.z, [0.46, 1.0, 0.52], 0.2, 2.6, 0.30, 0, 0, false);
      spawnParticles({ x: cand.x, y: 1.25, z: cand.z, count: 24, color: [0.46, 1.0, 0.52], minSpd: 2, maxSpd: 7, type: 0 });
      addFloatingText(cand.x, 2.35, cand.z, '中流毒标! (移动失血)', '#7df872', 1.12);
      if (d.owner && d.owner.isPlayer && typeof tutorial !== 'undefined' && tutorial.active) tutorial.onEvent('poison_hit');
      hit = true;
      break;
    }
    if (hit || d.life <= 0 || Math.hypot(d.x, d.z) > 22) {
      poisonDarts.splice(i, 1);
    }
  }
}

function updateEffects(dt) {
  // Particles
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      if (p.ambient) {
        p.x = rand(-15, 15); p.y = p.vy > 0 ? rand(0.3, 2.4) : rand(8, 13); p.z = rand(-15, 15);
        p.life = p.maxLife = rand(6, 11);
      } else {
        particles.splice(i, 1);
      }
      continue;
    }
    if (p.attract) {
      p.vx += (p.attract.x - p.x) * p.attract.str * dt;
      p.vy += (p.attract.y - p.y) * p.attract.str * dt;
      p.vz += (p.attract.z - p.z) * p.attract.str * dt;
    }
    p.vy += p.gravity * dt;
    const d = Math.pow(p.drag, dt * 60);
    p.vx *= d; p.vy *= d; p.vz *= d;
    if (p.ambient) {
      p.vx = Math.sin(game.time * 1.1 + p.z * 0.4) * 0.85;
      p.vz = Math.cos(game.time * 0.9 + p.x * 0.4) * 0.65;
    }
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    if (!p.ambient && p.y < 0.06 && p.vy < 0) {
      p.y = 0.06; p.vy *= -0.45; p.vx *= 0.72; p.vz *= 0.72;
    }
  }

  for (let i = shockwaves.length - 1; i >= 0; i--) {
    shockwaves[i].t += dt;
    if (shockwaves[i].t >= shockwaves[i].dur) shockwaves.splice(i, 1);
  }
  for (let i = waterRipples.length - 1; i >= 0; i--) {
    waterRipples[i].t += dt;
    if (waterRipples[i].t >= waterRipples[i].dur) waterRipples.splice(i, 1);
  }
  for (let i = afterimages.length - 1; i >= 0; i--) {
    afterimages[i].t += dt;
    if (afterimages[i].t >= afterimages[i].dur) afterimages.splice(i, 1);
  }
  for (let i = slashRifts.length - 1; i >= 0; i--) {
    slashRifts[i].t += dt;
    if (slashRifts[i].t >= slashRifts[i].dur) slashRifts.splice(i, 1);
  }
  for (let i = dynLights.length - 1; i >= 0; i--) {
    dynLights[i].t += dt;
    if (dynLights[i].t >= dynLights[i].dur) dynLights.splice(i, 1);
  }
  for (let i = clashFlares.length - 1; i >= 0; i--) {
    clashFlares[i].t += dt;
    if (clashFlares[i].t >= clashFlares[i].dur) clashFlares.splice(i, 1);
  }
  for (let i = floatingTexts.length - 1; i >= 0; i--) {
    floatingTexts[i].t += dt;
    floatingTexts[i].wy += dt * 0.85;
    if (floatingTexts[i].t >= floatingTexts[i].dur) floatingTexts.splice(i, 1);
  }
  for (let i = calligraphyBanners.length - 1; i >= 0; i--) {
    calligraphyBanners[i].t += dt;
    if (calligraphyBanners[i].t >= calligraphyBanners[i].dur) calligraphyBanners.splice(i, 1);
  }
}

