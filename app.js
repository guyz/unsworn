// Loads the game in the browser. The engine asks for the files of one area at a time (see src/core/web.gd); this page fetches them, turns the
// pictures into the format of the graphics chip, puts them into the engine's file system and takes them out again as soon as they are loaded.
import { Packer } from './tex.js?v=89919ccd'; import { Sound } from './sound.js?v=89919ccd'; import { prepare } from './gpu.js?v=89919ccd'; import { inflate } from './inflate.js?v=89919ccd';
const $ = s => document.querySelector(s), sub = $('#sub'), bar = $('#bar'), fill = $('#bar i'), go = $('#go'), front = $('#front'), Q = new URLSearchParams(location.search), wait = ms => new Promise(r => setTimeout(r, ms));
const TEST = Q.has('plan'), KEEP = matchMedia('(pointer: coarse)').matches || Q.has('touch'); window.LOG = []; const t0 = performance.now(), say = (k, ...a) => { if (TEST) LOG.push(((performance.now() - t0) / 1000).toFixed(1) + ' ' + k + ' ' + a.map(String).join(' ')); else if (k !== '.') console.warn(...a) };
Error.stackTraceLimit = 90; addEventListener('error', e => { say('JSERR', e.message, (e.error?.stack || '').slice(0, 9000)); trip.bad('error', e.message); if (!TEST && Site.loading) setTimeout(() => performance.now() - drawn > 2500 && anew('an error: ' + e.message), 3000) });      // an error inside the engine ends its pictures for good
 addEventListener('unhandledrejection', e => { say('REJ', e.reason?.stack || e.reason); trip.bad('error', e.reason?.message || e.reason) });

// ---------- the record of a loading
// A phone can stop in the middle of a loading without a word, and then only what was written down before tells where. So every step that can keep the page waiting is
// written down before it begins (localStorage, about two millionths of a second each): "step" for the steps that stay in the list, "at" for the one call the page is in right now.
// A small worker expects a beat from the page every second. When none has come for five seconds, it writes that down with the time. It uses Cache Storage, because that still
// works while the page stands still. IndexedDB does not: its writes wait for the page. The next start shows the last loading in one line when it did not finish.
const trip = {
  on: KEEP && !TEST || Q.has('trip'), t: 0, r: null, busy: false, now: '', n: 0, pics: -1, errors: 0, old: null, line: '', w: null, beat: 0, hidden: false,
  put(k, v) { if (this.on) try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch { } },
  sec() { return ((performance.now() - this.t) / 1000).toFixed(1) }, save() { this.put('fs-trip', JSON.stringify(this.r)) },
  begin(word) { if (!this.on) return; this.t = performance.now(); this.busy = true; this.pics = -1; this.r = { v: FILES.when || '', d: Date.now(), s: 'opening', m: light + (link?.calm ? 'c' : ''), l: [] }; this.now = ''; this.put('fs-at', null); this.save();
    try { const w = this.w = new Worker(URL.createObjectURL(new Blob([`let c, last = 0, own = Date.now(), away = false, told = 0, text = ''; const u = ${JSON.stringify(new URL('trip', location).href)}, open = caches.open('unsworn-trip').then(x => c = x).then(() => c.delete(u)), put = o => c?.put(u, new Response(JSON.stringify(o))).catch(() => 0);
      onmessage = e => { const n = Date.now(); if (told) { put({ from: last, s: (n - last) / 1000, text, back: 1 }); told = 0 } last = n; [text, away] = e.data };
      setInterval(() => { const n = Date.now(); if (n - own > 2500 && last) last = Math.max(last, n - 1000); own = n; if (!last || away) return; const s = (n - last) / 1000; if (s >= 5 && s - told >= 3 && s < 900) { told = s; put({ from: last, s, text }) } }, 1000)`], { type: 'text/javascript' }))); w.onerror = () => { this.w = null } } catch { } },
  state(s, t) { if (!this.r) return; this.r.s = s; this.busy = s === 'opening' || s === 'loading'; if (!this.busy) { this.names(false); this.at(''); this.pics = -1 } this.step(t) },
  step(t) { if (!this.r) return; const l = this.r.l, row = [this.sec(), String(t).slice(0, 140)], same = x => x.replace(/\d+ of/, ''), n = l.length; if (n > 1 && / \d+ of \d+$/.test(row[1]) && same(l[n - 1][1]) === same(row[1]) && same(l[n - 2][1]) === same(row[1])) l[n - 1] = row; else l.push(row); if (l.length > 60) l.splice(12, 1); this.save() },
  at(t) { if (!this.r || t === this.now) return; this.now = t; this.put('fs-at', t ? this.sec() + '|' + t : null) },
  bad(k, m) { if (this.errors++ < 6) this.step(k + ': ' + m) },
  // A call that may keep the page waiting: gpu.js names it before and after. More than half a second goes into the list.
  call(name, f) { if (!this.busy || !this.r) return f(); const was = this.now, t = performance.now(); this.at((was ? was + ', ' : '') + name); try { return f() } finally { const ms = performance.now() - t; if (ms > 500) this.step(`${was ? was + ', ' : ''}${name} took ${(ms / 1000).toFixed(1)} s`); this.at(this.busy ? was : '') } },
  // One picture of the game. They are counted from the moment all files are there, because the last picture a stopped phone showed came right after that.
  picture(c, t) { if (!this.busy || !this.r) return c(t); this.now = ''; if (this.pics >= 0) this.pics++; return this.call(this.pics > 0 ? `picture ${this.pics} after the files` : 'a picture', () => c(t)) },
  // In the pictures after the files every order to the graphics chip is named before and after it: any of them can keep the page waiting when Safari does not take more orders.
  names(on) { if (!this.r || on === !!this.undo) return; if (!on) { for (const f of this.undo) f(); this.undo = null; return } this.undo = []; let n = 0; const me = this;
    for (const c of ['GPUDevice', 'GPUQueue', 'GPUCommandEncoder', 'GPUTexture', 'GPUBuffer']) { const P = window[c]?.prototype; if (P) for (const k of Object.getOwnPropertyNames(P)) { const d = Object.getOwnPropertyDescriptor(P, k), f = d.value; if (typeof f !== 'function' || k === 'constructor' || k === 'onSubmittedWorkDone' || !d.writable) continue;
      const w = P[k] = function (...a) { if (me.pics < 1) return f.apply(this, a); const p = `picture ${me.pics} after the files, `, t = performance.now(), i = ++n; me.at(p + `order ${i} ${k}`); const r = f.apply(this, a), ms = performance.now() - t; if (ms > 500) me.step(p + `order ${i} ${k} took ${(ms / 1000).toFixed(1)} s`); me.at(p + `after order ${i} ${k}`); return r }; this.undo.push(() => { if (P[k] === w) P[k] = f }) } } },
  tick() { const t = performance.now(); if (!this.r) return; if (t - this.beat > 900) { this.beat = t; this.w?.postMessage([this.now, document.hidden]) }
    if (this.busy && drawn && !document.hidden) { const s = (t - drawn) / 1000; if (s < 5) this.quiet = 0; else if (!this.quiet && !Site.opening) { this.quiet = 1; this.step(`no new picture for 5 s: ${leaving ? 'the page is restarting' : Site.busy(1e9) ? `waits for ${link.open + link.calcs.size} graphics steps` : ahead > 2 ? 'waits for the graphics chip' : 'the browser asks for none'}`) } } },
  // What the last visit left behind: one line for the start page and a longer text for "Copy report"
  async last() { if (!this.on) return; let r, at, w; const quiet = () => this.r;      // a new visit has begun meanwhile
    try { r = JSON.parse(localStorage.getItem('fs-trip')); at = (localStorage.getItem('fs-at') || '').split('|') } catch { } if (!r?.l) return;
    // The decision whether to wait at the start page comes from the quick storage alone. The browser's file storage can take seconds on a phone. The page once waited 1.5 seconds for it, went back into the game by itself and wrote over the record.
    this.was = r.s; this.open = r.s === 'opening' || r.s === 'loading'; this.rows = r.l;
    try { w = await Promise.race([caches.open('unsworn-trip').then(c => c.match(new URL('trip', location).href)).then(x => x && x.json()), wait(2500)]) } catch { } if (quiet()) return; const open = r.s === 'opening' || r.s === 'loading', min = s => `${s / 60 | 0}:${String((s | 0) % 60).padStart(2, '0')}`, aside = x => /^the page (went to|is back|was closed)/.test(x[1]), end = r.l.findLast(x => /^the page starts again/.test(x[1])) || r.l.findLast(x => !aside(x)) || r.l.at(-1), left = w && !w.back, gone = r.s === 'play' && !aside(r.l.at(-1)), far = /^the page went to/.test(r.l.at(-1)[1]) || /^the page went to/.test(r.l.at(-2)?.[1]) && !/starts again/.test(end[1]);
    if (left) at = at[1] ? at : [((w.from - r.d) / 1000).toFixed(1), w.text || 'unknown']; let shown = ''; try { shown = localStorage.getItem('fs-last') || ''; localStorage.removeItem('fs-last') } catch { }
    if (open || left) this.line = `The last ${r.s === 'opening' ? 'start' : r.s === 'loading' ? 'loading' : 'game'} did not finish. It stopped at ${min(+(at[1] ? at[0] : end[0]))}, ${at[1] ? 'in ' + at[1] : 'after: ' + end[1]}.${left ? ` The page gave no answer for ${Math.round(w.s)} s.` : far ? ' The game was in the background then.' : ''}`;
    else if (gone) this.line = 'The last game ended without being closed.';
    this.open = open; const text = [`Unsworn, version of ${r.v}, ${new Date(r.d).toString().slice(0, 24)}, mode ${r.m}`, `${screen.width}x${screen.height} x${window.devicePixelRatio}, ${navigator.userAgent}`, ...r.l.map(x => x.join('  ')), `End: ${r.s}${at[1] ? `, at ${at[0]} in ${at[1]}` : ''}`, w ? `No answer from the page for ${w.s.toFixed(0)} s from ${((w.from - r.d) / 1000).toFixed(1)}${w.back ? ', then it went on' : ''}` : 'The page always answered', shown && 'On the screen: ' + shown].filter(x => x).join('\n');
    // The record stays until the next start, so the line is there again when the page was only looked at.
    this.old = [text]; try { const l = JSON.parse(localStorage.getItem('fs-reports') || '[]'); if ((open || left || gone) && !r.seen) { l.unshift(text); localStorage.setItem('fs-reports', JSON.stringify(l.slice(0, 3))); r.seen = 1; r.shown = shown; localStorage.setItem('fs-trip', JSON.stringify(r)) } if (l.length) this.old = l.slice(0, 3) } catch { }
    if (!this.line) return; $('#last span').textContent = this.line; $('#last').style.display = 'block'; $('#copy').onclick = async () => { const t = this.old.join('\n\n'); let ok = true; try { await navigator.clipboard.writeText(t) } catch { const a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;top:0;left:0;opacity:0;user-select:text;-webkit-user-select:text'; document.body.append(a); a.select(); ok = document.execCommand('copy'); a.remove() } $('#copy').textContent = ok ? 'Copied' : 'Copying was not allowed' } },
};

// ---------- downloads, kept by the browser for the next visit
let store = null, M = null;
const opened = caches?.open('unsworn').then(c => store = c).catch(() => { });
const coming = new Map();      // files that are on their way into the browser's storage (Site.ahead)
async function get(url, part, pass) {      // part(bytes so far) while it runs. pass: do not keep it
  await opened; const kept = store && await store.match(url).catch(() => null); if (kept) { const b = await kept.arrayBuffer(); part?.(b.byteLength); return b }
  if (coming.has(url)) { await coming.get(url); return get(url, part, pass) }
  for (let n = 0; ; n++) try {
    const r = await fetch(url); if (r.status === 404 && n) await renewed(); if (!r.ok) throw Error(url + ' ' + r.status);
    const rd = r.body.getReader(), all = []; let len = 0, at = 0; for (; ;) { const { done, value } = await rd.read(); if (done) break; all.push(value); len += value.length; part?.(len) }
    const u = new Uint8Array(len); for (const a of all) { u.set(a, at); at += a.length } const b = u.buffer; Site.lost = false; if (store && !pass) store.put(url, new Response(b)).catch(() => { }); return b;
  } catch (e) { part?.(0); if (n > 1) Site.lost = true; say('W', 'download', url, e.message); await wait(Math.min(8000, 600 * 2 ** n)) }
}
let old = false;      // the site was replaced by a newer version while this page was open or came from the browser's cache: its files are gone
async function renewed() {
  if (F) { old = true; return } let last = 0; try { last = +sessionStorage.renewed || 0; sessionStorage.renewed = Date.now() } catch { } if (Date.now() - last < 6e4) return;
  await fetch(location.href, { cache: 'reload' }).catch(() => { }); location.reload(); await wait(1e4);
}
const unzip = b => new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
async function pool(n, list, f) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < list.length) await f(list[i++]) })) }

// ---------- the engine in pieces
// Safari needs about five times the size of a program to keep it ready, 480 bytes more for every function and 290 for every filled place of a function table.
// So the main file holds only the functions this game uses (web/tools/wsplit.c), and the others wait here, packed in pieces of neighbours. The places of both
// tables hold "finders" at first. A finder sets "$n" to its place and calls "abort", and here the right function is put into that place.
// They arrive together with the engine. They used to come 15 seconds later, and what was needed before that was asked for with a Range while the page stood still.
// GitHub squeezes this file on its way and cuts the piece out of the squeezed bytes, which no browser can open: the game died without a word, on the public page only.
function pieces(info, calls, rest) {
  const go = WebAssembly.instantiateStreaming; const packed = new Uint8Array(rest); let X = null, find = null, count = 0, rare = Q.has('mem') || Q.has('rare') ? [] : null; const old = new Map();
  const [n0, n1, own, K] = new Uint32Array(calls, 0, 4), first = new Uint32Array(calls, 16, K + 1), where = new Uint32Array(calls, 20 + 4 * K, n0), k0 = new Uint16Array(calls, 20 + 4 * K + 4 * n0, n0), k1 = new Uint16Array(calls, 20 + 4 * K + 6 * n0, n1);
  const open = k => { const t = performance.now(), [at, len, size] = info.list[k], p = new WebAssembly.Instance(new WebAssembly.Module(inflate(packed.subarray(at, at + len), size)), { e: X }).exports; old.set(k, p); say('.', 'PIECE', k + 1, Math.round(size / 1000), 'KB', (performance.now() - t).toFixed(0), 'ms, so far', old.size); return p };
  WebAssembly.instantiateStreaming = async (src, imp) => {
    WebAssembly.instantiateStreaming = go; const m = imp[info.module], stop = m[info.name];
    imp = { ...imp, [info.module]: { ...m, [info.name]: (...a) => { const n = X?.$n.value; if (!n) return stop(...a); X.$n.value = 0; n > 0 ? find(1, n - 1) : find(0, -1 - n) } } };
    const r = await go.call(WebAssembly, src, imp); X = r.instance.exports; for (const big of Q.has('heap') ? [+Q.get('heap')] : KEEP ? [640, 480] : []) try { const m = Object.values(X).find(x => x instanceof WebAssembly.Memory), n = big * 16 - m.buffer.byteLength / 65536; if (n > 0) m.grow(n); break } catch (e) { say('W', 'memory', big, e.message) }
    // All the memory the largest area needs, at once and while there is next to nothing in it: a phone copies the whole of it whenever it grows, and then has it twice. What is not used costs nothing.
    const A = X.$t, B = X.$c, P = WebAssembly.Table.prototype, get = P.get, known = [new Uint8Array(n0), new Uint8Array(n1)];
    find = (w, i) => {
      if (known[w][i]) return; count++;
      if (w) { if (i < own) X.$f1(i, i); else { if (rare) rare.push(i - own); let k = 0, h = K; while (h - k > 1) { const c = k + h >> 1; first[c] <= i ? k = c : h = c } (old.get(k) || open(k)).$f(i, i - first[k]) } }
      else { const f = where[i]; if (!f) return; if (f & 1) X.$f0(i, f >> 1); else { const q = (f >> 1) - 1; find(1, q); A.set(i, get.call(B, q)) } }
      known[w][i] = 1 };
    for (const [T, k, c] of [[A, k0, '$a'], [B, k1, '$b']]) { const f = []; for (let i = 0; i < k.length; i++) { const t = k[i]; if (t !== 65535) T.set(i, f[t] ||= X[c + t]) } }
    P.get = function (i) { if (this === A && i < n0) find(0, i); return get.call(this, i) };      // the engine's script takes functions out of the table by itself
    if (rare) setInterval(() => { say('.', 'FOUND', count, 'functions, pieces', old.size); if (rare.length) say('.', 'RARE', rare.splice(0).join(' ')) }, 5000);      // functions that are not in the main file: tools/rare.py puts them there
    return r };
}

// ---------- the engine's file system
let F = null;      // the engine's inner object
function write(path, data) { const b = data instanceof Uint8Array ? data : new Uint8Array(data); F.copyToFS('/' + path, new ArrayBuffer(0)); const n = F.node('/' + path); n.bf = b; n.sf = b.length }
function wipe(path) { try { F.unlink('/' + path) } catch { } }
// The finished shaders. The engine gets files with a short stand-in for every long text ("//@number"), see shaders.py. The page keeps files and texts packed,
// in blocks, and unpacks a block when the engine reads a file or the graphics chip asks for a text. The last few blocks stay unpacked,
// in four buffers that are used again and again: new ones pile up until the browser tidies, 600 MB of them.
function shaders(buf) {
  const hl = new DataView(buf).getUint32(0, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))), all = new Uint8Array(buf, 4 + hl), last = new Map(), dec = new TextDecoder();
  const keep = (k, most, f) => { let v = last.get(k); if (v) last.delete(k); else v = f(); last.set(k, v); for (const x of last.keys()) if (last.size <= most) break; else last.delete(x); return v };
  const files = () => { for (const [name, at, len, size] of H.files) { write('.godot/shader_cache/' + name, new Uint8Array(0)); const n = F.node('/.godot/shader_cache/' + name); n.sf = size; Object.defineProperty(n, 'bf', { configurable: true, get: () => keep(name, 4, () => inflate(all.subarray(at, at + len), size)), set: v => Object.defineProperty(n, 'bf', { value: v, writable: true, configurable: true }) }) } };
  const most = Math.max(...H.blocks.map(b => b[2])), slots = [0, 1, 2, 3].map(() => ({ b: -1, t: 0, d: null, v: null })); let turn = 0, line = new Uint8Array(1 << 20);
  const block = b => { let s = slots.find(x => x.b === b); if (!s) { s = slots.reduce((x, y) => x.t <= y.t ? x : y); s.b = -1; s.v = open(b, s.d ||= new ArrayBuffer(most + 3 & ~3)); s.b = b } s.t = ++turn; return s.v };
  const open = (b, d) => { const [at, len, size] = H.blocks[b]; inflate(all.subarray(at, at + len), size, new Uint8Array(d)); const [nt, nl, nr] = new Uint32Array(d, 0, 3), lens = new Uint32Array(d, 12, nl), from = new Uint32Array(nl); let s = 0; for (let i = 0; i < nl; i++) { from[i] = s; s += lens[i] } return { lens, from, start: new Uint32Array(d, 12 + 4 * nl, nt + 1), refs: new Uint32Array(d, 16 + 4 * (nl + nt), nr), text: new Uint8Array(d, 16 + 4 * (nl + nt + nr)) } };
  const full = link.text = i => { const { lens, from, start, refs, text } = block(i / H.per | 0), k = i % H.per; if (line.length < H.len[i]) line = new Uint8Array(H.len[i]); const b = line; let p = 0; for (let r = start[k]; r < start[k + 1]; r++) { const l = refs[r]; b.set(text.subarray(from[l], from[l] + lens[l]), p); p += lens[l] } return dec.decode(b.subarray(0, p)) };
  const D = GPUDevice.prototype, make = D.createShaderModule, gen = new Set(H.gen);
  D.createShaderModule = function (d) {
    const m = d.code.startsWith('//@') && /^\/\/@(\d+)\n/.exec(d.code); if (!m) { const s = make.call(this, d), u = link.idle(d.code); if (u.length) link.skip.set(s, u); return s }
    const id = H.to[m[1]], s = make.call(this, link.safari ? { label: d.label, id, gen: gen.has(id), get code() { return full(id) } } : { ...d, code: full(id) }), u = H.idle[id]; if (u) link.skip.set(s, u); return s };
  return files;      // called when the engine's file system is there
}
function ctex(r, format) {      // the engine's own file type for pictures
  const b = new Uint8Array(52 + r.data.length), v = new DataView(b.buffer); [0x32545347, 1, r.w, r.h, 0x00800000, 0xffffffff, 0, 0, 0, 0].forEach((x, i) => v.setUint32(i * 4, x, true)); v.setUint16(40, r.w, true); v.setUint16(42, r.h, true); v.setUint32(44, r.mips - 1, true); v.setUint32(48, format, true); b.set(r.data, 52); return b
}

// ---------- what the game calls
// ---------- speed. "every": the game draws on every first, second … picture of the screen
let speed = 1, every = 1, rate = 60, ahead = 0, drawn = 0; { const R = requestAnimationFrame.bind(window), d = []; let l = 0; const f = t => { if (l) d.push(t - l); l = t; if (d.length < 40) R(f); else rate = Math.round(1000 / d.sort((a, b) => a - b)[20]) }; R(f);
  window.requestAnimationFrame = c => { if (leaving) return 0; let n = every, t0 = 0; const s = t => { t0 ||= t; if (--n > 0 || Site.busy(t - t0) || ahead > 2 && t - t0 < (Site.shut ? 1200 : 4000)) return R(s); drawn = performance.now();
    // Safari lets a page run ahead of the graphics chip. Every picture that waits there keeps about 10 MB, so at most three may wait.
    if (link?.safari && link.queue) { ahead++; const done = () => { ahead-- }; try { return trip.picture(c, t) } finally { link.queue.onSubmittedWorkDone().then(done, done) } } return trip.picture(c, t) }; return R(s) } }
async function test(ad) {      // a short calculation with many looks into a picture, compared with the time the Mac needs that the game was made on
  const d = await ad.requestDevice(), n = 1024, tx = d.createTexture({ size: [n, n], format: 'rgba8unorm', usage: 6 }), o = d.createBuffer({ size: n * n, usage: 128 }), px = new Uint8Array(n * n * 4); for (let i = 0; i < px.length; i++) px[i] = i * 2654435761 >>> 24; d.queue.writeTexture({ texture: tx }, px, { bytesPerRow: n * 4 }, [n, n]);
  const p = await d.createComputePipelineAsync({ layout: 'auto', compute: { module: d.createShaderModule({ code: `@group(0) @binding(0) var t:texture_2d<f32>;@group(0) @binding(1) var s:sampler;@group(0) @binding(2) var<storage,read_write> o:array<f32>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) i:vec3u){var u=vec2f(i.xy)/512.;var c=vec3f(0);for(var k=0;k<96;k++){let q=textureSampleLevel(t,s,u,0.).xyz;c+=pow(q+.01,vec3f(1.3))*inverseSqrt(dot(c,q)+1.);u+=q.xy*.013;}o[i.y*512+i.x]=c.x+c.y+c.z;}` }) } });
  const g = d.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [{ binding: 0, resource: tx.createView() }, { binding: 1, resource: d.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat' }) }, { binding: 2, resource: { buffer: o } }] });
  const t0 = performance.now(); let best = 1e9, runs = 0; while (performance.now() - t0 < 350 || runs < 3) { const t = performance.now(), e = d.createCommandEncoder(), c = e.beginComputePass(); c.setPipeline(p); c.setBindGroup(0, g); for (let k = 0; k < 32; k++) c.dispatchWorkgroups(64, 64); c.end(); d.queue.submit([e.finish()]); await d.queue.onSubmittedWorkDone(); best = Math.min(best, performance.now() - t); runs++ }
  d.destroy(); speed = SPEED / best; say('.', 'CHIP', best.toFixed(2), 'ms,', runs, 'runs, speed', speed.toFixed(3));
}
const SPEED = /Chrome|Firefox/.test(navigator.userAgent) ? 12.7 : 24;      // milliseconds on that Mac, in Chrome and in Safari

const arts = new Set(); let packer = null, link = null, job = { ready: [], left: 0, got: 0, all: 1 }; const sounds = new Map(), real = new Map();      // real: the pictures on the graphics chip
const skips = f => Math.max(0, Math.floor(-Math.log2(Math.max(f.d * height() / 2160, 1e-3))));      // sizes too fine for this screen
// On a phone or iPad 8 x 5 dots share 16 bytes, and 4 x 4 where a picture has holes (tex.js)
const wide = (p, f) => packer.kind === 'astc' && !f.a && +Q.get('dots') !== 4, place = (w, skip, f) => `packed/${packer.kind[0]}${w ? 85 : 44}${skip}/${f.u}`;
const scr = Q.has('screen') ? (([width, height, dpr]) => { if (dpr) Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => dpr }); return { width, height } })(Q.get('screen').split('x').map(Number)) : screen;
// A phone closes a page that uses too much memory. "fs-run2" is only left over when that happened, and then the next start uses less.
let began = false, light = 0; if (KEEP) try { light = +(localStorage.getItem('fs-light2') || 0); if (localStorage.getItem('fs-run2')) { light = Math.min(2, light + 1); localStorage.setItem('fs-light2', light); localStorage.removeItem('fs-run2') } } catch { }
if (Q.has('light')) light = +Q.get('light');
// Which version this is, as the day and time it was made. In the corner of the start page and of every loading screen, with the last step when something does not go on.
const VERSION = 'Version of ' + (FILES.when || 'today'), note = $('#note'); note.textContent = VERSION; const looked = trip.last().catch(e => say('W', 'trip', e.message));
const running = on => { if (KEEP && !TEST) try { on ? localStorage.setItem('fs-run2', 1) : localStorage.removeItem('fs-run2') } catch { } };
const tiny = KEEP && Math.max(scr.width, scr.height) < 1000;      // an iPhone. It draws the scene at three quarters of the screen's size, so its pictures need no more
const height = () => Math.min(scr.width, scr.height) * devicePixelRatio * (tiny ? .75 : 1) * [1, .7, .5][light];
// Phones and tablets have more dots than an eye can tell apart at arm's length. Above these sizes they would only cost memory.
{ const long = Math.max(scr.width, scr.height), most = matchMedia('(pointer: coarse)').matches || Q.has('touch') ? (long < 1000 ? 1950 : 2400) * [1, .8, .65][light] / long : 9; if (devicePixelRatio > most) Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => most }) }
const kept = p => { if (!sounds.has(p)) sounds.set(p, get(M.files[p].u)); return sounds.get(p) };      // a downloaded sound file, as it is
const ogg = (k, n) => `assets/audio/${k}/${n}.ogg`, audio = new Sound(async (k, n) => (await kept(ogg(k, n))).slice(0), (...a) => say('E', 'sound', ...a)); audio.mute = Q.has('mute');
// The music files of an area as they lie on the server, still packed. Unpacked, only the parts that play now or next are in memory.
const tunes = a => {      // M.score is data/score.json: the phrases of every kind of area, the fight music that goes with it, the pieces of the bosses
  const T = M.score, n = [...new Set(a.split(',').flatMap(x => M.songs[x] || M.songs[x.split('#')[0]] || []))], fight = k => [...T.fight[k], T.end[k]].flatMap(b => [b + '_d', b + '_s']);
  return [...new Set([...n.flatMap(x => T.calm[x] || []), ...n.flatMap(x => T.sets[x] || []).flatMap(fight), ...n.flatMap(x => T.boss[x] ? fight(T.boss[x]) : []), ...(n.includes('ending') ? ['ending', 'elegy'] : [])])].map(x => ogg('music', x)).filter(p => M.files[p]);
};
const Site = window.Site = {
  lost: false,
  // Safari shows nothing while it translates new shaders, so the page waits for them. "loading": 2 while an area is being built (nothing to see, no waiting),
  // 1 while everything in it is drawn for the first time (waits until all are ready), 0 during play (waits only a moment), 3 before the first area. many(): the game may show many new things at once.
  // While an area is prepared the page waits as long as something gets ready at least every 15 seconds, and two and a half minutes at most. What is not ready then appears a little later in the game.
  // "shut": the loading screen is still up. It stays in the page's own hands until the game says that it is open (shown), so there is always a number that moves.
  loading: 3, from: 0, since: 0, shut: false, load(n) { const t = performance.now(); if (n === 2) { this.from = t; this.shut = true; trip.state('loading', 'an area begins') } if (n === 1) { this.since = t; if (link) link.last = t; trip.step('the area is built, everything is drawn once'); trip.names(false) } if (!n) trip.step('everything was drawn once'); this.loading = n; if (n === 2) this.tell(); if (!n) for (const s of [0, 4, 12]) setTimeout(() => link?.tidy?.(true), s * 1000) },
  doing(t) { trip.step(t) },      // the game may name what it does next
  shown() { this.shut = false; trip.state('play', 'the game is open'); try { localStorage.removeItem('fs-try'); localStorage.removeItem('fs-last'); localStorage.removeItem('fs-calm') } catch { } clearTimeout(this.calmed); this.calmed = setTimeout(() => { try { sessionStorage.removeItem('fs-again') } catch { } }, 120000) },
  busy(ms) { const t = performance.now(); if (!link?.safari) return false; const k = this.loading; if (k === 1) return link.open + link.calcs.size > 0 && t - link.last < 15000 && t - this.since < 150000; return !k && (link.calcs.size > 0 && ms < 1000 || link.open > 0 && t - link.since < 150) }, many() { return !!link?.safari },
  flat(n) { if (link) link.flat = Q.has('noflat') ? 0 : n },      // 1: the picture the game loads now may be packed on the graphics chip, 2: with transparency, see gpu.js
  asked() { return link?.asked || 0 }, left(n) { let k = 0; if (link?.safari) for (const i of link.todo) if (i > n) k++; return k },      // how many requests came so far, how many of those after the n-th are not done
  // The game cannot draw while it waits, so the page itself counts what is ready, with a clock beside it. Both move also when the picture stands still.
  // The same for the start page: step() names what the page is doing. When nothing moves for 75 seconds the page starts again.
  opening: false, step(t) { if (!this.opening) return; if (this.what !== t) trip.step(t); this.what = t; this.moved = performance.now(); this.tell() },
  tell() { trip.tick(); try { this.tell_() } catch (e) { if (!this.failed) { this.failed = true; say('JSERR', 'tell', e.message); trip.bad('error', 'tell ' + e.message) } } },
  tell_() {
    if (this.opening) { const t = performance.now(), s = (t - this.from) / 1000 | 0, still = (t - this.moved) / 1000 | 0, clock = `${s / 60 | 0}:${String(s % 60).padStart(2, '0')}`, l = `${VERSION} · ${this.what} · ${clock} · still ${still} · lost ${link?.lost | 0} · mode ${light}${link?.calm ? 'c' : ''}`; if (t - this.beat > 5000 || document.hidden) this.moved += t - this.beat; this.beat = t;
      if (s !== this.sec) { this.sec = s; sub.textContent = `${this.what}   ${clock}`; if (still > 12) note.textContent = l; else if (still < 3) note.textContent = VERSION; if (KEEP) try { localStorage.setItem('fs-last', l) } catch { } } if (still > (this.what === 'Starting the engine' ? 180 : 75)) { this.opening = false; if (!TEST) anew('nothing moved at ' + this.what) } return }
    const e = $('#wait'), t = performance.now(), on = this.shut && !!link?.safari && (KEEP || t - this.from > 700);      // on a phone at once: it may stop in the first second
    if (on) { const [n, all, m] = link.steps(), s = (t - this.from) / 1000 | 0, k = link.open + link.calcs.size, clock = `${s / 60 | 0}:${String(s % 60).padStart(2, '0')}`, what = all && n < all && this.loading && n >= m ? `Graphics ${n} of ${all}` : this.loading === 2 ? 'Building' : all && this.loading ? `Drawing ${m} of ${all}` : 'Drawing'; e.textContent = `${what}   ${clock}`;
      const mark = [this.loading, n, k].join(); if (mark !== this.mark) { this.mark = mark; this.moved = t } const still = (t - this.moved) / 1000 | 0;      // the last step is kept, so after a stop the next start can say where it was
      if (s !== this.sec) { this.sec = s; const l = `${VERSION} · ${what} · ${clock} · still ${still} · lost ${link.lost} · mode ${light}${link.calm ? 'c' : ''}`; if (still > 12) note.textContent = l; else if (still < 3) note.textContent = VERSION + (trip.line ? ' · ' + trip.line : ''); if (KEEP) try { localStorage.setItem('fs-last', l) } catch { } } }
    if (on !== !!this.told) { this.told = on; e.classList.toggle('on', on); note.classList.toggle('on', on) } },
  // Where the player is, for the case that the phone closes the page: the hero of the running game, and since when.
  live(who) { try { who ? localStorage.setItem('fs-live', JSON.stringify([who, Date.now()])) : localStorage.removeItem('fs-live') } catch { } },
  again() { const w = back; back = ''; return w },
  keep(name, text) { try { localStorage.setItem('fs-save:' + name, text) } catch { } },      // a copy of the saved game that is written at once
  kept(name) { try { return localStorage.getItem('fs-save:' + name) || '' } catch { return '' } },
  list: ids => JSON.stringify([...new Set(ids.split(',').flatMap(a => M.areas[a] || M.areas[a.split('#')[0]] || []))].sort((a, b) => /glb|res/.test(a.slice(-3)) - /glb|res/.test(b.slice(-3)))),
  tune_play: (i, n, t, g) => { if (M.files[ogg('music', n)]) audio.tune_play(i, n, t, g) }, tune_to: (i, t, g, s, e) => audio.tune_to(i, t, g, s, e), tune_load: n => { if (M.files[ogg('music', n)]) audio.tune_load(n) }, tune_clock: () => audio.tune_clock(), tune_want: l => { pool(2, JSON.parse(l).map(n => ogg('music', n)).filter(p => M.files[p]), p => kept(p).catch(() => { })) }, ambience: n => audio.ambience(n), hush: () => audio.hush(), volume: (b, v) => audio.volume(b, v), duck: (d, h, b) => audio.duck(d, h, b),
  // The game names the lines that can be spoken next: those of the area, of the open quests and of a talk that begins. Only the last 150 stay in memory.
  voice_want(ids) {
    const l = ids.split(',').map(id => ogg('voice', id)).filter(p => M.files[p] && !sounds.has(p)); pool(3, l, p => kept(p).catch(() => sounds.delete(p)));
    const old = [...sounds.keys()].filter(p => p.includes('/voice/')); for (const p of old.slice(0, Math.max(0, old.length - 150))) sounds.delete(p);
  },
  voice(id) { const f = M.files[ogg('voice', id)]; if (!f) return 0; audio.voice(id); return f.sec }, voice_soon: ids => audio.soon(ids.split(',').filter(id => M.files[ogg('voice', id)])), voice_on: () => audio.heard(), voice_took: () => JSON.stringify(audio.took || []),
  sound_ready() { get(M.hall).then(w => audio.hall(F.buses, w)).catch(e => say('E', 'hall', e.message)) },
  fetch(list, area) {
    list = JSON.parse(list); trip.pics = -1; trip.step(`${list.length} files for ${area}`);
    const J = job = { ready: [], models: [], pics: 0, left: list.length, got: 0, all: list.reduce((s, p) => s + M.files[p].s, 0) || 1, songs: false, sent: 0 };
    const some = f => { let was = 0; return n => { J.got += n - was; was = n } }, pics = list.filter(p => M.files[p].w), rest = list.filter(p => !M.files[p].w); J.pics = pics.length;
    if (link.early) { link.early(area); try { localStorage.setItem('fs-area', area) } catch { } }
    const songs = tunes(area);
    Promise.all(songs.slice(0, 6).map(kept)).catch(() => { }).then(() => { J.songs = true; pool(2, songs.slice(6), p => kept(p).catch(() => { })) });      // six parts are enough to begin with, the others follow while the hero already walks
    let litter = 0, room = KEEP ? 5e6 : 5e7;      // litter: used up pictures and downloads. Safari leaves them in memory until it is asked for much new memory, see tidy in gpu.js
    const T = J.T = { get: 0, decode: 0, pack: 0 }, queue = [], block = new Uint8Array(16); let open = pics.length;
    pool(8, pics, async p => {      // on a phone the packed picture is kept, because packing takes its graphics chip a while. On a computer the download is kept.
      const f = M.files[p], q = performance.now(), part = some(), key = place(wide(p, f), skips(f), f); if (KEEP && store) { const k = await store.match(key).catch(() => null); if (k) { const b = await k.arrayBuffer(); part(f.s); queue.push([p, b, true]); while (queue.length > 12) await wait(10); return } }
      const b = await get(f.u, part, KEEP); T.get += performance.now() - q; queue.push([p, b]); while (queue.length > 12) await wait(10) });
    const work = async () => { while (open > 0) { const x = queue.shift(); if (!x) { await wait(4); continue } open--; const [p, b, packed] = x, f = M.files[p], skip = skips(f), big = wide(p, f); let t = packed && packer.unpack(b, f.w, f.h, skip, big);
      if (!t) { const px = Math.min(f.w * f.h, KEEP ? 5e6 : 5e7); while (room < px) await wait(4); room -= px; const src = packed ? await get(f.u, null, true) : b, q0 = performance.now(), bmp = await createImageBitmap(new Blob([src], { type: 'image/' + ({ avif: 'avif', webp: 'webp' }[f.u.split('.').pop()] ?? 'jpeg') }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), q1 = performance.now(); T.decode += q1 - q0;
        t = await packer.pack(bmp, { alpha: !!f.a, normal: !!f.n, skip, wide: big, keep: KEEP && store ? k => store.put(place(big, skip, f), new Response(k)).catch(e => say('W', 'keep', e.message)) : null }); bmp.close(); room += px; T.pack += performance.now() - q1 }
      litter += b.byteLength + (packed ? 0 : f.w * f.h * 4); if (litter > 6e7) { litter = 0; link.tidy?.(true) } real.set(p, t); write(f.to, ctex({ data: block, w: 4, h: 4, mips: 1 }, packer.kind === 'astc' ? 35 : 22)); J.ready.push(p) } }; work(); work(); work();
    pool(6, rest, async p => { const f = M.files[p], b = await get(f.u, some()); write(f.to, f.z ? await unzip(b) : b); J.models.push(p) });
  },
  next() {      // the next file that is ready. Models only after all pictures, because they use them. About 6 MB per frame, because the engine keeps the largest transfer buffer it ever needed.
    const J = job, l = J.ready.length ? J.ready : J.pics > 0 ? null : J.models; if (!l?.length) { if (J.left > 0 || !J.songs) return ''; trip.pics = 0; trip.step('all files are there'); trip.names(true); return 'end' }
    const n = F.node('/' + M.files[l[0]].to).sf; if (J.sent && J.sent + n > 12e6) return ''; J.sent += n; const p = l.shift(); if (l === J.ready) { J.pics--; link.next = real.get(p) } J.left--; trip.at('file ' + p); return p },
  // How much a phone has to save: 0 nothing (computers and tablets), 1 an iPhone, 2 and 3 after the browser ran out of memory.
  spare: () => (tiny ? 1 : 0) + light,
  flag: n => Q.has(n),      // for tests
  speed: () => +Q.get('speed') || speed,
  pace(n) { every = Math.max(1, Math.round(rate / n)) },
  shrink(k) { const d = devicePixelRatio * k; Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => d }) },
  has: p => !!M.files[p],
  art(p) { const f = M.files[p]; arts.add(p); get(f.u).then(b => f.z ? unzip(b) : b).then(b => { write(f.to, b); arts.delete(p) }) },      // a painting
  art_here: p => !arts.has(p),
  place: p => M.files[p].to,
  blank(p) { const f = M.files[p]; write(f.to, ctex({ data: new Uint8Array(16), w: 4, h: 4, mips: 1 }, packer.kind === 'astc' ? 35 : 22)); link.next = link.now = null; return f.to },      // an empty picture of one block
  id: p => M.files[p]?.id || '',
  loaded(p) { trip.at(''); wipe(M.files[p].to); link.next = link.now = null },
  drop(p) { real.get(p)?.destroy(); real.delete(p) },      // the engine does not use this picture any more
  times: () => Object.entries(job.T).map(([k, v]) => k + ' ' + Math.round(v)).join(', '),
  part: () => (job.sent = Math.max(0, job.sent - 6e6), job.got / job.all),
  words: () => old ? 'A newer version of the game is online. Reload the page to continue from your last save.' : Site.lost ? 'The connection was lost. Trying again.' : job.got < job.all ? `Fetching this area, ${Math.round(job.got / 1e6)} of ${Math.round(job.all / 1e6)} MB. It is kept for the next visit.` : '',
  // Brings the files of an area into the browser's storage while the player is still in the menu or watches the prologue. They go straight there and need no memory.
  // The files of a hero come only when it is known who plays.
  ahead(area, hero) {
    const l = JSON.parse(this.list(area)).concat(tunes(area)).filter(p => M.files[p] && (!/models\/hero_(wo)?man/.test(p) || p.includes('_strands') || hero && p.includes('models/hero_' + hero)));
    return opened.then(() => store && pool(4, l, async p => { const u = M.files[p].u; if (coming.has(u) || await store.match(u)) return; const c = fetch(u).then(r => r.ok ? store.put(u, r) : 0).catch(() => 0).finally(() => coming.delete(u)); coming.set(u, c); await c }));
  },
  size: () => JSON.stringify([innerWidth, innerHeight]),
  can_fill: () => !!(document.fullscreenEnabled || document.webkitFullscreenEnabled), filled: () => !!(document.fullscreenElement || document.webkitFullscreenElement),
  fill() { const d = document, e = d.documentElement; if (Site.filled()) (d.exitFullscreen || d.webkitExitFullscreen).call(d); else Promise.resolve((e.requestFullscreen || e.webkitRequestFullscreen).call(e, { navigationUI: 'hide' })).then(() => Site.touch() && screen.orientation?.lock?.('landscape')).catch(() => 0) },
  lines: () => Math.round(height()),
  safe() {      // how far the camera notch, the round corners and the home bar reach into the screen
    const a = window.orientation ?? screen.orientation?.angle, side = Q.has('safe') ? +Q.get('safe') : !KEEP || innerWidth < innerHeight ? 0 : a === 90 ? 1 : a === -90 || a === 270 ? 2 : 0;      // on which side the camera is: 1 left, 2 right
    const short = Q.has('safe') ? innerHeight + +(Q.get('bar') || 0) : Math.min(screen.width, screen.height), bar = Math.max(0, short - innerHeight);      // the bar of the browser above the page: it moves the page down, and the camera up on it
    if (Q.has('safe')) return '[' + (innerWidth > innerHeight ? '62,0,62,20' : '0,59,0,34') + `,${side},${bar},${short}]`;
    const t = document.createElement('div'); t.style.cssText = 'position:fixed;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'; document.body.append(t); const c = getComputedStyle(t), r = [c.paddingLeft, c.paddingTop, c.paddingRight, c.paddingBottom].map(parseFloat); t.remove(); return JSON.stringify([...r, side, bar, short]) },
  touch: () => matchMedia('(pointer: coarse)').matches || Q.has('touch'),
  started() { this.opening = false; trip.state('menu', 'the engine runs'); try { localStorage.removeItem('fs-last') } catch { } link?.open_?.(); let a = 'road'; try { a = localStorage.getItem('fs-area') || a } catch { } link?.early?.(a); note.classList.remove('on'); front.style.opacity = 0; setTimeout(() => front.remove(), 1000) },
};

// Phones and tablets play in landscape only. Safari does not let a page fix the position of the screen, so the page asks for it when the device is upright.
// The game never learns that the screen was turned: it is always told the size of the screen in landscape, so nothing has to be made anew. That took so much
// memory that the phone closed the page. While an area loads, it goes on loading behind the request. During play the game is saved, paused and silent.
let upright = false; const held = [], frame = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = f => upright && !Site.loading ? (held.push(f), 0) : frame(f);
const inner = ['innerWidth', 'innerHeight'].map(k => Object.getOwnPropertyDescriptor(window, k)?.get?.bind(window)), true_ = () => inner[0] && inner[1] ? [inner[0](), inner[1]()] : [document.documentElement.clientWidth, document.documentElement.clientHeight]; let flat = null, calm = 0;
const level = () => { const [w, h] = true_(), u = Site.touch() && h > w; clearTimeout(calm); if (!u) { if (flat && (flat[0] !== w || flat[1] !== h)) calm = setTimeout(() => { flat = true_() }, 350); else flat = [w, h] } else flat ||= [h, w]; if (u === upright) return; if (u && !Site.loading) Site.hidden?.(); upright = u; $('#turn').classList.toggle('on', u); audio.pause(u || document.hidden); if (!u) for (const f of held.splice(0)) frame(f) };
if (Site.touch() && inner[0]) ['innerWidth', 'innerHeight'].forEach((k, i) => Object.defineProperty(window, k, { configurable: true, get: () => flat ? flat[i] : inner[i]() }));
addEventListener('resize', level); level();
document.addEventListener('visibilitychange', () => { if (!leaving) trip.step(document.hidden ? 'the page went to the background' : 'the page is back'); trip.w?.postMessage([trip.now, document.hidden]); if (document.hidden) Site.hidden?.(); if (began) running(!document.hidden); audio.pause(document.hidden || upright) }); addEventListener('pagehide', () => { if (!leaving) trip.step('the page was closed'); running(false); Site.hidden?.() });

if (TEST && Q.has('sound')) { let sum = 0, n = 0, top = 0, k = 0; setInterval(() => { const c = audio.ctx; if (!c) return; if (!audio.meter) { audio.meter = new AnalyserNode(c, { fftSize: 32768 }); audio.end.out.connect(audio.meter) }      // loudness, measured without a gap
  const d = new Float32Array(32768); audio.meter.getFloatTimeDomainData(d); for (const x of d) { sum += x * x; top = Math.max(top, Math.abs(x)) } n += 32768; if (++k % 6) return;
  say('.', 'SOUND', c.state, 'level', (10 * Math.log10(sum / n + 1e-12)).toFixed(1), 'dB, top', top.toFixed(3), 'parts', audio.parts.size, 'waiting', audio.ready.size, 'air', audio.air, 'buses', F?.buses?.length); sum = n = top = 0 }, 32768 / 48) }

// ---------- start
setInterval(() => Site.tell(), 400);
// On a phone or tablet the page goes on by itself with a game that ran within the last twelve hours. When that fails three times in a row, it waits for the player.
let back = '', tries = 0; if (KEEP && !TEST || Q.has('back')) try { const [who, when] = JSON.parse(localStorage.getItem('fs-live') || '[]'), n = +(localStorage.getItem('fs-try') || 0); if (who && Date.now() - when < 432e5 && n < 3) { back = who; tries = n + 1 } } catch { }
let leaving = false; const anew = why => { if (leaving) return; leaving = true; trip.step('the page starts again: ' + why); try { const n = +(sessionStorage.getItem('fs-again') || 0); if (n > 2) { front.isConnected || document.body.append(front); front.style.opacity = 1; return fail('Safari stopped drawing. Close other tabs and reload the page.') } sessionStorage.setItem('fs-again', n + 1); if (n) localStorage.setItem('fs-light2', Math.min(2, light + 1)) } catch { } running(false); const go = () => location.reload(); if (document.hidden) document.addEventListener('visibilitychange', go, { once: true }); else go() };      // the page starts again and goes back into the game
const fail = (t) => { sub.textContent = t; bar.style.display = 'none' };
// After a stop the start page of a phone shows the last steps as plain text, so that a picture of the screen is enough.
const steps = () => { if (!trip.on || trip.was === 'play' || !trip.rows && !back) return; const ua = navigator.userAgent, app = navigator.standalone || matchMedia('(display-mode: standalone)').matches, l = trip.rows || [];
  $('#steps').textContent = [`Last visit${trip.was ? ' (' + trip.was + ')' : ''}:`, ...(l.length ? l.slice(-11).map(x => x.join('  ')) : ['no record was kept']), trip.line.replace(/^.*?It stopped/, 'It stopped'), `${app ? 'Home Screen' : 'Browser'}, ${/OS [\d_]+|Version\/[\d.]+/g[Symbol.match](ua)?.join(' ') || ua.slice(-40)}, ${scr.width}x${scr.height}, level ${light}, try ${tries}, restarts ${sessionStorage.getItem('fs-again') || 0}`].filter(x => x).join('\n'); $('#steps').style.display = 'block' };
async function main() {
  // A phone may show a page it has kept. So the page asks the server which version is the newest and starts again with that one.
  if (!TEST) try { const mine = new URL(import.meta.url).searchParams.get('v'), t = await Promise.race([fetch(location.pathname, { cache: 'no-store' }).then(r => r.text()), wait(4000)]), v = /app\.js\?v=(\w+)/.exec(t || '')?.[1]; if (mine && v && v !== mine) { say('.', 'NEWER', v); await renewed() } } catch { }
  const ad = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null);
  if (!ad) return fail('This browser cannot draw the game. It needs Safari on iOS or macOS 26, or a current Chrome or Edge.');
  const tested = test(ad).catch(e => say('W', 'test', e.message));
  M = JSON.parse(new TextDecoder().decode(await get(FILES.manifest))); const E = M.engine;
  if (KEEP && !Q.has('whole')) for (const f of Object.values(M.files)) if (f.l) { const k = Math.min(skips(f), f.l.length / 2); if (k) { f.u = f.l[2 * k - 2]; f.s = f.l[2 * k - 1]; f.w >>= k; f.h >>= k; f.d *= 2 ** k } }      // pictures this screen shows at half or a quarter of their size: a phone fetches copies of that size (less_ in build.py)
  if (Q.has('prof')) { E.wasm = '../prof.gz'; const go = WebAssembly.instantiateStreaming; WebAssembly.instantiateStreaming = async (...a) => { const r = await go.apply(WebAssembly, a); window.collectShaders = async u => { const b = new Uint8Array(r.instance.exports.$p.buffer).slice(); await fetch(u, { method: 'POST', body: b }); return 'functions ' + b.reduce((x, y) => x + (y ? 1 : 0), 0) }; return r } } opened.then(async () => { const live = new Set([FILES.manifest, FILES.imports, E.wasm, M.base.u, M.shaders.u, E.rest, E.calls, M.pipes, M.folder, M.hall, ...Object.values(M.files).map(f => f.u)].filter(u => u).map(u => new URL(u, location).href)); for (const r of await store.keys()) if (!live.has(r.url.replace(/packed\/[ab]\d+\//, ''))) store.delete(r) }).catch(() => { });
  const all = E.size + E.more + M.base.s + M.shaders.s, got = {}, part = k => n => { got[k] = n; const s = Object.values(got).reduce((a, b) => a + b, 0); fill.style.width = 100 * s / all + '%'; sub.textContent = Site.lost ? 'The connection was lost. Trying again.' : `Fetching the game, ${Math.round(s / 1e6)} of ${Math.round(all / 1e6)} MB` };
  let [wasm, base, sh, imp, folder] = await Promise.all([get(E.wasm, part('e')),  get(M.base.u, part('b')).then(unzip), get(M.shaders.u, part('s')), get(FILES.imports).then(unzip), get(M.folder), new Promise((ok, no) => { const s = document.createElement('script'); s.src = E.js; s.onload = ok; s.onerror = no; document.head.append(s) }), Q.has('prof') || Promise.all([get(E.calls).then(unzip), get(E.rest, part('r'))]).then(([c, r]) => pieces(E, c, r))]);
  if (Q.has('mem')) {      // which textures and buffers fill the memory of the graphics chip, printed after the test step "vram"
    const D = GPUDevice.prototype, live = new Map, gone = new FinalizationRegistry(k => live.delete(k)), bpp = f => /^(bc[1-3]|bc[5-7]|astc-4x4|etc2-rgba8)/.test(f) ? (/^bc1/.test(f) ? .5 : 1) : /bc4/.test(f) ? .5 : /^astc-8x8/.test(f) ? .25 : /^astc-8x5/.test(f) ? .4 : /^r8|stencil8/.test(f) ? 1 : /^(rg8|r16|depth16)/.test(f) ? 2 : /^(rgba16|rg32)/.test(f) ? 8 : /^rgba32/.test(f) ? 16 : 4, cT = D.createTexture, cB = D.createBuffer, dT = GPUTexture.prototype.destroy, dB = GPUBuffer.prototype.destroy;
    D.createTexture = function (d) { const r = cT.call(this, d), s = d.size, w = s.width ?? s[0], h = s.height ?? s[1] ?? 1, l = s.depthOrArrayLayers ?? s[2] ?? 1; const k = r.id_ = Symbol(); gone.register(r, k); live.set(k, { b: w * h * l * bpp(d.format) * (d.mipLevelCount > 1 ? 1.333 : 1) * (d.sampleCount || 1), n: `${(d.label || '').replace(/[0-9#]+/g, '')} ${w}x${h}x${l} ${d.format} u${d.usage} m${d.mipLevelCount || 1} s${d.sampleCount || 1}` }); return r }; D.createBuffer = function (d) { if (d.size > 1.5e7) say('.', 'BIG buffer', (d.size / 1e6).toFixed(1), 'usage', d.usage, d.mappedAtCreation ? 'mapped' : ''); const r = cB.call(this, d); const k = r.id_ = Symbol(); gone.register(r, k); live.set(k, { b: d.size, n: 'buffer ' + (d.label || '').replace(/[0-9#]+/g, '') + ' usage ' + d.usage + (d.size > 2e6 ? ' of ' + (d.size / 1e6).toFixed(1) + ' MB' : ' small') }); return r };
    GPUTexture.prototype.destroy = function () { live.delete(this.id_); return dT.call(this) }; GPUBuffer.prototype.destroy = function () { live.delete(this.id_); return dB.call(this) };
    { const Qw = GPUQueue.prototype.writeBuffer; GPUQueue.prototype.writeBuffer = function (b, o, d, s, n) { if ((n ?? d.byteLength) > 1e7) say('.', 'WRITE', o, ((n ?? d.byteLength) / 1e6).toFixed(1)); return Qw.call(this, b, o, d, s, n) } }
    window.MEM = () => { const use = {}, walk = (n, p) => { const b = n.bf; if (b && !ArrayBuffer.isView(b)) for (const k in b) walk(b[k], p + '/' + k); else { const z = b?.length || 0, k = p.split('/').slice(1, 4).join('/') + ' ' + p.split('.').pop(); (use[k] ||= [0, 0])[0] += z; use[k][1]++ } }; walk(F.node('/'), ''); let snd = 0; Promise.all([...sounds.values()]).then(l => say('.', 'MEM sounds', l.length, (l.reduce((q, b) => q + (b.byteLength || 0), 0) / 1e6).toFixed(1), 'MB')); Object.entries(use).sort((a, b) => b[1][0] - a[1][0]).slice(0, 14).forEach(([n, [b, c]]) => say('.', 'MEM files', (b / 1e6).toFixed(1), 'MB', c + 'x', n)); const s = {}; let all = 0; for (const { b, n } of live.values()) { (s[n] ||= [0, 0])[0] += b; s[n][1]++; all += b } say('.', 'MEM all', Math.round(all / 1e6), 'MB'); Object.entries(s).sort((a, b) => b[1][0] - a[1][0]).slice(0, 45).forEach(([n, [b, c]]) => say('.', 'MEM', (b / 1e6).toFixed(1), 'MB', c + 'x', n)) };
  }
  let booked = null; await tested; link = prepare(); link.small = Site.touch(); link.calm = +(localStorage.getItem('fs-calm') || 0) > 0; link.crew = +Q.get('crew') || (link.calm ? 1 : link.small ? Site.spare() > 1 ? 2 : 3 : 8); if (link.safari) { link.free = far => far ? Site.loading ? 0 : 1 : [1, 9, 9, link.crew][Site.loading];      // how many helpers may work ahead: one during play, all while an area loads and during the menu and the first films. far: for things that are not needed yet. fs-calm: after Safari got stuck, one step at a time
     if (Q.has('pipes')) { const old = new Set(); link.note = link.used = k => { if (!old.has(k)) { old.add(k); LOG.push('PIPE ' + k) } } ; link.sync = k => { if (!old.has('s' + k)) { old.add('s' + k); LOG.push('SYNC ' + k) } } } else if (M.pipes && !Q.has('nolist')) booked = get(M.pipes).then(unzip).then(b => { link.book(b) }).catch(e => say('W', 'pipes', e.message)) }
  if (Q.has('took')) { const all = [0, 0, 0, 0]; link.took = (l, a, b, n) => { all[0]++; all[1] += a; all[2] += b; if (a + b > 1500 || Q.get('took') === '2' && !Site.loading) say('.', 'TOOK', l, a | 0, '+', b | 0, 'ms, open', n) }; setInterval(() => say('.', 'TOOK cores', navigator.hardwareConcurrency, 'all', all.map(x => x | 0).join(' '), 'open', link.open, 'loading', Site.loading), 10000) } link.fell = l => say('.', 'GENERAL', l); link.bad = (l, m) => say('.', 'PRIMER', l, m); link.dead = () => { say('.', 'DEAD the graphics process of Safari is stuck, asked again', link.lost); try { localStorage.setItem('fs-calm', 1) } catch { } if (!TEST) anew(link.cut ? 'no answer to ' + link.cut : 'the graphics gave no answer') };      // what Safari has translated so far is kept, so the next start gets further
  { const R = GPUAdapter.prototype.requestDevice; GPUAdapter.prototype.requestDevice = async function (d) { const v = await R.call(this, d); Site.step('Asking for the graphics'); packer ||= await Packer.open(v, Q.get('pack') || (KEEP && v.features.has('texture-compression-astc') ? 'astc' : null)); link.packer = packer; await booked; await link.begin?.(v, (n, all) => Site.step(all ? `Preparing the graphics, ${n} of ${all}` : 'Opening')); return v } }
  if (Q.has('layouts')) { const o = GPUDevice.prototype.createBindGroupLayout, c = GPUDevice.prototype.createShaderModule; let n = 0; GPUDevice.prototype.createBindGroupLayout = function (d) { say('.', 'BGL', n++, d.label, JSON.stringify(d.entries)); return o.call(this, d) }; GPUDevice.prototype.createShaderModule = function (d) { let h = 0; for (let i = 0; i < d.code.length; i++) h = h * 31 + d.code.charCodeAt(i) | 0; say('.', 'MOD', d.label, d.code.length, h); return c.call(this, d) } }
  if (Q.has('count')) {      // COUNT: which drawing steps use the most pictures and buffers
    const D = GPUDevice.prototype, code = new WeakMap, wrap = (n, f) => { const o = D[n]; D[n] = function (d) { const r = o.call(this, d); f(r, d); return r } }, sum = new WeakMap, max = {};
    let last = []; wrap('createShaderModule', (r, d) => { code.set(r, d.code); last = last.slice(-3).concat([d.label + ' ' + [...d.code.matchAll(/@group\((\d)\) *@binding\((\d+)\) *var *(\w+) *: *texture\w*/g)].filter(m => m[1] == 3).map(m => m[3]).join(' ')]) }); wrap('createBindGroupLayout', (r, d) => { const c = { t: 0, s: 0 }; for (const e of d.entries) if (e.visibility & 2) { if (e.texture) c.t += 1; if (e.buffer?.type?.includes('storage')) c.s++ } sum.set(r, c) }); wrap('createPipelineLayout', (r, d) => { const c = { t: 0, s: 0 }; for (const l of d.bindGroupLayouts) { const x = l && sum.get(l); if (x) { c.t += x.t; c.s += x.s } } sum.set(r, c); if (c.t > 42) say('.', 'COUNT layout', c.t, c.s, d.label, JSON.stringify(last.map(m => m.replace(/var|texture_/g, '')))) });
    const see = (r, d) => { const c = sum.get(d.layout); if (!c || !d.fragment) return; const k = c.t + '/' + c.s; if (c.t > (Q.get("count") | 0) && !max[k]) { max[k] = 1; const w = code.get(d.fragment.module) || ''; say('.', 'COUNT pictures', c.t, 'buffers', c.s, d.label, [...w.matchAll(/@group\((\d)\) *@binding\((\d+)\) *var *(\w+) *: *texture\w*/g)].map(m => m[1] + ':' + m[3]).join(' ')) } }; wrap('createRenderPipeline', see); wrap('createRenderPipelineAsync', see);
  }
  if (TEST) { const R = GPUAdapter.prototype.requestDevice; GPUAdapter.prototype.requestDevice = async function (d) { const v = await R.call(this, d); let n = 0; v.addEventListener('uncapturederror', e => { if (n++ < 12) say('GPUERR', e.error.message.slice(0, 500)) }); return v } }
  const real = window.fetch; window.fetch = (u, o) => { const s = String(u.url || u); if (s.endsWith('engine.wasm')) { const r = new Response(new Blob([wasm]).stream().pipeThrough(new DecompressionStream('gzip')), { headers: { 'Content-Type': 'application/wasm', 'Content-Length': E.full } }); wasm = null;      // unpacked while Safari reads it, so the program is never in memory twice
     return Promise.resolve(r) } if (s.endsWith('game.pck')) { const r = new Response(base); base = null; return Promise.resolve(r) } return real(u, o) };
  const args = []; if (TEST) args.push(...(Q.has('sound') ? [] : ['--audio-driver', 'Dummy']), '--', '--test', '--plan=' + Q.get('plan'), '--q=' + (Q.get('q') || 2), '--patient'); else if (Q.has('silent')) args.push('--audio-driver', 'Dummy');
  const eng = new Engine({ executable: 'engine', mainPack: 'game.pck', renderingDriver: 'webgpu', canvas: $('#canvas'), canvasResizePolicy: 2, focusCanvas: true, args, fileSizes: { 'engine.wasm': E.full, 'game.pck': base.byteLength }, onPrint: (...a) => { say('.', ...a); if (window.MEM && /VRAM/.test(a[0])) MEM() }, onPrintError: (...a) => { say('E', ...a); trip.bad('engine', a.join(' ')) }, onPrintWarning: (...a) => say('W', ...a), onWebGPUDeviceLost: (r, m) => { say('LOST', r, m); if (KEEP && !TEST) return anew(`the graphics were taken away (${r} ${m})`); front.isConnected || document.body.append(front); front.style.opacity = 1; fail('The graphics were interrupted. Reload the page to continue from your last save.') } });
  addEventListener('godot-before-callmain', () => { F = eng.h; F.gone = link.gone; const I = JSON.parse(new TextDecoder().decode(imp)), enc = new TextEncoder(); for (const p in I) write(p, enc.encode(I[p])); put(); imp = sh = folder = null; Site.step('Opening') }); const put = shaders(sh); sh = null;
  await eng.preloadFile(folder, 'game.shaders.pck');
  if (Q.has('every')) window.LINK = link; link.call = (n, f) => trip.call(n, f); const start = async word => { began = true; running(true); trip.begin(word || 'Starting the engine'); if (back) try { localStorage.setItem('fs-try', tries) } catch { } go.style.display = 'none'; bar.style.display = 'none'; front.classList.add('busy'); Site.from = Site.beat = performance.now(); Site.opening = true; Site.step(word || 'Starting the engine'); await wait(60); try { await eng.startGame(); say('.', 'STARTED') } catch (x) { say('FAIL', x?.stack || x); if (link.cut) return; Site.opening = false; trip.bad('error', x?.message || x); return fail('The game could not start. Close other tabs and reload the page.') } if (TEST) Site.started(); $('#canvas').focus() };
  const early = [ogg('music', 'menu_01'), ogg('music', 'menu_02'), ogg('music', 'elegy'), ...Object.keys(M.files).filter(p => /\/voice\/a1_(pro|open)_/.test(p))]; addEventListener('godot-before-callmain', () => setTimeout(async () => { await Promise.all(early.map(kept)); let a = 'road'; try { a = localStorage.getItem('fs-area') || a } catch { } if (!TEST || Q.has('ahead')) await Site.ahead(a); if (!TEST) { await pool(2, M.art, p => get(M.files[p].u).then(() => { })); pool(2, M.sounds, kept) } }, 0));
  if (TEST && !Q.has('back')) return start();
  await Promise.race([looked, wait(4000)]); if (KEEP) steps(); if (back && !trip.open && (!trip.on || trip.was === 'play')) { return start('Going back to your game') }      // sound begins with the first touch, Safari does not allow it earlier (sound.js)
  bar.style.display = 'none'; let again = 0; try { again = +(sessionStorage.getItem('fs-again') || 0) } catch { } sub.textContent = trip.open && back ? 'Press Play to go back to your game' : again ? 'Safari stopped drawing, so the page started again. Go on with your last save.' : light ? 'The browser ran out of memory last time. The game now uses less.' : Site.touch() ? 'Best played with headphones' : 'Best played with headphones and a mouse'; go.style.display = 'block'; go.focus(); go.onclick = () => { if (!Q.has('silent')) audio.unlock(); start(); };
}
main().catch(e => { say('FAIL', e?.stack || e); fail('The game could not be loaded. Check the connection and reload the page.') });
