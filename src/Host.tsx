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
  const [reveal, setReveal] = useState(false)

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
    setReveal(true); setTimeout(() => setReveal(false), 3800)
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

  const first = (i: 0 | 1) => fighters[i].name.split(' ')[0]

  return (
    <div className="relative flex min-h-screen flex-col bg-ink">
      <header className="flex items-center justify-between px-5 py-3">
        <motion.h1 initial={{ x: -30, opacity: 0 }} animate={{ x: 0, opacity: 1 }} className="font-display text-4xl leading-none tracking-wide">
          Battle <span className="text-blood">Zen</span>
          <span className="ml-3 align-middle font-sans text-sm font-normal tracking-normal text-white/50">Predict the fight. Watch it unfold.</span>
        </motion.h1>
        <div className="flex items-center gap-3">
          {!open && match && !fighting && (
            <span className="text-xs text-white/40">Fans join at {location.host}/?room={room}&amp;fan=1</span>
          )}
          <span className="rounded bg-white/5 px-3 py-1 text-xs uppercase tracking-[.3em] text-white/60">Room {room}</span>
        </div>
      </header>

      <div className="relative mx-auto w-full max-w-[1800px] px-4 pb-4">
        <canvas ref={canvas} className="aspect-video w-full rounded-xl shadow-[0_0_120px_rgba(255,61,90,.25)]" />

        {/* Picks open: QR + count + countdown, docked over the stage */}
        <AnimatePresence>
          {open && (
            <motion.div key="picks" initial={{ x: 60, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 60, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 160, damping: 20 }}
              className="absolute right-8 top-1/2 w-[min(26%,300px)] -translate-y-1/2 rounded-2xl border border-white/10 bg-black/75 p-4 text-center backdrop-blur-md">
              <div className="rounded-xl bg-white p-2">
                {qr && <img src={qr} alt={`QR code to predict in room ${room}`} className="mx-auto w-full" />}
              </div>
              <div className="mt-2 font-display text-2xl leading-none">Scan to predict</div>
              <div className="mt-2 flex justify-between text-xs text-white/60">
                {([0, 1] as const).map((i) => (
                  <span key={i} style={{ color: PALETTE[fighters[i].element].glow }}>{first(i)} {(1 / (i === 0 ? p0 : 1 - p0)).toFixed(2)}x</span>
                ))}
              </div>
              <div className="mt-3 flex items-end justify-between">
                <div className="text-left">
                  <motion.div key={total} initial={{ scale: 1.5 }} animate={{ scale: 1 }} className="font-display text-4xl leading-none">{total}</motion.div>
                  <div className="text-[10px] uppercase tracking-widest text-white/50">pick{total === 1 ? '' : 's'} in</div>
                </div>
                <div className="text-right">
                  <motion.div key={left} initial={{ scale: 1.3 }} animate={{ scale: 1 }} className="font-display text-4xl leading-none text-gold">{left}s</motion.div>
                  <div className="text-[10px] uppercase tracking-widest text-white/50">to the bell</div>
                </div>
              </div>
              <button onClick={() => ring(true)} className="slash mt-3 w-full bg-blood py-2 font-display text-2xl transition hover:brightness-110 active:scale-95">Start now</button>
              <div className="mt-1 text-[10px] text-white/40">Split revealed at the bell · works with zero picks</div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Bell: reveal the crowd split as the fighters enter */}
        <AnimatePresence>
          {reveal && (
            <motion.div key="split" initial={{ y: -30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -20, opacity: 0 }}
              className="pointer-events-none absolute left-1/2 top-[22%] w-[min(60%,640px)] -translate-x-1/2 rounded-xl bg-black/70 px-5 py-3 text-center backdrop-blur">
              {total === 0 ? (
                <div className="font-display text-3xl">No predictions this round</div>
              ) : (
                <>
                  <div className="text-[11px] uppercase tracking-[.3em] text-white/60">The crowd says</div>
                  <div className="mt-1 flex h-4 overflow-hidden rounded-full">
                    <motion.div initial={{ width: '50%' }} animate={{ width: `${(c0 / total) * 100}%` }} transition={{ duration: 0.9 }} style={{ background: PALETTE[fighters[0].element].main }} />
                    <motion.div className="flex-1" style={{ background: PALETTE[fighters[1].element].main }} />
                  </div>
                  <div className="mt-1 flex justify-between font-display text-2xl">
                    <span style={{ color: PALETTE[fighters[0].element].glow }}>{Math.round((c0 / total) * 100)}% {first(0)}</span>
                    <span style={{ color: PALETTE[fighters[1].element].glow }}>{first(1)} {Math.round((c1 / total) * 100)}%</span>
                  </div>
                </>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* No match yet */}
        <AnimatePresence>
          {match === null && (
            <motion.div key="lobby" initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0 }}
              className="absolute inset-x-0 bottom-10 flex flex-col items-center gap-2">
              <button onClick={() => newMatch()} disabled={!uid || busy}
                className="slash bg-blood px-10 py-4 font-display text-4xl shadow-[0_0_40px_rgba(255,61,90,.5)] transition hover:brightness-110 active:scale-95 disabled:opacity-50">
                Open a match
              </button>
              <span className="rounded bg-black/60 px-3 py-1 text-xs text-white/60">Opens predictions and shows the QR code</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Result */}
        <AnimatePresence>
          {done && (
            <motion.div key="result" initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0 }}
              className="absolute inset-x-8 bottom-8 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-black/75 p-4 backdrop-blur">
              <div>
                <div className="font-display text-4xl" style={{ color: PALETTE[fighters[match!.winner!].element].glow }}>
                  {fighters[match!.winner!].name} wins
                </div>
                {match!.fight_seed && <div className="text-white/90">{finishLine(simulate(match!.fight_seed, fighters).events, fighters)}</div>}
                {crowdUpset && <div className="font-display text-2xl text-gold">{winnerPicks === 0 ? 'Nobody' : `Only ${winnerShare}%`} picked {first(match!.winner!)}</div>}
                <div className="text-white/70">{total ? `${winnerPicks} of ${total} fans called it.` : 'No predictions this round.'}</div>
              </div>
              <div className="flex gap-2">
                <button onClick={() => newMatch(match!)} disabled={busy} className="slash bg-gold px-6 py-3 font-display text-2xl text-ink transition hover:brightness-110 active:scale-95">Rematch</button>
                <button onClick={() => newMatch()} disabled={busy} className="slash bg-blood px-6 py-3 font-display text-2xl transition hover:brightness-110 active:scale-95">New matchup</button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {(error || err) && (
          <p className="absolute left-8 top-8 rounded bg-blood/80 p-2 text-sm">{error ?? `Sign-in failed: ${err}`}</p>
        )}
      </div>
    </div>
  )
}
