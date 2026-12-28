/** The versions someone stopped, by ID: an iPhone's screens have one of their own, a Mac version's is its number. */

/** When it was stopped, or `null`. */
export async function stoppedAt(env, id) {
  const row = await env.DB.prepare('SELECT at FROM stops WHERE id = ?').bind(id).first()
  return row ? row.at : null
}

export async function allStops(env) {
  const { results } = await env.DB.prepare('SELECT id, at FROM stops').all()
  return new Map(results.map(({ id, at }) => [id, at]))
}

export async function stop(env, id) {
  await env.DB.prepare('INSERT INTO stops (id, at) VALUES (?, ?) ON CONFLICT (id) DO NOTHING').bind(id, Date.now()).run()
}

/** A Mac version can be offered again. A phone's can't: its way back is newer than it. */
export async function offerAgain(env, id) {
  await env.DB.prepare('DELETE FROM stops WHERE id = ?').bind(id).run()
}
