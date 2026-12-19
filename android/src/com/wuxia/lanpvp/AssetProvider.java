package com.wuxia.lanpvp;

import java.io.IOException;

/**
 * 抽象前端静态资源与服务端引擎脚本读取器（Android 端走 AssetManager，桌面端单元测试走磁盘）
 */
public interface AssetProvider {
    byte[] readAsset(String assetPath) throws IOException;
}
