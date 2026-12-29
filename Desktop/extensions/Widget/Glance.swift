import Foundation

/// What the Bots are doing, as the app last wrote it (`widgetGlance` in Desktop/src/mac/glance.ts).
struct Glance: Decodable {
    struct Row: Decodable, Hashable {
        let chat: String
        /// The chat's address in the app's page.
        let path: String
        let name: String
        let title: String
        /// How many things it waits on you for; 0 while working.
        let count: Int

        var url: URL? { URL(string: "usualbotdesktop://open\(path)") }
    }

    let signedIn: Bool
    /// Whether the app was connected to the gateway when it wrote this.
    let online: Bool
    let waiting: [Row]
    let working: [Row]
    /// When, in seconds since 1970.
    let at: Double

    var updated: Date { Date(timeIntervalSince1970: at) }
    /// Everything you're waited on for, across chats.
    var waitingCount: Int { waiting.reduce(0) { $0 + max($1.count, 1) } }

    static func read() -> Glance? {
        guard let url = SharedFolder.url?.appending(path: "glance.json"), let data = try? Data(contentsOf: url)
        else { return nil }
        return try? JSONDecoder().decode(Glance.self, from: data)
    }

    /// For the widget gallery: nobody's Bots.
    static var example: Glance {
        Glance(
            signedIn: true, online: true,
            waiting: [
                Row(
                    chat: "", path: "/", name: "Hermes", title: String(localized: "Hermes wants to run a command"),
                    count: 1)
            ],
            working: [
                Row(chat: "", path: "/", name: "Helper", title: String(localized: "Helper is working"), count: 0)
            ],
            at: Date.now.timeIntervalSince1970)
    }
}
