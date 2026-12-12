import AppIntents
import Foundation
import HermesKit

/// What Siri, Shortcuts and the Action button reach the app through: the one model the window
/// uses, with its connection. Set up in `UsualBotApp.init`, which runs before any intent, even when
/// iOS launches the app in the background just for one.
@MainActor
final class ShortcutHost {
    static var shared: ShortcutHost?

    let model: AppModel
    /// Brings the app's window forward, for an intent that opens a chat.
    let showApp: @MainActor () -> Void
    /// Runs an intent's work, holding the gateway link for it while the app is away (iPhone).
    private let hold: @MainActor (@MainActor () async throws -> Void) async throws -> Void

    init(
        model: AppModel, showApp: @escaping @MainActor () -> Void = {},
        hold: @escaping @MainActor (@MainActor () async throws -> Void) async throws -> Void = { try await $0() }
    ) {
        self.model = model
        self.showApp = showApp
        self.hold = hold
    }

    static func current() throws -> ShortcutHost {
        guard let shared else {
            throw ShortcutFailure(String(localized: "Usual Bot is still starting. Try again in a moment."))
        }
        return shared
    }

    /// Runs `work` with the model, turning a `ShortcutProblem` into words Shortcuts shows.
    static func run<T: Sendable>(_ work: @MainActor (AppModel) async throws(ShortcutProblem) -> T) async throws -> T {
        let host = try current()
        var result: T?
        do {
            try await host.hold {
                do {
                    result = try await work(host.model)
                } catch let problem as ShortcutProblem {
                    throw ShortcutFailure(problem.errorDescription ?? "")
                }
            }
        }
        guard let result else { throw ShortcutFailure(String(localized: "Usual Bot couldn't finish that. Try again.")) }
        return result
    }

    /// The Bots and rooms to offer, from what the app last knew, and the gateway they're on.
    static func chatsAndPlace() async throws -> ([Contact], ShortcutPlace) {
        let model = try current().model
        await model.loadForShortcut()
        guard model.isSignedIn else {
            throw ShortcutFailure(ShortcutProblem.signedOut.errorDescription ?? "")
        }
        return (model.shortcutChats, ShortcutPlace(model))
    }

    /// Refuses to hand a Bot's answer out while Settings › Privacy's lock is closed: Shortcuts and
    /// Siri would show it without asking. Sending still works, as it shows nothing.
    static func checkUnlocked() throws {
        let lock = try current().model.lock
        lock.refresh()
        guard !lock.isLocked else {
            throw ShortcutFailure(
                String(
                    localized:
                        "Usual Bot is locked, so it can't give you the answer here. Open Usual Bot and unlock it, then try again."
                ))
        }
    }

    /// Refuses an entity chosen on a gateway that isn't in use, for intents that don't go
    /// through `run`.
    static func check(_ place: ShortcutPlace) throws {
        do {
            try current().model.checkShortcutGateway(place.gatewayID)
        } catch let problem as ShortcutProblem {
            throw ShortcutFailure(problem.errorDescription ?? "")
        }
    }
}

/// An intent's failure, in the words Shortcuts and Siri show.
struct ShortcutFailure: Error, CustomLocalizedStringResourceConvertible {
    let message: String

    init(_ message: String) { self.message = message }

    var localizedStringResource: LocalizedStringResource { "\(message)" }
}
