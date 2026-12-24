import Testing

@testable import UsualUI

/// The call's state word (`call.state` in the trace, and what VoiceOver hears on the bar) waits on
/// a card only when one came up during this turn.
struct CallStateTests {
    private func state(_ phase: VoiceCall.Phase, cards: Set<String>, before: Set<String>?) -> String {
        CallStatus.state(
            phase: phase, muted: false, ear: nil, waitsOnCard: CallStatus.waitsOnCard(cards: cards, before: before))
    }

    /// The moment the words go, before `onChange(of: call.phase)` has taken the snapshot: the
    /// chat's old cards aren't new. A stale or empty set made this `waiting-on-card` for 5–11 ms.
    @Test func cardsFromBeforeTheTurnNeverWait() {
        let old: Set<String> = ["a1", "s2"]
        #expect(state(.thinking, cards: old, before: nil) == "thinking")
        #expect(state(.thinking, cards: old, before: old) == "thinking")
        // One answered during the turn is no reason to wait either.
        #expect(state(.thinking, cards: ["a1"], before: old) == "thinking")
    }

    @Test func aCardDuringTheTurnWaits() {
        #expect(state(.thinking, cards: ["a1", "a3"], before: ["a1"]) == "waiting-on-card")
        #expect(state(.thinking, cards: ["a3"], before: []) == "waiting-on-card")
        #expect(state(.speaking, cards: ["a3"], before: []) == "speaking")
    }
}
