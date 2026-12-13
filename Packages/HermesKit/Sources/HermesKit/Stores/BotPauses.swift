import Foundation
import Observation

/// One paused Bot: since when, and which of its routines the pause turned off.
public struct BotPause: Codable, Equatable, Sendable {
    public var since: Date
    /// The routines that were on when it was paused. Resume turns these back on and no others, so
    /// a routine you had turned off stays off.
    public var heldRoutines: [String]
    /// Every held routine was turned off on the gateway. Until then, the next link finishes it.
    var isSettled = false
    /// Resume started and hasn't finished: the next link finishes it.
    var isResuming = false
    /// The gateway keeps a copy (`ui_meta['usual-bot']`). Once it does, the copy going away means
    /// another device resumed the Bot.
    var isOnGateway = false

    public init(since: Date, heldRoutines: [String]) {
        self.since = since
        self.heldRoutines = heldRoutines
    }
}

/// Paused Bots, kept on this device for each gateway and copied to the gateway where it takes one.
/// Hermes has no pause of its own for one Bot (`/pause` holds the whole gateway, the user's own
/// messages too), so a pause is built from parts (`AppModel.pause(_:)`) and this remembers what to
/// put back. Saved before anything changes on the gateway, so a relaunch mid-way finishes the job
/// rather than losing which routines were on.
@MainActor
@Observable
public final class BotPauses {
    public private(set) var paused: [Contact.ID: BotPause] = [:]
    /// Pause Every Bot turned on Hermes's hold on new helpers (`delegation.pause`), which is the
    /// gateway's for every Bot at once: Resume All lifts it, and nothing else does.
    public private(set) var holdsHelpers = false
    /// Bots with a pause or resume under way, which their buttons wait on.
    public private(set) var busy: Set<Contact.ID> = []
    /// What went wrong with the last pause or resume of each Bot, until the next try.
    public private(set) var problems: [Contact.ID: String] = [:]

    /// When each Bot's pause last changed here, so a roster read sent before that can't undo it.
    @ObservationIgnored private(set) var changedAt: [Contact.ID: Date] = [:]

    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private var storageKey: String?

    private struct Stored: Codable {
        var paused: [Contact.ID: BotPause]
        var holdsHelpers: Bool?
    }

    init(defaults: UserDefaults) {
        self.defaults = defaults
    }

    // MARK: - Reading

    public func pause(for id: Contact.ID) -> BotPause? {
        paused[id]
    }

    public func isPaused(_ id: Contact.ID) -> Bool {
        paused[id] != nil
    }

    public func isBusy(_ id: Contact.ID) -> Bool {
        busy.contains(id)
    }

    public func problem(for id: Contact.ID) -> String? {
        problems[id]
    }

    // MARK: - Changing

    func set(_ pause: BotPause?, for id: Contact.ID, at now: Date = .now) {
        guard paused[id] != pause else { return }
        paused[id] = pause
        changedAt[id] = now
        persist()
    }

    func update(_ id: Contact.ID, _ change: (inout BotPause) -> Void) {
        guard var pause = paused[id] else { return }
        change(&pause)
        set(pause, for: id)
    }

    func setHoldsHelpers(_ holds: Bool) {
        guard holdsHelpers != holds else { return }
        holdsHelpers = holds
        persist()
    }

    func setBusy(_ id: Contact.ID, _ isBusy: Bool) {
        if isBusy { busy.insert(id) } else { busy.remove(id) }
    }

    func setProblem(_ problem: String?, for id: Contact.ID) {
        guard problems[id] != problem else { return }
        problems[id] = problem
    }

    /// A Bot renamed on the gateway stays paused.
    func renameAgent(from old: Contact.ID, to new: Contact.ID) {
        guard let pause = paused.removeValue(forKey: old) else { return }
        paused[new] = pause
        persist()
    }

    /// A Bot that's gone has nothing left to resume.
    func forget(_ id: Contact.ID) {
        problems[id] = nil
        guard paused.removeValue(forKey: id) != nil else { return }
        persist()
    }

    // MARK: - This device

    /// Loads what this device keeps for `gateway`.
    func load(for gateway: GatewayAddress) {
        let key = "botPauses-\(gateway.baseURL.absoluteString)"
        storageKey = key
        let stored = defaults.data(forKey: key).flatMap { try? JSONDecoder().decode(Stored.self, from: $0) }
        paused = stored?.paused ?? [:]
        holdsHelpers = stored?.holdsHelpers ?? false
        busy = []
        problems = [:]
        changedAt = [:]
    }

    /// Signing out lets go of them but keeps them on this device: the routines a pause holds are
    /// still off on the gateway, and signing back in must still know which to put back.
    func unload() {
        storageKey = nil
        paused = [:]
        holdsHelpers = false
        busy = []
        problems = [:]
        changedAt = [:]
    }

    private func persist() {
        guard let storageKey else { return }
        defaults.set(
            try? JSONEncoder().encode(Stored(paused: paused, holdsHelpers: holdsHelpers)), forKey: storageKey)
    }

    #if DEBUG
        /// The demo's pauses, which aren't saved.
        func showDemo(_ paused: [Contact.ID: BotPause]) {
            storageKey = nil
            self.paused = paused
            holdsHelpers = false
            busy = []
            problems = [:]
        }
    #endif
}
