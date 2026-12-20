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

        enum FooterPopUp { case menu, needsYou }

        var body: some View {
            GlassEffectContainer(spacing: 8) {
                HStack(spacing: 8) {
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
            // Above the footer, out of its glass container so the two don't melt together. The
            // menu sits 8 pt over the capsule; the list 8 pt over the count, which rises 2 pt above
            // the circle.
            .overlay(alignment: .bottomLeading) {
                if let open {
                    popUp(open)
                        .fixedSize(horizontal: false, vertical: true)
                        .background(ViewProbe(box: popUpView))
                        .padding(.bottom, itemHeight + (open == .menu ? 8 : 10))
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

        @ViewBuilder private func popUp(_ which: FooterPopUp) -> some View {
            switch which {
            case .menu:
                FooterMenu(
                    model: model, gateway: gateway, rows: menuRows, highlighted: highlighted,
                    highlight: { highlighted = $0 }, run: run
                )
                .zoomedFrame(width: 216)
            case .needsYou:
                NeedsYouList(
                    model: model, items: NeedsYou.items(in: model), highlighted: highlighted,
                    highlight: { highlighted = $0 }, press: press
                )
                .zoomedFrame(width: 260)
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
            switch event.keyCode {
            case 53:  // Esc
                close()
            case 125:  // Down
                guard !ids.isEmpty else { return true }
                highlighted = ids[index.map { min($0 + 1, ids.count - 1) } ?? 0]
            case 126:  // Up
                guard !ids.isEmpty else { return true }
                highlighted = ids[index.map { max($0 - 1, 0) } ?? ids.count - 1]
            case 36, 76:  // Return, Enter
                if let index { actions[index].run() }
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
                            .offset(x: 2, y: -2)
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
