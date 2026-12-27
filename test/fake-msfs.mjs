// A simulated MSFS on TCP: understands the requests WristLink makes and records what would have happened.
import net from 'node:net';

const reply = (kind, payload = Buffer.alloc(0)) => {
  const head = Buffer.alloc(12);
  head.writeUInt32LE(12 + payload.length, 0); head.writeUInt32LE(6, 4); head.writeUInt32LE(kind, 8);
  return Buffer.concat([head, payload]);
};
const text = (b, at) => b.toString('latin1', at, b.indexOf(0, at));
const numbers = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((v, i) => b.writeUInt32LE(v, i * 4)); return b; };

export async function fakeMsfs({ port = 0, pipe = null, silent = false } = {}) {
  const msfs = { fired: [], variables: new Map(), app: null, answer: true, pause: 0, reportPause: true, connections: 0, sockets: new Set() };
  const server = net.createServer((socket) => {
    const events = new Map();
    let buffer = Buffer.alloc(0);
    msfs.connections++;
    msfs.sockets.add(socket);
    socket.on('close', () => msfs.sockets.delete(socket)).on('error', () => {});
    const write = (b) => { for (let i = 0; i < b.length; i += 50) socket.write(b.subarray(i, i + 50)); };
    socket.on('data', (d) => {
      buffer = Buffer.concat([buffer, d]);
      while (buffer.length >= 16 && buffer.length >= buffer.readUInt32LE(0)) {
        const size = buffer.readUInt32LE(0), kind = buffer.readUInt32LE(8) & 0xfff, id = buffer.readUInt32LE(12), b = buffer.subarray(16, size);
        buffer = buffer.subarray(size);
        if (silent) continue;
        if (kind === 0x01) {
          msfs.app = text(b, 0);
          const name = Buffer.alloc(256); name.write('Fake MSFS');
          write(reply(2, Buffer.concat([name, numbers(12, 2, 1, 0, 12, 2, 1, 0, 0, 0)])));
        } else if (kind === 0x04) {
          events.set(b.readUInt32LE(0), text(b, 4));
          if (text(b, 4) === 'BAD_EVENT') write(reply(1, numbers(7, id, 0)));
        } else if (kind === 0x0c) msfs.variables.set(b.readUInt32LE(0), [text(b, 4), text(b, 260)]);
        else if (kind === 0x17 && text(b, 4) === 'Pause_EX1') {
          const event = b.readUInt32LE(0);
          msfs.setPause = (flags) => { msfs.pause = flags; write(reply(4, numbers(0xffffffff, event, flags))); };
          msfs.setPause(msfs.pause);
        } else if (kind === 0x05) {
          const name = events.get(b.readUInt32LE(4));
          msfs.fired.push(name);
          if (msfs.reportPause && /^PAUSE_O/.test(name)) msfs.setPause(name === 'PAUSE_ON' ? 1 : 0);
        }
        else if (kind === 0x0e && msfs.answer) {
          const value = Buffer.alloc(8); value.writeDoubleLE(1000 + b.readUInt32LE(4));
          write(reply(8, Buffer.concat([numbers(b.readUInt32LE(0), 0, b.readUInt32LE(4), 0, 1, 1, 1), value])));
        }
      }
    });
  });
  await new Promise((resolve) => (pipe ? server.listen(pipe, resolve) : server.listen(port, '127.0.0.1', resolve)));
  msfs.port = server.address().port;
  msfs.quit = () => { for (const s of msfs.sockets) s.write(reply(3)); };
  msfs.crash = () => { for (const s of msfs.sockets) s.destroy(); };
  msfs.close = () => { msfs.crash(); return new Promise((resolve) => server.close(resolve)); };
  return msfs;
}

export async function until(condition, ms = 4000) {
  const end = Date.now() + ms;
  while (!(await condition())) {
    if (Date.now() > end) throw new Error('condition did not become true');
    await new Promise((r) => setTimeout(r, 10));
  }
}
