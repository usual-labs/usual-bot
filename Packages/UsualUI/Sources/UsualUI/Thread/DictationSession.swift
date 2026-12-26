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
    static let choice = DictationSessionChoice(
        category: "record",
        mode: "measurement",
        options: ["duckOthers", "allowBluetoothHFP"],
        setsPreferredInput: false)

    /// iPhone only. The Mac records from the system's default input and has no session to set.
    static func activate() throws {
        #if os(iOS)
            let audio = AVAudioSession.sharedInstance()
            try audio.setCategory(
                .record, mode: .measurement, options: [.duckOthers, .allowBluetoothHFP])
            try audio.setActive(true, options: .notifyOthersOnDeactivation)
        #endif
    }

    /// Hands other apps' audio back, as dictation does today.
    static func deactivateNotifyingOthers() {
        #if os(iOS)
            try? AVAudioSession.sharedInstance().setActive(
                false, options: .notifyOthersOnDeactivation)
        #endif
    }
}
