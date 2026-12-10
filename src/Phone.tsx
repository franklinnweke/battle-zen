import { useEffect, useMemo, useState } from 'react'
import { supabase, useAnonUser, useNow, useRoomMatch, usePredictions, fightersOf } from './lib'
import { odds, simulate, finishLine, PALETTE } from './sim'

export default function Phone({ room }: { room: string }) {
  const { uid, err } = useAnonUser()
  const [match] = useRoomMatch(room)
  const preds = usePredictions(match?.id)
  const now = useNow()
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, setPending] = useState<0 | 1 | null>(null)
  const fighters = useMemo(() => (match ? fightersOf(match.fighters_seed) : null), [match?.fighters_seed])
  useEffect(() => { setPending(null); setMsg(null) }, [match?.id])

  if (match === undefined) return <Shell room={room}><p className="my-auto text-white/60">Connecting…</p></Shell>
  if (!match || !fighters) return <Shell room={room}><div className="my-auto font-display text-4xl">Waiting for the host to open a match</div></Shell>

  const mine = preds.find((p) => p.voter === uid)?.pick ?? pending
  const open = !match.fight_seed && new Date(match.predict_until).getTime() > now
  const left = Math.max(0, Math.ceil((new Date(match.predict_until).getTime() - now) / 1000))
  const p0 = odds(fighters[0], fighters[1])
  const c = [preds.filter((p) => p.pick === 0).length, preds.filter((p) => p.pick === 1).length]
  const total = c[0] + c[1]

  const pick = async (i: 0 | 1) => {
    if (mine != null || !uid) return
    setPending(i)
    const { error } = await supabase.from('predictions').insert({ match_id: match.id, pick: i })
    if (error) { setPending(null); setMsg(error.message.includes('duplicate') ? 'You already picked.' : error.message) }
  }

  return (
    <Shell room={room}>
      {match.winner != null ? (
        <div className="my-auto">
          <div className="text-xs uppercase tracking-[.3em] text-white/50">Winner</div>
          <div className="font-display text-6xl" style={{ color: PALETTE[fighters[match.winner].element].glow }}>{fighters[match.winner].name}</div>
          {match.fight_seed && <p className="mt-2 text-white/80">{finishLine(simulate(match.fight_seed, fighters).events, fighters)}</p>}
          <div className="mt-4 font-display text-5xl">{mine == null ? 'No pick this time' : mine === match.winner ? 'You called it!' : 'Busted.'}</div>
          <p className="mt-2 text-white/60">{total ? `${preds.filter((p) => p.pick === match.winner).length} of ${total} fans called it.` : ''}</p>
          {mine != null && mine !== match.winner && <p className="text-white/60">You picked {fighters[mine].name.split(' ')[0]}. {fighters[match.winner].name.split(' ')[0]} won.</p>}
        </div>
      ) : match.fight_seed ? (
        <div className="my-auto">
          <div className="font-display text-5xl">The bell rang!</div>
          <p className="mt-2 text-white/70">Eyes on the big screen.</p>
          {total > 0 && <p className="mt-4 text-white/70">Crowd split: {Math.round((c[0] / total) * 100)}% {fighters[0].name.split(' ')[0]} · {Math.round((c[1] / total) * 100)}% {fighters[1].name.split(' ')[0]}</p>}
          {mine != null && <p className="mt-2">You backed {fighters[mine].name}.</p>}
        </div>
      ) : (
        <div className="my-auto w-full">
          <div className="font-display text-4xl">Who wins?</div>
          <div className="font-display text-3xl text-gold">{open ? `${left}s` : 'Locking…'}</div>
          <div className="mt-4 space-y-3">
            {fighters.map((f, i) => {
              const pal = PALETTE[f.element]
              const chosen = mine === i
              return (
                <button key={i} disabled={mine != null || !open} onClick={() => pick(i as 0 | 1)}
                  className="w-full rounded-xl border-2 p-4 text-left transition active:scale-95"
                  style={{ borderColor: pal.main, background: chosen ? pal.main : 'rgba(255,255,255,.03)', color: chosen ? '#07051a' : 'white', opacity: mine != null && !chosen ? 0.4 : 1 }}>
                  <div className="flex items-baseline justify-between">
                    <span className="font-display text-3xl">{f.name}</span>
                    <span className="text-sm">{(1 / (i === 0 ? p0 : 1 - p0)).toFixed(2)}x</span>
                  </div>
                  <div className="text-xs opacity-80">{f.archetype} · {pal.label} · {f.title}</div>
                  <div className="mt-1 text-xs opacity-70">ATK {f.atk} · DEF {f.def} · SPD {f.spd} · TEC {f.tec} · HP {f.hp}</div>
                  <div className="mt-1 text-xs italic opacity-70">Ultimate: {f.ultimate}</div>
                </button>
              )
            })}
          </div>
          {mine != null && <p className="mt-3 text-white/70">Locked in. One pick per fan.</p>}
          {msg && <p className="mt-2 text-sm text-blood">{msg}</p>}
        </div>
      )}
      {err && <p className="mt-3 text-sm text-blood">{err}</p>}
    </Shell>
  )
}

function Shell({ room, children }: { room: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center bg-ink px-5 py-6 text-center">
      <div className="font-display text-3xl tracking-wide">Battle <span className="text-blood">Zen</span></div>
      <div className="text-xs uppercase tracking-[.25em] text-white/40">Room {room}</div>
      {children}
    </div>
  )
}
