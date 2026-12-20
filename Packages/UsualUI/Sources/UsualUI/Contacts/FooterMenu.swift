#if os(macOS)
    import HermesKit
    import SwiftUI

    /// The capsule's menu, after Grok's account menu: the gateway and its state, Gateways…, then
    /// Routines and Settings with their shortcuts. Glass, as everything floating is. Switching
    /// gateways, Add Gateway and Sign Out moved to Settings › Gateway, which Gateways… opens.
    struct FooterMenu: View {
        enum Row: Hashable, Identifiable {
            case copyCode(String), report, gateways, routines, settings

            var id: String {
                switch self {
                case .copyCode: "copy-code"
                case .report: "report"
                case .gateways: "gateways"
                case .routines: "routines"
                case .settings: "settings"
                }
            }
        }

        let model: AppModel
        let gateway: GatewayAddress
        /// The rows that do something, in order; `SidebarFooter` runs them.
        let rows: [Row]
        let highlighted: String?
        let highlight: (String?) -> Void
        let run: (Row) -> Void

        var body: some View {
            PopUpPanel {
                status
                // Offline: Copy Error Code and Report a Problem, under the state.
                ForEach(rows.filter { ![.gateways, .routines, .settings].contains($0) }) { button($0) }
                button(.gateways)
                PopUpSeparator()
                button(.routines)
                PopUpSeparator()
                button(.settings)
            }
        }

        private var name: String { model.activeGateway?.displayName ?? gateway.displayName }

        /// Its words fit beside the name ("Connected", "Connecting…"); a longer reason goes under it.
        private var fitsBeside: Bool { model.link.statusText.count <= 14 }

        @ViewBuilder private var status: some View {
            PopUpRowLayout(height: 28) {
                Circle().fill(model.link.dotColor).zoomedFrame(width: 8, height: 8)
            } label: {
                Text(name).foregroundStyle(Theme.ink)
            } detail: {
                if fitsBeside { Text(model.link.statusText) }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text("Gateway \(name), \(model.link.statusText)"))
            if !fitsBeside {
                // Offline, the code Copy Error Code copies is read here: the row is too narrow for it.
                Text(
                    [model.link.statusText, model.link.isOnline ? nil : model.linkCode?.rawValue]
                        .compactMap { $0 }.joined(separator: " ")
                )
                .scaledFont(size: 12)
                .foregroundStyle(Theme.secondaryInk)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.leading, 30)
                .padding(.trailing, 11)
                .padding(.bottom, 6)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityHidden(true)
            }
        }

        private func button(_ row: Row) -> some View {
            let (title, symbol, detail) = words(row)
            return PopUpButton(id: row.id, highlighted: highlighted, highlight: highlight, action: { run(row) }) {
                PopUpRowLayout(height: 28) {
                    Image(systemName: symbol)
                } label: {
                    HStack(spacing: 6) {
                        Text(title).foregroundStyle(Theme.ink)
                        if row == .routines { InboxBadge(count: model.inbox.unreadCount, inline: true) }
                    }
                } detail: {
                    if let detail { Text(detail).accessibilityHidden(true) }
                }
            }
            .accessibilityLabel(Text(title))
            .accessibilityValue(
                row == .routines && model.inbox.unreadCount > 0
                    ? Text("\(model.inbox.unreadCount) unread in the Inbox") : Text(verbatim: ""))
        }

        private func words(_ row: Row) -> (String, String, String?) {
            switch row {
            case .copyCode: (String(localized: "Copy Error Code"), "doc.on.doc", nil)
            case .report: (String(localized: "Report a Problem…"), "exclamationmark.bubble", nil)
            case .gateways: (String(localized: "Gateways…"), "server.rack", nil)
            case .routines: (String(localized: "Routines"), "clock", "⇧⌘R")
            case .settings: (String(localized: "Settings"), "gearshape", "⌘,")
            }
        }
    }

    // MARK: - The pop-ups' parts

    /// Glass with a 10 pt radius and 3 pt above and below its rows: both of the footer's pop-ups.
    /// Tinted with the window as the message box is, so the chats under it don't read through.
    struct PopUpPanel<Content: View>: View {
        @ViewBuilder let content: Content

        var body: some View {
            VStack(spacing: 0) { content }
                .padding(.vertical, 3)
                .glassEffect(.regular.tint(Theme.window.opacity(0.65)), in: RoundedRectangle(cornerRadius: 10))
        }
    }

    /// A row's columns: the icon centred 18 pt from the left edge, the label 30 pt in, the grey
    /// detail ending 11 pt from the right.
    struct PopUpRowLayout<Icon: View, Label: View, Detail: View>: View {
        let height: CGFloat
        @ViewBuilder let icon: Icon
        @ViewBuilder let label: Label
        @ViewBuilder let detail: Detail

        var body: some View {
            HStack(spacing: 0) {
                icon
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.secondaryInk)
                    .zoomedFrame(width: 16)
                    .padding(.leading, 10)
                    .padding(.trailing, 4)
                label
                    .scaledFont(size: 13)
                    .lineLimit(1)
                Spacer(minLength: 8)
                detail
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.secondaryInk)
                    .lineLimit(1)
                    .padding(.trailing, 11)
            }
            .zoomedFrame(height: height)
        }
    }

    /// A row you press: highlighted under the pointer or by Up and Down, as the message box's
    /// menus are.
    struct PopUpButton<Content: View>: View {
        let id: String
        let highlighted: String?
        let highlight: (String?) -> Void
        let action: () -> Void
        @ViewBuilder let content: Content

        var body: some View {
            Button(action: action) {
                content
                    .background {
                        RoundedRectangle(cornerRadius: 6)
                            .fill(id == highlighted ? Theme.selection : .clear)
                            .padding(.horizontal, 4)
                    }
                    .contentShape(Rectangle())
            }
            .buttonStyle(.clickable)
            .onHover { inside in
                if inside { highlight(id) } else if highlighted == id { highlight(nil) }
            }
            .accessibilityAddTraits(id == highlighted ? .isSelected : [])
        }
    }

    /// A line between groups: a 9 pt band, its line 11 pt in from each side.
    struct PopUpSeparator: View {
        var body: some View {
            Divider()
                .padding(.horizontal, 11)
                .zoomedFrame(height: 9)
                .accessibilityHidden(true)
        }
    }
#endif
