/**
 * Scoring a reply's sentences with a decision model (Settings › Labs, `ReplyShades`), through one of two
 * services and the person's own key. The page works out the questions; our server has the key and asks.
 */
export type ScoringService = 'vercel' | 'openrouter'

export const scoringServices: ReadonlyArray<{ value: ScoringService; label: string; keysAt: string }> = [
  { value: 'vercel', label: 'Vercel AI Gateway', keysAt: 'https://vercel.com/d?to=%2F%5Bteam%5D%2F~%2Fai-gateway%2Fapi-keys' },
  { value: 'openrouter', label: 'OpenRouter', keysAt: 'https://openrouter.ai/settings/keys' }
]

export const isScoringService = (value: unknown): value is ScoringService => scoringServices.some((service) => service.value === value)

/** `noul`: how likely the answer is yes. `choice`: the options share one likelihood between them. */
export type ScoringQuestion = { type: 'noul'; instructions: string } | { type: 'choice'; instructions: string; criteria: Record<string, string> }

export interface ScoringRequest {
  state: Record<string, string>
  questions: Record<string, ScoringQuestion>
}

/** What a key is tried with: as little as can be asked, and nobody's words. */
export const testRequest: ScoringRequest = {
  state: { said: 'The page is live.' },
  questions: { live: { type: 'noul', instructions: 'Is the page live?' } }
}

/** By the question's name. */
export type ScoringAnswers = Record<string, { noul?: number; probabilities?: Record<string, number> }>

/** Which services have a key on this device. The keys themselves never come back to the page. */
export type ScoringKeys = Record<ScoringService, boolean>
