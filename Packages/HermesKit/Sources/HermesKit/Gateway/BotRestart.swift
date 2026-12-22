import Foundation

/// The last sentence of every message the app drafts for a Bot that installs, updates or repairs a
/// plugin. A Bot can't restart the Hermes it runs on (its terminal and the CLI inside the gateway
/// both refuse), so the person does, with `/restart` in the chat, which Usual Bot runs itself
/// (`ChatThread.runRestart`).
public enum BotRestart {
    public static let askForIt = String(
        localized:
            "You can't restart Hermes yourself, so when you've finished, tell me and ask me to send /restart here.")
}
