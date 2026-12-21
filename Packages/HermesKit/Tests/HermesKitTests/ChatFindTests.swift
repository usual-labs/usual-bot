import Foundation
import Testing

@testable import HermesKit

@MainActor
struct ChatFindTests {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    private func items(_ contents: [TranscriptItem.Content]) -> [TranscriptItem] {
        contents.enumerated().map { TranscriptItem(id: $0.offset, content: $0.element, date: now) }
    }

    /// Each message's text as written, one text: what it draws is the app's to say (`FindText`).
    private func asWritten(_ item: TranscriptItem) -> [String] {
        switch item.content {
        case .user(let text), .assistant(let text), .member(_, let text): [text]
        default: []
        }
    }

    @Test func findsInTheTextsItIsGivenNewestFirst() {
        let chat = items([
            .user("Book the CAFÉ near the office"),
            .activity([]),
            .output("cafe cafe cafe"),
            .notice("Stopped at the café"),
            .assistant("Done: the café is booked for Friday."),
            .member(id: "atlas", text: "I like that cafe too"),
        ])
        var index = ChatFind.Index()
        #expect(index.matches("cafe", in: chat, texts: asWritten) == [5, 4, 0])
        #expect(index.matches("café is booked", in: chat, texts: asWritten) == [4])
        // Search across chats would find this (every word, any order); Find doesn't.
        #expect(index.matches("friday café", in: chat, texts: asWritten).isEmpty)
        #expect(index.matches("c", in: chat, texts: asWritten).isEmpty)
    }

    // MARK: The phrase

    private func marked(_ query: String, in text: String) -> [String] {
        ChatFind.ranges(of: query, in: text).map { String(text[$0]) }
    }

    @Test func aPhraseIsFoundAsTypedNotItsWordsAnywhere() throws {
        let apart = "Pack it into the van, and the leftovers go back in the automated box on the shelf."
        let together = "Then we put the box on the shelf by the door."
        let chat = items([.assistant(apart), .assistant(together)])
        var index = ChatFind.Index()
        // Every word is in the first message, inside other words and out of order: not a match.
        #expect(index.matches("in the van box", in: chat, texts: asWritten).isEmpty)
        #expect(marked("in the van box", in: apart).isEmpty)
        #expect(index.matches("put the box on", in: chat, texts: asWritten) == [1])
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
        #expect(index.matches("  café near ", in: chat, texts: asWritten) == [0])
        #expect(marked("cafe near", in: "Book the CAFÉ Near the office") == ["CAFÉ Near"])
        #expect(marked("ÉCOLE", in: "école Ecole") == ["école", "Ecole"])
        #expect(marked("staging", in: "nothing here").isEmpty)
    }

    @Test func arabicAndPersianVowelMarksAreIgnoredInCountingAsInMarking() {
        let withMarks = "هذا كِتَابٌ جَدِيدٌ"
        let chat = items([.assistant(withMarks), .user("ماهِ مِهر")])
        var index = ChatFind.Index()
        #expect(index.matches("كتاب جديد", in: chat, texts: asWritten) == [0])
        #expect(marked("كتاب جديد", in: withMarks) == ["كِتَابٌ جَدِيدٌ"])
        #expect(index.matches("ماه مهر", in: chat, texts: asWritten) == [1])
        // Search across chats folds the same way.
        #expect(MessageSearch.fold("كِتَابٌ") == MessageSearch.fold("كتاب"))
        #expect(MessageSearch.fold("Café") == "cafe")
    }

    @Test func aMessageCountsOnlyWhereThePhraseCanBeMarked() {
        // "ß" folds to "ss" and "ﬁ" to "fi": half of either is in the folded text, never marked.
        let chat = items([.assistant("Straße"), .assistant("Grüße an alle"), .assistant("die ﬁle")])
        var index = ChatFind.Index()
        #expect(index.matches("se", in: chat, texts: asWritten).isEmpty)
        #expect(marked("se", in: "Straße").isEmpty)
        #expect(index.matches("se an alle", in: chat, texts: asWritten).isEmpty)
        #expect(index.matches("il", in: chat, texts: asWritten).isEmpty)
        // Whole, they're found and marked.
        #expect(index.matches("straße", in: chat, texts: asWritten) == [0])
        #expect(index.matches("grüße an alle", in: chat, texts: asWritten) == [1])
        #expect(marked("grüße an alle", in: "Grüße an alle") == ["Grüße an alle"])
    }

    @Test func aSkinToneIsPartOfItsEmoji() {
        let chat = items([.assistant("👍🏽 yes"), .assistant("👍 yes")])
        var index = ChatFind.Index()
        // `range(of:)` takes one for the other; Find doesn't count or mark either for the other.
        #expect(index.matches("👍 yes", in: chat, texts: asWritten) == [1])
        #expect(index.matches("👍🏽 yes", in: chat, texts: asWritten) == [0])
        #expect(marked("👍 yes", in: "👍🏽 yes, 👍 yes") == ["👍 yes"])
        #expect(marked("👍🏽 yes", in: "👍🏽 yes, 👍 yes") == ["👍🏽 yes"])
    }

    @Test func aPhraseRunsOverALineBreakAndAnyWhiteSpace() {
        let chat = items([.assistant("We ship the\nbeta build today"), .user("ship the   beta")])
        var index = ChatFind.Index()
        #expect(index.matches("the beta", in: chat, texts: asWritten) == [1, 0])
        #expect(marked("the beta", in: "We ship the\nbeta build") == ["the\nbeta"])
        // The Mac's text views write a line break as U+2028.
        #expect(marked("the beta", in: "the\u{2028}beta") == ["the\u{2028}beta"])
        #expect(marked("ship  the\nbeta", in: "ship the beta") == ["ship the beta"])
    }

    @Test func aPhraseDoesntCrossABlankLine() {
        let chat = items([.user("ends here\n\nthe second"), .user("ends here\u{2028}\u{2028}the second")])
        var index = ChatFind.Index()
        #expect(index.matches("here the", in: chat, texts: asWritten).isEmpty)
        #expect(marked("here the", in: "ends here\n\nthe second").isEmpty)
        #expect(marked("here the", in: "ends here\u{2028}\u{2028}the second").isEmpty)
        #expect(marked("here the", in: "ends here\u{2029}the second").isEmpty)
    }

    @Test func aPhraseCanStartAndEndInsideAWord() {
        let chat = items([.assistant("The deployment finished.")])
        var index = ChatFind.Index()
        #expect(index.matches("ployment fin", in: chat, texts: asWritten) == [0])
        #expect(marked("ployment fin", in: "The deployment finished.") == ["ployment fin"])
    }

    @Test func eachPlaceThePhraseIsIsMarkedInOrder() {
        #expect(
            marked("deploy staging", in: "Deploy staging, then deploy to staging, then DEPLOY  staging")
                == ["Deploy staging", "DEPLOY  staging"])
        #expect(marked("aa", in: "aaaa") == ["aa", "aa"])
    }

    @Test func aQueryTooShortToFindWithMarksNothing() {
        #expect(marked("a", in: "a cat").isEmpty)
        #expect(marked("   ", in: "a cat").isEmpty)
    }

    @Test func theIndexFollowsTheTranscriptAndReadsAMessageOnce() {
        var index = ChatFind.Index()
        var reads = 0
        let texts = { (item: TranscriptItem) -> [String] in
            reads += 1
            return asWritten(item)
        }
        let first = items([.user("ship the beta")])
        #expect(index.matches("beta", in: first, texts: texts) == [0])
        #expect(index.matches("the beta", in: first, texts: texts) == [0])
        #expect(reads == 1)
        let more = items([.user("ship the beta"), .assistant("The beta shipped.")])
        #expect(index.matches("beta", in: more, texts: texts) == [1, 0])
        // Only the new message is read; the first is kept while it's unchanged.
        #expect(reads == 2)
    }

    @Test func aReadStoppedPartWayKeepsWhatItReadAndFindsNothing() {
        var index = ChatFind.Index()
        var reads = 0
        let texts = { (item: TranscriptItem) -> [String] in
            reads += 1
            return asWritten(item)
        }
        let chat = items((0..<10).map { _ in .user("ship the beta") })
        // A newer query came after three messages were read.
        #expect(index.matches("beta", in: chat, texts: texts, stop: { reads >= 3 }).isEmpty)
        #expect(reads == 3)
        // The next search reads only the rest.
        #expect(index.matches("beta", in: chat, texts: texts).count == 10)
        #expect(reads == 10)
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
