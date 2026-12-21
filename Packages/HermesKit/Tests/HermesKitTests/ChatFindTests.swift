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
        #expect(index.matches("café is booked", in: chat) == [4])
        // Search across chats would find this (every word, any order); Find doesn't.
        #expect(index.matches("friday café", in: chat).isEmpty)
        #expect(index.matches("c", in: chat).isEmpty)
    }

    // MARK: The phrase

    private func marked(_ query: String, in text: String, breaks: FindPhrase.Breaks = .blankLine) -> [String] {
        ChatFind.ranges(of: query, in: text, breaks: breaks).map { String(text[$0]) }
    }

    @Test func aPhraseIsFoundAsTypedNotItsWordsAnywhere() throws {
        let apart = "Pack it into the van, and the leftovers go back in the automated box on the shelf."
        let together = "Then we put the box on the shelf by the door."
        let chat = items([.assistant(apart), .assistant(together)])
        var index = ChatFind.Index()
        // Every word is in the first message, inside other words and out of order: not a match.
        #expect(index.matches("in the van box", in: chat).isEmpty)
        #expect(marked("in the van box", in: apart).isEmpty)
        #expect(index.matches("put the box on", in: chat) == [1])
        // The message holding it gets one mark, the phrase, where it is.
        let ranges = ChatFind.ranges(of: "put the box on", in: together)
        #expect(ranges.count == 1)
        let range = try #require(ranges.first)
        #expect(together.distance(from: together.startIndex, to: range.lowerBound) == 8)
        #expect(String(together[range]) == "put the box on")
    }

    @Test func aPhraseIgnoresCaseAccentsAndTheSpacesAroundIt() {
        let chat = items([.user("Book the CAFÉ Near the office"), .assistant("the café is near")])
        var index = ChatFind.Index()
        #expect(index.matches("  café near ", in: chat) == [0])
        #expect(marked("cafe near", in: "Book the CAFÉ Near the office") == ["CAFÉ Near"])
        #expect(marked("ÉCOLE", in: "école Ecole") == ["école", "Ecole"])
        #expect(marked("staging", in: "nothing here").isEmpty)
    }

    @Test func aPhraseRunsOverALineBreakAndAnyWhiteSpace() {
        let chat = items([.assistant("We ship the\nbeta build today"), .user("ship the   beta")])
        var index = ChatFind.Index()
        #expect(index.matches("the beta", in: chat) == [1, 0])
        #expect(marked("the beta", in: "We ship the\nbeta build") == ["the\nbeta"])
        #expect(marked("the beta", in: "the\u{2028}beta", breaks: .lineFeed) == ["the\u{2028}beta"])
        #expect(marked("ship  the\nbeta", in: "ship the beta") == ["ship the beta"])
    }

    @Test func aPhraseCanStartAndEndInsideAWord() {
        let chat = items([.assistant("The deployment finished.")])
        var index = ChatFind.Index()
        #expect(index.matches("ployment fin", in: chat) == [0])
        #expect(marked("ployment fin", in: "The deployment finished.") == ["ployment fin"])
    }

    @Test func eachPlaceThePhraseIsIsMarkedInOrder() {
        #expect(
            marked("deploy staging", in: "Deploy staging, then deploy to staging, then DEPLOY  staging")
                == ["Deploy staging", "DEPLOY  staging"])
        #expect(marked("aa", in: "aaaa") == ["aa", "aa"])
    }

    @Test func aPhraseStaysWithinOneBlock() {
        let chat = items([
            .assistant("The first paragraph ends here\n\nThe second one"),
            .assistant("- buy milk\n- buy bread"),
            .assistant("| Name | Size |\n|---|---|\n| milk | large |"),
            .assistant("a phrase that\nwraps on a soft break"),
        ])
        var index = ChatFind.Index()
        #expect(index.matches("ends here the second", in: chat).isEmpty)
        #expect(index.matches("milk buy bread", in: chat).isEmpty)
        #expect(index.matches("name size", in: chat).isEmpty)
        #expect(index.matches("that wraps", in: chat) == [3])
        // Where it's drawn: a blank line parts a bubble's paragraphs, a line feed the Mac's reply.
        #expect(marked("here the", in: "ends here\n\nthe second").isEmpty)
        #expect(marked("here the", in: "ends here\nthe second", breaks: .lineFeed).isEmpty)
    }

    @Test func aQueryTooShortToFindWithMarksNothing() {
        #expect(marked("a", in: "a cat").isEmpty)
        #expect(marked("   ", in: "a cat").isEmpty)
    }

    @Test func plainTextIsTheBlocksOnOneLine() {
        let text = "# Plan\n\nShip **the** beta\nthis week\n\n- one\n- two\n\n```\nlet x = 1\n```"
        #expect(MessageSearch.blocks(text) == ["Plan", "Ship the beta this week", "one", "two", "let x = 1"])
        #expect(MessageSearch.plain(text) == "Plan Ship the beta this week one two let x = 1")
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
