/**
 * Port of HermesKit/Chat/ModelName.swift: a model ID as people say it. `claude-sonnet-5-5` reads
 * "Claude Sonnet 5.5", `openai/gpt-5.1` "GPT-5.1". Only the families below; any other ID shows as it
 * is, minus its vendor folder, since a guess at a name could name the wrong model. An ID with
 * capitals is already a name ("Hermes-4-405B").
 */
export function modelName(id: string): string {
  const short = id.split('/').filter(Boolean).pop() ?? id
  if (short !== short.toLowerCase()) return short
  // A dated snapshot or "latest" names the same model.
  const parts = short.split('-').filter((part) => part !== 'latest' && !/^\d{8}$/.test(part))
  const family = parts[0]
  if (family === undefined) return short
  if (family === 'gpt') {
    // "gpt-5.1-codex-mini" reads "GPT-5.1 Codex Mini".
    if (parts.length < 2) return 'GPT'
    return [`GPT-${parts[1]}`, ...parts.slice(2).map(capitalized)].join(' ')
  }
  if (['claude', 'gemini', 'grok', 'llama', 'mistral', 'kimi'].includes(family)) return words(parts)
  return short
}

/** Words capitalized, and runs of one- or two-digit numbers joined into a version. */
function words(parts: string[]): string {
  const out: string[] = []
  let version: string[] = []
  const flush = () => {
    if (version.length > 0) out.push(version.join('.'))
    version = []
  }
  for (const part of parts) {
    if (/^\d{1,2}$/.test(part)) {
      version.push(part)
    } else {
      flush()
      out.push(/^\d/.test(part) ? part : capitalized(part))
    }
  }
  flush()
  return out.join(' ')
}

const capitalized = (word: string) => word.slice(0, 1).toUpperCase() + word.slice(1)
