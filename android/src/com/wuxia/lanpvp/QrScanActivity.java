package com.wuxia.lanpvp;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.hardware.Camera;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.io.InputStream;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 剑影无双 · 二维码扫描页（支持摄像头实时扫码 + 本机相册选图识别）
 */
@SuppressWarnings("deprecation")
public class QrScanActivity extends Activity implements SurfaceHolder.Callback {

    public static final String EXTRA_RESULT_URL = "qr_result_url";
    public static final String EXTRA_GALLERY_ONLY = "gallery_only";
    private static final int REQ_CAMERA_PERM = 7201;
    private static final int REQ_PICK_IMAGE = 7202;

    private SurfaceView surfaceView;
    private SurfaceHolder surfaceHolder;
    private TextView tvHint;
    private Button btnFlash;
    private Camera camera;
    private boolean flashOn = false;
    private boolean surfaceReady = false;
    private final AtomicBoolean decoding = new AtomicBoolean(false);
    private volatile boolean finished = false;
    private long lastDecodeTs = 0L;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        buildUi();

        if (getIntent() != null && getIntent().getBooleanExtra(EXTRA_GALLERY_ONLY, false)) {
            openGalleryPicker();
            return;
        }
        ensureCameraPermissionAndStart();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (surfaceReady && hasCameraPermission() && camera == null) {
            startCameraPreview();
        }
    }

    @Override
    protected void onPause() {
        stopCameraPreview();
        super.onPause();
    }

    private int dp(int v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private void buildUi() {
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#060911"));

        surfaceView = new SurfaceView(this);
        surfaceHolder = surfaceView.getHolder();
        surfaceHolder.addCallback(this);
        root.addView(surfaceView, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // 中央扫描取景框
        View frameBox = new View(this);
        frameBox.setBackgroundResource(R.drawable.bg_input);
        frameBox.setAlpha(0.75f);
        FrameLayout.LayoutParams fbLp = new FrameLayout.LayoutParams(dp(240), dp(240), Gravity.CENTER);
        root.addView(frameBox, fbLp);

        // 顶部标题与返回
        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(Color.parseColor("#CC070B14"));
        topBar.setPadding(dp(12), dp(14), dp(12), dp(12));

        Button btnBack = new Button(this);
        btnBack.setText("返回");
        btnBack.setAllCaps(false);
        btnBack.setBackgroundResource(R.drawable.bg_btn_subtle);
        btnBack.setTextColor(Color.parseColor("#F0ECE2"));
        btnBack.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        btnBack.setLayoutParams(new LinearLayout.LayoutParams(dp(64), dp(36)));
        btnBack.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                finish();
            }
        });
        topBar.addView(btnBack);

        TextView tvTitle = new TextView(this);
        tvTitle.setText("扫码加入局域网对弈");
        tvTitle.setTextColor(Color.parseColor("#FFE69B"));
        tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f);
        tvTitle.setTypeface(Typeface.DEFAULT_BOLD);
        tvTitle.setGravity(Gravity.CENTER);
        topBar.addView(tvTitle, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        btnFlash = new Button(this);
        btnFlash.setText("闪光灯");
        btnFlash.setAllCaps(false);
        btnFlash.setBackgroundResource(R.drawable.bg_btn_subtle);
        btnFlash.setTextColor(Color.parseColor("#9BF7E8"));
        btnFlash.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        btnFlash.setLayoutParams(new LinearLayout.LayoutParams(dp(72), dp(36)));
        btnFlash.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                toggleFlash();
            }
        });
        topBar.addView(btnFlash);

        root.addView(topBar, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP));

        // 底部提示 + 相册选图按钮
        LinearLayout bottomBar = new LinearLayout(this);
        bottomBar.setOrientation(LinearLayout.VERTICAL);
        bottomBar.setGravity(Gravity.CENTER_HORIZONTAL);
        bottomBar.setBackgroundColor(Color.parseColor("#D8070B14"));
        bottomBar.setPadding(dp(18), dp(14), dp(18), dp(22));

        tvHint = new TextView(this);
        tvHint.setText("对准服务端页面中的网卡二维码，或从本机相册选择二维码图片");
        tvHint.setTextColor(Color.parseColor("#D2E6E2"));
        tvHint.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        tvHint.setGravity(Gravity.CENTER);
        bottomBar.addView(tvHint);

        Button btnGallery = new Button(this);
        btnGallery.setText("从本机相册选择二维码图片");
        btnGallery.setAllCaps(false);
        btnGallery.setBackgroundResource(R.drawable.bg_btn_jade);
        btnGallery.setTextColor(Color.parseColor("#E8FFFB"));
        btnGallery.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        btnGallery.setTypeface(Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams glp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, dp(44));
        glp.topMargin = dp(12);
        btnGallery.setLayoutParams(glp);
        btnGallery.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                openGalleryPicker();
            }
        });
        bottomBar.addView(btnGallery);

        root.addView(bottomBar, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));

        setContentView(root);
    }

    private boolean hasCameraPermission() {
        return Build.VERSION.SDK_INT < 23 || checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
    }

    private void ensureCameraPermissionAndStart() {
        if (hasCameraPermission()) {
            if (surfaceReady) startCameraPreview();
        } else if (Build.VERSION.SDK_INT >= 23) {
            requestPermissions(new String[]{ Manifest.permission.CAMERA }, REQ_CAMERA_PERM);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_CAMERA_PERM) {
            if (hasCameraPermission()) {
                if (surfaceReady) startCameraPreview();
            } else {
                tvHint.setText("未授予摄像头权限，您仍可点击下方「从本机相册选择二维码图片」识别");
            }
        }
    }

    @Override
    public void surfaceCreated(SurfaceHolder holder) {
        surfaceReady = true;
        if (hasCameraPermission()) startCameraPreview();
    }

    @Override
    public void surfaceChanged(SurfaceHolder holder, int format, int width, int height) {}

    @Override
    public void surfaceDestroyed(SurfaceHolder holder) {
        surfaceReady = false;
        stopCameraPreview();
    }

    private void startCameraPreview() {
        if (camera != null || !surfaceReady) return;
        try {
            camera = Camera.open();
            if (camera == null) {
                tvHint.setText("未检测到后置摄像头，请点击下方从本机相册选图识别");
                return;
            }
            camera.setDisplayOrientation(90);
            Camera.Parameters params = camera.getParameters();
            List<String> focusModes = params.getSupportedFocusModes();
            if (focusModes != null) {
                if (focusModes.contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE)) {
                    params.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);
                } else if (focusModes.contains(Camera.Parameters.FOCUS_MODE_AUTO)) {
                    params.setFocusMode(Camera.Parameters.FOCUS_MODE_AUTO);
                }
            }
            // 选择接近 1280x720 的清晰预览尺寸
            List<Camera.Size> sizes = params.getSupportedPreviewSizes();
            if (sizes != null && !sizes.isEmpty()) {
                Camera.Size best = sizes.get(0);
                int bestDiff = Integer.MAX_VALUE;
                for (Camera.Size s : sizes) {
                    int diff = Math.abs(s.width - 1280) + Math.abs(s.height - 720);
                    if (diff < bestDiff) { bestDiff = diff; best = s; }
                }
                params.setPreviewSize(best.width, best.height);
            }
            camera.setParameters(params);
            camera.setPreviewDisplay(surfaceHolder);
            camera.setPreviewCallback(new Camera.PreviewCallback() {
                @Override
                public void onPreviewFrame(final byte[] data, Camera cam) {
                    if (finished || data == null) return;
                    long now = System.currentTimeMillis();
                    if (now - lastDecodeTs < 140) return;
                    if (!decoding.compareAndSet(false, true)) return;
                    lastDecodeTs = now;
                    Camera.Size sz;
                    try {
                        sz = cam.getParameters().getPreviewSize();
                    } catch (Exception e) {
                        decoding.set(false);
                        return;
                    }
                    final int pw = sz.width;
                    final int ph = sz.height;
                    final byte[] copy = new byte[data.length];
                    System.arraycopy(data, 0, copy, 0, data.length);
                    new Thread(new Runnable() {
                        @Override
                        public void run() {
                            try {
                                final String text = QrCodeUtil.decodeFromYuv(copy, pw, ph);
                                if (text != null && !text.isEmpty() && !finished) {
                                    runOnUiThread(new Runnable() {
                                        @Override
                                        public void run() {
                                            deliverResult(text);
                                        }
                                    });
                                }
                            } finally {
                                decoding.set(false);
                            }
                        }
                    }, "QrDecode").start();
                }
            });
            camera.startPreview();
        } catch (Exception e) {
            tvHint.setText("摄像头打开失败，请点击下方从本机相册选图识别");
            stopCameraPreview();
        }
    }

    private void stopCameraPreview() {
        if (camera != null) {
            try { camera.setPreviewCallback(null); } catch (Exception ignored) {}
            try { camera.stopPreview(); } catch (Exception ignored) {}
            try { camera.release(); } catch (Exception ignored) {}
            camera = null;
            flashOn = false;
        }
    }

    private void toggleFlash() {
        if (camera == null) return;
        try {
            Camera.Parameters p = camera.getParameters();
            List<String> modes = p.getSupportedFlashModes();
            if (modes != null && modes.contains(Camera.Parameters.FLASH_MODE_TORCH)) {
                flashOn = !flashOn;
                p.setFlashMode(flashOn ? Camera.Parameters.FLASH_MODE_TORCH : Camera.Parameters.FLASH_MODE_OFF);
                camera.setParameters(p);
                btnFlash.setText(flashOn ? "关灯" : "闪光灯");
            }
        } catch (Exception ignored) {}
    }

    private void openGalleryPicker() {
        try {
            Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
            intent.setType("image/*");
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            startActivityForResult(Intent.createChooser(intent, "选择包含链接二维码的图片"), REQ_PICK_IMAGE);
        } catch (Exception e) {
            Toast.makeText(this, "无法打开本机相册", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_PICK_IMAGE) {
            boolean galleryOnly = getIntent() != null && getIntent().getBooleanExtra(EXTRA_GALLERY_ONLY, false);
            if (resultCode != RESULT_OK || data == null || data.getData() == null) {
                if (galleryOnly) finish();
                return;
            }
            final Uri uri = data.getData();
            tvHint.setText("正在解析相册图片中的二维码...");
            new Thread(new Runnable() {
                @Override
                public void run() {
                    String decoded = decodeUri(uri);
                    final String res = decoded;
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            if (res != null && !res.isEmpty()) {
                                deliverResult(res);
                            } else {
                                Toast.makeText(QrScanActivity.this, "未在所选图片中识别到二维码，请换一张清晰截图", Toast.LENGTH_LONG).show();
                                if (galleryOnly) finish();
                                else tvHint.setText("未识别到二维码，请重试或对准摄像头扫描");
                            }
                        }
                    });
                }
            }, "QrGalleryDecode").start();
        }
    }

    private String decodeUri(Uri uri) {
        try {
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inJustDecodeBounds = true;
            InputStream is1 = getContentResolver().openInputStream(uri);
            if (is1 != null) {
                BitmapFactory.decodeStream(is1, null, opts);
                is1.close();
            }
            int sample = 1;
            int maxDim = Math.max(opts.outWidth, opts.outHeight);
            while (maxDim / sample > 1280) sample *= 2;

            BitmapFactory.Options opts2 = new BitmapFactory.Options();
            opts2.inSampleSize = sample;
            InputStream is2 = getContentResolver().openInputStream(uri);
            if (is2 == null) return null;
            Bitmap bmp = BitmapFactory.decodeStream(is2, null, opts2);
            is2.close();
            if (bmp == null) return null;
            try {
                return QrCodeUtil.decodeFromBitmap(bmp);
            } finally {
                bmp.recycle();
            }
        } catch (Exception e) {
            return null;
        }
    }

    private void deliverResult(String text) {
        if (finished) return;
        finished = true;
        stopCameraPreview();
        Intent out = new Intent();
        out.putExtra(EXTRA_RESULT_URL, text);
        setResult(RESULT_OK, out);
        finish();
    }
}
