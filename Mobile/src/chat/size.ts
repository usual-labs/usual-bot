/** How large a chat's words are: 18 points with 24 a line, as the SwiftUI app's. iOS's own text size grows them from there. */
export interface Letters {
  size: number
  /** From one line to the next. */
  line: number
}

export const lettersOf = (size: number): Letters => ({ size, line: Math.round(size * 1.193 + 2.5) })

const letters = lettersOf(18)

export const useLetters = (): Letters => letters
