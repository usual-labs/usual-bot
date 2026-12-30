/**
 * How much each sentence of a long reply matters, from a decision model's answers: `key` lines stand out,
 * `quiet` ones step back, and the rest are between, `useful` ones a step above `plain`. The person may want
 * fewer levels than these four (`fewerLevels`).
 *
 * The questions, weights and limits below were chosen together by trying them on 26 made-up replies against
 * a reader's own marks (December 2026). A lone yes or no question found far fewer of the lines that matter
 * than having the sentences compete, so change one and measure them all.
 */
import type { ScoringAnswers, ScoringQuestion, ScoringRequest } from '@shared/scoring'
import type { Block, ReplyOutline } from '@/model/chat/shades/replyOutline'

export type Level = 'key' | 'useful' | 'plain' | 'quiet'

/** `level` when only so many are told apart: what matters most always is, then what matters least. */
export function fewerLevels(level: Level, count: 2 | 3 | 4): Level {
  if (count === 4 || level === 'key') return level
  return count === 3 && level === 'quiet' ? 'quiet' : 'plain'
}

/** Fewer sentences than this read quickly as they are. */
export const fewestSentences = 6
/** More than this wouldn't fit what the model reads at once. */
export const mostSentences = 100

/** Asked once, with the sentences as the options. */
const picks = {
  one: 'The person will read only one sentence of this reply. Which one should it be?',
  needs: 'Which sentence most needs the person to answer, decide or do something?'
}

/** Asked about each sentence. */
const yesOrNo = {
  summary: 'Would this sentence belong in a three-line summary of the reply, written for this person?',
  ask: 'Does this sentence ask the person to answer, choose, approve or do something?',
  skip: 'Could this sentence be deleted with the person losing nothing they would act on or want to know? Yes for a repeat, a pleasantry, how the work was done, or a description of something they can look at.'
}

type Scores = Record<keyof typeof picks | keyof typeof yesOrNo, number>

const isTitle = (block: Block) => block.isTitle && block.kind !== 'item' && block.under.length > 0

export function scoringRequest(outline: ReplyOutline, reply: string, asked: string): ScoringRequest {
  const { blocks, sentences } = outline
  const questions: Record<string, ScoringQuestion> = {}
  sentences.forEach(({ text, block }, index) => {
    const title = blocks[block].title
    const under = title === null ? '' : `\nIt is under the title: "${blocks[title].sentences.map((at) => sentences[at].text).join(' ')}"`
    for (const [name, words] of Object.entries(yesOrNo)) questions[`${name}_${index}`] = { type: 'noul', instructions: `${words}\n\nSentence: "${text}"${under}` }
  })
  const options = Object.fromEntries(sentences.flatMap(({ text, block }, index) => (blocks[block].isTitle && blocks[block].kind !== 'item' ? [] : [[`s${index}`, text]])))
  // A choice needs something to choose between.
  if (Object.keys(options).length > 1) for (const [name, words] of Object.entries(picks)) questions[name] = { type: 'choice', instructions: words, criteria: options }
  return { state: { person_asked: asked, assistant_replied: reply }, questions }
}

/** Each sentence's level, or `null` when the model left some out. */
export function levelsFrom(outline: ReplyOutline, answers: ScoringAnswers): Level[] | null {
  const scores: Scores[] = []
  for (let index = 0; index < outline.sentences.length; index++) {
    const [summary, ask, skip] = [answers[`summary_${index}`]?.noul, answers[`ask_${index}`]?.noul, answers[`skip_${index}`]?.noul]
    if (typeof summary !== 'number' || typeof ask !== 'number' || typeof skip !== 'number') return null
    scores.push({ summary, ask, skip, one: answers.one?.probabilities?.[`s${index}`] ?? 0, needs: answers.needs?.probabilities?.[`s${index}`] ?? 0 })
  }
  return levels(outline, scores)
}

const chance = (sum: number) => 1 / (1 + Math.exp(-sum))
const keyWeight = (score: Scores, isFirst: boolean) => chance(2.4 * score.one + 1.3 * score.needs + 2.3 * score.summary + 1.9 * score.ask - 1.7 * score.skip + (isFirst ? 1.5 : 0) - 3.2)
const quietWeight = (score: Scores) => chance(2.9 * score.skip - 2.1 * score.summary - 1.3 * score.ask - 2)

const keyFrom = 0.3
const quietFrom = 0.15
/** Lines above this nearly stood out: 40% of what's between, with 13 of the 22 lines the reader marked and `key` missed. */
const usefulFrom = 0.2
/** At most this much of a reply stands out: more, and nothing does. */
const mostKey = 0.3
/** A paragraph or a list's rest steps back once this much of it would. */
const together = 0.6
/** A list longer than this isn't choices or to-dos side by side. */
const longestChoices = 6

function levels({ blocks, sentences }: ReplyOutline, scores: Scores[]): Level[] {
  const level = sentences.map((): Level => 'plain')
  const isKey = (block: Block) => block.sentences.some((at) => level[at] === 'key')
  const own = sentences.flatMap(({ block }, index) => (isTitle(blocks[block]) ? [] : [index]))

  const strong = own
    .map((index) => ({ index, weight: keyWeight(scores[index], index === 0) }))
    .filter(({ weight }) => weight >= keyFrom)
    .sort((a, b) => b.weight - a.weight)
  // Nothing stands out, so nothing steps back either.
  if (strong.length === 0) return level
  for (const { index } of strong.slice(0, Math.max(2, Math.round(own.length * mostKey)))) level[index] = 'key'

  const lists = blocks.map((block) => block.under.map((at) => blocks[at]).filter((under) => under.kind === 'item')).filter((items) => items.length > 1)
  // Choices or to-dos side by side are marked alike: when half of a short list is, so is the rest.
  for (const items of lists.map((list) => list.filter((item) => !item.isDeep))) {
    if (items.length < 2 || items.length > longestChoices || items.filter(isKey).length / items.length < 0.5) continue
    for (const item of items) if (!isKey(item)) level[item.sentences[0]] = 'key'
  }

  for (const index of own) if (level[index] === 'plain' && quietWeight(scores[index]) >= quietFrom) level[index] = 'quiet'
  // What's left of a list or a paragraph steps back together or not at all, or it looks torn.
  const evenOut = (rest: number[], of: number) => {
    const quiet = rest.filter((at) => level[at] === 'quiet').length / (of || 1) >= together
    for (const at of rest) level[at] = quiet ? 'quiet' : 'plain'
  }
  for (const items of lists) {
    const rest = items.filter((item) => !isKey(item)).flatMap((item) => item.sentences)
    evenOut(rest, rest.length)
  }
  for (const block of blocks) if (block.kind === 'words' && !isTitle(block)) evenOut(block.sentences.filter((at) => level[at] !== 'key'), block.sentences.length)
  // Beside a line that stands out nothing steps back all the way, nor does the first unless it's only a greeting.
  for (const block of blocks) if (isKey(block)) for (const at of block.sentences) if (level[at] === 'quiet') level[at] = 'plain'
  if (level[0] === 'quiet' && scores[0].skip < 0.8) level[0] = 'plain'

  // The rest of a paragraph or a list is a step darker when its best line nearly stood out.
  const listed = new Set(lists.flat())
  for (const group of [...lists.map((items) => items.flatMap((item) => item.sentences)), ...blocks.filter((block) => !listed.has(block) && !isTitle(block)).map((block) => block.sentences)]) {
    const between = group.filter((at) => level[at] === 'plain')
    if (between.some((at) => keyWeight(scores[at], false) >= usefulFrom)) for (const at of between) level[at] = 'useful'
  }

  // A title goes with its lines.
  for (const block of blocks.filter(isTitle)) {
    const under = block.under.map((at) => blocks[at])
    const tops = under.filter((item) => !item.isDeep)
    const areHalf = (matter: (item: Block) => boolean) => tops.length > 0 && tops.filter(matter).length / tops.length >= 0.5
    const isAll = (quiet: Level) => under.every((item) => item.sentences.every((at) => level[at] === quiet))
    const follows: Level = areHalf(isKey) ? 'key' : isAll('quiet') ? 'quiet' : areHalf((item) => item.sentences.some((at) => level[at] === 'key' || level[at] === 'useful')) ? 'useful' : 'plain'
    for (const at of block.sentences) level[at] = follows
  }
  return level
}
