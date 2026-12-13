import Foundation

/// Nous's free model, which Hermes 1.0 runs with no account and no key (`free_tier.status`).
///
/// Hermes claims it only for its own Desktop app or `hermes setup` on its computer
/// (`hermes_cli/welcome_trial.py`), never for a remote app, so Usual Bot offers it once it's claimed
/// there. `free_tier.provision` would retry a claim the app can't make, so it isn't used.
public struct FreeModel: Equatable, Sendable {
    /// What Hermes calls the model: `nous/welcome`.
    public let model: String
    /// What Hermes calls the route: "Nous · free tier".
    public let label: String
    /// A quick check the Nous service wants done in a browser before it carries on.
    public let check: URL?

    public init(model: String, label: String, check: URL? = nil) {
        self.model = model
        self.label = label
        self.check = check
    }

    /// The provider Hermes runs it under (Desktop's `NOUS_PROVIDER_ID`).
    static let provider = "nous"

    /// `free_tier.status`: offered only when there's a free identity that carries replies
    /// (`available`). `enabled` alone means "can still be claimed here", which a remote app can't.
    nonisolated static func offered(by status: JSONValue) -> FreeModel? {
        guard status["available"]?.boolValue == true else { return nil }
        // Desktop opens only a check that needs a person; an optional one is the service measuring.
        let challenge = status["challenge"]
        let check =
            challenge?["type"]?.stringValue == "browser" && challenge?["required"]?.boolValue != false
            ? challenge?["url"]?.stringValue.flatMap(URL.init(string:)).flatMap {
                $0.scheme?.lowercased() == "https" ? $0 : nil
            } : nil
        return FreeModel(
            model: status["model"]?.stringValue?.nonBlank ?? "nous/welcome",
            label: status["label"]?.stringValue?.nonBlank ?? "Nous · free tier", check: check)
    }
}

extension ModelSetup {
    /// Whether new chats on the main Bot run on the free model.
    public var usesFreeModel: Bool {
        guard let freeModel else { return false }
        return freeRoute || (current?.provider == FreeModel.provider && current?.model == freeModel.model)
    }

    /// Asks Hermes whether it offers the free model. A Hermes without `free_tier.status` doesn't.
    func readFreeModel() async {
        guard let channel = channel() else { return }
        do {
            freeModel = FreeModel.offered(by: try await channel.call("free_tier.status", params: [:]))
        } catch {
            freeModel = nil
        }
    }

    /// Makes the free model the main Bot's, and so new Bots', the way Desktop's picker does.
    public func useFreeModel() async -> ModelSwitch {
        guard let freeModel else { return .failed(String(localized: "Hermes doesn't offer the free model now.")) }
        let choice = Choice(provider: FreeModel.provider, providerName: freeModel.label, model: freeModel.model)
        let result = await setDefault(choice, confirmed: true)
        if result == .switched {
            notice = String(localized: "The free model is now the default.")
        }
        return result
    }

    #if DEBUG
        /// The demo's free model: offered, not in use until Use Free Model.
        func showDemoFreeModel() {
            freeModel = FreeModel(model: "nous/welcome", label: "Nous · free tier")
            freeRoute = false
        }
    #endif
}
