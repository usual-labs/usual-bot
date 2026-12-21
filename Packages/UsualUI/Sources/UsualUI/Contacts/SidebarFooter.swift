#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI

    /// The Mac sidebar's footer: the connection in a capsule, which opens a menu (the gateway,
    /// Routines, Settings), and a round button listing what needs you, with its count. The rail keeps
    /// only the round button. Library, Plugins, Routines and Settings left the row in December 2026
    /// (the developer's call, after Grok's app); the menu bar has each of them.
    struct SidebarFooter: View {
        let model: AppModel
        let gateway: GatewayAddress
        let compact: Bool
        let showSettings: () -> Void

        @Environment(\.openWindow) private var openWindow
        @Environment(\.openURL) private var openURL
        @Environment(\.reportProblem) private var reportProblem
        @State private var open: FooterPopUp?
        /// The row Up, Down and the pointer last picked, by ID; Return presses it.
        @State private var highlighted: String?
        @State private var footerView = ViewProbe.Box()
        @State private var popUpView = ViewProbe.Box()
        @Zoomed private var itemHeight = ThreadPane.barItemHeight
        /// From the capsule to the menu, and from the circle to the list (the count rises 2 pt
        /// above the circle, and the list sits 8 pt above the count).
        @Zoomed private var menuGap: CGFloat = 8
        @Zoomed private var listGap: CGFloat = 10
        /// The footer's own spacing between the capsule and the circle.
        private static let spacing: CGFloat = 8
        /// The rail: the window's three buttons with their margins, and room around its avatars.
        /// `ContactsSplitView` folds the list to this, and the rail's list opens just past it.
        static let railWidth: Double = 88
        @Zoomed private var zoomedRail = SidebarFooter.railWidth

        enum FooterPopUp { case menu, needsYou }

        var body: some View {
            GlassEffectContainer(spacing: Self.spacing) {
                HStack(spacing: Self.spacing) {
                    if !compact {
                        GatewayStatusButton(model: model, gateway: gateway, isOpen: open == .menu) { toggle(.menu) }
                            .padding(.horizontal, 14)
                            .zoomedFrame(height: ThreadPane.barItemHeight)
                            .glassEffect(.regular.interactive(), in: Capsule())
                    }
                    NeedsYouButton(count: count, isOpen: open == .needsYou) { toggle(.needsYou) }
                        .zoomedFrame(width: ThreadPane.barItemHeight, height: ThreadPane.barItemHeight)
                        .glassEffect(.regular.interactive(), in: Circle())
                }
            }
            .fixedSize(horizontal: compact, vertical: false)
            .background(ViewProbe(box: footerView))
            // Above the footer, out of its glass container so the two don't melt together, and as
            // wide as what opened it at any sidebar width: the menu the capsule, the list the whole
            // footer. In the rail the footer is the circle alone, so the list keeps its 260 pt and
            // opens 8 pt past the rail's edge, all of it over the chat: over the rail's own list,
            // the chat list's scroll area took hits meant for it (checked with the accessibility
            // hit test, December 2026).
            .overlay(alignment: .bottomLeading) {
                if let open {
                    popUp(open)
                        .fixedSize(horizontal: false, vertical: true)
                        .background(ViewProbe(box: popUpView))
                        // After the probe, so a click on the moved list counts as inside it.
                        .offset(x: compact ? railListShift : 0)
                        .padding(.bottom, itemHeight + (open == .menu ? menuGap : listGap))
                        .transition(.opacity)
                }
            }
            .animation(.easeOut(duration: 0.12), value: open)
            .onKeyEvents([.keyDown, .leftMouseDown, .rightMouseDown, .otherMouseDown], enabled: open != nil) {
                handle($0)
            }
            .onReceive(NotificationCenter.default.publisher(for: NSWindow.didResignKeyNotification)) { note in
                if (note.object as? NSWindow) === footerView.view?.window { close() }
            }
            // Signing out, switching gateways or folding into the rail takes what it was about away.
            .onChange(of: compact) { close() }
            .onChange(of: model.activeGateway?.id) { close() }
            #if DEBUG
                .task { await openForStills() }
            #endif
        }

        private var count: Int { NeedsYou.count(in: model) }

        /// From the circle's left edge to 8 pt past the rail's, which the circle is centred in.
        private var railListShift: CGFloat { max(Self.railWidth, zoomedRail) / 2 + itemHeight / 2 + Self.spacing }

        @ViewBuilder private func popUp(_ which: FooterPopUp) -> some View {
            switch which {
            case .menu:
                FooterMenu(
                    model: model, gateway: gateway, rows: menuRows, highlighted: highlighted,
                    highlight: { highlighted = $0 }, run: run
                )
                .frame(maxWidth: .infinity)
                .padding(.trailing, itemHeight + Self.spacing)
            case .needsYou:
                let list = NeedsYouList(
                    model: model, items: NeedsYou.items(in: model), highlighted: highlighted,
                    highlight: { highlighted = $0 }, press: press
                )
                if compact {
                    list.zoomedFrame(width: 260)
                } else {
                    list.frame(maxWidth: .infinity)
                }
            }
        }

        private func toggle(_ which: FooterPopUp) {
            highlighted = nil
            open = open == which ? nil : which
        }

        private func close() {
            open = nil
            highlighted = nil
        }

        // MARK: - What each row does

        /// The menu's rows that do something, top to bottom, for the keys.
        private var menuRows: [FooterMenu.Row] {
            var rows: [FooterMenu.Row] = []
            if !model.link.isOnline, let code = model.linkCode {
                rows.append(.copyCode(code.rawValue))
                if reportProblem != nil { rows.append(.report) }
            }
            return rows + [.gateways, .routines, .settings]
        }

        private func run(_ row: FooterMenu.Row) {
            close()
            switch row {
            case .copyCode(let code): ReportPasteboard.copy(code)
            case .report: if let code = model.linkCode { reportProblem?(code) }
            case .gateways:
                // Settings › Gateway: every gateway, Add Gateway, Sign Out.
                model.requestedCheckup = true
                showSettings()
            case .routines: openWindow(id: RoutinesWindow.id)
            case .settings: showSettings()
            }
        }

        private func press(_ item: NeedsYouItem) {
            close()
            if item == .worthDoing(.thisMacOnly) {
                openURL(WorthDoingRow.reachGuide)
            } else {
                NeedsYou.draft(item, in: model)
            }
        }

        /// The IDs Up and Down move through, and what Return does with each.
        private var actions: [(id: String, run: () -> Void)] {
            switch open {
            case .menu: menuRows.map { row in (row.id, { run(row) }) }
            case .needsYou: NeedsYou.items(in: model).map { item in (item.id, { press(item) }) }
            case nil: []
            }
        }

        // MARK: - Keys and clicks

        private func handle(_ event: NSEvent) -> Bool {
            guard event.type == .keyDown else {
                // A click on the footer is its buttons' to handle; one in the pop-up, its rows'.
                if contains(footerView, event) || contains(popUpView, event) { return false }
                close()
                return false
            }
            let ids = actions.map(\.id)
            let index = highlighted.flatMap { ids.firstIndex(of: $0) }
            // ⌘↑, ⌥↓ and the like are the message box's or a menu's: only bare keys are ours.
            let modifiers = event.modifierFlags.intersection([.command, .option, .control, .shift])
            switch event.keyCode {
            case 53:  // Esc
                close()
            case 125 where modifiers.isEmpty && !ids.isEmpty:  // Down
                highlighted = ids[index.map { min($0 + 1, ids.count - 1) } ?? 0]
            case 126 where modifiers.isEmpty && !ids.isEmpty:  // Up
                highlighted = ids[index.map { max($0 - 1, 0) } ?? ids.count - 1]
            case 36, 76:  // Return, Enter
                // With no row picked, Return is the message box's: it sends.
                guard modifiers.isEmpty, let index else { return false }
                actions[index].run()
            default:
                // Anything else goes on, to the message box or a shortcut.
                return false
            }
            return true
        }

        private func contains(_ box: ViewProbe.Box, _ event: NSEvent) -> Bool {
            guard let view = box.view, view.window === event.window else { return false }
            return view.bounds.contains(view.convert(event.locationInWindow, from: nil))
        }

        #if DEBUG
            /// `USUALBOT_OPEN_FOOTER=menu`, `needs-you` or `draft` (the list's first row pressed),
            /// shortly after sign-in, for stills taken from outside the app (`screencapture -l`).
            private func openForStills() async {
                let asked = ProcessInfo.processInfo.environment["USUALBOT_OPEN_FOOTER"]
                guard let asked, model.isSignedIn else { return }
                // sleep-ok: once the window has settled, as `USUALBOT_OPEN_PLUGINS` waits.
                try? await Task.sleep(for: .seconds(2))
                switch asked {
                case "menu": open = .menu
                case "needs-you": open = .needsYou
                case "draft": if let first = NeedsYou.items(in: model).first { press(first) }
                default: break
                }
            }
        #endif
    }

    /// The round button: a checklist, with the yellow count at its top right while anything is
    /// worth doing. It took over from the plugin's dot and the Settings mark.
    struct NeedsYouButton: View {
        let count: Int
        let isOpen: Bool
        let action: () -> Void
        @Zoomed private var badgeShift: CGFloat = 2

        var body: some View {
            Button("Needs You", systemImage: "checklist", action: action)
                .labelStyle(.iconOnly)
                .buttonStyle(.clickable(.borderless))
                .scaledFont(size: 14)
                .foregroundStyle(Theme.secondaryInk)
                .zoomedFrame(width: ThreadPane.barItemHeight, height: ThreadPane.barItemHeight)
                .contentShape(Circle())
                .overlay(alignment: .topTrailing) {
                    if count > 0 {
                        Text(count > 99 ? "99+" : "\(count)")
                            .scaledFont(size: 10, weight: .semibold)
                            .monospacedDigit()
                            .foregroundStyle(Theme.findCurrentInk)
                            .padding(.horizontal, 3)
                            .zoomedFrame(minWidth: 15, minHeight: 15)
                            .background(Theme.updateDot, in: Capsule())
                            // As the mockup has it: 2 pt above the circle, its right edge 2 pt past it.
                            .offset(x: badgeShift, y: -badgeShift)
                            .allowsHitTesting(false)
                            .accessibilityHidden(true)
                    }
                }
                .accessibilityLabel(Text("Needs you"))
                .accessibilityValue(Text(count, format: .number))
                .accessibilityAddTraits(isOpen ? .isSelected : [])
                .tip("Needs You")
        }
    }

    /// An NSView behind a SwiftUI view, so a click's place in the window can be checked against it.
    struct ViewProbe: NSViewRepresentable {
        final class Box {
            weak var view: NSView?
        }

        let box: Box

        func makeNSView(context: Context) -> NSView {
            let view = NSView()
            box.view = view
            return view
        }

        func updateNSView(_ view: NSView, context: Context) { box.view = view }
    }
#endif
