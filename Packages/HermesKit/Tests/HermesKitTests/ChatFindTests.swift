import Foundation
import Testing

@testable import HermesKit

@MainActor
struct ChatFindTests {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    private func items(_ contents: [TranscriptItem.Content]) -> [TranscriptItem] {
        contents.enumerated().map { TranscriptItem(id: $0.offset, content: $0.element, date: now) }
    }

    @Test func findsYoursAndTheBotsWordsNewestFirstNotToolOutput() {
        let chat = items([
            .user("Book the CAFÉ near the office"),
            .activity([]),
            .output("cafe cafe cafe"),
            .notice("Stopped at the café"),
            .assistant("Done: the café is booked for Friday."),
            .member(id: "atlas", text: "I like that cafe too"),
        ])
        var index = ChatFind.Index()
        #expect(index.matches("cafe", in: chat) == [5, 4, 0])
        #expect(index.matches("friday café", in: chat) == [4])
        #expect(index.matches("c", in: chat).isEmpty)
    }

    // MARK: Where the words are

    private func marked(_ query: String, in text: String) -> [String] {
        ChatFind.ranges(of: query, in: text).map { String(text[$0]) }
    }

    @Test func everyPlaceAWordIsIsMarkedIgnoringCaseAndAccents() {
        #expect(marked("cafe", in: "The Café opens, the CAFE closes, and cafés sell out") == ["Café", "CAFE", "café"])
        #expect(marked("ÉCOLE", in: "école Ecole") == ["école", "Ecole"])
        #expect(marked("staging", in: "nothing here").isEmpty)
    }

    @Test func eachWordOfTheQueryIsMarkedInOrderOfPlace() {
        #expect(
            marked("staging deploy", in: "Deploy to staging, then deploy staging again")
                == ["Deploy", "staging", "deploy", "staging"])
    }

    @Test func wordsThatOverlapAreOneMark() {
        #expect(marked("stag staging", in: "the staging site") == ["staging"])
        #expect(marked("ab bc", in: "abc") == ["abc"])
    }

    @Test func aQueryTooShortToFindWithMarksNothing() {
        #expect(marked("a", in: "a cat").isEmpty)
        #expect(marked("   ", in: "a cat").isEmpty)
    }

    @Test func aReplysQuoteIsNotFoundInIt() {
        let chat = items([
            .assistant("The invoice run is on Tuesday."),
            .user("> Ledger: The invoice run is on Tuesday.\n\nMove it to Wednesday"),
        ])
        var index = ChatFind.Index()
        #expect(index.matches("tuesday", in: chat) == [0])
        #expect(index.matches("wednesday", in: chat) == [1])
    }

    @Test func theIndexFollowsTheTranscriptAsItGrows() {
        var index = ChatFind.Index()
        let first = items([.user("ship the beta")])
        #expect(index.matches("beta", in: first) == [0])
        let more = items([.user("ship the beta"), .assistant("The beta shipped.")])
        #expect(index.matches("beta", in: more) == [1, 0])
    }

    @Test func aQuoteFindsTheMessageItCameFrom() {
        let chat = items([
            .assistant("**Option A:** keep the plan. Option B: move the launch to May."),
            .assistant("Something else entirely."),
            .user("> Scribe: Option A: keep the plan. Option B: move the launch to May.\n\nB please"),
        ])
        #expect(
            ChatFind.original(
                ofQuote: "Scribe: Option A: keep the plan. Option B: move the launch to May.", before: 2, in: chat)
                == 0)
        // Cut short with "…", or words picked from the middle.
        #expect(ChatFind.original(ofQuote: "Scribe: Option A: keep the…", before: 2, in: chat) == 0)
        #expect(ChatFind.original(ofQuote: "Scribe: move the launch", before: 2, in: chat) == 0)
        // Only what came before the message that quotes it.
        #expect(ChatFind.original(ofQuote: "Scribe: Something else", before: 1, in: chat) == nil)
        #expect(ChatFind.original(ofQuote: "Scribe: not in this chat", before: 2, in: chat) == nil)
    }

    @Test func aPinIsFoundByItsRowOrItsWordsAndTime() {
        var said = TranscriptItem(id: 3, content: .assistant("The report is ready."), date: now)
        let pin = PinnedMessage(said, author: "Scribe")
        #expect(pin?.excerpt == "The report is ready.")
        // Reloaded: new item IDs, a row, and the gateway's time a little off the arrival time.
        said = TranscriptItem(
            id: 40, content: .assistant("The report is **ready**."), rowID: 812, date: now.addingTimeInterval(4))
        let later = TranscriptItem(
            id: 41, content: .assistant("The report is ready."), date: now.addingTimeInterval(86_400))
        #expect(pin?.itemID(in: [said, later]) == 40)
        // A row decides when both have one.
        let withRow = PinnedMessage(said, author: "Scribe")
        let other = TranscriptItem(id: 50, content: .assistant("The report is ready."), rowID: 900, date: now)
        #expect(withRow?.isPin(of: other) == false)
        // Tool lines and notices aren't messages to pin.
        #expect(PinnedMessage(TranscriptItem(id: 1, content: .notice("Stopped")), author: "") == nil)
    }

    @Test func pinsAreKeptWithTheDraftAndGoWithTheChat() throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: "usualbot-pins-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let drafts = Drafts(directory: directory)
        drafts.load(for: testGateway)
        let pin = try #require(PinnedMessage(TranscriptItem(id: 0, content: .user("Remember this")), author: "You"))
        drafts[pins: "forge"] = [pin]
        drafts.save()

        let relaunched = Drafts(directory: directory)
        relaunched.load(for: testGateway)
        #expect(relaunched[pins: "forge"] == [pin])
        relaunched.move(from: "forge", to: "smith")
        #expect(relaunched[pins: "smith"] == [pin])
        relaunched.forget("smith")
        #expect(relaunched[pins: "smith"].isEmpty)
    }
}
