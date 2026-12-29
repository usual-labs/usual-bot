/** How large a chat's words are: 18 points with 24 a line, as the SwiftUI app's, or as chosen in Settings › General. iOS's own text size grows them from there. */
import { local } from '@/lib/storage'
import { Observable, useModel } from '@/model/observable'

const key = 'chatTextSize'
export const textSteps = [
  { step: -2, label: 'Small' },
  { step: 0, label: 'Default' },
  { step: 3, label: 'Large' },
  { step: 6, label: 'Extra Large' }
] as const

export interface Letters {
  size: number
  /** From one line to the next. */
  line: number
}

export const lettersOf = (size: number): Letters => ({ size, line: Math.round(size * 1.193 + 2.5) })

class ChatText extends Observable {
  step = Math.min(6, Math.max(-2, Number(local.get(key)) || 0))
  letters = lettersOf(18 + this.step)

  choose(step: number) {
    if (step === this.step) return
    this.step = step
    this.letters = lettersOf(18 + step)
    local.set(key, String(step))
    this.changed()
  }
}

export const chatText = new ChatText()

export const useLetters = (): Letters => useModel(chatText).letters
