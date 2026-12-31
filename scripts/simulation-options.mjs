const option = (argv, name, fallback) => {
  const index = argv.indexOf(`--${name}`)
  return index >= 0 ? argv[index + 1] : fallback
}

export function readSimulationOptions(argv = process.argv, env = process.env) {
  const playersCount = Number(option(argv, 'players', env.SIM_PLAYERS || 4))
  const roundsCount = Number(option(argv, 'rounds', env.SIM_ROUNDS || 2))
  if (!Number.isInteger(playersCount) || playersCount < 2 || playersCount > 20) {
    throw new Error('SIM_PLAYERS doit être un nombre entier entre 2 et 20.')
  }
  if (!Number.isInteger(roundsCount) || roundsCount < 1 || roundsCount > 10) {
    throw new Error('SIM_ROUNDS doit être un nombre entier entre 1 et 10.')
  }
  return { playersCount, roundsCount }
}
