import Foundation
import HermesKit
import Observation
import SwiftUI
import Testing

@testable import HermesKit
@testable import UsualUI

#if os(macOS)
    import AppKit
#else
    import UIKit
#endif

/// iPhone: locking the phone or switching apps must leave a live call up. On today's code the
/// tray hangs up as soon as the scene goes to the background, on every platform.
@MainActor @Suite(.timeLimit(.minutes(6))) struct CallTrayAwayTests {
    @MainActor @Observable final class FakeCall: CallEngine {
        let thread: ChatThread
        var phase: VoiceCall.Phase
        var transcript: [VoiceCall.Line] = []
        var heard = ""
        var levels = [Double](repeating: 0, count: 14)
        var muted = false
        private(set) var starts = 0
        private(set) var microphoneOpen = false
        var onEnd: (() -> Void)?

        init(phase: VoiceCall.Phase = .listening, chat: String = "forge") {
            thread = ChatThread(contactID: chat) { nil }
            self.phase = phase
        }

        func start() async {
            starts += 1
            microphoneOpen = true
            if phase == .starting { phase = .listening }
        }
        func end() {
            microphoneOpen = false
            phase = .ended
            onEnd?()
        }
    }

    @MainActor @Observable final class Away {
        var phase = ScenePhase.active
        var ended = false
        var showsTray = true
        var trayLeft = false
        var holds = 0
        /// The host saw the scene leave, so the tray's `onChange` of the same value has had its turn.
        var sawBackground = false
        let call: FakeCall
        let session: CallSession
        init(_ call: FakeCall) {
            self.call = call
            session = CallSession(engine: call)
        }
    }

    private struct HostedTray: View {
        let away: Away

        var body: some View {
            Group {
                if away.showsTray {
                    CallTray(
                        contact: Contact(id: away.call.thread.contactID, name: "Forge"), session: away.session,
                        end: { away.ended = true }
                    )
                    .onDisappear { away.trayLeft = true }
                }
            }
            .environment(\.scenePhase, away.phase)
            .environment(
                \.callLinkHold, CallLinkHold(begin: { away.holds += 1 }, end: { away.holds -= 1 })
            )
            .onChange(of: away.phase) { _, phase in
                if phase == .background { away.sawBackground = true }
            }
            .onChange(of: away.showsTray) { _, shown in
                // The pane ends the call when the chat is no longer ready, even if the tray's
                // disappearance is ignored because the phone is locked.
                if !shown { away.session.finish() }
            }
        }
    }

    @Test func aCallStaysUpWhenTheSceneGoesToTheBackground() async throws {
        let call = FakeCall(phase: .starting)
        let away = Away(call)
        #if os(macOS)
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 420, height: 200), styleMask: [.borderless],
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            window.contentView = NSHostingView(rootView: HostedTray(away: away).frame(width: 420, height: 200))
            try await poll("the call to come up") {
                window.contentView?.layoutSubtreeIfNeeded()
                return call.phase == .listening
            }
            away.phase = .background
            try await poll("the scene to leave") {
                window.contentView?.layoutSubtreeIfNeeded()
                return away.sawBackground
            }
        #else
            let root = UIHostingController(rootView: HostedTray(away: away))
            let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 402, height: 200))
            window.rootViewController = root
            window.makeKeyAndVisible()
            try await poll("the call to come up") {
                root.view.layoutIfNeeded()
                return call.phase == .listening
            }
            away.phase = .background
            try await poll("the scene to leave") {
                root.view.layoutIfNeeded()
                return away.sawBackground
            }
        #endif
        #if os(macOS)
            #expect(call.phase == .ended, "a Mac call still ends when the app goes to the background")
            #expect(away.ended)
            window.contentView = nil
        #else
            #expect(call.phase == .listening, "the call ended when the scene went to the background")
            #expect(!away.ended, "the tray hung up when the scene went to the background")
            away.phase = .active
            window.isHidden = true
            window.rootViewController = nil
        #endif
    }

    #if os(iOS)
        /// The chat stops being ready while the phone is locked: the tray goes. The call must end
        /// with it, or the microphone stays on with nothing on screen.
        @Test func aTrayRemovedInTheBackgroundEndsTheCall() async throws {
            try await trayGoneInTheBackground(because: "the tray was removed")
        }

        /// Sign-out takes the chat away, which takes the tray with it.
        @Test func signingOutInTheBackgroundEndsTheCall() async throws {
            try await trayGoneInTheBackground(because: "signing out")
        }

        /// Deleting the Bot takes its chat away, which takes the tray with it.
        @Test func deletingTheBotInTheBackgroundEndsTheCall() async throws {
            try await trayGoneInTheBackground(because: "the Bot was deleted")
        }

        private func trayGoneInTheBackground(because reason: String) async throws {
            var deactivated = 0
            CallAudioSession.deactivateForTesting = { deactivated += 1 }
            defer { CallAudioSession.deactivateForTesting = nil }
            let call = FakeCall(phase: .starting)
            call.onEnd = { CallAudioSession.deactivate() }
            let away = Away(call)
            let root = UIHostingController(rootView: HostedTray(away: away))
            let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 402, height: 200))
            window.rootViewController = root
            window.makeKeyAndVisible()
            try await poll("the call to come up") {
                root.view.layoutIfNeeded()
                return call.phase == .listening && away.holds == 1
            }
            away.phase = .background
            try await poll("the scene to leave") {
                root.view.layoutIfNeeded()
                return away.sawBackground
            }
            away.showsTray = false
            try await poll("the call to end after \(reason)") {
                root.view.layoutIfNeeded()
                return away.trayLeft && call.phase == .ended && !call.microphoneOpen && deactivated == 1
                    && away.holds == 0
            }
            window.isHidden = true
            window.rootViewController = nil
        }
    #endif

    @Test func aMicrophoneThatGaveUpShowsTheLockedSentence() async throws {
        let sentence = CallAway.endedWhileLocked
        let call = FakeCall(phase: .failed(sentence))
        let away = Away(call)
        #if os(macOS)
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 420, height: 240), styleMask: [.borderless],
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            window.contentView = NSHostingView(
                rootView: HostedTray(away: away).frame(width: 420, height: 240)
                    .environment(\.accessibilityEnabled, true))
            try await poll("the locked sentence") {
                window.contentView?.layoutSubtreeIfNeeded()
                guard let content = window.contentView else { return false }
                return Self.labels(in: content).contains(sentence)
            }
            window.contentView = nil
        #else
            let root = UIHostingController(
                rootView: HostedTray(away: away).environment(\.accessibilityEnabled, true))
            let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 402, height: 240))
            window.rootViewController = root
            window.makeKeyAndVisible()
            try await poll("the locked sentence") {
                root.view.layoutIfNeeded()
                return Self.labels(in: root.view).contains(sentence)
            }
            window.isHidden = true
            window.rootViewController = nil
        #endif
    }

    /// What VoiceOver finds in `view`.
    private static func labels(in view: AnyObject) -> [String] {
        var found: [String] = []
        #if os(macOS)
            func walk(_ element: Any) {
                let object = element as AnyObject
                let value = (element as? NSObject)?.value(forKey: "accessibilityValue") as? String
                let label =
                    [object.accessibilityLabel?(), value].compactMap { $0 }.first { !$0.isEmpty } ?? ""
                if !label.isEmpty { found.append(label) }
                for child in object.accessibilityChildren?() ?? [] { walk(child) }
            }
            walk(view)
        #else
            func walk(_ view: UIView) {
                if let label = view.accessibilityLabel, !label.isEmpty { found.append(label) }
                if let value = view.accessibilityValue, !value.isEmpty { found.append(value) }
                for child in view.subviews { walk(child) }
                for element in view.accessibilityElements ?? [] {
                    if let child = element as? UIView {
                        walk(child)
                    } else if let object = element as? NSObject,
                        let label = object.accessibilityLabel, !label.isEmpty
                    {
                        found.append(label)
                    }
                }
            }
            if let view = view as? UIView { walk(view) }
        #endif
        return found
    }
}
