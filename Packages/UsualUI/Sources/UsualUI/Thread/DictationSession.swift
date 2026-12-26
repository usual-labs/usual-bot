import Foundation

#if os(iOS)
    import AVFoundation
#endif

/// The iPhone audio session dictation records with. A plain value of names, so `swift test` on
/// the Mac can read the choice: the Mac has no `AVAudioSession`.
struct DictationSessionChoice: Equatable, Sendable {
    /// `record`
    var category: String
    /// `measurement`
    var mode: String
    /// Names of the category options, such as `duckOthers`.
    var options: Set<String>
    /// Calls leave this false, and so does dictation: with `.allowBluetoothHFP`, iOS routes the
    /// input to a connected headset by itself.
    var setsPreferredInput: Bool
}

/// One set-up for On-device dictation and for `GatewayRecording` (gateway dictation, voice notes
/// and ⌥Space push-to-talk). `.allowBluetoothHFP` is valid with `.record`. The mode stays
/// `.measurement`: Apple's measurement documentation does not say it hides a headset's input.
enum DictationSession {
    private static let lock = NSLock()
    /// The recording that last activated the session. Only that owner may deactivate it.
    nonisolated(unsafe) private static var owner = 0
    /// Tests read this: whether a recording still holds the session. Tracked on the Mac too.
    nonisolated(unsafe) static var held = false
    /// iPhone: a call or Siri has the session. Tests set this too. The watch holds while it is true.
    nonisolated(unsafe) static var interrupted = false

    static let choice = DictationSessionChoice(
        category: "record",
        mode: "measurement",
        options: ["duckOthers", "allowBluetoothHFP"],
        setsPreferredInput: false)

    /// iPhone only. The Mac records from the system's default input and has no session to set.
    /// Activates the session and returns the token that may later deactivate it.
    @discardableResult
    static func activate() throws -> Int {
        let token = lock.withLock {
            owner += 1
            held = true
            return owner
        }
        #if os(iOS)
            let audio = AVAudioSession.sharedInstance()
            try audio.setCategory(
                .record, mode: .measurement, options: [.duckOthers, .allowBluetoothHFP])
            try audio.setActive(true, options: .notifyOthersOnDeactivation)
        #endif
        return token
    }

    /// Hands other apps' audio back, only if `token` is still the recording that activated.
    static func deactivate(ifOwned token: Int) {
        let ours = lock.withLock { () -> Bool in
            guard held, token == owner else { return false }
            held = false
            return true
        }
        guard ours else { return }
        interrupted = false
        #if os(iOS)
            try? AVAudioSession.sharedInstance().setActive(
                false, options: .notifyOthersOnDeactivation)
        #endif
    }
}
