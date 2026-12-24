// Sound in the browser. The engine plays the short effects itself. Music, voices and ambience are played here, away from the engine, so they never
// stutter while an area loads. The reverb of the World bus and the limiter at the end are the ones of the Mac version: the reverb was recorded from
// that engine (hall.wav, see .tools/webkit_tools/sound_probe.gd), the limiter follows its formula.
const PART = `registerProcessor('part', class extends AudioWorkletProcessor {      // one part of the music: starts at an exact moment and follows its list of volume changes
  constructor() { super(); this.g = 1; this.b = []; this.up = 0; this.port.onmessage = e => { const m = e.data; if (m.d) Object.assign(this, m, { n: m.d.length / 2 }); else if (m.over) this.over = true; else { this.b.push(m); this.b.sort((x, y) => x.at - y.at) } } }
  now(t) { while (this.b.length && t >= this.b[0].at) { const c = this.b[0]; c.was ??= this.g; const k = Math.min(1, (t - c.at) / c.len); this.g = c.was + (c.to - c.was) * k; if (k < 1 && !(this.b[1] && t >= this.b[1].at)) break; this.b.shift(); if (c.stop && k >= 1) this.over = true } return this.g }
  process(_, [o]) { if (this.over) { this.port.postMessage(0); return false } if (!this.d) return true; const a = this.now(currentFrame), z = this.now(currentFrame + 128), { d, k, n } = this, l = o[0], r = o[1]; let p = currentFrame - this.from; if (p >= n) { this.over = true; return true }
    if (p + l.length <= 0) return true; if (!this.up && p > 256) this.late = true; for (let i = 0; i < l.length; i++, p++) if (p >= 0 && p < n) { const g = (a + (z - a) * i / l.length) * k * (this.late && this.up < 2000 ? this.up / 2000 : 1); this.up++; l[i] = d[2 * p] * g; r[i] = d[2 * p + 1] * g } return true } })`;
const lin = db => 10 ** (db / 20);
export function limiter(ctx) {      // AudioEffectLimiter, threshold -4 dB, ceiling -0.5 dB
  const n = 32769, R = 8, c = new Float32Array(n), make = lin(3.5), knee = lin(-2), m = 1.5 / 26.5; for (let i = 0; i < n; i++) { const x = (i / (n - 1) * 2 - 1) * R, a = Math.abs(x) * make; c[i] = Math.sign(x) * Math.min(lin(-0.5), a > knee ? knee + lin((20 * Math.log10(a) + 0.5) * m) : a) }
  const g = new GainNode(ctx, { gain: 1 / R }), w = new WaveShaperNode(ctx, { curve: c, oversample: 'none' }); g.connect(w); return { in: g, out: w };
}
export async function reverb(ctx, wav) {      // the echo alone. The direct sound goes past it.
  const b = await ctx.decodeAudioData(wav.slice(0)), v = new ConvolverNode(ctx, { disableNormalization: true, buffer: b }), g = new GainNode(ctx, { gain: 0.028749192 * 44100 / ctx.sampleRate }); v.connect(g); return { in: v, out: g };
}
export class Sound {
  constructor(load, log = () => { }) {      // load(kind, name) -> ArrayBuffer of an .ogg file
    this.load = load; this.log = log; this.ready = new Map(); this.parts = new Map(); this.level = { Music: 0.8, Voice: 1, Ambience: 0.7 }; this.air = ''; this.said = 0; const me = this, AC = window.AudioContext, con = AudioNode.prototype.connect;
    if (AC) window.AudioContext = class extends AC { constructor(o) { if (me.early) { const c = me.early; me.early = null; return c } super(o); if (!me.ctx) me.open(this) } };
    for (const k of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(k, () => { const c = this.ctx; if (c && c.state !== 'running' && !document.hidden) c.resume().catch(() => { }) }, { capture: true, passive: true });      // after a call or a locked screen, sound may only come back with a touch
    AudioNode.prototype.connect = function (d, ...a) { return con.call(this, me.end && d === me.ctx.destination && this !== me.end.last ? me.end.in : d, ...a) };
  }
  unlock() { if (this.ctx || !window.AudioContext) return; const c = new window.AudioContext(); this.early = c; c.resume().catch(() => { }) }      // Safari allows sound only if it is opened during the click itself. The engine asks for it a moment later and gets this one
  open(ctx) {
    this.ctx = ctx; const l = limiter(ctx), last = new GainNode(ctx, { gain: this.mute ? 0 : 1 }); l.out.connect(last); last.connect(ctx.destination); this.end = { in: l.in, last, out: l.out };
    this.bus = {}; for (const k in this.level) { this.bus[k] = new GainNode(ctx, { gain: this.level[k] }); this.bus[k].connect(l.in) } this.dip = new GainNode(ctx); this.bus.Music.disconnect(); this.bus.Music.connect(this.dip); this.dip.connect(l.in);
    this.work = ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([PART], { type: 'text/javascript' }))); for (const f of this.todo || []) f(); this.todo = [];
  }
  later(f) { if (this.ctx) f(); else (this.todo ||= []).push(f) }
  async hall(buses, wav) { const w = buses?.[3]; if (!w || !this.ctx) return; const r = await reverb(this.ctx, wav); w.input.connect(r.in); r.out.connect(w.output) }      // bus 3 is World
  volume(bus, v) { v = v <= 0.01 ? 0 : Math.min(v, 1.5); this.level[bus] = v; if (this.bus?.[bus]) this.bus[bus].gain.value = v }
  duck(db, hold, back) {      // the music steps back under a heavy moment. A smaller moment does not lift it while a bigger one still lasts
    if (!this.dip) return; const g = this.dip.gain, t = this.ctx.currentTime, to = lin(db); if (t < (this.dipEnd || 0) && to > this.dipTo) return; this.dipTo = to; this.dipEnd = t + hold;
    const v = g.value; g.cancelScheduledValues(t); g.setValueAtTime(v, t); g.linearRampToValueAtTime(to, t + 0.03); g.setValueAtTime(to, t + 0.03 + hold); g.linearRampToValueAtTime(1, t + 0.03 + hold + back);
  }
  tune_load(n) {      // a part of the music, decoded shortly before it plays and kept as 16-bit numbers, half the memory of the browser's own form. After playing it is gone
    if (!this.ctx) return null; if (this.ready.has(n)) return this.ready.get(n);
    const p = (async () => { const b = await this.ctx.decodeAudioData(await this.load('music', n)), a = b.getChannelData(0), c = b.getChannelData(b.numberOfChannels > 1 ? 1 : 0); let top = 1e-3; for (let i = 0; i < a.length; i++) top = Math.max(top, Math.abs(a[i]), Math.abs(c[i]));
      const d = new Int16Array(a.length * 2), k = 32767 / top; for (let i = 0; i < a.length; i++) { d[2 * i] = Math.round(a[i] * k); d[2 * i + 1] = Math.round(c[i] * k) } return { d, k: 1 / k } })();
    this.ready.set(n, p); if (this.ready.size > 8) this.ready.delete(this.ready.keys().next().value); p.catch(e => { this.log('music', n, e.message); this.ready.delete(n) }); return p;
  }
  tune_clock() { return this.ctx ? this.ctx.currentTime : 0 }
  tune_play(id, n, from, gain) {      // src/core/score.gd decides, this only plays: part n begins at the moment "from" of the sound clock. If it arrives late, it joins in where it should be by now
    const q = this.tune_load(n); if (!q) return; const x = { wait: [{ at: 0, to: gain, len: 1 }] }, r = this.ctx.sampleRate; this.parts.set(id, x);
    q.then(async m => { this.ready.delete(n); await this.work; if (x.over) return; const node = x.node = new AudioWorkletNode(this.ctx, 'part', { numberOfInputs: 0, outputChannelCount: [2] }); node.connect(this.bus.Music); node.port.onmessage = () => { node.disconnect(); this.parts.delete(id) };
      for (const w of x.wait) node.port.postMessage(w); node.port.postMessage({ d: m.d, k: m.k, from: Math.round(from * r) }, [m.d.buffer]) }).catch(() => this.parts.delete(id));
  }
  tune_to(id, at, gain, secs, stop) { const x = this.parts.get(id), r = this.ctx?.sampleRate; if (!x) return; const m = { at: Math.round(at * r), to: gain, len: Math.max(1, Math.round(secs * r)), stop }; if (x.node) x.node.port.postMessage(m); else { x.wait.push(m); if (stop && this.ctx.currentTime > at + secs) x.over = true } }
  fade(g, from, to, s) { const t = this.ctx.currentTime; g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(from ?? Math.max(g.gain.value, 1e-4), t); g.gain.exponentialRampToValueAtTime(to, t + Math.max(s, 0.02)) }
  ambience(n) { this.later(async () => {
    if (n === this.air) return; this.air = n; const o = this.wind; this.wind = null; if (o) { this.fade(o.gain, null, lin(-50), 0.8); o.src.stop(this.ctx.currentTime + 0.85) }
    if (!n) return; const [b] = await Promise.all([this.load('sfx', n).then(x => this.ctx.decodeAudioData(x)), new Promise(r => setTimeout(r, 800))]).catch(e => { this.log('ambience', n, e.message); return [] }); if (!b || this.air !== n) return;
    const src = new AudioBufferSourceNode(this.ctx, { buffer: b, loop: true }), gain = new GainNode(this.ctx, { gain: 0 }); src.connect(gain); gain.connect(this.bus.Ambience); src.start(); this.fade(gain, lin(-50), 1, 1.5); this.wind = { src, gain } }) }
  // A spoken line, ready to start at its first word. The next ones are unpacked before their turn (soon), because on a phone that takes long enough to hear. The last ten are kept.
  word(id) {
    const w = this.words ||= new Map(); if (w.has(id)) { const p = w.get(id); w.delete(id); w.set(id, p); return p }
    const p = this.load('voice', id).then(x => this.ctx.decodeAudioData(x)).then(b => { const a = b.getChannelData(0); let top = 0, i = 0; for (let j = 0; j < a.length; j += 4) top = Math.max(top, Math.abs(a[j])); const low = Math.max(0.006, top * 0.05); while (i < a.length && Math.abs(a[i]) < low) i++; return { b, at: i < a.length ? Math.max(0, i / b.sampleRate - 0.03) : 0 } });
    w.set(id, p); p.catch(() => w.delete(id)); if (w.size > 10) w.delete(w.keys().next().value); return p;
  }
  soon(ids) { if (this.ctx) for (const id of ids) this.word(id).catch(() => { }) }
  heard() { return !this.ctx || this.ctx.state !== 'running' || !!this.on && performance.now() >= this.on }      // has the line that was asked for last begun? The text waits for it, also for the way to wireless headphones
  voice(id) { this.hush(); const k = ++this.said, t = performance.now(); this.on = 0; this.later(async () => { const w = await this.word(id).catch(e => this.log('voice', id, e?.message)); if (k !== this.said) return; this.on = 1; if (!w) return; this.on = performance.now() + 1000 * Math.min(0.35, this.ctx.outputLatency || 0); const s = this.talk = new AudioBufferSourceNode(this.ctx, { buffer: w.b }); s.connect(this.bus.Voice); s.start(0, w.at); (this.took ||= []).push([id, Math.round(performance.now() - t), Math.round(w.at * 1000)]); if (this.took.length > 40) this.took.shift() }) }
  hush() { this.said++; try { this.talk?.stop() } catch { } this.talk = null }
  pause(on) { const c = this.ctx; if (!c) return; if (on) c.suspend(); else c.resume() }
}
