/** The Simple or the Advanced view, in Settings › General and "You're in". */
import { chatPreferences } from '@/features/settings/chatPreferences'
import { watch } from '@/model/watch/watch'
import { choices } from '../kit/more'

/** As rows to spread into a group. The page follows `useChatPreferences()`. */
export const viewRows = () =>
  choices({
    value: chatPreferences.advancedView ? 'advanced' : 'simple',
    options: [
      { value: 'simple', label: 'Simple', detail: 'What your Bots say, and what they need from you.' },
      { value: 'advanced', label: 'Advanced', detail: 'Also commands, tool steps, branches, models and tokens.' }
    ],
    onChange: (view) => {
      watch('view.chosen', { view })
      chatPreferences.set('advancedView', view === 'advanced')
    }
  })
