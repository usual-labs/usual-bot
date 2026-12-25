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
        /// A click outside closed the pop-up: its mouse-up is kept from the app too.
        @State private var closedByClick = false
        /// Needs You's Restart asks first, as every Restart does.
        @State private var confirmsRestart = false
        @Zoomed private var itemHeight = ThreadPane.barItemHeight
        /// From the capsule to the menu, and from the circle to the list (the count rises 2 pt
        /// above the circle, and the list sits 8 pt above the count).
        @Zoomed private var menuGap: CGFloat = 8
        @Zoomed private var listGap: CGFloat = 10
        /// The footer's own spacing between the capsule and the circle.
        private static let spacing: CGFloat = 8
        /// Clear room under the rail's Expand button so its drawn circle, about 44 pt
        /// around the 36 pt frame, stays whole. The glass sits on the button
        /// (`FooterCircleButton`) and ignores a clip, so the 8 pt stack gap in
        /// `RootView.sidebarFooter` is filled and the circles nearly meet.
        static let railGlassRim: CGFloat = 8
        /// The rail gap between the drawn Expand circle and Needs You. A strip of the
        /// window colour this tall covers the glass past the rim and leaves 8 pt between
        /// the circles. It follows the zoom.
        static let railFooterGap: CGFloat = 8
        /// The rail: the window's three buttons with their margins, and room around its avatars.
        /// `ContactsSplitView` folds the list to this, and the rail's list opens just past it.
        static let railWidth: Double = 88
        @Zoomed private var zoomedRail = SidebarFooter.railWidth

        enum FooterPopUp { case menu, needsYou }

        private static let watched: NSEvent.EventTypeMask = [
            .keyDown, .leftMouseDown, .rightMouseDown, .otherMouseDown, .leftMouseUp, .rightMouseUp, .otherMouseUp,
        ]

        var body: some View {
            GlassEffectContainer(spacing: Self.spacing) {
                HStack(spacing: Self.spacing) {
                    if !compact {
                        GatewayStatusButton(model: model, gateway: gateway, isOpen: open == .menu) { toggle(.menu) }
                    }
                    NeedsYouButton(count: count, isOpen: open == .needsYou) { toggle(.needsYou) }
                }
            }
            .fixedSize(horizontal: compact, vertical: false)
            // Drawn over the footer, out of the glass container: inside it the interactive
            // circle's press sampled the count, which smeared for a few frames on every click
            // (December 2026). Identity glass keeps the count whole and draws no line, as before.
            .overlay(alignment: .topTrailing) {
                NeedsYouCount(count: count, drawn: true).glassEffect(.identity, in: Capsule())
            }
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
            .onKeyEvents(Self.watched, enabled: open != nil || closedByClick) { handle($0) }
            .onReceive(NotificationCenter.default.publisher(for: NSWindow.didResignKeyNotification)) { note in
                if (note.object as? NSWindow) === footerView.view?.window { close() }
            }
            // Signing out, switching gateways or folding into the rail takes what it was about away.
            .onChange(of: compact) { close() }
            .onChange(of: model.activeGateway?.id) { close() }
            .confirmationDialog("Restart Hermes?", isPresented: $confirmsRestart, titleVisibility: .visible) {
                Button("Restart") { Task { await model.checkup.restartToFinish() } }
            } message: {
                Text(RestartWords.confirm(running: model.checkup.runningAtRestart))
            }
            #if DEBUG
                .task { await openForStills() }
            #endif
        }

        private var count: Int { NeedsYou.count(in: model) }

        /// From the circle's left edge to 8 pt past the rail's, which the circle is centred in: half
        /// the rail and half the circle, then the gap. The rail and the circle grow with the zoom, so
        /// it's 8 at every zoom (the list at x 96 beside an 88 pt rail, measured December 2026).
        private var railListShift: CGFloat { max(Self.railWidth, zoomedRail) / 2 + itemHeight / 2 + Self.spacing }

        @ViewBuilder private func popUp(_ which: FooterPopUp) -> some View {
            switch which {
            case .menu:
                FooterMenu(
                    model: model, gateway: gateway, rows: menuRows, highlighted: highlighted,
                    hover: hover, run: run
                )
                .frame(maxWidth: .infinity)
                .padding(.trailing, itemHeight + Self.spacing)
            case .needsYou:
                let list = NeedsYouList(
                    model: model, items: NeedsYou.items(in: model), highlighted: highlighted,
                    hover: hover, press: press
                )
                if compact {
                    list.zoomedFrame(width: 260)
                } else {
                    list.frame(maxWidth: .infinity)
                }
            }
        }

        private func hover(_ id: String, _ inside: Bool) {
            highlighted = FooterEvents.hover(id, inside: inside, highlighted: highlighted)
        }

        private func toggle(_ which: FooterPopUp) {
            highlighted = nil
            let opening = open != which
            open = opening ? which : nil
            if opening, which == .needsYou {
                Task { await model.refreshPluginHealthIfDue() }
            }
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
            } else if case .worthDoing(.pluginRestart) = item {
                if model.checkup.canRestart {
                    Task {
                        await model.checkup.readRunningForRestart()
                        confirmsRestart = true
                    }
                } else {
                    // Settings › Gateway's row says to restart it where it runs.
                    model.requestedCheckup = true
                    showSettings()
                }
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
            let input: FooterEvents.Input
            switch event.type {
            case .keyDown: input = .key(code: event.keyCode, modifiers: event.modifierFlags)
            case .leftMouseUp, .rightMouseUp, .otherMouseUp: input = .mouseUp
            default: input = .mouseDown(inside: contains(footerView, event) || contains(popUpView, event))
            }
            let outcome = FooterEvents.outcome(
                of: input, isOpen: open != nil, closedByClick: closedByClick, ids: actions.map(\.id),
                highlighted: highlighted)
            // The click that closed it has its mouse-up kept too, so nothing gets half a click.
            switch input {
            case .key: break
            case .mouseDown: closedByClick = outcome == .close
            case .mouseUp: closedByClick = false
            }
            switch outcome {
            case .pass: return false
            case .swallow: return true
            case .close: close()
            case .highlight(let id): highlighted = id
            case .run(let index): actions[index].run()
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

    /// The round button: a checklist, with its yellow count at the top right. One button, one
    /// tooltip, one place the hand shows: its label is the glass circle and, beside it, the
    /// count's shape (`NeedsYouCount` undrawn, its own `contentShape`), so a click on the count is
    /// the button's whatever the glass does. The count that shows is drawn by `SidebarFooter`,
    /// over the glass container, and takes no clicks.
    struct NeedsYouButton: View {
        let count: Int
        let isOpen: Bool
        let action: () -> Void
        /// How far the count overhangs the circle, up and to the right.
        @Zoomed private var overhang: CGFloat = 2

        var body: some View {
            Button(action: action) {
                Image(systemName: "checklist")
                    .scaledFont(size: 14)
                    .foregroundStyle(Theme.secondaryInk)
                    .zoomedFrame(width: ThreadPane.barItemHeight, height: ThreadPane.barItemHeight)
                    .contentShape(Circle())
                    // On the circle alone, inside the label, as `CallView`'s round buttons have it:
                    // glass set on the whole button cut its clicks to the circle on CI's macOS
                    // 27.0.1, so the count's shape, beside it, took none (December 2026).
                    .glassEffect(.regular.interactive(), in: Circle())
                    .overlay(alignment: .topTrailing) { NeedsYouCount(count: count, drawn: false) }
                    // The button's frame takes in the count's overhang: a button takes no click
                    // outside its frame.
                    .padding(.top, overhang)
                    .padding(.trailing, overhang)
            }
            .buttonStyle(.clickable)
            // On the button, not in its label: there VoiceOver read its help twice. None over its
            // own list, which it would cover; after the list closes, only once the pointer has left
            // and come back (`TooltipMachine`).
            .tip(isOpen ? "" : String(localized: "Needs You"))
            .accessibilityLabel(Text("Needs you"))
            .accessibilityValue(Text(count, format: .number))
            .accessibilityAddTraits(isOpen ? .isSelected : [])
            // The footer lays out the circle alone.
            .padding(.top, -overhang)
            .padding(.trailing, -overhang)
        }
    }

    /// The yellow count: 2 pt above the circle, its right edge 2 pt past it, as the mockup has it.
    /// Undrawn, it's only its shape, for the round button to take clicks on.
    struct NeedsYouCount: View {
        let count: Int
        let drawn: Bool
        @Zoomed private var badgeShift: CGFloat = 2

        var body: some View {
            if count > 0 {
                Text(count > 99 ? "99+" : "\(count)")
                    .scaledFont(size: 10, weight: .semibold)
                    .monospacedDigit()
                    .foregroundStyle(drawn ? Theme.findCurrentInk : .clear)
                    .padding(.horizontal, 3)
                    .zoomedFrame(minWidth: 15, minHeight: 15)
                    .background(drawn ? Theme.updateDot : .clear, in: Capsule())
                    .contentShape(Capsule())
                    .offset(x: badgeShift, y: -badgeShift)
                    .allowsHitTesting(!drawn)
                    .accessibilityHidden(true)
            }
        }
    }

    /// A round glass button in the footer's row: the rail's Expand Sidebar. The circle is the
    /// button's label, so all of it shows the hand and takes the click, not only the glyph.
    struct FooterCircleButton: View {
        let title: LocalizedStringKey
        let systemImage: String
        let action: () -> Void

        var body: some View {
            Button(action: action) {
                Label(title, systemImage: systemImage)
                    .labelStyle(.iconOnly)
                    .foregroundStyle(Theme.secondaryInk)
                    .zoomedFrame(width: ThreadPane.barItemHeight, height: ThreadPane.barItemHeight)
                    .contentShape(Circle())
            }
            .buttonStyle(.clickable)
            .glassEffect(.regular.interactive(), in: Circle())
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
