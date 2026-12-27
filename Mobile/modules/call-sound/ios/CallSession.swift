import AVFoundation

/// The phone's sound as a call has it: through the loudspeaker or a headset, and everything that
/// happens to it, for the trials' log. It says the kind of a device, never its name.
final class CallSession {
  static let shared = CallSession()
  private var observers: [NSObjectProtocol] = []

  static func note(_ event: String, _ fields: [String: Any] = [:]) {
    NotificationCenter.default.post(name: Notification.Name("UsualWatch"), object: nil, userInfo: ["event": event, "fields": fields])
  }

  func activate(call: Bool) throws {
    let session = AVAudioSession.sharedInstance()
    // `voiceChat` is what turns on the echo cancelling, for a web page's call too.
    try session.setCategory(.playAndRecord, mode: call ? .voiceChat : .default, options: [.defaultToSpeaker, .allowBluetoothHFP])
    try session.setActive(true)
    observe()
    Self.note("sound.session", Self.route.merging(["on": true]) { $1 })
  }

  func deactivate() {
    observers.forEach(NotificationCenter.default.removeObserver)
    observers = []
    var fields: [String: Any] = ["on": false]
    do {
      try AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    } catch {
      fields["code"] = (error as NSError).code
    }
    Self.note("sound.session", fields)
  }

  static var route: [String: Any] {
    let session = AVAudioSession.sharedInstance()
    return [
      "input": session.currentRoute.inputs.first?.portType.rawValue ?? "none",
      "output": session.currentRoute.outputs.first?.portType.rawValue ?? "none",
      "rate": Int(session.sampleRate), "buffer_ms": session.ioBufferDuration * 1000, "volume": Int(session.outputVolume * 100),
    ]
  }

  private func observe() {
    guard observers.isEmpty else { return }
    let center = NotificationCenter.default
    observers = [
      center.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: nil) { note in
        let reason = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt ?? 99
        Self.note("sound.route", Self.route.merging(["reason": Int(reason)]) { $1 })
      },
      center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: nil) { note in
        let began = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt == AVAudioSession.InterruptionType.began.rawValue
        let reason = note.userInfo?[AVAudioSessionInterruptionReasonKey] as? UInt ?? 99
        Self.note(began ? "sound.interrupted" : "sound.interruption_over", ["reason": Int(reason)])
      },
      center.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: nil, queue: nil) { _ in
        Self.note("problem.sound_reset")
      },
    ]
  }
}
