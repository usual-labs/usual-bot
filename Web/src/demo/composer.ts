/**
 * The demo's message box: Atlas's chat has a reply started, words picked from Atlas's last answer
 * with your question to them, waiting above the box with the draft, so the quote chips show. The
 * rest the box shows (queue, steer, the model and context) comes from the chats' own demo state.
 */
import { quoteOfSelection } from '@/features/composer/quotes'
import { registerDemo } from '@/demo/registry'

registerDemo((model, { scene }) => {
  if (scene !== 'work') return
  const items = model.existingThread('atlas')?.state.items ?? []
  const answer = items.findLast((item) => item.content.kind === 'assistant')
  if (answer?.content.kind !== 'assistant') return
  // The answer's first sentence, as if picked with the mouse.
  const sentence = answer.content.text.split(/(?<=[.!?])\s/)[0].replace(/[*_`#]/g, '').trim()
  if (sentence === '') return
  model.drafts.setQuotes('atlas', [quoteOfSelection('Atlas', sentence, null, 'How sure are you about this?')])
})
