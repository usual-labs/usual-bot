import Foundation
import Testing

@testable import HermesKit
@testable import UsualUI

@MainActor
struct ChatFinderTests {
    private let calendar = Calendar.current
    private var now: Date { calendar.date(bySettingHour: 15, minute: 0, second: 0, of: .now) ?? .now }

    private func item(_ id: Int, _ content: TranscriptItem.Content, _ date: Date? = nil) -> TranscriptItem {
        var item = TranscriptItem(id: id, content: content)
        item.date = date
        return item
    }

    private func finder(_ items: [TranscriptItem]) -> ChatFinder {
        let finder = ChatFinder()
        finder.show("forge")
        finder.items = { items }
        return finder
    }

    @Test func findStartsAtTheNewestMatchAndStepsBackRoundAndForward() async {
        let finder = finder([
            item(0, .user("deploy the site")), item(1, .assistant("Deployed.")),
            item(2, .user("deploy again")), item(3, .assistant("Deploying now")),
        ])
        finder.open()
        finder.query = "deploy"
        finder.queryChanged()
        await finder.searched()
        #expect(finder.matches == [3, 2, 1, 0])
        #expect(finder.countText == "1 of 4")
        #expect(finder.mark(of: 3) == .current)
        #expect(finder.mark(of: 2) == .match)
        // Return before typing pauses shows the newest match rather than skipping it.
        finder.step(by: 1)
        #expect(finder.jump?.itemID == 3)
        #expect(finder.countText == "1 of 4")
        finder.step(by: 1)
        #expect(finder.jump?.itemID == 2)
        #expect(finder.countText == "2 of 4")
        finder.step(by: -1)
        finder.step(by: -1)
        #expect(finder.jump?.itemID == 0)
        #expect(finder.countText == "4 of 4")
        finder.close()
        #expect(finder.mark(of: 3) == nil)
        #expect(finder.countText.isEmpty)
    }

    @Test func noMatchesSaysSoAndAnotherChatClosesTheBar() async {
        let finder = finder([item(0, .user("hello there"))])
        finder.open()
        finder.query = "goodbye"
        finder.queryChanged()
        await finder.searched()
        #expect(finder.countText == "No matches")
        finder.show("atlas")
        #expect(!finder.isFinding)
        #expect(finder.query.isEmpty)
    }

    @Test func yourMessagesStepFromTheLastPlaceAJumpWent() {
        let finder = finder([
            item(0, .user("one")), item(1, .assistant("a")), item(2, .user("two")), item(3, .assistant("b")),
            item(4, .user("three")),
        ])
        // From the end, back is your newest message.
        #expect(finder.stepYours(by: -1))
        #expect(finder.jump?.itemID == 4)
        #expect(finder.stepYours(by: -1))
        #expect(finder.jump?.itemID == 2)
        #expect(finder.stepYours(by: 1))
        #expect(finder.jump?.itemID == 4)
        #expect(!finder.stepYours(by: 1))
        #expect(finder.notice != nil)
    }

    @Test func aQuoteGoesToItsOriginalAndBack() {
        let finder = finder([
            item(0, .assistant("Ship the beta on Friday.")),
            item(1, .user("> Forge: Ship the beta on Friday.\n\nGood")),
        ])
        finder.follow(quote: "Forge: Ship the beta on Friday.", from: 1)
        #expect(finder.jump?.itemID == 0)
        #expect(finder.back == 1)
        finder.goBack()
        #expect(finder.jump?.itemID == 1)
        #expect(finder.back == nil)
        finder.follow(quote: "Forge: never said", from: 1)
        #expect(finder.notice == "The quoted message isn't loaded here.")
    }

    @Test func theOutlineMarksEachDayAndYourMessages() {
        let yesterday = now.addingTimeInterval(-86_400)
        let outline = ChatOutline(
            [
                item(0, .user("plan the launch"), yesterday),
                item(1, .assistant("Here's a plan"), yesterday.addingTimeInterval(60)),
                item(2, .activity([]), now.addingTimeInterval(-60)),
                item(3, .user("go"), now),
            ], now: now, calendar: calendar)
        #expect(outline.marks.map(\.id) == ["d0", "y0", "d3", "y3"])
        #expect(outline.marks.first?.title == "Yesterday")
        #expect(outline.marks.last?.place == 1)
        #expect(outline.sections.map { $0.yours.map(\.item) } == [[0], [3]])
        #expect(outline.isWorthShowing)
    }
}
