/**
 * The parts of `Intl` the shared code uses and Hermes, React Native's engine, lacks. In English, as
 * the app is. Some shared files make one as they load, so without these the app doesn't start.
 */
class ListFormat {
  private readonly word: string

  constructor(_locale?: string, options: { type?: string } = {}) {
    this.word = options.type === 'disjunction' ? 'or' : 'and'
  }

  format(items: Iterable<string>): string {
    const all = [...items]
    if (all.length < 3) return all.join(` ${this.word} `)
    return `${all.slice(0, -1).join(', ')}, ${this.word} ${all.at(-1)}`
  }
}

class PluralRules {
  private readonly isOrdinal: boolean

  constructor(_locale?: string, options: { type?: string } = {}) {
    this.isOrdinal = options.type === 'ordinal'
  }

  select(count: number): string {
    if (!this.isOrdinal) return count === 1 ? 'one' : 'other'
    const [last, lastTwo] = [count % 10, count % 100]
    if (last === 1 && lastTwo !== 11) return 'one'
    if (last === 2 && lastTwo !== 12) return 'two'
    if (last === 3 && lastTwo !== 13) return 'few'
    return 'other'
  }
}

const units: Array<[string, string]> = [['-1 day', 'yesterday'], ['0 day', 'today'], ['1 day', 'tomorrow']]

class RelativeTimeFormat {
  private readonly isAuto: boolean

  constructor(_locale?: string, options: { numeric?: string } = {}) {
    this.isAuto = options.numeric === 'auto'
  }

  format(value: number, unit: string): string {
    const single = unit.replace(/s$/, '')
    const named = this.isAuto ? units.find(([key]) => key === `${value} ${single}`)?.[1] : undefined
    if (named) return named
    const size = Math.abs(value)
    const words = `${size.toLocaleString()} ${single}${size === 1 ? '' : 's'}`
    return value < 0 ? `${words} ago` : `in ${words}`
  }
}

const intl = Intl as unknown as Record<string, unknown>
intl.ListFormat ??= ListFormat
intl.PluralRules ??= PluralRules
intl.RelativeTimeFormat ??= RelativeTimeFormat
