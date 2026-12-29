/** What's published for each native build of the iPhone app, as `Mobile/scripts/publish.mjs` left it. */

/** The one published to last first. */
export async function everyInstall(env, url) {
  const list = await env.ASSETS.fetch(new URL('/manifests/list.json', url))
  if (!list.ok) return []
  const installs = await Promise.all(
    (await list.json()).map(async ({ platform, runtime }) => {
      const published = await (await env.ASSETS.fetch(new URL(`/manifests/${platform}/${runtime}.json`, url))).json()
      return { runtime, newest: summary(published.manifest), back: published.back ? summary(published.back.manifest) : null, past: published.past ?? [] }
    })
  )
  return installs.sort((a, b) => b.newest.at.localeCompare(a.newest.at))
}

function summary(manifest) {
  const { id, createdAt, extra } = JSON.parse(manifest)
  return { id, at: extra?.returnsTo?.createdAt ?? createdAt, words: extra?.made?.words ?? '', commit: extra?.made?.commit ?? '' }
}

/** Every version phones could be on, newest first, each once. */
export function everyVersion(installs) {
  const all = new Map(installs.flatMap(({ newest, past }) => [newest, ...past]).map((version) => [version.id, version]))
  return [...all.values()].sort((a, b) => b.at.localeCompare(a.at))
}
