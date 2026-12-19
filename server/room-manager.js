'use strict';

/**
 * 房间池管理、房号生成、在线客户端集合与 WebSocket 业务消息分发
 */

const { DuelRoom } = require('./duel-room');

class RoomManager {
  constructor() {
    this.rooms = new Map();
    this.clients = new Set();
    this.clientSeq = 1;
  }

  nextClientId() {
    return this.clientSeq++;
  }

  addClient(client) {
    this.clients.add(client);
  }

  removeClient(client) {
    this.clients.delete(client);
    this.leaveCurrentRoom(client);
  }

  generateRoomId() {
    for (let i = 0; i < 40; i++) {
      const id = String(Math.floor(1000 + Math.random() * 9000));
      if (!this.rooms.has(id)) return id;
    }
    return String(Date.now()).slice(-4);
  }

  getRoomSummaries() {
    const list = [];
    for (const r of this.rooms.values()) list.push(r.getSummary());
    return list;
  }

  getClientSummaries() {
    const now = Date.now();
    const list = [];
    for (const c of this.clients) {
      let status = '大厅待机';
      let weapon = '';
      if (c.roomId) {
        const room = this.rooms.get(c.roomId);
        const roleTxt = c.role === 'p1' ? '1P' : (c.role === 'p2' ? '2P' : '');
        if (room) {
          if (room.mode === 'playing') {
            status = `房#${c.roomId} · 对战中 (${roleTxt})`;
            const f = c.role === 'p1' ? room.f1 : (c.role === 'p2' ? room.f2 : null);
            if (f) weapon = f.weapon === 'spear' ? '惊魂枪' : '流云剑';
          } else if (room.mode === 'ended') {
            status = `房#${c.roomId} · 结算中 (${roleTxt})`;
          } else {
            const rdy = c.role && room.ready && room.ready[c.role];
            status = `房#${c.roomId} · ${rdy ? '已准备' : '待准备'} (${roleTxt})`;
          }
        } else {
          status = `房#${c.roomId}`;
        }
      }
      list.push({
        id: c.id,
        name: c.name || ('访客#' + c.id),
        ip: c.ip || '',
        device: c.device || '未知设备',
        userAgent: c.userAgent || '',
        roomId: c.roomId || null,
        role: c.role || null,
        status,
        weapon,
        connectedAt: c.connectedAt || now,
        uptimeSec: Math.max(0, Math.floor((now - (c.connectedAt || now)) / 1000))
      });
    }
    list.sort((a, b) => a.id - b.id);
    return list;
  }

  kickClient(clientId, reason = '你已被服务端管理员请出服务器') {
    const targetId = Number(clientId);
    let target = null;
    for (const c of this.clients) {
      if (c.id === targetId) { target = c; break; }
    }
    if (!target) return false;
    try { target.send({ type: 'kicked', msg: reason }); } catch (_) {}
    if (typeof target.close === 'function') {
      try { target.close(4001); } catch (_) {}
    }
    this.removeClient(target);
    return true;
  }

  getRoomListPayload() {
    return { type: 'room_list', rooms: this.getRoomSummaries() };
  }

  broadcastRoomList() {
    const payload = this.getRoomListPayload();
    for (const c of this.clients) {
      if (!c.roomId) c.send(payload);
    }
  }

  leaveCurrentRoom(client) {
    if (!client.roomId) return;
    const room = this.rooms.get(client.roomId);
    if (room) {
      const empty = room.removeClient(client);
      if (empty) this.rooms.delete(room.id);
    } else {
      client.roomId = null;
      client.role = null;
    }
    this.broadcastRoomList();
  }

  handleClientMessage(client, msg) {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.type) {
      case 'ping': {
        client.send({ type: 'pong', ts: msg.ts });
        break;
      }
      case 'list_rooms': {
        client.send(this.getRoomListPayload());
        break;
      }
      case 'create_room': {
        this.leaveCurrentRoom(client);
        const name = String(msg.name || '流云剑客').trim().slice(0, 12) || '流云剑客';
        client.name = name;
        const id = this.generateRoomId();
        const room = new DuelRoom(id);
        this.rooms.set(id, room);
        room.addClient(client, 'p1');
        this.broadcastRoomList();
        break;
      }
      case 'join_room': {
        const id = String(msg.roomId || '').trim();
        const room = this.rooms.get(id);
        if (!room) {
          client.send({ type: 'error', msg: `未找到房号「${id}」，请核对房号或刷新房间列表。` });
          return;
        }
        if (room.getPlayerCount() >= 2) {
          client.send({ type: 'error', msg: `房间「${id}」人数已满（2/2）。` });
          return;
        }
        this.leaveCurrentRoom(client);
        client.name = String(msg.name || '断岳剑豪').trim().slice(0, 12) || '断岳剑豪';
        room.addClient(client);
        this.broadcastRoomList();
        break;
      }
      case 'leave_room': {
        this.leaveCurrentRoom(client);
        client.send({ type: 'left_room' });
        break;
      }
      case 'swap_role': {
        const room = this.rooms.get(client.roomId);
        if (room) {
          room.swapRoles(client);
          this.broadcastRoomList();
        }
        break;
      }
      case 'set_map': {
        const room = this.rooms.get(client.roomId);
        if (room && room.mode === 'lobby') {
          room.setMap(msg.mapId);
          this.broadcastRoomList();
        }
        break;
      }
      case 'set_skill': {
        const room = this.rooms.get(client.roomId);
        if (room && room.mode === 'lobby' && client.role) {
          room.setSkill(client.role, msg.skillId);
        }
        break;
      }
      case 'toggle_ready': {
        const room = this.rooms.get(client.roomId);
        if (!room || room.mode !== 'lobby') return;
        room.ready[client.role] = !room.ready[client.role];
        room.broadcastLobbyState();
        if (room.clients.p1 && room.clients.p2 && room.ready.p1 && room.ready.p2) {
          room.startMatch();
          this.broadcastRoomList();
        }
        break;
      }
      case 'start_now': {
        // Host (p1) can also directly launch once 2 players are in room
        const room = this.rooms.get(client.roomId);
        if (!room || room.mode !== 'lobby') return;
        if (room.clients.p1 && room.clients.p2) {
          room.startMatch();
          this.broadcastRoomList();
        } else {
          client.send({ type: 'error', msg: '等待第二位剑客加入房间后方可开战！' });
        }
        break;
      }
      case 'request_rematch': {
        const room = this.rooms.get(client.roomId);
        if (!room || room.mode !== 'ended') return;
        room.rematch[client.role] = true;
        room.broadcastLobbyState();
        if (room.clients.p1 && room.clients.p2 && room.rematch.p1 && room.rematch.p2) {
          room.startMatch();
          this.broadcastRoomList();
        }
        break;
      }
      case 'input': {
        const room = this.rooms.get(client.roomId);
        if (room) room.handleInput(client, msg);
        break;
      }
    }
  }

  stepAll(dt) {
    for (const room of this.rooms.values()) {
      if (room.mode === 'playing' || room.mode === 'ended') {
        room.step(dt);
      }
    }
  }

  pingAll() {
    for (const c of this.clients) c.ping();
  }
}

module.exports = { RoomManager };
