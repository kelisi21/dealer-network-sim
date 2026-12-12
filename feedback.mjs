import { BADGES } from './career.mjs?v=1'

const soundKey = 'my-dealership-sound'
let enabled = false
let audio
try { enabled = localStorage.getItem(soundKey) === 'on' } catch {}

export const soundEnabled = () => enabled

// Audio is opt-in and only unlocked by a user gesture.
export function unlockSound() {
  if (!enabled || !window.AudioContext) return
  audio ??= new AudioContext()
  if (audio.state === 'suspended') audio.resume().catch(() => {})
}

export function toggleSound() {
  enabled = !enabled
  try { localStorage.setItem(soundKey,enabled ? 'on' : 'off') } catch {}
  if (enabled) {
    unlockSound()
    chime([440,660])
  } else if (audio) audio.suspend().catch(() => {})
}

function chime(notes, vehicle = false) {
  if (!enabled || !audio || document.hidden) return
  for (const [i,note] of notes.entries()) {
    const tone = audio.createOscillator()
    const volume = audio.createGain()
    const start = audio.currentTime + i*.085
    const end = start + (vehicle ? .7 : .22)
    tone.type = vehicle ? 'triangle' : 'sine'
    tone.frequency.setValueAtTime(note,start)
    if (vehicle) tone.frequency.exponentialRampToValueAtTime(note*1.6,end)
    volume.gain.setValueAtTime(.0001,start)
    volume.gain.exponentialRampToValueAtTime(.038,start+(vehicle ? .2 : .012))
    volume.gain.exponentialRampToValueAtTime(.0001,end)
    tone.connect(volume).connect(audio.destination)
    tone.start(start)
    tone.stop(end)
  }
}

let timer
export function transactionFeedback(previous, state, action, money) {
  const fresh = state.events.filter(e => e.id > previous.sequence)
  const badges = Object.keys(state.badges).filter(key => previous.badges[key] === undefined)
  const received = state.totals.revenue - previous.totals.revenue
  const paid = previous.cash + received - state.cash
  const labels = []
  if (received) labels.push('收款 +' + money(received))
  if (paid) labels.push('扣款 −' + money(paid))
  if (badges.length) labels.push('达成 · ' + badges.map(key => BADGES[key].title).join('、'))
  if (labels.length) {
    const notice = document.getElementById('cash-change')
    notice.textContent = labels.join('　')
    notice.hidden = false
    clearTimeout(timer)
    timer = setTimeout(() => { notice.hidden = true },4200)
  }
  if (badges.length) chime([523,659,784])
  else if (received) chime([659,880])
  else if (action && action.type !== 'pause') chime([392,523])
  else if (fresh.some(e => ['intake','testOut','stockArrive','deliveryStart'].includes(e.visual?.kind))) chime([70],true)
}
