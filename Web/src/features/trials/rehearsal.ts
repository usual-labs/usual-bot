/** Trial 14 on the Mac: the move from the Mac app's files, run on made-up ones in memory. Nothing is read or written. */
import { moveOver } from '@/model/watch/moveOver'
import { sampleFiles } from '@/model/watch/moveOverSample'
import { safeWords, stopwatch, watch } from '@/model/watch/watch'

/** A few chats, then as many as a busy year leaves. */
const sizes = [3, 400]

/** What happened, a line for each size. */
export async function rehearseMove(clock: () => number = () => performance.now()): Promise<string[]> {
  const words: string[] = []
  for (const chats of sizes) {
    try {
      const files = await sampleFiles(chats)
      const ms = stopwatch(clock)
      const { counts, left } = await moveOver(files)
      const took = ms()
      watch('move.rehearsed', { ms: took, chats, ...counts, left: left.length })
      words.push(`${counts.gateways} gateways, ${counts.drafts} drafts, ${counts.quotes} quotes, ${counts.unsent} unsent messages, ${counts.pins} pins and ${counts.settings} settings moved in ${took} ms`)
    } catch (error) {
      watch('problem.move', { words: safeWords(error), chats })
      words.push('The rehearsal failed. The log says why.')
    }
  }
  return words
}
