'use strict';

/**
 * 分辨率自适应、联机客户端视觉平滑驱动、60FPS 主循环与调试钩子
 */

function handleResize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.floor(window.innerWidth * dpr);
  const h = Math.floor(window.innerHeight * dpr);
  glCanvas.width = fxCanvas.width = w;
  glCanvas.height = fxCanvas.height = h;
}
window.addEventListener('resize', handleResize);
handleResize();
initAmbientParticles();

function updateClientVisuals(f, dt) {
  const prevX = f._visX ?? f.x, prevZ = f._visZ ?? f.z;
  f._visX = f.x; f._visZ = f.z;
  f.displayHp = lerp(f.displayHp, f.hp, Math.min(1, dt * 5.5));
  f.computePose(game.time);
  f.trail.update(dt);
  if (game.mapId === 'lotus') {
    const moved = Math.hypot(f.x - prevX, f.z - prevZ);
    const curJump = f.pose.jumpY || 0;
    if (curJump < 0.12 && moved > 0.005) {
      f.rippleDistAccum = (f.rippleDistAccum || 0) + moved;
      const stepNeed = (f.state === ST.DASH || f.state === ST.SPEAR_PIERCE) ? 0.55 : 0.82;
      if (f.rippleDistAccum >= stepNeed) {
        f.rippleDistAccum = 0;
        const big = (f.state === ST.DASH || f.state === ST.SPEAR_PIERCE);
        addWaterRipple(f.x, f.z, big ? 0.30 : 0.18, big ? 2.85 : 1.95, big ? 0.95 : 0.78, big ? 0.85 : 0.65);
      }
    }
    if ((f.prevJumpY || 0) > 0.35 && curJump <= 0.10) {
      addWaterRipple(f.x, f.z, 0.35, 4.2, 1.15, 0.95);
    }
    f.prevJumpY = curJump;
  }
  if (f.voidPhaseTimer > 0 && Math.random() < 0.65) {
    spawnParticles({
      x: f.x, y: rand(0.3, 1.75), z: f.z, count: 1, color: [0.76, 0.48, 1.0],
      minSpd: 0.4, maxSpd: 1.8, gravity: 0.6, minSize: 0.14, maxSize: 0.28, minLife: 0.22, maxLife: 0.4, type: 0
    });
  }
  if (f.poisonLeft > 0 && Math.random() < 0.35) {
    spawnParticles({
      x: f.x, y: rand(0.4, 1.5), z: f.z, count: 1, color: [0.46, 0.98, 0.50],
      minSpd: 0.3, maxSpd: 1.5, gravity: -1.5, minSize: 0.10, maxSize: 0.20, minLife: 0.22, maxLife: 0.38, type: 0
    });
  }
  const backX = -Math.sin(f.yaw), backZ = -Math.cos(f.yaw);
  const sideX = Math.cos(f.yaw), sideZ = -Math.sin(f.yaw);
  f.clothA.update(f.x + backX * 0.18 + sideX * 0.14, f.pose.pelvisY + 0.56 + f.pose.jumpY, f.z + backZ * 0.18 + sideZ * 0.14, backX, backZ, dt, game.time);
  f.clothB.update(f.x + backX * 0.18 - sideX * 0.14, f.pose.pelvisY + 0.56 + f.pose.jumpY, f.z + backZ * 0.18 - sideZ * 0.14, backX, backZ, dt, game.time + 1.2);
  // Local swirling charge particles in online mode
  if (f.state === ST.HEAVY_CHARGE && Math.random() < 0.75) {
    const th = f.qiThreshold();
    const { ratio: qiR } = f.getScaledQiDamage();
    const a = rand(0, TAU), r = rand(1.3, 2.3 + qiR * 0.5);
    const col = qiR >= 0.85 ? [1.0, 0.90, 0.42] : (f.chargeTime >= th ? (f.isPlayer ? [0.55, 0.98, 1.0] : [1.0, 0.72, 0.28]) : [1.0, 0.65, 0.25]);
    spawnParticles({
      x: f.x + Math.cos(a) * r, y: rand(0.3, 2.1), z: f.z + Math.sin(a) * r,
      count: 1, color: col, minSpd: 0.2, maxSpd: 0.6, gravity: 0, drag: 0.94,
      minSize: 0.14 + qiR * 0.08, maxSize: 0.24 + qiR * 0.1, minLife: 0.28, maxLife: 0.42,
      type: 0, attract: { x: f.x, y: 1.25, z: f.z, str: 16 + qiR * 6 }
    });
  }
}

let lastTS = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const rawDt = clamp((now - lastTS) / 1000, 0, 0.05);
  lastTS = now;

  if (game.mode === 'paused' && !net.active) return;

  if (!net.active) {
    if (game.timeScaleRestore > 0) {
      game.timeScaleRestore -= rawDt;
      if (game.timeScaleRestore <= 0) game.timeScale = 1.0;
    } else {
      game.timeScale = lerp(game.timeScale, 1.0, Math.min(1, rawDt * 8));
    }
  }

  let simDt = rawDt * game.timeScale;
  if (game.hitStop > 0) {
    if (!net.active) game.hitStop -= rawDt;
    simDt = 0;
  }

  game.time += rawDt;

  if (net.active && (game.mode === 'playing' || game.mode === 'paused' || game.mode === 'ended')) {
    // Online 2P Mode: send crisp WASD input changes to server & render smooth 3D visuals
    if (game.mode === 'playing') {
      sfx.updateAmbient(rawDt, true);
      const jF = (typeof mobileControls !== 'undefined' && mobileControls.enabled) ? mobileControls.joyF : 0;
      const jR = (typeof mobileControls !== 'undefined' && mobileControls.enabled) ? mobileControls.joyR : 0;
      let mf = clamp(((keys['KeyW'] ? 1 : 0) - (keys['KeyS'] ? 1 : 0)) + jF, -1, 1);
      let mr = clamp(((keys['KeyD'] ? 1 : 0) - (keys['KeyA'] ? 1 : 0)) + jR, -1, 1);
      const mLen = Math.hypot(mf, mr);
      if (mLen > 1) { mf /= mLen; mr /= mLen; }
      mf = Math.round(mf * 20) / 20;
      mr = Math.round(mr * 20) / 20;
      const fy = camState.targetLocked ? null : +camState.freeYaw.toFixed(3);
      const movedChanged = (mf !== net.lastMoveSent.f || mr !== net.lastMoveSent.r || fy !== net.lastMoveSent.fy);
      const stopNow = (mf === 0 && mr === 0 && (net.lastMoveSent.f !== 0 || net.lastMoveSent.r !== 0));
      if (stopNow || (movedChanged && now - net.lastMoveSent.t > 38) || (now - net.lastMoveSent.t > 140 && (mf !== 0 || mr !== 0))) {
        net.lastMoveSent = { f: mf, r: mr, fy, t: now };
        net.send(camState.targetLocked
          ? { type: 'input', action: 'move', f: mf, r: mr, locked: true }
          : { type: 'input', action: 'move', f: mf, r: mr, freeYaw: camState.freeYaw, locked: false });
      }
    }
    // Smooth client-side visual extrapolation between 60Hz snapshots
    if (simDt > 0) {
      for (const f of [player, enemy]) {
        f.x += f.vx * simDt * 0.45;
        f.z += f.vz * simDt * 0.45;
      }
      for (const q of swordQis) {
        if (Math.random() < 0.75) {
          spawnParticles({ x: q.x, y: 0.14, z: q.z, count: 1, color: q.color, vy: rand(1.5, 4.0), minSpd: 0.5, maxSpd: 2.8, minSize: 0.12, maxSize: 0.24, minLife: 0.2, maxLife: 0.36, type: 1 });
        }
      }
    }
    updateClientVisuals(player, rawDt);
    updateClientVisuals(enemy, rawDt);
    updateEffects(simDt > 0 ? simDt : rawDt * 0.25);
  } else if (game.mode === 'playing') {
    matchStats.time += rawDt;
    sfx.updateAmbient(rawDt, true);

    const jF = (typeof mobileControls !== 'undefined' && mobileControls.enabled) ? mobileControls.joyF : 0;
    const jR = (typeof mobileControls !== 'undefined' && mobileControls.enabled) ? mobileControls.joyR : 0;
    player.moveInput.f = clamp(((keys['KeyW'] ? 1 : 0) - (keys['KeyS'] ? 1 : 0)) + jF, -1, 1);
    player.moveInput.r = clamp(((keys['KeyD'] ? 1 : 0) - (keys['KeyA'] ? 1 : 0)) + jR, -1, 1);
    const ml = Math.hypot(player.moveInput.f, player.moveInput.r);
    if (ml > 1) { player.moveInput.f /= ml; player.moveInput.r /= ml; }

    if (simDt > 0) {
      if (game.seaTrialPending > 0) {
        game.seaTrialPending -= rawDt;
        if (game.seaTrialPending <= 0) {
          game.seaTrialPending = 0;
          game.spawnNextSeaTrial();
        }
      }
      game.updateSquadRoles(simDt);
      const activeOpp = getActiveTarget();
      if (game.soloMode === 'tutorial' && typeof tutorial !== 'undefined' && tutorial.active) {
        tutorial.update(simDt);
      } else {
        for (let i = 0; i < enemies.length; i++) {
          if (enemies[i].state !== ST.DEAD && aiBrains[i]) {
            aiBrains[i].update(enemies[i], player, simDt);
          }
        }
      }
      updateFighter(player, activeOpp, simDt);
      for (const e of enemies) {
        updateFighter(e, player, simDt);
      }
      // Pairwise fighter separation across all active combatants (prevents 1v3 stacking!)
      const activeList = getAllFighters().filter(f => f.state !== ST.DEAD);
      for (let i = 0; i < activeList.length; i++) {
        for (let j = i + 1; j < activeList.length; j++) {
          separateFighters(activeList[i], activeList[j]);
        }
      }
      updateSwordQis(simDt);
      updatePoisonDarts(simDt);
    }
    updateEffects(simDt > 0 ? simDt : rawDt * 0.25);
  } else if (game.mode === 'title') {
    player.computePose(game.time);
    enemy.computePose(game.time);
    const pBackX = -Math.sin(player.yaw), pBackZ = -Math.cos(player.yaw);
    player.clothA.update(player.x + pBackX * 0.18 + 0.12, 1.5, player.z + pBackZ * 0.18, pBackX, pBackZ, rawDt, game.time);
    player.clothB.update(player.x + pBackX * 0.18 - 0.12, 1.5, player.z + pBackZ * 0.18, pBackX, pBackZ, rawDt, game.time + 1.2);
    const eBackX = -Math.sin(enemy.yaw), eBackZ = -Math.cos(enemy.yaw);
    enemy.clothA.update(enemy.x + eBackX * 0.18 + 0.12, 1.5, enemy.z + eBackZ * 0.18, eBackX, eBackZ, rawDt, game.time);
    enemy.clothB.update(enemy.x + eBackX * 0.18 - 0.12, 1.5, enemy.z + eBackZ * 0.18, eBackX, eBackZ, rawDt, game.time + 1.2);
    updateEffects(rawDt);
  } else if (game.mode === 'ended') {
    if (simDt > 0) {
      updateFighter(player, getActiveTarget(), simDt);
      for (const e of enemies) updateFighter(e, player, simDt);
      updateSwordQis(simDt);
      updatePoisonDarts(simDt);
    }
    updateEffects(simDt > 0 ? simDt : rawDt * 0.25);
  }

  updateCamera(rawDt);
  renderScene3D();
  renderOverlay2D();
  updateHUD();
}

net.connect();
requestAnimationFrame(frame);

// Expose minimal debug hook for inspection if needed
window.__WUXIA__ = {
  game, player, enemy,
  get enemies() { return enemies; },
  get aiBrains() { return aiBrains; },
  aiBrain, swordQis, poisonDarts, waterRipples, COMBAT, ST, WEAPON, SKILLS, MAPS, net, camState,
  tutorial, TUTORIAL_STEPS, mobileControls, loadoutPicker,
  getMe, getOpp, getActiveTarget, getLivingEnemies,
  toggleFullscreen, setMouseLock, toggleTargetLock, cycleLockedEnemy,
  addCamImpact, resetCameraRig, updateCamera
};
