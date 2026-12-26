import Foundation
import Testing

@testable import HermesKit
@testable import UsualUI

#if os(macOS)
    import AppKit
#endif

/// Late frames a second at a time, bursts of input, and Settings' words for what's saved: all with
/// times passed in, so nothing waits.
struct DiagnosticsWatchTests {
    private static let frame = 1.0 / 60

    @Test func secondsWithEveryFrameOnTimeSayNothing() {
        var counter = LateFrameCounter()
        var said: [LateFrameCounter.Second] = []
        for index in 0...180 {
            if let second = counter.frame(at: Double(index) * Self.frame, expected: Self.frame) { said.append(second) }
        }
        #expect(said.isEmpty)
        #expect(counter.finish() == nil)
    }

    @Test func aSecondWithLateFramesSaysHowManyAndTheWorst() throws {
        var counter = LateFrameCounter()
        var time = 0.0
        var said: [LateFrameCounter.Second] = []
        func frame(after gap: Double) {
            time += gap
            if let second = counter.frame(at: time, expected: Self.frame) { said.append(second) }
        }
        frame(after: 0)
        for _ in 0..<20 { frame(after: Self.frame) }
        frame(after: Self.frame * 3)  // Two frames missed.
        frame(after: Self.frame * 2)  // One missed.
        frame(after: Self.frame * 1.2)  // Only a little late: on time.
        for _ in 0..<60 { frame(after: Self.frame) }
        let second = try #require(said.first)
        #expect(said.count == 1)
        #expect(second.late == 2)
        #expect(abs(second.worst - Self.frame * 3) < 0.0001)
        #expect(counter.ring.count == 83)
        // Motion stopped mid-second, with a late frame in it: that second too.
        frame(after: Self.frame * 4)
        #expect(counter.finish()?.late == 1)
    }

    /// Frames that stopped for longer than a second (asleep, hidden, suspended) aren't one late
    /// frame of that length: the counting starts again after them.
    @Test func aGapOverASecondIsTimeAwayNotALateFrame() {
        var counter = LateFrameCounter()
        var said: [LateFrameCounter.Second] = []
        for index in 0..<30 {
            if let second = counter.frame(at: Double(index) * Self.frame, expected: Self.frame) { said.append(second) }
        }
        // The Mac slept for an hour.
        for index in 0..<30 {
            let time = 3_600 + Double(index) * Self.frame
            if let second = counter.frame(at: time, expected: Self.frame) { said.append(second) }
        }
        if let second = counter.finish() { said.append(second) }
        #expect(said.isEmpty)
        #expect(counter.ring.allSatisfy { $0 < 1 })
    }

    @Test func aBurstEndsAfterItsGap() {
        var burst: InputBurst?
        #expect(InputBurst.add(&burst, at: 10, distance: -30, gap: 0.5) == nil)
        #expect(InputBurst.add(&burst, at: 10.2, distance: 20, gap: 0.5) == nil)
        #expect(InputBurst.add(&burst, at: 10.6, distance: 10, gap: 0.5) == nil)
        let ended = InputBurst.add(&burst, at: 12, distance: 5, gap: 0.5)
        #expect(ended == InputBurst(started: 10, last: 10.6, count: 3, distance: 60))
        #expect(ended?.ms == 600)
        #expect(burst?.count == 1)
    }

    #if os(macOS)
        /// The Mac's clicks, left and right, in bursts as iPhone's taps are: counts, never where.
        @MainActor @Test func clicksCountInBurstsLikeTaps() throws {
            func mouseDown(_ type: NSEvent.EventType, at time: Double) throws -> NSEvent {
                try #require(
                    NSEvent.mouseEvent(
                        with: type, location: .zero, modifierFlags: [], timestamp: time, windowNumber: 0,
                        context: nil, eventNumber: 0, clickCount: 1, pressure: 1))
            }
            let watch = InputWatch()
            watch.handle(try mouseDown(.leftMouseDown, at: 10))
            watch.handle(try mouseDown(.rightMouseDown, at: 10.4))
            watch.handle(try mouseDown(.leftMouseDown, at: 10.8))
            #expect(watch.taps?.count == 3)
            watch.handle(try mouseDown(.leftMouseDown, at: 12))
            #expect(watch.taps == InputBurst(started: 12, last: 12, count: 1, distance: 0))
            // A mouse-up isn't another click.
            watch.handle(try mouseDown(.leftMouseUp, at: 12.2))
            #expect(watch.taps?.count == 1)
        }
    #endif

    /// iPhone's taps: a touch that ends where it began, give or take a finger's wobble, is a tap
    /// and no scroll; one that travels scrolls by all of the way it went.
    @Test func aTouchThatStaysPutIsATapAndOneThatTravelsScrolls() {
        var tap = TouchTravel()
        #expect(tap.moved(by: 3) == nil)
        #expect(tap.moved(by: -4) == nil)
        #expect(tap.isTap)

        var drag = TouchTravel()
        #expect(drag.moved(by: 6) == nil)
        #expect(drag.moved(by: 6) == 12)
        #expect(drag.moved(by: 20) == 20)
        #expect(!drag.isTap)
    }

    /// A sample says each built conversation's size, largest first, and the totals: never which.
    @MainActor @Test func builtTranscriptsAreCountsLargestFirst() {
        let fields = BuiltTranscripts.fields([
            .init(items: 300, built: 40, reloads: 1), .init(items: 1_394, built: 1_394, reloads: 0),
            .init(items: 12, built: 12, reloads: 3),
        ])
        #expect(
            fields
                == "transcripts=3 kept_items=1394,300,12 kept_built=1394,40,12 kept_reloads=0,1,3 items_total=1706 "
                + "built_total=1446 built_max=1394")
        #expect(BuiltTranscripts.fields([]) == "transcripts=0 items_total=0 built_total=0 built_max=0")
    }

    /// Off, a UsualUI hook builds no line and leaves no offset behind.
    @MainActor @Test func offAUsualUIHookDoesNothing() throws {
        let suite = "UsualUITests.DiagnosticsOffHook.\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let folder = FileManager.default.temporaryDirectory
            .appending(path: "DiagnosticsOffHook-\(UUID().uuidString)").appending(path: "Diagnostics")
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let before = Diagnostics.recorder
        Diagnostics.recorder = DiagnosticsRecorder(folder: folder)
        defer { Diagnostics.recorder = before }
        defaults.set(false, forKey: Diagnostics.recordKey)
        Diagnostics.restore(defaults: defaults)
        #expect(!Diagnostics.isRecording)
        MotionWatch.offset(0, scrolling: false)
        MotionWatch.offset(80, scrolling: false)
        MotionWatch.box(40)
        #expect(!FileManager.default.fileExists(atPath: folder.path(percentEncoded: false)))
    }

    @Test func settingsSaysTheSizeAndTheDays() {
        let now = Date(timeIntervalSinceReferenceDate: 800_000_000)
        let today = DiagnosticsSection.describe(
            .init(bytes: 3_400_000, oldest: now.addingTimeInterval(-3_600)), now: now)
        #expect(today.hasSuffix("from today"))
        let days = DiagnosticsSection.describe(
            .init(bytes: 3_400_000, oldest: now.addingTimeInterval(-86_400 * 2.5)), now: now)
        #expect(days.hasSuffix("from the last 3 days"))
    }
}
