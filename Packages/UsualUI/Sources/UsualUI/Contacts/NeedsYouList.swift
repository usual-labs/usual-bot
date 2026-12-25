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
                        if case .worthDoing(.usualPluginUpdate) = item {
                            Text(quietVerb(item)).foregroundStyle(Theme.secondaryInk)
                        } else {
                            Text(quietVerb(item)).foregroundStyle(Theme.secondaryInk).zoomedFrame(width: 71)
                        }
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
            .tip(help(item), hint: false)
            .accessibilityLabel(Text(accessibilityTitle(item)))
            .accessibilityHint(Text(hint(item)))
            .accessibilityAddTraits(.isButton)
        }

        // MARK: - Words

        private func title(_ item: NeedsYouItem) -> String {
            switch item {
            case .worthDoing(let row):
                NeedsYou.title(row, bot: { model.botName(profile: $0) }, pluginUpdates: pluginUpdates)
            case .browser: String(localized: "Bot's Browser is off")
            }
        }

        private var pluginUpdates: Int { model.checkup.plugins.rows.count { !$0.needsFixing } }

        /// The row's button. Every one drafts a message, except How, which opens the guide, and
        /// Restart, which asks first and restarts Hermes (Show, where Hermes can't be restarted from
        /// here, opens Settings › Gateway, which says so).
        private func verb(_ item: NeedsYouItem) -> LocalizedStringKey {
            switch item {
            case .worthDoing(.pluginMissing), .worthDoing(.pluginBroken), .worthDoing(.configProblems):
                "Fix"
            case .worthDoing(.pluginUpdates): pluginUpdates > 0 ? "Update" : "Fix"
            case .worthDoing(.thisMacOnly): "How"
            case .worthDoing(.pluginRestart): model.checkup.canRestart ? "Restart" : "Show"
            default: "Update"
            }
        }

        private func quietVerb(_ item: NeedsYouItem) -> LocalizedStringKey {
            if case .worthDoing(.usualPluginUpdate) = item { return "Update" }
            return "Set up"
        }

        private func hint(_ item: NeedsYouItem) -> String {
            switch item {
            case .worthDoing(.thisMacOnly): String(localized: "Opens the guide on reaching Hermes from your iPhone")
            case .worthDoing(.pluginRestart):
                RestartWords.owed(in: model)
            default: String(localized: "Puts a message for your main Bot in its message box, for you to send")
            }
        }

        private func help(_ item: NeedsYouItem) -> String {
            switch item {
            case .worthDoing(.pluginMissing(let profiles)), .worthDoing(.pluginBroken(let profiles)):
                NeedsYou.names(profiles, bot: { model.botName(profile: $0) })
            case .worthDoing(.usualPluginUpdate(let version)):
                version
            default: ""
            }
        }

        private func accessibilityTitle(_ item: NeedsYouItem) -> String {
            switch item {
            case .worthDoing(let row):
                NeedsYou.accessibilityTitle(row, bot: { model.botName(profile: $0) })
            case .browser: title(item)
            }
        }

        private func symbol(_ item: NeedsYouItem) -> String {
            switch item {
            case .worthDoing(.hermesUpdate): "arrow.down.circle"
            case .worthDoing(.pluginMissing), .worthDoing(.pluginBroken), .worthDoing(.usualPluginUpdate),
                .worthDoing(.pluginUpdates):
                "puzzlepiece.extension"
            case .worthDoing(.pluginRestart): "arrow.clockwise"
            case .worthDoing(.configProblems): "exclamationmark.triangle"
            case .worthDoing(.thisMacOnly): "iphone"
            case .browser: "globe"
            }
        }
    }
#endif
