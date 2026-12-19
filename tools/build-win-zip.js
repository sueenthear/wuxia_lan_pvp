#!/usr/bin/env node
'use strict';

/**
 * 剑影无双 · Windows 便携启动器 ZIP 打包脚本 (launcher_v1)
 * 打包产物：dist/wuxia-launcher-win-x64.zip
 * 内含：便携 node.exe + launcher.js + 启动剑影无双.bat + version.json + server.js + server/** + public/**
 * 优势：用户无需安装 Node.js 即可运行，且支持通过启动器一键从 GitHub 拉取增量代码热更新！
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const STAGE_ROOT = path.join(DIST_DIR, '.win-zip-stage');
const PKG_DIR = path.join(STAGE_ROOT, 'wuxia-launcher-win-x64');
const OUT_ZIP = path.join(DIST_DIR, 'wuxia-launcher-win-x64.zip');

function getGitVersionMeta() {
  try {
    const out = execFileSync('git', ['log', '-1', '--format=%H%n%h%n%cI%n%s'], { cwd: ROOT, encoding: 'utf8' }).trim();
    const [commit, shortCommit, date, message] = out.split(/\r?\n/);
    return {
      commit: commit || 'unknown',
      shortCommit: shortCommit || 'unknown',
      date: date || new Date().toISOString(),
      message: message || '',
      branch: 'main',
      repo: 'sueenthear/wuxia_lan_pvp',
      launcherVersion: 'launcher_v1',
      source: 'release-bundle'
    };
  } catch (_) {
    return {
      commit: 'unknown',
      shortCommit: 'unknown',
      date: new Date().toISOString(),
      message: 'local build',
      branch: 'main',
      repo: 'sueenthear/wuxia_lan_pvp',
      launcherVersion: 'launcher_v1',
      source: 'release-bundle'
    };
  }
}

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else if (e.isFile()) fs.copyFileSync(s, d);
  }
}

fs.rmSync(STAGE_ROOT, { recursive: true, force: true });
fs.rmSync(OUT_ZIP, { force: true });
fs.mkdirSync(PKG_DIR, { recursive: true });

// 1. 拷贝便携 node.exe 运行时
fs.copyFileSync(process.execPath, path.join(PKG_DIR, 'node.exe'));

// 2. 拷贝启动器、服务端源码与前端静态资源
fs.copyFileSync(path.join(ROOT, 'tools', 'win-launcher.js'), path.join(PKG_DIR, 'launcher.js'));
fs.copyFileSync(path.join(ROOT, 'server.js'), path.join(PKG_DIR, 'server.js'));
copyDir(path.join(ROOT, 'server'), path.join(PKG_DIR, 'server'));
copyDir(path.join(ROOT, 'public'), path.join(PKG_DIR, 'public'));

// 3. 写入当前真实 Git 提交版本信息
const ver = getGitVersionMeta();
fs.writeFileSync(path.join(PKG_DIR, 'version.json'), JSON.stringify(ver, null, 2), 'utf8');

// 4. 写入一键双击启动批处理（UTF-8）
const batContent = [
  '@echo off',
  'chcp 65001 >nul',
  'title 剑影无双 · 局域网服务端启动器 (launcher_v1)',
  'cd /d "%~dp0"',
  '"%~dp0node.exe" "%~dp0launcher.js" %*',
  'if errorlevel 1 pause',
  ''
].join('\r\n');
fs.writeFileSync(path.join(PKG_DIR, '启动剑影无双.bat'), batContent, 'utf8');

// 5. 使用 PowerShell Compress-Archive 压缩为标准 Windows ZIP
console.log(`[WIN-ZIP] Packing ${PKG_DIR} -> ${OUT_ZIP} (commit ${ver.shortCommit})...`);
execFileSync('powershell.exe', [
  '-NoProfile', '-Command',
  `Compress-Archive -Path "${PKG_DIR}" -DestinationPath "${OUT_ZIP}" -CompressionLevel Optimal -Force`
], { stdio: 'inherit' });

const zipMB = (fs.statSync(OUT_ZIP).size / (1024 * 1024)).toFixed(2);
console.log(`\n[OK] Built portable Windows Launcher ZIP: ${OUT_ZIP} (${zipMB} MB, commit ${ver.shortCommit})`);
