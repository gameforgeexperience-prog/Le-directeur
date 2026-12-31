#!/usr/bin/env node
import { createClient } from '@supabase/supabase-js'

const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY
const option = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? process.argv[index + 1] : fallback
}
const playersCount = Number(option('players', process.env.SIM_PLAYERS || 4))
const roundsCount = Number(option('rounds', process.env.SIM_ROUNDS || 2))

if (!url || !key) {
  console.error('Configuration manquante : renseigne VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY dans .env.local.')
  process.exit(1)
}
if (!Number.isInteger(playersCount) || playersCount < 2 || playersCount > 20) {
  console.error('SIM_PLAYERS doit être un nombre entier entre 2 et 20.')
  process.exit(1)
}
if (!Number.isInteger(roundsCount) || roundsCount < 1 || roundsCount > 10) {
  console.error('SIM_ROUNDS doit être un nombre entier entre 1 et 10.')
  process.exit(1)
}

const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
})
const checks = []
let roomId
let roomCode
let hostId

function report(name, detail = 'OK') {
  checks.push({ name, detail })
  console.log(`✓ ${name} — ${detail}`)
}
function fail(message) {
  throw new Error(message)
}
async function rpc(name, args = {}) {
  const { data, error } = await supabase.rpc(name, args)
  if (error) fail(`${name} : ${error.message}`)
  return data
}
async function state() {
  return rpc('get_state', { p_code: roomCode })
}
async function impersonate(playerId) {
  await rpc('test_play_as', { p_room: roomId, p_player: playerId })
}
async function forceBots() {
  await rpc('test_action', { p_room: roomId, p_what: 'bots' })
}
async function fastForward() {
  await rpc('test_action', { p_room: roomId, p_what: 'skip' })
}

try {
  const { error: authError } = await supabase.auth.signInAnonymously()
  if (authError) fail(`Connexion anonyme impossible : ${authError.message}`)

  roomCode = await rpc('create_room', { p_nickname: 'Simulateur' })
  let current = await state()
  roomId = current.room.id
  hostId = current.me.id
  await rpc('test_enable', { p_room: roomId })
  for (let i = 1; i < playersCount; i++) {
    await rpc('test_add_player', { p_room: roomId })
  }
  current = await state()
  if (current.players.length !== playersCount) {
    fail(`Nombre de joueurs incorrect : ${current.players.length} au lieu de ${playersCount}`)
  }
  report('Création de la partie', `${playersCount} joueurs (code ${roomCode})`)

  await forceBots()
  await rpc('set_ready', { p_room: roomId, p_ready: true })
  current = await state()
  if (!current.round || current.round.status !== 'active') {
    fail('La première manche ne démarre pas après que tout le monde est prêt.')
  }
  report('Démarrage de la manche 1', 'tirage du Directeur effectué')

  for (let roundIndex = 1; roundIndex <= roundsCount; roundIndex++) {
    current = await state()
    const debug = await rpc('get_debug_state', { p_code: roomCode })
    const debugRound = debug.rounds?.at(-1)
    const directorNickname = debugRound?.director
    const directorId = debug.players?.find((p) => p.pseudo === directorNickname)?.id
    if (!directorId) fail(`Directeur introuvable pour la manche ${roundIndex}`)

    const innocent = current.players.find((p) => p.id !== directorId)
    if (!innocent) fail('Impossible de trouver un innocent pour vérifier la confidentialité.')
    await impersonate(innocent.id)
    const innocentState = await state()
    if (innocentState.pool != null || innocentState.sent != null) {
      fail('Confidentialité : un innocent reçoit la pioche complète ou les cartes envoyées.')
    }
    await impersonate(directorId)
    const directorState = await state()
    if (!Array.isArray(directorState.pool)) {
      fail('Le Directeur ne reçoit pas la pioche.')
    }
    report(`Confidentialité manche ${roundIndex}`, 'pioche masquée aux innocents, visible au Directeur')

    const limit = directorState.round.limit
    let sent = 0
    while (sent < limit) {
      await forceBots()
      const refreshed = await state()
      if (!Array.isArray(refreshed.pool) || refreshed.pool.length === 0) {
        fail(`Aucune proposition disponible pour envoyer la carte ${sent + 1} de la manche ${roundIndex}`)
      }
      const proposal = refreshed.pool[0]
      await rpc('send_card', { p_room: roomId, p_card: proposal.id, p_delay: 0 })
      await rpc('test_action', { p_room: roomId, p_what: 'finish' })
      await forceBots()
      await fastForward()
      sent++
    }

    // The last fastForward inside the card loop already ticks the game.
    // Calling it again would also fast-forward the 60-second voting deadline,
    // making the round become revealed before the simulator can inspect voting.
    current = await state()
    if (current.round.status !== 'voting') {
      fail(`La manche ${roundIndex} n'atteint pas le vote (statut : ${current.round.status})`)
    }
    report(`Cartes manche ${roundIndex}`, `${sent}/${limit} cartes envoyées et terminées`)

    await forceBots()
    await impersonate(hostId)
    current = await state()
    const voteTarget = current.players.find((p) => p.id !== hostId)
    if (!voteTarget) fail('Aucun joueur disponible pour le vote du simulateur.')
    await rpc('vote_director', { p_room: roomId, p_player: voteTarget.id })
    current = await state()
    if (current.round.status !== 'revealed') {
      await fastForward()
      current = await state()
    }
    if (current.round.status !== 'revealed') {
      fail(`Le vote ne termine pas la manche ${roundIndex} (statut : ${current.round.status})`)
    }
    report(`Vote manche ${roundIndex}`, 'votes fictifs enregistrés et Directeur révélé')

    if (roundIndex < roundsCount) {
      await forceBots()
      // Bots are marked ready by the test helper; the host must use the
      // real readiness RPC to trigger the next round, just like the app.
      await impersonate(hostId)
      await rpc('set_ready', { p_room: roomId, p_ready: true })
      current = await state()
      if (current.round?.number !== roundIndex + 1 || current.round.status !== 'active') {
        fail(`Impossible de démarrer la manche ${roundIndex + 1}`)
      }
      report(`Passage à la manche ${roundIndex + 1}`)
    }
  }

  await impersonate(hostId)
  await rpc('end_room', { p_room: roomId })
  current = await state()
  if (current.room.status !== 'finished') fail('La partie ne passe pas à l’état terminée.')
  report('Fin de partie', 'statut terminé confirmé')
  console.log(`\nSimulation réussie : ${checks.length} vérifications. Code de partie : ${roomCode}`)
} catch (error) {
  console.error(`\nÉCHEC DE LA SIMULATION : ${error.message}`)
  if (roomCode) console.error(`Partie de test conservée pour inspection : ${roomCode}`)
  process.exitCode = 1
}
