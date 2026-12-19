'use strict';

/**
 * 纯 Node.js RFC 6455 WebSocket 帧编解码与单客户端连接封装（零外部依赖，TCP 分包/粘包安全）
 */

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

class WSClient {
  constructor(socket, id, meta = {}) {
    this.socket = socket;
    this.id = id;
    this.alive = true;
    this.buf = Buffer.alloc(0);
    this.roomId = null;
    this.role = null; // 'p1' | 'p2'
    this.name = '大厅访客#' + id;
    this.ip = meta.ip || '';
    this.userAgent = meta.userAgent || '';
    this.device = meta.device || '未知设备';
    this.connectedAt = Date.now();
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

      const payload = Buffer.allocUnsafe(payloadLen);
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

module.exports = { WS_GUID, WSClient };
