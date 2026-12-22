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
            // Asked for its ideal, the row is the compact one: 288 pt, the bar 320 with its margins.
            #expect(
                CallBarRow.plan(width: nil, avatar: 40, dots: 108, buttons: [40, 40, 40, 40], roomy: roomy)
                    == .init(spacing: roomy, showsAvatar: true, dots: 20))
        }

        /// Every zoom and state at once, in one window: each bar in a pane of its own, `width` by
        /// 900 as `layOut` offers, measured from that pane's edge. A window each was 24 windows a
        /// width, and the suite's longest test.
        @Test(arguments: widths)
        func theBarNeverAsksForMoreThanItIsOffered(width: CGFloat) {
            let cases = Zoom.levels.flatMap { zoom in State.allCases.map { (zoom: zoom, state: $0) } }
            let frames = cases.map { _ in Frames() }
            let bars = cases.indices.map { index in
                AnyView(
                    bar(cases[index].state, frames: frames[index])
                        .frame(maxWidth: .infinity)
                        .frame(width: width, height: 900)
                        .coordinateSpace(.named("pane"))
                        .environment(\.windowZoom, cases[index].zoom)
                        .dynamicTypeSize(cases[index].zoom))
            }
            layOut(VStack(spacing: 0) { ForEach(bars.indices, id: \.self) { bars[$0] } }, width: width)
            for (index, (zoom, state)) in cases.enumerated() {
                #expect(frames[index].bar.width > 0, "\(state) at \(zoom)")
                #expect(frames[index].bar.minX >= 0, "\(state) at \(zoom)")
                #expect(frames[index].bar.maxX <= width, "\(state) at \(zoom)")
            }
        }

        /// Plain children of known sizes in a `CallBarRow`, given in a scrambled order: the row goes
        /// by their roles. Dots of 4 pt with 4 pt gaps, as `VoiceDots` draws them.
        private struct Row: View {
            let frames: [String: CGRect].Box

            var body: some View {
                CallBarRow(roomy: .init(leading: 18, trailing: 10, gap: 8)) {
                    probe("end", Color.red.frame(width: 40, height: 40)).callBarRole(.button)
                    NewestDots(spacing: 4) {
                        ForEach(0..<14) { index in
                            probe("dot \(index)", Capsule().frame(width: 4, height: 10))
                        }
                    }
                    .clipped()
                    .callBarRole(.dots)
                    probe("avatar", Circle().frame(width: 40, height: 40)).callBarRole(.avatar)
                    ForEach(0..<3) { _ in Color.gray.frame(width: 40, height: 40).callBarRole(.button) }
                }
            }

            private func probe(_ name: String, _ view: some View) -> some View {
                view.onGeometryChange(for: CGRect.self) {
                    $0.frame(in: .named("pane"))
                } action: {
                    frames.value[name] = $0
                }
            }
        }

        private func row(width: CGFloat, direction: LayoutDirection) -> [String: CGRect] {
            let frames = [String: CGRect].Box()
            layOut(Row(frames: frames).environment(\.layoutDirection, direction), width: width)
            return frames.value
        }

        /// Children go by role, not by where they're written; right to left, the row is mirrored,
        /// dots included: the newest sit next to the buttons, and the oldest go first, at the
        /// avatar's end.
        @Test func theRowGoesByRolesAndMirrorsRightToLeft() throws {
            let width: CGFloat = 288
            let ltr = row(width: width, direction: .leftToRight)
            #expect(ltr["avatar"]?.minX == 18)
            // The buttons keep their written order among themselves: "end" was written first.
            #expect(ltr["end"]?.maxX == width - 10 - 3 * (40 + 8))
            // 3 dots fit: the newest three, beside the avatar.
            let newest = try #require(ltr["dot 13"])
            #expect(abs(newest.minX - (18 + 40 + 8 + 16)) < 0.5)
            #expect(abs(try #require(ltr["dot 11"]).minX - (18 + 40 + 8)) < 0.5)
            #expect(try #require(ltr["dot 10"]).maxX <= 18 + 40 + 8)

            let rtl = row(width: width, direction: .rightToLeft)
            for (name, frame) in ltr {
                let mirrored = try #require(rtl[name])
                #expect(abs(mirrored.minX - (width - frame.maxX)) < 0.5, "\(name)")
            }
        }

        /// What `safeAreaBar` asks of what it holds: the pane's width, or nothing (its ideal).
        @Test func whatAPaneBarIsOffered() {
            let proposals = [CGFloat?].Box()
            layOut(
                ScrollView { Color.clear.frame(height: 2_000) }
                    .safeAreaBar(edge: .top, spacing: 0) { ProposalRecorder(proposals: proposals) { Color.clear } },
                width: 402)
            #expect(!proposals.value.isEmpty)
            #expect(proposals.value.allSatisfy { $0 != nil }, "\(proposals.value)")
        }

        private struct ProposalRecorder: Layout {
            let proposals: [CGFloat?].Box

            func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
                proposals.value.append(proposal.width)
                return CGSize(width: proposal.width ?? 10, height: 40)
            }

            func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {}
        }
    }
#endif

#if os(macOS)
    extension Array {
        /// A value a view's callbacks write and the test reads.
        final class Box {
            var value: [Element] = []
        }
    }

    extension Dictionary {
        final class Box {
            var value: [Key: Value] = [:]
        }
    }
#endif
