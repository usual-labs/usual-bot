#if os(macOS)
    import AppKit
    import Observation
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// A call changes nothing in the conversation's layout: the call's tray is inside the message
    /// box and takes the width it's offered and never more, and the pane's bars can't widen the
    /// chat under them. Laid out at iPhone widths, with iPhone's tray metrics (`TrayMetrics.phone`)
    /// where a Mac test can have them.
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
            var bar = CGRect.zero { didSet { changes += 1 } }
            var conversation = CGRect.zero { didSet { changes += 1 } }
            var last = CGRect.zero { didSet { changes += 1 } }
            var box = CGRect.zero { didSet { changes += 1 } }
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

        nonisolated static let widths: [CGFloat] = [375, 393, 402, 440]
        private static let forge = Contact(id: "forge", name: "Forge")
        private static let words = String(
            repeating: "A reply long enough to wrap over several lines at a phone's width. ", count: 6)

        private func tray(phase: VoiceCall.Phase = .listening) -> CallTray {
            CallTray(
                contact: Self.forge, engine: FakeCall(thread: ChatThread(contactID: "forge") { nil }, phase: phase))
        }

        /// A chat's conversation with its message box as iPhone hosts it (`ThreadPane`'s
        /// `iPhoneBottomBar`): a bar at the pane's bottom, the call's tray inside the box.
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
            .paneBar(edge: .bottom) {
                MessageBox(
                    conversation: "forge", text: .constant(""), placeholder: "Ask Forge", isRunning: false,
                    canSend: true, stopLabel: "Stop", inCall: calling, tray: calling ? tray() : nil, send: { _ in },
                    stop: {}
                )
                .modifier(Probe(frames: frames, into: \.box))
                .inConversationColumn(margin: ThreadPane.composerMargin)
            }
            .environment(\.trayMetrics, .phone)
        }

        private func layOut(
            _ view: some View, width: CGFloat, zoom: DynamicTypeSize = .large, watching frames: Frames? = nil,
            read: (NSView) -> Void = { _ in }
        ) {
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
                    // SwiftUI makes accessibility elements only with this on (`CallTrayTests.elements`).
                    .environment(\.accessibilityEnabled, true)
                    .dynamicTypeSize(zoom))
            // Until the frames are still for a few turns (`CallTrayTests.layOut`).
            var turns = 0
            var still = 0
            var seen = frames?.changes ?? 0
            while turns < 6 || (frames != nil && still < 4 && turns < 400) {
                window.contentView?.layoutSubtreeIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
                turns += 1
                let now = frames?.changes ?? 0
                still = now == seen ? still + 1 : 0
                seen = now
            }
            #expect(frames == nil || still >= 4, "The frames never settled in \(turns) turns.")
            if let content = window.contentView { read(content) }
            window.contentView = nil
        }

        /// The tray is inside the box, which keeps its place and width, so the conversation keeps
        /// its width and wrapping. The old bar over the chat asked 408 pt on a 402 pt phone.
        @Test(arguments: [402, 375] as [CGFloat])
        func aCallLeavesTheConversationAsItWas(width: CGFloat) {
            let before = Frames()
            layOut(pane(calling: false, frames: before), width: width, watching: before)
            let during = Frames()
            layOut(pane(calling: true, frames: during), width: width, watching: during)
            #expect(during.conversation.minX == before.conversation.minX)
            #expect(during.conversation.width == before.conversation.width)
            #expect(during.conversation.width == width)
            // Same width and the same wrapping.
            #expect(during.last.minX == before.last.minX)
            #expect(during.last.size == before.last.size)
            #expect(during.box.minX == before.box.minX)
            #expect(during.box.width == before.box.width)
            #expect(during.box.width == width - 2 * ThreadPane.composerMargin)
            // The box grew upwards by the tray: its row stays at the bottom.
            #expect(during.box.height > before.box.height + 40, "\(during.box.height) \(before.box.height)")
            #expect(abs(during.box.maxY - before.box.maxY) < 0.5)
        }

        /// The iPhone tray's numbers (`TrayMetrics.phone`): picture and buttons 34 pt, 6 pt inside
        /// the box's edge, 12 pt either side of the bars, 8 between the time and the buttons. The
        /// time as wide as "Connecting…" (104 pt here), 60 down to its digits. The box is the
        /// screen less 24 pt.
        @Test func onAPhoneTheTrayGivesWayInOrder() {
            let roomy = CallBarRow.Spacing(leading: 6, trailing: 6, gap: 12, buttonGap: 8)
            let tight = CallBarRow.Spacing(leading: 6, trailing: 6, gap: 4)
            func plan(box: CGFloat) -> CallBarRow.Plan {
                CallBarRow.plan(
                    width: box, avatar: 34, dots: 10_000, pill: 104, compactPill: 60, buttons: [34, 34, 34],
                    roomy: roomy, tight: tight)
            }
            // Everything but the bars: 6 + 34 + 12 + 12 + 104 + 8 + 3 × 34 + 2 × 8 + 6 = 300 pt.
            #expect(plan(box: 440 - 24) == .init(spacing: roomy, showsAvatar: true, dots: 116))
            #expect(plan(box: 402 - 24) == .init(spacing: roomy, showsAvatar: true, dots: 78))
            #expect(plan(box: 393 - 24) == .init(spacing: roomy, showsAvatar: true, dots: 69))
            #expect(plan(box: 375 - 24) == .init(spacing: roomy, showsAvatar: true, dots: 51))
            // 1. The bars, down to three: 20 pt.
            #expect(plan(box: 320) == .init(spacing: roomy, showsAvatar: true, dots: 20))
            // 2. The gaps, down to 4 pt.
            let squeezed = plan(box: 300)
            #expect(squeezed.showsAvatar && squeezed.dots == 20 && squeezed.spacing.gap < 12 && !squeezed.compactPill)
            // 3. The picture: its room goes to the bars. Tight without it, the rest is 234 pt.
            #expect(plan(box: 260) == .init(spacing: tight, showsAvatar: false, dots: 26))
            #expect(plan(box: 254) == .init(spacing: tight, showsAvatar: false, dots: 20))
            // 4. The time, down to its digits (the rest 190 pt); the three buttons stay whole.
            #expect(plan(box: 253) == .init(spacing: tight, showsAvatar: false, dots: 63, compactPill: true))
            #expect(plan(box: 170) == .init(spacing: tight, showsAvatar: false, dots: 0, compactPill: true))
        }

        /// The tray with iPhone's metrics and the box's button size at the steps of Dynamic Type it
        /// takes (34, 40 and the 50 pt cap), in each phone's box: every control is inside the width
        /// it's offered, End whole and last.
        @Test(arguments: widths)
        func theTrayNeverAsksForMoreThanItIsOffered(width: CGFloat) {
            let box = width - 2 * ThreadPane.composerMargin
            let sizes: [(zoom: DynamicTypeSize, button: CGFloat)] = [
                (.large, 34), (.xxxLarge, 40), (.accessibility5, 50),
            ]
            for size in sizes {
                for phase in [VoiceCall.Phase.starting, .listening] {
                    var labels: [(label: String, frame: CGRect)] = []
                    layOut(
                        tray(phase: phase)
                            .environment(\.trayMetrics, .phone)
                            .environment(\.composerButtonSize, size.button)
                            .frame(width: box),
                        width: box, zoom: size.zoom
                    ) { labels = CallTrayTests.elements(in: $0) }
                    let end = labels.last { $0.label == "End call" }
                    #expect(end.map { abs($0.frame.width - size.button) < 0.5 } == true, "\(width) at \(size.zoom)")
                    #expect(end.map { $0.frame.maxX <= box + 0.5 } == true, "\(width) at \(size.zoom)")
                    for element in labels {
                        #expect(
                            element.frame.minX >= -0.5 && element.frame.maxX <= box + 0.5,
                            "\(element.label) at \(width), \(size.zoom)")
                    }
                }
            }
        }

        /// iPhone: the tray's room comes and goes in one step, and only its look fades (`TrayAbove`):
        /// the box's height reaches the conversation once per call start and end, not once a frame.
        @Test func onAPhoneTheTraysRoomComesInOneStep() {
            let grows = false
            let calling = Calling()
            let frames = Frames()
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 402, height: 400), styleMask: [.borderless],
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            window.contentView = NSHostingView(
                rootView: StepBox(calling: calling, frames: frames, grows: grows).coordinateSpace(.named("pane")))
            /// The heights the box reported over `turns`, each once in a row.
            func heights(over turns: Int) -> [CGFloat] {
                var seen: [CGFloat] = []
                for _ in 0..<turns {
                    window.contentView?.layoutSubtreeIfNeeded()
                    RunLoop.main.run(until: Date().addingTimeInterval(0.01))
                    if seen.last != frames.box.height { seen.append(frames.box.height) }
                }
                return seen
            }
            #expect(heights(over: 10) == [46])
            withAnimation(.smooth(duration: 0.25)) { calling.on = true }
            let coming = heights(over: 40)
            withAnimation(.smooth(duration: 0.25)) { calling.on = false }
            let going = heights(over: 40)
            // Twice 46 and the hairline, at once, and back.
            #expect(coming.count == 1 && coming.last.map { $0 > 92 && $0 <= 93 } == true, "\(coming)")
            #expect(going == [46], "\(going)")
            window.contentView = nil
        }

        /// The control for the one above: the Mac's growing tray (`TrayAbove`, `grows: true`) shows
        /// `Reveal`'s progress of its band, and the box's room is whatever that progress makes it, so
        /// on each frame of an animation the room follows. Set here without an animation, since how
        /// many frames a runner draws in 0.25 s isn't the point (a slow one draws one): three
        /// amounts give three heights, where the phone's tray has only two.
        @Test func aGrowingTraysRoomFollowsItsReveal() {
            let frames = Frames()
            var heights: [CGFloat] = []
            for progress in [0, 0.5, 1] as [CGFloat] {
                layOut(
                    VStack(spacing: 0) {
                        Reveal(progress: progress) { Color.red.frame(height: 47) }.clipped()
                        Color.blue.frame(height: 46)
                    }
                    .modifier(Probe(frames: frames, into: \.box)),
                    width: 402, watching: frames
                )
                heights.append(frames.box.height)
            }
            #expect(heights == [46, 69.5, 93], "\(heights)")
        }

        @MainActor @Observable final class Calling {
            var on = false
        }

        /// A box's row with `TrayAbove` over it, 46 pt each, at the bottom of the window.
        private struct StepBox: View {
            let calling: Calling
            let frames: Frames
            let grows: Bool

            var body: some View {
                Color.blue.frame(height: 46)
                    .modifier(
                        TrayAbove(
                            tray: calling.on ? Color.red.frame(height: 46) : nil, grows: grows, height: .constant(0))
                    )
                    .modifier(Probe(frames: frames, into: \.box))
                    .frame(maxHeight: .infinity, alignment: .bottom)
            }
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

        /// Plain children of known sizes in a `CallBarRow`, given in a scrambled order: the row goes
        /// by their roles.
        private struct Row: View {
            let frames: [String: CGRect].Box

            var body: some View {
                CallBarRow(roomy: .init(leading: 18, trailing: 10, gap: 8)) {
                    probe("end", Color.red.frame(width: 40, height: 40)).callBarRole(.button)
                    probe("dots", Color.blue.frame(idealWidth: 108, maxWidth: .infinity, maxHeight: 10))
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

        /// Children go by role, not by where they're written; right to left, the row is mirrored.
        @Test func theRowGoesByRolesAndMirrorsRightToLeft() throws {
            let width: CGFloat = 288
            let ltr = row(width: width, direction: .leftToRight)
            #expect(ltr["avatar"]?.minX == 18)
            // The buttons keep their written order among themselves: "end" was written first.
            #expect(ltr["end"]?.maxX == width - 10 - 3 * (40 + 8))
            // The fewest dots' room, beside the avatar.
            let dots = try #require(ltr["dots"])
            #expect(abs(dots.minX - (18 + 40 + 8)) < 0.5)
            #expect(abs(dots.width - CallBarRow.fewestDots) < 0.5)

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
