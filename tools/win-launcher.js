#!/usr/bin/env node
'use strict';

/**
 * 剑影无双 · Windows 便携启动器 (launcher_v1)
 * - 零外部依赖（仅使用 Node.js 内置模块），随便携 node.exe 一起以 ZIP 分发
 * - 展示本地游戏代码 Git 提交版本 (version.json)
 * - 支持同步前测试云端连通性（直连 / HTTP 代理 / GitHub 镜像加速），对比本地与云端提交
 * - 支持一键从 GitHub 同步更新 public/、server/ 与 server.js（不动 node.exe 与启动器配置）
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const net = require('net');
const tls = require('tls');
const zlib = require('zlib');
const readline = require('readline');
const { spawn } = require('child_process');

const ROOT = __dirname;
const VERSION_FILE = path.join(ROOT, 'version.json');
const CONFIG_FILE = path.join(ROOT, 'launcher-config.json');

const DEFAULT_CONFIG = {
  repo: 'sueenthear/wuxia_lan_pvp',
  branch: 'main',
  port: 3600,
  proxy: '',         // 例如: http://127.0.0.1:7433
  mirrorPrefix: ''   // 例如: https://gh-proxy.com/
};

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      return { ...DEFAULT_CONFIG, ...JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) };
    }
  } catch (_) {}
  return { ...DEFAULT_CONFIG };
}

function saveConfig(cfg) {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf8');
}

function loadVersion() {
  try {
    if (fs.existsSync(VERSION_FILE)) {
      return JSON.parse(fs.readFileSync(VERSION_FILE, 'utf8'));
    }
  } catch (_) {}
  return {
    commit: 'unknown',
    shortCommit: 'unknown',
    date: '',
    message: '未记录版本信息',
    branch: 'main',
    repo: DEFAULT_CONFIG.repo,
    source: 'local'
  };
}

function saveVersion(v) {
  fs.writeFileSync(VERSION_FILE, JSON.stringify(v, null, 2), 'utf8');
}

function buildTargetUrl(rawUrl, cfg, useMirror) {
  const prefix = (useMirror && cfg.mirrorPrefix) ? cfg.mirrorPrefix.trim() : '';
  if (!prefix) return rawUrl;
  return prefix.endsWith('/') ? (prefix + rawUrl) : (prefix + '/' + rawUrl);
}

/**
 * 零依赖 HTTPS/HTTP 请求器（支持 301/302 重定向、超时、以及标准 HTTP CONNECT 代理如 127.0.0.1:7433）
 */
function httpRequest(targetUrl, opts = {}) {
  const {
    method = 'GET',
    proxy = '',
    timeoutMs = 15000,
    maxRedirects = 5,
    onProgress = null
  } = opts;

  return new Promise((resolve, reject) => {
    const u = new URL(targetUrl);
    const isHttps = u.protocol === 'https:';
    const port = u.port ? Number(u.port) : (isHttps ? 443 : 80);
    const headers = {
      'User-Agent': 'Wuxia-Launcher/1.0 (Node.js)',
      'Accept': 'application/vnd.github+json, */*'
    };

    const handleResponse = (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && maxRedirects > 0) {
        res.resume();
        const nextUrl = new URL(res.headers.location, targetUrl).toString();
        httpRequest(nextUrl, { ...opts, maxRedirects: maxRedirects - 1 }).then(resolve, reject);
        return;
      }
      const chunks = [];
      let received = 0;
      const total = Number(res.headers['content-length'] || 0);
      res.on('data', (chunk) => {
        chunks.push(chunk);
        received += chunk.length;
        if (onProgress) onProgress(received, total);
      });
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks)
        });
      });
      res.on('error', reject);
    };

    if (proxy && proxy.trim()) {
      let pu;
      try {
        pu = new URL(proxy.trim().includes('://') ? proxy.trim() : ('http://' + proxy.trim()));
      } catch (e) {
        reject(new Error('代理地址格式无效: ' + proxy));
        return;
      }
      const proxyPort = pu.port ? Number(pu.port) : 80;
      if (isHttps) {
        const sock = net.connect(proxyPort, pu.hostname);
        sock.setTimeout(timeoutMs, () => {
          sock.destroy(new Error('代理连接超时'));
        });
        sock.on('error', reject);
        sock.on('connect', () => {
          sock.write(`CONNECT ${u.hostname}:${port} HTTP/1.1\r\nHost: ${u.hostname}:${port}\r\n\r\n`);
          let head = '';
          const onData = (buf) => {
            head += buf.toString('latin1');
            const idx = head.indexOf('\r\n\r\n');
            if (idx === -1) return;
            sock.removeListener('data', onData);
            const statusLine = head.slice(0, head.indexOf('\r\n'));
            if (!statusLine.includes(' 200')) {
              sock.destroy();
              reject(new Error('代理隧道建立失败: ' + statusLine));
              return;
            }
            const tlsSock = tls.connect({ socket: sock, servername: u.hostname });
            tlsSock.on('error', reject);
            const req = https.request({
              hostname: u.hostname,
              port,
              path: u.pathname + u.search,
              method,
              headers,
              createConnection: () => tlsSock
            }, handleResponse);
            req.setTimeout(timeoutMs, () => req.destroy(new Error('请求超时')));
            req.on('error', reject);
            req.end();
          };
          sock.on('data', onData);
        });
      } else {
        const req = http.request({
          hostname: pu.hostname,
          port: proxyPort,
          path: targetUrl,
          method,
          headers: { ...headers, Host: u.host }
        }, handleResponse);
        req.setTimeout(timeoutMs, () => req.destroy(new Error('请求超时')));
        req.on('error', reject);
        req.end();
      }
      return;
    }

    const mod = isHttps ? https : http;
    const req = mod.request({
      hostname: u.hostname,
      port,
      path: u.pathname + u.search,
      method,
      headers
    }, handleResponse);
    req.setTimeout(timeoutMs, () => req.destroy(new Error('请求超时')));
    req.on('error', reject);
    req.end();
  });
}

/**
 * 零依赖纯 JS ZIP 解压器（解析 Central Directory，支持 Stored=0 与 Deflate=8，严格防 Zip Slip）
 */
function extractZipEntries(zipBuf) {
  // 查找 End of Central Directory (0x06054b50)
  let eocdOff = -1;
  const minOff = Math.max(0, zipBuf.length - 65557);
  for (let i = zipBuf.length - 22; i >= minOff; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOff = i;
      break;
    }
  }
  if (eocdOff < 0) throw new Error('无效的 ZIP 压缩包（未找到 EOCD）');

  const totalEntries = zipBuf.readUInt16LE(eocdOff + 10);
  const cdOffset = zipBuf.readUInt32LE(eocdOff + 16);
  const entries = [];
  let pos = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (zipBuf.readUInt32LE(pos) !== 0x02014b50) throw new Error('ZIP Central Directory 损坏');
    const method = zipBuf.readUInt16LE(pos + 10);
    const compSize = zipBuf.readUInt32LE(pos + 20);
    const nameLen = zipBuf.readUInt16LE(pos + 28);
    const extraLen = zipBuf.readUInt16LE(pos + 30);
    const commentLen = zipBuf.readUInt16LE(pos + 32);
    const localOff = zipBuf.readUInt32LE(pos + 42);
    const name = zipBuf.toString('utf8', pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) continue;
    if (zipBuf.readUInt32LE(localOff) !== 0x04034b50) throw new Error('ZIP Local Header 损坏');
    const lNameLen = zipBuf.readUInt16LE(localOff + 26);
    const lExtraLen = zipBuf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const raw = zipBuf.subarray(dataStart, dataStart + compSize);

    let data;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) data = zlib.inflateRawSync(raw);
    else throw new Error('不支持的 ZIP 压缩算法: ' + method);

    entries.push({ name, data });
  }
  return entries;
}

function parseAtomLatestCommit(xml) {
  const entryMatch = xml.match(/<entry>([\s\S]*?)<\/entry>/i);
  if (!entryMatch) return null;
  const block = entryMatch[1];
  const shaMatch = block.match(/Commit\/([0-9a-f]{7,40})/i);
  if (!shaMatch) return null;
  const sha = shaMatch[1];
  const updMatch = block.match(/<updated>([^<]+)<\/updated>/i);
  const titleMatch = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = (titleMatch ? titleMatch[1] : '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .trim();
  return {
    commit: sha,
    shortCommit: sha.slice(0, 7),
    date: updMatch ? updMatch[1].trim() : '',
    message: title
  };
}

async function testCloudConnectivity(cfg) {
  const atomRaw = `https://github.com/${cfg.repo}/commits/${encodeURIComponent(cfg.branch)}.atom`;
  const atomUrl = buildTargetUrl(atomRaw, cfg, true);
  const apiRaw = `https://api.github.com/repos/${cfg.repo}/commits/${encodeURIComponent(cfg.branch)}`;
  const zipRaw = `https://codeload.github.com/${cfg.repo}/zip/refs/heads/${encodeURIComponent(cfg.branch)}`;
  const zipUrl = buildTargetUrl(zipRaw, cfg, true);
  const result = {
    ok: false,
    apiOk: false,
    zipOk: false,
    apiMs: 0,
    zipMs: 0,
    remoteCommit: null,
    error: ''
  };

  // 1. 优先读取无 API 限流且支持镜像前缀的 commits/<branch>.atom，失败再回退 api.github.com
  const t0 = Date.now();
  try {
    const r = await httpRequest(atomUrl, { method: 'GET', proxy: cfg.proxy, timeoutMs: 12000 });
    result.apiMs = Date.now() - t0;
    if (r.statusCode === 200) {
      const parsed = parseAtomLatestCommit(r.body.toString('utf8'));
      if (parsed && parsed.commit) {
        result.apiOk = true;
        result.remoteCommit = parsed;
      }
    }
  } catch (e) {
    result.apiMs = Date.now() - t0;
    result.error = `版本查询通道不可达：${e.message}`;
  }

  if (!result.apiOk) {
    const tApi = Date.now();
    try {
      const r = await httpRequest(apiRaw, { method: 'GET', proxy: cfg.proxy, timeoutMs: 10000 });
      result.apiMs = Date.now() - tApi;
      if (r.statusCode === 200) {
        const j = JSON.parse(r.body.toString('utf8'));
        const sha = j.sha || '';
        result.apiOk = !!sha;
        result.remoteCommit = {
          commit: sha,
          shortCommit: sha.slice(0, 7),
          date: (j.commit && j.commit.committer && j.commit.committer.date) || '',
          message: ((j.commit && j.commit.message) || '').split('\n')[0]
        };
      } else if (!result.error) {
        result.error = `GitHub API 返回 HTTP ${r.statusCode}`;
      }
    } catch (e) {
      if (!result.error) result.error = `GitHub API 不可达：${e.message}`;
    }
  }

  const t1 = Date.now();
  try {
    const r = await httpRequest(zipUrl, { method: 'HEAD', proxy: cfg.proxy, timeoutMs: 12000 });
    result.zipMs = Date.now() - t1;
    // 部分镜像不支持 HEAD（返回 405），也视为通道可达
    result.zipOk = (r.statusCode >= 200 && r.statusCode < 400) || r.statusCode === 405;
    if (!result.zipOk && !result.error) {
      result.error = `代码包下载通道返回 HTTP ${r.statusCode}`;
    }
  } catch (e) {
    result.zipMs = Date.now() - t1;
    if (!result.error) result.error = `代码包下载通道不可达：${e.message}`;
  }

  result.ok = result.zipOk && (result.apiOk || !!cfg.mirrorPrefix);
  if (result.ok) result.error = '';
  return result;
}

async function syncFromCloud(cfg) {
  console.log('\n[1/3] 正在执行同步前云端连通性测试...');
  const conn = await testCloudConnectivity(cfg);
  console.log(`  · GitHub API : ${conn.apiOk ? '连通 (' + conn.apiMs + 'ms)' : '未连通 (' + conn.apiMs + 'ms)'}`);
  console.log(`  · 代码包通道 : ${conn.zipOk ? '连通 (' + conn.zipMs + 'ms)' : '未连通 (' + conn.zipMs + 'ms)'}`);
  if (conn.remoteCommit) {
    console.log(`  · 云端最新   : ${conn.remoteCommit.shortCommit} (${conn.remoteCommit.date}) ${conn.remoteCommit.message}`);
  }
  if (!conn.zipOk) {
    console.log(`\n[中断] 云端连通性测试未通过：${conn.error}`);
    console.log('提示：可在菜单 [4] 中配置本地代理（如 http://127.0.0.1:7433）或 GitHub 加速镜像前缀后重试。');
    return false;
  }

  const localVer = loadVersion();
  if (conn.remoteCommit && conn.remoteCommit.commit && conn.remoteCommit.commit === localVer.commit) {
    console.log(`\n[提示] 本地代码 (${localVer.shortCommit}) 已与云端最新提交一致，仍继续校验覆盖...`);
  }

  const zipRaw = `https://codeload.github.com/${cfg.repo}/zip/refs/heads/${encodeURIComponent(cfg.branch)}`;
  const zipUrl = buildTargetUrl(zipRaw, cfg, true);
  console.log(`\n[2/3] 正在从云端拉取最新代码压缩包...`);
  const resp = await httpRequest(zipUrl, {
    method: 'GET',
    proxy: cfg.proxy,
    timeoutMs: 45000,
    onProgress: (rec) => {
      process.stdout.write(`\r  已下载 ${(rec / 1024).toFixed(1)} KB...`);
    }
  });
  process.stdout.write('\n');
  if (resp.statusCode !== 200) {
    throw new Error(`下载失败：HTTP ${resp.statusCode}`);
  }

  console.log('[3/3] 正在解压并安全同步 server.js / server/ / public/ ...');
  const entries = extractZipEntries(resp.body);
  let updated = 0;

  for (const e of entries) {
    const slash = e.name.indexOf('/');
    if (slash < 0) continue;
    const rel = e.name.slice(slash + 1);
    if (!rel || rel.includes('..')) continue;
    const allow = (rel === 'server.js' || rel.startsWith('server/') || rel.startsWith('public/'));
    if (!allow) continue;

    const dst = path.resolve(ROOT, rel);
    if (!dst.startsWith(path.resolve(ROOT) + path.sep)) continue;
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, e.data);
    updated++;
  }

  if (updated < 10) {
    throw new Error(`解压文件数异常（仅 ${updated} 个），已中止版本标记更新`);
  }

  const newVer = {
    commit: conn.remoteCommit ? conn.remoteCommit.commit : ('sync-' + Date.now()),
    shortCommit: conn.remoteCommit ? conn.remoteCommit.shortCommit : 'synced',
    date: conn.remoteCommit ? conn.remoteCommit.date : new Date().toISOString(),
    message: conn.remoteCommit ? conn.remoteCommit.message : '已从云端主分支同步',
    branch: cfg.branch,
    repo: cfg.repo,
    syncedAt: new Date().toISOString(),
    source: 'cloud-sync'
  };
  saveVersion(newVer);
  console.log(`\n[成功] 已同步 ${updated} 个核心游戏文件！当前本地版本：${newVer.shortCommit} - ${newVer.message}`);
  return true;
}

function printBanner(cfg, ver) {
  console.log('\n==============================================================');
  console.log('  剑影无双 · Windows 便携启动器 (launcher_v2)');
  console.log('==============================================================');
  console.log(`  本地代码版本 : ${ver.shortCommit}  ${ver.date ? '(' + ver.date.slice(0, 19).replace('T', ' ') + ')' : ''}`);
  console.log(`  提交说明     : ${ver.message || '-'}`);
  console.log(`  远端仓库     : ${cfg.repo} (${cfg.branch})`);
  console.log(`  代理 / 镜像  : ${cfg.proxy || '直连'}  |  镜像: ${cfg.mirrorPrefix || '无'}`);
  console.log('==============================================================');
}

function launchServer(port, openBrowser) {
  console.log(`\n正在启动 60Hz 权威局域网服务端（端口 ${port}）... 按 Ctrl+C 停止并返回。\n`);
  const child = spawn(process.execPath, [path.join(ROOT, 'server.js'), String(port)], {
    cwd: ROOT,
    stdio: 'inherit'
  });
  if (openBrowser) {
    setTimeout(() => {
      try {
        spawn('cmd.exe', ['/c', 'start', '', `http://localhost:${port}`], { detached: true, stdio: 'ignore' }).unref();
      } catch (_) {}
    }, 900);
  }
  return new Promise((resolve) => {
    child.on('exit', () => resolve());
  });
}

async function runCli() {
  const cfg = loadConfig();
  const args = process.argv.slice(2);

  // 非交互命令行模式（方便脚本化与自动化验证）
  if (args.includes('--version')) {
    console.log(JSON.stringify(loadVersion(), null, 2));
    return;
  }
  if (args.includes('--test')) {
    const pIdx = args.indexOf('--proxy');
    if (pIdx >= 0 && args[pIdx + 1]) cfg.proxy = args[pIdx + 1];
    const mIdx = args.indexOf('--mirror');
    if (mIdx >= 0 && args[mIdx + 1]) cfg.mirrorPrefix = args[mIdx + 1];
    const r = await testCloudConnectivity(cfg);
    console.log(JSON.stringify({ local: loadVersion(), cloud: r }, null, 2));
    process.exit(r.zipOk ? 0 : 1);
  }
  if (args.includes('--sync')) {
    const pIdx = args.indexOf('--proxy');
    if (pIdx >= 0 && args[pIdx + 1]) cfg.proxy = args[pIdx + 1];
    const mIdx = args.indexOf('--mirror');
    if (mIdx >= 0 && args[mIdx + 1]) cfg.mirrorPrefix = args[mIdx + 1];
    const ok = await syncFromCloud(cfg);
    process.exit(ok ? 0 : 1);
  }
  if (args.includes('--serve')) {
    const idx = args.indexOf('--serve');
    const port = Number(args[idx + 1] || cfg.port || 3600);
    await launchServer(port, false);
    return;
  }

  // 交互式菜单模式
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise((res) => rl.question(q, res));

  while (true) {
    const curCfg = loadConfig();
    const curVer = loadVersion();
    printBanner(curCfg, curVer);
    console.log('  [1] 启动 60Hz 局域网服务端 (端口 ' + curCfg.port + ')');
    console.log('  [2] 启动服务端并打开浏览器游玩');
    console.log('  [3] 测试云端连通性（查看云端最新提交对比）');
    console.log('  [4] 从云端同步最新游戏代码（自动先测连通性）');
    console.log('  [5] 设置代理 / 镜像地址 / 监听端口');
    console.log('  [0] 退出启动器\n');

    const ans = (await ask('请选择操作 [1-5 / 0]（默认 1）：')).trim() || '1';
    if (ans === '0') {
      rl.close();
      return;
    } else if (ans === '1' || ans === '2') {
      rl.pause();
      await launchServer(curCfg.port, ans === '2');
      rl.resume();
    } else if (ans === '3') {
      console.log('\n正在测试云端连通性...');
      const r = await testCloudConnectivity(curCfg);
      console.log(`  · GitHub API : ${r.apiOk ? '✓ 连通 (' + r.apiMs + 'ms)' : '✕ 不可达 (' + r.apiMs + 'ms)'}`);
      console.log(`  · 代码包通道 : ${r.zipOk ? '✓ 连通 (' + r.zipMs + 'ms)' : '✕ 不可达 (' + r.zipMs + 'ms)'}`);
      if (r.remoteCommit) {
        const same = (r.remoteCommit.commit === curVer.commit);
        console.log(`  · 本地版本   : ${curVer.shortCommit} (${curVer.message})`);
        console.log(`  · 云端最新   : ${r.remoteCommit.shortCommit} (${r.remoteCommit.message})`);
        console.log(`  · 对比结果   : ${same ? '✓ 本地已是最新版本！' : '★ 发现新版本，可按 [4] 一键同步！'}`);
      } else if (r.error) {
        console.log(`  · 失败原因   : ${r.error}`);
      }
      await ask('\n按回车键返回菜单...');
    } else if (ans === '4') {
      try {
        await syncFromCloud(curCfg);
      } catch (e) {
        console.error('\n[同步失败]', e.message);
      }
      await ask('\n按回车键返回菜单...');
    } else if (ans === '5') {
      const np = (await ask(`监听端口 (当前 ${curCfg.port}，回车保持): `)).trim();
      if (np && Number(np) >= 1024 && Number(np) <= 65535) curCfg.port = Number(np);
      const px = (await ask(`HTTP 代理地址 (如 http://127.0.0.1:7433，输入 none 清空，当前 "${curCfg.proxy || '无'}"): `)).trim();
      if (px.toLowerCase() === 'none') curCfg.proxy = '';
      else if (px) curCfg.proxy = px;
      const mp = (await ask(`GitHub 加速镜像前缀 (如 https://gh-proxy.com/，输入 none 清空，当前 "${curCfg.mirrorPrefix || '无'}"): `)).trim();
      if (mp.toLowerCase() === 'none') curCfg.mirrorPrefix = '';
      else if (mp) curCfg.mirrorPrefix = mp;
      saveConfig(curCfg);
      console.log('已保存配置！');
      await ask('\n按回车键返回菜单...');
    }
  }
}

runCli().catch((err) => {
  console.error('[启动器异常]', err);
  process.exit(1);
});
