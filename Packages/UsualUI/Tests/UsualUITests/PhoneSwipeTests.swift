import Foundation
import Testing

@testable import HermesKit
@testable import UsualUI

/// iPhone's swipe to reply: when the pan begins, what it replies to, and what the quote says.
@MainActor
struct PhoneSwipeTests {
    /// A finger's speed at `degrees` from the horizontal, to the right and up.
    private func velocity(_ degrees: Double, speed: Double = 600) -> CGPoint {
        let radians = degrees * .pi / 180
        return CGPoint(x: speed * cos(radians), y: -speed * sin(radians))
    }

    @Test func aSwipeBeginsUpToAbout34DegreesAndScrollingPastIt() {
        for degrees in [0.0, 10, 25, 33] {
            #expect(PhoneSwipe.outcome(velocity: velocity(degrees), direction: .right, scrollerTakes: false) == .begins)
        }
        // The chat scrolling up or down never replies.
        for degrees in [35.0, 45, 60, 75, 90] {
            #expect(PhoneSwipe.outcome(velocity: velocity(degrees), direction: .right, scrollerTakes: false) == .angle)
        }
    }

    @Test func aReplyIsOnlyToTheRight() {
        #expect(
            PhoneSwipe.outcome(velocity: CGPoint(x: -600, y: 0), direction: .right, scrollerTakes: false) == .direction)
        #expect(PhoneSwipe.outcome(velocity: CGPoint(x: -600, y: 0), direction: .left, scrollerTakes: false) == .begins)
        #expect(
            PhoneSwipe.outcome(velocity: CGPoint(x: 600, y: 0), direction: .right, scrollerTakes: true) == .scroller)
    }

    /// A table at its leading edge has nowhere to go to the right: the swipe is a reply. On
    /// `main` any table wider than the screen kept it, so a table's whole width replied to nothing.
    @Test func aTableKeepsASwipeRightOnlyWhileItCanScrollBack() {
        #expect(!PhoneSwipe.scrollerTakes(.right, contentWidth: 600, width: 330, offset: 0))
        #expect(PhoneSwipe.scrollerTakes(.right, contentWidth: 600, width: 330, offset: 40))
        // An inset at the start: the leading edge is a negative offset.
        #expect(!PhoneSwipe.scrollerTakes(.right, contentWidth: 600, width: 330, offset: -12, leadingInset: 12))
        // A code block that fits doesn't scroll at all.
        #expect(!PhoneSwipe.scrollerTakes(.right, contentWidth: 300, width: 330, offset: 0))
        // To the left, for the times, a wide one keeps it as before.
        #expect(PhoneSwipe.scrollerTakes(.left, contentWidth: 600, width: 330, offset: 0))
        #expect(PhoneSwipe.scrollerTakes(.left, contentWidth: 600, width: 330, offset: 270))
    }

    @Test func theScreensEdgeSwipeBackDoesntWaitForAReply() {
        #expect(PhoneSwipe.waits(otherIsPan: true, otherIsScreenEdge: false, otherIsSideways: false))
        #expect(!PhoneSwipe.waits(otherIsPan: true, otherIsScreenEdge: true, otherIsSideways: false))
        #expect(!PhoneSwipe.waits(otherIsPan: true, otherIsScreenEdge: false, otherIsSideways: true))
        #expect(!PhoneSwipe.waits(otherIsPan: false, otherIsScreenEdge: false, otherIsSideways: false))
    }

    /// A routine's report and a background task's result are drawn as the Bot's bubbles, with Reply
    /// in their menu; on `main` a swipe on them did nothing, and Reply on a result did nothing.
    @Test func theBotsReportsSwipeToReplyAndQuoteTheirWords() throws {
        let result = TranscriptItem(
            id: 1, content: .background(task: "Check the backups", result: "All three backups finished."))
        let report = TranscriptItem(id: 2, content: .routine(name: "Pricing watch", output: "Northwind cut its price."))
        let tool = TranscriptItem(id: 3, content: .activity([]))
        #expect(result.swipesToReplyOnPhone)
        #expect(report.swipesToReplyOnPhone)
        #expect(!tool.swipesToReplyOnPhone)
        // The Mac's swipe is unchanged.
        #expect(!result.swipesToReply)
        let quote = try #require(QuotedMessage.reply(to: result, agentName: "Ops"))
        #expect(quote.author == "Ops")
        #expect(quote.excerpt == "All three backups finished.")
        #expect(QuotedMessage.reply(to: report, agentName: "Atlas")?.excerpt == "Northwind cut its price.")
        #expect(QuotedMessage.reply(to: tool, agentName: "Atlas") == nil)
    }

    /// Your answer to a quote, replied to, is quoted as your words. On `main` the chip read
    /// "You: > Forge: The search index migration…": Forge's older message, so the reply seemed
    /// to be to another message.
    @Test func replyingToYourAnswerQuotesYourWordsNotTheQuote() throws {
        let sent = [QuotedMessage(author: "Forge", text: "The search index migration needs a database migration.")]
            .message("Keep the old index until the new one is checked.")
        let item = TranscriptItem(id: 4, content: .user(sent))
        let quote = try #require(QuotedMessage.reply(to: item, agentName: "Forge"))
        #expect(quote.author == "You")
        #expect(quote.excerpt == "Keep the old index until the new one is checked.")
        // A message of nothing but a quote still quotes something.
        let bare = TranscriptItem(id: 5, content: .user("> Forge: Shipped."))
        #expect(QuotedMessage.reply(to: bare, agentName: "Forge")?.excerpt.isEmpty == false)
    }

    /// Swiping a message already quoted adds no chip, so the count the box watched didn't move and
    /// the keyboard stayed down. Each ask counts, and says which chip it went to.
    @Test func askingAgainForAQuotedMessageStillCounts() {
        let quote = QuotedMessage(author: "Forge", text: "The migration adds a column.")
        var quotes = [QuotedMessage(author: "Forge", text: "Earlier."), quote]
        var ask = QuoteAsk()
        ask.asked(quotes.add(quote))
        #expect(quotes.count == 2)
        #expect(ask == QuoteAsk(count: 1, index: 1))
        ask.asked(quotes.add(QuotedMessage(author: "Forge", text: "A new one.")))
        #expect(ask == QuoteAsk(count: 2, index: 2))
    }
}
