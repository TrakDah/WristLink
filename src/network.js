import dgram from 'node:dgram';
import net from 'node:net';
import os from 'node:os';

const VIRTUAL = /Hyper-V|vEthernet|VirtualBox|VMware|WSL|TAP-|Wintun|WireGuard|Tailscale|ZeroTier|OpenVPN|Hamachi|NordLynx|VPN/i;

/** The address Windows uses towards other networks. Connecting a UDP socket sends nothing. */
function routeAddress() {
  return new Promise((resolve) => {
    const socket = dgram.createSocket('udp4');
    const done = (ip) => { socket.close(); resolve(ip); };
    socket.on('error', () => done(null));
    socket.connect(80, '192.0.2.1', () => done(socket.address().address));
  });
}

export function selectAddresses(preferred, route, interfaces) {
  const all = Object.entries(interfaces)
    .flatMap(([name, list]) => (list ?? []).filter((a) => a.family === 'IPv4' && !a.internal).map((a) => ({ ip: a.address, virtual: VIRTUAL.test(name) })));
  const sorted = [...all.filter((a) => !a.virtual), ...all.filter((a) => a.virtual)].map((a) => a.ip);
  const first = all.find((a) => a.ip === route)?.virtual ? [] : [route];   // a VPN often owns the default route
  const usable = [preferred, ...first, ...sorted].filter((ip) => net.isIPv4(ip) && !/^(0|127|169\.254|22[4-9]|23\d)\./.test(ip));
  return usable.length ? [...new Set(usable)] : ['127.0.0.1'];
}

export const lanAddresses = async (preferred) => selectAddresses(preferred, await routeAddress(), os.networkInterfaces());
