import Foundation

/// Notices a call's microphone stopping under it. iOS stops an audio engine on an interruption or a
/// new route, and nothing tells the tap. The SwiftUI app's `MicWatch`, copied.
struct MicWatch {
  enum Action { case fine, restart, giveUp }

  /// How long without sound counts as stopped; it comes about every 20 ms.
  static let silence: TimeInterval = 1
  /// Restarts in a row, with nothing heard between, before giving up.
  static let restarts = 3

  private var lastBuffer: TimeInterval
  private var lastRestart: TimeInterval?
  private var failedRestarts = 0

  init(at time: TimeInterval) { lastBuffer = time }

  mutating func heardBuffer(at time: TimeInterval) {
    lastBuffer = time
    lastRestart = nil
    failedRestarts = 0
  }

  mutating func check(running: Bool, at time: TimeInterval) -> Action {
    guard !running || time - lastBuffer >= Self.silence else { return .fine }
    if let lastRestart, time - lastRestart < Self.silence { return .fine }
    guard failedRestarts < Self.restarts else { return .giveUp }
    failedRestarts += 1
    lastRestart = time
    return .restart
  }
}

/// A phone call or Siri has the sound. Apple doesn't promise to say when it's over, so the call tries
/// to take it back: every 5 seconds, and at once when the app comes to the front. The SwiftUI
/// app's `CallInterruption`, copied.
struct CallInterruption {
  enum Step { case listening, probe, giveUp }

  static let probeEvery: TimeInterval = 5
  static let giveUpAfter: TimeInterval = 10 * 60

  private(set) var isOn = false
  private(set) var beganAt: TimeInterval?
  private var lastProbe: TimeInterval?
  private var probeNow = false

  mutating func began(at time: TimeInterval) {
    isOn = true
    beganAt = time
    lastProbe = time
    probeNow = false
  }

  mutating func ended() {
    isOn = false
    beganAt = nil
    lastProbe = nil
    probeNow = false
  }

  mutating func mayBeOver() {
    if isOn { probeNow = true }
  }

  mutating func step(at time: TimeInterval) -> Step {
    guard isOn, let beganAt else { return .listening }
    if time - beganAt >= Self.giveUpAfter { return .giveUp }
    guard probeNow || lastProbe.map({ time - $0 >= Self.probeEvery }) ?? true else { return .listening }
    probeNow = false
    lastProbe = time
    return .probe
  }
}
