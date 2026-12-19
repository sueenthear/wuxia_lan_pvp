package com.wuxia.lanpvp;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * 剑影无双 v7.1 · Android 控制台主页
 * 1) 60Hz 权威局域网服务端启停与局域网 IP 一键复制
 * 2) 安卓后台保活引导：前台通知权限 / 忽略电池优化白名单 / 前台悬浮窗保活
 * 3) 内置横屏全屏 WebView 小型浏览器入口：可指向任意自定义链接 / 本机服务 / 在线单机版
 */
public class MainActivity extends Activity implements WuxiaServerService.ServiceUiListener {

    public static final String PREFS_NAME = "wuxia_android_prefs";
    public static final String KEY_LAST_URL = "last_url";
    public static final String KEY_HISTORY = "url_history";
    public static final String KEY_PORT = "server_port";
    public static final String KEY_MIRROR = "sync_mirror_prefix";
    public static final String DEFAULT_ONLINE_URL = "https://sueenthear.github.io/wuxia_lan_pvp/?mode=solo";

    private static final int REQ_NOTIF_PERM = 7102;
    private final Handler uiHandler = new Handler(Looper.getMainLooper());

    private TextView tvServerStatus;
    private EditText etPort;
    private Button btnToggleServer;
    private LinearLayout lanListContainer;

    private TextView tvNotifState;
    private Button btnNotifPerm;
    private TextView tvBatteryState;
    private Button btnBatteryPerm;
    private TextView tvOverlayState;
    private Button btnOverlayPerm;
    private Button btnOverlayToggle;

    private EditText etUrl;
    private CheckBox cbAutoStart;
    private LinearLayout historyRow;

    private TextView tvLocalVersion;
    private TextView tvCloudStatus;
    private EditText etMirrorPrefix;
    private Button btnTestCloud;
    private Button btnSyncCloud;
    private Button btnResetBuiltin;
    private volatile boolean syncBusy = false;
    private CloudSyncManager.VersionInfo lastRemoteVer = null;
    private String lastTestedMirror = null;
    private boolean lastConnOk = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        buildUi();
        WuxiaServerService.setUiListener(this);
        refreshAllStates();
    }

    @Override
    protected void onResume() {
        super.onResume();
        WuxiaServerService.setUiListener(this);
        // 若用户刚从系统设置授权了悬浮窗，且服务端已在运行，自动亮起悬浮窗保活胶囊
        if (WuxiaServerService.isRunning() && WuxiaServerService.canDrawOverlays(this) && !WuxiaServerService.isOverlayVisible()) {
            Intent i = new Intent(this, WuxiaServerService.class);
            i.setAction(WuxiaServerService.ACTION_SHOW_OVERLAY);
            try { startService(i); } catch (Exception ignored) {}
        }
        refreshAllStates();
    }

    @Override
    protected void onDestroy() {
        WuxiaServerService.setUiListener(null);
        super.onDestroy();
    }

    @Override
    public void onServiceStateChanged() {
        refreshAllStates();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        refreshAllStates();
    }

    private int dp(int v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private SharedPreferences prefs() {
        return getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
    }

    private void buildUi() {
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(Color.parseColor("#070B14"));
        scroll.setFillViewport(true);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(16), dp(18), dp(16), dp(26));
        scroll.addView(root);

        // 顶部水墨标题
        TextView title = new TextView(this);
        title.setText("剑 影 无 双");
        title.setTextColor(Color.parseColor("#FFE69B"));
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 28);
        title.setTypeface(Typeface.SERIF, Typeface.BOLD);
        title.setGravity(Gravity.CENTER_HORIZONTAL);
        root.addView(title);

        TextView sub = new TextView(this);
        sub.setText("launcher_v1 · 安卓 60Hz 服务端 · 云端热同步 · 横屏浏览器");
        sub.setTextColor(Color.parseColor("#8FE8DA"));
        sub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        sub.setGravity(Gravity.CENTER_HORIZONTAL);
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        subLp.topMargin = dp(2);
        subLp.bottomMargin = dp(14);
        sub.setLayoutParams(subLp);
        root.addView(sub);

        // ====================================================================
        // 卡片 1：内置横屏全屏 WebView 小型浏览器（可指向任意指定链接）
        // ====================================================================
        LinearLayout cardBrowser = createCard("内置横屏全屏浏览器 · 指向任意链接");
        root.addView(cardBrowser);

        etUrl = new EditText(this);
        etUrl.setBackgroundResource(R.drawable.bg_input);
        etUrl.setTextColor(Color.parseColor("#F4EFE2"));
        etUrl.setHintTextColor(Color.parseColor("#75899E"));
        etUrl.setHint("输入游戏链接，如 http://192.168.x.x:3600 或 https://...");
        etUrl.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        etUrl.setSingleLine(true);
        etUrl.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        etUrl.setPadding(dp(10), dp(9), dp(10), dp(9));
        int savedPort = prefs().getInt(KEY_PORT, 3600);
        String defaultUrl = prefs().getString(KEY_LAST_URL, "http://127.0.0.1:" + savedPort);
        etUrl.setText(defaultUrl);
        cardBrowser.addView(etUrl);

        // 快捷预设行
        LinearLayout presetRow = new LinearLayout(this);
        presetRow.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams prLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        prLp.topMargin = dp(8);
        presetRow.setLayoutParams(prLp);

        Button btnLocalPreset = makeSmallBtn("本机服务端", R.drawable.bg_btn_jade, "#DCFFF8");
        btnLocalPreset.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                etUrl.setText("http://127.0.0.1:" + getInputPort());
            }
        });
        Button btnOnlinePreset = makeSmallBtn("在线单机版", R.drawable.bg_btn_subtle, "#FFE69B");
        btnOnlinePreset.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                etUrl.setText(DEFAULT_ONLINE_URL);
            }
        });
        Button btnClearUrl = makeSmallBtn("清空", R.drawable.bg_btn_subtle, "#C8D2DE");
        btnClearUrl.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                etUrl.setText("");
                etUrl.requestFocus();
            }
        });
        addWeighted(presetRow, btnLocalPreset, 1f, dp(6));
        addWeighted(presetRow, btnOnlinePreset, 1f, dp(6));
        addWeighted(presetRow, btnClearUrl, 0.55f, 0);
        cardBrowser.addView(presetRow);

        // 最近访问链接历史条
        HorizontalScrollView histScroll = new HorizontalScrollView(this);
        histScroll.setHorizontalScrollBarEnabled(false);
        LinearLayout.LayoutParams hsLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        hsLp.topMargin = dp(8);
        histScroll.setLayoutParams(hsLp);
        historyRow = new LinearLayout(this);
        historyRow.setOrientation(LinearLayout.HORIZONTAL);
        histScroll.addView(historyRow);
        cardBrowser.addView(histScroll);

        cbAutoStart = new CheckBox(this);
        cbAutoStart.setText("访问本机地址 (127.0.0.1) 时自动拉起内置服务端");
        cbAutoStart.setTextColor(Color.parseColor("#BDD6D2"));
        cbAutoStart.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        cbAutoStart.setChecked(true);
        LinearLayout.LayoutParams cbLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        cbLp.topMargin = dp(4);
        cbAutoStart.setLayoutParams(cbLp);
        cardBrowser.addView(cbAutoStart);

        Button btnOpenBrowser = new Button(this);
        btnOpenBrowser.setText("横屏全屏打开（内置 WebView 浏览器）");
        btnOpenBrowser.setAllCaps(false);
        btnOpenBrowser.setTextColor(Color.parseColor("#FFF6DF"));
        btnOpenBrowser.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f);
        btnOpenBrowser.setTypeface(Typeface.DEFAULT_BOLD);
        btnOpenBrowser.setBackgroundResource(R.drawable.bg_btn_primary);
        LinearLayout.LayoutParams obLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, dp(46));
        obLp.topMargin = dp(8);
        btnOpenBrowser.setLayoutParams(obLp);
        btnOpenBrowser.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                openGameBrowser(etUrl.getText().toString().trim());
            }
        });
        cardBrowser.addView(btnOpenBrowser);

        // ====================================================================
        // 卡片 2：内置 60Hz 局域网服务端控制 & IP 分享
        // ====================================================================
        LinearLayout cardServer = createCard("本机 60Hz 局域网双人对弈服务端");
        root.addView(cardServer);

        tvServerStatus = new TextView(this);
        tvServerStatus.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
        tvServerStatus.setTypeface(Typeface.DEFAULT_BOLD);
        cardServer.addView(tvServerStatus);

        LinearLayout portRow = new LinearLayout(this);
        portRow.setOrientation(LinearLayout.HORIZONTAL);
        portRow.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams portRowLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        portRowLp.topMargin = dp(8);
        portRow.setLayoutParams(portRowLp);

        TextView tvPortLbl = new TextView(this);
        tvPortLbl.setText("监听端口：");
        tvPortLbl.setTextColor(Color.parseColor("#E8C36A"));
        tvPortLbl.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
        portRow.addView(tvPortLbl);

        etPort = new EditText(this);
        etPort.setBackgroundResource(R.drawable.bg_input);
        etPort.setTextColor(Color.parseColor("#FFFFFF"));
        etPort.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        etPort.setInputType(InputType.TYPE_CLASS_NUMBER);
        etPort.setSingleLine(true);
        etPort.setGravity(Gravity.CENTER);
        etPort.setPadding(dp(8), dp(6), dp(8), dp(6));
        etPort.setText(String.valueOf(savedPort));
        LinearLayout.LayoutParams epLp = new LinearLayout.LayoutParams(dp(86), dp(40));
        epLp.rightMargin = dp(10);
        etPort.setLayoutParams(epLp);
        portRow.addView(etPort);

        btnToggleServer = new Button(this);
        btnToggleServer.setAllCaps(false);
        btnToggleServer.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        btnToggleServer.setTypeface(Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams tsLp = new LinearLayout.LayoutParams(0, dp(42), 1f);
        btnToggleServer.setLayoutParams(tsLp);
        btnToggleServer.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                if (WuxiaServerService.isRunning()) {
                    Intent stop = new Intent(MainActivity.this, WuxiaServerService.class);
                    stop.setAction(WuxiaServerService.ACTION_STOP);
                    try { startService(stop); } catch (Exception ignored) { stopService(stop); }
                } else {
                    startLocalServer(getInputPort(), true);
                }
            }
        });
        portRow.addView(btnToggleServer);
        cardServer.addView(portRow);

        TextView lanTitle = new TextView(this);
        lanTitle.setText("同 Wi-Fi / 热点好友可访问以下任意地址联机（点击复制）：");
        lanTitle.setTextColor(Color.parseColor("#A8C5D0"));
        lanTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        LinearLayout.LayoutParams ltLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        ltLp.topMargin = dp(10);
        ltLp.bottomMargin = dp(4);
        lanTitle.setLayoutParams(ltLp);
        cardServer.addView(lanTitle);

        lanListContainer = new LinearLayout(this);
        lanListContainer.setOrientation(LinearLayout.VERTICAL);
        cardServer.addView(lanListContainer);

        Button btnRefreshIp = makeSmallBtn("刷新网卡局域网 IP", R.drawable.bg_btn_subtle, "#9BF7E8");
        LinearLayout.LayoutParams riLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, dp(36));
        riLp.topMargin = dp(6);
        btnRefreshIp.setLayoutParams(riLp);
        btnRefreshIp.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                refreshLanList();
                Toast.makeText(MainActivity.this, "已刷新本机局域网地址", Toast.LENGTH_SHORT).show();
            }
        });
        cardServer.addView(btnRefreshIp);

        // ====================================================================
        // 卡片 3：安卓后台保活引导（前台悬浮窗保活 + 电池优化白名单 + 通知权限）
        // ====================================================================
        LinearLayout cardKeepAlive = createCard("后台保活引导 · 防杀进程断线（强烈建议开启）");
        root.addView(cardKeepAlive);

        TextView kaIntro = new TextView(this);
        kaIntro.setText("手机充当局域网房主或切到后台时，国产系统易冻结网络套接字。按下方顺序开启 3 项权限可大幅提升后台稳定性：");
        kaIntro.setTextColor(Color.parseColor("#C8D4DE"));
        kaIntro.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        LinearLayout.LayoutParams kiLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        kiLp.bottomMargin = dp(8);
        kaIntro.setLayoutParams(kiLp);
        cardKeepAlive.addView(kaIntro);

        // 1. 通知权限 (Android 13+)
        tvNotifState = new TextView(this);
        btnNotifPerm = makeSmallBtn("去开启", R.drawable.bg_btn_subtle, "#FFE69B");
        btnNotifPerm.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                requestNotificationPermission();
            }
        });
        cardKeepAlive.addView(buildPermRow("1. 前台服务通知权限", "显示实时状态栏保活通知", tvNotifState, btnNotifPerm));

        // 2. 忽略电池优化白名单
        tvBatteryState = new TextView(this);
        btnBatteryPerm = makeSmallBtn("一键加白", R.drawable.bg_btn_jade, "#DCFFF8");
        btnBatteryPerm.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                requestIgnoreBatteryOptimization();
            }
        });
        cardKeepAlive.addView(buildPermRow("2. 忽略电池优化", "防止锁屏/息屏后断流杀服务", tvBatteryState, btnBatteryPerm));

        // 3. 前台悬浮窗保活权限
        tvOverlayState = new TextView(this);
        btnOverlayPerm = makeSmallBtn("去授权", R.drawable.bg_btn_jade, "#DCFFF8");
        btnOverlayPerm.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                requestOverlayPermission();
            }
        });
        cardKeepAlive.addView(buildPermRow("3. 前台悬浮窗保活", "常驻可拖拽小胶囊，防止 ROM 回收进程", tvOverlayState, btnOverlayPerm));

        btnOverlayToggle = makeSmallBtn("显示 / 隐藏保活悬浮窗", R.drawable.bg_btn_subtle, "#8BF9E8");
        LinearLayout.LayoutParams otLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, dp(38));
        otLp.topMargin = dp(6);
        btnOverlayToggle.setLayoutParams(otLp);
        btnOverlayToggle.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                if (!WuxiaServerService.canDrawOverlays(MainActivity.this)) {
                    Toast.makeText(MainActivity.this, "请先授予「显示在其他应用上层」悬浮窗权限", Toast.LENGTH_SHORT).show();
                    requestOverlayPermission();
                    return;
                }
                if (!WuxiaServerService.isRunning()) {
                    startLocalServer(getInputPort(), true);
                    Toast.makeText(MainActivity.this, "已启动服务端并开启前台保活悬浮窗", Toast.LENGTH_SHORT).show();
                    return;
                }
                Intent i = new Intent(MainActivity.this, WuxiaServerService.class);
                i.setAction(WuxiaServerService.isOverlayVisible()
                    ? WuxiaServerService.ACTION_HIDE_OVERLAY
                    : WuxiaServerService.ACTION_SHOW_OVERLAY);
                try { startService(i); } catch (Exception ignored) {}
            }
        });
        cardKeepAlive.addView(btnOverlayToggle);

        TextView romTip = new TextView(this);
        romTip.setText("提示（小米/华为/OPPO/vivo）：在最近任务列表下拉锁定本应用卡片，并在应用省电策略中设为「无限制」，即可长时间后台稳定建房。");
        romTip.setTextColor(Color.parseColor("#9EB2C2"));
        romTip.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
        LinearLayout.LayoutParams rtLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        rtLp.topMargin = dp(8);
        romTip.setLayoutParams(rtLp);
        cardKeepAlive.addView(romTip);

        // ====================================================================
        // 卡片 4：本地游戏代码提交版本、云端连通性测试与一键云端热同步
        // ====================================================================
        LinearLayout cardSync = createCard("本地游戏代码版本 · 云端连通测试与热同步");
        root.addView(cardSync);

        tvLocalVersion = new TextView(this);
        tvLocalVersion.setTextColor(Color.parseColor("#E6FFF8"));
        tvLocalVersion.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        tvLocalVersion.setBackgroundResource(R.drawable.bg_input);
        tvLocalVersion.setPadding(dp(10), dp(8), dp(10), dp(8));
        cardSync.addView(tvLocalVersion);

        TextView tvMirrorLbl = new TextView(this);
        tvMirrorLbl.setText("云端源 / 加速镜像前缀（留空为 GitHub 直连，国内可点下方镜像快捷填充）：");
        tvMirrorLbl.setTextColor(Color.parseColor("#A8C5D0"));
        tvMirrorLbl.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
        LinearLayout.LayoutParams mlLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        mlLp.topMargin = dp(8);
        mlLp.bottomMargin = dp(4);
        tvMirrorLbl.setLayoutParams(mlLp);
        cardSync.addView(tvMirrorLbl);

        etMirrorPrefix = new EditText(this);
        etMirrorPrefix.setBackgroundResource(R.drawable.bg_input);
        etMirrorPrefix.setTextColor(Color.parseColor("#F4EFE2"));
        etMirrorPrefix.setHintTextColor(Color.parseColor("#75899E"));
        etMirrorPrefix.setHint("留空直连 GitHub，或填镜像前缀如 https://gh-proxy.com/");
        etMirrorPrefix.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        etMirrorPrefix.setSingleLine(true);
        etMirrorPrefix.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        etMirrorPrefix.setPadding(dp(10), dp(8), dp(10), dp(8));
        etMirrorPrefix.setText(prefs().getString(KEY_MIRROR, ""));
        cardSync.addView(etMirrorPrefix);

        LinearLayout mirrorPresetRow = new LinearLayout(this);
        mirrorPresetRow.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams mpLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        mpLp.topMargin = dp(6);
        mirrorPresetRow.setLayoutParams(mpLp);

        Button btnMirrorDirect = makeSmallBtn("GitHub直连", R.drawable.bg_btn_subtle, "#FFE69B");
        btnMirrorDirect.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                etMirrorPrefix.setText("");
                prefs().edit().putString(KEY_MIRROR, "").apply();
                lastConnOk = false;
            }
        });
        Button btnMirrorGhProxy = makeSmallBtn("gh-proxy镜像", R.drawable.bg_btn_subtle, "#9BF7E8");
        btnMirrorGhProxy.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                etMirrorPrefix.setText("https://gh-proxy.com/");
                prefs().edit().putString(KEY_MIRROR, "https://gh-proxy.com/").apply();
                lastConnOk = false;
            }
        });
        Button btnMirrorGhFast = makeSmallBtn("ghfast镜像", R.drawable.bg_btn_subtle, "#9BF7E8");
        btnMirrorGhFast.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                etMirrorPrefix.setText("https://ghfast.top/");
                prefs().edit().putString(KEY_MIRROR, "https://ghfast.top/").apply();
                lastConnOk = false;
            }
        });
        addWeighted(mirrorPresetRow, btnMirrorDirect, 1f, dp(6));
        addWeighted(mirrorPresetRow, btnMirrorGhProxy, 1f, dp(6));
        addWeighted(mirrorPresetRow, btnMirrorGhFast, 1f, 0);
        cardSync.addView(mirrorPresetRow);

        tvCloudStatus = new TextView(this);
        tvCloudStatus.setText("提示：建议先点击「测试云端连通性」，查看网络延迟与云端最新提交后再同步。");
        tvCloudStatus.setTextColor(Color.parseColor("#B8CAD6"));
        tvCloudStatus.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        LinearLayout.LayoutParams csLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        csLp.topMargin = dp(8);
        csLp.bottomMargin = dp(8);
        tvCloudStatus.setLayoutParams(csLp);
        cardSync.addView(tvCloudStatus);

        LinearLayout syncBtnRow = new LinearLayout(this);
        syncBtnRow.setOrientation(LinearLayout.HORIZONTAL);

        btnTestCloud = makeSmallBtn("测试云端连通性", R.drawable.bg_btn_jade, "#E6FFFB");
        btnTestCloud.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                runCloudConnectivityTest();
            }
        });

        btnSyncCloud = makeSmallBtn("向云端同步更新", R.drawable.bg_btn_primary, "#FFF6DF");
        btnSyncCloud.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                runCloudSync();
            }
        });

        addWeighted(syncBtnRow, btnTestCloud, 1f, dp(8));
        addWeighted(syncBtnRow, btnSyncCloud, 1f, 0);
        cardSync.addView(syncBtnRow);

        btnResetBuiltin = makeSmallBtn("还原为 APK 内置游戏代码", R.drawable.bg_btn_subtle, "#FFB8A8");
        LinearLayout.LayoutParams rbLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, dp(34));
        rbLp.topMargin = dp(6);
        btnResetBuiltin.setLayoutParams(rbLp);
        btnResetBuiltin.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                if (syncBusy) return;
                CloudSyncManager.resetToBuiltin(getSyncDir());
                Toast.makeText(MainActivity.this, "已还原为 APK 内置版本", Toast.LENGTH_SHORT).show();
                hotRestartServerIfRunning();
                refreshLocalVersionView();
            }
        });
        cardSync.addView(btnResetBuiltin);

        setContentView(scroll);
    }

    private LinearLayout createCard(String heading) {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackgroundResource(R.drawable.bg_card);
        card.setPadding(dp(14), dp(12), dp(14), dp(12));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = dp(12);
        card.setLayoutParams(lp);

        TextView h = new TextView(this);
        h.setText(heading);
        h.setTextColor(Color.parseColor("#FFE69B"));
        h.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f);
        h.setTypeface(Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams hLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        hLp.bottomMargin = dp(8);
        h.setLayoutParams(hLp);
        card.addView(h);
        return card;
    }

    private Button makeSmallBtn(String text, int bgRes, String colorHex) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setBackgroundResource(bgRes);
        b.setTextColor(Color.parseColor(colorHex));
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        b.setPadding(dp(10), dp(4), dp(10), dp(4));
        b.setMinimumHeight(dp(34));
        b.setMinHeight(dp(34));
        return b;
    }

    private void addWeighted(LinearLayout row, View child, float weight, int rightMargin) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, dp(36), weight);
        lp.rightMargin = rightMargin;
        child.setLayoutParams(lp);
        row.addView(child);
    }

    private LinearLayout buildPermRow(String title, String desc, TextView stateView, Button actionBtn) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams rLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        rLp.bottomMargin = dp(7);
        row.setLayoutParams(rLp);

        LinearLayout left = new LinearLayout(this);
        left.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams lLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        lLp.rightMargin = dp(8);
        left.setLayoutParams(lLp);

        TextView t1 = new TextView(this);
        t1.setText(title);
        t1.setTextColor(Color.parseColor("#F0EAE0"));
        t1.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
        t1.setTypeface(Typeface.DEFAULT_BOLD);
        left.addView(t1);

        TextView t2 = new TextView(this);
        t2.setText(desc);
        t2.setTextColor(Color.parseColor("#9DB0C0"));
        t2.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
        left.addView(t2);

        stateView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        stateView.setTypeface(Typeface.DEFAULT_BOLD);
        left.addView(stateView);

        row.addView(left);
        LinearLayout.LayoutParams bLp = new LinearLayout.LayoutParams(dp(82), dp(34));
        actionBtn.setLayoutParams(bLp);
        row.addView(actionBtn);
        return row;
    }

    private int getInputPort() {
        try {
            int p = Integer.parseInt(etPort.getText().toString().trim());
            if (p >= 1024 && p <= 65535) return p;
        } catch (Exception ignored) {}
        return 3600;
    }

    private void startServiceCompat(Intent intent) {
        if (Build.VERSION.SDK_INT >= 26) {
            startForegroundService(intent);
        } else {
            startService(intent);
        }
    }

    private void startLocalServer(int port, boolean wantOverlay) {
        prefs().edit().putInt(KEY_PORT, port).apply();
        Intent i = new Intent(this, WuxiaServerService.class);
        i.setAction(WuxiaServerService.ACTION_START);
        i.putExtra(WuxiaServerService.EXTRA_PORT, port);
        i.putExtra(WuxiaServerService.EXTRA_WANT_OVERLAY, wantOverlay);
        startServiceCompat(i);
    }

    private String normalizeUrl(String raw) {
        if (raw == null) return "";
        String u = raw.trim();
        if (u.isEmpty()) return "";
        if (!u.startsWith("http://") && !u.startsWith("https://") && !u.startsWith("file://")) {
            u = "http://" + u;
        }
        return u;
    }

    private void openGameBrowser(String rawUrl) {
        String url = normalizeUrl(rawUrl);
        if (url.isEmpty()) {
            url = "http://127.0.0.1:" + getInputPort();
            etUrl.setText(url);
        }

        // 若目标是本机服务端且勾选了自动启动，自动拉起前台 60Hz 服务端
        boolean isLocal = url.startsWith("http://127.0.0.1") || url.startsWith("http://localhost");
        if (isLocal && cbAutoStart.isChecked() && !WuxiaServerService.isRunning()) {
            int targetPort = getInputPort();
            try {
                int p = Uri.parse(url).getPort();
                if (p >= 1024 && p <= 65535) targetPort = p;
            } catch (Exception ignored) {}
            startLocalServer(targetPort, true);
        }

        saveUrlHistory(this, url);
        Intent intent = new Intent(this, GameBrowserActivity.class);
        intent.putExtra(GameBrowserActivity.EXTRA_URL, url);
        startActivity(intent);
    }

    public static void saveUrlHistory(Context ctx, String url) {
        if (url == null || url.trim().isEmpty()) return;
        SharedPreferences sp = ctx.getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        sp.edit().putString(KEY_LAST_URL, url).apply();
        String existing = sp.getString(KEY_HISTORY, "");
        List<String> list = new ArrayList<String>();
        list.add(url);
        if (!existing.isEmpty()) {
            for (String s : existing.split("\n")) {
                String t = s.trim();
                if (!t.isEmpty() && !list.contains(t) && list.size() < 6) {
                    list.add(t);
                }
            }
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < list.size(); i++) {
            if (i > 0) sb.append('\n');
            sb.append(list.get(i));
        }
        sp.edit().putString(KEY_HISTORY, sb.toString()).apply();
    }

    private void refreshHistoryChips() {
        historyRow.removeAllViews();
        String existing = prefs().getString(KEY_HISTORY, "");
        if (existing.isEmpty()) return;
        String[] items = existing.split("\n");
        for (final String url : items) {
            if (url.trim().isEmpty()) continue;
            TextView chip = new TextView(this);
            String shortLbl = url.replaceFirst("^https?://", "");
            if (shortLbl.length() > 28) shortLbl = shortLbl.substring(0, 26) + "…";
            chip.setText("🕘 " + shortLbl);
            chip.setTextColor(Color.parseColor("#BEECE4"));
            chip.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
            chip.setBackgroundResource(R.drawable.bg_btn_subtle);
            chip.setPadding(dp(9), dp(5), dp(9), dp(5));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.rightMargin = dp(6);
            chip.setLayoutParams(lp);
            chip.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    etUrl.setText(url);
                    openGameBrowser(url);
                }
            });
            historyRow.addView(chip);
        }
    }

    private void refreshLanList() {
        lanListContainer.removeAllViews();
        int port = WuxiaServerService.isRunning() ? WuxiaServerService.getActivePort() : getInputPort();
        List<LanAddressUtil.LanEntry> entries = LanAddressUtil.getLanAddresses(port);

        if (entries.isEmpty()) {
            TextView empty = new TextView(this);
            empty.setText("暂未检测到 Wi-Fi / 热点 IP（连接 Wi-Fi 或开启个人热点后点击刷新，本机可用 http://127.0.0.1:" + port + "）");
            empty.setTextColor(Color.parseColor("#9BA8B6"));
            empty.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
            empty.setPadding(dp(4), dp(4), dp(4), dp(4));
            lanListContainer.addView(empty);
            return;
        }

        for (final LanAddressUtil.LanEntry e : entries) {
            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setBackgroundResource(R.drawable.bg_input);
            row.setPadding(dp(10), dp(7), dp(8), dp(7));
            LinearLayout.LayoutParams rLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            rLp.bottomMargin = dp(5);
            row.setLayoutParams(rLp);

            LinearLayout infoCol = new LinearLayout(this);
            infoCol.setOrientation(LinearLayout.VERTICAL);
            LinearLayout.LayoutParams icLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
            infoCol.setLayoutParams(icLp);

            TextView tvUrl = new TextView(this);
            tvUrl.setText(e.url);
            tvUrl.setTextColor(Color.parseColor("#8BF9E8"));
            tvUrl.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
            tvUrl.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
            infoCol.addView(tvUrl);

            TextView tvMeta = new TextView(this);
            tvMeta.setText(e.kind + " · " + e.name);
            tvMeta.setTextColor(Color.parseColor("#A7B8C8"));
            tvMeta.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
            infoCol.addView(tvMeta);
            row.addView(infoCol);

            Button btnCopy = makeSmallBtn("复制", R.drawable.bg_btn_subtle, "#FFE69B");
            LinearLayout.LayoutParams bcLp = new LinearLayout.LayoutParams(dp(58), dp(32));
            btnCopy.setLayoutParams(bcLp);
            btnCopy.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                    if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("wuxia_lan_url", e.url));
                    Toast.makeText(MainActivity.this, "已复制：" + e.url, Toast.LENGTH_SHORT).show();
                }
            });
            row.addView(btnCopy);
            lanListContainer.addView(row);
        }
    }

    private boolean hasNotifPermission() {
        if (Build.VERSION.SDK_INT < 33) return true;
        return checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean isIgnoringBatteryOpt() {
        if (Build.VERSION.SDK_INT < 23) return true;
        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        return pm != null && pm.isIgnoringBatteryOptimizations(getPackageName());
    }

    private void requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33) {
            if (!hasNotifPermission()) {
                requestPermissions(new String[]{ Manifest.permission.POST_NOTIFICATIONS }, REQ_NOTIF_PERM);
                return;
            }
        }
        try {
            Intent i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            i.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
            startActivity(i);
        } catch (Exception ignored) {
            Toast.makeText(this, "通知权限已开启", Toast.LENGTH_SHORT).show();
        }
    }

    private void requestIgnoreBatteryOptimization() {
        if (Build.VERSION.SDK_INT < 23) return;
        try {
            Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            i.setData(Uri.parse("package:" + getPackageName()));
            startActivity(i);
        } catch (Exception e) {
            try {
                startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
            } catch (Exception ignored) {
                Toast.makeText(this, "请在系统电池设置中将「剑影无双」设为不优化/无限制", Toast.LENGTH_LONG).show();
            }
        }
    }

    private void requestOverlayPermission() {
        if (Build.VERSION.SDK_INT < 23) return;
        try {
            Intent i = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName()));
            startActivity(i);
        } catch (Exception e) {
            Toast.makeText(this, "请在系统应用权限中开启「悬浮窗」权限", Toast.LENGTH_LONG).show();
        }
    }

    private void refreshAllStates() {
        boolean running = WuxiaServerService.isRunning();
        if (running) {
            tvServerStatus.setText("● 运行中 · 端口 " + WuxiaServerService.getActivePort()
                + " · 在线 " + WuxiaServerService.getClientCount() + " 人 · 房间 " + WuxiaServerService.getRoomCount() + " 个");
            tvServerStatus.setTextColor(Color.parseColor("#6EF5DD"));
            btnToggleServer.setText("停止服务端");
            btnToggleServer.setBackgroundResource(R.drawable.bg_btn_primary);
            btnToggleServer.setTextColor(Color.parseColor("#FFF4DC"));
        } else {
            String err = WuxiaServerService.getLastError();
            tvServerStatus.setText(err.isEmpty() ? "○ 未启动（点击右侧启动 60Hz 局域网服务端）" : ("✕ 启动异常：" + err));
            tvServerStatus.setTextColor(Color.parseColor(err.isEmpty() ? "#C8B898" : "#FF8B7B"));
            btnToggleServer.setText("启动服务端");
            btnToggleServer.setBackgroundResource(R.drawable.bg_btn_jade);
            btnToggleServer.setTextColor(Color.parseColor("#E8FFFB"));
        }

        boolean notifOk = hasNotifPermission();
        tvNotifState.setText(notifOk ? "✓ 已开启" : "○ 未授权（Android 13+ 建议开启）");
        tvNotifState.setTextColor(Color.parseColor(notifOk ? "#6EF5DD" : "#FFD478"));
        btnNotifPerm.setText(notifOk ? "查看设置" : "去开启");

        boolean batOk = isIgnoringBatteryOpt();
        tvBatteryState.setText(batOk ? "✓ 已加入电池白名单" : "○ 未忽略优化（锁屏可能断连）");
        tvBatteryState.setTextColor(Color.parseColor(batOk ? "#6EF5DD" : "#FF9B7B"));
        btnBatteryPerm.setText(batOk ? "已开启" : "一键加白");

        boolean ovOk = WuxiaServerService.canDrawOverlays(this);
        boolean ovShow = WuxiaServerService.isOverlayVisible();
        tvOverlayState.setText(ovOk
            ? (ovShow ? "✓ 已授权 · 保活悬浮窗显示中" : "✓ 已授权 · 悬浮窗未显示")
            : "○ 未授权（建议开启防杀后台）");
        tvOverlayState.setTextColor(Color.parseColor(ovOk ? "#6EF5DD" : "#FF9B7B"));
        btnOverlayPerm.setText(ovOk ? "权限设置" : "去授权");
        btnOverlayToggle.setText(ovShow ? "隐藏前台保活悬浮窗" : "显示前台保活悬浮窗");

        refreshLanList();
        refreshHistoryChips();
        refreshLocalVersionView();
    }

    private File getSyncDir() {
        return new File(getFilesDir(), "game_sync");
    }

    private AssetProvider getBuiltinAssetProvider() {
        final AssetManager am = getAssets();
        return new AssetProvider() {
            @Override
            public byte[] readAsset(String assetPath) throws IOException {
                InputStream is = null;
                try {
                    is = am.open(assetPath);
                    ByteArrayOutputStream bos = new ByteArrayOutputStream();
                    byte[] buf = new byte[4096];
                    int n;
                    while ((n = is.read(buf)) != -1) bos.write(buf, 0, n);
                    return bos.toByteArray();
                } finally {
                    if (is != null) try { is.close(); } catch (IOException ignored) {}
                }
            }
        };
    }

    private void refreshLocalVersionView() {
        CloudSyncManager.VersionInfo v = CloudSyncManager.readLocalVersion(getSyncDir(), getBuiltinAssetProvider());
        boolean isSynced = CloudSyncManager.hasSyncedOverlay(getSyncDir());
        String srcTag = isSynced ? "已云端同步" : "APK 内置基线";
        String datePart = (v.date != null && v.date.length() >= 19)
            ? v.date.substring(0, 19).replace('T', ' ')
            : (v.date != null ? v.date : "");
        String msgPart = (v.message != null && !v.message.isEmpty()) ? v.message : "无提交说明";
        tvLocalVersion.setText(
            "本地代码提交：" + v.shortCommit + "  [" + srcTag + "]\n"
            + (datePart.isEmpty() ? "" : ("提交时间：" + datePart + "\n"))
            + "提交说明：" + msgPart
        );
        if (btnResetBuiltin != null) {
            btnResetBuiltin.setVisibility(isSynced ? View.VISIBLE : View.GONE);
        }
    }

    private void setSyncButtonsEnabled(boolean enabled) {
        syncBusy = !enabled;
        if (btnTestCloud != null) btnTestCloud.setEnabled(enabled);
        if (btnSyncCloud != null) btnSyncCloud.setEnabled(enabled);
        if (btnResetBuiltin != null) btnResetBuiltin.setEnabled(enabled);
    }

    private void hotRestartServerIfRunning() {
        if (!WuxiaServerService.isRunning()) return;
        int port = WuxiaServerService.getActivePort();
        Intent ri = new Intent(this, WuxiaServerService.class);
        ri.setAction(WuxiaServerService.ACTION_RESTART);
        ri.putExtra(WuxiaServerService.EXTRA_PORT, port);
        ri.putExtra(WuxiaServerService.EXTRA_WANT_OVERLAY, WuxiaServerService.isOverlayVisible() || WuxiaServerService.canDrawOverlays(this));
        startServiceCompat(ri);
    }

    private void runCloudConnectivityTest() {
        if (syncBusy) return;
        final String mirror = etMirrorPrefix.getText().toString().trim();
        prefs().edit().putString(KEY_MIRROR, mirror).apply();
        setSyncButtonsEnabled(false);
        tvCloudStatus.setTextColor(Color.parseColor("#FFE69B"));
        tvCloudStatus.setText("正在测试云端连通性（GitHub API + 代码包通道）...");

        new Thread(new Runnable() {
            @Override
            public void run() {
                final CloudSyncManager.VersionInfo local = CloudSyncManager.readLocalVersion(getSyncDir(), getBuiltinAssetProvider());
                final CloudSyncManager.ConnectivityResult r = CloudSyncManager.testConnectivity(
                    CloudSyncManager.DEFAULT_REPO, CloudSyncManager.DEFAULT_BRANCH, mirror);
                uiHandler.post(new Runnable() {
                    @Override
                    public void run() {
                        lastTestedMirror = mirror;
                        lastConnOk = r.ok;
                        lastRemoteVer = r.remoteVersion;
                        setSyncButtonsEnabled(true);

                        StringBuilder sb = new StringBuilder();
                        sb.append("API 通道：").append(r.apiOk ? ("✓ 连通 (" + r.apiMs + "ms)") : ("✕ 不可达 (" + r.apiMs + "ms)")).append("\n");
                        sb.append("代码包通道：").append(r.zipOk ? ("✓ 连通 (" + r.zipMs + "ms)") : ("✕ 不可达 (" + r.zipMs + "ms)"));
                        if (r.remoteVersion != null) {
                            boolean same = r.remoteVersion.commit.equals(local.commit);
                            sb.append("\n云端最新：").append(r.remoteVersion.shortCommit).append(" - ").append(r.remoteVersion.message);
                            sb.append("\n对比结果：").append(same ? "✓ 本地已是最新提交！" : "★ 发现云端新提交，可点击右侧按钮同步！");
                        } else if (r.ok) {
                            sb.append("\n镜像下载通道已通，可直接点击右侧按钮从云端拉取最新代码！");
                        } else if (!r.error.isEmpty()) {
                            sb.append("\n失败原因：").append(r.error).append("（建议切换上方加速镜像再测）");
                        }
                        tvCloudStatus.setText(sb.toString());
                        tvCloudStatus.setTextColor(Color.parseColor(r.ok ? "#6EF5DD" : "#FF9B85"));
                    }
                });
            }
        }, "Wuxia-Cloud-Test").start();
    }

    private void runCloudSync() {
        if (syncBusy) return;
        final String mirror = etMirrorPrefix.getText().toString().trim();
        prefs().edit().putString(KEY_MIRROR, mirror).apply();
        setSyncButtonsEnabled(false);
        tvCloudStatus.setTextColor(Color.parseColor("#FFE69B"));
        tvCloudStatus.setText("同步前自动检测云端连通性...");

        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    CloudSyncManager.VersionInfo remoteHint = lastRemoteVer;
                    // 若尚未测通或更换了镜像，先执行同步前连通性检查
                    if (!lastConnOk || !mirror.equals(lastTestedMirror)) {
                        CloudSyncManager.ConnectivityResult cr = CloudSyncManager.testConnectivity(
                            CloudSyncManager.DEFAULT_REPO, CloudSyncManager.DEFAULT_BRANCH, mirror);
                        lastTestedMirror = mirror;
                        lastConnOk = cr.ok;
                        lastRemoteVer = cr.remoteVersion;
                        remoteHint = cr.remoteVersion;
                        if (!cr.ok) {
                            throw new IOException("云端连通性测试未通过：" + cr.error + "（请先切换加速镜像并测试连通性）");
                        }
                    }

                    final CloudSyncManager.VersionInfo synced = CloudSyncManager.syncFromCloud(
                        getSyncDir(),
                        CloudSyncManager.DEFAULT_REPO,
                        CloudSyncManager.DEFAULT_BRANCH,
                        mirror,
                        remoteHint,
                        new CloudSyncManager.ProgressCallback() {
                            @Override
                            public void onProgress(final String stageText) {
                                uiHandler.post(new Runnable() {
                                    @Override
                                    public void run() {
                                        tvCloudStatus.setText(stageText);
                                    }
                                });
                            }
                        }
                    );

                    uiHandler.post(new Runnable() {
                        @Override
                        public void run() {
                            setSyncButtonsEnabled(true);
                            tvCloudStatus.setTextColor(Color.parseColor("#6EF5DD"));
                            tvCloudStatus.setText("✓ 云端同步完成！当前本地版本：" + synced.shortCommit + " - " + synced.message);
                            refreshLocalVersionView();
                            hotRestartServerIfRunning();
                            Toast.makeText(MainActivity.this, "已同步云端最新代码 (" + synced.shortCommit + ")！", Toast.LENGTH_LONG).show();
                        }
                    });
                } catch (final Exception ex) {
                    uiHandler.post(new Runnable() {
                        @Override
                        public void run() {
                            setSyncButtonsEnabled(true);
                            tvCloudStatus.setTextColor(Color.parseColor("#FF9B85"));
                            tvCloudStatus.setText("✕ 同步失败：" + (ex.getMessage() != null ? ex.getMessage() : ex.getClass().getSimpleName()));
                        }
                    });
                }
            }
        }, "Wuxia-Cloud-Sync").start();
    }
}
