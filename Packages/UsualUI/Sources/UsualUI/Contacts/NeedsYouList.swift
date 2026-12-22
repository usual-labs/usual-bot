#if os(macOS)
    import HermesKit
    import SwiftUI

    /// The round button's list: what's worth doing on the gateway, each with its button, then what
    /// to set up, in quieter grey. A press puts a message in the main Bot's box (`NeedsYou.draft`);
    /// the row stays until what it says changes.
    struct NeedsYouList: View {
        let model: AppModel
        let items: [NeedsYouItem]
        let highlighted: String?
        let hover: (String, Bool) -> Void
        let press: (NeedsYouItem) -> Void

        var body: some View {
            PopUpPanel {
                let worth = items.filter { !$0.isSetUp }
                let setUp = items.filter(\.isSetUp)
                if items.isEmpty {
                    Text(model.link.isOnline ? "Nothing needs you." : "Can't check Hermes while it's offline.")
                        .scaledFont(size: 13)
                        .foregroundStyle(Theme.secondaryInk)
                        .padding(.horizontal, 11)
                        .zoomedFrame(minHeight: Self.rowHeight)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                ForEach(worth) { row($0) }
                if !worth.isEmpty, !setUp.isEmpty { PopUpSeparator() }
                ForEach(setUp) { row($0) }
            }
        }

        /// 38 pt: the menu's 34 with room for the 22 pt button, which keeps 6 pt from the
        /// highlight's edge as the menu's words keep 7.
        static let rowHeight: CGFloat = 38

        private func row(_ item: NeedsYouItem) -> some View {
            PopUpButton(id: item.id, highlighted: highlighted, hover: hover, action: { press(item) }) {
                PopUpRowLayout(height: Self.rowHeight, lines: 2) {
                    Image(systemName: symbol(item))
                } label: {
                    Text(title(item)).foregroundStyle(Theme.ink)
                } detail: {
                    if item.isSetUp {
                        Text("Set up").zoomedFrame(width: 71)
                    } else {
                        // Drawn, not a nested button: the whole row is the button.
                        Text(verb(item))
                            .foregroundStyle(Theme.ink)
                            .zoomedFrame(width: 71, height: 22)
                            .background(Theme.buttonOnGlass, in: RoundedRectangle(cornerRadius: 6))
                            .overlay {
                                RoundedRectangle(cornerRadius: 6).strokeBorder(Theme.cardOnGlassEdge, lineWidth: 1)
                            }
                    }
                }
            }
            .accessibilityLabel(Text(title(item)))
            .accessibilityHint(Text(hint(item)))
            .accessibilityAddTraits(.isButton)
        }

        // MARK: - Words

        private func title(_ item: NeedsYouItem) -> String {
            switch item {
            case .worthDoing(.hermesUpdate(let version, _)):
                version.map { String(localized: "Hermes \($0) is out") } ?? String(localized: "A Hermes update is out")
            case .worthDoing(.notifications(let isUpdate)):
                // Short enough to sit beside the button at 260 pt; "…isn't installed" wasn't.
                isUpdate ? String(localized: "New Usual Bot plugin") : String(localized: "No Usual Bot plugin")
            case .worthDoing(.pluginUpdates):
                pluginUpdates > 0
                    ? String(AttributedString(localized: "^[\(pluginUpdates) plugin update](inflect: true)").characters)
                    : String(localized: "A plugin needs a look")
            case .worthDoing(.configProblems(let count)):
                String(AttributedString(localized: "^[\(count) config problem](inflect: true)").characters)
            case .worthDoing(.thisMacOnly): String(localized: "iPhone can't connect")
            case .worthDoing(.pluginRestart(let away)):
                away
                    ? String(localized: "Notifications think you're away")
                    : String(localized: "Restart Hermes to finish the plugin")
            case .browser: String(localized: "Bot's Browser is off")
            }
        }

        private var pluginUpdates: Int { model.checkup.plugins.rows.count { !$0.needsFixing } }

        /// The row's button. Every one drafts a message, except How, which opens the guide, and
        /// Restart, which asks first and restarts Hermes (Show, where Hermes can't be restarted from
        /// here, opens Settings › Gateway, which says so).
        private func verb(_ item: NeedsYouItem) -> LocalizedStringKey {
            switch item {
            case .worthDoing(.notifications(let isUpdate)): isUpdate ? "Update" : "Install"
            case .worthDoing(.pluginUpdates): pluginUpdates > 0 ? "Update" : "Fix"
            case .worthDoing(.configProblems): "Fix"
            case .worthDoing(.thisMacOnly): "How"
            case .worthDoing(.pluginRestart): model.checkup.canRestart ? "Restart" : "Show"
            default: "Update"
            }
        }

        private func hint(_ item: NeedsYouItem) -> String {
            switch item {
            case .worthDoing(.thisMacOnly): String(localized: "Opens the guide on reaching Hermes from your iPhone")
            case .worthDoing(.pluginRestart):
                RestartWords.owed(model.push, canRestart: model.checkup.canRestart)
            default: String(localized: "Puts a message for your main Bot in its message box, for you to send")
            }
        }

        private func symbol(_ item: NeedsYouItem) -> String {
            switch item {
            case .worthDoing(.hermesUpdate): "arrow.down.circle"
            case .worthDoing(.notifications): "bell"
            case .worthDoing(.pluginRestart): "arrow.clockwise"
            case .worthDoing(.pluginUpdates): "puzzlepiece.extension"
            case .worthDoing(.configProblems): "exclamationmark.triangle"
            case .worthDoing(.thisMacOnly): "iphone"
            case .browser: "globe"
            }
        }
    }
#endif
