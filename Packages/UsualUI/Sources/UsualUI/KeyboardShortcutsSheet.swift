#if os(macOS)
    import SwiftUI

    /// Help ▸ Keyboard Shortcuts (⌘/): the Mac's shortcuts on one page. Keep it in step with the
    /// menu bar (`UsualBotCommands`) and the user guide's table.
    struct KeyboardShortcutsSheet: View {
        @Environment(\.dismiss) private var dismiss
        @AppStorage(AppPreferences.commandReturnKey) private var commandReturn = false
        @Environment(\.quickMessageShortcut) private var quickMessage

        var body: some View {
            SheetForm(title: Text("Keyboard Shortcuts"), action: SheetAction(title: "Done") { dismiss() }) {
                Form {
                    Section("Essentials") {
                        row("Search", keys: ["⌘K"])
                        row("Library", keys: ["⇧⌘L"])
                        row("Find in chat", keys: ["⌘F"])
                        row("New Bot", keys: ["⌘N"])
                        row("New Room", keys: ["⇧⌘N"])
                        row(
                            "Send", hint: commandReturn ? "↵ for a new line" : "⇧↵ for a new line",
                            keys: [commandReturn ? "⌘↵" : "↵"])
                        if let quickMessage {
                            row("Quick Message from any app", hint: "Change it in Settings", keys: [quickMessage])
                        } else {
                            row("Quick Message from any app", hint: "Off. Turn it on in Settings", keys: [])
                        }
                        row("Settings", keys: ["⌘,"])
                        row("Keyboard shortcuts", keys: ["⌘/"])
                    }
                    Section("Chat") {
                        row("Dictate", hint: "Hold to talk", keys: ["⌘D"])
                        row("Reply to selection", keys: ["⌘L"])
                        row("Send when the reply ends", keys: ["⌥↵"])
                        row("Stop the reply", keys: ["⌘."])
                        row("Profile or room details", keys: ["⌘I"])
                        row("Show or hide the terminal", keys: ["⌘J"])
                        row("Export the chat", keys: ["⇧⌘E"])
                        row("Open in a new window", hint: "Or ⌘-double-click it in the sidebar", keys: ["⌥⌘O"])
                        row("Earlier / later match", hint: "While finding, ↵ and ⇧↵ too", keys: ["⌘G", "⇧⌘G"])
                        row("Your previous / next message", keys: ["⌥↑", "⌥↓"])
                    }
                    Section("Navigation") {
                        row("Back / forward", keys: ["⌘[", "⌘]"])
                        row("Previous / next chat", keys: ["⌃⇧Tab", "⌃Tab"])
                        row("Go to chat", keys: ["⌘1–9"])
                        row("Routines", keys: ["⇧⌘R"])
                        row("Collapse sidebar", keys: ["⌃⌘S"])
                    }
                    Section("Window") {
                        row("Zoom in / out", keys: ["⌘+", "⌘−"])
                        row("Actual size", keys: ["⌘0"])
                        row("Full screen", keys: ["⌃⌘F"])
                    }
                    Section("Help") {
                        row("Mark a slow moment", hint: "While recording diagnostics", keys: ["⇧⌘M"])
                    }
                }
            }
            .zoomedFrame(width: 480, height: 640)
        }

        private func row(_ title: LocalizedStringKey, hint: LocalizedStringKey? = nil, keys: [String]) -> some View {
            LabeledContent {
                HStack(spacing: 4) {
                    ForEach(Array(keys.enumerated()), id: \.offset) { index, key in
                        if index > 0 { Text(verbatim: "/").foregroundStyle(Theme.secondaryInk) }
                        KeyCap(key: key)
                    }
                }
            } label: {
                HStack(spacing: 6) {
                    Text(title)
                    if let hint { Text(hint).foregroundStyle(Theme.secondaryInk) }
                }
            }
            .accessibilityElement(children: .combine)
        }
    }
#endif

#if os(macOS)
    extension EnvironmentValues {
        /// The Quick Message shortcut as it's registered, like "⌥Space", or nil while it's off. The
        /// app sets it: the shortcut lives in the app target.
        @Entry public var quickMessageShortcut: String? = nil
    }
#endif
