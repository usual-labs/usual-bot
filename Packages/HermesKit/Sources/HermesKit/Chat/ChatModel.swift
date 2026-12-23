import Foundation

/// The model a chat runs on and how hard it thinks, as the gateway reports it (`session.info`).
public struct ChatModel: Equatable, Sendable {
    public var name: String
    public var provider: String
    /// `nil` while the gateway hasn't said, or when the chat uses the provider's default.
    public var reasoning: ReasoningLevel?

    public init(name: String, provider: String, reasoning: ReasoningLevel? = nil) {
        self.name = name
        self.provider = provider
        self.reasoning = reasoning
    }

    /// From a `session.info` payload, or the `info` a resume or create returns.
    init?(info: JSONValue?) {
        guard let info, let name = info["model"]?.stringValue?.nonBlank else { return nil }
        self.init(
            name: name, provider: info["provider"]?.stringValue ?? "",
            reasoning: info["reasoning_effort"]?.stringValue.flatMap(ReasoningLevel.init(rawValue:)))
    }
}

/// How hard the agent thinks before answering: Hermes's levels, lowest first, and off.
public enum ReasoningLevel: String, CaseIterable, Sendable {
    case off = "none"
    case minimal, low, medium, high, xhigh, max, ultra

    /// What Hermes sends for this level on a model that takes only `allowed`, so the app shows and
    /// sends the same: the level itself when allowed, else the nearest weaker one, else the weakest.
    /// Off never stands in for a level (`agent/reasoning_effort.py`, `clamp_effort`).
    public func nearest(in allowed: [ReasoningLevel]) -> ReasoningLevel {
        guard !allowed.isEmpty, !allowed.contains(self) else { return self }
        let levels = allowed.filter { $0 != .off }.sorted { $0.rank < $1.rank }
        return levels.last { $0.rank < rank } ?? levels.first ?? self
    }

    /// Where the level sits on the ladder, lowest first.
    private var rank: Int { Self.allCases.firstIndex(of: self) ?? 0 }
}

/// One provider in the gateway's model catalog (`model.options`), with the models it offers.
public struct ModelProvider: Identifiable, Equatable, Sendable {
    /// What `config.set` takes after `--provider`.
    public let slug: String
    public let name: String
    /// The models to offer: an aggregator's shortlist when it has one, else all of them.
    public let models: [String]
    /// Models whose catalog entry says they can't take a reasoning level.
    let withoutReasoning: Set<String>
    /// The levels a model declares it takes (Hermes 1.0's `reasoning_efforts`); absent means all.
    let declaredLevels: [String: [ReasoningLevel]]
    /// Models that always think, so Off isn't offered (`can_disable_reasoning: false`).
    let withoutOff: Set<String>
    /// The login's subscription limits, when the gateway has them (`usage.windows`). A provider
    /// with several logins reports each one apart (`usage.accounts`); the app doesn't show those.
    public let limits: [PlanLimit]

    public var id: String { slug }

    /// Whether `model` takes a reasoning level. Hermes assumes so when its catalog is silent.
    public func reasons(_ model: String) -> Bool { !withoutReasoning.contains(model) }

    /// The thinking levels `model` takes, lowest first: every level unless its catalog entry
    /// narrows them, as Hermes's own menu and `/reasoning` do.
    public func levels(for model: String) -> [ReasoningLevel] {
        let declared = declaredLevels[model]
        return ReasoningLevel.allCases.filter { level in
            level == .off ? !withoutOff.contains(model) : declared?.contains(level) ?? true
        }
    }

    init?(row: JSONValue) {
        guard let slug = row["slug"]?.stringValue?.nonBlank else { return nil }
        let all = Self.strings(row["models"])
        let featured = Self.strings(row["featured_models"])
        guard !all.isEmpty else { return nil }
        self.slug = slug
        name = row["name"]?.stringValue?.nonBlank ?? slug
        models = featured.isEmpty ? all : featured
        var without: Set<String> = []
        var declared: [String: [ReasoningLevel]] = [:]
        var withoutOff: Set<String> = []
        if case .object(let capabilities) = row["capabilities"] {
            for (model, entry) in capabilities {
                if entry["reasoning"]?.boolValue == false { without.insert(model) }
                if entry["can_disable_reasoning"]?.boolValue == false { withoutOff.insert(model) }
                // Off is governed by `can_disable_reasoning`; a list naming no known level means all.
                let levels = Self.strings(entry["reasoning_efforts"])
                    .compactMap { ReasoningLevel(rawValue: $0.lowercased()) }.filter { $0 != .off }
                if !levels.isEmpty { declared[model] = levels }
            }
        }
        withoutReasoning = without
        declaredLevels = declared
        self.withoutOff = withoutOff
        limits = PlanLimit.all(in: row)
    }

    init(
        slug: String, name: String, models: [String], withoutReasoning: Set<String> = [],
        declaredLevels: [String: [ReasoningLevel]] = [:], withoutOff: Set<String> = [], limits: [PlanLimit] = []
    ) {
        self.slug = slug
        self.name = name
        self.models = models
        self.withoutReasoning = withoutReasoning
        self.declaredLevels = declaredLevels
        self.withoutOff = withoutOff
        self.limits = limits
    }

    /// Model IDs are plain strings on current gateways and `{id, name}` objects on older ones.
    private static func strings(_ value: JSONValue?) -> [String] {
        guard case .array(let entries) = value else { return [] }
        return entries.compactMap { $0.stringValue ?? $0["id"]?.stringValue }
    }
}

/// What came of asking to switch a chat's model.
public enum ModelSwitch: Equatable, Sendable {
    /// The chat runs on it now.
    case switched
    /// A reply is being written; the switch happens when the next message starts.
    case next
    /// The gateway wants a yes first (an expensive model, say); ask again with `confirmed`.
    case needsConfirmation(String)
    case failed(String)
}

extension ChatThread {
    /// Loads the models this chat can switch to. Keeps the old list if the gateway can't answer.
    public func loadModels() async {
        guard let sessionID, let channel = channel() else { return }
        guard
            let result = try? await channel.call(
                "model.options", params: ["session_id": .string(sessionID)], timeout: .seconds(20)),
            case .array(let rows) = result["providers"]
        else { return }
        modelProviders = rows.compactMap(ModelProvider.init(row:))
        modelsLoadedAt = .now
    }

    /// Loads the catalog again, for its subscription limits, when the last load is over five
    /// minutes old: after a reply, say. Hermes's numbers are minutes old anyway.
    public func refreshPlanLimits() async {
        if let modelsLoadedAt, Date.now.timeIntervalSince(modelsLoadedAt) < 5 * 60 { return }
        await loadModels()
    }

    /// The subscription limit this chat's model is close to, or past.
    public var planLimitWarning: PlanLimitWarning? {
        guard let model, let provider = modelProviders.first(where: { $0.slug == model.provider }) else { return nil }
        return PlanLimitWarning(provider: provider, model: model.name)
    }

    /// Why this chat's model can't be switched now, in words; `nil` when it can. A reply running
    /// doesn't stop it: the new model takes over from the next message.
    public var modelSwitchUnavailable: String? {
        guard model != nil else { return String(localized: "Hermes hasn't said which model this chat uses yet.") }
        return canSend ? nil : String(localized: "Not connected to the gateway. Try again once it's back.")
    }

    /// Whether the gateway gave limits for this chat's provider. Hermes fetches them in the
    /// background the first time it's asked, so the first answer can come without them.
    public var hasPlanLimits: Bool {
        guard let model else { return false }
        return modelProviders.first { $0.slug == model.provider }?.limits.isEmpty == false
    }

    /// The thinking levels `model` takes, from the catalog; every level until it has loaded.
    public func reasoningLevels(for model: ChatModel) -> [ReasoningLevel] {
        modelProviders.first { $0.slug == model.provider }?.levels(for: model.name) ?? ReasoningLevel.allCases
    }

    /// This chat's thinking level as the model takes it: a saved level it doesn't take reads as
    /// the one Hermes sends instead.
    public func shownReasoning(_ model: ChatModel) -> ReasoningLevel? {
        model.reasoning?.nearest(in: reasoningLevels(for: model))
    }

    /// Switches this chat (only this chat: the agent's default stays) to `name` from `provider`.
    public func setModel(_ name: String, provider: String, confirmed: Bool = false) async -> ModelSwitch {
        guard let sessionID, let channel = channel() else {
            return .failed(String(localized: "This Bot isn't connected."))
        }
        var params: [String: JSONValue] = [
            "session_id": .string(sessionID), "key": "model",
            "value": .string("\(name) --provider \(provider) --session"),
        ]
        if confirmed { params["confirm_expensive_model"] = true }
        do {
            let result = try await channel.call("config.set", params: .object(params), timeout: .seconds(45))
            if result["confirm_required"]?.boolValue == true {
                return .needsConfirmation(
                    result["confirm_message"]?.stringValue?.nonBlank
                        ?? String(localized: "\(name) costs more than the model this chat uses."))
            }
            // The gateway follows up with `session.info`; show the pick until then.
            model = ChatModel(name: name, provider: provider, reasoning: model?.reasoning)
            if let warning = result["warning"]?.stringValue?.nonBlank { state.addNotice(warning) }
            if result["deferred"]?.boolValue == true {
                state.addNotice(String(localized: "\(name) takes over from your next message."))
                return .next
            }
            return .switched
        } catch {
            return .failed(AppModel.describe(error))
        }
    }

    /// Sets how hard this chat's agent thinks. Shows at once; a refusal puts the old level back.
    public func setReasoning(_ asked: ReasoningLevel) {
        // A level the model doesn't take goes as the one Hermes would send.
        let level = model.map { asked.nearest(in: reasoningLevels(for: $0)) } ?? asked
        guard let sessionID, let channel = channel() else {
            #if DEBUG
                // The demo has no gateway: the pick just shows.
                if playsDemoReplies { model?.reasoning = level }
            #endif
            return
        }
        let before = model
        model?.reasoning = level
        Task {
            do {
                _ = try await channel.call(
                    "config.set",
                    params: ["session_id": .string(sessionID), "key": "reasoning", "value": .string(level.rawValue)])
            } catch {
                model = before
                state.addNotice(String(localized: "Couldn't change thinking: \(AppModel.describe(error))"))
            }
        }
    }

    /// `/reasoning [level] [--global]`: shows this chat's thinking level, or sets it the way the
    /// model menu does (or, with `--global`, as the agent's default). Hermes's own `/reasoning`
    /// would change its command worker, not this chat.
    func runReasoningCommand(_ text: String) {
        guard let sessionID, let channel = channel() else { return }
        state.showCommand(text)
        let words = (Self.words(after: ["/reasoning"], in: text) ?? "").split(separator: " ").map(String.init)
        let global = words.contains { ["--global", "-g", "global"].contains($0.lowercased()) }
        let typed = words.filter {
            !["--global", "-g", "global", "--session", "-s", "session"].contains($0.lowercased())
        }
        .joined(separator: " ")
        guard !typed.isEmpty else {
            let level = model.flatMap { shownReasoning($0) }?.rawValue ?? String(localized: "the model's default")
            state.addNotice(String(localized: "Thinking in this chat: \(level)"))
            return
        }
        // A level the model doesn't take goes as the one Hermes would send; other words go as typed.
        let asked = ReasoningLevel(rawValue: typed.lowercased())
        let value = model.flatMap { asked?.nearest(in: reasoningLevels(for: $0)) }?.rawValue ?? typed
        Task {
            var params: [String: JSONValue] = [
                "session_id": .string(sessionID), "key": "reasoning", "value": .string(value),
            ]
            if global {
                // The agent's own config; without `profile` the gateway's main profile would change.
                params["scope"] = "global"
                params["profile"] = .string(contactID)
            }
            do {
                let result = try await channel.call("config.set", params: .object(params))
                let applied = result["value"]?.stringValue ?? value
                if let level = ReasoningLevel(rawValue: applied.lowercased()) { model?.reasoning = level }
                state.addNotice(
                    global
                        ? String(localized: "Thinking set to \(applied) for this Bot")
                        : String(localized: "Thinking set to \(applied) in this chat"))
            } catch {
                state.addNotice(String(localized: "/reasoning didn't run: \(AppModel.describe(error))"))
            }
        }
    }

    /// Makes this chat's model the agent's default, as the official Bots editor does: its other
    /// chats, routines and rooms use it from then on. A pricier model asks first, as switching does.
    public func makeModelDefault(confirmed: Bool = false) async -> ModelSwitch {
        guard let model, let channel = channel() else {
            return .failed(String(localized: "This Bot isn't connected."))
        }
        var params: [String: JSONValue] = [
            "name": .string(contactID), "model": .string(model.name), "provider": .string(model.provider),
        ]
        if confirmed { params["confirm_expensive_model"] = true }
        do {
            let result = try await channel.call("profiles.configure", params: .object(params))
            if result["confirm_required"]?.boolValue == true {
                return .needsConfirmation(
                    result["confirm_message"]?.stringValue?.nonBlank
                        ?? String(localized: "\(model.name) costs more than the Bot's default model."))
            }
            guard result["applied"]?["model"]?.boolValue != false else {
                return .failed(String(localized: "The gateway couldn't save the Bot's settings."))
            }
            state.addNotice(String(localized: "\(model.name) is now this Bot's default model."))
            return .switched
        } catch {
            return .failed(AppModel.describe(error))
        }
    }

    /// Makes this chat's thinking level the agent's default (`agent.reasoning_effort` in its config).
    public func makeReasoningDefault() async {
        guard let model, let level = shownReasoning(model), let sessionID, let channel = channel() else { return }
        do {
            _ = try await channel.call(
                "config.set",
                params: [
                    "session_id": .string(sessionID), "key": "reasoning", "value": .string(level.rawValue),
                    "scope": "global", "profile": .string(contactID),
                ])
            state.addNotice(String(localized: "This Bot now thinks at \(level.rawValue) by default."))
        } catch {
            state.addNotice(String(localized: "Couldn't change the default thinking: \(AppModel.describe(error))"))
        }
    }
}
