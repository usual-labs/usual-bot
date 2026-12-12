import Foundation

/// The demo's Model page, kept in memory: Nous Portal on its free trial and the default, an Anthropic
/// key saved, OpenRouter waiting for one, and the free model offered. A key that doesn't start with
/// `sk-` fails the check.
extension ModelSetup {
    /// Whether this is the demo's made-up setup, whose pages aren't opened.
    public var isSample: Bool { isDemo }

    func demoSignIn(_ account: Account) async {
        guard let page = URL(string: "https://hermes.example.com/device") else { return }
        signIns[account.id] = .code("HRMS-4821", page: page)
        // sleep-ok: the provider's page takes a moment, so the code shows.
        try? await Task.sleep(for: .seconds(3))
        guard signIns[account.id] != nil else { return }
        signIns[account.id] = nil
        accounts = accounts?.map { $0.id == account.id ? $0.signed(in: true) : $0 }
        // Hermes offers the free model only to the trial's guest, which a sign-in replaces.
        if account.isFreeTrial { freeModel = nil }
        if let models = Self.demoModels[account.id], !providers.contains(where: { $0.slug == account.id }) {
            providers.append(ModelProvider(slug: account.id, name: account.name, models: models))
        }
        notice = String(localized: "Signed in to \(account.name).")
    }

    func demoSignOut(_ account: Account) {
        accounts = accounts?.map { $0.id == account.id ? $0.signed(in: false) : $0 }
        providers.removeAll { $0.slug == account.id }
        notice = String(localized: "Signed out of \(account.name).")
        if current?.provider == account.id {
            notWorking = String(localized: "No credentials found for \(account.name). Sign in again.")
        }
    }

    func demoSave(_ value: String, for key: Key) async -> Bool {
        // sleep-ok: the provider takes a moment to answer, so Checking shows.
        try? await Task.sleep(for: .seconds(1))
        guard value.hasPrefix("sk-") else {
            problem = String(localized: "That API key was rejected. Double-check it and try again.")
            return false
        }
        keys = keys?.map { $0.id == key.id ? $0.saved(true) : $0 }
        if let models = Self.demoModels[key.provider], !providers.contains(where: { $0.slug == key.provider }) {
            providers.append(ModelProvider(slug: key.provider, name: key.providerName, models: models))
        }
        notice = String(localized: "Saved the \(key.providerName) key.")
        return true
    }

    func demoRemove(_ key: Key) {
        keys = keys?.map { $0.id == key.id ? $0.saved(false) : $0 }
        providers.removeAll { $0.slug == key.provider }
        notice = String(localized: "Removed the \(key.providerName) key.")
    }

    private static let demoModels: [String: [String]] = [
        "nous": ["Hermes-4-405B", "Hermes-4-70B"],
        "openai-codex": ["gpt-5.5-codex", "gpt-5.5"],
        "xai-oauth": ["grok-5"],
        "openrouter": ["x-ai/grok-5", "deepseek/deepseek-v4", "anthropic/claude-sonnet-5-5"],
        "openai": ["gpt-5.5", "gpt-5.5-mini"],
        "gemini": ["gemini-3-pro"],
    ]

    #if DEBUG
        func showDemo(now: Date) {
            isDemo = true
            current = Choice(provider: "nous", providerName: "Nous Portal", model: "Hermes-4-405B")
            providers = [
                ModelProvider(slug: "nous", name: "Nous Portal", models: Self.demoModels["nous"] ?? []),
                Demo.models(now: now)[0],
            ]
            accounts = [
                // On the free trial, as the free model it offers needs (`showDemoFreeModel`).
                Account(
                    id: "nous", name: "Nous Portal", flow: .deviceCode, isSignedIn: false, canSignOut: true,
                    command: nil, isFreeTrial: true),
                Account(
                    id: "openai-codex", name: "ChatGPT or Codex Subscription", flow: .deviceCode, isSignedIn: false,
                    canSignOut: true, command: nil),
                Account(
                    id: "xai-oauth", name: "xAI Grok (SuperGrok or Premium+)", flow: .deviceCode, isSignedIn: false,
                    canSignOut: true, command: nil),
                Account(
                    id: "anthropic", name: "Anthropic Account", flow: .elsewhere, isSignedIn: false,
                    canSignOut: false, command: "hermes auth add anthropic"),
            ]
            keys = [
                Key(
                    name: "ANTHROPIC_API_KEY", provider: "anthropic", providerName: "Anthropic", isSet: true,
                    page: URL(string: "https://console.anthropic.com/settings/keys")),
                Key(
                    name: "GEMINI_API_KEY", provider: "gemini", providerName: "Google Gemini", isSet: false,
                    page: URL(string: "https://aistudio.google.com/app/apikey")),
                Key(
                    name: "OPENAI_API_KEY", provider: "openai", providerName: "OpenAI", isSet: false,
                    page: URL(string: "https://platform.openai.com/api-keys")),
                Key(
                    name: "OPENROUTER_API_KEY", provider: "openrouter", providerName: "OpenRouter", isSet: false,
                    page: URL(string: "https://openrouter.ai/keys")),
            ]
            checksKeys = true
            endpoints = [
                Endpoint(
                    id: "studio", name: "Studio", address: "http://100.101.102.103:1234/v1", model: "qwen3-32b",
                    isInUse: false)
            ]
            notWorking = nil
            showDemoFreeModel()
            phase = .ready
        }
    #endif
}

extension ModelSetup.Account {
    func signed(in signedIn: Bool) -> Self {
        Self(id: id, name: name, flow: flow, isSignedIn: signedIn, canSignOut: canSignOut, command: command)
    }
}

extension ModelSetup.Key {
    func saved(_ isSet: Bool) -> Self {
        Self(name: name, provider: provider, providerName: providerName, isSet: isSet, page: page)
    }
}
