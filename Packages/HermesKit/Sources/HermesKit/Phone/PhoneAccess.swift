import Foundation
import Observation
import os

/// Phone access: a Bot using this iPhone's Calendar, Reminders, Contacts and location through
/// Hermes Mobile's `mobile_*` tools (`HermesMobile`). Each Bot's switches live on this device, per
/// gateway; the gateway hears them as this phone's registration for that Bot's profile. When a Bot
/// asks, the request waits on the gateway until the app claims and answers it: on a wake-up push,
/// when the app comes to the front, and while a chat shows a phone tool starting.
@MainActor
@Observable
public final class PhoneAccess {
    public enum Phase: Equatable, Sendable {
        case unknown
        case ready
        /// No Hermes Mobile: a Hermes before 0.23.6, or the plugin turned off.
        case missing
        case failed(String)
    }

    public private(set) var phase: Phase = .unknown
    /// Each Bot's switches, by profile.
    public private(set) var choices: [String: PhoneChoices] = [:]
    /// Why the gateway didn't take a Bot's last change, by profile.
    public private(set) var problems: [String: String] = [:]
    /// The Bots whose change is on its way to the gateway.
    public private(set) var saving: Set<String> = []
    /// Moves on when iOS may have answered a permission question, so what shows it looks again.
    public private(set) var permissionsAsked = 0

    /// Nil on the Mac, which has no phone to answer with. The demo swaps in `DemoPhone`.
    var device: (any PhoneDevice)?
    let auth: @MainActor () -> AuthSession?
    let defaults: UserDefaults
    @ObservationIgnored var credentials: @MainActor (GatewayAddress) -> PhoneCredentials? = {
        PhoneKeychain.credentials(for: $0)
    }
    @ObservationIgnored var forgetCredentials: @MainActor (GatewayAddress) -> Void = { PhoneKeychain.delete(for: $0) }
    /// The usual-bot plugin's ID for this device, when it pushes here and takes the `phone` flag.
    @ObservationIgnored var pushDevice: @MainActor () -> String? = { nil }
    @ObservationIgnored var isForeground: @MainActor () -> Bool = { true }
    /// What the plugin shows as the device's name.
    @ObservationIgnored var deviceName = "iPhone"
    /// Changes stay here, as if the gateway took them.
    @ObservationIgnored var isDemo = false

    @ObservationIgnored private var storageKey: String?
    /// Bots registered on this connection.
    @ObservationIgnored private var registered: Set<String> = []
    @ObservationIgnored private var registerAgain: Set<String> = []
    @ObservationIgnored private var answering: Set<String> = []
    /// Asked again while answering: a request may have come in after the last claim.
    @ObservationIgnored private var askedAgain: Set<String> = []
    private static let log = Logger(subsystem: "UsualBot", category: "phone")

    init(device: (any PhoneDevice)?, auth: @escaping @MainActor () -> AuthSession?, defaults: UserDefaults = .standard)
    {
        self.device = device
        self.auth = auth
        self.defaults = defaults
    }

    /// This device can answer: an iPhone.
    public var isAvailable: Bool { device != nil }

    /// Ask Hermes's message when the gateway has no Hermes Mobile.
    public static var installRequest: String {
        String(
            localized: """
                Turn on the Hermes Mobile plugin (hermes-mobile-app-connector) for every Bot, so they can use \
                my iPhone's calendar, reminders, contacts and location through Usual Bot. If Hermes is older \
                than 0.23.6, update it first.
                """)
    }

    public func choices(for profile: String) -> PhoneChoices { choices[profile] ?? PhoneChoices() }

    /// The Bots with something switched on, by profile.
    public var profilesWithAccess: [String] { choices.filter { !$0.value.isEmpty }.keys.sorted() }

    public func permission(_ kind: PhoneKind) -> PhonePermission { device?.permission(kind) ?? .denied }

    public func calendars() -> [PhoneCalendar] { device?.calendars() ?? [] }

    // MARK: - Choices

    /// Saves a Bot's switches and tells the gateway. A kind switched on for the first time asks
    /// iOS first; refused, it stays off.
    public func set(_ new: PhoneChoices, for profile: String) async {
        guard let device else { return }
        var new = new
        for kind in new.kinds.subtracting(choices(for: profile).kinds) where device.permission(kind) == .notAsked {
            _ = await device.ask(kind)
            permissionsAsked += 1
        }
        for kind in new.kinds where device.permission(kind) == .denied { new.turnOff(kind) }
        // Read or Add on with no calendar chosen yet: every calendar, which the list then narrows.
        if new.kinds.contains(.calendar), new.calendars.isEmpty { new.calendars = device.calendars().map(\.id) }
        choices[profile] = new.isEmpty && new.calendars.isEmpty ? nil : new
        persist()
        if isDemo { return }
        await register(profile)
    }

    /// Settings › Privacy's Turn Off for All.
    public func turnOffAll() async {
        for profile in profilesWithAccess {
            var off = PhoneChoices()
            off.calendars = choices(for: profile).calendars
            await set(off, for: profile)
        }
    }

    /// What `profile` shares now: its switches, as far as iOS allows.
    func scope(for profile: String) -> PhoneScope {
        let allowed = Set(PhoneKind.allCases.filter { permission($0) == .allowed })
        return PhoneScope(choices(for: profile), allowed: { allowed.contains($0) }, calendars: calendars())
    }

    // MARK: - The gateway

    /// Whether the gateway has Hermes Mobile.
    public func check() async {
        if isDemo { return }
        guard device != nil, let auth = auth() else { return }
        do {
            let setup = try await HermesMobile.setup(on: auth)
            phase = (setup.protocolVersion ?? 0) >= HermesMobile.protocolVersion ? .ready : .missing
        } catch GatewayError.http(status: 404, _) {
            phase = .missing
        } catch {
            phase = .failed(AppModel.describe(error))
        }
    }

    /// Registers every Bot with access, once a connection: the gateway may have lost it (a plugin
    /// reinstalled), and iOS permissions and calendars may have changed since.
    public func sync() async {
        guard device != nil, !isDemo, auth() != nil else { return }
        if phase != .ready { await check() }
        guard phase == .ready else { return }
        for profile in profilesWithAccess where !registered.contains(profile) { await register(profile) }
    }

    /// One registration at a time per Bot, each with the switches as they are when it goes: switches
    /// flicked quickly end with the gateway holding the last.
    private func register(_ profile: String) async {
        guard !saving.contains(profile) else {
            registerAgain.insert(profile)
            return
        }
        saving.insert(profile)
        defer { saving.remove(profile) }
        repeat {
            registerAgain.remove(profile)
            await registerOnce(profile)
        } while registerAgain.contains(profile)
    }

    private func registerOnce(_ profile: String) async {
        guard let auth = auth(), let credentials = credentials(auth.gateway) else { return }
        if phase != .ready { await check() }
        guard phase == .ready else { return }
        let scope = scope(for: profile)
        do {
            try await HermesMobile.register(
                .init(name: deviceName, scope: scope, token: credentials.token), device: credentials.id,
                profile: profile, on: auth)
            registered.insert(profile)
            problems[profile] = nil
            await flag(profile, sharing: !scope.grants.isEmpty, on: auth)
        } catch {
            problems[profile] = AppModel.describe(error)
            Self.log.error("Couldn't save phone access: \(AppModel.describe(error), privacy: .public)")
        }
    }

    /// Tells the usual-bot plugin whether this device answers for `profile`, so a phone tool wakes it.
    private func flag(_ profile: String, sharing: Bool, on auth: AuthSession) async {
        struct Flag: Encodable, Sendable { let phone: Bool }
        struct Done: Decodable, Sendable {}
        guard let id = pushDevice() else { return }
        do {
            _ = try await auth.json(
                Done.self,
                path: "\(UsualPlugin.path)/devices/\(HermesMobile.escape(id))?profile=\(HermesMobile.escape(profile))",
                method: "PUT", body: Flag(phone: sharing))
        } catch {
            Self.log.error("Couldn't set the wake-up for phone access: \(AppModel.describe(error), privacy: .public)")
        }
    }

    // MARK: - Answering

    /// Claims and answers what Bots asked of this phone: `profile`'s, or every Bot's with access.
    public func answer(_ profile: String? = nil) async {
        guard device != nil, !isDemo, auth() != nil else { return }
        await sync()
        guard phase == .ready else { return }
        let profiles = profile.map { choices(for: $0).isEmpty ? [] : [$0] } ?? profilesWithAccess
        for profile in profiles { await answerAll(for: profile) }
    }

    private func answerAll(for profile: String) async {
        guard !answering.contains(profile) else {
            askedAgain.insert(profile)
            return
        }
        answering.insert(profile)
        defer { answering.remove(profile) }
        repeat {
            askedAgain.remove(profile)
            // Four at a time; a few rounds is all a Bot asks for in one go.
            for _ in 0..<5 {
                guard let claimed = await claim(for: profile), !claimed.isEmpty else { break }
                for request in claimed { await answer(request, for: profile) }
                if claimed.count < 4 { break }
            }
        } while askedAgain.contains(profile)
    }

    private func claim(for profile: String) async -> [PhoneRequest]? {
        guard let auth = auth(), let credentials = credentials(auth.gateway) else { return nil }
        do {
            return try await HermesMobile.claim(device: credentials, profile: profile, on: auth)
        } catch GatewayError.http(status: 403, _) {
            // The gateway doesn't know this phone for that Bot any more: register, then claim again.
            registered.remove(profile)
            await register(profile)
            return try? await HermesMobile.claim(device: credentials, profile: profile, on: auth)
        } catch {
            Self.log.error("Couldn't fetch phone requests: \(AppModel.describe(error), privacy: .public)")
            return nil
        }
    }

    private func answer(_ request: PhoneRequest, for profile: String) async {
        let result = await run(request, for: profile)
        guard let auth = auth(), let credentials = credentials(auth.gateway) else { return }
        do {
            try await HermesMobile.answer(request, with: result, device: credentials, profile: profile, on: auth)
        } catch {
            // A lapsed lease (409): another claim may answer it, or it expires and the Bot hears so.
            Self.log.error("Couldn't send a phone answer: \(AppModel.describe(error), privacy: .public)")
        }
    }

    /// Checks the request against what this Bot shares here, whatever the gateway thought, and runs it.
    func run(_ request: PhoneRequest, for profile: String) async -> PhoneResult {
        guard let device else { return .unavailable(PhoneWords.notHere) }
        guard let grant = PhoneChoices.operationGrants[request.operation] else {
            return .unavailable(PhoneWords.notSupported)
        }
        let scope = scope(for: profile)
        guard scope.grants.contains(grant) else { return .unavailable(PhoneWords.notShared) }
        return await device.run(request, scope: scope, inForeground: isForeground())
    }

    // MARK: - This device

    /// Loads the switches this device keeps for `gateway`.
    func load(for gateway: GatewayAddress) {
        let key = "phoneAccess-\(gateway.baseURL.absoluteString)"
        storageKey = key
        choices =
            defaults.data(forKey: key).flatMap { try? JSONDecoder().decode([String: PhoneChoices].self, from: $0) }
            ?? [:]
        resetConnection()
    }

    /// Signed out or switched gateway: kept on this device for coming back.
    func unload() {
        storageKey = nil
        choices = [:]
        resetConnection()
    }

    /// A new connection: registered again, and Hermes Mobile looked for again, as an update may
    /// have added it.
    func reconnected() {
        registered = []
        if phase != .ready { phase = .unknown }
    }

    private func resetConnection() {
        phase = .unknown
        problems = [:]
        registered = []
        askedAgain = []
    }

    /// Forgetting the gateway: every Bot's access off there, while the sign-in still works, then
    /// this device's switches and token go.
    func forget(on auth: AuthSession) async {
        let key = "phoneAccess-\(auth.gateway.baseURL.absoluteString)"
        let kept =
            defaults.data(forKey: key).flatMap { try? JSONDecoder().decode([String: PhoneChoices].self, from: $0) }
            ?? [:]
        defaults.removeObject(forKey: key)
        guard device != nil, !isDemo else { return }
        if let credentials = credentials(auth.gateway) {
            for profile in kept.keys where !kept[profile, default: PhoneChoices()].isEmpty {
                let none = PhoneScope(grants: [], calendars: [], contactFields: [])
                try? await HermesMobile.register(
                    .init(name: deviceName, scope: none, token: credentials.token), device: credentials.id,
                    profile: profile, on: auth)
            }
        }
        forgetCredentials(auth.gateway)
    }

    /// A Bot renamed on the gateway keeps its access; the gateway's registration went with its
    /// profile's folder.
    func renameAgent(from old: String, to new: String) {
        guard let kept = choices.removeValue(forKey: old) else { return }
        choices[new] = kept
        persist()
    }

    /// A Bot that's gone: its profile, and the registration in it, went with it.
    func forgetAgent(_ profile: String) {
        guard choices.removeValue(forKey: profile) != nil else { return }
        persist()
    }

    private func persist() {
        guard let storageKey, !isDemo else { return }
        defaults.set(try? JSONEncoder().encode(choices), forKey: storageKey)
    }

    #if DEBUG
        /// The demo: Hermes Mobile is there, and `choices` are on.
        func showDemo(_ choices: [String: PhoneChoices]) {
            storageKey = nil
            isDemo = true
            phase = .ready
            self.choices = choices
        }
    #endif
}

extension PhoneChoices {
    mutating func turnOff(_ kind: PhoneKind) {
        switch kind {
        case .calendar:
            readsCalendar = false
            addsEvents = false
        case .reminders:
            readsReminders = false
            changesReminders = false
        case .contacts: contacts = false
        case .location: location = false
        }
    }
}

/// What the phone tells a Bot when it can't answer, in the Bot's terms: it passes them on.
enum PhoneWords {
    static let notShared =
        "The user hasn't shared this with you on their iPhone. They can turn it on in Usual Bot, in your profile's Phone page."
    static let notSupported = "Usual Bot on the iPhone can't do this yet."
    static let notHere = "This device can't answer phone requests."
    static let notInForeground =
        "Location works only while Usual Bot is open on the iPhone. Ask the user to open it, then try again."
}
