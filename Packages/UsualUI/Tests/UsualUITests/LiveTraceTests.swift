import Foundation
import Testing

@testable import UsualUI

/// A GPT-Live call's frames don't fill the trace Report a Problem reads: one line per type, and
/// the counts on the stats line.
struct LiveTraceTests {
    @Test func eachTypeIsTracedOnceAndCounted() {
        var events = LiveTrace.Events()
        let types = (0..<50).map {
            ["output_audio.delta", "response.done", "session.started"][$0 % 7 == 0 ? 2 : $0 % 2]
        }
        let traced = types.filter { events.record($0) }
        #expect(traced == ["session.started", "response.done", "output_audio.delta"])
        let stats = LiveTrace.stats(["at": NSNumber(value: 2000)], events: events)
        #expect(stats == "at=2000 events=output_audio.delta:21,response.done:21,session.started:8")
    }

    @Test func statsBeforeAnyFrameHaveNoCounts() {
        #expect(LiveTrace.stats(["at": NSNumber(value: 0)], events: LiveTrace.Events()) == "at=0")
    }
}
