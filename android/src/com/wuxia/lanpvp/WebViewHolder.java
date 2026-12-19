package com.wuxia.lanpvp;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Color;
import android.os.Build;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.webkit.WebSettings;
import android.webkit.WebView;

/**
 * 全应用唯一 WebView 单例管理器
 * 彻底杜绝多次打开 GameBrowserActivity 产生多个后台 WebView 导致服务端在线人数累加的问题
 */
public final class WebViewHolder {

    private static WebView sWebView = null;
    private static String sCurrentUrl = null;
    private static boolean sOnErrorPage = false;

    private WebViewHolder() {}

    @SuppressLint("SetJavaScriptEnabled")
    public static synchronized WebView getOrCreate(Context context) {
        if (sWebView == null) {
            Context appCtx = context.getApplicationContext();
            WebView wv = new WebView(appCtx);
            wv.setBackgroundColor(Color.parseColor("#060911"));
            wv.setLayerType(View.LAYER_TYPE_HARDWARE, null);
            wv.setOverScrollMode(View.OVER_SCROLL_NEVER);
            wv.setScrollBarStyle(View.SCROLLBARS_INSIDE_OVERLAY);

            WebSettings s = wv.getSettings();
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
            // 在 UA 尾缀标明内置浏览器与机型，方便双端服务页精准展示设备信息
            String baseUa = s.getUserAgentString();
            String model = Build.MODEL != null ? Build.MODEL.replaceAll("[();]", "") : "Android";
            if (baseUa != null && !baseUa.contains("WuxiaLauncher")) {
                s.setUserAgentString(baseUa + " WuxiaLauncher/2.0 (" + model + ")");
            }
            sWebView = wv;
        }
        return sWebView;
    }

    public static synchronized void attachTo(ViewGroup container) {
        if (sWebView == null || container == null) return;
        ViewParent parent = sWebView.getParent();
        if (parent instanceof ViewGroup) {
            if (parent == container) return;
            ((ViewGroup) parent).removeView(sWebView);
        }
        container.addView(sWebView, new ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    public static synchronized void detachFrom(ViewGroup container) {
        if (sWebView == null || container == null) return;
        if (sWebView.getParent() == container) {
            container.removeView(sWebView);
        }
    }

    public static synchronized String getCurrentUrl() {
        return sCurrentUrl;
    }

    public static synchronized void setCurrentUrl(String url, boolean onErrorPage) {
        sCurrentUrl = url;
        sOnErrorPage = onErrorPage;
    }

    public static synchronized boolean isSameLiveUrl(String targetUrl) {
        if (sWebView == null || sOnErrorPage || sCurrentUrl == null || targetUrl == null) return false;
        return normalize(sCurrentUrl).equals(normalize(targetUrl));
    }

    private static String normalize(String u) {
        String t = u.trim();
        while (t.endsWith("/")) t = t.substring(0, t.length() - 1);
        return t;
    }

    public static synchronized void reset() {
        if (sWebView != null) {
            try {
                sWebView.stopLoading();
                sWebView.loadUrl("about:blank");
                sWebView.clearCache(true);
            } catch (Exception ignored) {}
        }
        sCurrentUrl = null;
        sOnErrorPage = false;
    }
}
