'use strict';

/**
 * HTTP 静态资源服务（含 /api/info 局域网网卡查询）与 WebSocket HTTP Upgrade 握手
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { WS_GUID, WSClient } = require('./ws-client');
const { getLanAddresses } = require('./lan-discovery');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function parseDeviceFromUA(ua) {
  const s = String(ua || '');
  if (!s) return '未知设备';
  const isWuxiaApp = s.includes('WuxiaLauncher');
  let os = '未知系统';
  let model = '';
  if (/Android/i.test(s)) {
    os = 'Android';
    const m = s.match(/Android[^;]*;\s*([^;)]+?)(?:\s+Build\/|[;)])/i);
    if (m && m[1] && !/^wv$|^K$/i.test(m[1].trim())) model = m[1].trim();
  }
  if (!model && isWuxiaApp) {
    const wm = s.match(/WuxiaLauncher\/[^\s]+\s*\(([^)]+)\)/i);
    if (wm && wm[1]) model = wm[1].trim();
  }
  if (os === '未知系统') {
    if (/iPhone/i.test(s)) os = 'iPhone';
    else if (/iPad/i.test(s)) os = 'iPad';
    else if (/Windows NT/i.test(s)) os = 'Windows';
    else if (/Mac OS X/i.test(s)) os = 'macOS';
    else if (/Linux/i.test(s)) os = 'Linux';
  }
  let browser = '浏览器';
  if (isWuxiaApp) browser = '内置浏览器';
  else if (/; wv\)/i.test(s)) browser = 'WebView';
  else if (/EdgA?\/|Edge\//i.test(s)) browser = 'Edge';
  else if (/MicroMessenger/i.test(s)) browser = '微信';
  else if (/MQQBrowser|QQ\//i.test(s)) browser = 'QQ浏览器';
  else if (/Firefox\//i.test(s)) browser = 'Firefox';
  else if (/Chrome\//i.test(s)) browser = 'Chrome';
  else if (/Safari\//i.test(s)) browser = 'Safari';
  return model ? `${os} (${model}) · ${browser}` : `${os} · ${browser}`;
}

function isLoopbackAddr(addr) {
  const ip = String(addr || '').replace(/^::ffff:/, '');
  return ip === '127.0.0.1' || ip === '::1' || ip === 'localhost';
}

function createWuxiaServer({ port, bindHost, publicDir, roomManager }) {
  const resolvedPublicDir = path.resolve(publicDir);
  const publicPrefix = resolvedPublicDir + path.sep;

  const server = http.createServer((req, res) => {
    const cleanUrl = (req.url || '/').split('?')[0];

    if (cleanUrl === '/api/version') {
      const vf = path.resolve(resolvedPublicDir, '..', 'version.json');
      let vObj = { commit: 'local-dev', shortCommit: 'local', message: '源码直跑模式' };
      try {
        if (fs.existsSync(vf)) vObj = JSON.parse(fs.readFileSync(vf, 'utf8'));
      } catch (_) {}
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(vObj));
      return;
    }

    if (cleanUrl === '/api/clients') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      const clients = roomManager.getClientSummaries();
      res.end(JSON.stringify({
        count: clients.length,
        rooms: roomManager.getRoomSummaries(),
        clients
      }));
      return;
    }

    if (cleanUrl === '/api/clients/kick' && req.method === 'POST') {
      if (!isLoopbackAddr(req.socket && req.socket.remoteAddress)) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: '仅允许本机管理端执行踢出操作' }));
        return;
      }
      const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
      let bodyStr = '';
      req.on('data', (c) => { if (bodyStr.length < 4096) bodyStr += c.toString('utf8'); });
      req.on('end', () => {
        let id = Number(urlObj.searchParams.get('id') || 0);
        let reason = '你已被服务端管理员请出服务器';
        if (bodyStr.trim()) {
          try {
            const j = JSON.parse(bodyStr);
            if (!id && j.id) id = Number(j.id);
            if (j.reason) reason = String(j.reason);
          } catch (_) {}
        }
        const ok = id > 0 ? roomManager.kickClient(id, reason) : false;
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok, id }));
      });
      return;
    }

    if (cleanUrl === '/api/info') {
      const addrs = getLanAddresses(port);
      const urls = addrs.map(a => a.url);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({
        port,
        bindHost,
        lanUrls: urls,
        lanEntries: addrs,
        localUrl: `http://localhost:${port}`,
        rooms: roomManager.getRoomSummaries()
      }));
      return;
    }

    const relPath = cleanUrl === '/'
      ? 'index.html'
      : path.normalize(cleanUrl).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '');
    const filePath = path.resolve(resolvedPublicDir, relPath);

    if (filePath !== resolvedPublicDir && !filePath.startsWith(publicPrefix)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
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
    if (!key) {
      socket.destroy();
      return;
    }
    const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );

    const rawIp = (socket.remoteAddress || '').replace(/^::ffff:/, '');
    const ua = req.headers['user-agent'] || '';
    const client = new WSClient(socket, roomManager.nextClientId(), {
      ip: rawIp,
      userAgent: ua,
      device: parseDeviceFromUA(ua)
    });
    roomManager.addClient(client);
    client.onMessage = (msg) => roomManager.handleClientMessage(client, msg);
    client.onClose = () => roomManager.removeClient(client);

    const addrs = getLanAddresses(port);
    client.send({
      type: 'welcome',
      id: client.id,
      port,
      bindHost,
      lanUrls: addrs.map(a => a.url),
      lanEntries: addrs,
      localUrl: `http://localhost:${port}`
    });
    client.send(roomManager.getRoomListPayload());
  });

  return server;
}

module.exports = { createWuxiaServer };
