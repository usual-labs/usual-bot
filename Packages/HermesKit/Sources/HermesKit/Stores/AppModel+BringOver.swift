import Foundation

/// Bringing Bots over from another bot. Hermes's importer (`hermes migrate`) has no Webapp route
/// and no preview a program can read (`--dry-run` prints text, `--yes` applies), so the main Bot,
/// the `default` profile, runs it in its chat, where you see each command and approve it. For
/// Grok Bot the app reads the export files itself for the preview, and sends them with the message.
extension AppModel {
    /// The main Bot, `default`, hidden or not.
    public var mainBot: Contact? {
        contacts.first(where: \.isMainBot) ?? hiddenBots.first(where: \.isMainBot)
    }

    /// Sends `text`, and any files, to the main Bot's chat, as its message box would, and answers
    /// the Bot to open. Waits for the chat to open first. Throws with words to show.
    @discardableResult
    public func sendToMainBot(_ text: String, attachments: [Attachment] = []) async throws(BringOverFailure)
        -> Contact
    {
        guard case .ready(let bot) = mainBotState else { throw BringOverFailure(mainBotState.bringOverProblem ?? "") }
        if !isDemo, case .offline = link {
            throw BringOverFailure(String(localized: "You're offline. Try again once Hermes is back."))
        }
        let thread = thread(for: bot)
        let deadline = ContinuousClock.now + .seconds(20)
        while !thread.canSend {
            if case .failed(let reason) = thread.phase {
                throw BringOverFailure(String(localized: "\(bot.name)'s chat didn't open: \(reason)"))
            }
            guard ContinuousClock.now < deadline, !Task.isCancelled else {
                throw BringOverFailure(String(localized: "\(bot.name)'s chat didn't open. Try again in a moment."))
            }
            if !thread.isOpening, !thread.isAttached { openThread(for: bot) }
            try? await Task.sleep(for: .milliseconds(250))
        }
        if attachments.isEmpty {
            if thread.canQueue { thread.enqueue(text) } else { thread.send(text) }
        } else if !(await thread.send(text, attachments: attachments)) {
            throw BringOverFailure(String(localized: "The files didn't reach \(bot.name). Try again."))
        }
        return bot
    }

    /// Sends the Grok Bot export files to the main Bot with the import message, and remembers the
    /// import until its Bots are here (`bringOverArrival`).
    public func bringOverGrokBots(_ preview: GrokBotPreview, files: [Attachment]) async throws(BringOverFailure)
        -> Contact
    {
        let text = BringOverMessage.grokBotImport(preview.bots)
        let bot: Contact
        #if DEBUG
            if isDemo, case .ready(let main) = mainBotState {
                playDemoBringOver(preview, text: text, files: files, in: main)
                bot = main
            } else {
                bot = try await sendToMainBot(text, attachments: files)
            }
        #else
            bot = try await sendToMainBot(text, attachments: files)
        #endif
        bringingOver = BringingOver(preview, gateway: bringOverGatewayKey, startedAt: .now)
        return bot
    }

    /// The import's Bots, once each is in the list and the main Bot's reply has ended (a Bot by that
    /// name may have been there before); `nil` until then.
    public var bringOverArrival: BringOverArrival? {
        guard let moving = bringingOver, isSignedIn, moving.gateway == bringOverGatewayKey else { return nil }
        if let main = mainBot, threads[main.id]?.state.isRunning == true { return nil }
        let bots = (contacts + hiddenBots).filter { $0.kind == .agent && !$0.isMainBot }
        var found: [Contact] = []
        for name in moving.bots {
            guard let bot = bots.first(where: { BringOverNames.matches($0, name) }) else { return nil }
            found.append(bot)
        }
        return BringOverArrival(moving: moving, bots: found)
    }

    /// You've seen the import's Bots, or set it aside.
    public func finishBringOver() {
        bringingOver = nil
    }

    /// Once the import's Bots are here: gives each the plugin, as a Bot made in the app gets it
    /// (`installPlugin(into:on:)` checks the gateway's Bots have this build's), and reads their
    /// routines afresh, for how many are paused.
    public func welcomeArrivals(_ bots: [Contact]) async {
        if !isDemo, let channel {
            for bot in bots {
                let profile = bot.details?.profile ?? bot.id
                Task { await installPlugin(into: profile, on: channel) }
            }
        }
        for bot in bots { await routines(for: bot).refresh() }
    }

    /// The routines of `bots` that are off and could run again: what the import left paused.
    public func pausedRoutines(of bots: [Contact]) -> [Routine] {
        bots.flatMap { routines(for: $0).routines.filter { !$0.isOn && !$0.isFinished } }
    }

    /// Turns on the routines the import left paused, through the routines API, and answers how
    /// many it asked for. A refusal shows on that Bot's Routines tab, as a switch's does.
    @discardableResult
    public func turnOnRoutines(of bots: [Contact]) -> Int {
        var count = 0
        for bot in bots {
            let list = routines(for: bot)
            for routine in list.routines where !routine.isOn && !routine.isFinished {
                list.setOn(true, for: routine)
                count += 1
            }
        }
        return count
    }

    /// Whose import this is: the gateway in use.
    var bringOverGatewayKey: String { activeGateway?.address.baseURL.absoluteString ?? "" }

    /// The demo's two Grok Bot exports, Scout's and Penny's, to try the preview with; none elsewhere.
    public var demoBringOverFiles: [Attachment] {
        #if DEBUG
            isDemo ? DemoBringOver.files : []
        #else
            []
        #endif
    }
}

extension MainBotState {
    /// What's in the way of an import, in a sentence, with the one thing to do; `nil` when ready.
    /// A paused main Bot still answers (decisions.md › Pausing Bots), but an import makes routines,
    /// so it's resumed first.
    public var bringOverProblem: String? {
        switch self {
        case .ready: nil
        case .hidden(let bot): String(localized: "\(bot.name), your main Bot, is hidden. Show it to bring Bots over.")
        case .paused(let bot): String(localized: "\(bot.name), your main Bot, is paused. Resume it to bring Bots over.")
        case .missing: String(localized: "Your main Bot isn't in your list yet. Check again in a moment.")
        }
    }
}

/// Why a message didn't go to the main Bot, in words to show.
public struct BringOverFailure: Error, Equatable, Sendable {
    public let text: String

    public init(_ text: String) {
        self.text = text
    }
}

/// A Grok Bot import the main Bot is running, kept until its Bots are here and you've seen them.
public struct BringingOver: Codable, Equatable, Sendable, Identifiable {
    /// The gateway it runs on (`bringOverGatewayKey`).
    public let gateway: String
    /// The exported Bots' names.
    public let bots: [String]
    public let notes: Int
    public let skills: Int
    public let routines: Int
    /// What won't come over, one line each, for Ask Hermes.
    public let leftBehind: [String]
    /// The same, short: "Slack and GitHub triggers".
    public let leftBehindLine: String
    public let startedAt: Date

    public var id: Date { startedAt }

    init(_ preview: GrokBotPreview, gateway: String, startedAt: Date) {
        self.gateway = gateway
        bots = preview.names
        notes = preview.notes
        skills = preview.skills
        routines = preview.routines
        leftBehind = preview.leftBehind
        leftBehindLine = preview.missingLine
        self.startedAt = startedAt
    }

    static let key = "bringOver.pending"

    static func load(from defaults: UserDefaults) -> BringingOver? {
        defaults.data(forKey: key).flatMap { try? JSONDecoder().decode(BringingOver.self, from: $0) }
    }

    static func save(_ value: BringingOver?, to defaults: UserDefaults) {
        if let data = value.flatMap({ try? JSONEncoder().encode($0) }) {
            defaults.set(data, forKey: key)
        } else {
            defaults.removeObject(forKey: key)
        }
    }
}

/// The import's Bots, here.
public struct BringOverArrival: Identifiable, Equatable, Sendable {
    public let moving: BringingOver
    public let bots: [Contact]

    public var id: Date { moving.startedAt }

    /// "Scout and Penny".
    public var names: String { BringOverNames.list(bots.map(\.name)) }
}
