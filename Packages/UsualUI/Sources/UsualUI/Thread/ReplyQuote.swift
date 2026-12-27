import HermesKit
import SwiftUI

extension QuotedMessage {
    /// What Reply quotes from `item` in a chat with `agentName`; `nil` for what isn't anyone's
    /// words. Rooms quote their members themselves, to address them (`RoomPane`).
    static func reply(to item: TranscriptItem, agentName: String) -> QuotedMessage? {
        switch item.content {
        case .user(let text): QuotedMessage(author: String(localized: "You"), text: yourWords(text))
        case .assistant(let text): QuotedMessage(author: agentName, text: text)
        case .routine(let name, let output):
            QuotedMessage(author: TranscriptItem.Content.routineLabel(name), text: output)
        case .background(_, let result): QuotedMessage(author: agentName, text: result)
        default: nil
        }
    }

    /// A message of yours without the quotes it was sent with. Replying to your answer to Forge
    /// quoted "You: > Forge: …", which read as a reply to Forge's older message.
    static func yourWords(_ text: String) -> String {
        let words = split(text).text
        return words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? text : words
    }
}

/// A reply was asked for: the message box takes the keyboard, and the chip it went to shows
/// which it was. A count, not the quotes, because swiping a message already quoted changes none
/// of them, and the box stayed down.
struct QuoteAsk: Equatable {
    var count = 0
    /// Where the quote is among the chips.
    var index: Int?

    mutating func asked(_ index: Int) {
        count += 1
        self.index = index
    }
}

extension EnvironmentValues {
    @Entry var quoteAsk = QuoteAsk()
}
