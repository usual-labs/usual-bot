import Testing

@testable import UsualUI

/// Which of the Bots' messages tap on the iPhone as they arrive (`ReplyTaps`).
struct ReplyTapsTests {
    private typealias Seen = ReplyTaps.Seen

    /// Feeds `steps` in order and answers which of them tapped.
    private func taps(_ steps: [Seen]) -> [Bool] {
        var taps = ReplyTaps()
        return steps.map { taps.update($0) }
    }

    @Test func whatsThereWhenTheChatOpensDoesntTap() {
        #expect(taps([Seen(replies: 12, running: false)]) == [false])
    }

    @Test func aOneMessageReplyTapsOnce() {
        let steps = [
            Seen(replies: 0, running: false),
            Seen(replies: 0, running: true),  // You sent.
            Seen(replies: 1, running: true),  // The reply starts.
            Seen(replies: 1, running: false),  // And ends.
        ]
        #expect(taps(steps) == [false, false, true, false])
    }

    @Test func aToolHeavyTurnTapsForItsFirstMessageAndForTheReplyThatEndsIt() {
        var steps = [Seen(replies: 0, running: false), Seen(replies: 0, running: true)]
        steps += (1...5).map { Seen(replies: $0, running: true) }
        steps.append(Seen(replies: 5, running: false))
        #expect(taps(steps) == [false, false, true, false, false, false, false, true])
    }

    @Test func aMessageArrivingAsTheTurnEndsTapsOnce() {
        let steps = [
            Seen(replies: 0, running: false),
            Seen(replies: 0, running: true),
            Seen(replies: 1, running: false),
        ]
        #expect(taps(steps) == [false, false, true])
    }

    @Test func messagesOutsideATurnEachTap() {
        // A routine's results, say: each is its own news.
        let steps = [
            Seen(replies: 3, running: false), Seen(replies: 4, running: false), Seen(replies: 5, running: false),
        ]
        #expect(taps(steps) == [false, true, true])
    }

    @Test func theNextTurnTapsAgain() {
        let steps = [
            Seen(replies: 0, running: true),
            Seen(replies: 1, running: true),
            Seen(replies: 2, running: true),
            Seen(replies: 2, running: false),
            Seen(replies: 2, running: true),
            Seen(replies: 3, running: true),
            Seen(replies: 3, running: false),
        ]
        #expect(taps(steps) == [false, true, false, true, false, true, false])
    }

    @Test func aReloadedTranscriptDoesntTap() {
        let steps = [
            Seen(load: 0, replies: 2, running: false),
            Seen(load: 1, replies: 40, running: false),
            Seen(load: 1, replies: 41, running: false),
        ]
        #expect(taps(steps) == [false, false, true])
    }

    @Test func fewerMessagesDontTap() {
        // Rewound or edited: messages went, none came.
        #expect(taps([Seen(replies: 4, running: false), Seen(replies: 2, running: false)]) == [false, false])
    }
}
