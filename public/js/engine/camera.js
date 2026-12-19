'use strict';

/**
 * 电影级动态过肩锁定视角 & 360° 动作自由视角 + 穿行延迟跟随展示 + 立体抖动与远近震荡打击感系统
 * 针对桌面端与手机端（MOBA 虚拟按键安全区、宽屏矮高比与触控惯性）分别做视角轨迹适配
 */

function isMobileCamera() {
  if (typeof mobileControls !== 'undefined' && mobileControls.enabled) return true;
  const w = (typeof window !== 'undefined' && window.innerWidth) || glCanvas.width || 1280;
  const h = (typeof window !== 'undefined' && window.innerHeight) || glCanvas.height || 720;
  return (h <= 520 && w / Math.max(1, h) >= 1.75);
}

function resetCameraRig(clearAll = true) {
  camState.lockYawInit = false;
  camState.anchorInit = false;
  camState.execBaseYaw = null;
  camState.execStartTimer = 1.65;
  camState.prevDuelYaw = null;
  camState.swapCushionTimer = 0;
  camState.swapOrbitDir = 1;
  camState.freeYawVel = 0;
  camState.freePitchVel = 0;
  camState.manualYawBias = 0;
  camState.manualYawBiasHold = 0;

  const sc = camState.showcase;
  sc.isActive = false;
  sc.activeKey = null;
  sc.style = '';
  sc.sideSign = 1;
  sc.sideOffset = 0;
  sc.extraDist = 0;
  sc.extraHeight = 0;
  sc.lookLiftY = 0;
  sc.pivotWeight = 0;
  sc.posRate = 8.5;
  sc.yawRate = 0.25;
  sc.fovBoost = 0;
  sc.lingerTimer = 0;
  sc.catchupTimer = 0;
  sc.catchupDur = 0.36;
  sc.orbitDir = 1;

  if (clearAll) {
    const j = camState.juice;
    j.trauma = 0;
    j.zoomOffset = 0; j.zoomVel = 0;
    j.fovOffset = 0; j.fovVel = 0;
    j.rollOffset = 0; j.rollVel = 0;
    j.kickX = 0; j.kickY = 0; j.kickZ = 0;
    j.kickVx = 0; j.kickVy = 0; j.kickVz = 0;
    j.lastLegacyShake = 0;
    game.camShake = 0;
  }
}

function syncLockYawFromCurrentView() {
  const vx = game.camTarget[0] - game.camPos[0];
  const vz = game.camTarget[2] - game.camPos[2];
  if (Math.hypot(vx, vz) > 0.08) {
    camState.lockYaw = Math.atan2(vx, vz);
    camState.lockYawInit = true;
    camState.manualYawBias = 0;
    camState.manualYawBiasHold = 0;
  }
}

/**
 * 触发立体镜头打击反馈：非线性多层抖动 + 阻尼弹簧远近震荡 + FOV 张力脉冲 + 微倾角 + 方向性冲击
 */
function addCamImpact(opts = {}) {
  if (!camState || !camState.juice) return;
  const j = camState.juice;
  const mobile = isMobileCamera();
  // 手机小屏近距手持观感：略微收敛横抖与倾角，保留干脆利落的远近震荡，防止头晕或遮挡招式提示
  const shakeScale = mobile ? 0.72 : 1.0;
  const zoomScale = mobile ? 0.84 : 1.0;
  const rollScale = mobile ? 0.65 : 1.0;

  const shake = (opts.shake || 0) * shakeScale;
  if (shake > 0) {
    j.trauma = clamp(Math.max(j.trauma, shake) + Math.min(j.trauma, shake) * 0.22, 0, 1.35);
    game.camShake = Math.max(game.camShake, shake * 0.8);
    j.lastLegacyShake = game.camShake;
  }
  if (opts.freq) {
    j.freq = lerp(j.freq, opts.freq, 0.65);
  }
  if (opts.zoom) {
    const z = clamp(opts.zoom * zoomScale, -1.35, 1.35);
    j.zoomOffset = clamp(j.zoomOffset + z * 0.30, -1.45, 1.55);
    j.zoomVel = clamp(j.zoomVel + z * 11.2, -22, 22);
  }
  if (opts.fov) {
    const fv = clamp(opts.fov * zoomScale, -8.5, 8.5);
    j.fovOffset = clamp(j.fovOffset + fv * 0.28, -9.0, 9.5);
    j.fovVel = clamp(j.fovVel + fv * 10.6, -135, 135);
  }
  if (opts.roll) {
    const sign = opts.rollSign || (Math.random() < 0.5 ? 1 : -1);
    const r = clamp(Math.abs(opts.roll) * rollScale, 0, 0.085) * sign;
    j.rollVel = clamp(j.rollVel + r * 14.5, -2.4, 2.4);
  }
  if (opts.kickX) j.kickVx = clamp(j.kickVx + opts.kickX * 9.5 * shakeScale, -14, 14);
  if (opts.kickY) j.kickVy = clamp(j.kickVy + opts.kickY * 11.0 * shakeScale, -16, 16);
  if (opts.kickZ) j.kickVz = clamp(j.kickVz + opts.kickZ * 9.5 * shakeScale, -14, 14);
}

function stepDampedSpring(pos, vel, stiffness, damping, dt) {
  const maxSub = 1 / 120;
  let rem = dt;
  let x = pos, v = vel;
  while (rem > 1e-6) {
    const h = rem > maxSub ? maxSub : rem;
    const acc = -stiffness * x - damping * v;
    v += acc * h;
    x += v * h;
    rem -= h;
  }
  if (Math.abs(x) < 1e-4 && Math.abs(v) < 1e-4) return [0, 0];
  return [x, v];
}

function stepCameraJuice(dt, freezeFrame) {
  const j = camState.juice;

  // 兼容直接写入 game.camShake 的旧路径
  if (game.camShake > j.lastLegacyShake + 0.015) {
    const mobile = isMobileCamera();
    const delta = game.camShake * (mobile ? 0.76 : 1.0);
    j.trauma = clamp(Math.max(j.trauma, delta * 1.12), 0, 1.35);
    const dir = delta >= 0.58 ? 1 : -1;
    const zAmp = clamp(delta * 1.15, 0.14, 0.92) * dir;
    j.zoomOffset = clamp(j.zoomOffset + zAmp * 0.25, -1.45, 1.55);
    j.zoomVel = clamp(j.zoomVel + zAmp * 9.5, -20, 20);
    j.fovVel = clamp(j.fovVel + zAmp * 52, -120, 120);
    const rSign = Math.random() < 0.5 ? 1 : -1;
    j.rollVel = clamp(j.rollVel + rSign * clamp(delta * 0.055, 0.008, 0.05) * 13.0, -2.2, 2.2);
  }

  if (game.camShake > 0.004) {
    game.camShake *= Math.pow(0.02, dt);
  } else {
    game.camShake = 0;
  }
  j.lastLegacyShake = game.camShake;

  // 顿帧 (hitStop) 期间保持高频蓄势微震，结束后瞬间释放全部弹性回弹
  const traumaDecayRate = freezeFrame ? 0.55 : (1.85 + j.trauma * 1.2);
  j.trauma = Math.max(0, j.trauma - dt * traumaDecayRate);
  j.phase += dt * j.freq * (freezeFrame ? 1.25 : 1.0);
  j.freq = lerp(j.freq, 46, Math.min(1, dt * 4.0));

  // 欠阻尼二阶弹簧：远近震荡 (zeta ≈ 0.30，干脆的 2 次弹性回弹) / FOV 震荡 / 倾角回正 / 方向冲击
  const springDt = freezeFrame ? dt * 0.42 : dt;
  [j.zoomOffset, j.zoomVel] = stepDampedSpring(j.zoomOffset, j.zoomVel, 240, 9.2, springDt);
  [j.fovOffset, j.fovVel] = stepDampedSpring(j.fovOffset, j.fovVel, 250, 9.8, springDt);
  [j.rollOffset, j.rollVel] = stepDampedSpring(j.rollOffset, j.rollVel, 215, 9.8, springDt);
  [j.kickX, j.kickVx] = stepDampedSpring(j.kickX, j.kickVx, 260, 14.5, springDt);
  [j.kickY, j.kickVy] = stepDampedSpring(j.kickY, j.kickVy, 260, 13.5, springDt);
  [j.kickZ, j.kickVz] = stepDampedSpring(j.kickZ, j.kickVz, 260, 14.5, springDt);

  j.zoomOffset = clamp(j.zoomOffset, -1.65, 1.85);
  j.fovOffset = clamp(j.fovOffset, -10.0, 11.0);
  j.rollOffset = clamp(j.rollOffset, -0.095, 0.095);
}

/**
 * 识别当前是否存在会与敌人交换方位或高速穿行的招式（自动区分桌面端与手机端运动轨迹参数）
 */
function detectPassThroughMove(me, op, mobile) {
  const pair = [
    { f: me, other: op, tag: 'me', isMe: true },
    { f: op, other: me, tag: 'op', isMe: false }
  ];
  for (const item of pair) {
    const f = item.f;
    if (!f || f.state === ST.DEAD) continue;
    const isSpear = f.weapon === WEAPON.SPEAR;
    const jumpY = (f.pose && f.pose.jumpY) || 0;

    // 1. 惊魂枪破招架 · 凌空翻身越顶 + 落地翻身重刺（手机端略抬俯角、收敛侧摆、紧凑回镜）
    if (
      (f.state === ST.FEINT_WRAP && f.wrapStyle === 'vault') ||
      (f.state === ST.SPEAR_VAULT_STAB && f.stateT < (f.moveHitT || 0.16) + (mobile ? 0.10 : 0.13))
    ) {
      return {
        key: `vault:${item.tag}`,
        style: 'spear_vault',
        sideOffset: mobile ? 0.42 : 0.56,
        extraDist: mobile ? 1.25 : 1.45,
        extraHeight: (mobile ? 0.92 : 0.52) + jumpY * (mobile ? 0.28 : 0.24),
        lookLiftY: jumpY * (mobile ? 0.42 : 0.48),
        pivotWeight: mobile ? 0.46 : 0.50,
        posRate: mobile ? 4.4 : 3.2,
        yawRate: 0.18,
        fovBoost: f.state === ST.FEINT_WRAP ? (mobile ? 3.2 : 4.2) : 1.2,
        lingerDur: mobile ? 0.07 : 0.12,
        catchupDur: mobile ? 0.30 : 0.38
      };
    }

    // 2. 流云剑破招架 · 鬼步绕背 + 第一刀撩剑起手
    if (
      (f.state === ST.FEINT_WRAP && f.wrapStyle !== 'vault') ||
      (f.state === ST.FEINT_C1 && f.stateT < (f.moveHitT || 0.11) + (mobile ? 0.06 : 0.08))
    ) {
      return {
        key: `wrap:${item.tag}`,
        style: 'sword_wrap',
        sideOffset: mobile ? 0.30 : 0.42,
        extraDist: mobile ? 0.90 : 1.08,
        extraHeight: mobile ? 0.62 : 0.34,
        lookLiftY: mobile ? 0.04 : 0.10,
        pivotWeight: mobile ? 0.44 : 0.48,
        posRate: mobile ? 4.6 : 3.3,
        yawRate: 0.15,
        fovBoost: f.state === ST.FEINT_WRAP ? (mobile ? 3.6 : 5.0) : 1.4,
        lingerDur: mobile ? 0.06 : 0.10,
        catchupDur: mobile ? 0.28 : 0.36
      };
    }

    // 3. 惊魂枪招架成功 · 穿身卸力绕至敌后
    const spearParryPassing = (
      f.state === ST.PARRY_READY &&
      isSpear &&
      (f.parryPassDur > 0 ? f.stateT <= f.parryPassDur + 0.04 : f.stateT <= 0.26)
    );
    if (spearParryPassing) {
      return {
        key: `parry_pass:${item.tag}`,
        style: 'spear_parry_pass',
        sideOffset: mobile ? 0.28 : 0.38,
        extraDist: mobile ? 0.90 : 1.05,
        extraHeight: mobile ? 0.60 : 0.32,
        lookLiftY: mobile ? 0.04 : 0.08,
        pivotWeight: mobile ? 0.44 : 0.48,
        posRate: mobile ? 4.5 : 3.1,
        yawRate: 0.14,
        fovBoost: mobile ? 2.4 : 3.2,
        lingerDur: mobile ? 0.08 : 0.14,
        catchupDur: mobile ? 0.28 : 0.36
      };
    }

    // 4. 惊魂枪 · 蓄力贯穿 / 滑步瞬发满蓄贯穿（手机端收紧延迟距离防止小屏角色缩太远）
    if (f.state === ST.SPEAR_PIERCE) {
      const sT = f.pierceStartT || 0.12;
      const eT = f.pierceDashEndT || (sT + 0.28);
      if (f.stateT >= sT && f.stateT <= eT + 0.03) {
        return {
          key: `pierce:${item.tag}`,
          style: 'spear_pierce',
          sideOffset: mobile ? 0.26 : 0.35,
          extraDist: f.pierceIsFull ? (mobile ? 1.15 : 1.40) : (mobile ? 0.92 : 1.10),
          extraHeight: mobile ? 0.65 : 0.32,
          lookLiftY: mobile ? 0.04 : 0.08,
          pivotWeight: item.isMe ? (mobile ? 0.34 : 0.38) : 0.46,
          posRate: mobile ? 3.5 : 2.3, // 手机端保持清晰延迟感的同时不让角色跑出舒适视野
          yawRate: 0.10,
          fovBoost: f.pierceIsFull ? (mobile ? 5.2 : 7.0) : (mobile ? 3.6 : 4.6),
          lingerDur: mobile ? 0.08 : 0.14,
          catchupDur: mobile ? 0.32 : 0.40
        };
      }
    }

    // 5. 惊魂枪格挡剑气 · 惊魂坠月砸（高空 4.4m 腾跃仰视展示，手机端兼顾矮宽屏不顶血条）
    if (f.state === ST.THRUST && isSpear && f.stateT <= (f.moveHitT || 0.42) + 0.06) {
      return {
        key: `spear_slam:${item.tag}`,
        style: 'spear_slam',
        sideOffset: mobile ? 0.26 : 0.36,
        extraDist: mobile ? 1.35 : 1.32,
        extraHeight: (mobile ? 0.85 : 0.45) + jumpY * (mobile ? 0.32 : 0.28),
        lookLiftY: jumpY * (mobile ? 0.44 : 0.50),
        pivotWeight: 0.46,
        posRate: mobile ? 4.8 : 3.6,
        yawRate: 0.32,
        fovBoost: mobile ? 4.2 : 5.2,
        lingerDur: mobile ? 0.06 : 0.10,
        catchupDur: mobile ? 0.26 : 0.34
      };
    }

    // 6. 流云剑惊鸿突刺 / E 秘技破气斩闪击追身
    if (
      (f.state === ST.THRUST && !isSpear && f.stateT <= (f.moveLungeT || 0.24) + 0.04) ||
      (f.state === ST.SKILL_CAST && f.skillKind === 'qi_break' && f.stateT <= (f.moveLungeT || 0.16) + 0.05)
    ) {
      return {
        key: `thrust:${item.tag}:${f.state}`,
        style: 'dash_thrust',
        sideOffset: mobile ? 0.14 : 0.20,
        extraDist: mobile ? 0.55 : 0.68,
        extraHeight: mobile ? 0.40 : 0.18,
        lookLiftY: 0.04,
        pivotWeight: 0.34,
        posRate: mobile ? 5.0 : 3.8,
        yawRate: 0.45,
        fovBoost: mobile ? 4.2 : 5.6,
        lingerDur: mobile ? 0.05 : 0.08,
        catchupDur: mobile ? 0.24 : 0.30
      };
    }
  }
  return null;
}

function updateCamera(dt) {
  const aspect = glCanvas.width / Math.max(1, glCanvas.height);
  const mobile = isMobileCamera();
  const isPortrait = aspect < 1.05;

  let targetPos, targetLook, targetFov = mobile ? 54 : 50;
  let isDeathOverhead = false;
  let customPosRate = null;
  let customLookRate = null;

  camState.currentZoom = lerp(camState.currentZoom, camState.zoomDist, Math.min(1, dt * 11));
  const zoomScale = camState.currentZoom / 6.2;
  const localMe = getMe();
  const meDead = (localMe && localMe.state === ST.DEAD);
  const freezeFrame = (game.hitStop > 0);

  stepCameraJuice(dt, freezeFrame);

  // 触屏自由视角惯性滑行（松手后丝滑减速停止，彻底消除手机触控生硬顿挫感）
  if (!camState.targetLocked && game.mode === 'playing' && !meDead) {
    if (Math.abs(camState.freeYawVel) > 0.002 || Math.abs(camState.freePitchVel) > 0.002) {
      camState.freeYaw = normAngle(camState.freeYaw + camState.freeYawVel * dt);
      camState.freePitch = clamp(camState.freePitch + camState.freePitchVel * dt, -0.16, 0.94);
      const decay = Math.exp(-9.2 * dt);
      camState.freeYawVel *= decay;
      camState.freePitchVel *= decay;
    } else {
      camState.freeYawVel = 0;
      camState.freePitchVel = 0;
    }
  } else {
    camState.freeYawVel = 0;
    camState.freePitchVel = 0;
  }

  // 锁定模式下手机滑屏微调偏移：松手停留片刻后平滑归零
  if (camState.manualYawBiasHold > 0) {
    camState.manualYawBiasHold = Math.max(0, camState.manualYawBiasHold - dt);
  } else if (Math.abs(camState.manualYawBias) > 0.002) {
    camState.manualYawBias *= Math.exp(-5.5 * dt);
  } else {
    camState.manualYawBias = 0;
  }

  if (game.mode === 'title') {
    camState.deathAnchor = null;
    camState.execBaseYaw = null;
    camState.lockYawInit = false;
    camState.anchorInit = false;
    const a = game.time * 0.18;
    targetPos = [Math.sin(a) * 10.5, 3.6 + Math.sin(a * 0.7) * 0.4, Math.cos(a) * 10.5];
    targetLook = [0, 1.35, 0];
    targetFov = 46;
  } else if (meDead || (game.mode === 'ended' && game.camExecTimer <= 0)) {
    // 死亡/结算：立刻取消任何环绕并锁定固定水平朝向，平滑拉高至稳定俯瞰视角（绝不打转）
    isDeathOverhead = true;
    camState.execBaseYaw = null;
    if (meDead) game.camExecTimer = 0;
    if (!camState.deathAnchor) {
      const op = getOpp();
      const fx = meDead ? localMe.x : lerp(localMe.x, op.x, 0.5);
      const fz = meDead ? localMe.z : lerp(localMe.z, op.z, 0.5);
      let dx = game.camPos[0] - fx;
      let dz = game.camPos[2] - fz;
      const dLen = Math.hypot(dx, dz);
      if (dLen > 0.25) {
        dx /= dLen;
        dz /= dLen;
      } else {
        const yw = localMe ? localMe.yaw : 0;
        dx = -Math.sin(yw);
        dz = -Math.cos(yw);
      }
      camState.deathAnchor = { x: fx, z: fz, dirX: dx, dirZ: dz };
    }
    const anc = camState.deathAnchor;
    targetPos = [
      anc.x + anc.dirX * 6.2,
      12.8,
      anc.z + anc.dirZ * 6.2
    ];
    targetLook = [anc.x, 0.65, anc.z];
    targetFov = 48;
  } else if (game.camExecTimer > 0 && game.execActor && game.execTarget) {
    // 破击处决镜头：从当前相机相对受击者的真实方位角无缝启程（修复开场跳切与一闪穿身 180° 猛甩！）
    const e = game.execTarget;
    const a = game.execActor;
    if (camState.execBaseYaw === null) {
      const dx0 = game.camPos[0] - e.x;
      const dz0 = game.camPos[2] - e.z;
      camState.execBaseYaw = Math.hypot(dx0, dz0) > 0.25
        ? Math.atan2(dx0, dz0)
        : normAngle(a.yaw + PI + 0.35);
      camState.execStartTimer = Math.max(1.5, game.camExecTimer);
    }
    game.camExecTimer -= dt;
    const t = 1.0 - clamp(game.camExecTimer / Math.max(0.1, camState.execStartTimer), 0, 1);
    const sweep = t < 0.22
      ? smoothstep(t / 0.22) * 0.85
      : (t < 0.44
        ? 0.85 + (t - 0.22) * 0.55
        : 0.971 + smoothstep((t - 0.44) / 0.56) * 1.45);
    const baseAng = camState.execBaseYaw + sweep;
    const mobExecDist = mobile ? 0.65 : 0;
    const dist = (t < 0.22
      ? lerp(4.75, 4.15, smoothstep(t / 0.22))
      : (t < 0.52
        ? lerp(4.15, 5.15, smoothstep((t - 0.22) / 0.30))
        : lerp(5.15, 4.55, smoothstep((t - 0.52) / 0.48)))) + mobExecDist;
    const elev = (mobile ? 2.25 : 1.85) + Math.sin(t * PI) * 0.95;
    targetPos = [e.x + Math.sin(baseAng) * dist, elev, e.z + Math.cos(baseAng) * dist];
    const cr = Math.hypot(targetPos[0], targetPos[2]);
    if (cr > 21.0) { targetPos[0] *= 21.0 / cr; targetPos[2] *= 21.0 / cr; }
    targetLook = [
      lerp(e.x, a.x, 0.25),
      (mobile ? 1.10 : 1.22) + ((a.pose && a.pose.jumpY) || 0) * 0.24,
      lerp(e.z, a.z, 0.25)
    ];
    targetFov = (t < 0.22 ? 41 : (t < 0.50 ? 45 : 42)) + (mobile ? 4 : 0);
    customPosRate = 6.2;
    customLookRate = 9.0;

    // 处决结束瞬间衔接当前相机方位角并快速回镜
    if (game.camExecTimer <= 0) {
      camState.execBaseYaw = null;
      syncLockYawFromCurrentView();
      camState.showcase.catchupTimer = mobile ? 0.28 : 0.34;
      camState.showcase.catchupDur = mobile ? 0.28 : 0.34;
    }
  } else if (!camState.targetLocked) {
    // 自由 360° 动作视角（手机端抬升俯角并优化宽屏视野，穿行后迅速回稳）
    camState.execBaseYaw = null;
    const me = getMe();
    const fy = camState.freeYaw;
    const fp = clamp(camState.freePitch + (mobile ? 0.08 : 0), -0.16, 0.98);
    const cfx = Math.sin(fy), cfz = Math.cos(fy);
    const crx = -cfz, crz = cfx;
    const jumpY = (me.pose && me.pose.jumpY) || 0;

    const isPassMove = (
      me.state === ST.FEINT_WRAP ||
      (me.state === ST.SPEAR_PIERCE && me.stateT >= (me.pierceStartT || 0.12) && me.stateT <= (me.pierceDashEndT || 0.42)) ||
      (me.state === ST.PARRY_READY && me.weapon === WEAPON.SPEAR && me.stateT <= 0.24)
    );
    const portraitExtra = isPortrait ? clamp((1.05 - aspect) * 4.2, 0, 2.0) : 0;
    const extraFreeDist = (isPassMove ? (mobile ? 0.72 : 0.92) : (me.state === ST.THRUST ? 0.58 : 0)) + (mobile ? 0.55 : 0) + portraitExtra;
    const effZoom = camState.currentZoom + extraFreeDist;
    const horiz = Math.cos(fp) * effZoom;
    const camY = Math.max(0.65, me.y + (mobile ? 1.85 : 1.55) + jumpY * 0.30 + Math.sin(fp) * effZoom);
    const sideOff = (mobile ? 0.24 : 0.55) * zoomScale;

    targetPos = [
      me.x - cfx * horiz + crx * sideOff,
      camY,
      me.z - cfz * horiz + crz * sideOff
    ];
    const cr = Math.hypot(targetPos[0], targetPos[2]);
    if (cr > 21.0) { targetPos[0] *= 21.0 / cr; targetPos[2] *= 21.0 / cr; }

    targetLook = [
      me.x + cfx * 4.2,
      Math.max(0.45, me.y + (mobile ? 1.28 : 1.45) + jumpY * 0.45 - Math.sin(fp) * 1.45),
      me.z + cfz * 4.2
    ];
    const baseFreeFov = mobile ? (isPortrait ? 60 : 56) : 52;
    if (me.state === ST.HEAVY_CHARGE || (me.state === ST.SPEAR_PIERCE && me.stateT < (me.pierceStartT || 0.12))) {
      targetFov = baseFreeFov - 5;
    } else if (me.state === ST.SPEAR_PIERCE) {
      targetFov = baseFreeFov + (me.pierceIsFull ? 6 : 4);
    } else if (me.state === ST.THRUST || me.state === ST.FEINT_WRAP || (me.state === ST.FEINT && me.isDashFeint)) {
      targetFov = baseFreeFov + 5;
    } else {
      targetFov = baseFreeFov;
    }
    customPosRate = isPassMove ? (mobile ? 6.2 : 4.8) : (me.state === ST.THRUST ? 8.5 : 17.5);
    customLookRate = isPassMove ? 11.0 : 17.5;
  } else {
    // 过肩锁定视角：极坐标连续环绕 + 穿行延迟跟随展示 + 动作结束快速顺滑回镜
    camState.execBaseYaw = null;
    const me = getMe(), op = getOpp();
    const dx = op.x - me.x, dz = op.z - me.z;
    const dist = Math.hypot(dx, dz);
    const duelYaw = dist > 0.16 ? Math.atan2(dx, dz) : (camState.lockYawInit ? camState.lockYaw : me.yaw);

    if (!camState.lockYawInit) {
      camState.lockYaw = duelYaw;
      camState.lockYawInit = true;
      camState.prevDuelYaw = duelYaw;
    }
    if (!camState.anchorInit) {
      camState.anchorX = me.x;
      camState.anchorZ = me.z;
      camState.anchorInit = true;
    }

    const sc = camState.showcase;
    const detected = detectPassThroughMove(me, op, mobile);
    const playerMoving = (Math.abs(me.moveInput.f) + Math.abs(me.moveInput.r)) > 0.18 ||
      (typeof mobileControls !== 'undefined' && mobileControls.enabled && Math.hypot(mobileControls.joyF, mobileControls.joyR) > 0.18);

    // 1. 穿行动作状态机推进
    if (detected) {
      if (!sc.isActive || sc.activeKey !== detected.key) {
        sc.isActive = true;
        sc.activeKey = detected.key;
        sc.style = detected.style;
        // 锁定触发瞬间镜头朝向并保持在同侧（严格遵守 180° 轴线法则）
        sc.holdYaw = normAngle(camState.lockYaw + camState.manualYawBias);
        camState.manualYawBias = 0;
        camState.manualYawBiasHold = 0;
        sc.sideSign = 1;
        sc.orbitDir = 1;
        sc.catchupTimer = 0;
        sc.catchupDur = detected.catchupDur || (mobile ? 0.30 : 0.38);
      }
      sc.sideOffset = lerp(sc.sideOffset, detected.sideOffset, Math.min(1, dt * 10));
      sc.extraDist = lerp(sc.extraDist, detected.extraDist, Math.min(1, dt * 9));
      sc.extraHeight = lerp(sc.extraHeight, detected.extraHeight, Math.min(1, dt * 10));
      sc.lookLiftY = lerp(sc.lookLiftY, detected.lookLiftY, Math.min(1, dt * 12));
      sc.pivotWeight = lerp(sc.pivotWeight, detected.pivotWeight, Math.min(1, dt * 10));
      sc.posRate = detected.posRate;
      sc.yawRate = detected.yawRate;
      sc.fovBoost = lerp(sc.fovBoost, detected.fovBoost, Math.min(1, dt * 10));
      sc.lingerTimer = detected.lingerDur;

      // 穿行期间仅柔和移向最佳侧翼展示角，绝不跟随翻转后的 duelYaw
      const showcaseYaw = normAngle(sc.holdYaw + sc.sideSign * sc.sideOffset);
      const sd = normAngle(showcaseYaw - camState.lockYaw);
      camState.lockYaw = normAngle(camState.lockYaw + sd * (1 - Math.exp(-(mobile ? 5.2 : 4.2) * dt)));
    } else if (sc.lingerTimer > 0) {
      // 2. 动作结束瞬间极短定格：一旦玩家推摇杆/WASD 立刻加倍衰减并迅速切入回镜
      sc.isActive = false;
      const drainMult = playerMoving ? 2.4 : 1.0;
      sc.lingerTimer = Math.max(0, sc.lingerTimer - dt * drainMult);
      sc.lookLiftY = lerp(sc.lookLiftY, 0, Math.min(1, dt * 9));
      sc.fovBoost = lerp(sc.fovBoost, 0, Math.min(1, dt * 9));
      sc.posRate = lerp(sc.posRate, mobile ? 9.5 : 7.5, Math.min(1, dt * 9));

      // 定格尾段已开始预启动外弧回转，避免“卡一下再转”的滞涩感
      let diff = normAngle(duelYaw - camState.lockYaw);
      if (sc.orbitDir > 0 && diff < -2.15) diff += TAU;
      else if (sc.orbitDir < 0 && diff > 2.15) diff -= TAU;
      const preTurn = mobile ? 2.6 : 1.8;
      camState.lockYaw = normAngle(camState.lockYaw + diff * (1 - Math.exp(-preTurn * dt)));

      if (sc.lingerTimer <= 0) {
        sc.activeKey = null;
        sc.catchupTimer = sc.catchupDur;
        const curDiff = normAngle(duelYaw - camState.lockYaw);
        sc.orbitDir = Math.abs(curDiff) > 2.25 ? 1 : (curDiff >= 0 ? 1 : -1);
      }
    } else if (sc.catchupTimer > 0) {
      // 3. 动作结束快速外弧回镜：高响应 easeOutCubic 迅速归位至新背身（约 0.25~0.36s 完成全弧回镜）
      sc.isActive = false;
      sc.catchupTimer = Math.max(0, sc.catchupTimer - dt);
      const prog = 1.0 - sc.catchupTimer / Math.max(0.01, sc.catchupDur);
      const easeP = easeOutCubic(prog);

      const decayK = Math.min(1, dt * (mobile ? 12.5 : 10.5));
      sc.sideOffset = lerp(sc.sideOffset, 0, decayK);
      sc.extraDist = lerp(sc.extraDist, 0, decayK);
      sc.extraHeight = lerp(sc.extraHeight, 0, decayK);
      sc.lookLiftY = lerp(sc.lookLiftY, 0, Math.min(1, dt * 12));
      sc.pivotWeight = lerp(sc.pivotWeight, 0, decayK);
      sc.fovBoost = lerp(sc.fovBoost, 0, decayK);
      sc.posRate = lerp(mobile ? 11.5 : 9.8, mobile ? 15.5 : 13.8, easeP);

      let diff = normAngle(duelYaw - camState.lockYaw);
      if (sc.orbitDir > 0 && diff < -2.15) diff += TAU;
      else if (sc.orbitDir < 0 && diff > 2.15) diff -= TAU;
      const yawFollow = mobile ? lerp(8.0, 15.8, easeP) : lerp(6.2, 13.8, easeP);
      let step = diff * (1 - Math.exp(-yawFollow * dt));
      const maxStep = (mobile ? 12.4 : 10.4) * dt;
      step = clamp(step, -maxStep, maxStep);
      camState.lockYaw = normAngle(camState.lockYaw + step);
    } else {
      // 4. 常规锁定追踪 + 近身擦肩/滑步错位轻量缓冲
      sc.isActive = false;
      sc.activeKey = null;
      const decayK = Math.min(1, dt * 11);
      sc.sideOffset = lerp(sc.sideOffset, 0, decayK);
      sc.extraDist = lerp(sc.extraDist, 0, decayK);
      sc.extraHeight = lerp(sc.extraHeight, 0, decayK);
      sc.lookLiftY = lerp(sc.lookLiftY, 0, decayK);
      sc.pivotWeight = lerp(sc.pivotWeight, 0, decayK);
      sc.fovBoost = lerp(sc.fovBoost, 0, decayK);
      sc.posRate = mobile ? 11.2 : 9.6;

      const frameJump = camState.prevDuelYaw !== null ? Math.abs(normAngle(duelYaw - camState.prevDuelYaw)) : 0;
      const errAbs = Math.abs(normAngle(duelYaw - camState.lockYaw));
      const anyoneDashing = (me.state === ST.DASH || op.state === ST.DASH);
      if (frameJump > 0.45 || (errAbs > 1.45 && (dist < 2.8 || anyoneDashing))) {
        if (camState.swapCushionTimer <= 0.04) {
          const rawErr = normAngle(duelYaw - camState.lockYaw);
          camState.swapOrbitDir = Math.abs(rawErr) > 2.25 ? 1 : (rawErr >= 0 ? 1 : -1);
        }
        camState.swapCushionTimer = Math.max(camState.swapCushionTimer, mobile ? 0.24 : 0.30);
      }
      if (camState.swapCushionTimer > 0) {
        camState.swapCushionTimer = Math.max(0, camState.swapCushionTimer - dt);
      }

      let diff = normAngle(duelYaw - camState.lockYaw);
      if (camState.swapCushionTimer > 0) {
        if (camState.swapOrbitDir > 0 && diff < -2.15) diff += TAU;
        else if (camState.swapOrbitDir < 0 && diff > 2.15) diff -= TAU;
      }

      const closeDamp = clamp((dist - 0.50) / 1.65, 0.28, 1.0);
      const cushionDamp = camState.swapCushionTimer > 0 ? 0.68 : 1.0;
      const baseYawFollow = mobile ? 11.5 : 10.2;
      const yawFollow = baseYawFollow * closeDamp * cushionDamp;
      let step = diff * (1 - Math.exp(-yawFollow * dt));
      const maxRate = camState.swapCushionTimer > 0 ? (mobile ? 8.2 : 7.0) : (mobile ? 10.8 : 9.6);
      step = clamp(step, -maxRate * dt, maxRate * dt);
      camState.lockYaw = normAngle(camState.lockYaw + step);
    }

    camState.prevDuelYaw = duelYaw;

    // 锚点平滑跟随：穿行时滞后居中展示，回镜与常规战斗迅速紧跟
    const midX = lerp(me.x, op.x, 0.5);
    const midZ = lerp(me.z, op.z, 0.5);
    const wantAnchorX = lerp(me.x, midX, sc.pivotWeight);
    const wantAnchorZ = lerp(me.z, midZ, sc.pivotWeight);
    const anchorRate = sc.isActive
      ? sc.posRate * 1.15
      : (sc.catchupTimer > 0 ? (mobile ? 16.0 : 14.2) : (mobile ? 13.5 : 11.5));
    const anchorSm = 1 - Math.exp(-anchorRate * dt);
    camState.anchorX = lerp(camState.anchorX, wantAnchorX, anchorSm);
    camState.anchorZ = lerp(camState.anchorZ, wantAnchorZ, anchorSm);

    // 蓄力蓄势阶段轻微推近压迫感
    const isChargingCoil = (
      me.state === ST.HEAVY_CHARGE ||
      (me.state === ST.SPEAR_PIERCE && me.stateT < (me.pierceStartT || 0.12))
    );
    const coilDist = isChargingCoil ? (mobile ? -0.32 : -0.45) : 0;

    const effDist = clamp(dist, 1.2, 13.5);
    const viewYaw = normAngle(camState.lockYaw + (sc.isActive ? 0 : camState.manualYawBias));
    const fx = Math.sin(viewYaw), fz = Math.cos(viewYaw);
    const rx = -fz, rz = fx; // WebGL 右手系屏幕右向轴

    // 手机端适配：略增基础视距与俯角高度、收敛右侧肩偏置，让双方稳稳落于摇杆/技能区之上的中央安全视野！
    const portraitExtra = isPortrait ? clamp((1.05 - aspect) * 7.2 + Math.max(0, effDist - 4.5) * 0.48, 0, 5.2) : 0;
    const mobileDistBoost = mobile ? (0.55 + portraitExtra) : 0;
    const backDist = clamp((5.1 + effDist * 0.34) * zoomScale + sc.extraDist + coilDist + mobileDistBoost, 2.9, 17.5);

    const sideFade = 1.0 - clamp(sc.pivotWeight * 0.72, 0, 0.42);
    const mobileSideFactor = mobile ? (isPortrait ? 0.42 : 0.56) : 1.0;
    const sideOff = clamp((1.85 + effDist * 0.08) * Math.min(1.35, zoomScale), 1.15, 3.1) * sideFade * mobileSideFactor;

    const baseHeight = (2.85 + effDist * 0.12) * Math.pow(zoomScale, 0.72);
    const mobileHeightBoost = mobile ? (baseHeight * 0.24 + 0.35) : 0;
    const height = clamp(baseHeight + mobileHeightBoost + sc.extraHeight, 1.9, 8.2);

    targetPos = [
      camState.anchorX - fx * backDist + rx * sideOff,
      height,
      camState.anchorZ - fz * backDist + rz * sideOff
    ];
    const cr = Math.hypot(targetPos[0], targetPos[2]);
    if (cr > 21.0) { targetPos[0] *= 21.0 / cr; targetPos[2] *= 21.0 / cr; }

    // 手机端将焦心 Y 略微下压 0.16m，使两位侠客整体上移至屏幕中上方（避开左下摇杆与右下 MOBA 技能区！）
    const lookOpWeight = sc.style === 'spear_pierce' ? 0.46 : 0.52;
    const meJump = (me.pose && me.pose.jumpY) || 0;
    const opJump = (op.pose && op.pose.jumpY) || 0;
    const autoJumpLift = Math.max(meJump, opJump) * 0.28;
    const baseLookY = mobile ? 1.18 : 1.35;
    targetLook = [
      lerp(me.x, op.x, lookOpWeight),
      baseLookY + Math.max(sc.lookLiftY, autoJumpLift),
      lerp(me.z, op.z, lookOpWeight)
    ];

    const baseFov = mobile ? (isPortrait ? 63 : 54) : 50;
    if (isChargingCoil) {
      targetFov = baseFov - (mobile ? 3.5 : 4.5);
    } else if (sc.isActive || sc.fovBoost > 0.2) {
      targetFov = baseFov + sc.fovBoost;
    } else if (me.state === ST.FEINT && me.isDashFeint) {
      targetFov = baseFov + (mobile ? 4.2 : 6.0);
    } else {
      targetFov = baseFov;
    }

    customPosRate = sc.isActive
      ? sc.posRate
      : (sc.lingerTimer > 0 ? sc.posRate : (sc.catchupTimer > 0 ? sc.posRate : (mobile ? 11.2 : 9.4)));
    customLookRate = sc.isActive
      ? Math.max(6.5, sc.posRate * 2.1)
      : (sc.catchupTimer > 0 ? 14.5 : (mobile ? 12.0 : 10.2));
  }

  const posRate = isDeathOverhead ? 3.8 : (customPosRate !== null ? customPosRate : 8.5);
  const lookRate = isDeathOverhead ? 3.8 : (customLookRate !== null ? customLookRate : posRate);
  const smPos = 1 - Math.exp(-posRate * dt);
  const smLook = 1 - Math.exp(-lookRate * dt);

  for (let i = 0; i < 3; i++) {
    game.camPos[i] = lerp(game.camPos[i], targetPos[i], smPos);
    game.camTarget[i] = lerp(game.camTarget[i], targetLook[i], smLook);
  }
  game.camFov = lerp(game.camFov, targetFov, 1 - Math.exp(-8.0 * dt));

  // === 叠加打击感：远近震荡 + 多频局部立体抖动 + 方向冲击 + 微倾角 ===
  const j = camState.juice;
  let vdX = game.camTarget[0] - game.camPos[0];
  let vdY = game.camTarget[1] - game.camPos[1];
  let vdZ = game.camTarget[2] - game.camPos[2];
  const vdLen = Math.hypot(vdX, vdY, vdZ) || 1;
  vdX /= vdLen; vdY /= vdLen; vdZ /= vdLen;

  // 相机局部右轴与上轴（cr × vd = 屏幕向上正交轴）
  let crX = -vdZ, crZ = vdX;
  const crLen = Math.hypot(crX, crZ) || 1;
  crX /= crLen; crZ /= crLen;
  const cuX = -crZ * vdY;
  const cuY = crZ * vdX - crX * vdZ;
  const cuZ = crX * vdY;

  let sx = 0, sy = 0, sz = 0;
  let tsx = 0, tsy = 0, tsz = 0;
  if (!isDeathOverhead && game.mode !== 'title') {
    if (j.trauma > 0.004) {
      const amp = j.trauma * Math.sqrt(j.trauma) * 0.44;
      const p = j.phase;
      const nR = Math.sin(p * 1.00 + 0.3) * 0.55 + Math.sin(p * 1.73 + 1.9) * 0.30 + Math.cos(p * 2.67) * 0.15;
      const nU = Math.cos(p * 1.19 + 0.8) * 0.55 + Math.sin(p * 1.91 + 2.4) * 0.30 + Math.sin(p * 2.93) * 0.15;
      const nF = Math.sin(p * 0.87 + 1.4) * 0.50 + Math.cos(p * 2.13 + 0.5) * 0.50;
      const rOff = nR * amp;
      const uOff = nU * amp * 0.92;
      const fOff = nF * amp * 0.28;
      sx += crX * rOff + cuX * uOff + vdX * fOff;
      sy += cuY * uOff + vdY * fOff;
      sz += crZ * rOff + cuZ * uOff + vdZ * fOff;
      tsx = sx * 0.28;
      tsy = sy * 0.28;
      tsz = sz * 0.28;
    }

    // 远近震荡（zoomOffset < 0 向目标推进内吸，> 0 沿视线后弹推远）
    sx -= vdX * j.zoomOffset;
    sy -= vdY * j.zoomOffset * 0.65;
    sz -= vdZ * j.zoomOffset;

    // 方向性重击位移弹簧
    sx += j.kickX;
    sy += j.kickY;
    sz += j.kickZ;
    tsy += j.kickY * 0.38;
  }

  const eyeX = game.camPos[0] + sx;
  const eyeY = Math.max(0.55, game.camPos[1] + sy);
  const eyeZ = game.camPos[2] + sz;
  const lookX = game.camTarget[0] + tsx;
  const lookY = Math.max(0.35, game.camTarget[1] + tsy);
  const lookZ = game.camTarget[2] + tsz;

  // 微幅倾角 (Dutch Roll)
  const roll = (!isDeathOverhead && game.mode !== 'title') ? j.rollOffset : 0;
  const upX = crX * Math.sin(roll);
  const upY = Math.cos(roll);
  const upZ = crZ * Math.sin(roll);

  // Letterbox bar smoothing
  const wantBox = (game.camExecTimer > 0 || game.mode === 'ended') ? 1 : 0;
  game.letterbox = lerp(game.letterbox, wantBox, Math.min(1, dt * 8));

  const effFov = (!isDeathOverhead && game.mode !== 'title')
    ? clamp(game.camFov + j.fovOffset, 34, 74)
    : game.camFov;
  m4Perspective(game.projMat, (effFov * PI) / 180, aspect, 0.15, 140);
  m4LookAt(
    game.viewMat,
    eyeX, eyeY, eyeZ,
    lookX, lookY, lookZ,
    upX, upY, upZ
  );
  m4Mul(game.viewProjMat, game.projMat, game.viewMat);
}
