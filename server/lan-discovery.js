'use strict';

/**
 * 本机多网卡局域网 IP 智能识别、分类标注与优先级排序
 */

const os = require('os');

function getLanAddresses(port) {
  const ifaces = os.networkInterfaces();
  const list = [];
  const isVirtualName = (n) => /vbox|virtual|vmware|vethernet|hyper-v|wsl|clash|mihomo|meta|sing-box|wintun|utun|tun|tap|loopback/i.test(n);
  const isVpnName = (n) => /tailscale|zerotier|wireguard|radmin|hamachi|vpn/i.test(n);
  const isPhysicalName = (n) => /wi-?fi|wlan|以太网|ethernet|en\d|eth\d|本地连接/i.test(n);

  for (const name of Object.keys(ifaces)) {
    for (const info of ifaces[name]) {
      if (info.family === 'IPv4' && !info.internal) {
        const ip = info.address;
        let kind = '局域网';
        let rank = 20;
        if (ip.startsWith('169.254.')) {
          kind = '未分配/链路本地';
          rank = 90;
        } else if (ip.startsWith('198.18.') || ip.startsWith('198.19.')) {
          kind = '代理虚拟网卡';
          rank = 75;
        } else if (isVpnName(name)) {
          kind = '虚拟组网';
          rank = 40;
        } else if (isVirtualName(name) || ip.startsWith('192.168.56.')) {
          kind = '虚拟机网卡';
          rank = 65;
        } else if (isPhysicalName(name)) {
          kind = '推荐局域网';
          rank = ip.startsWith('192.168.') ? 0 : (ip.startsWith('10.') ? 5 : 10);
        } else {
          rank = ip.startsWith('192.168.') ? 12 : (ip.startsWith('10.') ? 16 : 25);
        }
        list.push({ name, address: ip, url: `http://${ip}:${port}`, kind, rank });
      }
    }
  }
  list.sort((a, b) => a.rank - b.rank || a.address.localeCompare(b.address));
  return list;
}

module.exports = { getLanAddresses };
