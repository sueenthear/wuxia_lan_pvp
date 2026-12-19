#!/usr/bin/env node
'use strict';

/**
 * 剑影无双 v7.1 · Android 二合一 APK 编译脚本（零 Gradle 网络依赖，直接调用 Android SDK aapt2 + javac + d8 + zipalign + apksigner）
 * - 自动将 server/*.js + combat-config.js 打包并转译为 ES5 引擎供 Rhino 1.7.15.1 在 Android ART 解释模式下 60Hz 运行
 * - 自动内嵌 public/** 全量前端静态文件至 assets/public/
 *
 * 用法：
 *   node tools/build-android-apk.js --tools-dir <含 esbuild/@babel/rhino-1.7.15.1.jar 目录> [--sdk C:\Android\Sdk] [--jdk <JDK17路径>]
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { createRequire } = require('module');

const ROOT = path.resolve(__dirname, '..');
const ANDROID_DIR = path.join(ROOT, 'android');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DIST_DIR = path.join(ROOT, 'dist');
const BUILD_DIR = path.join(DIST_DIR, '.android-build');
const OUT_APK = path.join(DIST_DIR, 'wuxia-launcher-android-v2.apk');
const PREBUILT_ENGINE = path.join(ANDROID_DIR, 'prebuilt', 'server-engine-es5.js');

// 解析参数
const args = process.argv.slice(2);
let toolsDir = ROOT;
let sdkDir = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || 'C:\\Android\\Sdk';
let jdkDir = process.env.JAVA_HOME || 'C:\\Program Files\\Microsoft\\jdk-17.0.12.7-hotspot';
let keystorePath = null;

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--tools-dir' && args[i + 1]) { toolsDir = path.resolve(args[++i]); }
  else if (args[i] === '--sdk' && args[i + 1]) { sdkDir = path.resolve(args[++i]); }
  else if (args[i] === '--jdk' && args[i + 1]) { jdkDir = path.resolve(args[++i]); }
  else if (args[i] === '--keystore' && args[i + 1]) { keystorePath = path.resolve(args[++i]); }
}

const buildToolsDir = path.join(sdkDir, 'build-tools', '34.0.0');
const androidJar = path.join(sdkDir, 'platforms', 'android-34', 'android.jar');
const aapt2 = path.join(buildToolsDir, 'aapt2.exe');
const d8Bat = path.join(buildToolsDir, 'd8.bat');
const zipalign = path.join(buildToolsDir, 'zipalign.exe');
const apksignerBat = path.join(buildToolsDir, 'apksigner.bat');
const javac = path.join(jdkDir, 'bin', 'javac.exe');
const jarExe = path.join(jdkDir, 'bin', 'jar.exe');
const keytool = path.join(jdkDir, 'bin', 'keytool.exe');
const rhinoJar = path.join(toolsDir, 'rhino-1.7.15.1.jar');
const zxingJar = path.join(toolsDir, 'zxing-core-3.5.3.jar');

for (const reqFile of [androidJar, aapt2, d8Bat, zipalign, apksignerBat, javac, jarExe, keytool, rhinoJar, zxingJar]) {
  if (!fs.existsSync(reqFile)) {
    throw new Error('Missing required build tool/file: ' + reqFile);
  }
}

const toolsReq = createRequire(path.join(toolsDir, 'package.json'));
const esbuild = toolsReq('esbuild');
const babel = toolsReq('@babel/core');

const env = {
  ...process.env,
  JAVA_HOME: jdkDir,
  PATH: `${path.join(jdkDir, 'bin')};${process.env.PATH || ''}`
};

function run(bin, argv, opts = {}) {
  const isBat = /\.bat$/i.test(bin);
  if (isBat) {
    return execFileSync('cmd.exe', ['/c', bin, ...argv], { stdio: 'inherit', env, ...opts });
  }
  return execFileSync(bin, argv, { stdio: 'inherit', env, ...opts });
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

function walkFiles(dir, extFilter, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(p, extFilter, out);
    else if (!extFilter || p.endsWith(extFilter)) out.push(p);
  }
  return out;
}

// 清理并初始化构建目录
fs.rmSync(BUILD_DIR, { recursive: true, force: true });
fs.mkdirSync(BUILD_DIR, { recursive: true });
fs.mkdirSync(DIST_DIR, { recursive: true });

const stageAssetsRoot = path.join(BUILD_DIR, 'apk-assets-root');
const assetsDir = path.join(stageAssetsRoot, 'assets');
const resFlatZip = path.join(BUILD_DIR, 'res-compiled.zip');
const genDir = path.join(BUILD_DIR, 'gen');
const classesDir = path.join(BUILD_DIR, 'classes');
const dexDir = path.join(BUILD_DIR, 'dex');
fs.mkdirSync(assetsDir, { recursive: true });
fs.mkdirSync(genDir, { recursive: true });
fs.mkdirSync(classesDir, { recursive: true });
fs.mkdirSync(dexDir, { recursive: true });

// 1. 打包并转译同源 60Hz 服务端引擎 -> assets/server-engine.js (ES5 for Rhino 1.7.15.1)
console.log('[APK 1/6] Bundling & transpiling 60Hz authoritative JS engine for Rhino...');
const engineEntry = path.join(BUILD_DIR, 'engine-entry.js');
fs.writeFileSync(engineEntry, `
'use strict';
const { RoomManager } = require(${JSON.stringify(path.join(ROOT, 'server', 'room-manager.js'))});
globalThis.__WuxiaRoomManager = RoomManager;
`, 'utf8');

const engineEs2015 = path.join(BUILD_DIR, 'engine-es2015.js');
esbuild.buildSync({
  entryPoints: [engineEntry],
  bundle: true,
  format: 'iife',
  target: 'es2015',
  outfile: engineEs2015
});

const es5Res = babel.transformSync(fs.readFileSync(engineEs2015, 'utf8'), {
  presets: [[toolsReq.resolve('@babel/preset-env'), { targets: { ie: '11' } }]],
  compact: true
});
const engineOut = path.join(assetsDir, 'server-engine.js');
fs.writeFileSync(engineOut, es5Res.code, 'utf8');
// 同时同步一份到 android/prebuilt/server-engine-es5.js，供手机端日后从 GitHub 云端热同步 60Hz 后端引擎！
fs.mkdirSync(path.dirname(PREBUILT_ENGINE), { recursive: true });
fs.writeFileSync(PREBUILT_ENGINE, es5Res.code, 'utf8');
console.log(`  server-engine.js: ${(fs.statSync(engineOut).size / 1024).toFixed(1)} KB`);

// 1.5 写入当前真实 Git 提交版本信息 -> assets/version.json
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
      source: 'builtin'
    };
  } catch (_) {
    return {
      commit: 'unknown', shortCommit: 'unknown', date: new Date().toISOString(),
      message: 'local build', branch: 'main', repo: 'sueenthear/wuxia_lan_pvp',
      launcherVersion: 'launcher_v2', source: 'builtin'
    };
  }
}
const verMeta = getGitVersionMeta();
fs.writeFileSync(path.join(assetsDir, 'version.json'), JSON.stringify(verMeta, null, 2), 'utf8');
console.log(`  Embedded version.json: ${verMeta.shortCommit} (${verMeta.message})`);

// 2. 拷贝全量 public/** 前端静态资源 -> assets/public/
console.log('[APK 2/6] Copying public/ frontend assets...');
copyDir(PUBLIC_DIR, path.join(assetsDir, 'public'));
const pubCount = walkFiles(path.join(assetsDir, 'public')).length;
console.log(`  Copied ${pubCount} frontend files into assets/public/.`);

// 3. 编译并链接 Android 资源 (aapt2 compile + link)
console.log('[APK 3/6] Compiling & linking Android resources (aapt2)...');
run(aapt2, ['compile', '--dir', path.join(ANDROID_DIR, 'res'), '-o', resFlatZip]);

const unsignedApk = path.join(BUILD_DIR, 'app-unsigned.apk');
// 注意：Windows 版 aapt2 link -A 会把嵌套子目录写成反斜杠，故仅由 aapt2 链接清单与 res，assets 由 jar 按 POSIX 正斜杠注入
run(aapt2, [
  'link',
  '-I', androidJar,
  '--manifest', path.join(ANDROID_DIR, 'AndroidManifest.xml'),
  '--java', genDir,
  '--min-sdk-version', '24',
  '--target-sdk-version', '34',
  '--version-code', '730',
  '--version-name', 'launcher_v2',
  '-o', unsignedApk,
  resFlatZip
]);

// 4. 编译全部 Java 源码（含生成的 R.java）
console.log('[APK 4/6] Compiling Java sources (javac --release 8)...');
const javaFiles = [
  ...walkFiles(path.join(ANDROID_DIR, 'src'), '.java'),
  ...walkFiles(genDir, '.java')
];
run(javac, [
  '--release', '8',
  '-encoding', 'UTF-8',
  '-cp', `${androidJar};${rhinoJar};${zxingJar}`,
  '-d', classesDir,
  ...javaFiles
]);
console.log(`  Compiled ${javaFiles.length} Java source files.`);

// 5. Dex 编译（先将编译产物打包为 app-classes.jar 避免 Windows cmd 8191 字符命令行上限，再随 rhino + zxing 转为 classes.dex）
console.log('[APK 5/6] Dexing application, Rhino & ZXing (d8 --min-api 24)...');
const appClassesJar = path.join(BUILD_DIR, 'app-classes.jar');
run(jarExe, ['cf', appClassesJar, '-C', classesDir, '.']);
run(d8Bat, [
  '--release',
  '--min-api', '24',
  '--lib', androidJar,
  '--output', dexDir,
  appClassesJar,
  rhinoJar,
  zxingJar
]);

const dexFiles = walkFiles(dexDir, '.dex').map(p => path.basename(p));
console.log(`  Generated DEX files: ${dexFiles.join(', ')}`);

// 将 assets/** 与 classes*.dex 统一按标准 POSIX 正斜杠路径注入 APK，再进行 4-byte zipalign 对齐
run(jarExe, ['uf', unsignedApk, '-C', stageAssetsRoot, 'assets']);
for (const df of dexFiles) {
  run(jarExe, ['uf', unsignedApk, '-C', dexDir, df]);
}
const alignedApk = path.join(BUILD_DIR, 'app-aligned.apk');
run(zipalign, ['-p', '-f', '4', unsignedApk, alignedApk]);

// 6. 使用 RSA 2048 密钥库进行 APK v1 + v2 + v3 正式签名
console.log('[APK 6/6] Signing APK (v1 + v2 + v3)...');
if (!keystorePath) {
  keystorePath = path.join(toolsDir, 'wuxia-release.jks');
}
const ksPass = 'wuxia710release';
const ksAlias = 'wuxia_lan_pvp';
if (!fs.existsSync(keystorePath)) {
  run(keytool, [
    '-genkeypair',
    '-keystore', keystorePath,
    '-storepass', ksPass,
    '-keypass', ksPass,
    '-alias', ksAlias,
    '-keyalg', 'RSA',
    '-keysize', '2048',
    '-validity', '10000',
    '-dname', 'CN=WuxiaLanPvp, OU=Game, O=Wuxia, L=CN, ST=CN, C=CN'
  ]);
}

run(apksignerBat, [
  'sign',
  '--ks', keystorePath,
  '--ks-pass', `pass:${ksPass}`,
  '--key-pass', `pass:${ksPass}`,
  '--ks-key-alias', ksAlias,
  '--v1-signing-enabled', 'true',
  '--v2-signing-enabled', 'true',
  '--v3-signing-enabled', 'true',
  '--out', OUT_APK,
  alignedApk
]);

console.log('\n[VERIFY] Running apksigner verify...');
run(apksignerBat, ['verify', '--verbose', '--print-certs', OUT_APK]);

const apkMB = (fs.statSync(OUT_APK).size / (1024 * 1024)).toFixed(2);
console.log(`\n[OK] Built & signed Android APK: ${OUT_APK} (${apkMB} MB)`);
