// Canvas fight renderer: procedural anime fighters + heavy FX, driven by sim events.
import { PALETTE, type Ev, type Fighter } from './sim'

type Pose = 'idle' | 'dash' | 'strike' | 'strike2' | 'hurt' | 'guard' | 'charge' | 'down' | 'victory'
type FS = {
  x: number; y: number; facing: 1 | -1; pose: Pose; poseT: number
  hp: number; hpShown: number; hpTrail: number; meter: number; max: number
  aura: number; awakened: boolean; hurt: number; ghosts: { x: number; y: number; pose: Pose; a: number; facing: 1 | -1 }[]
  hidden: boolean
}
type P = { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string; kind: 'spark' | 'ember' | 'shard' | 'smoke' }
type Ring = { x: number; y: number; r: number; vr: number; life: number; max: number; color: string; width: number }
type Slash = { x: number; y: number; ang: number; len: number; life: number; max: number; color: string; width: number; curve: number }
type Txt = { x: number; y: number; text: string; life: number; max: number; color: string; size: number; vy: number; stroke?: string }
type Beam = { x0: number; x1: number; y: number; life: number; max: number; color: string; glow: string; width: number }

const W = 1600, H = 900, GROUND = 700
const ease = (k: number) => 1 - Math.pow(1 - k, 3)
const lerp = (a: number, b: number, k: number) => a + (b - a) * k

export class Arena {
  private ctx: CanvasRenderingContext2D
  private raf = 0
  private last = 0
  private time = 0
  timeScale = 1
  speed = 1
  private hitstop = 0
  private invert = 0
  private flash = 0
  private radial = 0
  private dim = 0
  private tint: string | null = null
  private shake = 0
  cam = { x: W / 2, y: 520, zoom: 1, tx: W / 2, ty: 520, tz: 1, follow: true }
  f: [FS, FS]
  data: [Fighter, Fighter]
  private parts: P[] = []
  private rings: Ring[] = []
  private slashes: Slash[] = []
  private texts: Txt[] = []
  private beams: Beam[] = []
  private waiters: { left: number; resolve: () => void; tick?: (k: number) => void; total: number }[] = []
  private cutin: { who: 0 | 1; move: string; t: number; dur: number } | null = null
  private banner: { text: string; sub?: string; t: number; dur: number; color: string } | null = null
  private combo: { n: number; who: 0 | 1; t: number } | null = null
  private pillars: { who: 0 | 1; t: number; dur: number }[] = []
  private rays = 0
  private mountains: number[][]
  private stars: number[][]
  private rocks: { x: number; y: number; s: number; p: number }[]

  private canvas: HTMLCanvasElement
  constructor(canvas: HTMLCanvasElement, data: [Fighter, Fighter]) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')!
    this.data = data
    this.f = [this.mkFs(data[0], 560, 1), this.mkFs(data[1], 1040, -1)]
    let s = 7
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
    this.mountains = [0, 1, 2].map((layer) => Array.from({ length: 24 }, (_, i) => [i * 110 - 400, 420 + layer * 60 - rnd() * (180 - layer * 40)]).flat())
    this.stars = Array.from({ length: 140 }, () => [rnd() * W * 1.6 - W * 0.3, rnd() * 420, rnd() * 1.8 + 0.3, rnd() * 6])
    this.rocks = Array.from({ length: 7 }, () => ({ x: rnd() * W, y: 200 + rnd() * 280, s: 10 + rnd() * 28, p: rnd() * 6 }))
    this.resize()
    this.last = performance.now()
    this.raf = requestAnimationFrame(this.loop)
  }

  private mkFs(d: Fighter, x: number, facing: 1 | -1): FS {
    return { x, y: GROUND, facing, pose: 'idle', poseT: 0, hp: d.hp, hpShown: d.hp, hpTrail: d.hp, meter: 0, max: d.hp, aura: 0.25, awakened: false, hurt: 0, ghosts: [], hidden: false }
  }

  setFighters(data: [Fighter, Fighter]) {
    this.data = data
    this.f = [this.mkFs(data[0], 560, 1), this.mkFs(data[1], 1040, -1)]
    this.parts = []; this.texts = []; this.rings = []; this.slashes = []; this.beams = []
    this.cutin = null; this.banner = null; this.combo = null; this.rays = 0; this.dim = 0; this.tint = null
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const r = this.canvas.getBoundingClientRect()
    this.canvas.width = Math.round(r.width * dpr)
    this.canvas.height = Math.round(r.width * (H / W) * dpr)
  }

  destroy() { cancelAnimationFrame(this.raf); this.waiters.forEach((w) => w.resolve()); this.waiters = [] }

  // ---------- timing ----------
  wait(ms: number) { return new Promise<void>((resolve) => this.waiters.push({ left: ms, total: ms, resolve })) }
  tween(ms: number, tick: (k: number) => void) {
    return new Promise<void>((resolve) => this.waiters.push({ left: ms, total: ms, resolve, tick }))
  }

  private loop = (now: number) => {
    const real = Math.min(250, now - this.last)
    this.last = now
    let dt = real
    if (this.hitstop > 0) { this.hitstop -= real; dt = 0 }
    dt *= this.timeScale * this.speed
    this.update(dt, real)
    this.draw()
    this.raf = requestAnimationFrame(this.loop)
  }

  private update(dt: number, real: number) {
    this.time += dt
    for (const w of [...this.waiters]) {
      w.left -= dt
      w.tick?.(Math.min(1, 1 - Math.max(0, w.left) / w.total))
      if (w.left <= 0) { this.waiters.splice(this.waiters.indexOf(w), 1); w.resolve() }
    }
    const s = dt / 16.67
    this.invert = Math.max(0, this.invert - real)
    this.flash = Math.max(0, this.flash - real / 260)
    this.radial = Math.max(0, this.radial - real / 500)
    this.shake *= Math.pow(0.86, real / 16.67)
    for (const f of this.f) {
      f.poseT += dt
      f.hurt = Math.max(0, f.hurt - real / 300)
      f.hpShown = lerp(f.hpShown, f.hp, 0.25)
      f.hpTrail = f.hpTrail > f.hp ? Math.max(f.hp, f.hpTrail - real * 0.25) : f.hp
      f.ghosts.forEach((g) => (g.a -= real / 260))
      f.ghosts = f.ghosts.filter((g) => g.a > 0)
    }
    for (const p of this.parts) {
      p.x += p.vx * s; p.y += p.vy * s; p.life -= dt
      if (p.kind === 'spark' || p.kind === 'shard') { p.vy += 0.35 * s; p.vx *= 0.97 }
      if (p.kind === 'ember') { p.vy -= 0.03 * s; p.vx += Math.sin(this.time / 300 + p.y) * 0.02 }
      if (p.kind === 'smoke') { p.vx *= 0.95; p.vy *= 0.95; p.size += 0.6 * s }
    }
    this.parts = this.parts.filter((p) => p.life > 0)
    this.rings.forEach((r) => { r.r += r.vr * s; r.vr *= 0.93; r.life -= dt })
    this.rings = this.rings.filter((r) => r.life > 0)
    this.slashes.forEach((x) => (x.life -= dt)); this.slashes = this.slashes.filter((x) => x.life > 0)
    this.beams.forEach((x) => (x.life -= dt)); this.beams = this.beams.filter((x) => x.life > 0)
    this.texts.forEach((x) => { x.life -= dt; x.y += x.vy * s; x.vy *= 0.92 }); this.texts = this.texts.filter((x) => x.life > 0)
    if (this.cutin) { this.cutin.t += dt; if (this.cutin.t > this.cutin.dur) this.cutin = null }
    if (this.banner) { this.banner.t += dt; if (this.banner.t > this.banner.dur) this.banner = null }
    if (this.combo) { this.combo.t += dt; if (this.combo.t > 1400) this.combo = null }
    this.pillars.forEach((p) => (p.t += dt)); this.pillars = this.pillars.filter((p) => p.t < p.dur)
    // ambient embers + aura particles
    if (Math.random() < 0.35 * s) this.parts.push({ x: Math.random() * W * 1.4 - W * 0.2, y: H + 10, vx: 0, vy: -0.6 - Math.random(), life: 6000, max: 6000, size: 1 + Math.random() * 2.2, color: '#ff8a4a', kind: 'ember' })
    this.f.forEach((f, i) => {
      if (f.hidden || f.pose === 'down') return
      const pal = PALETTE[this.data[i].element]
      const n = f.aura * 2.2 * s
      for (let k = 0; k < n; k++) if (Math.random() < n / Math.max(1, Math.ceil(n)))
        this.parts.push({ x: f.x + (Math.random() - 0.5) * 90, y: f.y - Math.random() * 200, vx: (Math.random() - 0.5) * 0.6, vy: -1.5 - Math.random() * 2.5 * f.aura, life: 500, max: 500, size: 2 + Math.random() * 4 * f.aura, color: Math.random() < 0.3 ? pal.hot : pal.glow, kind: 'ember' })
    })
    // camera
    if (this.cam.follow) {
      const mid = (this.f[0].x + this.f[1].x) / 2
      const dist = Math.abs(this.f[0].x - this.f[1].x)
      this.cam.tx = mid; this.cam.ty = 540; this.cam.tz = Math.max(0.95, Math.min(1.45, 700 / Math.max(260, dist)))
    }
    const ck = 1 - Math.pow(0.88, real / 16.67)
    this.cam.x = lerp(this.cam.x, this.cam.tx, ck); this.cam.y = lerp(this.cam.y, this.cam.ty, ck); this.cam.zoom = lerp(this.cam.zoom, this.cam.tz, ck)
  }

  // ---------- fx primitives ----------
  sparks(x: number, y: number, n: number, color: string, power = 1) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = (4 + Math.random() * 14) * power
      this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 3, life: 300 + Math.random() * 500, max: 800, size: 1.5 + Math.random() * 3, color: Math.random() < 0.4 ? '#ffffff' : color, kind: 'spark' })
    }
  }
  shards(x: number, _y: number, n: number) {
    for (let i = 0; i < n; i++) this.parts.push({ x, y: GROUND, vx: (Math.random() - 0.5) * 16, vy: -6 - Math.random() * 14, life: 900, max: 900, size: 4 + Math.random() * 8, color: '#3a3446', kind: 'shard' })
    for (let i = 0; i < n; i++) this.parts.push({ x: x + (Math.random() - 0.5) * 120, y: GROUND - 10, vx: (Math.random() - 0.5) * 6, vy: -Math.random() * 2, life: 1400, max: 1400, size: 20 + Math.random() * 30, color: 'rgba(180,170,200,.25)', kind: 'smoke' })
  }
  ring(x: number, y: number, color: string, size = 1) { this.rings.push({ x, y, r: 10, vr: 26 * size, life: 520, max: 520, color, width: 10 * size }) }
  slash(x: number, y: number, color: string, ang = Math.random() * Math.PI, len = 260, width = 16) { this.slashes.push({ x, y, ang, len, life: 260, max: 260, color, width, curve: (Math.random() - 0.5) * 1.2 }) }
  text(x: number, y: number, text: string, color = '#fff', size = 46, life = 900) { this.texts.push({ x: x + (Math.random() - 0.5) * 40, y, text, life, max: life, color, size, vy: -4 }) }
  impact(x: number, y: number, color: string, power = 1) {
    this.hitstop = 60 + power * 70
    this.shake = Math.max(this.shake, 10 + power * 18)
    this.sparks(x, y, Math.round(18 + power * 30), color, 0.7 + power * 0.4)
    this.ring(x, y, color, 0.6 + power * 0.5)
    if (power >= 1) { this.invert = 70 + power * 30; this.radial = 1 }
    this.flash = Math.min(1, 0.25 + power * 0.3)
  }

  // ---------- choreography ----------
  private other(i: 0 | 1) { return this.f[1 - i] }
  private pal(i: 0 | 1) { return PALETTE[this.data[i].element] }
  private setPose(f: FS, p: Pose) { f.pose = p; f.poseT = 0 }
  private ghost(f: FS) { f.ghosts.push({ x: f.x, y: f.y, pose: f.pose, a: 0.7, facing: f.facing }) }
  private async dash(i: 0 | 1, toX: number, ms = 180) {
    const f = this.f[i], from = f.x
    this.setPose(f, 'dash')
    let lastG = 0
    await this.tween(ms, (k) => { f.x = lerp(from, toX, ease(k)); if (k - lastG > 0.18) { this.ghost(f); lastG = k } })
  }
  private face() {
    const [a, b] = this.f
    a.facing = a.x <= b.x ? 1 : -1; b.facing = (-a.facing) as 1 | -1
  }
  private async home(ms = 260) {
    const [a, b] = this.f
    const mid = Math.max(520, Math.min(1080, (a.x + b.x) / 2))
    const ta = mid - 240, tb = mid + 240
    const fa = a.x, fb = b.x
    if (a.pose !== 'down') this.setPose(a, 'idle')
    if (b.pose !== 'down') this.setPose(b, 'idle')
    await this.tween(ms, (k) => { a.x = lerp(fa, ta, ease(k)); b.x = lerp(fb, tb, ease(k)) })
    this.face()
  }
  /** Apply a beat's outcome without playing it (used when trimming repeated beats). */
  applySilently(ev: Ev) {
    if ('hp' in ev) this.applyHp(ev.hp)
    if ('meter' in ev) this.applyMeter(ev.meter)
  }
  private applyHp(hp: [number, number]) { this.f[0].hp = hp[0]; this.f[1].hp = hp[1] }
  private applyMeter(m: [number, number]) { this.f[0].meter = m[0]; this.f[1].meter = m[1] }

  async intro() {
    const [a, b] = this.f
    a.x = -200; b.x = W + 200; a.hidden = false; b.hidden = false
    this.cam.follow = false; this.cam.tx = W / 2; this.cam.tz = 1.0
    this.radial = 1
    await Promise.all([this.dash(0, 560, 380), this.dash(1, 1040, 380)])
    this.setPose(a, 'charge'); this.setPose(b, 'charge'); a.aura = 1; b.aura = 1
    this.shake = 14; this.ring(560, 560, this.pal(0).glow, 1.2); this.ring(1040, 560, this.pal(1).glow, 1.2)
    this.banner = { text: 'READY', t: 0, dur: 500, color: '#fff' }
    await this.wait(500)
    a.aura = 0.35; b.aura = 0.35
    this.banner = { text: 'FIGHT!', t: 0, dur: 600, color: '#ff3d5a' }
    this.flash = 0.8; this.shake = 24
    this.setPose(a, 'idle'); this.setPose(b, 'idle')
    this.cam.follow = true
    await this.wait(350)
  }

  async play(ev: Ev) {
    this.face()
    switch (ev.t) {
      case 'clash': {
        const [a, b] = this.f
        const mid = (a.x + b.x) / 2
        await Promise.all([this.dash(0, mid - 60, 200), this.dash(1, mid + 60, 200)])
        this.setPose(a, 'strike'); this.setPose(b, 'strike')
        this.impact(mid, 560, '#ffffff', 1.4)
        this.slash(mid, 560, this.pal(0).glow, -0.6, 320, 22); this.slash(mid, 560, this.pal(1).glow, 0.6, 320, 22)
        this.text(mid, 440, 'CLASH!', '#ffd23f', 64)
        await this.wait(380)
        const w = ev.winner, l = (1 - w) as 0 | 1
        this.setPose(this.f[l], 'hurt'); this.f[l].hurt = 1
        const push = this.f[l].x + (this.f[l].x > this.f[w].x ? 1 : -1) * 260
        const from = this.f[l].x
        this.impact(this.f[l].x, 560, this.pal(w).glow, 0.7)
        this.text(this.f[l].x, 470, `-${ev.dmg}`, this.pal(w).hot, 44)
        this.applyHp(ev.hp)
        this.shards(this.f[l].x, GROUND, 8)
        await this.tween(260, (k) => (this.f[l].x = lerp(from, push, ease(k))))
        await this.home()
        break
      }
      case 'combo': {
        const A = this.f[ev.a], D = this.other(ev.a), pal = this.pal(ev.a)
        this.text(A.x, 380, ev.move.toUpperCase(), pal.glow, 30, 900)
        await this.dash(ev.a, D.x - A.facing * 120, 170)
        let total = 0
        for (let h = 0; h < ev.hits.length; h++) {
          const last = h === ev.hits.length - 1
          this.setPose(A, h % 2 ? 'strike2' : 'strike')
          this.setPose(D, 'hurt'); D.hurt = 1
          const big = last && ev.crit
          if (big) { this.timeScale = 0.25; this.cam.tz = 1.8 }
          this.slash(D.x, 540 - Math.random() * 80, pal.glow, (h % 2 ? 1 : -1) * (0.5 + Math.random() * 0.6), big ? 420 : 240, big ? 26 : 14)
          this.impact(D.x, 540, pal.glow, big ? 2 : 0.35 + h * 0.05)
          total += ev.hits[h]
          this.text(D.x, 470 - h * 6, `${ev.hits[h]}`, big ? '#ffd23f' : '#fff', big ? 72 : 36, 700)
          this.combo = { n: h + 1, who: ev.a, t: 0 }
          D.x += A.facing * (last ? 40 : 14)
          if (big) { this.text(D.x, 360, 'CRITICAL!', '#ffd23f', 84, 1200); await this.wait(140); this.timeScale = 1 }
          await this.wait(big ? 260 : Math.max(70, 140 - h * 10))
        }
        this.applyHp(ev.hp); this.applyMeter(ev.meter)
        void total
        if (ev.hits.length >= 5) this.text(D.x, 330, `${ev.hits.length} HIT COMBO`, pal.hot, 56, 1100)
        const from = D.x, to = D.x + A.facing * 180
        await this.tween(220, (k) => (D.x = lerp(from, to, ease(k))))
        await this.home()
        break
      }
      case 'dodge': {
        const A = this.f[ev.a], D = this.other(ev.a), pal = this.pal(ev.a)
        await this.dash(ev.a, D.x - A.facing * 110, 170)
        this.setPose(A, 'strike')
        this.ghost(D); this.ghost(D)
        const from = D.x
        D.x = from - A.facing * 0 + (D.x > A.x ? 1 : -1) * 280
        this.setPose(D, 'dash')
        this.slash(from, 540, pal.glow, -0.4, 300, 10)
        this.text(from, 430, 'EVADED', '#7fe9ff', 52)
        this.radial = 0.5
        await this.wait(420)
        await this.home()
        break
      }
      case 'counter': {
        const C = this.f[ev.a], V = this.other(ev.a), cp = this.pal(ev.a)
        const vi = (1 - ev.a) as 0 | 1
        await this.dash(vi, C.x - V.facing * 120, 170)
        this.setPose(V, 'strike'); this.setPose(C, 'guard')
        this.sparks((C.x + V.x) / 2, 520, 30, '#ffffff', 0.8); this.flash = 0.5; this.hitstop = 90
        this.text(C.x, 400, 'PARRY', '#ffffff', 46, 600)
        await this.wait(200)
        this.timeScale = 0.35
        this.setPose(C, 'strike2'); this.setPose(V, 'hurt'); V.hurt = 1
        this.slash(V.x, 540, cp.glow, 0.9, 380, 24)
        this.impact(V.x, 540, cp.glow, 1.5)
        this.text(V.x, 360, 'COUNTER!', cp.hot, 80, 1100)
        this.text(V.x, 470, `-${ev.dmg}`, '#fff', 54)
        this.applyHp(ev.hp); this.applyMeter(ev.meter)
        await this.wait(160); this.timeScale = 1
        const from = V.x, to = V.x - V.facing * 240
        await this.tween(260, (k) => (V.x = lerp(from, to, ease(k))))
        await this.home()
        break
      }
      case 'block': {
        const A = this.f[ev.a], D = this.other(ev.a)
        await this.dash(ev.a, D.x - A.facing * 120, 170)
        this.setPose(A, 'strike'); this.setPose(D, 'guard')
        const dp = this.pal((1 - ev.a) as 0 | 1)
        this.rings.push({ x: D.x - A.facing * 50, y: 540, r: 90, vr: 1, life: 420, max: 420, color: dp.glow, width: 6 })
        this.sparks(D.x - A.facing * 50, 540, 16, dp.glow, 0.6); this.shake = 8; this.hitstop = 50
        this.text(D.x, 420, 'GUARD', dp.glow, 44, 700)
        this.applyHp(ev.hp); this.applyMeter(ev.meter)
        await this.wait(360)
        await this.home()
        break
      }
      case 'special': {
        const A = this.f[ev.a], D = this.other(ev.a), pal = this.pal(ev.a)
        this.setPose(A, 'charge'); A.aura = 1
        this.banner = { text: ev.move.toUpperCase(), t: 0, dur: 1100, color: pal.main }
        for (let k = 0; k < 40; k++) {
          const a = Math.random() * Math.PI * 2
          this.parts.push({ x: A.x + Math.cos(a) * 260, y: 520 + Math.sin(a) * 200, vx: -Math.cos(a) * 9, vy: -Math.sin(a) * 7, life: 420, max: 420, size: 3, color: pal.hot, kind: 'ember' })
        }
        this.shake = 10
        await this.wait(650)
        this.setPose(A, 'strike')
        this.beams.push({ x0: A.x + A.facing * 60, x1: D.x, y: 520, life: 520, max: 520, color: pal.main, glow: pal.glow, width: 70 })
        this.setPose(D, 'hurt'); D.hurt = 1
        this.impact(D.x, 520, pal.glow, 1.6)
        this.shards(D.x, GROUND, 14)
        this.text(D.x, 460, `-${ev.dmg}`, pal.hot, 64)
        this.applyHp(ev.hp); this.applyMeter(ev.meter)
        A.aura = 0.35
        const from = D.x, to = D.x + A.facing * 220
        await this.tween(420, (k) => (D.x = lerp(from, to, ease(k))))
        await this.home()
        break
      }
      case 'ultimate': await this.ultimate(ev.a, ev.move, ev.dmg, ev.evaded, ev.hp, false); this.applyMeter(ev.meter); await this.home(); break
      case 'awaken': {
        const A = this.f[ev.a], pal = this.pal(ev.a)
        this.cam.follow = false; this.cam.tx = A.x; this.cam.ty = 470; this.cam.tz = 1.6
        this.dim = 0.75
        this.setPose(A, 'charge')
        this.pillars.push({ who: ev.a, t: 0, dur: 1800 })
        await this.wait(500)
        A.awakened = true; A.aura = 1.4
        this.impact(A.x, 480, pal.hot, 1.8)
        this.banner = { text: ev.name.toUpperCase(), sub: `${this.data[ev.a].name} awakens`, t: 0, dur: 1500, color: pal.main }
        this.text(A.x, 420, `+${ev.heal}`, '#6dff9e', 60, 1200)
        this.applyHp(ev.hp)
        await this.wait(1300)
        A.aura = 0.7; this.dim = 0
        this.cam.follow = true
        this.setPose(A, 'idle')
        break
      }
      case 'ko': {
        const w = ev.winner, l = (1 - w) as 0 | 1
        if (ev.decision) {
          this.applyHp(ev.hp)
          await this.home()
          this.banner = { text: 'DECISION', sub: `${this.data[w].name} wins on points`, t: 0, dur: 2200, color: '#ffd23f' }
          this.flash = 0.5
          await this.wait(900)
          this.setPose(this.f[w], 'victory'); this.f[w].aura = 1.2
          this.cam.follow = false; this.cam.tx = this.f[w].x; this.cam.ty = 500; this.cam.tz = 1.35; this.rays = 1
          await this.wait(1200)
          break
        }
        // The deciding blow already played; seal it with a held ink frame and the fall.
        const L = this.f[l], Wf = this.f[w], pal = this.pal(w)
        this.applyHp(ev.hp)
        this.cam.follow = false; this.cam.tx = L.x; this.cam.ty = 500; this.cam.tz = 1.6
        this.timeScale = 0.2
        this.slash(L.x, 520, pal.hot, -0.7, 520, 26); this.slash(L.x, 520, pal.glow, 0.7, 520, 20)
        this.setPose(Wf, 'strike2'); this.setPose(L, 'hurt'); L.hurt = 1
        this.invert = 260; this.hitstop = 320; this.radial = 1
        await this.wait(120)
        this.impact(L.x, 520, pal.hot, 2.5)
        this.setPose(L, 'down')
        this.timeScale = 1
        this.banner = { text: 'K.O.', t: 0, dur: 2600, color: '#ff3d5a' }
        this.shake = 40; this.flash = 1; this.invert = 200
        this.shards(L.x, GROUND, 24)
        await this.wait(800)
        this.victory(w)
        await this.wait(1200)
        break
      }
    }
  }

  private async ultimate(i: 0 | 1, move: string, dmg: number, evaded: boolean, hp: [number, number] | null, finisher: boolean) {
    const A = this.f[i], D = this.other(i), pal = this.pal(i)
    this.cutin = { who: i, move, t: 0, dur: 1150 }
    this.dim = 0.6; this.tint = pal.main
    this.setPose(A, 'charge'); A.aura = 1.6
    this.cam.follow = false; this.cam.tx = A.x; this.cam.ty = 470; this.cam.tz = 1.5
    await this.wait(1150)
    this.cam.follow = true
    this.radial = 1
    const target = D.x + A.facing * 160
    this.timeScale = 0.6
    await this.dash(i, target, 160)
    // multi-slash through
    for (let k = 0; k < 5; k++) this.slash(D.x, 520 + (k - 2) * 26, k % 2 ? pal.hot : pal.glow, -0.9 + k * 0.45, 520, 18)
    this.setPose(A, 'strike2')
    if (evaded) {
      this.ghost(D); D.x -= A.facing * 300
      this.text(D.x, 400, 'EVADED!', '#7fe9ff', 90, 1300)
      await this.wait(700)
    } else {
      this.timeScale = 0.12
      this.invert = 160; this.flash = 1; this.hitstop = 260
      this.setPose(D, 'hurt'); D.hurt = 1
      await this.wait(120)
      this.timeScale = 1
      // delayed detonation
      for (let k = 0; k < 4; k++) { this.ring(D.x, 520, k % 2 ? '#ffffff' : pal.glow, 1.4 + k * 0.4) }
      this.impact(D.x, 520, pal.hot, 2.5)
      this.shards(D.x, GROUND, 30)
      if (!finisher) this.text(D.x, 430, `-${dmg}`, pal.hot, 96, 1300)
      if (hp) this.applyHp(hp)
      if (finisher) this.f[(1 - i) as 0 | 1].hp = 0
      const from = D.x, to = D.x + A.facing * 260
      await this.tween(500, (k) => (D.x = lerp(from, to, ease(k))))
    }
    A.aura = 0.5; this.dim = 0; this.tint = null
  }

  victory(w: 0 | 1) {
    const W_ = this.f[w], L = this.other(w)
    this.setPose(W_, 'victory'); W_.aura = 1.2
    this.setPose(L, 'down'); L.hp = 0
    this.cam.follow = false; this.cam.tx = W_.x; this.cam.ty = 500; this.cam.tz = 1.35
    this.rays = 1
  }

  /** Jump straight to a finished result (e.g. after refresh). */
  showResult(w: 0 | 1, hp: [number, number]) {
    this.applyHp(hp)
    this.f.forEach((f) => { f.hpShown = f.hp; f.hpTrail = f.hp })
    this.victory(w)
  }

  showcase() {
    this.cam.follow = true; this.rays = 0
    this.f.forEach((f) => { f.aura = 0.6; f.pose = 'idle' })
  }

  // ---------- drawing ----------
  private draw() {
    const c = this.ctx, cw = this.canvas.width, ch = this.canvas.height
    const k = cw / W
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.clearRect(0, 0, cw, ch)
    c.setTransform(k, 0, 0, k, 0, 0)

    const sx = (Math.random() - 0.5) * this.shake, sy = (Math.random() - 0.5) * this.shake
    this.drawSky()
    c.save()
    c.translate(W / 2 + sx, H / 2 + sy); c.scale(this.cam.zoom, this.cam.zoom); c.translate(-this.cam.x, -this.cam.y)
    this.drawWorldBack()
    for (const p of this.parts) if (p.kind === 'smoke') this.drawPart(p)
    this.pillars.forEach((p) => this.drawPillar(p))
    if (this.rays) this.drawRays()
    this.f.forEach((f, i) => this.drawFighter(f, i as 0 | 1))
    c.globalCompositeOperation = 'lighter'
    for (const p of this.parts) if (p.kind !== 'smoke') this.drawPart(p)
    this.beams.forEach((b) => this.drawBeam(b))
    this.slashes.forEach((s) => this.drawSlash(s))
    this.rings.forEach((r) => this.drawRing(r))
    c.globalCompositeOperation = 'source-over'
    this.texts.forEach((t) => this.drawText(t))
    c.restore()

    if (this.radial > 0) this.drawSpeedLines()
    if (this.dim > 0) { c.fillStyle = `rgba(0,0,0,${this.dim * 0.5})`; c.fillRect(0, 0, W, H) }
    this.drawHud()
    if (this.combo) this.drawCombo()
    if (this.cutin) this.drawCutin()
    if (this.banner) this.drawBanner()
    if (this.flash > 0) { c.fillStyle = `rgba(255,255,255,${this.flash})`; c.fillRect(0, 0, W, H) }
    if (this.invert > 0) {
      // anime impact frame: hard negative + contrast
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.globalCompositeOperation = 'difference'; c.fillStyle = '#fff'; c.fillRect(0, 0, cw, ch)
      c.globalCompositeOperation = 'source-over'
    }
    // vignette
    c.setTransform(k, 0, 0, k, 0, 0)
    const v = c.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.95)
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.65)')
    c.fillStyle = v; c.fillRect(0, 0, W, H)
  }

  private drawSky() {
    const c = this.ctx
    const g = c.createLinearGradient(0, 0, 0, H)
    g.addColorStop(0, '#07051a'); g.addColorStop(0.55, '#2a0f3a'); g.addColorStop(1, '#5a1830')
    c.fillStyle = g; c.fillRect(0, 0, W, H)
    if (this.tint) { c.globalAlpha = 0.35; c.fillStyle = this.tint; c.fillRect(0, 0, W, H); c.globalAlpha = 1 }
    const px = (this.cam.x - W / 2) * 0.05
    for (const [x, sy, s, ph] of this.stars) {
      c.globalAlpha = 0.4 + 0.6 * Math.abs(Math.sin(this.time / 900 + ph))
      c.fillStyle = '#fff'; c.fillRect(x - px, sy, s, s)
    }
    c.globalAlpha = 1
    // giant moon
    const mx = 1180 - px * 2, my = 210
    const mg = c.createRadialGradient(mx, my, 40, mx, my, 260)
    mg.addColorStop(0, 'rgba(255,230,200,.35)'); mg.addColorStop(1, 'rgba(255,230,200,0)')
    c.fillStyle = mg; c.beginPath(); c.arc(mx, my, 260, 0, Math.PI * 2); c.fill()
    c.fillStyle = '#ffe9d0'; c.beginPath(); c.arc(mx, my, 110, 0, Math.PI * 2); c.fill()
    c.fillStyle = 'rgba(200,170,150,.35)'; c.beginPath(); c.arc(mx - 30, my - 20, 22, 0, 7); c.arc(mx + 35, my + 30, 14, 0, 7); c.fill()
    // mountains parallax
    this.mountains.forEach((pts, layer) => {
      const par = 0.15 + layer * 0.15
      c.fillStyle = ['#1a1030', '#140c26', '#0e0a1c'][layer]
      c.beginPath(); c.moveTo(-400, H)
      for (let i = 0; i < pts.length; i += 2) c.lineTo(pts[i] - (this.cam.x - W / 2) * par, pts[i + 1] + 120)
      c.lineTo(W + 600, H); c.fill()
    })
    // floating rocks
    for (const r of this.rocks) {
      const y = r.y + Math.sin(this.time / 1200 + r.p) * 12
      const x = r.x - (this.cam.x - W / 2) * 0.3
      c.fillStyle = '#231a33'
      c.beginPath(); c.moveTo(x - r.s, y); c.lineTo(x, y - r.s * 0.6); c.lineTo(x + r.s, y); c.lineTo(x + r.s * 0.3, y + r.s * 1.2); c.closePath(); c.fill()
    }
  }

  private drawWorldBack() {
    const c = this.ctx
    // arena floor with perspective lines
    const g = c.createLinearGradient(0, GROUND, 0, H + 300)
    g.addColorStop(0, '#2b2238'); g.addColorStop(1, '#09070e')
    c.fillStyle = g; c.fillRect(-1200, GROUND, W + 2400, 600)
    c.strokeStyle = 'rgba(255,61,90,.18)'; c.lineWidth = 2
    for (let i = -14; i <= 14; i++) { c.beginPath(); c.moveTo(W / 2 + i * 40, GROUND); c.lineTo(W / 2 + i * 220, H + 300); c.stroke() }
    for (let j = 1; j < 6; j++) { const y = GROUND + j * j * 9; c.beginPath(); c.moveTo(-1200, y); c.lineTo(W + 1200, y); c.stroke() }
    c.fillStyle = '#ff3d5a'; c.fillRect(-1200, GROUND - 3, W + 2400, 3)
  }

  private drawPart(p: P) {
    const c = this.ctx, a = Math.max(0, p.life / p.max)
    c.globalAlpha = p.kind === 'ember' ? a * 0.9 : a
    c.fillStyle = p.color
    if (p.kind === 'spark') {
      c.strokeStyle = p.color; c.lineWidth = p.size
      c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x - p.vx * 2.5, p.y - p.vy * 2.5); c.stroke()
    } else if (p.kind === 'shard') {
      c.save(); c.translate(p.x, p.y); c.rotate(p.life / 80); c.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6); c.restore()
    } else {
      c.beginPath(); c.arc(p.x, p.y, p.size, 0, Math.PI * 2); c.fill()
    }
    c.globalAlpha = 1
  }

  private drawRing(r: Ring) {
    const c = this.ctx, a = r.life / r.max
    c.globalAlpha = a; c.strokeStyle = r.color; c.lineWidth = r.width * a
    c.beginPath(); c.ellipse(r.x, r.y, r.r, r.r * 0.55, 0, 0, Math.PI * 2); c.stroke(); c.globalAlpha = 1
  }

  private drawSlash(s: Slash) {
    const c = this.ctx, a = s.life / s.max, grow = Math.min(1, (1 - a) * 4)
    c.save(); c.translate(s.x, s.y); c.rotate(s.ang)
    for (const [w, col, al] of [[s.width * 2.5, s.color, 0.35], [s.width, s.color, 0.9], [s.width * 0.35, '#ffffff', 1]] as const) {
      c.globalAlpha = a * al; c.strokeStyle = col; c.lineWidth = w * a; c.lineCap = 'round'
      c.beginPath(); c.moveTo(-s.len / 2 * grow, 0); c.quadraticCurveTo(0, s.curve * 80, s.len / 2 * grow, 0); c.stroke()
    }
    c.restore(); c.globalAlpha = 1
  }

  private drawBeam(b: Beam) {
    const c = this.ctx, a = b.life / b.max, k = Math.min(1, (1 - a) * 5)
    const x1 = lerp(b.x0, b.x1 + (b.x1 > b.x0 ? 200 : -200), k)
    for (const [w, col, al] of [[b.width * 2.2, b.glow, 0.3], [b.width, b.color, 0.9], [b.width * 0.4, '#ffffff', 1]] as const) {
      c.globalAlpha = a * al; c.strokeStyle = col; c.lineWidth = w * (0.7 + 0.3 * Math.sin(this.time / 30)); c.lineCap = 'round'
      c.beginPath(); c.moveTo(b.x0, b.y); c.lineTo(x1, b.y); c.stroke()
    }
    c.globalAlpha = 1
  }

  private drawPillar(p: { who: 0 | 1; t: number; dur: number }) {
    const c = this.ctx, f = this.f[p.who], pal = this.pal(p.who)
    const a = Math.sin((p.t / p.dur) * Math.PI)
    const w = 120 + 60 * Math.sin(this.time / 60)
    const g = c.createLinearGradient(f.x - w, 0, f.x + w, 0)
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, pal.hot); g.addColorStop(1, 'rgba(0,0,0,0)')
    c.globalAlpha = a * 0.85; c.globalCompositeOperation = 'lighter'
    c.fillStyle = g; c.fillRect(f.x - w, -400, w * 2, GROUND + 400)
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1
  }

  private drawRays() {
    const c = this.ctx
    const w = this.f.find((f) => f.pose === 'victory')
    if (!w) return
    c.save(); c.translate(w.x, 470); c.rotate(this.time / 4000)
    c.globalCompositeOperation = 'lighter'
    for (let i = 0; i < 16; i++) {
      c.rotate((Math.PI * 2) / 16)
      c.fillStyle = 'rgba(255,220,150,.08)'
      c.beginPath(); c.moveTo(0, 0); c.lineTo(-60, -1400); c.lineTo(60, -1400); c.fill()
    }
    c.restore(); c.globalCompositeOperation = 'source-over'
  }

  private drawSpeedLines() {
    const c = this.ctx
    c.save(); c.translate(W / 2, H / 2)
    c.strokeStyle = `rgba(255,255,255,${this.radial * 0.55})`
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * Math.PI * 2, r0 = 260 + Math.random() * 200
      c.lineWidth = 1 + Math.random() * 3
      c.beginPath(); c.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); c.lineTo(Math.cos(a) * 1100, Math.sin(a) * 1100); c.stroke()
    }
    c.restore()
  }

  private drawFighter(f: FS, i: 0 | 1) {
    if (f.hidden) return
    const c = this.ctx, d = this.data[i], pal = PALETTE[d.element]
    for (const g of f.ghosts) this.drawBody(g.x, g.y, g.facing, g.pose, 0, d, pal, f.awakened, g.a * 0.6, pal.glow)
    // aura
    if (f.aura > 0 && f.pose !== 'down') {
      c.globalCompositeOperation = 'lighter'
      for (let k = 0; k < 3; k++) {
        const h = 230 + f.aura * 80 + Math.sin(this.time / 90 + k) * 20
        const g = c.createRadialGradient(f.x, f.y - 120, 10, f.x, f.y - 110, h * 0.75)
        g.addColorStop(0, `${pal.glow}55`); g.addColorStop(1, `${pal.main}00`)
        c.fillStyle = g
        c.beginPath(); c.ellipse(f.x, f.y - 120, 70 + f.aura * 40 + k * 10, h * 0.6, 0, 0, Math.PI * 2); c.fill()
      }
      c.globalCompositeOperation = 'source-over'
    }
    // shadow
    c.fillStyle = 'rgba(0,0,0,.45)'; c.beginPath(); c.ellipse(f.x, GROUND + 4, 70, 12, 0, 0, Math.PI * 2); c.fill()
    this.drawBody(f.x, f.y, f.facing, f.pose, f.poseT, d, pal, f.awakened, 1, f.hurt > 0 ? '#ffffff' : null, f.hurt)
  }

  private drawBody(x: number, y: number, facing: number, pose: Pose, t: number, d: Fighter, pal: typeof PALETTE.flame, awakened: boolean, alpha: number, tintColor: string | null, tintAmt = 1) {
    const c = this.ctx
    c.save(); c.globalAlpha = alpha; c.translate(x, y); c.scale(facing, 1)
    const time = this.time
    const bob = pose === 'idle' ? Math.sin(time / 260) * 4 : 0
    let lean = 0, arm = -0.6, arm2 = 0.5, crouch = 0, legA = 0.18, legB = -0.12
    switch (pose) {
      case 'dash': lean = 0.55; arm = 2.2; arm2 = 2.4; legA = 0.9; legB = -0.7; crouch = 20; break
      case 'strike': lean = 0.3; arm = -1.4 + Math.min(1, t / 90) * 2.6; arm2 = 0.9; legA = 0.6; legB = -0.5; crouch = 18; break
      case 'strike2': lean = 0.2; arm = 1.4 - Math.min(1, t / 90) * 2.8; arm2 = -0.2; legA = 0.5; legB = -0.6; crouch = 12; break
      case 'hurt': lean = -0.45; arm = 2.6; arm2 = 2.2; legA = 0.3; legB = -0.4; crouch = 6; break
      case 'guard': lean = 0.05; arm = -2.2; arm2 = -2.0; crouch = 22; legA = 0.45; legB = -0.45; break
      case 'charge': lean = 0.1; arm = 2.5; arm2 = 2.7; crouch = 30 + Math.sin(time / 40) * 3; legA = 0.55; legB = -0.55; break
      case 'victory': lean = -0.05; arm = -2.9; arm2 = 0.3; break
      case 'down': break
    }
    if (pose === 'down') { c.translate(0, -18); c.rotate(-Math.PI / 2 * 0.95); c.translate(40, 0) }
    const hipY = -110 + crouch + bob
    const ink = '#0c0a12', coat = '#17131f'
    // legs
    c.strokeStyle = ink; c.lineCap = 'round'; c.lineWidth = 20
    for (const a of [legA, legB]) { c.beginPath(); c.moveTo(0, hipY); c.lineTo(Math.sin(a) * 60, hipY + 55); c.lineTo(Math.sin(a) * 70 + (a > 0 ? 10 : -4), 0); c.stroke() }
    c.save(); c.translate(0, hipY); c.rotate(lean)
    // back arm
    c.strokeStyle = '#100d17'; c.lineWidth = 15
    c.beginPath(); c.moveTo(-6, -95); c.lineTo(Math.sin(arm2) * 58 - 6, -95 + Math.cos(arm2) * 58); c.stroke()
    // coat with flowing tail
    const wave = Math.sin(time / 120) * 10
    c.fillStyle = coat; c.strokeStyle = pal.main; c.lineWidth = 3
    c.beginPath(); c.moveTo(-26, -112); c.lineTo(26, -112); c.lineTo(34, 8)
    c.quadraticCurveTo(-10, 30 + wave, -70 - wave * 2, 50 + wave); c.lineTo(-34, 4); c.closePath(); c.fill(); c.stroke()
    c.strokeStyle = pal.glow; c.lineWidth = 2; c.globalAlpha = alpha * 0.7
    c.beginPath(); c.moveTo(0, -110); c.lineTo(4, 0); c.stroke(); c.globalAlpha = alpha
    // scarf
    if (d.scarf) {
      c.fillStyle = pal.main
      c.beginPath(); c.moveTo(-14, -118); c.quadraticCurveTo(-60, -130 + wave, -120 - wave * 3, -108 + wave * 1.5); c.quadraticCurveTo(-60, -110, -10, -104); c.fill()
    }
    // head
    c.fillStyle = '#f1dcc8'; c.beginPath(); c.arc(4, -138, 22, 0, Math.PI * 2); c.fill()
    // hair (spiky, glows when awakened)
    c.fillStyle = awakened ? pal.glow : ink
    const spikes = [[-24, -140, -44, -170], [-14, -156, -26, -196], [0, -160, 4, -204], [14, -156, 32, -192], [22, -144, 44, -160]].slice(0, 3 + d.hair)
    c.beginPath(); c.moveTo(-24, -132)
    for (const [bx, by, tx, ty] of spikes) { c.lineTo(tx, ty + (pose === 'dash' ? 10 : 0)); c.lineTo(bx + 6, by) }
    c.lineTo(26, -130); c.quadraticCurveTo(4, -168, -24, -132); c.fill()
    // eye glint
    c.strokeStyle = awakened ? '#fff' : pal.glow; c.lineWidth = 4
    c.beginPath(); c.moveTo(12, -140); c.lineTo(22, -141); c.stroke()
    // front arm + weapon
    c.save(); c.translate(8, -96); c.rotate(arm)
    c.strokeStyle = coat; c.lineWidth = 16; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, 56); c.stroke()
    c.fillStyle = '#f1dcc8'; c.beginPath(); c.arc(0, 60, 8, 0, 7); c.fill()
    if (d.blade !== 'fist') {
      const len = d.blade === 'spear' ? 210 : 160
      c.translate(0, 62); c.rotate(-Math.PI / 2 + 0.25)
      c.globalCompositeOperation = 'lighter'
      c.strokeStyle = pal.glow; c.lineWidth = 12; c.globalAlpha = alpha * 0.5
      c.beginPath(); c.moveTo(0, 0); c.lineTo(len, 0); c.stroke()
      c.globalAlpha = alpha; c.globalCompositeOperation = 'source-over'
      c.strokeStyle = '#ffffff'; c.lineWidth = 4; c.beginPath(); c.moveTo(0, 0); c.lineTo(len, 0); c.stroke()
      c.strokeStyle = ink; c.lineWidth = 9; c.beginPath(); c.moveTo(-26, 0); c.lineTo(0, 0); c.stroke()
      if (d.blade === 'spear') { c.fillStyle = pal.hot; c.beginPath(); c.moveTo(len, -10); c.lineTo(len + 34, 0); c.lineTo(len, 10); c.fill() }
    } else {
      c.globalCompositeOperation = 'lighter'
      const g = c.createRadialGradient(0, 62, 2, 0, 62, 40)
      g.addColorStop(0, pal.hot); g.addColorStop(1, `${pal.main}00`)
      c.fillStyle = g; c.beginPath(); c.arc(0, 62, 40, 0, 7); c.fill()
      c.globalCompositeOperation = 'source-over'
    }
    c.restore()
    c.restore()
    if (tintColor && tintAmt > 0) {
      // hit flash: overlay white on the silhouette area
      c.globalCompositeOperation = 'lighter'
      c.globalAlpha = alpha * tintAmt * 0.55
      const hg = c.createRadialGradient(0, -110, 10, 0, -110, 150)
      hg.addColorStop(0, tintColor); hg.addColorStop(1, 'rgba(255,255,255,0)')
      c.fillStyle = hg; c.beginPath(); c.ellipse(0, -110, 90, 150, 0, 0, Math.PI * 2); c.fill()
      c.globalCompositeOperation = 'source-over'
    }
    c.restore()
  }

  private drawText(t: Txt) {
    const c = this.ctx, a = Math.min(1, t.life / (t.max * 0.4))
    const pop = 1 + Math.max(0, 1 - (t.max - t.life) / 120) * 0.6
    c.save(); c.translate(t.x, t.y); c.scale(pop, pop); c.globalAlpha = a
    c.font = `${t.size}px "Bebas Neue", Impact, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'
    c.lineWidth = t.size / 6; c.strokeStyle = '#0b0a10'; c.lineJoin = 'round'
    c.strokeText(t.text, 0, 0); c.fillStyle = t.color; c.fillText(t.text, 0, 0)
    c.restore()
  }

  private drawHud() {
    const c = this.ctx
    this.f.forEach((f, i) => {
      const d = this.data[i], pal = PALETTE[d.element], left = i === 0
      const bw = 620, bx = left ? 40 : W - 40 - bw, by = 36
      c.save()
      c.fillStyle = 'rgba(0,0,0,.55)'
      c.beginPath(); c.moveTo(bx - 8, by - 8); c.lineTo(bx + bw + 8, by - 8); c.lineTo(bx + bw + (left ? -12 : 8), by + 44); c.lineTo(bx + (left ? -8 : 12), by + 44); c.fill()
      const k = Math.max(0, f.hpShown / f.max), kt = Math.max(0, f.hpTrail / f.max)
      const fill = (kk: number, col: string) => { const w = bw * kk; c.fillStyle = col; c.fillRect(left ? bx + bw - w : bx, by, w, 26) }
      fill(1, '#2a1520'); fill(kt, '#ffffff'); fill(k, k < 0.3 ? '#ff3d5a' : pal.main)
      const mw = bw * 0.6 * (f.meter / 100)
      c.fillStyle = '#1a1a26'; c.fillRect(left ? bx + bw * 0.4 : bx, by + 32, bw * 0.6, 8)
      c.fillStyle = f.meter >= 100 ? (Math.floor(this.time / 120) % 2 ? '#fff' : pal.glow) : pal.glow
      c.fillRect(left ? bx + bw - mw : bx, by + 32, mw, 8)
      c.font = '40px "Bebas Neue", Impact, sans-serif'; c.textAlign = left ? 'left' : 'right'; c.textBaseline = 'top'
      c.fillStyle = '#fff'; c.fillText(d.name.toUpperCase(), left ? bx : bx + bw, by + 52)
      c.font = '600 16px Inter, sans-serif'; c.fillStyle = pal.glow
      c.fillText(`${pal.label.toUpperCase()} · ${d.archetype.toUpperCase()}${f.awakened ? ' · ' + d.awakening.toUpperCase() : ''}`, left ? bx : bx + bw, by + 92)
      c.restore()
    })
  }

  private drawCombo() {
    const c = this.ctx, cb = this.combo!
    const left = cb.who === 0
    const a = Math.min(1, (1400 - cb.t) / 300)
    c.save(); c.globalAlpha = a; c.translate(left ? 120 : W - 120, 240); c.rotate(left ? -0.08 : 0.08)
    c.font = '110px "Bebas Neue", Impact, sans-serif'; c.textAlign = 'center'
    c.lineWidth = 14; c.strokeStyle = '#0b0a10'; c.strokeText(String(cb.n), 0, 0)
    c.fillStyle = PALETTE[this.data[cb.who].element].glow; c.fillText(String(cb.n), 0, 0)
    c.font = '34px "Bebas Neue", Impact, sans-serif'; c.lineWidth = 6; c.strokeText('HITS', 0, 40); c.fillStyle = '#fff'; c.fillText('HITS', 0, 40)
    c.restore()
  }

  private drawCutin() {
    const c = this.ctx, ci = this.cutin!, d = this.data[ci.who], pal = PALETTE[d.element]
    const inK = ease(Math.min(1, ci.t / 220)), outK = ci.t > ci.dur - 200 ? ease((ci.t - (ci.dur - 200)) / 200) : 0
    const off = (1 - inK) * W * (ci.who === 0 ? -1 : 1) + outK * W * (ci.who === 0 ? 1 : -1)
    c.save(); c.translate(off, 0)
    // diagonal panel
    c.fillStyle = '#0b0a10'
    c.beginPath(); c.moveTo(0, 300); c.lineTo(W, 220); c.lineTo(W, 560); c.lineTo(0, 640); c.fill()
    const g = c.createLinearGradient(0, 0, W, 0)
    g.addColorStop(0, pal.main); g.addColorStop(1, pal.glow)
    c.fillStyle = g; c.globalAlpha = 0.85
    c.beginPath(); c.moveTo(0, 316); c.lineTo(W, 236); c.lineTo(W, 544); c.lineTo(0, 624); c.fill()
    c.globalAlpha = 1
    // streaks
    c.strokeStyle = 'rgba(255,255,255,.5)'
    for (let i = 0; i < 26; i++) { const y = 260 + ((i * 53 + ci.t * 1.5) % 380); c.lineWidth = 1 + (i % 3); c.beginPath(); c.moveTo(0, y + 40); c.lineTo(W, y - 40); c.stroke() }
    // big portrait (close-up face)
    c.save(); c.translate(ci.who === 0 ? 360 : W - 360, 560); c.scale(ci.who === 0 ? 2.6 : -2.6, 2.6)
    c.restore()
    this.drawBody(ci.who === 0 ? 330 : W - 330, 960, ci.who === 0 ? 1 : -1, 'victory', 0, d, pal, true, 1, null)
    // eyes flash band
    c.font = '120px "Bebas Neue", Impact, sans-serif'; c.textAlign = ci.who === 0 ? 'right' : 'left'; c.textBaseline = 'middle'
    c.lineWidth = 14; c.strokeStyle = '#0b0a10'
    const tx = ci.who === 0 ? W - 80 : 80
    c.strokeText(ci.move.toUpperCase(), tx, 400); c.fillStyle = '#fff'; c.fillText(ci.move.toUpperCase(), tx, 400)
    c.font = '700 26px Inter, sans-serif'; c.fillStyle = '#0b0a10'
    c.fillText(`${d.name.toUpperCase()} · ULTIMATE`, tx, 480)
    c.restore()
  }

  private drawBanner() {
    const c = this.ctx, b = this.banner!
    const k = b.t / b.dur
    const scale = k < 0.12 ? 2.6 - ease(k / 0.12) * 1.6 : 1
    const a = k > 0.8 ? 1 - (k - 0.8) / 0.2 : 1
    c.save(); c.translate(W / 2, H / 2 - 40); c.scale(scale, scale); c.rotate(-0.06); c.globalAlpha = a
    c.font = '200px "Bebas Neue", Impact, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'
    const size = b.text.length > 10 ? 110 : 200
    c.font = `${size}px "Bebas Neue", Impact, sans-serif`
    c.lineWidth = size / 8; c.strokeStyle = '#0b0a10'; c.lineJoin = 'round'
    c.strokeText(b.text, 0, 0); c.fillStyle = b.color; c.fillText(b.text, 0, 0)
    c.lineWidth = 2; c.strokeStyle = '#fff'; c.strokeText(b.text, 0, 0)
    if (b.sub) { c.font = '700 34px Inter, sans-serif'; c.fillStyle = '#fff'; c.fillText(b.sub.toUpperCase(), 0, size * 0.6) }
    c.restore()
  }
}

/** Turning points play near full speed; routine beats are compressed so a fight reads in ~20s. */
const MAJOR = new Set(['ultimate', 'awaken', 'ko', 'counter', 'special'])
const isMajor = (e: Ev) => MAJOR.has(e.t) || (e.t === 'combo' && e.crit)
export async function runFight(arena: Arena, events: Ev[], onEvent?: (e: Ev, i: number) => void) {
  arena.speed = 1.6
  await arena.intro()
  for (let i = 0; i < events.length; i++) {
    const e = events[i]
    onEvent?.(e, i)
    // In a run of routine beats, only the last one before a turning point is played.
    const routineRunContinues = !isMajor(e) && i > 0 && i + 1 < events.length && !isMajor(events[i + 1])
    if (routineRunContinues) { arena.applySilently(e); continue }
    arena.speed = isMajor(e) ? 1.6 : 3
    await arena.play(e)
  }
  arena.speed = 1
}
