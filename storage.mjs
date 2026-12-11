import { act, createGame, restoreGame, syncClock } from './game.mjs?v=13'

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
      const before = { deliveries: state.totals.deliveries, repairs: state.totals.repairs }
      const elapsed = Math.max(0, now - state.wall)
      const ticks = syncClock(state, now)
      const error = action ? act(state, action) : ''
      result = {
        state,
        error,
        catchUp: ticks && elapsed >= 10 * 60 * 1000 ? {
          ticks,
          deliveries: state.totals.deliveries - before.deliveries,
          repairs: state.totals.repairs - before.repairs,
        } : null,
      }
      store.put(state, 'game')
    }
    transaction.oncomplete = () => resolve(result)
    transaction.onabort = () => reject(transaction.error)
  })
}
