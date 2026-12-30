import { useEffect, useRef, useState } from 'react'
import { useGame } from './lib/useGame.js'
import { supabase } from './lib/supabase.js'
import { ring, unlockSound } from './lib/sound.js'

const KIND = { question: 'QUESTION', everyone: 'DÉFI', solo: 'DÉFI' }

export default function App() {
  const game = useGame()
  const { code, state, error, leave } = game

  useEffect(() => {
    window.addEventListener('pointerdown', unlockSound)
    return () => window.removeEventListener('pointerdown', unlockSound)
  }, [])

  if (!supabase) return <Shell><p className="panel">Supabase n’est pas configuré (voir le README).</p></Shell>
  if (!code) return <Shell error={error}><Join enter={game.enter} /></Shell>
  if (!state) {
    return (
      <Shell error={error}>
        <p className="muted center">Connexion…</p>
        <button className="btn" onClick={leave}>Retour</button>
      </Shell>
    )
  }
  return <Shell error={error}><Game {...game} testMode={new URLSearchParams(window.location.search).get('test') === '1'} /></Shell>
}

function Shell({ children, error }) {
  return (
    <main className="screen">
      {children}
      {error && <p role="alert" className="error">{error}</p>}
    </main>
  )
}

function Join({ enter }) {
  const [name, setName] = useState('')
  const [code, setCode] = useState(() => new URLSearchParams(window.location.search).get('room') || '')
  const ok = name.trim().length > 0
  return (
    <>
      <h1 className="logo">LE<br />DIRECTEUR</h1>
      <div className="grow" />
      <label htmlFor="name">Ton pseudo</label>
      <input id="name" value={name} maxLength={18} autoComplete="nickname" onChange={(e) => setName(e.target.value)} />
      <label htmlFor="code">Code de la partie (vide pour en créer une)</label>
      <input id="code" value={code} maxLength={8} autoCapitalize="characters" onChange={(e) => setCode(e.target.value.toUpperCase())} />
      <button className="btn primary" disabled={!ok} onClick={() => enter(name.trim(), code.trim())}>
        {code.trim() ? 'Rejoindre' : 'Créer la partie'}
      </button>
    </>
  )
}

function useSecondsLeft(endsAt, serverNow) {
  const offset = useRef(0)
  const [, setTick] = useState(0)
  useEffect(() => { offset.current = Date.parse(serverNow) - Date.now() }, [serverNow])
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 500)
    return () => clearInterval(id)
  }, [])
  return Math.max(0, Math.ceil((Date.parse(endsAt) - Date.now() - offset.current) / 1000)) || 0
}

// Keeps the screen on during a round so the phone can still ring.
function useWakeLock(on) {
  useEffect(() => {
    if (!on || !navigator.wakeLock) return
    let lock
    const request = () => navigator.wakeLock.request('screen').then((l) => { lock = l }).catch(() => {})
    request()
    document.addEventListener('visibilitychange', request)
    return () => { document.removeEventListener('visibilitychange', request); lock?.release() }
  }, [on])
}

function Game({ state, act, leave, testMode }) {
  const { room, round, card, guess, players, me } = state
  const [view, setView] = useState('home') // home | pool | scores | role | director | diagnostic
  const [hidden, setHidden] = useState(false)
  const status = round?.status
  const between = !round || status === 'revealed'
  const nameOf = (id) => players.find((p) => p.id === id)?.name

  useWakeLock(status === 'setup' || status === 'active')

  const lastCard = useRef(null)
  useEffect(() => {
    if (card && card.id !== lastCard.current) { ring(); setView('home'); setHidden(false) }
    lastCard.current = card?.id ?? lastCard.current
  }, [card])
  useEffect(() => { setView('home') }, [status, round?.number])

  if (hidden) return <button className="blackout" onClick={() => setHidden(false)} aria-label="Réafficher" />

  let body
  if (view === 'diagnostic' && testMode) body = <Diagnostic state={state} />
  else if (view === 'pool') body = <Pool state={state} act={act} />
  else if (view === 'scores') body = <Scores players={players} me={me} />
  else if (view === 'role') body = <Role state={state} go={setView} />
  else if (view === 'director' && state.pool) body = <Director state={state} act={act} />
  else if (between) body = <Lobby state={state} act={act} leave={leave} />
  else if (status === 'voting') body = <Vote state={state} act={act} />
  else if (guess) body = <Guess state={state} act={act} />
  else if (card) body = <Card state={state} act={act} nameOf={nameOf} />
  else body = <Waiting state={state} />

  return (
    <>
      <header>
        <span>{me.name}</span>
        <span className="muted">{round ? `Manche ${round.number} / ${players.length}` : `Code ${room.code}`}</span>
      </header>
      {view === 'home' && card && guess === null && <p className="banner">🔔 Nouvelle carte</p>}
      {body}
      <div className="grow" />
      {view !== 'home' && <button className="btn" onClick={() => setView('home')}>Retour</button>}
      {testMode && <button className="btn" onClick={() => setView('diagnostic')}>Diagnostic (test)</button>}
      <nav>
        <button className="btn" onClick={() => setView('pool')}>Pioche</button>
        <button className="btn" onClick={() => setView('scores')}>Scores</button>
        {!between && <button className="btn" onClick={() => setView('role')}>Mon rôle</button>}
      </nav>
      <button className="btn quiet" onClick={() => { setView('home'); setHidden(true) }}>Masquer</button>
    </>
  )
}

function Lobby({ state, act, leave }) {
  const { room, round, players, me, reveal } = state
  const finished = room.status === 'finished'
  const ranking = [...players].sort((a, b) => b.score - a.score)
  const link = `${window.location.origin}${window.location.pathname}?room=${room.code}`
  return (
    <>
      {reveal && (
        <div className="card">
          <p className="muted">Le Directeur était</p>
          <h2 className="big">{players.find((p) => p.id === reveal.director)?.name}</h2>
          <p>{reveal.found ? 'Démasqué !' : 'Pas démasqué : +4'}</p>
        </div>
      )}
      {finished && <h2 className="title">Vainqueur : {ranking.filter((p) => p.score === ranking[0].score).map((p) => p.name).join(' et ')}</h2>}
      {!round && (
        <div className="card">
          <p className="muted">Code de la partie</p>
          <h2 className="big">{room.code}</h2>
          <button className="btn" onClick={() => navigator.share ? navigator.share({ url: link }).catch(() => {}) : navigator.clipboard?.writeText(link)}>Partager le lien</button>
        </div>
      )}
      <ul>
        {(round ? ranking : players).map((p) => (
          <li key={p.id}>
            <span>{p.name}</span>
            <span>
              {round && <b>{reveal?.points[p.id] > 0 ? '+' : ''}{reveal?.points[p.id] ?? 0} · {p.score} pts </b>}
              {!finished && (p.ready ? '✓' : '…')}
            </span>
          </li>
        ))}
      </ul>
      {finished ? (
        <button className="btn primary" onClick={leave}>Nouvelle soirée</button>
      ) : (
        <>
          <p className="muted center">Cartes par manche (pour tout le monde)</p>
          <div className="row">
            {[3, 5].map((n) => (
              <button key={n} className={`btn ${room.count === n ? 'selected' : ''}`} onClick={() => act('set_count', { p_count: n })}>{n}</button>
            ))}
          </div>
          <button className="btn primary" onClick={() => act('set_ready', { p_ready: !me.ready })}>
            {me.ready ? 'Prêt ✓ (annuler)' : 'Je suis prêt'}
          </button>
        </>
      )}
    </>
  )
}

function Waiting({ state }) {
  return (
    <>
      <div className="card">
        <h2 className="title">{state.round.status === 'setup' ? 'La manche se prépare' : 'Profitez de la soirée'}</h2>
        <p className="muted">{state.round.status === 'setup' ? 'Regarde ton rôle, et remplis la pioche.' : 'Ça sonnera à la prochaine carte.'}</p>
      </div>
      {state.history.length > 0 && (
        <ul>{state.history.map((h, i) => <li key={i}><span>{h.content}</span><span className="muted">{h.skipped ? 'passée' : '✓'}</span></li>)}</ul>
      )}
    </>
  )
}

// Same layout and same number of buttons for both roles.
function Role({ state, go }) {
  const director = state.role === 'director'
  const canChoose = director && state.pool
  return (
    <div className="card tall">
      <p className="muted">Tu es</p>
      <h2 className="big">{director ? 'DIRECTEUR' : 'INNOCENT'}</h2>
      <p>{director ? 'Choisis, puis fais comme si de rien.' : 'Observe et trouve le Directeur.'}</p>
      <button className="btn primary" onClick={() => go(canChoose ? 'director' : 'pool')}>Continuer</button>
    </div>
  )
}

function Pool({ state, act }) {
  const [text, setText] = useState('')
  const [kind, setKind] = useState('solo')
  const add = async () => { if (await act('add_card', { p_kind: kind, p_content: text })) setText('') }
  return (
    <>
      <h2 className="title">La pioche</h2>
      <p className="muted">Personne ne voit qui a écrit quoi.</p>
      <div className="row">
        <button className={`btn ${kind === 'solo' ? 'selected' : ''}`} onClick={() => setKind('solo')}>Défi</button>
        <button className={`btn ${kind === 'question' ? 'selected' : ''}`} onClick={() => setKind('question')}>Question</button>
      </div>
      <label htmlFor="text">Ta carte</label>
      <textarea id="text" rows={4} maxLength={300} value={text} onChange={(e) => setText(e.target.value)} />
      <button className="btn primary" disabled={!text.trim()} onClick={add}>Ajouter à la pioche</button>
      {state.my_cards.length > 0 && (
        <>
          <p className="muted">Tes cartes en attente</p>
          <ul>{state.my_cards.map((c, i) => <li key={i}>{c}</li>)}</ul>
        </>
      )}
    </>
  )
}

function Director({ state, act }) {
  const limit = state.round.limit
  const [picks, setPicks] = useState([])
  const toggle = (id) => setPicks((list) =>
    list.some((c) => c.id === id) ? list.filter((c) => c.id !== id)
      : list.length < limit ? [...list, { id, target: '', delay: 180 }] : list)
  const update = (id, patch) => setPicks((list) => list.map((c) => (c.id === id ? { ...c, ...patch } : c)))
  return (
    <>
      <h2 className="title">{picks.length} / {limit} cartes</h2>
      <p className="muted">Elles partent dans l’ordre où tu les coches.</p>
      {state.pool.map((card) => {
        const index = picks.findIndex((c) => c.id === card.id)
        const pick = picks[index]
        return (
          <div key={card.id} className={`panel ${pick ? 'on' : ''}`}>
            <button className="pick" aria-pressed={Boolean(pick)} onClick={() => toggle(card.id)}>
              <span className="tag">{pick ? `${index + 1} · ` : ''}{KIND[card.kind]}</span>
              {card.content}
            </button>
            {pick && (
              <div className="row">
                <select aria-label="Pour qui" value={pick.target} onChange={(e) => update(card.id, { target: e.target.value })}>
                  <option value="">Tous</option>
                  {state.players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                <select aria-label="Délai" value={pick.delay} onChange={(e) => update(card.id, { delay: Number(e.target.value) })}>
                  {[0.5, 1, 2, 3, 5, 8, 10, 15].map((m) => <option key={m} value={m * 60}>{m < 1 ? '30 s' : `${m} min`}</option>)}
                </select>
              </div>
            )}
          </div>
        )
      })}
      <button className="btn primary sticky" disabled={picks.length !== limit} onClick={() => act('launch_round', { p_cards: picks })}>
        Lancer la manche
      </button>
    </>
  )
}

function Card({ state, act, nameOf }) {
  const { card, me } = state
  const mine = card.target === me.id
  const canFinish = !card.target || mine
  return (
    <>
      <div className={`card tall ${mine ? 'mine' : ''}`}>
        <p className="tag">{KIND[card.kind]}</p>
        <p className="muted">{!card.target ? 'Tout le monde' : mine ? 'C’est pour toi' : `Pour ${nameOf(card.target)}`}</p>
        <h2 className="title">{card.content}</h2>
      </div>
      {canFinish && <button className="btn primary" onClick={() => act('finish_card', { p_card: card.id, p_skip: false })}>C’est fait ✓</button>}
      {mine && !me.joker_used && <button className="btn" onClick={() => act('finish_card', { p_card: card.id, p_skip: true })}>Je passe (joker)</button>}
    </>
  )
}

function Guess({ state, act }) {
  const { guess, players } = state
  const left = useSecondsLeft(guess.ends_at, state.now)
  if (guess.answered) return <div className="card"><h2 className="title">Réponse enregistrée ✓</h2><p className="muted">{left} s</p></div>
  return (
    <>
      <h2 className="title">Qui a écrit ça ? <span className="timer">{left}</span></h2>
      <p className="muted">« {guess.content} »</p>
      <div className="grid">
        {players.map((p) => <button key={p.id} className="btn" onClick={() => act('guess_author', { p_card: guess.id, p_player: p.id })}>{p.name}</button>)}
      </div>
    </>
  )
}

function Vote({ state, act }) {
  const { vote, players, me, round } = state
  const left = useSecondsLeft(round.vote_ends_at, state.now)
  const [choice, setChoice] = useState(null)
  if (vote.mine) return <div className="card"><h2 className="title">A voté ✓</h2><p className="muted">{vote.count} / {players.length}</p></div>
  return (
    <>
      <h2 className="title">Qui est le Directeur ? <span className="timer">{left}</span></h2>
      <div className="grid">
        {players.filter((p) => p.id !== me.id).map((p) => (
          <button key={p.id} className={`btn ${choice === p.id ? 'selected' : ''}`} onClick={() => setChoice(p.id)}>{p.name}</button>
        ))}
      </div>
      <button className="btn primary" disabled={!choice} onClick={() => act('vote_director', { p_player: choice })}>Voter</button>
    </>
  )
}

function Scores({ players, me }) {
  return (
    <>
      <h2 className="title">Classement</h2>
      <ul>
        {[...players].sort((a, b) => b.score - a.score).map((p, i) => (
          <li key={p.id} className={p.id === me.id ? 'on' : ''}><span>{i + 1}. {p.name}</span><b>{p.score}</b></li>
        ))}
      </ul>
    </>
  )
}


function Diagnostic({ state }) {
  return (
    <section className="panel">
      <h2 className="title">Diagnostic de la partie</h2>
      <p className="muted">Données détaillées réservées au créateur du salon.</p>
      <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: '0.75rem', maxHeight: '65vh', overflow: 'auto' }}>{JSON.stringify(state.debug ?? { message: 'Données de diagnostic indisponibles.' }, null, 2)}</pre>
    </section>
  )
}
