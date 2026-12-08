import Foundation

/// What the sidebar shows of a chat, worked out when the chat changes and kept apart from its
/// state. The sidebar reads every chat: reading their states redrew it, and worked out each
/// chat's preview again, whenever anything in any chat changed.
public struct SidebarSummary: Equatable, Sendable {
    public struct Line: Equatable, Sendable {
        public let text: String
        public let date: Date?
    }

    /// The newest message, yours or the Bot's, as one plain line; or, when the newest turn was
    /// for another Bot, a line about that exchange (`isExchange`).
    public var line: Line?
    /// The roster's preview would be this Bot's reply to another Bot, so `line` replaces it.
    public var isExchange = false
    public var isRunning = false
    /// Helpers at work; one can outlive its turn (`delegate_task` in the background).
    public var helpersRunning = 0
    public var helperRunning: Bool { helpersRunning > 0 }
    /// The newest reply asks you to do a step on the Bot's computer.
    public var computerAsk: ComputerAsk?
    /// Hidden prompts as the roster would preview them (`ThreadState.isHiddenPreview`).
    var hiddenPreviews: [String] = []

    init() {}

    init(_ state: ThreadState, forABot: Bool) {
        let items = state.items
        isRunning = state.isRunning
        helpersRunning = state.live.helpers.count(where: \.isRunning)
        hiddenPreviews = state.hiddenPreviews
        computerAsk = ComputerAsk(state)
        if forABot, let exchange = BotExchange.last(in: items) {
            isExchange = true
            line = Line(
                text: exchange.summary(running: state.isRunning),
                date: items[exchange.items].last(where: { $0.date != nil })?.date)
            return
        }
        for item in items.reversed() {
            switch item.content {
            case .user(let text), .assistant(let text):
                line = item.date.map { Line(text: RoomThread.readable(text), date: $0) }
                return
            case .pluginCard(let card):
                // As the gateway's preview of the chat says it.
                line = item.date.map { Line(text: PluginCard.preview(plugin: card.plugin), date: $0) }
                return
            default: continue
            }
        }
    }

    /// Whether the roster's preview of this chat is a hidden prompt.
    func isHiddenPreview(_ preview: String) -> Bool { hiddenPreviews.contains(preview) }
}
