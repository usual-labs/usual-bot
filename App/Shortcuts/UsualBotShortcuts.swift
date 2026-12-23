import AppIntents

/// What Siri, Spotlight and the Shortcuts app offer without any setup; the Action button runs them
/// through a shortcut. A phrase that names a Bot learns the names from `ChatQuery` and `BotQuery`,
/// re-read when the app calls `updateAppShortcutParameters()` (`QuickActions.refresh`).
struct UsualBotShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: MessageBotIntent(),
            phrases: [
                "Message \(\.$chat) in \(.applicationName)",
                "Send a message with \(.applicationName)",
                "Message a Bot in \(.applicationName)",
            ],
            shortTitle: "Message a Bot", systemImageName: "paperplane")
        AppShortcut(
            intent: AskBotIntent(),
            phrases: [
                "Ask \(\.$bot) in \(.applicationName)",
                "Ask a Bot in \(.applicationName)",
            ],
            shortTitle: "Ask a Bot", systemImageName: "questionmark.bubble")
        AppShortcut(
            intent: OpenChatIntent(),
            phrases: [
                "Open \(\.$chat) in \(.applicationName)",
                "Open a chat in \(.applicationName)",
            ],
            shortTitle: "Open a Chat", systemImageName: "bubble.left.and.bubble.right")
        AppShortcut(
            intent: StartVoiceChatIntent(),
            phrases: [
                "Talk to \(\.$bot) in \(.applicationName)",
                "Start a voice chat in \(.applicationName)",
            ],
            shortTitle: "Voice Chat", systemImageName: "waveform")
        AppShortcut(
            intent: RunRoutineIntent(),
            // No phrase names a routine: learning their names would read every Bot's routines from
            // the gateway each time the phrases are refreshed. Siri asks which one instead.
            phrases: ["Run a routine in \(.applicationName)"],
            shortTitle: "Run a Routine", systemImageName: "clock.arrow.circlepath")
        // The Mac marks one with ⇧⌘M and the menu item; an iPhone has no keyboard for it.
        #if os(iOS)
            AppShortcut(
                intent: MarkSlowMomentIntent(),
                phrases: ["Mark a slow moment in \(.applicationName)"],
                shortTitle: "Mark Slow Moment", systemImageName: "gauge.with.needle")
        #endif
    }
}
