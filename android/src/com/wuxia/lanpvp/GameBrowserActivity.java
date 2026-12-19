package com.wuxia.lanpvp;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

/**
 * 剑影无双 v7.1 · 内置横屏全屏 WebView 小型浏览器
 * - 强制横屏 + 沉浸式隐藏状态栏与导航栏 + 全面屏刘海区域延展 + 屏幕常亮
 * - 完整启用 WebGL / 多点触控 / Web Audio / DOM Storage / HTTP 局域网明文连接
 * - 左侧边缘悬浮可拖拽微型按钮，点开可随时切换任意指定链接、刷新、后退或返回服务端控制台
 */
public class GameBrowserActivity extends Activity {

    public static final String EXTRA_URL = "target_url";

    private WebView webView;
    private ProgressBar progressBar;
    private LinearLayout topBar;
    private EditText etAddr;
    private TextView floatingBtn;
    private FrameLayout.LayoutParams floatingLp;
    private final Handler uiHandler = new Handler(Looper.getMainLooper());
    private String currentUrl;
    private long lastBackTs = 0L;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // 屏幕常亮 + 全面屏挖孔/刘海区域完全铺满
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }

        buildUi();
        enterImmersiveFullscreen();

        String initUrl = getIntent() != null ? getIntent().getStringExtra(EXTRA_URL) : null;
        if (initUrl == null || initUrl.trim().isEmpty()) {
            int p = WuxiaServerService.isRunning() ? WuxiaServerService.getActivePort() : 3600;
            initUrl = "http://127.0.0.1:" + p;
        }
        loadTargetUrl(initUrl);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent != null) {
            String u = intent.getStringExtra(EXTRA_URL);
            if (u != null && !u.trim().isEmpty()) {
                loadTargetUrl(u);
            }
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) enterImmersiveFullscreen();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
        enterImmersiveFullscreen();
    }

    @Override
    protected void onPause() {
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private int dp(int v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    @SuppressWarnings("deprecation")
    private void enterImmersiveFullscreen() {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            WindowInsetsController ctrl = getWindow().getInsetsController();
            if (ctrl != null) {
                ctrl.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                ctrl.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            View decor = getWindow().getDecorView();
            decor.setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_FULLSCREEN
            );
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void buildUi() {
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#060911"));

        // 1. 全屏 WebView
        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#060911"));
        webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setScrollBarStyle(View.SCROLLBARS_INSIDE_OVERLAY);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setAllowFileAccess(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        if (Build.VERSION.SDK_INT >= 21) {
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        }

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (progressBar != null) {
                    progressBar.setProgress(newProgress);
                    progressBar.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE);
                }
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request != null ? request.getUrl() : null;
                if (uri == null) return false;
                String scheme = uri.getScheme();
                if ("wuxia".equalsIgnoreCase(scheme)) {
                    if ("local-server".equalsIgnoreCase(uri.getHost())) {
                        startLocalServerAndOpen();
                    }
                    return true;
                }
                if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme) || "file".equalsIgnoreCase(scheme)) {
                    return false; // 全部在内置 WebView 中打开
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (url != null && !url.startsWith("data:") && !url.startsWith("about:")) {
                    currentUrl = url;
                    if (etAddr != null && !etAddr.hasFocus()) {
                        etAddr.setText(url);
                    }
                    MainActivity.saveUrlHistory(GameBrowserActivity.this, url);
                }
                enterImmersiveFullscreen();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    String failedUrl = request.getUrl() != null ? request.getUrl().toString() : currentUrl;
                    String desc = (Build.VERSION.SDK_INT >= 23 && error != null && error.getDescription() != null)
                        ? error.getDescription().toString() : "无法连接到目标地址";
                    showFriendlyErrorPage(failedUrl, desc);
                }
            }
        });

        root.addView(webView, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // 2. 顶部极细加载进度条
        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setVisibility(View.GONE);
        root.addView(progressBar, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, dp(3), Gravity.TOP));

        // 3. 折叠式顶部悬浮地址栏（默认隐藏，点击边缘「🌐」展开，随时切换任意链接）
        topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(Color.parseColor("#EA09101E"));
        topBar.setPadding(dp(10), dp(6), dp(10), dp(6));
        topBar.setVisibility(View.GONE);

        Button btnBack = makeBarBtn("←");
        btnBack.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                if (webView != null && webView.canGoBack()) webView.goBack();
            }
        });
        topBar.addView(btnBack);

        Button btnReload = makeBarBtn("↻");
        btnReload.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                if (webView != null) webView.reload();
                toggleTopBar(false);
            }
        });
        topBar.addView(btnReload);

        etAddr = new EditText(this);
        etAddr.setBackgroundResource(R.drawable.bg_input);
        etAddr.setTextColor(Color.parseColor("#F5F0E4"));
        etAddr.setHintTextColor(Color.parseColor("#7A8FA4"));
        etAddr.setHint("输入任意链接 http://192.168.x.x:3600");
        etAddr.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        etAddr.setSingleLine(true);
        etAddr.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        etAddr.setImeOptions(EditorInfo.IME_ACTION_GO);
        etAddr.setPadding(dp(8), dp(4), dp(8), dp(4));
        etAddr.setOnEditorActionListener(new TextView.OnEditorActionListener() {
            @Override
            public boolean onEditorAction(TextView v, int actionId, KeyEvent event) {
                if (actionId == EditorInfo.IME_ACTION_GO || actionId == EditorInfo.IME_ACTION_DONE) {
                    loadTargetUrl(etAddr.getText().toString());
                    toggleTopBar(false);
                    return true;
                }
                return false;
            }
        });
        LinearLayout.LayoutParams addrLp = new LinearLayout.LayoutParams(0, dp(34), 1f);
        addrLp.leftMargin = dp(4);
        addrLp.rightMargin = dp(4);
        etAddr.setLayoutParams(addrLp);
        topBar.addView(etAddr);

        Button btnGo = makeBarBtn("前往");
        btnGo.setBackgroundResource(R.drawable.bg_btn_jade);
        btnGo.setTextColor(Color.parseColor("#E6FFFB"));
        btnGo.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                loadTargetUrl(etAddr.getText().toString());
                toggleTopBar(false);
            }
        });
        topBar.addView(btnGo);

        Button btnLocal = makeBarBtn("本机");
        btnLocal.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                toggleTopBar(false);
                startLocalServerAndOpen();
            }
        });
        topBar.addView(btnLocal);

        Button btnOnline = makeBarBtn("单机");
        btnOnline.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                loadTargetUrl(MainActivity.DEFAULT_ONLINE_URL);
                toggleTopBar(false);
            }
        });
        topBar.addView(btnOnline);

        Button btnConsole = makeBarBtn("控制台");
        btnConsole.setTextColor(Color.parseColor("#FFE69B"));
        btnConsole.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                toggleTopBar(false);
                Intent i = new Intent(GameBrowserActivity.this, MainActivity.class);
                i.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
                startActivity(i);
            }
        });
        topBar.addView(btnConsole);

        Button btnHide = makeBarBtn("收起");
        btnHide.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                toggleTopBar(false);
            }
        });
        topBar.addView(btnHide);

        root.addView(topBar, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP));

        // 4. 左侧中段极小可拖拽浏览器入口胶囊（位于顶部血条与左下摇杆之间的完全空白区）
        floatingBtn = new TextView(this);
        floatingBtn.setText("链");
        floatingBtn.setGravity(Gravity.CENTER);
        floatingBtn.setTextColor(Color.parseColor("#D6FFF8"));
        floatingBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        floatingBtn.setTypeface(Typeface.DEFAULT_BOLD);
        floatingBtn.setBackgroundResource(R.drawable.bg_pill);
        floatingBtn.setAlpha(0.72f);

        floatingLp = new FrameLayout.LayoutParams(dp(34), dp(34));
        floatingLp.gravity = Gravity.TOP | Gravity.START;
        floatingLp.leftMargin = dp(6);
        floatingLp.topMargin = Math.round(getResources().getDisplayMetrics().heightPixels * 0.44f);
        floatingBtn.setLayoutParams(floatingLp);

        floatingBtn.setOnTouchListener(new View.OnTouchListener() {
            private int startL, startT;
            private float downX, downY;
            private boolean dragged;

            @Override
            public boolean onTouch(View v, MotionEvent e) {
                switch (e.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        startL = floatingLp.leftMargin;
                        startT = floatingLp.topMargin;
                        downX = e.getRawX();
                        downY = e.getRawY();
                        dragged = false;
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        int dx = Math.round(e.getRawX() - downX);
                        int dy = Math.round(e.getRawY() - downY);
                        if (Math.abs(dx) > dp(6) || Math.abs(dy) > dp(6)) dragged = true;
                        if (dragged) {
                            int maxW = Math.max(0, root.getWidth() - dp(38));
                            int maxH = Math.max(0, root.getHeight() - dp(38));
                            floatingLp.leftMargin = Math.max(0, Math.min(maxW, startL + dx));
                            floatingLp.topMargin = Math.max(0, Math.min(maxH, startT + dy));
                            floatingBtn.setLayoutParams(floatingLp);
                        }
                        return true;
                    case MotionEvent.ACTION_UP:
                        if (!dragged) {
                            toggleTopBar(topBar.getVisibility() != View.VISIBLE);
                        }
                        return true;
                }
                return false;
            }
        });
        root.addView(floatingBtn);

        setContentView(root);
    }

    private Button makeBarBtn(String text) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setBackgroundResource(R.drawable.bg_btn_subtle);
        b.setTextColor(Color.parseColor("#E6F2F0"));
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        b.setPadding(dp(8), dp(2), dp(8), dp(2));
        b.setMinimumWidth(dp(36));
        b.setMinWidth(dp(36));
        b.setMinimumHeight(dp(32));
        b.setMinHeight(dp(32));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, dp(32));
        lp.leftMargin = dp(3);
        b.setLayoutParams(lp);
        return b;
    }

    private void toggleTopBar(boolean show) {
        topBar.setVisibility(show ? View.VISIBLE : View.GONE);
        if (show) {
            if (currentUrl != null) etAddr.setText(currentUrl);
            floatingBtn.setAlpha(1.0f);
        } else {
            hideKeyboard();
            floatingBtn.setAlpha(0.72f);
            enterImmersiveFullscreen();
        }
    }

    private void hideKeyboard() {
        try {
            InputMethodManager imm = (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
            if (imm != null && etAddr != null) imm.hideSoftInputFromWindow(etAddr.getWindowToken(), 0);
        } catch (Exception ignored) {}
    }

    private void loadTargetUrl(String raw) {
        if (webView == null) return;
        String u = raw != null ? raw.trim() : "";
        if (u.isEmpty()) return;
        if (!u.startsWith("http://") && !u.startsWith("https://") && !u.startsWith("file://")) {
            u = "http://" + u;
        }
        final String finalUrl = u;
        currentUrl = finalUrl;
        if (etAddr != null) etAddr.setText(finalUrl);
        MainActivity.saveUrlHistory(this, finalUrl);

        boolean isLocal = finalUrl.startsWith("http://127.0.0.1") || finalUrl.startsWith("http://localhost");
        if (isLocal && !WuxiaServerService.isRunning()) {
            waitForLocalServerAndLoad(finalUrl, 24);
        } else {
            webView.loadUrl(finalUrl);
        }
    }

    private void waitForLocalServerAndLoad(final String url, final int retriesLeft) {
        if (webView == null) return;
        if (WuxiaServerService.isRunning() || retriesLeft <= 0) {
            webView.loadUrl(url);
            return;
        }
        uiHandler.postDelayed(new Runnable() {
            @Override
            public void run() {
                waitForLocalServerAndLoad(url, retriesLeft - 1);
            }
        }, 120);
    }

    private void startLocalServerAndOpen() {
        int port = WuxiaServerService.isRunning()
            ? WuxiaServerService.getActivePort()
            : getSharedPreferences(MainActivity.PREFS_NAME, MODE_PRIVATE).getInt(MainActivity.KEY_PORT, 3600);
        if (!WuxiaServerService.isRunning()) {
            Intent si = new Intent(this, WuxiaServerService.class);
            si.setAction(WuxiaServerService.ACTION_START);
            si.putExtra(WuxiaServerService.EXTRA_PORT, port);
            si.putExtra(WuxiaServerService.EXTRA_WANT_OVERLAY, true);
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(si);
            else startService(si);
            Toast.makeText(this, "正在启动本地 127.0.0.1:" + port + " 服务端...", Toast.LENGTH_SHORT).show();
        }
        loadTargetUrl("http://127.0.0.1:" + port);
    }

    private void showFriendlyErrorPage(String url, String desc) {
        String safeUrl = url != null ? url.replace("<", "&lt;").replace(">", "&gt;") : "";
        String safeDesc = desc != null ? desc.replace("<", "&lt;").replace(">", "&gt;") : "";
        int localPort = WuxiaServerService.isRunning()
            ? WuxiaServerService.getActivePort()
            : getSharedPreferences(MainActivity.PREFS_NAME, MODE_PRIVATE).getInt(MainActivity.KEY_PORT, 3600);
        String html = "<!DOCTYPE html><html><head><meta charset='utf-8'>"
            + "<meta name='viewport' content='width=device-width,initial-scale=1'>"
            + "<style>body{margin:0;background:#070b14;color:#f0ece2;font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;text-align:center;}"
            + ".box{max-width:460px;padding:22px 26px;background:#101829;border:1px solid #e8c36a88;border-radius:8px;}"
            + "h2{color:#ffe69b;margin:0 0 8px;font-size:20px;}p{color:#b7cbd4;font-size:13px;line-height:1.6;word-break:break-all;}"
            + "a{display:inline-block;margin:8px 6px 0;padding:9px 18px;border-radius:5px;text-decoration:none;font-weight:700;font-size:13px;}"
            + ".b1{background:#1d6a66;color:#e6fffb;border:1px solid #79f8e4;}.b2{background:#9c2828;color:#fff4dc;border:1px solid #ffd485;}</style></head>"
            + "<body><div class='box'><h2>暂未连上目标地址</h2>"
            + "<p>" + safeUrl + "<br><span style='color:#ff9b85'>" + safeDesc + "</span></p>"
            + "<p>网络不通或目标主机未开启时，可直接游玩本机内置 127.0.0.1:" + localPort + " 服务端（离线单人/局域网建房均可）；也可点左侧「链」按钮切换链接。</p>"
            + "<a class='b1' href='" + safeUrl + "'>重新加载</a>"
            + "<a class='b2' href='wuxia://local-server'>游玩本地 127.0.0.1 服务端</a>"
            + "</div></body></html>";
        if (webView != null) {
            webView.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (topBar != null && topBar.getVisibility() == View.VISIBLE) {
            toggleTopBar(false);
            return;
        }
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        long now = System.currentTimeMillis();
        if (now - lastBackTs < 2000) {
            finish();
        } else {
            lastBackTs = now;
            Toast.makeText(this, "再按一次返回服务端控制台（点左侧「链」可换链接）", Toast.LENGTH_SHORT).show();
        }
    }
}
