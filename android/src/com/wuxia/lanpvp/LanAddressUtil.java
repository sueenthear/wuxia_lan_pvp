package com.wuxia.lanpvp;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Enumeration;
import java.util.List;
import java.util.Locale;

/**
 * 本机多网卡 IPv4 局域网地址智能识别、分类标注与优先级排序（兼容 Android Wi-Fi / 热点 / 以太网 / 桌面端）
 */
public final class LanAddressUtil {

    public static final class LanEntry {
        public final String name;
        public final String address;
        public final String url;
        public final String kind;
        public final int rank;

        public LanEntry(String name, String address, String url, String kind, int rank) {
            this.name = name;
            this.address = address;
            this.url = url;
            this.kind = kind;
            this.rank = rank;
        }
    }

    private LanAddressUtil() {}

    public static List<LanEntry> getLanAddresses(int port) {
        List<LanEntry> list = new ArrayList<LanEntry>();
        try {
            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            if (ifaces == null) return list;
            while (ifaces.hasMoreElements()) {
                NetworkInterface nif = ifaces.nextElement();
                try {
                    if (!nif.isUp() || nif.isLoopback()) continue;
                } catch (Exception ignored) {
                    continue;
                }
                String rawName = nif.getName() != null ? nif.getName() : "net";
                String lower = rawName.toLowerCase(Locale.US);
                Enumeration<InetAddress> addrs = nif.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    InetAddress ia = addrs.nextElement();
                    if (!(ia instanceof Inet4Address) || ia.isLoopbackAddress()) continue;
                    String ip = ia.getHostAddress();
                    if (ip == null || ip.length() == 0) continue;

                    String kind = "局域网";
                    int rank = 20;
                    if (ip.startsWith("169.254.")) {
                        kind = "链路本地";
                        rank = 90;
                    } else if (ip.startsWith("198.18.") || ip.startsWith("198.19.")) {
                        kind = "代理虚拟网卡";
                        rank = 75;
                    } else if (lower.contains("rmnet") || lower.contains("ccmni") || lower.contains("pdp")) {
                        kind = "移动数据";
                        rank = 80;
                    } else if (lower.startsWith("ap") || lower.contains("swlan") || lower.contains("rndis") || lower.contains("softap")) {
                        kind = "手机热点";
                        rank = 2;
                    } else if (lower.startsWith("wlan") || lower.contains("wifi") || lower.contains("wi-fi")) {
                        kind = "Wi-Fi局域网";
                        rank = ip.startsWith("192.168.") ? 0 : (ip.startsWith("10.") ? 4 : 8);
                    } else if (lower.startsWith("eth") || lower.startsWith("en")) {
                        kind = "以太网";
                        rank = ip.startsWith("192.168.") ? 3 : 10;
                    } else if (lower.contains("tun") || lower.contains("tap") || lower.contains("wg") || lower.contains("tailscale") || lower.contains("vpn")) {
                        kind = "虚拟组网";
                        rank = 40;
                    } else {
                        rank = ip.startsWith("192.168.") ? 12 : (ip.startsWith("10.") ? 16 : 25);
                    }
                    list.add(new LanEntry(rawName, ip, "http://" + ip + ":" + port, kind, rank));
                }
            }
        } catch (Exception ignored) {
        }
        Collections.sort(list, new Comparator<LanEntry>() {
            @Override
            public int compare(LanEntry a, LanEntry b) {
                if (a.rank != b.rank) return a.rank - b.rank;
                return a.address.compareTo(b.address);
            }
        });
        return list;
    }

    public static String escapeJson(String s) {
        if (s == null) return "";
        StringBuilder sb = new StringBuilder(s.length() + 8);
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"': sb.append("\\\""); break;
                case '\\': sb.append("\\\\"); break;
                case '\b': sb.append("\\b"); break;
                case '\f': sb.append("\\f"); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                default:
                    if (c < 0x20) {
                        sb.append(String.format(Locale.US, "\\u%04x", (int) c));
                    } else {
                        sb.append(c);
                    }
            }
        }
        return sb.toString();
    }

    public static String buildLanUrlsJson(List<LanEntry> entries) {
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < entries.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append('"').append(escapeJson(entries.get(i).url)).append('"');
        }
        sb.append(']');
        return sb.toString();
    }

    public static String buildLanEntriesJson(List<LanEntry> entries) {
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < entries.size(); i++) {
            if (i > 0) sb.append(',');
            LanEntry e = entries.get(i);
            sb.append("{\"name\":\"").append(escapeJson(e.name))
              .append("\",\"address\":\"").append(escapeJson(e.address))
              .append("\",\"url\":\"").append(escapeJson(e.url))
              .append("\",\"kind\":\"").append(escapeJson(e.kind))
              .append("\",\"rank\":").append(e.rank).append('}');
        }
        sb.append(']');
        return sb.toString();
    }
}
