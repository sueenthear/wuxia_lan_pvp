package com.wuxia.lanpvp;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.List;

/**
 * 剑影无双 v7.1 · Android 前台保活服务
 * - 托管 60Hz 权威局域网服务端 (WuxiaHttpWsServer + Rhino)
 * - 常驻前台通知 + CPU Partial WakeLock + Wi-Fi HighPerf Lock 防锁屏断流
 * - 可拖拽前台悬浮窗保活胶囊 (SYSTEM_ALERT_WINDOW)，点击展开快捷操作菜单
 */
public class WuxiaServerService extends Service {

    public static final String ACTION_START = "com.wuxia.lanpvp.action.START";
    public static final String ACTION_RESTART = "com.wuxia.lanpvp.action.RESTART";
    public static final String ACTION_STOP = "com.wuxia.lanpvp.action.STOP";
    public static final String ACTION_SHOW_OVERLAY = "com.wuxia.lanpvp.action.SHOW_OVERLAY";
    public static final String ACTION_HIDE_OVERLAY = "com.wuxia.lanpvp.action.HIDE_OVERLAY";
    public static final String EXTRA_PORT = "port";
    public static final String EXTRA_WANT_OVERLAY = "want_overlay";

    private static final String CHANNEL_ID = "wuxia_lan_server_channel";
    private static final int NOTIF_ID = 7101;

    public interface ServiceUiListener {
        void onServiceStateChanged();
    }

    private static volatile boolean sRunning = false;
    private static volatile int sPort = 3600;
    private static volatile int sClients = 0;
    private static volatile int sRooms = 0;
    private static volatile boolean sOverlayVisible = false;
    private static volatile String sLastError = "";
    private static volatile ServiceUiListener sUiListener = null;
    private static volatile WuxiaServerService sInstance = null;

    public static boolean isRunning() { return sRunning; }
    public static int getActivePort() { return sPort; }
    public static int getClientCount() { return sClients; }
    public static int getRoomCount() { return sRooms; }
    public static boolean isOverlayVisible() { return sOverlayVisible; }
    public static String getLastError() { return sLastError; }
    public static void setUiListener(ServiceUiListener l) { sUiListener = l; }

    public static String getClientsJson() {
        WuxiaServerService inst = sInstance;
        if (inst == null || inst.server == null || !sRunning) return "[]";
        return inst.server.getClientsJson();
    }

    public static boolean kickClient(int clientId) {
        WuxiaServerService inst = sInstance;
        if (inst == null || inst.server == null || !sRunning) return false;
        return inst.server.kickClient(clientId, "你已被服务端管理员请出服务器");
    }

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private WuxiaHttpWsServer server;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;

    private WindowManager windowManager;
    private View overlayRoot;
    private WindowManager.LayoutParams overlayParams;
    private TextView overlayBadgeText;
    private LinearLayout overlayMenuPanel;
    private boolean overlayExpanded = false;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        sInstance = this;
        createNotificationChannel();
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_START;

        if (ACTION_STOP.equals(action)) {
            stopServerInternal();
            stopSelf();
            return START_NOT_STICKY;
        }

        if (ACTION_HIDE_OVERLAY.equals(action)) {
            hideFloatingWindow();
            notifyUi();
            return sRunning ? START_STICKY : START_NOT_STICKY;
        }

        if (ACTION_SHOW_OVERLAY.equals(action)) {
            if (sRunning) {
                showFloatingWindow();
                notifyUi();
                return START_STICKY;
            }
            return START_NOT_STICKY;
        }

        final int targetPort = intent != null ? intent.getIntExtra(EXTRA_PORT, sPort) : sPort;
        final boolean wantOverlay = intent == null || intent.getBooleanExtra(EXTRA_WANT_OVERLAY, true);
        final boolean forceRestart = ACTION_RESTART.equals(action);

        // Android 8+/14+ 必须在 onStartCommand 立即调用 startForeground，避免超时异常
        sPort = targetPort;
        startAsForeground(buildNotification("正在启动 60Hz 权威服务端..."));

        if (!forceRestart && server != null && server.isRunning() && server.getPort() == targetPort) {
            if (wantOverlay) showFloatingWindow();
            updateNotification();
            notifyUi();
            return START_STICKY;
        }

        stopServerOnly();
        startServerAsync(targetPort, wantOverlay);
        return START_STICKY;
    }

    private void startAsForeground(Notification notif) {
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } else {
            startForeground(NOTIF_ID, notif);
        }
    }

    private void startServerAsync(final int port, final boolean wantOverlay) {
        sLastError = "";
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    acquireLocks();
                    final AssetManager am = getAssets();
                    AssetProvider builtinProvider = new AssetProvider() {
                        @Override
                        public byte[] readAsset(String assetPath) throws IOException {
                            InputStream is = null;
                            try {
                                is = am.open(assetPath);
                                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                                byte[] buf = new byte[8192];
                                int n;
                                while ((n = is.read(buf)) != -1) {
                                    bos.write(buf, 0, n);
                                }
                                return bos.toByteArray();
                            } finally {
                                if (is != null) try { is.close(); } catch (IOException ignored) {}
                            }
                        }
                    };
                    // 优先读取已云端热同步的代码目录，未同步文件自动回退 APK 内置版本
                    File syncDir = new File(getFilesDir(), "game_sync");
                    AssetProvider provider = CloudSyncManager.createLayeredAssets(syncDir, builtinProvider);

                    WuxiaHttpWsServer srv = new WuxiaHttpWsServer(port, provider, new WuxiaHttpWsServer.StatusListener() {
                        @Override
                        public void onStatusChanged(final boolean running, final int p, final int clients, final int rooms) {
                            sRunning = running;
                            sPort = p;
                            sClients = clients;
                            sRooms = rooms;
                            mainHandler.post(new Runnable() {
                                @Override
                                public void run() {
                                    if (running) {
                                        updateNotification();
                                        updateOverlayText();
                                    }
                                    notifyUi();
                                }
                            });
                        }
                    });
                    srv.start();
                    server = srv;
                    sRunning = true;
                    sPort = port;

                    mainHandler.post(new Runnable() {
                        @Override
                        public void run() {
                            updateNotification();
                            if (wantOverlay) {
                                showFloatingWindow();
                            }
                            notifyUi();
                        }
                    });
                } catch (final Exception ex) {
                    sRunning = false;
                    sLastError = ex.getMessage() != null ? ex.getMessage() : ex.getClass().getSimpleName();
                    releaseLocks();
                    mainHandler.post(new Runnable() {
                        @Override
                        public void run() {
                            Toast.makeText(WuxiaServerService.this, "服务端启动失败：" + sLastError, Toast.LENGTH_LONG).show();
                            notifyUi();
                            stopForeground(true);
                            stopSelf();
                        }
                    });
                }
            }
        }, "Wuxia-Server-Boot").start();
    }

    private void stopServerOnly() {
        if (server != null) {
            try { server.stop(); } catch (Exception ignored) {}
            server = null;
        }
        sRunning = false;
        sClients = 0;
        sRooms = 0;
        releaseLocks();
    }

    private void stopServerInternal() {
        hideFloatingWindow();
        stopServerOnly();
        try {
            stopForeground(true);
        } catch (Exception ignored) {}
        notifyUi();
    }

    @Override
    public void onDestroy() {
        stopServerInternal();
        if (sInstance == this) sInstance = null;
        super.onDestroy();
    }

    private void acquireLocks() {
        try {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            if (pm != null && wakeLock == null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "WuxiaLanPvp::ServerWakeLock");
                wakeLock.setReferenceCounted(false);
                wakeLock.acquire();
            }
        } catch (Exception ignored) {}
        try {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null && wifiLock == null) {
                int mode = Build.VERSION.SDK_INT >= 29
                    ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                    : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                wifiLock = wm.createWifiLock(mode, "WuxiaLanPvp::WifiLock");
                wifiLock.setReferenceCounted(false);
                wifiLock.acquire();
            }
        } catch (Exception ignored) {}
    }

    private void releaseLocks() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (Exception ignored) {}
        wakeLock = null;
        try {
            if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
        } catch (Exception ignored) {}
        wifiLock = null;
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "剑影无双 60Hz 局域网服务端保活",
                NotificationManager.IMPORTANCE_LOW
            );
            ch.setDescription("保持局域网双人对弈服务端在后台稳定运行不掉线");
            ch.setShowBadge(false);
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.createNotificationChannel(ch);
        }
    }

    private String getPrimaryLanUrl() {
        List<LanAddressUtil.LanEntry> list = LanAddressUtil.getLanAddresses(sPort);
        if (!list.isEmpty()) return list.get(0).url;
        return "http://127.0.0.1:" + sPort;
    }

    private Notification buildNotification(String text) {
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) piFlags |= PendingIntent.FLAG_IMMUTABLE;

        Intent openMain = new Intent(this, MainActivity.class);
        openMain.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent piMain = PendingIntent.getActivity(this, 1, openMain, piFlags);

        Intent openGame = new Intent(this, GameBrowserActivity.class);
        openGame.putExtra(GameBrowserActivity.EXTRA_URL, "http://127.0.0.1:" + sPort);
        openGame.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent piGame = PendingIntent.getActivity(this, 2, openGame, piFlags);

        Intent stopIntent = new Intent(this, WuxiaServerService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent piStop = PendingIntent.getService(this, 3, stopIntent, piFlags);

        Notification.Builder b = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);

        b.setSmallIcon(android.R.drawable.ic_media_play)
         .setContentTitle("剑影无双服务端运行中 · :" + sPort)
         .setContentText(text)
         .setOngoing(true)
         .setContentIntent(piMain)
         .addAction(android.R.drawable.ic_menu_view, "横屏游戏", piGame)
         .addAction(android.R.drawable.ic_menu_close_clear_cancel, "停止", piStop);

        return b.build();
    }

    private void updateNotification() {
        try {
            String summary = getPrimaryLanUrl() + " · 在线 " + sClients + " 人 · " + sRooms + " 房";
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIF_ID, buildNotification(summary));
        } catch (Exception ignored) {}
    }

    public static boolean canDrawOverlays(Context ctx) {
        return Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(ctx);
    }

    private int dp(int v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private void showFloatingWindow() {
        if (!canDrawOverlays(this) || windowManager == null) {
            sOverlayVisible = false;
            return;
        }
        if (overlayRoot != null) {
            updateOverlayText();
            sOverlayVisible = true;
            return;
        }

        try {
            LinearLayout root = new LinearLayout(this);
            root.setOrientation(LinearLayout.VERTICAL);

            // 悬浮保活胶囊主体
            LinearLayout pill = new LinearLayout(this);
            pill.setOrientation(LinearLayout.HORIZONTAL);
            pill.setGravity(Gravity.CENTER_VERTICAL);
            pill.setBackgroundResource(R.drawable.bg_pill);
            pill.setPadding(dp(10), dp(6), dp(10), dp(6));

            overlayBadgeText = new TextView(this);
            overlayBadgeText.setTextColor(Color.parseColor("#E6FFF8"));
            overlayBadgeText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
            overlayBadgeText.setTypeface(Typeface.DEFAULT_BOLD);
            pill.addView(overlayBadgeText);
            root.addView(pill);

            // 点击胶囊后展开的快捷操作菜单
            overlayMenuPanel = new LinearLayout(this);
            overlayMenuPanel.setOrientation(LinearLayout.VERTICAL);
            overlayMenuPanel.setBackgroundResource(R.drawable.bg_card);
            overlayMenuPanel.setPadding(dp(8), dp(6), dp(8), dp(6));
            LinearLayout.LayoutParams mp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            mp.topMargin = dp(4);
            overlayMenuPanel.setLayoutParams(mp);
            overlayMenuPanel.setVisibility(View.GONE);

            overlayMenuPanel.addView(makeOverlayAction("横屏进入本机对弈", "#79F8E4", new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    toggleOverlayMenu(false);
                    Intent i = new Intent(WuxiaServerService.this, GameBrowserActivity.class);
                    i.putExtra(GameBrowserActivity.EXTRA_URL, "http://127.0.0.1:" + sPort);
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                    startActivity(i);
                }
            }));
            overlayMenuPanel.addView(makeOverlayAction("复制局域网地址", "#FFE69B", new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    toggleOverlayMenu(false);
                    String url = getPrimaryLanUrl();
                    ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                    if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("wuxia_lan_url", url));
                    Toast.makeText(WuxiaServerService.this, "已复制：" + url, Toast.LENGTH_SHORT).show();
                }
            }));
            overlayMenuPanel.addView(makeOverlayAction("打开服务端控制台", "#DBE7F5", new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    toggleOverlayMenu(false);
                    Intent i = new Intent(WuxiaServerService.this, MainActivity.class);
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                    startActivity(i);
                }
            }));
            overlayMenuPanel.addView(makeOverlayAction("隐藏悬浮窗", "#B8C4D4", new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    hideFloatingWindow();
                    notifyUi();
                }
            }));
            overlayMenuPanel.addView(makeOverlayAction("停止服务端", "#FF8B7B", new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    stopServerInternal();
                    stopSelf();
                }
            }));
            root.addView(overlayMenuPanel);

            int type = Build.VERSION.SDK_INT >= 26
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

            overlayParams = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                type,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT
            );
            overlayParams.gravity = Gravity.TOP | Gravity.START;
            overlayParams.x = dp(10);
            overlayParams.y = dp(96);

            pill.setOnTouchListener(new View.OnTouchListener() {
                private int startX, startY;
                private float downRawX, downRawY;
                private boolean dragged;

                @Override
                public boolean onTouch(View v, MotionEvent e) {
                    switch (e.getAction()) {
                        case MotionEvent.ACTION_DOWN:
                            startX = overlayParams.x;
                            startY = overlayParams.y;
                            downRawX = e.getRawX();
                            downRawY = e.getRawY();
                            dragged = false;
                            return true;
                        case MotionEvent.ACTION_MOVE:
                            int dx = Math.round(e.getRawX() - downRawX);
                            int dy = Math.round(e.getRawY() - downRawY);
                            if (Math.abs(dx) > dp(6) || Math.abs(dy) > dp(6)) dragged = true;
                            if (dragged && overlayRoot != null) {
                                overlayParams.x = Math.max(0, startX + dx);
                                overlayParams.y = Math.max(0, startY + dy);
                                try { windowManager.updateViewLayout(overlayRoot, overlayParams); } catch (Exception ignored) {}
                            }
                            return true;
                        case MotionEvent.ACTION_UP:
                            if (!dragged) {
                                toggleOverlayMenu(!overlayExpanded);
                            }
                            return true;
                    }
                    return false;
                }
            });

            windowManager.addView(root, overlayParams);
            overlayRoot = root;
            overlayExpanded = false;
            sOverlayVisible = true;
            updateOverlayText();
        } catch (Exception ex) {
            overlayRoot = null;
            sOverlayVisible = false;
        }
    }

    private TextView makeOverlayAction(String label, String hexColor, View.OnClickListener listener) {
        TextView tv = new TextView(this);
        tv.setText(label);
        tv.setTextColor(Color.parseColor(hexColor));
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        tv.setPadding(dp(8), dp(6), dp(8), dp(6));
        tv.setOnClickListener(listener);
        return tv;
    }

    private void toggleOverlayMenu(boolean open) {
        overlayExpanded = open;
        if (overlayMenuPanel != null) {
            overlayMenuPanel.setVisibility(open ? View.VISIBLE : View.GONE);
        }
    }

    private void updateOverlayText() {
        if (overlayBadgeText != null) {
            overlayBadgeText.setText("● 剑影 :" + sPort + " · " + sClients + "人");
        }
    }

    private void hideFloatingWindow() {
        if (overlayRoot != null && windowManager != null) {
            try { windowManager.removeView(overlayRoot); } catch (Exception ignored) {}
        }
        overlayRoot = null;
        overlayBadgeText = null;
        overlayMenuPanel = null;
        overlayExpanded = false;
        sOverlayVisible = false;
    }

    private void notifyUi() {
        ServiceUiListener l = sUiListener;
        if (l != null) {
            mainHandler.post(new Runnable() {
                @Override
                public void run() {
                    ServiceUiListener cur = sUiListener;
                    if (cur != null) cur.onServiceStateChanged();
                }
            });
        }
    }
}
