// The admin logs out after an hour nobody uses it. The time of the last use is kept in the
// browser, so every open tab agrees and a tab reopened the next day logs out too.

const KEY = "jj-admin-active";
export const IDLE_LIMIT = 60 * 60 * 1000;
/** How long the warning shows before logging out. */
export const IDLE_WARNING = 60 * 1000;

// Private windows can refuse storage; then each tab keeps its own time.
let fallback = 0;

export function markActive() {
  fallback = Date.now();
  try {
    localStorage.setItem(KEY, String(fallback));
  } catch {}
}

/** When the admin was last used in this browser, or 0. */
export function lastActive() {
  try {
    return Number(localStorage.getItem(KEY)) || fallback;
  } catch {
    return fallback;
  }
}
