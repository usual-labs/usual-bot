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
    @MainActor struct CallTrayTests {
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

            init(phase: VoiceCall.Phase = .listening, notice: CallWatch.Notice? = nil) {
                thread = ChatThread(contactID: "forge") { nil }
                self.phase = phase
                self.notice = notice
            }

            func start() async {}
            func end() { phase = .ended }
        }

        final class Frames {
            var box = CGRect.zero
            var last = CGRect.zero
            var conversation = CGRect.zero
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
        nonisolated static let widths: [CGFloat] = [240, 288, 320, 420, 560, 768]

        private func layOut(_ view: some View, width: CGFloat, zoom: DynamicTypeSize = .large) {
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
                    .dynamicTypeSize(zoom))
            for _ in 0..<8 {
                window.contentView?.layoutSubtreeIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
            }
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

        @Test(arguments: zooms) func theTrayIsABandOverTheBoxsRowAndTheRowIsAsItWas(zoom: DynamicTypeSize) {
            let plain = Frames()
            let calling = Frames()
            layOut(box(tray: nil, frames: plain), width: 768, zoom: zoom)
            layOut(box(tray: tray(), frames: calling), width: 768, zoom: zoom)
            #expect(calling.box.width == plain.box.width)
            // 44 pt at actual size, and the box's one-line height at every zoom.
            if zoom == .large { #expect(plain.box.height == 44) }
            // The band as tall as the box's row, and its hairline at the row's top.
            let hairline = calling.box.height - 2 * plain.box.height
            #expect(hairline > 0 && hairline <= 1, "\(calling.box.height) \(plain.box.height)")
        }

        @Test func aNoticeGrowsTheTrayByItsLine() {
            let listening = Frames()
            let notice = Frames()
            layOut(box(tray: tray(), frames: listening), width: 768)
            layOut(box(tray: tray(FakeCall(notice: .notHeard)), frames: notice), width: 768)
            #expect(notice.box.height > listening.box.height + 30)
            #expect(notice.box.width == listening.box.width)
        }

        @Test func theChatMovesUpByTheTrayAndKeepsItsGapAndWidth() {
            let plain = Frames()
            let calling = Frames()
            layOut(Pane(calling: false, frames: plain) { tray() }, width: 900)
            layOut(Pane(calling: true, frames: calling) { tray() }, width: 900)
            #expect(calling.conversation.width == plain.conversation.width)
            #expect(calling.last.size == plain.last.size)
            let gap = plain.box.minY - plain.last.maxY
            #expect(abs((calling.box.minY - calling.last.maxY) - gap) < 1)
            #expect(abs((plain.last.maxY - calling.last.maxY) - (calling.box.height - plain.box.height)) < 1)
        }

        @Test(arguments: widths) func theTrayNeverAsksForMoreThanItIsOffered(width: CGFloat) {
            for zoom in [DynamicTypeSize.large, .xxxLarge] {
                let host = NSHostingController(
                    rootView: tray().environment(\.windowZoom, zoom).dynamicTypeSize(zoom))
                let size = host.sizeThatFits(in: CGSize(width: width, height: 400))
                #expect(size.width <= width + 0.5, "\(width) at \(zoom)")
            }
        }

        @Test func theTimersPillIsAsWideConnectingAsCounting() {
            var clock = CallClock()
            let connecting = NSHostingController(rootView: TrayTimer(clock: clock, connecting: true)).view.fittingSize
            // The view reads the time itself: 0:14 or so.
            clock.take(.listening, at: Date().addingTimeInterval(-14))
            let counting = NSHostingController(rootView: TrayTimer(clock: clock, connecting: false)).view.fittingSize
            #expect(connecting == counting)
            #expect(connecting.height == 28)
        }

        @Test func aCallThatFailedBeforeConnectingReadsNoTimeNotConnecting() {
            var clock = CallClock()
            clock.take(.failed("The microphone stopped."), at: .now)
            let seconds = clock.seconds(at: .now)
            #expect(seconds == nil)
            #expect(TrayTimer.text(seconds: seconds, connecting: false) == "0:00")
            #expect(TrayTimer.spoken(seconds: seconds, connecting: false) == "Not connected")
            #expect(TrayTimer.text(seconds: nil, connecting: true) == "Connecting…")
            #expect(TrayTimer.text(seconds: 72, connecting: false) == "1:12")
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

        @Test func hangingUpGivesTheTimeOnceTheCallCameUp() {
            let start = Date(timeIntervalSinceReferenceDate: 1000)
            let up = CallSession(engine: FakeCall(phase: .listening))
            up.phaseChanged(.listening, at: start)
            #expect(up.hangUp(at: start.addingTimeInterval(72)) == 72)
            let failed = CallSession(engine: FakeCall(phase: .starting))
            failed.phaseChanged(.failed("No microphone."), at: start)
            #expect(failed.hangUp(at: start.addingTimeInterval(5)) == nil)
        }
    }
#endif
