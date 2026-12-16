'use strict';

/**
 * 电影级动态过肩锁定视角 & 360° 动作自由视角 + 滚轮平滑缩放
 */

function updateCamera(dt) {
  let targetPos, targetLook, targetFov = 50;
  let isDeathOverhead = false;

  camState.currentZoom = lerp(camState.currentZoom, camState.zoomDist, Math.min(1, dt * 10));
  const zoomScale = camState.currentZoom / 6.2;
  const localMe = getMe();
  const meDead = (localMe && localMe.state === ST.DEAD);

  if (game.mode === 'title') {
    camState.deathAnchor = null;
    const a = game.time * 0.18;
    targetPos = [Math.sin(a) * 10.5, 3.6 + Math.sin(a * 0.7) * 0.4, Math.cos(a) * 10.5];
    targetLook = [0, 1.35, 0];
    targetFov = 46;
  } else if (meDead || (game.mode === 'ended' && game.camExecTimer <= 0)) {
    // 死亡/结算：立刻取消任何环绕并锁定固定水平朝向，平滑拉高至稳定俯瞰视角（绝不打转）
    isDeathOverhead = true;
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
    game.camExecTimer -= dt;
    const t = 1.0 - clamp(game.camExecTimer / 1.65, 0, 1);
    const e = game.execTarget;
    const baseAng = game.execActor.yaw + 1.1 + t * 1.45;
    const dist = lerp(4.2, 5.2, Math.sin(t * PI));
    targetPos = [e.x + Math.sin(baseAng) * dist, 1.85 + Math.sin(t * PI) * 0.85, e.z + Math.cos(baseAng) * dist];
    targetLook = [e.x, 1.22, e.z];
    targetFov = 42;
  } else if (!camState.targetLocked) {
    // Free 360-degree Action-Game Orbit Camera (Middle-click unlocked!)
    const me = getMe();
    const fy = camState.freeYaw;
    const fp = camState.freePitch;
    const cfx = Math.sin(fy), cfz = Math.cos(fy);
    const crx = -cfz, crz = cfx;
    const horiz = Math.cos(fp) * camState.currentZoom;
    const camY = Math.max(0.58, me.y + 1.55 + Math.sin(fp) * camState.currentZoom);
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
      Math.max(0.45, me.y + 1.45 - Math.sin(fp) * 1.45),
      me.z + cfz * 4.2
    ];
    if (me.state === ST.HEAVY_CHARGE) targetFov = 46;
    else if (me.state === ST.THRUST || me.state === ST.FEINT_WRAP || (me.state === ST.FEINT && me.isDashFeint)) targetFov = 58;
    else targetFov = 52;
  } else {
    const me = getMe(), op = getOpp();
    const dx = op.x - me.x, dz = op.z - me.z;
    const dist = Math.hypot(dx, dz) || 1;
    const fx = dx / dist, fz = dz / dist;
    const rx = -fz, rz = fx; // Camera right when looking me -> opp

    const backDist = clamp((5.1 + dist * 0.34) * zoomScale, 3.1, 13.5);
    const sideOff = clamp((1.85 + dist * 0.08) * Math.min(1.35, zoomScale), 1.15, 3.1);
    const height = clamp((2.85 + dist * 0.12) * Math.pow(zoomScale, 0.72), 1.9, 6.4);

    targetPos = [
      me.x - fx * backDist + rx * sideOff,
      height,
      me.z - fz * backDist + rz * sideOff
    ];
    // Keep camera smoothly inside scenic hills
    const cr = Math.hypot(targetPos[0], targetPos[2]);
    if (cr > 21.0) { targetPos[0] *= 21.0 / cr; targetPos[2] *= 21.0 / cr; }

    targetLook = [
      lerp(me.x, op.x, 0.52),
      1.35,
      lerp(me.z, op.z, 0.52)
    ];

    if (me.state === ST.HEAVY_CHARGE) targetFov = 45;
    else if (me.state === ST.THRUST || me.state === ST.FEINT_WRAP) targetFov = 58;
    else targetFov = 50;
  }

  const sm = isDeathOverhead
    ? Math.min(1, dt * 3.8) // Smooth pull-up into completely locked overhead view!
    : (!camState.targetLocked && game.mode === 'playing' && game.camExecTimer <= 0
      ? Math.min(1, dt * 16.5) // Ultra-responsive action-cam follow when flicking mouse!
      : Math.min(1, dt * 7.5));
  for (let i = 0; i < 3; i++) {
    game.camPos[i] = lerp(game.camPos[i], targetPos[i], sm);
    game.camTarget[i] = lerp(game.camTarget[i], targetLook[i], sm);
  }
  game.camFov = lerp(game.camFov, targetFov, Math.min(1, dt * 6));

  // Camera shake
  let sx = 0, sy = 0, sz = 0;
  if (game.camShake > 0.005) {
    sx = rand(-1, 1) * game.camShake * 0.42;
    sy = rand(-1, 1) * game.camShake * 0.42;
    sz = rand(-1, 1) * game.camShake * 0.42;
    game.camShake *= Math.pow(0.015, dt);
  } else {
    game.camShake = 0;
  }

  // Letterbox bar smoothing
  const wantBox = (game.camExecTimer > 0 || game.mode === 'ended') ? 1 : 0;
  game.letterbox = lerp(game.letterbox, wantBox, Math.min(1, dt * 8));

  const aspect = glCanvas.width / Math.max(1, glCanvas.height);
  m4Perspective(game.projMat, (game.camFov * PI) / 180, aspect, 0.15, 140);
  m4LookAt(
    game.viewMat,
    game.camPos[0] + sx, game.camPos[1] + sy, game.camPos[2] + sz,
    game.camTarget[0], game.camTarget[1], game.camTarget[2],
    0, 1, 0
  );
  m4Mul(game.viewProjMat, game.projMat, game.viewMat);
}

