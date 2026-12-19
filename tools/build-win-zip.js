#!/usr/bin/env node
'use strict';

/**
 * 剑影无双 · Windows 便携启动器 ZIP 打包脚本 (launcher_v2)
 * 打包产物：dist/wuxia-launcher-win-x64.zip
 * 内含：
 *  - WuxiaLauncher.exe（C# WinForms 图形控制台：服务启停/网卡二维码/在线用户监控踢出/云端热更新）
 *  - 便携 node.exe + launcher.js + 命令行启动器.bat + 启动剑影无双.bat
 *  - version.json + server.js + server/** + public/**
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const STAGE_ROOT = path.join(DIST_DIR, '.win-zip-stage');
const PKG_DIR = path.join(STAGE_ROOT, 'wuxia-launcher-win-x64');
const OUT_ZIP = path.join(DIST_DIR, 'wuxia-launcher-win-x64.zip');
const UI_SRC_DIR = path.join(ROOT, 'win-launcher-ui');
const CSC_EXE = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';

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
      launcherVersion: 'launcher_v2',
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
      launcherVersion: 'launcher_v2',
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

if (!fs.existsSync(CSC_EXE)) {
  throw new Error('Missing .NET Framework 4.x C# compiler: ' + CSC_EXE);
}

fs.rmSync(STAGE_ROOT, { recursive: true, force: true });
fs.rmSync(OUT_ZIP, { force: true });
fs.mkdirSync(PKG_DIR, { recursive: true });

// 1. 编译 C# WinForms 图形启动器 -> WuxiaLauncher.exe
const uiExe = path.join(PKG_DIR, 'WuxiaLauncher.exe');
console.log('[WIN-ZIP 1/5] Compiling C# WinForms GUI -> WuxiaLauncher.exe...');
execFileSync(CSC_EXE, [
  '/nologo',
  '/target:winexe',
  '/optimize+',
  '/utf8output',
  '/platform:anycpu',
  '/r:System.Windows.Forms.dll',
  '/r:System.Drawing.dll',
  '/r:System.Web.Extensions.dll',
  `/out:${uiExe}`,
  path.join(UI_SRC_DIR, 'Program.cs'),
  path.join(UI_SRC_DIR, 'QrCodeGen.cs')
], { stdio: 'inherit' });
console.log(`  Built WuxiaLauncher.exe (${(fs.statSync(uiExe).size / 1024).toFixed(1)} KB)`);

// 2. 拷贝便携 node.exe 运行时
console.log('[WIN-ZIP 2/5] Copying portable node.exe & game files...');
fs.copyFileSync(process.execPath, path.join(PKG_DIR, 'node.exe'));

// 3. 拷贝启动器、服务端源码与前端静态资源
fs.copyFileSync(path.join(ROOT, 'tools', 'win-launcher.js'), path.join(PKG_DIR, 'launcher.js'));
fs.copyFileSync(path.join(ROOT, 'server.js'), path.join(PKG_DIR, 'server.js'));
copyDir(path.join(ROOT, 'server'), path.join(PKG_DIR, 'server'));
copyDir(path.join(ROOT, 'public'), path.join(PKG_DIR, 'public'));

// 4. 写入当前真实 Git 提交版本信息与快捷启动脚本
const ver = getGitVersionMeta();
fs.writeFileSync(path.join(PKG_DIR, 'version.json'), JSON.stringify(ver, null, 2), 'utf8');

const batGui = [
  '@echo off',
  'cd /d "%~dp0"',
  'start "" "%~dp0WuxiaLauncher.exe"',
  ''
].join('\r\n');
fs.writeFileSync(path.join(PKG_DIR, '启动剑影无双.bat'), batGui, 'utf8');

const batCli = [
  '@echo off',
  'chcp 65001 >nul',
  'title 剑影无双 · 命令行启动器 (launcher_v2)',
  'cd /d "%~dp0"',
  '"%~dp0node.exe" "%~dp0launcher.js" %*',
  'if errorlevel 1 pause',
  ''
].join('\r\n');
fs.writeFileSync(path.join(PKG_DIR, '命令行启动器.bat'), batCli, 'utf8');

// 5. 使用 PowerShell Compress-Archive 压缩为标准 Windows ZIP
console.log(`[WIN-ZIP 5/5] Packing ${PKG_DIR} -> ${OUT_ZIP} (commit ${ver.shortCommit})...`);
execFileSync('powershell.exe', [
  '-NoProfile', '-Command',
  `Compress-Archive -Path "${PKG_DIR}" -DestinationPath "${OUT_ZIP}" -CompressionLevel Optimal -Force`
], { stdio: 'inherit' });

const zipMB = (fs.statSync(OUT_ZIP).size / (1024 * 1024)).toFixed(2);
console.log(`\n[OK] Built portable Windows Launcher ZIP: ${OUT_ZIP} (${zipMB} MB, commit ${ver.shortCommit})`);
