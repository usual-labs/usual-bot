import Foundation
import Testing

@testable import UsualUI

#if os(iOS)
    import UIKit
#endif

/// iPhone: leaving the app stops dictation and keeps the words already in the box, as voice
/// notes do. The same stop is what `stopForLeaving` does, so a Mac test can drive it too.
@MainActor struct DictationAwayTests {
    @Test func dictationStopsWhenTheAppLeavesAndKeepsItsWords() async {
        let box = Box()
        let dictation = Dictation()
        let recognizer = FakeRecognizer()
        await dictation.listen(into: box, with: recognizer)
        recognizer.hears("Ship it")
        #expect(box.text == "Ship it")
        #expect(dictation.state == .listening)
        #if os(iOS)
            NotificationCenter.default.post(name: UIApplication.didEnterBackgroundNotification, object: nil)
        #else
            dictation.stopForLeaving()
        #endif
        #expect(dictation.state == .idle, "dictation kept listening after the app left the screen")
        #expect(box.text == "Ship it")
    }
}

@MainActor
private final class Box {
    var text = ""
}

@MainActor
private final class FakeRecognizer: SpeechRecording {
    private var callbacks: SpeechCallbacks?

    func start(_ callbacks: SpeechCallbacks) -> FakeRecognizer {
        self.callbacks = callbacks
        return self
    }

    nonisolated func stop() {}

    func hears(_ words: String) {
        callbacks?.onText(words, false)
    }
}

extension Dictation {
    fileprivate func listen(into box: Box, with recognizer: FakeRecognizer) async {
        permission = { nil }
        self.recognizer = { recognizer.start($0) }
        await start(after: box.text, current: { box.text }, update: { box.text = $0 })?.value
    }
}
