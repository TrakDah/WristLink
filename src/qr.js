// Small dependency-free QR encoder for ASCII URLs: version 5-L, byte mode, mask 0. Ported from qr_local.py.
const SIZE = 37, DATA = 108, ECC = 26;

function mul(a, b) {
  let v = 0;
  for (; b; b >>= 1) { if (b & 1) v ^= a; a = (a << 1) ^ (a & 128 ? 0x11d : 0); }
  return v;
}

export function matrix(text) {
  const raw = Buffer.from(text, 'latin1');
  if (raw.length > 106) throw new Error('Pairing URL too long for QR');
  const byte = (b) => b.toString(2).padStart(8, '0');
  let bits = '0100' + byte(raw.length) + [...raw].map(byte).join('') + '0000';
  bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, '0');
  const data = bits.match(/.{8}/g).map((b) => parseInt(b, 2));
  for (let i = 0; data.length < DATA; i++) data.push(i % 2 ? 0x11 : 0xec);
  let gen = [1];
  for (let i = 0, a = 1; i < ECC; i++, a = mul(a, 2)) {
    const next = Array(gen.length + 1).fill(0);
    gen.forEach((b, j) => { next[j] ^= b; next[j + 1] ^= mul(b, a); });
    gen = next;
  }
  const rem = [...data, ...Array(ECC).fill(0)];
  for (let i = 0; i < DATA; i++) { const f = rem[i]; gen.forEach((g, j) => { rem[i + j] ^= mul(g, f); }); }
  const payload = [...data, ...rem.slice(DATA)].map(byte).join('');

  const n = SIZE, m = Array.from({ length: n }, () => Array(n).fill(null));
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x >= 0 && x < n && y >= 0 && y < n) m[y][x] = Number([0, 1, 3].includes(Math.max(Math.abs(dx), Math.abs(dy))));
    }
  }
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) m[30 + dy][30 + dx] = Number(Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  for (let i = 8; i < n - 8; i++) m[6][i] = m[i][6] = Number(i % 2 === 0);
  const format = 0x77c4;   // ECC L, mask 0
  for (let i = 0; i < 15; i++) {
    const b = (format >> i) & 1;
    m[i < 6 ? i : i < 8 ? i + 1 : n - 15 + i][8] = b;
    m[8][i < 8 ? n - i - 1 : i === 8 ? 7 : 14 - i] = b;
  }
  m[n - 8][8] = 1;
  let j = 0, up = true;
  for (let right = n - 1; right >= 1; right -= 2, up = !up) {
    if (right === 6) right--;
    for (let k = 0; k < n; k++) {
      const y = up ? n - 1 - k : k;
      for (const x of [right, right - 1]) if (m[y][x] === null) m[y][x] = Number(payload[j++] ?? 0) ^ Number((x + y) % 2 === 0);
    }
  }
  return m;
}

export function svg(text) {
  const m = matrix(text), n = m.length + 8;
  const path = m.flatMap((row, y) => row.map((v, x) => (v ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="white"/><path d="${path}" fill="black"/></svg>`;
}
