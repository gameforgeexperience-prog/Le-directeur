import { useEffect, useRef, useState } from 'react'
import { useGame } from './lib/useGame.js'
import { supabase } from './lib/supabase.js'
import { ring, unlockSound } from './lib/sound.js'

const KIND = { question: 'QUESTION', everyone: 'DÉFI', solo: 'DÉFI' }
const RANKING_DISPLAY_MS = 7000

const targetLabel = (targets, players) =>
  targets.length === 0 ? 'Tout le monde' : targets.map((id) => players.find((p) => p.id === id)?.name).join(', ')

export default function App() {
  const game = useGame()
  const { code, state, error, leave } = game

  useEffect(() => {
    window.addEventListener('pointerdown', unlockSound)
    return () => window.removeEventListener('pointerdown', unlockSound)
  }, [])

  if (!supabase) return <Shell><p className="panel">Supabase n’est pas configuré (voir le README).</p></Shell>
  if (!code) return <Shell error={error}><Join enter={game.enter} recover={game.recover} /></Shell>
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

function Join({ enter, recover }) {
  const [name, setName] = useState('')
  const [code, setCode] = useState(() => new URLSearchParams(window.location.search).get('room') || '')
  const [recovering, setRecovering] = useState(false)
  const [token, setToken] = useState('')
  const ok = name.trim().length > 0
  return (
    <>
      <h1 className="logo">LE<br />DIRECTEUR</h1>
      <div className="grow" />
      <label htmlFor="name">Ton pseudo</label>
      <input id="name" value={name} maxLength={18} autoComplete="nickname" onChange={(e) => setName(e.target.value)} />
      <label htmlFor="code">Code de la partie (vide pour en créer une)</label>
      <input id="code" value={code} maxLength={8} autoCapitalize="characters" onChange={(e) => setCode(e.target.value.toUpperCase())} />
      {!recovering ? (
        <>
          <button className="btn primary" disabled={!ok} onClick={() => enter(name.trim(), code.trim())}>
            {code.trim() ? 'Rejoindre' : 'Créer la partie'}
          </button>
          <button className="btn small" onClick={() => setRecovering(true)}>J’ai perdu ma session · récupérer ma partie</button>
        </>
      ) : (
        <>
          <p className="muted">Saisis le code de la partie, ton pseudo et ton code personnel de récupération.</p>
          <label htmlFor="recovery-token">Code personnel de récupération</label>
          <input id="recovery-token" value={token} onChange={(e) => setToken(e.target.value.trim())} autoComplete="off" />
          <button className="btn primary" disabled={!ok || !code.trim() || token.trim().length !== 64} onClick={() => recover(code, name, token)}>Récupérer ma place</button>
          <button className="btn small" onClick={() => setRecovering(false)}>Retour</button>
        </>
      )}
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

function Game({ state, act, leave, testMode, recoveryCode, dismissRecoveryCode }) {
  const { room, round, card, guess, players, me } = state
  const [view, setView] = useState('home') // home | pool | scores | role
  const [directorPanel, setDirectorPanel] = useState(false)
  const holdTimer = useRef(null)
  const holdTriggered = useRef(false)
  const startDirectorHold = () => {
    holdTriggered.current = false
    if (holdTimer.current) clearTimeout(holdTimer.current)
    holdTimer.current = setTimeout(() => {
      if (state.role === 'director' && state.pool) {
        holdTriggered.current = true
        setDirectorPanel(true)
        setView('pool')
      }
    }, 650)
  }
  const endDirectorHold = () => { if (holdTimer.current) clearTimeout(holdTimer.current); holdTimer.current = null }
  useEffect(() => () => clearTimeout(holdTimer.current), [])
  // Kept here so an incoming card does not erase what is being written.
  const [draft, setDraft] = useState({ text: '', kind: 'solo', targets: [] })
  const status = round?.status
  const roomFinished = room.status === 'finished'
  const between = roomFinished || !round || status === 'revealed'
  const myScore = players.find((p) => p.id === me.id)?.score ?? 0

  useWakeLock(!roomFinished && (status === 'setup' || status === 'active'))

  const lastCard = useRef(null)
  const previousRound = useRef(round?.number)
  useEffect(() => {
    // Ring without leaving the pioche: someone may be writing or sending.
    if (card && card.id !== lastCard.current) { ring(); setView((v) => (v === 'pool' || v === 'role' ? v : 'home')) }
    lastCard.current = card?.id ?? lastCard.current
  }, [card])
  useEffect(() => {
    const roundChanged = previousRound.current !== round?.number
    previousRound.current = round?.number
    setDirectorPanel(false)
    if (roundChanged && round && state.role) setView('role')
    else setView('home')
  }, [status, round?.number])

  let body
  if (roomFinished) body = <Lobby state={state} act={act} leave={leave} />
  else if (view === 'pool') body = <Pool state={state} act={act} draft={draft} setDraft={setDraft} directorPanel={directorPanel} />
  else if (view === 'scores') body = <Scores players={players} me={me} code={room.code} />
  else if (view === 'role') body = <Role key={`${round?.number ?? 'lobby'}-${state.role ?? 'none'}`} state={state} onDone={() => setView('home')} />
  else if (between) body = <Lobby state={state} act={act} leave={leave} />
  else if (status === 'voting') body = <Vote state={state} act={act} />
  else if (guess) body = <Guess state={state} act={act} />
  else if (card) body = <Card key={card.id} state={state} act={act} />
  else body = <Waiting state={state} />

  return (
    <>
      {state.test && <p className="test-flag">PARTIE DE TEST</p>}
      {recoveryCode && (
        <section className="panel recovery-panel">
          <h2 className="title">Garde ton code de récupération</h2>
          <p className="muted">Si ton navigateur perd ta session, ce code te permettra de retrouver ton pseudo, ton rôle et tes points. Il ne sera plus affiché après fermeture de cet encadré.</p>
          <code className="recovery-code">{recoveryCode}</code>
          <button className="btn" onClick={() => navigator.clipboard?.writeText(recoveryCode)}>Copier mon code</button>
          <button className="btn primary" onClick={dismissRecoveryCode}>J’ai sauvegardé mon code</button>
        </section>
      )}
      <header>
        {!between && state.role ? <button className="header-player" onClick={() => setView('role')}>◉ {me.name}</button> : <span className="header-player">◉ {me.name}</span>}
        <span className="header-meta">{round ? `Manche ${round.number} · ${myScore} pts` : `Code ${room.code}`}</span>
      </header>
      {card && !between && <button className="banner" onClick={() => setView('home')}>🔔 Nouvelle carte</button>}
      {body}
      {view === 'home' && !between && <RankingPreview players={players} me={me} />}
      <div className="grow" />
      {view !== 'home' && view !== 'role' && !roomFinished && <button className="btn back-btn" onClick={() => { setView('home'); setDirectorPanel(false) }}>Retour au jeu</button>}
      {!roomFinished && <nav>
        <button className={`btn nav-btn ${view === 'home' ? 'active' : ''}`} onClick={() => { setDirectorPanel(false); setView('home') }}>🎲 Jeu</button>
        <button className={`btn nav-btn ${view === 'pool' ? 'active' : ''}`} onPointerDown={startDirectorHold} onPointerUp={endDirectorHold} onPointerLeave={endDirectorHold} onPointerCancel={endDirectorHold} onContextMenu={(e) => e.preventDefault()} onClick={() => { if (holdTriggered.current) { holdTriggered.current = false; return } setDirectorPanel(false); setView('pool') }}>✍️ Pioche</button>
      </nav>}
      {testMode && !roomFinished && <TestPanel state={state} act={act} />}
    </>
  )
}

function Lobby({ state, act, leave }) {
  const { room, round, players, me, reveal } = state
  const finished = room.status === 'finished'
  const ranking = [...players].sort((a, b) => b.score - a.score)
  const link = `${window.location.origin}${window.location.pathname}?room=${room.code}`
  const transitionRound = reveal && !finished ? round?.number : null
  const [transitionDone, setTransitionDone] = useState(false)
  useEffect(() => {
    setTransitionDone(false)
    if (transitionRound == null) return
    const id = setTimeout(() => setTransitionDone(true), RANKING_DISPLAY_MS)
    return () => clearTimeout(id)
  }, [transitionRound])
  const showReveal = reveal && (!transitionDone || finished)
  const showRanking = finished || !reveal || !transitionDone
  return (
    <>
      {showReveal && (
        <>
          <div className={`card card-enter reveal-card ${reveal.found ? 'found' : 'missed'}`}>
            <p className="muted">Le Directeur était</p>
            <h2 className="big reveal-name">{players.find((p) => p.id === reveal.director)?.name}</h2>
            <p className={`reveal-result ${reveal.found ? 'found' : 'missed'}`}>{reveal.found ? 'Démasqué !' : 'Pas démasqué : +4'}</p>
          </div>
          <h2 className="title">Classement · Manche {round.number}</h2>
        </>
      )}
      {finished && <h2 className="title card-enter">Vainqueur : {ranking.filter((p) => p.score === ranking[0].score).map((p) => p.name).join(' et ')}</h2>}
      {!round && !finished && (
        <div className="card">
          <p className="muted">Code de la partie</p>
          <h2 className="big">{room.code}</h2>
          <button className="btn" onClick={() => navigator.share ? navigator.share({ url: link }).catch(() => {}) : navigator.clipboard?.writeText(link)}>Partager le lien</button>
        </div>
      )}
      {showRanking && (
        <ul className="ranking-list">
          {(round ? ranking : players).map((p, index) => (
            <li key={p.id} className="card-enter ranking-row" style={{ animationDelay: `${index * 70}ms` }}>
              <span className="ranking-name"><span className="ranking-position">{index + 1}.</span><span>{p.name}</span></span>
              <span>
                {round && <b className="ranking-score">{reveal?.points[p.id] > 0 ? '+' : ''}{reveal?.points[p.id] ?? 0} · {p.score} pts </b>}
                {!finished && (p.ready ? '✓' : '…')}
              </span>
            </li>
          ))}
        </ul>
      )}
      {reveal && transitionDone && !finished && (
        <div className="card-back role-back role-waiting card-enter" aria-live="polite">
          <span className="card-back-brand">LE DIRECTEUR</span>
          <span className="card-back-mark">?</span>
          <span className="card-back-title">Prochaine carte de rôle</span>
          <span className="card-back-hint">{state.is_host ? 'Lance la manche quand tu es prêt' : 'En attente que tous les joueurs soient prêts'}</span>
        </div>
      )}
      {finished ? (
        <button className="btn primary" onClick={leave}>Nouvelle soirée</button>
      ) : (
        <>
          {!reveal && <p className="muted center">Cartes par manche (pour tout le monde)</p>}
          {!reveal && (
            <div className="row">
              {[3, 5].map((n) => (
                <button key={n} className={`btn ${room.count === n ? 'selected' : ''}`} onClick={() => act('set_count', { p_count: n })}>{n}</button>
              ))}
            </div>
          )}
          <button className="btn primary" onClick={() => act('set_ready', { p_ready: !me.ready })}>
            {me.ready ? 'Prêt ✓ (annuler)' : 'Je suis prêt'}
          </button>
          {reveal && transitionDone && state.is_host && (
            <button className="btn" onClick={() => act('start_next_round', {})}>Lancer la manche</button>
          )}
          {state.is_host && (
            <button className="btn quiet" onClick={() => {
              if (window.confirm('Terminer la soirée pour tout le groupe ?')) act('end_room', {})
            }}>Terminer la soirée</button>
          )}
        </>
      )}
    </>
  )
}

function Waiting({ state }) {
  return (
    <>
      <div className="card">
        <h2 className="title">{'Profitez de la soirée'}</h2>
        <p className="muted">{'Touche ton pseudo pour voir ton rôle, puis remplis la pioche.'}</p>
      </div>
      {state.history.length > 0 && (
        <ul>{state.history.map((h, i) => <li key={i}><span>{h.content}</span><span className="muted">{h.skipped ? 'passée' : '✓'}</span></li>)}</ul>
      )}
    </>
  )
}

// Same layout and same number of buttons for both roles.
function Role({ state, onDone }) {
  const [turned, setTurned] = useState(false)
  const director = state.role === 'director'
  return (
    <section className="role-stage">
      <div className={`flip-card role-flip card-enter ${turned ? 'is-turned' : ''}`}>
        <button
          type="button"
          className="flip-card-face flip-card-back card-back role-back"
          onClick={() => setTurned(true)}
          aria-label="Retourner la carte pour découvrir ton rôle"
          aria-hidden={turned}
          inert={turned}
          tabIndex={turned ? -1 : 0}
        >
          <span className="card-back-brand">LE DIRECTEUR</span>
          <span className="card-back-mark">?</span>
          <span className="card-back-title">Ta carte de rôle</span>
          <span className="card-back-hint">Manche {state.round?.number ?? '—'} · Touche pour découvrir</span>
        </button>
        <div className="flip-card-face flip-card-front" aria-hidden={!turned} inert={!turned}>
          <div className={`card role-card ${director ? 'role-director' : 'role-innocent'}`} aria-live="polite">
            <p className="muted">TON RÔLE · MANCHE {state.round?.number ?? '—'}</p>
            <div className="role-icon" aria-hidden="true">{director ? '🎭' : '🔎'}</div>
            <h2 className="big">{director ? 'DIRECTEUR' : 'INNOCENT'}</h2>
            <p>{director ? 'Garde ton rôle secret. Tes commandes restent discrètes.' : 'Observe la partie et trouve qui dirige.'}</p>
          </div>
        </div>
      </div>
      {turned && <button className="btn primary role-start card-enter" onClick={onDone}>C’est parti ✓</button>}
    </section>
  )
}

// Hidden while held is false: neighbours only see dots.
function usePeek() {
  const [open, setOpen] = useState(false)
  const stop = () => setOpen(false)
  return [open, {
    onPointerDown: () => setOpen(true), onPointerUp: stop, onPointerLeave: stop, onPointerCancel: stop,
    onKeyDown: (e) => { if (e.key === ' ' || e.key === 'Enter') setOpen(true) }, onKeyUp: stop, onBlur: stop,
    onContextMenu: (e) => e.preventDefault(),
  }]
}

function Pool({ state, act, draft, setDraft, directorPanel = false }) {
  const [tab, setTab] = useState(directorPanel ? 'cards' : 'write')
  useEffect(() => { setTab(directorPanel ? 'cards' : 'write') }, [directorPanel])
  const { text, kind, targets } = draft
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }))
  const toggle = (id) => set({ targets: targets.includes(id) ? targets.filter((t) => t !== id) : [...targets, id] })
  const add = async () => {
    if (await act('add_card', { p_kind: kind, p_content: text, p_targets: targets })) set({ text: '', targets: [] })
  }
  return (
    <>
      <div className="pool-heading">
        <h2 className="title">Pioche</h2>
        <p className="muted">{directorPanel && state.role === 'director' ? 'Espace Directeur' : 'Ajoute tes idées à la pioche'}</p>
      </div>
      <div className="row">
        <button className={`btn ${tab === 'write' ? 'selected' : ''}`} onClick={() => setTab('write')}>Écrire</button>
        {(state.role !== 'director' || directorPanel) && <button className={`btn ${tab === 'cards' ? 'selected' : ''}`} onClick={() => setTab('cards')}>{state.role === 'director' ? 'Cartes à envoyer' : 'Mes cartes'}</button>}
      </div>
      {tab === 'cards' ? (
        state.pool ? <Send state={state} act={act} /> : <MyCards cards={state.my_cards} />
      ) : (
        <>
          <div className="row">
            <button className={`btn small ${kind === 'solo' ? 'selected' : ''}`} onClick={() => set({ kind: 'solo' })}>Défi</button>
            <button className={`btn small ${kind === 'question' ? 'selected' : ''}`} onClick={() => set({ kind: 'question' })}>Question</button>
          </div>
          <p className="muted">Pour qui ?</p>
          <div className="chips">
            <button className={targets.length === 0 ? 'on' : ''} aria-pressed={targets.length === 0} onClick={() => set({ targets: [] })}>Tous</button>
            {state.players.map((p) => (
              <button key={p.id} className={targets.includes(p.id) ? 'on' : ''} aria-pressed={targets.includes(p.id)} onClick={() => toggle(p.id)}>{p.name}</button>
            ))}
          </div>
          <label htmlFor="text">Ta carte</label>
          <textarea id="text" rows={3} maxLength={300} value={text}
            autoComplete="off" autoCorrect="off" spellCheck={false} onChange={(e) => set({ text: e.target.value })} />
          <button className="btn primary" disabled={!text.trim()} onClick={add}>Glisser dans la pioche</button>
        </>
      )}
    </>
  )
}

function MyCards({ cards }) {
  const [open, peek] = usePeek()
  if (cards.length === 0) return <p className="muted center">Aucune carte en attente.</p>
  return (
    <>
      <ul>{cards.map((c, i) => <li key={i} className={open ? '' : 'secret'}>{open ? c : '••••••••••••'}</li>)}</ul>
      <button className="btn small" {...peek}>Maintiens pour relire</button>
    </>
  )
}

// Director only.
function Send({ state, act }) {
  const [delay, setDelay] = useState('random')
  const [minutes, setMinutes] = useState('20')
  const [open, peek] = usePeek()
  const seconds = delay === 'random' ? null
    : delay === 'custom' ? Math.min(60, Math.max(0, Math.round(Number(minutes) || 0))) * 60 : Number(delay)
  const { sent, pool, players, round } = state
  const full = sent.count >= round.limit
  return (
    <>
      <p className="muted">{sent.count} / {round.limit} cartes envoyées</p>
      <label htmlFor="delay">Départ</label>
      <select id="delay" value={delay} onChange={(e) => setDelay(e.target.value)}>
        <option value="0">Tout de suite</option>
        <option value="random">Surprise (30 s à 2 min)</option>
        {[3, 5, 10, 15].map((m) => <option key={m} value={m * 60}>Dans {m} min</option>)}
        <option value="custom">Autre durée…</option>
      </select>
      {delay === 'custom' && (
        <>
          <label htmlFor="minutes">Dans combien de minutes (60 max)</label>
          <input id="minutes" type="number" inputMode="numeric" min="0" max="60" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        </>
      )}
      {sent.waiting.length > 0 && (
        <>
          <ul>{sent.waiting.map((c, i) => <li key={i}><span>{open ? c : '••••••••••••'}</span><span className="muted">en route</span></li>)}</ul>
          <button className="btn small" {...peek}>Maintiens pour relire</button>
        </>
      )}
      {!full && pool.map((card) => (
        <div key={card.id} className="panel">
          <p><span className="tag">{KIND[card.kind]}</span> <span className="muted">{targetLabel(card.targets, players)}</span></p>
          <p>{card.content}</p>
          <button className="btn small" onClick={() => act('send_card', { p_card: card.id, p_delay: seconds })}>Envoyer</button>
        </div>
      ))}
    </>
  )
}

function Card({ state, act }) {
  const { card, me, players } = state
  const [turned, setTurned] = useState(false)
  const targeted = card.targets.includes(me.id)
  const mine = card.targets.length === 0 || targeted
  const question = card.kind === 'question'
  const recentHistory = (state.history ?? []).slice(0, 2).reverse()
  const targetText = card.targets.length === 0 ? 'Pour tout le groupe' : targeted ? 'C’est pour toi' : targetLabel(card.targets, players)
  const instruction = question
    ? mine ? 'Réponds à la question, puis tente de deviner l’auteur.' : 'En attendant la réponse du joueur visé.'
    : mine ? 'À toi de relever le défi.' : 'Le joueur visé doit relever le défi.'
  return (
    <section className={`challenge-stage ${turned && recentHistory.length ? 'has-history' : ''}`} aria-live="polite">
      {turned && recentHistory.length > 0 && (
        <div className="challenge-history" aria-label="Historique récent">
          {recentHistory.map((item, index) => (
            <div className="history-message" key={item.id ?? `${item.content}-${index}`}>
              <span className="history-check" aria-hidden="true">{item.skipped ? '↷' : '✓'}</span>
              <span>{item.content}</span>
            </div>
          ))}
        </div>
      )}
      <div className={`flip-card challenge-flip card-enter ${turned ? 'is-turned' : ''}`}>
        <button
          type="button"
          className="flip-card-face flip-card-back card-back challenge-back"
          onClick={() => setTurned(true)}
          aria-label="Retourner la carte pour découvrir le défi ou la question"
          aria-hidden={turned}
          inert={turned}
          tabIndex={turned ? -1 : 0}
        >
          <span className="card-back-brand">LE DIRECTEUR</span>
          <span className="card-back-mark">?</span>
          <span className="card-back-title">Une carte est tombée</span>
          <span className="card-back-hint">Touche pour la retourner</span>
        </button>
        <div className="flip-card-face flip-card-front" aria-hidden={!turned} inert={!turned}>
          <div className={`challenge-card ${question ? 'question' : 'defi'} ${mine ? 'mine' : ''}`}>
            <div className="challenge-card-top">
              <span className="tag">{KIND[card.kind]}</span>
              <span className="challenge-count">{mine ? 'À TOI DE JOUER' : 'CARTE EN COURS'}</span>
            </div>
            <div className="challenge-card-content">
              <div className="challenge-emoji" aria-hidden="true">{question ? '💬' : '🎭'}</div>
              <p className="challenge-target">{targetText}</p>
              <h2 className="challenge-text">{card.content}</h2>
              <p className="challenge-instruction">{instruction}</p>
            </div>
            <div className="challenge-card-bottom">
              <span>LE DIRECTEUR</span>
              <span>✦</span>
            </div>
          </div>
        </div>
      </div>
      {turned && (
        <div className="challenge-actions card-enter">
          {mine
            ? <button className="btn primary challenge-done" onClick={() => act('finish_card', { p_card: card.id, p_skip: false })}>{question ? 'J’ai répondu ✓' : 'C’est fait ✓'}</button>
            : <p className="muted center waiting-for-player">{question ? 'En attente de la réponse…' : 'En attente du joueur concerné…'}</p>}
          {targeted && card.targets.length === 1 && !me.joker_used && <button className="btn challenge-skip" onClick={() => act('finish_card', { p_card: card.id, p_skip: true })}>Je passe · joker</button>}
        </div>
      )}
    </section>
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
  if (vote.mine) return <div className="card card-enter vote-confirmation" aria-live="polite"><h2 className="title">A voté ✓</h2><p className="muted">{vote.count} / {players.length}</p></div>
  return (
    <>
      <h2 className="title">Qui est le Directeur ? <span className="timer">{left}</span></h2>
      <div className="grid">
        {players.filter((p) => p.id !== me.id).map((p) => (
          <button key={p.id} className={`btn vote-choice ${choice === p.id ? 'selected' : ''}`} aria-pressed={choice === p.id} onClick={() => setChoice(p.id)}>{p.name}{choice === p.id ? ' ✓' : ''}</button>
        ))}
      </div>
      <button className="btn primary" disabled={!choice} onClick={() => act('vote_director', { p_player: choice })}>Voter</button>
    </>
  )
}

function RankingPreview({ players, me }) {
  const ranking = [...players].sort((a, b) => b.score - a.score)
  return (
    <details className="ranking-preview">
      <summary>🏆 Classement · {ranking.length} joueurs</summary>
      <ol>
        {ranking.map((p, i) => <li key={p.id} className={`card-enter ranking-row ${p.id === me.id ? 'is-me' : ''}`}><span>{i + 1}. {p.name}</span><b className="ranking-score">{p.score} pts</b></li>)}
      </ol>
    </details>
  )
}

function Scores({ players, me, code }) {
  return (
    <>
      <h2 className="title">Classement</h2>
      <p className="muted center">Code pour les retardataires : <b>{code}</b></p>
      <ul>
        {[...players].sort((a, b) => b.score - a.score).map((p, i) => (
          <li key={p.id} className={`card-enter ranking-row ${p.id === me.id ? 'on' : ''}`}><span>{i + 1}. {p.name}</span><b className="ranking-score">{p.score}</b></li>
        ))}
      </ul>
    </>
  )
}

// Only rendered with ?test=1; the database refuses these actions outside a test room.
function TestPanel({ state, act }) {
  const { me, players, round } = state
  if (!state.test) {
    return (
      <section className="panel">
        <p className="muted">Mode test : à activer avant la première manche.</p>
        <button className="btn small" onClick={() => act('test_enable', {})}>Passer cette partie en test</button>
      </section>
    )
  }
  const director = state.debug?.rounds?.at(-1)?.director
  return (
    <details className="panel">
      <summary>Outils de test · tu joues {me.name}</summary>
      <p className="muted">Directeur : {round ? director ?? '…' : 'pas encore tiré'}</p>
      <div className="chips">
        {players.map((p) => (
          <button key={p.id} className={p.id === me.id ? 'on' : ''} onClick={() => act('test_play_as', { p_player: p.id })}>{p.name}</button>
        ))}
      </div>
      <button className="btn small" onClick={() => act('test_add_player', {})}>+ Joueur fictif</button>
      <button className="btn small" onClick={() => act('test_action', { p_what: 'bots' })}>Faire jouer les fictifs</button>
      <button className="btn small" onClick={() => act('test_action', { p_what: 'finish' })}>Valider la carte</button>
      <button className="btn small" onClick={() => act('test_action', { p_what: 'skip' })}>Passer l’attente</button>
      <details>
        <summary>Tous les secrets</summary>
        <pre className="debug">{JSON.stringify(state.debug ?? {}, null, 2)}</pre>
      </details>
    </details>
  )
}
