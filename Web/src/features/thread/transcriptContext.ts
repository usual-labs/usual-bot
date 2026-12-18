/** What a conversation hands down to its rows without passing it through each one. */
import { createContext } from 'react'

/** The messages to other Bots in this chat still waiting for an answer (`ChatThread.waitingAsks`). */
export const WaitingAsksContext = createContext<ReadonlySet<string>>(new Set())
