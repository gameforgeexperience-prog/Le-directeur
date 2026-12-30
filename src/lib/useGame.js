import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, storageSuffix } from './supabase.js'

const CODE_KEY = `directeur-room${storageSuffix}`
const read = () => { try { return localStorage.getItem(CODE_KEY) } catch { return null } }
const write = (v) => { try { v ? localStorage.setItem(CODE_KEY, v) : localStorage.removeItem(CODE_KEY) } catch { /* private mode */ } }

async function rpc(name, args) {
  const { data, error } = await supabase.rpc(name, args)
  if (error) throw new Error(error.message)
  return data
}

async function signIn() {
  const { data } = await supabase.auth.getSession()
  if (data.session) return
  const { error } = await supabase.auth.signInAnonymously()
  if (error) throw new Error(error.message)
}

export function useGame() {
  const [code, setCode] = useState(read)
  const [state, setState] = useState(null)
  const [error, setError] = useState('')
  const channel = useRef(null)

  const refresh = useCallback(async () => {
    if (!code) return
    try {
      await signIn()
      const visibleState = await rpc('get_state', { p_code: code })
      const testMode = new URLSearchParams(window.location.search).get('test') === '1'
      let debug = null
      if (testMode) {
        try { debug = await rpc('get_debug_state', { p_code: code }) }
        catch (e) { debug = { error: e.message } }
      }
      setState({ ...visibleState, ...(testMode ? { debug } : {}) })
    } catch (e) {
      setError(e.message)
    }
  }, [code])

  // Broadcast makes changes instant; polling drives the timers and covers lost messages.
  useEffect(() => {
    if (!code || !supabase) return
    refresh()
    const ch = supabase.channel(`room-${code}`).on('broadcast', { event: 'refresh' }, refresh).subscribe()
    channel.current = ch
    const poll = setInterval(refresh, 2500)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(poll)
      document.removeEventListener('visibilitychange', refresh)
      supabase.removeChannel(ch)
    }
  }, [code, refresh])

  const act = async (name, args) => {
    setError('')
    try {
      await rpc(name, { p_room: state.room.id, ...args })
      channel.current?.send({ type: 'broadcast', event: 'refresh', payload: {} })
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
      write(next)
      setCode(next)
    } catch (e) {
      setError(e.message)
    }
  }

  const leave = () => { write(null); setCode(null); setState(null); setError('') }

  return { code, state, error, act, enter, leave }
}
