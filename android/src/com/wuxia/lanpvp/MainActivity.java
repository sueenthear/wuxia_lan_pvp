package com.wuxia.lanpvp;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import android.graphics.Bitmap;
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
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * 剑影无双 launcher_v2 · Android 分页控制台主页
 * 4 大底部分页：
 *  1. 开始：简易「开始游戏」、扫码链接（摄像头 + 本机相册）、本机服务端快捷切换、历史地址
 *  2. 服务：60Hz 权威局域网服务端启停、网卡链接复制与二维码展示、已接入用户实时监控（状态/设备/IP）与踢出
 *  3. 设置：后台保活引导（通知权限/电池白名单/前台悬浮窗）与单例内置浏览器会话重置
 *  4. 更新：本地代码提交版本、云端连通性测试、热同步与 GitHub 仓库/发布页直达
 */
public class MainActivity extends Activity implements WuxiaServerService.ServiceUiListener {

    public static final String PREFS_NAME = "wuxia_android_prefs";
    public static final String KEY_LAST_URL = "last_url";
    public static final String KEY_HISTORY = "url_history";
    public static final String KEY_PORT = "server_port";
    public static final String KEY_MIRROR = "sync_mirror_prefix";
    public static final String REPO_URL = "https://github.com/sueenthear/wuxia_lan_pvp";
    public static final String RELEASES_URL = "https://github.com/sueenthear/wuxia_lan_pvp/releases";

    private static final int REQ_NOTIF_PERM = 7102;
    private static final int REQ_QR_SCAN = 7205;

    private static final int TAB_START = 0;
    private static final int TAB_SERVER = 1;
    private static final int TAB_SETTINGS = 2;
    private static final int TAB_UPDATE = 3;

    private final Handler uiHandler = new Handler(Looper.getMainLooper());
    private int currentTab = TAB_START;
    private boolean activityResumed = false;

    // 顶部状态栏 & 底部分页
    private TextView tvTopBadge;
    private final View[] tabPages = new View[4];
    private final LinearLayout[] tabItems = new LinearLayout[4];
    private final TextView[] tabLabels = new TextView[4];
    private final View[] tabIndicators = new View[4];

    // Tab 0: 开始
    private EditText etUrl;
    private CheckBox cbAutoStart;
    private LinearLayout historyRow;
    private TextView tvStartSessionTip;

    // Tab 1: 服务
    private TextView tvServerStatus;
    private EditText etPort;
    private Button btnToggleServer;
    private LinearLayout lanListContainer;
    private TextView tvClientsSummary;
    private LinearLayout clientsListContainer;

    // Tab 2: 设置
    private TextView tvNotifState;
    private Button btnNotifPerm;
    private TextView tvBatteryState;
    private Button btnBatteryPerm;
    private TextView tvOverlayState;
    private Button btnOverlayPerm;
    private Button btnOverlayToggle;
    private TextView tvWebViewState;

    // Tab 3: 更新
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

    private final Runnable clientPollTask = new Runnable() {
        @Override
        public void run() {
            if (!activityResumed) return;
            if (currentTab == TAB_SERVER) {
                refreshClientsList();
                refreshTopBadge();
            }
            uiHandler.postDelayed(this, 1500);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        buildUi();
        WuxiaServerService.setUiListener(this);
        switchTab(TAB_START);
        refreshAllStates();
    }

    @Override
    protected void onResume() {
        super.onResume();
        activityResumed = true;
        WuxiaServerService.setUiListener(this);
        if (WuxiaServerService.isRunning() && WuxiaServerService.canDrawOverlays(this) && !WuxiaServerService.isOverlayVisible()) {
            Intent i = new Intent(this, WuxiaServerService.class);
            i.setAction(WuxiaServerService.ACTION_SHOW_OVERLAY);
            try { startService(i); } catch (Exception ignored) {}
        }
        refreshAllStates();
        uiHandler.removeCallbacks(clientPollTask);
        uiHandler.postDelayed(clientPollTask, 1200);
    }

    @Override
    protected void onPause() {
        activityResumed = false;
        uiHandler.removeCallbacks(clientPollTask);
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        uiHandler.removeCallbacks(clientPollTask);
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

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_QR_SCAN && resultCode == RESULT_OK && data != null) {
            String scanned = data.getStringExtra(QrScanActivity.EXTRA_RESULT_URL);
            if (scanned != null && !scanned.trim().isEmpty()) {
                String url = normalizeUrl(scanned);
                etUrl.setText(url);
                Toast.makeText(this, "已识别链接：" + url, Toast.LENGTH_SHORT).show();
                openGameBrowser(url, true);
            }
        }
    }

    private int dp(int v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private SharedPreferences prefs() {
        return getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
    }

    private void buildUi() {
        LinearLayout shell = new LinearLayout(this);
        shell.setOrientation(LinearLayout.VERTICAL);
        shell.setBackgroundColor(Color.parseColor("#070B14"));

        // 顶部紧凑水墨栏
        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.VERTICAL);
        header.setBackgroundColor(Color.parseColor("#0B1120"));
        header.setPadding(dp(16), dp(14), dp(16), dp(10));

        TextView title = new TextView(this);
        title.setText("剑 影 无 双");
        title.setTextColor(Color.parseColor("#FFE69B"));
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 24);
        title.setTypeface(Typeface.SERIF, Typeface.BOLD);
        title.setGravity(Gravity.CENTER_HORIZONTAL);
        header.addView(title);

        tvTopBadge = new TextView(this);
        tvTopBadge.setTextColor(Color.parseColor("#8FE8DA"));
        tvTopBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        tvTopBadge.setGravity(Gravity.CENTER_HORIZONTAL);
        LinearLayout.LayoutParams tbLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        tbLp.topMargin = dp(3);
        tvTopBadge.setLayoutParams(tbLp);
        tvTopBadge.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                switchTab(TAB_SERVER);
            }
        });
        header.addView(tvTopBadge);
        shell.addView(header);

        View topDivider = new View(this);
        topDivider.setBackgroundColor(Color.parseColor("#2A3B52"));
        shell.addView(topDivider, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1)));

        // 中部 4 页内容区
        FrameLayout contentHost = new FrameLayout(this);
        LinearLayout.LayoutParams chLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f);
        contentHost.setLayoutParams(chLp);

        tabPages[TAB_START] = buildStartTab();
        tabPages[TAB_SERVER] = buildServerTab();
        tabPages[TAB_SETTINGS] = buildSettingsTab();
        tabPages[TAB_UPDATE] = buildUpdateTab();

        for (View page : tabPages) {
            contentHost.addView(page, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        }
        shell.addView(contentHost);

        // 底部分页导航栏（开始 / 服务 / 设置 / 更新）
        View navDivider = new View(this);
        navDivider.setBackgroundColor(Color.parseColor("#2F4158"));
        shell.addView(navDivider, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1)));

        LinearLayout bottomNav = new LinearLayout(this);
        bottomNav.setOrientation(LinearLayout.HORIZONTAL);
        bottomNav.setBackgroundColor(Color.parseColor("#0B1120"));
        bottomNav.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, dp(56)));

        String[] names = new String[]{ "开始", "服务", "设置", "更新" };
        for (int i = 0; i < 4; i++) {
            final int idx = i;
            LinearLayout item = new LinearLayout(this);
            item.setOrientation(LinearLayout.VERTICAL);
            item.setGravity(Gravity.CENTER_HORIZONTAL);
            item.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f));

            View indicator = new View(this);
            indicator.setLayoutParams(new LinearLayout.LayoutParams(dp(36), dp(3)));
            item.addView(indicator);

            TextView lbl = new TextView(this);
            lbl.setText(names[i]);
            lbl.setGravity(Gravity.CENTER);
            lbl.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
            lbl.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
            item.addView(lbl);

            item.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    switchTab(idx);
                }
            });

            tabItems[i] = item;
            tabIndicators[i] = indicator;
            tabLabels[i] = lbl;
            bottomNav.addView(item);
        }
        shell.addView(bottomNav);

        setContentView(shell);
    }

    private void switchTab(int idx) {
        currentTab = idx;
        for (int i = 0; i < 4; i++) {
            boolean active = (i == idx);
            if (tabPages[i] != null) tabPages[i].setVisibility(active ? View.VISIBLE : View.GONE);
            if (tabIndicators[i] != null) {
                tabIndicators[i].setBackgroundColor(active ? Color.parseColor("#FFE69B") : Color.TRANSPARENT);
            }
            if (tabLabels[i] != null) {
                tabLabels[i].setTextColor(Color.parseColor(active ? "#FFE69B" : "#8DA2B8"));
                tabLabels[i].setTypeface(Typeface.DEFAULT, active ? Typeface.BOLD : Typeface.NORMAL);
            }
            if (tabItems[i] != null) {
                tabItems[i].setBackgroundColor(active ? Color.parseColor("#131D31") : Color.TRANSPARENT);
            }
        }
        if (idx == TAB_SERVER) {
            refreshLanList();
            refreshClientsList();
        } else if (idx == TAB_SETTINGS) {
            refreshSettingsState();
        } else if (idx == TAB_UPDATE) {
            refreshLocalVersionView();
        } else if (idx == TAB_START) {
            refreshStartTabState();
        }
    }

    private ScrollView makeTabScroll(LinearLayout[] outContainer) {
        ScrollView sv = new ScrollView(this);
        sv.setFillViewport(true);
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(16), dp(14), dp(16), dp(22));
        sv.addView(col);
        outContainer[0] = col;
        return sv;
    }

    // =========================================================================
    // Tab 0：开始（简易开始游戏 + 扫码链接[含相册] + 本机服务端）
    // =========================================================================
    private View buildStartTab() {
        LinearLayout[] box = new LinearLayout[1];
        ScrollView sv = makeTabScroll(box);
        LinearLayout root = box[0];

        LinearLayout cardPlay = createCard("进入江湖 · 开始对弈");
        root.addView(cardPlay);

        Button btnStartGame = new Button(this);
        btnStartGame.setText("开 始 游 戏");
        btnStartGame.setAllCaps(false);
        btnStartGame.setTextColor(Color.parseColor("#FFF6DF"));
        btnStartGame.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f);
        btnStartGame.setTypeface(Typeface.SERIF, Typeface.BOLD);
        btnStartGame.setBackgroundResource(R.drawable.bg_btn_primary);
        LinearLayout.LayoutParams sgLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, dp(52));
        sgLp.bottomMargin = dp(10);
        btnStartGame.setLayoutParams(sgLp);
        btnStartGame.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                openGameBrowser(etUrl.getText().toString().trim(), false);
            }
        });
        cardPlay.addView(btnStartGame);

        tvStartSessionTip = new TextView(this);
        tvStartSessionTip.setTextColor(Color.parseColor("#8BF9E8"));
        tvStartSessionTip.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        LinearLayout.LayoutParams stLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        stLp.bottomMargin = dp(10);
        tvStartSessionTip.setLayoutParams(stLp);
        cardPlay.addView(tvStartSessionTip);

        TextView tvAddrLbl = new TextView(this);
        tvAddrLbl.setText("目标服务器链接（支持输入局域网 IP 或扫码识别）：");
        tvAddrLbl.setTextColor(Color.parseColor("#A8C5D0"));
        tvAddrLbl.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        LinearLayout.LayoutParams alLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        alLp.bottomMargin = dp(5);
        tvAddrLbl.setLayoutParams(alLp);
        cardPlay.addView(tvAddrLbl);

        etUrl = new EditText(this);
        etUrl.setBackgroundResource(R.drawable.bg_input);
        etUrl.setTextColor(Color.parseColor("#F4EFE2"));
        etUrl.setHintTextColor(Color.parseColor("#75899E"));
        etUrl.setHint("如 http://127.0.0.1:3600 或 http://192.168.x.x:3600");
        etUrl.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        etUrl.setSingleLine(true);
        etUrl.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        etUrl.setPadding(dp(10), dp(9), dp(10), dp(9));
        int savedPort = prefs().getInt(KEY_PORT, 3600);
        String defaultUrl = prefs().getString(KEY_LAST_URL, "http://127.0.0.1:" + savedPort);
        // 清理旧版本残余的在线单机默认链接，统一默认指向本机 127.0.0.1 服务端
        if (defaultUrl.contains("sueenthear.github.io")) {
            defaultUrl = "http://127.0.0.1:" + savedPort;
        }
        etUrl.setText(defaultUrl);
        cardPlay.addView(etUrl);

        // 快捷按钮行：本机服务端 | 扫码链接 | 相册识码 | 清空
        LinearLayout actionRow = new LinearLayout(this);
        actionRow.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams arLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        arLp.topMargin = dp(9);
        actionRow.setLayoutParams(arLp);

        Button btnLocalPreset = makeSmallBtn("本机服务端", R.drawable.bg_btn_jade, "#DCFFF8");
        btnLocalPreset.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                etUrl.setText("http://127.0.0.1:" + getInputPort());
            }
        });

        Button btnScanQr = makeSmallBtn("扫码链接", R.drawable.bg_btn_jade, "#FFE69B");
        btnScanQr.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                Intent i = new Intent(MainActivity.this, QrScanActivity.class);
                startActivityForResult(i, REQ_QR_SCAN);
            }
        });

        Button btnGalleryQr = makeSmallBtn("相册识码", R.drawable.bg_btn_subtle, "#9BF7E8");
        btnGalleryQr.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                Intent i = new Intent(MainActivity.this, QrScanActivity.class);
                i.putExtra(QrScanActivity.EXTRA_GALLERY_ONLY, true);
                startActivityForResult(i, REQ_QR_SCAN);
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

        addWeighted(actionRow, btnLocalPreset, 1f, dp(5));
        addWeighted(actionRow, btnScanQr, 1f, dp(5));
        addWeighted(actionRow, btnGalleryQr, 0.95f, dp(5));
        addWeighted(actionRow, btnClearUrl, 0.58f, 0);
        cardPlay.addView(actionRow);

        // 最近访问链接历史条
        HorizontalScrollView histScroll = new HorizontalScrollView(this);
        histScroll.setHorizontalScrollBarEnabled(false);
        LinearLayout.LayoutParams hsLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        hsLp.topMargin = dp(9);
        histScroll.setLayoutParams(hsLp);
        historyRow = new LinearLayout(this);
        historyRow.setOrientation(LinearLayout.HORIZONTAL);
        histScroll.addView(historyRow);
        cardPlay.addView(histScroll);

        cbAutoStart = new CheckBox(this);
        cbAutoStart.setText("进入本机地址 (127.0.0.1) 时自动启动内置服务端");
        cbAutoStart.setTextColor(Color.parseColor("#BDD6D2"));
        cbAutoStart.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        cbAutoStart.setChecked(true);
        LinearLayout.LayoutParams cbLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        cbLp.topMargin = dp(6);
        cbAutoStart.setLayoutParams(cbLp);
        cardPlay.addView(cbAutoStart);

        // 联机简明指引卡
        LinearLayout cardTip = createCard("联机与单机说明");
        root.addView(cardTip);

        TextView tvGuide = new TextView(this);
        tvGuide.setText(
            "• 单机 / 当房主：保持地址为本机 127.0.0.1，点「开始游戏」会自动拉起本机 60Hz 服务端；切换到「服务」页可把网卡二维码展示给好友。\n"
            + "• 加入好友房间：点「扫码链接」直接扫对方电脑/手机服务页里的二维码，或点「相册识码」从相册选截图识别。\n"
            + "• 单设备唯一连接：本应用全局只维护 1 个横屏 WebView，在游戏与控制台之间切换不会重复增加在线人数。"
        );
        tvGuide.setTextColor(Color.parseColor("#BCCBD8"));
        tvGuide.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        tvGuide.setLineSpacing(dp(3), 1.0f);
        cardTip.addView(tvGuide);

        return sv;
    }

    // =========================================================================
    // Tab 1：服务（服务端启停 + 网卡二维码/复制 + 已接入用户监控与踢出）
    // =========================================================================
    private View buildServerTab() {
        LinearLayout[] box = new LinearLayout[1];
        ScrollView sv = makeTabScroll(box);
        LinearLayout root = box[0];

        // 卡片 1：服务端控制 & 网卡二维码
        LinearLayout cardServer = createCard("本机 60Hz 局域网服务端 · 网卡链接与二维码");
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
        etPort.setText(String.valueOf(prefs().getInt(KEY_PORT, 3600)));
        LinearLayout.LayoutParams epLp = new LinearLayout.LayoutParams(dp(84), dp(40));
        epLp.rightMargin = dp(10);
        etPort.setLayoutParams(epLp);
        portRow.addView(etPort);

        btnToggleServer = new Button(this);
        btnToggleServer.setAllCaps(false);
        btnToggleServer.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        btnToggleServer.setTypeface(Typeface.DEFAULT_BOLD);
        btnToggleServer.setLayoutParams(new LinearLayout.LayoutParams(0, dp(42), 1f));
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
        lanTitle.setText("同 Wi-Fi / 热点好友可扫码或输入以下网卡地址加入：");
        lanTitle.setTextColor(Color.parseColor("#A8C5D0"));
        lanTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        LinearLayout.LayoutParams ltLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        ltLp.topMargin = dp(10);
        ltLp.bottomMargin = dp(5);
        lanTitle.setLayoutParams(ltLp);
        cardServer.addView(lanTitle);

        lanListContainer = new LinearLayout(this);
        lanListContainer.setOrientation(LinearLayout.VERTICAL);
        cardServer.addView(lanListContainer);

        Button btnRefreshIp = makeSmallBtn("刷新网卡列表", R.drawable.bg_btn_subtle, "#9BF7E8");
        LinearLayout.LayoutParams riLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, dp(36));
        riLp.topMargin = dp(6);
        btnRefreshIp.setLayoutParams(riLp);
        btnRefreshIp.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                refreshLanList();
                Toast.makeText(MainActivity.this, "已刷新本机网卡局域网地址", Toast.LENGTH_SHORT).show();
            }
        });
        cardServer.addView(btnRefreshIp);

        // 卡片 2：已接入用户监控与管理
        LinearLayout cardClients = createCard("已接入用户监控 · 状态 / 设备 / 踢出");
        root.addView(cardClients);

        LinearLayout clientsHdr = new LinearLayout(this);
        clientsHdr.setOrientation(LinearLayout.HORIZONTAL);
        clientsHdr.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams chLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        chLp.bottomMargin = dp(8);
        clientsHdr.setLayoutParams(chLp);

        tvClientsSummary = new TextView(this);
        tvClientsSummary.setTextColor(Color.parseColor("#9BF7E8"));
        tvClientsSummary.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        tvClientsSummary.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        clientsHdr.addView(tvClientsSummary);

        Button btnRefreshClients = makeSmallBtn("刷新用户", R.drawable.bg_btn_subtle, "#FFE69B");
        btnRefreshClients.setLayoutParams(new LinearLayout.LayoutParams(dp(82), dp(32)));
        btnRefreshClients.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                refreshClientsList();
            }
        });
        clientsHdr.addView(btnRefreshClients);
        cardClients.addView(clientsHdr);

        clientsListContainer = new LinearLayout(this);
        clientsListContainer.setOrientation(LinearLayout.VERTICAL);
        cardClients.addView(clientsListContainer);

        return sv;
    }

    // =========================================================================
    // Tab 2：设置（原保活栏 + 单例浏览器会话重置）
    // =========================================================================
    private View buildSettingsTab() {
        LinearLayout[] box = new LinearLayout[1];
        ScrollView sv = makeTabScroll(box);
        LinearLayout root = box[0];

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

        tvNotifState = new TextView(this);
        btnNotifPerm = makeSmallBtn("去开启", R.drawable.bg_btn_subtle, "#FFE69B");
        btnNotifPerm.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                requestNotificationPermission();
            }
        });
        cardKeepAlive.addView(buildPermRow("1. 前台服务通知权限", "显示实时状态栏保活通知", tvNotifState, btnNotifPerm));

        tvBatteryState = new TextView(this);
        btnBatteryPerm = makeSmallBtn("一键加白", R.drawable.bg_btn_jade, "#DCFFF8");
        btnBatteryPerm.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                requestIgnoreBatteryOptimization();
            }
        });
        cardKeepAlive.addView(buildPermRow("2. 忽略电池优化", "防止锁屏/息屏后断流杀服务", tvBatteryState, btnBatteryPerm));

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

        // 内置单例浏览器会话控制
        LinearLayout cardBrowserCtl = createCard("内置浏览器会话管理（单设备唯一连接）");
        root.addView(cardBrowserCtl);

        tvWebViewState = new TextView(this);
        tvWebViewState.setTextColor(Color.parseColor("#C8D8E4"));
        tvWebViewState.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        LinearLayout.LayoutParams wsLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        wsLp.bottomMargin = dp(8);
        tvWebViewState.setLayoutParams(wsLp);
        cardBrowserCtl.addView(tvWebViewState);

        Button btnResetWv = makeSmallBtn("重置内置浏览器会话（断开并清理缓存）", R.drawable.bg_btn_subtle, "#FFB8A8");
        btnResetWv.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(38)));
        btnResetWv.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                WebViewHolder.reset();
                refreshSettingsState();
                refreshStartTabState();
                Toast.makeText(MainActivity.this, "已重置内置浏览器会话", Toast.LENGTH_SHORT).show();
            }
        });
        cardBrowserCtl.addView(btnResetWv);

        return sv;
    }

    // =========================================================================
    // Tab 3：更新（版本检测 + 云端热同步 + 跳转 GitHub 仓库页）
    // =========================================================================
    private View buildUpdateTab() {
        LinearLayout[] box = new LinearLayout[1];
        ScrollView sv = makeTabScroll(box);
        LinearLayout root = box[0];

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
            ViewGroup.LayoutParams.MATCH_PARENT, dp(36));
        rbLp.topMargin = dp(8);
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

        // 卡片 2：GitHub 开源仓库与版本发布页入口
        LinearLayout cardRepo = createCard("项目开源仓库 · Releases 下载");
        root.addView(cardRepo);

        TextView tvRepoDesc = new TextView(this);
        tvRepoDesc.setText("启动器壳子版本：launcher_v2\n仓库地址：" + REPO_URL);
        tvRepoDesc.setTextColor(Color.parseColor("#B8CAD6"));
        tvRepoDesc.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        LinearLayout.LayoutParams rdLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        rdLp.bottomMargin = dp(8);
        tvRepoDesc.setLayoutParams(rdLp);
        cardRepo.addView(tvRepoDesc);

        LinearLayout repoBtnRow = new LinearLayout(this);
        repoBtnRow.setOrientation(LinearLayout.HORIZONTAL);

        Button btnOpenRepo = makeSmallBtn("跳转 GitHub 仓库页", R.drawable.bg_btn_jade, "#E6FFFB");
        btnOpenRepo.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                openExternalUrl(REPO_URL);
            }
        });

        Button btnOpenReleases = makeSmallBtn("查看 Releases 发布", R.drawable.bg_btn_subtle, "#FFE69B");
        btnOpenReleases.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                openExternalUrl(RELEASES_URL);
            }
        });

        addWeighted(repoBtnRow, btnOpenRepo, 1f, dp(8));
        addWeighted(repoBtnRow, btnOpenReleases, 1f, 0);
        cardRepo.addView(repoBtnRow);

        return sv;
    }

    private void openExternalUrl(String url) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            startActivity(i);
        } catch (Exception e) {
            Toast.makeText(this, "未找到可用的外部浏览器：" + url, Toast.LENGTH_LONG).show();
        }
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
        b.setPadding(dp(8), dp(4), dp(8), dp(4));
        b.setMinimumHeight(dp(34));
        b.setMinHeight(dp(34));
        return b;
    }

    private void addWeighted(LinearLayout row, View child, float weight, int rightMargin) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, dp(38), weight);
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
        actionBtn.setLayoutParams(new LinearLayout.LayoutParams(dp(82), dp(34)));
        row.addView(actionBtn);
        return row;
    }

    private int getInputPort() {
        try {
            if (etPort != null) {
                int p = Integer.parseInt(etPort.getText().toString().trim());
                if (p >= 1024 && p <= 65535) return p;
            }
        } catch (Exception ignored) {}
        return prefs().getInt(KEY_PORT, 3600);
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

    private void openGameBrowser(String rawUrl, boolean forceReload) {
        String url = normalizeUrl(rawUrl);
        if (url.isEmpty()) {
            url = "http://127.0.0.1:" + getInputPort();
            etUrl.setText(url);
        }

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
        intent.putExtra(GameBrowserActivity.EXTRA_FORCE_RELOAD, forceReload);
        intent.addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_SINGLE_TOP);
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
                if (!t.isEmpty() && !t.contains("sueenthear.github.io") && !list.contains(t) && list.size() < 6) {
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
            if (url.trim().isEmpty() || url.contains("sueenthear.github.io")) continue;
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
                    openGameBrowser(url, false);
                }
            });
            historyRow.addView(chip);
        }
    }

    private void showNicQrDialog(final LanAddressUtil.LanEntry entry) {
        try {
            final Bitmap bmp = QrCodeUtil.encodeQr(entry.url, dp(240));
            LinearLayout box = new LinearLayout(this);
            box.setOrientation(LinearLayout.VERTICAL);
            box.setGravity(Gravity.CENTER_HORIZONTAL);
            box.setBackgroundColor(Color.parseColor("#0D1526"));
            box.setPadding(dp(20), dp(18), dp(20), dp(14));

            TextView tvTitle = new TextView(this);
            tvTitle.setText(entry.kind + " · " + entry.name);
            tvTitle.setTextColor(Color.parseColor("#FFE69B"));
            tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f);
            tvTitle.setTypeface(Typeface.DEFAULT_BOLD);
            box.addView(tvTitle);

            TextView tvSub = new TextView(this);
            tvSub.setText("同局域网好友点「扫码链接」扫描下方二维码即可加入");
            tvSub.setTextColor(Color.parseColor("#9FB8C8"));
            tvSub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
            LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            slp.topMargin = dp(4);
            slp.bottomMargin = dp(12);
            tvSub.setLayoutParams(slp);
            box.addView(tvSub);

            ImageView iv = new ImageView(this);
            iv.setImageBitmap(bmp);
            iv.setBackgroundColor(Color.parseColor("#FFFDF5"));
            iv.setPadding(dp(8), dp(8), dp(8), dp(8));
            iv.setLayoutParams(new LinearLayout.LayoutParams(dp(248), dp(248)));
            box.addView(iv);

            TextView tvUrl = new TextView(this);
            tvUrl.setText(entry.url);
            tvUrl.setTextColor(Color.parseColor("#79F8E4"));
            tvUrl.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
            tvUrl.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
            tvUrl.setGravity(Gravity.CENTER);
            LinearLayout.LayoutParams ulp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            ulp.topMargin = dp(12);
            tvUrl.setLayoutParams(ulp);
            box.addView(tvUrl);

            new AlertDialog.Builder(this)
                .setView(box)
                .setPositiveButton("复制地址", new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface dialog, int which) {
                        ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                        if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("wuxia_lan_url", entry.url));
                        Toast.makeText(MainActivity.this, "已复制：" + entry.url, Toast.LENGTH_SHORT).show();
                    }
                })
                .setNegativeButton("关闭", null)
                .show();
        } catch (Exception ex) {
            Toast.makeText(this, "二维码生成失败：" + ex.getMessage(), Toast.LENGTH_SHORT).show();
        }
    }

    private void refreshLanList() {
        lanListContainer.removeAllViews();
        int port = WuxiaServerService.isRunning() ? WuxiaServerService.getActivePort() : getInputPort();
        List<LanAddressUtil.LanEntry> entries = LanAddressUtil.getLanAddresses(port);

        if (entries.isEmpty()) {
            TextView empty = new TextView(this);
            empty.setText("暂未检测到 Wi-Fi / 热点 IP（连接 Wi-Fi 或开启个人热点后点刷新；本机地址：http://127.0.0.1:" + port + "）");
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
            rLp.bottomMargin = dp(6);
            row.setLayoutParams(rLp);

            LinearLayout infoCol = new LinearLayout(this);
            infoCol.setOrientation(LinearLayout.VERTICAL);
            infoCol.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

            TextView tvUrl = new TextView(this);
            tvUrl.setText(e.url);
            tvUrl.setTextColor(Color.parseColor("#8BF9E8"));
            tvUrl.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
            tvUrl.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
            infoCol.addView(tvUrl);

            TextView tvMeta = new TextView(this);
            tvMeta.setText(e.kind + " · " + e.name);
            tvMeta.setTextColor(Color.parseColor("#A7B8C8"));
            tvMeta.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
            infoCol.addView(tvMeta);
            row.addView(infoCol);

            Button btnQr = makeSmallBtn("二维码", R.drawable.bg_btn_jade, "#E6FFFB");
            LinearLayout.LayoutParams qrLp = new LinearLayout.LayoutParams(dp(64), dp(32));
            qrLp.rightMargin = dp(5);
            btnQr.setLayoutParams(qrLp);
            btnQr.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    showNicQrDialog(e);
                }
            });
            row.addView(btnQr);

            Button btnCopy = makeSmallBtn("复制", R.drawable.bg_btn_subtle, "#FFE69B");
            btnCopy.setLayoutParams(new LinearLayout.LayoutParams(dp(52), dp(32)));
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

    private String formatUptime(int sec) {
        if (sec < 60) return sec + "秒";
        int m = sec / 60;
        int s = sec % 60;
        if (m < 60) return m + "分" + s + "秒";
        return (m / 60) + "时" + (m % 60) + "分";
    }

    private void refreshClientsList() {
        clientsListContainer.removeAllViews();
        if (!WuxiaServerService.isRunning()) {
            tvClientsSummary.setText("服务端未运行");
            TextView tv = new TextView(this);
            tv.setText("启动服务端后，此处将实时列出所有接入玩家的名称、状态、IP、设备信息并支持一键踢出。");
            tv.setTextColor(Color.parseColor("#8FA0B2"));
            tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
            clientsListContainer.addView(tv);
            return;
        }

        String raw = WuxiaServerService.getClientsJson();
        try {
            JSONArray arr = new JSONArray(raw != null && !raw.isEmpty() ? raw : "[]");
            tvClientsSummary.setText("在线接入：" + arr.length() + " 人 · 活跃房间：" + WuxiaServerService.getRoomCount() + " 个");
            if (arr.length() == 0) {
                TextView empty = new TextView(this);
                empty.setText("暂无玩家接入，可让好友扫描上方网卡二维码加入对弈。");
                empty.setTextColor(Color.parseColor("#9BA8B6"));
                empty.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
                clientsListContainer.addView(empty);
                return;
            }

            for (int i = 0; i < arr.length(); i++) {
                JSONObject c = arr.getJSONObject(i);
                final int cid = c.optInt("id", 0);
                final String name = c.optString("name", "访客#" + cid);
                String status = c.optString("status", "大厅待机");
                String weapon = c.optString("weapon", "");
                String ip = c.optString("ip", "未知IP");
                String device = c.optString("device", "未知设备");
                int uptime = c.optInt("uptimeSec", 0);

                LinearLayout row = new LinearLayout(this);
                row.setOrientation(LinearLayout.HORIZONTAL);
                row.setGravity(Gravity.CENTER_VERTICAL);
                row.setBackgroundResource(R.drawable.bg_input);
                row.setPadding(dp(10), dp(8), dp(8), dp(8));
                LinearLayout.LayoutParams rLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
                rLp.bottomMargin = dp(6);
                row.setLayoutParams(rLp);

                LinearLayout info = new LinearLayout(this);
                info.setOrientation(LinearLayout.VERTICAL);
                LinearLayout.LayoutParams iLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
                iLp.rightMargin = dp(8);
                info.setLayoutParams(iLp);

                TextView tvName = new TextView(this);
                tvName.setText("#" + cid + "  " + name + (weapon.isEmpty() ? "" : (" [" + weapon + "]")));
                tvName.setTextColor(Color.parseColor("#FFE69B"));
                tvName.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
                tvName.setTypeface(Typeface.DEFAULT_BOLD);
                info.addView(tvName);

                TextView tvStatus = new TextView(this);
                tvStatus.setText("状态：" + status + "  ·  在线 " + formatUptime(uptime));
                tvStatus.setTextColor(Color.parseColor(status.contains("对战中") ? "#6EF5DD" : "#CBE6E0"));
                tvStatus.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
                info.addView(tvStatus);

                TextView tvDev = new TextView(this);
                tvDev.setText("IP：" + ip + "  ·  设备：" + device);
                tvDev.setTextColor(Color.parseColor("#9EB2C4"));
                tvDev.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.8f);
                info.addView(tvDev);

                row.addView(info);

                Button btnKick = makeSmallBtn("踢出", R.drawable.bg_btn_primary, "#FFF4DC");
                btnKick.setLayoutParams(new LinearLayout.LayoutParams(dp(58), dp(34)));
                btnKick.setOnClickListener(new View.OnClickListener() {
                    @Override
                    public void onClick(View v) {
                        confirmKickClient(cid, name);
                    }
                });
                row.addView(btnKick);

                clientsListContainer.addView(row);
            }
        } catch (Exception ex) {
            tvClientsSummary.setText("在线用户读取失败");
        }
    }

    private void confirmKickClient(final int cid, final String name) {
        new AlertDialog.Builder(this)
            .setTitle("确认踢出用户")
            .setMessage("确定将「" + name + " (#" + cid + ")」请出本机局域网服务端吗？")
            .setPositiveButton("踢出", new DialogInterface.OnClickListener() {
                @Override
                public void onClick(DialogInterface dialog, int which) {
                    boolean ok = WuxiaServerService.kickClient(cid);
                    Toast.makeText(MainActivity.this,
                        ok ? ("已踢出 " + name + " (#" + cid + ")") : "该用户已离线",
                        Toast.LENGTH_SHORT).show();
                    refreshClientsList();
                    refreshTopBadge();
                }
            })
            .setNegativeButton("取消", null)
            .show();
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
        if (Build.VERSION.SDK_INT >= 33 && !hasNotifPermission()) {
            requestPermissions(new String[]{ Manifest.permission.POST_NOTIFICATIONS }, REQ_NOTIF_PERM);
            return;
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

    private void refreshTopBadge() {
        if (WuxiaServerService.isRunning()) {
            tvTopBadge.setText("● 本机服务运行中 :" + WuxiaServerService.getActivePort()
                + " · 在线 " + WuxiaServerService.getClientCount() + " 人 · 房间 " + WuxiaServerService.getRoomCount() + "（点此管理）");
            tvTopBadge.setTextColor(Color.parseColor("#6EF5DD"));
        } else {
            tvTopBadge.setText("launcher_v2 · 单例横屏引擎 · 本机服务端待启动");
            tvTopBadge.setTextColor(Color.parseColor("#9CC8C2"));
        }
    }

    private void refreshStartTabState() {
        String liveUrl = WebViewHolder.getCurrentUrl();
        if (liveUrl != null && !liveUrl.isEmpty()) {
            tvStartSessionTip.setText("● 已有活跃游戏会话：" + liveUrl + "（点「开始游戏」直接无缝回到对局）");
            tvStartSessionTip.setVisibility(View.VISIBLE);
        } else {
            tvStartSessionTip.setVisibility(View.GONE);
        }
        refreshHistoryChips();
    }

    private void refreshSettingsState() {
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

        String liveUrl = WebViewHolder.getCurrentUrl();
        tvWebViewState.setText(liveUrl != null && !liveUrl.isEmpty()
            ? ("当前复用 WebView 会话：" + liveUrl)
            : "当前无活跃内置浏览器页面（全局仅维持唯一实例）");
    }

    private void refreshAllStates() {
        refreshTopBadge();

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

        refreshStartTabState();
        refreshLanList();
        refreshClientsList();
        refreshSettingsState();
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
        tvCloudStatus.setText("正在测试云端连通性（版本通道 + 代码包通道）...");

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
                        sb.append("版本通道：").append(r.apiOk ? ("✓ 连通 (" + r.apiMs + "ms)") : ("✕ 不可达 (" + r.apiMs + "ms)")).append("\n");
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
