let ctx

// Browsers only allow audio after a tap: called on the first touch, no dedicated button.
export function unlockSound() {
  const Audio = window.AudioContext || window.webkitAudioContext
  if (!Audio) return
  ctx ||= new Audio()
  if (ctx.state === 'suspended') ctx.resume()
}

export function ring() {
  navigator.vibrate?.([200, 100, 200])
  if (!ctx) return
  ;[660, 880].forEach((freq, i) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    const t = ctx.currentTime + i * 0.18
    osc.frequency.value = freq
    gain.gain.setValueAtTime(0.25, t)
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35)
    osc.connect(gain).connect(ctx.destination)
    osc.start(t)
    osc.stop(t + 0.36)
  })
}
