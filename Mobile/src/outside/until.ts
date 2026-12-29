/** Looks until it's so, or `deadline` (ms since 1970) has passed: `false` then. */
export async function until(done: () => boolean, deadline: number, pollMs = 250): Promise<boolean> {
  while (!done()) {
    const left = deadline - Date.now()
    if (left <= 0) return false
    await new Promise((resolve) => setTimeout(resolve, Math.min(pollMs, left)))
  }
  return true
}
