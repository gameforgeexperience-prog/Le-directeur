import assert from 'node:assert/strict'
import test from 'node:test'
import { readSimulationOptions } from '../scripts/simulation-options.mjs'

const argv = (...args) => ['node', 'simulate-game.mjs', ...args]

test('utilise quatre joueurs et deux manches par défaut', () => {
  assert.deepEqual(readSimulationOptions(argv(), {}), { playersCount: 4, roundsCount: 2 })
})

test('les arguments en ligne de commande priment sur l’environnement', () => {
  const options = readSimulationOptions(argv('--players', '6', '--rounds', '3'), {
    SIM_PLAYERS: '4',
    SIM_ROUNDS: '2',
  })
  assert.deepEqual(options, { playersCount: 6, roundsCount: 3 })
})

test('accepte les limites prises en charge', () => {
  assert.deepEqual(readSimulationOptions(argv('--players', '2', '--rounds', '1'), {}), {
    playersCount: 2,
    roundsCount: 1,
  })
  assert.deepEqual(readSimulationOptions(argv('--players', '20', '--rounds', '10'), {}), {
    playersCount: 20,
    roundsCount: 10,
  })
})

test('rejette les nombres de joueurs et de manches invalides', () => {
  assert.throws(() => readSimulationOptions(argv('--players', '1'), {}), /SIM_PLAYERS/)
  assert.throws(() => readSimulationOptions(argv('--players', '21'), {}), /SIM_PLAYERS/)
  assert.throws(() => readSimulationOptions(argv('--players', 'abc'), {}), /SIM_PLAYERS/)
  assert.throws(() => readSimulationOptions(argv('--rounds', '0'), {}), /SIM_ROUNDS/)
  assert.throws(() => readSimulationOptions(argv('--rounds', '11'), {}), /SIM_ROUNDS/)
  assert.throws(() => readSimulationOptions(argv('--rounds'), {}), /SIM_ROUNDS/)
})
