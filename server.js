'use strict';

/**
 * 剑影无双 · 局域网双人对弈 60Hz 权威后端服务器
 * 零外部依赖（仅使用 Node.js 内置 http / crypto / fs / path / os）
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const PORT = Number(process.argv[2] || process.env.PORT || 3600);
const BIND_HOST = process.argv[3] || process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');

// ============================================================================
// 1. PURE NODE RFC 6455 WEBSOCKET SERVER (Zero Dependencies, TCP-Safe Framing)
// ============================================================================
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

class WSClient {
  constructor(socket, id) {
    this.socket = socket;
    this.id = id;
    this.alive = true;
    this.buf = Buffer.alloc(0);
    this.roomId = null;
    this.role = null; // 'p1' | 'p2'
    this.name = '剑客';
    this.onMessage = null;
    this.onClose = null;

    socket.setNoDelay(true); // Disable Nagle for <1ms LAN game packets!
    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('close', () => this._handleClose());
    socket.on('error', () => this._handleClose());
  }

  _onData(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    while (this.buf.length >= 2) {
      const b0 = this.buf[0];
      const b1 = this.buf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.buf.length < 4) return;
        payloadLen = this.buf.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.buf.length < 10) return;
        payloadLen = Number(this.buf.readBigUInt64BE(2));
        offset = 10;
      }

      if (payloadLen > 256 * 1024) {
        this.close(1009);
        return;
      }

      const maskLen = masked ? 4 : 0;
      const frameLen = offset + maskLen + payloadLen;
      if (this.buf.length < frameLen) return;

      let payload = Buffer.allocUnsafe(payloadLen);
      if (masked) {
        const m0 = this.buf[offset];
        const m1 = this.buf[offset + 1];
        const m2 = this.buf[offset + 2];
        const m3 = this.buf[offset + 3];
        const dataStart = offset + 4;
        for (let i = 0; i < payloadLen; i++) {
          const m = (i & 3) === 0 ? m0 : ((i & 3) === 1 ? m1 : ((i & 3) === 2 ? m2 : m3));
          payload[i] = this.buf[dataStart + i] ^ m;
        }
      } else {
        this.buf.copy(payload, 0, offset, offset + payloadLen);
      }

      this.buf = this.buf.subarray(frameLen);

      if (opcode === 0x8) {
        // Close
        this.close(1000);
        return;
      } else if (opcode === 0x9) {
        // Ping -> Pong
        this._sendRaw(0xA, payload);
      } else if (opcode === 0xA) {
        this.alive = true;
      } else if (opcode === 0x1) {
        // UTF-8 JSON text frame
        try {
          const msg = JSON.parse(payload.toString('utf8'));
          if (this.onMessage) this.onMessage(msg);
        } catch (_) {}
      }
    }
  }

  _sendRaw(opcode, payloadBuf) {
    if (!this.alive || this.socket.destroyed) return;
    const len = payloadBuf.length;
    let header;
    if (len < 126) {
      header = Buffer.allocUnsafe(2);
      header[0] = 0x80 | opcode;
      header[1] = len;
    } else if (len < 65536) {
      header = Buffer.allocUnsafe(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.allocUnsafe(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    try {
      this.socket.write(Buffer.concat([header, payloadBuf]));
    } catch (_) {
      this._handleClose();
    }
  }

  send(obj) {
    if (!this.alive || this.socket.destroyed) return;
    this._sendRaw(0x1, Buffer.from(JSON.stringify(obj), 'utf8'));
  }

  ping() {
    this._sendRaw(0x9, Buffer.alloc(0));
  }

  close(code = 1000) {
    if (!this.alive) return;
    const b = Buffer.allocUnsafe(2);
    b.writeUInt16BE(code, 0);
    this._sendRaw(0x8, b);
    this._handleClose();
    try { this.socket.end(); } catch (_) {}
  }

  _handleClose() {
    if (!this.alive) return;
    this.alive = false;
    if (this.onClose) this.onClose();
  }
}

// ============================================================================
// 2. MATH & COMBAT CONSTANTS (100% Parity with 3D Wuxia Duel 4.0)
// ============================================================================
const PI = Math.PI;
const TAU = PI * 2;
const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const easeOutCubic = (t) => { t = clamp(t, 0, 1); return 1 - Math.pow(1 - t, 3); };
const normAngle = (a) => { while (a > PI) a -= TAU; while (a < -PI) a += TAU; return a; };
const lerpAngle = (a, b, t) => a + normAngle(b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);

const ARENA_RADIUS = 12.6;

const COMBAT = {
  MAX_HP: 1400,
  MAX_STANCE: 5,
  BROKEN_DURATION: 10.0,
  KNEEL_DURATION: 2.35,
  BROKEN_STARTUP_MULT: 1.5,
  DMG_FEINT: 10,
  DMG_DASH_FEINT: 12,
  DMG_HEAVY: 22,
  DMG_SWORD_QI: 20,
  DMG_SWORD_QI_MID_MAX: 42,
  DMG_SWORD_QI_MAX: 80,
  QI_FULL_RATIO: 1.0,
  QI_FULL_PARRY_PENETRATION: 0.75,
  QI_HIT_RADIUS_MIN: 1.35,
  QI_HIT_RADIUS_MAX: 2.45,
  DMG_COUNTER: 52,
  DMG_THRUST: 56,
  COUNTER_HEAL: 25,
  DMG_WRAP_COMBO: [10, 14, 20],
  DMG_EXECUTION: [35, 40, 65],
  QI_CHARGE_THRESHOLD: 0.42,
  QI_CHARGE_MAX: 1.25,
  MELEE_RANGE: 3.15,
  FEINT_RANGE: 3.35,
  FEINT_DASH_RANGE: 4.45,
  EXEC_RANGE: 6.8,
  PARRY_ACTIVE: 0.68,
  PARRY_RECOVERY: 0.18,
  DASH_MAX_CHARGES: 3,
  DASH_RECHARGE_TIME: 6.0,
  DASH_CHAIN_INTERVAL: 0.5,
  DASH_FEINT_WINDOW: 1.05
};

const ST = {
  IDLE: 'IDLE',
  DASH: 'DASH',
  FEINT: 'FEINT',
  FEINT_WRAP: 'FEINT_WRAP',
  FEINT_C1: 'FEINT_C1',
  FEINT_C2: 'FEINT_C2',
  FEINT_C3: 'FEINT_C3',
  HEAVY_CHARGE: 'HEAVY_CHARGE',
  HEAVY_SLASH: 'HEAVY_SLASH',
  QI_CAST: 'QI_CAST',
  PARRY: 'PARRY',
  PARRY_READY: 'PARRY_READY',
  THRUST_READY: 'THRUST_READY',
  COUNTER: 'COUNTER',
  THRUST: 'THRUST',
  STAGGER: 'STAGGER',
  HITSTUN: 'HITSTUN',
  BROKEN_KNEEL: 'BROKEN_KNEEL',
  EXEC_ATK: 'EXEC_ATK',
  EXEC_VICTIM: 'EXEC_VICTIM',
  DEAD: 'DEAD'
};

// ============================================================================
// 3. AUTHORITATIVE SERVER FIGHTER & DUEL SIMULATION
// ============================================================================
class ServerFighter {
  constructor(role, room) {
    this.role = role; // 'p1' (流云) or 'p2' (断岳)
    this.isP1 = (role === 'p1');
    this.room = room;
    this.reset();
  }

  reset() {
    this.x = this.isP1 ? -0.35 : 0.35;
    this.y = 0;
    this.z = this.isP1 ? -3.4 : 3.4;
    this.vx = 0; this.vz = 0;
    this.yaw = this.isP1 ? Math.atan2(0.7, 6.8) : Math.atan2(-0.7, -6.8);
    this.hp = COMBAT.MAX_HP;
    this.stance = COMBAT.MAX_STANCE;
    this.stanceBroken = false;
    this.brokenTimer = 0;
    this.state = ST.IDLE;
    this.stateT = 0;
    this.stateDur = 0;
    this.hitDone = false;
    this.chargeTime = 0;
    this.qiTierChimed = 0;
    this.holdingHeavy = false;
    this.queuedCombo = false;
    this.moveHitT = 0;
    this.moveLungeT = 0;
    this.moveChainT = 0;
    this.parryStartT = 0;
    this.dashCharges = COMBAT.DASH_MAX_CHARGES;
    this.dashRecharge = 0;
    this.dashInterval = 0;
    this.dashFeintTimer = 0;
    this.isDashFeint = false;
    this.flashTimer = 0;
    this.invuln = 0;
    this.parryBuffer = 0;
    this.wrapStart = null;
    this.wrapEnd = null;
    this.thrustStart = null;
    this.thrustEnd = null;
    this.execBeats = [false, false, false];
    this.execOrigin = null;
    this.execLethal = false;
    this.freeAimYaw = null;
    this.moveInput = { f: 0, r: 0 };
  }

  startupMult() { return this.stanceBroken ? COMBAT.BROKEN_STARTUP_MULT : 1.0; }
  qiThreshold() { return COMBAT.QI_CHARGE_THRESHOLD * this.startupMult(); }
  qiMax() { return COMBAT.QI_CHARGE_MAX * this.startupMult(); }
  getScaledQiDamage() {
    const th = this.qiThreshold(), mx = this.qiMax();
    const isFull = this.chargeTime >= mx - 0.001;
    const ratio = isFull ? 1.0 : clamp((this.chargeTime - th) / Math.max(0.01, mx - th), 0, 0.999);
    const dmg = isFull
      ? COMBAT.DMG_SWORD_QI_MAX
      : Math.round(lerp(COMBAT.DMG_SWORD_QI, COMBAT.DMG_SWORD_QI_MID_MAX, ratio));
    return { ratio, dmg, isFull };
  }
  canAct() { return this.state === ST.IDLE; }
  canDash() { return this.dashCharges > 0 && this.dashInterval <= 0; }
  grantDashCharge() {
    this.dashInterval = 0;
    if (this.dashCharges < COMBAT.DASH_MAX_CHARGES) {
      this.dashCharges++;
      if (this.dashCharges >= COMBAT.DASH_MAX_CHARGES) this.dashRecharge = 0;
    }
  }
  canCancelIntoParry() {
    if (this.state === ST.IDLE) return true;
    if (this.state === ST.HEAVY_CHARGE) return true;
    if (this.state === ST.DASH && this.stateT >= 0.12) return true;
    if (this.state === ST.FEINT && this.hitDone && this.stateT >= this.moveHitT + 0.12) return true;
    if (this.state === ST.HEAVY_SLASH && this.hitDone && this.stateT >= this.moveHitT + 0.14) return true;
    if (this.state === ST.QI_CAST && this.hitDone && this.stateT >= this.moveHitT + 0.20) return true;
    return false;
  }
  isParrying() {
    return this.state === ST.PARRY && this.stateT >= this.parryStartT && this.stateT <= this.parryStartT + COMBAT.PARRY_ACTIVE;
  }
  isParryVulnerableToFeint() {
    return this.state === ST.PARRY && this.stateT <= this.parryStartT + COMBAT.PARRY_ACTIVE + 0.12;
  }
  isHeavySuperArmor() {
    if (this.state === ST.HEAVY_SLASH && this.stateT < this.moveHitT + 0.11) return true;
    return false;
  }
  isFeinting() {
    return this.state === ST.FEINT && this.stateT < this.moveHitT + 0.18;
  }

  setState(st, dur = 0) {
    if (this.state === ST.HEAVY_CHARGE && st !== ST.HEAVY_CHARGE) {
      this.room.emit({ k: 'sfx', fn: 'stopChargeHum', target: this.role });
    }
    if (st !== ST.FEINT) this.isDashFeint = false;
    if (st === ST.STAGGER || st === ST.HITSTUN || st === ST.BROKEN_KNEEL || st === ST.EXEC_VICTIM || st === ST.DEAD) {
      this.dashFeintTimer = 0;
    }
    this.state = st;
    this.stateT = 0;
    this.stateDur = dur;
    this.hitDone = false;
    this.queuedCombo = false;
  }

  faceTarget(opp, speed = 1.0, forceOpp = false) {
    const desired = (!forceOpp && this.freeAimYaw !== null)
      ? this.freeAimYaw
      : Math.atan2(opp.x - this.x, opp.z - this.z);
    this.yaw = speed >= 1.0 ? desired : lerpAngle(this.yaw, desired, speed);
  }

  startFeint(opp) {
    if (this.state === ST.PARRY_READY) { this.startCounter(opp); return true; }
    if (this.state === ST.THRUST_READY) { this.startThrust(opp); return true; }
    if (this.state === ST.FEINT_WRAP || this.state === ST.FEINT_C1 || this.state === ST.FEINT_C2) {
      this.queuedCombo = true;
      return true;
    }
    const canDashCancel = (this.state === ST.DASH && this.stateT >= 0.18);
    if (!this.canAct() && !canDashCancel) return false;
    const isDashThrust = this.dashFeintTimer > 0;
    this.dashFeintTimer = 0;
    const m = this.startupMult();
    const hitT = (isDashThrust ? 0.29 : 0.27) * m;
    this.faceTarget(opp, 1.0);
    this.setState(ST.FEINT, (isDashThrust ? 0.34 : 0.29) + hitT);
    this.isDashFeint = isDashThrust;
    this.moveHitT = hitT;
    this.moveLungeT = hitT + (isDashThrust ? 0.05 : 0.04);
    if (isDashThrust) {
      const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
      this.room.emit({ k: 'sfx', fn: 'playWhoosh', args: [1320, 0.22, 0.28] });
      this.room.emit({ k: 'afterimage', role: this.role, x: this.x, y: 0, z: this.z, yaw: this.yaw, color: [0.35, 0.98, 0.92], dur: 0.38 });
      this.room.emit({ k: 'afterimage', role: this.role, x: this.x + fx * 0.65, y: 0, z: this.z + fz * 0.65, yaw: this.yaw, color: [0.48, 0.98, 1.0], dur: 0.30 });
      this.room.emit({ k: 'shockwave', x: this.x + fx * 0.5, y: 1.15, z: this.z + fz * 0.5, color: [0.42, 0.98, 0.95], sR: 0.22, eR: 1.9, dur: 0.22, pitch: PI * 0.5, yaw: this.yaw, thick: false });
      this.room.emit({ k: 'particles', x: this.x, y: 0.9, z: this.z, count: 14, color: [0.45, 0.98, 0.95], vx: -fx * 3.5, vz: -fz * 3.5, minSpd: 1.5, maxSpd: 5.5, type: 0 });
    } else {
      this.room.emit({ k: 'sfx', fn: 'playFeintSlash', args: [0] });
    }
    return true;
  }

  startHeavyPress(opp) {
    if (this.state === ST.PARRY_READY) { this.startCounter(opp); return true; }
    if (this.state === ST.THRUST_READY) { this.startThrust(opp); return true; }
    if (!this.canAct()) return false;
    this.dashFeintTimer = 0;
    this.faceTarget(opp, 1.0);
    this.holdingHeavy = true;
    this.chargeTime = 0;
    this.qiTierChimed = 0;
    this.setState(ST.HEAVY_CHARGE, this.qiMax());
    this.room.emit({ k: 'sfx', fn: 'startChargeHum', target: this.role });
    this.room.emit({ k: 'sfx', fn: 'playHeavyTelegraph', args: [] });
    return true;
  }

  releaseHeavy(opp) {
    if (this.state !== ST.HEAVY_CHARGE) {
      this.holdingHeavy = false;
      return;
    }
    this.holdingHeavy = false;
    this.room.emit({ k: 'sfx', fn: 'stopChargeHum', target: this.role });
    this.faceTarget(opp, 1.0);
    const m = this.startupMult();
    if (this.chargeTime >= this.qiThreshold()) {
      const castHitT = 0.14 * m;
      this.setState(ST.QI_CAST, 0.42 + castHitT);
      this.moveHitT = castHitT;
    } else {
      const hitT = 0.27 * m;
      this.setState(ST.HEAVY_SLASH, 0.32 + hitT);
      this.moveHitT = hitT;
      this.moveLungeT = 0.15 * m;
      this.stateT = Math.min(this.chargeTime * 0.48, 0.09 * m);
    }
  }

  startParry(opp) {
    if (this.state === ST.PARRY_READY && this.stateT >= 0.05) {
      this.parryBuffer = 0;
      this.startCounter(opp);
      return true;
    }
    if (this.state === ST.THRUST_READY && this.stateT >= 0.05) {
      this.parryBuffer = 0;
      this.startThrust(opp);
      return true;
    }
    if (!this.canCancelIntoParry()) return false;
    this.parryBuffer = 0;
    this.holdingHeavy = false;
    this.dashFeintTimer = 0;
    this.faceTarget(opp, 1.0);
    this.parryStartT = this.stanceBroken ? 0.12 : 0.0;
    this.setState(ST.PARRY, this.parryStartT + COMBAT.PARRY_ACTIVE + COMBAT.PARRY_RECOVERY);
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    this.room.emit({ k: 'shockwave', x: this.x + fx * 0.85, y: 1.18, z: this.z + fz * 0.85, color: [0.82, 0.95, 1.0], sR: 0.25, eR: 1.45, dur: 0.16, pitch: PI * 0.5, yaw: this.yaw, thick: false });
    this.room.emit({ k: 'sfx', fn: 'playWhoosh', args: [1080, 0.11, 0.18] });
    return true;
  }

  startCounter(opp) {
    const m = this.startupMult();
    const hitT = 0.14 * m;
    this.faceTarget(opp, 1.0, true);
    this.setState(ST.COUNTER, 0.36 + hitT);
    this.moveHitT = hitT;
    this.moveLungeT = hitT + 0.02;
    this.invuln = 0.45;
    this.room.emit({ k: 'sfx', fn: 'playWhoosh', args: [1250, 0.22, 0.3] });
    this.room.emit({ k: 'calligraphy', main: '招架反击！', sub: '以静制动 · 高额反斩回气', color: '#e8f4ff', dramatic: false });
    this.room.stats[this.role].parries++;
  }

  startThrust(opp) {
    const m = this.startupMult();
    const hitT = 0.22 * m;
    this.faceTarget(opp, 1.0, true);
    this.thrustStart = { x: this.x, z: this.z };
    const dx = opp.x - this.x, dz = opp.z - this.z;
    const dist = Math.hypot(dx, dz) || 1;
    const targetDist = Math.max(0, dist - 1.55);
    this.thrustEnd = {
      x: this.x + (dx / dist) * targetDist,
      z: this.z + (dz / dist) * targetDist
    };
    this.setState(ST.THRUST, 0.40 + hitT);
    this.moveHitT = hitT;
    this.moveLungeT = 0.24 * m;
    this.invuln = 0.52 + (hitT - 0.22);
    this.room.emit({ k: 'sfx', fn: 'playThrustDash', args: [] });
    this.room.emit({ k: 'calligraphy', main: '惊鸿突刺！', sub: '破气追身 · 贯虹回气', color: '#8bf7ff', dramatic: false });
    this.room.stats[this.role].parries++;
    for (let i = 0; i < 5; i++) {
      const f = i / 5;
      this.room.emit({
        k: 'afterimage', role: this.role,
        x: lerp(this.thrustStart.x, this.thrustEnd.x, f), y: 0, z: lerp(this.thrustStart.z, this.thrustEnd.z, f),
        yaw: this.yaw, color: [0.55, 0.92, 1.0], dur: 0.48 - f * 0.06
      });
    }
  }

  startDash(opp, mf, mr) {
    const canCancelHeavy = (this.state === ST.HEAVY_CHARGE || this.state === ST.HEAVY_SLASH);
    if ((!this.canAct() && !canCancelHeavy) || !this.canDash()) return false;
    const cancelledHeavy = canCancelHeavy;
    this.holdingHeavy = false;
    let fx, fz;
    if (this.freeAimYaw !== null) {
      fx = Math.sin(this.freeAimYaw); fz = Math.cos(this.freeAimYaw);
    } else {
      const dx = opp.x - this.x, dz = opp.z - this.z;
      const dist = Math.hypot(dx, dz) || 1;
      fx = dx / dist; fz = dz / dist;
    }
    const rx = -fz, rz = fx;
    let vx = fx * mf + rx * mr;
    let vz = fz * mf + rz * mr;
    const vl = Math.hypot(vx, vz);
    if (vl < 0.05) { vx = this.freeAimYaw !== null ? fx : -fx; vz = this.freeAimYaw !== null ? fz : -fz; } else { vx /= vl; vz /= vl; }
    if (this.freeAimYaw !== null) this.yaw = Math.atan2(vx, vz);
    this.vx = vx * 13.5;
    this.vz = vz * 13.5;
    if (this.dashCharges === COMBAT.DASH_MAX_CHARGES) {
      this.dashRecharge = COMBAT.DASH_RECHARGE_TIME;
    }
    this.dashCharges--;
    this.dashInterval = COMBAT.DASH_CHAIN_INTERVAL;
    this.dashFeintTimer = COMBAT.DASH_FEINT_WINDOW;
    this.invuln = 0.34;
    this.setState(ST.DASH, 0.32);
    this.room.emit({ k: 'sfx', fn: 'playWhoosh', args: [cancelledHeavy ? 1020 : 780, 0.17, 0.22] });
    const ghostCol = cancelledHeavy ? [1.0, 0.84, 0.45] : (this.isP1 ? [0.45, 0.92, 0.92] : [0.95, 0.42, 0.35]);
    this.room.emit({ k: 'afterimage', role: this.role, x: this.x, y: 0, z: this.z, yaw: this.yaw, color: ghostCol, dur: 0.38 });
    this.room.emit({ k: 'afterimage', role: this.role, x: this.x + vx * 0.45, y: 0, z: this.z + vz * 0.45, yaw: this.yaw, color: ghostCol, dur: 0.30 });
    this.room.emit({ k: 'particles', x: this.x, y: 0.18, z: this.z, count: 10, color: ghostCol, vx: -vx * 2.5, vz: -vz * 2.5, minSpd: 0.8, maxSpd: 3.2, gravity: 0.2, minSize: 0.14, maxSize: 0.26, minLife: 0.22, maxLife: 0.38, type: 0 });
    return true;
  }

  tryExecution(opp) {
    if (!opp.stanceBroken) return false;
    if (opp.state === ST.EXEC_VICTIM || opp.state === ST.DEAD) return false;
    if (!this.canAct() && this.state !== ST.PARRY_READY && this.state !== ST.THRUST_READY) return false;
    const dist = Math.hypot(opp.x - this.x, opp.z - this.z);
    if (dist > COMBAT.EXEC_RANGE) return false;

    this.holdingHeavy = false;
    this.dashFeintTimer = 0;
    opp.holdingHeavy = false;
    this.faceTarget(opp, 1.0, true);
    opp.faceTarget(this, 1.0, true);

    const dx = opp.x - this.x, dz = opp.z - this.z;
    const d = Math.hypot(dx, dz) || 1;
    const nx = dx / d, nz = dz / d;
    if (d > 2.2) {
      this.room.emit({ k: 'afterimage', role: this.role, x: this.x, y: 0, z: this.z, yaw: this.yaw, color: [1.0, 0.45, 0.3], dur: 0.5 });
      this.x = opp.x - nx * 1.95;
      this.z = opp.z - nz * 1.95;
    }
    this.execOrigin = { x: this.x, z: this.z, nx, nz };
    this.execBeats = [false, false, false];
    this.execLethal = (opp.hp <= 155);
    this.setState(ST.EXEC_ATK, 1.62);
    opp.setState(ST.EXEC_VICTIM, 1.68);
    this.invuln = 1.75;
    this.room.emit({ k: 'sfx', fn: 'playExecutionBeat', args: [0] });
    this.room.emit({ k: 'calligraphy', main: this.execLethal ? '绝 杀 · 破 击' : '破 击', sub: '定力已碎 · 一剑封喉', color: '#ff6b52', dramatic: true });
    this.room.emit({ k: 'dynLight', x: opp.x, y: 1.4, z: opp.z, color: [1.0, 0.3, 0.2], intensity: 8.0, dur: 0.5 });
    this.room.emit({ k: 'shockwave', x: opp.x, y: 0.9, z: opp.z, color: [1.0, 0.32, 0.24], sR: 0.4, eR: 5.2, dur: 0.45, pitch: PI * 0.5, yaw: 0, thick: true });
    this.room.camExecTimer = 1.65;
    this.room.execActorRole = this.role;
    this.room.execTargetRole = opp.role;
    this.room.timeScale = 0.42;
    this.room.timeScaleRestore = 0.24;
    this.room.stats[this.role].execs++;
    return true;
  }

  loseStance(amount) {
    if (this.stanceBroken || this.state === ST.DEAD) return false;
    this.stance = Math.max(0, this.stance - amount);
    this.room.emit({ k: 'sfx', fn: 'playStanceCrack', args: [] });
    this.room.emit({ k: 'floatText', wx: this.x, wy: 2.35, wz: this.z, text: '-1 定力', color: '#ffd26a', scale: 1.05 });
    this.room.emit({ k: 'particles', x: this.x, y: 1.45, z: this.z, count: 16, color: this.isP1 ? [0.45, 0.95, 0.88] : [1.0, 0.78, 0.32], minSpd: 3, maxSpd: 8, minSize: 0.16, maxSize: 0.3, type: 1 });

    if (this.stance <= 0) {
      this.stanceBroken = true;
      this.brokenTimer = COMBAT.BROKEN_DURATION;
      this.holdingHeavy = false;
      this.setState(ST.BROKEN_KNEEL, COMBAT.KNEEL_DURATION);
      this.room.emit({ k: 'sfx', fn: 'playStanceBreak', args: [] });
      this.room.hitStop = Math.max(this.room.hitStop, 0.14);
      this.room.emit({ k: 'camShake', val: 0.55 });
      this.room.emit({ k: 'shockwave', x: this.x, y: 1.1, z: this.z, color: [1.0, 0.25, 0.22], sR: 0.3, eR: 6.2, dur: 0.55, pitch: 0, yaw: 0, thick: true });
      this.room.emit({ k: 'shockwave', x: this.x, y: 1.2, z: this.z, color: [1.0, 0.82, 0.38], sR: 0.2, eR: 4.4, dur: 0.45, pitch: PI * 0.5, yaw: this.yaw, thick: false });
      this.room.emit({ k: 'dynLight', x: this.x, y: 1.5, z: this.z, color: [1.0, 0.25, 0.2], intensity: 9.0, dur: 0.55 });
      this.room.emit({ k: 'particles', x: this.x, y: 1.3, z: this.z, count: 48, color: [1.0, 0.38, 0.25], minSpd: 4, maxSpd: 12, minSize: 0.18, maxSize: 0.42, type: 1 });
      // Perspective-aware calligraphy!
      this.room.emit({ k: 'brokenBanner', victim: this.role });
      return true;
    }
    return false;
  }

  takeDamage(dmg, attacker, label = '', color = '#ffe59c', scale = 1.0) {
    if (this.state === ST.DEAD) return;
    const wasCharging = (this.state === ST.HEAVY_CHARGE);
    this.hp = Math.max(0, this.hp - dmg);
    this.flashTimer = 0.14;
    if (attacker) this.room.stats[attacker.role].totalDmg += dmg;
    const txt = label ? `-${dmg} ${label}` : `-${dmg}`;
    this.room.emit({ k: 'floatText', wx: this.x + rand(-0.3, 0.3), wy: 2.0 + rand(-0.1, 0.2), wz: this.z, text: txt, color, scale });
    if (this.hp <= 0) {
      this.hp = 0;
      this.setState(ST.DEAD, 99);
      this.room.endMatch(this.isP1 ? 'p2' : 'p1');
      return;
    }
    if (wasCharging) {
      this.holdingHeavy = false;
      this.chargeTime = 0;
      this.qiTierChimed = 0;
      this.setState(ST.HITSTUN, 0.44);
      this.room.emit({ k: 'floatText', wx: this.x, wy: 2.42, wz: this.z, text: '打断蓄力!', color: '#ff8a65', scale: 1.12 });
      this.room.emit({ k: 'shockwave', x: this.x, y: 1.2, z: this.z, color: [1.0, 0.48, 0.26], sR: 0.2, eR: 2.6, dur: 0.26, pitch: 0, yaw: 0, thick: false });
      this.room.emit({ k: 'particles', x: this.x, y: 1.25, z: this.z, count: 18, color: [1.0, 0.62, 0.3], minSpd: 2.5, maxSpd: 8, type: 1 });
    }
  }

  serialize() {
    return {
      x: +this.x.toFixed(3),
      y: +this.y.toFixed(3),
      z: +this.z.toFixed(3),
      vx: +this.vx.toFixed(2),
      vz: +this.vz.toFixed(2),
      yaw: +this.yaw.toFixed(3),
      hp: Math.ceil(this.hp),
      stance: this.stance,
      sb: this.stanceBroken ? 1 : 0,
      bt: +this.brokenTimer.toFixed(2),
      st: this.state,
      stT: +this.stateT.toFixed(3),
      stD: +this.stateDur.toFixed(3),
      ct: +this.chargeTime.toFixed(3),
      mht: +this.moveHitT.toFixed(3),
      mlt: +this.moveLungeT.toFixed(3),
      pst: +this.parryStartT.toFixed(3),
      inv: +this.invuln.toFixed(3),
      fl: +this.flashTimer.toFixed(3),
      dc: this.dashCharges,
      dr: +this.dashRecharge.toFixed(2),
      di: +this.dashInterval.toFixed(2),
      df: this.isDashFeint ? 1 : 0,
      dft: +this.dashFeintTimer.toFixed(2),
      hd: this.hitDone ? 1 : 0
    };
  }
}

// ============================================================================
// 4. GAME ROOM (Lobby + 60Hz Authoritative Duel Loop + Event Broadcast)
// ============================================================================
class DuelRoom {
  constructor(id) {
    this.id = id;
    this.createdAt = Date.now();
    this.clients = { p1: null, p2: null };
    this.ready = { p1: false, p2: false };
    this.rematch = { p1: false, p2: false };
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
      p1Name: this.clients.p1 ? this.clients.p1.name : null,
      p2Name: this.clients.p2 ? this.clients.p2.name : null
    };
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
      p1: this.clients.p1 ? { name: this.clients.p1.name, ready: this.ready.p1 } : null,
      p2: this.clients.p2 ? { name: this.clients.p2.name, ready: this.ready.p2 } : null,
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
    this.f1.reset();
    this.f2.reset();
    this.swordQis.length = 0;
    this.events.length = 0;
    this.stats = this._emptyStats();
    this.broadcast({
      type: 'match_start',
      roomId: this.id,
      p1Name: this.clients.p1.name,
      p2Name: this.clients.p2.name
    });
    this.emit({ k: 'calligraphy', main: '拔剑对弈！', sub: '局域网双人实境交锋 · 破定绝杀', color: '#ffe498', dramatic: false });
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

  resolveMeleeStrike(atk, def, kind) {
    const dist = Math.hypot(def.x - atk.x, def.z - atk.z);
    const reach = kind === 'FEINT'
      ? (atk.isDashFeint ? COMBAT.FEINT_DASH_RANGE : COMBAT.FEINT_RANGE)
      : (kind === 'HEAVY' ? COMBAT.MELEE_RANGE + 0.35 : 3.4);
    if (dist > reach || def.state === ST.DEAD || def.state === ST.EXEC_VICTIM) return;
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
    if (fx * toX + fz * toZ < 0.15) return;

    const mx = (atk.x + def.x) * 0.5, my = 1.28, mz = (atk.z + def.z) * 0.5;

    if (kind === 'FEINT') {
      if (def.isParryVulnerableToFeint()) {
        this.emit({ k: 'sfx', fn: 'playWrapDash', args: [] });
        this.emit({ k: 'sfx', fn: 'playImpact', args: [false, false] });
        this.hitStop = 0.085;
        this.emit({ k: 'camShake', val: 0.32 });
        this.emit({ k: 'shockwave', x: mx, y: my, z: mz, color: [0.35, 1.0, 0.88], sR: 0.25, eR: 3.6, dur: 0.36, pitch: PI * 0.5, yaw: atk.yaw, thick: false });
        this.emit({ k: 'dynLight', x: mx, y: my, z: mz, color: [0.35, 1.0, 0.9], intensity: 7.0, dur: 0.35 });
        this.emit({ k: 'particles', x: mx, y: my, z: mz, count: 30, color: [0.4, 1.0, 0.9], minSpd: 3, maxSpd: 9, type: 1 });
        this.emit({ k: 'calligraphy', main: '破防 · 鬼步绕背！', sub: '虚招克招架 · 绕背打出3段连招！', color: '#6ef5dd', dramatic: false });
        this.stats[atk.role].wraps++;

        const broke = def.loseStance(1);
        if (!broke) def.setState(ST.HITSTUN, 1.15);

        const defFx = Math.sin(def.yaw), defFz = Math.cos(def.yaw);
        let bx = def.x - defFx * 1.55, bz = def.z - defFz * 1.55;
        const rLen = Math.hypot(bx, bz);
        if (rLen > ARENA_RADIUS - 0.8) { bx *= (ARENA_RADIUS - 0.8) / rLen; bz *= (ARENA_RADIUS - 0.8) / rLen; }

        atk.wrapStart = { x: atk.x, z: atk.z };
        atk.wrapEnd = { x: bx, z: bz };
        atk.setState(ST.FEINT_WRAP, 0.22 * atk.startupMult());
        atk.invuln = 0.42;

        const sideX = -defFz, sideZ = defFx;
        for (let i = 0; i < 4; i++) {
          const f = i / 4;
          const arc = Math.sin(f * PI) * 1.5;
          this.emit({
            k: 'afterimage', role: atk.role,
            x: lerp(atk.wrapStart.x, atk.wrapEnd.x, f) + sideX * arc,
            y: 0.12 * Math.sin(f * PI),
            z: lerp(atk.wrapStart.z, atk.wrapEnd.z, f) + sideZ * arc,
            yaw: atk.yaw, color: [0.35, 0.98, 0.9], dur: 0.42
          });
        }
        return;
      }
      if (def.isHeavySuperArmor()) {
        this.emit({ k: 'sfx', fn: 'playParryClang', args: [false] });
        this.emit({ k: 'particles', x: mx, y: my, z: mz, count: 12, color: [1.0, 0.8, 0.3], minSpd: 2, maxSpd: 6, type: 1 });
        this.emit({ k: 'floatText', wx: def.x, wy: 2.2, wz: def.z, text: '蓄劲霸体!', color: '#ffd26b', scale: 0.9 });
        return;
      }
      if (def.isFeinting()) {
        this.emit({ k: 'sfx', fn: 'playParryClang', args: [false] });
        this.hitStop = 0.06;
        this.emit({ k: 'shockwave', x: mx, y: my, z: mz, color: [0.75, 0.95, 1.0], sR: 0.15, eR: 2.2, dur: 0.25, pitch: PI * 0.5, yaw: atk.yaw, thick: false });
        this.emit({ k: 'particles', x: mx, y: my, z: mz, count: 18, color: [0.85, 0.95, 1.0], minSpd: 3, maxSpd: 8, type: 1 });
        this.emit({ k: 'calligraphy', main: '轻剑交锋', sub: '双虚相抵', color: '#c9ecff', dramatic: false });
        atk.vx = -toX * 5; atk.vz = -toZ * 5;
        def.vx = toX * 5; def.vz = toZ * 5;
        def.hitDone = true;
        return;
      }
      const isDashThrust = atk.isDashFeint;
      this.emit({ k: 'sfx', fn: 'playImpact', args: [isDashThrust, false] });
      this.hitStop = isDashThrust ? 0.055 : 0.04;
      if (isDashThrust) {
        this.emit({ k: 'camShake', val: 0.2 });
        this.emit({ k: 'shockwave', x: mx, y: my, z: mz, color: [0.42, 0.98, 0.96], sR: 0.2, eR: 3.1, dur: 0.28, pitch: PI * 0.5, yaw: atk.yaw, thick: false });
        this.emit({ k: 'slashRift', x: mx, y: my, z: mz, yaw: atk.yaw + PI * 0.5, roll: 0, color: [0.45, 0.98, 0.96], len: 3.6, dur: 0.34 });
      }
      def.takeDamage(
        isDashThrust ? COMBAT.DMG_DASH_FEINT : COMBAT.DMG_FEINT,
        atk,
        isDashThrust ? '疾影虚刺' : '',
        isDashThrust ? '#7cf8ff' : '#9ef5e8',
        isDashThrust ? 1.08 : 0.92
      );
      this.emit({ k: 'particles', x: mx, y: my, z: mz, count: isDashThrust ? 22 : 14, color: [0.45, 0.96, 0.88], minSpd: 2, maxSpd: isDashThrust ? 8 : 6, type: 1 });
      if (def.state === ST.IDLE) def.setState(ST.HITSTUN, isDashThrust ? 0.32 : 0.26);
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
        this.emit({ k: 'calligraphy', main: '招架成功！', sub: '蓄劲震僵 · 触发高收益反击窗口！', color: '#fff2c4', dramatic: false });

        atk.vx = -toX * 6.5; atk.vz = -toZ * 6.5;
        const broke = atk.loseStance(1);
        if (!broke) atk.setState(ST.STAGGER, 1.15);
        def.setState(ST.PARRY_READY, 0.92);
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
      const beatFeint = def.isFeinting() || def.state === ST.FEINT;
      if (beatFeint) {
        const dmg = COMBAT.DMG_HEAVY * 2;
        this.emit({ k: 'sfx', fn: 'playImpact', args: [true, true] });
        this.hitStop = 0.12;
        this.emit({ k: 'camShake', val: 0.5 });
        this.emit({ k: 'shockwave', x: mx, y: my, z: mz, color: [1.0, 0.45, 0.18], sR: 0.3, eR: 5.2, dur: 0.44, pitch: PI * 0.5, yaw: atk.yaw, thick: true });
        this.emit({ k: 'slashRift', x: mx, y: my, z: mz, yaw: atk.yaw, roll: 0.25, color: [1.0, 0.52, 0.18], len: 3.8, dur: 0.42 });
        this.emit({ k: 'dynLight', x: mx, y: my, z: mz, color: [1.0, 0.48, 0.2], intensity: 9.5, dur: 0.4 });
        this.emit({ k: 'particles', x: mx, y: my, z: mz, count: 42, color: [1.0, 0.58, 0.22], minSpd: 4, maxSpd: 12, type: 1 });
        this.emit({ k: 'particles', x: mx, y: my, z: mz, count: 16, color: [0.1, 0.08, 0.12], minSpd: 1.5, maxSpd: 5, minSize: 0.45, maxSize: 0.85, type: 2, gravity: 0.5 });
        this.emit({ k: 'calligraphy', main: '蓄劲破虚 · 双倍伤害！', sub: '以力破巧 · 劲透重霄', color: '#ff9d47', dramatic: false });
        this.stats[atk.role].doubles++;

        def.vx = toX * 7.5; def.vz = toZ * 7.5;
        def.takeDamage(dmg, atk, '双倍!', '#ff9d47', 1.38);
        const broke = def.loseStance(1);
        if (!broke && def.state !== ST.DEAD) def.setState(ST.HITSTUN, 0.52);
        return;
      }
      this.emit({ k: 'sfx', fn: 'playImpact', args: [true, false] });
      this.hitStop = 0.07;
      this.emit({ k: 'camShake', val: 0.26 });
      this.emit({ k: 'shockwave', x: mx, y: my, z: mz, color: [1.0, 0.65, 0.28], sR: 0.2, eR: 3.0, dur: 0.3, pitch: PI * 0.5, yaw: atk.yaw, thick: false });
      this.emit({ k: 'particles', x: mx, y: my, z: mz, count: 24, color: [1.0, 0.7, 0.32], minSpd: 3, maxSpd: 9, type: 1 });
      def.vx = toX * 5.2; def.vz = toZ * 5.2;
      def.takeDamage(COMBAT.DMG_HEAVY, atk, '蓄劲', '#ffd07d', 1.1);
      if (def.state === ST.IDLE || def.state === ST.STAGGER) def.setState(ST.HITSTUN, 0.38);
      return;
    }

    if (kind === 'COUNTER' || kind === 'THRUST') {
      const isThrust = (kind === 'THRUST');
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
      def.takeDamage(isThrust ? COMBAT.DMG_THRUST : COMBAT.DMG_COUNTER, atk, isThrust ? '惊鸿突刺!' : '反击重创!', isThrust ? '#8ef7ff' : '#fff5cf', 1.38);

      // High Counter Reward: +1 Stance + 25 HP + +1 Dash Charge!
      atk.grantDashCharge();
      const healed = Math.min(COMBAT.COUNTER_HEAL, COMBAT.MAX_HP - atk.hp);
      atk.hp = Math.min(COMBAT.MAX_HP, atk.hp + COMBAT.COUNTER_HEAL);
      let restored = false;
      if (!atk.stanceBroken && atk.stance < COMBAT.MAX_STANCE) { atk.stance++; restored = true; }
      const bonusTxt = restored
        ? `+1 定力${healed > 0 ? ` · +${Math.round(healed)}气血` : ''}`
        : (healed > 0 ? `+${Math.round(healed)} 气血` : (isThrust ? '破气乘势!' : '气势如虹!'));
      this.emit({ k: 'floatText', wx: atk.x, wy: 2.35, wz: atk.z, text: bonusTxt, color: '#7fffe8', scale: 1.08 });
      this.emit({ k: 'particles', x: atk.x, y: 1.2, z: atk.z, count: 16, color: [0.48, 1.0, 0.88], minSpd: 1.5, maxSpd: 5, type: 0 });

      if (def.state !== ST.BROKEN_KNEEL && def.state !== ST.DEAD) def.setState(ST.HITSTUN, isThrust ? 0.62 : 0.58);
      return;
    }

    if (kind === 'C1' || kind === 'C2' || kind === 'C3') {
      const idx = kind === 'C1' ? 0 : (kind === 'C2' ? 1 : 2);
      const dmg = COMBAT.DMG_WRAP_COMBO[idx];
      const labels = ['一斩·断影', '二斩·游龙', '三斩·落星!'];
      this.emit({ k: 'sfx', fn: 'playImpact', args: [idx === 2, idx === 2] });
      this.hitStop = idx === 2 ? 0.11 : 0.055;
      this.emit({ k: 'camShake', val: idx === 2 ? 0.44 : 0.2 });
      this.emit({ k: 'shockwave', x: mx, y: my, z: mz, color: [0.42, 1.0, 0.88], sR: 0.2, eR: idx === 2 ? 4.8 : 2.6, dur: 0.35, pitch: idx === 2 ? 0 : PI * 0.5, yaw: atk.yaw, thick: idx === 2 });
      this.emit({ k: 'slashRift', x: mx, y: my, z: mz, yaw: atk.yaw, roll: (idx - 1) * 0.6, color: [0.45, 1.0, 0.9], len: idx === 2 ? 4.4 : 3.2, dur: 0.38 });
      this.emit({ k: 'dynLight', x: mx, y: my, z: mz, color: [0.45, 1.0, 0.9], intensity: idx === 2 ? 8.5 : 5.0, dur: 0.3 });
      this.emit({ k: 'particles', x: mx, y: my, z: mz, count: idx === 2 ? 38 : 20, color: [0.45, 1.0, 0.88], minSpd: 3, maxSpd: idx === 2 ? 12 : 8, type: 1 });
      if (idx === 2) { def.vx = toX * 8.5; def.vz = toZ * 8.5; }
      def.takeDamage(dmg, atk, labels[idx], '#7fffe8', idx === 2 ? 1.3 : 1.05);
      if (def.state !== ST.BROKEN_KNEEL && def.state !== ST.DEAD) def.setState(ST.HITSTUN, idx === 2 ? 0.55 : 0.62);
    }
  }

  updateFighter(f, opp, dt) {
    f.stateT += dt;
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
      case ST.FEINT: {
        f.faceTarget(opp, Math.min(1, dt * (f.isDashFeint ? 14 : 10)));
        if (f.stateT < f.moveLungeT && dist > (f.isDashFeint ? 1.55 : 1.75)) {
          const lunge = f.isDashFeint
            ? Math.min(24.0, (dist - 1.48) * 11.0)
            : Math.min(9.5, (dist - 1.65) * 6.0);
          f.vx = Math.sin(f.yaw) * lunge; f.vz = Math.cos(f.yaw) * lunge;
          if (f.isDashFeint && Math.random() < 0.55) {
            this.emit({ k: 'particles', x: f.x, y: 0.95, z: f.z, count: 2, color: [0.42, 0.98, 0.96], vx: -f.vx * 0.25, vz: -f.vz * 0.25, minSpd: 0.5, maxSpd: 2.2, minSize: 0.12, maxSize: 0.22, minLife: 0.14, maxLife: 0.24, type: 0 });
          }
        } else { f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt); }
        if (!f.hitDone && f.stateT >= f.moveHitT) {
          f.hitDone = true;
          this.resolveMeleeStrike(f, opp, 'FEINT');
        }
        if (f.state === ST.FEINT && f.stateT >= f.stateDur) f.setState(ST.IDLE);
        break;
      }
      case ST.FEINT_WRAP: {
        const k = easeOutCubic(clamp(f.stateT / f.stateDur, 0, 1));
        const sideX = -(f.wrapEnd.z - f.wrapStart.z), sideZ = (f.wrapEnd.x - f.wrapStart.x);
        const sl = Math.hypot(sideX, sideZ) || 1;
        const arc = Math.sin(k * PI) * 1.45;
        f.x = lerp(f.wrapStart.x, f.wrapEnd.x, k) + (sideX / sl) * arc;
        f.z = lerp(f.wrapStart.z, f.wrapEnd.z, k) + (sideZ / sl) * arc;
        f.vx = f.vz = 0;
        f.faceTarget(opp, 1.0);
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
          const hitT = 0.28 * m;
          f.setState(ST.FEINT_C3, 0.36 + hitT);
          f.moveHitT = hitT; f.moveLungeT = hitT - 0.02;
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
      case ST.PARRY: {
        f.faceTarget(opp, Math.min(1, dt * 10));
        f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt);
        if (f.stateT >= f.stateDur) f.setState(ST.IDLE);
        break;
      }
      case ST.PARRY_READY:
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
        const dashDur = Math.max(0.18, f.moveLungeT || 0.24);
        if (f.stateT <= dashDur) {
          const k = easeOutCubic(f.stateT / dashDur);
          f.x = lerp(f.thrustStart.x, f.thrustEnd.x, k);
          f.z = lerp(f.thrustStart.z, f.thrustEnd.z, k);
          f.vx = f.vz = 0;
          f.faceTarget(opp, 1.0);
        } else { f.vx *= Math.pow(0.02, dt); f.vz *= Math.pow(0.02, dt); }
        if (!f.hitDone && f.stateT >= f.moveHitT) {
          f.hitDone = true;
          this.resolveMeleeStrike(f, opp, 'THRUST');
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
    const r = Math.hypot(f.x, f.z);
    if (r > ARENA_RADIUS) {
      f.x *= ARENA_RADIUS / r;
      f.z *= ARENA_RADIUS / r;
    }
  }

  separateFighters() {
    const a = this.f1, b = this.f2;
    if (a.state === ST.FEINT_WRAP || b.state === ST.FEINT_WRAP || a.state === ST.EXEC_ATK || b.state === ST.EXEC_ATK) return;
    const dx = b.x - a.x, dz = b.z - a.z;
    const d = Math.hypot(dx, dz) || 0.001;
    const minD = 1.28;
    if (d < minD) {
      const push = (minD - d) * 0.5;
      const nx = dx / d, nz = dz / d;
      a.x -= nx * push; a.z -= nz * push;
      b.x += nx * push; b.z += nz * push;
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
              this.emit({ k: 'calligraphy', main: '满蓄穿招！', sub: '穿透75%伤害 · 仍可反手惊鸿突刺！', color: '#ffcf6e', dramatic: false });
              def.takeDamage(penDmg, atk, '满蓄穿招!', '#ffbe5c', 1.32);
            } else {
              this.hitStop = 0.11;
              this.emit({ k: 'camShake', val: 0.4 });
              this.emit({ k: 'shockwave', x: def.x, y: 1.2, z: def.z, color: [0.58, 0.96, 1.0], sR: 0.25, eR: 4.8, dur: 0.4, pitch: PI * 0.5, yaw: def.yaw, thick: true });
              this.emit({ k: 'dynLight', x: def.x, y: 1.3, z: def.z, color: [0.58, 0.96, 1.0], intensity: 9.0, dur: 0.4 });
              this.emit({ k: 'particles', x: def.x, y: 1.25, z: def.z, count: 44, color: [0.65, 0.98, 1.0], minSpd: 4, maxSpd: 14, type: 1 });
              this.emit({ k: 'calligraphy', main: '格挡剑气！', sub: '破气借势 · 触发高收益突刺！', color: '#8ef7ff', dramatic: false });
            }

            const broke = atk.loseStance(1);
            if (!broke && atk.state !== ST.DEAD) atk.setState(ST.STAGGER, 0.92);
            if (def.state !== ST.DEAD) def.setState(ST.THRUST_READY, 1.05);
            continue;
          }

          const hitFeint = def.isFeinting() || def.state === ST.FEINT;
          if (hitFeint) {
            const dmg = q.dmg * 2;
            this.emit({ k: 'sfx', fn: 'playImpact', args: [true, true] });
            this.hitStop = 0.11;
            this.emit({ k: 'camShake', val: 0.48 + q.chargeRatio * 0.14 });
            this.emit({ k: 'shockwave', x: def.x, y: 1.2, z: def.z, color: [1.0, 0.48, 0.2], sR: 0.3, eR: 5.0 + q.chargeRatio * 1.4, dur: 0.42, pitch: PI * 0.5, yaw: q.yaw, thick: true });
            this.emit({ k: 'dynLight', x: def.x, y: 1.3, z: def.z, color: [1.0, 0.5, 0.2], intensity: 9.0 + q.chargeRatio * 3.0, dur: 0.4 });
            this.emit({ k: 'particles', x: def.x, y: 1.25, z: def.z, count: 40 + Math.round(q.chargeRatio * 18), color: [1.0, 0.58, 0.24], minSpd: 4, maxSpd: 13, type: 1 });
            this.emit({ k: 'calligraphy', main: q.tier === 3 ? '满蓄剑气破虚 · 双倍重创！' : '剑气破虚 · 双倍伤害！', sub: '蓄劲克虚招', color: '#ff9d47', dramatic: false });
            this.stats[atk.role].doubles++;
            def.takeDamage(dmg, atk, q.tier === 3 ? '满蓄双倍!' : '双倍剑气!', '#ff9d47', 1.35 + q.chargeRatio * 0.15);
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
          q.life = 0;
        }
      }
      if (q.life <= 0 || Math.hypot(q.x, q.z) > 22) {
        this.swordQis.splice(i, 1);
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
      ex: [this.stats.p1.execs, this.stats.p2.execs],
      ev: this.events.length ? this.events : undefined
    };
    this.broadcast(snap);
    this.events = [];
  }
}

// ============================================================================
// 5. ROOM MANAGER & LAN NETWORK DISCOVERY
// ============================================================================
const rooms = new Map();
const clients = new Set();
let clientSeq = 1;

function getLanAddresses() {
  const ifaces = os.networkInterfaces();
  const list = [];
  const isVirtualName = (n) => /vbox|virtual|vmware|vethernet|hyper-v|wsl|clash|mihomo|meta|sing-box|wintun|utun|tun|tap|loopback/i.test(n);
  const isVpnName = (n) => /tailscale|zerotier|wireguard|radmin|hamachi|vpn/i.test(n);
  const isPhysicalName = (n) => /wi-?fi|wlan|以太网|ethernet|en\d|eth\d|本地连接/i.test(n);

  for (const name of Object.keys(ifaces)) {
    for (const info of ifaces[name]) {
      if (info.family === 'IPv4' && !info.internal) {
        const ip = info.address;
        let kind = '局域网';
        let rank = 20;
        if (ip.startsWith('169.254.')) {
          kind = '未分配/链路本地';
          rank = 90;
        } else if (ip.startsWith('198.18.') || ip.startsWith('198.19.')) {
          kind = '代理虚拟网卡';
          rank = 75;
        } else if (isVpnName(name)) {
          kind = '虚拟组网';
          rank = 40;
        } else if (isVirtualName(name) || ip.startsWith('192.168.56.')) {
          kind = '虚拟机网卡';
          rank = 65;
        } else if (isPhysicalName(name)) {
          kind = '推荐局域网';
          rank = ip.startsWith('192.168.') ? 0 : (ip.startsWith('10.') ? 5 : 10);
        } else {
          rank = ip.startsWith('192.168.') ? 12 : (ip.startsWith('10.') ? 16 : 25);
        }
        list.push({ name, address: ip, url: `http://${ip}:${PORT}`, kind, rank });
      }
    }
  }
  list.sort((a, b) => a.rank - b.rank || a.address.localeCompare(b.address));
  return list;
}

function generateRoomId() {
  for (let i = 0; i < 40; i++) {
    const id = String(Math.floor(1000 + Math.random() * 9000));
    if (!rooms.has(id)) return id;
  }
  return String(Date.now()).slice(-4);
}

function getRoomListPayload() {
  const list = [];
  for (const r of rooms.values()) list.push(r.getSummary());
  return { type: 'room_list', rooms: list };
}

function broadcastRoomList() {
  const payload = getRoomListPayload();
  for (const c of clients) {
    if (!c.roomId) c.send(payload);
  }
}

function leaveCurrentRoom(client) {
  if (!client.roomId) return;
  const room = rooms.get(client.roomId);
  if (room) {
    const empty = room.removeClient(client);
    if (empty) rooms.delete(room.id);
  } else {
    client.roomId = null;
    client.role = null;
  }
  broadcastRoomList();
}

function handleClientMessage(client, msg) {
  if (!msg || typeof msg !== 'object') return;
  switch (msg.type) {
    case 'ping': {
      client.send({ type: 'pong', ts: msg.ts });
      break;
    }
    case 'list_rooms': {
      client.send(getRoomListPayload());
      break;
    }
    case 'create_room': {
      leaveCurrentRoom(client);
      const name = String(msg.name || '流云剑客').trim().slice(0, 12) || '流云剑客';
      client.name = name;
      const id = generateRoomId();
      const room = new DuelRoom(id);
      rooms.set(id, room);
      room.addClient(client, 'p1');
      broadcastRoomList();
      break;
    }
    case 'join_room': {
      const id = String(msg.roomId || '').trim();
      const room = rooms.get(id);
      if (!room) {
        client.send({ type: 'error', msg: `未找到房号「${id}」，请核对房号或刷新房间列表。` });
        return;
      }
      if (room.getPlayerCount() >= 2) {
        client.send({ type: 'error', msg: `房间「${id}」人数已满（2/2）。` });
        return;
      }
      leaveCurrentRoom(client);
      client.name = String(msg.name || '断岳剑豪').trim().slice(0, 12) || '断岳剑豪';
      room.addClient(client);
      broadcastRoomList();
      break;
    }
    case 'leave_room': {
      leaveCurrentRoom(client);
      client.send({ type: 'left_room' });
      break;
    }
    case 'swap_role': {
      const room = rooms.get(client.roomId);
      if (room) { room.swapRoles(client); broadcastRoomList(); }
      break;
    }
    case 'toggle_ready': {
      const room = rooms.get(client.roomId);
      if (!room || room.mode !== 'lobby') return;
      room.ready[client.role] = !room.ready[client.role];
      room.broadcastLobbyState();
      if (room.clients.p1 && room.clients.p2 && room.ready.p1 && room.ready.p2) {
        room.startMatch();
        broadcastRoomList();
      }
      break;
    }
    case 'start_now': {
      // Host (p1) can also directly launch once 2 players are in room
      const room = rooms.get(client.roomId);
      if (!room || room.mode !== 'lobby') return;
      if (room.clients.p1 && room.clients.p2) {
        room.startMatch();
        broadcastRoomList();
      } else {
        client.send({ type: 'error', msg: '等待第二位剑客加入房间后方可开战！' });
      }
      break;
    }
    case 'request_rematch': {
      const room = rooms.get(client.roomId);
      if (!room || room.mode !== 'ended') return;
      room.rematch[client.role] = true;
      room.broadcastLobbyState();
      if (room.clients.p1 && room.clients.p2 && room.rematch.p1 && room.rematch.p2) {
        room.startMatch();
        broadcastRoomList();
      }
      break;
    }
    case 'input': {
      const room = rooms.get(client.roomId);
      if (room) room.handleInput(client, msg);
      break;
    }
  }
}

// ============================================================================
// 6. HTTP SERVER + WEBSOCKET UPGRADE HANDLER
// ============================================================================
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

const server = http.createServer((req, res) => {
  const cleanUrl = (req.url || '/').split('?')[0];

  if (cleanUrl === '/api/info') {
    const addrs = getLanAddresses();
    const urls = addrs.map(a => a.url);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({
      port: PORT,
      bindHost: BIND_HOST,
      lanUrls: urls,
      lanEntries: addrs,
      localUrl: `http://localhost:${PORT}`,
      rooms: Array.from(rooms.values()).map(r => r.getSummary())
    }));
    return;
  }

  let filePath = cleanUrl === '/' ? path.join(PUBLIC_DIR, 'index.html') : path.join(PUBLIC_DIR, path.normalize(cleanUrl).replace(/^(\.\.[/\\])+/, ''));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );

  const client = new WSClient(socket, clientSeq++);
  clients.add(client);
  client.onMessage = (msg) => handleClientMessage(client, msg);
  client.onClose = () => {
    clients.delete(client);
    leaveCurrentRoom(client);
  };
  const addrs = getLanAddresses();
  client.send({
    type: 'welcome',
    id: client.id,
    port: PORT,
    bindHost: BIND_HOST,
    lanUrls: addrs.map(a => a.url),
    lanEntries: addrs,
    localUrl: `http://localhost:${PORT}`
  });
  client.send(getRoomListPayload());
});

// ============================================================================
// 7. FIXED 60Hz SIMULATION LOOP & HEARTBEAT
// ============================================================================
const TICK_MS = 1000 / 60;
let lastTick = performance.now();

setInterval(() => {
  const now = performance.now();
  const dt = Math.min((now - lastTick) / 1000, 0.05);
  lastTick = now;
  for (const room of rooms.values()) {
    if (room.mode === 'playing' || room.mode === 'ended') {
      room.step(dt);
    }
  }
}, TICK_MS);

setInterval(() => {
  for (const c of clients) c.ping();
}, 15000);

server.listen(PORT, BIND_HOST, () => {
  const addrs = getLanAddresses();
  console.log('\n============================================================');
  console.log('  剑影无双 · 3D武侠局域网双人对弈服务器已启动！');
  console.log('============================================================');
  console.log(`  监听网卡 : ${BIND_HOST}:${PORT} (${BIND_HOST === '0.0.0.0' ? '已自动监听全部网卡，以下所有IP均可直接连接' : '仅监听指定IP'})`);
  console.log(`  本机访问 : http://localhost:${PORT}`);
  if (addrs.length) {
    for (const a of addrs) {
      console.log(`  [${a.kind}] ${a.url}  (${a.name})`);
    }
  } else {
    console.log('  未检测到外部局域网网卡，可在本机打开两个浏览器窗口联机测试。');
  }
  console.log('============================================================');
  console.log('  提示：多网卡环境下，可在游戏大厅右上角下拉框自由切换并复制要分享的局域网IP！');
  console.log('  若需强制绑定单个IP启动，可运行：node server.js 3600 <你的IP>');
  console.log('  若另一台设备无法访问，请在 Windows 防火墙中允许 Node.js 通信。\n');
});
