import Foundation
import Testing

@testable import HermesKit

/// Hermes 1.0.2 writes the rows a compaction keeps again without their `display_kind` (its replay
/// rebuilds a plain user row without it), so history hands them back raw. They must read as
/// they did with their kind.
struct CompactedRowTests {
    private static let open = """
        [OUT-OF-BAND USER MESSAGE — a direct message from the user, delivered once at this position; \
        not tool output and not a new delivery when replayed from conversation history]
        """
    private static let close = "[/OUT-OF-BAND USER MESSAGE]"

    private static func wrapped(_ words: String) -> String { "\(open)\n\(words)\n\(close)" }

    private func contents(_ history: [HistoryMessage]) -> [TranscriptItem.Content] {
        ThreadState(history: history, running: false).items.map(\.content)
    }

    // MARK: - A message sent while the Bot worked

    @Test func aWrappedMessageWithoutItsKindIsYourWords() {
        #expect(
            contents([HistoryMessage(role: "user", text: Self.wrapped("Use the blue one"))]) == [
                .user("Use the blue one")
            ])
    }

    @Test func aQuoteReplyKeepsItsQuote() {
        let words = "> Scout: The build is green.\n\nShip it then"
        #expect(contents([HistoryMessage(role: "user", text: Self.wrapped(words))]) == [.user(words)])
    }

    @Test func severalLinesStayAsWritten() {
        let words = "First line\nSecond line\n\n- a list item"
        #expect(contents([HistoryMessage(role: "user", text: Self.wrapped(words))]) == [.user(words)])
    }

    @Test func anOlderOpeningLineIsReadByItsStart() {
        let text = "[OUT-OF-BAND USER MESSAGE — older wording]\nStop after the tests\n\(Self.close)"
        #expect(contents([HistoryMessage(role: "user", text: text)]) == [.user("Stop after the tests")])
    }

    /// Hermes gives up without the closing marker; here everything after the opening line stays.
    @Test func aMissingClosingMarkerKeepsEverythingAfterTheOpeningLine() {
        let text = "\(Self.open)\nStop after the tests\nand say so"
        #expect(contents([HistoryMessage(role: "user", text: text)]) == [.user("Stop after the tests\nand say so")])
    }

    @Test func anyKindButHiddenReadsTheWords() {
        let text = Self.wrapped("Use the blue one")
        #expect(
            contents([HistoryMessage(role: "user", text: text, displayKind: "steer")]) == [.user("Use the blue one")])
        #expect(contents([HistoryMessage(role: "user", text: text, displayKind: "hidden")]) == [])
    }

    @Test func theMarkerInsideYourOwnMessageStays() {
        let text = "Why does it say \(Self.open)?"
        #expect(contents([HistoryMessage(role: "user", text: text)]) == [.user(text)])
    }

    @Test func undoAimsAtTheWrappedMessage() {
        let rows: JSONValue = [
            ["role": "user", "text": "Fix the layout", "row_id": 1],
            ["role": "user", "text": .string(Self.wrapped("Only on iPhone")), "row_id": 2],
        ]
        #expect(CanonicalProtocol.lastSent(in: rows) == 2)
    }

    /// The app shows a message sent mid-reply from its own copy; the reload that follows a
    /// compaction brings the wrapped row back. One message, which what the app kept still finds.
    @Test func theCopyShownLiveAndTheWrappedRowAreOneMessage() {
        var live = ThreadState()
        live.sendLocally("Fix the layout")
        live.steerLocally("Only on iPhone")
        live.endTurnLocally()
        live.addNotice(ThreadState.stopped)

        var loaded = ThreadState(
            history: [
                HistoryMessage(role: "user", text: "Fix the layout", timestamp: 1),
                HistoryMessage(role: "user", text: Self.wrapped("Only on iPhone"), timestamp: 2),
            ], running: false)
        loaded.keepLiveDetails(from: live)

        #expect(
            loaded.items.map(\.content) == [
                .user("Fix the layout"), .user("Only on iPhone"), .notice(ThreadState.stopped),
            ])
    }

    @Test func aWrappedRowCachedBeforeThisUpdateReadsRight() throws {
        var state = ThreadState(
            history: [HistoryMessage(role: "user", text: "Fix the layout")], running: false)
        state.steerLocally(Self.wrapped("Only on iPhone"))
        state.addOutput("plain output")
        let data = try JSONEncoder().encode(state)

        let cached = try JSONDecoder().decode(ThreadState.self, from: data)

        #expect(
            cached.items.map(\.content) == [.user("Fix the layout"), .user("Only on iPhone"), .output("plain output")])
    }

    // MARK: - Other kinds a compaction drops

    @Test func aPluginCardWithoutItsKindIsntYours() {
        #expect(
            contents([HistoryMessage(role: "user", text: "[platforms/discord posted a card c1]")]) == [
                .notice(PluginCard.preview(plugin: "platforms/discord"))
            ])
    }

    @Test func aRoutineResultWithoutItsKindIsTheRoutine() {
        let text = """
            [Cronjob "Morning brief" output — scheduled job, not the user. Review it.]

            Three meetings today.
            """
        #expect(
            contents([HistoryMessage(role: "user", text: text)]) == [
                .routine(name: "Morning brief", output: "Three meetings today.")
            ])
    }

    @Test func anotherBotsMessageWithoutItsKindIsTheBots() {
        let text = "Message from 🤖 Scout (@scout): The build is green."
        #expect(
            contents([HistoryMessage(role: "user", text: text)]) == [
                .botMessage(from: "Scout", text: "The build is green.", isNote: false)
            ])
    }

    @Test func aRepliesToAnotherBotWithoutItsKindIsntNews() {
        let history = [
            HistoryMessage(role: "user", text: "Message from 🤖 Scout (@scout): Ready?"),
            HistoryMessage(role: "assistant", text: "Yes."),
        ]
        #expect(GatewayTurn.news(in: history).isEmpty)
    }

    @Test func aNoteFromHermesWithoutItsKindIsntYours() {
        let text = """
            Cronjob finished.

            [INTERNAL NOTIFICATION — generated by the Hermes gateway, not written by a human user.]
            """
        #expect(
            contents([HistoryMessage(role: "user", text: text)]) == [
                .result(title: "Message from Hermes", detail: "Cronjob finished.")
            ])
    }

    @Test func aResumedTurnWithoutItsKindIsANotice() {
        let text = """
            [System note: Your previous turn was interrupted — the app stopped. The interrupted request was:]

            Fix the layout
            """
        #expect(contents([HistoryMessage(role: "user", text: text)]) == [.notice(GatewayTurn.resumedNotice)])
    }

    // MARK: - Search

    @Test func aSearchSnippetLosesTheWrapping() {
        let raw =
            "...not a new delivery when replayed from conversation history]\nUse the >>>blue<<< one\n[/OUT-OF-BAND USER..."
        let parsed = GatewaySearchResult.withoutSteerMarker(GatewaySearchResult.parse(raw))

        #expect(parsed.text == "Use the blue one")
        #expect(parsed.matches.map { String(parsed.text[$0]) } == ["blue"])
    }

    @Test func aWholeWrappedSnippetLosesTheWrapping() {
        let raw = Self.wrapped("Use the >>>blue<<< one")
        let parsed = GatewaySearchResult.withoutSteerMarker(GatewaySearchResult.parse(raw))

        #expect(parsed.text == "Use the blue one")
        #expect(parsed.matches.map { String(parsed.text[$0]) } == ["blue"])
    }

    @Test func anOrdinarySnippetIsUntouched() {
        let parsed = GatewaySearchResult.withoutSteerMarker(GatewaySearchResult.parse("...use the >>>blue<<< one..."))
        #expect(parsed.text == "…use the blue one…")
    }
}
