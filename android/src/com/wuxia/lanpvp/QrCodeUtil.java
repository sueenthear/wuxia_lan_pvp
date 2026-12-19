package com.wuxia.lanpvp;

import android.graphics.Bitmap;
import android.graphics.Color;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.EncodeHintType;
import com.google.zxing.MultiFormatReader;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.RGBLuminanceSource;
import com.google.zxing.Result;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.common.GlobalHistogramBinarizer;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeWriter;
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel;

import java.util.Collections;
import java.util.EnumMap;
import java.util.Map;

/**
 * 基于 ZXing Core 3.5.3 的二维码生成与解码工具（支持网卡链接生成、摄像头 YUV 实时识别与相册图片识码）
 */
public final class QrCodeUtil {

    private QrCodeUtil() {}

    public static Bitmap encodeQr(String content, int sizePx) throws Exception {
        Map<EncodeHintType, Object> hints = new EnumMap<EncodeHintType, Object>(EncodeHintType.class);
        hints.put(EncodeHintType.CHARACTER_SET, "UTF-8");
        hints.put(EncodeHintType.ERROR_CORRECTION, ErrorCorrectionLevel.M);
        hints.put(EncodeHintType.MARGIN, Integer.valueOf(2));

        BitMatrix matrix = new QRCodeWriter().encode(content, BarcodeFormat.QR_CODE, sizePx, sizePx, hints);
        int w = matrix.getWidth();
        int h = matrix.getHeight();
        int[] pixels = new int[w * h];
        int dark = Color.parseColor("#0A0F1A");
        int light = Color.parseColor("#FFFDF5");
        for (int y = 0; y < h; y++) {
            int offset = y * w;
            for (int x = 0; x < w; x++) {
                pixels[offset + x] = matrix.get(x, y) ? dark : light;
            }
        }
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        bmp.setPixels(pixels, 0, w, 0, 0, w, h);
        return bmp;
    }

    private static MultiFormatReader createQrReader() {
        MultiFormatReader reader = new MultiFormatReader();
        Map<DecodeHintType, Object> hints = new EnumMap<DecodeHintType, Object>(DecodeHintType.class);
        hints.put(DecodeHintType.POSSIBLE_FORMATS, Collections.singletonList(BarcodeFormat.QR_CODE));
        hints.put(DecodeHintType.TRY_HARDER, Boolean.TRUE);
        hints.put(DecodeHintType.CHARACTER_SET, "UTF-8");
        reader.setHints(hints);
        return reader;
    }

    public static String decodeFromBitmap(Bitmap raw) {
        if (raw == null) return null;
        Bitmap bmp = raw;
        int w = raw.getWidth();
        int h = raw.getHeight();
        int maxSide = Math.max(w, h);
        if (maxSide > 1080) {
            float scale = 1080f / maxSide;
            bmp = Bitmap.createScaledBitmap(raw, Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)), true);
        }
        try {
            int bw = bmp.getWidth();
            int bh = bmp.getHeight();
            int[] pixels = new int[bw * bh];
            bmp.getPixels(pixels, 0, bw, 0, 0, bw, bh);
            RGBLuminanceSource src = new RGBLuminanceSource(bw, bh, pixels);
            MultiFormatReader reader = createQrReader();
            try {
                Result r = reader.decodeWithState(new BinaryBitmap(new HybridBinarizer(src)));
                if (r != null && r.getText() != null) return r.getText().trim();
            } catch (Exception ignored) {
            }
            reader.reset();
            try {
                Result r = reader.decodeWithState(new BinaryBitmap(new GlobalHistogramBinarizer(src)));
                if (r != null && r.getText() != null) return r.getText().trim();
            } catch (Exception ignored) {
            }
            return null;
        } finally {
            if (bmp != raw) bmp.recycle();
        }
    }

    public static String decodeFromYuv(byte[] nv21, int width, int height) {
        if (nv21 == null || width <= 0 || height <= 0) return null;
        int cropSize = Math.min(width, height);
        int left = (width - cropSize) / 2;
        int top = (height - cropSize) / 2;
        PlanarYUVLuminanceSource src = new PlanarYUVLuminanceSource(
            nv21, width, height, left, top, cropSize, cropSize, false);
        MultiFormatReader reader = createQrReader();
        try {
            Result r = reader.decodeWithState(new BinaryBitmap(new HybridBinarizer(src)));
            if (r != null && r.getText() != null) return r.getText().trim();
        } catch (Exception ignored) {
        }
        return null;
    }
}
