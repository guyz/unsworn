// Turns ordinary pictures (JPEG, PNG) into the packed format the graphics chip reads (BC7 on PCs, ASTC on phones), on the graphics chip itself.
// Every size of the picture is packed: 4x4 dots become 16 bytes. The result is a texture file of the game engine.
const WGSL = (astc, parts) => /* wgsl */`
struct P { w: u32, h: u32, bw: u32, base: u32, alpha: u32, normal: u32, row: u32 }
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> out: array<vec4u>;
@group(0) @binding(2) var<uniform> p: P;
@group(0) @binding(3) var<storage, read> tab: array<u32>;   // ASTC: number codes (see tables). BC7: the 64 ways to split a block in two
var<private> px: array<vec4f, 16>;
var<private> ix: array<u32, 16>;       // the step of each dot, last try
var<private> ea: vec4f; var<private> eb: vec4f; var<private> keep: array<u32, 16>;   // the best try
var<private> bits: vec4u;
const W4 = array<f32, 16>(0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64);
const W3 = array<f32, 8>(0, 9, 18, 27, 37, 46, 55, 64);
const W2 = array<f32, 4>(0, 21, 43, 64);
fn put(v: u32, at: u32, n: u32) { let i = at >> 5u; let s = at & 31u; bits[i] |= v << s; if (s + n > 32u) { bits[i + 1u] |= v >> (32u - s); } }
fn weight(i: u32, n: u32) -> f32 {
  if (n == 4u) { return W2[i]; }
  ${astc ? 'var w = select((i << 2u) | (i >> 2u), (i << 3u) | i, n == 8u); if (w > 32u) { w++; } return f32(w);' : 'if (n == 8u) { return W3[i]; } return W4[i];'}
}
// The nearest colours the format can store. kind 0: whole block. 1: one half of a split block. 2: two separate sets of steps.
fn quant(kind: u32, a: ptr<function, vec4f>, b: ptr<function, vec4f>) {
  let c = clamp(*a, vec4f(0), vec4f(255)); let d = clamp(*b, vec4f(0), vec4f(255));
${astc ? `
  let o = select(0u, 816u, kind == 2u); let u = vec4u(round(c)) + o; let v = vec4u(round(d)) + o; let g = o + 256u;
  *a = vec4f(f32(tab[g + tab[u.x]]), f32(tab[g + tab[u.y]]), f32(tab[g + tab[u.z]]), select(255.0, f32(tab[g + tab[u.w]]), p.alpha == 1u));
  *b = vec4f(f32(tab[g + tab[v.x]]), f32(tab[g + tab[v.y]]), f32(tab[g + tab[v.z]]), select(255.0, f32(tab[g + tab[v.w]]), p.alpha == 1u));
` : `
  if (kind == 0u) { *a = seven(c); *b = seven(d); return; }
  if (kind == 1u) {
    let a0 = six(c, 0.0); let b0 = six(d, 0.0); let a1 = six(c, 1.0); let b1 = six(d, 1.0); let x = dot(a0 - c, a0 - c) + dot(b0 - d, b0 - d); let y = dot(a1 - c, a1 - c) + dot(b1 - d, b1 - d);
    if (x < y) { *a = a0; *b = b0; } else { *a = a1; *b = b1; } return;
  }
  *a = plain(c); *b = plain(d);
}
fn plain(c: vec4f) -> vec4f { let v = vec3u(clamp(round(c.xyz * 127.0 / 255.0), vec3f(0), vec3f(127))); return vec4f(vec3f((v << vec3u(1)) | (v >> vec3u(6))), round(c.w)); }
fn six(c: vec4f, q: f32) -> vec4f { let v = vec3u(clamp(round((c.xyz * 127.0 / 255.0 - q) / 2.0), vec3f(0), vec3f(63)) * 2.0 + q); return vec4f(vec3f((v << vec3u(1)) | (v >> vec3u(6))), 255.0); }
fn seven(c: vec4f) -> vec4f {      // seven bits a channel and one bit that all four share
  let a = clamp(floor(c / 2.0 + 0.5), vec4f(0), vec4f(127)) * 2.0; let b = clamp(floor((c - 1.0) / 2.0 + 0.5), vec4f(0), vec4f(127)) * 2.0 + 1.0;
  if (p.alpha == 0u) { return vec4f(b.xyz, 255.0); }
  let da = a - c; let db = b - c; return select(b, a, dot(da, da) < dot(db, db));
`}}
// Gives every dot of the group its nearest step between the two end colours and returns the squared error.
fn assign(a: vec4f, b: vec4f, group: u32, ch: vec4f, n: u32) -> f32 {
  var err = 0.0; let d = (b - a) * ch; let l = max(dot(d, d), 1e-6);
  for (var i = 0u; i < 16u; i++) { if (((group >> i) & 1u) == 0u) { continue; }
    let g = i32(round(clamp(dot(px[i] - a, d) / l, 0.0, 1.0) * f32(n - 1u))); var best = 1e20;
    for (var k = max(0, g - 1); k <= min(i32(n) - 1, g + 1); k++) { let w = weight(u32(k), n); let c = (floor((a * (64.0 - w) + b * w + 32.0) / 64.0) - px[i]) * ch; let e = dot(c, c); if (e < best) { best = e; ix[i] = u32(k); } }
    err += best;
  }
  return err;
}
// Finds two end colours for a group of dots and a set of channels.
fn fit(kind: u32, group: u32, ch: vec4f, n: u32) -> f32 {
  var mean = vec4f(0); var lo = vec4f(255); var hi = vec4f(0); var cnt = 0.0;
  for (var i = 0u; i < 16u; i++) { if (((group >> i) & 1u) == 1u) { mean += px[i]; lo = min(lo, px[i]); hi = max(hi, px[i]); cnt += 1.0; } }
  mean /= cnt; var c0 = vec4f(0); var c1 = vec4f(0); var c2 = vec4f(0); var c3 = vec4f(0);
  for (var i = 0u; i < 16u; i++) { if (((group >> i) & 1u) == 1u) { let d = (px[i] - mean) * ch; c0 += d * d.x; c1 += d * d.y; c2 += d * d.z; c3 += d * d.w; } }
  var v = (hi - lo) * ch; let m4 = mat4x4f(c0, c1, c2, c3); var big = 0u; for (var i = 1u; i < 4u; i++) { if (m4[i][i] > m4[big][big]) { big = i; } } if (m4[big][big] > 0.0) { v = m4[big]; }
  for (var i = 0u; i < 6u; i++) { let q = m4 * v; let m = max(max(abs(q.x), abs(q.y)), max(abs(q.z), abs(q.w))); if (m < 1e-6) { break; } v = q / m; }
  v = v / max(length(v), 1e-6); var t0 = 1e9; var t1 = -1e9; for (var i = 0u; i < 16u; i++) { if (((group >> i) & 1u) == 1u) { let t = dot((px[i] - mean) * ch, v); t0 = min(t0, t); t1 = max(t1, t); } }
  var a = mean + v * t0; var b = mean + v * t1; quant(kind, &a, &b); var err = assign(a, b, group, ch, n); keep = ix; ea = a; eb = b;
  for (var r = 0u; r < 4u && err > 0.0; r++) {     // the best end colours for the chosen steps, then the best steps again
    var aa = 0.0; var ab = 0.0; var bb = 0.0; var ra = vec4f(0); var rb = vec4f(0);
    for (var i = 0u; i < 16u; i++) { if (((group >> i) & 1u) == 1u) { let w = weight(ix[i], n) / 64.0; let u = 1.0 - w; aa += u * u; ab += u * w; bb += w * w; ra += px[i] * u; rb += px[i] * w; } }
    let det = aa * bb - ab * ab; if (abs(det) < 1e-4) { break; }
    a = (ra * bb - rb * ab) / det; b = (rb * aa - ra * ab) / det; quant(kind, &a, &b); let e = assign(a, b, group, ch, n); if (e < err) { err = e; keep = ix; ea = a; eb = b; } else { break; }
  }
  return err;
}
fn dual(best: f32) -> f32 {      // one channel gets its own steps, for pictures whose channels have nothing to do with each other
  var most = best; let sh = ${astc ? 'p.alpha == 1u' : 'p.alpha == 1u'}; if (sh) { return best; }
  for (var c = 0u; c < 3u; c++) { if (p.normal == 1u && c != 0u) { break; }
    var one = vec4f(0); one[c] = 1.0; let e1 = fit(2u, 0xffffu, one, 4u); if (e1 >= most) { continue; } let a1 = ea[c]; let b1 = eb[c]; let k1 = keep; let e2 = fit(2u, 0xffffu, vec4f(1) - one, 4u); if (e1 + e2 >= most) { continue; }
    most = e1 + e2; bits = vec4u(0); var a = ea; var b = eb; var k2 = keep;
${astc ? `
    a[c] = a1; b[c] = b1; var k3 = k1; if (dot(a.xyz, vec3f(1)) > dot(b.xyz, vec3f(1))) { let t = a; a = b; b = t; for (var i = 0u; i < 16u; i++) { k2[i] = 3u - k2[i]; k3[i] = 3u - k3[i]; } }
    put(0x442u | (8u << 13u), 0u, 17u); let u = vec4u(a); let v = vec4u(b); let q = array<u32, 6>(tab[816u + u.x], tab[816u + v.x], tab[816u + u.y], tab[816u + v.y], tab[816u + u.z], tab[816u + v.z]); var at = 17u;
    for (var g = 0u; g < 6u; g += 3u) { let Q = tab[691u + (q[g] >> 5u) + 5u * (q[g + 1u] >> 5u) + 25u * (q[g + 2u] >> 5u)]; put(q[g] & 31u, at, 5u); put(Q & 7u, at + 5u, 3u); put(q[g + 1u] & 31u, at + 8u, 5u); put((Q >> 3u) & 3u, at + 13u, 2u); put(q[g + 2u] & 31u, at + 15u, 5u); put((Q >> 5u) & 3u, at + 20u, 2u); at += 22u; }
    put(c, 62u, 2u); let low = bits; bits = vec4u(0); for (var i = 0u; i < 16u; i++) { put(k2[i], i * 4u, 2u); put(k3[i], i * 4u + 2u, 2u); } bits = low | vec4u(reverseBits(bits.w), reverseBits(bits.z), reverseBits(bits.y), reverseBits(bits.x));
` : `
    a[c] = 255.0; b[c] = 255.0; var a2 = u32(a1); var b2 = u32(b1); var k3 = k1;
    if (k2[0] > 1u) { let t = a; a = b; b = t; for (var i = 0u; i < 16u; i++) { k2[i] = 3u - k2[i]; } } if (k3[0] > 1u) { let t = a2; a2 = b2; b2 = t; for (var i = 0u; i < 16u; i++) { k3[i] = 3u - k3[i]; } }
    put(32u, 0u, 6u); put(c + 1u, 6u, 2u); for (var i = 0u; i < 3u; i++) { put(u32(a[i]) >> 1u, 8u + i * 14u, 7u); put(u32(b[i]) >> 1u, 15u + i * 14u, 7u); } put(a2, 50u, 8u); put(b2, 58u, 8u);
    put(k2[0], 66u, 1u); put(k3[0], 97u, 1u); for (var i = 1u; i < 16u; i++) { put(k2[i], 65u + i * 2u, 2u); put(k3[i], 96u + i * 2u, 2u); }
`}
  }
  return most;
}
${astc ? '' : `
fn spread(c: mat3x3f) -> f32 {     // what is left when a group of colours is pressed onto one line
  var v = c[0]; if (c[1].y > c[0].x && c[1].y > c[2].z) { v = c[1]; } else if (c[2].z > c[0].x) { v = c[2]; } for (var i = 0u; i < 3u; i++) { v = c * v; v /= max(max(abs(v.x), abs(v.y)), max(abs(v.z), 1e-6)); }
  let l = dot(v, v); if (l < 1e-9) { return 0.0; } return max(0.0, c[0].x + c[1].y + c[2].z - dot(v, c * v) / l);
}
fn split(best: f32) -> f32 {
  var s = vec3f(0); var full = mat3x3f(); for (var i = 0u; i < 16u; i++) { let q = px[i].xyz; s += q; full += mat3x3f(q * q.x, q * q.y, q * q.z); }
  var top = array<f32, 3>(1e20, 1e20, 1e20); var who = array<u32, 3>(0u, 0u, 0u);
  for (var k = 0u; k < 64u; k++) { let g = tab[k] & 0xffffu; var s1 = vec3f(0); var m1 = mat3x3f(); var n = 0.0;
    for (var i = 0u; i < 16u; i++) { if (((g >> i) & 1u) == 1u) { let q = px[i].xyz; s1 += q; m1 += mat3x3f(q * q.x, q * q.y, q * q.z); n += 1.0; } }
    let s0 = s - s1; let n0 = 16.0 - n; let a = m1 - mat3x3f(s1 * s1.x, s1 * s1.y, s1 * s1.z) * (1.0 / n); let b = full - m1 - mat3x3f(s0 * s0.x, s0 * s0.y, s0 * s0.z) * (1.0 / n0); let e = spread(a) + spread(b);
    if (e < top[0]) { top[2] = top[1]; who[2] = who[1]; top[1] = top[0]; who[1] = who[0]; top[0] = e; who[0] = k; } else if (e < top[1]) { top[2] = top[1]; who[2] = who[1]; top[1] = e; who[1] = k; } else if (e < top[2]) { top[2] = e; who[2] = k; }
  }
  var most = best;
  for (var t = 0u; t < 3u; t++) { let k = who[t]; let g = tab[k] & 0xffffu; let anchor = tab[k] >> 16u; let c3 = vec4f(1, 1, 1, 0);
    let e0 = fit(1u, 0xffffu ^ g, c3, 8u); if (e0 >= most) { continue; } var a0 = ea; var b0 = eb; var k0 = keep; let e1 = fit(1u, g, c3, 8u); if (e0 + e1 >= most) { continue; } most = e0 + e1; var a1 = ea; var b1 = eb; for (var i = 0u; i < 16u; i++) { if (((g >> i) & 1u) == 1u) { k0[i] = keep[i]; } }
    if (k0[0] > 3u) { let x = a0; a0 = b0; b0 = x; for (var i = 0u; i < 16u; i++) { if (((g >> i) & 1u) == 0u) { k0[i] = 7u - k0[i]; } } } if (k0[anchor] > 3u) { let x = a1; a1 = b1; b1 = x; for (var i = 0u; i < 16u; i++) { if (((g >> i) & 1u) == 1u) { k0[i] = 7u - k0[i]; } } }
    bits = vec4u(0); put(2u, 0u, 2u); put(k, 2u, 6u); let u = array<vec4u, 4>(vec4u(a0), vec4u(b0), vec4u(a1), vec4u(b1)); for (var c = 0u; c < 3u; c++) { for (var j = 0u; j < 4u; j++) { put(u[j][c] >> 2u, 8u + c * 24u + j * 6u, 6u); } }
    put((u[0].x >> 1u) & 1u, 80u, 1u); put((u[2].x >> 1u) & 1u, 81u, 1u); var at = 82u; for (var i = 0u; i < 16u; i++) { let n = select(3u, 2u, i == 0u || i == anchor); put(k0[i], at, n); at += n; }
  }
  return most;
}`}
@compute @workgroup_size(8, 8) fn pack(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= p.bw || (id.y * 4u >= p.h && id.y > 0u)) { return; }
  let al = p.alpha == 1u;
  for (var i = 0u; i < 16u; i++) { let q = min(vec2u(id.xy * 4u + vec2u(i & 3u, i >> 2u)), vec2u(p.w, p.h) - 1u); var c = round(textureLoad(src, q, 0) * 255.0); if (!al) { c.w = 255.0; } if (p.normal == 1u) { c.z = 255.0; } px[i] = c; }
  let err = fit(0u, 0xffffu, vec4f(1), ${astc ? 'select(16u, 8u, al)' : '16u'}); bits = vec4u(0);
${astc ? `
  let n = select(16u, 8u, al); if (dot(ea.xyz, vec3f(1)) > dot(eb.xyz, vec3f(1))) { let t = ea; ea = eb; eb = t; for (var i = 0u; i < 16u; i++) { keep[i] = n - 1u - keep[i]; } }
  put(select(0x242u, 0x53u, al) | (select(8u, 12u, al) << 13u), 0u, 17u);
  let e0 = vec4u(ea); let e1 = vec4u(eb); let q = array<u32, 8>(tab[e0.x], tab[e1.x], tab[e0.y], tab[e1.y], tab[e0.z], tab[e1.z], tab[e0.w], tab[e1.w]); let cnt = select(6u, 8u, al); var at = 17u;
  for (var g = 0u; g < cnt; g += 5u) {     // five values share the eight bits of their threes
    var tr = 0u; var mul = 1u; for (var i = 0u; i < 5u && g + i < cnt; i++) { tr += (q[g + i] >> 6u) * mul; mul *= 3u; } let T = tab[448u + tr];
    let sh = array<u32, 5>(0u, 2u, 4u, 5u, 7u); let nb = array<u32, 5>(2u, 2u, 1u, 2u, 1u);
    for (var i = 0u; i < 5u && g + i < cnt; i++) { put(q[g + i] & 63u, at, 6u); at += 6u; put((T >> sh[i]) & ((1u << nb[i]) - 1u), at, nb[i]); at += nb[i]; }
  }
  let wb = select(4u, 3u, al); let low = bits; bits = vec4u(0); for (var i = 0u; i < 16u; i++) { put(keep[i], i * wb, wb); }
  bits = low | vec4u(reverseBits(bits.w), reverseBits(bits.z), reverseBits(bits.y), reverseBits(bits.x));
  if (err > 24.0) { let e = dual(err); }
` : `
  if (keep[0] > 7u) { let t = ea; ea = eb; eb = t; for (var i = 0u; i < 16u; i++) { keep[i] = 15u - keep[i]; } }
  let e0 = vec4u(ea); let e1 = vec4u(eb); put(64u, 0u, 7u); for (var i = 0u; i < 4u; i++) { put(e0[i] >> 1u, 7u + i * 14u, 7u); put(e1[i] >> 1u, 14u + i * 14u, 7u); } put(e0.x & 1u, 63u, 1u); put(e1.x & 1u, 64u, 1u);
  put(keep[0], 65u, 3u); for (var i = 1u; i < 16u; i++) { put(keep[i], 64u + i * 4u, 4u); }
  if (err > 24.0 && !al) { var e = split(err); if (e > 24.0) { e = dual(e); } }
`}
  out[p.base + id.y * p.row + id.x] = bits;
}`;
const HALF = /* wgsl */`@group(0) @binding(0) var a: texture_2d<f32>; @group(0) @binding(1) var b: texture_storage_2d<rgba8unorm, write>;
@compute @workgroup_size(8, 8) fn half(@builtin(global_invocation_id) id: vec3u) { let s = textureDimensions(b); if (any(id.xy >= s)) { return; } let m = textureDimensions(a) - 1u; let q = id.xy * 2u;
  let c = round(textureLoad(a, min(q, m), 0) * 255.0) + round(textureLoad(a, min(q + vec2u(1, 0), m), 0) * 255.0) + round(textureLoad(a, min(q + vec2u(0, 1), m), 0) * 255.0) + round(textureLoad(a, min(q + vec2u(1, 1), m), 0) * 255.0); textureStore(b, id.xy, floor((c + 2.0) / 4.0) / 255.0); }`;

// The 64 ways BC7 splits a block in two: one bit a dot, and in the upper half the dot whose top bit is left out. Read from the graphics chip by splits.html.
const SPLITS = [1035468, 1017992, 1044206, 1043656, 1034368, 1048300, 1048264, 1043584, 1034240, 1048556, 1048192, 1042432, 1048552, 1048320, 1048560, 1044480, 1046288, 131214, 553216, 133326, 131212, 553744, 536832, 1019086, 133260, 536848, 157286, 145004, 530408, 528368, 160142, 145820, 1026730, 1044720, 416346, 537548, 146492, 546218, 1021590, 1025370, 160718, 529352, 143948, 146396, 158102, 1033020, 1022310, 394848, 393842, 132324, 413248, 534304, 1034550, 1020780, 145862, 156572, 1020726, 1023174, 1016190, 1042200, 1035504, 135116, 161604, 1044002];

function tables() {      // ASTC writes a colour value as one of 192 steps: six bits and a three-way digit; five such digits share eight bits
  const t = new Uint32Array(816 + 256 + 160), val = [];
  for (let c = 0; c < 192; c++) { const m = c & 63, D = c >> 6, A = m & 1 ? 511 : 0, b = m >> 1, B = (b << 4) | (b >> 4); let T = D * 5 + B; T ^= A; val[c] = (A & 0x80) | (T >> 2); t[256 + c] = val[c]; }
  for (let v = 0; v < 256; v++) { let best = 0; for (let c = 1; c < 192; c++) if (Math.abs(val[c] - v) < Math.abs(val[best] - v)) best = c; t[v] = best; }
  for (let T = 255; T >= 0; T--) { let C, t0, t1, t2, t3, t4; const bit = (x, i) => (x >> i) & 1;
    if (((T >> 2) & 7) === 7) { C = (((T >> 5) & 7) << 2) | (T & 3); t4 = t3 = 2 } else { C = T & 31; if (((T >> 5) & 3) === 3) { t4 = 2; t3 = bit(T, 7) } else { t4 = bit(T, 7); t3 = (T >> 5) & 3 } }
    if ((C & 3) === 3) { t2 = 2; t1 = bit(C, 4); t0 = (bit(C, 3) << 1) | (bit(C, 2) & (1 - bit(C, 3))) } else if (((C >> 2) & 3) === 3) { t2 = 2; t1 = 2; t0 = C & 3 } else { t2 = bit(C, 4); t1 = (C >> 2) & 3; t0 = (bit(C, 1) << 1) | (bit(C, 0) & (1 - bit(C, 1))) }
    t[448 + t0 + 3 * t1 + 9 * t2 + 27 * t3 + 81 * t4] = T }
  const v5 = []; for (let c = 0; c < 160; c++) { const m = c & 31, D = c >> 5, A = m & 1 ? 511 : 0, b = m >> 1, B = (b << 5) | (b >> 3); let T = D * 6 + B; T ^= A; v5[c] = (A & 0x80) | (T >> 2); t[816 + 256 + c] = v5[c]; }     // and 160 steps: five bits and a five-way digit, three of them share seven bits
  for (let v = 0; v < 256; v++) { let best = 0; for (let c = 1; c < 160; c++) if (Math.abs(v5[c] - v) < Math.abs(v5[best] - v)) best = c; t[816 + v] = best; }
  for (let Q = 127; Q >= 0; Q--) { const bit = i => (Q >> i) & 1; let q0, q1, q2, C;
    if (((Q >> 1) & 3) === 3 && ((Q >> 5) & 3) === 0) { q2 = (bit(0) << 2) | ((bit(4) & (1 - bit(0))) << 1) | (bit(3) & (1 - bit(0))); q1 = q0 = 4 }
    else { if (((Q >> 1) & 3) === 3) { q2 = 4; C = (((Q >> 3) & 3) << 3) | ((~(Q >> 5) & 3) << 1) | bit(0) } else { q2 = (Q >> 5) & 3; C = Q & 31 } if ((C & 7) === 5) { q1 = 4; q0 = (C >> 3) & 3 } else { q1 = (C >> 3) & 3; q0 = C & 7 } }
    t[691 + q0 + 5 * q1 + 25 * q2] = Q }
  return t;
}

export class Packer {
  waiting = 0;
  static async open(dev, kind) {      // dev: the graphics device of the engine
    const p = new Packer(), bc = dev.features.has('texture-compression-bc'), as = dev.features.has('texture-compression-astc'); p.dev = dev;
    p.kind = kind || (bc ? 'bc7' : as ? 'astc' : 'none'); p.format = p.kind === 'astc' ? 'astc-4x4-unorm' : 'bc7-rgba-unorm';
    const make = (code, entryPoint) => dev.createComputePipelineAsync({ layout: 'auto', compute: { module: dev.createShaderModule({ code }), entryPoint } });
    [p.packing, p.halving] = await Promise.all([make(WGSL(p.kind === 'astc'), 'pack'), make(HALF, 'half')]);
    const tb = p.kind === 'astc' ? tables() : Uint32Array.from(SPLITS); p.tab = dev.createBuffer({ size: tb.byteLength, usage: 128 | 8 }); dev.queue.writeBuffer(p.tab, 0, tb); return p;
  }
  // all sizes of a picture, and where each one lies in the buffer (rows start at multiples of 256 bytes)
  static sizes(w, h, skip) {
    const l = [], n = 1 + Math.floor(Math.log2(Math.max(w, h))); let base = 0; for (let i = 0; i < n; i++) { const mw = Math.max(1, w >> i), mh = Math.max(1, h >> i), bw = Math.ceil(mw / 4), bh = Math.ceil(mh / 4), row = Math.ceil(bw / 16) * 16; l.push({ w: mw, h: mh, bw, bh, row, base }); if (i >= skip) base += row * bh }
    return { l, bytes: base * 16 };
  }
  texture({ l }, skip, e, from) {      // the finished picture, filled from a buffer
    const t = this.dev.createTexture({ size: [l[skip].bw * 4, l[skip].bh * 4], format: this.format, mipLevelCount: l.length - skip, usage: 4 | 2 | 1, viewFormats: [this.format + '-srgb'], label: 'picture' });
    for (let i = skip; i < l.length; i++) e.copyBufferToTexture({ buffer: from, offset: l[i].base * 16, bytesPerRow: l[i].row * 16, rowsPerImage: l[i].bh }, { texture: t, mipLevel: i - skip }, [l[i].bw * 4, l[i].bh * 4, 1]); return t;
  }
  // picture: ImageBitmap. skip: how many of the largest sizes to leave out. keep: called with the bytes, for the next visit.
  async pack(bmp, { alpha = false, normal = false, skip = 0, keep = null } = {}) {
    const d = this.dev, w = bmp.width, h = bmp.height, S = Packer.sizes(w, h, skip), l = S.l, n = l.length;
    const tx = d.createTexture({ size: [w, h], format: 'rgba8unorm', mipLevelCount: n, usage: 4 | 8 | 2 | 16 | 1 }); d.queue.copyExternalImageToTexture({ source: bmp }, { texture: tx, premultipliedAlpha: false }, [w, h]);
    const out = d.createBuffer({ size: S.bytes, usage: 128 | 4 }), back = keep && d.createBuffer({ size: S.bytes, usage: 1 | 8 }), trash = [tx, out], e = d.createCommandEncoder(), view = i => tx.createView({ baseMipLevel: i, mipLevelCount: 1 }), c = e.beginComputePass();
    c.setPipeline(this.halving); for (let i = 1; i < n; i++) { c.setBindGroup(0, d.createBindGroup({ layout: this.halving.getBindGroupLayout(0), entries: [{ binding: 0, resource: view(i - 1) }, { binding: 1, resource: view(i) }] })); c.dispatchWorkgroups(Math.ceil(l[i].w / 8), Math.ceil(l[i].h / 8)) }
    c.setPipeline(this.packing); for (let i = skip; i < n; i++) { const s = l[i], u = d.createBuffer({ size: 32, usage: 64 | 8 }); trash.push(u); d.queue.writeBuffer(u, 0, new Uint32Array([s.w, s.h, s.bw, s.base, alpha ? 1 : 0, normal ? 1 : 0, s.row])); const en = [{ binding: 0, resource: view(i) }, { binding: 1, resource: { buffer: out } }, { binding: 2, resource: { buffer: u } }, { binding: 3, resource: { buffer: this.tab } }];
      c.setBindGroup(0, d.createBindGroup({ layout: this.packing.getBindGroupLayout(0), entries: en })); c.dispatchWorkgroups(Math.ceil(s.bw / 8), Math.ceil(s.bh / 8)) }
    c.end(); const t = this.texture(S, skip, e, out); if (back) e.copyBufferToBuffer(out, 0, back, 0, S.bytes); d.queue.submit([e.finish()]); await d.queue.onSubmittedWorkDone(); trash.forEach(x => x.destroy());
    if (back) {      // at most two pictures wait to be written, so that they do not pile up in memory
      while (this.waiting >= 2) await new Promise(r => setTimeout(r, 5)); this.waiting++;
      back.mapAsync(1).then(() => { const b = back.getMappedRange().slice(0); back.destroy(); return keep(b) }).catch(() => { }).then(() => this.waiting--) }
    return t;
  }
  // raw: an unpacked picture with all its sizes on the graphics chip. It is packed into t, which has the packed format and the same sizes.
  squeeze(raw, t, n, alpha, submit) {
    const d = this.dev, S = Packer.sizes(raw.width, raw.height, 0), out = d.createBuffer({ size: S.bytes, usage: 128 | 4 }), trash = [out], e = d.createCommandEncoder(), c = e.beginComputePass(); c.setPipeline(this.packing);
    for (let i = 0; i < n; i++) { const s = S.l[i], u = d.createBuffer({ size: 32, usage: 64 | 8 }); trash.push(u); d.queue.writeBuffer(u, 0, new Uint32Array([s.w, s.h, s.bw, s.base, alpha ? 1 : 0, 0, s.row]));
      c.setBindGroup(0, d.createBindGroup({ layout: this.packing.getBindGroupLayout(0), entries: [{ binding: 0, resource: raw.createView({ baseMipLevel: i, mipLevelCount: 1 }) }, { binding: 1, resource: { buffer: out } }, { binding: 2, resource: { buffer: u } }, { binding: 3, resource: { buffer: this.tab } }] })); c.dispatchWorkgroups(Math.ceil(s.bw / 8), Math.ceil(s.bh / 8)) }
    c.end(); for (let i = 0; i < n; i++) { const s = S.l[i]; e.copyBufferToTexture({ buffer: out, offset: s.base * 16, bytesPerRow: s.row * 16, rowsPerImage: s.bh }, { texture: t, mipLevel: i }, [s.bw * 4, s.bh * 4, 1]) } submit.call(d.queue, [e.finish()]); trash.forEach(x => x.destroy());
  }
  unpack(bytes, w, h, skip) {      // a picture kept from an earlier visit
    const d = this.dev, S = Packer.sizes(w, h, skip); if (bytes.byteLength !== S.bytes) return null; const b = d.createBuffer({ size: S.bytes, usage: 4, mappedAtCreation: true }); new Uint8Array(b.getMappedRange()).set(new Uint8Array(bytes)); b.unmap(); const e = d.createCommandEncoder(), t = this.texture(S, skip, e, b); d.queue.submit([e.finish()]); b.destroy(); return t;
  }
}
