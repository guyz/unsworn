// An iPhone allows 8 storage buffers and 44 pictures in one drawing step. For everything that is lit the engine lists 10 buffers, and for things one can see through up to 45 pictures.
// Two of these buffers (16, 18) and sixteen of the pictures (14, 512 to 526) are for light that is baked into a scene. No shader of this game reads them. The phone refuses a step because
// of its list alone, and one refused step is enough that nothing is drawn any more: the loading picture stayed for good while the game ran behind it. That was the stop on the iPhone.
// So where the limits are that tight these are listed as "read by nobody". l: the true limits of the graphics chip. The function is also used in the helpers, as text.
const fewer = (l, d) => { if (l.maxStorageBuffersPerShaderStage >= 10 && l.maxSampledTexturesPerShaderStage >= 48) return d; const list = [...d.entries], at = new Map(list.map(e => [e.binding, e])), none = n => { const s = new Set(n); return { ...d, entries: list.map(e => s.has(e.binding) ? { ...e, visibility: 0 } : e) } };
  if ([6, 8, 10, 12, 16, 18, 24].every(n => /storage/.test(at.get(n)?.buffer?.type || '') && at.get(n).visibility === 2)) return none([16, 18]);
  const baked = [14, ...Array.from({ length: 15 }, (_, i) => 512 + i)]; return [8, 10, 12, ...baked].every(n => at.get(n)?.texture && at.get(n).visibility === 2) ? none(baked) : d };
// Safari 27 on the iPhone translates a 3x3 matrix made of three columns of another one into a text that its own compiler refuses ("no matching constructor"). The shader of the sky has such a line.
// With each column written as a vector of its own the result is the same, and the phone takes it. Also used in the helpers, as text.
const mend = c => c.includes('mat3x3f(') ? c.replace(/mat3x3f\(((?:\w+\.)*\w+\[0\]), ((?:\w+\.)*\w+\[1\]), ((?:\w+\.)*\w+\[2\])\)/g, 'mat3x3f(vec3f($1), vec3f($2), vec3f($3))') : c;
// Things about the graphics that have to be arranged before the engine starts.
export function prepare() {
  const D = GPUDevice.prototype, E = GPUCommandEncoder.prototype;
  { const f = D.createShaderModule; D.createShaderModule = function (d) { return f.call(this, { label: d.label || '', code: mend(String(d.code)) }) } }
  // 1. Safari allows 44 pictures in one drawing step. The engine asks for 48 before it starts its full renderer, and no step of this game uses more than 44.
  const L = Object.getOwnPropertyDescriptor(D, 'limits'); Object.defineProperty(D, 'limits', { configurable: true, get() { const l = L.get.call(this); return new Proxy(l, { get: (t, k) => k === 'maxSampledTexturesPerShaderStage' ? Math.max(48, t[k]) : t[k] }) } });
  { const f = D.createBindGroupLayout; D.createBindGroupLayout = function (d) { return f.call(this, fewer(L.get.call(this), d)) } }
  // 2. The engine reads every colour picture in two ways, with and without the sRGB curve. For BC7 and ASTC it makes a second copy for that.
  //    One picture can serve both, so the request for the copy gets the original, and copying the original onto itself is left out.
  // 3. For steps that read and write the same picture it makes a helper picture per step, filled right before the step runs. Steps run one after
  //    the other, so they can use the same helper.
  const make = D.createTexture, group = D.createBindGroup, copy = E.copyTextureToTexture, pool = new Map(), turn = new Map(); let last = null;
  const size = d => d.size.width !== undefined ? [d.size.width, d.size.height ?? 1, d.size.depthOrArrayLayers ?? 1] : [d.size[0], d.size[1] ?? 1, d.size[2] ?? 1];
  // 4. The large pictures never pass through the engine. The page has them ready on the graphics chip (tex.js), the engine loads a file of one block,
  //    and when it asks for a texture for that block it gets the real picture (link.next). The block itself is not written into it.
  // 5. The engine only forgets pictures and buffers it no longer needs, and the browser would give their memory back whenever it tidies up, which can
  //    be too late on a phone. So the page frees them itself, eight drawing orders later. "uses" counts how often a picture was handed out.
  const uses = new WeakMap(), leave = [], Q = GPUQueue.prototype, submit = Q.submit; let tick = 0; const use = t => (uses.set(t, (uses.get(t) || 0) + 1), t);
  Q.submit = function (l) { submit.call(this, l); tick++; while (leave.length && leave[0][0] + 8 < tick) leave.shift()[1].destroy() };
  const gone = o => { if (o instanceof GPUBuffer) leave.push([tick, o]); else if (o instanceof GPUTexture && uses.has(o)) { const n = uses.get(o) - 1; uses.set(o, n); if (!n) leave.push([tick, o]) } };
  const link = { next: null, now: null, real: new WeakSet(), gone }, see = GPUTexture.prototype.createView, fill = E.copyBufferToTexture;
  GPUTexture.prototype.createView = function (d) { if (d && link.real.has(this)) { d = { ...d }; delete d.mipLevelCount; if (d.format) d.format = this.format + (d.format.endsWith('-srgb') ? '-srgb' : '') } return see.call(this, d) };
  E.copyBufferToTexture = function (a, b, s) { if (link.real.has(b.texture)) return; return fill.call(this, a, b, s) };
  D.createTexture = function (d) {
    const s = size(d), key = s.join() + ',' + d.mipLevelCount;
    if (key === '4,4,1,1' && /^(bc7|astc)/.test(d.format)) { if (link.next) { link.now = link.next; link.next = null; link.real.add(link.now) } if (link.now) return use(link.now) }
    if (d.label === 'picture') return make.call(this, d);
    if (/^(bc7|astc)/.test(d.format)) {
      if (d.format.endsWith('-srgb')) { if (last?.key === key && last.format + '-srgb' === d.format) { const t = last.t; last = null; return use(t) } }
      else { const t = make.call(this, { ...d, viewFormats: [d.format + '-srgb'] }); last = { t, key, format: d.format }; return use(t) }
    } else if (!d.label && d.usage === 6 && s[0] * s[1] * s[2] > 60000 && (d.sampleCount ?? 1) === 1) {
      const k = key + d.format + (d.dimension || ''), n = turn.get(k) || 0; turn.set(k, n + 1); let l = pool.get(k); if (!l) pool.set(k, l = []); const old = l[n]?.deref(); if (old) return old; const t = make.call(this, d); l[n] = new WeakRef(t); return t;
    }
    return use(make.call(this, d));      // the work pictures too: those of the hero screen alone are hundreds of MB
  };
  D.createBindGroup = function (d) { turn.clear(); return group.call(this, d) };
  // 8. The pictures of the interface come out of the engine's own files unpacked, four times as large as they have to be. While the game loads one of them it sets
  //    link.flat (2: with transparency), and the engine gets a packed picture instead. What the engine fills in goes to an unpacked helper, which is packed on the
  //    graphics chip right after that order was sent, and then given back.
  const flat = new WeakMap(), filled = new WeakMap(), sent_ = new WeakMap(), end = E.finish, put = Q.writeTexture; link.flat = 0; link.packer = null;
  const squeeze = t => { const f = flat.get(t); if (!f?.raw) return; const raw = f.raw; f.raw = null; f.open = true; link.packer.squeeze(raw, t, f.n, f.alpha, submit); f.open = false; raw.destroy() };
  const fill2 = function (b) { const f = flat.get(b.texture); if (!f || f.open) return b; if (!f.raw) return null; return { ...b, texture: f.raw } };
  { const o = D.createTexture; D.createTexture = function (d) { const s = size(d), P = link.packer, n = d.mipLevelCount || 1;
      if (!link.flat || !P || d.format !== 'rgba8unorm' || d.usage & 16 || s[2] > 1 || s[0] % 4 || s[1] % 4 || s[0] * s[1] < 60000 || (d.sampleCount || 1) > 1) return o.call(this, d);
      const raw = make.call(this, { size: s, format: 'rgba8unorm', mipLevelCount: n, usage: 6 }), t = make.call(this, { size: s, format: P.format, mipLevelCount: n, usage: 7, viewFormats: [P.format + '-srgb'], label: 'flat' }); flat.set(t, { raw, n, alpha: link.flat > 1 }); return use(t) } }
  { const o = GPUTexture.prototype.createView; GPUTexture.prototype.createView = function (d) { if (flat.has(this) && d) d = { ...d, format: link.packer.format + (/srgb/.test(d.format || '') ? '-srgb' : ''), usage: 4 }; return o.call(this, d) } }
  { const o = E.copyBufferToTexture; E.copyBufferToTexture = function (a, b, s) { const c = fill2(b); if (!c) return; if (c !== b) { let l = filled.get(this); if (!l) filled.set(this, l = new Set()); l.add(b.texture) } return o.call(this, a, c, s) } }
  E.finish = function (d) { const c = end.call(this, d), l = filled.get(this); if (l) sent_.set(c, l); return c };
  Q.writeTexture = function (a, ...r) { const c = fill2(a); if (!c) return; put.call(this, c, ...r); if (c !== a) { const f = flat.get(a.texture); f.got = (f.got || 0) + 1; if (f.got >= f.n) squeeze(a.texture) } };
  { const o = Q.submit; Q.submit = function (l) { l = [...l]; o.call(this, l); for (const c of l) { const w = sent_.get(c); if (w) for (const t of w) squeeze(t) } } }
  E.copyTextureToTexture = function (a, b, s) { if (a.texture === b.texture && (a.mipLevel ?? 0) === (b.mipLevel ?? 0)) return; return copy.call(this, a, b, s) };
  // 6. Safari refuses a drawing step that is given a constant its program never reaches, and then shows no new picture at all. Those are left out.
  //    For the large programs the build lists them (shaders.py), the small ones are searched here.
  link.skip = new WeakMap(); link.idle = t => {
    const ids = [...t.matchAll(/@id\((\d+)\)\s*override\s+(\w+)/g)].map(m => [m[2], +m[1]]); if (!ids.length) return [];
    const fn = new Map(), words = s => new Set(s.match(/[A-Za-z_]\w*/g)), rest = t.replace(/^(?:@[^\n]*\n)*[^\n]*?\bfn\s+(\w+)\s*\([\s\S]*?^\}/gm, (b, n) => (fn.set(n, b), '')), todo = [...fn].filter(([, b]) => /^\s*@(fragment|vertex|compute)\b/.test(b)).map(x => x[0]); if (!todo.length) return [];
    const seen = new Set(todo), used = new Set(ids.map(x => x[0]).filter(n => rest.split(new RegExp('\\b' + n + '\\b')).length > 2)); while (todo.length) for (const x of words(fn.get(todo.pop()))) { used.add(x); if (fn.has(x) && !seen.has(x)) { seen.add(x); todo.push(x) } }
    return ids.filter(x => !used.has(x[0])).map(x => x[1]) };
  // 7. Safari's graphics process translates new shaders one after the other, a third of a second each on a fast Mac. On the first visit the engine asks
  //    for more than a hundred in one picture. After about 115 of them Safari takes no more orders at all, and calls that wait for an answer fail
  //    after 15 seconds. So in Safari the page hands over the text of a shader only when it is its turn, a few at a time,
  //    and it keeps the bytes of a buffer that is filled while it is made ("mappedAtCreation") and sends them when the engine is done with them.
  //    "open" is the number of shaders that are not ready yet, "last" the moment something moved. While an area loads the page draws nothing new before they are ready (app.js).
  link.safari = /AppleWebKit/.test(navigator.userAgent) && !/Chrom(e|ium)\//.test(navigator.userAgent) || /[?&]pipes=1/.test(location.search); link.open = link.last = link.asked = 0; link.todo = new Set();      // todo: the numbers of the requests that wait for an answer
  if (link.safari) {
    const B = GPUBuffer.prototype, born = D.createBuffer, range = B.getMappedRange, close = B.unmap, own = new WeakMap(), text = D.createShaderModule, line = []; let on = 0;
    D.createBuffer = function (d) { if (!d.mappedAtCreation || !(d.usage & 8) || d.size % 4) return born.call(this, d); const b = born.call(this, { ...d, mappedAtCreation: false }); own.set(b, [this.queue, []]); return b };
    B.getMappedRange = function (at = 0, n) { const m = own.get(this); if (!m) return range.call(this, at, n); const a = new ArrayBuffer(n ?? this.size - at); m[1].push([at, a]); return a };
    B.unmap = function () { const m = own.get(this); if (!m) return close.call(this); own.delete(this); for (const [at, a] of m[1]) m[0].writeBuffer(this, at, a) };
    // the text itself is put together when it is needed (app.js) and not kept: all of them would be 250 MB
    class Text { constructor(dev, d) { this.dev = dev; this.d = window.COLD ? { label: d.label, id: d.id, raw: d.id === undefined ? d.code : '', get code() { return window.COLD(d.code) } } : d; this.label = d.label || ''; this.gen = d.gen ?? /draw_call\.[su]c_packed/.test(d.code) } get real() { return text.call(this.dev, this.d) } getCompilationInfo() { return this.real.getCompilationInfo() } }
    D.createShaderModule = function (d) { return new Text(this, d) };
    const whole = d => { const m = new Map(), f = s => { if (!(s?.module instanceof Text)) return s; if (!m.has(s.module)) m.set(s.module, s.module.real); return { ...s, module: m.get(s.module) } }; return { ...d, ...(d.vertex && { vertex: f(d.vertex) }), ...(d.fragment && { fragment: f(d.fragment) }), ...(d.compute && { compute: f(d.compute) }) } };
    // It happens that Safari never answers a request. After half a minute (link.wait) the page asks once more, and then goes on without that step. "lost" counts them.
    // Nothing here may wait without an end: a phone once stood still on the loading screen because every single wait was long and they added up to minutes.
    // The texts of finished shaders stay in memory until Safari tidies up, 700 MB of them. It does so when a script has asked for much memory since the last time.
    // So every few shaders the page hands a large block from one owner to the next, which counts as asking for it again. Nothing was ever written into it, so it takes
    // no memory. New blocks do: they are filled with zeros when their place was used before, and that took 700 MB for a moment, more than a phone gives.
    let since = 0, big = null; try { big = new ArrayBuffer(1 << 27) } catch (e) { } const tidy = link.tidy = now => { if (now || ++since >= (link.small ? 12 : 40)) { since = 0; try { if (big?.transfer) for (let i = 0; i < 6; i++) big = big.transfer(); else for (let i = 0; i < 4; i++) new ArrayBuffer(1 << 27, { maxByteLength: 1 << 27 }) } catch (e) { } } };
    link.lost = 0; link.wait = 30000; link.calcs = new Set(); const run = job => { on++; let over = false; const free = () => { if (over) return false; over = true; clearTimeout(t); on--; return true };
      const t = setTimeout(() => { if (!free()) return; link.lost++; if (job.done) return next(); if ((job.n = (job.n || 0) + 1) < 2) line.unshift(job); else { job.done = true; if (!job.aside) link.open--; job.no(new Error('no answer')) } next() }, link.wait);
      const end = f => x => { if (!job.done) { job.done = true; if (!job.aside) link.open--; link.last = performance.now(); f(x); tidy() } if (free()) next() }; let p; try { p = Promise.resolve(job.go()) } catch (e) { p = Promise.reject(e) }      // go() may hand over a step that got ready in the meantime. Without a promise around it the whole line stood still for 30 seconds, and the page then started again
      p.then(end(job.ok), end(job.no)) };
    const next = () => { while (on < (link.calm || link.small ? 1 : 3) && line.length) run(line.shift()) };      // Safari works on them one after the other anyway. On a phone only one waits there, so a call that needs an answer never has more than one program before it
    // When Safari's graphics process gives no answer to anything for 40 seconds, it is stuck for good. Then app.js starts the page again.
    { const R = GPUAdapter.prototype.requestDevice; let asked = 0, still = 0, beat = 0; GPUAdapter.prototype.requestDevice = function (d) { const p = R.call(this, d); if (d?.requiredFeatures) p.then(v => { link.dev = v; link.queue = v.queue }) && p.then(v => setInterval(() => { const now = performance.now(), slept = now - beat > 9000 || document.hidden; beat = now; if (slept) still = 0; else if (asked) still++;      // time in which the page was away does not count
        if (!asked) { { asked = now; still = 0; v.queue.onSubmittedWorkDone().then(() => { link.took?.('probe', performance.now() - asked, 0, link.open); asked = 0 }, () => { asked = 0 }) } } else if (still > 7) { asked = 0; still = 0; link.dead?.() } }, 5000), () => 0); return p } }
    // Every worker has a translation queue of its own in Safari, and the system remembers what it has translated. So a few workers make each new shader
    // first, side by side, and throw it away. When the page makes the same one after that, it is ready at once. Without workers it only takes longer.
    const team = [], jobs = [], early = [], made = new Map(), sent = new Map(), plan = new WeakMap(), parts = new WeakMap(), prime = new WeakMap(); let ticket = 0, mute = 0;      // mute: how many helpers in a row gave no answer. After three the page works alone
    // The engine makes 1500 layouts, but only a few dozen different ones. Each text is up to 48 KB, so every text is kept once: 70 MB less.
    const texts = new Map(), whole_ = new Map();
    // Equal layouts are one and the same object. So a step that was made before the engine started fits what the engine binds, and Safari keeps a few dozen of them instead of 1500.
    { const f = D.createBindGroupLayout; D.createBindGroupLayout = function (d) { const t = JSON.stringify([...d.entries]); let w = texts.get(t); if (!w) texts.set(t, w = { t, n: texts.size + 1, on: new WeakMap() }); let r = w.on.get(this); if (!r) { r = f.call(this, d); w.on.set(this, r); plan.set(r, w) } return r } }
    { const f = D.createPipelineLayout; D.createPipelineLayout = function (d) { const l = [...d.bindGroupLayouts].map(x => x ? plan.get(x) : null); if (l.includes(undefined)) { const r = f.call(this, d); parts.set(r, [...d.bindGroupLayouts]); return r }
        const k = l.map(x => x ? x.n : 0).join(); let w = whole_.get(k); if (!w) whole_.set(k, w = { t: JSON.stringify(l.map(x => x && x.t)), on: new WeakMap() }); let r = w.on.get(this); if (!r) { r = f.call(this, d); w.on.set(this, r); plan.set(r, w.t); parts.set(r, [...d.bindGroupLayouts]) } return r } }
    const helper = `${primer}
let dev, prime; const lay = new Map(), group = new Map(), fewer = ${fewer}, mend = ${mend};
      const G = t => { if (!t) return null; let g = group.get(t); if (!g) group.set(t, g = dev.createBindGroupLayout(fewer(dev.limits, { entries: JSON.parse(t) }))); return g };
      const L = t => { let l = lay.get(t); if (!l) lay.set(t, l = dev.createPipelineLayout({ bindGroupLayouts: JSON.parse(t).map(G) })); return l };
      onmessage = async e => { const [id, k, d, l, code] = e.data; if (id < 0) { dev?.destroy(); return close() }
        if (!id) { try { const a = await navigator.gpu.requestAdapter(k); dev = await a.requestDevice(d); prime = primer(dev); postMessage(0) } catch (x) { postMessage(-1) } return }
        try { const m = code.map(c => dev.createShaderModule({ code: mend(c) })); d.layout = L(l); for (const s of ['vertex', 'fragment', 'compute']) if (d[s]) d[s].module = m[d[s].module]; const p = await dev[k](d); if (d.vertex) await prime(p, d, l ? JSON.parse(l).map(t => t && [t, G(t)]) : []) } catch (x) { }
        postMessage(id) }`;
    // "early": drawing steps that an area is known to need (pipes.json, written by pipes.py from test runs). The team makes them while the area is still being
    // downloaded. "made": the steps known so far, by their description: 1 in work, 2 finished, or the list of those who wait for it.
    // A helper keeps everything it ever translated in memory. So after 40 shaders (20 on a phone) a new one takes its place, and without work it goes home until it is needed.
    // "ok" says whether a helper has ever worked, "it" is its worker, "n" counts what it was given.
    const wants = w => early.length && team.indexOf(w) < link.free(early[0].far);
    const rest = w => { clearTimeout(w.idle); w.idle = 0; const it = w.it; if (it) { it.onmessage = it.onerror = null; it.postMessage([-1]); setTimeout(() => it.terminate(), 2000) } w.it = null; w.ready = false; w.busy = w.n = 0; for (const [id, [x, go]] of sent) if (x === w) { sent.delete(id); go() } };
    const hand = () => { for (const w of team) { if (!w.ready) { if (w.ok && !w.it && (jobs.length || wants(w))) w.begin(); continue }
        while (w.ready && w.busy < 2 && (jobs.length || wants(w) && (w.busy < 1 || link.free() > 2))) { if (w.n >= (link.small ? 20 : 40)) { if (!w.busy) { rest(w); w.begin() } break }
          const j = (link.free() < 2 ? jobs.pop() : jobs.shift()) || early.shift();      // during play the newest wish comes first: it is what the player looks at
          if (!j.go && made.has(j.key)) continue; w.busy++; w.n++; if (!made.has(j.key)) made.set(j.key, []);
          const go = () => { const l = made.get(j.key); made.set(j.key, 2); j.go?.(); if (Array.isArray(l)) for (const f of l) f() }; sent.set(j.id, [w, go]); setTimeout(() => { if (sent.has(j.id)) { link.lost++; if (++mute > 2) for (const x of team) { x.ok = false; rest(x) } else rest(w); hand() } }, link.wait);
          try { w.it.postMessage(j.say()) } catch (e) { sent.delete(j.id); w.busy--; go() } }
        if (w.busy || jobs.length || wants(w)) { clearTimeout(w.idle); w.idle = 0 } else if (w.n) w.idle ||= setTimeout(() => { w.idle = 0; if (!w.busy) rest(w) }, 3000) }
      if (!team.some(w => w.ok)) while (jobs.length) jobs.shift().go() };
    const sum = s => { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677) } return (b >>> 0) * 4294967296 + (a >>> 0) };      // a step's description is long. The page remembers this number instead
    let pages = null, near = []; const calcs = new Set();      // calcs: the steps that calculate and are really used
          // near: the steps of this area. pages: the lists as JSON. They are only read when an area begins, because they take 20 MB when they are open
    link.early = area => { early.length = 0; near = []; if (!pages) return; const book = JSON.parse(new TextDecoder().decode(pages)), word = x => x < 0 ? book.words[-1 - x] : x;      // a number of the table of texts, or a short text itself
      const own = area.split('#')[0], all = (b, a) => b?.[a] || b?.[a.split('#')[0]] || [], took = new Set();
      // First what the first picture of this area needs ("first", recorded in the phone's form. A computer takes its whole list). Only that is counted and waited for. The rest of the area
      // (effects of a fight) and the first pictures of the areas next to it are made by one helper during play. Steps that calculate are missing here, the page makes them by itself when the game opens (calc).
      const use = i => !book.steps[i][0].includes('Compute'), lean = link.small ? all(book.first, area).filter(use) : [], rest = all(link.small ? book.phone : book.pc, area).filter(use);
      const want = [...lean.map(i => [i, false]), ...rest.map(i => [i, lean.length > 0]), ...(book.near?.[own] || []).flatMap(a => { const l = link.small ? all(book.first, a) : []; return (l.length ? l : all(link.small ? book.phone : book.pc, a)).filter(use).map(i => [i, true]) })];
      for (const [i, far] of want) { if (took.has(i)) continue; took.add(i); const [k, cn, ln, cl] = book.steps[i], c = book.words[cn], l = book.words[ln], code = cl.map(word), key = sum(`["${k}",${c},${JSON.stringify(l)},${JSON.stringify(code)}]`); if (!far) near.push(key);
        if (!made.has(key)) { const id = ++ticket; early.push({ id, key, far, say: () => [id, k, JSON.parse(c), l, code.map(x => typeof x === 'string' ? x : link.text(x)).map(window.COLD || (t => t))] }) } } hand() };
    link.book = b => { pages = b; const k = JSON.parse(new TextDecoder().decode(b)), w = x => x < 0 ? k.words[-1 - x] : x; for (const i of k.calc || []) { const [o, cn, ln, cl] = k.steps[i]; calcs.add(sum(`["${o}",${k.words[cn]},${JSON.stringify(k.words[ln])},${JSON.stringify(cl.map(w))}]`)) } }; const shown = new Set(); link.steps = () => { let n = 0, m = 0; for (const k of near) { if (made.get(k) === 2) n++; if (shown.has(k)) m++ } return [n, near.length, m] };      // how many steps of this area the helpers have made, how many there are, how many the page itself has ready
    const hire = d => { if (team.length) return; const n = Math.max(1, Math.min(link.crew || 4, navigator.hardwareConcurrency || 4)), want = { requiredFeatures: [...(d?.requiredFeatures || [])], requiredLimits: { ...(d?.requiredLimits || {}) } };
      try { const u = URL.createObjectURL(new Blob([helper], { type: 'text/javascript' })); for (let i = 0; i < n; i++) { const w = { busy: 0, n: 0, ready: false, begin() { const it = w.it = new Worker(u);
          it.onerror = () => { if (w.it === it) { w.ok = false; rest(w); hand() } };
          it.onmessage = e => { if (w.it !== it) return; const id = e.data; if (id === 0) w.ready = w.ok = true; else if (id < 0) { w.ok = false; rest(w) } else { const s = sent.get(id); sent.delete(id); w.busy--; mute = 0; link.last = performance.now(); s?.[1]() } hand() };
          it.postMessage([0, {}, want]) } }; team.push(w); w.begin() } } catch (e) { } };
    { const R = GPUAdapter.prototype.requestDevice; GPUAdapter.prototype.requestDevice = function (d) { const p = R.call(this, d); if (d?.requiredFeatures) p.then(() => hire(d), () => 0); return p } }
    // Now and then the engine wants a drawing step for objects at once and does not wait for it. Then it gets a stand-in, and what is drawn with it is left out
    // until a helper is done with the shader: an effect appears a moment later the first time, instead of the whole game standing still.
    // The engine asks for every step twice: for a general version that reads its settings while it runs, and for the exact one as soon as something is drawn with it.
    // It draws with the general one only until the exact one is there. General ones are the largest programs of all, four fifths of everything the engine asks for,
    // so the page never makes them: they are stand-ins too, and for the short time until the exact one is ready the thing is not drawn. Should the exact one
    // never come, the general one is made after three seconds.
    const stand = new WeakSet(), E = GPURenderPassEncoder.prototype, set = E.setPipeline; let skip = false, fell = 0;
    const late = p => { const t = performance.now(); if (!p.t) p.t = t; else if (t - p.t > 3000 && !link.open && t - link.last > 1500 && t - fell > 400) { fell = t; const f = p.make; p.make = null; link.fell?.(p.label); f().then(r => { p.real = r }, () => 0) } };
    E.setPipeline = function (p) { if (stand.has(p)) { skip = !p.real; if (!skip) set.call(this, p.real); else if (p.make) late(p) } else { skip = false; set.call(this, p) } };
    // Steps that calculate (light, mist, bones) are made when they are used for the first time. The engine asks for 127 of them and uses a third.
    { const C = GPUComputePassEncoder.prototype, put = C.setPipeline; C.setPipeline = function (p) { if (stand.has(p)) { if (!p.real) { const t = performance.now(); p.real = link.call ? link.call('making ' + (p.label || 'a step'), p.make) : p.make(); p.make = null; link.used?.(p.key) } p = p.real } put.call(this, p) } }
    for (const k of ['draw', 'drawIndexed', 'drawIndirect', 'drawIndexedIndirect']) { const f = E[k]; E[k] = function (...a) { if (!skip) f.apply(this, a) } }
    const describe = (k, d) => { const texts = [], at = new Map(), f = s => { if (!s) return s; if (!at.has(s.module)) { at.set(s.module, texts.length); texts.push(s.module.d) } return { ...s, module: at.get(s.module) } }, c = { ...d }; delete c.layout; delete c.label; for (const x of ['vertex', 'fragment', 'compute']) if (d[x]) c[x] = f(d[x]);
      return { c, texts, name: JSON.stringify([k + 'Async', c, plan.get(d.layout), texts.map(x => x.id ?? x.raw ?? x.code)]) } };
    // 9. What the engine needs for its first picture ("start" in pipes.json) is made before it starts, one step after the other, and the engine gets the finished steps. It makes them all
    //    in one go otherwise, and then asks for the drawing surface, a call for which Safari lets the page wait. Safari waits 15 seconds for an answer and then cuts the page off from the
    //    graphics for good. That is how a phone stopped at "Opening". tell(n, all) is called after every step.
    const ready = new Map(), soon = [], native = {};
    link.begin = async (dev, tell) => { if (!pages) return; const book = JSON.parse(new TextDecoder().decode(pages)), word = x => { const t = x < 0 ? book.words[-1 - x] : link.text(x); return window.COLD ? window.COLD(t) : t }, all = book.start || []; let n = 0, quiet = 0; tell(0, all.length);
      const list = all.map(i => { const [k, cn, ln, cl] = book.steps[i], c = book.words[cn], l = book.words[ln], key = sum(`["${k}",${c},${JSON.stringify(l)},${JSON.stringify(cl.map(x => x < 0 ? book.words[-1 - x] : x))}]`), id = ++ticket; early.push({ id, key, say: () => [id, k, JSON.parse(c), l, cl.map(word)] }); return { k, c, l, cl, key } }); hand();
      const wait = ms => new Promise(r => setTimeout(r, ms)), soonest = (p, ms) => Promise.race([p, wait(ms).then(() => 'late')]);
      for (const { k, c, l, cl, key } of list) { for (let t = 0; t < 200 && made.get(key) !== 2 && (!team.length || team.some(w => w.ok || w.it && !w.ready)) && t < (team.some(w => w.ok) ? 200 : 40); t++) await wait(50);      // a helper makes it first, for ten seconds at most
        try { const groups = JSON.parse(l).map(t => t && dev.createBindGroupLayout({ entries: JSON.parse(t) })), d = { ...JSON.parse(c), layout: dev.createPipelineLayout({ bindGroupLayouts: groups }) }, m = cl.map(x => text.call(dev, { code: word(x) })); for (const s of ['vertex', 'fragment', 'compute']) if (d[s]) d[s] = { ...d[s], module: m[d[s].module] };
          const p = await soonest(native[k].call(dev, d), link.wait); if (p === 'late') { link.lost++; if (++quiet > 1) { link.dead?.(); return new Promise(() => 0) } } else { quiet = 0; if (d.vertex) { let f = prime.get(dev); if (!f) prime.set(dev, f = primer(dev)); await soonest(f(p, d, JSON.parse(l).map((t, i) => t && [t, groups[i]])).catch(() => 0), link.wait) } ready.set(key, p) } } catch (e) { link.bad?.('start', e.message) }
        tell(++n, all.length) } early.length = 0; link.last = performance.now() };
    // The self-check (?every, driven by .tools/webkit_tools/every.py): makes the drawing steps from..to of the whole game on this device, one after the other, and returns those it refuses.
    // Run it on a real phone before a release: what a phone cannot do would otherwise only show in the area that needs it.
    link.every = async (from, to) => { const dev = link.dev, book = JSON.parse(new TextDecoder().decode(pages)), word = x => x < 0 ? book.words[-1 - x] : link.text(x), bad = []; to = Math.min(to, book.steps.length);
      for (let i = from; i < to; i++) { const [k, cn, ln, cl] = book.steps[i]; dev.pushErrorScope('internal'); dev.pushErrorScope('validation'); let name = k;
        try { const l = JSON.parse(book.words[ln]), d = { ...JSON.parse(book.words[cn]), layout: dev.createPipelineLayout({ bindGroupLayouts: l.map(t => t && dev.createBindGroupLayout({ entries: JSON.parse(t) })) }) }, m = cl.map(x => text.call(dev, { code: word(x) })); name += ' ' + cl.join(); for (const s of ['vertex', 'fragment', 'compute']) if (d[s]) d[s] = { ...d[s], module: m[d[s].module] }; await native[k].call(dev, d) } catch (e) { bad.push([i, name, String(e.message).slice(-900)]) }
        for (let n = 0; n < 2; n++) { const e = await dev.popErrorScope(); if (e) bad.push([i, name, String(e.message).slice(0, 200) + ' ... ' + String(e.message).slice(-900)]) } if (i % 12 === 11) tidy(true) }
      return { all: book.steps.length, to, bad } };
    link.open_ = () => { if (link.began) return; link.began = true; for (const f of soon.splice(0)) f() };      // the start page is gone
    // Safari has cut the page off when a call came back after 15 seconds. Then nothing more is drawn, so the page starts again at once.
    { const cut = (o, k) => { const f = o[k]; o[k] = function (...a) { const t = performance.now(), r = link.call ? link.call(k, () => f.apply(this, a)) : f.apply(this, a); if (performance.now() - t > 14000 && !link.cut) { link.cut = k; link.dead?.(); throw new Error('no answer from the graphics for 15 seconds') } return r } }; for (const k of ['configure', 'getCurrentTexture']) cut(GPUCanvasContext.prototype, k); cut(GPUBuffer.prototype, 'getMappedRange'); cut(GPUQueue.prototype, 'submit') }
    for (const k of ['createRenderPipeline', 'createComputePipeline']) {
      const now = D[k], later = D[k + 'Async']; native[k + 'Async'] = later; const had = d => ready.size && !own(d) && ready.get(sum(describe(k, d).name)); D[k] = function (d) { const q = !d.compute && had(d); if (link.sync && !d.compute && !own(d)) link.sync(describe(k, d).name); if (q) return q; if (d.compute) return own(d) ? now.call(this, whole(d)) : calc(this, d); if (d.vertex.module.gen || d.fragment?.module.gen) return general(this, d); if (!team.some(w => w.ok) || !/SceneForward/.test(d.label) || !d.fragment?.targets?.length) return link.call ? link.call('making ' + (d.label || 'a step'), () => now.call(this, whole(d))) : now.call(this, whole(d));
        const p = { real: null }; stand.add(p); this[k + 'Async'](d).then(r => { p.real = r }, () => { p.real = now.call(this, whole(d)) }); return p };
      const own = d => typeof d.layout === 'string';      // the page's own small programs (tex.js, app.js)
      const general = (dev, d) => { const p = { real: null, label: d.label, make: () => later.call(dev, whole(d)) }; stand.add(p); return p };
      const calc = (dev, d) => { const x = link.used || calcs.size || ready.size ? describe(k, d) : 0, key = x && sum(x.name), q = x && ready.get(key); if (q) { link.used?.(x.name); return q }
        const p = { real: null, label: d.label, key: link.used ? x.name : 0, make: () => now.call(dev, whole(d)) }; stand.add(p); if (x && calcs.has(key)) { const f = () => { if (!p.real) ahead(dev, d, x, key, p) }; link.began ? f() : soon.push(f) } return p };
      // A calculating step that the game is known to use: a helper makes it first, then the page. One that is not ready when it is used is made on the spot, and the page stands still for it.
      const ahead = (dev, d, x, key, p) => { const l = plan.get(d.layout), all = new Promise((ok, no) => { const go = () => { if (p.real) return ok(p.real); line.push({ aside: true, go: () => p.real || later.call(dev, whole(d)), ok, no }); next() }, m = made.get(key);
          if (m === 2 || !l || !team.some(w => w.ok)) return go(); if (m) return m.push(go); const id = ++ticket; jobs.push({ id, key, go, say: () => [id, k + 'Async', x.c, l, x.texts.map(t => t.code)] }); hand() }).then(r => { p.real ||= r; link.last = performance.now() }, () => 0); link.calcs.add(all); all.then(() => link.calcs.delete(all)) };
      D[k + 'Async'] = function (d) { const q = !d.compute && had(d); if (q) return Promise.resolve(q); return d.compute ? own(d) ? later.call(this, whole(d)) : Promise.resolve(calc(this, d)) : d.vertex.module.gen || d.fragment?.module.gen ? Promise.resolve(general(this, d)) : ask.call(this, d) };
      const ask = function (d) { if (!link.open++) link.since = performance.now(); link.last ||= performance.now(); const sn = ++link.asked; link.todo.add(sn);
        let mine = 0; const all = new Promise((ok, no) => { const go = () => { line.push({ go: async () => { const t0 = performance.now(), p = await later.call(this, whole(d)), t1 = performance.now(); if (d.vertex && l) { let f = prime.get(this); if (!f) prime.set(this, f = primer(this)); const g = parts.get(d.layout), bad = await f(p, d, JSON.parse(l).map((t, i) => t && [t, g[i]])).catch(e => e.message); if (bad) link.bad?.(d.label, bad) } link.took?.(d.label, t1 - t0, performance.now() - t1, link.open); return p }, ok, no }); next() }, l = plan.get(d.layout), id = ++ticket; if (!l || ![d.vertex, d.fragment].every(s => !s || s.module instanceof Text)) return go();
          const { c, texts, name } = describe(k, d), key = sum(name); link.note?.(name); mine = key; const m = made.get(key); if (m === 2) return go(); if (m) return m.push(go);
          if (team.some(w => w.ok)) { const j = { id, key, go, say: () => [id, k + 'Async', c, l, texts.map(x => x.code)] }; jobs.push(j); hand() } else go() }); const off = () => link.todo.delete(sn); all.then(() => { off(); shown.add(mine) }, off); return all };
    }
  }
  const less = s => { const u = s?.constants && link.skip.get(s.module); return u ? { ...s, constants: Object.fromEntries(Object.entries(s.constants).filter(([k]) => !u.includes(+k))) } : s };
  for (const k of ['createRenderPipeline', 'createRenderPipelineAsync']) { const o = D[k]; D[k] = function (d) { return o.call(this, { ...d, vertex: less(d.vertex), fragment: less(d.fragment) }) } }
  for (const k of ['createComputePipeline', 'createComputePipelineAsync']) { const o = D[k]; D[k] = function (d) { return o.call(this, { ...d, compute: less(d.compute) }) } }
  return link;
}

// Safari makes a program for the graphics chip out of a shader only when something is drawn with it for the first time. That is the slowest part, and
// everything else in the page waits for it. A picture with fifty new drawing steps kept it waiting for half a minute, and Safari gives up after 15 seconds.
// So each new step is used once ahead of time, for three dots on a tiny picture of its own, with empty textures and buffers in all the places it needs.
// The helpers run this function too, so it uses nothing from outside. groups: for each bind group its entries as JSON and its layout.
function primer(dev) {
  const kept = new Map(), once = (k, f) => { if (!kept.has(k)) kept.set(k, f()); return kept.get(k) };
  const kind = { float: 'rgba8unorm', 'unfilterable-float': 'r32float', depth: 'depth32float', sint: 'r32sint', uint: 'r32uint' }, deep = { '2d-array': 2, cube: 6, 'cube-array': 12, '3d': 4 };
  const view = (format, v, usage, count) => dev.createTexture({ size: [4, v === '1d' ? 1 : 4, deep[v] || 1], format, usage, sampleCount: count, dimension: v === '3d' || v === '1d' ? v : '2d' }).createView({ dimension: v });
  const thing = (e, at) => {
    if (e.buffer) { const t = e.buffer.type || 'uniform', size = Math.max(t === 'uniform' ? 65536 : 1 << 20, e.buffer.minBindingSize || 0); return { buffer: once(t + size + (t === 'storage' ? at : ''), () => dev.createBuffer({ size, usage: t === 'uniform' ? 64 : 128 })), size } }
    if (e.sampler) { const t = e.sampler.type || 'filtering'; return once(t, () => dev.createSampler(t === 'comparison' ? { compare: 'less' } : t === 'filtering' ? { magFilter: 'linear', minFilter: 'linear' } : {})) }
    if (e.texture) { const { sampleType: s = 'float', viewDimension: v = '2d', multisampled: m = false } = e.texture; return once('t' + s + v + m, () => view(kind[s], v, m ? 20 : 4, m ? 4 : 1)) }
    const { format: f, viewDimension: v = '2d' } = e.storageTexture; return once('w' + f + v + at, () => view(f, v, 8, 1)) };
  const group = ([text, layout], i) => once('g' + i + text, () => { const l = JSON.parse(text); return [dev.createBindGroup({ layout, entries: l.map(e => ({ binding: e.binding, resource: thing(e, i + '.' + e.binding) })) }), l.filter(e => e.buffer?.hasDynamicOffset).map(() => 0)] });
  return async (p, d, groups) => { const n = d.multisample?.count || 1, z = d.depthStencil?.format, on = (f, i) => once('o' + i + f + n, () => dev.createTexture({ size: [4, 4], format: f, usage: 16, sampleCount: n }).createView());
    dev.pushErrorScope('validation'); let done; try {
      const c = dev.createCommandEncoder(), r = c.beginRenderPass({ colorAttachments: [...(d.fragment?.targets || [])].map((t, i) => t ? { view: on(t.format, i), loadOp: 'clear', storeOp: 'discard' } : null),
        ...(z && { depthStencilAttachment: { view: on(z, 'z'), ...(z !== 'stencil8' && { depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' }), ...(/stencil/.test(z) && { stencilClearValue: 0, stencilLoadOp: 'clear', stencilStoreOp: 'discard' }) } }) });
      r.setPipeline(p); groups.forEach((g, i) => { if (g) r.setBindGroup(i, ...group(g, i)) }); [...(d.vertex.buffers || [])].forEach((b, i) => { if (b) r.setVertexBuffer(i, once('v', () => dev.createBuffer({ size: 65536, usage: 32 }))) });
      r.draw(3); r.end(); dev.queue.submit([c.finish()]); done = dev.queue.onSubmittedWorkDone()
    } finally { var bad = dev.popErrorScope() } await done; return (await bad)?.message } }
