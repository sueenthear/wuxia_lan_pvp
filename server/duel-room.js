'use strict';

/**
 * 局域网双人对弈房间：大厅准备状态、60Hz 权威物理/三才克制/剑气结算与事件广播
 */

const {
  PI, clamp, lerp, easeOutCubic, normAngle, lerpAngle, rand,
  ARENA_RADIUS, MAPS, getMapCfg, clampToArena, computeSafeBehindPos,
  WEAPON, WEAPON_META, SKILLS, COMBAT, ST
} = require('../public/js/shared/combat-config');
const { ServerFighter } = require('./server-fighter');

class DuelRoom {
  constructor(id) {
    this.id = id;
    this.createdAt = Date.now();
    this.clients = { p1: null, p2: null };
    this.ready = { p1: false, p2: false };
    this.rematch = { p1: false, p2: false };
    this.mapId = 'bamboo';
    this.skills = { p1: 'poison_dart', p2: 'poison_dart' };
    this.mode = 'lobby'; // 'lobby' | 'playing' | 'ended'
    this.winner = null;
    this.time = 0;
    this.matchTime = 0;
    this.hitStop = 0;
    this.timeScale = 1.0;
    this.timeScaleRestore = 0;
    this.camExecTimer = 0;
    this.execActorRole = null;
    this.execTargetRole = null;
    this.f1 = new ServerFighter('p1', this);
    this.f2 = new ServerFighter('p2', this);
    this.swordQis = [];
    this.poisonDarts = [];
    this.events = [];
    this.tickCount = 0;
    this.stats = this._emptyStats();
  }

  _emptyStats() {
    return {
      p1: { execs: 0, parries: 0, wraps: 0, doubles: 0, totalDmg: 0 },
      p2: { execs: 0, parries: 0, wraps: 0, doubles: 0, totalDmg: 0 }
    };
  }

  emit(ev) {
    this.events.push(ev);
  }

  getPlayerCount() {
    return (this.clients.p1 ? 1 : 0) + (this.clients.p2 ? 1 : 0);
  }

  getSummary() {
    return {
      id: this.id,
      players: this.getPlayerCount(),
      mode: this.mode,
      mapId: this.mapId,
      p1Name: this.clients.p1 ? this.clients.p1.name : null,
      p2Name: this.clients.p2 ? this.clients.p2.name : null
    };
  }

  setMap(mapId) {
    if (MAPS[mapId]) {
      this.mapId = mapId;
      this.broadcastLobbyState();
    }
  }

  setSkill(role, skillId) {
    if (SKILLS[skillId] && (role === 'p1' || role === 'p2')) {
      this.skills[role] = skillId;
      this.broadcastLobbyState();
    }
  }

  addClient(client, preferredRole = null) {
    let role = null;
    if (preferredRole && !this.clients[preferredRole]) role = preferredRole;
    else if (!this.clients.p1) role = 'p1';
    else if (!this.clients.p2) role = 'p2';
    if (!role) return null;

    this.clients[role] = client;
    this.ready[role] = false;
    this.rematch[role] = false;
    client.roomId = this.id;
    client.role = role;
    this.broadcastLobbyState();
    return role;
  }

  swapRoles(client) {
    if (this.mode !== 'lobby') return;
    const otherRole = client.role === 'p1' ? 'p2' : 'p1';
    if (!this.clients[otherRole]) {
      // Move solo player to other slot
      this.clients[otherRole] = client;
      this.clients[client.role] = null;
      this.ready[otherRole] = this.ready[client.role];
      this.ready[client.role] = false;
      client.role = otherRole;
    } else {
      // Swap both players
      const other = this.clients[otherRole];
      this.clients[otherRole] = client;
      this.clients[client.role] = other;
      other.role = client.role;
      client.role = otherRole;
      this.ready.p1 = false;
      this.ready.p2 = false;
    }
    this.broadcastLobbyState();
  }

  removeClient(client) {
    const r = client.role;
    if (r && this.clients[r] === client) {
      this.clients[r] = null;
      this.ready[r] = false;
      this.rematch[r] = false;
    }
    client.roomId = null;
    client.role = null;

    if (this.getPlayerCount() === 0) return true; // Room empty -> delete

    if (this.mode === 'playing' || this.mode === 'ended') {
      this.mode = 'lobby';
      this.f1.reset();
      this.f2.reset();
      this.swordQis.length = 0;
      this.broadcast({ type: 'peer_left', msg: '对手已离开房间，返回演武大厅等待新剑客。' });
    }
    this.broadcastLobbyState();
    return false;
  }

  broadcast(msg) {
    if (this.clients.p1) this.clients.p1.send(msg);
    if (this.clients.p2) this.clients.p2.send(msg);
  }

  broadcastLobbyState() {
    const payload = {
      type: 'room_state',
      roomId: this.id,
      mode: this.mode,
      mapId: this.mapId,
      p1: this.clients.p1 ? { name: this.clients.p1.name, ready: this.ready.p1, skill: this.skills.p1 } : null,
      p2: this.clients.p2 ? { name: this.clients.p2.name, ready: this.ready.p2, skill: this.skills.p2 } : null,
      rematch: this.rematch
    };
    if (this.clients.p1) this.clients.p1.send({ ...payload, yourRole: 'p1' });
    if (this.clients.p2) this.clients.p2.send({ ...payload, yourRole: 'p2' });
  }

  startMatch() {
    if (!this.clients.p1 || !this.clients.p2) return;
    this.mode = 'playing';
    this.winner = null;
    this.matchTime = 0;
    this.hitStop = 0;
    this.timeScale = 1.0;
    this.timeScaleRestore = 0;
    this.camExecTimer = 0;
    this.execActorRole = null;
    this.execTargetRole = null;
    this.ready.p1 = false; this.ready.p2 = false;
    this.rematch.p1 = false; this.rematch.p2 = false;
    this.f1.setSkill(this.skills.p1);
    this.f2.setSkill(this.skills.p2);
    this.f1.reset();
    this.f2.reset();
    this.swordQis.length = 0;
    this.poisonDarts.length = 0;
    this.events.length = 0;
    this.stats = this._emptyStats();
    this.broadcast({
      type: 'match_start',
      roomId: this.id,
      mapId: this.mapId,
      p1Name: this.clients.p1.name,
      p2Name: this.clients.p2.name
    });
    this.emit({ k: 'calligraphy', main: '拔剑对弈！', sub: `${getMapCfg(this.mapId).name} · 局域网双人实境交锋`, color: '#ffe498', dramatic: false });
    this.emit({ k: 'sfx', fn: 'playParryClang', args: [false] });
  }

  endMatch(winnerRole) {
    if (this.mode === 'ended') return;
    this.mode = 'ended';
    this.winner = winnerRole;
    this.timeScale = 0.35;
    this.timeScaleRestore = 1.4;
    this.rematch.p1 = false; this.rematch.p2 = false;
    this.broadcast({
      type: 'match_end',
      winner: winnerRole,
      time: this.matchTime,
      stats: this.stats
    });
  }

  handleInput(client, msg) {
    if (this.mode !== 'playing') return;
    const f = client.role === 'p1' ? this.f1 : this.f2;
    const opp = client.role === 'p1' ? this.f2 : this.f1;
    if (!f || !opp) return;

    if (typeof msg.freeYaw === 'number' && Number.isFinite(msg.freeYaw)) {
      f.freeAimYaw = normAngle(msg.freeYaw);
    } else if (msg.locked === true) {
      f.freeAimYaw = null;
    }

    if (msg.action === 'move') {
      let mf = clamp(Number(msg.f) || 0, -1, 1);
      let mr = clamp(Number(msg.r) || 0, -1, 1);
      const len = Math.hypot(mf, mr);
      if (len > 1) { mf /= len; mr /= len; }
      f.moveInput.f = mf;
      f.moveInput.r = mr;
    } else if (msg.action === 'feint') {
      f.startFeint(opp);
    } else if (msg.action === 'heavy_down') {
      f.startHeavyPress(opp);
    } else if (msg.action === 'heavy_up') {
      f.releaseHeavy(opp);
    } else if (msg.action === 'parry') {
      if (!f.startParry(opp)) {
        f.parryBuffer = 0.16;
      }
    } else if (msg.action === 'dash') {
      f.startDash(opp, clamp(Number(msg.mf) || 0, -1, 1), clamp(Number(msg.mr) || 0, -1, 1));
    } else if (msg.action === 'switch_weapon') {
      f.startWeaponSwitch(opp);
    } else if (msg.action === 'skill') {
      f.useSkill(opp);
    } else if (msg.action === 'exec') {
      f.tryExecution(opp);
    }
  }

  spawnSwordQi(owner, opp) {
    const dirX = Math.sin(owner.yaw), dirZ = Math.cos(owner.yaw);
    const { ratio: chargeRatio, dmg, isFull } = owner.getScaledQiDamage();
    const tier = isFull ? 3 : (chargeRatio >= 0.5 ? 2 : 1);
    const spd = 15.5 + chargeRatio * 5.2;
    const col = tier === 3 ? [1.0, 0.90, 0.42] : (owner.isP1 ? [0.45, 0.96, 1.0] : [1.0, 0.62, 0.22]);
    const hitRadius = isFull ? COMBAT.QI_HIT_RADIUS_MAX : lerp(COMBAT.QI_HIT_RADIUS_MIN, 2.25, chargeRatio);
    const qi = {
      id: ++this._qiSeq || (this._qiSeq = 1),
      owner, target: opp,
      x: owner.x + dirX * 1.15,
      y: 1.22,
      z: owner.z + dirZ * 1.15,
      vx: dirX * spd,
      vz: dirZ * spd,
      yaw: owner.yaw,
      roll: rand(-0.22, 0.22),
      scale: isFull ? 2.04 : (1.12 + chargeRatio * 0.76),
      hitRadius,
      dmg, chargeRatio, tier,
      color: col,
      life: 1.65,
      deflected: false,
      dodgedFlag: false
    };
    this.swordQis.push(qi);
    this.emit({ k: 'sfx', fn: 'playSwordQiRelease', args: [] });
    this.emit({ k: 'shockwave', x: qi.x, y: qi.y, z: qi.z, color: col, sR: 0.35, eR: 2.8 + chargeRatio * 1.8, dur: 0.34, pitch: PI * 0.5, yaw: owner.yaw, thick: tier === 3 });
    this.emit({ k: 'dynLight', x: qi.x, y: qi.y, z: qi.z, color: col, intensity: 6.0 + chargeRatio * 4.5, dur: 0.34 });
    this.emit({ k: 'particles', x: qi.x, y: qi.y, z: qi.z, count: 22 + Math.round(chargeRatio * 20), color: col, vx: dirX * 5, vz: dirZ * 5, minSpd: 1.5, maxSpd: 6 + chargeRatio * 4, minSize: 0.16, maxSize: 0.34 + chargeRatio * 0.12, type: 0 });
  }

  triggerSpearParryPassThrough(def, atk) {
    const safe = computeSafeBehindPos(atk, 1.9, this.mapId);
    def.parryPassStart = { x: def.x, z: def.z };
    def.parryPassEnd = { x: safe.x, z: safe.z };
    def.parryPassDur = 0.22;
    def.invuln = Math.max(def.invuln, 0.36);
    const atkFx = Math.sin(atk.yaw), atkFz = Math.cos(atk.yaw);
    const sideX = -atkFz, sideZ = atkFx;
    for (let i = 0; i < 4; i++) {
      const f = i / 4;
      const arc = Math.sin(f * PI) * 0.85;
      const pt = clampToArena(
        lerp(def.parryPassStart.x, def.parryPassEnd.x, f) + sideX * arc,
        lerp(def.parryPassStart.z, def.parryPassEnd.z, f) + sideZ * arc,
        this.mapId, 0.55
      );
      this.emit({ k: 'afterimage', role: def.role, x: pt.x, y: 0.08 * Math.sin(f * PI), z: pt.z, yaw: def.yaw, color: [1.0, 0.72, 0.38], dur: 0.38 });
    }
    this.emit({ k: 'sfx', fn: 'playWrapDash', args: [] });
  }

  spawnPoisonDart(owner, opp) {
    const dirX = Math.sin(owner.yaw), dirZ = Math.cos(owner.yaw);
    const spd = 25.5;
    const dart = {
      owner, target: opp,
      x: owner.x + dirX * 0.9, y: 1.32, z: owner.z + dirZ * 0.9,
      vx: dirX * spd, vz: dirZ * spd, yaw: owner.yaw, life: 1.15
    };
    this.poisonDarts.push(dart);
    this.emit({ k: 'shockwave', x: dart.x, y: dart.y, z: dart.z, color: [0.48, 1.0, 0.54], sR: 0.15, eR: 1.4, dur: 0.22, pitch: PI * 0.5, yaw: owner.yaw, thick: false });
    this.emit({ k: 'particles', x: dart.x, y: dart.y, z: dart.z, count: 14, color: [0.45, 1.0, 0.52], vx: dirX * 4, vz: dirZ * 4, minSpd: 1, maxSpd: 5, type: 0 });
  }

  resolveSkillQiBreak(atk, def) {
    if (!def || def.state === ST.DEAD || def.state === ST.EXEC_VICTIM) return;
    if (def.isVoidPhased()) {
      this.emit({ k: 'floatText', wx: def.x, wy: 2.32, wz: def.z, text: '归墟虚化!', color: '#cfa2ff', scale: 1.05 });
      this.emit({ k: 'particles', x: def.x, y: 1.2, z: def.z, count: 14, color: [0.76, 0.48, 1.0], minSpd: 2, maxSpd: 6, type: 0 });
      return;
    }
    const dx = def.x - atk.x, dz = def.z - atk.z;
    const dist = Math.hypot(dx, dz) || 1;
    if (dist > 4.6) return;
    const toX = dx / dist, toZ = dz / dist;
    const mx = (atk.x + def.x) * 0.5, my = 1.28, mz = (atk.z + def.z) * 0.5;
    this.emit({ k: 'sfx', fn: 'playImpact', args: [true, true] });
    this.hitStop = 0.095;
    this.emit({ k: 'camShake', val: 0.42 });
    this.emit({ k: 'shockwave', x: mx, y: my, z: mz, color: [0.42, 0.96, 1.0], sR: 0.25, eR: 4.6, dur: 0.38, pitch: PI * 0.5, yaw: atk.yaw, thick: true });
    this.emit({ k: 'slashRift', x: mx, y: my, z: mz, yaw: atk.yaw, roll: 0.35, color: [0.45, 0.98, 1.0], len: 4.8, dur: 0.45 });
    this.emit({ k: 'dynLight', x: mx, y: my, z: mz, color: [0.45, 0.96, 1.0], intensity: 9.2, dur: 0.38 });
    this.emit({ k: 'particles', x: mx, y: my, z: mz, count: 38, color: [0.55, 0.98, 1.0], minSpd: 4, maxSpd: 13, type: 1 });
    def.vx = toX * COMBAT.SKILL_QIBREAK_KNOCKBACK;
    def.vz = toZ * COMBAT.SKILL_QIBREAK_KNOCKBACK;
    def.takeDamage(COMBAT.SKILL_QIBREAK_DMG, atk, '破气斩!', '#72f2ff', 1.28);
    const broke = def.loseStance(1);
    if (!broke && def.state !== ST.DEAD) def.setState(ST.HITSTUN, 0.44);
  }

  resolveSpearPierceHit(atk, def) {
    if (def.state === ST.DEAD || def.state === ST.EXEC_VICTIM) return false;
    if (def.isVoidPhased()) {
      this.emit({ k: 'floatText', wx: def.x, wy: 2.32, wz: def.z, text: '归墟虚化!', color: '#cfa2ff', scale: 1.05 });
      this.emit({ k: 'particles', x: def.x, y: 1.2, z: def.z, count: 14, color: [0.76, 0.48, 1.0], minSpd: 2, maxSpd: 6, type: 0 });
      return false;
    }
    if (def.invuln > 0) {
      if (def.state === ST.DASH) {
        this.emit({ k: 'sfx', fn: 'playWhoosh', args: [1380, 0.18, 0.26] });
        this.emit({ k: 'floatText', wx: def.x, wy: 2.3, wz: def.z, text: '滑步闪避!', color: '#9cf8ff', scale: 1.1 });
        this.emit({ k: 'particles', x: def.x, y: 1.2, z: def.z, count: 16, color: [0.68, 0.98, 1.0], minSpd: 2.5, maxSpd: 6.5, type: 0 });
      }
      return false;
    }
    const mx = (atk.x + def.x) * 0.5, my = 1.25, mz = (atk.z + def.z) * 0.5;
    const dx = def.x - atk.x, dz = def.z - atk.z;
    const d = Math.hypot(dx, dz) || 1;
    const toX = dx / d, toZ = dz / d;
    const isFull = atk.pierceIsFull;
    const baseDmg = isFull
      ? COMBAT.DMG_SPEAR_PIERCE_MAX
      : Math.round(lerp(COMBAT.DMG_SPEAR_PIERCE_MIN, COMBAT.DMG_SPEAR_PIERCE_MID_MAX, atk.pierceRatio));

    if (def.isParrying()) {
      this.emit({ k: 'sfx', fn: 'playParryClang', args: [true] });
      this.hitStop = 0.13;
      this.emit({ k: 'camShake', val: isFull ? 0.52 : 0.40 });
      this.emit({ k: 'shockwave', x: mx, y: my, z: mz, color: isFull ? [1.0, 0.84, 0.36] : [0.92, 0.96, 1.0], sR: 0.25, eR: 5.2, dur: 0.42, pitch: PI * 0.5, yaw: def.yaw, thick: true });
      this.emit({ k: 'dynLight', x: mx, y: my, z: mz, color: [1.0, 0.88, 0.52], intensity: 9.5, dur: 0.42 });
      this.emit({ k: 'particles', x: mx, y: my, z: mz, count: 44, color: [1.0, 0.86, 0.45], minSpd: 4, maxSpd: 14, type: 1 });
      if (isFull) {
        const penDmg = Math.round(baseDmg * COMBAT.QI_FULL_PARRY_PENETRATION);
        def.takeDamage(penDmg, atk, '满蓄贯穿穿招!', '#ffcf5c', 1.38);
        if (def.state === ST.DEAD) return true;
      }
      atk.vx = -toX * 7.2; atk.vz = -toZ * 7.2;
      const broke = atk.loseStance(1);
      if (!broke) atk.setState(ST.STAGGER, 1.15);
      def.setState(ST.PARRY_READY, 0.96);
      if (def.weapon === WEAPON.SPEAR) {
        this.triggerSpearParryPassThrough(def, atk);
        this.emit({ k: 'calligraphy', main: isFull ? '招架穿身 · 难卸余劲！' : '招架 · 穿身卸力！', sub: isFull ? '满蓄贯穿穿透 75% · 穿行敌后立即反击！' : '穿行至敌后 · 立即反击！', color: '#ffe29c', dramatic: false });
      } else {
        this.emit({ k: 'calligraphy', main: isFull ? '招架难御满蓄贯穿！' : '招架贯穿！', sub: isFull ? '穿透 75% 伤害 · 仍可反手反击！' : '贯穿震僵 · 触发反击窗口！', color: '#ffe69b', dramatic: false });
      }
      return true;
    }

    const beatFeint = def.isFeinting() || def.state === ST.FEINT;
    const dmg = beatFeint
      ? (isFull ? Math.round(baseDmg * 1.25) : Math.round(baseDmg * COMBAT.HEAVY_VS_FEINT_MULT))
      : baseDmg;
    const col = isFull ? [1.0, 0.84, 0.34] : [1.0, 0.54, 0.24];
    this.emit({ k: 'sfx', fn: 'playImpact', args: [true, isFull || beatFeint] });
    this.hitStop = isFull ? 0.13 : 0.085;
    this.emit({ k: 'camShake', val: isFull ? 0.58 : 0.34 });
    this.emit({ k: 'shockwave', x: mx, y: my, z: mz, color: col, sR: 0.3, eR: isFull ? 6.2 : 4.2, dur: 0.42, pitch: PI * 0.5, yaw: atk.yaw, thick: isFull });
    this.emit({ k: 'slashRift', x: mx, y: my, z: mz, yaw: atk.yaw + PI * 0.5, roll: 0, color: col, len: isFull ? 5.6 : 4.0, dur: 0.46 });
    this.emit({ k: 'dynLight', x: mx, y: my, z: mz, color: col, intensity: isFull ? 11.0 : 7.5, dur: 0.40 });
    this.emit({ k: 'particles', x: mx, y: my, z: mz, count: isFull ? 50 : 30, color: col, minSpd: 4, maxSpd: isFull ? 15 : 11, type: 1 });
    def.vx = toX * (isFull ? 9.5 : 6.8);
    def.vz = toZ * (isFull ? 9.5 : 6.8);
    const lbl = isFull ? (atk.pierceInstant ? '瞬发满蓄贯穿!' : '满蓄贯穿!') : (beatFeint ? '贯穿破虚1.5×!' : '惊魂贯穿');
    def.takeDamage(dmg, atk, lbl, isFull ? '#ffe066' : '#ff9f54', isFull ? 1.46 : 1.22);
    if (beatFeint) {
      this.stats[atk.role].doubles++;
      const broke = def.loseStance(1);
      if (!broke && def.state !== ST.DEAD) def.setState(ST.HITSTUN, 0.55);
    } else if (def.state !== ST.BROKEN_KNEEL && def.state !== ST.DEAD) {
      def.setState(ST.HITSTUN, isFull ? 0.58 : 0.42);
    }
    return false;
  }

  resolveMeleeStrike(atk, def, kind) {
    const isSpear = atk.weapon === WEAPON.SPEAR;
    const dist = Math.hypot(def.x - atk.x, def.z - atk.z);
    const isFeintKind = (kind === 'FEINT' || kind === 'FEINT_X2' || kind === 'SPEAR_F2B' || kind === 'SPEAR_F2C');
    let reach;
    if (isFeintKind) {
      reach = atk.isDashFeint
        ? (isSpear ? COMBAT.SPEAR_FEINT_DASH_RANGE : COMBAT.FEINT_DASH_RANGE)
        : (isSpear ? COMBAT.SPEAR_FEINT_RANGE : COMBAT.FEINT_RANGE);
    } else if (kind === 'HEAVY') {
      reach = (isSpear ? COMBAT.SPEAR_MELEE_RANGE : COMBAT.MELEE_RANGE) + 0.35;
    } else if (kind === 'SPEAR_SLAM') {
      reach = 4.65;
    } else if (kind === 'SPEAR_VAULT_STAB') {
      reach = 4.25;
    } else {
      reach = isSpear ? 3.95 : 3.4;
    }
    if (dist > reach || def.state === ST.DEAD || def.state === ST.EXEC_VICTIM) return;
    if (def.isVoidPhased()) {
      this.emit({ k: 'floatText', wx: def.x, wy: 2.32, wz: def.z, text: '归墟虚化!', color: '#cfa2ff', scale: 1.0 });
      this.emit({ k: 'particles', x: def.x, y: 1.2, z: def.z, count: 12, color: [0.76, 0.48, 1.0], minSpd: 2, maxSpd: 6, type: 0 });
      return;
    }
    if (def.invuln > 0) {
      if (def.state === ST.DASH) {
        this.emit({ k: 'sfx', fn: 'playWhoosh', args: [1380, 0.16, 0.24] });
        this.emit({ k: 'floatText', wx: def.x, wy: 2.25, wz: def.z, text: '滑步闪避!', color: '#9cf8ff', scale: 1.05 });
        this.emit({ k: 'particles', x: def.x, y: 1.2, z: def.z, count: 14, color: [0.68, 0.98, 1.0], minSpd: 2, maxSpd: 6, type: 0 });
      }
      return;
    }

    const fx = Math.sin(atk.yaw), fz = Math.cos(atk.yaw);
    const toX = (def.x - atk.x) / (dist || 1), toZ = (def.z - atk.z) / (dist || 1);
    if (kind !== 'SPEAR_SLAM') {
      const minDot = (kind === 'HEAVY' && isSpear) ? -0.15 : 0.15;
      if (fx * toX + fz * toZ < minDot) return;
    }

    const mx = (atk.x + def.x) * 0.5, my = 1.28, mz = (atk.z + def.z) * 0.5;

    if (isFeintKind) {
      if (def.isParryVulnerableToFeint()) {
        this.emit({ k: 'sfx', fn: 'playWrapDash', args: [] });
        this.emit({ k: 'sfx', fn: 'playImpact', args: [false, false] });
        this.hitStop = 0.085;
        this.emit({ k: 'camShake', val: 0.34 });
        const fxCol = isSpear ? [1.0, 0.62, 0.32] : [0.35, 1.0, 0.88];
        this.emit({ k: 'shockwave', x: mx, y: my, z: mz, color: fxCol, sR: 0.25, eR: 3.6, dur: 0.36, pitch: PI * 0.5, yaw: atk.yaw, thick: false });
        this.emit({ k: 'dynLight', x: mx, y: my, z: mz, color: fxCol, intensity: 7.2, dur: 0.35 });
        this.emit({ k: 'particles', x: mx, y: my, z: mz, count: 30, color: fxCol, minSpd: 3, maxSpd: 9, type: 1 });
        if (isSpear) {
          this.emit({ k: 'calligraphy', main: '破防 · 凌空翻身！', sub: '惊魂枪越顶翻至身后 · 奋力重刺！', color: '#ffaa66', dramatic: false });
        } else {
          this.emit({ k: 'calligraphy', main: '破防 · 鬼步绕背！', sub: '虚招克招架 · 连按左键打出撩/刺/X字斩！', color: '#6ef5dd', dramatic: false });
        }
        this.stats[atk.role].wraps++;

        const broke = def.loseStance(1);
        if (!broke) def.setState(ST.HITSTUN, isSpear ? 1.25 : 1.15);

        const safeBehind = computeSafeBehindPos(def, isSpear ? 1.85 : 1.55, this.mapId);
        atk.wrapStyle = isSpear ? 'vault' : 'shadow';
        atk.wrapStart = { x: atk.x, z: atk.z };
        atk.wrapEnd = { x: safeBehind.x, z: safeBehind.z };
        atk.setState(ST.FEINT_WRAP, (isSpear ? 0.34 : 0.22) * atk.startupMult());
        atk.invuln = isSpear ? 0.56 : 0.42;

        if (isSpear) {
          for (let i = 0; i < 5; i++) {
            const f = i / 5;
            const pt = clampToArena(lerp(atk.wrapStart.x, atk.wrapEnd.x, f), lerp(atk.wrapStart.z, atk.wrapEnd.z, f), this.mapId, 0.55);
            this.emit({ k: 'afterimage', role: atk.role, x: pt.x, y: Math.sin(f * PI) * 2.85, z: pt.z, yaw: atk.yaw, color: [1.0, 0.62, 0.32], dur: 0.46 });
          }
        } else {
          const defFx = Math.sin(def.yaw), defFz = Math.cos(def.yaw);
          const sideX = -defFz, sideZ = defFx;
          for (let i = 0; i < 4; i++) {
            const f = i / 4;
            const arc = Math.sin(f * PI) * 1.45;
            const pt = clampToArena(
              lerp(atk.wrapStart.x, atk.wrapEnd.x, f) + sideX * arc,
              lerp(atk.wrapStart.z, atk.wrapEnd.z, f) + sideZ * arc,
              this.mapId, 0.55
            );
            this.emit({ k: 'afterimage', role: atk.role, x: pt.x, y: 0.12 * Math.sin(f * PI), z: pt.z, yaw: atk.yaw, color: [0.35, 0.98, 0.9], dur: 0.42 });
          }
        }
        return;
      }
      if (def.isHeavySuperArmor()) {
        this.emit({ k: 'sfx', fn: 'playParryClang', args: [false] });
        this.emit({ k: 'particles', x: mx, y: my, z: mz, count: 12, color: [1.0, 0.8, 0.3], minSpd: 2, maxSpd: 6, type: 1 });
        this.emit({ k: 'floatText', wx: def.x, wy: 2.2, wz: def.z, text: '蓄劲霸体!', color: '#ffd26b', scale: 0.9 });
        return;
      }
      if (kind === 'FEINT' && def.isFeinting() && !def.hitDone) {
        this.emit({ k: 'sfx', fn: 'playParryClang', args: [false] });
        this.hitStop = 0.06;
        this.emit({ k: 'shockwave', x: mx, y: my, z: mz, color: [0.75, 0.95, 1.0], sR: 0.15, eR: 2.2, dur: 0.25, pitch: PI * 0.5, yaw: atk.yaw, thick: false });
        this.emit({ k: 'particles', x: mx, y: my, z: mz, count: 18, color: [0.85, 0.95, 1.0], minSpd: 3, maxSpd: 8, type: 1 });
        this.emit({ k: 'calligraphy', main: '轻兵交锋', sub: '双虚相抵', color: '#c9ecff', dramatic: false });
        atk.vx = -toX * 5; atk.vz = -toZ * 5;
        def.vx = toX * 5; def.vz = toZ * 5;
        def.hitDone = true;
        return;
      }

      const isDashThrust = atk.isDashFeint && kind === 'FEINT';
      let dmg, lbl, col, sc, stunDur, riftRoll = null;
      if (isSpear) {
        if (isDashThrust) {
          dmg = COMBAT.DMG_SPEAR_DASH_FEINT; lbl = '惊虹疾刺'; col = '#ffaa6b'; sc = 1.12; stunDur = 0.34; riftRoll = 0;
        } else if (kind === 'SPEAR_F2B') {
          dmg = COMBAT.DMG_SPEAR_FEINT_2_HITS[1]; lbl = '连突刺·二'; col = '#ffbe7a'; sc = 0.92; stunDur = 0.24;
        } else if (kind === 'SPEAR_F2C') {
          dmg = COMBAT.DMG_SPEAR_FEINT_2_HITS[2]; lbl = '连突刺·破!'; col = '#ff925c'; sc = 1.08; stunDur = 0.34; riftRoll = 0;
        } else if (atk.feintStep === 2) {
          dmg = COMBAT.DMG_SPEAR_FEINT_2_HITS[0]; lbl = '连突刺·一'; col = '#ffbe7a'; sc = 0.92; stunDur = 0.24;
        } else {
          dmg = COMBAT.DMG_SPEAR_FEINT_1; lbl = '惊魂刺'; col = '#ffb878'; sc = 0.96; stunDur = 0.28;
        }
      } else {
        if (isDashThrust) {
          dmg = COMBAT.DMG_DASH_FEINT; lbl = '疾影虚刺'; col = '#7cf8ff'; sc = 1.08; stunDur = 0.32; riftRoll = 0;
        } else if (kind === 'FEINT_X2') {
          dmg = COMBAT.DMG_SWORD_FEINT_3_HIT; lbl = 'X字斩!'; col = '#7fffe8'; sc = 1.14; stunDur = 0.34; riftRoll = -0.78;
        } else if (atk.feintStep === 3) {
          dmg = COMBAT.DMG_SWORD_FEINT_3_HIT; lbl = 'X字斩'; col = '#6ef5dd'; sc = 1.04; stunDur = 0.28; riftRoll = 0.78;
        } else if (atk.feintStep === 2) {
          dmg = COMBAT.DMG_SWORD_FEINT_2; lbl = '刺剑'; col = '#8ef7ff'; sc = 0.96; stunDur = 0.26;
        } else {
          dmg = COMBAT.DMG_SWORD_FEINT_1; lbl = '撩剑'; col = '#9ef5e8'; sc = 0.94; stunDur = 0.26;
        }
      }
      const isSpearMultiThrust = isSpear && (atk.feintStep === 2 || kind === 'SPEAR_F2B' || kind === 'SPEAR_F2C');
      const heavyFeel = isDashThrust || kind === 'FEINT_X2' || kind === 'SPEAR_F2C';
      this.emit({ k: 'sfx', fn: 'playImpact', args: [heavyFeel, false] });
      this.hitStop = isSpearMultiThrust ? 0.015 : (heavyFeel ? 0.055 : 0.032);
      if (heavyFeel) {
        this.emit({ k: 'camShake', val: 0.2 });
        this.emit({ k: 'shockwave', x: mx, y: my, z: mz, color: isSpear ? [1.0, 0.62, 0.32] : [0.42, 0.98, 0.96], sR: 0.2, eR: 3.0, dur: 0.26, pitch: PI * 0.5, yaw: atk.yaw, thick: false });
      }
      if (riftRoll !== null) {
        this.emit({ k: 'slashRift', x: mx, y: my, z: mz, yaw: atk.yaw + (isSpear ? PI * 0.5 : 0), roll: riftRoll, color: isSpear ? [1.0, 0.62, 0.32] : [0.45, 1.0, 0.92], len: heavyFeel ? 3.8 : 3.2, dur: 0.36 });
      }
      def.takeDamage(dmg, atk, lbl, col, sc);
      this.emit({ k: 'particles', x: mx, y: my, z: mz, count: heavyFeel ? 22 : 12, color: isSpear ? [1.0, 0.68, 0.34] : [0.45, 0.96, 0.88], minSpd: 2, maxSpd: heavyFeel ? 8.5 : 6, type: 1 });
      if (!isSpearMultiThrust && (def.state === ST.IDLE || def.state === ST.HITSTUN)) def.setState(ST.HITSTUN, stunDur);
      return;
    }

    if (kind === 'SPEAR_VAULT_STAB') {
      this.emit({ k: 'sfx', fn: 'playImpact', args: [true, true] });
      this.hitStop = 0.11;
      this.emit({ k: 'camShake', val: 0.44 });
      this.emit({ k: 'shockwave', x: mx, y: my, z: mz, color: [1.0, 0.55, 0.25], sR: 0.25, eR: 4.8, dur: 0.40, pitch: PI * 0.5, yaw: atk.yaw, thick: true });
      this.emit({ k: 'slashRift', x: mx, y: my, z: mz, yaw: atk.yaw + PI * 0.5, roll: 0, color: [1.0, 0.62, 0.28], len: 4.8, dur: 0.45 });
      this.emit({ k: 'dynLight', x: mx, y: my, z: mz, color: [1.0, 0.58, 0.26], intensity: 9.2, dur: 0.36 });
      this.emit({ k: 'particles', x: mx, y: my, z: mz, count: 40, color: [1.0, 0.68, 0.32], minSpd: 4, maxSpd: 13, type: 1 });
      def.vx = toX * 8.4; def.vz = toZ * 8.4;
      def.takeDamage(COMBAT.DMG_SPEAR_VAULT_STAB, atk, '翻身重刺!', '#ff9d5c', 1.36);
      if (def.state !== ST.BROKEN_KNEEL && def.state !== ST.DEAD) def.setState(ST.HITSTUN, 0.62);
      return;
    }

    if (kind === 'HEAVY') {
      if (def.isParrying()) {
        this.emit({ k: 'sfx', fn: 'playParryClang', args: [true] });
        this.hitStop = 0.13;
        this.emit({ k: 'camShake', val: 0.42 });
        this.emit({ k: 'shockwave', x: mx, y: my, z: mz, color: [1.0, 0.92, 0.65], sR: 0.25, eR: 4.8, dur: 0.42, pitch: PI * 0.5, yaw: def.yaw, thick: true });
        this.emit({ k: 'shockwave', x: mx, y: my, z: mz, color: [0.85, 0.95, 1.0], sR: 0.2, eR: 3.4, dur: 0.32, pitch: 0, yaw: 0, thick: false });
        this.emit({ k: 'dynLight', x: mx, y: my, z: mz, color: [1.0, 0.92, 0.7], intensity: 9.0, dur: 0.42 });
        this.emit({ k: 'particles', x: mx, y: my, z: mz, count: 42, color: [1.0, 0.88, 0.52], minSpd: 4, maxSpd: 13, type: 1 });

        const isSpearDef = (def.weapon === WEAPON.SPEAR);
        atk.vx = -toX * (isSpearDef ? 2.2 : 6.5); atk.vz = -toZ * (isSpearDef ? 2.2 : 6.5);
        const broke = atk.loseStance(1);
        if (!broke) atk.setState(ST.STAGGER, 1.15);
        def.setState(ST.PARRY_READY, 0.96);
        if (isSpearDef) {
          this.triggerSpearParryPassThrough(def, atk);
          this.emit({ k: 'calligraphy', main: '招架 · 穿身卸力！', sub: '惊魂枪穿行至敌后 · 立即回身反击！', color: '#ffe29c', dramatic: false });
        } else {
          this.emit({ k: 'calligraphy', main: '招架成功！', sub: '蓄劲震僵 · 触发高收益反击窗口！', color: '#fff2c4', dramatic: false });
        }
        return;
      }
      if (def.state === ST.HEAVY_SLASH && def.stateT >= def.moveHitT - 0.10 && def.stateT <= def.moveHitT + 0.18 && !def.hitDone) {
        this.emit({ k: 'sfx', fn: 'playParryClang', args: [true] });
        this.hitStop = 0.12;
        this.emit({ k: 'camShake', val: 0.45 });
        this.emit({ k: 'shockwave', x: mx, y: my, z: mz, color: [1.0, 0.72, 0.3], sR: 0.3, eR: 5.2, dur: 0.45, pitch: PI * 0.5, yaw: atk.yaw, thick: true });
        this.emit({ k: 'dynLight', x: mx, y: my, z: mz, color: [1.0, 0.75, 0.35], intensity: 9.0, dur: 0.4 });
        this.emit({ k: 'particles', x: mx, y: my, z: mz, count: 44, color: [1.0, 0.78, 0.35], minSpd: 5, maxSpd: 14, type: 1 });
        this.emit({ k: 'calligraphy', main: '兵刃相交！', sub: '双劲对撼 · 势均力敌', color: '#ffd778', dramatic: false });
        atk.vx = -toX * 7.5; atk.vz = -toZ * 7.5;
        def.vx = toX * 7.5; def.vz = toZ * 7.5;
        def.hitDone = true;
        return;
      }
      const baseHeavy = isSpear ? COMBAT.DMG_SPEAR_HEAVY : COMBAT.DMG_HEAVY;
      const beatFeint = def.isFeinting() || def.state === ST.FEINT;
      if (beatFeint) {
        const dmg = Math.round(baseHeavy * COMBAT.HEAVY_VS_FEINT_MULT);
        this.emit({ k: 'sfx', fn: 'playImpact', args: [true, true] });
        this.hitStop = 0.12;
        this.emit({ k: 'camShake', val: 0.46 });
        this.emit({ k: 'shockwave', x: mx, y: my, z: mz, color: [1.0, 0.45, 0.18], sR: 0.3, eR: 5.0, dur: 0.44, pitch: PI * 0.5, yaw: atk.yaw, thick: true });
        this.emit({ k: 'slashRift', x: mx, y: my, z: mz, yaw: atk.yaw, roll: isSpear ? 1.55 : 0.25, color: [1.0, 0.52, 0.18], len: isSpear ? 4.4 : 3.8, dur: 0.42 });
        this.emit({ k: 'dynLight', x: mx, y: my, z: mz, color: [1.0, 0.48, 0.2], intensity: 9.2, dur: 0.4 });
        this.emit({ k: 'particles', x: mx, y: my, z: mz, count: 40, color: [1.0, 0.58, 0.22], minSpd: 4, maxSpd: 12, type: 1 });
        this.emit({ k: 'particles', x: mx, y: my, z: mz, count: 14, color: [0.1, 0.08, 0.12], minSpd: 1.5, maxSpd: 5, minSize: 0.45, maxSize: 0.85, type: 2, gravity: 0.5 });
        this.emit({ k: 'calligraphy', main: '蓄劲破虚 · 1.5倍破伤！', sub: isSpear ? '惊魂横斩 · 以力破巧' : '以力破巧 · 劲透重霄', color: '#ff9d47', dramatic: false });
        this.stats[atk.role].doubles++;

        def.vx = toX * 7.2; def.vz = toZ * 7.2;
        def.takeDamage(dmg, atk, '破虚1.5×!', '#ff9d47', 1.32);
        const broke = def.loseStance(1);
        if (!broke && def.state !== ST.DEAD) def.setState(ST.HITSTUN, 0.50);
        return;
      }
      this.emit({ k: 'sfx', fn: 'playImpact', args: [true, false] });
      this.hitStop = 0.07;
      this.emit({ k: 'camShake', val: 0.26 });
      this.emit({ k: 'shockwave', x: mx, y: my, z: mz, color: [1.0, 0.65, 0.28], sR: 0.2, eR: 3.2, dur: 0.3, pitch: PI * 0.5, yaw: atk.yaw, thick: false });
      if (isSpear) this.emit({ k: 'slashRift', x: mx, y: my, z: mz, yaw: atk.yaw, roll: 1.55, color: [1.0, 0.68, 0.28], len: 4.0, dur: 0.34 });
      this.emit({ k: 'particles', x: mx, y: my, z: mz, count: 24, color: [1.0, 0.7, 0.32], minSpd: 3, maxSpd: 9, type: 1 });
      def.vx = toX * 5.2; def.vz = toZ * 5.2;
      def.takeDamage(baseHeavy, atk, isSpear ? '惊魂横斩' : '蓄劲', '#ffd07d', 1.1);
      if (def.state === ST.IDLE || def.state === ST.STAGGER) def.setState(ST.HITSTUN, 0.38);
      return;
    }

    if (kind === 'COUNTER' || kind === 'THRUST' || kind === 'SPEAR_SLAM') {
      const isSlam = (kind === 'SPEAR_SLAM');
      const isThrust = (kind === 'THRUST');
      if (isSlam) {
        this.emit({ k: 'sfx', fn: 'playSpearSlam', args: [] });
        this.hitStop = 0.13;
        this.emit({ k: 'camShake', val: 0.64 });
        this.emit({ k: 'shockwave', x: atk.x, y: 0.22, z: atk.z, color: [1.0, 0.68, 0.28], sR: 0.35, eR: 6.8, dur: 0.48, pitch: 0, yaw: 0, thick: true });
        this.emit({ k: 'shockwave', x: mx, y: 0.45, z: mz, color: [1.0, 0.88, 0.52], sR: 0.25, eR: 5.0, dur: 0.38, pitch: 0, yaw: 0, thick: false });
        this.emit({ k: 'dynLight', x: mx, y: 1.1, z: mz, color: [1.0, 0.68, 0.28], intensity: 11.5, dur: 0.46 });
        this.emit({ k: 'particles', x: mx, y: 0.5, z: mz, count: 58, color: [1.0, 0.72, 0.32], minSpd: 5, maxSpd: 16, type: 1 });
        def.vx = toX * 9.0; def.vz = toZ * 9.0;
        def.takeDamage(COMBAT.DMG_SPEAR_SLAM, atk, '惊魂坠月砸!', '#ffbe6b', 1.44);
      } else {
        this.emit({ k: 'sfx', fn: 'playImpact', args: [true, true] });
        if (!isThrust) this.emit({ k: 'sfx', fn: 'playParryClang', args: [false] });
        this.hitStop = isThrust ? 0.12 : 0.11;
        this.emit({ k: 'camShake', val: isThrust ? 0.48 : 0.42 });
        const col = isThrust ? [0.55, 0.96, 1.0] : [0.95, 0.96, 1.0];
        this.emit({ k: 'shockwave', x: mx, y: my, z: mz, color: col, sR: 0.25, eR: isThrust ? 5.6 : 4.8, dur: 0.42, pitch: PI * 0.5, yaw: atk.yaw, thick: true });
        if (isThrust) {
          this.emit({ k: 'slashRift', x: mx, y: my, z: mz, yaw: atk.yaw + PI * 0.5, roll: 0, color: col, len: 5.2, dur: 0.5 });
        } else {
          this.emit({ k: 'slashRift', x: mx, y: my, z: mz, yaw: atk.yaw, roll: 0.52, color: [0.92, 0.96, 1.0], len: 4.6, dur: 0.48 });
          this.emit({ k: 'slashRift', x: mx, y: my, z: mz, yaw: atk.yaw, roll: -0.52, color: [1.0, 0.88, 0.55], len: 4.6, dur: 0.48 });
        }
        this.emit({ k: 'dynLight', x: mx, y: my, z: mz, color: col, intensity: 9.5, dur: 0.4 });
        this.emit({ k: 'particles', x: mx, y: my, z: mz, count: 44, color: isThrust ? [0.62, 0.98, 1.0] : [1.0, 0.95, 0.72], minSpd: 4, maxSpd: 14, type: 1 });
        def.vx = toX * (isThrust ? 8.6 : 7.6); def.vz = toZ * (isThrust ? 8.6 : 7.6);
        def.takeDamage(isThrust ? COMBAT.DMG_THRUST : COMBAT.DMG_COUNTER, atk, isThrust ? '惊鸿突刺!' : (isSpear ? '穿身回马刺!' : '反击重创!'), isThrust ? '#8ef7ff' : '#fff5cf', 1.38);
      }

      atk.grantDashCharge();
      const healed = Math.min(COMBAT.COUNTER_HEAL, COMBAT.MAX_HP - atk.hp);
      atk.hp = Math.min(COMBAT.MAX_HP, atk.hp + COMBAT.COUNTER_HEAL);
      let restored = false;
      if (!atk.stanceBroken && atk.stance < COMBAT.MAX_STANCE) { atk.stance++; restored = true; }
      const bonusTxt = restored
        ? `+1 定力${healed > 0 ? ` · +${Math.round(healed)}气血` : ''}`
        : (healed > 0 ? `+${Math.round(healed)} 气血` : (isSlam ? '震岳破气!' : (isThrust ? '破气乘势!' : '气势如虹!')));
      this.emit({ k: 'floatText', wx: atk.x, wy: 2.35, wz: atk.z, text: bonusTxt, color: '#7fffe8', scale: 1.08 });
      this.emit({ k: 'particles', x: atk.x, y: 1.2, z: atk.z, count: 16, color: [0.48, 1.0, 0.88], minSpd: 1.5, maxSpd: 5, type: 0 });

      if (def.state !== ST.BROKEN_KNEEL && def.state !== ST.DEAD) def.setState(ST.HITSTUN, isSlam ? 0.68 : (isThrust ? 0.62 : 0.58));
      return;
    }

    if (kind === 'C1' || kind === 'C2' || kind === 'C3' || kind === 'C3_X2') {
      const isX2 = (kind === 'C3_X2');
      const idx = kind === 'C1' ? 0 : (kind === 'C2' ? 1 : 2);
      const dmg = COMBAT.DMG_WRAP_COMBO[idx];
      const lbl = kind === 'C1' ? '绕背·撩' : (kind === 'C2' ? '绕背·刺' : (isX2 ? 'X字斩!' : 'X字斩'));
      this.emit({ k: 'sfx', fn: 'playImpact', args: [isX2, isX2] });
      this.hitStop = isX2 ? 0.10 : 0.048;
      this.emit({ k: 'camShake', val: isX2 ? 0.42 : 0.18 });
      this.emit({ k: 'shockwave', x: mx, y: my, z: mz, color: [0.42, 1.0, 0.88], sR: 0.2, eR: isX2 ? 4.8 : 2.6, dur: 0.34, pitch: isX2 ? 0 : PI * 0.5, yaw: atk.yaw, thick: isX2 });
      const roll = kind === 'C3' ? 0.78 : (isX2 ? -0.78 : (idx - 1) * 0.55);
      this.emit({ k: 'slashRift', x: mx, y: my, z: mz, yaw: atk.yaw, roll, color: [0.45, 1.0, 0.9], len: idx === 2 ? 4.4 : 3.2, dur: 0.40 });
      this.emit({ k: 'dynLight', x: mx, y: my, z: mz, color: [0.45, 1.0, 0.9], intensity: isX2 ? 8.5 : 5.0, dur: 0.3 });
      this.emit({ k: 'particles', x: mx, y: my, z: mz, count: isX2 ? 36 : 18, color: [0.45, 1.0, 0.88], minSpd: 3, maxSpd: isX2 ? 12 : 8, type: 1 });
      if (isX2) { def.vx = toX * 8.2; def.vz = toZ * 8.2; }
      def.takeDamage(dmg, atk, lbl, '#7fffe8', isX2 ? 1.3 : 1.05);
      if (def.state !== ST.BROKEN_KNEEL && def.state !== ST.DEAD) def.setState(ST.HITSTUN, isX2 ? 0.55 : 0.62);
    }
  }

  updateFighter(f, opp, dt) {
    const prevX = f.x, prevZ = f.z;
    f.stateT += dt;
    if (f.skillCd > 0) f.skillCd = Math.max(0, f.skillCd - dt);
    if (f.qiBreakWindow > 0) f.qiBreakWindow = Math.max(0, f.qiBreakWindow - dt);
    if (f.voidPhaseTimer > 0) f.voidPhaseTimer = Math.max(0, f.voidPhaseTimer - dt);
    if (f.poisonTimer > 0) {
      f.poisonTimer = Math.max(0, f.poisonTimer - dt);
      if (f.poisonTimer <= 0) { f.poisonLeft = 0; f.poisonDist = 0; }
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
      f.startParry(opp);
    }

    if (f.stanceBroken && f.state !== ST.EXEC_VICTIM && f.state !== ST.DEAD) {
      f.brokenTimer -= dt;
      if (f.brokenTimer <= 0) {
        f.stanceBroken = false;
        f.brokenTimer = 0;
        f.stance = COMBAT.MAX_STANCE;
        this.emit({ k: 'sfx', fn: 'playQiReady', args: [] });
        this.emit({ k: 'shockwave', x: f.x, y: 0.9, z: f.z, color: f.isP1 ? [0.45, 1.0, 0.9] : [1.0, 0.8, 0.35], sR: 0.3, eR: 4.2, dur: 0.42, pitch: 0, yaw: 0, thick: false });
        this.emit({ k: 'floatText', wx: f.x, wy: 2.35, wz: f.z, text: '定力复满!', color: '#8efae5', scale: 1.15 });
        this.emit({ k: 'particles', x: f.x, y: 1.1, z: f.z, count: 28, color: [1.0, 0.9, 0.55], minSpd: 2, maxSpd: 7, type: 0 });
      }
    }

    const dx = opp.x - f.x, dz = opp.z - f.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    const toX = dx / dist, toZ = dz / dist;
    const rightX = -toZ, rightZ = toX;

    switch (f.state) {
      case ST.IDLE: {
        const spd = f.stanceBroken ? 4.3 : 5.3;
        let tvx, tvz;
        if (f.freeAimYaw !== null) {
          const cfx = Math.sin(f.freeAimYaw), cfz = Math.cos(f.freeAimYaw);
          const crx = -cfz, crz = cfx;
          tvx = (cfx * f.moveInput.f + crx * f.moveInput.r) * spd;
          tvz = (cfz * f.moveInput.f + crz * f.moveInput.r) * spd;
          if (Math.hypot(tvx, tvz) > 0.35) {
            f.yaw = lerpAngle(f.yaw, Math.atan2(tvx, tvz), Math.min(1, dt * 13));
          }
        } else {
          f.faceTarget(opp, Math.min(1, dt * 12));
          tvx = (toX * f.moveInput.f + rightX * f.moveInput.r) * spd;
          tvz = (toZ * f.moveInput.f + rightZ * f.moveInput.r) * spd;
        }
        f.vx = lerp(f.vx, tvx, Math.min(1, dt * 12));
        f.vz = lerp(f.vz, tvz, Math.min(1, dt * 12));
        break;
      }
      case ST.DASH: {
        f.faceTarget(opp, Math.min(1, dt * 10));
        f.vx *= Math.pow(0.08, dt); f.vz *= Math.pow(0.08, dt);
        if (f.stateT >= f.stateDur) f.setState(ST.IDLE);
        break;
      }
      case ST.SKILL_CAST: {
        if (f.skillKind === 'qi_break') {
          const dashDur = Math.max(0.12, f.moveLungeT || 0.16);
          if (f.stateT <= dashDur && f.thrustStart && f.thrustEnd) {
            const k = easeOutCubic(clamp(f.stateT / dashDur, 0, 1));
            const pt = clampToArena(lerp(f.thrustStart.x, f.thrustEnd.x, k), lerp(f.thrustStart.z, f.thrustEnd.z, k), this.mapId, 0.55);
            f.x = pt.x; f.z = pt.z; f.vx = f.vz = 0;
            f.faceTarget(opp, 1.0, true);
          } else { f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt); }
          if (!f.hitDone && f.stateT >= f.moveHitT) {
            f.hitDone = true;
            this.resolveSkillQiBreak(f, opp);
          }
        } else {
          f.faceTarget(opp, Math.min(1, dt * 14));
          f.vx *= Math.pow(0.04, dt); f.vz *= Math.pow(0.04, dt);
          if (!f.hitDone && f.stateT >= f.moveHitT) {
            f.hitDone = true;
            this.spawnPoisonDart(f, opp);
          }
        }
        if (f.stateT >= f.stateDur) f.setState(ST.IDLE);
        break;
      }
      case ST.WEAPON_SWITCH: {
        f.faceTarget(opp, Math.min(1, dt * 8));
        f.vx *= Math.pow(0.04, dt); f.vz *= Math.pow(0.04, dt);
        if (!f.switchSwapped && f.stateT >= f.switchSwapT) {
          f.switchSwapped = true;
          f.weapon = f.switchTarget || (f.weapon === WEAPON.SWORD ? WEAPON.SPEAR : WEAPON.SWORD);
          const toSpear = f.weapon === WEAPON.SPEAR;
          const col = toSpear ? [1.0, 0.62, 0.32] : [0.42, 0.98, 0.92];
          this.emit({ k: 'sfx', fn: 'playWeaponSwitch', args: [toSpear] });
          this.emit({ k: 'shockwave', x: f.x, y: 1.15, z: f.z, color: col, sR: 0.25, eR: 2.5, dur: 0.28, pitch: 0, yaw: 0, thick: false });
          this.emit({ k: 'dynLight', x: f.x, y: 1.35, z: f.z, color: col, intensity: 5.5, dur: 0.24 });
          this.emit({ k: 'particles', x: f.x, y: 1.2, z: f.z, count: 16, color: col, minSpd: 2, maxSpd: 6.5, type: 1 });
          this.emit({ k: 'floatText', wx: f.x, wy: 2.32, wz: f.z, text: `换兵 · ${WEAPON_META[f.weapon].name}`, color: toSpear ? '#ffaa66' : '#7fffe8', scale: 1.04 });
        }
        if (f.stateT >= f.stateDur) f.setState(ST.IDLE);
        break;
      }
      case ST.FEINT: {
        const isSpear = f.weapon === WEAPON.SPEAR;
        f.faceTarget(opp, Math.min(1, dt * (f.isDashFeint ? 14 : 10)));
        if (f.stateT < f.moveLungeT && dist > (f.isDashFeint ? 1.55 : (isSpear ? 2.05 : 1.75))) {
          const lunge = f.isDashFeint
            ? Math.min(24.0, (dist - 1.48) * 11.0)
            : Math.min(9.5, (dist - 1.65) * 6.0);
          f.vx = Math.sin(f.yaw) * lunge; f.vz = Math.cos(f.yaw) * lunge;
          if (f.isDashFeint && Math.random() < 0.55) {
            this.emit({ k: 'particles', x: f.x, y: 0.95, z: f.z, count: 2, color: isSpear ? [1.0, 0.62, 0.32] : [0.42, 0.98, 0.96], vx: -f.vx * 0.25, vz: -f.vz * 0.25, minSpd: 0.5, maxSpd: 2.2, minSize: 0.12, maxSize: 0.22, minLife: 0.14, maxLife: 0.24, type: 0 });
          }
        } else { f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt); }
        if (!f.hitDone && f.stateT >= f.moveHitT) {
          f.hitDone = true;
          this.resolveMeleeStrike(f, opp, 'FEINT');
        }
        if (f.state === ST.FEINT && !isSpear && f.feintStep === 3 && !f.hit2Done && f.moveHit2T > 0 && f.stateT >= f.moveHit2T) {
          f.hit2Done = true;
          this.emit({ k: 'sfx', fn: 'playFeintSlash', args: [3] });
          this.resolveMeleeStrike(f, opp, 'FEINT_X2');
        }
        if (f.state === ST.FEINT && isSpear && f.feintStep === 2) {
          if (!f.hit2Done && f.moveHit2T > 0 && f.stateT >= f.moveHit2T) {
            f.hit2Done = true;
            this.emit({ k: 'sfx', fn: 'playFeintSlash', args: [2] });
            this.resolveMeleeStrike(f, opp, 'SPEAR_F2B');
          }
          if (f.state === ST.FEINT && !f.hit3Done && f.moveHit3T > 0 && f.stateT >= f.moveHit3T) {
            f.hit3Done = true;
            this.emit({ k: 'sfx', fn: 'playFeintSlash', args: [3] });
            this.resolveMeleeStrike(f, opp, 'SPEAR_F2C');
          }
        }
        if (f.state === ST.FEINT && f.queuedCombo && f.moveChainT > 0 && f.stateT >= f.moveChainT) {
          const m = f.startupMult();
          f.faceTarget(opp, 1.0);
          if (!isSpear && f.feintStep === 1) {
            const hitT = 0.17 * m;
            f.setState(ST.FEINT, hitT + 0.30);
            f.feintStep = 2; f.moveHitT = hitT; f.moveLungeT = hitT + 0.03; f.moveChainT = hitT + 0.10;
            this.emit({ k: 'sfx', fn: 'playFeintSlash', args: [2] });
          } else if (!isSpear && f.feintStep === 2) {
            const hitT = 0.22 * m, hit2T = hitT + 0.11;
            f.setState(ST.FEINT, hit2T + 0.44);
            f.feintStep = 3; f.moveHitT = hitT; f.moveHit2T = hit2T; f.moveLungeT = hitT + 0.04; f.moveChainT = 0;
            this.emit({ k: 'sfx', fn: 'playFeintSlash', args: [3] });
          } else if (isSpear && f.feintStep === 1) {
            const hitT = COMBAT.SPEAR_F2_STARTUP * m, hit2T = hitT + 0.12, hit3T = hitT + 0.24;
            f.setState(ST.FEINT, hit3T + COMBAT.SPEAR_F2_RECOVERY);
            f.feintStep = 2; f.moveHitT = hitT; f.moveHit2T = hit2T; f.moveHit3T = hit3T; f.moveLungeT = hit2T; f.moveChainT = hit3T + COMBAT.SPEAR_F2_LOOP_GAP;
            this.emit({ k: 'sfx', fn: 'playFeintSlash', args: [1] });
          } else if (isSpear && f.feintStep === 2) {
            const hitT = 0.24 * m;
            f.setState(ST.FEINT, hitT + 0.44);
            f.feintStep = 1; f.moveHitT = hitT; f.moveLungeT = hitT + 0.04; f.moveChainT = hitT + COMBAT.SPEAR_F1_CHAIN_GAP;
            this.emit({ k: 'sfx', fn: 'playFeintSlash', args: [0] });
          }
        } else if (f.state === ST.FEINT && f.stateT >= f.stateDur) {
          f.setState(ST.IDLE);
        }
        break;
      }
      case ST.FEINT_WRAP: {
        const k = easeOutCubic(clamp(f.stateT / f.stateDur, 0, 1));
        if (f.wrapStyle === 'vault') {
          f.x = lerp(f.wrapStart.x, f.wrapEnd.x, k);
          f.z = lerp(f.wrapStart.z, f.wrapEnd.z, k);
          f.vx = f.vz = 0;
          f.faceTarget(opp, 1.0, true);
          if (f.stateT >= f.stateDur) {
            const m = f.startupMult();
            const hitT = 0.15 * m;
            f.setState(ST.SPEAR_VAULT_STAB, 0.44 + hitT);
            f.moveHitT = hitT; f.moveLungeT = hitT + 0.04; f.invuln = 0.28;
            this.emit({ k: 'sfx', fn: 'playWhoosh', args: [1200, 0.22, 0.30] });
          }
        } else {
          const sideX = -(f.wrapEnd.z - f.wrapStart.z), sideZ = (f.wrapEnd.x - f.wrapStart.x);
          const sl = Math.hypot(sideX, sideZ) || 1;
          const arc = Math.sin(k * PI) * 1.45;
          const pt = clampToArena(
            lerp(f.wrapStart.x, f.wrapEnd.x, k) + (sideX / sl) * arc,
            lerp(f.wrapStart.z, f.wrapEnd.z, k) + (sideZ / sl) * arc,
            this.mapId, 0.55
          );
          f.x = pt.x; f.z = pt.z;
          f.vx = f.vz = 0;
          f.faceTarget(opp, 1.0, true);
          if (f.stateT >= f.stateDur) {
            const preQueued = f.queuedCombo;
            const m = f.startupMult();
            const hitT = 0.11 * m;
            f.setState(ST.FEINT_C1, 0.51 + hitT);
            f.moveHitT = hitT;
            f.moveChainT = hitT + 0.12;
            f.queuedCombo = preQueued;
            this.emit({ k: 'sfx', fn: 'playFeintSlash', args: [1] });
          }
        }
        break;
      }
      case ST.SPEAR_VAULT_STAB: {
        f.faceTarget(opp, Math.min(1, dt * 16), true);
        if (f.stateT < f.moveLungeT && dist > 1.65) {
          f.vx = Math.sin(f.yaw) * 8.5; f.vz = Math.cos(f.yaw) * 8.5;
        } else { f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt); }
        if (!f.hitDone && f.stateT >= f.moveHitT) {
          f.hitDone = true;
          this.resolveMeleeStrike(f, opp, 'SPEAR_VAULT_STAB');
        }
        if (f.stateT >= f.stateDur) f.setState(ST.IDLE);
        break;
      }
      case ST.FEINT_C1: {
        f.faceTarget(opp, Math.min(1, dt * 14));
        f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt);
        if (!f.hitDone && f.stateT >= f.moveHitT) {
          f.hitDone = true;
          this.resolveMeleeStrike(f, opp, 'C1');
        }
        if (f.queuedCombo && f.stateT >= f.moveChainT) {
          const m = f.startupMult();
          const hitT = 0.15 * m;
          f.setState(ST.FEINT_C2, 0.47 + hitT);
          f.moveHitT = hitT; f.moveLungeT = hitT + 0.01; f.moveChainT = hitT + 0.11;
          this.emit({ k: 'sfx', fn: 'playFeintSlash', args: [2] });
        } else if (f.stateT >= f.stateDur) f.setState(ST.IDLE);
        break;
      }
      case ST.FEINT_C2: {
        f.faceTarget(opp, Math.min(1, dt * 14));
        if (f.stateT < f.moveLungeT && dist > 1.65) {
          f.vx = Math.sin(f.yaw) * 4.5; f.vz = Math.cos(f.yaw) * 4.5;
        } else { f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt); }
        if (!f.hitDone && f.stateT >= f.moveHitT) {
          f.hitDone = true;
          this.resolveMeleeStrike(f, opp, 'C2');
        }
        if (f.queuedCombo && f.stateT >= f.moveChainT) {
          const m = f.startupMult();
          const hitT = 0.22 * m, hit2T = hitT + 0.11;
          f.setState(ST.FEINT_C3, hit2T + 0.44);
          f.moveHitT = hitT; f.moveHit2T = hit2T; f.moveLungeT = hitT - 0.02;
          this.emit({ k: 'sfx', fn: 'playFeintSlash', args: [3] });
        } else if (f.stateT >= f.stateDur) f.setState(ST.IDLE);
        break;
      }
      case ST.FEINT_C3: {
        f.faceTarget(opp, Math.min(1, dt * 12));
        if (f.stateT < f.moveLungeT && dist > 1.7) {
          f.vx = Math.sin(f.yaw) * 5.2; f.vz = Math.cos(f.yaw) * 5.2;
        } else { f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt); }
        if (!f.hitDone && f.stateT >= f.moveHitT) {
          f.hitDone = true;
          this.resolveMeleeStrike(f, opp, 'C3');
        }
        if (!f.hit2Done && f.moveHit2T > 0 && f.stateT >= f.moveHit2T) {
          f.hit2Done = true;
          this.emit({ k: 'sfx', fn: 'playFeintSlash', args: [3] });
          this.resolveMeleeStrike(f, opp, 'C3_X2');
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
        if (f.qiTierChimed < 1 && f.chargeTime >= th) {
          f.qiTierChimed = 1;
          this.emit({ k: 'sfx', fn: 'playQiReady', args: [] });
          this.emit({ k: 'shockwave', x: f.x, y: 1.1, z: f.z, color: [0.55, 0.98, 1.0], sR: 2.1, eR: 0.3, dur: 0.26, pitch: 0, yaw: 0, thick: false });
          this.emit({ k: 'dynLight', x: f.x, y: 1.3, z: f.z, color: [0.55, 0.96, 1.0], intensity: 6.0, dur: 0.24 });
        } else if (f.qiTierChimed < 2 && qiRatio >= 0.50) {
          f.qiTierChimed = 2;
          this.emit({ k: 'sfx', fn: 'playQiReady', args: [] });
          this.emit({ k: 'shockwave', x: f.x, y: 1.15, z: f.z, color: [1.0, 0.84, 0.42], sR: 2.5, eR: 0.3, dur: 0.28, pitch: 0, yaw: 0, thick: false });
          this.emit({ k: 'dynLight', x: f.x, y: 1.35, z: f.z, color: [1.0, 0.82, 0.35], intensity: 7.2, dur: 0.26 });
        } else if (f.qiTierChimed < 3 && isFull) {
          f.qiTierChimed = 3;
          this.emit({ k: 'sfx', fn: 'playQiReady', args: [] });
          this.emit({ k: 'shockwave', x: f.x, y: 1.2, z: f.z, color: [1.0, 0.92, 0.48], sR: 0.3, eR: 3.4, dur: 0.32, pitch: 0, yaw: 0, thick: true });
          this.emit({ k: 'dynLight', x: f.x, y: 1.4, z: f.z, color: [1.0, 0.88, 0.42], intensity: 9.0, dur: 0.32 });
        }
        // Infinite hold: reaching full charge locks power at max without auto-releasing!
        break;
      }
      case ST.HEAVY_SLASH: {
        f.faceTarget(opp, f.stateT < f.moveHitT - 0.02 ? Math.min(1, dt * 10) : 0);
        if (f.stateT >= f.moveLungeT && f.stateT < f.moveHitT + 0.06 && dist > 1.75) {
          const lunge = Math.min(10.8, (dist - 1.65) * 6.8);
          f.vx = Math.sin(f.yaw) * lunge; f.vz = Math.cos(f.yaw) * lunge;
        } else { f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt); }
        if (!f.hitDone && f.stateT >= f.moveHitT) {
          f.hitDone = true;
          this.emit({ k: 'sfx', fn: 'playWhoosh', args: [360, 0.24, 0.32] });
          this.resolveMeleeStrike(f, opp, 'HEAVY');
        }
        if (f.state === ST.HEAVY_SLASH && f.stateT >= f.stateDur) f.setState(ST.IDLE);
        break;
      }
      case ST.QI_CAST: {
        f.faceTarget(opp, f.stateT < f.moveHitT ? 1.0 : 0);
        f.vx *= Math.pow(0.03, dt); f.vz *= Math.pow(0.03, dt);
        if (!f.hitDone && f.stateT >= f.moveHitT) {
          f.hitDone = true;
          this.spawnSwordQi(f, opp);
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
          const dirX = Math.sin(f.yaw), dirZ = Math.cos(f.yaw);
          const travel = f.pierceIsFull
            ? COMBAT.SPEAR_PIERCE_DIST_MAX
            : lerp(COMBAT.SPEAR_PIERCE_DIST_MIN, COMBAT.SPEAR_PIERCE_DIST_MID_MAX, f.pierceRatio);
          const safeEnd = clampToArena(f.x + dirX * travel, f.z + dirZ * travel, this.mapId, 0.55);
          f.pierceStart = { x: f.x, z: f.z };
          f.pierceEnd = { x: safeEnd.x, z: safeEnd.z };
        } else if (f.stateT <= eT) {
          const k = easeOutCubic(clamp((f.stateT - sT) / Math.max(0.01, eT - sT), 0, 1));
          f.x = lerp(f.pierceStart.x, f.pierceEnd.x, k);
          f.z = lerp(f.pierceStart.z, f.pierceEnd.z, k);
          f.vx = f.vz = 0;
          const col = f.pierceIsFull ? [1.0, 0.84, 0.34] : [1.0, 0.56, 0.24];
          if (Math.random() < 0.36) {
            this.emit({ k: 'afterimage', role: f.role, x: f.x, y: 0, z: f.z, yaw: f.yaw, color: col, dur: 0.32 });
          }
          if (!f.pierceHitDone) {
            const hitRad = f.pierceIsFull
              ? COMBAT.SPEAR_PIERCE_RADIUS_MAX
              : lerp(COMBAT.SPEAR_PIERCE_RADIUS_MIN, 2.05, f.pierceRatio);
            if (Math.hypot(opp.x - f.x, opp.z - f.z) <= hitRad) {
              f.pierceHitDone = true;
              this.resolveSpearPierceHit(f, opp);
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
        if (f.parryPassDur > 0 && f.parryPassStart && f.stateT <= f.parryPassDur) {
          const tfx = Math.sin(opp.yaw), tfz = Math.cos(opp.yaw);
          const safeB = clampToArena(opp.x - tfx * 1.95, opp.z - tfz * 1.95, this.mapId, 0.72);
          f.parryPassEnd = { x: safeB.x, z: safeB.z };
          const k = easeOutCubic(clamp(f.stateT / f.parryPassDur, 0, 1));
          const sideX = -(safeB.z - f.parryPassStart.z), sideZ = (safeB.x - f.parryPassStart.x);
          const sl = Math.hypot(sideX, sideZ) || 1;
          const arc = Math.sin(k * PI) * 0.85;
          const pt = clampToArena(
            lerp(f.parryPassStart.x, safeB.x, k) + (sideX / sl) * arc,
            lerp(f.parryPassStart.z, safeB.z, k) + (sideZ / sl) * arc,
            this.mapId, 0.55
          );
          f.x = pt.x; f.z = pt.z;
          f.vx = f.vz = 0;
          f.faceTarget(opp, 1.0, true);
        } else {
          f.faceTarget(opp, Math.min(1, dt * 14), true);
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
        } else { f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt); }
        if (!f.hitDone && f.stateT >= f.moveHitT) {
          f.hitDone = true;
          this.resolveMeleeStrike(f, opp, 'COUNTER');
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
          f.faceTarget(opp, 1.0, true);
        } else { f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt); }
        if (!f.hitDone && f.stateT >= f.moveHitT) {
          f.hitDone = true;
          this.resolveMeleeStrike(f, opp, isSpear ? 'SPEAR_SLAM' : 'THRUST');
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
        if (f.stateT >= 0.36 && !f.execBeats[0]) {
          f.execBeats[0] = true;
          this.emit({ k: 'afterimage', role: f.role, x: f.x, y: 0, z: f.z, yaw: f.yaw, color: [1.0, 0.35, 0.22], dur: 0.55 });
          f.x = opp.x + o.nx * 1.95; f.z = opp.z + o.nz * 1.95;
          f.faceTarget(opp, 1.0);
          this.emit({ k: 'sfx', fn: 'playExecutionBeat', args: [1] });
          this.hitStop = 0.08;
          this.emit({ k: 'camShake', val: 0.45 });
          this.emit({ k: 'slashRift', x: opp.x, y: 1.25, z: opp.z, yaw: f.yaw, roll: 0.15, color: [1.0, 0.35, 0.22], len: 5.6, dur: 0.65 });
          this.emit({ k: 'shockwave', x: opp.x, y: 1.2, z: opp.z, color: [1.0, 0.42, 0.22], sR: 0.2, eR: 4.5, dur: 0.38, pitch: PI * 0.5, yaw: f.yaw, thick: true });
          this.emit({ k: 'dynLight', x: opp.x, y: 1.4, z: opp.z, color: [1.0, 0.3, 0.2], intensity: 10.0, dur: 0.35 });
          this.emit({ k: 'particles', x: opp.x, y: 1.25, z: opp.z, count: 42, color: [1.0, 0.45, 0.24], minSpd: 4, maxSpd: 14, type: 1 });
          opp.takeDamage(COMBAT.DMG_EXECUTION[0], f, '破击·一闪', '#ff926b', 1.25);
        }
        if (f.stateT >= 0.80 && !f.execBeats[1]) {
          f.execBeats[1] = true;
          this.emit({ k: 'sfx', fn: 'playExecutionBeat', args: [2] });
          this.hitStop = 0.08;
          this.emit({ k: 'camShake', val: 0.5 });
          this.emit({ k: 'slashRift', x: opp.x, y: 1.35, z: opp.z, yaw: f.yaw, roll: -0.68, color: [1.0, 0.82, 0.42], len: 5.4, dur: 0.62 });
          this.emit({ k: 'shockwave', x: opp.x, y: 1.2, z: opp.z, color: [1.0, 0.85, 0.4], sR: 0.2, eR: 4.8, dur: 0.4, pitch: 0, yaw: 0, thick: true });
          this.emit({ k: 'dynLight', x: opp.x, y: 1.4, z: opp.z, color: [1.0, 0.78, 0.35], intensity: 10.0, dur: 0.35 });
          this.emit({ k: 'particles', x: opp.x, y: 1.3, z: opp.z, count: 44, color: [1.0, 0.84, 0.42], minSpd: 5, maxSpd: 14, type: 1 });
          opp.takeDamage(COMBAT.DMG_EXECUTION[1], f, '破击·裂空', '#ffd26b', 1.32);
        }
        if (f.stateT >= 1.24 && !f.execBeats[2]) {
          f.execBeats[2] = true;
          this.emit({ k: 'sfx', fn: 'playExecutionBeat', args: [3] });
          this.hitStop = 0.14;
          this.emit({ k: 'camShake', val: 0.78 });
          this.timeScale = 0.38; this.timeScaleRestore = 0.32;
          this.emit({ k: 'slashRift', x: opp.x, y: 1.15, z: opp.z, yaw: f.yaw, roll: 1.57, color: [1.0, 0.24, 0.18], len: 6.4, dur: 0.75 });
          this.emit({ k: 'shockwave', x: opp.x, y: 0.25, z: opp.z, color: [1.0, 0.32, 0.2], sR: 0.3, eR: 7.6, dur: 0.58, pitch: 0, yaw: 0, thick: true });
          this.emit({ k: 'shockwave', x: opp.x, y: 1.2, z: opp.z, color: [1.0, 0.92, 0.6], sR: 0.25, eR: 5.8, dur: 0.46, pitch: PI * 0.5, yaw: f.yaw, thick: true });
          this.emit({ k: 'dynLight', x: opp.x, y: 1.5, z: opp.z, color: [1.0, 0.38, 0.2], intensity: 13.0, dur: 0.55 });
          this.emit({ k: 'particles', x: opp.x, y: 1.2, z: opp.z, count: 72, color: [1.0, 0.42, 0.22], minSpd: 5, maxSpd: 17, type: 1 });
          this.emit({ k: 'particles', x: opp.x, y: 0.9, z: opp.z, count: 26, color: [0.08, 0.06, 0.1], minSpd: 2, maxSpd: 7, minSize: 0.5, maxSize: 1.0, type: 2, gravity: 0.4 });
          const finalDmg = f.execLethal ? Math.max(COMBAT.DMG_EXECUTION[2], opp.hp) : COMBAT.DMG_EXECUTION[2];
          opp.takeDamage(finalDmg, f, f.execLethal ? '绝杀破击!!' : '破击终结!', '#ff624c', 1.55);
        }
        if (f.stateT >= f.stateDur) {
          f.setState(ST.IDLE);
          if (opp.state !== ST.DEAD) {
            opp.stanceBroken = false;
            opp.brokenTimer = 0;
            opp.stance = COMBAT.MAX_STANCE;
            opp.vx = -Math.sin(f.yaw) * 7.5;
            opp.vz = -Math.cos(f.yaw) * 7.5;
            opp.setState(ST.HITSTUN, 0.42);
            this.emit({ k: 'floatText', wx: opp.x, wy: 2.4, wz: opp.z, text: '调息复定 · 5/5', color: '#ffe59c', scale: 1.05 });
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

    f.x += f.vx * dt;
    f.z += f.vz * dt;
    const clamped = clampToArena(f.x, f.z, this.mapId, 0.45);
    f.x = clamped.x;
    f.z = clamped.z;

    const movedDist = Math.hypot(f.x - prevX, f.z - prevZ);
    if (f.poisonLeft > 0 && f.poisonTimer > 0 && f.state !== ST.DEAD && !f.isVoidPhased() && movedDist > 0.0001) {
      f.poisonDist += movedDist;
      while (f.poisonDist >= COMBAT.SKILL_POISON_STEP_DIST && f.poisonLeft > 0 && f.state !== ST.DEAD) {
        f.poisonDist -= COMBAT.SKILL_POISON_STEP_DIST;
        const tickDmg = Math.min(COMBAT.SKILL_POISON_TICK_DMG, f.poisonLeft);
        f.poisonLeft -= tickDmg;
        f.takeDamage(tickDmg, f.poisonAttacker, '流毒!', '#7df872', 0.98, { noInterrupt: true });
        this.emit({ k: 'particles', x: f.x, y: 1.05, z: f.z, count: 12, color: [0.46, 0.98, 0.50], minSpd: 1.5, maxSpd: 5, type: 0 });
        if (f.poisonLeft <= 0) { f.poisonTimer = 0; f.poisonDist = 0; }
      }
    }
  }

  separateFighters() {
    const a = this.f1, b = this.f2;
    const skip = (u) => (
      u.state === ST.FEINT_WRAP || u.state === ST.EXEC_ATK || u.state === ST.SPEAR_PIERCE || u.state === ST.SKILL_CAST ||
      (u.state === ST.PARRY_READY && u.parryPassDur > 0 && u.stateT <= u.parryPassDur)
    );
    if (skip(a) || skip(b)) return;
    const dx = b.x - a.x, dz = b.z - a.z;
    const d = Math.hypot(dx, dz) || 0.001;
    const minD = 1.28;
    if (d < minD) {
      const push = (minD - d) * 0.5;
      const nx = dx / d, nz = dz / d;
      const pa = clampToArena(a.x - nx * push, a.z - nz * push, this.mapId, 0.45);
      const pb = clampToArena(b.x + nx * push, b.z + nz * push, this.mapId, 0.45);
      a.x = pa.x; a.z = pa.z;
      b.x = pb.x; b.z = pb.z;
    }
  }

  updateSwordQis(dt) {
    for (let i = 0; i < this.swordQis.length; i++) {
      for (let j = i + 1; j < this.swordQis.length; j++) {
        const a = this.swordQis[i], b = this.swordQis[j];
        if (a.owner === b.owner || a.deflected || b.deflected) continue;
        if (Math.hypot(a.x - b.x, a.z - b.z) < (a.hitRadius + b.hitRadius) * 0.68) {
          const mx = (a.x + b.x) * 0.5, mz = (a.z + b.z) * 0.5;
          this.emit({ k: 'sfx', fn: 'playQiDeflect', args: [] });
          this.emit({ k: 'shockwave', x: mx, y: 1.2, z: mz, color: [1.0, 0.88, 0.55], sR: 0.3, eR: 5.2, dur: 0.45, pitch: 0, yaw: 0, thick: true });
          this.emit({ k: 'dynLight', x: mx, y: 1.3, z: mz, color: [1.0, 0.85, 0.5], intensity: 9.0, dur: 0.4 });
          this.emit({ k: 'particles', x: mx, y: 1.2, z: mz, count: 44, color: [1.0, 0.86, 0.48], minSpd: 4, maxSpd: 14, type: 1 });
          this.emit({ k: 'calligraphy', main: '剑气相抵！', sub: '双气爆裂', color: '#ffe08a', dramatic: false });
          a.life = 0; b.life = 0;
        }
      }
    }

    for (let i = this.swordQis.length - 1; i >= 0; i--) {
      const q = this.swordQis[i];
      q.life -= dt;
      q.x += q.vx * dt;
      q.z += q.vz * dt;

      if (!q.deflected && q.target.state !== ST.DEAD && q.target.state !== ST.EXEC_VICTIM) {
        const dist = Math.hypot(q.target.x - q.x, q.target.z - q.z);
        if (dist < q.hitRadius) {
          if (q.target.isVoidPhased()) {
            if (!q.voidFlag) {
              q.voidFlag = true;
              this.emit({ k: 'floatText', wx: q.target.x, wy: 2.32, wz: q.target.z, text: '归墟虚化!', color: '#cfa2ff', scale: 1.05 });
              this.emit({ k: 'particles', x: q.target.x, y: 1.2, z: q.target.z, count: 14, color: [0.76, 0.48, 1.0], minSpd: 2, maxSpd: 6, type: 0 });
            }
            continue;
          }
          if (q.target.invuln > 0) {
            if (q.target.state === ST.DASH && !q.dodgedFlag) {
              q.dodgedFlag = true;
              this.emit({ k: 'sfx', fn: 'playWhoosh', args: [1420, 0.16, 0.24] });
              this.emit({ k: 'floatText', wx: q.target.x, wy: 2.25, wz: q.target.z, text: '滑步闪避!', color: '#9cf8ff', scale: 1.05 });
              this.emit({ k: 'particles', x: q.target.x, y: 1.2, z: q.target.z, count: 14, color: [0.68, 0.98, 1.0], minSpd: 2, maxSpd: 6, type: 0 });
            }
            continue;
          }
          const def = q.target, atk = q.owner;
          if (def.isParrying()) {
            q.deflected = true;
            q.life = 0.22;
            const spd = Math.hypot(q.vx, q.vz);
            const ang = Math.atan2(q.vx, q.vz) + (Math.random() < 0.5 ? 1.15 : -1.15);
            q.vx = Math.sin(ang) * spd * 1.1;
            q.vz = Math.cos(ang) * spd * 1.1;
            q.yaw = ang;

            this.emit({ k: 'sfx', fn: 'playQiDeflect', args: [] });
            const isFullPen = (q.tier === 3);
            if (isFullPen) {
              const penDmg = Math.round(q.dmg * COMBAT.QI_FULL_PARRY_PENETRATION);
              this.emit({ k: 'sfx', fn: 'playImpact', args: [true, false] });
              this.hitStop = 0.13;
              this.emit({ k: 'camShake', val: 0.48 });
              this.emit({ k: 'shockwave', x: def.x, y: 1.2, z: def.z, color: [1.0, 0.78, 0.34], sR: 0.28, eR: 5.4, dur: 0.44, pitch: PI * 0.5, yaw: def.yaw, thick: true });
              this.emit({ k: 'shockwave', x: def.x, y: 1.2, z: def.z, color: [0.58, 0.96, 1.0], sR: 0.22, eR: 4.0, dur: 0.34, pitch: 0, yaw: 0, thick: false });
              this.emit({ k: 'dynLight', x: def.x, y: 1.3, z: def.z, color: [1.0, 0.76, 0.36], intensity: 10.0, dur: 0.44 });
              this.emit({ k: 'particles', x: def.x, y: 1.25, z: def.z, count: 52, color: [1.0, 0.80, 0.38], minSpd: 4, maxSpd: 15, type: 1 });
              this.emit({ k: 'calligraphy', main: '满蓄穿招！', sub: def.weapon === WEAPON.SPEAR ? '穿透75%伤害 · 仍可腾空跃起砸向敌人！' : '穿透75%伤害 · 仍可反手惊鸿突刺！', color: '#ffcf6e', dramatic: false });
              def.takeDamage(penDmg, atk, '满蓄穿招!', '#ffbe5c', 1.32);
              if (atk.skillId === 'qi_break' && def.state !== ST.DEAD) atk.qiBreakWindow = COMBAT.SKILL_QIBREAK_WINDOW;
            } else {
              this.hitStop = 0.11;
              this.emit({ k: 'camShake', val: 0.4 });
              this.emit({ k: 'shockwave', x: def.x, y: 1.2, z: def.z, color: [0.58, 0.96, 1.0], sR: 0.25, eR: 4.8, dur: 0.4, pitch: PI * 0.5, yaw: def.yaw, thick: true });
              this.emit({ k: 'dynLight', x: def.x, y: 1.3, z: def.z, color: [0.58, 0.96, 1.0], intensity: 9.0, dur: 0.4 });
              this.emit({ k: 'particles', x: def.x, y: 1.25, z: def.z, count: 44, color: [0.65, 0.98, 1.0], minSpd: 4, maxSpd: 14, type: 1 });
              this.emit({ k: 'calligraphy', main: '格挡剑气！', sub: def.weapon === WEAPON.SPEAR ? '破气腾空 · 按键触发凌空跃砸！' : '破气借势 · 触发高收益突刺！', color: '#8ef7ff', dramatic: false });
            }

            const broke = atk.loseStance(1);
            if (!broke && atk.state !== ST.DEAD) atk.setState(ST.STAGGER, 0.92);
            if (def.state !== ST.DEAD) def.setState(ST.THRUST_READY, 1.15);
            continue;
          }

          const hitFeint = def.isFeinting() || def.state === ST.FEINT;
          if (hitFeint) {
            const dmg = Math.round(q.dmg * COMBAT.HEAVY_VS_FEINT_MULT);
            this.emit({ k: 'sfx', fn: 'playImpact', args: [true, true] });
            this.hitStop = 0.11;
            this.emit({ k: 'camShake', val: 0.48 + q.chargeRatio * 0.14 });
            this.emit({ k: 'shockwave', x: def.x, y: 1.2, z: def.z, color: [1.0, 0.48, 0.2], sR: 0.3, eR: 5.0 + q.chargeRatio * 1.4, dur: 0.42, pitch: PI * 0.5, yaw: q.yaw, thick: true });
            this.emit({ k: 'dynLight', x: def.x, y: 1.3, z: def.z, color: [1.0, 0.5, 0.2], intensity: 9.0 + q.chargeRatio * 3.0, dur: 0.4 });
            this.emit({ k: 'particles', x: def.x, y: 1.25, z: def.z, count: 40 + Math.round(q.chargeRatio * 18), color: [1.0, 0.58, 0.24], minSpd: 4, maxSpd: 13, type: 1 });
            this.emit({ k: 'calligraphy', main: q.tier === 3 ? '满蓄剑气破虚 · 1.5倍重创！' : '剑气破虚 · 1.5倍破伤！', sub: '蓄劲克虚招', color: '#ff9d47', dramatic: false });
            this.stats[atk.role].doubles++;
            def.takeDamage(dmg, atk, q.tier === 3 ? '满蓄破虚!' : '剑气破虚1.5×!', '#ff9d47', 1.32 + q.chargeRatio * 0.15);
            const broke = def.loseStance(1);
            if (!broke && def.state !== ST.DEAD) def.setState(ST.HITSTUN, 0.48);
          } else {
            this.emit({ k: 'sfx', fn: 'playImpact', args: [true, q.tier === 3] });
            this.hitStop = 0.065 + q.chargeRatio * 0.04;
            this.emit({ k: 'camShake', val: 0.28 + q.chargeRatio * 0.16 });
            this.emit({ k: 'shockwave', x: def.x, y: 1.2, z: def.z, color: q.color, sR: 0.2, eR: 3.4 + q.chargeRatio * 1.6, dur: 0.34, pitch: PI * 0.5, yaw: q.yaw, thick: q.tier === 3 });
            this.emit({ k: 'particles', x: def.x, y: 1.25, z: def.z, count: 28 + Math.round(q.chargeRatio * 16), color: q.color, minSpd: 3, maxSpd: 10 + q.chargeRatio * 3, type: 1 });
            const qiLabel = q.tier === 3 ? '满蓄剑气!' : (q.tier === 2 ? '蓄力剑气' : '剑气');
            def.takeDamage(q.dmg, atk, qiLabel, q.tier === 3 ? '#ffdf6b' : '#ffd47d', 1.12 + q.chargeRatio * 0.22);
            if (def.state === ST.IDLE) def.setState(ST.HITSTUN, 0.36 + q.chargeRatio * 0.12);
          }
          if (atk.skillId === 'qi_break' && def.state !== ST.DEAD) atk.qiBreakWindow = COMBAT.SKILL_QIBREAK_WINDOW;
          q.life = 0;
        }
      }
      if (q.life <= 0 || Math.hypot(q.x, q.z) > 22) {
        this.swordQis.splice(i, 1);
      }
    }
  }

  updatePoisonDarts(dt) {
    for (let i = this.poisonDarts.length - 1; i >= 0; i--) {
      const d = this.poisonDarts[i];
      d.life -= dt;
      d.x += d.vx * dt;
      d.z += d.vz * dt;
      const cand = d.target;
      let hit = false;
      if (cand && cand.state !== ST.DEAD && cand.state !== ST.EXEC_VICTIM && Math.hypot(cand.x - d.x, cand.z - d.z) < 1.15) {
        if (cand.isVoidPhased() || cand.invuln > 0) {
          this.emit({ k: 'floatText', wx: cand.x, wy: 2.25, wz: cand.z, text: cand.isVoidPhased() ? '归墟虚化!' : '闪避毒标!', color: '#b8f7d4', scale: 0.96 });
        } else if (cand.isParrying()) {
          this.emit({ k: 'sfx', fn: 'playParryClang', args: [false] });
          this.emit({ k: 'floatText', wx: cand.x, wy: 2.28, wz: cand.z, text: '格挡毒标!', color: '#c9f8ff', scale: 1.0 });
          this.emit({ k: 'particles', x: cand.x, y: 1.25, z: cand.z, count: 18, color: [0.7, 0.98, 0.88], minSpd: 3, maxSpd: 8, type: 1 });
          hit = true;
        } else {
          this.emit({ k: 'sfx', fn: 'playImpact', args: [false, false] });
          cand.poisonLeft = COMBAT.SKILL_POISON_MAX_DMG;
          cand.poisonDist = 0;
          cand.poisonTimer = COMBAT.SKILL_POISON_DURATION;
          cand.poisonAttacker = d.owner;
          this.emit({ k: 'shockwave', x: cand.x, y: 1.25, z: cand.z, color: [0.46, 1.0, 0.52], sR: 0.2, eR: 2.6, dur: 0.30, pitch: 0, yaw: 0, thick: false });
          this.emit({ k: 'particles', x: cand.x, y: 1.25, z: cand.z, count: 24, color: [0.46, 1.0, 0.52], minSpd: 2, maxSpd: 7, type: 0 });
          this.emit({ k: 'floatText', wx: cand.x, wy: 2.35, wz: cand.z, text: '中流毒标! (移动失血)', color: '#7df872', scale: 1.12 });
          hit = true;
        }
      }
      if (hit || d.life <= 0 || Math.hypot(d.x, d.z) > 22) {
        this.poisonDarts.splice(i, 1);
      }
    }
  }

  step(rawDt) {
    if (this.mode !== 'playing' && this.mode !== 'ended') return;
    this.time += rawDt;
    if (this.mode === 'playing') this.matchTime += rawDt;
    if (this.camExecTimer > 0) this.camExecTimer = Math.max(0, this.camExecTimer - rawDt);

    if (this.timeScaleRestore > 0) {
      this.timeScaleRestore -= rawDt;
      if (this.timeScaleRestore <= 0) this.timeScale = 1.0;
    } else {
      this.timeScale = lerp(this.timeScale, 1.0, Math.min(1, rawDt * 8));
    }

    let simDt = rawDt * this.timeScale;
    if (this.hitStop > 0) {
      this.hitStop = Math.max(0, this.hitStop - rawDt);
      simDt = 0;
    }

    if (simDt > 0) {
      this.updateFighter(this.f1, this.f2, simDt);
      this.updateFighter(this.f2, this.f1, simDt);
      if (this.mode === 'playing') this.separateFighters();
      this.updateSwordQis(simDt);
      this.updatePoisonDarts(simDt);
    }

    this.tickCount++;
    // Broadcast authoritative snapshot at 60Hz (or immediately when events occur!)
    const snap = {
      type: 'snap',
      t: +this.matchTime.toFixed(2),
      hs: +this.hitStop.toFixed(3),
      ts: +this.timeScale.toFixed(2),
      ce: +this.camExecTimer.toFixed(2),
      ea: this.execActorRole,
      et: this.execTargetRole,
      p1: this.f1.serialize(),
      p2: this.f2.serialize(),
      qis: this.swordQis.map(q => ({
        x: +q.x.toFixed(2), y: +q.y.toFixed(2), z: +q.z.toFixed(2),
        yaw: +q.yaw.toFixed(3), roll: +q.roll.toFixed(2),
        sc: +q.scale.toFixed(2), hr: +q.hitRadius.toFixed(2), col: q.color, cr: +q.chargeRatio.toFixed(2)
      })),
      darts: this.poisonDarts.map(d => ({
        x: +d.x.toFixed(2), y: +d.y.toFixed(2), z: +d.z.toFixed(2), yaw: +d.yaw.toFixed(3)
      })),
      ex: [this.stats.p1.execs, this.stats.p2.execs],
      ev: this.events.length ? this.events : undefined
    };
    this.broadcast(snap);
    this.events = [];
  }
}

module.exports = { DuelRoom };
