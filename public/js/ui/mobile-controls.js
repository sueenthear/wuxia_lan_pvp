'use strict';

/**
 * 剑影无双 v7.1 · 设备自动检测 & 王者荣耀风格 MOBA 虚拟摇杆 / 技能按键控制模块
 * 支持多点触控独立 pointerId（左手移动 + 右手连招/长按蓄力 + 蓄转闪）、单指自由镜头拖拽与双指捏合缩放
 */

const mobileControls = {
  isMobileDevice: false,
  enabled: false,
  dismissedPortrait: false,

  // 左侧虚拟摇杆归一化输出（joyF: 前+1/后-1, joyR: 右+1/左-1）
  joyF: 0,
  joyR: 0,
  joyPointerId: null,
  joyCenterX: 0,
  joyCenterY: 0,
  joyMaxRadius: 44,

  // 右手蓄劲长按独立追踪（支持单指「按住蓄劲→滑至滑步松手」断蓄，以及多指点滑步「蓄转闪」）
  heavyPointerId: null,
  heavyDragToDash: false,

  // 画布单指自由视角拖拽 & 双指捏合缩放
  camPointers: new Map(),
  pinchPrevDist: null,

  // 防止触屏浏览器触发延迟模拟 mousedown 双重出招
  lastTouchTs: -9999,

  // HUD 脏检查缓存（避免 60Hz 重复重写 SVG DOM）
  _lastWeapon: null,
  _lastSkill: null,
  _zoomCycleIdx: 0,

  els: {},

  detectDevice() {
    const ua = navigator.userAgent || '';
    const uaMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|HarmonyOS|Mobile|Tablet/i.test(ua);
    const isIpadOS = (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);
    const coarseNoHover = !!(window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches);
    return !!(uaMobile || isIpadOS || coarseNoHover);
  },

  resolveInitialEnabled() {
    const params = new URLSearchParams(location.search || '');
    const q = params.get('mobile');
    if (q === '1' || q === 'true') return true;
    if (q === '0' || q === 'false') return false;
    try {
      const saved = localStorage.getItem('wuxia_touch_mode');
      if (saved === 'on') return true;
      if (saved === 'off') return false;
    } catch (_) {}
    return this.isMobileDevice;
  },

  isTouchRecent() {
    return (performance.now() - this.lastTouchTs) < 650;
  },

  setEnabled(flag, persist = false) {
    this.enabled = !!flag;
    document.body.classList.toggle('is-mobile', this.enabled);
    if (!this.enabled) {
      this.resetTouches();
    } else if (camState.mouseLocked || camState.pointerLocked) {
      setMouseLock(false);
    }
    if (persist) {
      try { localStorage.setItem('wuxia_touch_mode', this.enabled ? 'on' : 'off'); } catch (_) {}
    }
    if (this.els.btnTouchToggle) {
      this.els.btnTouchToggle.textContent = `触屏: ${this.enabled ? '开' : '关'}`;
      this.els.btnTouchToggle.classList.toggle('active', this.enabled);
    }
    this.syncUtilLabels();
    if (this.els.deviceBadge) {
      if (this.enabled) {
        this.els.deviceBadge.textContent = this.isMobileDevice
          ? '已检测触屏设备 · MOBA虚拟按键已启用（点此切换键鼠）'
          : '已启用触屏按键预览 · MOBA布局（点此切回键鼠）';
        this.els.deviceBadge.classList.add('mobile-on');
      } else {
        this.els.deviceBadge.textContent = this.isMobileDevice
          ? '触屏按键已关闭（点此重新开启）'
          : '桌面键鼠模式（点此预览手机端虚拟按键）';
        this.els.deviceBadge.classList.remove('mobile-on');
      }
    }
    if (this.els.hintFoot) {
      this.els.hintFoot.textContent = this.enabled
        ? '左手摇杆移动 · 右下虚招/蓄劲(长按剑气·滑至滑步松手断蓄)/招架/滑步/E秘技/Q切兵 · 敌破定弹出破击 · 画布双指缩放'
        : 'Q=切换流云剑/惊魂枪 · E=施展自选秘技 · 左键=虚招 · 右键=蓄劲(1.5×破虚)/剑气/枪贯穿 · 空格=招架 · Shift=滑步 · F=破击 · Alt=锁鼠 · 中键=自由视角 · F11=全屏';
    }
    this.updateRotateOverlay();
    if (typeof tutorial !== 'undefined' && tutorial.active) tutorial.syncUI();
    if (typeof handleResize === 'function') handleResize();
  },

  syncUtilLabels() {
    const fsBtn = document.getElementById('btnFullscreen');
    const sndBtn = document.getElementById('btnSound');
    const pauseBtn = document.getElementById('btnPause');
    const restartBtn = document.getElementById('btnRestart');
    const isFs = !!document.fullscreenElement;
    const isMuted = (typeof sfx !== 'undefined' && sfx.muted);
    if (this.enabled) {
      if (fsBtn) fsBtn.textContent = isFs ? '退全屏' : '全屏';
      if (sndBtn) sndBtn.textContent = `音效:${isMuted ? '关' : '开'}`;
      if (pauseBtn) pauseBtn.textContent = '暂停';
      if (restartBtn) restartBtn.textContent = '主界面';
    } else {
      if (fsBtn) fsBtn.textContent = isFs ? '退出全屏 (F11)' : '全屏 (F11)';
      if (sndBtn) sndBtn.textContent = `音效: ${isMuted ? '关' : '开'} (M)`;
      if (pauseBtn) pauseBtn.textContent = '暂停 (Esc)';
      if (restartBtn) restartBtn.textContent = '返回主界面';
    }
  },

  toggleEnabled() {
    this.setEnabled(!this.enabled, true);
  },

  updateRotateOverlay() {
    const ov = this.els.rotateOverlay;
    if (!ov) return;
    const isPortrait = (window.innerHeight > window.innerWidth * 1.05);
    const shouldShow = this.enabled && !this.dismissedPortrait && isPortrait;
    ov.classList.toggle('show', shouldShow);
  },

  resetTouches() {
    this.joyPointerId = null;
    this.joyF = 0;
    this.joyR = 0;
    if (this.els.vJoyKnob) {
      this.els.vJoyKnob.style.transform = 'translate3d(0px, 0px, 0)';
    }
    if (this.els.vJoyBase) {
      this.els.vJoyBase.style.transform = 'translate3d(0px, 0px, 0)';
      this.els.vJoyBase.classList.remove('active');
    }
    if (this.heavyPointerId !== null) {
      this.heavyPointerId = null;
      this.heavyDragToDash = false;
      if (this.els.btnHeavy) this.els.btnHeavy.classList.remove('pressed', 'holding', 'cancel-armed');
      if (this.els.btnDash) this.els.btnDash.classList.remove('cancel-hint', 'cancel-armed');
      if (game.mode === 'playing') {
        this.triggerAction('heavy_up');
      }
    }
    this.heavyDragToDash = false;
    this.camPointers.clear();
    this.pinchPrevDist = null;
    if (typeof camState !== 'undefined') {
      camState.freeYawVel = 0;
      camState.freePitchVel = 0;
    }
    const btns = [
      this.els.btnFeint, this.els.btnDash, this.els.btnHeavy,
      this.els.btnParry, this.els.btnSkill, this.els.btnSwitch, this.els.btnExec
    ];
    for (const b of btns) {
      if (b) b.classList.remove('pressed', 'holding', 'cancel-hint', 'cancel-armed');
    }
  },

  aimPayload() {
    return camState.targetLocked ? { locked: true } : { freeYaw: camState.freeYaw, locked: false };
  },

  getCombinedMove() {
    const kf = (keys['KeyW'] ? 1 : 0) - (keys['KeyS'] ? 1 : 0);
    const kr = (keys['KeyD'] ? 1 : 0) - (keys['KeyA'] ? 1 : 0);
    let f = clamp(kf + this.joyF, -1, 1);
    let r = clamp(kr + this.joyR, -1, 1);
    const len = Math.hypot(f, r);
    if (len > 1) { f /= len; r /= len; }
    return { f, r };
  },

  triggerAction(action) {
    if (game.mode !== 'playing') return;
    sfx.init();
    const aim = this.aimPayload();

    if (net.active) {
      if (action === 'feint') {
        net.send({ type: 'input', action: 'feint', ...aim });
      } else if (action === 'heavy_down') {
        net.holdingHeavyLocal = true;
        net.send({ type: 'input', action: 'heavy_down', ...aim });
      } else if (action === 'heavy_up') {
        if (net.holdingHeavyLocal) {
          net.holdingHeavyLocal = false;
          net.send({ type: 'input', action: 'heavy_up', ...aim });
        }
      } else if (action === 'parry') {
        net.send({ type: 'input', action: 'parry', ...aim });
      } else if (action === 'dash') {
        const mv = this.getCombinedMove();
        net.holdingHeavyLocal = false;
        net.send({ type: 'input', action: 'dash', mf: +mv.f.toFixed(2), mr: +mv.r.toFixed(2), ...aim });
      } else if (action === 'skill') {
        net.holdingHeavyLocal = false;
        net.send({ type: 'input', action: 'skill', ...aim });
      } else if (action === 'switch_weapon') {
        net.holdingHeavyLocal = false;
        net.send({ type: 'input', action: 'switch_weapon', ...aim });
      } else if (action === 'exec') {
        net.send({ type: 'input', action: 'exec' });
      }
      return;
    }

    const targetOpp = getActiveTarget();
    if (action === 'feint') {
      if (player.startFeint(targetOpp)) noteAllAIs('feint');
    } else if (action === 'heavy_down') {
      if (player.startHeavyPress(targetOpp)) noteAllAIs('heavy');
    } else if (action === 'heavy_up') {
      player.releaseHeavy(targetOpp);
    } else if (action === 'parry') {
      if (player.startParry(targetOpp)) {
        noteAllAIs('parry');
      } else {
        player.parryBuffer = 0.16;
      }
    } else if (action === 'dash') {
      const mv = this.getCombinedMove();
      return player.startDash(targetOpp, mv.f, mv.r);
    } else if (action === 'skill') {
      player.useSkill(targetOpp);
    } else if (action === 'switch_weapon') {
      player.startWeaponSwitch(targetOpp);
    } else if (action === 'exec') {
      player.tryExecution(targetOpp);
    }
  },

  _flushLanMove(force = false) {
    if (!net.active || game.mode !== 'playing') return;
    const now = performance.now();
    const mv = this.getCombinedMove();
    const mf = Math.round(mv.f * 20) / 20;
    const mr = Math.round(mv.r * 20) / 20;
    const fy = camState.targetLocked ? null : +camState.freeYaw.toFixed(3);
    const lastFy = (net.lastMoveSent.fy === undefined ? null : net.lastMoveSent.fy);
    const changed = (mf !== net.lastMoveSent.f || mr !== net.lastMoveSent.r || fy !== lastFy);
    const startOrStop = ((mf === 0 && mr === 0) !== (net.lastMoveSent.f === 0 && net.lastMoveSent.r === 0));
    if (!force && !startOrStop && (!changed || (now - net.lastMoveSent.t < 35))) return;
    if (!force && !changed) return;
    net.lastMoveSent = { f: mf, r: mr, fy, t: now };
    net.send(camState.targetLocked
      ? { type: 'input', action: 'move', f: mf, r: mr, locked: true }
      : { type: 'input', action: 'move', f: mf, r: mr, freeYaw: camState.freeYaw, locked: false });
  },

  _bindJoystick() {
    const zone = this.els.vJoyZone;
    const base = this.els.vJoyBase;
    const knob = this.els.vJoyKnob;
    if (!zone || !base || !knob) return;

    let activeScale = 1;

    const updateStick = (clientX, clientY) => {
      const dx = clientX - this.joyCenterX;
      const dy = clientY - this.joyCenterY;
      const dist = Math.hypot(dx, dy);
      const maxR = this.joyMaxRadius * activeScale;
      const clamped = Math.min(dist, maxR);
      const ang = dist > 0.001 ? Math.atan2(dy, dx) : 0;
      const kx = (Math.cos(ang) * clamped) / activeScale;
      const ky = (Math.sin(ang) * clamped) / activeScale;
      knob.style.transform = `translate3d(${kx.toFixed(1)}px, ${ky.toFixed(1)}px, 0)`;

      const norm = maxR > 0 ? (clamped / maxR) : 0;
      if (norm < 0.12) {
        this.joyF = 0;
        this.joyR = 0;
      } else {
        const scaled = (norm - 0.12) / 0.88;
        this.joyR = Math.cos(ang) * scaled;
        this.joyF = -Math.sin(ang) * scaled;
      }
      this._flushLanMove(false);
    };

    const releaseStick = (e) => {
      if (this.joyPointerId === null || e.pointerId !== this.joyPointerId) return;
      this.joyPointerId = null;
      this.joyF = 0;
      this.joyR = 0;
      knob.style.transform = 'translate3d(0px, 0px, 0)';
      base.style.transform = 'translate3d(0px, 0px, 0)';
      base.classList.remove('active');
      this._flushLanMove(true);
    };

    zone.addEventListener('pointerdown', (e) => {
      if (!this.enabled || game.mode !== 'playing') return;
      if (e.pointerType === 'touch') this.lastTouchTs = performance.now();
      e.preventDefault();
      e.stopPropagation();
      if (this.joyPointerId !== null) return;
      this.joyPointerId = e.pointerId;
      try { zone.setPointerCapture(e.pointerId); } catch (_) {}

      // 经典 MOBA 轻跟随摇杆：适配缩放比例，摇杆基座柔和微移至落指点附近，松手回位
      const zRect = zone.getBoundingClientRect();
      activeScale = clamp((zRect.width || 176) / 176, 0.5, 1.5);
      const baseDefaultX = zRect.left + 84 * activeScale;
      const baseDefaultY = zRect.bottom - 82 * activeScale;
      const offX = clamp(e.clientX - baseDefaultX, -24 * activeScale, 30 * activeScale);
      const offY = clamp(e.clientY - baseDefaultY, -30 * activeScale, 20 * activeScale);
      this.joyCenterX = baseDefaultX + offX;
      this.joyCenterY = baseDefaultY + offY;
      base.style.transform = `translate3d(${(offX / activeScale).toFixed(1)}px, ${(offY / activeScale).toFixed(1)}px, 0)`;
      base.classList.add('active');
      sfx.init();
      updateStick(e.clientX, e.clientY);
    });

    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.joyPointerId) return;
      if (e.pointerType === 'touch') this.lastTouchTs = performance.now();
      e.preventDefault();
      updateStick(e.clientX, e.clientY);
    });

    zone.addEventListener('pointerup', releaseStick);
    zone.addEventListener('pointercancel', releaseStick);
    zone.addEventListener('lostpointercapture', releaseStick);
  },

  _bindTapButton(el, action) {
    if (!el) return;
    el.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      if (e.pointerType === 'touch') this.lastTouchTs = performance.now();
      e.preventDefault();
      e.stopPropagation();
      el.classList.add('pressed');
      this.triggerAction(action);
    });
    const clear = () => el.classList.remove('pressed');
    el.addEventListener('pointerup', clear);
    el.addEventListener('pointercancel', clear);
    el.addEventListener('pointerleave', clear);
  },

  _isPointOverDash(clientX, clientY) {
    const dashBtn = this.els.btnDash;
    if (!dashBtn) return false;
    const r = dashBtn.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const cx = r.left + r.width * 0.5;
    const cy = r.top + r.height * 0.5;
    // 略微扩大滑步按键命中半径（1.24x），确保手感顺滑且不侵入蓄劲按键本体
    const hitR = Math.max(r.width, r.height) * 0.62;
    return Math.hypot(clientX - cx, clientY - cy) <= hitR;
  },

  _bindHeavyButton() {
    const el = this.els.btnHeavy;
    const dashBtn = this.els.btnDash;
    if (!el) return;

    const updateDragState = (overDash) => {
      this.heavyDragToDash = !!overDash;
      el.classList.toggle('cancel-armed', this.heavyDragToDash);
      if (dashBtn) dashBtn.classList.toggle('cancel-armed', this.heavyDragToDash);
      const me = getMe();
      const canDashNow = !!(me && me.dashCharges > 0);
      if (this.els.dashSub) {
        if (this.heavyDragToDash && canDashNow) this.els.dashSub.textContent = '松手断蓄!';
        else if (this.heavyPointerId !== null && canDashNow) this.els.dashSub.textContent = '滑此断蓄';
        else this.els.dashSub.textContent = '闪避';
      }
      if (this.els.heavySub && me && me.state === ST.HEAVY_CHARGE) {
        if (this.heavyDragToDash && canDashNow) {
          this.els.heavySub.textContent = '松手滑步!';
        } else {
          this.els.heavySub.textContent = me.getScaledQiDamage().isFull ? '满蓄!' : '蓄力中';
        }
      }
    };

    const releaseHeavy = (e) => {
      if (this.heavyPointerId === null || e.pointerId !== this.heavyPointerId) return;
      if (e.pointerType === 'touch') this.lastTouchTs = performance.now();
      const hasCoords = (typeof e.clientX === 'number' && typeof e.clientY === 'number' && (e.clientX !== 0 || e.clientY !== 0));
      const overDash = (e.type === 'pointerup') && (hasCoords ? this._isPointOverDash(e.clientX, e.clientY) : this.heavyDragToDash);

      this.heavyPointerId = null;
      this.heavyDragToDash = false;
      el.classList.remove('pressed', 'holding', 'cancel-armed');
      if (dashBtn) dashBtn.classList.remove('cancel-hint', 'cancel-armed');

      if (overDash && game.mode === 'playing') {
        const me = getMe();
        const isChargingNow = (me && me.state === ST.HEAVY_CHARGE) || (net.active && net.holdingHeavyLocal);
        if (isChargingNow) {
          if (net.active) {
            if (me && me.dashCharges > 0 && me.dashInterval <= 0) {
              this.triggerAction('dash');
            } else {
              this.triggerAction('heavy_up');
            }
          } else {
            // 触发滑步打断蓄力；若滑步刚好无储能/连闪间隔中，则安全释放避免卡在蓄力状态
            const dashed = this.triggerAction('dash');
            if (!dashed) this.triggerAction('heavy_up');
          }
          return;
        }
      }
      this.triggerAction('heavy_up');
    };

    el.addEventListener('pointerdown', (e) => {
      if (!this.enabled || game.mode !== 'playing') return;
      if (e.pointerType === 'touch') this.lastTouchTs = performance.now();
      e.preventDefault();
      e.stopPropagation();
      if (this.heavyPointerId !== null) return;
      this.heavyPointerId = e.pointerId;
      this.heavyDragToDash = false;
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
      el.classList.add('pressed', 'holding');
      if (dashBtn) dashBtn.classList.add('cancel-hint');
      this.triggerAction('heavy_down');
    });

    el.addEventListener('pointermove', (e) => {
      if (this.heavyPointerId === null || e.pointerId !== this.heavyPointerId) return;
      if (e.pointerType === 'touch') this.lastTouchTs = performance.now();
      e.preventDefault();
      const me = getMe();
      const canSlideCancel = (me && me.state === ST.HEAVY_CHARGE) || (net.active && net.holdingHeavyLocal);
      updateDragState(canSlideCancel && this._isPointOverDash(e.clientX, e.clientY));
    });

    el.addEventListener('pointerup', releaseHeavy);
    el.addEventListener('pointercancel', releaseHeavy);
    el.addEventListener('lostpointercapture', releaseHeavy);
  },

  _bindCanvasGestures() {
    const canvas = document.getElementById('glCanvas');
    if (!canvas) return;

    const getPinchDist = () => {
      if (this.camPointers.size < 2) return null;
      const pts = Array.from(this.camPointers.values());
      return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    };

    canvas.addEventListener('pointerdown', (e) => {
      if (!this.enabled || game.mode !== 'playing') return;
      if (e.pointerType === 'touch') this.lastTouchTs = performance.now();
      // 允许触屏单指/双指以及触屏预览模式下鼠标拖拽画布控制镜头
      e.preventDefault();
      camState.freeYawVel = 0;
      camState.freePitchVel = 0;
      this.camPointers.set(e.pointerId, {
        x: e.clientX, y: e.clientY,
        t: performance.now(), vyaw: 0, vpitch: 0
      });
      if (this.camPointers.size >= 2) {
        this.pinchPrevDist = getPinchDist();
      }
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!this.enabled || !this.camPointers.has(e.pointerId)) return;
      if (e.pointerType === 'touch') this.lastTouchTs = performance.now();
      if (game.mode !== 'playing' || getMe().state === ST.DEAD) return;

      const prev = this.camPointers.get(e.pointerId);
      const now = performance.now();
      const dtSec = clamp((now - prev.t) / 1000, 0.008, 0.08);
      const dx = clamp(e.clientX - prev.x, -110, 110);
      const dy = clamp(e.clientY - prev.y, -110, 110);
      prev.x = e.clientX;
      prev.y = e.clientY;
      prev.t = now;

      const refSpan = clamp(Math.min(window.innerWidth || 390, window.innerHeight || 390), 320, 900);

      if (this.camPointers.size >= 2) {
        const curDist = getPinchDist();
        if (this.pinchPrevDist !== null && curDist !== null) {
          const delta = curDist - this.pinchPrevDist;
          if (Math.abs(delta) > 1.2) {
            camState.zoomDist = clamp(camState.zoomDist - delta * (10.5 / refSpan), 3.4, 11.8);
            this.pinchPrevDist = curDist;
            updateCamModeHUD();
            if (typeof tutorial !== 'undefined' && tutorial.active) tutorial.onEvent('zoom');
          }
        }
      } else if (!camState.targetLocked) {
        // 屏幕自适应灵敏度 + 速度估计（松手后自动衔接平滑惯性滑行）
        const dYaw = -dx * (2.65 / refSpan);
        const dPitch = dy * (1.95 / refSpan);
        camState.freeYaw = normAngle(camState.freeYaw + dYaw);
        camState.freePitch = clamp(camState.freePitch + dPitch, -0.16, 0.94);
        prev.vyaw = lerp(prev.vyaw, dYaw / dtSec, 0.55);
        prev.vpitch = lerp(prev.vpitch, dPitch / dtSec, 0.55);
      } else {
        // 锁定模式下支持单指轻滑微调水平观察角（松手片刻后自动回正，方便手机端避开遮挡）
        const dBias = -dx * (1.85 / refSpan);
        camState.manualYawBias = clamp(camState.manualYawBias + dBias, -0.92, 0.92);
        camState.manualYawBiasHold = 0.72;
      }
    });

    const endCamPointer = (e) => {
      if (!this.camPointers.has(e.pointerId)) return;
      const prev = this.camPointers.get(e.pointerId);
      const wasSingle = (this.camPointers.size === 1);
      this.camPointers.delete(e.pointerId);
      if (wasSingle && !camState.targetLocked && prev && (performance.now() - prev.t) < 80) {
        camState.freeYawVel = clamp(prev.vyaw * 0.62, -7.2, 7.2);
        camState.freePitchVel = clamp(prev.vpitch * 0.50, -4.2, 4.2);
      }
      this.pinchPrevDist = this.camPointers.size >= 2 ? getPinchDist() : null;
    };
    canvas.addEventListener('pointerup', endCamPointer);
    canvas.addEventListener('pointercancel', endCamPointer);
    canvas.addEventListener('lostpointercapture', endCamPointer);
  },

  init() {
    this.els = {
      touchControls: document.getElementById('touchControls'),
      vJoyZone: document.getElementById('vJoyZone'),
      vJoyBase: document.getElementById('vJoyBase'),
      vJoyKnob: document.getElementById('vJoyKnob'),
      btnFeint: document.getElementById('mBtnFeint'),
      feintSub: document.getElementById('mFeintSub'),
      btnDash: document.getElementById('mBtnDash'),
      dashSub: document.getElementById('mDashSub'),
      dashBadge: document.getElementById('mDashBadge'),
      dashMask: document.getElementById('mDashMask'),
      btnHeavy: document.getElementById('mBtnHeavy'),
      heavySub: document.getElementById('mHeavySub'),
      heavyRing: document.getElementById('mHeavyRingArc'),
      btnParry: document.getElementById('mBtnParry'),
      parryLabel: document.getElementById('mParryLabel'),
      btnSkill: document.getElementById('mBtnSkill'),
      skillIcon: document.getElementById('mSkillIcon'),
      skillMask: document.getElementById('mSkillMask'),
      skillCd: document.getElementById('mSkillCd'),
      skillBadge: document.getElementById('mSkillBadge'),
      skillName: document.getElementById('mSkillName'),
      btnSwitch: document.getElementById('mBtnSwitch'),
      switchMain: document.getElementById('mSwitchMain'),
      switchSub: document.getElementById('mSwitchSub'),
      switchName: document.getElementById('mSwitchName'),
      btnExec: document.getElementById('mBtnExec'),
      btnLock: document.getElementById('mBtnLock'),
      btnZoom: document.getElementById('mBtnZoom'),
      btnCycle: document.getElementById('mBtnCycle'),
      btnTouchToggle: document.getElementById('btnTouchToggle'),
      deviceBadge: document.getElementById('startDeviceBadge'),
      hintFoot: document.getElementById('startHintFoot'),
      rotateOverlay: document.getElementById('rotateOverlay'),
      btnKeepPortrait: document.getElementById('btnKeepPortrait')
    };

    this.isMobileDevice = this.detectDevice();

    this._bindJoystick();
    this._bindTapButton(this.els.btnFeint, 'feint');
    this._bindTapButton(this.els.btnDash, 'dash');
    this._bindHeavyButton();
    this._bindTapButton(this.els.btnParry, 'parry');
    this._bindTapButton(this.els.btnSkill, 'skill');
    this._bindTapButton(this.els.btnSwitch, 'switch_weapon');
    this._bindTapButton(this.els.btnExec, 'exec');
    this._bindCanvasGestures();

    if (this.els.btnLock) {
      this.els.btnLock.addEventListener('pointerdown', (e) => {
        if (!this.enabled) return;
        if (e.pointerType === 'touch') this.lastTouchTs = performance.now();
        e.preventDefault();
        e.stopPropagation();
        toggleTargetLock();
      });
    }
    if (this.els.btnZoom) {
      const presets = [6.2, 8.4, 4.6];
      this.els.btnZoom.addEventListener('pointerdown', (e) => {
        if (!this.enabled) return;
        if (e.pointerType === 'touch') this.lastTouchTs = performance.now();
        e.preventDefault();
        e.stopPropagation();
        this._zoomCycleIdx = (this._zoomCycleIdx + 1) % presets.length;
        camState.zoomDist = presets[this._zoomCycleIdx];
        updateCamModeHUD();
        if (typeof tutorial !== 'undefined' && tutorial.active) tutorial.onEvent('zoom');
      });
    }
    if (this.els.btnCycle) {
      this.els.btnCycle.addEventListener('pointerdown', (e) => {
        if (!this.enabled) return;
        if (e.pointerType === 'touch') this.lastTouchTs = performance.now();
        e.preventDefault();
        e.stopPropagation();
        cycleLockedEnemy();
      });
    }

    if (this.els.btnTouchToggle) {
      this.els.btnTouchToggle.addEventListener('click', (e) => {
        e.currentTarget.blur();
        this.toggleEnabled();
      });
    }
    if (this.els.deviceBadge) {
      this.els.deviceBadge.addEventListener('click', () => {
        this.toggleEnabled();
      });
    }
    if (this.els.btnKeepPortrait) {
      this.els.btnKeepPortrait.addEventListener('click', () => {
        this.dismissedPortrait = true;
        this.updateRotateOverlay();
      });
    }

    window.addEventListener('resize', () => this.updateRotateOverlay());
    window.addEventListener('orientationchange', () => setTimeout(() => {
      this.updateRotateOverlay();
      if (typeof handleResize === 'function') handleResize();
    }, 120));

    this.setEnabled(this.resolveInitialEnabled(), false);
  },

  syncHUD(me, op, execCand) {
    if (!this.enabled || !me) return;
    const isSpear = me.weapon === WEAPON.SPEAR;

    // 1. 虚招主按钮（普攻大键）动态提示
    if (this.els.btnFeint && this.els.feintSub) {
      const dashFeintReady = (!isSpear && me.dashFeintTimer > 0 && me.state !== ST.FEINT);
      const wrapActive = (me.state === ST.FEINT_WRAP && me.wrapStyle !== 'vault') || me.state === ST.FEINT_C1 || me.state === ST.FEINT_C2;
      if (me.state === ST.PARRY_READY) {
        this.els.feintSub.textContent = '反击!';
      } else if (me.state === ST.THRUST_READY) {
        this.els.feintSub.textContent = isSpear ? '跃砸!' : '突刺!';
      } else if (dashFeintReady) {
        this.els.feintSub.textContent = '疾影刺!';
      } else if (wrapActive) {
        this.els.feintSub.textContent = '绕背连!';
      } else {
        this.els.feintSub.textContent = isSpear ? '刺·连突' : '三连招';
      }
      this.els.btnFeint.classList.toggle('highlight', dashFeintReady || wrapActive || me.state === ST.PARRY_READY || me.state === ST.THRUST_READY);
    }

    // 2. 滑步按钮（1技能位 · 3次储能 · 蓄力拖拽断蓄目标区）
    const holdingHeavyCharge = (this.heavyPointerId !== null && me.state === ST.HEAVY_CHARGE);
    if (this.els.btnDash && this.els.dashBadge && this.els.dashMask) {
      this.els.dashBadge.textContent = `${me.dashCharges}/${COMBAT.DASH_MAX_CHARGES}`;
      const empty = me.dashCharges <= 0;
      const inGap = me.dashInterval > 0 && me.dashCharges > 0;
      const showCancelHint = holdingHeavyCharge && !empty;
      const showCancelArmed = showCancelHint && this.heavyDragToDash;
      this.els.btnDash.classList.toggle('empty', empty);
      this.els.btnDash.classList.toggle('in-gap', inGap);
      this.els.btnDash.classList.toggle('cancel-hint', showCancelHint);
      this.els.btnDash.classList.toggle('cancel-armed', showCancelArmed);
      if (this.els.dashSub) {
        if (showCancelArmed) this.els.dashSub.textContent = '松手断蓄!';
        else if (showCancelHint) this.els.dashSub.textContent = '滑此断蓄';
        else this.els.dashSub.textContent = '闪避';
      }
      if (empty) {
        const pct = clamp(me.dashRecharge / COMBAT.DASH_RECHARGE_TIME, 0, 1) * 100;
        this.els.dashMask.style.clipPath = `inset(${(100 - pct).toFixed(1)}% 0 0 0)`;
      } else if (inGap) {
        const pct = clamp(me.dashInterval / COMBAT.DASH_CHAIN_INTERVAL, 0, 1) * 100;
        this.els.dashMask.style.clipPath = `inset(${(100 - pct).toFixed(1)}% 0 0 0)`;
      } else {
        this.els.dashMask.style.clipPath = 'inset(100% 0 0 0)';
      }
    }

    // 3. 蓄劲 / 长按剑气·贯穿按钮（2技能位 · 环形蓄力条）
    if (this.els.btnHeavy && this.els.heavySub) {
      const charging = me.state === ST.HEAVY_CHARGE;
      const spearInstantReady = (isSpear && me.dashFeintTimer > 0 && me.state !== ST.SPEAR_PIERCE);
      let chargePct = 0;
      let isFull = false;
      if (charging) {
        const qiInfo = me.getScaledQiDamage();
        const maxDur = (typeof me.qiMax === 'function' ? me.qiMax() : COMBAT.QI_CHARGE_MAX) || COMBAT.QI_CHARGE_MAX;
        chargePct = clamp(me.chargeTime / maxDur, 0, 1);
        isFull = qiInfo.isFull;
        if (this.heavyDragToDash && me.dashCharges > 0) {
          this.els.heavySub.textContent = '松手滑步!';
        } else {
          this.els.heavySub.textContent = isFull ? '满蓄!' : '蓄力中';
        }
      } else if (spearInstantReady) {
        this.els.heavySub.textContent = '瞬发贯穿!';
      } else {
        this.els.heavySub.textContent = isSpear ? '长按贯穿' : '长按剑气';
      }
      this.els.btnHeavy.classList.toggle('charging', charging);
      this.els.btnHeavy.classList.toggle('full-charge', charging && isFull);
      this.els.btnHeavy.classList.toggle('dash-ready', spearInstantReady);
      if (!charging) this.els.btnHeavy.classList.remove('cancel-armed');
      if (this.els.heavyRing) {
        const circ = 195; // 2 * PI * 31
        this.els.heavyRing.style.strokeDashoffset = (circ * (1 - chargePct)).toFixed(1);
      }
    }

    // 4. 招架按钮（大招位 · 实时切反击/突刺/跃砸）
    if (this.els.btnParry && this.els.parryLabel) {
      const counterR = me.state === ST.PARRY_READY;
      const thrustR = me.state === ST.THRUST_READY;
      if (counterR) {
        this.els.parryLabel.textContent = '反击!';
      } else if (thrustR) {
        this.els.parryLabel.textContent = isSpear ? '跃砸!' : '突刺!';
      } else {
        this.els.parryLabel.textContent = '招架';
      }
      this.els.btnParry.classList.toggle('counter-ready', counterR);
      this.els.btnParry.classList.toggle('thrust-ready', thrustR);
    }

    // 5. E 秘技按钮（召唤师技能位 · SVG 图标 + 冷却 + 次数）
    if (this.els.btnSkill) {
      const skId = me.skillId || game.selectedSkill || 'poison_dart';
      const skCfg = SKILLS[skId] || SKILLS.poison_dart;
      if (skId !== this._lastSkill) {
        this._lastSkill = skId;
        this.els.btnSkill.dataset.skill = skId;
        if (this.els.skillIcon) this.els.skillIcon.innerHTML = SKILL_ICON_SVG[skId] || SKILL_ICON_SVG.poison_dart;
        if (this.els.skillName) this.els.skillName.textContent = skCfg.name;
      }
      const maxCd = skCfg.cd || 2.0;
      const cd = Math.max(0, me.skillCd || 0);
      const isHeal = skId === 'heal_potion';
      const isQiBreak = skId === 'qi_break';
      const isVoid = skId === 'void_phase';

      if (this.els.skillBadge) {
        if (isHeal) {
          this.els.skillBadge.style.display = '';
          this.els.skillBadge.textContent = `${me.skillUsesLeft}/${COMBAT.SKILL_HEAL_USES}`;
        } else if (isVoid && me.isVoidPhased()) {
          this.els.skillBadge.style.display = '';
          this.els.skillBadge.textContent = `${me.voidPhaseTimer.toFixed(1)}s`;
        } else if (isQiBreak && me.qiBreakWindow > 0 && cd <= 0) {
          this.els.skillBadge.style.display = '';
          this.els.skillBadge.textContent = `${me.qiBreakWindow.toFixed(1)}s`;
        } else {
          this.els.skillBadge.style.display = 'none';
        }
      }
      if (this.els.skillMask && this.els.skillCd) {
        if (cd > 0.05) {
          const pct = clamp(cd / maxCd, 0, 1) * 100;
          this.els.skillMask.style.clipPath = `inset(${(100 - pct).toFixed(1)}% 0 0 0)`;
          this.els.skillCd.textContent = cd >= 10 ? `${Math.ceil(cd)}` : `${cd.toFixed(1)}`;
        } else {
          this.els.skillMask.style.clipPath = 'inset(100% 0 0 0)';
          this.els.skillCd.textContent = '';
        }
      }
      const readyPulse = isQiBreak && me.qiBreakWindow > 0 && cd <= 0;
      const voidActive = isVoid && me.isVoidPhased();
      const depleted = (isHeal && me.skillUsesLeft <= 0) || (isQiBreak && me.qiBreakWindow <= 0 && cd <= 0);
      this.els.btnSkill.classList.toggle('ready-pulse', readyPulse);
      this.els.btnSkill.classList.toggle('void-active', voidActive);
      this.els.btnSkill.classList.toggle('depleted', depleted && !readyPulse && !voidActive);
    }

    // 6. Q 切兵按钮（主动切换槽 · 双武器剪影）
    if (this.els.btnSwitch && me.weapon !== this._lastWeapon) {
      this._lastWeapon = me.weapon;
      const otherWp = isSpear ? WEAPON.SWORD : WEAPON.SPEAR;
      this.els.btnSwitch.classList.toggle('spear', isSpear);
      this.els.btnSwitch.classList.toggle('sword', !isSpear);
      if (this.els.switchMain) {
        this.els.switchMain.style.color = isSpear ? '#ffbe8a' : '#8bf9e8';
        this.els.switchMain.innerHTML = WEAPON_SILHOUETTE_SVG[me.weapon];
      }
      if (this.els.switchSub) {
        this.els.switchSub.style.color = otherWp === WEAPON.SPEAR ? '#e69b6c' : '#7accc0';
        this.els.switchSub.innerHTML = WEAPON_SILHOUETTE_SVG[otherWp];
      }
      if (this.els.switchName) {
        this.els.switchName.textContent = isSpear ? '惊魂枪' : '流云剑';
      }
    }

    // 7. F 破击处决弹窗按钮（仅敌方破定可处决时醒目弹出）
    if (this.els.btnExec) {
      this.els.btnExec.classList.toggle('show', !!execCand);
    }

    // 8. 锁敌 / 视距 / 1v3 切目标辅助芯片
    if (this.els.btnLock) {
      this.els.btnLock.textContent = camState.targetLocked ? '◎锁敌' : '✦自由';
      this.els.btnLock.classList.toggle('free', !camState.targetLocked);
    }
    if (this.els.btnZoom) {
      this.els.btnZoom.textContent = `视距${camState.zoomDist.toFixed(1)}`;
    }
    if (this.els.btnCycle) {
      this.els.btnCycle.style.display = (!net.active && enemies.length > 1) ? '' : 'none';
    }
  }
};

mobileControls.init();
