// In both the app and the widget extension: the extension draws the Live Activity, and the app
// starts it, updates it and runs its Stop button.
#if os(iOS)
    import ActivityKit
    import AppIntents
    import Foundation

    /// A reply you sent, on the Lock Screen and in the Dynamic Island. It names the Bot and how the
    /// reply is going, never what it says. The Bot's avatar is the one the app drew into the App
    /// Group folder (`GlanceStore.picture`), as ActivityKit's attributes can't carry a picture. Only the app updates it, while it runs: no push updates,
    /// as ActivityKit's push payloads aren't sealed (decisions.md › Widgets and Live Activities).
    struct ReplyActivityAttributes: ActivityAttributes {
        struct ContentState: Codable, Hashable {
            enum Phase: String, Codable, Hashable {
                case working
                /// The Bot waits on you mid-reply: an approval, a question or a sign-in.
                case needsYou
                case replied
                /// You stopped it.
                case stopped
                /// The app stopped running, so it can't follow the reply any more.
                case unfollowed
            }

            var phase: Phase
        }

        let contactID: String
        let name: String
        /// `#RRGGBB`, the Bot's avatar colour.
        let tint: String
        let started: Date

        /// The chat, as a notification opens it.
        var link: URL? {
            var parts = URLComponents()
            parts.scheme = "usualbot"
            parts.host = "chat"
            parts.path = "/" + contactID
            return parts.url
        }
    }

    /// Stop on a reply's Live Activity. iOS runs it in the app, which stops the reply as the chat's
    /// Stop does; the extension only shows the button.
    struct StopReplyIntent: LiveActivityIntent {
        static let title: LocalizedStringResource = "Stop Reply"
        static let isDiscoverable = false

        @Parameter(title: "Chat")
        var chat: String

        init() {}

        init(chat: String) {
            self.chat = chat
        }

        func perform() async throws -> some IntentResult {
            await Self.stop(chat)
            return .result()
        }

        /// Set by the app (`ReplyActivities`); never in the extension.
        @MainActor static var handler: ((String) -> Void)?

        @MainActor private static func stop(_ chat: String) {
            handler?(chat)
        }
    }
#endif
