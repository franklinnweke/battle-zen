# Battle Zen: Product Requirements

**One line:** an anime fight simulator you watch with friends. Pick a matchup, let the room predict the winner from their phones, then give the fight the whole screen. When an underdog wins, everyone sees who called it.

**Status:** being built from scratch at Supabase Builder Day Toronto, Dec 10, 2026 (17:30–19:00 ET). Submission needs a live URL, a public repo and working Supabase usage.

---

## 1. Problem and goal

Watching a simulated fight is passive, and predicting it is guesswork. Battle Zen makes it social: the room picks a side before the bell, the fight is readable enough that you can see *why* someone won, and a rematch plays out differently.

**Success at the event**
- A first-time viewer understands the screen within a few seconds: two fighters, odds, a QR code and a countdown.
- Scan → predict → crowd split → fight → "who called it" works across two real devices on the deployed URL.
- A fight feels like anime: wide shots for spacing, cut-ins for turning points, inked impact frames, and hit-stop.

## 2. Users

| User | Device | Needs |
|---|---|---|
| **Host** | Laptop on the big screen | Pick or roll a matchup, open predictions, ring the bell (early if they want), play the fight, run a rematch |
| **Fan** | Phone via QR | Join with no signup, see both fighters and the odds, make one prediction, learn if they called it |
| **Solo viewer** | Any browser | Watch a fight with no predictions at all |

## 3. Core loop

1. **Matchup.** The host opens a room. The screen shows two fighters idling in the arena, the odds and a QR code. This is also the submission thumbnail.
2. **Predict (optional).** Fans scan and pick a winner. One pick per fan, which locks at the bell.
3. **Bell.** This happens at the countdown or whenever the host presses **Start now**. **A fight can start with zero predictions.** The fight seed is generated at the bell, so nobody can compute the result in advance.
4. **Crowd split.** As the picks lock, the screen shows a split such as "62% Mira · 38% Rook".
5. **Fight.** It's full-screen and played from the event timeline.
6. **Result.** K.O., then the winner and "N of M called it". If the underdog won, the fans who called it get an upset callout. Phones show "You called it" or "Busted".
7. **Rematch.** The same fighters get a new seed and a different fight. The saved seed and events make the original replayable.

## 4. Fight simulator

- **Seeded and deterministic:** `simulate(seed, fighters) → events[]`. The same seed always gives the same fight on every screen, so replays are exact and rematches differ.
- **Game plans, not dice:** each exchange weighs distance, stamina, recent moves and the opponent's openings. Weighted randomness picks *which viable move* is tried and *how well it lands*.
- **Resources:** HP, a meter (special at 50, ultimate at 100) and stamina for costly abilities. There is one awakening per fight, a once-only comeback near defeat.
- **Event types:** clash, combo (with per-hit damage and crits), feint and afterimage, dodge, parry and counter, guard, special, ultimate (can be evaded), awakening, K.O.
- **Balance check:** batch-simulate thousands of fights. Favourites should usually win, and upsets should come from believable sequences such as a wasted charge, a counter or an awakening rather than noise. *(The current engine's first slot wins 52% over 2,000 fights, with about 25 beats, 1.1 awakenings and 1.6 ultimates per fight.)*

### Launch fighters (original)
- **Mira**, an afterimage duelist. She leaves an afterimage where she last moved. Feints bait the opponent into committing to the afterimage, and then she comes in from above.
- **Rook**, a gravity brawler. He can pin anything inside a gravity field, and each use drains his stamina. He's patient: if he waits out the feint, he catches Mira on her way back in. If he spends his last charge pinning an afterimage, he's open.
- A random roster comes later: procedural fighters (element, archetype, stats, move names) for endless matchups.

### Arena
- **Flooded subway station (launch):** water on the floor that splashes on landings, flickering fluorescent tubes, a stopped train as the backdrop.
- *Now:* a night arena under a giant moon with parallax mountains and floating rocks.

## 5. Direction (animation from what happened)

- **Wide by default** so spacing is readable. **Cut in** when a feint lands or an ultimate starts.
- **Turning point treatment:** an inked impact frame (a hard negative), hit-stop, slow motion and a sound drop. Use it sparingly so it stays special.
- **Holds:** for example, the camera stays on Rook pinning an empty silhouette for half a beat before Mira drops in.
- **Same move, different feel** depending on range, whether it was close and what it cost.
- **Look:** cel-shaded fighters with strong silhouettes, auras and afterimages. The HUD has HP with a damage trail, a meter, combo counters, damage numbers, ultimate cut-in panels and a K.O. slam.

## 6. Supabase architecture

| Piece | Job |
|---|---|
| **Anonymous Auth** | Every phone gets an identity with no signup form. The anonymous rate limit is raised for shared venue Wi-Fi. |
| **Postgres `matches`** | room, host, `fighters_seed` (public), `predict_until`, `fight_seed` (sealed until the bell), winner |
| **Postgres `predictions`** | One per fan per match (primary key). A trigger rejects picks after the bell and is row-locked against the bell. |
| **RPC `ring_bell`** | Generates `fight_seed` exactly once, after the deadline, or early when the host asks. Retries return the same seed. |
| **RPC `record_winner`** | Host only, once, after the bell |
| **Realtime** | Room-filtered Postgres Changes stream picks to the host, and the bell and result to phones |
| **RLS** | Everything is readable. Inserts are only as yourself. Clients can't update anything: state changes go through RPCs. |

## 7. Scope

**Builder Day (must ship by 19:00)**
- [x] Schema, RLS, bell and seal, one pick per fan, late picks rejected
- [x] Seeded engine, with batch balance verified
- [x] Canvas renderer: auras, afterimages, slashes, beams, hit-stop, impact frames, cut-ins, awakening, K.O.
- [ ] Host screen: matchup, QR, odds, countdown, **Start now (works with no predictions)**, crowd split, fight, who called it, rematch
- [ ] Phone screen: fighters, odds, pick, result
- [ ] Deploy and test on two devices, then submit

**Next (after the event)**
- Mira and Rook as authored fighters with a stamina-based game-plan AI, plus the flooded subway arena
- Save the event timeline, with a replay page and "rematch" vs "replay"
- Sound (impact drop, music sting), sprite or PixiJS renderer, authored pose library
- Persistent fan leaderboard ("best caller")

## 8. Out of scope

Player-controlled combat, betting with real money, accounts beyond anonymous, and any existing anime characters or assets.
