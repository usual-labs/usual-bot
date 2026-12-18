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
        /// Whether the card showing came after the wait, and so fades in. Running down the rail,
        /// the next card takes its place at once.
        private(set) var fadesIn = false
        /// The chat under the pointer, where the rail's rows are in sight and nothing floats over them.
        private var under: Contact.ID?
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

        /// The pointer moved on chat `id`'s row, `inside` the part of the rail that's in sight, or
        /// left it. Returns `true` when a card starts waiting for `fire`.
        mutating func pointer(on id: Contact.ID, inside: Bool, at now: Date) -> Bool {
            if inside {
                guard under != id else { return false }
                if let under { leave(under, at: now) }
                under = id
                return enter(id, at: now)
            }
            guard under == id else { return false }
            under = nil
            leave(id, at: now)
            return false
        }

        private mutating func enter(_ id: Contact.ID, at now: Date) -> Bool {
            switch phase {
            case .showing:
                phase = .showing(id)
                fadesIn = false
                return false
            case .dismissed(id), .waiting(id):
                return false
            case .idle, .waiting, .dismissed:
                if let warmUntil, now < warmUntil {
                    phase = .showing(id)
                    fadesIn = false
                    return false
                }
                phase = .waiting(id)
                return true
            }
        }

        /// Another chat's card that took over stays.
        private mutating func leave(_ id: Contact.ID, at now: Date) {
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
            guard phase == .waiting(id) else { return }
            phase = .showing(id)
            fadesIn = true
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

    /// Where on the rail a pointer counts as on a chat, in the window's space: the list's frame
    /// less the bars that float over it (the window's top strip and the footer, which are its safe
    /// area), and less the unread pill while it shows. A row under any of those shows no card.
    struct RailHoverRegion: Equatable {
        var visible = CGRect.null
        var pill: CGRect?

        func contains(_ point: CGPoint) -> Bool {
            visible.contains(point) && pill?.contains(point) != true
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

        /// The widest the card may be: its own most, or what the window leaves.
        static func width(most: CGFloat, in bounds: CGRect) -> CGFloat {
            max(0, min(most, bounds.width - 2 * margin))
        }
    }

    /// Keeps `RailHover` for one window and puts the card away for what the pointer or keys do.
    @MainActor @Observable final class RailHoverModel {
        private(set) var state = RailHover()
        /// The window is in front; behind others the card stays away.
        var isActive = true {
            didSet { if !isActive { dismiss() } }
        }
        /// Set by the rail's list; read only as the pointer moves, so it's not observed.
        @ObservationIgnored var region = RailHoverRegion()
        @ObservationIgnored private var timer: Task<Void, Never>?
        @ObservationIgnored private var monitor: Any?

        var shown: Contact.ID? { state.shown }

        /// The pointer is at `point` on chat `id`'s row (window space), or `nil` once it left.
        func pointer(at point: CGPoint?, on id: Contact.ID) {
            // A button held down is a drag on its way, or a click.
            let inside =
                point.map { region.contains($0) } == true && isActive && NSEvent.pressedMouseButtons == 0
            // On a copy: this runs on every move of the pointer, and writing `state` back unchanged
            // would update every rail row that reads it.
            var next = state
            let waits = next.pointer(on: id, inside: inside, at: .now)
            if next != state { state = next }
            if waits {
                timer?.cancel()
                timer = Task { [weak self] in
                    try? await Task.sleep(for: RailHover.delay)
                    guard !Task.isCancelled else { return }
                    self?.update { $0.fire(id) }
                }
            }
            watch()
        }

        func dismiss() { update { $0.dismiss() } }

        private func update(_ change: (inout RailHover) -> Void) {
            var next = state
            change(&next)
            if next != state { state = next }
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

        /// The rail's list: where its rows are in sight, for `RailHoverRegion`.
        func railHoverVisible(_ enabled: Bool) -> some View {
            modifier(RailHoverVisible(enabled: enabled))
        }

        /// The unread pill over the rail, which a row under it doesn't show its card through.
        func railHoverPill(_ enabled: Bool) -> some View {
            modifier(RailHoverPill(enabled: enabled))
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
        // Screenshots only, reverted before the push: `-railHoverCard Forge`.
        private static let forced = UserDefaults.standard.string(forKey: "railHoverCard")

        func body(content: Content) -> some View {
            content
                // Where the pointer is, not only that it's on the row: part of a row can lie under
                // the footer or the unread pill.
                .onContinuousHover(coordinateSpace: .global) { phase in
                    switch phase {
                    case .active(let point): hover?.pointer(at: enabled ? point : nil, on: contact.id)
                    case .ended: hover?.pointer(at: nil, on: contact.id)
                    }
                }
                .background {
                    // Only the row whose card shows says where it is, so a scroll measures nothing.
                    if enabled, let hover, hover.shown == contact.id || Self.forced == contact.name {
                        Color.clear
                            .anchorPreference(key: RailHoverKey.self, value: .bounds) {
                                RailHoverKey.Card(contact: contact, members: members, tile: $0)
                            }
                    }
                }
        }
    }

    /// A scroll view's frame and safe area change with the window, not as it scrolls.
    private struct RailHoverVisible: ViewModifier {
        let enabled: Bool
        @Environment(RailHoverModel.self) private var hover: RailHoverModel?

        func body(content: Content) -> some View {
            content.onGeometryChange(for: CGRect.self) { proxy in
                let frame = proxy.frame(in: .global)
                let insets = proxy.safeAreaInsets
                return CGRect(
                    x: frame.minX, y: frame.minY + insets.top, width: frame.width,
                    height: max(0, frame.height - insets.top - insets.bottom))
            } action: { visible in
                hover?.region.visible = enabled ? visible : .null
            }
            .onChange(of: enabled) { if !enabled { hover?.region.visible = .null } }
        }
    }

    private struct RailHoverPill: ViewModifier {
        let enabled: Bool
        @Environment(RailHoverModel.self) private var hover: RailHoverModel?

        func body(content: Content) -> some View {
            content
                .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { frame in
                    if enabled { hover?.region.pill = frame }
                }
                .onDisappear { hover?.region.pill = nil }
        }
    }

    private struct RailHoverCards: ViewModifier {
        @State private var hover = RailHoverModel()
        @Environment(\.appearsActive) private var appearsActive
        @Zoomed private var mostWidth: CGFloat = 286

        func body(content: Content) -> some View {
            content
                .environment(hover)
                .overlayPreferenceValue(RailHoverKey.self) { value in
                    if let value {
                        GeometryReader { proxy in
                            RailHoverLayout(tile: proxy[value.tile], mostWidth: mostWidth) {
                                RailHoverCard(
                                    contact: value.contact, members: value.members, fadesIn: hover.state.fadesIn)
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

    /// Places the card by `RailHoverPlacement`, as wide as its words up to `mostWidth`, and as tall
    /// as they wrap at that width.
    private struct RailHoverLayout: Layout {
        let tile: CGRect
        let mostWidth: CGFloat

        func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
            proposal.replacingUnspecifiedDimensions()
        }

        func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
            guard let card = subviews.first else { return }
            let width = RailHoverPlacement.width(most: mostWidth, in: bounds)
            let size = card.sizeThatFits(ProposedViewSize(width: width, height: nil))
            let origin = RailHoverPlacement.origin(
                card: size, tile: tile.offsetBy(dx: bounds.minX, dy: bounds.minY), in: bounds)
            card.place(at: origin, proposal: ProposedViewSize(size))
        }
    }

    /// The name, and what the wide sidebar's row would say under it, on a solid surface so the
    /// conversation behind never shows through the words. `Theme.floating`, as Reply over a
    /// selection, so it stands a step above a reply's bubble in dark mode.
    private struct RailHoverCard: View {
        let contact: Contact
        let members: [Contact]
        @Environment(\.accessibilityReduceMotion) private var reduceMotion
        @State private var appeared: Bool

        init(contact: Contact, members: [Contact], fadesIn: Bool) {
            self.contact = contact
            self.members = members
            _appeared = State(initialValue: !fadesIn)
        }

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
            .background(Theme.floating, in: RoundedRectangle(cornerRadius: 9))
            .overlay(RoundedRectangle(cornerRadius: 9).strokeBorder(Theme.ink.opacity(0.12)))
            .shadow(color: .black.opacity(0.12), radius: 8, y: 2)
            .opacity(appeared || reduceMotion ? 1 : 0)
            .offset(x: appeared || reduceMotion ? 0 : -4)
            .onAppear {
                guard !appeared, !reduceMotion else { return }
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
