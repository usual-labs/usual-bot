#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import UsualUI

    /// The bar's Stop while the gateway transcribes: not disabled, which dimmed its circle, yet
    /// still nothing VoiceOver can press. It reads as "Transcribing", under way, not as a button.
    @MainActor @Suite(.timeLimit(.minutes(6))) struct DictationSpinnerTests {
        @MainActor final class Starts {
            var count = 0
        }

        @Test func theBarsTranscribingStopIsntDimmedAndHasNothingToPress() async throws {
            let ears = TestEars()
            let dictation = Dictation()
            dictation.start(after: "", ears: ears, update: { _ in })
            for _ in 0..<400 where dictation.state != .listening { await Task.yield() }
            dictation.stopToEdit()
            try #require(dictation.state == .transcribing)
            let starts = Starts()
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 100, height: 100), styleMask: [.borderless], backing: .buffered,
                defer: false)
            window.isReleasedWhenClosed = false
            window.contentView = NSHostingView(
                rootView: MicButton(dictation: dictation, bar: true) { starts.count += 1 }
                    // SwiftUI makes accessibility elements only with this on (`CallTrayTests.elements`).
                    .environment(\.accessibilityEnabled, true))
            var found: AnyObject?
            for _ in 0..<20 where found == nil {
                window.contentView?.layoutSubtreeIfNeeded()
                await Task.yield()
                found = Self.element(labelled: "Transcribing", in: try #require(window.contentView))
            }
            let spinner = try #require(found, "no Transcribing element")
            // Not disabled: that dimmed the circle (59,59,60 beside ✕'s 72,72,75 in dark).
            #expect(spinner.isAccessibilityEnabled?() == true)
            // A busy indicator to VoiceOver, with nothing to press.
            #expect(spinner.accessibilityRole?() != .button)
            #expect(spinner.accessibilityActionNames?().contains(.press) != true)
            _ = spinner.accessibilityPerformPress?()
            #expect(starts.count == 0)
            // Words in: still Transcribing, not Stop. Stop coming back was the flicker.
            ears.hears("Ship it.")
            for _ in 0..<400 where !dictation.awaitsKeys { await Task.yield() }
            try #require(dictation.awaitsKeys)
            let host = try #require(window.contentView)
            var shown: AnyObject?
            // Stop's label stays "Transcribing" while the state does; the flicker is Stop becoming
            // a button again. Wait until that button is back, or the spinner is still not one.
            try await poll(
                "the bar after the words",
                step: { host.layoutSubtreeIfNeeded() },
                until: {
                    shown = Self.element(labelled: "Transcribing", in: host)
                    return shown != nil
                })
            #expect(shown?.accessibilityRole?() != .button, "Stop came back once the words landed")
            dictation.cancel()
        }

        private static func element(labelled label: String, in view: NSView) -> AnyObject? {
            func walk(_ element: Any) -> AnyObject? {
                // SwiftUI's elements answer AppKit's accessibility calls without its protocol.
                let object = element as AnyObject
                if object.isAccessibilityElement?() == true, object.accessibilityLabel?() == label { return object }
                for child in object.accessibilityChildren?() ?? [] {
                    if let found = walk(child) { return found }
                }
                return nil
            }
            return walk(view)
        }
    }
#endif
