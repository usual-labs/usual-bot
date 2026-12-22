import HermesKit
import QuartzCore

#if os(macOS)
    import AppKit
#else
    import UIKit
#endif

/// Frames that came late, a second at a time: a frame is late when the display link's callback
/// came more than one and a half of its intervals after the one before, a missed frame or more.
/// Times are in seconds from any fixed point (the display link's), so tests pass their own.
struct LateFrameCounter {
    struct Second: Equatable {
        var frames: Int
        var late: Int
        /// The longest gap between two frames, and the interval expected.
        var worst: Double
        var expected: Double
    }

    /// The last gaps, newest last, written out around a stall or a burst of late frames.
    static let ringSize = 120
    /// A gap longer than this isn't a late frame but frames that stopped: the display asleep, the
    /// app hidden or suspended. A main thread held that long is a stall, which `StallWatch` reports.
    static let longestGap = 1.0
    private(set) var ring: [Double] = []
    private var last: Double?
    private var current: (start: Double, second: Second)?

    /// A frame's callback at `time`, `expected` after the one before it. The second just ended,
    /// when it had a late frame.
    mutating func frame(at time: Double, expected: Double) -> Second? {
        defer { last = time }
        guard let last else {
            current = (time, Second(frames: 0, late: 0, worst: 0, expected: expected))
            return nil
        }
        let gap = time - last
        if gap > Self.longestGap {
            let ended = finish()
            current = (time, Second(frames: 0, late: 0, worst: 0, expected: expected))
            return ended
        }
        ring.append(gap)
        if ring.count > Self.ringSize { ring.removeFirst(ring.count - Self.ringSize) }
        var ended: Second?
        if let started = current?.start, time - started >= 1 {
            ended = finish()
            current = (time, Second(frames: 0, late: 0, worst: 0, expected: expected))
        }
        if current == nil { current = (time, Second(frames: 0, late: 0, worst: 0, expected: expected)) }
        current!.second.frames += 1
        current!.second.expected = expected
        if gap > expected * 1.5 { current!.second.late += 1 }
        current!.second.worst = max(current!.second.worst, gap)
        return ended
    }

    /// Ends the second being counted (motion stopped): it, when it had a late frame.
    mutating func finish() -> Second? {
        defer {
            current = nil
            last = nil
        }
        guard let second = current?.second, second.late > 0 else { return nil }
        return second
    }
}

/// Times frames while something moves, while diagnostics record: a scroll, typing, a reply's words,
/// a transition. A display link runs from the first `poke` until a second passes without one,
/// so a still app has none waking it. It hears when the main thread handed over each frame,
/// so it sees a frame late for the app's own work (layout, a body, a long turn) but not one the
/// render server or GPU drops after, nor a frame that had nothing new to draw.
@MainActor final class FrameWatch: NSObject {
    static let shared = FrameWatch()
    /// Run-loop modes of tests' own, the link runs in as well as the common ones.
    static var alsoModes: [RunLoop.Mode] = []

    var isOn = false {
        didSet {
            if !isOn { stopLink() }
            watchActive()
        }
    }
    /// Going inactive stops the link: a frame after the Mac sleeps or the iPhone suspends would
    /// otherwise count the time away as a gap.
    private var resigning: (any NSObjectProtocol)?
    private var link: CADisplayLink?
    private var lastPoke: CFTimeInterval = 0
    private var counter = LateFrameCounter()
    /// When the ring was last written, so a long burst writes it once every few seconds.
    private var ringWritten: CFTimeInterval = 0
    /// A stall just ended: write the ring once the frame it held up has come, so it's in it.
    private var ringDue = false
    /// Bursts of input that end when motion stops (`InputWatch`).
    var stopped: (() -> Void)?

    /// Something moved: time the frames for the next second.
    func poke() {
        guard isOn else { return }
        lastPoke = CACurrentMediaTime()
        guard link == nil else { return }
        #if os(macOS)
            guard let screen = NSApp.keyWindow?.screen ?? NSScreen.main else { return }
            let link = screen.displayLink(target: self, selector: #selector(tick(_:)))
        #else
            let link = CADisplayLink(target: self, selector: #selector(tick(_:)))
        #endif
        link.add(to: .main, forMode: .common)
        for mode in Self.alsoModes { link.add(to: .main, forMode: mode) }
        self.link = link
    }

    @objc private func tick(_ link: CADisplayLink) {
        let expected = link.targetTimestamp - link.timestamp
        if let second = counter.frame(at: link.timestamp, expected: expected > 0 ? expected : 1.0 / 60) {
            report(second)
        }
        if ringDue {
            ringDue = false
            writeRing()
        }
        if CACurrentMediaTime() - lastPoke > 1 { stopLink() }
    }

    private func watchActive() {
        if isOn, resigning == nil {
            #if os(macOS)
                let name = NSApplication.didResignActiveNotification
            #else
                let name = UIApplication.willResignActiveNotification
            #endif
            resigning = NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) {
                [weak self] _ in
                MainActor.assumeIsolated { self?.stopLink() }
            }
        } else if !isOn, let resigning {
            NotificationCenter.default.removeObserver(resigning)
            self.resigning = nil
        }
    }

    private func stopLink() {
        link?.invalidate()
        link = nil
        if ringDue {
            ringDue = false
            writeRing()
        }
        if let second = counter.finish() { report(second) }
        stopped?()
    }

    private func report(_ second: LateFrameCounter.Second) {
        Trace.verbose(
            "perf.frames_late",
            "count=\(second.late) frames=\(second.frames) worst_ms=\(Self.ms(second.worst)) expected_ms=\(Self.ms(second.expected))"
        )
        // A burst: what each frame took, once every five seconds at most.
        let now = CACurrentMediaTime()
        if second.late >= 3, now - ringWritten > 5 { writeRing() }
    }

    /// Around a stall or a mark: the ring after the next frame while frames are being timed, so
    /// the gap the stall made is in it; at once otherwise.
    func writeRingSoon() {
        if link != nil { ringDue = true } else { writeRing() }
    }

    /// The last frames' gaps, in milliseconds, oldest first.
    func writeRing() {
        guard !counter.ring.isEmpty else { return }
        ringWritten = CACurrentMediaTime()
        Trace.verbose("perf.frames_ring", "gaps=" + counter.ring.map { Self.ms($0) }.joined(separator: ","))
    }

    private static func ms(_ seconds: Double) -> String { String(format: "%.1f", seconds * 1000) }
}
