/** @typedef {() => void} SessionExpireListener */

/** @type {Set<SessionExpireListener>} */
const listeners = new Set();

/** Register a callback invoked when the API session is cleared after failed refresh. */
export function onSessionExpired(listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Notify AuthContext / navigation that tokens were cleared and the user must sign in again. */
export function notifySessionExpired() {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      // Listeners must not break token cleanup.
    }
  }
}
