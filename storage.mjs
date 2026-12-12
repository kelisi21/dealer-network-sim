import { act, createGame, restoreGame, syncClock, MAX_IDLE_MS } from './game.mjs?v=15'

const database = new Promise((resolve, reject) => {
  const request = indexedDB.open('my-dealership', 1)
  request.onupgradeneeded = () => request.result.createObjectStore('progress')
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

export async function loadGame(action, now = Date.now()) {
  const db = await database
  // A read-write transaction serializes multiple tabs, including catch-up and player actions.
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('progress', 'readwrite')
    const store = transaction.objectStore('progress')
    const request = store.get('game')
    let result
    request.onsuccess = () => {
      const state = request.result ? restoreGame(request.result) : createGame(now)
      const before = { ...state.totals, cash: state.cash, badges: Object.keys(state.badges) }
      const elapsed = Math.max(0, now - state.wall)
      const ticks = syncClock(state, now)
      // Compute before applying the player's first action after returning.
      const received = state.totals.revenue - before.revenue
      const catchUp = ticks && elapsed >= 10 * 60 * 1000 ? {
        minutes: Math.floor(elapsed / 60000),
        capped: elapsed > MAX_IDLE_MS,
        ticks, received, spent: before.cash + received - state.cash,
        deliveries: state.totals.deliveries - before.deliveries,
        repairs: state.totals.repairs - before.repairs,
        badges: Object.keys(state.badges).filter(id => !before.badges.includes(id)),
      } : null
      const error = action ? act(state, action) : ''
      result = { state, error, catchUp }
      store.put(state, 'game')
    }
    transaction.oncomplete = () => resolve(result)
    transaction.onabort = () => reject(transaction.error)
  })
}
