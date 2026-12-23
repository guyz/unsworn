// Six things about the graphics that have to be arranged before the engine starts.
export function prepare() {
  const D = GPUDevice.prototype, E = GPUCommandEncoder.prototype;
  // 1. Safari allows 44 pictures in one drawing step. The engine asks for 48 before it starts its full renderer, and no step of this game uses more than 44.
  const L = Object.getOwnPropertyDescriptor(D, 'limits'); Object.defineProperty(D, 'limits', { configurable: true, get() { const l = L.get.call(this); return new Proxy(l, { get: (t, k) => k === 'maxSampledTexturesPerShaderStage' ? Math.max(48, t[k]) : t[k] }) } });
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
  GPUTexture.prototype.createView = function (d) { if (d && link.real.has(this)) { d = { ...d }; delete d.mipLevelCount } return see.call(this, d) };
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
    return make.call(this, d);
  };
  D.createBindGroup = function (d) { turn.clear(); return group.call(this, d) };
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
    class Text { constructor(dev, d) { this.dev = dev; this.d = window.COLD ? { label: d.label, get code() { return window.COLD(d.code) } } : d; this.label = d.label || '' } get real() { return text.call(this.dev, this.d) } getCompilationInfo() { return this.real.getCompilationInfo() } }
    D.createShaderModule = function (d) { return new Text(this, d) };
    const whole = d => { const m = new Map(), f = s => { if (!(s?.module instanceof Text)) return s; if (!m.has(s.module)) m.set(s.module, s.module.real); return { ...s, module: m.get(s.module) } }; return { ...d, ...(d.vertex && { vertex: f(d.vertex) }), ...(d.fragment && { fragment: f(d.fragment) }), ...(d.compute && { compute: f(d.compute) }) } };
    // It happens that Safari never answers a request. After 40 seconds the page asks again, up to four times. "lost" counts them.
    // The texts of finished shaders stay in memory until Safari tidies up, 700 MB of them. It does so when a script has asked for much memory since the last time.
    // So every few shaders the page hands a large block from one owner to the next, which counts as asking for it again. Nothing was ever written into it, so it takes
    // no memory. New blocks do: they are filled with zeros when their place was used before, and that took 700 MB for a moment, more than a phone gives.
    let since = 0, big = null; try { big = new ArrayBuffer(1 << 27) } catch (e) { } const tidy = link.tidy = now => { if (now || ++since >= (link.small ? 12 : 40)) { since = 0; try { if (big?.transfer) for (let i = 0; i < 6; i++) big = big.transfer(); else for (let i = 0; i < 4; i++) new ArrayBuffer(1 << 27, { maxByteLength: 1 << 27 }) } catch (e) { } } };
    link.lost = 0; const run = job => { on++; let over = false; const free = () => { if (over) return false; over = true; clearTimeout(t); on--; return true };
      const t = setTimeout(() => { if (!free()) return; link.lost++; if (job.done) return next(); if ((job.n = (job.n || 0) + 1) < 4) line.unshift(job); else { job.done = true; link.open--; job.no(new Error('no answer')) } next() }, 40000);
      const end = f => x => { if (!job.done) { job.done = true; link.open--; link.last = performance.now(); f(x); tidy() } if (free()) next() }; let p; try { p = job.go() } catch (e) { p = Promise.reject(e) } p.then(end(job.ok), end(job.no)) };
    const next = () => { while (on < 3 && line.length) run(line.shift()) };
    // When Safari's graphics process gives no answer to anything for 45 seconds, it is stuck for good. Then app.js starts the page again.
    { const R = GPUAdapter.prototype.requestDevice; let asked = 0; GPUAdapter.prototype.requestDevice = function (d) { const p = R.call(this, d); if (d?.requiredFeatures) p.then(v => link.queue = v.queue) && p.then(v => setInterval(() => { const now = performance.now();
        if (!asked) { if (link.open > 0 || link.ask) { asked = now; v.queue.onSubmittedWorkDone().then(() => { link.took?.('probe', performance.now() - asked, 0, link.open); asked = 0 }, () => { asked = 0 }) } } else if (now - asked > 45000 && !document.hidden) { const a = asked; setTimeout(() => { if (asked === a) { asked = now + 1e9; link.dead?.() } }, 3000) } }, 5000), () => 0); return p } }
    // Every worker has a translation queue of its own in Safari, and the system remembers what it has translated. So a few workers make each new shader
    // first, side by side, and throw it away. When the page makes the same one after that, it is ready at once. Without workers it only takes longer.
    const team = [], jobs = [], early = [], made = new Map(), sent = new Map(), plan = new WeakMap(), parts = new WeakMap(), prime = new WeakMap(); let ticket = 0;
    { const f = D.createBindGroupLayout; D.createBindGroupLayout = function (d) { const r = f.call(this, d); plan.set(r, JSON.stringify([...d.entries])); return r } }
    { const f = D.createPipelineLayout; D.createPipelineLayout = function (d) { const r = f.call(this, d), l = [...d.bindGroupLayouts].map(x => x ? plan.get(x) : null); if (!l.includes(undefined)) plan.set(r, JSON.stringify(l)); parts.set(r, [...d.bindGroupLayouts]); return r } }
    const helper = `${primer}
let dev, prime; const lay = new Map(), group = new Map();
      const G = t => { if (!t) return null; let g = group.get(t); if (!g) group.set(t, g = dev.createBindGroupLayout({ entries: JSON.parse(t) })); return g };
      const L = t => { let l = lay.get(t); if (!l) lay.set(t, l = dev.createPipelineLayout({ bindGroupLayouts: JSON.parse(t).map(G) })); return l };
      onmessage = async e => { const [id, k, d, l, code] = e.data; if (id < 0) { dev?.destroy(); return close() }
        if (!id) { try { const a = await navigator.gpu.requestAdapter(k); dev = await a.requestDevice(d); prime = primer(dev); postMessage(0) } catch (x) { postMessage(-1) } return }
        try { const m = code.map(c => dev.createShaderModule({ code: c })); d.layout = L(l); for (const s of ['vertex', 'fragment', 'compute']) if (d[s]) d[s].module = m[d[s].module]; const p = await dev[k](d); if (d.vertex) await prime(p, d, l ? JSON.parse(l).map(t => t && [t, G(t)]) : []) } catch (x) { }
        postMessage(id) }`;
    // "early": drawing steps that an area is known to need (pipes.json, written by pipes.py from test runs). The team makes them while the area is still being
    // downloaded. "made": the steps known so far, by their description: 1 in work, 2 finished, or the list of those who wait for it.
    // A helper keeps everything it ever translated in memory. So after 40 shaders (20 on a phone) a new one takes its place, and without work it goes home until it is needed.
    // "ok" says whether a helper has ever worked, "it" is its worker, "n" counts what it was given.
    const wants = w => early.length && team.indexOf(w) < (early[0].far ? Math.min(1, link.free()) : link.free());
    const rest = w => { clearTimeout(w.idle); w.idle = 0; const it = w.it; if (it) { it.onmessage = it.onerror = null; it.postMessage([-1]); setTimeout(() => it.terminate(), 2000) } w.it = null; w.ready = false; w.busy = w.n = 0; for (const [id, [x, go]] of sent) if (x === w) { sent.delete(id); go() } };
    const hand = () => { for (const w of team) { if (!w.ready) { if (w.ok && !w.it && (jobs.length || wants(w))) w.begin(); continue }
        while (w.ready && w.busy < 2 && (jobs.length || wants(w) && (w.busy < 1 || link.free() > 2))) { if (w.n >= (link.small ? 20 : 40)) { if (!w.busy) { rest(w); w.begin() } break }
          const j = (link.free() < 2 ? jobs.pop() : jobs.shift()) || early.shift();      // during play the newest wish comes first: it is what the player looks at
          if (!j.go && made.has(j.key)) continue; w.busy++; w.n++; if (!made.has(j.key)) made.set(j.key, []);
          const go = () => { const l = made.get(j.key); made.set(j.key, 2); j.go?.(); if (Array.isArray(l)) for (const f of l) f() }; sent.set(j.id, [w, go]); setTimeout(() => { if (sent.has(j.id)) { link.lost++; rest(w); hand() } }, 40000);
          try { w.it.postMessage(j.say()) } catch (e) { sent.delete(j.id); w.busy--; go() } }
        if (w.busy || jobs.length || wants(w)) { clearTimeout(w.idle); w.idle = 0 } else if (w.n) w.idle ||= setTimeout(() => { w.idle = 0; if (!w.busy) rest(w) }, 3000) }
      if (!team.some(w => w.ok)) while (jobs.length) jobs.shift().go() };
    let pages = null;      // the lists as JSON. They are only read when an area begins, because they take 20 MB when they are open
    link.early = area => { early.length = 0; if (!pages) return; const book = JSON.parse(new TextDecoder().decode(pages)), word = x => x < 0 ? book.words[-1 - x] : x;      // a number of the table of texts, or a short text itself
      const own = area.split('#')[0], all = (b, a) => b?.[a] || b?.[a.split('#')[0]] || [], took = new Set();
      // first what this kind of device asked for in this area, then the rest of the area, then the areas next to it, which one helper prepares during play
      const want = [area, ...(book.near?.[own] || [])].flatMap((a, n) => [...all(link.small ? book.phone : book.pc, a), ...(n ? [] : all(book.areas, a))].map(i => [i, n > 0]));
      for (const [i, far] of want) { if (took.has(i)) continue; took.add(i); const [k, cn, ln, cl] = book.steps[i], c = book.words[cn], l = book.words[ln], code = cl.map(word), key = `["${k}",${c},${JSON.stringify(l)},${JSON.stringify(code)}]`;
        if (!made.has(key)) { const id = ++ticket; early.push({ id, key, far, say: () => [id, k, JSON.parse(c), l, code.map(x => typeof x === 'string' ? x : link.text(x)).map(window.COLD || (t => t))] }) } } hand() };
    link.book = b => { pages = b };
    const hire = d => { if (team.length) return; const n = Math.max(1, Math.min(link.crew || 4, navigator.hardwareConcurrency || 4)), want = { requiredFeatures: [...(d?.requiredFeatures || [])], requiredLimits: { ...(d?.requiredLimits || {}) } };
      try { const u = URL.createObjectURL(new Blob([helper], { type: 'text/javascript' })); for (let i = 0; i < n; i++) { const w = { busy: 0, n: 0, ready: false, begin() { const it = w.it = new Worker(u);
          it.onerror = () => { if (w.it === it) { w.ok = false; rest(w); hand() } };
          it.onmessage = e => { if (w.it !== it) return; const id = e.data; if (id === 0) w.ready = w.ok = true; else if (id < 0) { w.ok = false; rest(w) } else { const s = sent.get(id); sent.delete(id); w.busy--; link.last = performance.now(); s?.[1]() } hand() };
          it.postMessage([0, {}, want]) } }; team.push(w); w.begin() } } catch (e) { } };
    { const R = GPUAdapter.prototype.requestDevice; GPUAdapter.prototype.requestDevice = function (d) { const p = R.call(this, d); if (d?.requiredFeatures) p.then(() => hire(d), () => 0); return p } }
    // Now and then the engine wants a drawing step for objects at once and does not wait for it. Then it gets a stand-in, and what is drawn with it is left out
    // until a helper is done with the shader: an effect appears a moment later the first time, instead of the whole game standing still.
    const last = [], idle = /cpipe-prewarm:(Sdfgi|VoxelGi|GiShader|Gtao|ScreenSpaceContact)/; setInterval(() => { if (last.length && !link.open && !early.length && link.free() < 2) last.shift()() }, 700);
    const stand = new WeakSet(), E = GPURenderPassEncoder.prototype, set = E.setPipeline; let skip = false;
    E.setPipeline = function (p) { if (stand.has(p)) { skip = !p.real; if (!skip) set.call(this, p.real) } else { skip = false; set.call(this, p) } };
    for (const k of ['draw', 'drawIndexed', 'drawIndirect', 'drawIndexedIndirect']) { const f = E[k]; E[k] = function (...a) { if (!skip) f.apply(this, a) } }
    for (const k of ['createRenderPipeline', 'createComputePipeline']) {
      const now = D[k], later = D[k + 'Async']; D[k] = function (d) { if (!team.some(w => w.ok) || !/SceneForward/.test(d.label) || !d.fragment?.targets?.length) return now.call(this, whole(d));
        const p = { real: null }; stand.add(p); this[k + 'Async'](d).then(r => { p.real = r }, () => { p.real = now.call(this, whole(d)) }); return p };
      // The engine also asks for steps in case the game needs them one day. Five kinds belong to effects this game does not have (indirect light and the like).
      // They wait until nothing else is left to do.
      D[k + 'Async'] = function (d) { return link.note || !idle.test(d.label) ? ask.call(this, d) : new Promise((ok, no) => last.push(() => ask.call(this, d).then(ok, no))) };
      const ask = function (d) { if (!link.open++) link.since = performance.now(); link.last ||= performance.now(); const sn = ++link.asked; link.todo.add(sn);
        const all = new Promise((ok, no) => { const go = () => { line.push({ go: async () => { const t0 = performance.now(), p = await later.call(this, whole(d)), t1 = performance.now(); if (d.vertex && l) { let f = prime.get(this); if (!f) prime.set(this, f = primer(this)); const g = parts.get(d.layout), bad = await f(p, d, JSON.parse(l).map((t, i) => t && [t, g[i]])).catch(e => e.message); if (bad) link.bad?.(d.label, bad) } link.took?.(d.label, t1 - t0, performance.now() - t1, link.open); return p }, ok, no }); next() }, l = plan.get(d.layout), id = ++ticket; if (!l || ![d.vertex, d.fragment, d.compute].every(s => !s || s.module instanceof Text)) return go();
          const texts = [], at = new Map(), f = s => { if (!s) return s; if (!at.has(s.module)) { at.set(s.module, texts.length); texts.push(s.module.d) } return { ...s, module: at.get(s.module) } }, c = { ...d }; delete c.layout; delete c.label; for (const x of ['vertex', 'fragment', 'compute']) if (d[x]) c[x] = f(d[x]);
          const key = JSON.stringify([k + 'Async', c, l, texts.map(x => x.id ?? x.code)]); link.note?.(key, idle.test(d.label)); const m = made.get(key); if (m === 2) return go(); if (m) return m.push(go);
          if (team.some(w => w.ok)) { const j = { id, key, go, say: () => [id, k + 'Async', c, l, texts.map(x => x.code)] }; jobs.push(j); hand() } else go() }); const off = () => link.todo.delete(sn); all.then(off, off); return all };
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
