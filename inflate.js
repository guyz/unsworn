// Unpacks a block that was packed with raw deflate, at once. The browser's own unpacker only answers later, and the engine asks for its files without waiting.
const N = Uint8Array.of(16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15), LX = Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0), DX = Uint8Array.from({ length: 30 }, (_, i) => i < 2 ? 0 : (i >> 1) - 1);
const LB = new Uint16Array(29), DB = new Uint16Array(30); { let b = 3; for (let i = 0; i < 28; i++) { LB[i] = b; b += 1 << LX[i] } LB[28] = 258; b = 1; for (let i = 0; i < 30; i++) { DB[i] = b; b += 1 << DX[i] } }
function table(len, at, n) {      // code lengths -> what the next bits mean: symbol << 4 | length
  let most = 0; const count = new Uint16Array(17), next = new Uint16Array(17); for (let i = 0; i < n; i++) { const l = len[at + i]; if (l > most) most = l; count[l]++ } count[0] = 0; for (let b = 1; b < 16; b++) next[b + 1] = next[b] + count[b] << 1;
  const t = new Uint16Array(1 << most); for (let i = 0; i < n; i++) { const l = len[at + i]; if (!l) continue; let c = next[l]++, r = 0; for (let k = 0; k < l; k++) { r = r << 1 | c & 1; c >>= 1 } for (let k = r; k < t.length; k += 1 << l) t[k] = i << 4 | l } return t;
}
let fixed = null;
export function inflate(src, size, out = new Uint8Array(size)) {      // out: a buffer to write into, at least that large
  let p = 0, h = 0, b = 0, o = 0; const bits = n => { while (b < n) { h |= src[p++] << b; b += 8 } const v = h & (1 << n) - 1; h >>>= n; b -= n; return v };
  for (let end = 0; !end;) {
    end = bits(1); const kind = bits(2); if (kind === 0) { p -= b >> 3; h = b = 0; const n = src[p] | src[p + 1] << 8; p += 4; out.set(src.subarray(p, p + n), o); p += n; o += n; continue }
    let L, D; if (kind === 1) { if (!fixed) { const l = new Uint8Array(320).fill(8, 0, 144).fill(9, 144, 256).fill(7, 256, 280).fill(8, 280, 288).fill(5, 288, 320); fixed = [table(l, 0, 288), table(l, 288, 32)] } [L, D] = fixed }
    else { const nl = bits(5) + 257, nd = bits(5) + 1, nc = bits(4) + 4, cl = new Uint8Array(19); for (let i = 0; i < nc; i++) cl[N[i]] = bits(3); const C = table(cl, 0, 19), m = C.length - 1, l = new Uint8Array(nl + nd);
      for (let i = 0; i < l.length;) { while (b < 7) { h |= src[p++] << b; b += 8 } const e = C[h & m]; h >>>= e & 15; b -= e & 15; const s = e >> 4; if (s < 16) l[i++] = s; else { const v = s === 16 ? l[i - 1] : 0, n = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7); l.fill(v, i, i + n); i += n } } L = table(l, 0, nl); D = table(l, nl, nd) }
    const lm = L.length - 1, dm = D.length - 1; for (; ;) {
      while (b < 15) { h |= src[p++] << b; b += 8 } const e = L[h & lm], el = e & 15; if (!el) throw Error('inflate'); h >>>= el; b -= el; const s = e >> 4; if (s < 256) { out[o++] = s; continue } if (s === 256) break;
      let n = LB[s - 257]; const x = LX[s - 257]; if (x) n += bits(x); while (b < 15) { h |= src[p++] << b; b += 8 } const f = D[h & dm]; h >>>= f & 15; b -= f & 15; const d = f >> 4; let far = DB[d]; const y = DX[d]; if (y) far += bits(y); if (far > o) throw Error('inflate');
      let q = o - far; if (far >= n && n > 40) { out.copyWithin(o, q, q + n); o += n } else for (const z = o + n; o < z;) out[o++] = out[q++] }
  }
  if (o !== size) throw Error('inflate ' + o + ' of ' + size); return out;
}
