#!/usr/bin/env node
'use strict';

/**
 * 剑影无双 v7.1 · Windows 独立局域网服务端 .exe 构建脚本（Node.js SEA）
 * 将 server/*.js + public/** 全部静态前端资源内嵌进单一可执行文件，双击即开无需安装 Node.js
 *
 * 用法：
 *   node tools/build-win-exe.mjs [--tools-dir <包含 esbuild/postject 的目录>]
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { createRequire } = require('module');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DIST_DIR = path.join(ROOT, 'dist');
const BUILD_DIR = path.join(ROOT, 'dist', '.win-build');
const OUT_EXE = path.join(DIST_DIR, 'wuxia-server-win-x64.exe');

// 解析 --tools-dir（允许将临时打包工具安装在仓库外，保持仓库零 node_modules）
const args = process.argv.slice(2);
let toolsDir = ROOT;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--tools-dir' && args[i + 1]) {
    toolsDir = path.resolve(args[i + 1]);
    i++;
  }
}
const toolsReq = createRequire(path.join(toolsDir, 'package.json'));
const esbuild = toolsReq('esbuild');
const postjectPkgDir = path.dirname(toolsReq.resolve('postject/package.json'));
const postjectBin = path.join(postjectPkgDir, 'dist', 'cli.js');

function collectPublicAssets(dir, prefix = '') {
  const map = {};
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      Object.assign(map, collectPublicAssets(full, rel));
    } else if (entry.isFile()) {
      const buf = fs.readFileSync(full);
      map[rel.replace(/\\/g, '/')] = buf.toString('base64');
    }
  }
  return map;
}

/**
 * 去除复制出的 node.exe 上原有的 Authenticode 数字签名（等效于 signtool remove /s）
 * 仅清零 PE Optional Header 的 Security Directory (index 4)，并截断尾部证书块
 */
function stripPeSignature(exePath) {
  const buf = fs.readFileSync(exePath);
  if (buf.readUInt16LE(0) !== 0x5a4d) throw new Error('Invalid MZ header');
  const peOff = buf.readUInt32LE(0x3c);
  if (buf.toString('ascii', peOff, peOff + 4) !== 'PE\0\0') throw new Error('Invalid PE header');
  const optOff = peOff + 24;
  const magic = buf.readUInt16LE(optOff);
  // PE32: DataDirectory starts at optOff + 96; PE32+: optOff + 112
  // Security Directory is entry index 4 (offset +32 from DataDirectory start)
  const secDirOff = (magic === 0x20b ? optOff + 112 : optOff + 96) + 4 * 8;
  const certOffset = buf.readUInt32LE(secDirOff);
  const certSize = buf.readUInt32LE(secDirOff + 4);
  if (certOffset === 0 || certSize === 0) {
    console.log('[SEA] PE has no Authenticode signature to strip.');
    return;
  }
  buf.writeUInt32LE(0, secDirOff);
  buf.writeUInt32LE(0, secDirOff + 4);
  const outBuf = (certOffset + certSize === buf.length) ? buf.subarray(0, certOffset) : buf;
  fs.writeFileSync(exePath, outBuf);
  console.log(`[SEA] Stripped PE Authenticode signature (${certSize} bytes).`);
}

fs.mkdirSync(BUILD_DIR, { recursive: true });
fs.mkdirSync(DIST_DIR, { recursive: true });

// 1. 收集所有 public/** 资源
const assets = collectPublicAssets(PUBLIC_DIR);
const assetCount = Object.keys(assets).length;
console.log(`[SEA] Collected ${assetCount} embedded frontend files from public/.`);

// 2. 生成内嵌资源的独立入口脚本
const assetsFile = path.join(BUILD_DIR, 'embedded-assets.js');
fs.writeFileSync(assetsFile, `'use strict';\nmodule.exports = ${JSON.stringify(assets)};\n`, 'utf8');

const entryFile = path.join(BUILD_DIR, 'sea-main.js');
const entrySrc = `'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { WS_GUID, WSClient } = require(${JSON.stringify(path.join(ROOT, 'server', 'ws-client.js'))});
const { getLanAddresses } = require(${JSON.stringify(path.join(ROOT, 'server', 'lan-discovery.js'))});
const { RoomManager } = require(${JSON.stringify(path.join(ROOT, 'server', 'room-manager.js'))});
const EMBEDDED_ASSETS = require('./embedded-assets.js');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

// 预先解码为 Buffer 驻留内存，零磁盘 IO 提供极速局域网分发
const ASSET_BUFFERS = new Map();
for (const [k, b64] of Object.entries(EMBEDDED_ASSETS)) {
  ASSET_BUFFERS.set(k, Buffer.from(b64, 'base64'));
}

const PORT = Number(process.argv[2] || process.env.PORT || 3600);
const BIND_HOST = process.argv[3] || process.env.HOST || '0.0.0.0';

// 若 exe 同级存在 public/ 文件夹则允许外部覆盖（否则直接从内嵌内存读取）
const externalPublicDir = path.join(path.dirname(process.execPath), 'public');
const hasExternalPublic = fs.existsSync(path.join(externalPublicDir, 'index.html'));

const roomManager = new RoomManager();

const server = http.createServer((req, res) => {
  const cleanUrl = (req.url || '/').split('?')[0];

  if (cleanUrl === '/api/info') {
    const addrs = getLanAddresses(PORT);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({
      port: PORT,
      bindHost: BIND_HOST,
      runtime: 'win-exe-sea',
      lanUrls: addrs.map(a => a.url),
      lanEntries: addrs,
      localUrl: 'http://localhost:' + PORT,
      rooms: roomManager.getRoomSummaries()
    }));
    return;
  }

  let relPath;
  try {
    relPath = decodeURIComponent(cleanUrl);
  } catch (_) {
    relPath = cleanUrl;
  }
  if (relPath.includes('..')) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }
  relPath = relPath === '/' ? 'index.html' : relPath.replace(/^\\/+/, '');

  const ext = path.extname(relPath).toLowerCase();
  const mime = MIME[ext] || 'application/octet-stream';

  if (hasExternalPublic) {
    const fp = path.resolve(externalPublicDir, relPath);
    if (fp.startsWith(path.resolve(externalPublicDir) + path.sep) && fs.existsSync(fp) && fs.statSync(fp).isFile()) {
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-cache' });
      res.end(fs.readFileSync(fp));
      return;
    }
  }

  const buf = ASSET_BUFFERS.get(relPath);
  if (!buf) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-cache' });
  res.end(buf);
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\\r\\n' +
    'Upgrade: websocket\\r\\n' +
    'Connection: Upgrade\\r\\n' +
    'Sec-WebSocket-Accept: ' + accept + '\\r\\n\\r\\n'
  );

  const client = new WSClient(socket, roomManager.nextClientId());
  roomManager.addClient(client);
  client.onMessage = (msg) => roomManager.handleClientMessage(client, msg);
  client.onClose = () => roomManager.removeClient(client);

  const addrs = getLanAddresses(PORT);
  client.send({
    type: 'welcome',
    id: client.id,
    port: PORT,
    bindHost: BIND_HOST,
    lanUrls: addrs.map(a => a.url),
    lanEntries: addrs,
    localUrl: 'http://localhost:' + PORT
  });
  client.send(roomManager.getRoomListPayload());
});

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

server.on('error', (err) => {
  console.error('\\n[错误] 服务端启动失败：', err.message);
  if (err.code === 'EADDRINUSE') {
    console.error('端口 ' + PORT + ' 已被占用，可命令行指定其他端口：wuxia-server-win-x64.exe 3601');
  }
  process.exit(1);
});

server.listen(PORT, BIND_HOST, () => {
  const addrs = getLanAddresses(PORT);
  console.log('\\n============================================================');
  console.log('  剑影无双 v7.1 · 独立版 60Hz 局域网双人对弈服务端 (Windows EXE)');
  console.log('============================================================');
  console.log('  资源模式 : ' + (hasExternalPublic ? '外部 public/ 目录覆盖' : ('内置全部前端资源 (' + ASSET_BUFFERS.size + ' 个文件 · 免安装单文件)')));
  console.log('  监听网卡 : ' + BIND_HOST + ':' + PORT);
  console.log('  本机访问 : http://localhost:' + PORT);
  if (addrs.length) {
    for (const a of addrs) {
      console.log('  [' + a.kind + '] ' + a.url + '  (' + a.name + ')');
    }
  } else {
    console.log('  未检测到外部局域网网卡，可在本机浏览器打开上方地址游玩或双开测试。');
  }
  console.log('============================================================');
  console.log('  手机 / 电脑同 Wi-Fi 打开上方任意局域网地址即可实时联机！');
  console.log('  按 Ctrl+C 或关闭本窗口即可停止服务端。');
  console.log('============================================================\\n');
});
`;
fs.writeFileSync(entryFile, entrySrc, 'utf8');

// 3. 用 esbuild 打包成单文件 CJS
const bundledCjs = path.join(BUILD_DIR, 'server-bundle.cjs');
esbuild.buildSync({
  entryPoints: [entryFile],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  minify: false,
  outfile: bundledCjs
});
console.log(`[SEA] Bundled CJS: ${(fs.statSync(bundledCjs).size / 1024).toFixed(1)} KB`);

// 4. 生成 Node SEA blob
const seaConfigPath = path.join(BUILD_DIR, 'sea-config.json');
const seaBlobPath = path.join(BUILD_DIR, 'sea-prep.blob');
fs.writeFileSync(seaConfigPath, JSON.stringify({
  main: bundledCjs,
  output: seaBlobPath,
  disableExperimentalSEAWarning: true,
  useSnapshot: false,
  useCodeCache: false
}, null, 2), 'utf8');

execFileSync(process.execPath, ['--experimental-sea-config', seaConfigPath], { stdio: 'inherit' });
console.log(`[SEA] Generated blob: ${(fs.statSync(seaBlobPath).size / 1024).toFixed(1)} KB`);

// 5. 复制 node.exe、剥离原有数字签名并注入 NODE_SEA_BLOB
fs.copyFileSync(process.execPath, OUT_EXE);
stripPeSignature(OUT_EXE);

execFileSync(process.execPath, [
  postjectBin,
  OUT_EXE,
  'NODE_SEA_BLOB',
  seaBlobPath,
  '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'
], { stdio: 'inherit' });

const finalMB = (fs.statSync(OUT_EXE).size / (1024 * 1024)).toFixed(2);
console.log(`\n[OK] Built standalone Windows Server EXE: ${OUT_EXE} (${finalMB} MB)`);
