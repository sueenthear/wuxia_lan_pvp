'use strict';

/**
 * 剑影无双 v6.1 · 局域网双人对弈 60Hz 权威后端入口
 * 零外部依赖（仅使用 Node.js 内置 http / crypto / fs / path / os）
 */

const path = require('path');

const { getLanAddresses } = require('./server/lan-discovery');
const { RoomManager } = require('./server/room-manager');
const { createWuxiaServer } = require('./server/http-server');

const PORT = Number(process.argv[2] || process.env.PORT || 3600);
const BIND_HOST = process.argv[3] || process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');

const roomManager = new RoomManager();
const server = createWuxiaServer({
  port: PORT,
  bindHost: BIND_HOST,
  publicDir: PUBLIC_DIR,
  roomManager
});

// ============================================================================
// FIXED 60Hz AUTHORITATIVE SIMULATION LOOP & 15s WEBSOCKET HEARTBEAT
// ============================================================================
const TICK_MS = 1000 / 60;
let lastTick = performance.now();

setInterval(() => {
  const now = performance.now();
  const dt = Math.min((now - lastTick) / 1000, 0.05);
  lastTick = now;
  roomManager.stepAll(dt);
}, TICK_MS);

setInterval(() => {
  roomManager.pingAll();
}, 15000);

server.listen(PORT, BIND_HOST, () => {
  const addrs = getLanAddresses(PORT);
  console.log('\n============================================================');
  console.log('  剑影无双 v6.1 · 3D武侠局域网双人对弈服务器已启动！');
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
  console.log('============================================================\n');
});
