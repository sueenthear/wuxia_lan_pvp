package com.wuxia.lanpvp;

import org.mozilla.javascript.Context;
import org.mozilla.javascript.Function;
import org.mozilla.javascript.Scriptable;
import org.mozilla.javascript.ScriptableObject;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.TimeUnit;

/**
 * 基于 Mozilla Rhino 1.7.15.1 的单线程 60Hz 权威对战引擎宿主
 * 与桌面 Node.js server/*.js 100% 同源，使用解释模式 (-1) 完美兼容 Android ART 虚拟机
 */
public final class WuxiaJsEngine {

    public interface TransportBridge {
        void sendJson(int clientId, String jsonText);
        void pingClient(int clientId);
        void closeClient(int clientId);
        void onStatsChanged(int clientCount, int roomCount);
    }

    private final AssetProvider assets;
    private final TransportBridge bridge;
    private final ScheduledExecutorService executor;

    private Context rhinoCtx;
    private Scriptable scope;
    private Function fnOnConnect;
    private Function fnOnMessage;
    private Function fnOnClose;
    private Function fnStep;
    private Function fnPingAll;
    private Function fnGetRoomsJson;
    private Function fnGetClientsJson;
    private Function fnKickClient;
    private Function fnGetCounts;

    private ScheduledFuture<?> tickTask;
    private ScheduledFuture<?> pingTask;
    private volatile boolean started = false;
    private volatile int lastClients = 0;
    private volatile int lastRooms = 0;
    private long lastTickNanos = 0L;

    public WuxiaJsEngine(AssetProvider assets, TransportBridge bridge) {
        this.assets = assets;
        this.bridge = bridge;
        this.executor = Executors.newSingleThreadScheduledExecutor(new ThreadFactory() {
            @Override
            public Thread newThread(Runnable r) {
                Thread t = new Thread(r, "Wuxia-60Hz-Engine");
                t.setPriority(Thread.MAX_PRIORITY - 1);
                t.setDaemon(true);
                return t;
            }
        });
    }

    public void start() throws Exception {
        Future<Exception> initFuture = executor.submit(new Callable<Exception>() {
            @Override
            public Exception call() {
                try {
                    byte[] engineBytes = assets.readAsset("server-engine.js");
                    String engineSrc = new String(engineBytes, StandardCharsets.UTF_8);

                    rhinoCtx = Context.enter();
                    rhinoCtx.setOptimizationLevel(-1); // Android ART 必须使用解释模式
                    rhinoCtx.setLanguageVersion(Context.VERSION_ES6);
                    scope = rhinoCtx.initStandardObjects();

                    // 注入 Java 传输桥接对象
                    ScriptableObject.putProperty(scope, "__javaBridge", Context.javaToJS(bridge, scope));

                    // 执行与 Node.js 同源编译出的 ES5 服务端引擎
                    rhinoCtx.evaluateString(scope, engineSrc, "server-engine.js", 1, null);

                    // 绑定轻量无反射开销的 JSON 适配层
                    String glue =
                        "var __rm = new globalThis.__WuxiaRoomManager();\n" +
                        "var __clients = Object.create(null);\n" +
                        "function __wuxiaOnConnect(id, welcomeJson, metaJson) {\n" +
                        "  var meta = {};\n" +
                        "  try { meta = JSON.parse(metaJson || '{}'); } catch (e) {}\n" +
                        "  var c = {\n" +
                        "    id: id,\n" +
                        "    roomId: null,\n" +
                        "    role: null,\n" +
                        "    name: '大厅访客#' + id,\n" +
                        "    ip: meta.ip || '',\n" +
                        "    device: meta.device || '未知设备',\n" +
                        "    userAgent: meta.userAgent || '',\n" +
                        "    connectedAt: Date.now(),\n" +
                        "    send: function(obj) {\n" +
                        "      __javaBridge.sendJson(id, JSON.stringify(obj));\n" +
                        "    },\n" +
                        "    ping: function() {\n" +
                        "      __javaBridge.pingClient(id);\n" +
                        "    },\n" +
                        "    close: function() {\n" +
                        "      __javaBridge.closeClient(id);\n" +
                        "    }\n" +
                        "  };\n" +
                        "  __clients[id] = c;\n" +
                        "  __rm.addClient(c);\n" +
                        "  __javaBridge.sendJson(id, welcomeJson);\n" +
                        "  c.send(__rm.getRoomListPayload());\n" +
                        "}\n" +
                        "function __wuxiaOnMessage(id, msgJson) {\n" +
                        "  var c = __clients[id];\n" +
                        "  if (!c) return;\n" +
                        "  var msg;\n" +
                        "  try { msg = JSON.parse(msgJson); } catch (e) { return; }\n" +
                        "  __rm.handleClientMessage(c, msg);\n" +
                        "}\n" +
                        "function __wuxiaOnClose(id) {\n" +
                        "  var c = __clients[id];\n" +
                        "  if (!c) return;\n" +
                        "  delete __clients[id];\n" +
                        "  __rm.removeClient(c);\n" +
                        "}\n" +
                        "function __wuxiaStep(dt) {\n" +
                        "  __rm.stepAll(dt);\n" +
                        "}\n" +
                        "function __wuxiaPingAll() {\n" +
                        "  __rm.pingAll();\n" +
                        "}\n" +
                        "function __wuxiaGetRoomsJson() {\n" +
                        "  return JSON.stringify(__rm.getRoomSummaries());\n" +
                        "}\n" +
                        "function __wuxiaGetClientsJson() {\n" +
                        "  return JSON.stringify(__rm.getClientSummaries());\n" +
                        "}\n" +
                        "function __wuxiaKickClient(id, reason) {\n" +
                        "  var ok = __rm.kickClient(id, reason || '你已被服务端管理员请出服务器');\n" +
                        "  delete __clients[id];\n" +
                        "  return ok ? '1' : '0';\n" +
                        "}\n" +
                        "function __wuxiaGetCounts() {\n" +
                        "  return __rm.clients.size + ':' + __rm.rooms.size;\n" +
                        "}\n";

                    rhinoCtx.evaluateString(scope, glue, "bridge-glue.js", 1, null);
                    fnOnConnect = (Function) scope.get("__wuxiaOnConnect", scope);
                    fnOnMessage = (Function) scope.get("__wuxiaOnMessage", scope);
                    fnOnClose = (Function) scope.get("__wuxiaOnClose", scope);
                    fnStep = (Function) scope.get("__wuxiaStep", scope);
                    fnPingAll = (Function) scope.get("__wuxiaPingAll", scope);
                    fnGetRoomsJson = (Function) scope.get("__wuxiaGetRoomsJson", scope);
                    fnGetClientsJson = (Function) scope.get("__wuxiaGetClientsJson", scope);
                    fnKickClient = (Function) scope.get("__wuxiaKickClient", scope);
                    fnGetCounts = (Function) scope.get("__wuxiaGetCounts", scope);

                    lastTickNanos = System.nanoTime();
                    started = true;
                    return null;
                } catch (Exception ex) {
                    return ex;
                }
            }
        });

        Exception err = initFuture.get(15, TimeUnit.SECONDS);
        if (err != null) {
            stop();
            throw err;
        }

        // 60Hz 权威物理步进 (16.667ms)
        tickTask = executor.scheduleAtFixedRate(new Runnable() {
            @Override
            public void run() {
                if (!started || rhinoCtx == null) return;
                try {
                    long now = System.nanoTime();
                    double dt = (now - lastTickNanos) / 1_000_000_000.0;
                    lastTickNanos = now;
                    if (dt < 0.0) dt = 0.0;
                    if (dt > 0.05) dt = 0.05;
                    fnStep.call(rhinoCtx, scope, scope, new Object[]{ Double.valueOf(dt) });
                } catch (Throwable ignored) {
                }
            }
        }, 16667, 16667, TimeUnit.MICROSECONDS);

        // 15 秒 WebSocket 心跳保活
        pingTask = executor.scheduleAtFixedRate(new Runnable() {
            @Override
            public void run() {
                if (!started || rhinoCtx == null) return;
                try {
                    fnPingAll.call(rhinoCtx, scope, scope, new Object[0]);
                } catch (Throwable ignored) {
                }
            }
        }, 15, 15, TimeUnit.SECONDS);
    }

    private void notifyCountsIfChanged() {
        if (!started || rhinoCtx == null || fnGetCounts == null) return;
        try {
            String s = Context.toString(fnGetCounts.call(rhinoCtx, scope, scope, new Object[0]));
            int sep = s.indexOf(':');
            if (sep > 0) {
                int c = Integer.parseInt(s.substring(0, sep));
                int r = Integer.parseInt(s.substring(sep + 1));
                if (c != lastClients || r != lastRooms) {
                    lastClients = c;
                    lastRooms = r;
                    bridge.onStatsChanged(c, r);
                }
            }
        } catch (Throwable ignored) {
        }
    }

    public void onClientConnected(final int clientId, final String welcomeJson, final String metaJson) {
        if (!started) return;
        executor.execute(new Runnable() {
            @Override
            public void run() {
                if (!started || rhinoCtx == null) return;
                try {
                    fnOnConnect.call(rhinoCtx, scope, scope, new Object[]{ Integer.valueOf(clientId), welcomeJson, metaJson });
                    notifyCountsIfChanged();
                } catch (Throwable ignored) {
                }
            }
        });
    }

    public void onClientMessage(final int clientId, final String msgJson) {
        if (!started) return;
        executor.execute(new Runnable() {
            @Override
            public void run() {
                if (!started || rhinoCtx == null) return;
                try {
                    fnOnMessage.call(rhinoCtx, scope, scope, new Object[]{ Integer.valueOf(clientId), msgJson });
                    notifyCountsIfChanged();
                } catch (Throwable ignored) {
                }
            }
        });
    }

    public void onClientClosed(final int clientId) {
        if (!started) return;
        executor.execute(new Runnable() {
            @Override
            public void run() {
                if (!started || rhinoCtx == null) return;
                try {
                    fnOnClose.call(rhinoCtx, scope, scope, new Object[]{ Integer.valueOf(clientId) });
                    notifyCountsIfChanged();
                } catch (Throwable ignored) {
                }
            }
        });
    }

    public String getRoomSummariesJson() {
        if (!started) return "[]";
        try {
            Future<String> fut = executor.submit(new Callable<String>() {
                @Override
                public String call() {
                    if (!started || rhinoCtx == null) return "[]";
                    Object v = fnGetRoomsJson.call(rhinoCtx, scope, scope, new Object[0]);
                    return Context.toString(v);
                }
            });
            return fut.get(2, TimeUnit.SECONDS);
        } catch (Exception ignored) {
            return "[]";
        }
    }

    public String getClientSummariesJson() {
        if (!started) return "[]";
        try {
            Future<String> fut = executor.submit(new Callable<String>() {
                @Override
                public String call() {
                    if (!started || rhinoCtx == null || fnGetClientsJson == null) return "[]";
                    Object v = fnGetClientsJson.call(rhinoCtx, scope, scope, new Object[0]);
                    return Context.toString(v);
                }
            });
            return fut.get(2, TimeUnit.SECONDS);
        } catch (Exception ignored) {
            return "[]";
        }
    }

    public boolean kickClient(final int clientId, final String reason) {
        if (!started) return false;
        try {
            Future<Boolean> fut = executor.submit(new Callable<Boolean>() {
                @Override
                public Boolean call() {
                    if (!started || rhinoCtx == null || fnKickClient == null) return Boolean.FALSE;
                    Object v = fnKickClient.call(rhinoCtx, scope, scope, new Object[]{ Integer.valueOf(clientId), reason });
                    notifyCountsIfChanged();
                    return "1".equals(Context.toString(v));
                }
            });
            return Boolean.TRUE.equals(fut.get(2, TimeUnit.SECONDS));
        } catch (Exception ignored) {
            return false;
        }
    }

    public int getClientCount() {
        return lastClients;
    }

    public int getRoomCount() {
        return lastRooms;
    }

    public void stop() {
        started = false;
        if (tickTask != null) { tickTask.cancel(false); tickTask = null; }
        if (pingTask != null) { pingTask.cancel(false); pingTask = null; }
        try {
            executor.submit(new Runnable() {
                @Override
                public void run() {
                    if (rhinoCtx != null) {
                        try { Context.exit(); } catch (Throwable ignored) {}
                        rhinoCtx = null;
                    }
                }
            }).get(1, TimeUnit.SECONDS);
        } catch (Exception ignored) {
        }
        executor.shutdownNow();
    }
}
