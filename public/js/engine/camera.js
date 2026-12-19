'use strict';

/**
 * 电影级动态过肩锁定视角 & 360° 动作自由视角 + 穿行延迟跟随展示 + 立体抖动与远近震荡打击感系统
 */

function resetCameraRig(clearAll = true) {
  camState.lockYawInit = false;
  camState.anchorInit = false;
  camState.execBaseYaw = null;
  camState.execStartTimer = 1.65;
  camState.prevDuelYaw = null;
  camState.swapCushionTimer = 0;
  camState.swapOrbitDir = 1;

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
  sc.posRate = 7.5;
  sc.yawRate = 0.25;
  sc.fovBoost = 0;
  sc.lingerTimer = 0;
  sc.catchupTimer = 0;
  sc.catchupDur = 0.68;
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
  }
}

/**
 * 触发立体镜头打击反馈：非线性多层抖动 + 阻尼弹簧远近震荡 + FOV 张力脉冲 + 微倾角 + 方向性冲击
 * @param {object} opts
 *  - shake: 0..1.35 抖动能量 (trauma)
 *  - zoom: 远近震荡冲击量 (米；<0 命中瞬间内吸回弹，>0 气浪震开回拉)
 *  - fov: 视野张力震荡量 (度；<0 聚焦收紧回弹，>0 爆裂外扩回弹)
 *  - roll: 微幅倾斜脉冲 (弧度，自动双向阻尼回正)
 *  - rollSign: 可选倾斜方向 (+1 / -1)
 *  - freq: 主震频率 (默认 48Hz；重砸可偏低频 32Hz，轻击偏高频 62Hz)
 *  - kickX / kickY / kickZ: 世界空间方向冲击 (如跃砸 kickY < 0 下坠震地)
 */
function addCamImpact(opts = {}) {
  if (!camState || !camState.juice) return;
  const j = camState.juice;
  const shake = opts.shake || 0;
  if (shake > 0) {
    j.trauma = clamp(Math.max(j.trauma, shake) + Math.min(j.trauma, shake) * 0.22, 0, 1.35);
    game.camShake = Math.max(game.camShake, shake * 0.8);
    j.lastLegacyShake = game.camShake;
  }
  if (opts.freq) {
    j.freq = lerp(j.freq, opts.freq, 0.65);
  }
  if (opts.zoom) {
    const z = clamp(opts.zoom, -1.35, 1.35);
    // 即时偏移 + 欠阻尼弹簧速度脉冲：命中当帧即有明确体感，随后完成 1.5~2 次干脆回弹
    j.zoomOffset = clamp(j.zoomOffset + z * 0.30, -1.45, 1.55);
    j.zoomVel = clamp(j.zoomVel + z * 11.2, -22, 22);
  }
  if (opts.fov) {
    const fv = clamp(opts.fov, -8.5, 8.5);
    j.fovOffset = clamp(j.fovOffset + fv * 0.28, -9.0, 9.5);
    j.fovVel = clamp(j.fovVel + fv * 10.6, -135, 135);
  }
  if (opts.roll) {
    const sign = opts.rollSign || (Math.random() < 0.5 ? 1 : -1);
    const r = clamp(Math.abs(opts.roll), 0, 0.085) * sign;
    j.rollVel = clamp(j.rollVel + r * 14.5, -2.4, 2.4);
  }
  if (opts.kickX) j.kickVx = clamp(j.kickVx + opts.kickX * 9.5, -14, 14);
  if (opts.kickY) j.kickVy = clamp(j.kickVy + opts.kickY * 11.0, -16, 16);
  if (opts.kickZ) j.kickVz = clamp(j.kickVz + opts.kickZ * 9.5, -14, 14);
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

  // 兼容直接写入 game.camShake 的旧路径（如联机快照或自定义触发）
  if (game.camShake > j.lastLegacyShake + 0.015) {
    const delta = game.camShake;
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
  const traumaDecayRate = freezeFrame ? 0.55 : (1.75 + j.trauma * 1.15);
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
 * 识别当前是否存在会与敌人交换方位或高速穿行的招式（涵盖己方与锁定敌方、单机与联机）
 */
function detectPassThroughMove(me, op) {
  const pair = [
    { f: me, other: op, tag: 'me', isMe: true },
    { f: op, other: me, tag: 'op', isMe: false }
  ];
  for (const item of pair) {
    const f = item.f;
    if (!f || f.state === ST.DEAD) continue;
    const isSpear = f.weapon === WEAPON.SPEAR;
    const jumpY = (f.pose && f.pose.jumpY) || 0;

    // 1. 惊魂枪破招架 · 凌空翻身越顶 + 落地翻身重刺（全程连贯保持侧翼展示视角）
    if (
      (f.state === ST.FEINT_WRAP && f.wrapStyle === 'vault') ||
      (f.state === ST.SPEAR_VAULT_STAB && f.stateT < (f.moveHitT || 0.16) + 0.18)
    ) {
      return {
        key: `vault:${item.tag}`,
        style: 'spear_vault',
        sideOffset: 0.58,
        extraDist: 1.48,
        extraHeight: 0.52 + jumpY * 0.24,
        lookLiftY: jumpY * 0.48,
        pivotWeight: 0.50,
        posRate: 2.7,
        yawRate: 0.18,
        fovBoost: f.state === ST.FEINT_WRAP ? 4.2 : 1.5,
        lingerDur: 0.32,
        catchupDur: 0.72
      };
    }

    // 2. 流云剑破招架 · 鬼步绕背 + 第一刀撩剑起手（锁定视角展示弧线残影，绝不180°猛甩）
    if (
      (f.state === ST.FEINT_WRAP && f.wrapStyle !== 'vault') ||
      (f.state === ST.FEINT_C1 && f.stateT < (f.moveHitT || 0.11) + 0.12)
    ) {
      return {
        key: `wrap:${item.tag}`,
        style: 'sword_wrap',
        sideOffset: 0.42,
        extraDist: 1.08,
        extraHeight: 0.34,
        lookLiftY: 0.10,
        pivotWeight: 0.48,
        posRate: 2.8,
        yawRate: 0.15,
        fovBoost: f.state === ST.FEINT_WRAP ? 5.2 : 1.8,
        lingerDur: 0.26,
        catchupDur: 0.68
      };
    }

    // 3. 惊魂枪招架成功 · 穿身卸力绕至敌后（单机以 parryPassDur 判定，联机以枪 PARRY_READY 前 0.28s 判定）
    const spearParryPassing = (
      f.state === ST.PARRY_READY &&
      isSpear &&
      (f.parryPassDur > 0 ? f.stateT <= f.parryPassDur + 0.08 : f.stateT <= 0.30)
    );
    if (spearParryPassing) {
      return {
        key: `parry_pass:${item.tag}`,
        style: 'spear_parry_pass',
        sideOffset: 0.40,
        extraDist: 1.08,
        extraHeight: 0.32,
        lookLiftY: 0.08,
        pivotWeight: 0.48,
        posRate: 2.6,
        yawRate: 0.14,
        fovBoost: 3.4,
        lingerDur: 0.34,
        catchupDur: 0.68
      };
    }

    // 4. 惊魂枪 · 蓄力贯穿 / 滑步瞬发满蓄贯穿（高速穿人延迟拖拽镜头，完整展示贯虹拖尾）
    if (f.state === ST.SPEAR_PIERCE) {
      const sT = f.pierceStartT || 0.12;
      const eT = f.pierceDashEndT || (sT + 0.28);
      if (f.stateT >= sT && f.stateT <= eT + 0.05) {
        return {
          key: `pierce:${item.tag}`,
          style: 'spear_pierce',
          sideOffset: 0.35,
          extraDist: f.pierceIsFull ? 1.42 : 1.12,
          extraHeight: 0.32,
          lookLiftY: 0.08,
          pivotWeight: item.isMe ? 0.38 : 0.48,
          posRate: 1.95, // 明显延迟跟随：角色先破空穿行而出，镜头滞后弹性追随
          yawRate: 0.10,
          fovBoost: f.pierceIsFull ? 7.2 : 4.8,
          lingerDur: 0.34,
          catchupDur: 0.74
        };
      }
    }

    // 5. 惊魂枪格挡剑气 · 惊魂坠月砸（高空 4.4m 腾跃仰视展示 + 稳定落点不打转）
    if (f.state === ST.THRUST && isSpear && f.stateT <= (f.moveHitT || 0.42) + 0.10) {
      return {
        key: `spear_slam:${item.tag}`,
        style: 'spear_slam',
        sideOffset: 0.36,
        extraDist: 1.32,
        extraHeight: 0.45 + jumpY * 0.28,
        lookLiftY: jumpY * 0.50,
        pivotWeight: 0.46,
        posRate: 3.1,
        yawRate: 0.32,
        fovBoost: 5.2,
        lingerDur: 0.26,
        catchupDur: 0.60
      };
    }

    // 6. 流云剑惊鸿突刺 / E 秘技破气斩闪击追身（短程高速穿插延迟滞后感）
    if (
      (f.state === ST.THRUST && !isSpear && f.stateT <= (f.moveLungeT || 0.24) + 0.06) ||
      (f.state === ST.SKILL_CAST && f.skillKind === 'qi_break' && f.stateT <= (f.moveLungeT || 0.16) + 0.08)
    ) {
      return {
        key: `thrust:${item.tag}:${f.state}`,
        style: 'dash_thrust',
        sideOffset: 0.20,
        extraDist: 0.68,
        extraHeight: 0.18,
        lookLiftY: 0.04,
        pivotWeight: 0.34,
        posRate: 3.1,
        yawRate: 0.45,
        fovBoost: 5.8,
        lingerDur: 0.18,
        catchupDur: 0.52
      };
    }
  }
  return null;
}

function updateCamera(dt) {
  let targetPos, targetLook, targetFov = 50;
  let isDeathOverhead = false;
  let customPosRate = null;
  let customLookRate = null;

  camState.currentZoom = lerp(camState.currentZoom, camState.zoomDist, Math.min(1, dt * 10));
  const zoomScale = camState.currentZoom / 6.2;
  const localMe = getMe();
  const meDead = (localMe && localMe.state === ST.DEAD);
  const freezeFrame = (game.hitStop > 0);

  stepCameraJuice(dt, freezeFrame);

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
    // 开场顺势转向侧翼 -> 一闪穿身 (t≈0.22..0.42) 稳镜延迟展示 -> 二三段丝滑外弧环绕升起
    const sweep = t < 0.22
      ? smoothstep(t / 0.22) * 0.85
      : (t < 0.44
        ? 0.85 + (t - 0.22) * 0.55
        : 0.971 + smoothstep((t - 0.44) / 0.56) * 1.45);
    const baseAng = camState.execBaseYaw + sweep;
    const dist = t < 0.22
      ? lerp(4.75, 4.15, smoothstep(t / 0.22))
      : (t < 0.52
        ? lerp(4.15, 5.15, smoothstep((t - 0.22) / 0.30))
        : lerp(5.15, 4.55, smoothstep((t - 0.52) / 0.48)));
    const elev = 1.85 + Math.sin(t * PI) * 0.95;
    targetPos = [e.x + Math.sin(baseAng) * dist, elev, e.z + Math.cos(baseAng) * dist];
    const cr = Math.hypot(targetPos[0], targetPos[2]);
    if (cr > 21.0) { targetPos[0] *= 21.0 / cr; targetPos[2] *= 21.0 / cr; }
    targetLook = [
      lerp(e.x, a.x, 0.25),
      1.22 + ((a.pose && a.pose.jumpY) || 0) * 0.24,
      lerp(e.z, a.z, 0.25)
    ];
    targetFov = t < 0.22 ? 41 : (t < 0.50 ? 45 : 42);
    customPosRate = 5.8;
    customLookRate = 8.5;

    // 处决结束瞬间衔接当前相机方位角，切回战斗无缝丝滑
    if (game.camExecTimer <= 0) {
      camState.execBaseYaw = null;
      syncLockYawFromCurrentView();
      camState.showcase.catchupTimer = 0.55;
      camState.showcase.catchupDur = 0.55;
    }
  } else if (!camState.targetLocked) {
    // 自由 360° 动作视角（穿行时保留柔顺滞后跟随感与空中仰视）
    camState.execBaseYaw = null;
    const me = getMe();
    const fy = camState.freeYaw;
    const fp = camState.freePitch;
    const cfx = Math.sin(fy), cfz = Math.cos(fy);
    const crx = -cfz, crz = cfx;
    const jumpY = (me.pose && me.pose.jumpY) || 0;

    const isPassMove = (
      me.state === ST.FEINT_WRAP ||
      (me.state === ST.SPEAR_PIERCE && me.stateT >= (me.pierceStartT || 0.12) && me.stateT <= (me.pierceDashEndT || 0.42)) ||
      (me.state === ST.PARRY_READY && me.weapon === WEAPON.SPEAR && me.stateT <= 0.26)
    );
    const extraFreeDist = isPassMove ? 0.95 : (me.state === ST.THRUST ? 0.65 : 0);
    const effZoom = camState.currentZoom + extraFreeDist;
    const horiz = Math.cos(fp) * effZoom;
    const camY = Math.max(0.58, me.y + 1.55 + jumpY * 0.30 + Math.sin(fp) * effZoom);
    const sideOff = 0.55 * zoomScale;

    targetPos = [
      me.x - cfx * horiz + crx * sideOff,
      camY,
      me.z - cfz * horiz + crz * sideOff
    ];
    const cr = Math.hypot(targetPos[0], targetPos[2]);
    if (cr > 21.0) { targetPos[0] *= 21.0 / cr; targetPos[2] *= 21.0 / cr; }

    targetLook = [
      me.x + cfx * 4.2,
      Math.max(0.45, me.y + 1.45 + jumpY * 0.45 - Math.sin(fp) * 1.45),
      me.z + cfz * 4.2
    ];
    if (me.state === ST.HEAVY_CHARGE || (me.state === ST.SPEAR_PIERCE && me.stateT < (me.pierceStartT || 0.12))) {
      targetFov = 46;
    } else if (me.state === ST.SPEAR_PIERCE) {
      targetFov = me.pierceIsFull ? 59 : 56;
    } else if (me.state === ST.THRUST || me.state === ST.FEINT_WRAP || (me.state === ST.FEINT && me.isDashFeint)) {
      targetFov = 58;
    } else {
      targetFov = 52;
    }
    customPosRate = isPassMove ? 4.4 : (me.state === ST.THRUST ? 7.0 : 16.5);
    customLookRate = isPassMove ? 9.0 : 16.5;
  } else {
    // 过肩锁定视角：极坐标连续环绕 + 穿行/换位延迟跟随展示（彻底消除对位 180° 剧烈晃动！）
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
    const detected = detectPassThroughMove(me, op);

    // 1. 穿行动作状态机推进
    if (detected) {
      if (!sc.isActive || sc.activeKey !== detected.key) {
        sc.isActive = true;
        sc.activeKey = detected.key;
        sc.style = detected.style;
        // 锁定触发瞬间镜头朝向并保持在当前右肩同侧（严格遵守 180° 镜头轴线法则）
        sc.holdYaw = camState.lockYaw;
        sc.sideSign = 1;
        sc.orbitDir = 1;
        sc.catchupTimer = 0;
        sc.catchupDur = detected.catchupDur || 0.68;
      }
      sc.sideOffset = lerp(sc.sideOffset, detected.sideOffset, Math.min(1, dt * 9));
      sc.extraDist = lerp(sc.extraDist, detected.extraDist, Math.min(1, dt * 8));
      sc.extraHeight = lerp(sc.extraHeight, detected.extraHeight, Math.min(1, dt * 9));
      sc.lookLiftY = lerp(sc.lookLiftY, detected.lookLiftY, Math.min(1, dt * 11));
      sc.pivotWeight = lerp(sc.pivotWeight, detected.pivotWeight, Math.min(1, dt * 9));
      sc.posRate = detected.posRate;
      sc.yawRate = detected.yawRate;
      sc.fovBoost = lerp(sc.fovBoost, detected.fovBoost, Math.min(1, dt * 9));
      sc.lingerTimer = detected.lingerDur;

      // 穿行期间仅微幅移向最佳侧翼展示角，绝不跟随翻转后的 duelYaw！
      const showcaseYaw = normAngle(sc.holdYaw + sc.sideSign * sc.sideOffset);
      const sd = normAngle(showcaseYaw - camState.lockYaw);
      camState.lockYaw = normAngle(camState.lockYaw + sd * (1 - Math.exp(-3.8 * dt)));
    } else if (sc.lingerTimer > 0) {
      // 2. 穿行落位后延迟滞留：让收招/扎背/停步动作清晰定格后再缓缓绕转
      sc.isActive = false;
      sc.lingerTimer = Math.max(0, sc.lingerTimer - dt);
      sc.lookLiftY = lerp(sc.lookLiftY, 0, Math.min(1, dt * 5));
      sc.fovBoost = lerp(sc.fovBoost, 0, Math.min(1, dt * 5.5));
      sc.posRate = lerp(sc.posRate, 4.4, Math.min(1, dt * 5));

      // 滞留期间极缓微调，避免僵硬定死
      let diff = normAngle(duelYaw - camState.lockYaw);
      if (sc.orbitDir > 0 && diff < -2.15) diff += TAU;
      else if (sc.orbitDir < 0 && diff > 2.15) diff -= TAU;
      camState.lockYaw = normAngle(camState.lockYaw + diff * (1 - Math.exp(-0.65 * dt)));

      if (sc.lingerTimer <= 0) {
        sc.activeKey = null;
        sc.catchupTimer = sc.catchupDur;
        const curDiff = normAngle(duelYaw - camState.lockYaw);
        sc.orbitDir = Math.abs(curDiff) > 2.15 ? 1 : (curDiff >= 0 ? 1 : -1);
      }
    } else if (sc.catchupTimer > 0) {
      // 3. 延迟平滑外圈环绕归位：绕外弧顺滑转至角色新背身（永不抄近道穿模、永不在 ±π 抖动）
      sc.isActive = false;
      sc.catchupTimer = Math.max(0, sc.catchupTimer - dt);
      const prog = 1.0 - sc.catchupTimer / Math.max(0.01, sc.catchupDur);
      const easeP = smoothstep(prog);

      sc.sideOffset = lerp(sc.sideOffset, 0, Math.min(1, dt * 5.5));
      sc.extraDist = lerp(sc.extraDist, 0, Math.min(1, dt * 5.0));
      sc.extraHeight = lerp(sc.extraHeight, 0, Math.min(1, dt * 5.0));
      sc.lookLiftY = lerp(sc.lookLiftY, 0, Math.min(1, dt * 6.5));
      sc.pivotWeight = lerp(sc.pivotWeight, 0, Math.min(1, dt * 5.2));
      sc.fovBoost = lerp(sc.fovBoost, 0, Math.min(1, dt * 6.0));
      sc.posRate = lerp(4.6, 8.2, easeP);

      let diff = normAngle(duelYaw - camState.lockYaw);
      if (sc.orbitDir > 0 && diff < -2.15) diff += TAU;
      else if (sc.orbitDir < 0 && diff > 2.15) diff -= TAU;
      const yawFollow = lerp(1.6, 6.2, easeP);
      let step = diff * (1 - Math.exp(-yawFollow * dt));
      const maxStep = 5.2 * dt;
      step = clamp(step, -maxStep, maxStep);
      camState.lockYaw = normAngle(camState.lockYaw + step);
    } else {
      // 4. 常规锁定追踪 + 近身擦肩/滑步错位防甩头缓冲
      sc.isActive = false;
      sc.activeKey = null;
      sc.sideOffset = lerp(sc.sideOffset, 0, Math.min(1, dt * 7));
      sc.extraDist = lerp(sc.extraDist, 0, Math.min(1, dt * 6));
      sc.extraHeight = lerp(sc.extraHeight, 0, Math.min(1, dt * 6));
      sc.lookLiftY = lerp(sc.lookLiftY, 0, Math.min(1, dt * 8));
      sc.pivotWeight = lerp(sc.pivotWeight, 0, Math.min(1, dt * 7));
      sc.fovBoost = lerp(sc.fovBoost, 0, Math.min(1, dt * 7));
      sc.posRate = 8.2;

      const frameJump = camState.prevDuelYaw !== null ? Math.abs(normAngle(duelYaw - camState.prevDuelYaw)) : 0;
      const errAbs = Math.abs(normAngle(duelYaw - camState.lockYaw));
      const anyoneDashing = (me.state === ST.DASH || op.state === ST.DASH);
      if (frameJump > 0.42 || (errAbs > 1.38 && (dist < 2.9 || anyoneDashing))) {
        if (camState.swapCushionTimer <= 0.05) {
          const rawErr = normAngle(duelYaw - camState.lockYaw);
          camState.swapOrbitDir = Math.abs(rawErr) > 2.15 ? 1 : (rawErr >= 0 ? 1 : -1);
        }
        camState.swapCushionTimer = Math.max(camState.swapCushionTimer, 0.48);
      }
      if (camState.swapCushionTimer > 0) {
        camState.swapCushionTimer = Math.max(0, camState.swapCushionTimer - dt);
      }

      let diff = normAngle(duelYaw - camState.lockYaw);
      if (camState.swapCushionTimer > 0) {
        if (camState.swapOrbitDir > 0 && diff < -2.15) diff += TAU;
        else if (camState.swapOrbitDir < 0 && diff > 2.15) diff -= TAU;
      }

      // 近身距离越近，水平旋转阻尼越大，杜绝贴身绕圈时镜头抽风
      const closeDamp = clamp((dist - 0.55) / 1.75, 0.18, 1.0);
      const cushionDamp = camState.swapCushionTimer > 0 ? 0.52 : 1.0;
      const yawFollow = 8.2 * closeDamp * cushionDamp;
      let step = diff * (1 - Math.exp(-yawFollow * dt));
      const maxRate = camState.swapCushionTimer > 0 ? 4.4 : 7.8;
      step = clamp(step, -maxRate * dt, maxRate * dt);
      camState.lockYaw = normAngle(camState.lockYaw + step);
    }

    camState.prevDuelYaw = duelYaw;

    // 锚点平滑延迟跟随（穿行时锚点向双方中点靠拢并滞后追随，完美呈现穿行轨迹）
    const midX = lerp(me.x, op.x, 0.5);
    const midZ = lerp(me.z, op.z, 0.5);
    const wantAnchorX = lerp(me.x, midX, sc.pivotWeight);
    const wantAnchorZ = lerp(me.z, midZ, sc.pivotWeight);
    const anchorSm = 1 - Math.exp(-(sc.activeKey ? sc.posRate * 1.15 : 10.5) * dt);
    camState.anchorX = lerp(camState.anchorX, wantAnchorX, anchorSm);
    camState.anchorZ = lerp(camState.anchorZ, wantAnchorZ, anchorSm);

    // 蓄力蓄势阶段轻微推近压迫感
    const isChargingCoil = (
      me.state === ST.HEAVY_CHARGE ||
      (me.state === ST.SPEAR_PIERCE && me.stateT < (me.pierceStartT || 0.12))
    );
    const coilDist = isChargingCoil ? -0.45 : 0;

    const effDist = clamp(dist, 1.2, 13.5);
    const fx = Math.sin(camState.lockYaw), fz = Math.cos(camState.lockYaw);
    const rx = -fz, rz = fx; // Screen-right axis in WebGL right-handed coords

    const backDist = clamp((5.1 + effDist * 0.34) * zoomScale + sc.extraDist + coilDist, 2.9, 14.8);
    // 穿行展示时收拢一部分偏置并把视角交由极坐标 sideOffset 掌控，画面更居中对称
    const sideFade = 1.0 - clamp(sc.pivotWeight * 0.72, 0, 0.42);
    const sideOff = clamp((1.85 + effDist * 0.08) * Math.min(1.35, zoomScale), 1.15, 3.1) * sideFade;
    const height = clamp((2.85 + effDist * 0.12) * Math.pow(zoomScale, 0.72) + sc.extraHeight, 1.85, 7.6);

    targetPos = [
      camState.anchorX - fx * backDist + rx * sideOff,
      height,
      camState.anchorZ - fz * backDist + rz * sideOff
    ];
    const cr = Math.hypot(targetPos[0], targetPos[2]);
    if (cr > 21.0) { targetPos[0] *= 21.0 / cr; targetPos[2] *= 21.0 / cr; }

    // 视线焦心在双方之间柔和过渡，穿行高跃时自动抬高视线
    const lookOpWeight = sc.style === 'spear_pierce' ? 0.46 : 0.52;
    const meJump = (me.pose && me.pose.jumpY) || 0;
    const opJump = (op.pose && op.pose.jumpY) || 0;
    const autoJumpLift = Math.max(meJump, opJump) * 0.28;
    targetLook = [
      lerp(me.x, op.x, lookOpWeight),
      1.35 + Math.max(sc.lookLiftY, autoJumpLift),
      lerp(me.z, op.z, lookOpWeight)
    ];

    if (isChargingCoil) {
      targetFov = 45.5;
    } else if (sc.activeKey || sc.fovBoost > 0.2) {
      targetFov = 50 + sc.fovBoost;
    } else if (me.state === ST.FEINT && me.isDashFeint) {
      targetFov = 56;
    } else {
      targetFov = 50;
    }

    customPosRate = sc.activeKey ? sc.posRate : (sc.lingerTimer > 0 ? sc.posRate : (sc.catchupTimer > 0 ? sc.posRate : 7.8));
    customLookRate = sc.activeKey ? Math.max(5.5, sc.posRate * 2.1) : 9.0;
  }

  const posRate = isDeathOverhead ? 3.8 : (customPosRate !== null ? customPosRate : 7.5);
  const lookRate = isDeathOverhead ? 3.8 : (customLookRate !== null ? customLookRate : posRate);
  const smPos = 1 - Math.exp(-posRate * dt);
  const smLook = 1 - Math.exp(-lookRate * dt);

  for (let i = 0; i < 3; i++) {
    game.camPos[i] = lerp(game.camPos[i], targetPos[i], smPos);
    game.camTarget[i] = lerp(game.camTarget[i], targetLook[i], smLook);
  }
  game.camFov = lerp(game.camFov, targetFov, 1 - Math.exp(-6.5 * dt));

  // === 叠加打击感：远近震荡 + 多频局部立体抖动 + 方向冲击 + 微倾角 ===
  const j = camState.juice;
  let vdX = game.camTarget[0] - game.camPos[0];
  let vdY = game.camTarget[1] - game.camPos[1];
  let vdZ = game.camTarget[2] - game.camPos[2];
  const vdLen = Math.hypot(vdX, vdY, vdZ) || 1;
  vdX /= vdLen; vdY /= vdLen; vdZ /= vdLen;

  // 相机局部右轴与上轴（cr × vd = 屏幕向上正交轴，用于在屏幕平面内产生真实手持式震动）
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
      // 三组互质频率谐波叠加：低频重沉感 + 中频冲击 + 高频金属脆震
      const nR = Math.sin(p * 1.00 + 0.3) * 0.55 + Math.sin(p * 1.73 + 1.9) * 0.30 + Math.cos(p * 2.67) * 0.15;
      const nU = Math.cos(p * 1.19 + 0.8) * 0.55 + Math.sin(p * 1.91 + 2.4) * 0.30 + Math.sin(p * 2.93) * 0.15;
      const nF = Math.sin(p * 0.87 + 1.4) * 0.50 + Math.cos(p * 2.13 + 0.5) * 0.50;
      const rOff = nR * amp;
      const uOff = nU * amp * 0.92;
      const fOff = nF * amp * 0.28;
      sx += crX * rOff + cuX * uOff + vdX * fOff;
      sy += cuY * uOff + vdY * fOff;
      sz += crZ * rOff + cuZ * uOff + vdZ * fOff;
      // 视线焦点跟随 28% 微抖，避免画面纯平移失真
      tsx = sx * 0.28;
      tsy = sy * 0.28;
      tsz = sz * 0.28;
    }

    // 远近震荡（zoomOffset < 0 向目标推进内吸，> 0 沿视线后弹推远）
    sx -= vdX * j.zoomOffset;
    sy -= vdY * j.zoomOffset * 0.65;
    sz -= vdZ * j.zoomOffset;

    // 方向性重击位移弹簧（如惊魂坠月砸的垂直下坠震地！）
    sx += j.kickX;
    sy += j.kickY;
    sz += j.kickZ;
    tsy += j.kickY * 0.38;
  }

  const eyeX = game.camPos[0] + sx;
  const eyeY = Math.max(0.52, game.camPos[1] + sy);
  const eyeZ = game.camPos[2] + sz;
  const lookX = game.camTarget[0] + tsx;
  const lookY = Math.max(0.35, game.camTarget[1] + tsy);
  const lookZ = game.camTarget[2] + tsz;

  // 微幅倾角 (Dutch Roll) 增强斩击与格挡张力
  const roll = (!isDeathOverhead && game.mode !== 'title') ? j.rollOffset : 0;
  const upX = crX * Math.sin(roll);
  const upY = Math.cos(roll);
  const upZ = crZ * Math.sin(roll);

  // Letterbox bar smoothing
  const wantBox = (game.camExecTimer > 0 || game.mode === 'ended') ? 1 : 0;
  game.letterbox = lerp(game.letterbox, wantBox, Math.min(1, dt * 8));

  const effFov = (!isDeathOverhead && game.mode !== 'title')
    ? clamp(game.camFov + j.fovOffset, 34, 72)
    : game.camFov;
  const aspect = glCanvas.width / Math.max(1, glCanvas.height);
  m4Perspective(game.projMat, (effFov * PI) / 180, aspect, 0.15, 140);
  m4LookAt(
    game.viewMat,
    eyeX, eyeY, eyeZ,
    lookX, lookY, lookZ,
    upX, upY, upZ
  );
  m4Mul(game.viewProjMat, game.projMat, game.viewMat);
}
