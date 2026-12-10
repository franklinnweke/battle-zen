import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import QRCode from 'qrcode'
import { supabase, useAnonUser, useNow, useRoomMatch, usePredictions, fightersOf, type Match } from './lib'
import { odds, simulate, finishLine, PALETTE, type Fighter } from './sim'
import { Arena, runFight } from './arena'

function useRoom() {
  return useMemo(() => {
    const url = new URL(location.href)
    let room = url.searchParams.get('room')?.toUpperCase()
    if (!room || !/^[A-Z0-9]{4,8}$/.test(room)) {
      room = Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('')
      url.searchParams.set('room', room)
      history.replaceState(null, '', url)
    }
    return room
  }, [])
}

export default function Host() {
  const room = useRoom()
  const { uid, err } = useAnonUser()
  const [match] = useRoomMatch(room)
  const preds = usePredictions(match?.id)
  const now = useNow()
  const canvas = useRef<HTMLCanvasElement>(null)
  const arena = useRef<Arena | null>(null)
  const played = useRef<string | null>(null)
  const [fighting, setFighting] = useState(false)
  const [qr, setQr] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const fighters: [Fighter, Fighter] = useMemo(() => fightersOf(match?.fighters_seed ?? 'showcase-zen'), [match?.fighters_seed])
  const p0 = odds(fighters[0], fighters[1])
  const fanUrl = `${location.origin}/?room=${room}&fan=1`
  useEffect(() => { QRCode.toDataURL(fanUrl, { margin: 1, width: 320 }).then(setQr) }, [fanUrl])

  // One canvas renderer for the page.
  useEffect(() => {
    if (!canvas.current) return
    const a = new Arena(canvas.current, fighters)
    arena.current = a
    a.showcase()
    const onResize = () => a.resize()
    window.addEventListener('resize', onResize)
    return () => { window.removeEventListener('resize', onResize); a.destroy() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // New matchup → swap fighters on the stage.
  useEffect(() => {
    const a = arena.current
    if (!a || fighting) return
    a.setFighters(fighters)
    if (match?.winner != null && match.fight_seed && played.current !== match.id) {
      const { events } = simulate(match.fight_seed, fighters)
      const last = [...events].reverse().find((e) => 'hp' in e) as { hp: [number, number] } | undefined
      a.showResult(match.winner, last?.hp ?? [1, 1])
      played.current = match.id
    } else a.showcase()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match?.id, fighters])

  // Bell rang (by countdown or Start now) → play the sealed fight everywhere.
  useEffect(() => {
    if (!match?.fight_seed || match.winner != null || played.current === match.id || !arena.current) return
    played.current = match.id
    const m = match
    const { events, winner } = simulate(m.fight_seed!, fighters)
    setFighting(true)
    arena.current.setFighters(fighters)
    runFight(arena.current, events).then(async () => {
      setFighting(false)
      const { error } = await supabase.rpc('record_winner', { p_match: m.id, p_winner: winner })
      if (error) setError(error.message)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match?.fight_seed])

  const deadline = match ? new Date(match.predict_until).getTime() : 0
  const open = !!match && !match.fight_seed
  const left = Math.max(0, Math.ceil((deadline - now) / 1000))

  // Countdown expiry rings the bell automatically.
  useEffect(() => {
    if (open && match && now >= deadline && uid === match.host) ring(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, now >= deadline])

  async function ring(early: boolean) {
    if (!match) return
    const { error } = await supabase.rpc('ring_bell', { p_match: match.id, p_early: early })
    if (error) setError(error.message)
  }

  async function newMatch(rematchOf?: Match) {
    if (!uid) return
    setBusy(true); setError(null)
    const row: Record<string, unknown> = { room, predict_until: new Date(Date.now() + 45_000).toISOString() }
    if (rematchOf) row.fighters_seed = rematchOf.fighters_seed
    const { error } = await supabase.from('matches').insert(row)
    setBusy(false)
    if (error) setError(error.message)
  }

  const c0 = preds.filter((p) => p.pick === 0).length
  const c1 = preds.filter((p) => p.pick === 1).length
  const total = c0 + c1
  const done = match?.winner != null && !fighting
  const winnerPicks = done ? preds.filter((p) => p.pick === match!.winner).length : 0
  const winnerShare = total ? Math.round((winnerPicks / total) * 100) : 0
  const crowdUpset = done && total > 0 && winnerPicks / total < 0.5

  return (
    <div className="relative min-h-screen bg-ink">
      <div className="mx-auto max-w-[1700px] p-4">
        <header className="mb-3 flex items-end justify-between">
          <motion.h1 initial={{ x: -30, opacity: 0 }} animate={{ x: 0, opacity: 1 }} className="font-display text-5xl leading-none tracking-wide">
            Battle <span className="text-blood">Zen</span>
            <span className="ml-3 align-middle font-sans text-sm font-normal tracking-normal text-white/50">Predict the fight. Watch it unfold.</span>
          </motion.h1>
          <span className="text-xs uppercase tracking-[.3em] text-white/40">Room {room}</span>
        </header>

        <div className={`grid gap-4 ${fighting ? '' : 'lg:grid-cols-[1fr_320px]'}`}>
          <div className="relative">
            <canvas ref={canvas} className="aspect-video w-full rounded-xl shadow-[0_0_120px_rgba(255,61,90,.25)]" />
            <AnimatePresence>
              {done && (
                <motion.div initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0 }}
                  className="absolute inset-x-4 bottom-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-black/70 p-4 backdrop-blur">
                  <div>
                    <div className="font-display text-4xl" style={{ color: PALETTE[fighters[match!.winner!].element].glow }}>
                      {fighters[match!.winner!].name} wins
                    </div>
                    {match!.fight_seed && <div className="text-white/90">{finishLine(simulate(match!.fight_seed, fighters).events, fighters)}</div>}
                    {crowdUpset && <div className="font-display text-2xl text-gold">{winnerPicks === 0 ? 'Nobody' : `Only ${winnerShare}%`} picked {fighters[match!.winner!].name.split(' ')[0]}</div>}
                    <div className="text-white/70">{total ? `${winnerPicks} of ${total} fans called it.` : 'No predictions this round.'}</div>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => newMatch(match!)} disabled={busy} className="slash bg-gold px-6 py-3 font-display text-2xl text-ink">Rematch</button>
                    <button onClick={() => newMatch()} disabled={busy} className="slash bg-blood px-6 py-3 font-display text-2xl">New matchup</button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {!fighting && (
            <aside className="flex flex-col gap-3">
              <div className="rounded-xl bg-white p-3 text-center text-ink">
                {qr && <img src={qr} alt={`QR code to predict in room ${room}`} className="mx-auto w-full max-w-[260px]" />}
                <div className="font-display text-2xl">Scan to predict the winner</div>
              </div>

              <div className="rounded-xl bg-white/[.05] p-4">
                {fighters.map((f, i) => {
                  const pct = i === 0 ? p0 : 1 - p0
                  const n = i === 0 ? c0 : c1
                  return (
                    <div key={i} className="mb-3 last:mb-0">
                      <div className="flex items-baseline justify-between">
                        <span className="font-display text-2xl" style={{ color: PALETTE[f.element].glow }}>{f.name}</span>
                        <span className="text-xs text-white/50">{(1 / pct).toFixed(2)}x odds</span>
                      </div>
                      <div className="text-xs text-white/50">{f.archetype} · {PALETTE[f.element].label} · {f.title}</div>
                      {!open && match && (
                        <>
                          <div className="mt-1 h-2 rounded bg-white/10">
                            <motion.div className="h-2 rounded" style={{ background: PALETTE[f.element].main }} initial={{ width: 0 }} animate={{ width: `${total ? (n / total) * 100 : 0}%` }} transition={{ duration: 0.8 }} />
                          </div>
                          <div className="text-xs text-white/60">{total ? `${Math.round((n / total) * 100)}% of the crowd` : '—'}</div>
                        </>
                      )}
                    </div>
                  )
                })}
              </div>

              {open && (
                <div className="rounded-xl bg-white/[.05] p-4 text-center">
                  <motion.div key={total} initial={{ scale: 1.4 }} animate={{ scale: 1 }} className="font-display text-3xl">{total} pick{total === 1 ? '' : 's'} in</motion.div>
                  <div className="text-xs text-white/40">Split revealed at the bell</div>
                  <div className="mt-2 text-xs uppercase tracking-[.25em] text-white/50">Predictions lock in</div>
                  <motion.div key={left} initial={{ scale: 1.3 }} animate={{ scale: 1 }} className="font-display text-7xl text-gold">{left}</motion.div>
                  <button onClick={() => ring(true)} className="slash mt-2 w-full bg-blood py-3 font-display text-3xl">Start now</button>
                  <div className="mt-1 text-xs text-white/40">Works with or without predictions.</div>
                </div>
              )}
              {!match && (
                <button onClick={() => newMatch()} disabled={!uid || busy} className="slash bg-blood py-4 font-display text-4xl shadow-[0_0_40px_rgba(255,61,90,.45)] disabled:opacity-50">
                  Open a match
                </button>
              )}
              {error && <p className="rounded bg-blood/20 p-2 text-sm">{error}</p>}
              {err && <p className="rounded bg-blood/20 p-2 text-sm">Sign-in failed: {err}</p>}
            </aside>
          )}
        </div>
      </div>
    </div>
  )
}
