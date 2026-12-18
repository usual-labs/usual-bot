#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI

    /// When the rail's card shows, for which chat. Grok's rail, and the Mac's own tooltips, wait
    /// before the first card; ours waits less, and once one shows the next comes at once, so you
    /// can run the pointer down the rail and read each chat. It goes at once when the pointer
    /// leaves, and after a click, a key, a scroll or a drag it stays away from that chat until the
    /// pointer goes to another.
    struct RailHover: Equatable {
        enum Phase: Equatable {
            case idle
            /// The pointer is on a chat; its card shows after `delay`.
            case waiting(Contact.ID)
            case showing(Contact.ID)
            /// The card went for something the pointer did on the chat.
            case dismissed(Contact.ID)
        }

        static let delay: Duration = .milliseconds(150)
        /// The gap between two avatars, which the pointer crosses on its way to the next.
        static let warmth: TimeInterval = 0.3

        private(set) var phase = Phase.idle
        /// Until when a card that just went makes the next one show at once.
        private var warmUntil: Date?

        var shown: Contact.ID? {
            if case .showing(let id) = phase { id } else { nil }
        }

        /// Whether it waits or shows, and so watches for what puts it away.
        var isActive: Bool {
            switch phase {
            case .waiting, .showing: true
            case .idle, .dismissed: false
            }
        }

        /// The pointer came onto chat `id`. Returns `true` when the card waits for `fire`.
        mutating func enter(_ id: Contact.ID, at now: Date) -> Bool {
            switch phase {
            case .showing:
                phase = .showing(id)
                return false
            case .dismissed(id), .waiting(id):
                return false
            case .idle, .waiting, .dismissed:
                if let warmUntil, now < warmUntil {
                    phase = .showing(id)
                    return false
                }
                phase = .waiting(id)
                return true
            }
        }

        /// The pointer left chat `id`. Another chat's card that took over stays.
        mutating func leave(_ id: Contact.ID, at now: Date) {
            switch phase {
            case .showing(id):
                phase = .idle
                warmUntil = now.addingTimeInterval(Self.warmth)
            case .waiting(id), .dismissed(id):
                phase = .idle
            default: break
            }
        }

        /// The wait for chat `id` is over.
        mutating func fire(_ id: Contact.ID) {
            if phase == .waiting(id) { phase = .showing(id) }
        }

        /// A click, key, scroll or drag, or the window went to the back.
        mutating func dismiss() {
            warmUntil = nil
            switch phase {
            case .waiting(let id), .showing(let id): phase = .dismissed(id)
            case .idle, .dismissed: break
            }
        }
    }

    /// Where the card goes: right of the hovered avatar's tile, centred on it, and moved up or down
    /// rather than cut off by the window's edge.
    enum RailHoverPlacement {
        static let gap: CGFloat = 10
        static let margin: CGFloat = 8

        static func origin(card: CGSize, tile: CGRect, in bounds: CGRect) -> CGPoint {
            let x = max(bounds.minX + margin, min(tile.maxX + gap, bounds.maxX - margin - card.width))
            let centred = tile.midY - card.height / 2
            let y = max(bounds.minY + margin, min(centred, bounds.maxY - margin - card.height))
            return CGPoint(x: x, y: y)
        }
    }

    /// Keeps `RailHover` for one window and puts the card away for what the pointer or keys do.
    @MainActor @Observable final class RailHoverModel {
        private(set) var state = RailHover()
        /// The window is in front; behind others the card stays away.
        var isActive = true {
            didSet { if !isActive { dismiss() } }
        }
        @ObservationIgnored private var timer: Task<Void, Never>?
        @ObservationIgnored private var monitor: Any?

        var shown: Contact.ID? { state.shown }

        func pointer(_ inside: Bool, on id: Contact.ID) {
            if inside {
                // A button held down is a drag on its way, or a click.
                guard isActive, NSEvent.pressedMouseButtons == 0 else { return }
                if state.enter(id, at: .now) {
                    timer?.cancel()
                    timer = Task { [weak self] in
                        try? await Task.sleep(for: RailHover.delay)
                        guard !Task.isCancelled else { return }
                        self?.update { $0.fire(id) }
                    }
                }
            } else {
                state.leave(id, at: .now)
            }
            watch()
        }

        func dismiss() { update { $0.dismiss() } }

        private func update(_ change: (inout RailHover) -> Void) {
            change(&state)
            watch()
        }

        /// While a card waits or shows: any click, key or scroll puts it away. A context menu and a
        /// drag both start with a click.
        private func watch() {
            if !state.isActive { timer?.cancel() }
            if state.isActive, monitor == nil {
                monitor = NSEvent.addLocalMonitorForEvents(
                    matching: [.leftMouseDown, .rightMouseDown, .otherMouseDown, .keyDown, .scrollWheel]
                ) { [weak self] event in
                    MainActor.assumeIsolated { self?.dismiss() }
                    return event
                }
            } else if !state.isActive, let monitor {
                NSEvent.removeMonitor(monitor)
                self.monitor = nil
            }
        }

        func stop() {
            update { $0 = RailHover() }
        }
    }

    /// The hovered chat's card, from its row in the rail up to the window.
    struct RailHoverKey: PreferenceKey {
        struct Card {
            let contact: Contact
            let members: [Contact]
            let tile: Anchor<CGRect>
        }

        static var defaultValue: Card? { nil }
        static func reduce(value: inout Card?, nextValue: () -> Card?) {
            value = value ?? nextValue()
        }
    }

    extension View {
        /// A rail row: hovering it shows its card. Off in the wide sidebar, whose rows say it all.
        func railHover(_ contact: Contact, members: [Contact], enabled: Bool) -> some View {
            modifier(RailHoverSource(contact: contact, members: members, enabled: enabled))
        }

        /// Over the whole window, above both columns, so the rail's width can't cut the card off.
        func railHoverCards() -> some View {
            modifier(RailHoverCards())
        }
    }

    private struct RailHoverSource: ViewModifier {
        let contact: Contact
        let members: [Contact]
        let enabled: Bool
        @Environment(RailHoverModel.self) private var hover: RailHoverModel?
        // Screenshots only, reverted before the pull request: `-railHoverCard Forge`.
        private static let forced = UserDefaults.standard.string(forKey: "railHoverCard")

        func body(content: Content) -> some View {
            content
                .onHover { inside in
                    guard enabled || !inside else { return }
                    hover?.pointer(inside, on: contact.id)
                }
                .background {
                    // Only the row whose card shows says where it is, so a scroll measures nothing.
                    if enabled, let hover, hover.shown == contact.id || Self.forced == contact.name {
                        Color.clear
                            .anchorPreference(key: RailHoverKey.self, value: .bounds) {
                                RailHoverKey.Card(contact: contact, members: members, tile: $0)
                            }
                            .onDisappear { hover.pointer(false, on: contact.id) }
                    }
                }
        }
    }

    private struct RailHoverCards: ViewModifier {
        @State private var hover = RailHoverModel()
        @Environment(\.appearsActive) private var appearsActive

        func body(content: Content) -> some View {
            content
                .environment(hover)
                .overlayPreferenceValue(RailHoverKey.self) { value in
                    if let value {
                        GeometryReader { proxy in
                            RailHoverLayout(tile: proxy[value.tile]) {
                                RailHoverCard(contact: value.contact, members: value.members)
                            }
                        }
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                    }
                }
                .onChange(of: appearsActive, initial: true) { hover.isActive = appearsActive }
                .onDisappear { hover.stop() }
        }
    }

    /// Places the card by `RailHoverPlacement`, at the size it asks for.
    private struct RailHoverLayout: Layout {
        let tile: CGRect

        func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
            proposal.replacingUnspecifiedDimensions()
        }

        func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
            guard let card = subviews.first else { return }
            let size = card.sizeThatFits(.unspecified)
            let origin = RailHoverPlacement.origin(
                card: size, tile: tile.offsetBy(dx: bounds.minX, dy: bounds.minY), in: bounds)
            card.place(at: origin, proposal: ProposedViewSize(size))
        }
    }

    /// The name, and what the wide sidebar's row would say under it, on a solid surface so the
    /// conversation behind never shows through the words.
    private struct RailHoverCard: View {
        let contact: Contact
        let members: [Contact]
        @Environment(\.accessibilityReduceMotion) private var reduceMotion
        @State private var appeared = false
        @Zoomed private var width: CGFloat = 286

        var body: some View {
            let line = ContactRow.previewText(for: contact)
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 7) {
                    avatar
                    Text(verbatim: contact.name)
                        .scaledFont(size: 14, weight: .medium)
                        .foregroundStyle(Theme.ink)
                        .lineLimit(1)
                }
                if !line.isEmpty {
                    Text(verbatim: line)
                        .scaledFont(size: 13)
                        .foregroundStyle(Theme.secondaryInk)
                        .lineLimit(2)
                        .truncationMode(.tail)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .frame(width: line.isEmpty ? nil : width, alignment: .leading)
            .frame(maxWidth: width, alignment: .leading)
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: 9))
            .overlay(RoundedRectangle(cornerRadius: 9).strokeBorder(Theme.border))
            .shadow(color: .black.opacity(0.12), radius: 8, y: 2)
            .opacity(appeared || reduceMotion ? 1 : 0)
            .offset(x: appeared || reduceMotion ? 0 : -4)
            .onAppear {
                guard !reduceMotion else { return }
                withAnimation(.easeOut(duration: 0.12)) { appeared = true }
            }
        }

        @ViewBuilder private var avatar: some View {
            switch contact.kind {
            case .agent: AgentAvatar(contact: contact, size: 18, showsStatus: false)
            case .room: RoomAvatar(members: members, size: 18, activity: .idle)
            }
        }
    }
#endif
