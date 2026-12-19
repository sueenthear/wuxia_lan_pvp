package com.wuxia.lanpvp;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * 剑影无双 launcher_v1 · 本地版本管理、同步前云端连通性测试与一键云端热同步（纯 Java，Android API 24+ 与桌面 JVM 通用）
 * - 支持覆盖更新 public/** 全量前端与 server-engine.js (60Hz Rhino 后端引擎)
 * - 支持 GitHub 直连与自定义加速镜像前缀（如 https://gh-proxy.com/）
 * - 原子切换目录，下载/解压中断绝不破坏本地已有文件
 */
public final class CloudSyncManager {

    public static final String DEFAULT_REPO = "sueenthear/wuxia_lan_pvp";
    public static final String DEFAULT_BRANCH = "main";

    public static final class VersionInfo {
        public String commit = "unknown";
        public String shortCommit = "unknown";
        public String date = "";
        public String message = "内置版本";
        public String branch = DEFAULT_BRANCH;
        public String repo = DEFAULT_REPO;
        public String source = "builtin"; // "builtin" | "cloud-sync"
        public String syncedAt = "";

        public String toJson() {
            return "{"
                + "\"commit\":\"" + LanAddressUtil.escapeJson(commit) + "\","
                + "\"shortCommit\":\"" + LanAddressUtil.escapeJson(shortCommit) + "\","
                + "\"date\":\"" + LanAddressUtil.escapeJson(date) + "\","
                + "\"message\":\"" + LanAddressUtil.escapeJson(message) + "\","
                + "\"branch\":\"" + LanAddressUtil.escapeJson(branch) + "\","
                + "\"repo\":\"" + LanAddressUtil.escapeJson(repo) + "\","
                + "\"source\":\"" + LanAddressUtil.escapeJson(source) + "\","
                + "\"syncedAt\":\"" + LanAddressUtil.escapeJson(syncedAt) + "\""
                + "}";
        }
    }

    public static final class ConnectivityResult {
        public boolean ok;
        public boolean apiOk;
        public boolean zipOk;
        public long apiMs;
        public long zipMs;
        public VersionInfo remoteVersion;
        public String error = "";
    }

    public interface ProgressCallback {
        void onProgress(String stageText);
    }

    private CloudSyncManager() {}

    /**
     * 创建分层资源读取器：优先读取云端同步目录 (syncDir)，缺失时回退至 APK 内置 assets
     */
    public static AssetProvider createLayeredAssets(final File syncDir, final AssetProvider builtin) {
        return new AssetProvider() {
            @Override
            public byte[] readAsset(String assetPath) throws IOException {
                if (syncDir != null && assetPath != null && !assetPath.contains("..")) {
                    File override = new File(syncDir, assetPath);
                    if (override.isFile()) {
                        return readFileBytes(override);
                    }
                }
                return builtin.readAsset(assetPath);
            }
        };
    }

    public static boolean hasSyncedOverlay(File syncDir) {
        return syncDir != null && new File(syncDir, "version.json").isFile()
            && new File(syncDir, "public/index.html").isFile();
    }

    public static VersionInfo readLocalVersion(File syncDir, AssetProvider builtin) {
        try {
            if (hasSyncedOverlay(syncDir)) {
                byte[] b = readFileBytes(new File(syncDir, "version.json"));
                VersionInfo v = parseVersionJson(new String(b, StandardCharsets.UTF_8));
                if (v.source == null || v.source.isEmpty()) v.source = "cloud-sync";
                return v;
            }
        } catch (Exception ignored) {
        }
        try {
            byte[] b = builtin.readAsset("version.json");
            if (b != null) {
                VersionInfo v = parseVersionJson(new String(b, StandardCharsets.UTF_8));
                v.source = "builtin";
                return v;
            }
        } catch (Exception ignored) {
        }
        return new VersionInfo();
    }

    public static boolean resetToBuiltin(File syncDir) {
        if (syncDir == null || !syncDir.exists()) return true;
        return deleteRecursive(syncDir);
    }

    public static String applyMirror(String rawUrl, String mirrorPrefix) {
        String m = mirrorPrefix != null ? mirrorPrefix.trim() : "";
        if (m.isEmpty()) return rawUrl;
        return m.endsWith("/") ? (m + rawUrl) : (m + "/" + rawUrl);
    }

    public static String buildZipUrl(String repo, String branch, String mirrorPrefix) {
        return applyMirror("https://codeload.github.com/" + repo + "/zip/refs/heads/" + branch, mirrorPrefix);
    }

    /**
     * 同步前云端连通性测试：优先探测无 API 限流且支持镜像的 commits/<branch>.atom，失败回退 GitHub API，并验证代码包下载通道
     */
    public static ConnectivityResult testConnectivity(String repo, String branch, String mirrorPrefix) {
        ConnectivityResult res = new ConnectivityResult();
        String r = (repo == null || repo.trim().isEmpty()) ? DEFAULT_REPO : repo.trim();
        String b = (branch == null || branch.trim().isEmpty()) ? DEFAULT_BRANCH : branch.trim();
        String atomUrl = applyMirror("https://github.com/" + r + "/commits/" + b + ".atom", mirrorPrefix);
        String apiUrl = "https://api.github.com/repos/" + r + "/commits/" + b;
        String zipUrl = buildZipUrl(r, b, mirrorPrefix);

        // 1. 优先读取无匿名限流且兼容镜像前缀的 Atom 提交源
        long t0 = System.currentTimeMillis();
        try {
            HttpResp resp = httpGet(atomUrl, "GET", 10000, null);
            res.apiMs = System.currentTimeMillis() - t0;
            if (resp.code == 200) {
                VersionInfo rv = parseAtomFeed(new String(resp.body, StandardCharsets.UTF_8), r, b);
                if (rv != null && !rv.commit.isEmpty()) {
                    res.apiOk = true;
                    res.remoteVersion = rv;
                }
            }
        } catch (Exception e) {
            res.apiMs = System.currentTimeMillis() - t0;
            res.error = "版本通道不可达：" + friendlyErr(e);
        }

        // 1b. 若 Atom 未成功，回退 GitHub Commits API
        if (!res.apiOk) {
            long tApi = System.currentTimeMillis();
            try {
                HttpResp resp = httpGet(apiUrl, "GET", 10000, null);
                res.apiMs = System.currentTimeMillis() - tApi;
                if (resp.code == 200) {
                    VersionInfo rv = parseGithubCommitApi(new String(resp.body, StandardCharsets.UTF_8), r, b);
                    if (rv != null && !rv.commit.isEmpty()) {
                        res.apiOk = true;
                        res.remoteVersion = rv;
                        res.error = "";
                    }
                } else if (res.error.isEmpty()) {
                    res.error = "GitHub API 返回 HTTP " + resp.code;
                }
            } catch (Exception e) {
                if (res.error.isEmpty()) res.error = "GitHub API 不可达：" + friendlyErr(e);
            }
        }

        // 2. 探测代码 ZIP 下载通道（支持镜像前缀）
        long t1 = System.currentTimeMillis();
        try {
            HttpResp resp = httpGet(zipUrl, "HEAD", 10000, null);
            res.zipMs = System.currentTimeMillis() - t1;
            res.zipOk = (resp.code >= 200 && resp.code < 400) || resp.code == 405;
            if (!res.zipOk) {
                res.error = "代码包下载通道返回 HTTP " + resp.code;
            }
        } catch (Exception e) {
            res.zipMs = System.currentTimeMillis() - t1;
            res.error = "代码包通道不可达：" + friendlyErr(e);
        }

        boolean hasMirror = mirrorPrefix != null && !mirrorPrefix.trim().isEmpty();
        res.ok = res.zipOk && (res.apiOk || hasMirror);
        if (res.ok) res.error = "";
        return res;
    }

    /**
     * 从云端下载最新代码 ZIP 并原子热更新至 syncDir（覆盖 public/** 与 server-engine.js）
     */
    public static VersionInfo syncFromCloud(
        File syncDir,
        String repo,
        String branch,
        String mirrorPrefix,
        VersionInfo remoteHint,
        ProgressCallback cb
    ) throws Exception {
        String r = (repo == null || repo.trim().isEmpty()) ? DEFAULT_REPO : repo.trim();
        String b = (branch == null || branch.trim().isEmpty()) ? DEFAULT_BRANCH : branch.trim();
        String zipUrl = buildZipUrl(r, b, mirrorPrefix);

        if (cb != null) cb.onProgress("正在从云端拉取最新代码压缩包...");
        HttpResp resp = httpGet(zipUrl, "GET", 45000, cb);
        if (resp.code != 200) {
            throw new IOException("下载代码包失败：HTTP " + resp.code);
        }

        if (cb != null) cb.onProgress("下载完成 (" + (resp.body.length / 1024) + " KB)，正在解压校验...");
        File staging = new File(syncDir.getParentFile(), syncDir.getName() + "_staging");
        deleteRecursive(staging);
        if (!staging.mkdirs()) {
            throw new IOException("无法创建临时更新目录");
        }

        String stagingCanon = staging.getCanonicalPath() + File.separator;
        int extracted = 0;
        boolean hasIndex = false;
        boolean hasEngine = false;

        ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(resp.body));
        try {
            ZipEntry entry;
            byte[] buf = new byte[8192];
            while ((entry = zis.getNextEntry()) != null) {
                if (entry.isDirectory()) {
                    zis.closeEntry();
                    continue;
                }
                String fullName = entry.getName().replace('\\', '/');
                int slash = fullName.indexOf('/');
                if (slash < 0) {
                    zis.closeEntry();
                    continue;
                }
                String rel = fullName.substring(slash + 1);
                if (rel.isEmpty() || rel.contains("..")) {
                    zis.closeEntry();
                    continue;
                }

                String targetRel = null;
                if (rel.startsWith("public/")) {
                    targetRel = rel;
                    if ("public/index.html".equals(rel)) hasIndex = true;
                } else if ("android/prebuilt/server-engine-es5.js".equals(rel)) {
                    targetRel = "server-engine.js";
                    hasEngine = true;
                }

                if (targetRel != null) {
                    File outFile = new File(staging, targetRel);
                    if (!outFile.getCanonicalPath().startsWith(stagingCanon)) {
                        zis.closeEntry();
                        continue;
                    }
                    File parent = outFile.getParentFile();
                    if (parent != null && !parent.exists()) parent.mkdirs();
                    FileOutputStream fos = new FileOutputStream(outFile);
                    try {
                        int n;
                        while ((n = zis.read(buf)) != -1) {
                            fos.write(buf, 0, n);
                        }
                    } finally {
                        fos.close();
                    }
                    extracted++;
                }
                zis.closeEntry();
            }
        } finally {
            zis.close();
        }

        if (!hasIndex || extracted < 10) {
            deleteRecursive(staging);
            throw new IOException("代码包校验失败（有效文件仅 " + extracted + " 个），已保留原本地版本");
        }

        VersionInfo newVer = new VersionInfo();
        newVer.repo = r;
        newVer.branch = b;
        newVer.source = "cloud-sync";
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
        newVer.syncedAt = sdf.format(new Date());
        if (remoteHint != null && remoteHint.commit != null && !remoteHint.commit.isEmpty()) {
            newVer.commit = remoteHint.commit;
            newVer.shortCommit = remoteHint.shortCommit;
            newVer.date = remoteHint.date;
            newVer.message = remoteHint.message;
        } else {
            newVer.commit = "synced-" + (System.currentTimeMillis() / 1000);
            newVer.shortCommit = "cloud";
            newVer.date = newVer.syncedAt;
            newVer.message = "已通过镜像同步最新 " + b + " 分支" + (hasEngine ? "（含引擎）" : "");
        }

        File verFile = new File(staging, "version.json");
        FileOutputStream vfos = new FileOutputStream(verFile);
        try {
            vfos.write(newVer.toJson().getBytes(StandardCharsets.UTF_8));
        } finally {
            vfos.close();
        }

        // 原子替换本地云同步目录
        deleteRecursive(syncDir);
        if (!staging.renameTo(syncDir)) {
            copyDirRecursive(staging, syncDir);
            deleteRecursive(staging);
        }

        if (cb != null) cb.onProgress("同步成功！共更新 " + extracted + " 个文件（" + newVer.shortCommit + "）");
        return newVer;
    }

    private static final class HttpResp {
        final int code;
        final byte[] body;
        HttpResp(int code, byte[] body) { this.code = code; this.body = body; }
    }

    private static HttpResp httpGet(String urlStr, String method, int timeoutMs, ProgressCallback cb) throws IOException {
        String current = urlStr;
        for (int redirect = 0; redirect < 5; redirect++) {
            HttpURLConnection conn = (HttpURLConnection) new URL(current).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod(method);
            conn.setConnectTimeout(timeoutMs);
            conn.setReadTimeout(timeoutMs);
            conn.setRequestProperty("User-Agent", "Wuxia-Launcher-Android/1.0");
            conn.setRequestProperty("Accept", "application/vnd.github+json, */*");

            try {
                int code = conn.getResponseCode();
                if (code >= 300 && code < 400) {
                    String loc = conn.getHeaderField("Location");
                    if (loc != null && !loc.isEmpty()) {
                        current = new URL(new URL(current), loc).toString();
                        continue;
                    }
                }
                if ("HEAD".equals(method)) {
                    return new HttpResp(code, new byte[0]);
                }
                InputStream is = (code >= 200 && code < 400) ? conn.getInputStream() : conn.getErrorStream();
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                if (is != null) {
                    byte[] buf = new byte[8192];
                    int n;
                    int total = 0;
                    long lastUi = 0L;
                    while ((n = is.read(buf)) != -1) {
                        bos.write(buf, 0, n);
                        total += n;
                        if (cb != null) {
                            long now = System.currentTimeMillis();
                            if (now - lastUi > 180) {
                                lastUi = now;
                                cb.onProgress("正在下载云端代码包... " + (total / 1024) + " KB");
                            }
                        }
                    }
                    is.close();
                }
                return new HttpResp(code, bos.toByteArray());
            } finally {
                conn.disconnect();
            }
        }
        throw new IOException("重定向次数过多");
    }

    public static VersionInfo parseVersionJson(String json) {
        VersionInfo v = new VersionInfo();
        if (json == null) return v;
        String c = extractJsonString(json, "commit");
        String sc = extractJsonString(json, "shortCommit");
        String dt = extractJsonString(json, "date");
        String msg = extractJsonString(json, "message");
        String br = extractJsonString(json, "branch");
        String rp = extractJsonString(json, "repo");
        String src = extractJsonString(json, "source");
        String sa = extractJsonString(json, "syncedAt");
        if (!c.isEmpty()) v.commit = c;
        if (!sc.isEmpty()) v.shortCommit = sc;
        else if (v.commit.length() >= 7) v.shortCommit = v.commit.substring(0, 7);
        if (!dt.isEmpty()) v.date = dt;
        if (!msg.isEmpty()) v.message = msg;
        if (!br.isEmpty()) v.branch = br;
        if (!rp.isEmpty()) v.repo = rp;
        if (!src.isEmpty()) v.source = src;
        if (!sa.isEmpty()) v.syncedAt = sa;
        return v;
    }

    private static VersionInfo parseAtomFeed(String xml, String repo, String branch) {
        if (xml == null || xml.isEmpty()) return null;
        Matcher em = Pattern.compile("<entry>([\\s\\S]*?)</entry>", Pattern.CASE_INSENSITIVE).matcher(xml);
        if (!em.find()) return null;
        String entry = em.group(1);
        Matcher sm = Pattern.compile("Commit/([0-9a-fA-F]{7,40})").matcher(entry);
        if (!sm.find()) return null;
        String sha = sm.group(1);
        VersionInfo v = new VersionInfo();
        v.commit = sha;
        v.shortCommit = sha.length() >= 7 ? sha.substring(0, 7) : sha;
        v.repo = repo;
        v.branch = branch;
        v.source = "cloud";
        Matcher um = Pattern.compile("<updated>([^<]+)</updated>", Pattern.CASE_INSENSITIVE).matcher(entry);
        if (um.find()) v.date = um.group(1).trim();
        Matcher tm = Pattern.compile("<title[^>]*>([\\s\\S]*?)</title>", Pattern.CASE_INSENSITIVE).matcher(entry);
        if (tm.find()) {
            v.message = tm.group(1)
                .replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
                .replace("&quot;", "\"").replace("&#39;", "'").trim();
        }
        return v;
    }

    private static VersionInfo parseGithubCommitApi(String json, String repo, String branch) {
        String sha = extractJsonString(json, "sha");
        if (sha.isEmpty()) return null;
        VersionInfo v = new VersionInfo();
        v.commit = sha;
        v.shortCommit = sha.length() >= 7 ? sha.substring(0, 7) : sha;
        v.repo = repo;
        v.branch = branch;
        v.source = "cloud";
        v.date = extractJsonString(json, "date");
        String msg = extractJsonString(json, "message");
        int nl = msg.indexOf('\n');
        v.message = nl >= 0 ? msg.substring(0, nl) : msg;
        return v;
    }

    private static String extractJsonString(String json, String key) {
        Pattern p = Pattern.compile("\"" + Pattern.quote(key) + "\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\"");
        Matcher m = p.matcher(json);
        if (!m.find()) return "";
        return unescapeJson(m.group(1));
    }

    private static String unescapeJson(String s) {
        StringBuilder out = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '\\' && i + 1 < s.length()) {
                char n = s.charAt(++i);
                switch (n) {
                    case '"': out.append('"'); break;
                    case '\\': out.append('\\'); break;
                    case '/': out.append('/'); break;
                    case 'n': out.append('\n'); break;
                    case 'r': out.append('\r'); break;
                    case 't': out.append('\t'); break;
                    case 'u':
                        if (i + 4 < s.length()) {
                            try {
                                out.append((char) Integer.parseInt(s.substring(i + 1, i + 5), 16));
                                i += 4;
                            } catch (Exception ignored) {}
                        }
                        break;
                    default: out.append(n);
                }
            } else {
                out.append(c);
            }
        }
        return out.toString();
    }

    private static String friendlyErr(Exception e) {
        String m = e.getMessage();
        return (m != null && !m.isEmpty()) ? m : e.getClass().getSimpleName();
    }

    private static byte[] readFileBytes(File f) throws IOException {
        FileInputStream fis = new FileInputStream(f);
        try {
            ByteArrayOutputStream bos = new ByteArrayOutputStream((int) f.length());
            byte[] buf = new byte[8192];
            int n;
            while ((n = fis.read(buf)) != -1) bos.write(buf, 0, n);
            return bos.toByteArray();
        } finally {
            fis.close();
        }
    }

    private static boolean deleteRecursive(File f) {
        if (f == null || !f.exists()) return true;
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) {
                for (File c : children) deleteRecursive(c);
            }
        }
        return f.delete();
    }

    private static void copyDirRecursive(File src, File dst) throws IOException {
        if (src.isDirectory()) {
            if (!dst.exists()) dst.mkdirs();
            File[] children = src.listFiles();
            if (children != null) {
                for (File c : children) copyDirRecursive(c, new File(dst, c.getName()));
            }
        } else {
            File p = dst.getParentFile();
            if (p != null && !p.exists()) p.mkdirs();
            FileInputStream in = new FileInputStream(src);
            FileOutputStream out = new FileOutputStream(dst);
            try {
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            } finally {
                in.close();
                out.close();
            }
        }
    }
}
