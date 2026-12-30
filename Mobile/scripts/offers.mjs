// What phones with one native build are offered, as our service keeps it: what everyone gets (`manifest`, `signature`,
// and `back` for when it's stopped), a newer `beta` with the same three when there's one, and `past`.
// The parts are signed already, so none of this needs the key.

const summary = ({ manifest }, isBeta = false) => {
  const { id, createdAt, extra } = JSON.parse(manifest)
  return { id, at: createdAt, ...(extra.made ?? { words: '' }), ...(isBeta && { beta: true }) }
}
const answerOf = (one) => (one?.manifest ? { manifest: one.manifest, signature: one.signature, ...(one.back && { back: one.back }) } : {})
const pastOf = (before, ...replaced) => [...replaced, ...(before?.past ?? [])].slice(0, 30)
const oldBeta = (before) => (before?.beta ? [summary(before.beta, true)] : [])

/** `made` for everyone. It takes the place of a beta too, which is older. */
export const forEveryone = (before, made) => ({ ...answerOf(made), past: pastOf(before, ...oldBeta(before), ...(before?.manifest ? [summary(before)] : [])) })

/** `made` for whoever asks for betas. What everyone gets stays. */
export const asBeta = (before, made) => ({ ...answerOf(before), beta: answerOf(made), past: pastOf(before, ...oldBeta(before)) })

/** The beta for everyone, the very bytes that were tried. */
export const promoted = (before) => ({ ...answerOf(before.beta), past: pastOf(before, ...(before.manifest ? [summary(before)] : [])) })

/** Every signed answer in it. */
export const signedIn = (one) => [one, one.back, one.beta, one.beta?.back].filter((answer) => answer?.manifest)

/** Whether `made` (`extra.made`) names this commit: it has the start of it, and "with changes" is another. */
export const isMadeFrom = (answer, commit) => {
  const said = JSON.parse(answer.manifest).extra?.made?.commit
  return typeof said === 'string' && said.length >= 7 && commit.startsWith(said)
}
