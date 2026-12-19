'use strict';

/**
 * 局域网双人 WebSocket 客户端、房间大厅管理与 60Hz 权威快照插值同步
 */

const net = {
  ws: null,
  connected: false,
  active: false,       // true when currently in an online 2P match
  roomId: null,
  role: 'p1',          // 'p1' (流云) | 'p2' (断岳)
  pingMs: 0,
  lanUrls: [],
  p1Name: '流云',
  p2Name: '断岳',
  lastMoveSent: { f: 0, r: 0, t: 0 },
  holdingHeavyLocal: false,
  kicked: false,

  send(obj) {
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify(obj));
    }
  },

  setError(msg) {
    const el = document.getElementById('lanError');
    if (el) el.textContent = msg || '';
  },

  connect() {
    const params = new URLSearchParams(location.search || '');
    const wantSolo = params.get('mode') === 'solo';
    const isStaticHost = /(?:^|\.)(github\.io|pages\.dev|netlify\.app|vercel\.app|gitee\.io)$/i.test(location.hostname || '');

    const switchToSoloTab = () => {
      const tabSolo = document.getElementById('tabSolo');
      const tabLan = document.getElementById('tabLan');
      const panelSolo = document.getElementById('panelSolo');
      const panelLan = document.getElementById('panelLan');
      if (tabSolo && tabLan && panelSolo && panelLan) {
        tabSolo.classList.add('active');
        tabLan.classList.remove('active');
        panelSolo.style.display = '';
        panelLan.style.display = 'none';
      }
    };

    if (location.protocol === 'file:') {
      document.getElementById('lanConnText').textContent = '本地文件打开（请运行 start.bat 或 node server.js 启动局域网联机）';
      switchToSoloTab();
      return;
    }
    if (wantSolo || isStaticHost) {
      document.getElementById('lanConnText').textContent = '静态网页单机模式（如需局域网双人联机，请克隆仓库运行 start.bat 或 node server.js）';
      switchToSoloTab();
      return;
    }
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${location.host}`;
    try {
      this.ws = new WebSocket(wsUrl);
    } catch (_) {
      document.getElementById('lanConnText').textContent = '无法连接局域网服务器';
      return;
    }

    this.ws.addEventListener('open', () => {
      this.connected = true;
      document.getElementById('lanDot').classList.add('ok');
      document.getElementById('lanConnText').textContent = '已连接局域网服务器';
      this.setError('');
      this.send({ type: 'ping', ts: performance.now() });
    });

    this.ws.addEventListener('close', () => {
      this.connected = false;
      document.getElementById('lanDot').classList.remove('ok');
      if (this.kicked) {
        document.getElementById('lanConnText').textContent = '已被服务端请出（刷新页面可重新连接）';
        if (this.active) {
          this.active = false;
          this.returnToLobby('你已被服务端管理员请出服务器');
        }
        return;
      }
      document.getElementById('lanConnText').textContent = '连接已断开，正在重连...';
      if (this.active) {
        this.active = false;
        this.returnToLobby('与局域网服务器断开连接');
      }
      setTimeout(() => this.connect(), 2000);
    });

    this.ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      this.onMessage(msg);
    });

    // Periodic Ping measurement
    if (!this._pingInt) {
      this._pingInt = setInterval(() => {
        if (this.connected) this.send({ type: 'ping', ts: performance.now() });
      }, 2000);
    }
  },

  onMessage(msg) {
    switch (msg.type) {
      case 'welcome': {
        this.lanUrls = msg.lanUrls || [];
        const entries = msg.lanEntries || this.lanUrls.map(u => ({ url: u, name: '局域网', kind: '局域网' }));
        const sel = document.getElementById('lanShareSelect');
        if (sel) {
          const opts = entries.map(e => ({
            url: e.url,
            label: `${e.url}  [${e.kind} · ${e.name}]`
          }));
          const loc = msg.localUrl || location.origin;
          if (!opts.some(o => o.url === loc)) {
            opts.push({ url: loc, label: `${loc}  [本机双开]` });
          }
          sel.innerHTML = opts.map(o => `<option value="${o.url}">${o.label}</option>`).join('');
          const saved = (() => { try { return localStorage.getItem('wuxia_lan_url'); } catch { return null; } })();
          if (saved && opts.some(o => o.url === saved)) sel.value = saved;
          else if (opts.length) sel.value = opts[0].url;
        }
        break;
      }
      case 'pong': {
        this.pingMs = Math.max(1, Math.round(performance.now() - msg.ts));
        const pb = document.getElementById('pingBadge');
        if (pb) pb.textContent = `局域网 · ${this.pingMs}ms`;
        if (this.connected) {
          document.getElementById('lanConnText').textContent = `已连接局域网服务器 (${this.pingMs}ms)`;
        }
        break;
      }
      case 'error': {
        this.setError(msg.msg);
        break;
      }
      case 'kicked': {
        this.kicked = true;
        const reason = msg.msg || '你已被服务端管理员请出服务器';
        this.setError(reason);
        if (this.active) {
          this.active = false;
          this.returnToLobby(reason);
        } else {
          this.roomId = null;
          document.getElementById('lanBrowse').style.display = '';
          document.getElementById('lanRoomView').style.display = 'none';
        }
        break;
      }
      case 'room_list': {
        this.renderRoomList(msg.rooms || []);
        break;
      }
      case 'left_room': {
        this.roomId = null;
        this.active = false;
        document.getElementById('lanBrowse').style.display = '';
        document.getElementById('lanRoomView').style.display = 'none';
        this.setError('');
        break;
      }
      case 'room_state': {
        this.roomId = msg.roomId;
        this.role = msg.yourRole || this.role;
        if (msg.mapId && MAPS[msg.mapId]) {
          game.mapId = msg.mapId;
          initAmbientParticles(game.mapId);
        }
        this.renderRoomState(msg);
        break;
      }
      case 'peer_left': {
        this.active = false;
        this.returnToLobby(msg.msg);
        break;
      }
      case 'match_start': {
        this.p1Name = msg.p1Name || '流云';
        this.p2Name = msg.p2Name || '断岳';
        if (msg.mapId && MAPS[msg.mapId]) game.mapId = msg.mapId;
        this.beginOnlineMatch();
        break;
      }
      case 'snap': {
        if (this.active) this.applySnapshot(msg);
        break;
      }
      case 'match_end': {
        if (this.active) this.handleOnlineEnd(msg);
        break;
      }
    }
  },

  renderRoomList(list) {
    const el = document.getElementById('lanRoomList');
    if (!el) return;
    if (!list.length) {
      el.innerHTML = '<div class="room-empty">暂无开放房间，点击「创建房间」发起对弈</div>';
      return;
    }
    el.innerHTML = list.map(r => {
      const full = r.players >= 2 || r.mode !== 'lobby';
      const names = [r.p1Name, r.p2Name].filter(Boolean).join(' vs ');
      const status = r.mode === 'playing' ? '对弈中' : (r.players >= 2 ? '已满' : '等待挑战');
      return `<div class="room-item">
        <div><strong style="color:var(--gold-bright);font-family:Consolas,monospace;">#${r.id}</strong> · ${names || '剑客'} <span style="color:#8cd8ce;margin-left:6px;">(${r.players}/2 · ${status})</span></div>
        ${full ? '<span style="color:#999;font-size:11.5px;">不可加入</span>' : `<button class="mini-btn" data-join="${r.id}">加入对弈</button>`}
      </div>`;
    }).join('');
    el.querySelectorAll('button[data-join]').forEach(btn => {
      btn.addEventListener('click', () => {
        const name = document.getElementById('lanNameInput').value.trim() || '断岳侠客';
        this.setError('');
        this.send({ type: 'join_room', roomId: btn.dataset.join, name });
      });
    });
  },

  renderRoomState(msg) {
    document.getElementById('lanBrowse').style.display = 'none';
    document.getElementById('lanRoomView').style.display = '';
    document.getElementById('curRoomCode').textContent = msg.roomId;

    const s1 = document.getElementById('slotP1');
    const s2 = document.getElementById('slotP2');
    s1.classList.toggle('mine', this.role === 'p1');
    s2.classList.toggle('mine', this.role === 'p2');

    document.getElementById('slotP1Name').textContent = msg.p1 ? `${msg.p1.name}${this.role === 'p1' ? '（我）' : ''}` : '等待剑客加入...';
    const r1 = document.getElementById('slotP1Ready');
    const sk1 = msg.p1 && msg.p1.skill && SKILLS[msg.p1.skill] ? ` · ${SKILLS[msg.p1.skill].name}` : '';
    r1.textContent = msg.p1 ? ((msg.p1.ready ? '✓ 已准备' : '未准备') + sk1) : '空位';
    r1.className = 'slot-ready' + (msg.p1 && msg.p1.ready ? ' ok' : '');

    document.getElementById('slotP2Name').textContent = msg.p2 ? `${msg.p2.name}${this.role === 'p2' ? '（我）' : ''}` : '等待剑客加入...';
    const r2 = document.getElementById('slotP2Ready');
    const sk2 = msg.p2 && msg.p2.skill && SKILLS[msg.p2.skill] ? ` · ${SKILLS[msg.p2.skill].name}` : '';
    r2.textContent = msg.p2 ? ((msg.p2.ready ? '✓ 已准备' : '未准备') + sk2) : '空位';
    r2.className = 'slot-ready' + (msg.p2 && msg.p2.ready ? ' ok' : '');

    if (msg.mapId) {
      document.querySelectorAll('.lan-map-btn').forEach(b => b.classList.toggle('active', b.dataset.map === msg.mapId));
    }
    const mySlotObj = this.role === 'p1' ? msg.p1 : msg.p2;
    if (mySlotObj && mySlotObj.skill) {
      document.querySelectorAll('.lan-skill-btn').forEach(b => b.classList.toggle('active', b.dataset.skill === mySlotObj.skill));
    }

    const mySlot = this.role === 'p1' ? msg.p1 : msg.p2;
    document.getElementById('btnReady').textContent = (mySlot && mySlot.ready) ? '取消准备' : '准备对弈';
    document.getElementById('btnStartNow').style.display = (msg.p1 && msg.p2) ? '' : 'none';

    // Update Rematch button text if on Result Overlay
    if (game.mode === 'ended' && this.active && msg.rematch) {
      const meWant = msg.rematch[this.role];
      const oppWant = msg.rematch[this.role === 'p1' ? 'p2' : 'p1'];
      const rmBtn = document.getElementById('btnRematch');
      if (meWant && !oppWant) rmBtn.textContent = '等待对手应战...';
      else if (!meWant && oppWant) rmBtn.textContent = '对手请求再战 · 应战!';
      else rmBtn.textContent = '再战一局';
    }
  },

  applyHudRoleLabels() {
    const isP1 = (!this.active || this.role === 'p1');
    const pName = document.getElementById('pNameText');
    const pTitle = document.getElementById('pTitleText');
    const eName = document.getElementById('eNameText');
    const eTitle = document.getElementById('eTitleText');
    const pFill = document.getElementById('pHpFill');
    const eFill = document.getElementById('eHpFill');

    if (this.active) {
      if (isP1) {
        pName.textContent = '流云'; pName.className = 'fighter-name player';
        pTitle.textContent = `${this.p1Name} · 己方 (1P)`;
        eName.textContent = '断岳'; eName.className = 'fighter-name ai';
        eTitle.textContent = `${this.p2Name} · 对手 (2P)`;
        pFill.className = 'hp-fill player'; eFill.className = 'hp-fill ai';
        dom.pStancePips.forEach(p => { p.classList.add('player'); p.classList.remove('ai'); });
        dom.eStancePips.forEach(p => { p.classList.add('ai'); p.classList.remove('player'); });
        dom.pDashPips.forEach(p => { p.classList.add('player'); p.classList.remove('ai'); });
        dom.eDashPips.forEach(p => { p.classList.add('ai'); p.classList.remove('player'); });
      } else {
        pName.textContent = '断岳'; pName.className = 'fighter-name ai';
        pTitle.textContent = `${this.p2Name} · 己方 (2P)`;
        eName.textContent = '流云'; eName.className = 'fighter-name player';
        eTitle.textContent = `${this.p1Name} · 对手 (1P)`;
        pFill.className = 'hp-fill ai'; eFill.className = 'hp-fill player';
        dom.pStancePips.forEach(p => { p.classList.add('ai'); p.classList.remove('player'); });
        dom.eStancePips.forEach(p => { p.classList.add('player'); p.classList.remove('ai'); });
        dom.pDashPips.forEach(p => { p.classList.add('ai'); p.classList.remove('player'); });
        dom.eDashPips.forEach(p => { p.classList.add('player'); p.classList.remove('ai'); });
      }
      document.getElementById('crestTitle').textContent = `局域网 · #${this.roomId}`;
      document.getElementById('pingBadge').style.display = '';
      document.getElementById('btnRestart').textContent = '退回大厅';
      document.getElementById('btnPauseRestart').textContent = '退出联机房间';
      document.getElementById('btnBackTitle').textContent = '返回联机大厅';
    } else {
      pName.textContent = '流云'; pName.className = 'fighter-name player';
      pTitle.textContent = '青衫剑客 · 玩家';
      eName.textContent = '断岳'; eName.className = 'fighter-name ai';
      eTitle.textContent = aiBrain.difficulty === 'dummy' ? '练功木桩 · 不动' : '玄衣剑豪 · AI';
      pFill.className = 'hp-fill player'; eFill.className = 'hp-fill ai';
      dom.pStancePips.forEach(p => { p.classList.add('player'); p.classList.remove('ai'); });
      dom.eStancePips.forEach(p => { p.classList.add('ai'); p.classList.remove('player'); });
      dom.pDashPips.forEach(p => { p.classList.add('player'); p.classList.remove('ai'); });
      dom.eDashPips.forEach(p => { p.classList.add('ai'); p.classList.remove('player'); });
      document.getElementById('crestTitle').textContent = '问道对弈';
      document.getElementById('pingBadge').style.display = 'none';
      document.getElementById('btnRestart').textContent = '返回主界面';
      document.getElementById('btnPauseRestart').textContent = '返回主界面';
      document.getElementById('btnBackTitle').style.display = '';
      document.getElementById('btnBackTitle').textContent = '返回主界面';
    }
  },

  beginOnlineMatch() {
    sfx.init();
    this.active = true;
    this.holdingHeavyLocal = false;
    enemies = [enemy];
    aiBrains = [aiBrain];
    camState.targetLocked = true;
    camState.lockedEnemyIdx = 0;
    camState.deathAnchor = null;
    camState.zoomDist = 6.2;
    camState.currentZoom = 6.2;
    if (typeof resetCameraRig === 'function') resetCameraRig(true);
    setMouseLock(false);
    game.mode = 'playing';
    game.hitStop = 0;
    game.timeScale = 1.0;
    game.camShake = 0;
    game.camExecTimer = 0;
    game.letterbox = 0;
    player.reset();
    enemy.reset();
    swordQis.length = 0;
    poisonDarts.length = 0;
    waterRipples.length = 0;
    shockwaves.length = 0;
    afterimages.length = 0;
    slashRifts.length = 0;
    floatingTexts.length = 0;
    calligraphyBanners.length = 0;
    dynLights.length = 0;
    clashFlares.length = 0;
    initAmbientParticles(game.mapId);
    Object.assign(matchStats, { time: 0, playerExecs: 0, aiExecs: 0, parries: 0, wraps: 0, doubles: 0, totalDmg: 0 });
    this.applyHudRoleLabels();
    document.getElementById('startOverlay').classList.add('hidden');
    document.getElementById('pauseOverlay').classList.add('hidden');
    document.getElementById('resultOverlay').classList.add('hidden');
    document.getElementById('hud').classList.add('visible');
    document.getElementById('utilBar').style.display = 'flex';
    document.getElementById('btnRematch').textContent = '再战一局';
    document.getElementById('btnBackTitle').style.display = '';
    if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
  },

  returnToLobby(notice = '') {
    this.active = false;
    this.holdingHeavyLocal = false;
    camState.deathAnchor = null;
    if (typeof resetCameraRig === 'function') resetCameraRig(true);
    setMouseLock(false);
    sfx.stopChargeHum();
    game.mode = 'title';
    document.getElementById('pauseOverlay').classList.add('hidden');
    document.getElementById('resultOverlay').classList.add('hidden');
    document.getElementById('hud').classList.remove('visible');
    document.getElementById('utilBar').style.display = 'none';
    document.getElementById('startOverlay').classList.remove('hidden');
    player.reset();
    enemy.reset();
    if (notice) this.setError(notice);
  },

  applyFighterSnap(f, s) {
    const jumpDist = Math.hypot(s.x - f.x, s.z - f.z);
    if (jumpDist > 1.4 || s.st === ST.FEINT_WRAP || s.st === ST.THRUST || s.st === ST.EXEC_ATK || s.st === ST.SPEAR_PIERCE || s.st === ST.PARRY_READY || s.st === ST.SKILL_CAST) {
      f.x = s.x; f.z = s.z; f.yaw = s.yaw;
    } else {
      f.x = lerp(f.x, s.x, 0.55);
      f.z = lerp(f.z, s.z, 0.55);
      f.yaw = lerpAngle(f.yaw, s.yaw, 0.55);
    }
    f.y = s.y; f.vx = s.vx; f.vz = s.vz;
    f.hp = s.hp;
    f.stance = s.stance;
    f.stanceBroken = !!s.sb;
    f.brokenTimer = s.bt;
    f.state = s.st;
    f.stateT = s.stT;
    f.stateDur = s.stD;
    f.chargeTime = s.ct;
    f.moveHitT = s.mht;
    f.moveHit2T = s.mh2 || 0;
    f.moveHit3T = s.mh3 || 0;
    f.moveLungeT = s.mlt;
    f.parryStartT = s.pst;
    f.invuln = s.inv;
    f.flashTimer = s.fl;
    f.dashCharges = s.dc !== undefined ? s.dc : COMBAT.DASH_MAX_CHARGES;
    f.dashRecharge = s.dr || 0;
    f.dashInterval = s.di || 0;
    f.isDashFeint = !!s.df;
    f.dashFeintTimer = s.dft || 0;
    f.hitDone = !!s.hd;
    if (s.wp) f.weapon = s.wp;
    f.feintStep = s.fs || 0;
    if (s.ws) f.wrapStyle = s.ws;
    f.pierceRatio = s.pr || 0;
    f.pierceIsFull = !!s.pf;
    f.pierceInstant = !!s.pi;
    f.pierceStartT = s.pst2 || 0;
    f.pierceDashEndT = s.pde || 0;
    f.switchSwapT = s.swt || 0;
    if (s.sk) f.skillId = s.sk;
    f.skillCd = s.scd || 0;
    f.skillUsesLeft = s.su !== undefined ? s.su : f.skillUsesLeft;
    f.skillKind = s.skk || '';
    f.qiBreakWindow = s.qbw || 0;
    f.voidPhaseTimer = s.vp || 0;
    f.poisonLeft = s.pl || 0;
  },

  applySnapshot(snap) {
    matchStats.time = snap.t;
    game.hitStop = snap.hs;
    game.timeScale = snap.ts;
    game.camExecTimer = snap.ce;
    game.execActor = snap.ea ? (snap.ea === 'p1' ? player : enemy) : null;
    game.execTarget = snap.et ? (snap.et === 'p1' ? player : enemy) : null;

    this.applyFighterSnap(player, snap.p1);
    this.applyFighterSnap(enemy, snap.p2);

    if (snap.ex) {
      matchStats.playerExecs = this.role === 'p1' ? snap.ex[0] : snap.ex[1];
      matchStats.aiExecs = this.role === 'p1' ? snap.ex[1] : snap.ex[0];
    }

    // Sync 3D flying Sword-Qis directly from authoritative server
    swordQis.length = 0;
    for (const q of (snap.qis || [])) {
      swordQis.push({
        x: q.x, y: q.y, z: q.z, yaw: q.yaw, roll: q.roll,
        scale: q.sc, hitRadius: q.hr, color: q.col, chargeRatio: q.cr
      });
    }
    poisonDarts.length = 0;
    for (const d of (snap.darts || [])) {
      poisonDarts.push({ x: d.x, y: d.y, z: d.z, yaw: d.yaw });
    }

    // Replay authoritative SFX / VFX events!
    if (snap.ev) {
      this._snapImpactHandled = false;
      for (const e of snap.ev) this.playEvent(e);
    }
  },

  playEvent(e) {
    switch (e.k) {
      case 'sfx': {
        if (e.target && e.target !== this.role) return;
        if (typeof sfx[e.fn] === 'function') sfx[e.fn](...(e.args || []));
        if (typeof addCamImpact === 'function') {
          if (e.fn === 'playSpearSlam') {
            this._snapImpactHandled = true;
            addCamImpact({ shake: 0.82, zoom: 0.96, fov: 6.0, roll: 0.056, kickY: -0.95, freq: 30 });
          } else if (e.fn === 'playStanceBreak') {
            this._snapImpactHandled = true;
            addCamImpact({ shake: 0.68, zoom: 0.88, fov: 5.4, roll: 0.048, kickY: -0.28, freq: 34 });
          } else if (e.fn === 'playSwordQiRelease') {
            addCamImpact({ shake: 0.22, zoom: 0.42, fov: 3.0, roll: 0.016, freq: 52 });
          } else if (e.fn === 'playThrustDash' || e.fn === 'playWrapDash') {
            addCamImpact({ shake: 0.24, zoom: 0.46, fov: 3.2, roll: 0.020, freq: 54 });
          } else if (e.fn === 'playExecutionBeat') {
            const beat = (e.args && e.args[0]) || 0;
            this._snapImpactHandled = true;
            if (beat === 0) addCamImpact({ shake: 0.36, zoom: -0.58, fov: -4.2, roll: 0.026, freq: 42 });
            else if (beat === 1) addCamImpact({ shake: 0.54, zoom: -0.70, fov: -4.6, roll: 0.040, rollSign: 1, freq: 48 });
            else if (beat === 2) addCamImpact({ shake: 0.62, zoom: -0.78, fov: -5.2, roll: 0.046, rollSign: -1, freq: 44 });
            else if (beat >= 3) addCamImpact({ shake: 0.92, zoom: 1.05, fov: 6.4, roll: 0.062, kickY: -0.75, freq: 30 });
          } else if (e.fn === 'playImpact' && e.args && !e.args[0] && !e.args[1]) {
            addCamImpact({ shake: 0.14, zoom: -0.18, fov: -1.2, roll: 0.012, freq: 60 });
          }
        }
        break;
      }
      case 'shockwave':
        addShockwave(e.x, e.y, e.z, e.color, e.sR, e.eR, e.dur, e.pitch, e.yaw, e.thick);
        break;
      case 'dynLight':
        addDynLight(e.x, e.y, e.z, e.color, e.intensity, e.dur);
        break;
      case 'slashRift':
        addSlashRift(e.x, e.y, e.z, e.yaw, e.roll, e.color, e.len, e.dur);
        break;
      case 'particles':
        spawnParticles(e);
        break;
      case 'afterimage': {
        const f = e.role === 'p1' ? player : enemy;
        spawnAfterimage(f, e.x, e.y, e.z, e.yaw, e.color, e.dur);
        break;
      }
      case 'floatText':
        addFloatingText(e.wx, e.wy, e.wz, e.text, e.color, e.scale);
        break;
      case 'calligraphy':
        addCalligraphy(e.main, e.sub, e.color, e.dramatic);
        break;
      case 'camShake':
        if (typeof addCamImpact === 'function') {
          if (!this._snapImpactHandled) {
            const v = e.val || 0;
            const pushOut = v >= 0.62;
            addCamImpact({
              shake: clamp(v * 1.22, 0.14, 1.0),
              zoom: (pushOut ? 1 : -1) * clamp(v * 1.45, 0.22, 1.05),
              fov: (pushOut ? 1 : -1) * clamp(v * 9.0, 1.5, 6.4),
              roll: clamp(v * 0.085, 0.012, 0.06),
              freq: v >= 0.55 ? 36 : 48
            });
          }
        } else {
          game.camShake = Math.max(game.camShake, e.val);
        }
        break;
      case 'brokenBanner': {
        const isVictimMe = (e.victim === this.role);
        if (isVictimMe) {
          addCalligraphy('定力崩溃！', '十秒内前摇+50% · 谨防敌方 [F] 破击！', '#ff6454', true);
        } else {
          addCalligraphy('敌方破定！', '十秒内敌方前摇+50% · 按 [F] 破击处决！', '#ff7c63', true);
        }
        break;
      }
    }
  },

  handleOnlineEnd(msg) {
    if (game.mode === 'ended') return;
    game.mode = 'ended';
    setMouseLock(false);
    sfx.stopChargeHum();
    const won = (msg.winner === this.role);
    addCalligraphy(won ? '胜 负 已 分' : '饮 恨 败 北', won ? '剑意通玄 · 力压劲敌' : '技差一筹 · 卷土重来', won ? '#ffe38d' : '#ff6b5c', true);
    const mySt = (msg.stats && msg.stats[this.role]) || { execs: 0, parries: 0, wraps: 0, doubles: 0, totalDmg: 0 };
    setTimeout(() => {
      if (game.mode !== 'ended' || !this.active) return;
      const stamp = document.getElementById('resultStamp');
      stamp.textContent = won ? '胜' : '败';
      stamp.className = 'result-stamp ' + (won ? 'win' : 'lose');
      document.getElementById('resultSub').textContent = won
        ? `局域网双人对弈获胜 · 房号 #${this.roomId}`
        : `惜败于对手剑下 · 点击「再战一局」发起复仇`;
      const mins = Math.floor((msg.time || 0) / 60);
      const secs = Math.floor((msg.time || 0) % 60);
      document.getElementById('stTime').textContent = `${String(mins).padStart(2,'0')}:${String(secs).padStart(2,'0')}`;
      document.getElementById('stExec').textContent = mySt.execs;
      document.getElementById('stParry').textContent = mySt.parries;
      document.getElementById('stWrap').textContent = mySt.wraps;
      document.getElementById('stDouble').textContent = mySt.doubles;
      document.getElementById('stDmg').textContent = Math.round(mySt.totalDmg);
      document.getElementById('btnRematch').textContent = '再战一局';
      document.getElementById('btnBackTitle').style.display = '';
      document.getElementById('resultOverlay').classList.remove('hidden');
    }, 1500);
  }
};

function getMe() { return (net.active && net.role === 'p2') ? enemy : player; }
function getOpp() { return (net.active && net.role === 'p2') ? player : (net.active ? enemy : getActiveTarget()); }

