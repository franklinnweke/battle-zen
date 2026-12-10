// Battle Zen fight engine. Everything derives from seeds, so every screen
// replays the identical fight, but nobody can know it before the bell.

export function rng(seed: string) {
  let h = 1779033703 ^ seed.length
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19) }
  let a = h >>> 0
  const next = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  return {
    next,
    range: (lo: number, hi: number) => lo + next() * (hi - lo),
    int: (lo: number, hi: number) => Math.floor(lo + next() * (hi - lo + 1)),
    pick: <T,>(arr: readonly T[]) => arr[Math.floor(next() * arr.length)],
    chance: (p: number) => next() < p,
  }
}

export type Element = 'flame' | 'storm' | 'tide' | 'void' | 'frost' | 'radiant'
export type Archetype = 'Blitz' | 'Juggernaut' | 'Tactician' | 'Berserker' | 'Phantom'

export const PALETTE: Record<Element, { main: string; glow: string; hot: string; label: string }> = {
  flame: { main: '#ff4a1c', glow: '#ff9a3c', hot: '#fff1a8', label: 'Flame' },
  storm: { main: '#ffd21f', glow: '#fff36b', hot: '#ffffff', label: 'Storm' },
  tide: { main: '#1f8cff', glow: '#5fd0ff', hot: '#e6fbff', label: 'Tide' },
  void: { main: '#9b3cff', glow: '#e05cff', hot: '#ffd6ff', label: 'Void' },
  frost: { main: '#7fe9ff', glow: '#c8f7ff', hot: '#ffffff', label: 'Frost' },
  radiant: { main: '#ffb3d9', glow: '#ffe1f0', hot: '#ffffff', label: 'Radiant' },
}

export type Fighter = {
  name: string; title: string; element: Element; archetype: Archetype
  hp: number; atk: number; def: number; spd: number; tec: number
  basics: string[]; special: string; ultimate: string; awakening: string
  hair: number; scarf: boolean; blade: 'katana' | 'fist' | 'spear'
}

const GIVEN = ['Kai', 'Ren', 'Sora', 'Hikari', 'Mizu', 'Tora', 'Yami', 'Raiden', 'Aki', 'Juno', 'Zen', 'Kuro', 'Shin', 'Rin', 'Haru', 'Nova', 'Raze', 'Vex', 'Akira', 'Yuna', 'Kenji', 'Mira', 'Ezra', 'Sena', 'Taro', 'Lio']
const FAMILY = ['Kurogane', 'Amatsuki', 'Vale', 'Hoshimura', 'Ashborn', 'Raikou', 'Tsukishiro', 'Okoro', 'Kingsway', 'Fenwick', 'Shirogane', 'Mikazuchi', 'Ardent', 'Sable', 'Yorunami', 'Halloway']
const TITLES = ['the Last Ronin', 'Heir of the Ninth Gate', 'Stormglass Courier', 'Eclipse Sovereign', 'the Unbroken', 'Moonlit Executioner', 'Child of the Rift', 'the Smiling Calamity', 'Warden of the Lake', 'the Thousand-Cut', 'Skyline Phantom', 'the Iron Vow']
const ELEMENT_WORDS: Record<Element, string[]> = {
  flame: ['Crimson', 'Inferno', 'Phoenix', 'Ember', 'Solar'],
  storm: ['Thunder', 'Raijin', 'Volt', 'Tempest', 'Lightning'],
  tide: ['Abyssal', 'Riptide', 'Leviathan', 'Undertow', 'Tidal'],
  void: ['Eclipse', 'Hollow', 'Oblivion', 'Phantom', 'Null'],
  frost: ['Glacier', 'Black Ice', 'Winter', 'Frozen', 'Rime'],
  radiant: ['Sakura', 'Halo', 'Dawn', 'Celestial', 'Prism'],
}
const NOUNS = ['Fang', 'Requiem', 'Lotus', 'Verdict', 'Crescent', 'Spiral', 'Cascade', 'Barrage', 'Howl', 'Severance', 'Meteor', 'Bloom', 'Judgement', 'Rampage', 'Hymn']
const FORMS = ['Strike', 'Slash', 'Break', 'Drive', 'Cannon', 'Rush', 'Edge', 'Burst']

export function makeFighter(seed: string, slot: number, avoid?: Element): Fighter {
  const r = rng(`${seed}:fighter:${slot}`)
  let element = r.pick(Object.keys(PALETTE) as Element[])
  if (element === avoid) element = r.pick((Object.keys(PALETTE) as Element[]).filter((e) => e !== avoid))
  const archetype = r.pick(['Blitz', 'Juggernaut', 'Tactician', 'Berserker', 'Phantom'] as const)
  const base = { hp: r.int(900, 1150), atk: r.int(40, 70), def: r.int(30, 60), spd: r.int(40, 70), tec: r.int(40, 70) }
  const bump = { Blitz: { spd: 25 }, Juggernaut: { atk: 18, def: 22, hp: 220, spd: -12 }, Tactician: { tec: 28 }, Berserker: { atk: 30, def: -12 }, Phantom: { spd: 15, tec: 12, hp: -100 } }[archetype] as Partial<typeof base>
  for (const k of Object.keys(bump) as (keyof typeof base)[]) base[k] += bump[k]!
  const w = ELEMENT_WORDS[element]
  const move = () => `${r.pick(w)} ${r.pick(NOUNS)} ${r.pick(FORMS)}`
  return {
    name: `${r.pick(GIVEN)} ${r.pick(FAMILY)}`, title: r.pick(TITLES), element, archetype, ...base,
    basics: [move(), move(), move()],
    special: `${r.pick(w)} ${r.pick(NOUNS)}`,
    ultimate: `${r.pick(['Final', 'Ultimate', 'Forbidden', 'Ascended', 'True'])} ${r.pick(w)} ${r.pick(NOUNS)}`,
    awakening: r.pick(['Limit Break', 'Second Gate', 'Soul Overdrive', 'Demon Mode', 'Bankai Bloom', 'True Form']),
    hair: r.int(0, 3), scarf: r.chance(0.6), blade: r.pick(['katana', 'katana', 'fist', 'spear'] as const),
  }
}

/** Fan-facing odds: a rough power estimate, intentionally imperfect. */
export function odds(a: Fighter, b: Fighter) {
  const p = (f: Fighter) => f.hp * 0.08 + f.atk * 1.2 + f.def * 0.8 + f.spd + f.tec
  const pa = p(a), pb = p(b)
  return pa / (pa + pb)
}

export type Ev =
  | { t: 'clash'; winner: 0 | 1; dmg: number; hp: [number, number] }
  | { t: 'combo'; a: 0 | 1; hits: number[]; crit: boolean; move: string; hp: [number, number]; meter: [number, number] }
  | { t: 'dodge'; a: 0 | 1; move: string; meter: [number, number] }
  | { t: 'counter'; a: 0 | 1; dmg: number; hp: [number, number]; meter: [number, number] }
  | { t: 'block'; a: 0 | 1; dmg: number; hp: [number, number]; meter: [number, number] }
  | { t: 'special'; a: 0 | 1; move: string; dmg: number; hp: [number, number]; meter: [number, number] }
  | { t: 'ultimate'; a: 0 | 1; move: string; dmg: number; evaded: boolean; hp: [number, number]; meter: [number, number] }
  | { t: 'awaken'; a: 0 | 1; name: string; heal: number; hp: [number, number] }
  | { t: 'ko'; winner: 0 | 1; finisher: string; decision: boolean; hp: [number, number] }

/** Simulate the fight. Seeded randomness with momentum, awakenings and comebacks. */
export function simulate(fightSeed: string, fs: [Fighter, Fighter]): { events: Ev[]; winner: 0 | 1 } {
  const r = rng(`fight:${fightSeed}`)
  const hp: [number, number] = [fs[0].hp, fs[1].hp]
  const meter: [number, number] = [0, 0]
  const awakened = [false, false]
  const momentum = [0, 0]
  const events: Ev[] = []
  const mult = (i: 0 | 1) => (awakened[i] ? 1.35 : 1) * (fs[i].archetype === 'Berserker' && hp[i] < fs[i].hp * 0.35 ? 1.4 : 1)
  const ELEMENT_EDGE: Record<Element, Element> = { flame: 'frost', frost: 'storm', storm: 'tide', tide: 'flame', void: 'radiant', radiant: 'void' }
  const edge = (i: 0 | 1) => (ELEMENT_EDGE[fs[i].element] === fs[1 - i].element ? 1.15 : 1)
  const hit = (a: 0 | 1, power: number) => {
    const d = (1 - a) as 0 | 1
    const raw = (fs[a].atk * power * 1.45 * mult(a) * edge(a)) * r.range(0.8, 1.25)
    return Math.max(4, Math.round(raw * (100 / (100 + fs[d].def))))
  }
  const snap = (): [number, number] => [Math.max(0, Math.round(hp[0])), Math.max(0, Math.round(hp[1]))]
  const gain = (i: number, n: number) => { meter[i] = Math.min(100, meter[i] + n) }

  for (let turn = 0; turn < 60 && hp[0] > 0 && hp[1] > 0; turn++) {
    // Awakening: a once-per-fight comeback when near defeat.
    for (const i of [0, 1] as const) {
      if (!awakened[i] && hp[i] > 0 && hp[i] < fs[i].hp * 0.3 && r.chance(0.55)) {
        awakened[i] = true
        const heal = Math.round(fs[i].hp * r.range(0.12, 0.22))
        hp[i] += heal; meter[i] = 100
        events.push({ t: 'awaken', a: i, name: fs[i].awakening, heal, hp: snap() })
      }
    }
    if (turn === 0 || r.chance(0.12)) {
      const w = (r.next() < fs[0].spd / (fs[0].spd + fs[1].spd) ? 0 : 1) as 0 | 1
      const dmg = hit(w, 0.9); hp[1 - w] -= dmg; gain(0, 12); gain(1, 12)
      events.push({ t: 'clash', winner: w, dmg, hp: snap() })
      continue
    }
    const init0 = fs[0].spd * r.range(0.6, 1.4) + momentum[0] * 8
    const init1 = fs[1].spd * r.range(0.6, 1.4) + momentum[1] * 8
    const a = (init0 >= init1 ? 0 : 1) as 0 | 1
    const d = (1 - a) as 0 | 1

    if (meter[a] >= 100 && r.chance(0.8)) {
      meter[a] = 0
      const evaded = r.chance(fs[d].archetype === 'Phantom' ? 0.3 : 0.12)
      const dmg = evaded ? 0 : hit(a, r.range(3.4, 4.6))
      hp[d] -= dmg
      events.push({ t: 'ultimate', a, move: fs[a].ultimate, dmg, evaded, hp: snap(), meter: [...meter] })
      momentum[a] = evaded ? 0 : 2; momentum[d] = evaded ? 2 : 0
      continue
    }
    if (meter[a] >= 50 && r.chance(0.35)) {
      meter[a] -= 50
      const dmg = hit(a, r.range(1.9, 2.6)); hp[d] -= dmg; gain(d, 15)
      events.push({ t: 'special', a, move: fs[a].special, dmg, hp: snap(), meter: [...meter] })
      momentum[a]++; momentum[d] = 0
      continue
    }
    const evade = (fs[d].spd - fs[a].spd) / 250 + (fs[d].archetype === 'Phantom' ? 0.12 : 0) + 0.1
    const parry = (fs[d].tec - fs[a].tec) / 300 + (fs[d].archetype === 'Tactician' ? 0.12 : 0) + 0.08
    const roll = r.next()
    const move = r.pick(fs[a].basics)
    if (roll < evade) {
      gain(d, 10); events.push({ t: 'dodge', a, move, meter: [...meter] }); momentum[d]++
    } else if (roll < evade + parry) {
      const dmg = hit(d, 1.3); hp[a] -= dmg; gain(d, 18)
      events.push({ t: 'counter', a: d, dmg, hp: snap(), meter: [...meter] }); momentum[d] += 2; momentum[a] = 0
    } else if (roll < evade + parry + 0.14 + fs[d].def / 900) {
      const dmg = Math.round(hit(a, 1) * 0.3); hp[d] -= dmg; gain(d, 14); gain(a, 6)
      events.push({ t: 'block', a, dmg, hp: snap(), meter: [...meter] })
    } else {
      const n = r.int(2, fs[a].archetype === 'Blitz' ? 9 : 6)
      const crit = r.chance(0.08 + fs[a].tec / 600)
      const hits = Array.from({ length: n }, () => Math.round(hit(a, 0.42) * (crit ? 1.8 : 1)))
      hp[d] -= hits.reduce((s, x) => s + x, 0); gain(a, 8 + n * 3); gain(d, 10)
      events.push({ t: 'combo', a, hits, crit, move, hp: snap(), meter: [...meter] })
      momentum[a]++; momentum[d] = 0
    }
  }
  // Knockout, or at the exchange limit a decision: more HP left wins, the seed breaks exact ties.
  const decision = hp[0] > 0 && hp[1] > 0
  const winner: 0 | 1 = hp[0] > hp[1] ? 0 : hp[1] > hp[0] ? 1 : (r.chance(0.5) ? 0 : 1)
  events.push({ t: 'ko', winner, finisher: fs[winner].ultimate, decision, hp: snap() })
  return { events, winner }
}

/** One line explaining how the fight actually ended, read from the event log. */
export function finishLine(events: Ev[], fs: [Fighter, Fighter]): string {
  const ko = events[events.length - 1]
  if (ko.t !== 'ko') return ''
  const w = ko.winner, l = (1 - w) as 0 | 1
  const W = fs[w].name.split(' ')[0], L = fs[l].name.split(' ')[0]
  if (ko.decision) return `No knockout. ${W} took it on points, ${ko.hp[w]} HP to ${ko.hp[l]}.`
  const awoke = events.some((e) => e.t === 'awaken' && e.a === w)
  const dodgedUlt = events.some((e) => e.t === 'ultimate' && e.a === l && e.evaded)
  const last = [...events].reverse().find((e) => e.t !== 'ko' && e.t !== 'awaken')
  let blow = `${W} put ${L} down.`
  if (last) {
    if (last.t === 'combo' && last.a === w) blow = `${W} finished it with ${last.crit ? 'a critical' : /^(8|11|18)$/.test(String(last.hits.length)) ? 'an' : 'a'} ${last.hits.length}-hit ${last.move}.`
    else if (last.t === 'counter' && last.a === w) blow = `${W} parried and landed the finishing counter.`
    else if (last.t === 'ultimate' && last.a === w) blow = `${W}'s ${last.move} landed for the knockout.`
    else if (last.t === 'special' && last.a === w) blow = `${W}'s ${last.move} ended it.`
    else if (last.t === 'clash' && last.winner === w) blow = `${W} won the final clash.`
  }
  const pre = dodgedUlt ? `${W} dodged ${L}'s ultimate. ` : awoke ? `${W} awakened (${fs[w].awakening}). ` : ''
  return pre + blow
}
