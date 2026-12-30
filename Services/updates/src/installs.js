/** What's published for each native build of the iPhone app, as `Mobile/scripts/publish.mjs` left it. */

/** Each one's answers, already signed. */
async function everyAnswer(env, url) {
  const list = await env.ASSETS.fetch(new URL('/manifests/list.json', url))
  if (!list.ok) return []
  return Promise.all((await list.json()).map(async ({ platform, runtime }) => ({ runtime, published: await (await env.ASSETS.fetch(new URL(`/manifests/${platform}/${runtime}.json`, url))).json() })))
}

/** `/published`: all of it, for a Mac that's about to publish (`live.mjs`). Phones are told the same, one build at a time. */
export async function everyPublished(request, env) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Use GET', { status: 405, headers: { allow: 'GET, HEAD' } })
  const answers = await everyAnswer(env, new URL(request.url))
  return Response.json(answers.map(({ published }) => published), { headers: { 'cache-control': 'no-store' } })
}

/** The one published to last first. */
export async function everyInstall(env, url) {
  const installs = (await everyAnswer(env, url)).map(({ runtime, published }) => ({
    runtime,
    // `null` while only a beta is out for it.
    newest: published.manifest ? summary(published.manifest) : null,
    back: published.back ? summary(published.back.manifest) : null,
    beta: published.beta ? { newest: { ...summary(published.beta.manifest), beta: true }, back: published.beta.back ? summary(published.beta.back.manifest) : null } : null,
    past: published.past ?? []
  }))
  const at = ({ newest, beta }) => (newest ?? beta.newest).at
  return installs.sort((a, b) => at(b).localeCompare(at(a)))
}

function summary(manifest) {
  const { id, createdAt, extra } = JSON.parse(manifest)
  return { id, at: extra?.returnsTo?.createdAt ?? createdAt, words: extra?.made?.words ?? '', commit: extra?.made?.commit ?? '' }
}

/** Every version phones could be on, newest first, each once. */
export function everyVersion(installs) {
  const all = new Map(installs.flatMap(({ newest, beta, past }) => [...(beta ? [beta.newest] : []), ...(newest ? [newest] : []), ...past]).map((version) => [version.id, version]))
  return [...all.values()].sort((a, b) => b.at.localeCompare(a.at))
}
