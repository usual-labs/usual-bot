import Foundation
import Testing

@testable import HermesKit
@testable import UsualUI

struct CardPlacementTests {
    private func items(_ ids: [Int]) -> [TranscriptItem] {
        ids.map { TranscriptItem(id: $0, content: .assistant("\($0)")) }
    }

    @Test func cardsWithNothingAfterThemSitAtTheEndUnderTheReplyBeingWritten() {
        let items = items([0, 1, 2])
        #expect(TranscriptView.cardsIndex(in: items, after: nil) == 3)
        #expect(TranscriptView.cardsIndex(in: items, after: 2) == 3)
        #expect(TranscriptView.rows(of: items, cardsAt: 3).map(\.id) == [0, 1, 2, -1, -2])
    }

    @Test func aMessageSentWhileACardWaitsComesAfterIt() {
        // The card came after item 1; you wrote 2 and the agent answered 3.
        let items = items([0, 1, 2, 3])
        let split = TranscriptView.cardsIndex(in: items, after: 1)
        #expect(split == 2)
        #expect(TranscriptView.rows(of: items, cardsAt: split).map(\.id) == [0, 1, -2, 2, 3, -1])
    }

    @Test func cardsKeepTheirPlaceWhenTheMessageBeforeThemGoes() {
        // Undo took back items 1 and 2; an item inserted earlier keeps a newer ID.
        #expect(TranscriptView.cardsIndex(in: items([0, 3]), after: 1) == 1)
        #expect(TranscriptView.cardsIndex(in: items([0, 7, 1, 2]), after: 1) == 3)
        #expect(TranscriptView.cardsIndex(in: items([4, 5]), after: 1) == 0)
        #expect(TranscriptView.cardsIndex(in: items([0, 1]), after: -1) == 0)
    }

    /// Another Bot's message and what this Bot did for it fold into one row, and a card that came
    /// in during it shows after the whole exchange.
    @Test func anExchangeWithAnotherBotIsOneRowWithCardsAfterIt() {
        var items = items([0, 1, 2, 3, 4])
        items[1].content = .botMessage(from: "CMO", text: "Move the routines.", isNote: false)
        let exchanges = BotExchange.all(in: items)
        #expect(exchanges.map(\.items) == [1..<5])
        #expect(TranscriptView.rows(of: items, cardsAt: 5, folding: exchanges).map(\.id) == [0, 1, -1, -2])
        #expect(TranscriptView.rows(of: items, cardsAt: 3, folding: exchanges).map(\.id) == [0, 1, -1, -2])
        // A window starting inside it still shows it.
        #expect(TranscriptView.rows(of: items, cardsAt: 5, from: 3, folding: exchanges).map(\.id) == [1, -1, -2])
    }

    /// With tools hidden in Settings, the lines for tools go, and messages, routine results and
    /// another Bot's exchange stay.
    @Test func hidingToolsLeavesOnlyWhatWasSaid() {
        var items = items([0, 1, 2, 3, 4, 5, 6])
        items[1].content = .activity([])
        items[2].content = .progress(todos: [], helpers: [])
        items[3].content = .routine(name: "Inbox", output: "Nothing new.")
        items[5].content = .botMessage(from: "CMO", text: "Move the routines.", isNote: false)
        items[6].content = .activity([])
        let exchanges = BotExchange.all(in: items)
        #expect(TranscriptView.rows(of: items, cardsAt: 7, folding: exchanges).map(\.id) == [0, 1, 2, 3, 4, 5, -1, -2])
        #expect(
            TranscriptView.rows(of: items, cardsAt: 7, folding: exchanges, showingTools: false).map(\.id)
                == [0, 3, 4, 5, -1, -2])
    }

    /// In Simple a background command's notice goes: it ends the exchange before it, and leaves no
    /// row, no empty exchange and no date label of its own. The reply after it takes the date.
    @Test func simpleHidesABackgroundCommandsNoticeAndLeavesNothingBehind() {
        let yesterday = Date.now.addingTimeInterval(-86_400)
        var items = items([0, 1, 2, 3, 4])
        items[0].content = .user("Check the backups.")
        items[1].content = .botMessage(from: "CMO", text: "Move the routines.", isNote: false)
        items[3].content = .result(
            title: "./verify.sh",
            detail: "Background process proc_1 completed normally (exit code 0).\nCommand: ./verify.sh\nOutput:\nok")
        items[4].content = .assistant("All backups verified.")
        for index in 0..<3 { items[index].date = yesterday }
        items[3].date = .now
        items[4].date = .now.addingTimeInterval(5)
        let exchanges = BotExchange.all(in: items)
        #expect(exchanges.map(\.items) == [1..<3])

        let simple = TranscriptView.rows(of: items, cardsAt: 5, folding: exchanges, showingTools: false)
        #expect(simple.map(\.id) == [0, 1, 4, -1, -2])
        #expect(simple.allSatisfy { $0.items?.isEmpty != true })
        // Advanced is as it was: the notice has its own row.
        #expect(TranscriptView.rows(of: items, cardsAt: 5, folding: exchanges).map(\.id) == [0, 1, 3, 4, -1, -2])

        let dates = DateLabels.labels(for: items.filter { !$0.isToolActivity })
        #expect(dates[3] == nil)
        #expect(dates[4] != nil)
        // The notice was the newest thing, the reply not here yet: no label waits for it.
        #expect(DateLabels.labels(for: items.prefix(4).filter { !$0.isToolActivity }).keys.sorted() == [0])
        // Two replies either side of a hidden notice join, as across a hidden tool line.
        let replies = [items[4], items[3], items[4]].enumerated().map { TranscriptItem(id: $0, content: $1.content) }
        #expect(TranscriptView.joins(replies, at: 2, dates: [:], showingTools: false).above)
        #expect(!TranscriptView.joins(replies, at: 2, dates: [:], showingTools: true).above)
    }

    /// Two replies with a hidden tool line between them read as one answer; shown, the line parts them.
    @Test func repliesJoinAcrossAHiddenToolLine() {
        var items = items([0, 1, 2, 3])
        items[1].content = .activity([])
        items[3].content = .activity([])
        let hidden = TranscriptView.joins(items, at: 2, dates: [:], showingTools: false)
        #expect(hidden.above && !hidden.below)
        #expect(TranscriptView.joins(items, at: 0, dates: [:], showingTools: false).below)
        let shown = TranscriptView.joins(items, at: 2, dates: [:], showingTools: true)
        #expect(!shown.above && !shown.below)
        // A date above the second reply still parts them.
        #expect(!TranscriptView.joins(items, at: 2, dates: [2: "Today"], showingTools: false).above)
    }
}
