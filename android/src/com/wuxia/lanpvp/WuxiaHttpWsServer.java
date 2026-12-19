package com.wuxia.lanpvp;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * 零依赖纯 Java HTTP 静态资源服务 + /api/info + 完整 RFC 6455 WebSocket 服务端
 * 同时兼容 Android (API 24+) 与桌面 JDK，直接驱动 WuxiaJsEngine (60Hz)
 */
public final class WuxiaHttpWsServer {

    private static final String WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
    private static final int MAX_WS_PAYLOAD = 256 * 1024;
    private static final char[] B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".toCharArray();

    public interface StatusListener {
        void onStatusChanged(boolean running, int port, int clients, int rooms);
    }

    private final int port;
    private final AssetProvider assets;
    private final StatusListener statusListener;

    private final AtomicInteger clientIdSeq = new AtomicInteger(1);
    private final ConcurrentHashMap<Integer, WsConn> wsConns = new ConcurrentHashMap<Integer, WsConn>();
    private final ExecutorService connPool = Executors.newCachedThreadPool();

    private WuxiaJsEngine engine;
    private ServerSocket serverSocket;
    private Thread acceptThread;
    private volatile boolean running = false;

    public WuxiaHttpWsServer(int port, AssetProvider assets, StatusListener statusListener) {
        this.port = port;
        this.assets = assets;
        this.statusListener = statusListener;
    }

    public int getPort() {
        return port;
    }

    public boolean isRunning() {
        return running;
    }

    public int getClientCount() {
        return engine != null ? engine.getClientCount() : 0;
    }

    public int getRoomCount() {
        return engine != null ? engine.getRoomCount() : 0;
    }

    public String getClientsJson() {
        return engine != null ? engine.getClientSummariesJson() : "[]";
    }

    public boolean kickClient(int clientId, String reason) {
        return engine != null && engine.kickClient(clientId, reason);
    }

    public void start() throws Exception {
        if (running) return;
        engine = new WuxiaJsEngine(assets, new WuxiaJsEngine.TransportBridge() {
            @Override
            public void sendJson(int clientId, String jsonText) {
                WsConn conn = wsConns.get(clientId);
                if (conn != null) conn.sendText(jsonText);
            }

            @Override
            public void pingClient(int clientId) {
                WsConn conn = wsConns.get(clientId);
                if (conn != null) conn.sendPing();
            }

            @Override
            public void closeClient(int clientId) {
                WsConn conn = wsConns.remove(clientId);
                if (conn != null) {
                    conn.sendClose();
                    conn.closeQuietly();
                }
            }

            @Override
            public void onStatsChanged(int clientCount, int roomCount) {
                if (statusListener != null) {
                    statusListener.onStatusChanged(running, port, clientCount, roomCount);
                }
            }
        });
        engine.start();

        serverSocket = new ServerSocket();
        serverSocket.setReuseAddress(true);
        serverSocket.bind(new InetSocketAddress("0.0.0.0", port));
        running = true;

        acceptThread = new Thread(new Runnable() {
            @Override
            public void run() {
                while (running) {
                    try {
                        final Socket sock = serverSocket.accept();
                        sock.setTcpNoDelay(true);
                        connPool.execute(new Runnable() {
                            @Override
                            public void run() {
                                handleConnection(sock);
                            }
                        });
                    } catch (IOException e) {
                        if (!running) break;
                    }
                }
            }
        }, "Wuxia-HTTP-Accept");
        acceptThread.setDaemon(true);
        acceptThread.start();

        if (statusListener != null) {
            statusListener.onStatusChanged(true, port, 0, 0);
        }
    }

    public void stop() {
        running = false;
        try {
            if (serverSocket != null) serverSocket.close();
        } catch (IOException ignored) {
        }
        for (WsConn c : wsConns.values()) {
            c.closeQuietly();
        }
        wsConns.clear();
        if (engine != null) {
            engine.stop();
            engine = null;
        }
        connPool.shutdownNow();
        if (statusListener != null) {
            statusListener.onStatusChanged(false, port, 0, 0);
        }
    }

    private void handleConnection(Socket sock) {
        try {
            sock.setSoTimeout(15000);
            BufferedInputStream in = new BufferedInputStream(sock.getInputStream(), 8192);
            OutputStream out = sock.getOutputStream();

            String requestLine = readLine(in);
            if (requestLine == null || requestLine.isEmpty()) {
                sock.close();
                return;
            }
            String[] parts = requestLine.split(" ");
            if (parts.length < 2) {
                sock.close();
                return;
            }
            String method = parts[0].toUpperCase(Locale.US);
            String rawTarget = parts[1];

            Map<String, String> headers = new HashMap<String, String>();
            while (true) {
                String line = readLine(in);
                if (line == null || line.isEmpty()) break;
                int colon = line.indexOf(':');
                if (colon > 0) {
                    headers.put(
                        line.substring(0, colon).trim().toLowerCase(Locale.US),
                        line.substring(colon + 1).trim()
                    );
                }
            }

            String upgrade = headers.get("upgrade");
            String wsKey = headers.get("sec-websocket-key");
            if (upgrade != null && upgrade.equalsIgnoreCase("websocket") && wsKey != null && !wsKey.isEmpty()) {
                String ua = headers.get("user-agent") != null ? headers.get("user-agent") : "";
                String ip = sock.getInetAddress() != null ? sock.getInetAddress().getHostAddress() : "";
                handleWebSocket(sock, in, out, wsKey, ip, ua);
                return;
            }

            handleHttp(sock, method, rawTarget, headers, in, out);
            sock.close();
        } catch (Exception ignored) {
            try { sock.close(); } catch (IOException ignored2) {}
        }
    }

    private void handleHttp(Socket sock, String method, String rawTarget, Map<String, String> headers, InputStream in, OutputStream out) throws IOException {
        int q = rawTarget.indexOf('?');
        String cleanUrl = q >= 0 ? rawTarget.substring(0, q) : rawTarget;
        String queryStr = q >= 0 ? rawTarget.substring(q + 1) : "";

        if ("/api/clients".equals(cleanUrl)) {
            String clientsJson = engine != null ? engine.getClientSummariesJson() : "[]";
            String roomsJson = engine != null ? engine.getRoomSummariesJson() : "[]";
            String body = "{\"count\":" + getClientCount() + ",\"rooms\":" + roomsJson + ",\"clients\":" + clientsJson + "}";
            writeHttpResponse(out, 200, "OK", "application/json; charset=utf-8",
                body.getBytes(StandardCharsets.UTF_8), "no-store", !"HEAD".equals(method));
            return;
        }

        if ("/api/clients/kick".equals(cleanUrl) && "POST".equals(method)) {
            boolean isLocal = sock.getInetAddress() != null && sock.getInetAddress().isLoopbackAddress();
            if (!isLocal) {
                writeHttpResponse(out, 403, "Forbidden", "application/json; charset=utf-8",
                    "{\"ok\":false,\"error\":\"仅允许本机管理端踢出\"}".getBytes(StandardCharsets.UTF_8), "no-store", true);
                return;
            }
            int contentLen = 0;
            try {
                if (headers.containsKey("content-length")) contentLen = Math.min(4096, Integer.parseInt(headers.get("content-length")));
            } catch (Exception ignored) {}
            String reqBody = "";
            if (contentLen > 0) {
                byte[] b = new byte[contentLen];
                readFully(in, b, 0, contentLen);
                reqBody = new String(b, StandardCharsets.UTF_8);
            }
            int kickId = parseKickId(queryStr, reqBody);
            boolean ok = kickId > 0 && kickClient(kickId, "你已被服务端管理员请出服务器");
            String body = "{\"ok\":" + ok + ",\"id\":" + kickId + "}";
            writeHttpResponse(out, 200, "OK", "application/json; charset=utf-8",
                body.getBytes(StandardCharsets.UTF_8), "no-store", true);
            return;
        }

        if ("/api/version".equals(cleanUrl)) {
            byte[] vBytes;
            try {
                vBytes = assets.readAsset("version.json");
            } catch (IOException e) {
                vBytes = "{\"commit\":\"unknown\",\"shortCommit\":\"unknown\",\"source\":\"builtin\"}".getBytes(StandardCharsets.UTF_8);
            }
            writeHttpResponse(out, 200, "OK", "application/json; charset=utf-8",
                vBytes, "no-store", !"HEAD".equals(method));
            return;
        }

        if ("/api/info".equals(cleanUrl)) {
            List<LanAddressUtil.LanEntry> addrs = LanAddressUtil.getLanAddresses(port);
            String roomsJson = engine != null ? engine.getRoomSummariesJson() : "[]";
            String body = "{"
                + "\"port\":" + port + ","
                + "\"bindHost\":\"0.0.0.0\","
                + "\"runtime\":\"android-java-rhino\","
                + "\"lanUrls\":" + LanAddressUtil.buildLanUrlsJson(addrs) + ","
                + "\"lanEntries\":" + LanAddressUtil.buildLanEntriesJson(addrs) + ","
                + "\"localUrl\":\"http://localhost:" + port + "\","
                + "\"rooms\":" + roomsJson
                + "}";
            writeHttpResponse(out, 200, "OK", "application/json; charset=utf-8",
                body.getBytes(StandardCharsets.UTF_8), "no-store", !"HEAD".equals(method));
            return;
        }

        String decoded;
        try {
            decoded = URLDecoder.decode(cleanUrl, "UTF-8");
        } catch (Exception e) {
            decoded = cleanUrl;
        }
        if (decoded.contains("..")) {
            writeHttpResponse(out, 403, "Forbidden", "text/plain; charset=utf-8",
                "Forbidden".getBytes(StandardCharsets.UTF_8), "no-cache", !"HEAD".equals(method));
            return;
        }
        String relPath = "/".equals(decoded) ? "index.html" : decoded.replaceFirst("^/+", "");
        try {
            byte[] data = assets.readAsset("public/" + relPath);
            if (data == null) {
                writeHttpResponse(out, 404, "Not Found", "text/plain; charset=utf-8",
                    "Not Found".getBytes(StandardCharsets.UTF_8), "no-cache", !"HEAD".equals(method));
                return;
            }
            writeHttpResponse(out, 200, "OK", guessMime(relPath), data, "no-cache", !"HEAD".equals(method));
        } catch (IOException e) {
            writeHttpResponse(out, 404, "Not Found", "text/plain; charset=utf-8",
                "Not Found".getBytes(StandardCharsets.UTF_8), "no-cache", !"HEAD".equals(method));
        }
    }

    private void handleWebSocket(Socket sock, InputStream in, OutputStream out, String wsKey, String clientIp, String userAgent) throws Exception {
        MessageDigest sha1 = MessageDigest.getInstance("SHA-1");
        byte[] hash = sha1.digest((wsKey + WS_GUID).getBytes(StandardCharsets.US_ASCII));
        String accept = base64Encode(hash);

        String resp =
            "HTTP/1.1 101 Switching Protocols\r\n" +
            "Upgrade: websocket\r\n" +
            "Connection: Upgrade\r\n" +
            "Sec-WebSocket-Accept: " + accept + "\r\n\r\n";
        out.write(resp.getBytes(StandardCharsets.US_ASCII));
        out.flush();

        // WebSocket 长连接禁用短读超时
        sock.setSoTimeout(0);

        final int clientId = clientIdSeq.getAndIncrement();
        final WsConn conn = new WsConn(clientId, sock, out);
        wsConns.put(clientId, conn);

        List<LanAddressUtil.LanEntry> addrs = LanAddressUtil.getLanAddresses(port);
        String welcomeJson = "{"
            + "\"type\":\"welcome\","
            + "\"id\":" + clientId + ","
            + "\"port\":" + port + ","
            + "\"bindHost\":\"0.0.0.0\","
            + "\"lanUrls\":" + LanAddressUtil.buildLanUrlsJson(addrs) + ","
            + "\"lanEntries\":" + LanAddressUtil.buildLanEntriesJson(addrs) + ","
            + "\"localUrl\":\"http://localhost:" + port + "\""
            + "}";

        String device = parseDeviceFromUA(userAgent);
        String metaJson = "{"
            + "\"ip\":\"" + LanAddressUtil.escapeJson(clientIp) + "\","
            + "\"device\":\"" + LanAddressUtil.escapeJson(device) + "\","
            + "\"userAgent\":\"" + LanAddressUtil.escapeJson(userAgent) + "\""
            + "}";

        if (engine != null) {
            engine.onClientConnected(clientId, welcomeJson, metaJson);
        }

        ByteArrayOutputStream fragBuf = new ByteArrayOutputStream();
        int fragOpcode = -1;

        try {
            while (running && !conn.closed) {
                int b0 = in.read();
                if (b0 < 0) break;
                int b1 = in.read();
                if (b1 < 0) break;

                boolean fin = (b0 & 0x80) != 0;
                int opcode = b0 & 0x0F;
                boolean masked = (b1 & 0x80) != 0;
                long payloadLen = b1 & 0x7F;

                if (payloadLen == 126) {
                    int h = in.read(), l = in.read();
                    if (h < 0 || l < 0) break;
                    payloadLen = ((h & 0xFF) << 8) | (l & 0xFF);
                } else if (payloadLen == 127) {
                    long v = 0;
                    for (int i = 0; i < 8; i++) {
                        int x = in.read();
                        if (x < 0) throw new EOFException();
                        v = (v << 8) | (x & 0xFF);
                    }
                    payloadLen = v;
                }

                if (payloadLen < 0 || payloadLen > MAX_WS_PAYLOAD) {
                    break;
                }

                byte[] maskKey = null;
                if (masked) {
                    maskKey = new byte[4];
                    readFully(in, maskKey, 0, 4);
                }

                byte[] payload = new byte[(int) payloadLen];
                if (payloadLen > 0) {
                    readFully(in, payload, 0, (int) payloadLen);
                    if (masked) {
                        for (int i = 0; i < payload.length; i++) {
                            payload[i] = (byte) (payload[i] ^ maskKey[i & 3]);
                        }
                    }
                }

                if (opcode == 0x8) { // Close
                    conn.sendClose();
                    break;
                } else if (opcode == 0x9) { // Ping -> Pong
                    conn.sendFrame(0xA, payload);
                } else if (opcode == 0xA) { // Pong
                    // keep-alive acknowledged
                } else if (opcode == 0x1 || opcode == 0x0) {
                    if (opcode == 0x1) {
                        fragBuf.reset();
                        fragOpcode = 0x1;
                    }
                    if (fragOpcode == 0x1) {
                        fragBuf.write(payload);
                        if (fragBuf.size() > MAX_WS_PAYLOAD) break;
                        if (fin) {
                            String text = new String(fragBuf.toByteArray(), StandardCharsets.UTF_8);
                            fragBuf.reset();
                            fragOpcode = -1;
                            if (engine != null) {
                                engine.onClientMessage(clientId, text);
                            }
                        }
                    }
                }
            }
        } finally {
            wsConns.remove(clientId);
            conn.closeQuietly();
            if (engine != null) {
                engine.onClientClosed(clientId);
            }
        }
    }

    private static final class WsConn {
        final int id;
        final Socket socket;
        final OutputStream out;
        volatile boolean closed = false;

        WsConn(int id, Socket socket, OutputStream out) {
            this.id = id;
            this.socket = socket;
            this.out = out;
        }

        void sendText(String text) {
            if (closed) return;
            sendFrame(0x1, text.getBytes(StandardCharsets.UTF_8));
        }

        void sendPing() {
            if (closed) return;
            sendFrame(0x9, new byte[0]);
        }

        void sendClose() {
            if (closed) return;
            sendFrame(0x8, new byte[0]);
        }

        synchronized void sendFrame(int opcode, byte[] payload) {
            if (closed) return;
            try {
                int len = payload.length;
                byte[] header;
                if (len < 126) {
                    header = new byte[]{ (byte) (0x80 | (opcode & 0x0F)), (byte) len };
                } else if (len < 65536) {
                    header = new byte[]{
                        (byte) (0x80 | (opcode & 0x0F)),
                        126,
                        (byte) ((len >> 8) & 0xFF),
                        (byte) (len & 0xFF)
                    };
                } else {
                    header = new byte[]{
                        (byte) (0x80 | (opcode & 0x0F)),
                        127,
                        0, 0, 0, 0,
                        (byte) ((len >> 24) & 0xFF),
                        (byte) ((len >> 16) & 0xFF),
                        (byte) ((len >> 8) & 0xFF),
                        (byte) (len & 0xFF)
                    };
                }
                out.write(header);
                if (len > 0) out.write(payload);
                out.flush();
            } catch (IOException e) {
                closeQuietly();
            }
        }

        void closeQuietly() {
            closed = true;
            try { socket.close(); } catch (IOException ignored) {}
        }
    }

    private static void writeHttpResponse(
        OutputStream out, int code, String reason, String mime, byte[] body, String cache, boolean sendBody
    ) throws IOException {
        String header =
            "HTTP/1.1 " + code + " " + reason + "\r\n" +
            "Content-Type: " + mime + "\r\n" +
            "Content-Length: " + body.length + "\r\n" +
            "Cache-Control: " + cache + "\r\n" +
            "Connection: close\r\n\r\n";
        out.write(header.getBytes(StandardCharsets.US_ASCII));
        if (sendBody && body.length > 0) out.write(body);
        out.flush();
    }

    private static String guessMime(String relPath) {
        String p = relPath.toLowerCase(Locale.US);
        if (p.endsWith(".html") || p.endsWith(".htm")) return "text/html; charset=utf-8";
        if (p.endsWith(".js")) return "application/javascript; charset=utf-8";
        if (p.endsWith(".css")) return "text/css; charset=utf-8";
        if (p.endsWith(".json")) return "application/json; charset=utf-8";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".ico")) return "image/x-icon";
        return "application/octet-stream";
    }

    private static String readLine(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream(128);
        int b;
        boolean sawAny = false;
        while ((b = in.read()) != -1) {
            sawAny = true;
            if (b == '\n') break;
            if (b != '\r') buf.write(b);
            if (buf.size() > 8192) throw new IOException("Header line too long");
        }
        if (!sawAny) return null;
        return new String(buf.toByteArray(), StandardCharsets.US_ASCII);
    }

    private static void readFully(InputStream in, byte[] dst, int off, int len) throws IOException {
        int rem = len;
        while (rem > 0) {
            int n = in.read(dst, off, rem);
            if (n < 0) throw new EOFException("Unexpected EOF");
            off += n;
            rem -= n;
        }
    }

    private static int parseKickId(String queryStr, String body) {
        try {
            if (queryStr != null && queryStr.contains("id=")) {
                for (String p : queryStr.split("&")) {
                    if (p.startsWith("id=")) return Integer.parseInt(p.substring(3).trim());
                }
            }
            if (body != null && !body.isEmpty()) {
                java.util.regex.Matcher m = java.util.regex.Pattern.compile("\"id\"\\s*:\\s*(\\d+)").matcher(body);
                if (m.find()) return Integer.parseInt(m.group(1));
            }
        } catch (Exception ignored) {}
        return 0;
    }

    private static String parseDeviceFromUA(String ua) {
        if (ua == null || ua.isEmpty()) return "未知设备";
        String lower = ua.toLowerCase(Locale.US);
        boolean isWuxiaApp = ua.contains("WuxiaLauncher");
        String os = "未知系统";
        String model = "";
        if (lower.contains("android")) {
            os = "Android";
            java.util.regex.Matcher m = java.util.regex.Pattern.compile("Android[^;]*;\\s*([^;)]+?)(?:\\s+Build/|[;)])", java.util.regex.Pattern.CASE_INSENSITIVE).matcher(ua);
            if (m.find()) {
                String g = m.group(1).trim();
                if (!g.equalsIgnoreCase("wv") && !g.equalsIgnoreCase("K")) model = g;
            }
        }
        if (model.isEmpty() && isWuxiaApp) {
            java.util.regex.Matcher wm = java.util.regex.Pattern.compile("WuxiaLauncher/[^\\s]+\\s*\\(([^)]+)\\)", java.util.regex.Pattern.CASE_INSENSITIVE).matcher(ua);
            if (wm.find()) model = wm.group(1).trim();
        }
        if ("未知系统".equals(os)) {
            if (lower.contains("iphone")) os = "iPhone";
            else if (lower.contains("ipad")) os = "iPad";
            else if (lower.contains("windows nt")) os = "Windows";
            else if (lower.contains("mac os x")) os = "macOS";
            else if (lower.contains("linux")) os = "Linux";
        }
        String browser = "浏览器";
        if (isWuxiaApp) browser = "内置浏览器";
        else if (lower.contains("; wv)")) browser = "WebView";
        else if (lower.contains("edga/") || lower.contains("edg/") || lower.contains("edge/")) browser = "Edge";
        else if (lower.contains("micromessenger")) browser = "微信";
        else if (lower.contains("mqqbrowser") || lower.contains("qq/")) browser = "QQ浏览器";
        else if (lower.contains("firefox/")) browser = "Firefox";
        else if (lower.contains("chrome/")) browser = "Chrome";
        else if (lower.contains("safari/")) browser = "Safari";
        return !model.isEmpty() ? (os + " (" + model + ") · " + browser) : (os + " · " + browser);
    }

    // 兼容 Android API 24-25（避免使用 API 26+ 才引入的 java.util.Base64）
    private static String base64Encode(byte[] data) {
        StringBuilder out = new StringBuilder(((data.length + 2) / 3) * 4);
        int i = 0;
        while (i < data.length) {
            int b0 = data[i++] & 0xFF;
            int b1 = (i < data.length) ? (data[i++] & 0xFF) : -1;
            int b2 = (i < data.length) ? (data[i++] & 0xFF) : -1;
            out.append(B64[b0 >> 2]);
            out.append(B64[((b0 & 3) << 4) | (b1 >= 0 ? (b1 >> 4) : 0)]);
            out.append(b1 >= 0 ? B64[((b1 & 15) << 2) | (b2 >= 0 ? (b2 >> 6) : 0)] : '=');
            out.append(b2 >= 0 ? B64[b2 & 63] : '=');
        }
        return out.toString();
    }
}
