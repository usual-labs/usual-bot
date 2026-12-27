/** What's typed: the chat's draft, or the message being rewritten. */
import type { ComposerState } from '@/features/composer/composerState'
import type { DraftEntry } from '@/model/drafts'
import type { Observable } from '@/model/observable'

export interface BoxText {
  /** Another one is other words: what listens to the box starts over. */
  key: string
  model: Observable
  read: () => string
  write: (text: string) => void
}

export const draftText = (chat: string, draft: DraftEntry): BoxText => ({ key: chat, model: draft, read: () => draft.text, write: (text) => draft.setText(text) })

export const editText = (chat: string, composer: ComposerState): BoxText => ({ key: `${chat} edit`, model: composer, read: () => composer.editText, write: (text) => composer.setEditText(text) })
