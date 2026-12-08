#if DEBUG
    import Foundation

    /// Turns that ended without a whole reply, one way each, on the Home gateway, so every failure
    /// card shows in the demo: a provider that couldn't answer and a turn lost in a restart
    /// (Hermes), a sign-in (Pantry), a cut-off reply (Garden), credit (Travel), a model that's gone
    /// (Post) and a limit with a reset (Music). Each is the `message.complete` Hermes sends.
    @MainActor
    enum DemoFailures {
        /// Your message, then the turn failing as `payload` says.
        static func fail(
            _ thread: ChatThread?, asking text: String, with payload: JSONValue, streamed: String? = nil
        ) {
            guard let thread else { return }
            func event(_ type: String, _ payload: JSONValue) -> GatewayEvent {
                GatewayEvent(type: type, sessionID: "sample", seq: nil, payload: payload)
            }
            thread.state.sendLocally(text)
            thread.state.apply(event("message.start", [:]))
            if let streamed { thread.state.apply(event("message.delta", ["text": .string(streamed)])) }
            thread.state.apply(event("message.complete", payload))
        }

        static func failed(
            _ code: String, layer: String, error: String, provider: String = "anthropic", label: String = "Anthropic",
            model: String = "claude-haiku-5-5", retryable: Bool = false, extra: [String: JSONValue] = [:],
            partial: Bool = false, reason: String? = nil, billing: JSONValue? = nil
        ) -> JSONValue {
            var surface: [String: JSONValue] = [
                "layer": .string(layer), "code": .string(code), "retryable": .bool(retryable),
                "provider": .string(provider), "provider_label": .string(label), "model": .string(model),
            ]
            surface.merge(extra) { $1 }
            var payload: [String: JSONValue] = [
                "status": "error", "error": .string(error), "recoverable": true,
                "failure_reason": .string(reason ?? code),
                "error_surface": .object(surface),
                // Hermes stored your message, so Try Again takes it back first.
                "persisted_turn": ["row_ids": [], "complete": false, "user_row_id": 1],
            ]
            if partial { payload["partial"] = true }
            if let billing { payload["billing"] = billing }
            return .object(payload)
        }

        static func showHome(_ threads: [Contact.ID: ChatThread], now: Date) {
            for thread in threads.values {
                // Hermes's own Webapp, where Sign In Again goes.
                thread.servesWebapp = true
                thread.gateway = { DemoHome.gateway }
                thread.playsDemoReplies = true
                // So Switch Model has a list.
                thread.model = ChatModel(name: "claude-haiku-5-5", provider: "anthropic", reasoning: .medium)
                thread.modelProviders = Demo.models(now: now)
            }
            fail(
                threads["default"], asking: "Is the living room at 21° yet?",
                with: failed(
                    "overloaded", layer: "provider", error: "HTTP 529: Overloaded. Please try again shortly.",
                    retryable: true))
            threads["default"]?.lostTurns = [
                LostTurn(id: "demo-lost", text: "Turn the porch light on at sunset every day this week.")
            ]
            fail(
                threads["pantry"], asking: "Add oat milk and coriander to the shopping list.",
                with: failed(
                    "auth", layer: "auth", error: "HTTP 401: the OpenAI sign-in has expired or was revoked",
                    provider: "openai-codex", label: "OpenAI Codex", model: "gpt-5.5-codex",
                    extra: ["auth_kind": "oauth"]))
            fail(
                threads["garden"], asking: "Will it frost tonight? What should I cover?",
                with: failed(
                    "truncated", layer: "provider", error: "The model stopped at its output limit.", retryable: true,
                    partial: true),
                streamed: """
                    Frost tonight: cover the lemon tree. The low is −2° around 4:00, so bring the \
                    basil in too, and
                    """)
            fail(
                threads["travel"], asking: "Find me a train to Lyon on Friday morning.",
                with: failed(
                    "billing", layer: "billing", error: "HTTP 402: insufficient credits", provider: "openrouter",
                    label: "OpenRouter", model: "x-ai/grok-5",
                    billing: [
                        "provider": "openrouter", "provider_label": "OpenRouter", "model": "x-ai/grok-5",
                        "billing_url": "https://openrouter.ai/settings/credits", "is_nous": false,
                        "message": "OpenRouter says this key has run out of credit.",
                    ]))
            fail(
                threads["post"], asking: "Did the parcel from Berlin arrive?",
                with: failed(
                    "model_not_found", layer: "provider", error: "HTTP 404: model 'claude-haiku-4' not found",
                    model: "claude-haiku-4"))
            // Anthropic's weekly plan limit, lifting in 40 minutes, as Hermes sends it: a billing
            // failure with a billing block, told apart by its code.
            fail(
                threads["music"], asking: "Make a playlist for Sunday's dinner.",
                with: failed(
                    "usage_window", layer: "billing", error: "HTTP 429: weekly usage limit reached for this plan",
                    retryable: true,
                    extra: ["resets_at": .number(now.addingTimeInterval(40 * 60).timeIntervalSince1970)],
                    reason: "billing",
                    billing: [
                        "provider": "anthropic", "provider_label": "Anthropic", "model": "claude-haiku-5-5",
                        "billing_url": "https://claude.ai/settings/billing", "is_nous": false,
                        "message": "Anthropic's weekly limit for this plan is used up.",
                    ]))
        }
    }
#endif
