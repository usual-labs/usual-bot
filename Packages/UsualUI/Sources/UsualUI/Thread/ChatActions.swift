#if os(macOS)
    import HermesKit
    import SwiftUI

    /// A call, Find, and what of the Bot's you can watch live: its computer, its browser and its
    /// terminal. One list, drawn as buttons at the top of the Bot's profile, and as items in the
    /// menu of the name over its chat. They were buttons over the chat until December 2026: the
    /// developer wanted only the name there.
    struct ChatActions: View {
        enum Look { case buttons, items }

        let contact: Contact
        let thread: ChatThread?
        let controls: ChatControls
        let look: Look

        @Environment(\.screens) private var screens
        @Environment(\.openWindow) private var openWindow
        @AppStorage("showsTerminal") private var showsTerminal = false
        /// The terminal is the Advanced view's.
        @AppStorage(AppPreferences.advancedViewKey) private var advanced = false

        struct Action: Identifiable {
            let id: String
            /// Under the button's icon, where one short word fits.
            let title: LocalizedStringKey
            /// In the menu, and what VoiceOver reads.
            let name: Text
            let systemImage: String
            var tip: String.LocalizationValue
            var shortcut: TipShortcut?
            /// The Bot is using it now: a green dot.
            var working: Text?
            /// What it opens is showing.
            var isOn = false
            var isEnabled = true
            let run: () -> Void
        }

        var body: some View {
            switch look {
            case .buttons:
                HStack(spacing: 8) {
                    ForEach(actions) { ActionButton(action: $0) }
                }
            case .items:
                ForEach(actions) { action in
                    Button(action: action.run) {
                        Label {
                            action.name
                        } icon: {
                            Image(systemName: action.systemImage)
                        }
                    }
                    .testFrame(action.id)
                }
            }
        }

        private var actions: [Action] {
            guard contact.kind == .agent else { return [] }
            return [call, find, computer, browser, terminal].compactMap { $0 }
        }

        private var isReady: Bool { thread?.phase == .ready }

        /// The menu leaves out what can't be done now; the buttons keep their places.
        private var call: Action? {
            let can = isReady && !controls.calling
            guard can || look == .buttons else { return nil }
            return Action(
                id: "voiceCall", title: "Call", name: Text("Voice Call"), systemImage: "waveform", tip: "Voice Call",
                isEnabled: can
            ) { controls.calling = true }
        }

        private var find: Action? {
            guard isReady || look == .buttons else { return nil }
            return Action(
                id: "findInChat", title: "Find", name: Text("Find in Chat"), systemImage: "magnifyingglass",
                tip: "Find in Chat", shortcut: TipShortcut("f"), isEnabled: isReady, run: controls.finder.open)
        }

        private var computer: Action? {
            guard let screens, screens.screen(for: contact).hasScreen else { return nil }
            return Action(
                id: "computer", title: "Computer", name: Text("\(contact.name)'s Computer"), systemImage: "display",
                tip: "Computer",
                working: thread?.state.isUsingComputer == true
                    ? Text("\(contact.name) is using its computer") : nil
            ) { openWindow(id: "bot-screen", value: contact.id) }
        }

        private var browser: Action? {
            guard let screens, screens.browser(for: contact).isAvailable else { return nil }
            return Action(
                id: "browser", title: "Browser", name: Text("\(contact.name)'s Browser"), systemImage: "globe",
                tip: "Browser",
                working: thread?.state.isUsingBrowser == true ? Text("\(contact.name) is browsing") : nil
            ) { openWindow(id: "bot-browser", value: contact.id) }
        }

        /// The drawer along the bottom of the chat (⌘J).
        private var terminal: Action? {
            guard advanced, screens?.terminal(for: contact) != nil else { return nil }
            return Action(
                id: "terminal", title: "Terminal",
                name: look == .items
                    ? Text(showsTerminal ? "Hide Terminal" : "Show Terminal") : Text("\(contact.name)'s Terminal"),
                systemImage: "apple.terminal", tip: showsTerminal ? "Hide Terminal" : "Show Terminal",
                shortcut: .terminal,
                working: thread?.state.isRunningCommand == true ? Text("\(contact.name) is running a command") : nil,
                isOn: showsTerminal
            ) { showsTerminal.toggle() }
        }
    }

    /// An icon over its name, as wide as the ones beside it. A dot shows while the Bot is using
    /// what it opens; a ring, that it's open.
    private struct ActionButton: View {
        let action: ChatActions.Action
        @State private var hovering = false
        @Environment(\.windowZoom) private var zoom
        @Environment(\.isEnabled) private var isEnabled

        var body: some View {
            let shape = RoundedRectangle(cornerRadius: Theme.zoomed(10, for: zoom), style: .continuous)
            Button(action: action.run) {
                VStack(spacing: 4) {
                    Image(systemName: action.systemImage)
                        .zoomedFont(size: 16, weight: .medium)
                        .zoomedFrame(height: 20)
                        .overlay(alignment: .topTrailing) {
                            if action.working != nil {
                                Circle().fill(Theme.online).zoomedFrame(width: 8, height: 8)
                                    .offset(x: 5, y: -2)
                            }
                        }
                    Text(action.title)
                        .zoomedFont(size: 11, weight: .medium)
                        .lineLimit(1)
                }
                .foregroundStyle(Theme.ink)
                .opacity(action.isEnabled ? 1 : 0.4)
                .frame(maxWidth: .infinity)
                .zoomedFrame(height: 54)
                .background(
                    hovering && action.isEnabled ? AnyShapeStyle(Theme.barHover) : AnyShapeStyle(.fill.tertiary),
                    in: shape
                )
                .overlay {
                    if action.isOn { shape.strokeBorder(Theme.ink.opacity(0.35), lineWidth: 1.5) }
                }
                .contentShape(shape)
            }
            .buttonStyle(.clickable)
            .disabled(!action.isEnabled)
            .onHover { hovering = $0 }
            .tip(action.tip, shortcut: action.shortcut, hint: false)
            .accessibilityLabel(action.name)
            .accessibilityValue(action.working == nil ? Text("") : Text("In use"))
            .accessibilityHint(action.working ?? Text(""))
            .accessibilityAddTraits(action.isOn ? .isSelected : [])
            .testFrame(action.id)
        }
    }
#endif
