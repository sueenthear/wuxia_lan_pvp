'use strict';

/**
 * 键鼠/全屏/Alt锁鼠/中键切视角/滚轮缩放/Tab切锁输入与大厅/暂停/结算按钮绑定
 */

const keys = {};

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    const el = document.documentElement;
    if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
  } else if (document.exitFullscreen) {
    document.exitFullscreen().catch(() => {});
  }
}

function setMouseLock(wantLock) {
  camState.mouseLocked = !!wantLock;
  if (wantLock) {
    try {
      if (glCanvas.requestPointerLock) {
        const res = glCanvas.requestPointerLock();
        if (res && typeof res.catch === 'function') res.catch(() => {});
      }
    } catch (_) {}
  } else {
    try {
      if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
    } catch (_) {}
  }
  updateCamModeHUD();
}

function toggleTargetLock() {
  if (camState.targetLocked) {
    // Switch to Free Action-Game Camera (sync angle cleanly from current camera view!)
    const vx = game.camTarget[0] - game.camPos[0];
    const vz = game.camTarget[2] - game.camPos[2];
    if (Math.hypot(vx, vz) > 0.05) {
      camState.freeYaw = Math.atan2(vx, vz);
    } else {
      camState.freeYaw = getMe().yaw;
    }
    camState.freePitch = clamp(camState.freePitch, 0.14, 0.55);
    camState.targetLocked = false;
    if (typeof mobileControls === 'undefined' || !mobileControls.enabled) {
      setMouseLock(true);
    }
    if (net.active) net.send({ type: 'input', action: 'move', f: 0, r: 0, freeYaw: camState.freeYaw, locked: false });
  } else {
    // Re-lock onto living enemy closest to camera forward ray!
    camState.targetLocked = true;
    if (typeof syncLockYawFromCurrentView === 'function') syncLockYawFromCurrentView();
    if (!net.active && enemies.length > 1) {
      const alive = getLivingEnemies();
      if (alive.length) {
        const cfx = Math.sin(camState.freeYaw), cfz = Math.cos(camState.freeYaw);
        let best = alive[0], bestScore = -999;
        for (const e of alive) {
          const dx = e.x - player.x, dz = e.z - player.z;
          const d = Math.hypot(dx, dz) || 1;
          const score = (dx / d) * cfx + (dz / d) * cfz - d * 0.04;
          if (score > bestScore) { bestScore = score; best = e; }
        }
        camState.lockedEnemyIdx = enemies.indexOf(best);
      }
    }
    if (net.active) net.send({ type: 'input', action: 'move', f: 0, r: 0, locked: true });
  }
  updateCamModeHUD();
}

function cycleLockedEnemy() {
  if (net.active || enemies.length <= 1) return;
  const alive = getLivingEnemies();
  if (alive.length <= 1) return;
  camState.targetLocked = true;
  const cur = getActiveTarget();
  const pos = alive.indexOf(cur);
  const next = alive[(pos + 1) % alive.length];
  camState.lockedEnemyIdx = enemies.indexOf(next);
  if (camState.showcase) {
    camState.showcase.isActive = false;
    camState.showcase.activeKey = null;
    camState.showcase.lingerTimer = 0;
    camState.showcase.catchupTimer = 0.45;
    camState.showcase.catchupDur = 0.45;
  }
  updateCamModeHUD();
}

document.addEventListener('pointerlockchange', () => {
  const isPL = (document.pointerLockElement === glCanvas);
  camState.pointerLocked = isPL;
  if (!isPL) camState.mouseLocked = false;
  updateCamModeHUD();
});

document.addEventListener('fullscreenchange', () => {
  if (typeof mobileControls !== 'undefined' && mobileControls.syncUtilLabels) {
    mobileControls.syncUtilLabels();
  } else {
    const btn = document.getElementById('btnFullscreen');
    if (btn) btn.textContent = document.fullscreenElement ? '退出全屏 (F11)' : '全屏 (F11)';
  }
  handleResize();
});

window.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });

window.addEventListener('mousemove', (e) => {
  if (game.mode !== 'playing' || getMe().state === ST.DEAD) return;
  if (!camState.targetLocked && (camState.pointerLocked || camState.mouseLocked)) {
    const mx = clamp(e.movementX || 0, -120, 120);
    const my = clamp(e.movementY || 0, -120, 120);
    camState.freeYaw = normAngle(camState.freeYaw - mx * camState.sensitivity);
    camState.freePitch = clamp(camState.freePitch + my * camState.sensitivity * 0.78, -0.18, 0.96);
  }
});

window.addEventListener('wheel', (e) => {
  if (game.mode !== 'playing' || getMe().state === ST.DEAD) return;
  e.preventDefault();
  const dir = Math.sign(e.deltaY);
  if (dir !== 0) {
    camState.zoomDist = clamp(camState.zoomDist + dir * 0.58, 3.4, 11.8);
    updateCamModeHUD();
    if (typeof tutorial !== 'undefined' && tutorial.active) tutorial.onEvent('zoom');
  }
}, { passive: false });

window.addEventListener('keydown', (e) => {
  if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
  const code = e.code;

  if (code === 'F11') {
    e.preventDefault();
    toggleFullscreen();
    return;
  }
  if (code === 'AltLeft' || code === 'AltRight') {
    if (game.mode === 'playing') {
      e.preventDefault();
      if (!e.repeat) setMouseLock(!camState.mouseLocked);
    }
    return;
  }

  if (e.repeat) return;
  keys[code] = true;

  if (code === 'Escape' || code === 'KeyP') {
    if (game.mode === 'playing' || game.mode === 'paused') game.togglePause();
    return;
  }
  if (code === 'KeyM') {
    const m = sfx.toggleMute();
    if (typeof mobileControls !== 'undefined' && mobileControls.syncUtilLabels) mobileControls.syncUtilLabels();
    else document.getElementById('btnSound').textContent = `音效: ${m ? '关' : '开'} (M)`;
    return;
  }
  if (game.mode !== 'playing') return;
  sfx.init();

  if (code === 'Tab') {
    if (!net.active && enemies.length > 1) {
      e.preventDefault();
      cycleLockedEnemy();
    }
    return;
  }

  const aimPayload = camState.targetLocked ? { locked: true } : { freeYaw: camState.freeYaw, locked: false };
  if (net.active) {
    if (code === 'KeyQ') {
      net.holdingHeavyLocal = false;
      net.send({ type: 'input', action: 'switch_weapon', ...aimPayload });
    } else if (code === 'KeyE') {
      net.holdingHeavyLocal = false;
      net.send({ type: 'input', action: 'skill', ...aimPayload });
    } else if (code === 'Space') { e.preventDefault(); net.send({ type: 'input', action: 'parry', ...aimPayload }); }
    else if (code === 'KeyF') { net.send({ type: 'input', action: 'exec' }); }
    else if (code === 'ShiftLeft' || code === 'ShiftRight') {
      e.preventDefault();
      const mf = (keys['KeyW'] ? 1 : 0) - (keys['KeyS'] ? 1 : 0);
      const mr = (keys['KeyD'] ? 1 : 0) - (keys['KeyA'] ? 1 : 0);
      net.holdingHeavyLocal = false;
      net.send({ type: 'input', action: 'dash', mf, mr, ...aimPayload });
    } else if (code === 'KeyJ') { net.send({ type: 'input', action: 'feint', ...aimPayload }); }
    else if (code === 'KeyK') { net.holdingHeavyLocal = true; net.send({ type: 'input', action: 'heavy_down', ...aimPayload }); }
    return;
  }

  const targetOpp = getActiveTarget();
  if (code === 'KeyQ') {
    player.startWeaponSwitch(targetOpp);
  } else if (code === 'KeyE') {
    player.useSkill(targetOpp);
  } else if (code === 'Space') {
    e.preventDefault();
    if (player.startParry(targetOpp)) {
      noteAllAIs('parry');
    } else {
      player.parryBuffer = 0.16;
    }
  } else if (code === 'KeyF') {
    player.tryExecution(targetOpp);
  } else if (code === 'ShiftLeft' || code === 'ShiftRight') {
    e.preventDefault();
    const mf = (keys['KeyW'] ? 1 : 0) - (keys['KeyS'] ? 1 : 0);
    const mr = (keys['KeyD'] ? 1 : 0) - (keys['KeyA'] ? 1 : 0);
    player.startDash(targetOpp, mf, mr);
  } else if (code === 'KeyJ') {
    if (player.startFeint(targetOpp)) noteAllAIs('feint');
  } else if (code === 'KeyK') {
    if (player.startHeavyPress(targetOpp)) noteAllAIs('heavy');
  } else if (code === 'KeyC') {
    // Keyboard fallback to adjust camera zoom (handy for trackpads in Tutorial Step 1!)
    camState.zoomDist = camState.zoomDist > 7.2 ? 5.6 : 7.8;
    updateCamModeHUD();
    if (typeof tutorial !== 'undefined' && tutorial.active) tutorial.onEvent('zoom');
  }
});

window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if (game.mode === 'playing' && e.code === 'KeyK') {
    const aimPayload = camState.targetLocked ? { locked: true } : { freeYaw: camState.freeYaw, locked: false };
    if (net.active) { net.holdingHeavyLocal = false; net.send({ type: 'input', action: 'heavy_up', ...aimPayload }); }
    else player.releaseHeavy(getActiveTarget());
  }
});

window.addEventListener('mousedown', (e) => {
  if (game.mode !== 'playing') return;
  if (typeof mobileControls !== 'undefined' && (mobileControls.enabled || mobileControls.isTouchRecent())) return;
  if (e.target && e.target.closest && (e.target.closest('button') || e.target.closest('input') || e.target.closest('select') || e.target.closest('#tutorialPanel') || e.target.closest('#tutorialDrawer') || e.target.closest('#touchControls') || e.target.closest('#rotateOverlay'))) return;
  sfx.init();
  if (e.button === 1) {
    e.preventDefault();
    toggleTargetLock();
    return;
  }
  const aimPayload = camState.targetLocked ? { locked: true } : { freeYaw: camState.freeYaw, locked: false };
  if (net.active) {
    if (e.button === 0) net.send({ type: 'input', action: 'feint', ...aimPayload });
    else if (e.button === 2) { net.holdingHeavyLocal = true; net.send({ type: 'input', action: 'heavy_down', ...aimPayload }); }
    return;
  }
  const targetOpp = getActiveTarget();
  if (e.button === 0) {
    if (player.startFeint(targetOpp)) noteAllAIs('feint');
  } else if (e.button === 2) {
    if (player.startHeavyPress(targetOpp)) noteAllAIs('heavy');
  }
});

window.addEventListener('mouseup', (e) => {
  if (game.mode !== 'playing') return;
  if (typeof mobileControls !== 'undefined' && (mobileControls.enabled || mobileControls.isTouchRecent())) return;
  if (e.button === 2) {
    const aimPayload = camState.targetLocked ? { locked: true } : { freeYaw: camState.freeYaw, locked: false };
    if (net.active) { net.holdingHeavyLocal = false; net.send({ type: 'input', action: 'heavy_up', ...aimPayload }); }
    else player.releaseHeavy(getActiveTarget());
  }
});

window.addEventListener('blur', () => {
  for (const k in keys) keys[k] = false;
  setMouseLock(false);
  if (typeof mobileControls !== 'undefined') mobileControls.resetTouches();
  if (net.active) {
    net.send({ type: 'input', action: 'move', f: 0, r: 0 });
    if (net.holdingHeavyLocal) { net.holdingHeavyLocal = false; net.send({ type: 'input', action: 'heavy_up' }); }
  } else if (player.holdingHeavy) {
    player.releaseHeavy(getActiveTarget());
  }
  sfx.stopChargeHum();
});

// Start Overlay Mode Tabs & LAN Lobby Buttons
document.getElementById('tabLan').addEventListener('click', () => {
  document.getElementById('tabLan').classList.add('active');
  document.getElementById('tabSolo').classList.remove('active');
  document.getElementById('panelLan').style.display = '';
  document.getElementById('panelSolo').style.display = 'none';
});
document.getElementById('tabSolo').addEventListener('click', () => {
  document.getElementById('tabSolo').classList.add('active');
  document.getElementById('tabLan').classList.remove('active');
  document.getElementById('panelSolo').style.display = '';
  document.getElementById('panelLan').style.display = 'none';
});
document.getElementById('lanShareSelect').addEventListener('change', (e) => {
  try { localStorage.setItem('wuxia_lan_url', e.target.value); } catch {}
});
document.getElementById('btnCopyUrl').addEventListener('click', (e) => {
  const sel = document.getElementById('lanShareSelect');
  const txt = sel ? sel.value : location.origin;
  const done = () => {
    e.target.textContent = '已复制!';
    setTimeout(() => { e.target.textContent = '复制地址'; }, 1400);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(txt).then(done).catch(() => {
      const ta = document.createElement('textarea');
      ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch {}
      document.body.removeChild(ta);
      done();
    });
  } else {
    const ta = document.createElement('textarea');
    ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch {}
    document.body.removeChild(ta);
    done();
  }
});
document.getElementById('btnCreateRoom').addEventListener('click', () => {
  sfx.init();
  const name = document.getElementById('lanNameInput').value.trim() || '流云侠客';
  net.setError('');
  net.send({ type: 'create_room', name });
});
document.getElementById('btnJoinRoom').addEventListener('click', () => {
  sfx.init();
  const roomId = document.getElementById('lanRoomInput').value.trim();
  const name = document.getElementById('lanNameInput').value.trim() || '断岳侠客';
  if (!roomId) { net.setError('请输入4位房间号'); return; }
  net.setError('');
  net.send({ type: 'join_room', roomId, name });
});
document.getElementById('btnRefreshRooms').addEventListener('click', () => net.send({ type: 'list_rooms' }));
document.getElementById('btnReady').addEventListener('click', () => { sfx.init(); net.send({ type: 'toggle_ready' }); });
document.getElementById('btnStartNow').addEventListener('click', () => { sfx.init(); net.send({ type: 'start_now' }); });
document.getElementById('btnSwapRole').addEventListener('click', () => net.send({ type: 'swap_role' }));
document.getElementById('btnLeaveRoom').addEventListener('click', () => net.send({ type: 'leave_room' }));

// LAN Room Map & E-Skill Selector Bindings
document.querySelectorAll('.lan-map-btn[data-map]').forEach(btn => {
  btn.addEventListener('click', () => {
    const mapId = btn.dataset.map;
    if (!MAPS[mapId]) return;
    net.send({ type: 'set_map', mapId });
  });
});
document.querySelectorAll('.lan-skill-btn[data-skill]').forEach(btn => {
  btn.addEventListener('click', () => {
    const skillId = btn.dataset.skill;
    if (!SKILLS[skillId]) return;
    net.send({ type: 'set_skill', skillId });
  });
});

// Solo Map & E-Skill Selector Bindings (with live 3D map preview behind overlay!)
document.querySelectorAll('.map-btn[data-map]').forEach(btn => {
  btn.addEventListener('click', () => {
    const mapId = btn.dataset.map;
    if (!MAPS[mapId]) return;
    document.querySelectorAll('.map-btn[data-map]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    game.mapId = mapId;
    initAmbientParticles(mapId);
  });
});
document.querySelectorAll('.skill-btn[data-skill]').forEach(btn => {
  btn.addEventListener('click', () => {
    const skillId = btn.dataset.skill;
    if (!SKILLS[skillId]) return;
    document.querySelectorAll('.skill-btn[data-skill]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    game.selectedSkill = skillId;
    player.setSkill(skillId);
    const sd = document.getElementById('skillDescText');
    if (sd) sd.textContent = SKILLS[skillId].desc;
  });
});

// Solo & Common UI Button Bindings
document.querySelectorAll('.diff-btn[data-diff]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.diff-btn[data-diff]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    aiBrain.difficulty = btn.dataset.diff;
    const desc = document.getElementById('modeDescText');
    if (desc && MODE_DESCS[btn.dataset.diff]) desc.textContent = MODE_DESCS[btn.dataset.diff];
  });
});
document.getElementById('btnStart').addEventListener('click', () => {
  net.active = false;
  game.startMatch();
});
const btnStartTutorial = document.getElementById('btnStartTutorial');
if (btnStartTutorial) {
  btnStartTutorial.addEventListener('click', () => game.startTutorial(0));
}
const btnTutPrev = document.getElementById('btnTutPrev');
if (btnTutPrev) btnTutPrev.addEventListener('click', (e) => { e.currentTarget.blur(); tutorial.prevStep(); });
const btnTutNext = document.getElementById('btnTutNext');
if (btnTutNext) btnTutNext.addEventListener('click', (e) => { e.currentTarget.blur(); tutorial.nextStep(true); });
const btnTutReset = document.getElementById('btnTutReset');
if (btnTutReset) btnTutReset.addEventListener('click', (e) => { e.currentTarget.blur(); tutorial.loadStep(tutorial.stepIdx, true); });
const btnTutList = document.getElementById('btnTutList');
if (btnTutList) btnTutList.addEventListener('click', (e) => { e.currentTarget.blur(); tutorial.toggleDrawer(); });
const btnTutDrawerClose = document.getElementById('btnTutDrawerClose');
if (btnTutDrawerClose) btnTutDrawerClose.addEventListener('click', (e) => { e.currentTarget.blur(); tutorial.toggleDrawer(false); });
document.getElementById('btnFullscreen').addEventListener('click', (e) => { e.currentTarget.blur(); toggleFullscreen(); });
document.getElementById('btnResume').addEventListener('click', (e) => { e.currentTarget.blur(); game.togglePause(); });
document.getElementById('btnPause').addEventListener('click', (e) => { e.currentTarget.blur(); game.togglePause(); });
document.getElementById('btnRestart').addEventListener('click', (e) => {
  e.currentTarget.blur();
  if (net.active) { net.send({ type: 'leave_room' }); net.returnToLobby(); }
  else game.returnToMainMenu();
});
document.getElementById('btnPauseRestart').addEventListener('click', (e) => {
  e.currentTarget.blur();
  if (net.active) { net.send({ type: 'leave_room' }); net.returnToLobby(); }
  else game.returnToMainMenu();
});
document.getElementById('btnRematch').addEventListener('click', (e) => {
  e.currentTarget.blur();
  if (net.active) net.send({ type: 'request_rematch' });
  else game.returnToMainMenu();
});
document.getElementById('btnBackTitle').addEventListener('click', () => {
  if (net.active) {
    net.send({ type: 'leave_room' });
    net.returnToLobby();
  } else {
    game.returnToMainMenu();
  }
});
document.getElementById('btnSound').addEventListener('click', (e) => {
  e.currentTarget.blur();
  const m = sfx.toggleMute();
  if (typeof mobileControls !== 'undefined' && mobileControls.syncUtilLabels) mobileControls.syncUtilLabels();
  else document.getElementById('btnSound').textContent = `音效: ${m ? '关' : '开'} (M)`;
});

