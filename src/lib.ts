import { createClient } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import { makeFighter, type Fighter } from './sim'

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL as string,
  import.meta.env.VITE_SUPABASE_ANON_KEY as string,
)

export type Match = {
  id: string; room: string; host: string; created_at: string; fighters_seed: string
  predict_until: string; fight_seed: string | null; winner: 0 | 1 | null; finished_at: string | null
}
export type Prediction = { match_id: string; voter: string; pick: 0 | 1 }

export const fightersOf = (seed: string): [Fighter, Fighter] => {
  const a = makeFighter(seed, 0)
  return [a, makeFighter(seed, 1, a.element)]
}

/** Anonymous Auth: everyone gets an identity, no signup form. Reused on refresh. */
export function useAnonUser() {
  const [uid, setUid] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      if (data.session) return setUid(data.session.user.id)
      const { data: d, error } = await supabase.auth.signInAnonymously()
      if (error) setErr(error.message)
      else setUid(d.user?.id ?? null)
    })
  }, [])
  return { uid, err }
}

export function useNow(ms = 250) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t) }, [ms])
  return now
}

/** Latest match in a room, kept live with a room-filtered Realtime subscription. */
export function useRoomMatch(room: string) {
  const [match, setMatch] = useState<Match | null | undefined>(undefined)
  useEffect(() => {
    supabase.from('matches').select('*').eq('room', room).order('created_at', { ascending: false }).limit(1).maybeSingle()
      .then(({ data }) => setMatch((data as Match) ?? null))
    const ch = supabase.channel(`room-${room}-${Math.random()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'matches', filter: `room=eq.${room}` }, (p) => {
        const m = p.new as Match
        setMatch((cur) => (!cur || m.id === cur.id || m.created_at > cur.created_at ? m : cur))
      })
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [room])
  return [match, setMatch] as const
}

export function usePredictions(matchId: string | undefined) {
  const [preds, setPreds] = useState<Prediction[]>([])
  useEffect(() => {
    setPreds([])
    if (!matchId) return
    supabase.from('predictions').select('*').eq('match_id', matchId).then(({ data }) => setPreds((data as Prediction[]) ?? []))
    const ch = supabase.channel(`preds-${matchId}-${Math.random()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'predictions', filter: `match_id=eq.${matchId}` },
        (p) => setPreds((cur) => (cur.some((x) => x.voter === (p.new as Prediction).voter) ? cur : [...cur, p.new as Prediction])))
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [matchId])
  return preds
}
