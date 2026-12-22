#if os(macOS)
    import AppKit
    import Observation
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// A call changes nothing in the conversation's layout: the call bar takes the width it's
    /// offered and never more, and the pane's bars can't widen the chat under them. Laid out at
    /// iPhone widths with the Mac's metrics, which are the wider ones (44 pt buttons, 12 pt gaps).
    @MainActor struct CallBarWidthTests {
        /// A call that never reaches a microphone.
        @MainActor @Observable final class FakeCall: CallEngine {
            let thread: ChatThread
            var phase: VoiceCall.Phase
            var transcript: [VoiceCall.Line] = []
            var heard = ""
            var levels = (0..<14).map { Double($0 % 5) / 5 }
            var muted = false

            init(thread: ChatThread, phase: VoiceCall.Phase = .listening) {
                self.thread = thread
                self.phase = phase
            }

            func start() async {}
            func end() {}
        }

        final class Frames {
            var bar = CGRect.zero
            var conversation = CGRect.zero
            var last = CGRect.zero
            var box = CGRect.zero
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

        enum State: CaseIterable {
            case plain, settings, transcript, problem
        }

        nonisolated static let widths: [CGFloat] = [320, 375, 393, 402, 430, 440]
        private static let forge = Contact(id: "forge", name: "Forge")
        private static let words = String(
            repeating: "A reply long enough to wrap over several lines at a phone's width. ", count: 6)

        private func bar(_ state: State, frames: Frames) -> some View {
            let call = FakeCall(
                thread: ChatThread(contactID: "forge") { nil },
                phase: state == .problem
                    ? .failed("The microphone stopped. End any other call using it, then call again.")
                    : .listening)
            if state == .transcript {
                call.transcript = [
                    VoiceCall.Line(fromYou: true, text: "What's on today?"),
                    VoiceCall.Line(fromYou: false, text: Self.words),
                ]
            }
            let panel: CallBar.Panel? =
                switch state {
                case .settings: .settings
                case .transcript: .transcript
                default: nil
                }
            return CallBar(contact: Self.forge, engine: call, panel: panel)
                .modifier(Probe(frames: frames, into: \.bar))
        }

        /// A chat's conversation with its message box, and the call bar over it as `ThreadPane`
        /// hosts it.
        private func pane(calling: Bool, frames: Frames) -> some View {
            ScrollView {
                VStack(spacing: 8) {
                    AgentBubble { Text(verbatim: Self.words) }
                    AgentBubble { Text(verbatim: Self.words) }.modifier(Probe(frames: frames, into: \.last))
                }
                .inConversationColumn(margin: ThreadPane.contentMargin)
                .frame(maxWidth: .infinity)
                .modifier(Probe(frames: frames, into: \.conversation))
            }
            .paneBar(edge: .top) {
                if calling { bar(.plain, frames: frames) }
            }
            .paneBar(edge: .bottom) {
                Color.clear.frame(height: 44)
                    .modifier(Probe(frames: frames, into: \.box))
                    .inConversationColumn(margin: ThreadPane.composerMargin)
            }
        }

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
            for _ in 0..<6 {
                window.contentView?.layoutSubtreeIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
            }
            window.contentView = nil
        }

        @Test(arguments: [402, 375] as [CGFloat])
        func aCallLeavesTheConversationAsItWas(width: CGFloat) {
            let before = Frames()
            layOut(pane(calling: false, frames: before), width: width)
            let during = Frames()
            layOut(pane(calling: true, frames: during), width: width)
            #expect(during.bar.width > 0)
            #expect(during.conversation.minX == before.conversation.minX)
            #expect(during.conversation.width == before.conversation.width)
            #expect(during.conversation.width == width)
            // Same width and the same wrapping: only the bar's inset moves it down.
            #expect(during.last.minX == before.last.minX)
            #expect(during.last.size == before.last.size)
            #expect(during.box.minX == before.box.minX)
            #expect(during.box.width == before.box.width)
        }

        /// The guard, whatever the bar: one that asks 6 pt more than the pane has is clipped to the
        /// pane, and the conversation and the box keep their width. Also in a navigation stack, as
        /// on iPhone. The Mac's `safeAreaBar` passes this without the guard too: the widening was
        /// seen on iPhone, which this package's tests can't lay out.
        @Test(arguments: [false, true])
        func anOverWideBarCantWidenThePane(inStack: Bool) {
            for width in [402, 375] as [CGFloat] {
                let frames = Frames()
                let pane = ScrollView {
                    AgentBubble { Text(verbatim: Self.words) }.modifier(Probe(frames: frames, into: \.last))
                        .inConversationColumn(margin: ThreadPane.contentMargin)
                        .frame(maxWidth: .infinity)
                        .modifier(Probe(frames: frames, into: \.conversation))
                }
                .paneBar(edge: .top) {
                    Color.clear.frame(width: width + 6, height: 60).modifier(Probe(frames: frames, into: \.bar))
                }
                .paneBar(edge: .bottom) {
                    Color.clear.frame(height: 44).modifier(Probe(frames: frames, into: \.box))
                        .inConversationColumn(margin: ThreadPane.composerMargin)
                }
                if inStack { layOut(NavigationStack { pane }, width: width) } else { layOut(pane, width: width) }
                #expect(frames.bar.width == width + 6)
                #expect(frames.conversation.minX == 0)
                #expect(frames.conversation.width == width)
                #expect(frames.box.minX == ThreadPane.composerMargin)
                #expect(frames.box.width == width - 2 * ThreadPane.composerMargin)
            }
        }

        /// iPhone's metrics, which a Mac test can't draw: avatar and buttons 40 pt, 8 pt gaps.
        @Test func onAPhoneTheDotsGiveWayAndNothingElseDoes() {
            let roomy = CallBarRow.Spacing(leading: 18, trailing: 10, gap: 8)
            func plan(_ screen: CGFloat) -> CallBarRow.Plan {
                CallBarRow.plan(width: screen - 32, avatar: 40, dots: 108, buttons: [40, 40, 40, 40], roomy: roomy)
            }
            // Everything but the dots: 18 + 40 + 5 × 8 + 4 × 40 + 10 = 268 pt.
            #expect(plan(440) == .init(spacing: roomy, showsAvatar: true, dots: 108))
            #expect(plan(402) == .init(spacing: roomy, showsAvatar: true, dots: 102))
            #expect(plan(375) == .init(spacing: roomy, showsAvatar: true, dots: 75))
            #expect(plan(320) == .init(spacing: roomy, showsAvatar: true, dots: 20))
            // Narrower than any iPhone: the spacing, then the avatar.
            let squeezed = plan(310)
            #expect(squeezed.showsAvatar && squeezed.dots == 20 && squeezed.spacing.gap < 8)
            #expect(plan(250) == .init(spacing: CallBarRow.tight, showsAvatar: false, dots: 28))
            #expect(plan(200).dots == 0)
        }

        @Test(arguments: widths)
        func theBarNeverAsksForMoreThanItIsOffered(width: CGFloat) {
            for zoom in Zoom.levels {
                for state in State.allCases {
                    let frames = Frames()
                    layOut(bar(state, frames: frames).frame(maxWidth: .infinity), width: width, zoom: zoom)
                    #expect(frames.bar.width > 0, "\(state) at \(zoom)")
                    #expect(frames.bar.minX >= 0, "\(state) at \(zoom)")
                    #expect(frames.bar.maxX <= width, "\(state) at \(zoom)")
                }
            }
        }
    }
#endif
