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

    const client = new WSClient(socket, roomManager.nextClientId());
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
