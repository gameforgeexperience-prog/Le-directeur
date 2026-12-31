import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, storageSuffix } from './supabase.js'

const CODE_KEY = `directeur-room${storageSuffix}`
const tokenKey = (roomCode) => `directeur-recovery-${String(roomCode).toUpperCase()}${storageSuffix}`
const read = (key) => { try { return localStorage.getItem(key) } catch { return null } }
const write = (key, value) => {
  try {
    if (value) localStorage.setItem(key, value)
    else localStorage.removeItem(key)
  } catch { /* Storage may be unavailable in private/restricted browsing. */ }
}
const makeRecoveryToken = () => {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

// Avoid two tabs/components starting anonymous sign-in at the same time.
let signInPromise = null

async function rpc(name, args) {
  if (!supabase) throw new Error('Connexion Supabase indisponible. Vérifie la configuration de l’application.')
  const { data, error } = await supabase.rpc(name, args)
  if (error) throw new Error(error.message)
  return data
}

async function signIn() {
  if (!supabase) throw new Error('Connexion Supabase indisponible. Vérifie la configuration de l’application.')
  const { data, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw new Error(sessionError.message)
  if (data.session) return

  if (!signInPromise) {
    signInPromise = supabase.auth.signInAnonymously()
      .then(({ error }) => {
        if (error) throw new Error(error.message)
      })
      .finally(() => { signInPromise = null })
  }
  await signInPromise
}

export function useGame() {
  const [code, setCode] = useState(() => read(CODE_KEY))
  const [state, setState] = useState(null)
  const [error, setError] = useState('')
  const [recoveryCode, setRecoveryCode] = useState('')
  const channel = useRef(null)
  const refreshSequence = useRef(0)

  const refresh = useCallback(async () => {
    if (!code || !supabase) return
    const sequence = ++refreshSequence.current
    try {
      await signIn()
      const visibleState = await rpc('get_state', { p_code: code })
      const testMode = new URLSearchParams(window.location.search).get('test') === '1'
      let debug = null
      if (testMode) {
        try { debug = await rpc('get_debug_state', { p_code: code }) }
        catch (e) { debug = { error: e.message } }
      }
      if (sequence === refreshSequence.current) {
        setState({ ...visibleState, ...(testMode ? { debug } : {}) })
        setError('')
      }
    } catch (e) {
      if (sequence === refreshSequence.current) setError(e.message)
    }
  }, [code])

  useEffect(() => {
    if (!code || !supabase) return
    let disposed = false
    const ch = supabase
      .channel(`room-${code}`)
      .on('broadcast', { event: 'refresh' }, () => { if (!disposed) refresh() })
      .subscribe()
    channel.current = ch
    refresh()
    const poll = setInterval(() => { if (!disposed) refresh() }, 2500)
    const onVisibilityChange = () => {
      if (!document.hidden && !disposed) refresh()
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      disposed = true
      refreshSequence.current += 1
      clearInterval(poll)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      if (channel.current === ch) channel.current = null
      supabase.removeChannel(ch)
    }
  }, [code, refresh])

  const act = async (name, args = {}) => {
    setError('')
    if (!state?.room?.id) {
      setError('La partie n’est pas encore chargée. Réessaie dans un instant.')
      return false
    }
    try {
      await rpc(name, { p_room: state.room.id, ...args })
      try { await channel.current?.send({ type: 'broadcast', event: 'refresh', payload: {} }) }
      catch { /* Polling and the local refresh remain as fallback. */ }
      await refresh()
      return true
    } catch (e) {
      setError(e.message)
      return false
    }
  }

  const enter = async (nickname, joinCode) => {
    setError('')
    try {
      await signIn()
      const next = joinCode
        ? await rpc('join_room', { p_code: joinCode, p_nickname: nickname })
        : await rpc('create_room', { p_nickname: nickname })
      // Always issue a fresh token for this membership. Reusing a room-wide local token
      // could assign the same recovery secret to two different players on one browser.
      const token = makeRecoveryToken()
      await rpc('set_player_recovery_token', { p_code: next, p_token: token })
      write(tokenKey(next), token)
      write(CODE_KEY, next)
      setRecoveryCode(token)
      setState(null)
      setCode(next)
    } catch (e) {
      setError(e.message)
    }
  }

  const recover = async (roomCode, nickname, token) => {
    setError('')
    try {
      await signIn()
      const next = await rpc('recover_player', {
        p_code: roomCode.trim().toUpperCase(),
        p_nickname: nickname.trim(),
        p_token: token.trim().toLowerCase(),
      })
      write(tokenKey(next), token.trim().toLowerCase())
      write(CODE_KEY, next)
      setRecoveryCode('')
      setState(null)
      setCode(next)
    } catch (e) {
      setError(e.message)
    }
  }

  const dismissRecoveryCode = () => setRecoveryCode('')
  const leave = () => {
    write(CODE_KEY, null)
    refreshSequence.current += 1
    setCode(null)
    setState(null)
    setError('')
    setRecoveryCode('')
  }

  return { code, state, error, act, enter, recover, leave, recoveryCode, dismissRecoveryCode }
}
