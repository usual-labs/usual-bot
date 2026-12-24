#if os(macOS)
    import AppKit
    import Observation
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// The Mac's call is a tray in the message box's glass (`CallTray`): a 44 pt band over the
    /// box's row, which stays as it was, the chat moving up by exactly the band. And the call's
    /// time, which belongs to the call, not to whichever engine runs it.
    @MainActor @Suite(.timeLimit(.minutes(6))) struct CallTrayTests {
        /// A call that never reaches a microphone.
        @MainActor @Observable final class FakeCall: CallEngine, CallHearing {
            let thread: ChatThread
            var phase: VoiceCall.Phase
            var transcript: [VoiceCall.Line] = []
            var heard = ""
            var levels = [Double](repeating: 0, count: 14)
            var muted = false
            var ear = CallEar.waiting
            var notice: CallWatch.Notice?

            private(set) var starts = 0

            init(phase: VoiceCall.Phase = .listening, notice: CallWatch.Notice? = nil, chat: String = "forge") {
                thread = ChatThread(contactID: chat) { nil }
                self.phase = phase
                self.notice = notice
            }

            /// A call that was connecting comes up.
            func start() async {
                starts += 1
                if phase == .starting { phase = .listening }
            }
            func end() { phase = .ended }
        }

        final class Frames {
            var box = CGRect.zero { didSet { changes += 1 } }
            var last = CGRect.zero { didSet { changes += 1 } }
            var conversation = CGRect.zero { didSet { changes += 1 } }
            /// How many times a frame came in: `layOut` waits until it stops.
            var changes = 0
        }

        private struct Probe: ViewModifier {
            let frames: Frames
            let into: ReferenceWritableKeyPath<Frames, CGRect>

            func body(content: Content) -> some View {
                content.onGeometryChange(for: CGRect.self) {
                    $0.frame(in: .named("pane"))
                } action: {
                    frames[keyPath: into] = $0
                }
            }
        }

        private static let forge = Contact(id: "forge", name: "Forge")
        private static let words = String(repeating: "A reply long enough to wrap over a few lines. ", count: 8)
        nonisolated static let zooms: [DynamicTypeSize] = [.small, .large, .xLarge, .xxxLarge]
        /// The Mac's narrowest box is 320 pt (a 448 pt window); 288 for room to spare. At 240 and
        /// the largest text the time and three buttons alone are wider than the box.
        nonisolated static let widths: [CGFloat] = [288, 320, 420, 560, 768]

        private func layOut(
            _ view: some View, width: CGFloat, zoom: DynamicTypeSize = .large, watching frames: Frames? = nil,
            until ready: (() -> Bool)? = nil,
            read: (NSView) -> Void = { _ in }
        ) async throws {
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: width, height: 900), styleMask: [.borderless],
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            window.contentView = NSHostingView(
                rootView:
                    view
                    .frame(width: width, height: 900)
                    .coordinateSpace(.named("pane"))
                    .environment(\.windowZoom, zoom)
                    // SwiftUI makes accessibility elements only with this on (`elements(in:)`).
                    .environment(\.accessibilityEnabled, true)
                    .dynamicTypeSize(zoom))
            try await poll("the tray laid out", step: { window.contentView?.layoutSubtreeIfNeeded() }) {
                if let ready { return ready() }
                if let frames {
                    guard frames.box.height > 0 else { return false }
                    // The pane also reports the conversation and its last bubble.
                    if frames.conversation != .zero || frames.last != .zero {
                        return frames.conversation.height > 0 && frames.last.height > 0
                    }
                    return true
                }
                guard let content = window.contentView else { return false }
                let labels = Self.elements(in: content).map(\.label)
                return labels.contains("End call") || labels.contains("Call failed")
            }
            if let content = window.contentView { read(content) }
            window.contentView = nil
        }

        private func box(tray: CallTray?, frames: Frames) -> some View {
            MessageBox(
                conversation: "forge", text: .constant(""), placeholder: "Ask Forge", isRunning: false, canSend: true,
                stopLabel: "Stop", inCall: tray != nil, tray: tray, send: { _ in }, stop: {}
            )
            .modifier(Probe(frames: frames, into: \.box))
        }

        private func tray(_ call: FakeCall = FakeCall()) -> CallTray {
            CallTray(contact: Self.forge, engine: call)
        }

        /// A chat as `ThreadPane` hosts it on the Mac: the box over the conversation, which leaves
        /// the box's measured height as room at its end.
        private struct Pane: View {
            let calling: Bool
            let frames: Frames
            let tray: () -> CallTray
            @State private var room: CGFloat?

            var body: some View {
                ScrollView {
                    VStack(spacing: 8) {
                        AgentBubble { Text(verbatim: CallTrayTests.words) }
                        AgentBubble { Text(verbatim: CallTrayTests.words) }.modifier(
                            Probe(frames: frames, into: \.last))
                    }
                    .inConversationColumn(margin: ThreadPane.contentMargin)
                    .frame(maxWidth: .infinity)
                    .modifier(Probe(frames: frames, into: \.conversation))
                }
                .defaultScrollAnchor(.bottom)
                .leavesRoomForComposer(room)
                .overlay(alignment: .bottom) {
                    MessageBox(
                        conversation: "forge", text: .constant(""), placeholder: "Ask Forge", isRunning: false,
                        canSend: true, stopLabel: "Stop", inCall: calling, tray: calling ? tray() : nil, send: { _ in },
                        stop: {}
                    )
                    .modifier(Probe(frames: frames, into: \.box))
                    .onGeometryChange(for: CGFloat.self, of: \.size.height) { room = $0 }
                    .inConversationColumn(margin: ThreadPane.composerMargin)
                    .padding(.bottom, ThreadPane.composerBottomMargin)
                }
            }
        }

        @Test(arguments: zooms) func theTrayIsABandOverTheBoxsRowAndTheRowIsAsItWas(zoom: DynamicTypeSize) async throws
        {
            let plain = Frames()
            let calling = Frames()
            try await layOut(box(tray: nil, frames: plain), width: 768, zoom: zoom, watching: plain)
            try await layOut(box(tray: tray(), frames: calling), width: 768, zoom: zoom, watching: calling)
            #expect(calling.box.width == plain.box.width)
            // 44 pt at actual size, and the box's one-line height at every zoom.
            if zoom == .large { #expect(plain.box.height == 44) }
            // What the pointer's hold takes for the band before the tray has shown.
            #expect(CallTray.bandHeight(for: zoom) == plain.box.height)
            // The band as tall as the box's row, and its hairline at the row's top.
            let hairline = calling.box.height - 2 * plain.box.height
            #expect(hairline > 0 && hairline <= 1, "\(calling.box.height) \(plain.box.height)")
        }

        @Test func aNoticeGrowsTheTrayByItsLine() async throws {
            let listening = Frames()
            let notice = Frames()
            try await layOut(box(tray: tray(), frames: listening), width: 768, watching: listening)
            try await layOut(
                box(tray: tray(FakeCall(notice: .notHeard)), frames: notice), width: 768, watching: notice,
                until: { notice.box.height > listening.box.height + 30 })
            #expect(notice.box.height > listening.box.height + 30)
            #expect(notice.box.width == listening.box.width)
        }

        @Test func theChatMovesUpByTheTrayAndKeepsItsGapAndWidth() async throws {
            let plain = Frames()
            let calling = Frames()
            try await layOut(Pane(calling: false, frames: plain) { tray() }, width: 900, watching: plain)
            try await layOut(Pane(calling: true, frames: calling) { tray() }, width: 900, watching: calling)
            #expect(calling.conversation.width == plain.conversation.width)
            #expect(calling.last.size == plain.last.size)
            let gap = plain.box.minY - plain.last.maxY
            #expect(abs((calling.box.minY - calling.last.maxY) - gap) < 1)
            #expect(abs((plain.last.maxY - calling.last.maxY) - (calling.box.height - plain.box.height)) < 1)
        }

        /// What VoiceOver finds in `view`, in its order, with where each is in the window.
        static func elements(in view: NSView) -> [(label: String, frame: CGRect)] {
            var found: [(String, CGRect)] = []
            func walk(_ element: Any) {
                // SwiftUI's elements answer AppKit's accessibility calls without its protocol.
                let object = element as AnyObject
                // Text reads its words as its value.
                let value = (element as? NSObject)?.value(forKey: "accessibilityValue") as? String
                let label = [object.accessibilityLabel?(), value].compactMap { $0 }.first { !$0.isEmpty } ?? ""
                if !label.isEmpty, object.isAccessibilityElement?() == true, let frame = object.accessibilityFrame?() {
                    let origin = view.window?.frame.origin ?? .zero
                    found.append((label, frame.offsetBy(dx: -origin.x, dy: -origin.y)))
                }
                for child in object.accessibilityChildren?() ?? [] { walk(child) }
            }
            walk(view)
            return found
        }

        @Test(arguments: widths) func theTrayNeverAsksForMoreThanItIsOffered(width: CGFloat) async throws {
            for zoom in [DynamicTypeSize.large, .xxxLarge] {
                var labels: [(label: String, frame: CGRect)] = []
                try await layOut(tray(), width: width, zoom: zoom, read: { labels = Self.elements(in: $0) })
                // Every control is inside the width it was given, End last of all.
                let end = labels.first { $0.label == "End call" }
                #expect(end != nil, "\(width) at \(zoom)")
                for element in labels {
                    #expect(
                        element.frame.minX >= -0.5 && element.frame.maxX <= width + 0.5,
                        "\(element.label) at \(width), \(zoom)")
                }
            }
        }

        @Test func voiceOverReadsTheTrayInOrder() async throws {
            var labels: [String] = []
            try await layOut(
                tray(FakeCall(notice: .notHeard)), width: 768,
                read: { labels = Self.elements(in: $0).map(\.label) })
            let tray = labels.filter {
                ["Listening", "Call time, 0 seconds", "Call settings", "Mute", "End call"].contains($0)
                    || $0.hasPrefix("No words heard")
            }
            #expect(tray.count == 6, "\(labels)")
            #expect(tray.first?.hasPrefix("No words heard") == true)
            #expect(
                Array(tray.dropFirst()) == ["Listening", "Call time, 0 seconds", "Call settings", "Mute", "End call"])
        }

        @Test func theTimersPillIsAsWideConnectingAsCountingAndFailed() {
            let start = Date(timeIntervalSinceReferenceDate: 1000)
            var clock = CallClock()
            let connecting = NSHostingController(rootView: TrayTimer(clock: clock, showing: .connecting)).view
                .fittingSize
            // Up 14 s, then failed: the time holds still, whatever the real clock says.
            clock.take(.listening, at: start)
            clock.take(.failed("The microphone stopped."), at: start.addingTimeInterval(14))
            let counting = NSHostingController(rootView: TrayTimer(clock: clock, showing: .time)).view.fittingSize
            let failed = NSHostingController(rootView: TrayTimer(clock: clock, showing: .failed)).view.fittingSize
            #expect(connecting == counting)
            #expect(failed == counting)
            #expect(connecting.height == 28)
        }

        @Test func aFailedCallReadsAsFailed() {
            #expect(TrayTimer.text(seconds: nil, showing: .failed) == "–:––")
            #expect(TrayTimer.text(seconds: 72, showing: .failed) == "–:––")
            #expect(TrayTimer.spoken(seconds: nil, showing: .failed) == "Call failed")
            #expect(TrayTimer.text(seconds: nil, showing: .connecting) == "Connecting…")
            #expect(TrayTimer.text(seconds: 72, showing: .time) == "1:12")
            #expect(TrayTimer.spoken(seconds: 72, showing: .time) == "Call time, 1 minute, 12 seconds")
        }

        @Test func aFailedCallHasNothingToMute() async throws {
            var labels: [String] = []
            try await layOut(
                tray(FakeCall(phase: .failed("The microphone stopped."))), width: 768,
                read: { labels = Self.elements(in: $0).map(\.label) })
            #expect(labels.contains("Call failed"))
            #expect(labels.contains("Mute"))
            #expect(!labels.contains("Unmute"))
        }

        // MARK: - The call's time

        @Test func theClockStartsWhenTheCallFirstComesUp() {
            let start = Date(timeIntervalSinceReferenceDate: 1000)
            var clock = CallClock()
            clock.take(.starting, at: start)
            #expect(clock.seconds(at: start.addingTimeInterval(5)) == nil)
            clock.take(.listening, at: start.addingTimeInterval(2))
            #expect(clock.seconds(at: start.addingTimeInterval(74)) == 72)
        }

        @Test func anEngineSwitchIsStillOneCall() {
            let start = Date(timeIntervalSinceReferenceDate: 1000)
            var clock = CallClock()
            clock.take(.listening, at: start)
            // Use On-device: a new engine, starting again.
            clock.take(.starting, at: start.addingTimeInterval(30))
            clock.take(.listening, at: start.addingTimeInterval(31))
            clock.take(.speaking, at: start.addingTimeInterval(40))
            #expect(clock.seconds(at: start.addingTimeInterval(72)) == 72)
        }

        @Test func aFailureStopsTheClockAndACallThatNeverCameUpHasNone() {
            let start = Date(timeIntervalSinceReferenceDate: 1000)
            var clock = CallClock()
            clock.take(.listening, at: start)
            clock.take(.failed("The microphone stopped."), at: start.addingTimeInterval(20))
            #expect(clock.seconds(at: start.addingTimeInterval(60)) == 20)
            var never = CallClock()
            never.take(.failed("No microphone."), at: start)
            never.take(.ended, at: start.addingTimeInterval(3))
            #expect(never.seconds(at: start.addingTimeInterval(3)) == nil)
            #expect(!never.cameUp)
        }

        @Test func theTimeReadsAsAClock() {
            #expect(CallClock.text(0) == "0:00")
            #expect(CallClock.text(72) == "1:12")
            #expect(CallClock.text(3599) == "59:59")
            #expect(CallClock.text(3723) == "1:02:03")
        }

        @Test func backUpAfterAFailureTheTimeDownDoesntCount() {
            let start = Date(timeIntervalSinceReferenceDate: 1000)
            var clock = CallClock()
            clock.take(.listening, at: start)
            clock.take(.failed("The gateway stopped answering."), at: start.addingTimeInterval(20))
            // Use On-device, 40 s later.
            clock.take(.starting, at: start.addingTimeInterval(60))
            clock.take(.listening, at: start.addingTimeInterval(61))
            #expect(clock.seconds(at: start.addingTimeInterval(71)) == 30)
        }

        @Test func hangingUpGivesTheTimeOnceTheCallCameUp() {
            let start = Date(timeIntervalSinceReferenceDate: 1000)
            var now = start
            let up = CallSession(engine: FakeCall(phase: .listening))
            up.hooks.now = { now }
            up.phaseChanged(.listening)
            now = start.addingTimeInterval(72)
            #expect(up.hangUp() == 72)
            // Once: the second way it ends (the tray going) finds it over.
            #expect(up.hangUp() == nil)
            let failed = CallSession(engine: FakeCall(phase: .starting))
            failed.hooks.now = { now }
            failed.phaseChanged(.failed("No microphone."))
            #expect(failed.hangUp() == nil)
        }
    }
#endif
