#if os(macOS)
    import HermesKit
    import SwiftUI

    /// Mac chat: what the Bot says while it works (the newest line of its reasoning,
    /// `LiveActivity.thought`) stays in the conversation as reply text, under the message shown
    /// when it was said. The header says only a plain verb (`NameLine.reply`). The reasoning is
    /// live only: Hermes keeps none of it in history, so a reloaded chat no longer has it.
    ///
    /// One line per message it follows, the newest replacing the one before: Hermes clears the
    /// reasoning as the Bot moves on to its reply or a tool, and a line that came and went with
    /// it would make the chat jump.
    struct TurnThoughts: Equatable {
        private(set) var after: [Int: String] = [:]

        /// `item`: the newest message shown, which the line goes under.
        mutating func heard(_ thought: String?, after item: Int?) {
            guard let thought, let item else { return }
            after[item] = thought
        }

        mutating func forget() { after = [:] }
    }

    /// One of `TurnThoughts` in the column, as a reply's text is drawn there.
    struct ThoughtReply: View {
        let text: String
        @Environment(\.dynamicTypeSize) private var zoom

        var body: some View {
            AgentBubble { SplitReply(text: text) }
                // The room a reply keeps under it for its bar, so the reply that follows sits
                // as far below as under any reply.
                .padding(.bottom, Theme.replyBarRoom(for: zoom))
                .frame(maxWidth: .infinity, alignment: .leading)
                .testFrame("thought")
        }
    }
#endif
