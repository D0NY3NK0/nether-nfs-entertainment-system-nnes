'use strict';
/* A small QR code maker (byte mode, error level M, versions 1-10), enough for the authenticator setup link. */
const SPEC = [null, [10, 1, 16], [16, 1, 28], [26, 1, 44], [18, 2, 32], [24, 2, 43], [16, 4, 27], [18, 4, 31], [22, 2, 38, 2, 39], [22, 3, 36, 2, 37], [26, 4, 43, 1, 44]];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

const EXP = new Array(512), LOG = new Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
function ecc(data, n) {
  let gen = [1];
  for (let i = 0; i < n; i++) { const next = new Array(gen.length + 1).fill(0); gen.forEach((g, j) => { next[j] ^= g; next[j + 1] ^= mul(g, EXP[i]); }); gen = next; }
  const rem = new Array(n).fill(0);
  for (const d of data) { const f = d ^ rem.shift(); rem.push(0); for (let j = 0; j < n; j++) rem[j] ^= mul(gen[j + 1], f); }
  return rem;
}
const bch = (value, poly, bits) => { let r = value << bits; const len = x => 32 - Math.clz32(x); while (len(r) >= len(poly)) r ^= poly << (len(r) - len(poly)); return (value << bits) | r; };

function matrix(text) {
  const bytes = [...Buffer.from(text, 'utf8')];
  let v = 1;
  const capacity = s => s[1] * s[2] + (s[3] || 0) * (s[4] || 0);
  while (v <= 10 && bytes.length + (v < 10 ? 2 : 3) > capacity(SPEC[v])) v++;
  if (v > 10) throw new Error('Too long for a QR code');
  const [ecLen, n1, d1, n2 = 0, d2 = 0] = SPEC[v];
  const bits = [], put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(4, 4); put(bytes.length, v < 10 ? 8 : 16); bytes.forEach(b => put(b, 8));
  const total = n1 * d1 + n2 * d2;
  put(0, Math.min(4, total * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const words = []; for (let i = 0; i < bits.length; i += 8) words.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; words.length < total; pad ^= 0xec ^ 0x11) words.push(pad);
  const blocks = []; let at = 0;
  for (let i = 0; i < n1 + n2; i++) { const len = i < n1 ? d1 : d2, d = words.slice(at, at + len); at += len; blocks.push({ d, e: ecc(d, ecLen) }); }
  const stream = [];
  for (let i = 0; i < Math.max(d1, d2); i++) blocks.forEach(b => { if (i < b.d.length) stream.push(b.d[i]); });
  for (let i = 0; i < ecLen; i++) blocks.forEach(b => stream.push(b.e[i]));

  const N = 17 + 4 * v, m = Array.from({ length: N }, () => new Array(N).fill(null));
  const set = (r, c, x) => { if (r >= 0 && r < N && c >= 0 && c < N) m[r][c] = x ? 1 : 0; };
  for (const [r0, c0] of [[0, 0], [0, N - 7], [N - 7, 0]]) for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) set(r0 + r, c0 + c, r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r % 6 === 0 || c % 6 === 0 || (r >= 2 && r <= 4 && c >= 2 && c <= 4)));
  for (const r of ALIGN[v]) for (const c of ALIGN[v]) if (m[r][c] === null) for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(r + y, c + x, Math.max(Math.abs(x), Math.abs(y)) !== 1);
  for (let i = 8; i < N - 8; i++) { if (m[6][i] === null) set(6, i, i % 2 === 0); if (m[i][6] === null) set(i, 6, i % 2 === 0); }
  const fmt = bch(0, 0x537, 10) ^ 0x5412;          // level M, mask 0
  for (let i = 0; i < 15; i++) {
    const b = (fmt >>> i) & 1;
    set(i < 6 ? i : i < 8 ? i + 1 : N - 15 + i, 8, b);
    set(8, i < 8 ? N - 1 - i : i === 8 ? 7 : 14 - i, b);
  }
  set(N - 8, 8, 1);
  if (v >= 7) { const info = bch(v, 0x1f25, 12); for (let i = 0; i < 18; i++) { const b = (info >>> i) & 1, r = Math.floor(i / 3), c = N - 11 + (i % 3); set(r, c, b); set(c, r, b); } }
  let k = 0, up = true;
  for (let col = N - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let i = 0; i < N; i++) {
      const r = up ? N - 1 - i : i;
      for (const c of [col, col - 1]) {
        if (m[r][c] !== null) continue;
        const bit = k < stream.length * 8 ? (stream[k >>> 3] >>> (7 - (k & 7))) & 1 : 0; k++;
        m[r][c] = bit ^ ((r + c) % 2 === 0 ? 1 : 0);
      }
    }
    up = !up;
  }
  return m;
}
// as an SVG picture: black on white with the required quiet border
function svg(text) {
  const m = matrix(text), N = m.length;
  let d = ''; m.forEach((row, r) => row.forEach((x, c) => { if (x) d += `M${c + 4} ${r + 4}h1v1h-1z`; }));
  return `<svg viewBox="0 0 ${N + 8} ${N + 8}" width="220" height="220" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
module.exports = { matrix, svg };
