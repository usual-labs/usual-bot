import Foundation

/// A Shortcut's question to the app (`Desktop/src/mac/asks.ts`): it's left in the folder they share,
/// and the answer comes back there. The app does it with its own connection, whether or not a window
/// shows, and is started when it isn't running.
enum Asks {
    enum What: String, Encodable { case message, ask, open, call, routines, runRoutine }

    private struct Question: Encodable {
        let `do`: What
        let gateway: String?
        let chat: String?
        let text: String?
        let routine: String?
        let until: Double
    }

    struct Routine: Decodable {
        let id: String
        let name: String
        let bot: String
        let botName: String
    }

    struct Answer: Decodable {
        let problem: String?
        let words: String?
        let routines: [Routine]?
    }

    /// Shortcuts gives an action in an extension about half a minute; the app starting is part of it.
    static let limit: TimeInterval = 25

    static func ask(
        _ what: What, gateway: String? = nil, chat: String? = nil, text: String? = nil, routine: String? = nil,
        bringForward: Bool = false
    ) async throws -> Answer {
        guard let folder = SharedFolder.url else { throw SharedFolder.Unavailable() }
        let files = FileManager.default
        let id = UUID().uuidString
        let asks = folder.appending(path: "Asks", directoryHint: .isDirectory)
        let question = asks.appending(path: "\(id).json")
        let answer = folder.appending(path: "Answers/\(id).json")
        let until = Date.now.addingTimeInterval(limit)
        try files.createDirectory(at: asks, withIntermediateDirectories: true)
        try JSONEncoder().encode(
            Question(
                do: what, gateway: gateway, chat: chat, text: text, routine: routine,
                until: until.timeIntervalSince1970)
        ).write(to: question, options: .atomic)
        await SharedFolder.tellApp(bringForward: bringForward)
        while Date.now < until, !Task.isCancelled {
            if let data = try? Data(contentsOf: answer) {
                try? files.removeItem(at: answer)
                let said = try JSONDecoder().decode(Answer.self, from: data)
                if let problem = said.problem { throw ShortcutFailure(problem) }
                return said
            }
            try? await Task.sleep(for: .milliseconds(100))
        }
        // Still there, the app never saw it, and now it won't.
        if (try? files.removeItem(at: question)) != nil {
            throw ShortcutFailure(
                String(localized: "Usual Bot Desktop didn’t open in time, so nothing was done. Try again."))
        }
        throw ShortcutFailure(String(localized: "Usual Bot Desktop didn’t answer in time. Check the chat."))
    }
}

/// An action's failure, in the words Shortcuts and Siri show.
struct ShortcutFailure: Error, CustomLocalizedStringResourceConvertible {
    let message: String

    init(_ message: String) { self.message = message }

    var localizedStringResource: LocalizedStringResource { "\(message)" }
}
