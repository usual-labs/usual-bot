import Foundation

extension ChatThread {
    /// The newest reply asks you to do a step on the Bot's computer, and the computer is there to
    /// open; `nil` once you skip it, send anything, or the screen goes off.
    public var computerAsk: ComputerAsk? {
        guard computerReady, let ask = sidebar.computerAsk, ask.id != skippedComputerAsk else { return nil }
        return ask
    }

    /// Puts the card away without telling the Bot. Nothing is sent.
    public func skipComputerAsk() {
        skippedComputerAsk = sidebar.computerAsk?.id
    }

    /// You did the step: tells the Bot to carry on, as Hermes's guide says to. Hand the computer
    /// back first if you hold it (`BotScreen.handBack()`).
    public func finishComputerAsk() {
        guard computerAsk != nil, canSend else { return }
        skippedComputerAsk = sidebar.computerAsk?.id
        send(String(localized: "I'm done on your computer. Please carry on."))
    }
}
