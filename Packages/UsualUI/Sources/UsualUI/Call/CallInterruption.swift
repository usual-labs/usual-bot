import Foundation

/// An iPhone audio interruption (a phone call, Siri). Apple does not promise the ended
/// notification, so the call probes: try to take the session back. A refusal means the other
/// audio still holds it. The first success means the interruption is over.
struct CallInterruption: Sendable {
    static let probeEvery: TimeInterval = 5
    static let giveUpAfter: TimeInterval = 10 * 60

    private(set) var interrupted = false
    private var beganAt: TimeInterval?
    private var lastProbe: TimeInterval?
    /// The app came back: probe on the next check, even if 5 seconds have not passed.
    private var probeNow = false

    mutating func began(at time: TimeInterval) {
        interrupted = true
        beganAt = time
        lastProbe = time
        probeNow = false
    }

    mutating func ended() {
        interrupted = false
        beganAt = nil
        lastProbe = nil
        probeNow = false
    }

    mutating func becameActive() {
        if interrupted { probeNow = true }
    }

    enum Step: Equatable {
        case listening
        case probe
        case giveUp
    }

    /// What `keepListening` should do at `time`.
    mutating func step(at time: TimeInterval) -> Step {
        guard interrupted, let beganAt else { return .listening }
        if time - beganAt >= Self.giveUpAfter { return .giveUp }
        let due = probeNow || lastProbe.map { time - $0 >= Self.probeEvery } ?? true
        guard due else { return .listening }
        probeNow = false
        lastProbe = time
        return .probe
    }

    /// The probe's answer. Success ends the interruption; refusal keeps waiting.
    mutating func probed(activated: Bool) -> Step {
        guard interrupted else { return .listening }
        if activated {
            ended()
            return .listening
        }
        return .listening
    }
}
