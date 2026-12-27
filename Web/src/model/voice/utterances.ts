/** Port of `Utterances` and `Dictation.merge` in UsualUI/Thread/Dictation.swift. */

/** The box's text with what was said after it. */
export function mergeWords(prefix: string, words: string): string {
  if (!words) return prefix
  if (!prefix) return words
  return /\s$/.test(prefix) ? prefix + words : `${prefix} ${words}`
}

/**
 * Everything said in one recording. After a pause Apple's recognizer starts a new utterance and its
 * results hold only that, so the finished ones are kept here and the current one goes after.
 */
export class Utterances {
  private done = ''
  private current = ''
  private currentEnded = false

  get text(): string {
    return mergeWords(this.done, this.current)
  }

  /** The whole text, given a result's words and whether they close an utterance. */
  adding(words: string, endsUtterance: boolean): string {
    if (!words) return this.text
    // The same words again, as the final result repeats the last utterance.
    if (words === this.current) {
      this.currentEnded ||= endsUtterance
      return this.text
    }
    if (this.currentEnded || Utterances.startsOver(words, this.current)) this.done = mergeWords(this.done, this.current)
    this.current = words
    this.currentEnded = endsUtterance
    return this.text
  }

  /**
   * Words that don't revise the current utterance but begin a new one, for when the recognizer
   * doesn't say the last one ended: much shorter, and starting with another word.
   */
  static startsOver(words: string, current: string): boolean {
    if (!current || words.length * 2 >= current.length) return false
    return firstWord(words) !== firstWord(current)
  }
}

const firstWord = (text: string) => (text.split(' ').find(Boolean) ?? '').toLowerCase().replace(/[^\p{L}]/gu, '')
